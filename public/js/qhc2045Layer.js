// Lớp bản đồ đồ án QHC đô thị Thừa Thiên Huế 2045 (qhc2045.js) trên bản đồ quy hoạch, điều khiển ở panel Lớp dữ liệu:
//  - chk_qhc25: sơ đồ tổ chức không gian 1/25.000 toàn đô thị (vùng phát triển, mặt nước, cây xanh, ranh khu vực;
//    chú giải ở tab Chú giải, bộ QHC25 – tt16Symbols.js). Nằm trong dòng «QHC đô thị Huế 2045 (toàn đô thị)»;
//  - chk_qhc10: sử dụng đất 1/10.000 khu vực trung tâm (lô theo ký hiệu TT16 Mục 02, viền theo giai đoạn) + khung
//    phân khu, điểm chức năng (không gắn nhãn A1–A4 trên bản đồ). S0+S1+S2 gộp một lớp QH (không tab lọc giai đoạn)
//    lô và ranh 1/10.000 mở rộng theo QĐ 756 (ranh ngoài các phường vùng lõi + vùng đỏ Hóa Châu, Mỹ Thượng chưa có
//    trong đồ án cũ). Bật lớp (droplist QHC 1/10.000 hoặc ô «QH sử dụng đất») luôn vẽ lô — khớp trạng thái tích chọn.
//    Thu gọn lô khi bấm ngoài vùng lõi hoặc mở đồ án QHC khác; lúc đó chỉ còn đường bao vùng lõi + ranh đồ án đã nhập
//    (projectLayer), rê chuột sáng nền, bấm ranh lõi mở lại lô. Đang xem một địa điểm (phường, đồ án, hoặc phóng gần):
//    mở thẳng lô, không vẽ ranh lõi. Bật lớp khi xem cấp khác (so sánh) vẽ đủ lô ngay. Vùng đô thị trung tâm
//    (hợp 4 tiểu vùng) luôn có nền và viền xanh nhạt.
//  - chk_gt10: mạng lưới GT ký hiệu (qhcRoads.js) + #chk_gt10rail. chk_gt25 là group head; canvas 1/25.000 tách theo
//    hai lớp con data-gt25-canvas=roads|rails trong #gt25Children (L 'b' / 's'). 1/10.000 lọc giai đoạn như lô.
//    Bấm ký hiệu chú giải: phóng tới loại tuyến và làm nổi.
// Vùng, lô của cả ba lớp chung một canvas ở pane dưới lô đồ án QHPK (overlayPane 400); riêng các đường ranh vẽ ở LINE_PANE
// để nổi trên ranh 40 phường. Canvas mặc định của planMap (renderer: L.canvas())
// nằm ở overlayPane, phủ kín bản đồ khi có bất kỳ lớp vector nào và nuốt click của canvas QHC bên dưới, nên click lô / vùng
// được dò lại ở cấp bản đồ (qhcClick, gọi từ app.js) bằng bbox + point-in-polygon.
import { state } from './state.js';
import { map, wardNameAt, outerWardLines, openOutlinedPopup, openDockPopup, attachSelectionOutline, ensureQuyHoachPane, getLeftObstruction, getRightObstruction, addPopupCollapseToggle, expandCollapsedPopup, clickLandLot, refreshQhpkTiles } from './mapEngine.js';
import { PROJECT_INFO_EVENT } from './projectFiles.js';
import { planMap, isCompareOn, isSplitOn, getViewMode, setViewMode, passToolClick, whenMapsIdle } from './planMap.js';
import { isMapDragClick } from './mapGesture.js';
import { escapeHtml, fmtNum, ico, WARD_PICK_EVENT } from './utils.js';
import { sanitizeZoneDescText } from './lotCiteCore.js';
import { tt16SymbolStyle, tt16SwatchCss, TT16_STYLES, TT16_PATTERN_ZOOM, LOT_OPACITY_EVENT, TRAFFIC_WASH_EVENT, PRINT_TT16_DETAIL_EVENT, tt16Detailed, lotFillAlpha, washTone, washFillOpacity } from './tt16Symbols.js';
import { noteTrafficLayer } from './trafficWash.js';
import { BASEMAP_EVENT } from './basemap.js';
import { planLevelOf, OPEN_PROJECT_EVENT } from './generalPlan.js';
import { setOutsideMask, PROJECT_UNFOCUS_EVENT, planningLineNear, focusBoundary } from './projectLayer.js';
import { getWardDraw } from './wardSeam.js';
import { analyzeParcelZones, parcelZonesHtml, analyzeParcelPlan, parcelPlanHtml, planPlace } from './planLandStats.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';
import { isLevelPair, sideOf, mapsForLevel, onSplitPair } from './splitPair.js';
import { withAssetVersion } from './gbaVersion.js';
import {
  QHC2045, QHC_CENTER_INFO_EVENT, CENTER_UNITS, ZONE_NAMES, STAGE_LAYERS, landOf, bareWard, isCoreWard, isQhcStaticName, setQhcLandStage,
  visionColor, visionLineStyle, zoneAreaHa, WATER_KINDS, GREEN_COLOR, framePointKind, framePointSvg,
  visionParcelFeatures, classifyVisionParcel
} from './qhc2045.js';
import {
  loadTraffic, trafficStyles, trafficRank, trafficPopupHtml, trafficKey, trafficGlowColor, isRail,
  pickRouteShields, ROAD_FOCUS_EVENT, ROAD_FOCUS_STATE
} from './qhcRoads.js';
import { qhcTilesOn, QHC_TILE_SCHEMES } from './qhpkTiles.js';
import { bindExtraBoundary } from './qhpkTileLayer.js';
import { metricCellsHtml, landUseBannerHtml, landCardTabsHtml, bindLandCardTabs, regulationsPaneHtml, shortLandUse, planningLotTipHtml } from './lotPopup.js';
import { formatPlanArea } from './utils.js';
import { layerDecisionOf, layerDocsOf } from './layerDecisions.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';


export { isCoreWard };

const PANE = ['qhcPane', 350];
// Ranh tiểu vùng, phân khu 1/10.000 và ranh mở rộng QĐ 756 nằm trên ranh 40 phường (overlayPane 400), dưới ranh đồ án
// QHPK (projectGlowPane 445) và viền phường đang chọn (448); không nhận click
const LINE_PANE = ['qhcLinePane', 420];
// Highlight vùng trung tâm cùng mặt với ranh QHC nhập (Phong Điền, Chân Mây ở overlayPane 400): nền phải nằm trên
// các ranh đó, nếu không bị che và trông như chỉ còn nét trắng từng quận
const WASH_PANE = ['qhcWashPane', 430];
// Mạng lưới giao thông (qhcRoads.js) nổi trên lô và ranh 40 phường; không nhận click (canvas phủ kín sẽ chặn lớp khác),
// click dò ở qhcClick theo khoảng cách tới tuyến. Tem số hiệu (QL/CT/ĐT) ở pane HTML riêng, cùng mặt tem đường nền (450).
const ROAD_PANE = ['qhcRoadPane', 415];
const ROAD_LABEL_PANE = ['qhcRoadLabelPane', 450];
const ROAD_HIT_PX = 6;
const LABEL_MIN_ZOOM = 14;
// Ranh QĐ756 bật/tắt ở Chú giải (#chk_qhcExt). Không còn tab lọc giai đoạn S0/S1/S2 trên panel.
const STAGE_NAMES = ['Giữ nguyên PA', 'QH đến 2030', 'QH đến 2045'];
export const QHC_EXT_TITLE = 'Ranh 1/10.000 mở rộng theo hệ thống đô thị Quyết định 756/QĐ-UBND: ranh ngoài các phường, xã vùng lõi. Vùng đỏ: phần Hóa Châu, Mỹ Thượng chưa có trong đồ án cũ, đang điều chỉnh bổ sung';
const MISSING_STYLE = { color: '#ef4444', weight: 2.2, dashArray: '8 5', fillColor: '#ef4444', fillOpacity: 0.28, interactive: true };
const EXT_LINE = { color: '#f43f5e', weight: 3, opacity: 1, dashArray: '12 6' };
// Mở lô TTHuế 2045 (bấm vào ranh khi đang xem QHC 1/10.000): viewFlow.js bỏ đồ án QHC nhập đang chọn
export const QHC_CORE_EVENT = 'qh:qhc-core-open';
// Ranh trung tâm khi PMTiles bật: cùng nét QHPK/QHC khác (đỏ #ef4444, chấm-gạch 8 4 1 4, không tô nền vùng).
const OUTLINE_CENTER = {
  color: '#ef4444', weight: 3, opacity: 0.95, dashArray: '8 4 1 4',
  lineCap: 'round', lineJoin: 'round', fill: false, fillOpacity: 0
};
// Hover / nhãn (không phải nền vùng ranh).
const CORE_WASH = '#38bdf8';

// Mã 31 "Mặt nước ven biển": một khối biển ~55.000 ha phủ kín góc bản đồ, không mang thông tin sử dụng đất
const SEA_CODE = 31;

const $ = (id) => document.getElementById(id);
const target = () => planMap || map;
const centerSet = new Set(CENTER_UNITS.map(bareWard));

const data = { land: null, frame: null, vision: null };
const loading = {};
// Mỗi bản đồ một bộ lớp: so sánh cấp độ có thể vẽ 1/25.000 một bên và 1/10.000 bên kia
const bags = new WeakMap();
const bagList = [];
let active = null;
const layers = new Proxy({}, {
  get(_t, key) { return active ? active.layers[key] : undefined; },
  set(_t, key, value) { if (active) active.layers[key] = value; return true; }
});
function use(m) {
  if (!m) return active;
  let b = bags.get(m);
  if (!b) {
    b = {
      m, renderer: null, lineRenderer: null, washRenderer: null, roadRenderer: null, coreHover: false,
      layers: { land: null, frame: null, vision: null, ext: null, core: null, wash: null, hover: null, road10: null, road25: null }
    };
    bags.set(m, b);
    bagList.push(b);
  }
  active = b;
  return b;
}
let coreUnion = null;
// Luôn đủ S0+S1+S2 (một lớp QH); không lọc theo tab.
const shownStages = new Set([0, 1, 2]);
let extOn = false;
let detailed = false;
let coreOpen = false;
const roadData = { 10: null, 25: null };
// Đang xem một địa điểm rồi chuyển sang QHC 1/25.000 hoặc 1/10.000: chỉ lô / vùng chức năng, không ranh tổng
let placeLots = false;
const collapsed = () => !isLevelPair() && getLevel() === 'qhc10' && !coreOpen && !placeLots;
const qhcOn = (m, id, chk) => (isLevelPair() ? sideOf(m) === id : !!$(chk)?.checked && m === target());
const tvFeatures = () => (data.frame ? data.frame.features.filter(f => f.properties.k === 'tv') : []);

// ---------- Tải dữ liệu ----------
export function loadQhcLand() {
  return load('land');
}

function load(kind) {
  if (data[kind]) return Promise.resolve(data[kind]);
  if (!loading[kind]) {
    loading[kind] = fetch(withAssetVersion(QHC2045.urls[kind]))
      .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
      .then(fc => { data[kind] = fc; return fc; })
      .finally(() => { delete loading[kind]; });
  }
  return loading[kind];
}

