/**
 * STEP 11 — Đồng bộ lớp GL theo trục A–F (ẩn QHPK khi không phải B; bật lớp đặc trưng).
 * Raster QHC pháp lý: DOM overlay MapLibre (`qhcRasterOverlay.js`) — không thay bằng vector.
 * QHC25 vẫn hiện ranh vàng tỉnh/huyện (vector ward).
 */

import { setOverlayData } from './overlay.js';
import {
  LAYER as INFRA_LAYER,
  CN_LAYER_KEYS
} from './infra/constants.js';
import {
  registerInfraIcons,
  archIconId,
  investIconImageExpr,
  investGroupIconId,
  urbanBadgeImageExpr
} from './infra/icons.js';
import { sectorOf } from '../investPinLook.js';
import { classifyInvestGroup } from '../investClassify.js';
import {
  BRIDGE_LAYER_SIDES,
  BRIDGE_LAYER_SIDES_CASING,
  BRIDGE_LAYER_FLARE,
  BRIDGE_LAYER_FLARE_CASING,
  BRIDGE_LAYER_HIT
} from './bridgeLayer.js';
import { state } from '../state.js';
import { htPointsForView } from './htScenario.js';
import { getLevel, setLevel } from '../mapLevel.js';
import { wardLevel614, URBANS_614 } from '../urbanStatus.js';
import { visionLevel, URBANS_VISION } from '../urbanVision.js';
import { dvhcMapLevel } from '../doThiQd756.js';
import { planLevelOf } from '../generalPlan.js';
import { loadCatalog } from '../projectFiles.js';
import { schemesForLevel, sourcesForLevel, allSchemeCatalog } from './planCatalog.js';
import { withAssetVersion } from '../gbaVersion.js';
import { isLayerOn, getLayers, browseState } from '../facetStore.js';
import {
  QHC2045,
  visionColor,
  visionLineStyle,
  WATER_KINDS,
  GREEN_COLOR
} from '../qhc2045.js';
import {
  lotFillAlpha,
  washFillOpacity,
  washTone,
  getLotOpacity,
  LOT_OPACITY_EVENT,
  TRAFFIC_WASH_EVENT
} from '../tt16Symbols.js';
import { QH756_COLORS, qh756LegendHtml } from '../qh756SddLayer.js';
import {
  decodeQh756Labels,
  QH756_LABEL_MIN_ZOOM,
  QH756_LABEL_FONT_PX
} from '../qh756Labels.js';
import { ranhOutlineFeatures, EMPTY_OUTLINE_FC } from './tileEdgeLine.js';
import { applyRanhVisibility } from './ranhLayer.js';
import { assembleLotGeometry, pickBestLotPieces, unionLotGeometry } from './lots/fullLot.js';
import { ANCHOR } from './style.js';
import { indexQh756Features, indexQhc25Features } from './qh756Pick.js';

/** Cấp B lần sync gần nhất — countAxisFeatures ưu tiên hơn DOM nếu lệch. */
let lastSyncedLevel = null;
/** Chống race: showAxis(qhc25) await rồi setPlanSourcesVisible(null) đè mất cấp qhpk mới chọn. */
let syncAxisGen = 0;
/** Trục lần sync gần nhất — cầu chỉ hiện ở hatang + cn_giao_thong. */
let lastSyncedAxis = null;
/** Coalesce syncAxisLayers: gọi trùng (axis, level) lúc boot không tắt/bật lại ranh. */
let syncAxisInFlight = null;
let syncAxisInFlightKey = null;
let syncAxisLastKey = null;
let syncAxisLastAt = 0;
let syncAxisLastReport = null;
const SYNC_AXIS_COALESCE_MS = 800;

const WARD_URL = 'data/ward-boundary.json';
const URBAN_URL = 'data/urban614.geojson';
const URBAN_VISION_URL = 'data/urbanVision.geojson';
const ARCH_URL = 'data/kien-truc/cong-trinh.json';
const INVEST_BOUND = 'data/invest-boundary.geojson';

/** Màu tô ĐVHC khớp urbanAreaLayer.js (QĐ 614 / 756). */
const LEVEL_FILL = { II: '#ef4444', III: '#fb923c' };
const RURAL_FILL = '#4ade80';
const URBAN_LINE = '#f8fafc';

/**
 * Opacity nền phân loại đô thị — copy đúng Leaflet urbanAreaLayer.js:
 * zoomFill(z) × userFillMul; xã = nửa đô thị.
 * z≤10: 0.55 · z≤11: 0.42 · z≤12: 0.3 · z≤14: 0.14 · else 0.06
 *
 * MapLibre zoom số thường ≈ Leaflet − 1 cùng khung (fitBounds). Dùng zoomFill(z+1)
 * để cùng mức đục mặc định với SealCanvas Leaflet (tránh tô đỏ/cam quá đặc).
 */
const zoomFill = (z) => (z <= 10 ? 0.55 : z <= 11 ? 0.42 : z <= 12 ? 0.3 : z <= 14 ? 0.14 : 0.06);
/** Quy về zoom Leaflet để lấy bậc opacity / badge. */
const zoomFillLf = (zMl) => zoomFill((Number(zMl) || 0) + 1);
/** LF BADGE_SMALL_ZOOM=10 (ua-zoom-low); ML ≈ LF−1 → ≤9. */
const BADGE_SMALL_ZOOM_ML = 9;
/** Đang focus đô thị (urbanFocus) — ẩn tô phân loại như .urban-focused Leaflet panes. */
let urbanFocusDimmed = false;
/**
 * Thu badge II/III khi zoom thấp — tỷ lệ 22px / kích thước CSS (II 34, III 28).
 * Không nhúng ['zoom'] trong case (MapLibre chỉ cho zoom ở step/interpolate toplevel).
 */
const badgeIconSizeAt = (z) => (z <= BADGE_SMALL_ZOOM_ML
  ? ['match', ['get', 'cls'], 'I', 1, 'II', 22 / 34, 22 / 28]
  : 1);
/** Ẩn tên đô thị không phải loại I khi z thấp — khớp .ua-zoom-low .ua-badge-name. */
const badgeLabelOpacityAt = (z) => (z <= BADGE_SMALL_ZOOM_ML
  ? ['match', ['get', 'cls'], 'I', 1, 0]
  : 1);
let userFillMul = 1;
let urbanZoomBound = false;
const BADGE_MAX_ZOOM = 15;

/** HT (QĐ 614) | QH (QĐ 756 vision). */
let adminUrbanSide = 'HT';
let urbanPtsFcHt = null;
let urbanPtsFcQh = null;
let urbanOutlineFcQh = null;

const SECTOR_TO_CN = {
  'giao-thong': 'cn_giao_thong',
  'cap-nuoc': 'cn_cap_nuoc',
  'cap-dien': 'cn_cap_dien',
  'san-nen-thoat-mua': 'cn_san_nen_thoat_mua',
  'thoat-nuoc-thai': 'cn_thoat_nuoc_thai',
  'chat-thai-ran-nghia-trang': 'cn_chat_thai_ran_nghia_trang',
  'thong-tin-lien-lac': 'cn_thong_tin_lien_lac',
  sdd: 'cn_sdd'
};

/** Mode HT/QH của bản đồ phân loại phường/xã (tab Đơn vị hành chính) — theo cột bảng, không theo adminUrbanSide. */
let dvhcFillMode = 'HT';
function dvhcFillOn() {
  return !!document.getElementById('chk_dvhc')?.checked
    && !document.getElementById('chk_urban')?.checked;
}
function adminFillProp() {
  if (dvhcFillOn()) return dvhcFillMode === 'QH' ? 'fillColorDvhcQh' : 'fillColorDvhcHt';
  return adminUrbanSide === 'QH' ? 'fillColorQh' : 'fillColorHt';
}
/** Gọi từ dvhcClassLayer.setDvhcClassMode khi đổi cột HT/QH trên tab Đơn vị hành chính. */
export function setDvhcFillMode(next) {
  dvhcFillMode = next === 'QH' ? 'QH' : 'HT';
  const map = mapGl();
  if (map) styleAdminLayers(map, 'urban');
  return { ok: !!map, mode: dvhcFillMode };
}

function levelFill(level) {
  return level && LEVEL_FILL[level] ? LEVEL_FILL[level] : RURAL_FILL;
}

/**
 * Checkbox HTKT / CN đang tick cho ngành — gồm cả lớp CN quy hoạch
 * (vd. «Cầu giao thông dạng đường»), không lẫn sdd25/gt25 (axes chỉ quyhoach)
 * hay lớp nền (base-roads).
 */
function sectorHasOnLayer(sector) {
  try {
    const sectorBox = document.querySelector(
      `#layerMain input[data-htkt-sector="${sector}"]`
    );
    if (sectorBox?.checked) return true;
    return getLayers().some((l) => (
      l.sector === sector
      && isLayerOn(l.id)
      && !l.base
      && (l.axes == null || l.axes.includes('hatang'))
    ));
  } catch {
    return false;
  }
}

const SRC = {
  arch: 'axis-arch-points',
  urbanPts: 'axis-urban-pts',
  urbanOutline: 'axis-urban-outline',
  /** Tô cam/đỏ vùng đô thị một phần xã (Leaflet groups.towns / u.part). */
  urbanAreas: 'axis-urban-areas',
  /** Highlight cyan khi chọn đô thị (Leaflet gpScopePane). */
  urbanScope: 'axis-urban-scope',
  investPts: 'axis-invest-pts',
  qhctRanh: 'axis-qhct-catalog-ranh',
  qhctRanhOutline: 'axis-qhct-catalog-ranh-outline',
  qhc10Ranh: 'axis-qhc10-catalog-ranh',
  qhc10RanhOutline: 'axis-qhc10-catalog-ranh-outline',
  qhc25Vision: 'axis-qhc25-vision',
  qh756: 'axis-qh756-sdd',
  qh756Labels: 'axis-qh756-labels',
  /** Viền LineString đã lọc mép tile nội bộ MapLibre (không line trực tiếp từ polygon). */
  qh756Outline: 'axis-qh756-sdd-outline'
};
const LYR = {
  arch: 'axis-arch-circle',
  urbanCircle: 'axis-urban-circle',
  urbanLabel: 'axis-urban-label',
  /** Viền trắng vùng đô thị (Leaflet groups.lines) — tách khỏi ranh vàng ward. */
  urbanOutline: 'axis-urban-outline-line',
  urbanFill: 'axis-urban-areas-fill',
  urbanScopeFill: 'axis-urban-scope-fill',
  urbanScopeLine: 'axis-urban-scope-line',
  investPts: 'axis-invest-circle',
  qhctRanhFill: 'axis-qhct-catalog-ranh-fill',
  qhctRanhLine: 'axis-qhct-catalog-ranh-line',
  qhc10RanhFill: 'axis-qhc10-catalog-ranh-fill',
  qhc10RanhLine: 'axis-qhc10-catalog-ranh-line',
  qhc10RanhLabel: 'axis-qhc10-catalog-ranh-label',
  qhc25VisionFill: 'axis-qhc25-vision-fill',
  qhc25VisionWater: 'axis-qhc25-vision-water',
  qhc25VisionGreen: 'axis-qhc25-vision-green',
  qhc25VisionLine: 'axis-qhc25-vision-line',
  qhc25VisionLineDash: 'axis-qhc25-vision-line-dash',
  qh756Fill: 'axis-qh756-sdd-fill',
  qh756Line: 'axis-qh756-sdd-line',
  qh756Label: 'axis-qh756-sdd-label'
};
/** Ranh vàng ward — khớp WARD_BOUNDARY_LINE_STYLE (#fde68a, weight 2). */
const WARD_LINE = '#fde68a';

const QH756_LAYERS = [LYR.qh756Fill, LYR.qh756Line, LYR.qh756Label];
const QH756_FALLBACK = '#94a3b8';
/** Leaflet styleOf.opacity — nhân theo thanh Độ trong suốt. */
const QH756_LINE_OPACITY_FULL = 0.7;
const QH756_OUTLINE_FEAT_CAP = 20000;
const QH756_OUTLINE_MIN_Z = 8;
let qh756Fc = null;
let qh756Load = null;
let qh756LabelFc = null;
let qh756LabelLoad = null;
let qh756OpacityWired = false;
let qh756OutlineFc = null;

/**
 * Opacity tô/nét QH756 theo thanh #lotOpacity (parity Leaflet: 100% = tô đặc alpha 1).
 * Không nhân LOT_FILL_FULL (0,80) — đó chỉ cho lô TT16.
 */
export function qh756PaintOpacity(slider = getLotOpacity()) {
  const s = Math.min(1, Math.max(0, Number(slider)));
  const ratio = Number.isFinite(s) ? s : 0;
  return {
    fill: washFillOpacity(ratio),
    line: washFillOpacity(QH756_LINE_OPACITY_FULL * ratio)
  };
}

export function applyQh756Opacity(mapRef = null) {
  const map = mapRef || mapGl();
  if (!map) return null;
  const { fill, line } = qh756PaintOpacity();
  try {
    if (map.getLayer(LYR.qh756Fill)) {
      map.setPaintProperty(LYR.qh756Fill, 'fill-opacity', fill);
      map.setPaintProperty(LYR.qh756Fill, 'fill-outline-color', 'rgba(0,0,0,0)');
    }
    if (map.getLayer(LYR.qh756Line)) {
      map.setPaintProperty(LYR.qh756Line, 'line-opacity', line);
      map.setPaintProperty(LYR.qh756Line, 'line-color', washTone('#334155'));
    }
  } catch { /* style chưa sẵn */ }
  return { fill, line };
}

function wireQh756Opacity() {
  if (qh756OpacityWired || typeof window === 'undefined') return;
  qh756OpacityWired = true;
  window.addEventListener(LOT_OPACITY_EVENT, () => { applyQh756Opacity(); });
  window.addEventListener(TRAFFIC_WASH_EVENT, () => { applyQh756Opacity(); });
  // Khi wash thay đổi (GT25 bật/tắt), re-enrich màu fill QHC25 vision.
  window.addEventListener(TRAFFIC_WASH_EVENT, () => { refreshQhc25VisionColors(); });
  window.addEventListener(LOT_OPACITY_EVENT, () => { refreshQhc25VisionColors(); });
}

function setQh756OutlineData(fc) {
  const map = mapGl();
  const src = map?.getSource?.(SRC.qh756Outline);
  if (src && typeof src.setData === 'function') src.setData(fc || EMPTY_OUTLINE_FC);
}

/** Đổi vòng polygon → LineString khép (không clip tile). */
function ringToLine(ring) {
  if (!Array.isArray(ring) || ring.length < 2) return null;
  const coords = ring.map((p) => [Number(p[0]), Number(p[1])]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (coords.length < 2) return null;
  const a = coords[0];
  const b = coords[coords.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) coords.push([a[0], a[1]]);
  return { type: 'LineString', coordinates: coords };
}

/**
 * QH756 nguồn GeoJSON đầy đủ (không PMTiles): dựng viền một lần từ geometry gốc
 * → không khung mép tile nội bộ MapLibre. (PMTiles vẫn dùng tileEdgeLine / sync viewport.)
 */
export function buildQh756OutlineFc(fc) {
  const out = [];
  for (const f of fc?.features || []) {
    const g = f?.geometry;
    if (!g) continue;
    const props = { ma: f.properties?.ma };
    const pushRing = (ring) => {
      const line = ringToLine(ring);
      if (!line) return;
      out.push({ type: 'Feature', properties: props, geometry: line });
    };
    if (g.type === 'Polygon') {
      for (const ring of g.coordinates || []) pushRing(ring);
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates || []) {
        for (const ring of poly || []) pushRing(ring);
      }
    }
    if (out.length >= QH756_OUTLINE_FEAT_CAP) break;
  }
  return {
    type: 'FeatureCollection',
    features: out.length > QH756_OUTLINE_FEAT_CAP ? out.slice(0, QH756_OUTLINE_FEAT_CAP) : out
  };
}

/** Giữ API cũ cho shot/probe — nạp lại outline từ FC gốc (không queryRenderedFeatures). */
export function syncQh756Outlines() {
  const map = mapGl();
  if (!map?.getSource?.(SRC.qh756Outline)) return null;
  if (!qh756Fc) {
    setQh756OutlineData(EMPTY_OUTLINE_FC);
    return { n: 0, skipped: 'no-data' };
  }
  const vis = map.getLayer(LYR.qh756Fill)
    ? map.getLayoutProperty(LYR.qh756Fill, 'visibility')
    : 'none';
  if (vis === 'none') {
    setQh756OutlineData(EMPTY_OUTLINE_FC);
    return { n: 0, skipped: 'hidden' };
  }
  if (!qh756OutlineFc) qh756OutlineFc = buildQh756OutlineFc(qh756Fc);
  setQh756OutlineData(qh756OutlineFc);
  return { n: qh756OutlineFc.features.length, mode: 'full-geojson' };
}

