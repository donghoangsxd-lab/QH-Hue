// API /api/contributions — hàng chờ tích hợp dữ liệu 6 trục A–F.
const constants = require('../config/constants');
const { requireAnyAdmin, httpError } = require('../services/authService');
const rules = require('../services/contributionRules');
const store = require('../services/contributionsStore');

const contributeHits = new Map();

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (constants.ALLOWED_ORIGINS.includes(origin)) return true;
  try { return new URL(origin).host === req.headers.host; } catch (e) { return false; }
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Vary', 'Origin');
  if (origin && isAllowedOrigin(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-QH-Filename');
    res.setHeader('Access-Control-Max-Age', '600');
  } else if (req.method === 'GET') {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
}

function requirePostFromApp(req) {
  if (req.method !== 'POST') throw httpError(405, 'Phương thức không hợp lệ');
  if (!isAllowedOrigin(req)) throw httpError(403, 'Nguồn gửi yêu cầu không được phép');
}

function checkContributeRate(req) {
  const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const hits = (contributeHits.get(ip) || []).filter((t) => now - t < windowMs);
  if (hits.length >= 15) throw httpError(429, 'Mỗi máy chỉ gửi được 15 gói mỗi giờ, vui lòng thử lại sau');
  hits.push(now);
  if (contributeHits.size > 5000) contributeHits.clear();
  contributeHits.set(ip, hits);
}

function readJsonBody(req) {
  let body = req.body || {};
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { body = {}; }
  }
  if (Buffer.isBuffer(body)) {
    try { body = JSON.parse(body.toString('utf8')); } catch (e) { body = {}; }
  }
  return body && typeof body === 'object' && !Buffer.isBuffer(body) ? body : {};
}

function pathnameOf(req) {
  try {
    const host = req.headers.host || 'localhost';
    return new URL(req.url || '/', `http://${host}`).pathname.replace(/\/+$/, '') || '/';
  } catch (e) {
    return String(req.url || '').split('?')[0].replace(/\/+$/, '') || '/';
  }
}

async function adminOrNull(req) {
  if (!req.headers.authorization) return null;
  try { return await requireAnyAdmin(req); } catch (err) { return null; }
}

async function handleCreate(req, res) {
  requirePostFromApp(req);
  checkContributeRate(req);
  const body = readJsonBody(req);
  if (body.__jsonParseError) {
    return res.status(400).json({ error: true, message: 'Thân JSON quá lớn hoặc hỏng. Giảm dung lượng file rồi gửi lại.' });
  }

  const fileInputs = Array.isArray(body.files) ? body.files : [];
  const decoded = [];
  for (const f of fileInputs) {
    const name = rules.safeFileName(f && (f.name || f.fileName));
    const buf = rules.decodeBase64File(f.contentBase64 || f.content || f.pdf || '', name);
    decoded.push({ name, buffer: buf, size: buf.length, fileCategory: rules.fileCategory(name) });
  }

  const validated = rules.validateContributionInput({
    ...body,
    files: decoded.map((f) => ({ name: f.name, size: f.size }))
  });

  const admin = await adminOrNull(req);
  const autoApprove = !!(body.autoApprove && admin);
  const status = autoApprove ? 'approved' : 'pending';
  const id = store.newId();
  const createdAt = new Date().toISOString();
  const code = rules.formatReceiptCode(new Date(), store.receiptSeqFromId(id));

  const filesMeta = [];
  for (const f of decoded) {
    await store.putFile(status, id, f.name, f.buffer, rules.contentTypeFor(f.name));
    filesMeta.push({
      name: f.name,
      size: f.size,
      fileCategory: f.fileCategory,
      categoryLabel: rules.categoryLabel(f.fileCategory)
    });
  }

  const meta = {
    id,
    code,
    status,
    axis: validated.axis,
    axisLabel: validated.axisLabel,
    title: validated.title,
    senderUnit: validated.senderUnit,
    ward: validated.ward || '',
    planCode: validated.planCode || '',
    contact: validated.contact || '',
    note: validated.note || '',
    lat: validated.lat,
    lng: validated.lng,
    files: filesMeta,
    totalBytes: validated.totalBytes,
    createdAt,
    senderEmail: admin ? admin.email : '',
    senderName: admin ? (admin.name || '') : ''
  };
  if (autoApprove) {
    meta.reviewedBy = admin.email;
    meta.reviewedAt = createdAt;
    meta.reviewNote = 'Duyệt & lưu ngay khi gửi';
    meta.autoApproved = true;
  }

  await store.putMeta(status, id, meta);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).json({ ok: true, id, code, status });
}