function setHint(id, text) {
  const el = $(id);
  if (el) el.textContent = text ? `(${text})` : '';
}

function ensureRenderer(m) {
  const b = use(m);
  if (b.renderer) return b.renderer;
  const pane = m.getPane(PANE[0]) || m.createPane(PANE[0]);
  pane.style.zIndex = PANE[1];
  b.renderer = L.canvas({ pane: PANE[0], padding: 0.3 });
  return b.renderer;
}

function ensureLineRenderer(m) {
  const b = use(m);
  if (b.lineRenderer) return b.lineRenderer;
  const pane = m.getPane(LINE_PANE[0]) || m.createPane(LINE_PANE[0]);
  pane.style.zIndex = LINE_PANE[1];
  pane.style.pointerEvents = 'none';
  b.lineRenderer = L.canvas({ pane: LINE_PANE[0], padding: 0.3 });
  return b.lineRenderer;
}

function ensureWashRenderer(m) {
  const b = use(m);
  if (b.washRenderer) return b.washRenderer;
  const pane = m.getPane(WASH_PANE[0]) || m.createPane(WASH_PANE[0]);
  pane.style.zIndex = qhcTilesOn() ? '442' : String(WASH_PANE[1]);
  pane.style.pointerEvents = 'none';
  b.washRenderer = L.canvas({ pane: WASH_PANE[0], padding: 0.3 });
  return b.washRenderer;
}

function ensureRoadRenderer(m) {
  const b = use(m);
  if (b.roadRenderer) return b.roadRenderer;
  const pane = m.getPane(ROAD_PANE[0]) || m.createPane(ROAD_PANE[0]);
  pane.style.zIndex = ROAD_PANE[1];
  pane.style.pointerEvents = 'none';
  b.roadRenderer = L.canvas({ pane: ROAD_PANE[0], padding: 0.3 });
  return b.roadRenderer;
}

function ensureRoadLabelPane(m) {
  let pane = m.getPane(ROAD_LABEL_PANE[0]);
  if (!pane) {
    pane = m.createPane(ROAD_LABEL_PANE[0]);
    pane.style.zIndex = ROAD_LABEL_PANE[1];
    pane.style.pointerEvents = 'none';
  }
  return ROAD_LABEL_PANE[0];
}