/** Lớp vision QHC25 (sơ đồ tổ chức không gian) — parity Leaflet setVision/chk_qhc25. */
const QHC25_VISION_LAYERS = [
  LYR.qhc25VisionFill,
  LYR.qhc25VisionWater,
  LYR.qhc25VisionGreen,
  LYR.qhc25VisionLine,
  LYR.qhc25VisionLineDash
];

/** Leaflet dashArray «a b c d» (px) / weight → đơn vị line-width MapLibre. */
function dashToGl(dashArray, weight) {
  const w = Math.max(Number(weight) || 1.5, 0.5);
  if (!dashArray) return null;
  return String(dashArray).trim().split(/\s+/).map((n) => Math.max(Number(n) || 0, 0) / w);
}

let visionFc = null;
let rawVisionFc = null;
let visionLoad = null;

/**
 * CB-136: ranh mọi đồ án QHCT 1/500 — xanh dương, chấm-đứt, dày ~80% ranh QHC10 (~4px).
 * Leaflet px «1 3 6 3» / weight 3.2 → MapLibre dasharray theo bề rộng nét.
 */
const QHCT_OUTLINE = {
  color: '#2563eb',
  weight: 3.2,
  opacity: 1,
  dash: [1 / 3.2, 3 / 3.2, 6 / 3.2, 3 / 3.2],
  // 0: không tô (như Leaflet); fill vẫn bắt click (queryRenderedFeatures không xét opacity).
  fillOpacity: 0
};
const QHCT_RANH_COLOR = '#2563eb';

/**
 * QHC 1/10.000 overview = projectLayer OUTLINE_QHPK khi có tile:
 * đỏ #ef4444, dash «8 4 1 4», fill 0 — không dùng bbox index.
 */
const QHC10_OUTLINE = {
  color: '#ef4444',
  // Khớp planning.js ranh QHPK: ~4px (Leaflet weight 3 nhìn dày hơn trên WebGL).
  weight: 4,
  opacity: 0.95,
  dash: [8 / 4, 4 / 4, 1 / 4, 4 / 4],
  fillOpacity: 0
};

/** Gaps cũ (NYI) — raster đã có DOM overlay; giữ key để báo cáo cũ không vỡ. */
export const QHC_RASTER_NYI_NOTE = 'DOM overlay gisHue (ô <img>) dưới vector, trên vệ tinh';

export const AXIS_DATA_GAPS = {
  qhc25_raster: {
    layer: 'qhc25',
    note: `QHC 1/25.000 raster: ${QHC_RASTER_NYI_NOTE}`,
    detail: 'Catalog public/data/qhc-raster — bản scan đóng dấu; MapLibre: qhcRasterOverlay.js.'
  },
  qhc10_raster: {
    layer: 'qhc10',
    note: `QHC 1/10.000 raster: ${QHC_RASTER_NYI_NOTE}`,
    detail: 'Catalog public/data/qhc-raster — bản scan đóng dấu; MapLibre: qhcRasterOverlay.js.'
  }
};

let adminFc = null;
let urbanFc = null;
let urbanPtsFc = null;
let archFc = null;
let investFc = null;
let investPtsFc = null;
/** Số đồ án trong nguồn axis-qhct-catalog-ranh lần nạp gần nhất. */
let qhctRanhLastN = 0;
/** Số đồ án axis-qhc10-catalog-ranh (polygon thật, không bbox). */
let qhc10RanhLastN = 0;
/** Chống race ensure(true/false) chồng từ applyLevelToGl + syncAxisLayers. */
let qhc10RanhGen = 0;
/** Trạng thái mong muốn gần nhất — false cũ không ẩn nếu đã có true mới. */
let qhc10RanhWant = false;

function mapGl() {
  return window.__maplibreProto?.map || null;
}

function paintInfo() {
  return window.__maplibreProto?.paintInfo || null;
}

function infraApi() {
  return window.__maplibreInfra || null;
}

/** Visibility CN theo checkbox panel — không bật cả cụm khi vào trục C. */
export function syncCnFromCheckboxes() {
  const api = infraApi();
  if (!api) return { ok: false, n: 0, layers: [] };
  const ready = api.getCnLayers?.() || [];
  const onKeys = [];
  for (const [sector, key] of Object.entries(SECTOR_TO_CN)) {
    const on = sectorHasOnLayer(sector);
    if (!ready.includes(key)) continue;
    try { api.setLayerVisible(key, on); } catch { /* */ }
    if (on) onKeys.push(key);
  }
  // infra-roads PMTiles ≠ «Mạng lưới đường» OSM (#chk_roads → roadNetworkGl).
  const roadsOn = sectorHasOnLayer('giao-thong');
  try { api.setLayerVisible('roads', roadsOn); } catch { /* */ }
  syncBridgesToTraffic();
  return { ok: true, n: onKeys.length, layers: onKeys, ready };
}

function bridgesApi() {
  return window.__maplibreBridges || null;
}

function setBridgesVisible(on) {
  const api = bridgesApi();
  if (api?.setVisible) {
    api.setVisible(!!on);
    return;
  }
  const map = mapGl();
  if (!map) return;
  for (const id of [
    BRIDGE_LAYER_SIDES_CASING,
    BRIDGE_LAYER_FLARE_CASING,
    BRIDGE_LAYER_SIDES,
    BRIDGE_LAYER_FLARE,
    BRIDGE_LAYER_HIT
  ]) {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    }
  }
}

/** true nếu lớp line cn_giao_thong đang visible (cùng cơ chế bật GT). */
export function isCnGiaoThongOn() {
  const map = mapGl();
  if (!map) return false;
  const id = 'infra-cn-cn_giao_thong-line';
  if (!map.getLayer(id)) {
    // Chưa mount PMTiles CN — bật theo checkbox ngành giao thông (vd. «Cầu…»).
    return lastSyncedAxis === 'hatang' && sectorHasOnLayer('giao-thong');
  }
  try {
    return map.getLayoutProperty(id, 'visibility') !== 'none';
  } catch {
    return false;
  }
}

/** Cầu chỉ khi trục C + lớp giao thông đang bật (CN PMTiles hoặc checkbox ngành). */
export function syncBridgesToTraffic() {
  const on = lastSyncedAxis === 'hatang'
    && (isCnGiaoThongOn() || sectorHasOnLayer('giao-thong'));
  setBridgesVisible(on);
  return on;
}

function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

async function fetchJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

function ringCentroid(ring) {
  if (!ring?.length) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (const p of ring) {
    if (!Array.isArray(p) || p.length < 2) continue;
    sx += +p[0];
    sy += +p[1];
    n += 1;
  }
  if (!n) return null;
  return [sx / n, sy / n];
}

function geomCentroid(geom) {
  if (!geom) return null;
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'Polygon') return ringCentroid(geom.coordinates?.[0]);
  if (geom.type === 'MultiPolygon') return ringCentroid(geom.coordinates?.[0]?.[0]);
  return null;
}

/**
 * Gỡ banner NYI cũ (nếu còn). Raster đã bật qua checkbox → DOM overlay.
 * @param {'qhc25'|'qhc10'} level
 */
export function setQhcRasterNyiNotice(level, on) {
  const id = level === 'qhc10' ? 'maplibreQhc10Nyi' : 'maplibreQhc25Nyi';
  const el = document.getElementById(id);
  if (el) el.hidden = true;
  if (on) {
    try { window.__maplibreQhcRaster?.syncFromPanel?.(); } catch { /* */ }
  }
}

export function setQhc25NyiNotice(on) {
  setQhcRasterNyiNotice('qhc25', on);
}

/** Opacity tô đô thị/xã theo zoom + thanh Độ trong suốt (parity SealCanvas Leaflet). */
export function syncUrbanFillOpacity(map = mapGl()) {
  if (!map?.getLayer) return { ok: false };
  const z = typeof map.getZoom === 'function' ? map.getZoom() : 10;
  const dvhcMode = !!document.getElementById('chk_dvhc')?.checked
    && !document.getElementById('chk_urban')?.checked;
  // Cùng khung: ML zoom ≈ LF − 1 → zoomFillLf để khớp SealCanvas zoomFill(LF z).
  // (dvhcMode trước dùng zoomFill(z) khiến tô đỏ/cam đậm gấp ~2 ở z12 vs LF z13.)
  const baseOp = zoomFillLf(z);
  const op = urbanFocusDimmed ? 0 : baseOp * userFillMul;
  const ruralOp = urbanFocusDimmed ? 0 : op * 0.5;
  // Tab ĐVHC: độ đục theo phân loại của cột HT/QH đang xem (cùng nguồn với màu tô).
  const levelKey = dvhcMode
    ? (dvhcFillMode === 'QH' ? 'levelDvhcQh' : 'level')
    : (adminUrbanSide === 'QH' ? 'levelQh' : 'level');
  if (map.getLayer('overlay-admin-fill')) {
    try {
      // Focus đô thị: Leaflet ẩn pane tô (.urban-focused) — GL opacity 0 để lộ phủ QHC/QHPK/QHCT.
      if (urbanFocusDimmed) {
        map.setPaintProperty('overlay-admin-fill', 'fill-opacity', 0);
      } else {
        map.setPaintProperty('overlay-admin-fill', 'fill-opacity', [
          'case',
          ['==', ['get', levelKey], 'rural'],
          ruralOp,
          op
        ]);
      }
    } catch { /* */ }
  }
  if (map.getLayer(LYR.urbanFill)) {
    // Part loại III (Sịa…) cùng opacity với tô phường loại III (SealCanvas Leaflet = zoomFill×mul).
    // Không +0.35 — trước đó cam part quá đậm so với III cùng bản đồ.
    try {
      map.setPaintProperty(LYR.urbanFill, 'fill-opacity', op);
    } catch { /* */ }
  }
  // Badge ẩn khi z > 15 — khớp Leaflet BADGE_MAX_ZOOM (chỉ khi lớp đô thị đang bật).
  // z ≤ BADGE_SMALL_ZOOM_ML: thu II/III + ẩn tên (parity ua-zoom-low).
  try {
    const fillVis = map.getLayer(LYR.urbanFill)
      ? map.getLayoutProperty(LYR.urbanFill, 'visibility')
      : 'none';
    const badgeOn = fillVis !== 'none' && z <= BADGE_MAX_ZOOM;
    for (const id of [LYR.urbanCircle, LYR.urbanLabel]) {
      if (!map.getLayer(id)) continue;
      map.setLayoutProperty(id, 'visibility', badgeOn ? 'visible' : 'none');
    }
    if (map.getLayer(LYR.urbanCircle)) {
      map.setLayoutProperty(LYR.urbanCircle, 'icon-size', badgeIconSizeAt(z));
    }
    if (map.getLayer(LYR.urbanLabel)) {
      map.setPaintProperty(LYR.urbanLabel, 'text-opacity', badgeLabelOpacityAt(z));
    }
    map.getContainer()?.classList.toggle('ua-zoom-low', badgeOn && z <= BADGE_SMALL_ZOOM_ML);
  } catch { /* */ }
  return {
    ok: true, z, op, ruralOp, mul: userFillMul,
    badgeSmall: z <= BADGE_SMALL_ZOOM_ML
  };
}

/** Hệ số thanh Độ trong suốt trục A (0–1) — gọi từ urbanAreaLayer / legendPanel. */
export function setUrbanFillOpacityMul(v) {
  const next = Math.max(0, Math.min(1, Number(v)));
  if (!Number.isFinite(next)) return { ok: false };
  userFillMul = next;
  return syncUrbanFillOpacity();
}

/**
 * Ẩn/hiện tô phân loại khi chọn đô thị (parity CSS .urban-focused trên pane Leaflet).
 * Gọi từ urbanFocusGl lúc paint/clear.
 */
export function setUrbanFocusDimmed(on) {
  urbanFocusDimmed = !!on;
  return syncUrbanFillOpacity();
}

function bindUrbanZoomOpacity(map) {
  if (!map || urbanZoomBound) return;
  urbanZoomBound = true;
  map.on('zoom', () => {
    syncUrbanFillOpacity(map);
    import('./dvhcClassGl.js').then((m) => m.onDvhcBadgeZoom(map)).catch(() => {});
  });
  map.on('zoomend', () => {
    syncUrbanFillOpacity(map);
    import('./dvhcClassGl.js').then((m) => m.onDvhcBadgeZoom(map)).catch(() => {});
  });
}

/** mode: 'urban' (tô A) | 'qhc25' (viền vàng tỉnh/huyện). fillPropOverride: ép HT/QH khi tô từng nửa chia đôi. */
function styleAdminLayers(map, mode = 'urban', fillPropOverride = null) {
  if (map.getLayer('overlay-admin-fill')) {
    if (mode === 'qhc25') {
      map.setPaintProperty('overlay-admin-fill', 'fill-opacity', 0);
    } else {
      const fillProp = fillPropOverride || adminFillProp();
      map.setPaintProperty('overlay-admin-fill', 'fill-color', [
        'coalesce', ['get', fillProp], ['get', 'fillColor'], RURAL_FILL
      ]);
      syncUrbanFillOpacity(map);
    }
  }
  if (map.getLayer('overlay-admin-line')) {
    // Trục A + QHC25: ranh vàng ward nét liền (Leaflet WARD_BOUNDARY_LINE_STYLE).
    // Viền trắng vùng đô thị = LYR.urbanOutline (solid, vẽ trên ward).
    map.setPaintProperty('overlay-admin-line', 'line-color', WARD_LINE);
    map.setPaintProperty('overlay-admin-line', 'line-width', mode === 'qhc25' ? 2.2 : 2);
    map.setPaintProperty('overlay-admin-line', 'line-opacity', 1);
    // [1,0] = nét liền (planning.js). null có thể throw; [1] một phần tử = nét đứt.
    try { map.setPaintProperty('overlay-admin-line', 'line-dasharray', [1, 0]); } catch { /* */ }
  }
  if (map.getLayer(LYR.urbanOutline)) {
    try {
      map.setLayoutProperty(LYR.urbanOutline, 'visibility', mode === 'urban' ? 'visible' : 'none');
      map.setPaintProperty(LYR.urbanOutline, 'line-dasharray', [1, 0]);
    } catch { /* */ }
  }
  if (map.getLayer(LYR.urbanFill)) {
    try {
      map.setLayoutProperty(LYR.urbanFill, 'visibility', mode === 'urban' ? 'visible' : 'none');
    } catch { /* */ }
  }
}

/**
 * Đổi polygon đô thị → MultiLineString mọi vành (outer + hole).
 * Giữ API cho shot/probe; paint chính dùng polygon source + line layer.
 */
function urbanOutlineLines(fc) {
  const feats = [];
  for (const f of fc?.features || []) {
    const g = f.geometry;
    if (!g) continue;
    const rings = [];
    if (g.type === 'Polygon') {
      for (const ring of g.coordinates || []) {
        if (ring?.length >= 2) rings.push(ring);
      }
    } else if (g.type === 'MultiPolygon') {
      for (const poly of g.coordinates || []) {
        for (const ring of poly || []) {
          if (ring?.length >= 2) rings.push(ring);
        }
      }
    } else if (g.type === 'LineString' || g.type === 'MultiLineString') {
      feats.push({ type: 'Feature', properties: f.properties || {}, geometry: g });
      continue;
    }
    if (!rings.length) continue;
    feats.push({
      type: 'Feature',
      properties: f.properties || {},
      geometry: rings.length === 1
        ? { type: 'LineString', coordinates: rings[0] }
        : { type: 'MultiLineString', coordinates: rings }
    });
  }
  return { type: 'FeatureCollection', features: feats };
}

/** Tô vùng đô thị một phần xã — màu LEVEL_FILL theo cls (III = cam #fb923c). */
function buildUrbanAreaFills(fc, urbans) {
  const byId = new Map((urbans || []).map((u) => [u.id, u]));
  const feats = [];
  for (const f of fc?.features || []) {
    const u = byId.get(f.properties?.id);
    if (!u || u.city || f.geometry?.type === 'Point') continue;
    // Leaflet: chỉ tô khi u.part && LEVEL_FILL[u.cls]; vision không part → dựa tô phường.
    const fill = u.part ? LEVEL_FILL[u.cls] : null;
    if (!fill) continue;
    feats.push({
      type: 'Feature',
      properties: {
        id: u.id,
        name: u.name,
        cls: u.cls,
        fillColor: fill
      },
      geometry: f.geometry
    });
  }
  return { type: 'FeatureCollection', features: feats };
}

/**
 * Đục nền xanh xã dưới vùng đô thị part.
 * MapLibre fill-opacity < 1 để lộ vệ tinh; nếu giữ xanh xã dưới cam III thì pixel nhìn như xanh
 * (Sịa trên Quảng Điền). Leaflet SealCanvas vẽ town opaque trên pane riêng — cùng ý: không để
 * xanh xã nằm dưới part. Không phải highlight hover.
 */