async function handleList(req, res) {
  await requireAnyAdmin(req);
  const status = String((req.query && req.query.status) || 'pending');
  if (!store.STATUSES.has(status)) {
    return res.status(400).json({ error: true, message: 'status phải là pending, approved hoặc rejected' });
  }
  const items = await store.listByStatus(status);
  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).json({ ok: true, status, items });
}

async function handleFileGet(req, res, id, fileName) {
  await requireAnyAdmin(req);
  const found = await store.findMeta(id);
  const names = (found.meta.files || []).map((f) => f.name);
  const safe = rules.safeFileName(fileName);
  if (!names.includes(safe)) return res.status(404).json({ error: true, message: 'File không thuộc gói này' });
  const file = await store.readFileBytes(found.status, id, safe);
  const ascii = safe.replace(/[^\w.\-]+/g, '_') || 'file.bin';
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(file.bytes);
}

async function handleReview(req, res, id) {
  requirePostFromApp(req);
  const user = await requireAnyAdmin(req);
  const body = readJsonBody(req);
  const action = String(body.action || '').toLowerCase();
  if (action !== 'approve' && action !== 'reject') {
    return res.status(400).json({ error: true, message: 'action phải là approve hoặc reject' });
  }
  const reason = rules.sanitizeText(body.reason || body.reviewNote, 500);
  if (action === 'reject' && !reason) {
    return res.status(400).json({ error: true, message: 'Cần ghi lý do từ chối' });
  }

  const found = await store.findMeta(id);
  if (found.status !== 'pending') {
    return res.status(409).json({ error: true, message: 'Gói đã được xử lý' });
  }

  const toStatus = action === 'approve' ? 'approved' : 'rejected';
  const next = await store.movePackage(id, 'pending', toStatus, {
    reviewedBy: user.email,
    reviewedAt: new Date().toISOString(),
    reviewNote: reason || (action === 'approve' ? 'Đã duyệt' : '')
  });

  res.setHeader('Cache-Control', 'private, no-store');
  return res.status(200).json({ ok: true, id, status: next.status, meta: next });
}

module.exports = async function contributionsApi(req, res) {
  applyCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    const path = pathnameOf(req);
    const base = '/api/contributions';

    if (path === base) {
      if (req.method === 'POST') return await handleCreate(req, res);
      if (req.method === 'GET') return await handleList(req, res);
      return res.status(405).json({ error: true, message: 'Phương thức không hợp lệ' });
    }

    const fileMatch = /^\/api\/contributions\/([a-f0-9]{24})\/file\/(.+)$/i.exec(path);
    if (fileMatch) {
      if (req.method !== 'GET') return res.status(405).json({ error: true, message: 'Phương thức không hợp lệ' });
      let fileName = fileMatch[2];
      try { fileName = decodeURIComponent(fileName); } catch (e) { /* giữ nguyên */ }
      return await handleFileGet(req, res, fileMatch[1], fileName);
    }

    const reviewMatch = /^\/api\/contributions\/([a-f0-9]{24})\/review$/i.exec(path);
    if (reviewMatch) {
      if (req.method !== 'POST') return res.status(405).json({ error: true, message: 'Phương thức không hợp lệ' });
      return await handleReview(req, res, reviewMatch[1]);
    }

    return res.status(404).json({ error: true, message: 'Không có đường dẫn này' });
  } catch (err) {
    const status = err.status || 500;
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(status).json({ error: true, message: err.message || 'Lỗi máy chủ' });
  }
};

module.exports.rules = rules;
module.exports.store = store;
