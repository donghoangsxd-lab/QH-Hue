// Hạn mức PDF đính kèm (quyết định, quy định quản lý, thuyết minh, PDF điều chỉnh).
// Người dùng tối đa 2 MB; admin tối đa 10 MB. Cả hai gửi base64 trong thân request qua Cloud Run
// (MAX_BODY 15 MB đủ chứa ~13,3 MB base64 của file 10 MB). Không PUT thẳng bucket từ trình duyệt:
// bucket không mở CORS → Failed to fetch.
const PDF_USER_MAX_BYTES = 2 * 1024 * 1024;
const PDF_ADMIN_MAX_BYTES = 10 * 1024 * 1024;
const PDF_INLINE_MAX_BYTES = PDF_USER_MAX_BYTES;
// Thuyết minh quy hoạch: cán bộ gửi chờ duyệt tối đa 5 MB (các PDF khác của người dùng vẫn 2 MB).
const PDF_TM_MAX_BYTES = 5 * 1024 * 1024;
const PDF_PROXY_MAX_BYTES = 3 * 1024 * 1024;

function mbText(bytes) {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function limitLabel(admin) {
  return admin ? '10 MB' : '2 MB';
}

function tooBigMessage(admin) {
  return `File PDF tối đa ${limitLabel(admin)}.`;
}

function inlineTooBigMessage(admin, maxBytes) {
  if (maxBytes) return `File PDF tối đa ${mbText(maxBytes)}.`;
  return tooBigMessage(!!admin);
}

function inlineMaxBytes(admin) {
  return admin ? PDF_ADMIN_MAX_BYTES : PDF_USER_MAX_BYTES;
}

/** Hạn mức PDF người dùng theo loại văn bản: thuyết minh 5 MB, còn lại 2 MB. Admin luôn 10 MB. */
function userMaxBytesForRole(role) {
  return String(role || '') === 'thuyet-minh' ? PDF_TM_MAX_BYTES : PDF_USER_MAX_BYTES;
}

function b64MaxChars(bytes) {
  return Math.ceil(bytes / 3) * 4;
}

function fail(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// maxOverride: hạn mức riêng (vd. thuyết minh 5 MB); bỏ trống thì theo admin / người dùng.
function inlineBuffer(raw, admin, maxOverride) {
  const max = Number(maxOverride) > 0 ? Number(maxOverride) : inlineMaxBytes(!!admin);
  const clean = String(raw || '').replace(/\s+/g, '');
  if (!clean) throw fail('File PDF rỗng.', 400);
  if (clean.length > b64MaxChars(max)) throw fail(inlineTooBigMessage(!!admin, Number(maxOverride) > 0 ? max : 0), 413);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) throw fail('File PDF không hợp lệ.', 400);
  const buffer = Buffer.from(clean, 'base64');
  if (buffer.length < 5) throw fail('File PDF rỗng.', 400);
  if (buffer.length > max) throw fail(inlineTooBigMessage(!!admin, Number(maxOverride) > 0 ? max : 0), 413);
  return buffer;
}

module.exports = {
  PDF_USER_MAX_BYTES,
  PDF_ADMIN_MAX_BYTES,
  PDF_INLINE_MAX_BYTES,
  PDF_TM_MAX_BYTES,
  userMaxBytesForRole,
  mbText,
  PDF_PROXY_MAX_BYTES,
  limitLabel,
  tooBigMessage,
  inlineTooBigMessage,
  inlineMaxBytes,
  b64MaxChars,
  inlineBuffer
};