function punchRuralUnderParts(admin, urbanFc, urbans) {
  const t = typeof window !== 'undefined' ? window.turf : null;
  if (!t?.difference || !admin?.features?.length) return admin;
  const parts = buildUrbanAreaFills(urbanFc, urbans).features;
  if (!parts.length) return admin;
  let mask = null;
  for (const p of parts) {
    try {
      const feat = p.type === 'Feature' ? p : { type: 'Feature', properties: {}, geometry: p };
      mask = mask ? (t.union(mask, feat) || mask) : feat;
    } catch { /* giữ mask */ }
  }
  if (!mask) return admin;
  const out = [];
  for (const f of admin.features) {
    const fill = f.properties?.fillColor || f.properties?.fillColorHt;
    const isRural = fill === RURAL_FILL || f.properties?.level === 'rural';
    if (!isRural) {
      out.push(f);
      continue;
    }
    try {
      const base = {
        type: 'Feature',
        properties: { ...(f.properties || {}) },
        geometry: f.geometry
      };
      const diff = t.difference(base, mask);
      if (!diff) continue;
      if (diff.type === 'FeatureCollection') {
        for (const df of diff.features || []) {
          if (!df?.geometry) continue;
          out.push({
            type: 'Feature',
            properties: { ...base.properties, ...(df.properties || {}) },
            geometry: df.geometry
          });
        }
      } else if (diff.geometry) {
        out.push({
          type: 'Feature',
          properties: { ...base.properties, ...(diff.properties || {}) },
          geometry: diff.geometry
        });
      }
    } catch {
      out.push(f);
    }
  }
  return { type: 'FeatureCollection', features: out };
}

