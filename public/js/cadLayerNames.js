// Bảng mã lớp CAD → tên loại đất tiếng Việt (chỉ mã đọc được rõ từ chính mã).
// Nguồn: public/data/cad-layer-names.json — sửa file JSON rồi đồng bộ object dưới (test kiểm tra khớp).
import names from '../data/cad-layer-names.json' with { type: 'json' };

const STAGE = /^(HT|QHDD|QHDH|QH)[_-]*/i;

const byFold = new Map();
for (const [code, label] of Object.entries(names || {})) {
  const key = String(code || '').normalize('NFC').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (key && label) byFold.set(key, String(label).trim());
}

function foldCode(raw) {
  return String(raw || '')
    .normalize('NFC')
    .replace(STAGE, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/** Tra mã lớp CAD (kể cả tiền tố HT_/QHDD_/…) → tên loại đất, '' nếu chưa có trong bảng. */
export function cadLayerName(layerName) {
  const own = String(layerName || '').split('→')[0].trim();
  if (!own) return '';
  return byFold.get(foldCode(own)) || '';
}

export function cadLayerNameTable() {
  return { ...names };
}
