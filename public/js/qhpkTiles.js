// Pilot PMTiles cho đúng một đồ án QHPK. Mặc định bật.
// Tắt lớp tile, vẽ lại GeoJSON như cũ: ?lotTiles=0
export const QHPK_TILE_SCHEME = 'QHPK Khu A - ĐTM An Vân Dương';
export const QHPK_TILE_SLUG = 'qhpk-a-6cfacf24';
export const QHPK_TILE_LAYER = 'lots';
export const QHPK_TILE_MIN_Z = 13;
export const QHPK_TILE_MAX_Z = 16;
export const QHPK_TILE_EVENT = 'qh:qhpk-tiles';

export function qhpkTilesOn(search) {
  const raw = search == null
    ? (typeof location !== 'undefined' ? location.search : '')
    : String(search);
  const q = new URLSearchParams(raw).get('lotTiles');
  if (q == null || q === '') return true;
  return !/^(0|off|false|no)$/i.test(q);
}

let painted = false;

/** Một lần mỗi phiên: mốc «lô đã vẽ» cho đo trước/sau. */
export function markQhpkLotDraw() {
  if (painted || typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  painted = true;
  try { performance.mark('qhpk-lot-draw'); } catch { /* đã có mốc */ }
}

/** Báo lớp tile bật/tắt trên một bản đồ. Gọi mỗi lần vẽ lại lô; lớp tile tự bỏ qua nếu không đổi. */
export function noteQhpkTileMap(m, on) {
  if (!m || typeof document === 'undefined') return;
  document.dispatchEvent(new CustomEvent(QHPK_TILE_EVENT, { detail: { map: m, on: !!on } }));
}