/** Viền trắng vùng đô thị (solid) — parity Leaflet groups.lines; vẽ trên ranh vàng ward. */
function ensureUrbanOutlineLayer(map) {
  if (!map.getSource(SRC.urbanOutline)) {
    // tolerance 0: ranh loại I Huế nhiều đỉnh — tránh geojson-vt cắt mất đoạn.
    map.addSource(SRC.urbanOutline, { type: 'geojson', data: emptyFc(), tolerance: 0 });
  }
  if (!map.getLayer(LYR.urbanOutline)) {
    // Sau overlay-admin-line → trắng đè vàng chỗ trùng; trước badge.
    const before = map.getLayer(LYR.urbanCircle) ? LYR.urbanCircle
      : map.getLayer(LYR.urbanLabel) ? LYR.urbanLabel
        : undefined;
    const spec = {
      id: LYR.urbanOutline,
      type: 'line',
      source: SRC.urbanOutline,
      layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': URBAN_LINE,
        'line-width': 2.5,
        'line-opacity': 0.95,
        // Ép nét liền lúc tạo — tránh thừa dash từ style trước / fallback sai.
        'line-dasharray': [1, 0]
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
}

function ensureUrbanAreaFillLayer(map) {
  if (!map.getSource(SRC.urbanAreas)) {
    map.addSource(SRC.urbanAreas, { type: 'geojson', data: emptyFc(), tolerance: 0 });
  }
  if (!map.getLayer(LYR.urbanFill)) {
    // Trên tô phường (xanh xã) → dưới nét vàng ward / viền trắng đô thị.
    const before = map.getLayer('overlay-admin-line') ? 'overlay-admin-line'
      : map.getLayer(LYR.urbanOutline) ? LYR.urbanOutline
        : map.getLayer(LYR.urbanCircle) ? LYR.urbanCircle
          : undefined;
    const spec = {
      id: LYR.urbanFill,
      type: 'fill',
      source: SRC.urbanAreas,
      layout: { visibility: 'none' },
      paint: {
        'fill-color': ['coalesce', ['get', 'fillColor'], LEVEL_FILL.III],
        // Mặc định z≤10; syncUrbanFillOpacity ghi đè theo zoom + slider.
        'fill-opacity': zoomFillLf(10)
      },
      filter: [
        'any',
        ['==', ['geometry-type'], 'Polygon'],
        ['==', ['geometry-type'], 'MultiPolygon']
      ]
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  // Đảm bảo không bị admin-fill đè (move sau khi cả hai đã có).
  try {
    if (map.getLayer('overlay-admin-fill') && map.getLayer(LYR.urbanFill)) {
      map.moveLayer(LYR.urbanFill, map.getLayer('overlay-admin-line') ? 'overlay-admin-line' : undefined);
    }
  } catch { /* */ }
}

function setUrbanAreaFillData(map, fc, urbans) {
  ensureUrbanAreaFillLayer(map);
  const src = map.getSource(SRC.urbanAreas);
  if (src && typeof src.setData === 'function') {
    src.setData(buildUrbanAreaFills(fc, urbans));
  }
}

/** Loại I vẽ trước, III sau — khớp Leaflet CLS_RANK (nét nhỏ đè nét lớn). */
const URBAN_CLS_RANK = { I: 0, II: 1, III: 2 };

function setUrbanOutlineData(map, fc) {
  ensureUrbanOutlineLayer(map);
  const src = map.getSource(SRC.urbanOutline);
  if (src && typeof src.setData === 'function') {
    // LineString từng vành (ringLineFeaturesFromGeom / mode full) — cùng nguồn
    // urban614/urbanVision như Leaflet; tránh mép tile khi stroke Polygon.
    const raw = fc?.type === 'FeatureCollection' ? fc : emptyFc();
    const byId = new Map((adminUrbanSide === 'QH' ? URBANS_VISION : URBANS_614).map((u) => [u.id, u]));
    const ranked = [...(raw.features || [])]
      .filter((f) => f?.geometry && f.geometry.type !== 'Point')
      .sort((a, b) => {
        const ra = URBAN_CLS_RANK[byId.get(a.properties?.id)?.cls] ?? 3;
        const rb = URBAN_CLS_RANK[byId.get(b.properties?.id)?.cls] ?? 3;
        return ra - rb;
      });
    const outlineFeats = [];
    for (const f of ranked) {
      outlineFeats.push(...ranhOutlineFeatures(f, 14, 'full'));
    }
    src.setData({ type: 'FeatureCollection', features: outlineFeats });
  }
  // Giữ thứ tự: fill → admin-line → outline trắng → badge (parity pane Leaflet).
  try {
    if (map.getLayer(LYR.urbanFill) && map.getLayer('overlay-admin-line')) {
      map.moveLayer(LYR.urbanFill, 'overlay-admin-line');
    }
    const beforeBadge = map.getLayer(LYR.urbanCircle) ? LYR.urbanCircle
      : map.getLayer(LYR.urbanLabel) ? LYR.urbanLabel
        : undefined;
    if (map.getLayer(LYR.urbanOutline)) {
      map.moveLayer(LYR.urbanOutline, beforeBadge);
    }
  } catch { /* */ }
}

const SCOPE_FILL = '#22d3ee';
const SCOPE_LINE = '#22d3ee';

function ensureUrbanScopeLayers(map) {
  if (!map.getSource(SRC.urbanScope)) {
    map.addSource(SRC.urbanScope, { type: 'geojson', data: emptyFc(), tolerance: 0 });
  }
  const before = map.getLayer(LYR.urbanCircle) ? LYR.urbanCircle
    : map.getLayer(LYR.urbanLabel) ? LYR.urbanLabel
      : undefined;
  if (!map.getLayer(LYR.urbanScopeFill)) {
    const spec = {
      id: LYR.urbanScopeFill,
      type: 'fill',
      source: SRC.urbanScope,
      layout: { visibility: 'none' },
      paint: { 'fill-color': SCOPE_FILL, 'fill-opacity': 0.06 },
      filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]]
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
  if (!map.getLayer(LYR.urbanScopeLine)) {
    const spec = {
      id: LYR.urbanScopeLine,
      type: 'line',
      source: SRC.urbanScope,
      layout: {
        visibility: 'none',
        'line-cap': 'round',
        'line-join': 'round'
      },
      paint: {
        'line-color': SCOPE_LINE,
        'line-width': 3.5,
        'line-opacity': 1,
        'line-dasharray': [2, 1.2]
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  }
}

/** Highlight + fitBounds khi chọn đô thị (list / map) — parity Leaflet paintGeom. */
export function paintUrbanScope(feature, { fit = true } = {}) {
  const map = mapGl();
  if (!map || !feature?.geometry) return { ok: false };
  ensureUrbanScopeLayers(map);
  const fc = feature.type === 'FeatureCollection'
    ? feature
    : { type: 'FeatureCollection', features: [feature.type === 'Feature' ? feature : { type: 'Feature', properties: {}, geometry: feature.geometry || feature }] };
  map.getSource(SRC.urbanScope)?.setData(fc);
  for (const id of [LYR.urbanScopeFill, LYR.urbanScopeLine]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  }
  if (fit && typeof map.fitBounds === 'function') {
    try {
      const coords = [];
      const walk = (g) => {
        if (!g) return;
        if (g.type === 'Polygon') g.coordinates.forEach((r) => r.forEach((c) => coords.push(c)));
        else if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => p.forEach((r) => r.forEach((c) => coords.push(c))));
        else if (g.type === 'LineString') g.coordinates.forEach((c) => coords.push(c));
        else if (g.type === 'MultiLineString') g.coordinates.forEach((l) => l.forEach((c) => coords.push(c)));
      };
      for (const f of fc.features || []) walk(f.geometry);
      if (coords.length) {
        let w = Infinity;
        let s = Infinity;
        let e = -Infinity;
        let n = -Infinity;
        for (const [lng, lat] of coords) {
          if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
          if (lng < w) w = lng;
          if (lat < s) s = lat;
          if (lng > e) e = lng;
          if (lat > n) n = lat;
        }
        if (Number.isFinite(w) && w < e && s < n) {
          let padding = { top: 40, bottom: 40, left: 40, right: 40 };
          try {
            const p = window.__maplibreAxes?.cityFramePaddingGl?.();
            if (p && typeof p === 'object') padding = { ...padding, ...p };
          } catch { /* */ }
          map.fitBounds([[w, s], [e, n]], {
            padding,
            duration: 600,
            maxZoom: 14
          });
        }
      }
    } catch { /* */ }
  }
  return { ok: true, n: fc.features?.length || 0 };
}

export function clearUrbanScope() {
  const map = mapGl();
  if (!map) return { ok: false };
  ensureUrbanScopeLayers(map);
  map.getSource(SRC.urbanScope)?.setData(emptyFc());
  for (const id of [LYR.urbanScopeFill, LYR.urbanScopeLine]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  }
  return { ok: true };
}

/** Bảng màu phân loại đô thị — test chống tái phát. */
export {
  LEVEL_FILL,
  RURAL_FILL,
  buildUrbanAreaFills,
  punchRuralUnderParts,
  urbanOutlineLines,
  LYR as URBAN_LYR,
  SRC as URBAN_SRC
};

async function ensureUrbanBadgeLayers(map) {
  if (!map.getSource(SRC.urbanPts)) {
    map.addSource(SRC.urbanPts, { type: 'geojson', data: emptyFc() });
  }
  await registerInfraIcons(map).catch(() => {});
  // Badge I/II/III = sprite SVG raster (khớp .ua-badge Leaflet); không dùng circle tô đặc.
  if (map.getLayer(LYR.urbanCircle) && map.getLayer(LYR.urbanCircle)?.type === 'circle') {
    try { map.removeLayer(LYR.urbanCircle); } catch { /* */ }
  }
  if (!map.getLayer(LYR.urbanCircle)) {
    map.addLayer({
      id: LYR.urbanCircle,
      type: 'symbol',
      source: SRC.urbanPts,
      layout: {
        'icon-image': urbanBadgeImageExpr(),
        'icon-size': 1,
        'icon-anchor': 'bottom',
        'icon-offset': [0, -2],
        'icon-allow-overlap': true,
        'icon-ignore-placement': false,
        'symbol-sort-key': [
          'match', ['get', 'cls'],
          'I', 0,
          'II', 1,
          2
        ],
        visibility: 'none'
      }
    });
  }
  // Tên đô thị dưới badge — khớp .ua-badge-name (không nhét số La Mã vào text).
  if (!map.getLayer(LYR.urbanLabel)) {
    map.addLayer({
      id: LYR.urbanLabel,
      type: 'symbol',
      source: SRC.urbanPts,
      layout: {
        'text-field': ['upcase', ['coalesce', ['get', 'name'], '']],
        'text-size': [
          'match', ['get', 'cls'],
          'I', 12,
          'II', 11,
          11
        ],
        'text-font': ['Roboto Regular'],
        'text-offset': [
          'match', ['get', 'cls'],
          'I', ['literal', [0, 0.55]],
          'II', ['literal', [0, 0.45]],
          ['literal', [0, 0.4]]
        ],
        'text-anchor': 'top',
        'text-max-width': 12,
        'text-optional': true,
        'text-allow-overlap': false,
        'text-letter-spacing': 0.02,
        visibility: 'none'
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': '#000000',
        'text-halo-width': 1.4
      }
    });
  }
  // Tem tên 40 phường/xã — Leaflet .ward-label-text (pane wardLabelPane; hiện mọi zoom).
  // minzoom 8: khung CITY_BOUNDS (~z9–10) vẫn thấy nhãn như Leaflet.
  if (!map.getLayer('axis-ward-label') && map.getSource('overlay-admin')) {
    map.addLayer({
      id: 'axis-ward-label',
      type: 'symbol',
      source: 'overlay-admin',
      minzoom: 8,
      layout: {
        'text-field': ['coalesce', ['get', 'tenXa'], ['get', 'name'], ''],
        'text-size': [
          'interpolate', ['linear'], ['zoom'],
          8, 7,
          11, 9,
          14, 12,
          17, 16
        ],
        'text-font': ['Roboto Regular'],
        'text-anchor': 'center',
        'text-optional': true,
        'text-allow-overlap': false,
        'text-padding': 2,
        visibility: 'none'
      },
      paint: {
        'text-color': '#f8fafc',
        'text-halo-color': 'rgba(15,23,42,0.85)',
        'text-halo-width': 1.4
      }
    });
  }
}

function buildUrbanPts(fc, urbans) {
  const byId = new Map((urbans || []).map((u) => [u.id, u]));
  const pts = [];
  for (const f of fc?.features || []) {
    const u = byId.get(f.properties?.id);
    if (!u) continue;
    const anchor = Array.isArray(f.properties?.anchor)
      ? f.properties.anchor
      : geomCentroid(f.geometry);
    if (!anchor || !Number.isFinite(+anchor[0]) || !Number.isFinite(+anchor[1])) continue;
    pts.push({
      type: 'Feature',
      properties: { id: u.id, name: u.name, cls: u.cls },
      geometry: { type: 'Point', coordinates: [+anchor[0], +anchor[1]] }
    });
  }
  return { type: 'FeatureCollection', features: pts };
}

/**
 * Đổi tô phường + badge đô thị HT⇄QH (parity showUrbanPlanOnBase).
 * Dùng setPaintProperty + setData — không chỉ lúc boot.
 */
export async function setAdminUrbanSide(side) {
  const map = mapGl();
  adminUrbanSide = side === 'QH' ? 'QH' : 'HT';
  if (!map) return { ok: false, side: adminUrbanSide };
  if (map.getLayer('overlay-admin-fill')) {
    const fillProp = adminFillProp();
    try {
      map.setPaintProperty('overlay-admin-fill', 'fill-color', [
        'coalesce', ['get', fillProp], ['get', 'fillColor'], RURAL_FILL
      ]);
    } catch { /* */ }
  }
  if (!urbanPtsFcHt && urbanPtsFc) urbanPtsFcHt = urbanPtsFc;
  if (adminUrbanSide === 'QH') {
    if (!urbanPtsFcQh) {
      const raw = await fetchJson(URBAN_VISION_URL).catch(() => emptyFc());
      const fc = raw?.type === 'FeatureCollection' ? raw : emptyFc();
      urbanOutlineFcQh = fc;
      urbanPtsFcQh = buildUrbanPts(fc, URBANS_VISION);
    }
    map.getSource(SRC.urbanPts)?.setData(urbanPtsFcQh);
    setUrbanOutlineData(map, urbanOutlineFcQh || emptyFc());
    setUrbanAreaFillData(map, urbanOutlineFcQh || emptyFc(), URBANS_VISION);
    if (adminFc) {
      const { setOverlayData: setOv } = await import('./overlay.js');
      setOv(map, 'admin', punchRuralUnderParts(adminFc, urbanOutlineFcQh || emptyFc(), URBANS_VISION));
    }
  } else if (urbanPtsFcHt) {
    map.getSource(SRC.urbanPts)?.setData(urbanPtsFcHt);
    setUrbanOutlineData(map, urbanFc || emptyFc());
    setUrbanAreaFillData(map, urbanFc || emptyFc(), URBANS_614);
    if (adminFc) {
      const { setOverlayData: setOv } = await import('./overlay.js');
      setOv(map, 'admin', punchRuralUnderParts(adminFc, urbanFc || emptyFc(), URBANS_614));
    }
  }
  styleAdminLayers(map, 'urban');
  // Tem ĐVHC theo mode cột HT/QH của tab Đơn vị hành chính (dvhcClassLayer.setDvhcClassMode),
  // không reset theo adminUrbanSide — tab ĐVHC luôn gọi showUrbanPlanOnBase(false) nên trước đây tem kẹt HT.
  return {
    ok: true,
    side: adminUrbanSide,
    urbanN: (adminUrbanSide === 'QH' ? urbanPtsFcQh : urbanPtsFcHt)?.features?.length || 0,
    coloredWards: countAdminUrbanFills(adminUrbanSide)
  };
}

/** Số phường/xã đang tô đỏ/cam (không xanh xã) theo side. */
export function countAdminUrbanFills(side = adminUrbanSide) {
  const prop = side === 'QH' ? 'fillColorQh' : 'fillColorHt';
  let n = 0;
  for (const f of adminFc?.features || []) {
    const c = f.properties?.[prop] || f.properties?.fillColor;
    if (c && c !== RURAL_FILL) n += 1;
  }
  return n;
}

async function ensureAdminFcCache() {
  if (!adminFc) {
    const raw = await fetchJson(WARD_URL);
    const feats = (raw?.features || []).map((f) => {
      const name = f.properties?.tenXa || f.properties?.name || '';
      const lvlHt = wardLevel614(name)?.level || null;
      const lvlQh = visionLevel(name)?.level || null;
      const fillHt = levelFill(lvlHt);
      const fillQh = levelFill(lvlQh);
      const lvlDvhcHt = dvhcMapLevel(name, 'HT');
      const lvlDvhcQh = dvhcMapLevel(name, 'QH');
      return {
        ...f,
        properties: {
          ...(f.properties || {}),
          fillColorHt: fillHt,
          fillColorQh: fillQh,
          fillColor: fillHt,
          level: lvlHt || 'rural',
          levelQh: lvlQh || 'rural',
          fillColorDvhcHt: levelFill(lvlDvhcHt),
          fillColorDvhcQh: levelFill(lvlDvhcQh),
          levelDvhcQh: lvlDvhcQh || 'rural'
        }
      };
    });
    adminFc = { type: 'FeatureCollection', features: feats };
  }
  if (!urbanPtsFc) {
    const urban = await fetchJson(URBAN_URL).catch(() => emptyFc());
    urbanFc = urban?.type === 'FeatureCollection' ? urban : emptyFc();
    urbanPtsFc = buildUrbanPts(urbanFc, URBANS_614);
    urbanPtsFcHt = urbanPtsFc;
  }
  return { adminFc, urbanPtsFc };
}

/**
 * Tô admin+badge đô thị lên một map (chính hoặc planMap).
 * mode: ht (QĐ 614) | qh (QĐ 756) — từ #313; giữ fillColorHt/Qh + viền trắng outline.
 */
export async function paintUrbanOnMap(map, mode = 'ht') {
  if (!map) return { ok: false, n: 0 };
  const { installOverlaySources, setOverlayData: setOv } = await import('./overlay.js');
  installOverlaySources(map);
  await ensureAdminFcCache();
  let fc = adminFc;
  let pts = urbanPtsFc;
  let outlineFc = urbanFc || emptyFc();
  if (mode === 'qh') {
    const feats = (adminFc.features || []).map((f) => {
      const name = f.properties?.tenXa || f.properties?.name || '';
      const lvl = visionLevel(name)?.level || null;
      return {
        ...f,
        properties: {
          ...(f.properties || {}),
          fillColor: lvl ? (LEVEL_FILL[lvl] || RURAL_FILL) : RURAL_FILL,
          fillColorQh: lvl ? (LEVEL_FILL[lvl] || RURAL_FILL) : RURAL_FILL,
          level: lvl || 'rural'
        }
      };
    });
    fc = { type: 'FeatureCollection', features: feats };
    const vision = await fetchJson(URBAN_VISION_URL).catch(() => emptyFc());
    pts = buildUrbanPts(vision, URBANS_VISION);
    outlineFc = vision?.type === 'FeatureCollection' ? vision : emptyFc();
  }
  const urbans = mode === 'qh' ? URBANS_VISION : URBANS_614;
  // Đục xanh xã dưới part trước khi gắn source — cam III (Sịa…) không bị lẫn xanh.
  const adminPaint = punchRuralUnderParts(fc, outlineFc, urbans);
  setOv(map, 'admin', adminPaint);
  // Ép fill theo mode pane — không dùng adminUrbanSide global (HT khi nửa phải đang QH).
  styleAdminLayers(map, 'urban', mode === 'qh' ? 'fillColorQh' : 'fillColorHt');
  await ensureUrbanBadgeLayers(map);
  ensureUrbanOutlineLayer(map);
  ensureUrbanAreaFillLayer(map);
  bindUrbanZoomOpacity(map);
  map.getSource(SRC.urbanPts)?.setData(pts);
  setUrbanOutlineData(map, outlineFc);
  setUrbanAreaFillData(map, outlineFc, urbans);
  for (const id of [
    'overlay-admin-fill', 'overlay-admin-line', LYR.urbanFill, LYR.urbanOutline, LYR.urbanCircle, LYR.urbanLabel
  ]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
  }
  syncUrbanFillOpacity(map);
  return {
    ok: true,
    n: (fc.features?.length || 0) + (pts.features?.length || 0),
    mode,
    layer: 'overlay-admin+urban-badge',
    partFills: buildUrbanAreaFills(outlineFc, mode === 'qh' ? URBANS_VISION : URBANS_614).features.length
  };
}

export async function ensureAdminOverlay() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  const painted = await paintUrbanOnMap(map, adminUrbanSide === 'QH' ? 'qh' : 'ht');
  await setAdminUrbanSide(adminUrbanSide);
  return {
    ...painted,
    colored: countAdminUrbanFills(adminUrbanSide),
    side: adminUrbanSide
  };
}

/** Ẩn lô/ranh quy hoạch khi đang so sánh đô thị HT|QH (tránh màu lô đè lên tô A). */
function hidePlanLayersOn(map) {
  if (!map?.getStyle) return;
  for (const layer of map.getStyle()?.layers || []) {
    const id = String(layer.id || '');
    if (!id.startsWith('plan-') && !id.startsWith('axis-qhc25') && !id.startsWith('axis-qhct')) continue;
    try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
  }
}

/** Chia đôi trục A: trái = HT (614), phải = QH (756) — parity Leaflet (#313). */
export async function paintUrbanSplitPair(main, plan) {
  hidePlanLayersOn(main);
  hidePlanLayersOn(plan);
  try { await ensureQhc25Vision(false); } catch { /* */ }
  const left = await paintUrbanOnMap(main, 'ht');
  const right = plan ? await paintUrbanOnMap(plan, 'qh') : { ok: false, n: 0 };
  hidePlanLayersOn(main);
  hidePlanLayersOn(plan);
  return { left, right, ok: !!(left.ok && right.ok), n: (left.n || 0) + (right.n || 0) };
}

/** Ranh vàng QHC25 (Leaflet ward line) — không thay raster. */
export async function ensureQhc25Boundaries() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  await ensureAdminOverlay().catch(() => {});
  styleAdminLayers(map, 'qhc25');
  if (map.getLayer('overlay-admin-fill')) {
    map.setLayoutProperty('overlay-admin-fill', 'visibility', 'none');
  }
  if (map.getLayer('overlay-admin-line')) {
    map.setLayoutProperty('overlay-admin-line', 'visibility', 'visible');
  }
  for (const id of [LYR.urbanCircle, LYR.urbanLabel, LYR.urbanOutline, LYR.urbanFill]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  }
  syncWardLabelVisibility();
  const n = countRendered(['overlay-admin-line']);
  return {
    ok: n > 0 || !!(adminFc?.features?.length),
    n: n || (adminFc?.features?.length || 0),
    layer: 'overlay-admin-line'
  };
}

/** Tem phường/xã: khớp #chk_bound + body.ward-names-off (nút Aa Lớp nền). Ẩn khi pie HTXH. */
export function syncWardLabelVisibility() {
  const map = mapGl();
  if (!map?.getLayer('axis-ward-label')) return;
  const namesOn = !document.body.classList.contains('ward-names-off');
  const boundOn = !!document.getElementById('chk_bound')?.checked;
  const pieOn = document.body.classList.contains('ward-pie-mode')
    || document.getElementById('map')?.classList.contains('ward-pie-mode');
  try {
    map.setLayoutProperty(
      'axis-ward-label',
      'visibility',
      namesOn && boundOn && !pieOn ? 'visible' : 'none'
    );
  } catch { /* */ }
}

/**
 * Lớp nền «Ranh giới 40 Phường Xã» (#chk_bound) độc lập trục.
 * Tab ĐVHC (#chk_dvhc): chỉ tô admin (phường/xã) — ẩn outline/badge/part đô thị.
 * Tab Hệ thống đô thị (#chk_urban): tô admin + outline/badge/part — parity Leaflet syncAdminClassMaps.
 */
export async function applyBaseBoundVisibility() {
  const map = mapGl();
  if (!map) return { ok: false };
  const boundOn = !!document.getElementById('chk_bound')?.checked;
  const urban = !!document.getElementById('chk_urban')?.checked;
  const dvhc = !!document.getElementById('chk_dvhc')?.checked;
  const axis = lastSyncedAxis
    || browseState()?.axis
    || document.getElementById('layerMain')?.dataset?.active
    || '';
  const onAxisA = axis === 'hanhchinh';
  // syncAdminClassMaps chỉ bật một chk; tách visibility: ĐVHC = admin fill, đô thị = fill + outline/badge/part.
  const adminFillOn = onAxisA && (urban || dvhc);
  const urbanDecorOn = onAxisA && urban;
  const needData = boundOn || adminFillOn;
  if (needData) {
    try {
      const { installOverlaySources, setOverlayData: setOv } = await import('./overlay.js');
      installOverlaySources(map);
      await ensureAdminFcCache();
      await ensureUrbanBadgeLayers(map);
      ensureUrbanOutlineLayer(map);
      if (adminFillOn) {
        const outline = adminUrbanSide === 'QH'
          ? (urbanOutlineFcQh || emptyFc())
          : (urbanFc || emptyFc());
        const urbans = adminUrbanSide === 'QH' ? URBANS_VISION : URBANS_614;
        // Tab đô thị: đục xanh dưới part; tab ĐVHC: giữ nguyên tô phường/xã (không part).
        if (adminFc) {
          setOv(
            map,
            'admin',
            urbanDecorOn ? punchRuralUnderParts(adminFc, outline, urbans) : adminFc
          );
        }
        styleAdminLayers(map, 'urban');
        if (urbanDecorOn) {
          if (urbanPtsFc || urbanPtsFcHt) {
            map.getSource(SRC.urbanPts)?.setData(
              (adminUrbanSide === 'QH' ? urbanPtsFcQh : urbanPtsFcHt) || urbanPtsFc || emptyFc()
            );
          }
          setUrbanOutlineData(map, outline);
          setUrbanAreaFillData(map, outline, urbans);
        } else {
          // ĐVHC: xóa dữ liệu đô thị để không lộ khi bật lại visibility nhầm.
          map.getSource(SRC.urbanPts)?.setData(emptyFc());
          map.getSource(SRC.urbanOutline)?.setData(emptyFc());
          map.getSource(SRC.urbanAreas)?.setData(emptyFc());
        }
      } else {
        if (adminFc) setOv(map, 'admin', adminFc);
        styleAdminLayers(map, 'qhc25');
      }
    } catch (err) {
      console.warn('[maplibre] applyBaseBound', err);
    }
  }
  if (map.getLayer('overlay-admin-line')) {
    try {
      map.setLayoutProperty('overlay-admin-line', 'visibility', boundOn ? 'visible' : 'none');
    } catch { /* */ }
  }
  if (map.getLayer('overlay-admin-fill')) {
    try {
      map.setLayoutProperty('overlay-admin-fill', 'visibility', adminFillOn ? 'visible' : 'none');
      if (adminFillOn) syncUrbanFillOpacity(map);
    } catch { /* */ }
  }
  for (const id of [LYR.urbanFill, LYR.urbanOutline, LYR.urbanCircle, LYR.urbanLabel]) {
    if (!map.getLayer(id)) continue;
    try {
      map.setLayoutProperty(id, 'visibility', urbanDecorOn ? 'visible' : 'none');
    } catch { /* */ }
  }
  syncWardLabelVisibility();
  import('./dvhcClassGl.js')
    .then((m) => m.setDvhcBadgeVisible(!!(adminFillOn && dvhc && !urban)))
    .catch(() => {});
  return { ok: true, boundOn, fillOn: adminFillOn, urbanDecorOn, urban, dvhc };
}

function setAdminVisible(on) {
  const map = mapGl();
  if (!map) return;
  if (on) styleAdminLayers(map, 'urban');
  for (const id of [
    'overlay-admin-fill', 'overlay-admin-line', LYR.urbanFill, LYR.urbanOutline, LYR.urbanCircle, LYR.urbanLabel
  ]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }
  syncWardLabelVisibility();
}

// Ranh QHCT: chỉ từ polygon đầy đủ của catalog. Không đọc mảnh PMTiles ranh_do_an
// (mảnh bị cắt theo lưới ô → nét lộ đường thẳng mép ô, đổi chỗ theo zoom).
/**
 * Đúng danh sách QHCT index (cùng panel 63 đồ án).
 * Chỉ polygon ranh thật: catalog Leaflet → (thiếu) geom PMTiles ranh_do_an.
 * CB-136 review: KHÔNG fallback bbox index (khung chữ nhật xanh đứt).
 */
function buildQhctRanhFeatures(map) {
  const bySlug = new Map();
  const byName = new Map();
  for (const p of state.projectCatalog || []) {
    if (!p?.boundary) continue;
    const name = p.tenQH || p.name || '';
    const levelHint = String(p.level || '').toUpperCase();
    if (planLevelOf(name) !== 'QHCT' && levelHint !== 'QHCT') continue;
    if (p.slug) bySlug.set(p.slug, p);
    if (name) byName.set(name, p);
  }
  const rows = schemesForLevel('qhct');
  const feats = [];
  for (const row of rows) {
    if (!row?.slug) continue;
    const hit = bySlug.get(row.slug) || byName.get(row.name);
    let geom = hit?.boundary || null;
    let source = 'catalog';
    if (!geom) continue;
    feats.push({
      type: 'Feature',
      properties: {
        id: row.slug,
        slug: row.slug,
        name: row.name || hit?.tenQH || row.slug,
        color: QHCT_RANH_COLOR,
        source,
        approximate: false
      },
      geometry: geom
    });
  }
  return feats;
}

function setQhctCatalogRanhVisible() {
  // Hiện/ẩn do ranhLayer.js (ô «Ranh quy hoạch» ở chú giải + tick đồ án panel trái).
  applyRanhVisibility();
}

/**
 * Ranh QHCT tổng quan = cùng nguồn Leaflet (projectCatalog.boundary).
 * PMTiles ranh_do_an hay drop/simplify ở zoom tỉnh → GeoJSON catalog không mất đối tượng.
 */
export async function ensureQhctCatalogRanh(on) {
  const map = mapGl();
  if (!map) return { n: 0, expected: schemesForLevel('qhct').length };
  if (!on) {
    setQhctCatalogRanhVisible(false);
    return { n: 0, expected: schemesForLevel('qhct').length };
  }
  if (!(state.projectCatalog || []).length) {
    try { await loadCatalog(); } catch { /* */ }
  }
  const expected = schemesForLevel('qhct').length;
  const feats = buildQhctRanhFeatures(map);
  // Không setData([]) khi build tạm rỗng (catalog chưa sẵn / query miss) — tránh mất ranh ở z cao.
  if (!feats.length && qhctRanhLastN > 0 && map.getSource(SRC.qhctRanh)) {
    setQhctCatalogRanhVisible(true);
    return {
      n: qhctRanhLastN,
      expected,
      kept: true,
      layers: {
        fillOk: !!map.getLayer(LYR.qhctRanhFill),
        lineOk: !!map.getLayer(LYR.qhctRanhLine)
      }
    };
  }
  qhctRanhLastN = feats.length;
  const fc = { type: 'FeatureCollection', features: feats };
  const outlineFeats = [];
  for (const f of feats) {
    outlineFeats.push(...ranhOutlineFeatures(f, 14, 'full'));
  }
  const outlineFc = { type: 'FeatureCollection', features: outlineFeats };
  try {
    if (!map.getSource(SRC.qhctRanh)) {
      map.addSource(SRC.qhctRanh, { type: 'geojson', data: fc });
    } else {
      map.getSource(SRC.qhctRanh).setData(fc);
    }
    if (!map.getSource(SRC.qhctRanhOutline)) {
      map.addSource(SRC.qhctRanhOutline, { type: 'geojson', data: outlineFc });
    } else {
      map.getSource(SRC.qhctRanhOutline).setData(outlineFc);
    }
  } catch (err) {
    return { n: 0, expected, err: String(err?.message || err) };
  }
  const before = schemeRanhBeforeId(map);
  const add = (def) => {
    if (map.getLayer(def.id)) return true;
    try {
      map.addLayer(def, before);
      return !!map.getLayer(def.id);
    } catch {
      try {
        map.addLayer(def);
        return !!map.getLayer(def.id);
      } catch (err2) {
        console.warn('[qhct-ranh]', def.id, err2);
        return false;
      }
    }
  };
  const fillOk = add({
    id: LYR.qhctRanhFill,
    type: 'fill',
    source: SRC.qhctRanh,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], QHCT_RANH_COLOR],
      'fill-opacity': QHCT_OUTLINE.fillOpacity,
      'fill-antialias': false,
      'fill-outline-color': 'rgba(0,0,0,0)'
    }
  });
  const lineOk = add({
    id: LYR.qhctRanhLine,
    type: 'line',
    source: SRC.qhctRanhOutline,
    layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], QHCT_RANH_COLOR],
      'line-width': [
        'interpolate', ['linear'], ['zoom'],
        10, 2.24,
        14, 3.2,
        16, 3.6
      ],
      'line-opacity': QHCT_OUTLINE.opacity,
      'line-dasharray': QHCT_OUTLINE.dash
    }
  });
  setQhctCatalogRanhVisible(fillOk || lineOk);
  liftSchemeRanhAboveAdmin(map, [LYR.qhctRanhFill, LYR.qhctRanhLine]);
  return {
    n: feats.length,
    real: feats.filter((f) => f.properties?.source === 'catalog').length,
    bbox: feats.filter((f) => f.properties?.approximate).length,
    expected,
    layers: { fillOk, lineOk }
  };
}

