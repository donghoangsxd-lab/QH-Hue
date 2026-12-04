// Pilot PMTiles cho năm đồ án QHPK ĐTM An Vân Dương (A–E). Mặc định bật.
// ?lotTiles=0 vẽ lại GeoJSON. ?lotTiles=lazy vẫn vẽ tile, file gốc chỉ tải khi bấm lô hoặc phân tích.
export const QHPK_TILE_SCHEMES = [
  { slug: 'qhpk-a-6cfacf24', name: 'QHPK Khu A - ĐTM An Vân Dương' },
  { slug: 'qhpk-dieu-chinh-quy-hoach-phan-khu-khu-b-thuoc-khu-do-thi-mo-943a92bb', name: 'QHPK Điều chỉnh quy hoạch phân khu, khu B thuộc khu đô thị mới An Vân Dương' },
  { slug: 'qhpk-dieu-chinh-quy-hoach-phan-khu-khu-c-do-thi-moi-an-van-d-d5c72b7d', name: 'QHPK Khu C - ĐTM An Vân Dương (2024)' },
  { slug: 'qhpk-d-do-thi-moi-an-van-duong-44e6f969', name: 'QHPK Khu D - An Vân Dương (2025)' },
  { slug: 'qhpk-e-do-thi-moi-an-van-duong-fcef7c2e', name: 'QHPK E - Đô thị mới An Vân Dương -' }
];
export const QHPK_TILE_SCHEME = QHPK_TILE_SCHEMES[0].name;
export const QHPK_TILE_SLUG = QHPK_TILE_SCHEMES[0].slug;
export const QHPK_TILE_LAYER = 'lots';
export const QHPK_TILE_MIN_Z = 13;
export const QHPK_TILE_MAX_Z = 16;
export const QHPK_TILE_EVENT = 'qh:qhpk-tiles';

const byName = new Map(QHPK_TILE_SCHEMES.map(s => [s.name, s]));

export function schemeByName(name) {
  return byName.get(String(name || '')) || null;
}

export function isQhpkTileFile(name) {
  return byName.has(String(name || ''));
}

function lotTilesQuery(search) {
  const raw = search == null
    ? (typeof location !== 'undefined' ? location.search : '')
    : String(search);
  return new URLSearchParams(raw).get('lotTiles');
}

export function qhpkTilesOn(search) {
  const q = lotTilesQuery(search);
  if (q == null || q === '') return true;
  if (/^lazy$/i.test(q)) return true;
  return !/^(0|off|false|no)$/i.test(q);
}

/** Tile bật, nhưng không tải su-dung-dat.json lúc mở đồ án. */
export function qhpkTilesLazy(search) {
  return qhpkTilesOn(search) && /^lazy$/i.test(lotTilesQuery(search) || '');
}

const paintedSlugs = new Set();
let painted = false;

export function markQhpkScheme(slug) {
  const id = String(slug || '');
  if (!id || paintedSlugs.has(id)) return;
  paintedSlugs.add(id);
  try { performance.mark(`qhpk-scheme-${id}`); } catch { /* không có Performance */ }
  markQhpkLotDraw();
}

/** Một lần mỗi phiên: mốc «lô đã vẽ» (đồ án tile đầu tiên). */
export function markQhpkLotDraw() {
  if (painted || typeof performance === 'undefined' || typeof performance.mark !== 'function') return;
  painted = true;
  try { performance.mark('qhpk-lot-draw'); } catch { /* đã có mốc */ }
}

/** schemes: [{ slug, name }] đang vẽ trên bản đồ m. */
export function noteQhpkTileMap(m, schemes) {
  if (!m || typeof document === 'undefined') return;
  const list = Array.isArray(schemes) ? schemes : [];
  document.dispatchEvent(new CustomEvent(QHPK_TILE_EVENT, { detail: { map: m, schemes: list } }));
}