function roadShieldIcon(shield) {
  return L.divIcon({
    className: 'qhc-road-shield-icon',
    html: `<span class="qhc-road-shield qhc-road-shield-${shield.cls}">${escapeHtml(shield.text)}</span>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
}

function qhcHosts(id, on) {
  if (isLevelPair()) return mapsForLevel(id) || [];
  return on && target() ? [target()] : [];
}

function clearQhc(m, keys) {
  const b = use(m);
  keys.forEach(k => {
    const layer = b.layers[k];
    if (k === 'frame') layer?.points?.remove();
    layer?.remove();
    b.layers[k] = null;
  });
  b.coreHover = false;
}

/** Thứ tự vẽ trong canvas lô: định hướng 1/25.000 < lô; đường bao ngoài vùng trung tâm nổi ở LINE_PANE */
function restack() {
  layers.vision?.bringToBack();
  layers.land?.bringToFront();
  layers.frame?.bringToFront();
  layers.frame?.points?.bringToFront();
  layers.ext?.bringToFront();
}

// Kiểm tra thửa / vùng đo: QHC vẽ lô và vùng chức năng tại chỗ, kể cả khi đang nhìn rộng hơn ngưỡng địa điểm
let preferPlace = false;
export function setPreferPlace(on) {
  preferPlace = !!on;
  if (!preferPlace) return;
  setQhcPlaceMode(true);
  if (getLevel() === 'qhc10') setCoreOpen(true);
}

// ---------- 1/10.000: lô sử dụng đất ----------
function lotStyle(f) {
  const p = f.properties;
  const land = landOf(data.land.zones[p.z], p.c);
  return tt16SymbolStyle(land.key, land.tone, STAGE_LAYERS[p.t], { scenario: 'QH', detailed, geometry: f.geometry });
}

function drawLand() {
  const m = active.m;
  const stageKey = [...shownStages].sort().join(',');
  const view = rawBox(m);
  if (layers.land && m.hasLayer(layers.land) && active.landStages === stageKey && boxHolds(active.landDrawn, view)) return;
  const box = paddedBox(view);
  active.landDrawn = box;
  active.landStages = stageKey;
  layers.land?.remove();
  layers.land = L.geoJSON(data.land, {
    pane: PANE[0],
    renderer: ensureRenderer(m),
    bubblingMouseEvents: false,
    filter: (f) => f.properties.c !== SEA_CODE && shownStages.has(f.properties.t) && featureHits(f, box),
    style: lotStyle
  }).on('click', (e) => {
    if (passToolClick(m, e)) return;
    clickQhcLot(e.layer.feature, e.latlng, m, e);
  });
  layers.land.addTo(m);
  restack();
}

function dropLand() {
  layers.land?.remove();
  layers.land = null;
}

// ---------- Mạng lưới giao thông (qhcRoads.js): chk_gt10 lá; GT25 = 2 lớp con roads/rails ----------
const ROAD_CHK = { 10: 'chk_gt10', 25: 'chk_gt25' };
// Loại tuyến đang làm nổi (trafficKey) mỗi tỷ lệ; các loại khác mờ đi
const roadFocus = { 10: null, 25: null };
const FOCUS_DIM = 0.22;
// Canvas không có blur: quầng sáng giả bằng 2 nét rộng cùng màu tuyến, mờ dần ra ngoài, rồi viền trắng sắc sát nét đường.
// [độ rộng thêm so với nét viền, độ đục, màu (null = màu tuyến)]
const FOCUS_HALO = [[16, 0.22, null], [9, 0.45, null], [3.5, 1, '#ffffff']];
const fcOf = (features) => ({ type: 'FeatureCollection', features });

/** GT25: nửa canvas đường bộ / đường sắt theo checkbox con data-gt25-canvas. */
export function gt25CanvasParts() {
  const box = document.getElementById('gt25Children');
  if (!box) return { roads: false, rails: false };
  return {
    roads: !!box.querySelector('[data-gt25-canvas="roads"]:checked'),
    rails: !!box.querySelector('[data-gt25-canvas="rails"]:checked')
  };
}

function roadPartsOn(scale) {
  if (scale === '25') return gt25CanvasParts();
  return {
    roads: !!$(ROAD_CHK[10])?.checked,
    rails: !!$(ROAD_CHK[10])?.checked && $(`chk_gt10rail`)?.checked !== false
  };
}

function roadsWanted(scale) {
  const p = roadPartsOn(scale);
  return p.roads || p.rails;
}

function dropRoads(scale) {
  layers[`road${scale}`]?.remove();
  layers[`road${scale}`] = null;
}

// So sánh 2 cấp (khung chia đôi): vẽ ở bên đang xem đúng tỷ lệ đó, không có thì ở bản đồ quy hoạch
function roadHosts(scale) {
  if (!roadsWanted(scale)) return [];
  const pair = isLevelPair() ? (mapsForLevel(`qhc${scale}`) || []) : [];
  return pair.length ? pair : [target()].filter(Boolean);
}

/** Vẽ giao thông tỷ lệ scale. GT25 tách L=b / L=s theo lớp con; GT10 dùng chk_gt10 + rail. */
function drawRoads(scale) {
  dropRoads(scale);
  const fc = roadData[scale];
  const m = active?.m;
  if (!fc || !m) return;
  const parts = roadPartsOn(scale);
  if (!parts.roads && !parts.rails) return;
  const focus = roadFocus[scale];
  const feats = fc.features
    .filter(f => scale !== '10' || f.properties.t == null || shownStages.has(f.properties.t))
    .sort((a, b) => trafficRank(a) - trafficRank(b));
  const r = ensureRoadRenderer(m);
  const pass = (list, i) => L.geoJSON(fcOf(list), {
    pane: ROAD_PANE[0], renderer: r, interactive: false,
    style: (f) => {
      const st = trafficStyles(f)[i];
      return focus && trafficKey(f) !== focus ? { ...st, opacity: st.opacity * FOCUS_DIM } : st;
    }
  });
  const roads = parts.roads ? feats.filter(f => !isRail(f)) : [];
  const rails = parts.rails ? feats.filter(isRail) : [];
  const passes = [pass(roads, 0), pass(roads, 1), pass(rails, 0), pass(rails, 1)];
  if (focus) {
    const hit = feats.filter(f => trafficKey(f) === focus)
      .filter(f => (isRail(f) ? parts.rails : parts.roads));
    FOCUS_HALO.forEach(([extra, opacity, color]) => passes.push(L.geoJSON(fcOf(hit), {
      pane: ROAD_PANE[0], renderer: r, interactive: false,
      style: (f) => ({
        color: color || trafficGlowColor(f), opacity, dashArray: null, lineCap: 'round', lineJoin: 'round',
        weight: trafficStyles(f)[0].weight + extra
      })
    })));
    passes.push(pass(hit, 0), pass(hit, 1));
  }
  const group = L.featureGroup(passes);
  group.feats = feats.filter(f => (isRail(f) ? parts.rails : parts.roads));
  layers[`road${scale}`] = group.addTo(m);
  paintRoadShields(scale);
}

/** Chỉ cập nhật tem CT/QL/ĐT theo zoom — không drop/recreate geom đường (zoomend wheel). */
function paintRoadShields(scale) {
  const group = layers[`road${scale}`];
  const m = active?.m;
  if (!group?.feats || !m) return;
  const focus = roadFocus[scale];
  const doomed = [];
  group.eachLayer((layer) => {
    if (layer instanceof L.Marker) doomed.push(layer);
  });
  doomed.forEach((layer) => group.removeLayer(layer));
  const labelPane = ensureRoadLabelPane(m);
  pickRouteShields(group.feats, m.getZoom(), { focusKey: focus }).forEach(({ shield, lnglat }) => {
    L.marker([lnglat[1], lnglat[0]], {
      icon: roadShieldIcon(shield),
      interactive: false,
      keyboard: false,
      pane: labelPane
    }).addTo(group);
  });
}

const loadRoads = (scale) => loadTraffic(scale)
  .then(fc => { roadData[scale] = fc; })
  .catch(err => { console.warn(`QHC 2045 – không tải được giao thông 1/${scale}.000:`, err); });

function emitRoadFocus(scale) {
  document.dispatchEvent(new CustomEvent(ROAD_FOCUS_STATE, { detail: { scale, key: roadFocus[scale] } }));
}

const roadGen = { 10: 0, 25: 0 };
async function setRoads(scale) {
  const gen = ++roadGen[scale];
  const hosts = roadHosts(scale);
  [map, planMap].filter(Boolean).forEach(m => { if (!hosts.includes(m)) { use(m); dropRoads(scale); } });
  if (!hosts.length) {
    setHint(`gt${scale}Hint`, '');
    if (roadFocus[scale]) { roadFocus[scale] = null; emitRoadFocus(scale); }
    return;
  }
  if (!roadData[scale]) {
    setHint(`gt${scale}Hint`, 'đang tải…');
    await loadRoads(scale);
    if (gen !== roadGen[scale]) return;
  }
  await whenMapsIdle(hosts);
  if (gen !== roadGen[scale]) return;
  setHint(`gt${scale}Hint`, roadData[scale] ? '' : 'lỗi tải');
  hosts.forEach(m => { use(m); drawRoads(scale); });
}

/** Gọi từ chuyenNganh khi tick lớp con đường bộ / đường sắt GT25. */
export function refreshGt25Roads() {
  if (window.__qhMapEngine === 'maplibre' || document.documentElement?.dataset?.engine === 'maplibre') {
    return import('./maplibre/qhcRoadsGl.js').then((m) => m.refreshGt25Roads());
  }
  if (roadsWanted('25')) ensurePlanView();
  return setRoads('25');
}

function ensureGt25CanvasPart(part) {
  const box = document.getElementById('gt25Children');
  const el = box?.querySelector(`[data-gt25-canvas="${part}"]`);
  if (!el || el.checked) return;
  el.checked = true;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Bấm ký hiệu ở chú giải: bật lớp nếu đang tắt, phóng tới toàn bộ loại tuyến key và làm nổi; bấm lại loại đang nổi thì bỏ */
async function focusRoads(scale, key) {
  roadFocus[scale] = roadFocus[scale] === key ? null : key;
  emitRoadFocus(scale);
  if (roadFocus[scale]) {
    if (scale === '25') {
      const wantRail = String(key || '').startsWith('s:');
      ensureGt25CanvasPart(wantRail ? 'rails' : 'roads');
    } else {
      const chk = $(ROAD_CHK[scale]);
      if (chk && !chk.checked) {
        chk.checked = true;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }
  await setRoads(scale);
  const focus = roadFocus[scale];
  const parts = roadPartsOn(scale);
  const hit = focus && roadData[scale]
    ? roadData[scale].features.filter(f => trafficKey(f) === focus)
      .filter(f => (isRail(f) ? parts.rails : parts.roads))
    : [];
  const m = roadHosts(scale)[0];
  if (!hit.length || !m) return;
  const [w, s, e, n] = turf.bbox(fcOf(hit));
  const left = isLevelPair() ? 0 : getLeftObstruction();
  const right = isLevelPair() ? 0 : getRightObstruction();
  m.flyToBounds([[s, w], [n, e]], { paddingTopLeft: [70 + left, 40], paddingBottomRight: [40 + right, 40], duration: 0.8 });
}

/** Tuyến gần điểm bấm nhất trong ROAD_HIT_PX điểm ảnh (canvas giao thông không nhận click) */
function roadAt(m, layer, latlng) {
  if (!layer || !m.hasLayer(layer)) return null;
  const p = m.latLngToLayerPoint(latlng);
  const corner = m.layerPointToLatLng(p.add([ROAD_HIT_PX, ROAD_HIT_PX]));
  const dLng = Math.abs(corner.lng - latlng.lng);
  const dLat = Math.abs(corner.lat - latlng.lat);
  let best = null;
  let bestD = ROAD_HIT_PX;
  layer.feats.forEach(f => {
    let b = bboxes.get(f);
    if (!b) { b = turf.bbox(f); bboxes.set(f, b); }
    if (latlng.lng < b[0] - dLng || latlng.lng > b[2] + dLng || latlng.lat < b[1] - dLat || latlng.lat > b[3] + dLat) return;
    const parts = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates;
    parts.forEach(line => {
      let prev = null;
      line.forEach(([x, y]) => {
        const cur = m.latLngToLayerPoint([y, x]);
        if (prev) {
          const d = L.LineUtil.pointToSegmentDistance(p, prev, cur);
          if (d <= bestD) { best = f; bestD = d; }
        }
        prev = cur;
      });
    });
  });
  return best;
}

function openRoadPopup(f, scale, latlng) {
  const html = trafficPopupHtml(f, scale, wardNameAt(latlng.lat, latlng.lng));
  openOutlinedPopup(active?.m || target(), f.geometry, L.popup({ maxWidth: 320, className: 'qhc-popup' }).setContent(html), latlng);
}

const visionZoneName = (f) => data.vision?.cats?.zones?.[f.properties.k] || 'Khác';
function visionFillStyle(f) {
  const c = washTone(visionColor(visionZoneName(f)));
  return { color: c, weight: 0.5, opacity: 0.8, fillColor: c, fillOpacity: washFillOpacity(lotFillAlpha()) };
}
function visionWaterStyle(f) {
  const c = washTone((WATER_KINDS[f.properties.k] || WATER_KINDS[0]).color);
  return { color: c, weight: 0.4, fillColor: c, fillOpacity: washFillOpacity(lotFillAlpha()) };
}
function visionGreenStyle() {
  const c = washTone(GREEN_COLOR);
  return { color: c, weight: 0.4, fillColor: c, fillOpacity: washFillOpacity(lotFillAlpha()) };
}

function restyleLand() {
  bagList.forEach(b => {
    if (b.layers.land) b.layers.land.setStyle(lotStyle);
    const v = b.layers.vision;
    if (!v) return;
    v.fillsLayer?.setStyle(visionFillStyle);
    v.waterLayer?.setStyle(visionWaterStyle);
    v.greenLayer?.setStyle(visionGreenStyle());
  });
}

function frameLabel(text, cls) {
  return L.divIcon({ className: 'qhc-label-icon', html: `<span class="qhc-label ${cls}">${text}</span>`, iconSize: [0, 0] });
}

function framePointIcon(kind, planned) {
  return L.divIcon({
    className: 'qhc-pt-icon',
    html: framePointSvg(kind, planned),
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    tooltipAnchor: [0, -12]
  });
}

function drawFrame() {
  const m = active.m;
  layers.frame?.remove();
  const r = ensureRenderer(m);
  const lr = ensureLineRenderer(m);
  const lines = L.featureGroup();
  const ptLayer = L.featureGroup();
  // Khi PMTiles bật: đường bao ngoài do drawWash (OUTLINE_CENTER, cùng nét QHC khác).
  // Không vẽ đôi nét đen/trắng kiểu «vùng» — trông khác ranh polygon đồ án nhập.
  const outer = unionTv();
  if (outer && !qhcTilesOn()) {
    const lineOpts = { pane: LINE_PANE[0], renderer: lr, interactive: false };
    L.geoJSON(outer, { ...lineOpts, style: { color: '#0f172a', weight: 5, opacity: 0.45, fill: false } }).addTo(lines);
    L.geoJSON(outer, { ...lineOpts, style: { color: '#f8fafc', weight: 2.4, opacity: 0.95, dashArray: '12 6', fill: false } }).addTo(lines);
  }
  data.frame.features.forEach(f => {
    const p = f.properties;
    // k === 'tv': chỉ dùng cho hợp ranh / click mở lô, không gắn nhãn A1–A4 trên bản đồ
    if (p.k === 'pk') {
      L.geoJSON(f, { pane: LINE_PANE[0], renderer: lr, interactive: false, style: { color: '#e2e8f0', weight: 1.1, opacity: 0.7, dashArray: '3 4', fill: false } }).addTo(lines);
    } else if (p.k === 'd') {
      const [lng, lat] = f.geometry.coordinates;
      const tip = `${escapeHtml(p.n)} · ${STAGE_NAMES[p.t] || ''}`;
      const tipOpts = { direction: 'top', className: 'ua-tip', opacity: 1 };
      const kind = framePointKind(p.n);
      if (kind) {
        L.marker([lat, lng], {
          pane: PANE[0],
          icon: framePointIcon(kind, !!p.t),
          interactive: true,
          keyboard: false
        }).bindTooltip(tip, tipOpts).addTo(ptLayer);
      } else {
        L.circleMarker([lat, lng], { pane: PANE[0], renderer: r, radius: 3.5, color: '#0f172a', weight: 1, fillColor: p.t ? '#fb923c' : '#f8fafc', fillOpacity: 1 })
          .bindTooltip(tip, tipOpts)
          .addTo(ptLayer);
      }
    }
  });
  layers.frame = L.featureGroup([lines]);
  layers.frame.points = ptLayer;
  layers.frame.addTo(m);
  zoomFrame();
  restack();
}

function zoomFrame() {
  const m = active.m;
  if (!layers.frame || !m.hasLayer(layers.frame)) return;
  const { points } = layers.frame;
  if (m.getZoom() >= LABEL_MIN_ZOOM) { points.addTo(m); points.bringToFront(); } else points.remove();
}

// Bỏ các vòng lỗ. Ranh 4 quận không khít nhau nên hợp xong còn hàng trăm khe nhỏ; viền bám theo khe thành nét lỗi giữa các quận.
function dropHoles(feature) {
  const g = feature?.geometry;
  if (!g) return feature;
  const props = feature.properties || {};
  if (g.type === 'Polygon') return { type: 'Feature', properties: props, geometry: { type: 'Polygon', coordinates: [g.coordinates[0]] } };
  if (g.type === 'MultiPolygon') {
    return { type: 'Feature', properties: props, geometry: { type: 'MultiPolygon', coordinates: g.coordinates.map(rings => [rings[0]]) } };
  }
  return feature;
}

// Hợp 4 tiểu vùng thành một đường bao ngoài. turf 6.5 lỗi "output ring" khi tọa độ lệch số lẻ: làm tròn rồi thử lại
function unionTv() {
  if (coreUnion) return coreUnion;
  const tv = tvFeatures();
  if (!tv.length) return null;
  let acc = tv[0];
  for (let i = 1; i < tv.length; i++) {
    try { acc = turf.union(acc, tv[i]) || acc; }
    catch (e) {
      try { acc = turf.union(turf.truncate(acc, { precision: 5 }), turf.truncate(tv[i], { precision: 5 })) || acc; }
      catch (err) { /* giữ phần đã gộp */ }
    }
  }
  coreUnion = dropHoles(acc);
  return coreUnion;
}

// Nền + viền đỏ nhạt của vùng trung tâm. Tách khỏi layers.core để click thu gọn vẫn mở lô.
// fillRule nonzero: evenodd mặc định khoét lỗ khi hợp 4 quận, giữa vùng không còn nền như các QHC khác
function clearCoreHover() {
  layers.hover?.remove();
  layers.hover = null;
  if (active) active.coreHover = false;
}

function setCoreHover(on) {
  on = !!on && collapsed();
  if (!active || active.coreHover === on) return;
  active.coreHover = on;
  layers.hover?.remove();
  layers.hover = null;
  if (!on) return;
  const shape = unionTv();
  const m = active.m;
  if (!shape || !m) return;
  // Hover: quầng trắng ngoài nét đỏ, không tô nền vùng.
  layers.hover = L.geoJSON(shape, {
    pane: WASH_PANE[0],
    renderer: ensureWashRenderer(m),
    interactive: false,
    style: {
      ...OUTLINE_CENTER,
      color: '#ffffff', weight: 5.5, opacity: 0.95, dashArray: null
    }
  }).addTo(m);
}

function bindCoreHover(m) {
  if (!m || m._qhcCoreHover) return;
  m._qhcCoreHover = true;
  let raf = 0;
  let ev = null;
  m.getContainer().addEventListener('mousemove', (e) => {
    ev = e;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (!ev || !collapsed() || !qhcOn(m, 'qhc10', 'chk_qhc10')) { use(m); setCoreHover(false); return; }
      use(m);
      const ll = m.mouseEventToLatLng(ev);
      const shape = unionTv();
      let inside = false;
      if (shape && ll) {
        try { inside = turf.booleanPointInPolygon([ll.lng, ll.lat], shape); } catch (err) { inside = false; }
      }
      setCoreHover(inside);
    });
  });
  m.getContainer().addEventListener('mouseleave', () => { use(m); setCoreHover(false); });
}

function drawWash() {
  layers.wash?.remove();
  layers.wash = null;
  clearCoreHover();
  const m = active?.m;
  const tiles = qhcTilesOn();
  // placeLots: vẫn vẽ nét ranh khi PMTiles (giống outline đồ án QHC khác); GeoJSON cũ thì thôi.
  if (!m || (placeLots && !isLevelPair() && !tiles)) return;
  if (!qhcOn(m, 'qhc10', 'chk_qhc10')) return;
  const shape = unionTv();
  if (!shape) return;
  ensureWashRenderer(m);
  const pane = m.getPane(WASH_PANE[0]);
  if (pane) pane.style.zIndex = tiles ? '442' : String(WASH_PANE[1]);
  // Cùng nét polygon ranh QHC/QHPK (không tô vùng xanh như trước).
  layers.wash = L.geoJSON(shape, {
    pane: WASH_PANE[0],
    renderer: ensureWashRenderer(m),
    interactive: false,
    style: tiles ? { ...OUTLINE_CENTER } : {
      color: CORE_WASH, weight: 2.8, opacity: 1, dashArray: null, lineJoin: 'round',
      fill: false, fillOpacity: 0
    }
  }).addTo(m);
}

// Thu gọn: nhãn tên đồ án ở mép trên; ranh là layers.wash (nét, không nền vùng)
function drawCore() {
  layers.core?.remove();
  layers.core = null;
  const tv = tvFeatures();
  if (!collapsed() || !tv.length || !qhcOn(active?.m, 'qhc10', 'chk_qhc10')) return;
  const m = active.m;
  const fc = { type: 'FeatureCollection', features: tv };
  const group = L.featureGroup();
  const [w, , e, n] = turf.bbox(fc);
  const icon = L.divIcon({
    className: 'project-label', iconSize: null,
    html: `<span title="Bấm vào ranh để xem lô sử dụng đất"><i style="background:${CORE_WASH}"></i>${escapeHtml(QHC2045.short)}</span>`
  });
  L.marker([n, (w + e) / 2], { icon, interactive: false, keyboard: false }).addTo(group);
  layers.core = group.addTo(m);
}

// Lô trung tâm đang hiện, không mở đồ án nhập: cùng phủ tối ngoài ranh với các đồ án QHC khác.
function syncCoreMask() {
  if (qhcTilesOn() && !state.focusedProject) { setOutsideMask(null); return; }
  if (isLevelPair() || getLevel() !== 'qhc10' || state.focusedProject || collapsed()) {
    setOutsideMask(null);
    return;
  }
  const m = target();
  if (!m || !qhcOn(m, 'qhc10', 'chk_qhc10')) { setOutsideMask(null); return; }
  const shape = unionTv();
  setOutsideMask(shape?.geometry || null);
}

function applyCore() {
  const m = target();
  if (!m) { syncCoreMask(); return; }
  use(m);
  if (!qhcOn(m, 'qhc10', 'chk_qhc10') || (!data.land && !qhcTilesOn())) { syncCoreMask(); return; }
  if (collapsed() || qhcTilesOn()) dropLand();
  else if (!layers.land) drawLand();
  if (placeLots) {
    layers.frame?.remove();
    layers.core?.remove();
    layers.frame = layers.core = null;
    clearCoreHover();
    // PMTiles: giữ nét ranh OUTLINE_CENTER như đồ án QHC khác khi đang xem lô.
    if (qhcTilesOn()) drawWash();
    else {
      layers.wash?.remove();
      layers.wash = null;
    }
    syncCoreMask();
    return;
  }
  if (!layers.frame && data.frame) drawFrame();
  drawWash();
  drawCore();
  syncCoreMask();
}

/** true: đang xem một địa điểm — QHC 1/10.000 chỉ vẽ lô, QHC 1/25.000 bỏ các nét ranh */
export function setQhcPlaceMode(on) {
  placeLots = !!on;
  if (isLevelPair()) { syncQhc(); return; }
  if (!placeLots) return;
  const m = target();
  if (!m) return;
  use(m);
  if (getLevel() === 'qhc25' && layers.vision) drawVision();
  if (getLevel() === 'qhc10') applyCore();
}

/** Mở / thu gọn lô TTHuế 2045 khi đang xem QHC 1/10.000 */
export function setCoreOpen(on) {
  if (coreOpen === on) return;
  coreOpen = on;
  applyCore();
}

export const isCoreOpen = () => coreOpen && getLevel() === 'qhc10';

/** Điểm latlng nằm trong ranh 4 tiểu vùng TTHuế 2045 */
export const coreContains = (latlng) => !!latlng && !!featureAt(tvFeatures(), latlng.lng, latlng.lat);

/** Ranh 4 tiểu vùng TTHuế 2045 (phạm vi đã có QHC 1/10.000), tải nếu chưa có */
export const coreFrame = () => load('frame').then(tvFeatures);

let landGen = 0;
async function setLand(on) {
  const gen = ++landGen;
  const maps = qhcHosts('qhc10', on);
  const both = [map, planMap].filter(Boolean);
  if (!maps.length) {
    both.forEach(m => clearQhc(m, ['land', 'core', 'wash', 'hover', 'frame', 'ext']));
    setHint('qhc10Hint', 'Trung tâm');
    syncCoreMask();
    if (qhcTilesOn()) refreshQhpkTiles();
    return;
  }
  setHint('qhc10Hint', 'đang tải…');
  await Promise.resolve();
  try {
    const tiles = qhcTilesOn();
    await Promise.all(tiles
      ? [load('frame')]
      : ((placeLots && !isLevelPair()) ? [load('land')] : [load('land'), load('frame')]));
  } catch (err) {
    console.warn('QHC 2045 – không tải được lớp 1/10.000:', err);
    setHint('qhc10Hint', 'lỗi tải');
    return;
  }
  if (gen !== landGen) return;
  await whenMapsIdle(both);
  if (gen !== landGen) return;
  const paint = () => {
    if (!isLevelPair() && getLevel() === 'qhc10') {
      const shown = getViewMode() === 'QH' && planMap ? planMap : map;
      const city = !state.selectedWard || state.selectedWard === 'Thành phố Huế';
      // Cùng ngưỡng viewFlow (PLACE_ZOOM 14): zoom trong lúc tải phải được tính lại lúc vẽ, không giữ mức zoom lúc bấm droplist
      const place = preferPlace || !!(state.focusedProject || !city || (shown && shown.getZoom() >= 14));
      placeLots = place;
      // Ô «QH sử dụng đất» / chk_qhc10 đang bật → luôn mở lô (không để thu gọn chỉ còn ranh khi mới tích)
      coreOpen = true;
    }
    const now = qhcHosts('qhc10', !!$('chk_qhc10')?.checked);
    both.forEach(m => { if (!now.includes(m)) clearQhc(m, ['land', 'core', 'wash', 'hover', 'frame']); });
    now.forEach(m => {
      use(m);
      detailed = tt16Detailed(m.getZoom());
      if (!collapsed() && !qhcTilesOn()) drawLand();
      else dropLand();
      if (qhcTilesOn()) refreshQhpkTiles();
      if (placeLots && !isLevelPair()) {
        layers.frame?.points?.remove();
        layers.frame?.remove();
        layers.core?.remove();
        layers.frame = layers.core = null;
        clearCoreHover();
        if (qhcTilesOn()) drawWash();
        else {
          layers.wash?.remove();
          layers.wash = null;
        }
        return;
      }
      if (data.frame) drawFrame();
      drawWash();
      drawCore();
    });
    setHint('qhc10Hint', 'Trung tâm');
    syncCoreMask();
  };
  try { paint(); }
  catch (err) {
    console.warn('QHC 2045 – không vẽ được lớp 1/10.000:', err);
    await whenMapsIdle(both);
    if (gen !== landGen) return;
    try { paint(); }
    catch (err2) {
      console.warn('QHC 2045 – không vẽ được lớp 1/10.000:', err2);
      setHint('qhc10Hint', 'lỗi tải');
    }
  }
}

// ---------- Ranh 1/10.000 mở rộng theo QĐ 756 ----------
const extVisible = () => extOn && (isLevelPair() || !!$('chk_qhc10')?.checked);

let extGen = 0;
async function setExt(on) {
  const gen = ++extGen;
  const both = [map, planMap].filter(Boolean);
  both.forEach(m => { use(m); layers.ext?.remove(); layers.ext = null; });
  if (!on) return;
  try {
    await load('frame');
  } catch (err) {
    console.warn('QHC 2045 – không tải được ranh điều chỉnh:', err);
    return;
  }
  if (gen !== extGen || !extOn) return;
  await whenMapsIdle(both);
  if (gen !== extGen || !extOn) return;
  const maps = qhcHosts('qhc10', !!$('chk_qhc10')?.checked);
  const wards = (state.wardLabelsList || []).filter(w => w.geometry && isCoreWard(w.name));
  if (!wards.length || !data.frame) return;
  maps.forEach(m => {
    use(m);
    const r = ensureRenderer(m);
    const group = L.featureGroup();
    data.frame.features.filter(f => f.properties.k === 'dc').forEach(f => {
      const p = f.properties;
      L.geoJSON(f, { pane: PANE[0], renderer: r, style: MISSING_STYLE })
        .bindTooltip(`<b>Đang điều chỉnh</b> · ${escapeHtml(p.n)} (~${fmtNum(p.a)} ha)<br><span class="ua-tip-muted">Chưa có trong ${escapeHtml(QHC2045.short)}; bổ sung vào phạm vi 1/10.000 theo QĐ 756 khi điều chỉnh QHC thành phố Huế.</span>`,
          { sticky: true, className: 'ua-tip', opacity: 1 })
        .addTo(group);
      const c = turf.pointOnFeature(f).geometry.coordinates;
      L.marker([c[1], c[0]], { icon: frameLabel(`Đang điều chỉnh<br>Bổ sung ${escapeHtml(p.n)}`, 'qhc-label-dc'), interactive: false, keyboard: false }).addTo(group);
    });
    const lines = outerWardLines(wards);
    const lr = ensureLineRenderer(m);
    L.polyline(lines, { pane: LINE_PANE[0], renderer: lr, interactive: false, ...EXT_LINE }).addTo(group);
    layers.ext = group.addTo(m);
    restack();
  });
}

// ---------- Popup tra cứu lô ----------
function tvAt(lng, lat) {
  const tv = data.frame?.features.find(f => f.properties.k === 'tv' && turf.booleanPointInPolygon([lng, lat], f));
  return tv ? tv.properties : null;
}

function qhpkAt(lng, lat) {
  return (state.projectCatalog || []).filter(p => {
    if (!p || !p.tenQH || !p.boundary || planLevelOf(p.tenQH) !== 'QHPK') return false;
    const b = p.bbox;
    if (b && (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3])) return false;
    try { return turf.booleanPointInPolygon([lng, lat], turf.feature(p.boundary)); } catch (e) { return false; }
  });
}

/**
 * Brief khi bấm lô/vùng lớp tĩnh QHC đô thị:
 * 1/25.000 → chỉ tiêu QĐ 108; 1/10.000 trung tâm → quy mô (không đổi cấp bản đồ).
 */
function syncQhcCityBrief(opts) {
  if (opts?.hideProject) return;
  document.dispatchEvent(new CustomEvent(PROJECT_INFO_EVENT, { detail: QHC2045.short }));
}

function swatchHtml(land) {
  const s = land.key ? TT16_STYLES[land.key] : null;
  const bg = (s && tt16SwatchCss(land.key, 0.7)) || `background:${s ? s.color : land.tone};`;
  return `<i class="qhc-sw" style="${bg}border-color:${s ? s.color : land.tone}"></i>`;
}

let qhcLotPop = null;

function qhcMetaLine(parts) {
  const bits = parts.filter(Boolean);
  return bits.length ? `<div class="lp-meta">${bits.join('<span class="lp-dot">·</span>')}</div>` : '';
}

function qhcLotCardHtml(f, latlng, opts) {
  const p = f.properties;
  const zone = data.land.zones[p.z];
  const land = landOf(zone, p.c);
  const ward = wardNameAt(latlng.lat, latlng.lng);
  const tv = tvAt(latlng.lng, latlng.lat);
  const note = p.n != null ? data.land.notes[p.n] : '';
  const stage = STAGE_NAMES[p.t] || 'Quy hoạch';
  const projects = opts?.hideProject ? [] : qhpkAt(latlng.lng, latlng.lat);
  const projectHtml = projects.length
    ? `<div class="lp-regs">${projects.map(x => `<button type="button" class="lp-reg-btn qhc-pop-link" data-qhc-open="${escapeHtml(x.tenQH)}">
        <span class="lp-reg-ico">${ico('file')}</span>
        <span class="lp-reg-label">${escapeHtml(x.tenQH)}</span>
        <span class="lp-reg-go" aria-hidden="true">→</span>
      </button>`).join('')}</div>`
    : '<div class="lp-regs"><p class="lp-reg-empty">Chưa có đồ án QHPK 1/2.000 tại vị trí này.</p></div>';
  const regsPane = opts?.hideProject
    ? regulationsPaneHtml(qhcLayerDossier())
    : projectHtml;
  // Chỉ tiêu 1/10.000: Diện tích | Tiểu vùng + dải Chức năng SDĐ; không ô Khu/Giai đoạn, không dòng nguồn chân thẻ.
  return `<div class="pp land-popup land-popup-card qhc-pop">
    <div class="pp-title lp-head">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">Quy hoạch chung 1/10.000</span>
          <span class="lp-phase lp-phase-qh">${escapeHtml(stage)}</span>
        </div>
      </div>
    </div>
    ${landCardTabsHtml()}
    <div class="lp-pane is-on" data-lp-pane="chi-tieu">
      ${metricCellsHtml([
        { tone: 'area', icon: 'ruler', label: 'Diện tích', value: formatPlanArea(p.a, true, 'ha') || '—' },
        { tone: 'far', icon: 'map', label: 'Tiểu vùng', value: tv ? `${tv.tv}` : '—' }
      ])}
      ${landUseBannerHtml(land.label, swatchHtml(land))}
      ${qhcMetaLine([
        ward ? escapeHtml(ward) : '',
        tv ? escapeHtml(tv.ten) : '',
        note ? escapeHtml(note) : ''
      ])}
      ${ward ? `<button type="button" class="bp-btn qhc-pop-ward" data-qhc-ward="${escapeHtml(ward)}">${ico('map')}Xem ${escapeHtml(ward)}</button>` : ''}
    </div>
    <div class="lp-pane" data-lp-pane="quy-dinh" hidden>
      ${regsPane}
    </div>
  </div>`;
}

const qhcFeatIds = new WeakMap();
let qhcFeatSeq = 0;
function qhcFeatureId(f) {
  let id = qhcFeatIds.get(f);
  if (id == null) { id = `qhc${++qhcFeatSeq}`; qhcFeatIds.set(f, id); }
  return id;
}

function latlngOfLot(p, fallback) {
  if (fallback?.lat != null && fallback?.lng != null) return fallback;
  if (p?._latlng?.lat != null) return p._latlng;
  try {
    const c = turf.centroid(p.geometry || p._feature?.geometry).geometry.coordinates;
    return { lat: c[1], lng: c[0] };
  } catch (e) {
    return fallback || map?.getCenter?.();
  }
}

/** Lô QHC 1/10.000 → dạng dùng chung với Shift+chọn nhiều. */
function qhc10Lot(f, latlng) {
  const prop = f.properties || {};
  const land = landOf(data.land.zones[prop.z], prop.c);
  const areaHa = Number(prop.a) || 0;
  const label = land.label || 'Đất khác';
  return {
    geometry: f.geometry,
    phase: 'QH',
    file: 'QHC 1/10.000',
    pickLevel: 'qhc10',
    id: qhcFeatureId(f),
    layer: land.key || label,
    name: label,
    area: areaHa > 0 ? areaHa * 10000 : 0,
    mixId: land.key || label,
    mixLabel: shortLandUse(label) || label,
    mixColor: (land.key && TT16_STYLES[land.key]?.color) || land.tone || '#94a3b8',
    _feature: f,
    _latlng: latlng
  };
}

/** Vùng QHC 1/25.000 → dạng dùng chung với Shift+chọn nhiều. */
function qhc25Lot(f, latlng) {
  const info = classifyVisionParcel(f, data.vision?.cats);
  const zone = info.label;
  const name = info.name || zone;
  let areaM2 = 0;
  try { areaM2 = geodesicAreaM2(f); } catch (e) { areaM2 = 0; }
  const color = info.color;
  return {
    geometry: f.geometry,
    phase: 'QH',
    file: 'QHC 1/25.000',
    pickLevel: 'qhc25',
    id: qhcFeatureId(f),
    layer: zone,
    name,
    area: areaM2,
    mixId: zone,
    mixLabel: shortLandUse(name) || name,
    mixColor: color,
    visionZone: name,
    visionDesc: info.desc || '',
    _feature: f,
    _latlng: latlng
  };
}

/** Layer click + qhcClick (map) cùng một DOM click → xử lý 2 lần (QHPK không có đường map). */
let qhcLotHandledAt = 0;
let qhcLotDeferAt = 0;
function markQhcLotHandled(e) {
  qhcLotHandledAt = performance.now();
  if (!e) return;
  // Chặn map click / qhcClick chạy lại cùng lần bấm.
  if (typeof L !== 'undefined' && L.DomEvent) {
    L.DomEvent.stop(e);
    if (e.originalEvent) L.DomEvent.stop(e.originalEvent);
  } else {
    e.originalEvent?.preventDefault?.();
    e.originalEvent?.stopPropagation?.();
  }
}

/**
 * qhcClick có thể chạy trước layer click (canvas trên chuyển click lên map) và trả lô khác
 * lô đang thấy. Hẹn sau một nhịp: layer click đã mark thì bỏ; nếu không, mới chọn.
 * Cùng cú bấm chỉ hẹn một lần — lần hai (bubble) không toggle lô vừa cộng.
 */
function deferQhcLot(e, run) {
  const at = performance.now();
  if (at - qhcLotDeferAt < 80) {
    if (e && typeof L !== 'undefined' && L.DomEvent) {
      L.DomEvent.stop(e);
      if (e.originalEvent) L.DomEvent.stop(e.originalEvent);
    }
    return;
  }
  qhcLotDeferAt = at;
  if (e && typeof L !== 'undefined' && L.DomEvent) {
    L.DomEvent.stop(e);
    if (e.originalEvent) L.DomEvent.stop(e.originalEvent);
  }
  queueMicrotask(() => {
    if (qhcLotHandledAt >= at - 5) return;
    run();
  });
}

function clickQhcLot(f, latlng, host, e, opts) {
  markQhcLotHandled(e);
  const m = host || active?.m || target();
  const lot = qhc10Lot(f, latlng);
  clickLandLot(lot, m, e, {
    openSingle: (p, mapHost) => openLotPopup(p._feature || f, latlngOfLot(p, latlng), opts, mapHost || m)
  });
}

function clickQhcVision(f, latlng, host, e) {
  markQhcLotHandled(e);
  const m = host || active?.m || target();
  const lot = qhc25Lot(f, latlng);
  clickLandLot(lot, m, e, {
    openSingle: (p, mapHost) => openVisionPopup(p._feature || f, latlngOfLot(p, latlng), mapHost || m)
  });
}

function openLotPopup(f, latlng, opts, mapHost) {
  const host = mapHost || active?.m || target();
  if (qhcLotPop && qhcLotPop.f === f && qhcLotPop.map === host && expandCollapsedPopup(qhcLotPop.popup)) return;
  ensureQuyHoachPane();
  syncQhcCityBrief(opts);
  const popup = openDockPopup(host, 'qhc-popup land-lot-popup', qhcLotCardHtml(f, latlng, opts));
  const lotLabel = f.properties?.ten || f.properties?.kyHieu || f.properties?.chucNang || 'Lô quy hoạch';
  attachSelectionOutline(host, f.geometry, popup, {
    kind: 'qhc',
    label: lotLabel,
    tipHtml: planningLotTipHtml(qhc10Lot(f, latlng))
  });
  qhcLotPop = { popup, f, map: host };
  addPopupCollapseToggle(popup, 'viền lô', 'Bấm lại vào lô · giữ Shift để chọn thêm lô');
  bindLandCardTabs(popup.getElement());
  if (opts?.hideProject) bindQhcDossier(popup);
  popup.on('remove', () => { if (qhcLotPop?.popup === popup) qhcLotPop = null; });
}

// ---------- 1/25.000: sơ đồ tổ chức không gian ----------
// Vẽ phần giao khung nhìn (thêm 60% mỗi cạnh). Kéo ra ngoài vùng đã vẽ thì mới vẽ thêm, không dựng cả thành phố khi đang phóng gần.
function drawVision() {
  const m = active.m;
  const linesOn = !(placeLots && !isLevelPair());
  const view = rawBox(m);
  if (layers.vision && m.hasLayer(layers.vision) && active.visionLines === linesOn && boxHolds(active.visionDrawn, view)) return;
  const box = paddedBox(view);
  active.visionDrawn = box;
  active.visionLines = linesOn;
  layers.vision?.remove();
  const r = ensureRenderer(m);
  const cats = data.vision.cats;
  const fills = [], waters = [], greens = [], lines = [];
  let kept = 0;
  data.vision.features.forEach(f => {
    if (!featureHits(f, box)) return;
    kept++;
    const L_ = f.properties.L;
    if (L_ === 'v') fills.push(f);
    else if (L_ === 'n' && f.properties.k !== 2) waters.push(f);
    else if (L_ === 'x') greens.push(f);
    else if (L_ === 'r' && linesOn) lines.push(f);
  });
  active.visionClipped = kept < data.vision.features.length;
  const fillLayer = L.geoJSON({ type: 'FeatureCollection', features: fills }, {
    pane: PANE[0], renderer: r, bubblingMouseEvents: false,
    style: visionFillStyle
  }).on('click', (e) => {
    if (passToolClick(m, e)) return;
    clickQhcVision(e.layer.feature, e.latlng, m, e);
  });
  const waterLayer = L.geoJSON({ type: 'FeatureCollection', features: waters }, {
    pane: PANE[0], renderer: r, interactive: false,
    style: visionWaterStyle
  });
  const greenLayer = L.geoJSON({ type: 'FeatureCollection', features: greens }, {
    pane: PANE[0], renderer: r, bubblingMouseEvents: false,
    style: visionGreenStyle
  }).on('click', (e) => {
    if (passToolClick(m, e)) return;
    clickQhcVision(e.layer.feature, e.latlng, m, e);
  });
  const lineLayer = L.geoJSON({ type: 'FeatureCollection', features: lines }, {
    pane: PANE[0], renderer: r,
    style: (f) => ({ ...visionLineStyle(cats.lines[f.properties.k]), opacity: 0.95 }),
    onEachFeature: (f, l) => {
      const note = cats.lineNotes[f.properties.g];
      l.bindTooltip(`<b>${escapeHtml(cats.lines[f.properties.k] || 'Ranh giới')}</b>${note ? `<br><span class="ua-tip-muted">${escapeHtml(note)}…</span>` : ''}`,
        { sticky: true, className: 'ua-tip', opacity: 1 });
    }
  });
  layers.vision = L.featureGroup([fillLayer, waterLayer, greenLayer, lineLayer]);
  layers.vision.fills = fills;
  layers.vision.greens = greens;
  layers.vision.fillsLayer = fillLayer;
  layers.vision.waterLayer = waterLayer;
  layers.vision.greenLayer = greenLayer;
  layers.vision.addTo(m);
  restack();
}

function qhcVisionCardHtml(f, latlng) {
  const info = classifyVisionParcel(f, data.vision?.cats);
  const zone = info.label;
  const desc = sanitizeZoneDescText(info.desc || '');
  let areaM2 = null;
  if (typeof turf !== 'undefined' && f.geometry) {
    try { areaM2 = geodesicAreaM2(f); } catch (e) { areaM2 = null; }
  }
  const ha = zoneAreaHa(f.properties, areaM2);
  const areaText = ha > 0 ? formatPlanArea(ha, true, 'ha') : '—';
  const ward = wardNameAt(latlng.lat, latlng.lng);
  const zoneSwatch = `<i class="qhc-sw" style="background:${info.color}"></i>`;
  // QHC 1/25.000: chỉ Diện tích | Phường, xã + dải Chức năng SDĐ; không dòng nguồn cuối.
  return `<div class="pp land-popup land-popup-card qhc-pop">
    <div class="pp-title lp-head">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">Quy hoạch chung 1/25.000</span>
          <span class="lp-phase lp-phase-qh">Tổ chức không gian</span>
        </div>
      </div>
    </div>
    ${landCardTabsHtml()}
    <div class="lp-pane is-on" data-lp-pane="chi-tieu">
      ${metricCellsHtml([
        { tone: 'area', icon: 'ruler', label: 'Diện tích', value: areaText },
        { tone: 'floors', icon: 'map', label: 'Phường, xã', value: ward || '—' }
      ])}
      ${landUseBannerHtml(zone, zoneSwatch)}
      ${desc ? `<p class="qhc-pop-desc lp-meta">${escapeHtml(desc)}</p>` : ''}
    </div>
    <div class="lp-pane" data-lp-pane="quy-dinh" hidden>
      ${regulationsPaneHtml(qhcLayerDossier())}
    </div>
  </div>`;
}

function qhcLayerDossier() {
  return {
    slug: 'lop-qhc-2045',
    decision: layerDecisionOf('qhc-2045'),
    docs: layerDocsOf('qhc-2045')
  };
}

function bindQhcDossier(popup) {
  popup.getElement()?.querySelectorAll('[data-dossier]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      L.DomEvent.stop(e);
      // Cùng khóa qhc-2045 với menu danh sách QHC 1/25.000 và 1/10.000.
      const { openLayerPick } = await import('./layerDecisions.js');
      const pick = btn.dataset.dossier === 'quy-dinh' ? 'quy-dinh'
        : btn.dataset.dossier === 'thuyet-minh' ? 'thuyet-minh'
          : 'phe-duyet';
      openLayerPick('qhc-2045', pick);
    });
  });
}

function openVisionPopup(f, latlng, mapHost) {
  const host = mapHost || active?.m || target();
  if (qhcLotPop && qhcLotPop.f === f && qhcLotPop.map === host && expandCollapsedPopup(qhcLotPop.popup)) return;
  ensureQuyHoachPane();
  syncQhcCityBrief();
  const popup = openDockPopup(host, 'qhc-popup land-lot-popup', qhcVisionCardHtml(f, latlng));
  const visionLabel = f.properties?.ten || f.properties?.chucNang || 'Vùng quy hoạch';
  attachSelectionOutline(host, f.geometry, popup, {
    kind: 'qhc',
    label: visionLabel,
    tipHtml: planningLotTipHtml(qhc25Lot(f, latlng))
  });
  qhcLotPop = { popup, f, map: host };
  const again = f.properties.L === 'x'
    ? 'Bấm lại vào không gian cây xanh · giữ Shift để chọn thêm'
    : 'Bấm lại vào vùng · giữ Shift để chọn thêm vùng';
  addPopupCollapseToggle(popup, 'viền vùng', again);
  bindLandCardTabs(popup.getElement());
  bindQhcDossier(popup);
  popup.on('remove', () => { if (qhcLotPop?.popup === popup) qhcLotPop = null; });
}

// ---------- Click cấp bản đồ ----------
const bboxes = new WeakMap();

function geomBox(g) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  const scan = (c) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      if (c[0] < b[0]) b[0] = c[0];
      if (c[1] < b[1]) b[1] = c[1];
      if (c[0] > b[2]) b[2] = c[0];
      if (c[1] > b[3]) b[3] = c[1];
      return;
    }
    for (let i = 0; i < c.length; i++) scan(c[i]);
  };
  if (g?.type === 'GeometryCollection') (g.geometries || []).forEach(part => {
    const p = geomBox(part);
    if (!p) return;
    if (p[0] < b[0]) b[0] = p[0];
    if (p[1] < b[1]) b[1] = p[1];
    if (p[2] > b[2]) b[2] = p[2];
    if (p[3] > b[3]) b[3] = p[3];
  });
  else scan(g?.coordinates);
  return b[0] === Infinity ? null : b;
}

function rawBox(m) {
  const b = m.getBounds();
  return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
}

function paddedBox(box) {
  const dx = (box[2] - box[0]) * 0.6;
  const dy = (box[3] - box[1]) * 0.6;
  return [box[0] - dx, box[1] - dy, box[2] + dx, box[3] + dy];
}

const boxHolds = (outer, inner) => !!outer && inner[0] >= outer[0] && inner[2] <= outer[2] && inner[1] >= outer[1] && inner[3] <= outer[3];

function featureHits(f, box) {
  if (!f?.geometry || !box) return false;
  let b = bboxes.get(f);
  if (!b) {
    b = geomBox(f.geometry);
    if (b) bboxes.set(f, b);
  }
  return !!b && b[0] <= box[2] && b[2] >= box[0] && b[1] <= box[3] && b[3] >= box[1];
}

/** Lô hoặc vùng QHC chứa điểm. scale: '25' sơ đồ 1/25.000, '10' sử dụng đất 1/10.000. */
export async function qhcFeatureAt(scale, latlng) {
  if (!latlng) return null;
  const pack = await load(scale === '25' ? 'vision' : 'land');
  const features = scale === '25'
    ? visionParcelFeatures(pack.features || [])
    : (pack.features || []);
  return featureAt(features, latlng.lng, latlng.lat);
}

/** Cùng popup bấm trái trên lớp QHC. hideProject: bỏ khối đồ án QHPK trong thẻ 1/10.000. */
export function showQhcFeature(scale, feature, latlng, map, opts) {
  if (!feature || !latlng || !map) return;
  use(map);
  if (scale === '25') openVisionPopup(feature, latlng);
  else openLotPopup(feature, latlng, opts);
}

/** Đối tượng vẽ sau (nằm trên) chứa điểm [lng, lat] */
function featureAt(features, lng, lat) {
  for (let i = features.length - 1; i >= 0; i--) {
    const f = features[i];
    if (!f || !f.geometry) continue;
    let b = bboxes.get(f);
    if (!b) { b = turf.bbox(f); bboxes.set(f, b); }
    if (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3]) continue;
    try { if (turf.booleanPointInPolygon([lng, lat], f)) return f; } catch (err) { /* hình học lỗi */ }
  }
  return null;
}

/** Click nền bản đồ m (không bật công cụ): mở popup tuyến giao thông, lô 1/10.000 hoặc vùng 1/25.000 tại điểm bấm. → true khi đã mở */
export function qhcClick(e, m) {
  if (isMapDragClick() || !m || !e?.latlng) return false;
  // Layer đã xử lý cùng DOM click (markQhcLotHandled) — không dò lại (tránh toggle/reset chọn nhiều).
  if (performance.now() - qhcLotHandledAt < 120) return true;
  use(m);
  // Giao thông là lớp riêng, có thể nằm ở bản đồ không đang xem QHC (so sánh 2 cấp không có bên đúng tỷ lệ)
  const qhcMap = isLevelPair() ? ['qhc10', 'qhc25'].includes(sideOf(m)) : m === target();
  const { lat, lng } = e.latlng;
  if (qhcMap && layers.core && m.hasLayer(layers.core) && featureAt(tvFeatures(), lng, lat)) {
    setCoreOpen(true);
    document.dispatchEvent(new CustomEvent(QHC_CORE_EVENT));
    return true;
  }
  for (const scale of ['10', '25']) {
    const f = roadAt(m, layers[`road${scale}`], e.latlng);
    if (f) { openRoadPopup(f, scale, e.latlng); return true; }
  }
  if (!qhcMap) return false;
  if (layers.land && m.hasLayer(layers.land)) {
    const f = featureAt(layers.land.getLayers().map(l => l.feature), lng, lat);
    if (f) {
      const latlng = e.latlng;
      deferQhcLot(e, () => clickQhcLot(f, latlng, m, e));
      return true;
    }
  }
  if (layers.vision && m.hasLayer(layers.vision)) {
    const green = featureAt(layers.vision.greens || [], lng, lat);
    if (green) {
      const latlng = e.latlng;
      deferQhcLot(e, () => clickQhcVision(green, latlng, m, e));
      return true;
    }
    const f = featureAt(layers.vision.fills, lng, lat);
    if (f) {
      const latlng = e.latlng;
      deferQhcLot(e, () => clickQhcVision(f, latlng, m, e));
      return true;
    }
  }
  return false;
}

// ---------- Thửa địa chính (cadastreLayer): đối chiếu QHC dù lớp / giai đoạn đang tắt ----------
async function parcelVisionHtml(geometry, recorded, place) {
  const w = planPlace(place);
  const v = await load('vision');
  const cats = v.cats;
  const res = await analyzeParcelZones(geometry, visionParcelFeatures(v.features), (f) => classifyVisionParcel(f, cats));
  return {
    html: parcelZonesHtml(res, recorded, {
      title: 'Thông tin quy hoạch:', unit: 'vùng', cover: 'Thuộc vùng chức năng', none: 'Ngoài các vùng chức năng',
      empty: `${w.it} nằm ngoài các vùng của sơ đồ tổ chức không gian 1/25.000.`, partsHead: 'Vùng chức năng và định hướng',
      place,
      compact: place !== 'measure',
      areaQhc: true
    }),
    shapes: res.shapes
  };
}

function hitsGeom(geometry, other) {
  try { return turf.booleanIntersects(turf.feature(geometry), turf.feature(other)); } catch { return false; }
}

function qhcCoverNames(geometry) {
  let box = null;
  try { box = turf.bbox(turf.feature(geometry)); } catch { box = null; }
  const names = [];
  (state.projectCatalog || []).forEach(p => {
    if (!p || !p.tenQH || !p.boundary || planLevelOf(p.tenQH) !== 'QHC') return;
    const b = p.bbox;
    if (box && b && (b[2] < box[0] || b[0] > box[2] || b[3] < box[1] || b[1] > box[3])) return;
    if (hitsGeom(geometry, p.boundary)) names.push(p.tenQH);
  });
  if (tvFeatures().some(f => hitsGeom(geometry, f))) names.push(QHC2045.short);
  return names;
}

async function parcelLandHtml(geometry, recorded, place) {
  const w = planPlace(place);
  const [land] = await Promise.all([load('land'), load('frame')]);
  const extras = land.features.filter(f => f.properties.c !== SEA_CODE).map(f => {
    const p = f.properties;
    const zone = land.zones[p.z];
    const l = landOf(zone, p.c);
    const s = l.key ? TT16_STYLES[l.key] : null;
    return {
      geometry: f.geometry,
      label: l.label,
      color: s ? s.color : l.tone,
      key: s ? l.key : '',
      name: l.label,
      sub: [ZONE_NAMES[zone] || zone, STAGE_NAMES[p.t], `lô ${fmtNum(p.a)} ha`, QHC2045.short].filter(Boolean).join(' · '),
      desc: p.n != null ? land.notes[p.n] || '' : '',
      file: QHC2045.short
    };
  });
  const res = await analyzeParcelPlan(geometry, { level: 'QHC', includeHidden: true, extras });
  const [lng, lat] = turf.pointOnFeature(turf.feature(geometry)).geometry.coordinates;
  const tv = tvAt(lng, lat);
  const covers = res.rows.length ? [] : qhcCoverNames(geometry);
  const empty = covers.length
    ? `${w.it} nằm trong ${covers.join('; ')} nhưng chưa có lô sử dụng đất phủ lên phần này.`
    : `${w.it} không nằm trong đồ án QHC 1/10.000 nào.`;
  return {
    html: parcelPlanHtml(res, recorded, {
      title: 'Thông tin quy hoạch:',
      noneLabel: 'Chưa có lô QHC',
      empty,
      extra: tv ? [['Tiểu vùng', `${tv.tv} · ${tv.ten}`]] : [],
      place,
      compact: place !== 'measure',
      areaQhc: true
    }),
    shapes: res.shapes
  };
}

/** Đối chiếu hình (thửa hoặc vùng đo) với QHC cấp level ('qhc10' | 'qhc25'). recorded: diện tích hồ sơ (m²), 0 nếu là vùng đo */
export function parcelQhcHtml(geometry, level, recorded, place) {
  return level === 'qhc25' ? parcelVisionHtml(geometry, recorded, place) : parcelLandHtml(geometry, recorded, place);
}

let visionGen = 0;
async function setVision(on) {
  const gen = ++visionGen;
  const maps = qhcHosts('qhc25', on);
  const both = [map, planMap].filter(Boolean);
  if (!maps.length) {
    both.forEach(m => clearQhc(m, ['vision']));
    setHint('qhc25Hint', 'toàn đô thị');
    return;
  }
  setHint('qhc25Hint', 'đang tải…');
  try {
    await load('vision');
  } catch (err) {
    console.warn('QHC 2045 – không tải được lớp 1/25.000:', err);
    setHint('qhc25Hint', 'lỗi tải');
    return;
  }
  if (gen !== visionGen) return;
  await whenMapsIdle(both);
  if (gen !== visionGen) return;
  const paint = () => {
    const now = qhcHosts('qhc25', !!$('chk_qhc25')?.checked);
    both.forEach(m => { if (!now.includes(m)) clearQhc(m, ['vision']); });
    now.forEach(m => { use(m); drawVision(); });
    setHint('qhc25Hint', active?.visionClipped ? 'khung nhìn' : 'toàn đô thị');
  };
  try { paint(); }
  catch (err) {
    console.warn('QHC 2045 – không vẽ được lớp 1/25.000:', err);
    await whenMapsIdle(both);
    if (gen !== visionGen) return;
    try { paint(); }
    catch (err2) {
      console.warn('QHC 2045 – không vẽ được lớp 1/25.000:', err2);
      setHint('qhc25Hint', 'lỗi tải');
    }
  }
}

function syncQhc() {
  setLand(!!$('chk_qhc10')?.checked);
  setVision(!!$('chk_qhc25')?.checked);
  setExt(extVisible());
  setRoads('10');
  setRoads('25');
  syncStages();
}

// ---------- Bật lớp: chuyển sang bản đồ quy hoạch nếu đang xem hiện trạng ----------
function ensurePlanView() {
  if (planMap && !isSplitOn() && getViewMode() !== 'QH') setViewMode('QH');
}

// Đã bỏ hàng tab giai đoạn: luôn ẩn #qhcStages. Ranh QĐ756 điều khiển từ Chú giải.
function syncStages() {
  $('qhcStages')?.setAttribute('hidden', '');
  $('qhcStages') && ($('qhcStages').innerHTML = '');
}

function initStages() {
  syncStages();
  // Đồng bộ đủ S0+S1+S2 với lớp tile (không lọc).
  [0, 1, 2].forEach((t) => setQhcLandStage(t, true));
}

/** Bật/tắt ranh mở rộng QĐ 756 (Chú giải #chk_qhcExt). */
export function setQhcExtOn(on) {
  extOn = !!on;
  setExt(extVisible());
  const box = $('chk_qhcExt');
  if (box && box.checked !== extOn) box.checked = extOn;
}

export function isQhcExtOn() {
  return extOn;
}

// ---------- Đô thị trung tâm ----------
export function fitCenter() {
  const m = target();
  let b = null;
  (state.wardLabelsList || []).forEach(w => {
    if (!w.geometry || !centerSet.has(bareWard(w.name))) return;
    const wb = L.geoJSON(w.geometry).getBounds();
    b = b ? b.extend(wb) : wb;
  });
  if (!b || !b.isValid()) return;
  const shown = planMap && isCompareOn() && !isSplitOn() ? planMap : map;
  shown.flyToBounds(b, { padding: [30, 30], duration: 0.9 });
}

function onPopupClick(e, host) {
  const el = e.target.closest('[data-qhc-ward],[data-qhc-open]');
  if (!el) return;
  (host || target())?.closePopup();
  if (el.dataset.qhcWard) document.dispatchEvent(new CustomEvent(WARD_PICK_EVENT, { detail: el.dataset.qhcWard }));
  else document.dispatchEvent(new CustomEvent(OPEN_PROJECT_EVENT, { detail: el.dataset.qhcOpen }));
}

// Ô đầu dòng bật / tắt cả hai lớp bên trong. Một lớp bật, một lớp tắt thì ô ở trạng thái lưng chừng.
function syncQhcHead(scale) {
  const head = document.querySelector(`[data-qhc-head="${scale}"]`);
  const kids = [...document.querySelectorAll(`[data-qhc-child="${scale}"]`)];
  if (!head || !kids.length) return;
  const on = kids.filter(k => k.checked).length;
  head.checked = on === kids.length;
  head.indeterminate = on > 0 && on < kids.length;
  head.closest('.project-row')?.classList.toggle('is-off', on === 0);
  kids.forEach(k => k.closest('.project-layer')?.classList.toggle('is-off', !k.checked));
}

let qhcExpandBound = false;
/**
 * MapLibre không gọi initQhc2045Layer (cần bản đồ Leaflet) nên nút mũi tên của dòng tĩnh
 * «QHC đô thị TTHuế 2045» (1/10.000 và 1/25.000) không mở danh sách lớp. Gắn riêng nút xổ này.
 */
export function bindQhcExpandButtons() {
  if (qhcExpandBound) return;
  qhcExpandBound = true;
  document.querySelectorAll('[data-qhc-expand]').forEach(btn => {
    btn.addEventListener('click', () => {
      const box = document.getElementById(btn.getAttribute('aria-controls'));
      if (!box) return;
      const open = box.hidden;
      box.hidden = !open;
      btn.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
      btn.title = open ? 'Ẩn các lớp dữ liệu' : 'Xem các lớp dữ liệu';
    });
  });
}

let qhcTickBound = false;
/**
 * MapLibre không gọi initQhc2045Layer nên dòng tĩnh «QHC đô thị TTHuế 2045» thiếu:
 * ô tick cha bật/tắt lớp con, ô cha phản ánh lớp con, bấm tên mở chọn đồ án + tóm tắt (parity Leaflet).
 */
export function bindQhcTickAndName() {
  if (qhcTickBound) return;
  qhcTickBound = true;
  let applying = false;
  document.querySelectorAll('[data-qhc-head]').forEach(head => {
    const scale = head.dataset.qhcHead;
    head.addEventListener('change', () => {
      if (applying) return;
      const on = head.checked;
      applying = true;
      document.querySelectorAll('[data-qhc-child="' + scale + '"]').forEach(k => {
        if (k.checked === on) return;
        k.checked = on;
        k.dispatchEvent(new Event('change', { bubbles: true }));
      });
      applying = false;
      syncQhcHead(scale);
    });
  });
  document.querySelectorAll('[data-qhc-child]').forEach(k => {
    k.addEventListener('change', () => { if (!applying) syncQhcHead(k.dataset.qhcChild); });
  });
  const onStaticName = (scale) => (e) => {
    if (e.target.closest('input, button, a, .project-tools, .project-layers, .qhc-stages')) return;
    if (!e.target.closest('.project-name')) return;
    e.preventDefault();
    selectStaticQhc(scale, { fly: false, brief: true });
  };
  document.getElementById('qhc25Row')?.addEventListener('click', onStaticName('25'));
  document.getElementById('qhc10Row')?.addEventListener('click', onStaticName('10'));
  document.querySelector('[data-qhc-info="10"]')?.addEventListener('click', async () => {
    const land = document.getElementById('chk_qhc10');
    if (land && !land.checked) {
      land.checked = true;
      land.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const { openProjectBriefDetail } = await import('./projectBrief.js');
    await openProjectBriefDetail(QHC2045.short);
    document.dispatchEvent(new Event(QHC_CENTER_INFO_EVENT));
  });
  document.addEventListener(PROJECT_UNFOCUS_EVENT, () => paintStaticPicked(false));
  ['25', '10'].forEach(syncQhcHead);
}

function initQhcRows() {
  let applying = false;
  qhcTickBound = true; // Leaflet: initQhcRows + initQhc2045Layer đã gắn tick cha và bấm tên
  qhcExpandBound = true; // Leaflet: initQhcRows gắn nút xổ, MapLibre không gắn lại
  document.querySelectorAll('[data-qhc-head]').forEach(head => {
    const scale = head.dataset.qhcHead;
    head.addEventListener('change', () => {
      if (applying) return;
      const on = head.checked;
      applying = true;
      document.querySelectorAll(`[data-qhc-child="${scale}"]`).forEach(k => {
        if (k.checked === on) return;
        k.checked = on;
        k.dispatchEvent(new Event('change', { bubbles: true }));
      });
      applying = false;
      syncQhcHead(scale);
    });
  });
  document.querySelectorAll('[data-qhc-child]').forEach(k => {
    k.addEventListener('change', () => { if (!applying) syncQhcHead(k.dataset.qhcChild); });
  });
  document.querySelectorAll('[data-qhc-expand]').forEach(btn => {
    btn.addEventListener('click', () => {
      const box = document.getElementById(btn.getAttribute('aria-controls'));
      if (!box) return;
      const open = box.hidden;
      box.hidden = !open;
      btn.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
      btn.title = open ? 'Ẩn các lớp dữ liệu' : 'Xem các lớp dữ liệu';
    });
  });
  document.querySelector('[data-qhc-info="10"]')?.addEventListener('click', async () => {
    const land = $('chk_qhc10');
    if (land && !land.checked) {
      land.checked = true;
      land.dispatchEvent(new Event('change', { bubbles: true }));
    }
    ensurePlanView();
    fitCenter();
    // Brief chi tiết (?) + bảng cơ cấu đất trung tâm ở panel dưới.
    const { openProjectBriefDetail } = await import('./projectBrief.js');
    await openProjectBriefDetail(QHC2045.short);
    document.dispatchEvent(new Event(QHC_CENTER_INFO_EVENT));
  });
  ['25', '10'].forEach(syncQhcHead);
}

function initUi() {
  initQhcRows();
  // Nút trong popup (lô 1/10.000, vùng 1/25.000) trên cả 2 bản đồ
  [map, planMap].filter(Boolean).forEach(m => m.on('popupopen', (e) => {
    const el = e.popup.getElement();
    if (el && !el.dataset.qhcBound) { el.dataset.qhcBound = '1'; el.addEventListener('click', (ev) => onPopupClick(ev, m)); }
  }));
  initStages();
}

/** Bấm lô tile trung tâm: tải GeoJSON gốc rồi mở đúng thẻ lô. */
export async function openQhcCenterLot(id, m, ev) {
  const index = Number(String(id || '').replace(/^TT-/, ''));
  if (!Number.isInteger(index) || index < 0 || !m) return;
  const fc = await load('land');
  const f = fc && fc.features && fc.features[index];
  if (!f) return;
  clickQhcLot(f, ev && ev.latlng, m, ev);
}

async function openCenterBrief() {
  const { openProjectBriefDetail } = await import('./projectBrief.js');
  await openProjectBriefDetail(QHC2045.short);
  document.dispatchEvent(new Event(QHC_CENTER_INFO_EVENT));
}

function flyCenter() {
  const s = QHC_TILE_SCHEMES.find(row => row.center);
  const b = s && s.bbox;
  const host = planMap?.getContainer()?.offsetParent ? planMap : map;
  if (!b || b.length < 4 || !host) return;
  host.fitBounds([[b[1], b[0]], [b[3], b[2]]], { padding: [28, 28], maxZoom: 13 });
}

function cityOutlineGeom() {
  const lines = getWardDraw()?.outer || [];
  let best = null;
  lines.forEach(line => {
    if (Array.isArray(line) && line.length >= 4 && (!best || line.length > best.length)) best = line;
  });
  if (!best) return null;
  const ring = best.map(p => [p[0], p[1]]);
  const a = ring[0];
  const b = ring[ring.length - 1];
  if (a && b && (a[0] !== b[0] || a[1] !== b[1])) ring.push([a[0], a[1]]);
  return { type: 'Polygon', coordinates: [ring] };
}

function paintStaticPicked(on) {
  const level = getLevel();
  document.getElementById('qhc25Row')?.classList.toggle('is-picked', !!(on && level === 'qhc25'));
  document.getElementById('qhc10Row')?.classList.toggle('is-picked', !!(on && level === 'qhc10'));
}

/** Chọn đồ án tĩnh QHC đô thị: viền sáng + thẻ, không đổi ô lớp đang bật. */
export async function selectStaticQhc(scale, { fly = false, brief = true } = {}) {
  if (scale === '10' && fly) flyCenter();
  let geom = null;
  if (scale === '10') {
    try { await load('frame'); } catch { /* ranh trung tâm chưa tải */ }
    const shape = unionTv();
    geom = shape?.geometry || null;
  } else geom = cityOutlineGeom();
  focusBoundary(QHC2045.short, geom, { brief });
  paintStaticPicked(true);
}

export function initQhc2045Layer() {
  const onStaticName = (scale) => (e) => {
    if (e.target.closest('input, button, a, .project-tools, .project-layers, .qhc-stages')) return;
    if (!e.target.closest('.project-name')) return;
    e.preventDefault();
    selectStaticQhc(scale, { fly: scale === '10', brief: true });
  };
  document.getElementById('qhc25Row')?.addEventListener('click', onStaticName('25'));
  document.getElementById('qhc10Row')?.addEventListener('click', onStaticName('10'));
  document.querySelector('[data-qhc-info="25"]')?.addEventListener('click', () => {
    selectStaticQhc('25', { brief: false });
  });
  document.querySelector('[data-qhc-info="10"]')?.addEventListener('click', () => {
    selectStaticQhc('10', { brief: false });
  });
  document.addEventListener(PROJECT_UNFOCUS_EVENT, () => paintStaticPicked(false));
  document.addEventListener(PROJECT_INFO_EVENT, (e) => paintStaticPicked(isQhcStaticName(e.detail)));
  bindExtraBoundary((m, latlng) => {
    if (!qhcTilesOn() || getLevel() !== 'qhc10') return null;
    if (!document.getElementById('chk_qhc10')?.checked) return null;
    const shape = unionTv();
    const geom = shape && (shape.geometry || shape);
    if (!planningLineNear(m, latlng, geom)) return null;
    return { label: QHC2045.short, open: () => { openCenterBrief(); } };
  });
  document.addEventListener(PROJECT_UNFOCUS_EVENT, () => syncCoreMask());
  const m = target();
  if (!m) return;
  use(m);
  initUi();
  $('chk_qhc10')?.addEventListener('change', (e) => {
    if (isLevelPair()) { syncQhc(); return; }
    if (e.target.checked) ensurePlanView();
    setLand(e.target.checked);
    setExt(extVisible());
    syncStages();
  });
  $('chk_qhc25')?.addEventListener('change', (e) => {
    if (isLevelPair()) { syncQhc(); return; }
    if (e.target.checked) ensurePlanView();
    setVision(e.target.checked);
  });
  // GT10: ô lá chk_gt10 vẽ canvas. GT25: group head không vẽ — lớp con roads/rails gọi refreshGt25Roads.
  $('chk_gt10')?.addEventListener('change', (e) => {
    noteTrafficLayer('chk_gt10', !!e.target.checked);
    if (e.target.checked) ensurePlanView();
    setRoads('10');
    syncStages();
  });
  noteTrafficLayer('chk_gt10', !!$('chk_gt10')?.checked);
  document.querySelectorAll('[data-qhc-rail="10"]').forEach(el => {
    el.addEventListener('change', () => setRoads('10'));
  });
  document.addEventListener(ROAD_FOCUS_EVENT, (e) => { if (e.detail) focusRoads(String(e.detail.scale), e.detail.key); });
  const onZoom = (host) => {
    use(host);
    const d = tt16Detailed(host.getZoom());
    if (d !== detailed) { detailed = d; restyleLand(); }
    if (active.layers.frame && host.hasLayer(active.layers.frame)) zoomFrame();
    // Lần vẽ trước bị zoom cắt ngang: ô vẫn bật nhưng không còn lớp trên bản đồ
    if (!host._animatingZoom && data.land && qhcOn(host, 'qhc10', 'chk_qhc10')) {
      const bare = collapsed() ? !layers.frame && !layers.core : !layers.land;
      if (bare) setLand(true);
    }
    if (!host._animatingZoom && data.vision && qhcOn(host, 'qhc25', 'chk_qhc25') && !layers.vision) setVision(true);
    // Tem CT/QL/ĐT theo zoom — chỉ đổi shield, không rebuild mạng đường mỗi nấc bánh xe.
    if (!host._animatingZoom) {
      ['10', '25'].forEach(scale => {
        if (layers[`road${scale}`] && roadsWanted(scale)) paintRoadShields(scale);
      });
    }
  };
  [map, planMap].filter(Boolean).forEach(host => {
    host.on('zoomend', () => onZoom(host));
    host.on('moveend', () => {
      use(host);
      if (data.vision && qhcOn(host, 'qhc25', 'chk_qhc25') && layers.vision) {
        drawVision();
        setHint('qhc25Hint', active?.visionClipped ? 'khung nhìn' : 'toàn đô thị');
      }
      if (data.land && layers.land && host.hasLayer(layers.land) && qhcOn(host, 'qhc10', 'chk_qhc10')) drawLand();
    });
  });
  window.addEventListener(LOT_OPACITY_EVENT, restyleLand);
  window.addEventListener(TRAFFIC_WASH_EVENT, restyleLand);
  window.addEventListener(BASEMAP_EVENT, restyleLand);
  window.addEventListener(PRINT_TT16_DETAIL_EVENT, () => {
    const host = active?.map || map;
    const d = tt16Detailed(host?.getZoom?.() ?? 0);
    if (d !== detailed) { detailed = d; restyleLand(); }
    else if (d) restyleLand();
  });
  document.addEventListener(LEVEL_EVENT, () => { if (!isLevelPair() && !placeLots) applyCore(); });
  onSplitPair(() => syncQhc());
  bindCoreHover(map);
  bindCoreHover(planMap);
  syncStages();
  // initMapLevel bật chk_qhc25 trước listener change của lớp này. Không vẽ theo ô đang bật
  // thì mở lạnh báo QHC 1/25.000 đang chọn nhưng sơ đồ không có trên bản đồ.
  syncQhc();
}