/** Số đồ án QHCT đang vẽ — parity với index tile / panel (cùng expected). */
export function countQhctRanhProjects() {
  const map = mapGl();
  const expected = schemesForLevel('qhct').length;
  let n = qhctRanhLastN;
  if ((!n || !map?.getLayer?.(LYR.qhctRanhLine)) && map?.querySourceFeatures && map.getSource?.(SRC.qhctRanh)) {
    try {
      const ids = new Set();
      for (const f of map.querySourceFeatures(SRC.qhctRanh) || []) {
        const id = f.properties?.id || f.properties?.slug || f.id;
        if (id != null) ids.add(String(id));
      }
      if (ids.size) n = ids.size;
    } catch { /* */ }
  }
  const hasLayer = !!(map?.getLayer?.(LYR.qhctRanhLine) || map?.getLayer?.(LYR.qhctRanhFill));
  return {
    n,
    expected,
    hasLayer,
    ok: hasLayer && n > 0 && n === expected
  };
}

/**
 * Neo z-order ranh QH: trên ranh 40 phường/xã (overlay-admin-*), dưới nhãn.
 * Tránh add trước overlay-admin-fill (ranh QH bị che dưới viền vàng ward).
 */
function schemeRanhBeforeId(map) {
  if (!map) return undefined;
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer('axis-ward-label')) return 'axis-ward-label';
  return undefined;
}

function liftSchemeRanhAboveAdmin(map, layerIds) {
  if (!map?.moveLayer) return;
  const before = schemeRanhBeforeId(map);
  for (const id of layerIds || []) {
    if (!map.getLayer(id)) continue;
    try {
      if (before) map.moveLayer(id, before);
      else map.moveLayer(id);
    } catch { /* */ }
  }
  // Đảm bảo nằm sau overlay-admin-line: move lần nữa nếu admin còn trên ranh.
  const admin = 'overlay-admin-line';
  if (!map.getLayer(admin)) return;
  for (const id of layerIds || []) {
    if (!map.getLayer(id)) continue;
    try {
      const order = (map.getStyle?.()?.layers || []).map((l) => l.id);
      if (order.indexOf(id) < order.indexOf(admin)) {
        if (before) map.moveLayer(id, before);
        else map.moveLayer(id);
      }
    } catch { /* */ }
  }
}

/** Bỏ lỗ nội bộ — parity Leaflet dropHoles (chỉ đường bao ngoài). */
function dropPolygonHoles(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') {
    return { type: 'Polygon', coordinates: [geom.coordinates[0]] };
  }
  if (geom.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: (geom.coordinates || []).map((rings) => [rings[0]])
    };
  }
  return geom;
}

/** Hợp 4 tiểu vùng khung.json — cùng unionTv() Leaflet (ranh QHC trung tâm). */
let qhc10CoreGeom = null;
let qhc10CoreLoad = null;

async function loadQhc10CoreBoundary() {
  if (qhc10CoreGeom) return qhc10CoreGeom;
  if (!qhc10CoreLoad) {
    qhc10CoreLoad = fetchJson(withAssetVersion(QHC2045.urls.frame))
      .then((doc) => {
        const tv = (doc?.features || []).filter(
          (f) => f?.properties?.k === 'tv' && f.geometry
        );
        if (!tv.length) return null;
        const t = typeof window !== 'undefined' ? window.turf : null;
        let acc = tv[0];
        if (t?.union && tv.length > 1) {
          for (let i = 1; i < tv.length; i += 1) {
            try { acc = t.union(acc, tv[i]) || acc; }
            catch {
              try {
                acc = t.union(
                  t.truncate(acc, { precision: 5 }),
                  t.truncate(tv[i], { precision: 5 })
                ) || acc;
              } catch { /* giữ phần đã gộp */ }
            }
          }
        } else if (tv.length > 1) {
          const coords = [];
          for (const f of tv) {
            const g = f.geometry;
            if (g.type === 'Polygon') coords.push(g.coordinates);
            else if (g.type === 'MultiPolygon') coords.push(...g.coordinates);
          }
          acc = {
            type: 'Feature',
            properties: {},
            geometry: { type: 'MultiPolygon', coordinates: coords }
          };
        }
        const raw = acc?.geometry || (acc?.type ? acc : null);
        qhc10CoreGeom = dropPolygonHoles(raw);
        return qhc10CoreGeom;
      })
      .catch(() => null)
      .finally(() => { qhc10CoreLoad = null; });
  }
  return qhc10CoreLoad;
}

// Ranh QHC: chỉ polygon đầy đủ (catalog + khung trung tâm). Không đọc mảnh PMTiles ranh_do_an.
/**
 * Ranh QHC 1/10.000 overview = catalog + khung trung tâm (Leaflet unionTv) + ranh_do_an đã ghép.
 * Không dùng bbox; outline luôn mode full (tránh tileEdgeLine lọc cạnh thẳng).
 */
function buildQhc10RanhFeatures(map, coreGeom = null) {
  const bySlug = new Map();
  const byName = new Map();
  for (const p of state.projectCatalog || []) {
    if (!p?.boundary) continue;
    const name = p.tenQH || p.name || '';
    const levelHint = String(p.level || '').toUpperCase();
    if (planLevelOf(name) !== 'QHC' && levelHint !== 'QHC') continue;
    if (p.slug) bySlug.set(p.slug, p);
    if (name) byName.set(name, p);
  }
  const rows = schemesForLevel('qhc');
  const feats = [];
  for (const row of rows) {
    if (!row?.slug) continue;
    const hit = bySlug.get(row.slug) || byName.get(row.name);
    let geom = hit?.boundary || null;
    let source = 'catalog';
    if (!geom && (row.center || row.slug === 'qhc-trung-tam') && coreGeom) {
      geom = coreGeom;
      source = 'khung';
    }
    if (!geom) continue;
    const name = row.name || hit?.tenQH || row.slug;
    const short = String(name)
      .replace(/^QHC\s+/i, '')
      .replace(/^Đồ án\s+/i, '')
      .trim() || name;
    feats.push({
      type: 'Feature',
      properties: {
        id: row.slug,
        slug: row.slug,
        name,
        short,
        ma_do_an: row.slug,
        cap: 'qhc',
        source,
        approximate: false
      },
      geometry: geom
    });
  }
  return feats;
}

function setQhc10CatalogRanhVisible() {
  // Hiện/ẩn do ranhLayer.js (ô «Ranh quy hoạch» ở chú giải + tick đồ án panel trái).
  applyRanhVisibility();
}

/**
 * Overview QHC 1/10.000: polygon ranh thật + nhãn (parity Leaflet đỏ đứt).
 * Ẩn PMTiles ranh_do_an (toàn khung bbox cam) khi lớp catalog đã gắn.
 */
export async function ensureQhc10CatalogRanh(on) {
  const map = mapGl();
  const expected = schemesForLevel('qhc').length;
  qhc10RanhWant = !!on;
  const my = ++qhc10RanhGen;
  if (!map) return { n: 0, expected };
  if (!on) {
    // Đợi microtask: nếu vừa có ensure(true) mới thì thôi không ẩn.
    await Promise.resolve();
    if (my !== qhc10RanhGen || qhc10RanhWant) {
      return { n: 0, expected, skipped: true };
    }
    setQhc10CatalogRanhVisible(false);
    return { n: 0, expected };
  }
  if (!(state.projectCatalog || []).length) {
    try { await loadCatalog(); } catch { /* */ }
  }
  // Chỉ bỏ nếu đã bị ensure(false) mới hơn (want=false), hoặc có true mới hơn sẽ hoàn tất.
  if (my !== qhc10RanhGen) {
    if (!qhc10RanhWant) return { n: 0, expected, stale: true };
    // True mới hơn đang chạy — để nó vẽ; không coi là lỗi.
    if (my !== qhc10RanhGen) return { n: qhc10RanhLastN, expected, superseded: true };
  }
  const coreGeom = await loadQhc10CoreBoundary();
  if (!qhc10RanhWant) return { n: 0, expected, stale: true };
  const feats = buildQhc10RanhFeatures(map, coreGeom);
  qhc10RanhLastN = feats.length;
  const fc = { type: 'FeatureCollection', features: feats };
  // Luôn full ring — parity qhpkRanhGl / PR #340 (clipped + tileEdgeLine mất cạnh thẳng).
  const outlineFeats = [];
  for (const f of feats) {
    outlineFeats.push(...ranhOutlineFeatures(f, 14, 'full'));
  }
  const outlineFc = { type: 'FeatureCollection', features: outlineFeats };
  try {
    if (!map.getSource(SRC.qhc10Ranh)) {
      map.addSource(SRC.qhc10Ranh, { type: 'geojson', data: fc });
    } else {
      map.getSource(SRC.qhc10Ranh).setData(fc);
    }
    if (!map.getSource(SRC.qhc10RanhOutline)) {
      map.addSource(SRC.qhc10RanhOutline, { type: 'geojson', data: outlineFc });
    } else {
      map.getSource(SRC.qhc10RanhOutline).setData(outlineFc);
    }
  } catch (err) {
    return { n: 0, expected, err: String(err?.message || err) };
  }
  if (!qhc10RanhWant) return { n: feats.length, expected, stale: true };
  const before = schemeRanhBeforeId(map);
  const add = (def) => {
    if (map.getLayer(def.id)) return true;
    try {
      map.addLayer(def, before);
      return !!map.getLayer(def.id);
    } catch {
      try {
        map.addLayer(def);
        return !!map.getLayer(def.id);
      } catch (err2) {
        console.warn('[qhc10-ranh]', def.id, err2);
        return false;
      }
    }
  };
  const fillOk = add({
    id: LYR.qhc10RanhFill,
    type: 'fill',
    source: SRC.qhc10Ranh,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': QHC10_OUTLINE.color,
      'fill-opacity': QHC10_OUTLINE.fillOpacity,
      'fill-antialias': false,
      'fill-outline-color': 'rgba(0,0,0,0)'
    }
  });
  const lineOk = add({
    id: LYR.qhc10RanhLine,
    type: 'line',
    source: SRC.qhc10RanhOutline,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': QHC10_OUTLINE.color,
      'line-width': QHC10_OUTLINE.weight,
      'line-opacity': QHC10_OUTLINE.opacity,
      'line-dasharray': QHC10_OUTLINE.dash
    }
  });
  const labelOk = add({
    id: LYR.qhc10RanhLabel,
    type: 'symbol',
    source: SRC.qhc10Ranh,
    layout: {
      visibility: 'none',
      'text-field': ['coalesce', ['get', 'short'], ['get', 'name']],
      'text-size': 12,
      'text-font': ['Noto Sans Regular'],
      'text-anchor': 'center',
      'text-max-width': 10,
      'text-allow-overlap': false,
      'symbol-placement': 'point'
    },
    paint: {
      'text-color': '#fecaca',
      'text-halo-color': '#0f172a',
      'text-halo-width': 1.2
    }
  });
  if (!qhc10RanhWant) return { n: feats.length, expected, stale: true };
  setQhc10CatalogRanhVisible(fillOk || lineOk);
  liftSchemeRanhAboveAdmin(map, [
    LYR.qhc10RanhFill, LYR.qhc10RanhLine, LYR.qhc10RanhLabel
  ]);
  // Ẩn khung bbox cam PMTiles khi đã có polygon catalog / khung.
  if (feats.length) {
    try { paintInfo()?.setPlanVisible?.('ranh_do_an', false); } catch { /* */ }
  }
  return {
    n: feats.length,
    real: feats.length,
    bbox: 0,
    expected,
    core: feats.some((f) => f.properties?.source === 'khung' || f.properties?.slug === 'qhc-trung-tam'),
    layers: { fillOk, lineOk, labelOk }
  };
}

export function countQhc10RanhProjects() {
  const map = mapGl();
  const expected = schemesForLevel('qhc').length;
  let n = qhc10RanhLastN;
  if ((!n || !map?.getLayer?.(LYR.qhc10RanhLine)) && map?.querySourceFeatures && map.getSource?.(SRC.qhc10Ranh)) {
    try {
      const ids = new Set();
      for (const f of map.querySourceFeatures(SRC.qhc10Ranh) || []) {
        const id = f.properties?.id || f.properties?.slug || f.id;
        if (id != null) ids.add(String(id));
      }
      if (ids.size) n = ids.size;
    } catch { /* */ }
  }
  const hasLayer = !!(map?.getLayer?.(LYR.qhc10RanhLine) || map?.getLayer?.(LYR.qhc10RanhFill));
  return { n, expected, hasLayer, ok: hasLayer && n > 0 };
}

function setPlanSourcesVisible(which) {
  const info = paintInfo();
  if (!info?.setPlanVisible) return;
  const all = ['qhc_10000', 'qhpk_2000', 'qhct_500'];
  // QHPK: qhpk_2000 + bridge qhpk-pilot (z10–13) + qhct_500 (handoff z≥14).
  let needed = new Set();
  if (which === 'qhpk_2000') {
    for (const s of sourcesForLevel('qhpk')) needed.add(s);
  } else if (which && which !== 'none') {
    needed.add(which);
  }
  for (const slug of all) {
    info.setPlanVisible(slug, needed.has(slug));
  }
  const bridgeSlugs = (info.plans || []).filter((p) => p?.pilotBridge).map((p) => p.slug);
  for (const slug of bridgeSlugs) {
    info.setPlanVisible(slug, needed.has(slug));
  }
  if (which === 'qhpk_2000') {
    info.setSchemeAllowlist?.(
      schemesForLevel('qhpk').map((s) => s.slug),
      allSchemeCatalog().map((s) => s.slug)
    );
  } else {
    info.clearSchemeVisibility?.();
  }
  const isQhct = which === 'qhct_500';
  const isQhc10 = which === 'qhc_10000';
  const map = mapGl();
  // PMTiles ranh_do_an chỉ còn fill opacity 0 — luôn ẩn; ranh vẽ từ GeoJSON LineString (ranhLayer.js).
  info.setPlanVisible?.('ranh_do_an', false);
  // Tôn trọng cấp sync gần nhất trước DOM (boot/default hay kéo droplist về qhc25
  // trong lúc ensure(true) chưa xong → không tắt ranh QHC10/QHCT đang dựng).
  const liveLevel = lastSyncedLevel || getLevel();
  if (!isQhct && liveLevel !== 'qhct') setQhctCatalogRanhVisible(false);
  if (!isQhc10 && liveLevel !== 'qhc10') setQhc10CatalogRanhVisible(false);
  // QHPK + QHCT pilot: cap=null bên dưới — ranh đồ án trong allowlist hiện đủ.
  const cap = isQhct ? 'qhct'
    : which === 'qhpk_2000' ? null
      : which === 'qhc_10000' ? 'qhc'
        : null;
  try { info.styleRanhForCap?.(cap); } catch { /* */ }
}

