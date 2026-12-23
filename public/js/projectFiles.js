// Tải ranh lô theo đồ án: mở bản đồ chỉ có danh mục. File một đồ án tải khi bấm phóng tới (đồ án đang chọn, mọi zoom),
// khi tick đồ án QHC / QHCT / QHPK không có tile, hoặc khi bật «Đồ án đã lưu» (showLand) trong thẩm định.
// QHPK có PMTiles (mặc định lazy): lô vẽ từ tile, không tải file gốc lúc mở cấp. ?lotTiles=0 giữ chỉ ranh đến khi tick.
// Đang xem QHC / QHPK / QHCT thì không tải theo ngưỡng zoom hay ô «Ranh lô»: có ranh không đủ để mở nội.
// Đồ án thư mục (dir) đọc hien-trang.json + su-dung-dat.json. Đồ án file gộp cũ đọc projects/<slug>.json.
// Đồ án linked (QHC xã) đọc GeoJSON đã có qua linkedLots, ghép từ data/qhc-xa/catalog.json.
// QHC có PMTiles: tile chỉ lô QH. Hiện trạng (hien-trang) vẫn GeoJSON — bật/tắt bằng isLayerHidden,
// không gộp vào cùng file tile (lỗi #230 / sửa #240).
// Điểm chức năng chỉ dùng gợi tên lô lúc nhập, không tải / không vẽ (diem-chuc-nang.json cũ trên bucket bỏ qua).
// Đồ án chưa chuyển đọc qua API. URL bucket do máy chủ trả về (?v= phiên bản trong danh mục).
import { state } from './state.js';
import { geeApi } from './api.js';
import { planLevelOf } from './generalPlan.js';
import { SCHEME_ALIAS } from './facetStore.js';
import { isSupersededScheme } from './supersededSchemes.js';
import { schemeDetailOpen } from './schemeVisibility.js';
import { getLevel } from './mapLevel.js';
import { isLevelPair, sideOf } from './splitPair.js';
import { planMap } from './planMap.js';
import { SHELL_V } from './gbaVersion.js';
import { linkedAssetHref, mergeLinkedProjects, parcelsFromCollection } from './linkedLots.js';
import { isSchemeArchived } from './schemeValidity.js';
import {
  isQhpkTileFile, isQhcTileFile, isQhctTileFile, qhpkTileLotsDefault, qhcTileLotsDefault,
  qhpkTilesLazy, qhcTilesLazy, qhctTilesLazy, qhpkTilesOn, qhcTilesOn, qhctTilesOn,
  appendMissingQhcSchemes, appendMissingQhctSchemes,
  QHPK_TILE_SCHEMES, QHC_TILE_SCHEMES, QHCT_TILE_SCHEMES
} from './qhpkTiles.js';
import { sanitizeProjectCatalog } from './schemeOutlineSanitize.js';
import { displayNameForTenQH } from './soTayDisplay.js';
import { rebuildPlanKeysFromCatalog, canonicalTenQH, planKeyOf } from './planKey.js';
import { PHANLO_LAYER_KEY, PHANLO_LABEL, qhctPhanLoForEntry } from './qhctPhanLoCore.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


const CITY_NAME = 'Thành phố Huế';
// Tiến độ tải file đồ án (detail { done, total }; done = total là xong)
export const LOTS_PROGRESS_EVENT = 'qh:lots-progress';
const LOAD_CONCURRENCY = 4;
// Đang tải nhiều đồ án: vẽ dần phần đã có, tối đa 1 lần / khoảng này (vẽ lại toàn bộ lô khá nặng)
const PAINT_EVERY_MS = 600;

let minZoom = 15;
let getMap = () => null;
let lotZoom = () => minZoom;
let onChange = () => {};
let base = '';
let timer = null;
let seq = 0;
let lotsRev = 0;
let catalogInflight = null;
let wardTask = null;
export const lotsRevision = () => lotsRev;
function bumpLots() { lotsRev += 1; }
const force = new Set();
const cache = new Map();
const netCache = new Map();
const ward = { loaded: false, map: new Map(), lands: [] };

// zoom: ngưỡng lớp Đồ án; lotZoomFn: ngưỡng ranh lô công trình (thấp hơn khi chỉ bật vài nhóm, mapEngine.parcelMinZoom)
export function bindMap(fn, zoom, lotZoomFn) {
  getMap = fn;
  if (zoom) minZoom = zoom;
  if (lotZoomFn) lotZoom = lotZoomFn;
}

/** Ngưỡng «đang xem địa điểm» (viewFlow PLACE_ZOOM / QHC openLotsAtView). QHPK không tự mở lô theo ngưỡng này. */
export const PLACE_DETAIL_ZOOM = 14;

/**
 * QHPK chưa mở lô GeoJSON: không tải file gốc theo zoom.
 * PMTiles lazy vẽ lô riêng (schemeInteriorOn), không đi qua cờ này.
 * ?lotTiles=0: chỉ ranh cho đến khi tick (lotProjects).
 */
export function qhpkBoundaryOnly() {
  if (getLevel() !== 'qhpk' || !state.showProjects || wardScopeName()) return false;
  if (state.focusedProject || state.lotProjects.size > 0) return false;
  return true;
}

/**
 * Lô PMTiles đang vẽ (QHPK / QHC 1/10.000 lazy). Độc lập «Ranh giới quy hoạch»:
 * ranh mặc định tắt (applyDefaultRanhOff) nhưng SDĐ vẫn hiện → tick hàng vẫn checked.
 * QHCT không đi đường này (qhctTileLotsDefault luôn false; tick → schemeDetailOpen).
 */
function qhpkTilesDrawn(name) {
  if (isLevelPair() || state.focusedProject || isSchemeArchived(name)) return false;
  if (getLevel() === 'qhpk' && state.showProjects && qhpkTileLotsDefault(name)) return true;
  if (getLevel() === 'qhc10' && qhcTileLotsDefault(name)) return true;
  return false;
}

/** Lô đang vẽ. QHPK lazy: mọi đồ án có tile, trừ đồ án đã bỏ tick. Info chỉ đồ án đang xem. */
export function schemeInteriorOn(name) {
  if (!name || state.hiddenProjects.has(name)) return false;
  if (state.focusedProject) {
    return schemeDetailOpen(name, state.focusedProject, state.lotProjects, state.hiddenProjects);
  }
  if (qhpkTilesDrawn(name)) return true;
  return schemeDetailOpen(name, null, state.lotProjects, state.hiddenProjects);
}

function parcelLayerOn(zoom) {
  const byZoom = state.showProjects && zoom >= minZoom && !qhpkBoundaryOnly();
  return (state.showParcels && zoom >= lotZoom()) || byZoom;
}
export function onChangeLots(fn) { onChange = fn; }

// Mỗi cấp đồ án theo ô lớp của cấp đó: QHC → QHC 1/10.000, QHCT → QHCT 1/500, còn lại theo lớp QHPK 1/2.000
// (chk_projects). Xem QHPK thì đồ án QHC / QHCT tắt cả ranh lẫn lô, trừ khi bật thêm ô lớp cấp đó để so sánh
const KIND_CHK = { QHC: 'chk_qhc10', QHCT: 'chk_qhct' };
const kindMemo = new Map();
function kindOf(name) {
  const key = String(name || '');
  if (!kindMemo.has(key)) kindMemo.set(key, planLevelOf(key));
  return kindMemo.get(key);
}
/** Ô lớp riêng của cấp đồ án (QHC / QHCT); đồ án QHPK → null (theo lớp Quy hoạch) */
export const kindChkOf = (name) => KIND_CHK[kindOf(name)] || null;

/** Cấp của đồ án đang bật trên bản đồ */
export function kindOn(name) {
  const id = kindChkOf(name);
  return id ? !!document.getElementById(id)?.checked : state.showProjects;
}

/** Lô / ranh của đồ án (Ten_QH) được vẽ: không bị ẩn và cấp đang bật */
export const lotShown = (name) => !state.hiddenProjects.has(name) && kindOn(name);

/** Đồ án hiện trên bản đồ */
export const projectShown = (name) => !!name && lotShown(name);

/** Đồ án đang chọn còn hiện trên bản đồ → Ten_QH, không thì null */
export function focusedProjectName() {
  const name = state.focusedProject;
  return projectShown(name) ? name : null;
}

/** Phường đang chọn khi lớp Quy hoạch bật → vẽ toàn bộ lô trong phường ở mọi zoom; toàn TP / lớp tắt → null */
export function wardScopeName() {
  const w = state.selectedWard;
  return state.showProjects && w && w !== CITY_NAME ? w : null;
}

// QHC 1/10.000, không so sánh hai cấp: lô chỉ đồ án đang mở, hoặc các đồ án cùng lần tra cứu nhiều đồ án.
function qhcPeerLots(name) {
  const focus = state.focusedProject;
  if (!focus || focus === name || state.lotProjects.size <= 1) return false;
  if (!state.lotProjects.has(name) || !state.lotProjects.has(focus)) return false;
  return planLevelOf(focus) === 'QHC' && planLevelOf(name) === 'QHC';
}

