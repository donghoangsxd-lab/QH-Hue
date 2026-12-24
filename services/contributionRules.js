// Quy tắc thuần (không GCS): phân loại đuôi, chặn path traversal, mã tiếp nhận DG-...
// Dùng chung api/contributions.js và scripts/test-data-contribute.mjs.

const AXES = new Set(['A', 'B', 'C', 'D', 'E', 'F']);
const AXIS_LABELS = {
  A: 'Hành chính / đô thị',
  B: 'Quy hoạch',
  C: 'Hạ tầng kỹ thuật',
  D: 'Hạ tầng xã hội',
  E: 'Kiến trúc',
  F: 'Dự án đầu tư'
};

/** Trần an toàn dưới giới hạn thân Cloud Run ~32 MiB khi gửi JSON + base64. */
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 22 * 1024 * 1024;
const MAX_FILES = 20;

/** Giới hạn PDF theo loại hồ sơ (tiết kiệm GCS) trong luồng Tích hợp dữ liệu. */
const PDF_DECISION_MAX_BYTES = 2 * 1024 * 1024;
const PDF_EXPLANATION_MAX_BYTES = 10 * 1024 * 1024;
const DOC_KINDS = new Set(['decision', 'regulation', 'explanation', 'drawing', 'other']);

function normalizeDocKind(raw) {
  const k = String(raw || '').trim().toLowerCase();
  return DOC_KINDS.has(k) ? k : '';
}

/** Trần PDF theo docKind; null = dùng MAX_FILE_BYTES chung. */
function pdfMaxBytesForDocKind(docKind) {
  const k = normalizeDocKind(docKind);
  if (k === 'decision') return PDF_DECISION_MAX_BYTES;
  if (k === 'explanation') return PDF_EXPLANATION_MAX_BYTES;
  return null;
}

function pdfDocKindLimitLabel(docKind) {
  const max = pdfMaxBytesForDocKind(docKind);
  if (!max) return '';
  return `${Math.round(max / (1024 * 1024))} MB`;
}

/**
 * Thông báo lỗi vượt ngưỡng PDF theo loại hồ sơ.
 * Trả '' nếu không áp dụng hoặc trong hạn.
 */
function pdfDocKindSizeError(size, docKind, fileName) {
  const max = pdfMaxBytesForDocKind(docKind);
  if (!max) return '';
  const n = Number(size);
  if (!(n > max)) return '';
  const name = String(fileName || 'PDF').trim() || 'PDF';
  const label = pdfDocKindLimitLabel(docKind);
  if (normalizeDocKind(docKind) === 'decision') {
    return `File PDF quyết định «${name}» vượt quá giới hạn ${label}. Nén file hoặc tách trang trước khi gửi.`;
  }
  if (normalizeDocKind(docKind) === 'explanation') {
    return `File PDF thuyết minh «${name}» vượt quá giới hạn ${label}. Nén file trước khi gửi.`;
  }
  return `File PDF «${name}» vượt quá giới hạn ${label}.`;
}

const EXT_CATEGORY = {
  pdf: 'pdf_doc',
  dxf: 'cad_dxf',
  geojson: 'gis_vector',
  json: 'gis_vector',
  kml: 'gis_vector',
  kmz: 'gis_vector',
  zip: 'gis_vector',
  xlsx: 'table_data',
  xls: 'table_data',
  csv: 'table_data',
  png: 'image',
  jpg: 'image',
  jpeg: 'image'
};

const CATEGORY_LABEL = {
  pdf_doc: 'Hồ sơ PDF',
  cad_dxf: 'Bản vẽ CAD/DXF',
  gis_vector: 'Bản đồ GIS',
  table_data: 'Bảng Excel/CSV',
  image: 'Ảnh'
};

const ALLOWED_EXTS = new Set(Object.keys(EXT_CATEGORY));

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function extOf(name) {
  const base = String(name || '').split(/[/\\]/).pop() || '';
  const i = base.lastIndexOf('.');
  if (i < 0) return '';
  return base.slice(i + 1).toLowerCase();
}

function fileCategory(nameOrExt) {
  const raw = String(nameOrExt || '').toLowerCase();
  const ext = raw.startsWith('.') ? raw.slice(1) : (ALLOWED_EXTS.has(raw) ? raw : extOf(raw));
  return EXT_CATEGORY[ext] || null;
}

function categoryLabel(cat) {
  return CATEGORY_LABEL[cat] || cat || '';
}

/** Chỉ tên file phẳng, không path traversal / null / control. */
function safeFileName(raw) {
  const original = String(raw || '').normalize('NFKC').trim();
  if (!original) throw fail(400, 'Thiếu tên file');
  if (/[/\\]/.test(original) || original.includes('..') || original.includes('\0')) {
    throw fail(400, 'Tên file không được chứa đường dẫn');
  }
  let name = original.replace(/[\u0000-\u001f\u007f]/g, '');
  if (!name || name === '.' || name === '..') throw fail(400, 'Tên file không hợp lệ');
  if (name.length > 180) name = name.slice(0, 180);
  const ext = extOf(name);
  if (!ALLOWED_EXTS.has(ext)) {
    throw fail(400, `Đuôi .${ext || '?'} không được nhận. Chỉ: ${[...ALLOWED_EXTS].map((e) => '.' + e).join(', ')}`);
  }
  return name;
}

function sanitizeText(raw, max) {
  return String(raw == null ? '' : raw)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, max);
}

function normalizeAxis(raw) {
  const axis = String(raw || '').trim().toUpperCase();
  if (!AXES.has(axis)) throw fail(400, 'Trục phải là A, B, C, D, E hoặc F');
  return axis;
}