function enrichVisionFeatures(fc) {
  const cats = fc?.cats || {};
  const zones = cats.zones || [];
  const lines = cats.lines || [];
  const features = [];
  let i = 0;
  for (const f of fc?.features || []) {
    const p = f?.properties || {};
    const L = p.L;
    if (L !== 'v' && L !== 'n' && L !== 'x' && L !== 'r') continue;
    if (L === 'n' && Number(p.k) === 2) continue;
    let fill = '#cbd5e1';
    let line = '#e2e8f0';
    let lineW = 1.5;
    if (L === 'v') {
      fill = washTone(visionColor(zones[p.k] || 'Khác'));
    } else if (L === 'n') {
      fill = washTone((WATER_KINDS[Number(p.k)] || WATER_KINDS[0]).color);
    } else if (L === 'x') {
      fill = washTone(GREEN_COLOR);
    } else if (L === 'r') {
      const st = visionLineStyle(lines[p.k]);
      line = st.color || line;
      lineW = st.weight || lineW;
    }
    const lineStyle = L === 'r' ? visionLineStyle(lines[p.k]) : null;
    const dashGl = lineStyle ? dashToGl(lineStyle.dashArray, lineStyle.weight || lineW) : null;
    i += 1;
    features.push({
      type: 'Feature',
      id: i,
      geometry: f.geometry,
      properties: {
        // Giữ n/f/a để thẻ click (classifyVisionParcel / diện tích) giống Leaflet.
        L,
        k: p.k,
        n: p.n,
        f: p.f,
        a: p.a,
        id: i,
        cap: 'qhc25',
        pickLevel: 'qhc25',
        ma_do_an: 'qhc-hue-2045',
        ten_do_an: QHC2045.short || 'QHC đô thị TT-Huế 1/25.000',
        _fill: fill,
        _line: line,
        _lineW: lineW,
        // 1 = nét liền Leaflet (dashArray null); 0 = nét đứt.
        _lineSolid: dashGl ? 0 : 1,
        _d0: dashGl?.[0] ?? 1,
        _d1: dashGl?.[1] ?? 0,
        _d2: dashGl?.[2] ?? 0,
        _d3: dashGl?.[3] ?? 0,
        _dashN: dashGl ? dashGl.length : 0,
        // Mảng dash cho line-dasharray data-driven (MapLibre get array).
        _dash: dashGl || [1, 0]
      }
    });
  }
  return { type: 'FeatureCollection', features, cats };
}

async function loadVisionFc() {
  if (visionFc) return visionFc;
  if (!visionLoad) {
    visionLoad = fetchJson(withAssetVersion(QHC2045.urls.vision))
      .then((raw) => {
        rawVisionFc = raw;
        visionFc = enrichVisionFeatures(raw);
        indexQhc25Features(visionFc);
        try { window.__maplibreQhc25Cats = visionFc.cats || raw?.cats || {}; } catch { /* */ }
        return visionFc;
      })
      .finally(() => { visionLoad = null; });
  }
  return visionLoad;
}

/** Re-enrich fills khi trafficWash thay đổi (washTone/washFillOpacity phụ thuộc state). */
function refreshQhc25VisionColors() {
  if (!rawVisionFc) return;
  const map = mapGl();
  if (!map || !map.getSource(SRC.qhc25Vision)) return;
  visionFc = enrichVisionFeatures(rawVisionFc);
  indexQhc25Features(visionFc);
  map.getSource(SRC.qhc25Vision).setData(visionFc);
  const alpha = washFillOpacity(lotFillAlpha());
  for (const id of QHC25_VISION_LAYERS) {
    if (!map.getLayer(id)) continue;
    try { map.setPaintProperty(id, 'fill-opacity', alpha); } catch { /* */ }
  }
}

function setQhc25VisionVisible(on, mapRef = null) {
  const map = mapRef || mapGl();
  if (!map) return;
  for (const id of QHC25_VISION_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  }
}

/**
 * Sơ đồ tổ chức không gian 1/25.000 (Leaflet setVision / chk_qhc25).
 * Vector GeoJSON — khác raster pháp lý DOM overlay.
 * @param {boolean} on
 * @param {object|null} [mapRef] bản đồ đích (planMap chia đôi); mặc định map chính.
 */
export async function ensureQhc25Vision(on, mapRef = null) {
  const map = mapRef || mapGl();
  if (!map) return { ok: false, n: 0, visible: false };
  wireQh756Opacity();
  if (!on) {
    setQhc25VisionVisible(false, map);
    return { ok: true, n: visionFc?.features?.length || 0, visible: false };
  }
  let fc;
  try {
    fc = await loadVisionFc();
  } catch (err) {
    console.warn('[maplibre-axes] qhc25 vision', err);
    return { ok: false, n: 0, visible: false, err: String(err) };
  }
  const before = map.getLayer('overlay-admin-line') ? 'overlay-admin-line'
    : map.getLayer('overlay-admin-fill') ? 'overlay-admin-fill'
      : undefined;
  const alpha = washFillOpacity(lotFillAlpha());
  if (!map.getSource(SRC.qhc25Vision)) {
    map.addSource(SRC.qhc25Vision, { type: 'geojson', data: fc, generateId: true });
  } else {
    map.getSource(SRC.qhc25Vision).setData(fc);
  }
  const add = (spec) => {
    if (map.getLayer(spec.id)) return false;
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
    return true;
  };
  // Tắt outline mặc định (= fill-color): geojson-vt cắt Polygon → khung mép ô.
  const noOutlinePaint = (colorExpr) => ({
    'fill-color': colorExpr,
    'fill-opacity': alpha,
    'fill-antialias': false,
    'fill-outline-color': 'rgba(0,0,0,0)'
  });
  add({
    id: LYR.qhc25VisionFill,
    type: 'fill',
    source: SRC.qhc25Vision,
    filter: ['==', ['get', 'L'], 'v'],
    layout: { visibility: 'none' },
    paint: noOutlinePaint(['coalesce', ['get', '_fill'], '#cbd5e1'])
  });
  add({
    id: LYR.qhc25VisionWater,
    type: 'fill',
    source: SRC.qhc25Vision,
    filter: ['==', ['get', 'L'], 'n'],
    layout: { visibility: 'none' },
    paint: noOutlinePaint(['coalesce', ['get', '_fill'], '#3b82f6'])
  });
  add({
    id: LYR.qhc25VisionGreen,
    type: 'fill',
    source: SRC.qhc25Vision,
    filter: ['==', ['get', 'L'], 'x'],
    layout: { visibility: 'none' },
    paint: noOutlinePaint(['coalesce', ['get', '_fill'], GREEN_COLOR])
  });
  // Lớp đã gắn từ session cũ: ép lại paint (tránh giữ fill-outline mặc định).
  for (const id of [LYR.qhc25VisionFill, LYR.qhc25VisionWater, LYR.qhc25VisionGreen]) {
    if (!map.getLayer(id)) continue;
    try {
      map.setPaintProperty(id, 'fill-outline-color', 'rgba(0,0,0,0)');
      map.setPaintProperty(id, 'fill-antialias', false);
      map.setPaintProperty(id, 'fill-opacity', alpha);
    } catch { /* */ }
  }
  // Ranh L=r: hai lớp (liền / đứt) — Leaflet visionLineStyle.dashArray.
  // Leaflet weight 2–3.5 trên path SVG trông mảnh hơn MapLibre line-width cùng số → hệ số ~0.5–0.6.
  const lineWidthExpr = [
    'interpolate', ['linear'], ['zoom'],
    9, ['*', ['coalesce', ['get', '_lineW'], 1.5], 0.35],
    12, ['*', ['coalesce', ['get', '_lineW'], 1.5], 0.45],
    16, ['*', ['coalesce', ['get', '_lineW'], 1.5], 0.55]
  ];
  // Dash theo loại ranh (dashToGl → _d0…); fallback «8 5»/w2 = [4, 2.5].
  const dashExpr = [
    'case',
    ['==', ['get', '_dashN'], 4],
    [
      'literal',
      [
        // Nông thôn có kiểm soát «10 4 2 4» / 1.8 ≈ [5.56, 2.22, 1.11, 2.22]
        5.56, 2.22, 1.11, 2.22
      ]
    ],
    ['==', ['get', '_dashN'], 2],
    [
      'case',
      // «4 4»/2 → [2,2]; «3 3»/1 → [3,3]; còn lại «8 5»/2 → [4, 2.5]
      ['all', ['==', ['get', '_d0'], 2], ['==', ['get', '_d1'], 2]],
      ['literal', [2, 2]],
      ['all', ['==', ['get', '_d0'], 3], ['==', ['get', '_d1'], 3]],
      ['literal', [3, 3]],
      ['all', ['>', ['get', '_d0'], 4.5], ['<', ['get', '_d1'], 1.8]],
      ['literal', [4.8, 1.6]],
      ['all', ['>', ['get', '_d0'], 2.5], ['<', ['get', '_d0'], 3.5]],
      ['literal', [3, 2]],
      ['literal', [4, 2.5]]
    ],
    ['literal', [4, 2.5]]
  ];
  add({
    id: LYR.qhc25VisionLine,
    type: 'line',
    source: SRC.qhc25Vision,
    filter: ['all', ['==', ['get', 'L'], 'r'], ['==', ['get', '_lineSolid'], 1]],
    layout: { visibility: 'none', 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': ['coalesce', ['get', '_line'], '#e2e8f0'],
      'line-width': lineWidthExpr,
      'line-opacity': 0.95,
      'line-dasharray': [1, 0]
    }
  });
  add({
    id: LYR.qhc25VisionLineDash,
    type: 'line',
    source: SRC.qhc25Vision,
    filter: ['all', ['==', ['get', 'L'], 'r'], ['==', ['get', '_lineSolid'], 0]],
    layout: { visibility: 'none', 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': ['coalesce', ['get', '_line'], '#e2e8f0'],
      'line-width': lineWidthExpr,
      'line-opacity': 0.95,
      'line-dasharray': dashExpr
    }
  });
  // Lớp cũ từ session trước: ép lại bề dày mảnh (tránh giữ width = Leaflet weight thô).
  for (const id of [LYR.qhc25VisionLine, LYR.qhc25VisionLineDash]) {
    if (!map.getLayer(id)) continue;
    try { map.setPaintProperty(id, 'line-width', lineWidthExpr); } catch { /* */ }
  }
  if (map.getLayer(LYR.qhc25VisionLineDash)) {
    try { map.setPaintProperty(LYR.qhc25VisionLineDash, 'line-dasharray', dashExpr); } catch { /* */ }
  }
  setQhc25VisionVisible(true, map);
  // Chia đôi / overview: nới minzoom để thấy sơ đồ ở khung thành phố.
  for (const id of QHC25_VISION_LAYERS) {
    if (!map.getLayer(id)) continue;
    try { map.setLayerZoomRange(id, 0, 24); } catch { /* */ }
  }
  const n = (map === mapGl() ? countRendered(QHC25_VISION_LAYERS) : 0) || fc.features.length;
  return { ok: true, n, visible: true, layer: LYR.qhc25VisionFill };
}

/** Raster QHC pháp lý: đồng bộ DOM overlay (checkbox catalog); bỏ NYI. */
export async function ensureQhc25Raster(on) {
  setQhcRasterNyiNotice('qhc25', false);
  if (!on) setQhcRasterNyiNotice('qhc10', false);
  const sync = window.__maplibreQhcRaster?.syncFromPanel?.();
  const n = sync?.ids?.length || window.__maplibreQhcRaster?.imgCount?.() || 0;
  return { ok: true, visible: !!on && n > 0, nyi: false, overlay: true, n };
}

export function ensureQhc10RasterNyi(on) {
  setQhcRasterNyiNotice('qhc10', false);
  const sync = window.__maplibreQhcRaster?.syncFromPanel?.();
  const n = sync?.ids?.length || window.__maplibreQhcRaster?.imgCount?.() || 0;
  return { ok: true, visible: !!on && n > 0, nyi: false, overlay: true, n };
}

function qh756ColorExpr() {
  const entries = Object.entries(QH756_COLORS || {});
  const match = ['match', ['upcase', ['coalesce', ['get', 'ma'], '']]];
  for (const [ma, color] of entries) {
    match.push(ma, color);
  }
  match.push(QH756_FALLBACK);
  return match;
}

function setQh756Visible(on, mapRef = null) {
  const map = mapRef || mapGl();
  if (!map) return;
  const vis = on ? 'visible' : 'none';
  for (const id of QH756_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
  }
  if (!on && map === mapGl()) setQh756OutlineData(EMPTY_OUTLINE_FC);
}

function ensureQh756Legend() {
  const list = document.getElementById('parcelLegend');
  if (!list || list.querySelector('[data-legend-pane="QH756"]')) return;
  try {
    list.insertAdjacentHTML('beforeend', qh756LegendHtml());
  } catch { /* */ }
}

async function loadQh756Fc() {
  if (qh756Fc) return qh756Fc;
  if (!qh756Load) {
    qh756Load = fetchJson(withAssetVersion('data/qh756/sdd.json'))
      .then((doc) => {
        qh756Fc = indexQh756Features(doc);
        qh756OutlineFc = null;
        return qh756Fc;
      })
      .finally(() => { qh756Load = null; });
  }
  return qh756Load;
}

function labelsToFc(doc) {
  const pts = decodeQh756Labels(doc);
  return {
    type: 'FeatureCollection',
    features: pts.map((lb, i) => ({
      type: 'Feature',
      id: i,
      properties: { ma: lb.ma, depthM: lb.depthM },
      geometry: { type: 'Point', coordinates: [lb.lng, lb.lat] }
    }))
  };
}

async function loadQh756LabelFc() {
  if (qh756LabelFc) return qh756LabelFc;
  if (!qh756LabelLoad) {
    qh756LabelLoad = fetchJson(withAssetVersion('data/qh756/labels.json'))
      .then((doc) => {
        qh756LabelFc = labelsToFc(doc);
        return qh756LabelFc;
      })
      .finally(() => { qh756LabelLoad = null; });
  }
  return qh756LabelLoad;
}

/**
 * Tab B → QH756: lớp SDĐ tỉnh (cùng data/qh756/sdd.json như Leaflet qh756SddLayer).
 * @param {boolean} on
 * @param {object|null} [mapRef] bản đồ đích (planMap chia đôi); mặc định map chính.
 */
export async function ensureQh756Sdd(on, mapRef = null) {
  const map = mapRef || mapGl();
  if (!map) return { ok: false, n: 0, visible: false };
  wireQh756Opacity();
  if (!on) {
    setQh756Visible(false, map);
    return { ok: true, n: qh756Fc?.features?.length || 0, visible: false };
  }
  let fc;
  try {
    fc = await loadQh756Fc();
  } catch (err) {
    console.warn('[maplibre-axes] qh756', err);
    return { ok: false, n: 0, visible: false, err: String(err) };
  }
  let labelFc = qh756LabelFc;
  try {
    labelFc = await loadQh756LabelFc();
  } catch (err) {
    console.warn('[maplibre-axes] qh756 labels', err);
    labelFc = { type: 'FeatureCollection', features: [] };
  }
  ensureQh756Legend();
  const before = map.getLayer('overlay-admin-line') ? 'overlay-admin-line'
    : map.getLayer('overlay-admin-fill') ? 'overlay-admin-fill'
      : undefined;
  const { fill: alpha, line: lineOp } = qh756PaintOpacity();
  // buffer 64 giảm artifact fill; viền lấy từ outline FC gốc (không line trên polygon đã clip).
  // promoteId + id sẵn trong indexQh756Fc — không generateId (tránh lệch map id).
  if (!map.getSource(SRC.qh756)) {
    map.addSource(SRC.qh756, {
      type: 'geojson',
      data: fc,
      promoteId: 'id',
      buffer: 64,
      maxzoom: 16
    });
  } else {
    map.getSource(SRC.qh756).setData(fc);
  }
  if (!qh756OutlineFc) qh756OutlineFc = buildQh756OutlineFc(fc);
  if (!map.getSource(SRC.qh756Outline)) {
    map.addSource(SRC.qh756Outline, { type: 'geojson', data: qh756OutlineFc });
  } else {
    map.getSource(SRC.qh756Outline).setData(qh756OutlineFc);
  }
  if (!map.getSource(SRC.qh756Labels)) {
    map.addSource(SRC.qh756Labels, { type: 'geojson', data: labelFc });
  } else {
    map.getSource(SRC.qh756Labels).setData(labelFc);
  }
  const add = (spec) => {
    if (map.getLayer(spec.id)) return true;
    try {
      if (before) map.addLayer(spec, before);
      else map.addLayer(spec);
      return !!map.getLayer(spec.id);
    } catch (e) {
      console.warn('[maplibre-axes] qh756 addLayer', spec.id, e);
      return false;
    }
  };
  // Fill: tắt outline (tránh khung mép tile). Viền = LineString đã lọc tileEdgeLine (#327).
  // Nét chỉ từ z11. Opacity theo #lotOpacity (100% = tô đặc).
  const fillColor = qh756ColorExpr();
  add({
    id: LYR.qh756Fill,
    type: 'fill',
    source: SRC.qh756,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': fillColor,
      'fill-opacity': alpha,
      'fill-outline-color': 'rgba(0,0,0,0)',
      'fill-antialias': false
    }
  });
  add({
    id: LYR.qh756Line,
    type: 'line',
    source: SRC.qh756Outline,
    minzoom: QH756_OUTLINE_MIN_Z,
    layout: { visibility: 'none', 'line-cap': 'butt', 'line-join': 'round' },
    paint: {
      'line-color': washTone('#334155'),
      'line-opacity': lineOp,
      'line-width': [
        'interpolate', ['linear'], ['zoom'],
        8, 0.4,
        14, 0.6,
        17, 0.8
      ]
    }
  });
  add({
    id: LYR.qh756Label,
    type: 'symbol',
    source: SRC.qh756Labels,
    minzoom: QH756_LABEL_MIN_ZOOM,
    layout: {
      visibility: 'none',
      'text-field': ['get', 'ma'],
      'text-size': QH756_LABEL_FONT_PX,
      'text-font': ['Roboto Regular'],
      // Collision: không trải mã đất chồng nhau khi zoom gần (parity placeQh756Labels Leaflet).
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'text-padding': 6
    },
    paint: {
      'text-color': '#0f172a',
      'text-halo-color': '#ffffff',
      'text-halo-width': 1.25
    }
  });
  try {
    if (map.getLayer(LYR.qh756Fill)) {
      const colors = qh756ColorExpr();
      map.setPaintProperty(LYR.qh756Fill, 'fill-color', colors);
      map.setPaintProperty(LYR.qh756Fill, 'fill-outline-color', 'rgba(0,0,0,0)');
      map.setPaintProperty(LYR.qh756Fill, 'fill-antialias', false);
    }
    if (map.getLayer(LYR.qh756Line)) {
      map.setLayerZoomRange(LYR.qh756Line, QH756_OUTLINE_MIN_Z, 24);
      map.setPaintProperty(LYR.qh756Line, 'line-width', [
        'interpolate', ['linear'], ['zoom'],
        8, 0.4,
        14, 0.6,
        17, 0.8
      ]);
    }
    if (map.getLayer(LYR.qh756Label)) {
      map.setLayoutProperty(LYR.qh756Label, 'text-allow-overlap', false);
      map.setLayoutProperty(LYR.qh756Label, 'text-ignore-placement', false);
      map.setLayoutProperty(LYR.qh756Label, 'text-padding', 6);
    }
  } catch { /* */ }
  applyQh756Opacity(map);
  setQh756Visible(true, map);
  // Chia đôi / overview: fill+viền từ z0; nhãn giữ QH756_LABEL_MIN_ZOOM (không trải mã ở khung TP).
  try { if (map.getLayer(LYR.qh756Fill)) map.setLayerZoomRange(LYR.qh756Fill, 0, 24); } catch { /* */ }
  try { if (map.getLayer(LYR.qh756Line)) map.setLayerZoomRange(LYR.qh756Line, 0, 24); } catch { /* */ }
  try {
    if (map.getLayer(LYR.qh756Label)) {
      map.setLayerZoomRange(LYR.qh756Label, QH756_LABEL_MIN_ZOOM, 24);
    }
  } catch { /* */ }
  // Bật checkbox tĩnh nếu đang tắt (parity Leaflet khi mở tab) — chỉ map chính.
  if (map === mapGl()) {
    const chk = document.getElementById('chk_qh756');
    if (chk && !chk.checked) chk.checked = true;
  }
  const n = (map === mapGl() ? countRendered([LYR.qh756Fill]) : 0) || fc.features?.length || 0;
  return { ok: true, n, visible: true, layers: QH756_LAYERS.slice() };
}

