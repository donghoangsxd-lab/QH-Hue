// PMTiles lô QHPK. Mặc định lazy: tile lúc mở, file gốc chỉ khi bấm lô hoặc phân tích.
// ?lotTiles=0 vẽ lại GeoJSON. ?lotTiles=1 tải file gốc ngay lúc mở (cùng tile).
// Danh sách đồ án: qhpkTileIndex.js (đồ án lỗi build không có ở đó, vẫn GeoJSON).
import { QHPK_TILE_INDEX } from './qhpkTileIndex.js';
export const QHPK_TILE_SCHEMES = QHPK_TILE_INDEX;
export const QHPK_TILE_SCHEME = QHPK_TILE_SCHEMES[0]?.name || '';
export const QHPK_TILE_SLUG = QHPK_TILE_SCHEMES[0]?.slug || '';
export const QHPK_TILE_LAYER = 'lots';
// Màu lô (hình đã giản) từ zoom thành phố. Hoa văn, rê chuột và popup giữ từ zoom 13.
export const QHPK_TILE_MIN_Z = 10;
export const QHPK_TILE_DETAIL_Z = 13;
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

/** Tile bật và không tải su-dung-dat.json lúc mở. Mặc định (không query) là lazy. */
export function qhpkTilesLazy(search) {
  if (!qhpkTilesOn(search)) return false;
  const q = lotTilesQuery(search);
  if (q == null || q === '' || /^lazy$/i.test(q)) return true;
  return false;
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