/** Lô của đồ án name được vẽ. QHC / QHCT: chỉ đồ án đang chọn hoặc đang tick.
 *  QHPK lazy: mọi đồ án có tile (ô tick sẵn, qhpkTileLotsDefault). Chọn phường: chỉ khi tick.
 *  ?lotTiles=0: chỉ khi tick. Có ranh không đủ để tải GeoJSON. */
export function projectLotsDrawn(name) {
  if (!name) return false;
  if (!isLevelPair()) {
    const level = getLevel();
    const kind = planLevelOf(name);
    if (level === 'qhc10' || level === 'qhct' || level === 'qhpk') {
      if (level === 'qhc10' && kind === 'QHC') {
        if (!lotShown(name)) return false;
        if (qhcTilesLazy() && isQhcTileFile(name) && !wardScopeName()) return schemeInteriorOn(name);
        // Tick lô phẳng hoặc đang info: hiện lô; qhcPeerLots giữ tra cứu nhiều đồ án.
        return name === state.focusedProject
          || state.lotProjects.has(name)
          || qhcPeerLots(name);
      }
      if (level === 'qhct' && kind === 'QHCT') return schemeInteriorOn(name) && lotShown(name);
      if (level === 'qhpk' && kind === 'QHPK') {
        if (wardScopeName() || !qhpkTilesOn()) {
          if (state.hiddenProjects.has(name)) return false;
          return schemeDetailOpen(name, state.focusedProject, state.lotProjects, state.hiddenProjects);
        }
        return schemeInteriorOn(name);
      }
      return false;
    }
  }
  if (wardScopeName()) return lotShown(name);
  const map = getMap();
  if (state.showProjects && map && map.getZoom() >= minZoom) return lotShown(name);
  return name === focusedProjectName();
}

/** Đồ án (mục danh mục) có phần nằm trong phường (danh mục ghi sẵn các phường giao ranh) */
export const inWard = (entry, wardName) => Array.isArray(entry?.wards) && entry.wards.includes(wardName);

function intersects(bbox, bounds) {
  return bbox[0] <= bounds.getEast() && bbox[2] >= bounds.getWest()
    && bbox[1] <= bounds.getNorth() && bbox[3] >= bounds.getSouth();
}

function wanted() {
  const map = getMap();
  if (!map) return [];
  const zoom = map.getZoom();
  let bounds = map.getBounds().pad(0.15);
  if (isLevelPair() && planMap) {
    try { bounds = bounds.extend(planMap.getBounds()); } catch (e) { /* bản đồ kia chưa có kích thước */ }
  }
  // Đồ án hết hiệu lực: chỉ tải lô khi đang mở (focus) hoặc force từ nhóm Lưu trữ.
  const allowArchived = (tenQH) => {
    if (!isSchemeArchived(tenQH)) return true;
    const focus = focusedProjectName();
    return tenQH === focus || force.has(tenQH);
  };
  if (isLevelPair() && zoom >= minZoom) {
    const want = new Set([map, planMap].map(m => ({ qhc10: 'QHC', qhpk: 'QHPK', qhct: 'QHCT' }[sideOf(m)])).filter(Boolean));
    return state.projectCatalog.filter(p => {
      if (!p || !p.tenQH || p.sheetOnly || !want.has(planLevelOf(p.tenQH))) return false;
      if (!allowArchived(p.tenQH)) return false;
      if (!schemeInteriorOn(p.tenQH)) return false;
      if (!p.bbox) return true;
      return intersects(p.bbox, bounds);
    });
  }
  const layerOn = parcelLayerOn(zoom) || state.showLand;
  const focus = focusedProjectName();
  const wardName = wardScopeName();
  return state.projectCatalog.filter(p => {
    if (!p || !p.tenQH || p.sheetOnly) return false;
    if (!allowArchived(p.tenQH) && p.tenQH !== focus && !force.has(p.tenQH)) return false;
    if (force.has(p.tenQH)) return state.showLand || !state.hiddenProjects.has(p.tenQH);
    if (p.tenQH === focus) return true;
    if (!isLevelPair()) {
      const level = getLevel();
      const kind = planLevelOf(p.tenQH);
      if (level === 'qhc10' || level === 'qhct' || level === 'qhpk') {
        if (state.showLand) return !p.bbox || intersects(p.bbox, bounds);
        if (level === 'qhc10' && kind === 'QHC') return qhcPeerLots(p.tenQH) && lotShown(p.tenQH);
        if (level === 'qhct' && kind === 'QHCT') {
          // PMTiles khi đã tick: không xếp GeoJSON QH vào hàng tải.
          if (qhctTilesOn() && isQhctTileFile(p.tenQH)) return false;
          return schemeInteriorOn(p.tenQH) && lotShown(p.tenQH);
        }
        if (level === 'qhpk' && kind === 'QHPK') {
          // Lazy: lô lấy từ PMTiles. Không xếp file gốc vào hàng tải (tránh ~47 MB).
          if (qhpkTilesLazy() && isQhpkTileFile(p.tenQH)) return false;
          if (qhcTilesLazy() && isQhcTileFile(p.tenQH)) return false;
          return schemeInteriorOn(p.tenQH);
        }
        return false;
      }
    }
    if (wardName && inWard(p, wardName) && lotShown(p.tenQH)) return true;
    if (!layerOn) return false;
    if (!state.showLand && state.showProjects && !lotShown(p.tenQH)) return false;
    if (!p.bbox) return !!state.showLand;
    return intersects(p.bbox, bounds);
  });
}

// Lô công trình theo phường: theo nút Ranh lô / lớp Đồ án, từ ngưỡng zoom
function wardLotsOn() {
  const map = getMap();
  return !!map && (parcelLayerOn(map.getZoom()) || !!wardScopeName());
}

// Lô đất cũ chưa gắn đồ án: như lô đất đồ án (showLand mọi zoom, lớp Đồ án từ ngưỡng zoom hoặc đang chọn phường)
function wardLandsOn() {
  const map = getMap();
  if (!map) return false;
  if (state.showLand || wardScopeName()) return true;
  return state.showProjects && map.getZoom() >= minZoom && !qhpkBoundaryOnly();
}

function wantsWard() {
  return wardLotsOn() || wardLandsOn();
}

// Diện tích ranh tổng (m²) theo danh mục, để vẽ đồ án lớn dưới, đồ án nhỏ lồng bên trong nằm trên.
// Đồ án chưa có ranh và lô phường (không thuộc đồ án) → Infinity (dưới cùng).
let entryIndex = { catalog: null, byName: new Map() };
const boundaryArea = new WeakMap();
export function projectAreaOf(tenQH) {
  if (entryIndex.catalog !== state.projectCatalog) {
    entryIndex = { catalog: state.projectCatalog, byName: new Map((state.projectCatalog || []).filter(p => p && p.tenQH).map(p => [p.tenQH, p])) };
  }
  const g = tenQH ? entryIndex.byName.get(tenQH)?.boundary : null;
  if (!g || typeof turf === 'undefined') return Infinity;
  if (!boundaryArea.has(g)) {
    let area = Infinity;
    try { area = geodesicAreaM2(turf.feature(g)); } catch (e) { /* ranh lỗi: coi như chưa có */ }
    boundaryArea.set(g, area);
  }
  return boundaryArea.get(g);
}

/** So sánh để sort: đồ án diện tích lớn trước (vẽ trước = nằm dưới) */
export function byProjectAreaDesc(a, b) {
  const x = projectAreaOf(a);
  const y = projectAreaOf(b);
  return x === y ? 0 : x < y ? 1 : -1;
}