async function ensureArch() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  if (!archFc) {
    const doc = await fetchJson(ARCH_URL);
    const items = doc?.congTrinh?.items || doc?.items || [];
    const features = [];
    for (const it of items) {
      const lat = +it.lat || +it.Latitude;
      const lng = +it.lng || +it.Longitude;
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      features.push({
        type: 'Feature',
        properties: { id: it.id || '', name: it.name || it.ten || '' },
        geometry: { type: 'Point', coordinates: [lng, lat] }
      });
    }
    archFc = { type: 'FeatureCollection', features };
  }
  if (!map.getSource(SRC.arch)) {
    map.addSource(SRC.arch, { type: 'geojson', data: archFc });
  } else {
    map.getSource(SRC.arch).setData(archFc);
  }
  await registerInfraIcons(map).catch(() => {});
  if (!map.getLayer(LYR.arch)) {
    map.addLayer({
      id: LYR.arch,
      type: 'symbol',
      source: SRC.arch,
      minzoom: 10,
      layout: {
        'icon-image': archIconId(),
        'icon-size': 1,
        'icon-anchor': 'bottom',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': [
          'step', ['zoom'],
          '',
          13, ['coalesce', ['get', 'name'], '']
        ],
        'text-size': 12,
        'text-font': ['Roboto Regular'],
        'text-anchor': 'top',
        'text-offset': [0, 0.35],
        'text-optional': true,
        'text-allow-overlap': true,
        visibility: 'none'
      },
      paint: {
        'text-color': '#fff',
        'text-halo-color': '#0f172a',
        'text-halo-width': 1.2
      }
    });
  } else {
    // Lớp đã có — cập nhật nhãn sớm hơn + overlap; visibility do syncAxisLayers.
    try {
      map.setFilter(LYR.arch, null);
      map.setLayoutProperty(LYR.arch, 'icon-allow-overlap', true);
      map.setLayoutProperty(LYR.arch, 'text-field', [
        'step', ['zoom'], '', 13, ['coalesce', ['get', 'name'], '']
      ]);
      map.setLayoutProperty(LYR.arch, 'visibility', 'none');
    } catch { /* */ }
  }
  return { ok: true, n: archFc.features.length, layer: LYR.arch };
}

async function ensureInvest() {
  const map = mapGl();
  if (!map) return { ok: false, n: 0 };
  const api = infraApi();
  if (!investFc) {
    const raw = await fetchJson(INVEST_BOUND);
    investFc = raw?.type === 'FeatureCollection' ? raw : emptyFc();
    const pts = [];
    for (const f of investFc.features || []) {
      const name = f.properties?.name || '';
      const dtGroup = f.properties?.dtGroup
        || f.properties?.groupId
        || classifyInvestGroup(f.properties || {}, name)
        || 'khac';
      // Gắn dtGroup lên polygon để lọc ranh theo checkbox nhóm Chú giải.
      f.properties = {
        ...(f.properties || {}),
        name,
        dtGroup: dtGroup || 'khac',
        groupId: f.properties?.groupId || dtGroup || 'khac'
      };
      const c = geomCentroid(f.geometry);
      if (!c) continue;
      const look = sectorOf(f.properties?.linhVuc || '', dtGroup, name);
      pts.push({
        type: 'Feature',
        properties: {
          name,
          dtGroup: dtGroup || 'khac',
          groupId: dtGroup || 'khac',
          icon: investGroupIconId(dtGroup || 'khac'),
          lookIcon: look?.icon || 'layers'
        },
        geometry: { type: 'Point', coordinates: c }
      });
    }
    investPtsFc = { type: 'FeatureCollection', features: pts };
  }
  await registerInfraIcons(map).catch(() => {});
  if (api?.setInvest) {
    api.setInvest(investFc);
    // Không ép hiện fill/line — visibility theo chk_invest × nhóm chú giải (axesUi).
    api.setLayerVisible?.(INFRA_LAYER.investFill, false);
    api.setLayerVisible?.(INFRA_LAYER.investLine, false);
    // Magenta giống Leaflet (đè paint mặc định nếu layer đã tạo trước).
    try {
      if (map.getLayer(INFRA_LAYER.investFill)) {
        map.setPaintProperty(INFRA_LAYER.investFill, 'fill-color', '#ff00ff');
        map.setPaintProperty(INFRA_LAYER.investFill, 'fill-opacity', 0.18);
      }
      if (map.getLayer(INFRA_LAYER.investLine)) {
        map.setPaintProperty(INFRA_LAYER.investLine, 'line-color', '#ff00ff');
        map.setPaintProperty(INFRA_LAYER.investLine, 'line-width', 2.6);
      }
    } catch { /* */ }
  } else {
    return { ok: false, n: 0, err: 'infra.setInvest missing', layer: INFRA_LAYER.investFill };
  }
  if (!map.getSource(SRC.investPts)) {
    map.addSource(SRC.investPts, { type: 'geojson', data: investPtsFc });
  } else {
    map.getSource(SRC.investPts).setData(investPtsFc);
  }
  // Leaflet: ghim nhóm tắt sẵn (pinGroupsOn rỗng); chỉ hiện khi user tick Chú giải.
  if (!map.getLayer(LYR.investPts)) {
    map.addLayer({
      id: LYR.investPts,
      type: 'symbol',
      source: SRC.investPts,
      minzoom: 11,
      layout: {
        'icon-image': investIconImageExpr(),
        'icon-size': 1,
        'icon-anchor': 'bottom',
        'icon-allow-overlap': [
          'step', ['zoom'], false, 14, true
        ],
        'text-field': [
          'step', ['zoom'],
          '',
          15, ['coalesce', ['get', 'name'], '']
        ],
        'text-size': 11,
        'text-font': ['Roboto Regular'],
        'text-anchor': 'top',
        'text-offset': [0, 0.3],
        'text-optional': true,
        'text-max-width': 12,
        visibility: 'none'
      },
      paint: {
        'text-color': '#fff',
        'text-halo-color': '#0f172a',
        'text-halo-width': 1.2
      }
    });
  }
  return {
    ok: true,
    n: (investFc.features?.length || 0) + (investPtsFc.features?.length || 0),
    layer: INFRA_LAYER.investFill
  };
}

function setLayerVis(id, on) {
  const map = mapGl();
  if (!map?.getLayer(id)) return false;
  map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
  return true;
}

function setAllCn(on) {
  const api = infraApi();
  if (!api) return { ok: false, n: 0 };
  const ready = api.getCnLayers?.() || [];
  for (const key of CN_LAYER_KEYS) {
    try { api.setLayerVisible(key, on && ready.includes(key)); } catch { /* */ }
  }
  try { api.setLayerVisible('roads', !!on); } catch { /* */ }
  syncBridgesToTraffic();
  return { ok: ready.length > 0, n: ready.length, layers: ready };
}

function setHtVisible(on) {
  const api = infraApi();
  const map = mapGl();
  // Đang pie cụm D → giữ ẩn icon; syncAxisLayers từng ép visible đè lên htPieCluster.
  if (on && window.__maplibreHtPie?.getMode?.() === 'pie') {
    try { window.__maplibreHtPie.refresh?.(); } catch { /* */ }
    return;
  }
  if (api) {
    api.setLayerVisible?.(INFRA_LAYER.htCircle, !!on);
    api.setLayerVisible?.(INFRA_LAYER.htPending, !!on);
  }
  for (const id of [INFRA_LAYER.htCircle, INFRA_LAYER.htPending]) {
    if (map?.getLayer(id)) {
      try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
    }
  }
}

/** Ẩn heatmap + pie D khi rời trục xahoi (độc lập checkbox chk_heat). */
function setHeatAndPieVisible(on) {
  const map = mapGl();
  const api = infraApi();
  const heatId = INFRA_LAYER.heatmap;
  try { api?.setLayerVisible?.('heatmap', !!on); } catch { /* */ }
  // P4: lớp mật độ điểm cũ luôn ẩn — api điều khiển ảnh lưới số nhóm 0–8.
  if (map?.getLayer(heatId)) {
    try { map.setLayoutProperty(heatId, 'visibility', 'none'); } catch { /* */ }
  }
  if (!on) {
    try { window.__maplibreHtPie?.refresh?.(); } catch { /* */ }
    for (const id of [
      'infra-ht-pie',
      'infra-ht-pie-label',
      'infra-ht-city-outline-glow',
      'infra-ht-city-outline-line'
    ]) {
      if (map?.getLayer(id)) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
    }
    const heatBox = document.getElementById('heatBox');
    const heatLegend = document.getElementById('heatLegend');
    if (heatBox) heatBox.style.display = 'none';
    if (heatLegend) heatLegend.hidden = true;
  }
}

/** Số lớp D (heatmap / ht icon / pie) đang visible — dùng assertion đổi trục. */
export function countDLayersVisible() {
  const map = mapGl();
  if (!map) return 0;
  const ids = [
    INFRA_LAYER.heatmap,
    'infra-ht-coverage-raster',
    INFRA_LAYER.htCircle,
    INFRA_LAYER.htPending,
    'infra-ht-pie',
    'infra-ht-pie-label'
  ];
  let n = 0;
  for (const id of ids) {
    if (!map.getLayer(id)) continue;
    try {
      if (map.getLayoutProperty(id, 'visibility') !== 'none') n += 1;
    } catch { /* */ }
  }
  return n;
}

function countRendered(layerIds) {
  const map = mapGl();
  if (!map) return 0;
  const live = (layerIds || []).filter((id) => map.getLayer(id));
  if (!live.length) return 0;
  try {
    const canvas = map.getCanvas();
    const w = canvas?.width || 800;
    const h = canvas?.height || 600;
    return map.queryRenderedFeatures([[0, 0], [w, h]], { layers: live }).length;
  } catch {
    return 0;
  }
}

function stateHasHt() {
  try {
    const list = state?.rawDataList || [];
    if (Array.isArray(list) && list.length) return true;
    return countRendered([INFRA_LAYER.htCircle, INFRA_LAYER.htPending]) > 0;
  } catch {
    return false;
  }
}

function waitEvent(name, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => {
      document.removeEventListener(name, on);
      resolve(false);
    }, ms);
    function on() {
      clearTimeout(t);
      document.removeEventListener(name, on);
      resolve(true);
    }
    document.addEventListener(name, on, { once: true });
  });
}

function waitIdle(ms) {
  const map = mapGl();
  if (!map) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    try {
      map.once('idle', () => { clearTimeout(t); resolve(); });
    } catch {
      clearTimeout(t);
      resolve();
    }
  });
}

/**
 * @param {string} axis
 * @param {{ level?: string, force?: boolean, forceAxis?: boolean }} [opts]
 */
export async function syncAxisLayers(axis, opts = {}) {
  const level = opts.level || getLevel() || document.getElementById('qhLevelSelect')?.value || 'qhc25';
  const key = `${axis}|${level}|${opts.forceAxis ? 1 : 0}`;
  // Boot: initAxesUi + qh:axis-shown + LEVEL_EVENT gọi trùng — dùng chung / bỏ qua.
  if (syncAxisInFlight && syncAxisInFlightKey === key) {
    return syncAxisInFlight;
  }
  if (
    !opts.force
    && syncAxisLastKey === key
    && syncAxisLastAt
    && (Date.now() - syncAxisLastAt) < SYNC_AXIS_COALESCE_MS
  ) {
    return syncAxisLastReport || { axis, level, layers: [], gaps: [], skipped: true };
  }

  const run = syncAxisLayersBody(axis, opts, level);
  syncAxisInFlight = run;
  syncAxisInFlightKey = key;
  try {
    const report = await run;
    syncAxisLastKey = key;
    syncAxisLastAt = Date.now();
    syncAxisLastReport = report;
    return report;
  } finally {
    if (syncAxisInFlight === run) {
      syncAxisInFlight = null;
      syncAxisInFlightKey = null;
    }
  }
}

/**
 * @param {string} axis
 * @param {{ level?: string, forceAxis?: boolean }} opts
 * @param {string} level
 */
