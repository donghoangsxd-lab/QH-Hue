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
