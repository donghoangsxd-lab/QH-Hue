// PMTiles lô QHPK. Mặc định lazy: mở cấp QHPK thì vẽ mọi đồ án có tile (ô tick sẵn).
// File gốc chỉ khi bấm lô hoặc phân tích. ?lotTiles=0 chỉ ranh, tick mới tải GeoJSON.
// ?lotTiles=1 tải file gốc lúc mở đúng đồ án đã tick, không bật sẵn cả cấp.
// Danh sách đồ án: qhpkTileIndex.js (đồ án lỗi build không có ở đó, vẫn GeoJSON).
import { QHPK_TILE_INDEX } from './qhpkTileIndex.js';
import { QHC_TILE_INDEX } from './qhcTileIndex.js';
import { QHCT_TILE_INDEX } from './qhctTileIndex.js';
import { dropSupersededSchemes } from './supersededSchemes.js';
// Đồ án bị hồ sơ mới thay thế (supersededSchemes.js) không vẽ / không liệt kê.
export const QHPK_TILE_SCHEMES = dropSupersededSchemes(QHPK_TILE_INDEX);
export const QHC_TILE_SCHEMES = QHC_TILE_INDEX;
export const QHCT_TILE_SCHEMES = QHCT_TILE_INDEX;
export const QHPK_TILE_SCHEME = QHPK_TILE_SCHEMES[0]?.name || '';
export const QHPK_TILE_SLUG = QHPK_TILE_SCHEMES[0]?.slug || '';
export const QHPK_TILE_LAYER = 'lots';
// Màu lô (hình đã giản) từ zoom thành phố. Hoa văn, rê chuột và popup giữ từ zoom 13.
export const QHPK_TILE_MIN_Z = 10;
export const QHPK_TILE_DETAIL_Z = 13;
export const QHPK_TILE_MAX_Z = 16;
export const QHPK_TILE_EVENT = 'qh:qhpk-tiles';

const byName = new Map(QHPK_TILE_SCHEMES.map(s => [s.name, s]));
const qhcByName = new Map(QHC_TILE_SCHEMES.map(s => [s.name, s]));
const qhctByName = new Map(QHCT_TILE_SCHEMES.map(s => [s.name, s]));
const bySlug = new Map([
  ...QHPK_TILE_SCHEMES.map(s => [s.slug, s]),
  ...QHC_TILE_SCHEMES.map(s => [s.slug, s]),
  ...QHCT_TILE_SCHEMES.map(s => [s.slug, s])
]);

export function schemeByName(name) {
  const id = String(name || '');
  return byName.get(id) || qhcByName.get(id) || qhctByName.get(id) || null;
}

export function schemeBySlug(slug) {
  return bySlug.get(String(slug || '')) || null;
}

function foldSchemeLabel(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\bkhu\s+vuc\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Tên đồ án trên panel (p.name) có thể là tên schemes.json («QHPK Khu B - ĐTM An Vân Dương»)
// khác tên tile («QHPK Điều chỉnh quy hoạch phân khu, khu B …») → tra theo slug đã đăng ký.
const aliasSlug = new Map();
export function registerQhpkTileAlias(name, slug) {
  const n = String(name || '').trim();
  const s = String(slug || '').trim();
  if (n && s) aliasSlug.set(n, s);
}

export function isQhpkTileFile(name) {
  const id = String(name || '');
  if (!id) return false;
  if (byName.has(id) || bySlug.has(id)) return true;
  const al = aliasSlug.get(id);
  if (al && bySlug.has(al)) return true;
  // Tên rút gọn / sổ tay («QHPK Thủy Thanh») khớp phần lõi tên tile («QHPK khu vực Thủy Thanh»).
  const fold = foldSchemeLabel(id);
  if (fold.length < 8) return false;
  let best = null;
  for (const s of QHPK_TILE_SCHEMES) {
    const n = foldSchemeLabel(s?.name);
    if (!n) continue;
    if (n === fold) return true;
    if (n.includes(fold) || fold.includes(n)) {
      if (!best || n.length > best.length) best = n;
    }
  }
  return !!best;
}

export function isQhcTileFile(name) {
  return qhcByName.has(String(name || ''));
}

export function isQhctTileFile(name) {
  return qhctByName.has(String(name || ''));
}

export function isPlanningTileFile(name) {
  return isQhpkTileFile(name) || isQhcTileFile(name) || isQhctTileFile(name);
}

export function tileRootOf(scheme) {
  return (scheme && scheme.root) || 'qhpk-pilot';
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

// Đồ án người dùng bỏ tick trong phiên. Rỗng = mọi đồ án có tile đang bật.
const lotsOff = new Set();

/** QHPK lazy: lô tile bật sẵn. ?lotTiles=0 và ?lotTiles=1 không dùng mặc định này. */
export function qhpkTileLotsDefault(name, search) {
  if (!qhpkTilesLazy(search) || !isQhpkTileFile(name)) return false;
  return !lotsOff.has(String(name || ''));
}

export function setQhpkTileLots(name, on) {
  const id = String(name || '');
  if (!id) return;
  if (on) lotsOff.delete(id);
  else lotsOff.add(id);
}

/** Cùng công tắc ?lotTiles= với QHPK: một lớp tile, QHC và QHCT. */
export const qhcTilesOn = qhpkTilesOn;
export const qhcTilesLazy = qhpkTilesLazy;
export const qhctTilesOn = qhpkTilesOn;
export const qhctTilesLazy = qhpkTilesLazy;

export function qhcTileLotsDefault(name, search) {
  if (!qhcTilesLazy(search) || !isQhcTileFile(name)) return false;
  return !lotsOff.has(String(name || ''));
}

export function qhctTileLotsDefault(name, search) {
  // QHCT vẫn tick mới hiện lô (ui-spec); không bật sẵn cả cấp như QHPK/QHC.
  if (!qhctTilesOn(search) || !isQhctTileFile(name)) return false;
  return false;
}

export const setQhcTileLots = setQhpkTileLots;
export const setQhctTileLots = setQhpkTileLots;

/** Đồ án QHC/QHCT có tile nhưng chưa có trong danh mục API: thêm dòng danh sách (bbox để bay tới). Không thêm đô thị trung tâm (dòng tĩnh). */
export function appendMissingQhcSchemes(list, tiles = QHC_TILE_SCHEMES) {
  const rows = Array.isArray(list) ? list.slice() : [];
  const has = (slug, name) => rows.some(p => p && (String(p.slug || '') === slug || String(p.tenQH || '') === name));
  (tiles || []).forEach((s) => {
    if (!s || s.center || has(s.slug, s.name)) return;
    rows.push({
      tenQH: s.name,
      slug: s.slug,
      tenRutGon: s.name,
      bbox: s.bbox,
      lands: 1,
      infra: 0,
      sheetOnly: false,
      dir: true,
      boundary: null
    });
  });
  return rows;
}

export function appendMissingQhctSchemes(list, tiles = QHCT_TILE_SCHEMES) {
  return appendMissingQhcSchemes(list, tiles);
}

export function clearQhpkTileLotsOff() {
  lotsOff.clear();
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
