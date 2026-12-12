/**
 * Id lớp fill QH756 để queryRenderedFeatures / click thẻ lô.
 * Tách file nhẹ — lots/index không import axisLayers (tránh vòng).
 */
export const QH756_PICK_LAYERS = ['axis-qh756-sdd-fill'];

/** id → feature geometry gốc (index lúc load sdd.json). */
const byId = new Map();

export function indexQh756Features(doc) {
  byId.clear();
  const feats = doc?.features || [];
  for (let i = 0; i < feats.length; i += 1) {
    const f = feats[i];
    if (!f) continue;
    f.id = i;
    f.properties = { ...(f.properties || {}), id: i };
    byId.set(String(i), f);
  }
  return doc;
}

/** Feature gốc theo id (viền chọn không dùng mảnh tile). */
export function qh756FullFeature(id) {
  if (id == null || id === '') return null;
  return byId.get(String(id)) || null;
}

/**
 * Index vùng tổ chức không gian QHC 1/25.000 (source axis-qhc25-vision, generateId: true).
 * generateId gán id 0-based theo thứ tự mảng; dùng index mảng làm khóa.
 */
const qhc25ById = new Map();

export function indexQhc25Features(fc) {
  qhc25ById.clear();
  const feats = fc?.features || [];
  for (let i = 0; i < feats.length; i += 1) {
    const f = feats[i];
    if (!f) continue;
    qhc25ById.set(String(i), f);
  }
  return fc;
}

/** Feature đầy đủ QHC25 theo id (0-based từ generateId: true). */
export function qhc25FullFeature(id) {
  if (id == null || id === '') return null;
  return qhc25ById.get(String(id)) || null;
}
