/**
 * Quyết định thuần: đồ án đang tick cha có được vẽ lô SDĐ QH trên MapLibre không.
 * Ranh / HTKT độc lập — chỉ phụ thuộc tick cha + lớp «Quy hoạch sử dụng đất».
 */
export function schemeLotsWanted(projectOn, sddHidden) {
  return !!projectOn && !sddHidden;
}

/** Khóa lớp QH SDĐ trong state.hiddenProjectLayers. */
export const SDD_QH_KEY = 'su-dung-dat';

/** Khóa lớp ranh trong cây đồ án. */
export const RANH_QH_KEY = 'ranh-gioi';

/**
 * Pure: lớp tree (opt-out) đang bật khi không nằm trong hiddenProjectLayers.
 * Cold open / render checkbox phải khớp bản đồ qua cùng hàm này.
 */
export function projectLayerWanted(hiddenKeys, tenQH, layerKey) {
  const name = String(tenQH || '').trim();
  const key = String(layerKey || '').trim();
  if (!name || !key) return true;
  const set = hiddenKeys instanceof Set ? hiddenKeys : new Set(hiddenKeys || []);
  return !set.has(`${name}|${key}`);
}

/**
 * Pure: slug ranh bị ẩn khi bỏ tick cha đồ án HOẶC bỏ tick «Ranh giới quy hoạch».
 */
export function ranhSlugIsHidden(parentSchemeOn, ranhLayerOn) {
  return !parentSchemeOn || !ranhLayerOn;
}
