/**
 * Quyết định thuần: đồ án đang tick cha có được vẽ lô SDĐ QH trên MapLibre không.
 * Ranh / HTKT độc lập — chỉ phụ thuộc tick cha + lớp «Quy hoạch sử dụng đất».
 */
export function schemeLotsWanted(projectOn, sddHidden) {
  return !!projectOn && !sddHidden;
}

/** Khóa lớp QH SDĐ trong state.hiddenProjectLayers. */
export const SDD_QH_KEY = 'su-dung-dat';