// Lớp sử dụng đất + ranh. Bản vẽ hạ tầng (NET_LAYERS) là file riêng projects/<slug>/<key>.json, bật/tắt bổ trợ lớp đất.
// UI ẩn slot net trống khi catalog đã có cùng ngành (projectLayer.catalogCoversNet).
// Không gồm ht-dat-hoso, qh-dat-hoso, ranh-hoso: file cũ, không bật thành lớp. Form nhập ghi su-dung-dat, hien-trang, ranh-gioi.
// Mỗi lớp = 1 file. Khớp LAYER_ROLES / NET_ROLES trong services/projectStore.js.
export const NET_LAYERS = [
  { key: 'ht-giao-thong', phase: 'HT', group: 'giao-thong', label: 'Giao thông', color: '#fbbf24' },
  { key: 'qh-giao-thong', phase: 'QH', group: 'giao-thong', label: 'Quy hoạch giao thông', color: '#f59e0b' },
  { key: 'ht-cap-nuoc', phase: 'HT', group: 'cap-nuoc', label: 'Cấp nước', color: '#38bdf8' },
  { key: 'qh-cap-nuoc', phase: 'QH', group: 'cap-nuoc', label: 'Quy hoạch cấp nước', color: '#0284c7' },
  { key: 'ht-thoat-nuoc', phase: 'HT', group: 'thoat-nuoc', label: 'Thoát nước', color: '#2dd4bf' },
  { key: 'qh-thoat-nuoc', phase: 'QH', group: 'thoat-nuoc', label: 'Quy hoạch thoát nước', color: '#0f766e' },
  { key: 'ht-cap-dien', phase: 'HT', group: 'cap-dien', label: 'Cấp điện', color: '#e879f9' },
  { key: 'qh-cap-dien', phase: 'QH', group: 'cap-dien', label: 'Quy hoạch cấp điện', color: '#a21caf' },
  { key: 'ht-san-nen', phase: 'HT', group: 'san-nen', label: 'San nền và thoát nước mưa', color: '#86efac' },
  { key: 'qh-san-nen', phase: 'QH', group: 'san-nen', label: 'Quy hoạch san nền và thoát nước mưa', color: '#16a34a' },
  { key: 'ht-thoat-thai', phase: 'HT', group: 'thoat-thai', label: 'Thoát nước thải', color: '#67e8f9' },
  { key: 'qh-thoat-thai', phase: 'QH', group: 'thoat-thai', label: 'Quy hoạch thoát nước thải', color: '#0e7490' },
  { key: 'ht-chat-thai', phase: 'HT', group: 'chat-thai', label: 'Chất thải rắn và nghĩa trang', color: '#fdba74' },
  { key: 'qh-chat-thai', phase: 'QH', group: 'chat-thai', label: 'Quy hoạch chất thải rắn và nghĩa trang', color: '#c2410c' },
  { key: 'ht-vien-thong', phase: 'HT', group: 'vien-thong', label: 'Thông tin liên lạc', color: '#c4b5fd' },
  { key: 'qh-vien-thong', phase: 'QH', group: 'vien-thong', label: 'Quy hoạch thông tin liên lạc', color: '#6d28d9' }
];
export const PROJECT_LAYERS = [
  { key: 'su-dung-dat', phase: 'QH', kind: 'lots', label: 'Quy hoạch sử dụng đất', color: '#fb923c' },
  { key: 'ranh-gioi', phase: 'QH', kind: 'boundary', label: 'Ranh giới quy hoạch', color: '#e879f9' },
  { key: 'hien-trang', phase: 'HT', kind: 'lots', label: 'Hiện trạng sử dụng đất', color: '#22d3ee' },
  ...NET_LAYERS.map(d => ({ ...d, kind: 'net' }))
];
const LOT_LAYER = { HT: 'hien-trang', QH: 'su-dung-dat' };

/** Pack tĩnh trong repo (Worker phục vụ /data/…) — fallback khi GCS/API không có HT. */
const QHC_STATIC_PACK = {
  'qhc-chan-may-lang-co-a44cfad0': 'data/qhc-chan-may',
  'qhc-tt-phu-loc-19e96a86': 'data/qhc-phu-loc',
  'qhc-do-thi-moi-vinh-hung-8899f27b': 'data/qhc-vinh-hung',
  'qhc-xa-huong-huu-cb7f4149': 'data/qhc-huong-huu'
};

function tilePaintsQh(tenQH) {
  if (!tenQH) return false;
  if (qhcTilesOn() && isQhcTileFile(tenQH) && projectLotsDrawn(tenQH)) return true;
  if (qhctTilesOn() && isQhctTileFile(tenQH) && projectLotsDrawn(tenQH)) return true;
  if (qhpkTilesOn() && isQhpkTileFile(tenQH) && projectLotsDrawn(tenQH)) return true;
  return false;
}

function wantsHtLots(tenQH) {
  return !!tenQH && !isLayerHidden(tenQH, LOT_LAYER.HT);
}

// Danh sách đồ án (projectLayer) → bảng thông tin 1 đồ án (projectReview), detail = tenQH
export const PROJECT_INFO_EVENT = 'qh:project-info';
/** Bấm lô khi đang info → thoát mask/brief, giữ lô (chế độ phẳng). detail = tenQH của lô. */
export const PROJECT_TO_LOTS_EVENT = 'qh:project-to-lots';
/** Trước khi mở thẻ lô: cancelable; đang info mà điểm thuộc đồ án khác → preventDefault + trySwitch. detail = { latlng }. */
export const LOT_CLICK_EVENT = 'qh:lot-click';

export const layerKey = (tenQH, key) => `${tenQH}|${key}`;
export const isLayerHidden = (tenQH, key) => state.hiddenProjectLayers.has(layerKey(tenQH, key));
export const isNetOn = (tenQH, key) => state.shownProjectNets.has(layerKey(tenQH, key));

