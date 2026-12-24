// Hàng chờ tích hợp dữ liệu trên GCS: contributions/{pending|approved|rejected}/<id>/
const crypto = require('crypto');
const gcsWrite = require('./gcsWrite');
const rules = require('./contributionRules');

const ID_RE = /^[a-f0-9]{24}$/;
const STATUSES = new Set(['pending', 'approved', 'rejected']);

function newId() {
  return crypto.randomBytes(12).toString('hex');
}

function assertId(id) {
  const s = String(id || '');
  if (!ID_RE.test(s)) throw rules.fail(400, 'Mã gói không hợp lệ');
  return s;
}

function assertStatus(status) {
  const s = String(status || '');
  if (!STATUSES.has(s)) throw rules.fail(400, 'Trạng thái không hợp lệ');
  return s;
}

function prefixOf(status, id) {
  return `contributions/${assertStatus(status)}/${assertId(id)}/`;
}

function metaPath(status, id) {
  return `${prefixOf(status, id)}meta.json`;
}

function filePath(status, id, fileName) {
  const safe = rules.safeFileName(fileName);
  return `${prefixOf(status, id)}${safe}`;
}

async function putMeta(status, id, meta) {
  const name = metaPath(status, id);
  await gcsWrite.putJson(name, JSON.stringify(meta));
  try { await gcsWrite.patchCacheControl(name, 'private, no-store'); } catch (e) { /* metadata */ }
  return name;
}

async function putFile(status, id, fileName, buffer, contentType) {
  const name = filePath(status, id, fileName);
  await gcsWrite.putObject(name, buffer, contentType || rules.contentTypeFor(fileName));
  try { await gcsWrite.patchCacheControl(name, 'private, no-store'); } catch (e) { /* metadata */ }
  return name;
}

async function readMeta(status, id) {
  const got = await gcsWrite.readJson(metaPath(status, id));
  if (!got || !got.data || typeof got.data !== 'object') {
    throw rules.fail(404, 'Không tìm thấy gói dữ liệu');
  }
  return got.data;
}

async function findMeta(id) {
  const sid = assertId(id);
  for (const status of ['pending', 'approved', 'rejected']) {
    try {
      const meta = await readMeta(status, sid);
      return { status, meta };
    } catch (err) {
      if (err.status !== 404) throw err;
    }
  }
  throw rules.fail(404, 'Không tìm thấy gói dữ liệu');
}

async function readFileBytes(status, id, fileName) {
  const name = filePath(status, id, fileName);
  const meta = await gcsWrite.objectMeta(name);
  if (!meta || meta.size < 1) throw rules.fail(404, 'Không tìm thấy file');
  if (meta.size > rules.MAX_FILE_BYTES) throw rules.fail(413, 'File quá lớn để tải');
  return {
    name,
    bytes: await gcsWrite.readBytes(name, 0, meta.size - 1),
    contentType: meta.contentType || rules.contentTypeFor(fileName),
    size: meta.size
  };
}

async function listByStatus(status) {
  const st = assertStatus(status);
  const prefix = `contributions/${st}/`;
  const items = [];
  let pageToken = '';
  do {
    const page = await gcsWrite.listObjects(prefix, pageToken || undefined);
    for (const it of page.items || []) {
      if (!it.name || !it.name.endsWith('/meta.json')) continue;
      const parts = it.name.split('/');
      // contributions/<status>/<id>/meta.json
      if (parts.length !== 4 || parts[0] !== 'contributions' || parts[1] !== st) continue;
      const id = parts[2];
      if (!ID_RE.test(id)) continue;
      try {
        const meta = await readMeta(st, id);
        items.push(meta);
      } catch (err) {
        if (err.status !== 404) throw err;
      }
    }
    pageToken = page.nextPageToken || '';
  } while (pageToken);

  items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return items;
}

async function removePrefix(status, id) {
  const prefix = prefixOf(status, id);
  let pageToken = '';
  do {
    const page = await gcsWrite.listObjects(prefix, pageToken || undefined);
    for (const it of page.items || []) {
      if (it.name) await gcsWrite.removeObject(it.name);
    }
    pageToken = page.nextPageToken || '';
  } while (pageToken);
}

async function movePackage(id, fromStatus, toStatus, patch = {}) {
  const sid = assertId(id);
  const from = assertStatus(fromStatus);
  const to = assertStatus(toStatus);
  if (from === to) throw rules.fail(400, 'Trạng thái không đổi');

  const meta = await readMeta(from, sid);
  const files = Array.isArray(meta.files) ? meta.files : [];

  for (const f of files) {
    const src = filePath(from, sid, f.name);
    const dest = filePath(to, sid, f.name);
    await gcsWrite.rewriteObject(src, dest);
    try { await gcsWrite.patchCacheControl(dest, 'private, no-store'); } catch (e) { /* metadata */ }
  }

  const next = {
    ...meta,
    ...patch,
    id: sid,
    status: to
  };
  await putMeta(to, sid, next);

  for (const f of files) {
    try { await gcsWrite.removeObject(filePath(from, sid, f.name)); } catch (e) { /* dọn */ }
  }
  try { await gcsWrite.removeObject(metaPath(from, sid)); } catch (e) { /* dọn */ }

  return next;
}

function receiptSeqFromId(id) {
  const hex = String(id || '').slice(-4);
  const n = parseInt(hex, 16);
  return Number.isFinite(n) ? (n % 9999) + 1 : 1;
}

module.exports = {
  ID_RE,
  STATUSES,
  newId,
  assertId,
  assertStatus,
  prefixOf,
  metaPath,
  filePath,
  putMeta,
  putFile,
  readMeta,
  findMeta,
  readFileBytes,
  listByStatus,
  removePrefix,
  movePackage,
  receiptSeqFromId
};