async function syncAxisLayersBody(axis, opts, level) {
  const map = mapGl();
  lastSyncedLevel = level;
  const gen = ++syncAxisGen;
  const stale = () => gen !== syncAxisGen;
  lastSyncedAxis = axis;
  if (opts.level && getLevel() !== opts.level) {
    try { setLevel(opts.level, { keepView: true, fromHold: true }); } catch { /* */ }
  }
  const report = { axis, level, layers: [], gaps: [] };

  // Chia đôi: từng nửa do splitPairGl tô theo droplist — không tắt QH756 / bật QHC25 theo cấp panel.
  const splitOn = !!(window.__maplibreProto?.isSplitGlOn?.() || document.body.classList.contains('compare-on'));
  if (splitOn && !opts.forceAxis) {
    try {
      const { applySplitPairGl } = await import('./splitPairGl.js');
      await applySplitPairGl();
      report.layers.push({ id: 'split-pair', n: 1, ok: true });
    } catch (err) {
      report.gaps.push({ layer: 'split-pair', err: String(err) });
    }
    return report;
  }

  try {
  // #chk_bound bật: giữ overlay-admin-line + tem phường (tránh nháy tắt→bật khi await lớp QH).
  // Vẫn tắt tô admin/đô thị trục A khi chuyển khỏi A.
  const boundOn = !!document.getElementById('chk_bound')?.checked;
  if (boundOn) {
    for (const id of [
      'overlay-admin-fill', LYR.urbanFill, LYR.urbanOutline, LYR.urbanCircle, LYR.urbanLabel
    ]) {
      if (map?.getLayer(id)) {
        try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      }
    }
  } else {
    setAdminVisible(false);
  }
  setAllCn(false);
  setHtVisible(false);
  setBridgesVisible(false);
  // Luôn tắt heatmap/pie D trước — rồi nhánh xahoi bật lại theo checkbox.
  setHeatAndPieVisible(false);
  setLayerVis(LYR.arch, false);
  setLayerVis(LYR.investPts, false);
  {
    const api = infraApi();
    api?.setLayerVisible?.(INFRA_LAYER.investFill, false);
    api?.setLayerVisible?.(INFRA_LAYER.investLine, false);
  }
  setQhcRasterNyiNotice('qhc25', false);
  setQhcRasterNyiNotice('qhc10', false);
  await ensureQhc25Vision(false);
  await ensureQhc25Raster(false);
  await ensureQh756Sdd(false);
  if (stale()) return { ...report, stale: true };
  setPlanSourcesVisible(null);

  if (axis === 'hanhchinh') {
    const plan = window.__maplibreProto?.planMap || window.__maplibreProto?.getPlanMapGl?.();
    let a;
    if (plan && (window.__maplibreProto?.isSplitGlOn?.() || document.body.classList.contains('compare-on'))) {
      a = await paintUrbanSplitPair(map, plan).catch((e) => ({ ok: false, err: String(e) }));
    } else {
      a = await ensureAdminOverlay().catch((e) => ({ ok: false, err: String(e) }));
    }
    await waitIdle(1500);
    const layers = [
      'overlay-admin-fill', 'overlay-admin-line', LYR.urbanFill, LYR.urbanOutline, LYR.urbanCircle, LYR.urbanLabel
    ];
    const n = countRendered(layers);
    report.layers.push({ id: 'overlay-admin+badge', n: n || a.n || 0, ok: !!a.ok && ((n || a.n || 0) > 0) });
    if (!a.ok || !(n > 0 || a.n > 0)) {
      report.gaps.push({ layer: 'overlay-admin', err: a.err || 'empty' });
    }
    return report;
  }

  if (axis === 'quyhoach') {
    // Cầu không hiện ở trục quy hoạch — chỉ HTKT + lớp giao thông.
    if (level === 'qh756') {
      const r = await ensureQh756Sdd(true).catch((e) => ({ ok: false, n: 0, err: String(e) }));
      if (stale()) return { ...report, stale: true };
      await waitIdle(2000);
      if (stale()) return { ...report, stale: true };
      const n = countRendered(QH756_LAYERS) || r.n || 0;
      report.layers.push({ id: 'qh756-sdd', n, ok: n > 0 });
      if (!(n > 0)) report.gaps.push({ layer: 'qh756-sdd', note: r.err || '0 feature' });
      setPlanSourcesVisible(null);
      return report;
    }
    if (level === 'qhc25') {
      // Vector sơ đồ tổ chức không gian (Leaflet setVision) + ranh vàng; raster pháp lý = DOM overlay.
      const vision = await ensureQhc25Vision(true).catch((e) => ({ ok: false, n: 0, err: String(e) }));
      if (stale()) return { ...report, stale: true };
      const r = await ensureQhc25Raster(true);
      if (stale()) return { ...report, stale: true };
      const bound = await ensureQhc25Boundaries().catch((e) => ({ ok: false, n: 0, err: String(e) }));
      if (stale()) return { ...report, stale: true };
      await waitIdle(1200);
      if (stale()) return { ...report, stale: true };
      const visionN = countRendered(QHC25_VISION_LAYERS) || vision.n || 0;
      const boundN = countRendered(['overlay-admin-line']) || bound.n || 0;
      report.layers.push({ id: 'qhc25-vision', n: visionN, ok: visionN > 0 });
      report.layers.push({ id: 'qhc25-bound', n: boundN, ok: boundN > 0 });
      report.layers.push({ id: 'qhc25-raster', ok: true, nyi: false, overlay: true, n: r.n || 0 });
      report.boundN = boundN;
      report.visionN = visionN;
      setPlanSourcesVisible(null);
      return report;
    }
    if (level === 'qhc10') {
      // Overview: ranh polygon catalog + tô SDĐ mọi đồ án đang tick (parity Leaflet).
      const r = ensureQhc10RasterNyi(true);
      const qhc10Ranh = await ensureQhc10CatalogRanh(true).catch(() => ({ n: 0 }));
      setPlanSourcesVisible('qhc_10000');
      const peers = schemesForLevel('qhc');
      try { paintInfo()?.setSchemesVisible?.(peers.map((s) => s.slug), true); } catch { /* */ }
      // Ẩn lại PMTiles ranh sau setPlanSourcesVisible nếu catalog đã có.
      if (qhc10Ranh?.n > 0) {
        try { paintInfo()?.setPlanVisible?.('ranh_do_an', false); } catch { /* */ }
        setQhc10CatalogRanhVisible(true);
      }
      // Tile qhc_10000 header minZoom=10 — dưới đó không có MVT → chỉ thấy ranh đỏ.
      try {
        if (map.getZoom() < 10) map.jumpTo({ center: map.getCenter(), zoom: 10 });
      } catch { /* */ }
      await waitIdle(2000);
      const mapLayers = (map?.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => id.startsWith('plan-qhc_10000')
          || id.startsWith('axis-qhc10-catalog-ranh')
          || id.includes('qhc_10000'));
      const n = countRendered(mapLayers);
      const catalogN = qhc10Ranh?.n || countQhc10RanhProjects().n || 0;
      report.layers.push({ id: 'qhc_10000', n, ok: n > 0 || catalogN > 0 });
      report.layers.push({
        id: 'qhc10-catalog-ranh',
        n: catalogN,
        expected: qhc10Ranh?.expected || schemesForLevel('qhc').length,
        ok: catalogN > 0
      });
      report.layers.push({ id: 'qhc10-raster', ok: true, nyi: false, overlay: true, n: r.n || 0 });
      report.qhc10Ranh = countQhc10RanhProjects();
      if (!(n > 0) && !(catalogN > 0)) {
        report.gaps.push({ layer: 'qhc_10000', note: '0 feature / ranh trong viewport' });
      }
      return report;
    }
    const slug = level === 'qhct' ? 'qhct_500'
      : level === 'qhpk' ? 'qhpk_2000'
        : null;
    if (slug) {
      // QHCT tổng quan Leaflet: ranh vàng ward + ranh đồ án magenta từ catalog.
      let qhctRanh = null;
      if (level === 'qhct') {
        await ensureQhc25Boundaries().catch(() => {});
        qhctRanh = await ensureQhctCatalogRanh(true).catch(() => ({ n: 0 }));
      }
      setPlanSourcesVisible(slug);
      // QHCT: parity Leaflet — lô tắt sẵn, tick/click ranh mới lọc ma_do_an.
      if (level === 'qhct') {
        const info = paintInfo();
        const peers = schemesForLevel('qhct');
        try { info?.setSchemesVisible?.(peers.map((s) => s.slug), false); } catch { /* */ }
      }
      await waitIdle(2000);
      const mapLayers = (map?.getStyle()?.layers || [])
        .map((l) => l.id)
        .filter((id) => id.startsWith(`plan-${slug}`)
          || id.startsWith('plan-ranh_do_an')
          || id.startsWith('axis-qhct-catalog-ranh')
          || id.includes(slug));
      const n = countRendered(mapLayers);
      const catalogN = qhctRanh?.n || countQhctRanhProjects().n || 0;
      const ranhN = level === 'qhct'
        ? catalogN
        : countRendered(['plan-ranh_do_an-ranh', 'plan-ranh_do_an-ranh-fill']);
      report.layers.push({ id: slug, n, ok: n > 0 || (level === 'qhct' && ranhN > 0) });
      if (level === 'qhct') {
        report.layers.push({
          id: 'qhct-catalog-ranh',
          n: catalogN,
          expected: qhctRanh?.expected || schemesForLevel('qhct').length,
          ok: catalogN > 0
        });
        report.qhctRanh = countQhctRanhProjects();
      }
      if (!(n > 0) && !(level === 'qhct' && ranhN > 0)) {
        report.gaps.push({ layer: slug, note: '0 feature trong viewport' });
      }
    } else {
      report.gaps.push({ layer: level, note: 'Chưa có nguồn MapLibre riêng cho cấp này' });
      report.layers.push({ id: level, ok: false, nyi: true });
      report.nyi = true;
    }
    return report;
  }

  if (axis === 'hatang') {
    const api = infraApi();
    if (api?.ready) await api.ready.catch(() => {});
    // Chỉ hiện CN theo checkbox đang tick — không setAllCn(true).
    const cn = syncCnFromCheckboxes();
    // Điểm sheet HTKT (vd. Trạm xe buýt chk_c11): cần icon để click popup như Leaflet.
    const htktPanelOn = ['c8', 'c9', 'c10', 'c11', 'c12', 'c13', 'c14'].some(
      (k) => document.getElementById(`chk_${k}`)?.checked
    );
    const htktPts = htPointsForView();
    if (htktPanelOn && Array.isArray(htktPts) && htktPts.length) {
      try { api?.setHtPoints?.(htktPts); } catch { /* */ }
      setHtVisible(true);
      try { window.__maplibreAxes?.applyHtPointFilter?.(); } catch { /* */ }
    }
    const bridgesOn = syncBridgesToTraffic();
    await waitIdle(2500);
    const counted = countAxisFeatures('hatang');
    const bridgeN = bridgesOn
      ? countRendered([BRIDGE_LAYER_SIDES, BRIDGE_LAYER_FLARE])
      : 0;
    report.layers.push({
      id: 'cn_*',
      n: counted.n,
      ready: cn.ready,
      visible: cn.layers,
      ok: cn.n === 0 ? counted.n === 0 : (counted.n > 0 || bridgeN > 0)
    });
    report.layers.push({ id: 'bridges', n: bridgeN, ok: bridgeN > 0 || !cn.layers.includes('cn_giao_thong'), gated: 'hatang+cn_giao_thong' });
    if (cn.n > 0 && !(counted.n > 0) && !(bridgeN > 0)) {
      report.gaps.push({
        layer: 'cn_*',
        note: 'Checkbox đã tick nhưng 0 feature trong viewport'
      });
    }
    return report;
  }

  if (axis === 'xahoi') {
    const api = infraApi();
    if (api?.ready) await api.ready.catch(() => {});
    if (!(stateHasHt())) await waitEvent('infra:ready', 8000);
    setHtVisible(true);
    const on = ['c1', 'c2', 'c3', 'c4', 'c5', 'c10', 'c6', 'c7', 'c8', 'c9', 'c11', 'c12', 'c13']
      .filter((k) => document.getElementById(`chk_${k}`)?.checked).length;
    if (on === 0) {
      for (const k of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9']) {
        const el = document.getElementById(`chk_${k}`);
        if (el && !el.checked) {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }
    try { window.__maplibreAxes?.applyHtPointFilter?.(); } catch { /* */ }
    try { window.__maplibreHtPie?.refresh?.(); } catch { /* */ }
    // Heatmap theo checkbox — đã tắt ở đầu sync, bật lại nếu chk_heat.
    const heatOn = !!document.getElementById('chk_heat')?.checked;
    try { window.__maplibreAxes?.setHeatVisible?.(heatOn); } catch { /* */ }
    if (heatOn) setHeatAndPieVisible(true);
    await waitIdle(1200);
    const pieId = window.__maplibreHtPie?.PIE_LAYER || 'infra-ht-pie';
    const nIcon = countRendered([INFRA_LAYER.htCircle, INFRA_LAYER.htPending]);
    const nPie = countRendered([pieId]);
    const n = nIcon + nPie;
    report.layers.push({
      id: INFRA_LAYER.htCircle,
      n,
      nIcon,
      nPie,
      pieMode: window.__maplibreHtPie?.getMode?.() || null,
      ok: n > 0 || stateHasHt()
    });
    if (n === 0 && !stateHasHt()) {
      report.gaps.push({
        layer: INFRA_LAYER.htCircle,
        note: 'Chưa có điểm HTXH trên nguồn (infraListUrl / setHtPoints)'
      });
    }
    return report;
  }

  if (axis === 'kientruc') {
    // Leaflet E: ranh vàng ward + ghim toàn tỉnh (27 công trình).
    const bound = await ensureQhc25Boundaries().catch((e) => ({ ok: false, n: 0, err: String(e) }));
    const a = await ensureArch().catch((e) => ({ ok: false, err: String(e) }));
    setLayerVis(LYR.arch, true);
    // Đồng bộ filter/visibility với danh mục (parity syncArchMarkersGl).
    try {
      const { syncArchMarkers } = await import('../chuyenNganh.js');
      syncArchMarkers?.();
    } catch { /* */ }
    setLayerVis(LYR.arch, true);
    await waitIdle(1200);
    const n = countRendered([LYR.arch]);
    const boundN = countRendered(['overlay-admin-line']) || bound.n || 0;
    report.layers.push({ id: 'kientruc-bound', n: boundN, ok: boundN > 0 });
    report.layers.push({
      id: LYR.arch,
      n: n || a.n || 0,
      total: a.n || 0,
      ok: !!a.ok && ((n || a.n || 0) > 0)
    });
    if (!a.ok || !(n > 0 || a.n > 0)) report.gaps.push({ layer: LYR.arch, err: a.err || 'empty' });
    if (!(boundN > 0)) report.gaps.push({ layer: 'overlay-admin-line', note: 'thiếu ranh vàng E' });
    return report;
  }

  if (axis === 'dautu') {
    const a = await ensureInvest().catch((e) => ({ ok: false, err: String(e) }));
    await waitIdle(1500);
    const layers = [INFRA_LAYER.investFill, INFRA_LAYER.investLine, LYR.investPts]
      .filter((id) => mapGl()?.getLayer(id));
    const n = countRendered(layers);
    report.layers.push({
      id: INFRA_LAYER.investFill,
      n: n || a.n || 0,
      ok: !!a.ok && ((n || a.n || 0) > 0)
    });
    if (!a.ok || !(n > 0 || a.n > 0)) {
      report.gaps.push({ layer: INFRA_LAYER.investFill, err: a.err || 'empty' });
    }
    return report;
  }

  return report;
  } finally {
    // Lớp nền #chk_bound / Aa độc lập trục — áp lại sau mọi sync (setAdminVisible(false) ở đầu).
    try { await applyBaseBoundVisibility(); } catch { /* */ }
  }
}

/** Đếm feature đặc trưng theo trục (cho core-ui / shot). */
export function countAxisFeatures(axis) {
  const map = mapGl();
  if (!map) return { n: 0, layers: [] };
  if (axis === 'hanhchinh') {
    const layers = [
      'overlay-admin-fill', 'overlay-admin-line', LYR.urbanFill, LYR.urbanOutline, LYR.urbanCircle, LYR.urbanLabel
    ].filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'hatang') {
    const api = infraApi();
    const ready = api?.getCnLayers?.() || [];
    const layers = [];
    for (const key of ready) {
      const ids = api.getLayerIds?.()?.filter((id) => String(id).includes(key)) || [];
      for (const suffix of ['-fill', '-line', '-circle']) {
        const id = `infra-cn-${key}${suffix}`;
        if (map.getLayer(id)) layers.push(id);
      }
      layers.push(...ids);
    }
    const uniq = [...new Set(layers)].filter((id) => map.getLayer(id));
    return { n: countRendered(uniq), layers: uniq };
  }
  if (axis === 'xahoi') {
    // Pie cụm D (htPieCluster) ẩn icon ở zoom thấp — vẫn đếm là đặc trưng trục.
    const pieId = window.__maplibreHtPie?.PIE_LAYER || 'infra-ht-pie';
    const layers = [INFRA_LAYER.htCircle, INFRA_LAYER.htPending, pieId]
      .filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'kientruc') {
    const layers = [LYR.arch, 'overlay-admin-line'].filter((id) => map.getLayer(id)
      && map.getLayoutProperty(id, 'visibility') !== 'none');
    return { n: countRendered(layers), layers };
  }
  if (axis === 'dautu') {
    const layers = [INFRA_LAYER.investFill, INFRA_LAYER.investLine, LYR.investPts]
      .filter((id) => map.getLayer(id));
    return { n: countRendered(layers), layers };
  }
  if (axis === 'quyhoach') {
    const level = lastSyncedLevel || getLevel() || document.getElementById('qhLevelSelect')?.value;
    if (level === 'qh756') {
      const layers = QH756_LAYERS.filter((id) => map.getLayer(id)
        && map.getLayoutProperty(id, 'visibility') !== 'none');
      return { n: countRendered(layers), layers };
    }
    if (level === 'qhc25') {
      const layers = ['overlay-admin-line'].filter((id) => map.getLayer(id)
        && map.getLayoutProperty(id, 'visibility') !== 'none');
      return {
        n: countRendered(layers),
        layers,
        overlay: true,
        rasterImgs: window.__maplibreQhcRaster?.imgCount?.() || 0
      };
    }
    const slug = level === 'qhc10' ? 'qhc_10000' : level === 'qhct' ? 'qhct_500' : 'qhpk_2000';
    const layers = (map.getStyle()?.layers || [])
      .map((l) => l.id)
      .filter((id) => {
        if (map.getLayoutProperty(id, 'visibility') === 'none') return false;
        if (id.includes(slug)) return true;
        // QHCT tổng quan: ranh magenta catalog + ward vàng.
        if (level === 'qhct' && (
          id.startsWith('axis-qhct-catalog-ranh')
          || id.startsWith('plan-ranh_do_an')
          || id === 'overlay-admin-line'
        )) return true;
        return false;
      });
    const base = {
      n: countRendered(layers),
      layers,
      ...(level === 'qhc10'
        ? { overlay: true, rasterImgs: window.__maplibreQhcRaster?.imgCount?.() || 0 }
        : {})
    };
    if (level === 'qhct') base.qhctRanh = countQhctRanhProjects();
    return base;
  }
  return { n: 0, layers: [] };
}

export { LYR as AXIS_LAYER_IDS, SRC as AXIS_SOURCE_IDS };