const NET_GEOM = new Set(['Point', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']);
const QUY_MO_RE = /quy\s*mo|duong\s*kinh|tiet\s*dien|^dn$|width|diameter/i;
const CONG_SUAT_RE = /cong\s*suat|capacity/i;
const LOAI_RE = /^(loai|type|layer|ten\s*lop)$/i;
const CAP_DUONG_RE = /cap\s*hang\s*duong|cap\s*duong|cap\s*hang\s*cong\s*trinh|^caphangduongbo$|^caphangduongsat$|^caphangcongtrinh$/i;
const LO_GIOI_RE = /^lo\s*gioi$|^logioi$/i;
const MAT_CAT_RE = /^mat\s*cat$|^matcat$|ky\s*hieu\s*mat\s*cat|^kyhieumatcat$|loai\s*mat\s*cat|^loaimatcat$/i;

function clipProp(props, re, n) {
  const key = Object.keys(props).find(k => re.test(String(k).replace(/[_-]+/g, ' ')));
  const v = key == null || props[key] == null ? '' : String(props[key]).trim();
  return v.slice(0, n);
}

/** GeoJSON WGS84 (FeatureCollection) → đối tượng điểm/đường/vùng để ghi lớp bản vẽ hạ tầng của đồ án */
export function netFeaturesFromText(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error('File JSON lỗi cú pháp.'); }
  const features = data && data.type === 'FeatureCollection' ? data.features
    : data && data.type === 'Feature' ? [data]
    : data && NET_GEOM.has(data.type) ? [{ type: 'Feature', properties: {}, geometry: data }]
    : null;
  if (!Array.isArray(features)) throw new Error('Cần GeoJSON (FeatureCollection) gồm điểm, đường hoặc vùng.');
  const out = [];
  features.forEach(f => {
    const g = f && f.geometry;
    if (!g || !NET_GEOM.has(g.type)) return;
    const props = f.properties && typeof f.properties === 'object' ? f.properties : {};
    const nameKey = Object.keys(props).find(k => /^(ten\s*duong|tenduong)$/i.test(String(k).replace(/[_-]+/g, ' ')))
      || Object.keys(props).find(k => /^(ten\s*cong\s*trinh|tencongtrinh)$/i.test(String(k).replace(/[_-]+/g, ' ')))
      || Object.keys(props).find(k => /^(ten|name)$/i.test(String(k).replace(/[_-]+/g, ' ')));
    const row = {
      name: nameKey ? String(props[nameKey] || '').trim().slice(0, 120) : '',
      geometry: g,
      props: {
        quyMo: clipProp(props, QUY_MO_RE, 40),
        congSuat: clipProp(props, CONG_SUAT_RE, 40),
        loai: clipProp(props, LOAI_RE, 80),
        capDuong: clipProp(props, CAP_DUONG_RE, 80),
        loGioi: clipProp(props, LO_GIOI_RE, 40),
        matCat: clipProp(props, MAT_CAT_RE, 80)
      }
    };
    ['scheme', 'level', 'sector', 'kind', 'areaType', 'areaCode', 'areaParent', 'step', 'nhan'].forEach(key => {
      const v = props[key] == null ? '' : String(props[key]).trim().slice(0, key === 'scheme' || key === 'nhan' ? 120 : 40);
      if (v) row.props[key] = v;
    });
    out.push(row);
  });
  if (!out.length) throw new Error('Không có điểm, đường hoặc vùng trong file.');
  if (out.length > 4000) throw new Error('File nhiều hơn 4000 đối tượng.');
  return out;
}

async function fetchNet(entry, key) {
  if (!base || !entry || !entry.slug) return [];
  const cacheKey = layerKey(entry.tenQH, key);
  const hit = netCache.get(cacheKey);
  if (hit && hit.saved === (entry.saved || 0)) return hit.features;
  const res = await fetch(`${base}${entry.slug}/${key}.json?v=${entry.saved || 0}`);
  if (res.status === 404) {
    netCache.set(cacheKey, { saved: entry.saved || 0, features: [] });
    return [];
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const features = Array.isArray(data.features) ? data.features : [];
  netCache.set(cacheKey, { saved: entry.saved || 0, features });
  return features;
}

async function loadVisibleNets(entry) {
  const counts = entry && entry.nets;
  if (!counts || !base || !entry.slug) return;
  const jobs = NET_LAYERS.filter(d => Number(counts[d.key]) > 0 && isNetOn(entry.tenQH, d.key));
  await Promise.all(jobs.map(d => fetchNet(entry, d.key).catch(err => {
    console.warn(`Không tải bản vẽ ${d.key} của «${entry.tenQH}»:`, err);
  })));
}

function composeNets() {
  const out = [];
  const seen = new Set();
  wanted().forEach(entry => {
    if (!entry || seen.has(entry.tenQH)) return;
    seen.add(entry.tenQH);
    NET_LAYERS.forEach(def => {
      if (!isNetOn(entry.tenQH, def.key)) return;
      const hit = netCache.get(layerKey(entry.tenQH, def.key));
      if (!hit || !hit.features.length) return;
      hit.features.forEach(f => {
        if (!f || !f.geometry) return;
        out.push({
          file: entry.tenQH, phase: def.phase, key: def.key, color: def.color, label: def.label,
          name: f.name || '', props: f.props || {}, geometry: f.geometry
        });
      });
    });
  });
  state.projectNets = out;
}

/** Bật lớp bản vẽ: tải file nếu chưa có rồi vẽ lại */
export async function ensureProjectNet(tenQH, key) {
  const entry = state.projectCatalog.find(p => p && p.tenQH === tenQH && !p.sheetOnly);
  if (!entry || !NET_LAYERS.some(d => d.key === key)) return;
  await fetchNet(entry, key);
  composeNow();
  onChange();
}

/** Admin vừa ghi bản vẽ: cập nhật số đếm, bỏ bộ nhớ file để lần tải sau lấy bản trên bucket */
export function noteNetSaved(tenQH, key, saved, count) {
  const entry = state.projectCatalog.find(p => p && p.tenQH === tenQH);
  if (entry) {
    if (saved) entry.saved = saved;
    const nets = { ...(entry.nets || {}) };
    if (count > 0) nets[key] = count;
    else delete nets[key];
    entry.nets = nets;
  }
  const row = cache.get(tenQH);
  if (row && saved) row.saved = saved;
  netCache.delete(layerKey(tenQH, key));
}

// GCS từ localhost có thể treo (không CORS) và không bao giờ rơi xuống API. Trần ngắn rồi fetchEntry hỏi API.
const ROLE_FETCH_MS = 8000;

async function fetchRole(entry, role) {
  const res = await fetch(`${base}${entry.slug}/${role}.json?v=${entry.saved || 0}`, {
    signal: AbortSignal.timeout(ROLE_FETCH_MS)
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchStaticRole(slug, role) {
  const dir = QHC_STATIC_PACK[String(slug || '')];
  if (!dir) return null;
  const file = `${dir}/${role}.project.json`;
  const res = await fetch(linkedAssetHref(file, SHELL_V), { signal: AbortSignal.timeout(ROLE_FETCH_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function withPhase(parcels, phase) {
  const want = phase === 'HT' ? 'HT' : 'QH';
  return (parcels || []).filter((p) => p && p.geometry).map((p) => (
    p.phase === want ? p : { ...p, phase: want }
  ));
}

/** Chỉ lô hiện trạng — nguồn linked / pack tĩnh / GCS role / GeoJSON chuyên ngành. */
// Lớp «Hiện trạng sử dụng đất» trong catalog chuyên ngành (data/chuyen-nganh/index.json) theo slug đồ án.
// Nhiều QHPK/QHCT chỉ có HT ở đây (file GCS chuyen-nganh/v1/… hoặc projects/<slug>/hien-trang.json),
// không có projects/<slug>/hien-trang.json và tên file không phải hien-trang-su-dung-dat.geojson.
let cnHtIndexJob = null;
function cnHtIndex() {
  if (!cnHtIndexJob) {
    cnHtIndexJob = fetch(linkedAssetHref('data/chuyen-nganh/index.json', SHELL_V), { signal: AbortSignal.timeout(ROLE_FETCH_MS) })
      .then(res => (res.ok ? res.json() : null))
      .then(doc => {
        const list = Array.isArray(doc) ? doc : doc && Array.isArray(doc.layers) ? doc.layers : [];
        const by = new Map();
        list.forEach(l => {
          if (!l || !l.file || l.status !== 'hien-trang' || l.sector !== 'sdd') return;
          if (!/Polygon/.test(l.geomType || '')) return;
          const label = String(l.name || '').normalize('NFC').toLowerCase();
          if (!/sử dụng đất|sử dụng đât/.test(label)) return;
          if (!by.has(l.scheme)) by.set(l.scheme, []);
          by.get(l.scheme).push(l);
        });
        by.forEach(rows => rows.sort((a, b) => (Number(b.featureCount) || 0) - (Number(a.featureCount) || 0)));
        return by;
      })
      .catch(err => { cnHtIndexJob = null; console.warn('Catalog chuyên ngành HT lỗi:', err); return new Map(); });
  }
  return cnHtIndexJob;
}

async function loadHtFromChuyenNganhIndex(entry) {
  if (!entry || !entry.slug) return [];
  const by = await cnHtIndex();
  const rows = by.get(entry.slug) || [];
  for (const l of rows) {
    try {
      const res = await fetch(linkedAssetHref(l.file, SHELL_V), { signal: AbortSignal.timeout(ROLE_FETCH_MS) });
      if (!res.ok) continue;
      const doc = await res.json();
      const out = Array.isArray(doc && doc.parcels)
        ? withPhase(doc.parcels, 'HT')
        : parcelsFromCollection(doc, 'HT');
      if (out.length) return out;
    } catch (err) {
      console.warn(`Chuyên ngành HT «${entry.tenQH}» (${l.file}) lỗi:`, err);
    }
  }
  return [];
}

async function loadHtParcels(entry) {
  if (!entry) return [];
  if (entry.linked && entry.linkedLots && entry.linkedLots[LOT_LAYER.HT]) {
    const file = entry.linkedLots[LOT_LAYER.HT];
    const res = await fetch(linkedAssetHref(file, SHELL_V), { signal: AbortSignal.timeout(ROLE_FETCH_MS) });
    if (res.ok) return parcelsFromCollection(await res.json(), 'HT');
  }
  try {
    const pack = await fetchStaticRole(entry.slug, LOT_LAYER.HT);
    if (pack && Array.isArray(pack.parcels) && pack.parcels.length) {
      return withPhase(pack.parcels, 'HT');
    }
  } catch (err) {
    console.warn(`Pack tĩnh HT «${entry.tenQH}» lỗi:`, err);
  }
  if (!entry.legacy && entry.slug && base && entry.dir) {
    try {
      const ht = await fetchRole(entry, LOT_LAYER.HT);
      if (ht && Array.isArray(ht.parcels) && ht.parcels.length) return withPhase(ht.parcels, 'HT');
    } catch (err) {
      console.warn(`GCS HT «${entry.tenQH}» lỗi:`, err);
    }
  }
  // QHC xã: GeoJSON chuyên ngành sdd/hien-trang (symlink public/data/chuyen-nganh/…).
  if (entry.slug) {
    try {
      const file = `data/chuyen-nganh/${entry.slug}/sdd/hien-trang/hien-trang-su-dung-dat.geojson`;
      const res = await fetch(linkedAssetHref(file, SHELL_V), { signal: AbortSignal.timeout(ROLE_FETCH_MS) });
      if (res.ok) {
        const rows = parcelsFromCollection(await res.json(), 'HT');
        if (rows.length) return rows;
      }
    } catch (err) {
      console.warn(`Chuyên ngành HT «${entry.tenQH}» lỗi:`, err);
    }
  }
  // Còn lại: lớp HT SDĐ ghi trong catalog chuyên ngành (đường dẫn thật, kể cả GCS / tên file khác).
  return loadHtFromChuyenNganhIndex(entry);
}

async function loadDir(entry) {
  const [ht, qh] = await Promise.all([fetchRole(entry, LOT_LAYER.HT), fetchRole(entry, LOT_LAYER.QH)]);
  return { parcels: [...((ht && ht.parcels) || []), ...((qh && qh.parcels) || [])] };
}

function isFresh(entry) {
  const prev = cache.get(entry.tenQH);
  if (!prev || prev.saved !== (entry.saved || 0) || prev.legacy !== !!entry.legacy || !Array.isArray(prev.parcels)) {
    return false;
  }
  if (!prev.deferred) return true;
  // Stub PMTiles (chưa/không nạp HT): coi là tươi khi lớp hiện trạng đang tắt — tránh syncLots tải lại mãi.
  const tiled = (qhcTilesLazy() && isQhcTileFile(entry.tenQH))
    || (qhpkTilesLazy() && isQhpkTileFile(entry.tenQH))
    || (qhctTilesOn() && isQhctTileFile(entry.tenQH));
  return tiled && !wantsHtLots(entry.tenQH);
}

// Cùng 1 file đang tải (bấm đồ án = vẽ lô + mở bảng thông tin) thì dùng chung 1 lần tải
const inflight = new Map();
function loadEntry(entry, opts = {}) {
  if (!opts.force && isFresh(entry)) return Promise.resolve(cache.get(entry.tenQH));
  const key = `${entry.tenQH}|${entry.saved || 0}|${!!entry.legacy}|${entry.linked ? 'link' : ''}|${opts.force ? 'f' : ''}`;
  if (!inflight.has(key)) inflight.set(key, fetchEntry(entry, opts).finally(() => inflight.delete(key)));
  return inflight.get(key);
}

async function parcelsFromLinked(entry) {
  const lots = entry.linkedLots || {};
  const jobs = [['hien-trang', 'HT'], ['su-dung-dat', 'QH']];
  const parts = await Promise.all(jobs.map(async ([key, phase]) => {
    const file = lots[key];
    if (!file) return [];
    const res = await fetch(linkedAssetHref(file, SHELL_V));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parcelsFromCollection(await res.json(), phase);
  }));
  return parts.flat();
}

async function fetchEntry(entry, opts = {}) {
  const tiledQhc = qhcTilesLazy() && isQhcTileFile(entry.tenQH);
  const tiledQhpk = qhpkTilesLazy() && isQhpkTileFile(entry.tenQH);
  const tiledQhct = qhctTilesOn() && isQhctTileFile(entry.tenQH);
  if (!opts.force && (tiledQhc || tiledQhpk || tiledQhct)) {
    const cur = cache.get(entry.tenQH);
    // Tile chỉ tô QH. Hiện trạng vẫn GeoJSON khi lớp HT đang bật (QHC / QHCT / QHPK).
    if ((tiledQhc || tiledQhct || tiledQhpk) && wantsHtLots(entry.tenQH)) {
      if (cur && !cur.deferred && cur.htLoaded) return cur;
      const ht = await loadHtParcels(entry);
      const row = {
        saved: entry.saved || 0,
        legacy: !!entry.legacy,
        parcels: ht,
        deferred: false,
        htLoaded: true,
        htOnly: true
      };
      cache.set(entry.tenQH, row);
      return row;
    }
    if (cur && !cur.deferred) return cur;
    const row = { saved: entry.saved || 0, legacy: !!entry.legacy, parcels: [], deferred: true };
    cache.set(entry.tenQH, row);
    return row;
  }
  if (entry.linked && entry.linkedLots) {
    const row = { saved: entry.saved || 0, legacy: false, parcels: await parcelsFromLinked(entry) };
    cache.set(entry.tenQH, row);
    return row;
  }
  if (!entry.legacy && entry.slug && base && entry.dir) {
    try {
      const row = { saved: entry.saved || 0, legacy: false, ...(await loadDir(entry)) };
      cache.set(entry.tenQH, row);
      await loadVisibleNets(entry);
      return row;
    } catch (err) {
      console.warn(`Đọc thư mục đồ án «${entry.tenQH}» lỗi, hỏi qua API:`, err);
    }
  }
  if (!entry.legacy && entry.slug && base && !entry.dir) {
    try {
      const res = await fetch(`${base}${entry.slug}.json?v=${entry.saved || 0}`, {
        signal: AbortSignal.timeout(ROLE_FETCH_MS)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const row = { saved: entry.saved || 0, legacy: false, parcels: data.parcels || [] };
      cache.set(entry.tenQH, row);
      return row;
    } catch (err) {
      console.warn(`Đọc thẳng file đồ án «${entry.tenQH}» lỗi, hỏi qua API:`, err);
    }
  }
  const q = entry.legacy
    ? `action=getProjectLots&project=${encodeURIComponent(entry.tenQH)}`
    : `action=getProjectLots&slug=${encodeURIComponent(entry.slug || '')}`;
  const res = await fetch(geeApi(q));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `HTTP ${res.status}`);
  const row = { saved: entry.saved || 0, legacy: !!entry.legacy, parcels: data.parcels || [] };
  cache.set(entry.tenQH, row);
  return row;
}

async function ensureWard(always = false) {
  if (ward.loaded || (!always && !wantsWard())) return;
  if (!wardTask) wardTask = loadWard().finally(() => { wardTask = null; });
  await wardTask;
}

async function loadWard() {
  const res = await fetch(geeApi('action=getWardParcels'));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const next = new Map();
  (data.parcels || []).forEach(p => {
    if (!p || !p.id || !p.geometry) return;
    const phase = p.phase === 'QH' ? 'QH' : 'HT';
    next.set(`${phase}|${p.id}`, { geometry: p.geometry, layer: p.layer || '', file: '' });
  });
  ward.map = next;
  ward.lands = (data.lands || []).filter(p => p && p.id && p.geometry)
    .map(p => ({ ...p, file: '', phase: p.phase === 'QH' ? 'QH' : 'HT' }));
  ward.loaded = true;
}

async function pool(list, n, fn) {
  const queue = list.slice();
  const runners = Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  });
  await Promise.all(runners);
}

export function composeNow() {
  bumpLots();
  const next = new Map(ward.loaded && wardLotsOn() ? ward.map : []);
  const lands = ward.loaded && wardLandsOn() ? ward.lands.slice() : [];
  const infra = [];
  wanted().forEach(entry => {
    const got = cache.get(entry.tenQH);
    if (!got) return;
    const off = { HT: isLayerHidden(entry.tenQH, LOT_LAYER.HT), QH: isLayerHidden(entry.tenQH, LOT_LAYER.QH) };
    const skipQhGeo = tilePaintsQh(entry.tenQH);
    got.parcels.forEach(p => {
      if (!p || !p.geometry || !p.id) return;
      const phase = p.phase === 'QH' ? 'QH' : 'HT';
      if (off[phase]) return;
      // Tile đã vẽ QH — không chồng GeoJSON QH (HT vẫn từ GeoJSON khi bật).
      if (phase === 'QH' && skipQhGeo) return;
      if (p.kind === 'DXF') {
        lands.push({ ...p, file: entry.tenQH, phase });
        return;
      }
      next.set(`${phase}|${p.id}`, { geometry: p.geometry, layer: p.layer || '', file: entry.tenQH });
      infra.push({ id: p.id, phase, layer: p.layer || '', area: p.area ?? null, geometry: p.geometry, file: entry.tenQH });
    });
  });
  state.cadParcels = next;
  state.landParcels = lands;
  state.projectInfraLots = infra;
  state.projectInfraFiles = new Set(infra.map(l => l.file));
  composeNets();
}

function progress(done, total) {
  document.dispatchEvent(new CustomEvent(LOTS_PROGRESS_EVENT, { detail: { done, total } }));
}

// Đồ án ít lô tải trước để bản đồ có lô sớm; lần đồng bộ mới hơn (seq) thay lần cũ, chỉ lần mới nhất báo xong
export async function syncLots() {
  const token = ++seq;
  let total = 0;
  try {
    if (wantsWard()) await ensureWard();
    if (token !== seq) return;
    const pending = wanted().filter(e => !isFresh(e)).sort((a, b) => (Number(a.lands) || 0) - (Number(b.lands) || 0));
    total = pending.length;
    let done = 0;
    let painted = Date.now();
    if (total) progress(0, total);
    await pool(pending, LOAD_CONCURRENCY, async (entry) => {
      try { await loadEntry(entry); }
      catch (err) { console.warn(`Không tải lô đồ án «${entry.tenQH}»:`, err); }
      done += 1;
      if (token !== seq) return;
      progress(done, total);
      if (done < total && Date.now() - painted >= PAINT_EVERY_MS) {
        painted = Date.now();
        composeNow();
        onChange();
      }
    });
    if (token !== seq) return;
    composeNow();
    onChange();
  } finally {
    if (token === seq) progress(total, total);
  }
}

// "HT|<ID>" / "QH|<ID>" công trình đã có ranh lô: lô theo phường + file các đồ án tenQHs (không phụ thuộc lớp đang bật)
export async function lotKeysOf(tenQHs) {
  await ensureWard(true);
  const keys = new Set(ward.map.keys());
  const entries = state.projectCatalog.filter(p => p && !p.sheetOnly && tenQHs.includes(p.tenQH));
  await pool(entries, 3, async (entry) => {
    try {
      const row = await loadEntry(entry, { force: true });
      row.parcels.forEach(p => {
        if (p && p.id && p.geometry && p.kind !== 'DXF') keys.add(`${p.phase === 'QH' ? 'QH' : 'HT'}|${p.id}`);
      });
    } catch (err) { console.warn(`Không tải lô đồ án «${entry.tenQH}»:`, err); }
  });
  return keys;
}

/**
 * Ranh lô công trình id theo thứ tự giai đoạn phases → { geometry, layer, file, phase } | null. Mỗi giai đoạn tìm lô đang vẽ,
 * file đồ án tenQH rồi lô theo phường; chỉ đọc bộ nhớ đệm / tải file, không đổi lớp đang vẽ.
 */
export async function infraLotOf(id, tenQH, phases = ['QH', 'HT']) {
  if (!id) return null;
  const entry = tenQH && state.projectCatalog.find(p => p && !p.sheetOnly && p.tenQH === tenQH);
  let row = null;
  let wardTried = false;
  for (const ph of phases) {
    const key = `${ph}|${id}`;
    if (state.cadParcels.has(key)) return { ...state.cadParcels.get(key), phase: ph };
    if (entry && !row) {
      row = await loadEntry(entry, { force: true }).catch(err => {
        console.warn(`Không tải lô đồ án «${entry.tenQH}»:`, err);
        return { parcels: [] };
      });
    }
    const p = row && row.parcels.find(x => x && x.id === id && x.kind !== 'DXF' && x.geometry && (x.phase === 'QH' ? 'QH' : 'HT') === ph);
    if (p) return { geometry: p.geometry, layer: p.layer || '', file: entry.tenQH, phase: ph };
    if (!wardTried) {
      wardTried = true;
      await ensureWard(true).catch(err => console.warn('Không tải lô theo phường:', err));
    }
    if (ward.map.has(key)) return { ...ward.map.get(key), phase: ph };
  }
  return null;
}

/**
 * Lô quy hoạch (giai đoạn QH) trong khung bbox [w, s, e, n]: file các đồ án có ranh tổng giao khung + lô QH theo phường.
 * Mặc định bỏ đồ án đang ẩn hoặc đã tắt lớp sử dụng đất QH. includeHidden: vẫn lấy (bảng thửa khi lớp QH chưa bật).
 * level: chỉ đồ án cấp đó (planLevelOf: QHC / QHPK / QHCT). Chỉ tải / đọc bộ nhớ đệm, không đổi lớp đang vẽ.
 * at: [lng, lat]. Khung bao danh mục không phủ điểm nhưng ranh đồ án có phủ thì vẫn tải (lô tràn khỏi bbox).
 * → { projects: [{ tenQH, bbox, lots }], wardLots, missed }
 */
function pointInBoundary(entry, lng, lat) {
  const g = entry && entry.boundary;
  if (!g || typeof turf === 'undefined') return false;
  try {
    return turf.booleanPointInPolygon([lng, lat], g.type === 'Feature' ? g : { type: 'Feature', properties: {}, geometry: g });
  } catch { return false; }
}

function boxNearPoint(bbox, lng, lat) {
  if (!Array.isArray(bbox)) return true;
  const pad = 0.008;
  return lng >= bbox[0] - pad && lng <= bbox[2] + pad && lat >= bbox[1] - pad && lat <= bbox[3] + pad;
}

export async function planLotsIn(bbox, { level = null, includeHidden = false, at = null } = {}) {
  const atLng = Array.isArray(at) ? Number(at[0]) : NaN;
  const atLat = Array.isArray(at) ? Number(at[1]) : NaN;
  const atOk = Number.isFinite(atLng) && Number.isFinite(atLat);
  const entries = state.projectCatalog.filter(p => {
    if (!p || !p.tenQH || p.sheetOnly) return false;
    if (level != null && planLevelOf(p.tenQH) !== level) return false;
    if (!includeHidden && (state.hiddenProjects.has(p.tenQH) || isLayerHidden(p.tenQH, LOT_LAYER.QH))) return false;
    const box = Array.isArray(p.bbox) && p.bbox[0] <= bbox[2] && p.bbox[2] >= bbox[0] && p.bbox[1] <= bbox[3] && p.bbox[3] >= bbox[1];
    if (box) return true;
    return atOk && boxNearPoint(p.bbox, atLng, atLat) && pointInBoundary(p, atLng, atLat);
  });
  const projects = [];
  let missed = 0;
  await pool(entries, 3, async (entry) => {
    try {
      const row = await loadEntry(entry, { force: true });
      const lots = row.parcels.filter(p => p && p.geometry && p.phase === 'QH').map(p => ({ ...p, file: entry.tenQH }));
      if (lots.length) projects.push({ tenQH: entry.tenQH, bbox: entry.bbox, lots });
    } catch (err) {
      missed += 1;
      console.warn(`Không tải lô đồ án «${entry.tenQH}»:`, err);
    }
  });
  await ensureWard(true).catch(err => console.warn('Không tải lô theo phường:', err));
  const wardLots = [
    ...[...ward.map].filter(([k]) => k.startsWith('QH|')).map(([k, v]) => ({ ...v, id: k.slice(3), phase: 'QH' })),
    ...ward.lands.filter(p => p.phase === 'QH').map(p => ({ ...p, kind: 'DXF' }))
  ];
  return { projects, wardLots, missed };
}

// Admin vừa sửa 1 lô đất: chép vào bản đã tải, đổi saved để lần đọc sau khớp danh mục (không tải lại file đồ án).
// Thay đối tượng lô mới để các bộ nhớ WeakMap theo lô (chỉ mục tìm lô, điểm neo) tính lại.
export function patchCachedLand(tenQH, land, saved) {
  patchCachedLands(tenQH, [land], saved);
}

/** Nhiều lô đất vừa sửa (sửa đồng loạt cả layer): vẽ lại một lần */
export function patchCachedLands(tenQH, lands, saved) {
  const row = cache.get(tenQH);
  if (row) {
    const at = new Map();
    row.parcels.forEach((p, i) => {
      const key = p && p.kind === 'DXF' ? `${p.phase === 'QH' ? 'QH' : 'HT'}|${p.id}` : '';
      if (key && !at.has(key)) at.set(key, i);
    });
    lands.forEach(land => {
      const i = at.get(`${land.phase}|${land.id}`);
      if (i === undefined) return;
      const next = { ...row.parcels[i], name: land.name, nhom: land.nhom };
      if (land.layer) next.layer = land.layer;
      if (land.geometry) Object.assign(next, { geometry: land.geometry, area: land.area, lat: land.lat, lng: land.lng });
      if (land.plan) next.plan = land.plan;
      else delete next.plan;
      row.parcels[i] = next;
    });
    row.saved = saved;
  }
  const entry = state.projectCatalog.find(p => p && p.tenQH === tenQH);
  if (entry) entry.saved = saved;
  composeNow();
}

/** Admin vừa đổi loại công trình: lô INFRA mã id / id.N trong bộ nhớ đệm sang newId / newId.N, layer mới nếu có */
export function retypeCachedInfra(tenQH, { id, newId, layer }, saved) {
  const row = cache.get(tenQH);
  if (row) {
    row.parcels = row.parcels.map(p => {
      const s = p && p.kind === 'INFRA' ? String(p.id) : '';
      const sfx = s === id ? '' : (s.startsWith(`${id}.`) && /^\d+$/.test(s.slice(id.length + 1)) ? s.slice(id.length) : null);
      return sfx === null ? p : { ...p, id: `${newId}${sfx}`, ...(layer ? { layer } : {}) };
    });
    if (saved) row.saved = saved;
  }
  const entry = state.projectCatalog.find(p => p && p.tenQH === tenQH);
  if (entry && saved) entry.saved = saved;
  composeNow();
}

/** Admin vừa chuyển lô đất DXF (id + giai đoạn) thành công trình: thay bằng lô INFRA server trả về */
export function convertCachedLand(tenQH, { id, phase }, lot, saved) {
  const row = cache.get(tenQH);
  if (row) {
    row.parcels = row.parcels.map(p => (p && p.kind === 'DXF' && p.id === id && (p.phase === 'QH' ? 'QH' : 'HT') === phase ? lot : p));
    if (saved) row.saved = saved;
  }
  const entry = state.projectCatalog.find(p => p && p.tenQH === tenQH);
  if (entry && saved) entry.saved = saved;
  composeNow();
}

/** Gỡ lô Admin vừa xóa khỏi bộ nhớ đệm: DXF theo id + giai đoạn, INFRA mọi giai đoạn của id */
export function removeCachedLot(tenQH, { kind, id, phase }, saved) {
  const row = cache.get(tenQH);
  const hit = (p) => p && (kind === 'INFRA'
    ? p.kind === 'INFRA' && String(p.id) === id
    : p.kind === 'DXF' && p.id === id && (p.phase === 'QH' ? 'QH' : 'HT') === phase);
  if (row) {
    row.parcels = row.parcels.filter(p => !hit(p));
    if (saved) row.saved = saved;
  }
  const entry = state.projectCatalog.find(p => p && p.tenQH === tenQH);
  if (entry && saved) entry.saved = saved;
  composeNow();
}

/**
 * Các lớp chính của 1 đồ án theo PROJECT_LAYERS (tải file đồ án nếu chưa có):
 * [{ ...định nghĩa lớp, present, lands, infra, area, count, source }]
 */
export async function projectLayersOf(tenQH, hint = null) {
  const want = resolveProjectTenQH(String(tenQH || '').trim());
  const slug = String(hint?.slug || '').trim();
  const entry = state.projectCatalog.find((p) => {
    if (!p || p.sheetOnly) return false;
    if (want && p.tenQH === want) return true;
    if (slug && String(p.slug || '') === slug) return true;
    if (want && String(p.slug || '') === want) return true;
    return false;
  });
  if (!entry) return [];
  const row = await loadEntry(entry);
  const list = PROJECT_LAYERS.map(def => {
    const out = { ...def, present: false, lands: 0, infra: 0, area: 0, count: 0, source: null };
    if (def.kind === 'lots') {
      row.parcels.forEach(p => {
        if (!p || !p.geometry || (p.phase === 'QH' ? 'QH' : 'HT') !== def.phase) return;
        if (p.kind === 'DXF') out.lands += 1;
        else out.infra += 1;
        out.area += Number(p.area) || 0;
      });
      out.count = out.lands + out.infra;
    } else if (def.kind === 'boundary') {
      out.count = entry.boundary ? 1 : 0;
      out.source = entry.boundary ? (entry.boundarySource === 'gis' ? 'gis' : 'auto') : null;
    } else if (def.kind === 'net') {
      out.count = entry.nets && Number(entry.nets[def.key]) || 0;
    }
    out.present = out.count > 0;
    return out;
  });
  // PMTiles chỉ vẽ QH, bộ nhớ đệm lazy rỗng (deferred) hoặc chỉ có HT (htOnly) → đếm lô QH = 0 dù đồ án có lô.
  // Lớp «Quy hoạch sử dụng đất» báo «trống» và bị khóa. Có tile QH hoặc danh mục ghi lands > 0 → lớp có dữ liệu.
  const qhRow = list.find(g => g.key === 'su-dung-dat');
  if (qhRow && !qhRow.present) {
    const tiled = [entry.tenQH, entry.slug].some(v => v && (isQhpkTileFile(v) || isQhcTileFile(v) || isQhctTileFile(v)));
    const lands = Number(entry.lands) || 0;
    if (tiled || lands > 0) {
      qhRow.present = true;
      qhRow.count = lands || 1;
      qhRow.lands = lands;
      qhRow.source = tiled ? 'pmtiles' : 'catalog';
    }
  }
  // HT mặc định tắt nên chưa nạp GeoJSON HT: vẫn cho biết đồ án có lớp HT SDĐ (catalog chuyên ngành) để bật tay.
  const htRow = list.find(g => g.key === 'hien-trang');
  if (htRow && !htRow.present && entry.slug) {
    try {
      const rows = (await cnHtIndex()).get(entry.slug) || [];
      if (rows.length) {
        htRow.present = true;
        htRow.count = Number(rows[0].featureCount) || 1;
        htRow.lands = htRow.count;
        htRow.source = 'chuyen-nganh';
      }
    } catch (err) { /* catalog chuyên ngành lỗi: giữ kết quả đếm */ }
  }
  // Bản đồ phân lô: chỉ đồ án QHCT có PMTiles trong qhctPhanLoTileIndex (mặc định tắt ở UI).
  const phanlo = qhctPhanLoForEntry(entry);
  if (phanlo) {
    const rowPhanLo = {
      key: PHANLO_LAYER_KEY,
      phase: 'QH',
      kind: 'phanlo',
      label: PHANLO_LABEL,
      color: '#94a3b8',
      present: true,
      lands: 0,
      infra: 0,
      area: 0,
      count: 1,
      source: 'pmtiles',
      slug: phanlo.slug
    };
    const at = list.findIndex((g) => g.key === 'su-dung-dat');
    if (at >= 0) list.splice(at + 1, 0, rowPhanLo);
    else list.push(rowPhanLo);
  }
  return list;
}

/**
 * Tên bất kỳ của đồ án (tenQH bucket, slug, tên schemes, tên rút gọn, tên sổ tay hiện trên danh sách)
 * → tenQH trong catalog (khóa bộ nhớ đệm lô). Không khớp → trả nguyên chuỗi.
 * Bấm tên đồ án trên MapLibre gửi nhãn danh sách (tên sổ tay, vd «QHPK phường Hương Xuân»),
 * khác tenQH («QHPK Hương Xuân») → bảng thông tin / QCVN không thấy ranh và lô.
 */
export function resolveProjectTenQH(name) {
  const want = String(name || '').trim();
  // Khóa ổn định trước: slug / tenQH / tên schemes / tên sổ tay / mã sổ tay đã đăng ký → tenQH catalog.
  const keyed = canonicalTenQH(want);
  if (keyed) return keyed;
  const list = (state.projectCatalog || []).filter(p => p && p.tenQH && !p.sheetOnly);
  if (!want || !list.length) return want;
  if (list.some(p => p.tenQH === want)) return want;
  const low = want.toLowerCase();
  const bySlug = list.find(p => p.slug && String(p.slug) === want);
  if (bySlug) return bySlug.tenQH;
  const byShort = list.filter(p => [p.tenRutGon, p.tenDayDu].some(v => v && String(v).trim() === want));
  if (byShort.length === 1) return byShort[0].tenQH;
  const byDisplay = list.filter(p => [p.tenQH, p.slug, p.tenRutGon, p.tenDayDu].some(v => v && displayNameForTenQH(String(v).trim()) === want));
  if (byDisplay.length === 1) return byDisplay[0].tenQH;
  const ci = list.find(p => p.tenQH.toLowerCase() === low || (p.slug && String(p.slug).toLowerCase() === low));
  return ci ? ci.tenQH : want;
}

/** Lô (HT + QH) của đồ án đã tải (projectLayersOf tải trước); chưa tải → [] */
/** MapLibre: nạp lô HT của một đồ án (tile chỉ có QH). Trả về lô HT đã có hình. */
export async function ensureHtLots(tenQH) {
  // Khóa ổn định: tên đến từ sổ tay / schemes vẫn tìm đúng bản ghi catalog.
  tenQH = resolveProjectTenQH(tenQH) || tenQH;
  const entry = (state.projectCatalog || []).find((p) => p && p.tenQH === tenQH && !p.sheetOnly);
  if (!entry) return [];
  const cur = cache.get(tenQH);
  if (cur && Array.isArray(cur.parcels) && cur.parcels.some((p) => p && p.phase !== 'QH')) {
    return cur.parcels.filter((p) => p && p.geometry && p.phase !== 'QH');
  }
  if (cur && cur.htLoaded && !cur.deferred) return [];
  try {
    const ht = await loadHtParcels(entry);
    const keep = cur && Array.isArray(cur.parcels) && !cur.deferred && !cur.htOnly ? cur.parcels.filter((p) => p && p.phase === 'QH') : [];
    cache.set(tenQH, {
      saved: entry.saved || 0,
      legacy: !!entry.legacy,
      parcels: [...ht, ...keep],
      deferred: false,
      htLoaded: true,
      htOnly: keep.length === 0
    });
    return ht.filter((p) => p && p.geometry);
  } catch (err) {
    console.warn(`Tải hiện trạng «${tenQH}» lỗi:`, err);
    return [];
  }
}

export function cachedLots(tenQH) {
  const row = cache.get(tenQH) || cache.get(resolveProjectTenQH(tenQH));
  return row ? row.parcels.filter(p => p && p.geometry) : [];
}

/** Một lô đã có trong bộ nhớ (hình đầy đủ). null nếu đồ án chưa tải. */
export function cachedLot(tenQH, id) {
  const row = cache.get(tenQH);
  if (!row) return null;
  const sid = String(id);
  const p = row.parcels.find(x => x && String(x.id) === sid);
  if (!p) return null;
  return { ...p, file: tenQH, phase: p.phase === 'QH' ? 'QH' : 'HT' };
}

/** Tải file gốc của một đồ án (in PDF, phân tích). Lazy lúc mở bản đồ không đi qua đây. */
export async function parcelsOfScheme(tenQH) {
  tenQH = resolveProjectTenQH(tenQH);
  const entry = (state.projectCatalog || []).find(p => p && p.tenQH === tenQH && !p.sheetOnly);
  if (!entry) return [];
  try {
    const row = await loadEntry(entry, { force: true });
    return row && Array.isArray(row.parcels) ? row.parcels : [];
  } catch { return []; }
}

export async function ensureCachedLot(tenQH, id) {
  const hit = cachedLot(tenQH, id);
  if (hit) return hit;
  const entry = (state.projectCatalog || []).find(p => p && p.tenQH === tenQH && !p.sheetOnly);
  if (!entry) return null;
  try { await loadEntry(entry, { force: true }); } catch { return null; }
  return cachedLot(tenQH, id);
}

/** Gỡ lớp Admin vừa xóa khỏi bộ nhớ đệm; counts = { lands } mới của đồ án (lớp lô) */
export function removeCachedLayer(tenQH, key, saved, counts) {
  const def = PROJECT_LAYERS.find(d => d.key === key);
  const row = cache.get(tenQH);
  if (row && def) {
    if (def.kind === 'lots') row.parcels = row.parcels.filter(p => !(p && (p.phase === 'QH' ? 'QH' : 'HT') === def.phase));
    if (def.kind === 'net') netCache.delete(layerKey(tenQH, key));
    if (saved) row.saved = saved;
  }
  const entry = state.projectCatalog.find(p => p && p.tenQH === tenQH);
  if (entry) {
    if (saved) entry.saved = saved;
    if (counts && Number.isFinite(counts.lands)) entry.lands = counts.lands;
    if (def && def.kind === 'boundary') {
      entry.boundary = null;
      entry.boundarySource = null;
      state.projectAreas = state.projectAreas.filter(a => a.id !== tenQH);
    }
    if (def && def.kind === 'net' && entry.nets) {
      const nets = { ...entry.nets };
      delete nets[key];
      entry.nets = nets;
    }
  }
  composeNow();
}

export function scheduleLots() {
  clearTimeout(timer);
  timer = setTimeout(() => { syncLots().catch(err => console.warn('Tải lô đồ án:', err)); }, 120);
}

export async function focusProject(tenQH) {
  tenQH = resolveProjectTenQH(tenQH);
  force.add(tenQH);
  try { await syncLots(); }
  catch (err) { console.warn('Tải lô đồ án:', err); }
  finally { force.delete(tenQH); }
}

/** Bật lớp hiện trạng trên đồ án QHC có tile: nạp GeoJSON HT (không đụng PMTiles QH). */
export async function ensureQhcHtLots(tenQH) {
  const entry = (state.projectCatalog || []).find((p) => p && p.tenQH === tenQH && !p.sheetOnly);
  if (!entry || !isQhcTileFile(tenQH)) return;
  const cur = cache.get(tenQH);
  if (cur && cur.htLoaded && Array.isArray(cur.parcels) && cur.parcels.some((p) => p && p.phase === 'HT')) {
    composeNow();
    return;
  }
  if (cur) {
    cur.deferred = true;
    cur.htLoaded = false;
    cur.parcels = [];
  }
  force.add(tenQH);
  try {
    await loadEntry(entry);
    composeNow();
  } catch (err) {
    console.warn(`Tải hiện trạng «${tenQH}» lỗi:`, err);
  } finally {
    force.delete(tenQH);
  }
}

// Đồ án cũ (legacy, còn trong cad_parcels.json) đã nhập lại lên bucket dưới tên khác: khung bao gần trùng (IoU) và ranh
// bản mới nằm trong ranh bản cũ ≥ DUP_SHARE thì ẩn bản cũ. Điều kiện khung bao loại trường hợp đồ án cũ lớn chứa đồ án
// mới nhỏ. Ẩn luôn khỏi nút «Chuyển đồ án cũ lên bucket» (chuyển sẽ tạo bản trùng trên bucket).
const DUP_BOX_IOU = 0.85;
const DUP_SHARE = 0.85;

function boxIou(a, b) {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const i = w * h;
  return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i);
}

// Ranh cũ có thể gồm nhiều mảnh chồng nhau (cùng một vùng ghi 2–3 lần): gộp trước khi giao
function dissolved(geometry) {
  if (geometry.type !== 'MultiPolygon') return turf.feature(geometry);
  return geometry.coordinates.map(c => turf.polygon(c)).reduce((acc, p) => turf.union(acc, p) || acc);
}

function dropLegacyDuplicates(list) {
  const fresh = list.filter(p => p && !p.legacy && p.boundary && p.bbox);
  const dup = new Map();
  list.forEach(p => {
    if (!p || !p.legacy || !p.boundary || !p.bbox) return;
    const cands = fresh.filter(q => boxIou(p.bbox, q.bbox) >= DUP_BOX_IOU);
    if (!cands.length) return;
    try {
      const old = dissolved(p.boundary);
      const twin = cands.find(q => {
        const f = turf.feature(q.boundary);
        const x = turf.intersect(old, f);
        return x && geodesicAreaM2(x) >= DUP_SHARE * geodesicAreaM2(f);
      });
      if (twin) dup.set(p.tenQH, twin.tenQH);
    } catch (e) { /* hình học lỗi: giữ đồ án */ }
  });
  state.projectLegacyTwins = dup;
  return dup.size ? list.filter(p => !(p && dup.has(p.tenQH))) : list;
}

// Phường chỉ chứa phần vụn của đồ án (hatch lấn khỏi ranh đồ án, lệch mép ranh phường): bỏ khỏi danh sách phường khi
// diện tích lô đất trong phường dưới MINOR_WARD_M2 và dưới MINOR_WARD_SHARE tổng diện tích lô. Danh sách gốc: wardsAll.
const MINOR_WARD_M2 = 20000;
const MINOR_WARD_SHARE = 0.01;

function trimMinorWards(p) {
  const la = p && p.landArea;
  if (!la || !Array.isArray(p.wards) || p.wards.length < 2) return p;
  const sum = (o) => Object.values(o || {}).reduce((s, v) => s + (Number(v) || 0), 0);
  const total = Object.values(la).reduce((s, o) => s + sum(o), 0);
  if (!(total > 0)) return p;
  const wards = p.wards.filter(w => { const a = sum(la[w]); return a >= MINOR_WARD_M2 || a >= MINOR_WARD_SHARE * total; });
  return wards.length && wards.length < p.wards.length ? { ...p, wards, wardsAll: p.wards } : p;
}

async function fetchQhcBoundaries() {
  try {
    const res = await fetch(linkedAssetHref('data/qhc10-ranh.json', SHELL_V));
    if (!res.ok) return new Map();
    const doc = await res.json();
    const map = new Map();
    (doc.schemes || []).forEach((row) => {
      const g = row && row.boundary;
      if (!row || !row.slug || !g) return;
      if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') return;
      map.set(String(row.slug), g);
    });
    return map;
  } catch (e) {
    return new Map();
  }
}

function applyQhcBoundaries(list, bySlug) {
  if (!bySlug || !bySlug.size) return list;
  return (list || []).map((p) => {
    if (!p || p.boundary || !p.slug) return p;
    const g = bySlug.get(String(p.slug));
    if (!g) return p;
    return { ...p, boundary: g, boundarySource: p.boundarySource || 'gis' };
  });
}

async function fetchLinkedCatalog() {
  try {
    const res = await fetch(linkedAssetHref('data/qhc-xa/catalog.json', SHELL_V));
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.projects) ? data.projects : [];
  } catch (e) {
    return [];
  }
}

export function whenCatalogSettled() {
  return catalogInflight || Promise.resolve();
}

export async function loadCatalog() {
  if (catalogInflight) return catalogInflight;
  const task = loadCatalogNow().finally(() => { if (catalogInflight === task) catalogInflight = null; });
  catalogInflight = task;
  return task;
}

async function loadCatalogNow() {
  const [res0, linked, qhcBounds] = await Promise.all([
    fetch(geeApi('action=getProjectIndex')).catch(() => null),
    fetchLinkedCatalog(),
    fetchQhcBoundaries()
  ]);
  // Wrangler local thường 503 khi chưa API_UPSTREAM — fallback production (cùng loadInfraForGl).
  let res = res0;
  if (!res || !res.ok) {
    res = await fetch('https://qh-hue.donghoangsxd.workers.dev/api/gee?action=getProjectIndex')
      .catch(() => null);
  }
  let data = { projects: [], base: '' };
  if (res && res.ok) data = await res.json().catch(() => data);
  else console.warn('Không tải được danh mục đồ án:', res ? res.status : 'mạng');
  base = data.base || '';
  state.projectBase = base;
  const merged = dropLegacyDuplicates(applyQhcBoundaries(appendMissingQhctSchemes(appendMissingQhcSchemes(mergeLinkedProjects(Array.isArray(data.projects) ? data.projects : [], linked))), qhcBounds))
    .filter(p => !(p && SCHEME_ALIAS[p.slug]))
    // Đồ án bị hồ sơ mới thay thế (supersededSchemes.js): sau dropLegacyDuplicates để bản legacy vẫn bị che.
    .filter(p => !(p && isSupersededScheme(p.slug)))
    .map(trimMinorWards);
  // Ranh tổng quan: chỉ vòng ngoài; gộp bản ghi trùng tên gần nhau + chồng bbox (vd. Thanh Thủy / Thủy Thanh).
  const sanitizedCatalog = sanitizeProjectCatalog(merged);
  state.projectCatalog = sanitizedCatalog.projects;
  // Sổ đăng ký khóa ổn định (slug) ← mọi alias: dựng lại mỗi lần catalog đổi.
  // Bản ghi bị gộp twin giữ slug/tên/mapid để slug tile của bản bị gộp vẫn trỏ về bản giữ.
  const droppedForKeys = (sanitizedCatalog.dropped || []).map((d) => {
    const lost = merged.find((p) => p && p.tenQH === d.drop);
    return { ...d, dropMapid: lost && lost.mapid != null ? lost.mapid : null };
  });
  rebuildPlanKeysFromCatalog(
    state.projectCatalog,
    state.projectLegacyTwins,
    [...QHPK_TILE_SCHEMES, ...QHC_TILE_SCHEMES, ...QHCT_TILE_SCHEMES],
    droppedForKeys,
    SCHEME_ALIAS
  );
  state.projectAreas = state.projectCatalog.filter(p => p && p.boundary).map(p => ({
    id: p.tenQH,
    kind: 'PROJECT',
    ward: Array.isArray(p.wards) ? p.wards.join(', ') : '',
    infraCount: p.infra || 0,
    landCount: p.lands || 0,
    time: p.time || '',
    geometry: p.boundary
  }));
  const live = new Set(state.projectCatalog.map(p => p.tenQH));
  [...cache.keys()].forEach(name => {
    if (!live.has(name)) cache.delete(name);
    else {
      const entry = state.projectCatalog.find(p => p.tenQH === name);
      const prev = cache.get(name);
      if (prev && entry && (prev.saved !== (entry.saved || 0) || prev.legacy !== !!entry.legacy)) cache.delete(name);
    }
  });
  ward.loaded = false;
  ward.map = new Map();
  ward.lands = [];
  bumpLots();
}