function formatReceiptCode(date = new Date(), seq = 1) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const n = Math.max(1, Math.min(9999, Number(seq) || 1));
  return `DG-${y}${m}${d}-${String(n).padStart(4, '0')}`;
}

function parseReceiptCode(code) {
  const m = /^DG-(\d{8})-(\d{4})$/.exec(String(code || '').trim());
  if (!m) return null;
  return { ymd: m[1], seq: Number(m[2]) };
}

/**
 * Kiểm form gửi. files = [{ name, size }] hoặc [{ name, bytes }].
 * Có thể không có file nếu có note/coords hợp lệ.
 * input.docKind (hoặc extractedMeta.docKind / matchedProject.docKind): áp trần PDF theo loại hồ sơ.
 */
function validateContributionInput(input = {}) {
  const axis = normalizeAxis(input.axis);
  const title = sanitizeText(input.title, 200);
  const senderUnit = sanitizeText(input.senderUnit, 200);
  if (!title) throw fail(400, 'Thiếu tên dữ liệu / đồ án');
  if (!senderUnit) throw fail(400, 'Thiếu đơn vị gửi / người liên hệ');

  const ward = sanitizeText(input.ward, 120);
  const planCode = sanitizeText(input.planCode, 80);
  const contact = sanitizeText(input.contact, 120);
  const note = sanitizeText(input.note, 2000);
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const hasCoord = Number.isFinite(lat) && Number.isFinite(lng)
    && lat >= 15.5 && lat <= 17.2 && lng >= 106.8 && lng <= 108.4;

  const docKind = normalizeDocKind(
    input.docKind
    || (input.extractedMeta && input.extractedMeta.docKind)
    || (input.matchedProject && input.matchedProject.docKind)
  );

  const list = Array.isArray(input.files) ? input.files : [];
  if (list.length > MAX_FILES) throw fail(400, `Tối đa ${MAX_FILES} file mỗi lần gửi`);

  let total = 0;
  const files = list.map((f) => {
    const name = safeFileName(f && (f.name || f.fileName));
    const size = Number(f.size != null ? f.size : f.bytes);
    if (!Number.isFinite(size) || size < 1) throw fail(400, `File «${name}» rỗng`);
    if (size > MAX_FILE_BYTES) {
      throw fail(413, `File «${name}» vượt ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} MB`);
    }
    const cat = fileCategory(name);
    const fileKind = normalizeDocKind(f && f.docKind) || docKind;
    if (cat === 'pdf_doc' && fileKind) {
      const pdfErr = pdfDocKindSizeError(size, fileKind, name);
      if (pdfErr) throw fail(413, pdfErr);
    }
    total += size;
    return { name, size, fileCategory: cat, categoryLabel: categoryLabel(cat) };
  });

  if (total > MAX_TOTAL_BYTES) {
    throw fail(413, `Tổng dung lượng vượt ${Math.round(MAX_TOTAL_BYTES / (1024 * 1024))} MB`);
  }

  if (!files.length && !note && !hasCoord) {
    throw fail(400, 'Cần ít nhất một file, hoặc ghi chú / tọa độ hợp lệ');
  }

  return {
    axis,
    axisLabel: AXIS_LABELS[axis],
    title,
    senderUnit,
    ward,
    planCode,
    contact,
    note,
    lat: hasCoord ? lat : null,
    lng: hasCoord ? lng : null,
    files,
    totalBytes: total,
    docKind
  };
}

function contentTypeFor(name) {
  const ext = extOf(name);
  const map = {
    pdf: 'application/pdf',
    dxf: 'application/dxf',
    geojson: 'application/geo+json',
    json: 'application/json',
    kml: 'application/vnd.google-earth.kml+xml',
    kmz: 'application/vnd.google-earth.kmz',
    zip: 'application/zip',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    xls: 'application/vnd.ms-excel',
    csv: 'text/csv; charset=utf-8',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg'
  };
  return map[ext] || 'application/octet-stream';
}

function decodeBase64File(raw, name, maxBytes) {
  const s = String(raw || '');
  const b64 = s.includes(',') ? s.slice(s.indexOf(',') + 1) : s;
  if (!b64) throw fail(400, `File «${name}» thiếu nội dung`);
  let buf;
  try { buf = Buffer.from(b64, 'base64'); }
  catch (e) { throw fail(400, `File «${name}» base64 không hợp lệ`); }
  if (!buf.length) throw fail(400, `File «${name}» rỗng`);
  const cap = Number(maxBytes) > 0 ? Number(maxBytes) : MAX_FILE_BYTES;
  if (buf.length > cap) {
    throw fail(413, `File «${name}» vượt ${Math.round(cap / (1024 * 1024))} MB`);
  }
  return buf;
}

module.exports = {
  AXES,
  AXIS_LABELS,
  MAX_FILE_BYTES,
  MAX_TOTAL_BYTES,
  MAX_FILES,
  PDF_DECISION_MAX_BYTES,
  PDF_EXPLANATION_MAX_BYTES,
  DOC_KINDS,
  ALLOWED_EXTS,
  EXT_CATEGORY,
  CATEGORY_LABEL,
  fail,
  extOf,
  fileCategory,
  categoryLabel,
  safeFileName,
  sanitizeText,
  normalizeAxis,
  normalizeDocKind,
  pdfMaxBytesForDocKind,
  pdfDocKindLimitLabel,
  pdfDocKindSizeError,
  formatReceiptCode,
  parseReceiptCode,
  validateContributionInput,
  contentTypeFor,
  decodeBase64File
};
