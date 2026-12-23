/**
 * Lọc/xóa phép đo MapLibre (đường + vùng) khi tắt tool.
 * Tách pure để unit test — không đụng map.
 */

export function isMeasureTool(tool) {
  return tool === 'measure-distance' || tool === 'measure-area' || tool === 'measure-profile';
}

export function isMeasureItem(it) {
  if (!it) return false;
  if (it.kind === 'measure') return true;
  return String(it.tool || '').startsWith('measure');
}

/** Giữ sketch/nhà; bỏ mọi phép đo đã kết thúc. */
export function withoutMeasureItems(items) {
  return (items || []).filter((it) => !isMeasureItem(it));
}
