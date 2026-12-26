import {
  state, infraLabels, WARD_BOUNDARY_OUTLINE_STYLE, WARD_BOUNDARY_LINE_STYLE, PLAN_CHANGE_INFO,
  BUFFER_COLORS, BUFFER_KEYS, ICON_GROUP_KEYS, getBufferStyle, getPlanScenarioList, effectiveRadius, bumpDataVersion, layerType,
  isNetworkType, ntKindOf, NT_KIND_LABELS, parkTierOf
} from './state.js';
import { prepareWardDraw, getWardDraw, wardDrawGeometry } from './wardSeam.js';
import { peekInfraRisk, riskSummaryHtml } from './riskLayer.js';
import { updateInfraPieChart, reloadWardStats, signOutAdmin } from './uiComponents.js';
import { geeApi, markDataWritten } from './api.js';
import { POP_METHOD_EVENT, popQuery } from './popMethod.js';
import { escapeHtml, isApproved, fmtNum, formatPlanArea, distanceMeters, wardLabelFontSize, showToast, showLotCiteCopiedTip, wardLabelPoint, ico, startTaskProgress, announceTool, TOOL_START_EVENT, DRAW_SELECT_EVENT } from './utils.js';
import { createSketchEditSession } from './sketchEdit.js';
import { createVertexHandles, vertexMenuButton } from './vertexHandles.js';
import { showCsdProof, clearCsdProof } from './csdProof.js';
import { computeServiceArea, computeAccessRoutes } from './serviceArea.js';
import { startFlowAnimation } from './flowAnimation.js';
import { clipPathAtParcel, accessLabelAnchor } from './accessRouteGeom.js';
import { tt16ParcelStyle, infraStyleKey, landParcelStyle, landColor, landPatternKey, tt16SwatchCss, TT16_PATTERN_ZOOM, TT16_STYLES, LOT_OPACITY_EVENT, TRAFFIC_WASH_EVENT, PRINT_TT16_DETAIL_EVENT, tt16Detailed, splitHatchStyle } from './tt16Symbols.js';
import { initLegendPanel } from './legendPanel.js';
import { addIslandFlags } from './islandFlags.js';
import { attachBasemap, BASEMAP_EVENT, MAP_MAX_ZOOM, geeTileOpts } from './basemap.js';
import { trackJob, watchTiles } from './loadProgress.js';
import { geeTileLayer } from './geeTiles.js';
import {
  getCoveredRightWidth, highlightPlanWard, highlightPlanWards, wardFocusLayer, planMap, planLayers, syncPlanLayer,
  setPlanHeatUrl, setPlanHeatOpacity, isCompareOn, isSplitOn, onCompareChange, onViewChange, onPlanBoundariesPainted,
  getViewMode, setViewMode, passToolClick, shownMaps, alignPlanView
} from './planMap.js';
import { bindMap as bindProjectFiles, onChangeLots, loadCatalog, composeNow, scheduleLots, focusProject, projectLotsDrawn, schemeInteriorOn, infraLotOf, byProjectAreaDesc, lotShown, PROJECT_TO_LOTS_EVENT, LOT_CLICK_EVENT } from './projectFiles.js';
import { QHPK_TILE_SCHEMES, QHC_TILE_SCHEMES, QHCT_TILE_SCHEMES, QHPK_TILE_MIN_Z, qhpkTilesOn, isQhpkTileFile, isQhcTileFile, isQhctTileFile, noteQhpkTileMap, markQhpkScheme } from './qhpkTiles.js';
import { addLotEditButton } from './lotEdit.js';
import { lotMissingStampAttrs } from './landStamp.js';
import { planLevelOf } from './generalPlan.js';
import { touchPrimary } from './touchGroups.js';
import { isLevelPair, sideOf, onSplitPair } from './splitPair.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';
import { bindNotchZoom } from './wheelZoom.js';
import { bindMapGesture, isMapDragClick } from './mapGesture.js';
import { lotBuildupSlotHtml } from './lotScreen.js';
import {
  expandPlanWords, projectFullName, placeField, lotHeading, lotSymbol, lotEyebrowLabel, landUseWithSymbol, shortLandUse, limitsHtml, projectValueHtml,
  metricGridHtml, landUseBannerHtml, landCardTabsHtml, regulationsPaneHtml, bindLandCardTabs,
  summarizeLotAreas, multiLandCardHtml, planningLotTipHtml, isQhcLot, lotTypeLabel, lotBannerLandUse,
  pointToken, landToken, parseLotToken
} from './lotPopup.js';
import { bindGeomHoverTip, bindOuterEdgeClip } from './hoverTip.js';
import {
  buildLotCiteText, projectCiteDisplayName, lotCiteLevelOk,
  resolveLotCiteMeta
} from './lotCiteCore.js';
import { LOT_SCHEME_ALIAS } from './lotSchemeAliasMap.js';
import { schemeRecords } from './facetStore.js';
import { closeInfraPointPopup, openInfraPointPopup, wrapInfraPopup } from './maplibre/infraPointPopup.js';
import { geodesicAreaM2, geodesicLength } from './workers/lib/measure.js';


/** Engine MapLibre đang hoạt động (data-engine hoặc global flag). */
function maplibreInfraDockPopup() {
  return typeof document !== 'undefined'
    && (document.documentElement.dataset.engine === 'maplibre' || window.__qhMapEngine === 'maplibre');
}

/**
 * Dùng ML anchored popup khi engine=maplibre và targetMap KHÔNG phải Leaflet map.
 * Leaflet map có hasLayer(); MapLibre GL map không có → phân biệt bằng hasLayer.
 */
function useMaplibreAnchoredInfraPopup(targetMap) {
  return maplibreInfraDockPopup() && (!targetMap || typeof targetMap.hasLayer !== 'function');
}

export let map = null;
export let measureLayerGroup = null;
let planMeasureGroup = null;
let measureEditGroup = null;
let planMeasureEditGroup = null;

export const layers = {
  pop: L.layerGroup(),
  boundary: L.layerGroup(),
  highlightWard: L.layerGroup(),
  heatmap: L.layerGroup(),
  singleIso: L.layerGroup(),
  c1: L.layerGroup(), b1: L.layerGroup(),
  c2: L.layerGroup(), b2: L.layerGroup(),
  c3: L.layerGroup(), b3: L.layerGroup(),
  c4: L.layerGroup(), b4: L.layerGroup(),
  c5: L.layerGroup(), b5: L.layerGroup(),
  c10: L.layerGroup(), b10: L.layerGroup(),
  c6: L.layerGroup(), b6: L.layerGroup(),
  c7: L.layerGroup(), b7: L.layerGroup(),
  c8: L.layerGroup(), b8: L.layerGroup(),
  c9: L.layerGroup(), b9: L.layerGroup(),
  c11: L.layerGroup(), b11: L.layerGroup(),
  c12: L.layerGroup(), b12: L.layerGroup(),
  c13: L.layerGroup(), b13: L.layerGroup(),
  c14: L.layerGroup(), b14: L.layerGroup()
};

const CITY_NAME = "Thành phố Huế";
const CITY_CENTER = [16.4637, 107.5905];
// Mức phóng tạm trước khi đo khung. Mức thật tính theo kích thước màn hình (centerOnCity).
const CITY_ZOOM = 10;
// Bao ranh 40 phường xã (ward-boundary.json). Không thu về nội đô.
const CITY_BOUNDS = [[15.995, 107.034], [16.743, 108.195]];
// Nới mỗi phía ~100 km để zoom out / kéo xem liên vùng; không mở cả nước.
const REGION_PAD_KM = 100;
function padLatLngBounds(swNe, km) {
  const [[s, w], [n, e]] = swNe;
  const midLat = (s + n) / 2;
  const latPad = km / 111.32;
  const lngPad = km / (111.32 * Math.cos((midLat * Math.PI) / 180));
  return [[s - latPad, w - lngPad], [n + latPad, e + lngPad]];
}
// Khung kéo = HUE_BOUNDS + REGION_PAD_KM (khớp config/constants.js HUE_BOUNDS).
const MAP_BOUNDS = padLatLngBounds([[15.9, 106.9], [16.9, 108.3]], REGION_PAD_KM);
// Sàn khởi tạo; centerOnCity nâng minZoom theo khung liên vùng (MAP_BOUNDS).
const MAP_MIN_ZOOM = 7;
// Khoảng trống hai bên ranh: thành phố chiếm khoảng 84% cạnh hạn chế của khung nhìn.
// Mức phóng nguyên bỏ qua khoảng giữa 10 và 11, khung không vừa vành thành phố.
const CITY_FRAME_SLACK = 0.16;
const CITY_FRAME_MIN_PAD = 28;
/** Khớp axesUi: tỷ lệ lon/lat CITY_BOUNDS + fill ~83% vùng giữa hai rail. */
const CITY_BOUNDS_ASPECT = (108.195 - 107.034) / (16.743 - 15.995);
const CITY_FRAME_FILL = 0.83;
const COLLAPSED_LEFT_MAX = 120;
const WARD_GEOM_VERSION = 3;
const INFRA_CODES = ["1-CV", "2-BDX", "3-MN", "4-TH", "5-THCS", "7-YT", "8-VH", "9-TM"];
// 10 nhóm đã có bán kính phục vụ trên panel Hạ tầng xã hội (thêm THPT và PCCC so với 8 nhóm độ phủ).
export const ACCESS_CODES = ["1-CV", "2-BDX", "3-MN", "4-TH", "5-THCS", "6-THPT", "7-YT", "8-VH", "9-TM", "10-PCCC"];
// Số điểm trong khung nhìn ≤ ngưỡng thì vẽ icon PNG (DOM); vượt ngưỡng vẽ chấm tròn trên canvas cho nhẹ
const ICON_MAX_VISIBLE = 1500;
// Đánh dấu công trình quy hoạch khác hiện trạng, khớp --plan-mark (style.css)
const PLAN_MARK_COLOR = '#38bdf8';
const ICON_FILES = {
  "1-CV": { approved: "Park.png", pending: "Park2.png" },
  "2-BDX": { approved: "Parking.png", pending: "Parking2.png" },
  "3-MN": { approved: "Mamnon.png", pending: "Mamnon2.png" },
  "4-TH": { approved: "Tieuhoc.png", pending: "Tieuhoc2.png" },
  "5-THCS": { approved: "THCS.png", pending: "THCS2.png" },
  "6-THPT": { approved: "THPT.png", pending: "THPT2.png" },
  "7-YT": { approved: "Yte.png", pending: "Yte2.png" },
  "8-VH": { approved: "Vanhoa.png", pending: "Vanhoa2.png" },
  "9-TM": { approved: "Cho.png", pending: "Cho2.png" },
  "12-CSD": { approved: "Unused.png", pending: "Unused2.png" },
  "13-BUS": { approved: "Bus.svg", pending: "Bus2.svg" },
  "10-PCCC": { approved: "Pccc.svg", pending: "Pccc2.svg" },
  "11-NT": { approved: "Nghiatrang.svg", pending: "Nghiatrang2.svg" },
  "14-NOXH": { approved: "Noxh.svg", pending: "Noxh2.svg" }
};
const BUFFER_TYPE_BY_KEY = Object.fromEntries(Object.entries(BUFFER_KEYS).map(([type, key]) => [key, type]));
const ICON_LAYER_KEYS = new Set(Object.values(ICON_GROUP_KEYS));
let tileHeatmapLayer = null;
let currentHeatUrl = '';
let heatStale = true;
let planHeatStale = true;
let heatmapFetchSeq = 0;
let planHeatSeq = 0;
let singleIsoSeq = 0;

// ============================ LỌC THEO PHƯỜNG ============================

function isPointInWardGeometry(lat, lng, geometry) {
  if (!geometry || lat == null || lng == null) return false;
  if (geometry.type === 'GeometryCollection') {
    return (geometry.geometries || []).some(g => isPointInWardGeometry(lat, lng, g));
  }
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return false;
  try {
    return turf.booleanPointInPolygon(turf.point([Number(lng), Number(lat)]), turf.feature(geometry));
  } catch (e) {
    return false;
  }
}

const wardBBoxes = new Map();
function isPointInWard(lat, lng, ward) {
  if (!wardBBoxes.has(ward.name)) {
    let bbox = null;
    try { bbox = turf.bbox(turf.feature(ward.geometry)); } catch (e) {}
    wardBBoxes.set(ward.name, bbox);
  }
  const b = wardBBoxes.get(ward.name);
  if (b && (lng < b[0] || lng > b[2] || lat < b[1] || lat > b[3])) return false;
  return isPointInWardGeometry(lat, lng, ward.geometry);
}

// Kết quả lọc được ghi nhớ theo (danh sách, phường, phiên bản dữ liệu) — không phải chạy lại turf cho hàng nghìn điểm mỗi lần vẽ
const wardFilterMemo = new WeakMap();

// Thẩm định đồ án: các lớp trong panel Lớp dữ liệu chỉ áp trong khung đồ án (như chọn riêng 1 phường),
// bản đồ độ phủ chuyển sang lớp HT / QH của đồ án.
// reviewScope: { key, bbox [w, s, e, n], project (đồ án đã lưu đang xem: bảng tự vẽ lô, lớp Quy hoạch bỏ lô của nó),
//   onHeat(on), onHeatOpacity(v) }
let reviewScope = null;

export function setReviewScope(scope) {
  if (!scope && !reviewScope) return;
  reviewScope = scope || null;
  if (!map) return;
  renderGroupedPoints();
  refreshHeatmapOnly();
  redrawLands();
}

function getWardFilteredList(sourceList) {
  if (reviewScope) {
    const memo = wardFilterMemo.get(sourceList);
    const tag = `review:${reviewScope.key}`;
    if (memo && memo.ward === tag && memo.version === state.dataVersion) return memo.result;
    const [w, s, e, n] = reviewScope.bbox;
    const result = sourceList.filter(p => {
      const lat = Number(p.lat), lng = Number(p.lng);
      return lat >= s && lat <= n && lng >= w && lng <= e;
    });
    wardFilterMemo.set(sourceList, { ward: tag, version: state.dataVersion, result });
    return result;
  }
  if (!state.selectedWard || state.selectedWard === CITY_NAME) return sourceList;
  const wardInfo = state.wardLabelsList.find(w => w.name === state.selectedWard);
  if (!wardInfo || !wardInfo.geometry) return sourceList;
  const memo = wardFilterMemo.get(sourceList);
  if (memo && memo.ward === wardInfo.name && memo.version === state.dataVersion) return memo.result;
  const result = sourceList.filter(p => isPointInWard(Number(p.lat), Number(p.lng), wardInfo));
  wardFilterMemo.set(sourceList, { ward: wardInfo.name, version: state.dataVersion, result });
  return result;
}

// Tìm điểm đặt nhãn trên ranh đã đơn giản hóa (ranh gốc ~140.000 đỉnh, tính trực tiếp mất ~1 s),
// rồi kiểm tra lại trên ranh gốc; không đạt thì dùng fallbackLabelPoint
const LABEL_SIMPLIFY_DEG = 0.0003;
function labelPointFor(geometry) {
  if (!geometry) return null;
  try {
    const simple = turf.simplify(turf.feature(geometry), { tolerance: LABEL_SIMPLIFY_DEG }).geometry;
    const pt = wardLabelPoint(simple);
    return pt && isPointInWardGeometry(pt.lat, pt.lng, geometry) ? pt : null;
  } catch (e) {
    return null;
  }
}

function fallbackLabelPoint(geometry) {
  try {
    const [lng, lat] = turf.pointOnFeature(turf.feature(geometry)).geometry.coordinates;
    return { lat, lng };
  } catch (e) {
    return { lat: CITY_CENTER[0], lng: CITY_CENTER[1] };
  }
}

function resolveWardNameFromCoords(lat, lng) {
  for (const w of state.wardLabelsList || []) {
    if (w.geometry && isPointInWard(lat, lng, w)) return w.name;
  }
  return null;
}

// ============================ KHỞI TẠO BẢN ĐỒ ============================

// Safari phóng cả trang khi vuốt hai ngón. Bản đồ phóng bằng sự kiện touch của Leaflet.
let pagePinchBlocked = false;
function blockPagePinch() {
  if (pagePinchBlocked) return;
  pagePinchBlocked = true;
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(type => {
    document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
  });
}

/** Leaflet: gọi từ app.js khi ?engine=leaflet hoặc MapLibre không boot được (bước 13; cờ ở mapEngineFlag.js). */
export function initMap() {
  const frame = L.latLngBounds(CITY_BOUNDS);
  map = L.map('map', {
    renderer: L.canvas(),
    minZoom: MAP_MIN_ZOOM,
    maxZoom: MAP_MAX_ZOOM,
    maxBounds: L.latLngBounds(MAP_BOUNDS),
    maxBoundsViscosity: 1.0,
    touchZoom: true,
    // Nửa cấp mỗi nấc chuột (×√2). zoomSnap 0 giữ mức lẻ sau Phóng theo khung.
    zoomSnap: 0,
    zoomDelta: 0.5,
    // Shift dành cho chọn nhiều lô; tắt boxZoom mặc định (Shift+kéo phóng khung).
    boxZoom: false
  }).setView(frame.getCenter(), CITY_ZOOM);
  if (new URLSearchParams(location.search).has('debug')) window.__qhMap = map;
  bindShiftKeyTrack(map);
  bindNotchZoom(map);
  bindMapGesture(map);
  blockPagePinch();

  attachBasemap(map);

  measureLayerGroup = L.layerGroup().addTo(map);
  measureEditGroup = L.layerGroup().addTo(map);
  addIslandFlags(map);

  layers.boundary.addTo(map);
  layers.highlightWard.addTo(map);
  layers.heatmap.addTo(map);
  layers.singleIso.addTo(map);

  // Bật công cụ khác: hủy hình đo đang vẽ, đóng bảng công trình (kèm vùng phục vụ) đang mở
  document.addEventListener(TOOL_START_EVENT, (e) => {
    if (e.detail !== 'measure' && state.activeMeasureType) clearMeasure();
    closePointPopup();
  });
  document.addEventListener('keydown', onMeasureKeyDown);
  document.addEventListener('keydown', onMeasureEditKey, true);
  document.addEventListener(DRAW_SELECT_EVENT, (e) => {
    if (e.detail === 'sketch') releaseMeasureSelection();
  });
  map.on('contextmenu', onMeasureContextMenu);
  map.on('dblclick', onMeasureDblClick);
  map.on('mousemove', onMeasureMouseMove);
  map.on('mouseout', onMeasureMouseOut);
  map.on('zoomend', () => { updateWardLabelFontSize(); redrawLandsOnPattern(); refreshMeasureSnap(); });
  map.on('moveend', () => {
    refreshLeftSoon();
    scheduleLots();
  });
  bindProjectFiles(() => map, PARCEL_MIN_ZOOM, () => parcelMinZoom(map, layers));
  onChangeLots(() => { redrawParcels(); redrawLands(); });
  updateWardLabelFontSize();
  onCompareChange(handleCompareChange);
  onPlanBoundariesPainted(() => syncWardBoundaryPaint());
  onViewChange(() => syncWardBoundaryPaint());
  onSplitPair(() => syncWardBoundaryPaint());
  document.addEventListener(LEVEL_EVENT, () => syncWardBoundaryPaint());
  initLegendPanel();
  window.addEventListener(LOT_OPACITY_EVENT, () => { redrawParcels(); redrawLands(); });
  window.addEventListener(TRAFFIC_WASH_EVENT, () => { redrawParcels(); redrawLands(); });
  window.addEventListener(BASEMAP_EVENT, () => { redrawParcels(); redrawLands(); });
  window.addEventListener(PRINT_TT16_DETAIL_EVENT, () => {
    try { leftRenderer.refreshPoints(); } catch (e) { /* chưa sẵn */ }
    try { planRenderer.refreshPoints(); } catch (e) { /* chưa mở QH */ }
    redrawLands();
  });
  // Đăng nhập / thoát Admin: bật/tắt chấm đỏ lô QHPK·QHCT thiếu thuộc tính tem.
  document.addEventListener('qh-admin-changed', () => { redrawLands(); });

  return map;
}

let planHooked = false;
function ensurePlanHooks() {
  if (planHooked || !planMap) return;
  planHooked = true;
  planMeasureGroup = L.layerGroup().addTo(planMap);
  planMeasureEditGroup = L.layerGroup().addTo(planMap);
  planMap.on('contextmenu', onMeasureContextMenu);
  planMap.on('dblclick', onMeasureDblClick);
  planMap.on('mousemove', onMeasureMouseMove);
  planMap.on('mouseout', onMeasureMouseOut);
  planMap.on('zoomend', refreshMeasureSnap);
  planMap.on('moveend', () => {
    refreshPlanSoon();
  });
}

// Khi so sánh, bản đồ còn lại được đồng bộ bằng setView mỗi khung hình (mỗi lần phát moveend): gom lại, vẽ 1 lần khi dừng
const debounce = (fn, ms) => { let t = null; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };
const refreshLeftSoon = debounce(() => { leftRenderer.refreshPoints(); leftRenderer.refreshBuffers(); }, 60);
const refreshPlanSoon = debounce(() => { planRenderer.refreshPoints(); planRenderer.refreshBuffers(); }, 60);

function handleCompareChange(on) {
  ensurePlanHooks();
  leftRenderer.refreshPoints();
  redrawLands();
  if (!on) {
    // Vùng phục vụ đang vẽ trên bản đồ quy hoạch (bị ẩn): dừng hiệu ứng chấm chạy
    if (planLayers.singleIso.getLayers().length) clearSingleIsochrone();
    return;
  }
  planRenderer.setList(getWardFilteredList(getPlanScenarioList()));
  if (heatStale) refreshHeatmapOnly();
  else if (planHeatStale) refreshPlanHeat();
}

export const WARD_BOUNDS_EVENT = 'qh:ward-bounds';

function addWardBoundaryLines(group) {
  const pack = getWardDraw();
  if (!pack || !pack.lines.length) return;
  const outline = L.polyline(pack.lines, WARD_BOUNDARY_OUTLINE_STYLE);
  const line = L.polyline(pack.lines, WARD_BOUNDARY_LINE_STYLE);
  outline.options.wardRole = 'outline';
  line.options.wardRole = 'line';
  group.addLayer(outline);
  group.addLayer(line);
}

export async function loadBoundaryLayer() {
  if (!map) return;

  let features = [];
  const endBound = trackJob('Ranh giới phường xã');
  try {
    // File tĩnh đã đơn giản hóa (~5 m). Sai phiên bản hoặc lỗi thì dùng GeoJSON đầy đủ từ API.
    const localUrl = new URL(`data/ward-boundary.json?v=${WARD_GEOM_VERSION}`, document.baseURI).href;
    let boundData = null;
    try {
      const localRes = await fetch(localUrl);
      if (localRes.ok) boundData = await localRes.json();
    } catch (e) { /* file tĩnh lỗi thì dùng API */ }
    const localOk = boundData && Array.isArray(boundData.features) && boundData.features.length
      && Number(boundData.v) === WARD_GEOM_VERSION;
    if (!localOk) {
      const apiRes = await fetch(geeApi(`action=getBoundaryVector&v=${WARD_GEOM_VERSION}`));
      boundData = await apiRes.json();
    }
    
    if (boundData && boundData.features) {
      features = boundData.features;
      prepareWardDraw(features);
      addWardBoundaryLines(layers.boundary);
    }
  } catch (err) {
    console.error("Lỗi tải ranh giới vector 40 phường xã:", err);
  } finally {
    endBound();
  }

  // Tên + điểm đặt nhãn lấy từ chính ranh vừa tải (cùng thứ tự, cùng tên như getWardLabels), không tải lại hình học lần 2
  try {
    const labels = features.filter(f => f && f.geometry).map(f => {
      const props = f.properties || {};
      const pt = labelPointFor(f.geometry) || fallbackLabelPoint(f.geometry);
      return {
        name: props.tenXa || props.NAME_2 || props.name || 'Phường',
        lat: pt.lat,
        lng: pt.lng,
        geometry: f.geometry
      };
    });
    state.wardLabelsList = labels;
    wardBBoxes.clear();
    window.dispatchEvent(new CustomEvent(WARD_BOUNDS_EVENT));

    // Trên tem đô thị (~600) và ký hiệu ĐVHC (dvhcBadgePane 625) để tên phường/xã nổi trên lớp trục A.
    const WARD_LABEL_PANE = 'wardLabelPane';
    const wardLabelPane = map.getPane(WARD_LABEL_PANE) || map.createPane(WARD_LABEL_PANE);
    wardLabelPane.style.zIndex = '650';
    wardLabelPane.style.pointerEvents = 'none';
    labels.forEach(item => {
      const icon = L.divIcon({
        className: 'ward-label-icon',
        html: `<span class="ward-label-text">${escapeHtml(item.name)}</span>`,
        iconSize: [0, 0]
      });
      layers.boundary.addLayer(L.marker([item.lat, item.lng], {
        icon, interactive: false, pane: WARD_LABEL_PANE
      }));
    });
    leftRenderer.refreshPoints();
    planRenderer.refreshPoints();
    if (state.selectedWard && state.selectedWard !== CITY_NAME) redrawLands();
  } catch (err) {
    console.error("Lỗi tải tên 40 phường xã:", err);
  }
  syncWardBoundaryPaint();
}

function mapPixelSize(targetMap) {
  if (typeof targetMap?.getSize === 'function') return targetMap.getSize();
  const el = targetMap?.getCanvas?.() || targetMap?.getContainer?.();
  return { x: el?.clientWidth || 0, y: el?.clientHeight || 0 };
}

function sideObstruction(targetMap) {
  const mr = targetMap.getContainer().getBoundingClientRect();
  let left = 0;
  let right = 0;
  const collapsed = document.body.classList.contains('right-collapsed');
  // Chỉ đo panel khi mở — panel thu vẫn có bbox ~280px (opacity/translate).
  if (!collapsed) {
    const rp = document.getElementById('rightPanel');
    if (rp) {
      const rr = rp.getBoundingClientRect();
      const mid = (rr.left + rr.right) / 2;
      const overlap = Math.max(0, Math.min(rr.right, mr.right) - Math.max(rr.left, mr.left));
      if (mid < mr.left + mr.width / 2) left = Math.max(left, overlap);
      else right = Math.max(right, overlap);
    }
  } else {
    // Panel thu: CHỈ #axisDock; trần COLLAPSED_LEFT_MAX tránh phantom 280px.
    const dock = document.getElementById('axisDock');
    if (dock && dock.offsetParent !== null) {
      const dr = dock.getBoundingClientRect();
      if (dr.left < mr.left + 160) {
        const overlap = Math.max(0, Math.min(dr.right, mr.right) - Math.max(dr.left, mr.left));
        if (overlap > 20) left = Math.max(left, Math.round(overlap + 8));
      }
    }
    if (!left) left = 72;
    left = Math.min(left, COLLAPSED_LEFT_MAX);
  }
  const tb = document.querySelector('.map-toolbar');
  if (tb) {
    const tr = tb.getBoundingClientRect();
    const mid = (tr.left + tr.right) / 2;
    const overlap = Math.max(0, Math.min(tr.right, mr.right) - Math.max(tr.left, mr.left));
    if (mid < mr.left + mr.width / 2) left = Math.max(left, overlap);
    else right = Math.max(right, overlap);
  }
  if (mapPixelSize(targetMap).x - left - right < 240) return { left: 0, right: 0 };
  return { left, right };
}

export function getLeftObstruction() {
  if (!map) return 0;
  return sideObstruction(map).left;
}

export function getRightObstruction() {
  if (!map) return 0;
  return Math.max(getCoveredRightWidth(), sideObstruction(map).right);
}

// Popup chỉ được tự dời trong phần nhìn thấy của bản đồ chứa nó: khi so sánh, hiện trạng ở trái thanh trượt,
// quy hoạch ở phải thanh trượt (bản đồ quy hoạch bị cắt ở nửa trái nên popup lọt sang đó sẽ bị ẩn)
function popupFitOptions(targetMap, maxWidth, minWidth) {
  const size = mapPixelSize(targetMap);
  const side = sideObstruction(targetMap);
  let left = 20 + side.left;
  let right = 20 + side.right;
  const divider = document.getElementById('swipeDivider');
  if (isSplitOn() && divider) {
    const dividerX = divider.offsetLeft;
    if (targetMap === planMap) left = dividerX + 14;
    else right = Math.max(right, size.x - dividerX + 14);
  }
  const avail = Math.max(160, size.x - left - right - 40);
  const maxW = Math.min(maxWidth, avail);
  return {
    maxWidth: maxW,
    minWidth: Math.min(minWidth, maxW),
    autoPanPaddingTopLeft: [left, 20],
    autoPanPaddingBottomRight: [right, 20]
  };
}

function geometryCenter(geometry) {
  if (!geometry || typeof turf === 'undefined') return null;
  try {
    const c = turf.centroid(geometry).geometry.coordinates;
    if (Number.isFinite(c[0]) && Number.isFinite(c[1])) return { lng: c[0], lat: c[1] };
  } catch { /* ranh không đọc được */ }
  return null;
}

// Công trình ở giữa phần nhìn thấy của bản đồ, thấy trọn vòng bán kính lý thuyết; không có bán kính → chỉ dời tâm, zoom ≥ 16
function focusServiceRadius(targetMap, lat, lng, radius) {
  if (!targetMap) return;
  if (typeof targetMap.flyToBounds !== 'function' && typeof targetMap.fitBounds === 'function') {
    const dLat = radius > 0 ? (radius * 2) / 111320 : 0.002;
    const dLng = radius > 0 ? dLat / Math.max(0.2, Math.cos(Number(lat) * Math.PI / 180)) : 0.002;
    try {
      targetMap.fitBounds(
        [[Number(lng) - dLng, Number(lat) - dLat], [Number(lng) + dLng, Number(lat) + dLat]],
        { padding: 48, maxZoom: radius > 0 ? 16 : Math.max(targetMap.getZoom(), 15), duration: 800 }
      );
    } catch { /* */ }
    return;
  }
  const fit = popupFitOptions(targetMap, 300, 50);
  const center = L.latLng(Number(lat), Number(lng));
  const bounds = radius > 0 ? center.toBounds(radius * 2) : L.latLngBounds(center, center);
  const left = Math.max(fit.autoPanPaddingTopLeft[0] + 20, dockPad(targetMap));
  targetMap.flyToBounds(bounds, {
    paddingTopLeft: [left, 40],
    paddingBottomRight: [fit.autoPanPaddingBottomRight[0] + 20, 40],
    maxZoom: radius > 0 ? 17 : Math.max(targetMap.getZoom(), 16),
    duration: 0.8
  });
}

// Pane bản đồ có transform nên không ghim bằng CSS trên popup Leaflet.
// Lô quy hoạch / lô HT vào #planInfoSlot (phủ #planListPane), dưới brief; giữ droplist B và bốn tab cấp.
/** Mở trục B để thẻ lô vào #planInfoSlot. Không .click() tiêu đề mag (sẽ xổ droplist A–F). */
export function ensureQuyHoachPane() {
  const pane = document.getElementById('layerPaneQuyHoach');
  if (pane && !pane.hidden) return;
  document.dispatchEvent(new CustomEvent('qh:axis-tab', {
    detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
  }));
}

function deskPlanSlot(el) {
  if (!el || el.classList.contains('adj-lot-popup')) return null;
  if (!el.classList.contains('land-lot-popup') && !el.classList.contains('infra-popup')
    && !el.classList.contains('qhc-popup')) return null;
  const slot = document.getElementById('planInfoSlot');
  const pane = document.getElementById('layerPaneQuyHoach');
  if (!slot || !pane || pane.hidden) return null;
  return slot;
}

function pinDock(popup) {
  const el = popup.getElement();
  const host = document.getElementById('mapArea');
  if (!el || !host) return;
  const slot = deskPlanSlot(el);
  const target = slot || host;
  if (el.parentElement !== target) target.appendChild(el);
  el.classList.add('dock-card');
  el.style.left = '';
  el.style.bottom = '';
  el.style.right = '';
  el.style.top = '';
  el.style.transform = '';
  if (slot) document.dispatchEvent(new CustomEvent('qh-plan-info'));
}

/** Popup ghim panel trái (#planInfoSlot khi trục B). className có land-lot-popup / infra-popup / qhc-popup. */
export function openDockPopup(targetMap, className, html) {
  document.dispatchEvent(new CustomEvent('qh-dock-card', { detail: 'popup' }));
  document.getElementById('cadParcelCard')?.querySelector('.cad-card-x')?.click();
  // Lô quy hoạch: không đóng thẻ khi preclick. Đóng sớm (trước clickLandLot) xóa tập chọn
  // rồi cú bấm thứ 3 chỉ còn 1 lô — nhất là QHC đi qua click bản đồ.
  const stick = /\bland-lot-popup\b|\bqhc-popup\b/.test(String(className || ''));
  const popup = L.popup({
    className, closeButton: true, autoPan: false, maxWidth: 280, minWidth: 0,
    closeOnClick: stick ? false : undefined
  }).setContent(html);
  popup._updatePosition = function () { pinDock(this); };
  popup._animateZoom = function () { pinDock(this); };
  popup._adjustPan = function () {};
  const layout = popup._updateLayout.bind(popup);
  popup._updateLayout = function () { layout(); pinDock(this); };
  popup.on('remove', () => popup.getElement()?.remove());
  popup.setLatLng(targetMap.getCenter());
  popup.openOn(targetMap);
  pinDock(popup);
  return popup;
}

function dockPad(targetMap) {
  const el = targetMap?._popup?.getElement?.();
  if (!el?.classList.contains('dock-card')) return 0;
  const mr = targetMap.getContainer().getBoundingClientRect();
  return Math.max(0, el.getBoundingClientRect().right - mr.left + 16);
}

function nudgeOffDock(targetMap, bounds) {
  const el = targetMap?._popup?.getElement?.();
  if (!el?.classList.contains('dock-card') || !bounds) return;
  const sw = targetMap.latLngToContainerPoint(bounds.getSouthWest());
  const ne = targetMap.latLngToContainerPoint(bounds.getNorthEast());
  const left = Math.min(sw.x, ne.x);
  const top = Math.min(sw.y, ne.y);
  const bottom = Math.max(sw.y, ne.y);
  const mr = targetMap.getContainer().getBoundingClientRect();
  const cr = el.getBoundingClientRect();
  const limit = cr.right - mr.left + 16;
  const overlapsY = bottom > cr.top - mr.top && top < cr.bottom - mr.top;
  if (overlapsY && left < limit - 8) targetMap.panBy([left - limit, 0], { animate: true, duration: 0.35 });
}

function cityFrameTopChrome() {
  const mr = map.getContainer().getBoundingClientRect();
  let bottom = 0;
  for (const id of ['quickLaunchCluster', 'quickLaunch', 'mapTitle']) {
    const el = document.getElementById(id);
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom > mr.top && r.top < mr.bottom) {
      bottom = Math.max(bottom, Math.round(r.bottom - mr.top + 8));
    }
  }
  return bottom;
}

function isCompactCityViewport(w, h) {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('is-phone')) {
    return true;
  }
  return h <= 560 || w <= 840;
}

/** Padding khớp MapLibre cityFramePaddingForMap (rail thật + hộp tỷ lệ bounds). */
function cityFramePadding() {
  const size = map.getSize();
  const w = size.x;
  const h = size.y;
  const left0 = getLeftObstruction();
  const right0 = getRightObstruction();
  const topChrome = cityFrameTopChrome();
  const compact = isCompactCityViewport(w, h);
  const short = h <= 520;

  let topChromePad;
  let bottomBase;
  if (compact) {
    topChromePad = short
      ? Math.max(42, Math.min(topChrome || 42, 52))
      : Math.max(42, topChrome || 42);
    bottomBase = short ? 12 : 14;
  } else {
    const y = Math.max(CITY_FRAME_MIN_PAD, Math.round(h * CITY_FRAME_SLACK / 2));
    topChromePad = Math.max(y, topChrome);
    bottomBase = y;
  }

  const innerW = Math.max(64, w - left0 - right0);
  const innerH = Math.max(64, h - topChromePad - bottomBase);
  let targetH = innerH * CITY_FRAME_FILL;
  let targetW = targetH * CITY_BOUNDS_ASPECT;
  if (targetW > innerW * CITY_FRAME_FILL) {
    targetW = innerW * CITY_FRAME_FILL;
    targetH = targetW / CITY_BOUNDS_ASPECT;
  }
  const padX = Math.max(0, Math.round((innerW - targetW) / 2));
  const padY = Math.max(0, Math.round((innerH - targetH) / 2));
  return {
    tl: L.point(left0 + padX, topChromePad + padY),
    br: L.point(right0 + padX, bottomBase + padY)
  };
}

// Mức phóng lẻ để ranh vừa khung. getBoundsZoom của Leaflet chỉ trả số nguyên.
// Không kẹp theo getMinZoom() hiện tại để resize màn hình lớn hơn vẫn hạ được sàn phóng.
function cityFrameZoom(bounds, padding) {
  const size = map.getSize().subtract(padding);
  if (size.x < 32 || size.y < 32) return null;
  const span = map.project(bounds.getSouthEast(), 0).subtract(map.project(bounds.getNorthWest(), 0));
  const bw = Math.abs(span.x);
  const bh = Math.abs(span.y);
  // Ở mức phóng 0 cả thành phố chưa đầy một pixel. Không loại theo ngưỡng 1 px.
  if (!(bw > 0) || !(bh > 0)) return null;
  const z = Math.min(Math.log2(size.x / bw), Math.log2(size.y / bh));
  if (!Number.isFinite(z)) return null;
  return Math.max(MAP_MIN_ZOOM, Math.min(map.getMaxZoom(), z));
}

// Thấy trọn ranh thành phố trong phần bản đồ không bị cột nút che. Bản đồ quy hoạch (đang hiện khi mở trang) nhận cùng khung.
// Zoom out tối đa = MAP_BOUNDS (thành phố + ~100 km mỗi phía) để nhìn liên vùng; khung mở trang vẫn vừa CITY_BOUNDS.
export function centerOnCity(options = { animate: false }) {
  // MapLibre: cùng CITY_BOUNDS (fitBounds GL); không dùng L.map.
  if (typeof document !== 'undefined'
    && (document.documentElement.dataset.engine === 'maplibre' || window.__qhMapEngine === 'maplibre')) {
    try { window.__maplibreAxes?.fitCityFrameGl?.(options); } catch { /* */ }
    return;
  }
  if (!map) return;
  const bounds = L.latLngBounds(CITY_BOUNDS);
  const { tl, br } = cityFramePadding();
  const pad = tl.add(br);
  const zoom = cityFrameZoom(bounds, pad);
  const minZoom = cityFrameZoom(L.latLngBounds(MAP_BOUNDS), pad);
  if (zoom == null || minZoom == null) return;
  map.setMinZoom(minZoom);
  if (planMap) planMap.setMinZoom(minZoom);
  const offset = br.subtract(tl).divideBy(2);
  const sw = map.project(bounds.getSouthWest(), zoom);
  const ne = map.project(bounds.getNorthEast(), zoom);
  const center = map.unproject(sw.add(ne).divideBy(2).add(offset), zoom);
  const snap = map.options.zoomSnap;
  map.options.zoomSnap = 0;
  try {
    map.setView(center, zoom, { animate: options.animate === true });
  } finally {
    map.options.zoomSnap = snap;
  }
  alignPlanView();
}

export function flyToVisible(latlng, zoom, options) {
  // MapLibre: zoom GL = Leaflet − 1; lệch panel qua flyToVisibleGl.
  if (typeof document !== 'undefined'
    && (document.documentElement.dataset.engine === 'maplibre' || window.__qhMapEngine === 'maplibre')) {
    const lat = Array.isArray(latlng) ? +latlng[0] : +latlng?.lat;
    const lng = Array.isArray(latlng) ? +latlng[1] : +latlng?.lng;
    try {
      if (window.__maplibreAxes?.flyToVisibleGl?.(lat, lng, zoom, options)) return;
    } catch { /* */ }
  }
  if (!map) return;
  const shift = (getLeftObstruction() - getRightObstruction()) / 2;
  if (!shift) {
    map.flyTo(latlng, zoom, options);
    return;
  }
  const target = map.project(L.latLng(latlng), zoom).subtract([shift, 0]);
  map.flyTo(map.unproject(target, zoom), zoom, options);
}

export function clearWardHighlight() {
  if (layers.highlightWard) layers.highlightWard.clearLayers();
  highlightPlanWard('');
  if (!map) {
    import('./maplibre/wardFocusGl.js').then((m) => {
      try { m.clearWardFocusGl(); } catch { /* */ }
    }).catch(() => {});
  }
}

/** Bbox [west,south,east,north] từ GeoJSON — dùng fitBounds MapLibre khi không có L.map. */
function geomBboxGl(geom) {
  if (!geom) return null;
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  const walk = (node) => {
    if (!node) return;
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      const lng = +node[0];
      const lat = +node[1];
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if (lng < w) w = lng;
      if (lat < s) s = lat;
      if (lng > e) e = lng;
      if (lat > n) n = lat;
      return;
    }
    if (Array.isArray(node)) node.forEach(walk);
  };
  if (geom.type === 'GeometryCollection') (geom.geometries || []).forEach((g) => walk(g.coordinates));
  else walk(geom.coordinates);
  if (![w, s, e, n].every(Number.isFinite) || w > e || s > n) return null;
  return [w, s, e, n];
}

function fitWardBoundsGl(wardInfo, { animate = true } = {}) {
  const gl = window.__maplibreProto?.map;
  if (!gl?.fitBounds || !wardInfo) return false;
  const box = geomBboxGl(wardInfo.geometry);
  if (!box) return false;
  const pad = {
    top: 20,
    bottom: 20,
    left: 20 + (typeof getLeftObstruction === 'function' ? getLeftObstruction() : 0),
    right: 20 + (typeof getRightObstruction === 'function' ? getRightObstruction() : 0)
  };
  try {
    gl.fitBounds([[box[0], box[1]], [box[2], box[3]]], {
      padding: pad,
      maxZoom: 15,
      duration: animate ? 800 : 0
    });
    return true;
  } catch {
    return false;
  }
}

export function highlightWardBoundary(wardName, { fitView = true } = {}) {
  // MapLibre: tô GeoJSON đầy đủ (wardFocusGl) + fitBounds; không viền mép tile.
  if (!map) {
    const paintGl = (names) => {
      import('./maplibre/wardFocusGl.js').then((m) => {
        try {
          if (!wardName || wardName === CITY_NAME) m.clearWardFocusGl();
          else m.setWardFocusGl(names);
        } catch { /* */ }
      }).catch(() => {});
    };
    if (!wardName || wardName === CITY_NAME) {
      paintGl([]);
      if (fitView) centerOnCity({});
      return;
    }
    paintGl([wardName]);
    if (!fitView) return;
    const wardInfo = state.wardLabelsList?.find((w) => w.name === wardName);
    if (wardInfo && fitWardBoundsGl(wardInfo)) return;
    if (wardInfo?.lat != null && wardInfo?.lng != null) {
      flyToVisible([wardInfo.lat, wardInfo.lng], 14);
    }
    return;
  }
  if (!layers.highlightWard) return;
  layers.highlightWard.clearLayers();
  highlightPlanWard(wardName);

  if (!wardName || wardName === CITY_NAME) {
    if (fitView) centerOnCity({});
    return;
  }

  const wardInfo = state.wardLabelsList.find(w => w.name === wardName);
  if (wardInfo && wardInfo.geometry) {
    const highlightLayer = wardFocusLayer(map, wardDrawGeometry(wardInfo.name) || wardInfo.geometry);
    layers.highlightWard.addLayer(highlightLayer);

    if (fitView) {
      const bounds = highlightLayer.getBounds();
      if (bounds && bounds.isValid()) {
        map.fitBounds(bounds, {
          paddingTopLeft: [20 + getLeftObstruction(), 20],
          paddingBottomRight: [20 + getRightObstruction(), 20],
          maxZoom: 15,
          animate: true,
          duration: 0.8
        });
      } else if (wardInfo.lat != null && wardInfo.lng != null) {
        flyToVisible([wardInfo.lat, wardInfo.lng], 14);
      }
    }
  } else if (fitView && wardInfo && wardInfo.lat != null && wardInfo.lng != null) {
    flyToVisible([wardInfo.lat, wardInfo.lng], 14);
  }
}

/** Tô một hoặc nhiều phường (câu hỏi đáp). Một tên thì đi cùng lối chọn phường đang có. */
export function highlightWardNames(names, { fitView = true } = {}) {
  const list = [...new Set((names || []).map(s => String(s || '').trim()).filter(Boolean))];
  if (!map) {
    if (list.length <= 1) {
      highlightWardBoundary(list[0] || '', { fitView });
      return;
    }
    import('./maplibre/wardFocusGl.js').then((m) => {
      try { m.setWardFocusGl(list); } catch { /* */ }
    }).catch(() => {});
    if (!fitView) return;
    const boxes = list.map((name) => {
      const w = state.wardLabelsList?.find((x) => x.name === name);
      return w ? geomBboxGl(w.geometry) : null;
    }).filter(Boolean);
    if (!boxes.length) return;
    const box = boxes.reduce((acc, b) => [
      Math.min(acc[0], b[0]), Math.min(acc[1], b[1]),
      Math.max(acc[2], b[2]), Math.max(acc[3], b[3])
    ], boxes[0]);
    const gl = window.__maplibreProto?.map;
    if (!gl?.fitBounds) return;
    try {
      gl.fitBounds([[box[0], box[1]], [box[2], box[3]]], {
        padding: {
          top: 20,
          bottom: 20,
          left: 20 + (typeof getLeftObstruction === 'function' ? getLeftObstruction() : 0),
          right: 20 + (typeof getRightObstruction === 'function' ? getRightObstruction() : 0)
        },
        maxZoom: 13,
        duration: 800
      });
    } catch { /* */ }
    return;
  }
  if (!layers.highlightWard) return;
  if (list.length <= 1) {
    highlightWardBoundary(list[0] || '', { fitView });
    return;
  }
  layers.highlightWard.clearLayers();
  highlightPlanWards(list);
  const bounds = L.latLngBounds([]);
  list.forEach(name => {
    const wardInfo = state.wardLabelsList.find(w => w.name === name);
    if (!wardInfo || !wardInfo.geometry) return;
    const layer = wardFocusLayer(map, wardDrawGeometry(wardInfo.name) || wardInfo.geometry);
    layers.highlightWard.addLayer(layer);
    const b = layer.getBounds();
    if (b && b.isValid()) bounds.extend(b);
  });
  if (fitView && bounds.isValid()) {
    map.fitBounds(bounds, {
      paddingTopLeft: [20 + getLeftObstruction(), 20],
      paddingBottomRight: [20 + getRightObstruction(), 20],
      maxZoom: 13,
      animate: true,
      duration: 0.8
    });
  }
}

export function focusWard(wardName, { fitView = true } = {}) {
  state.selectedWard = wardName || CITY_NAME;
  const wardSelector = document.getElementById('wardSelector');
  if (wardSelector) wardSelector.value = state.selectedWard;
  const axisASelector = document.getElementById('axisAWardSelector');
  if (axisASelector) axisASelector.value = state.selectedWard;

  highlightWardBoundary(state.selectedWard, { fitView });
  renderGroupedPoints();
  return refreshHeatmapOnly();
}

// Cỡ chữ đặt bằng biến CSS trên khung bản đồ: nhãn tạo lại (bật/tắt lớp) vẫn giữ đúng cỡ
function updateWardLabelFontSize() {
  if (!map) return;
  map.getContainer().style.setProperty('--ward-label-size', `${wardLabelFontSize(map.getZoom()).toFixed(1)}px`);
}

export function toggleLayer(layerKey, isChecked) {
  if (!map) {
    if (layerKey === 'heatmap'
      && (window.__qhMapEngine === 'maplibre' || document.documentElement.dataset.engine === 'maplibre')) {
      try { window.__maplibreAxes?.setHeatVisible?.(!!isChecked); } catch { /* */ }
      const heatBox = document.getElementById('heatBox');
      const heatLegend = document.getElementById('heatLegend');
      if (heatBox) heatBox.style.display = isChecked ? '' : 'none';
      if (heatLegend) heatLegend.hidden = !isChecked;
    }
    return;
  }
  if (layerKey === 'heatmap' && reviewScope) reviewScope.onHeat?.(!!isChecked);
  if (isChecked) {
    if (layerKey === 'heatmap') {
      if (!map.hasLayer(layers.heatmap)) map.addLayer(layers.heatmap);
      if (!reviewScope && (heatStale || !tileHeatmapLayer)) refreshHeatmapOnly();
    } else if (layers[layerKey]) {
      map.addLayer(layers[layerKey]);
    }
  } else if (layerKey === 'heatmap') {
    if (map.hasLayer(layers.heatmap)) map.removeLayer(layers.heatmap);
  } else if (layers[layerKey]) {
    map.removeLayer(layers[layerKey]);
  }
  syncPlanLayer(layerKey);
  holdPlanChrome();
  if (ICON_LAYER_KEYS.has(layerKey)) {
    leftRenderer.refreshPoints();
    planRenderer.refreshPoints();
    // Số nhóm đang bật đổi ngưỡng zoom hiện ranh lô: có thể cần tải lô mà không đợi kéo bản đồ
    scheduleLots();
  }

  const popBox = document.getElementById('popBox');
  const heatBox = document.getElementById('heatBox');
  const heatLegend = document.getElementById('heatLegend');
  const popLegend = document.getElementById('popLegend');
  if (layerKey === 'pop' && popBox) popBox.style.display = isChecked ? '' : 'none';
  if (layerKey === 'pop' && popLegend) popLegend.hidden = !isChecked;
  if (layerKey === 'heatmap' && heatBox) heatBox.style.display = isChecked ? '' : 'none';
  if (layerKey === 'heatmap' && heatLegend) heatLegend.hidden = !isChecked;
}

export function toggleBuffer(bufferKey, el) {
  if (!map || !layers[bufferKey]) return;
  const on = !map.hasLayer(layers[bufferKey]);
  if (on) map.addLayer(layers[bufferKey]);
  else map.removeLayer(layers[bufferKey]);
  document.querySelectorAll(`.btn-dot-buffer[data-buffer="${bufferKey}"]`).forEach(btn => {
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
  });
  if (el && !el.matches?.(`.btn-dot-buffer[data-buffer="${bufferKey}"]`)) {
    el.classList.toggle('active', on);
    el.setAttribute('aria-pressed', String(on));
  }
  syncPlanLayer(bufferKey);
  leftRenderer.refreshBuffers();
  planRenderer.refreshBuffers();
}

// ============================ ĐO CHIỀU DÀI / DIỆN TÍCH / LÁT CẮT ĐỊA HÌNH ============================

const MEASURE_BTN = {
  distance: ['btnMeasureDist', 'ruler'],
  area: ['btnMeasureArea', 'area'],
  profile: ['btnMeasureProfile', 'profile']
};

let measureListener = null;
let measureResults = [];
let measureLive = null;
let measureSeq = 0;
let measureGuardAt = 0;
let measureHandles = null;
const MEASURE_DUP_PX = 4;
const MEASURE_CLOSE_PX = 10;
const MEASURE_HIT_PX = 12;

/** Gọi sau mỗi lần đổi hình đo. type: 'distance' | 'area' | 'profile' | null */
export function setMeasureListener(fn) { measureListener = fn; }

function notifyMeasure() {
  measureListener?.(state.activeMeasureType, state.measurePoints);
}

// Nạp lúc bấm, không import tĩnh: cadastreLayer đã import map từ file này
const measurePlanApi = () => import('./cadastreLayer.js');
const dismissMeasurePlan = () => { measurePlanApi().then(m => m.closeMeasurePlan()); };

function syncMeasurePick() {
  const pick = document.getElementById('btnMeasurePick');
  if (!pick) return;
  const on = state.activeMeasureType === 'distance' || state.activeMeasureType === 'area';
  pick.classList.toggle('active', on);
  pick.setAttribute('aria-pressed', String(on));
  // Điện thoại ẩn nút đo riêng: hiện X trên nút gộp khi đang đo (dài hoặc diện tích).
  pick.innerHTML = ico(on ? 'close' : 'ruler');
}

function resetMeasureButtons() {
  Object.values(MEASURE_BTN).forEach(([id, icon]) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.remove('active');
    btn.innerHTML = ico(icon);
  });
  syncMeasurePick();
}

function syncMeasureZoom() {
  const on = state.activeMeasureType === 'distance' || state.activeMeasureType === 'area';
  const measuring = on || state.activeMeasureType === 'profile';
  [map, planMap].filter(Boolean).forEach(m => {
    m.getContainer()?.classList.toggle('measure-mode', measuring);
    if (!m.doubleClickZoom) return;
    if (on) m.doubleClickZoom.disable();
    else if (!state.sketchTool) m.doubleClickZoom.enable();
  });
}

function wipeMeasure() {
  measureHandles?.clear();
  setMeasureChrome(false);
  measureLive = null;
  measureResults = [];
  state.activeMeasureType = null;
  state.measurePoints = [];
  clearMeasureSnap();
  [measureLayerGroup, planMeasureGroup].forEach(g => g && g.clearLayers());
  dismissMeasurePlan();
  resetMeasureButtons();
  syncMeasureZoom();
}

export function toggleMeasure(type) {
  if (state.activeMeasureType === type) {
    clearMeasure();
    return;
  }
  announceTool('measure');
  wipeMeasure();
  state.activeMeasureType = type;
  const pair = MEASURE_BTN[type];
  const btn = pair && document.getElementById(pair[0]);
  if (btn) {
    btn.classList.add('active');
    btn.innerHTML = ico('close');
  }
  syncMeasurePick();
  syncMeasureZoom();
  notifyMeasure();
}

export function clearMeasure() {
  wipeMeasure();
  notifyMeasure();
}

/** Tắt công cụ đo, giữ phép đo đã kết thúc trên bản đồ. */
function disarmMeasureTool() {
  state.activeMeasureType = null;
  state.measurePoints = [];
  clearMeasureSnap();
  resetMeasureButtons();
  syncMeasureZoom();
  notifyMeasure();
}

/** Thêm đỉnh đang chấm; khép vùng khi bấm gần đỉnh đầu (không tự khép khi bấm trong bao — để vẽ đa giác lõm). */
function appendMeasurePoint(latlng, hostMap) {
  const host = hostMap || map;
  const type = state.activeMeasureType;
  if (type !== 'distance' && type !== 'area' || !latlng) return;
  const pts = state.measurePoints;
  if (pts.length && host) {
    const last = pts[pts.length - 1];
    if (pxDist(host, latlng, L.latLng(last[1], last[0])) < MEASURE_DUP_PX) return;
  }
  if (type === 'area' && pts.length >= 3 && host) {
    const first = pts[0];
    if (pxDist(host, latlng, L.latLng(first[1], first[0])) < MEASURE_CLOSE_PX) {
      finishMeasureDraft();
      return;
    }
  }
  if (type === 'distance' && pts.length >= 2 && hitMeasureGeom(host, latlng, pts, type)) {
    const made = finishMeasureDraft();
    if (made) selectMeasure(made, host);
    return;
  }
  state.measurePoints.push([latlng.lng, latlng.lat]);
  measureCursor = latlng;
  if (host) {
    measureCursorMap = host;
    measureHover = state.measurePoints.length - 1;
    measureSnapHost = host;
  }
  drawMeasure();
}

export function handleMeasureClick(latlng, hostMap) {
  if (measureLive?.session.isEditing()) return;
  if (performance.now() - measureGuardAt < 40) return;
  const host = hostMap || map;
  const type = state.activeMeasureType;
  if (!type) return;
  const picked = topMeasureAt(host, latlng);
  if (picked) {
    measureGuardAt = performance.now();
    selectMeasure(picked, host);
    return;
  }
  if (type === 'distance' || type === 'area') {
    appendMeasurePoint(latlng, host);
    return;
  }
  // Lát cắt (profile): chỉ chấm đỉnh, không chọn / khép theo nét
  if (type !== 'profile') return;
  const pts = state.measurePoints;
  if (pts.length && host) {
    const last = pts[pts.length - 1];
    if (pxDist(host, latlng, L.latLng(last[1], last[0])) < MEASURE_DUP_PX) return;
  }
  state.measurePoints.push([latlng.lng, latlng.lat]);
  measureCursor = latlng;
  if (host) {
    measureCursorMap = host;
    measureHover = state.measurePoints.length - 1;
    measureSnapHost = host;
  }
  drawMeasure();
}

// Bắt đỉnh gần con trỏ trong bán kính màn hình: cùng số pixel ở mọi mức phóng
// (zoom nhỏ thì mét trên đất rộng hơn, zoom lớn thì hẹp hơn). Đỉnh bắt được sáng lên; chuột phải xóa đúng đỉnh đó.
const VERTEX_HIT_PX = 16;
let measureHover = -1;
let measureSnapHost = null;
let measureSnapMarks = [];
let measureCursor = null;
let measureCursorMap = null;

function nearestVertexIndex(m, latlng, points) {
  if (!m || !latlng || !points.length) return -1;
  const p = m.latLngToContainerPoint(latlng);
  let best = -1;
  let bestD = VERTEX_HIT_PX;
  for (let i = 0; i < points.length; i++) {
    const d = p.distanceTo(m.latLngToContainerPoint([points[i][1], points[i][0]]));
    if (d <= bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function dropSnapMarker(mk) {
  if (!mk) return;
  mk.unbindTooltip();
  mk.remove();
}

function clearMeasureSnap() {
  measureSnapMarks.forEach(dropSnapMarker);
  measureSnapMarks = [];
  measureHover = -1;
  measureSnapHost = null;
  measureCursor = null;
  measureCursorMap = null;
}

function paintMeasureSnap(index, hostMap) {
  measureSnapMarks.forEach(dropSnapMarker);
  measureSnapMarks = [];
  measureHover = index;
  measureSnapHost = hostMap || null;
  const pt = index >= 0 ? state.measurePoints[index] : null;
  if (!pt) return;
  const ll = [pt[1], pt[0]];
  const targets = [];
  if (measureLayerGroup && map) targets.push([measureLayerGroup, map]);
  if (planMeasureGroup && planMap) targets.push([planMeasureGroup, planMap]);
  targets.forEach(([g, m]) => {
    const mk = L.marker(ll, {
      interactive: false,
      keyboard: false,
      zIndexOffset: 900,
      icon: L.divIcon({ className: 'vtx-snap', html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] })
    }).addTo(g);
    if (m === hostMap) {
      mk.bindTooltip('Chuột phải để xóa điểm', {
        permanent: true, direction: 'top', offset: [0, -12], className: 'vtx-snap-tip', opacity: 1
      });
    }
    measureSnapMarks.push(mk);
  });
}

function onMeasureMouseMove(e) {
  if (!state.activeMeasureType || !state.measurePoints.length || !e.latlng) {
    if (measureHover >= 0) paintMeasureSnap(-1, null);
    return;
  }
  measureCursor = e.latlng;
  measureCursorMap = e.target;
  const hit = nearestVertexIndex(e.target, e.latlng, state.measurePoints);
  if (hit === measureHover && (hit < 0 || measureSnapHost === e.target)) return;
  paintMeasureSnap(hit, e.target);
}

function onMeasureMouseOut(e) {
  const rel = e.originalEvent && e.originalEvent.relatedTarget;
  const box = e.target && e.target.getContainer && e.target.getContainer();
  if (box && rel && box.contains(rel)) return;
  if (measureSnapHost === e.target) {
    measureCursor = null;
    measureCursorMap = null;
    paintMeasureSnap(-1, null);
  }
}

function refreshMeasureSnap() {
  if (!state.activeMeasureType || !measureCursor || !measureCursorMap) return;
  const hit = nearestVertexIndex(measureCursorMap, measureCursor, state.measurePoints);
  if (hit !== measureHover) paintMeasureSnap(hit, measureCursorMap);
}

function measureKeyField(e) {
  const tag = e.target && e.target.tagName;
  return (tag && /^(INPUT|SELECT|TEXTAREA)$/.test(tag)) || e.target?.isContentEditable;
}

function onMeasureKeyDown(e) {
  if (measureLive?.session.isEditing() || measureKeyField(e)) return;
  if (!state.activeMeasureType) return;
  if (e.key === 'Enter' && (state.activeMeasureType === 'distance' || state.activeMeasureType === 'area')) {
    e.preventDefault();
    finishMeasureDraft();
    return;
  }
  if (e.key !== 'Backspace' || !state.measurePoints.length) return;
  e.preventDefault();
  state.measurePoints.pop();
  drawMeasure();
}

function onMeasureEditKey(e) {
  if (!measureLive?.session.isEditing() || measureKeyField(e)) return;
  if (e.key === 'Escape') {
    if (document.querySelector('.map-ctx-menu')) return;
    const host = measureLive.host || map;
    if (document.querySelector('.sketch-popup')) {
      host?.closePopup();
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    cancelMeasureEdit();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    finishMeasureEdit();
  }
}

let measureContextHit = false;
/** true nếu chuột phải vừa xóa một đỉnh đo (menu bản đồ không mở đè). */
export function consumeMeasureContext() {
  const hit = measureContextHit;
  measureContextHit = false;
  return hit;
}

function onMeasureContextMenu(e) {
  if (e.originalEvent?._measureHandled) return;
  measureContextHit = false;
  if (measureLive?.session.isEditing()) return;
  if (!state.activeMeasureType || !state.measurePoints.length || !e.latlng) return;
  const hit = nearestVertexIndex(e.target, e.latlng, state.measurePoints);
  if (hit < 0) return;
  measureContextHit = true;
  state.measurePoints.splice(hit, 1);
  measureCursor = e.latlng;
  measureCursorMap = e.target;
  measureHover = nearestVertexIndex(e.target, e.latlng, state.measurePoints);
  measureSnapHost = e.target;
  drawMeasure();
}

function pxDist(m, a, b) {
  if (!m) return Infinity;
  try { return m.latLngToContainerPoint(a).distanceTo(m.latLngToContainerPoint(b)); }
  catch (err) { return Infinity; }
}

function asLngLats(pts) {
  return (pts || []).map(p => (Array.isArray(p) ? [+p[0], +p[1]] : [+p.lng, +p.lat]));
}

function pointSegDistPx(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (!len2) return p.distanceTo(a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return p.distanceTo(L.point(a.x + dx * t, a.y + dy * t));
}

function hitMeasureGeom(m, latlng, pts, type) {
  if (!m || !latlng || !pts || pts.length < 2) return false;
  const lnglats = asLngLats(pts);
  if (type === 'area' && lnglats.length >= 3) {
    try {
      const ring = [...lnglats, lnglats[0]];
      if (turf.booleanPointInPolygon(turf.point([latlng.lng, latlng.lat]), turf.polygon([ring]))) return true;
    } catch (err) { /* vòng không khép được */ }
  }
  let p;
  try { p = m.latLngToContainerPoint(latlng); } catch (err) { return false; }
  const pix = lnglats.map(([lng, lat]) => m.latLngToContainerPoint([lat, lng]));
  const n = pix.length;
  const last = type === 'area' ? n : n - 1;
  for (let i = 0; i < last; i++) {
    if (pointSegDistPx(p, pix[i], pix[(i + 1) % n]) <= MEASURE_HIT_PX) return true;
  }
  return false;
}

function topMeasureAt(m, latlng) {
  for (let i = measureResults.length - 1; i >= 0; i--) {
    const item = measureResults[i];
    if (hitMeasureGeom(m, latlng, item.pts, item.type)) return item;
  }
  return null;
}

function measureHosts() {
  const out = [];
  if (measureLayerGroup && map) out.push({ group: measureLayerGroup, map });
  if (planMeasureGroup && planMap) out.push({ group: planMeasureGroup, map: planMap });
  return out;
}

function measureText(type, pts) {
  const lnglats = asLngLats(pts);
  if (type !== 'area' && lnglats.length >= 2) {
    const meters = geodesicLength(turf.lineString(lnglats));
    const len = meters >= 1000 ? `${fmtNum(meters / 1000)} km` : `${fmtNum(Math.round(meters))} m`;
    return type === 'profile' ? `${ico('profile')}Lát cắt: ${len}` : `${ico('ruler')}Chiều dài: ${len}`;
  }
  if (type === 'area' && lnglats.length >= 3) {
    const sqm = geodesicAreaM2(turf.polygon([[...lnglats, lnglats[0]]]));
    const area = sqm >= 10000 ? `${fmtNum(sqm / 10000)} ha` : `${fmtNum(Math.round(sqm))} m²`;
    return `${ico('area')}Diện tích: ${area}`;
  }
  return '';
}

function setMeasureChrome(on, m) {
  [map, planMap].filter(Boolean).forEach(host => {
    const active = !!(on && (!m || host === m));
    host.getContainer()?.classList.toggle('measure-editing', active);
  });
}

function measureEditLayer() {
  const m = measureLive?.host || map;
  if (m === planMap) {
    ensurePlanHooks();
    return planMeasureEditGroup;
  }
  return measureEditGroup;
}

function measureHandleApi() {
  if (measureHandles) return measureHandles;
  measureHandles = createVertexHandles({
    sessionOf: () => measureLive?.session || null,
    mapOf: () => measureLive?.host || map,
    layerOf: () => measureEditLayer(),
    paneOf: (m) => ensureDrawMarkPane(m || measureLive?.host || map),
    paint(pts) {
      if (!measureLive?.item) return;
      measureLive.item.pts = pts.map(p => ({ lat: +p.lat, lng: +p.lng }));
      drawMeasure();
    },
    finish: () => finishMeasureEdit(),
    minLabel: () => (measureLive?.item?.type === 'area'
      ? 'Vùng đo cần ít nhất 3 đỉnh.'
      : 'Đường đo cần ít nhất 2 đỉnh.')
  });
  return measureHandles;
}

function finishMeasureDraft() {
  const type = state.activeMeasureType;
  if (type !== 'distance' && type !== 'area') return null;
  if (state.measurePoints.length < (type === 'area' ? 3 : 2)) return null;
  const item = {
    id: ++measureSeq,
    type,
    pts: state.measurePoints.map(([lng, lat]) => ({ lat, lng }))
  };
  measureResults.push(item);
  state.measurePoints = [];
  clearMeasureSnap();
  drawMeasure();
  return item;
}

function selectMeasure(item, host) {
  if (!item) return;
  document.dispatchEvent(new CustomEvent(DRAW_SELECT_EVENT, { detail: 'measure' }));
  if (measureLive?.item === item) {
    measureLive.session.select();
    if (host) measureLive.host = host;
    drawMeasure();
    return;
  }
  if (measureLive?.session.isEditing()) finishMeasureEdit();
  measureLive = {
    item,
    host: host || map,
    session: createSketchEditSession(
      item.pts.map(p => ({ lat: p.lat, lng: p.lng })),
      item.type === 'area' ? 'polygon' : 'polyline'
    )
  };
  measureLive.session.select();
  drawMeasure();
}

function startMeasureEdit(item, host) {
  selectMeasure(item, host);
  if (!measureLive || measureLive.item !== item) return;
  measureLive.host = host || measureLive.host || map;
  if (!measureLive.session.isEditing()) measureLive.session.startAdjust();
  setMeasureChrome(true, measureLive.host);
  (measureLive.host || map).closePopup();
  drawMeasure();
  measureHandleApi().draw();
}

function finishMeasureEdit() {
  if (!measureLive?.session.isEditing()) {
    measureHandles?.clear();
    setMeasureChrome(false);
    return;
  }
  const host = measureLive.host || map;
  measureLive.item.pts = measureLive.session.finish().map(p => ({ lat: +p.lat, lng: +p.lng }));
  measureHandleApi().clear();
  setMeasureChrome(false, host);
  host?.closePopup();
  drawMeasure();
}

function cancelMeasureEdit() {
  if (!measureLive?.session.isEditing()) return;
  const host = measureLive.host || map;
  measureLive.item.pts = measureLive.session.cancel().map(p => ({ lat: +p.lat, lng: +p.lng }));
  measureHandleApi().clear();
  setMeasureChrome(false, host);
  host?.closePopup();
  drawMeasure();
}

function deleteMeasure(item) {
  if (measureLive?.item === item) {
    measureHandles?.clear();
    setMeasureChrome(false, measureLive.host);
    measureLive = null;
  }
  measureResults = measureResults.filter(x => x !== item);
  drawMeasure();
}

function releaseMeasureSelection() {
  if (!measureLive) return;
  if (measureLive.session.isEditing()) finishMeasureEdit();
  const host = measureLive.host || map;
  measureLive = null;
  host?.closePopup();
  drawMeasure();
}

/** Gỡ phép đo đang chọn. false khi chưa chọn hoặc đang chấm nét mới (Backspace vẫn xóa đỉnh vừa chấm). */
export function deleteSelectedMeasure() {
  const item = measureLive?.item;
  if (!item || state.measurePoints.length) return false;
  (measureLive.host || map)?.closePopup();
  deleteMeasure(item);
  return true;
}

function openMeasureMenu(item, latlng, hostMap) {
  if (measureLive?.session.isEditing() && measureLive.item !== item) finishMeasureEdit();
  selectMeasure(item, hostMap);
  if (!measureLive || measureLive.item !== item) return;
  const m = hostMap || map;
  const box = L.DomUtil.create('div', 'sketch-menu');
  const items = measureLive.session.openMenu();
  if (items.includes('Điều chỉnh')) {
    vertexMenuButton(box, 'Điều chỉnh', 'sketch-act', 'pen', () => {
      m.closePopup();
      startMeasureEdit(item, m);
    });
  }
  if (items.includes('Xong')) {
    vertexMenuButton(box, 'Xong', 'sketch-act', 'check', () => {
      m.closePopup();
      finishMeasureEdit();
    });
  }
  L.popup({ className: 'sketch-popup', closeButton: false, autoPan: false })
    .setLatLng(latlng)
    .setContent(box)
    .openOn(m);
}

function stopMeasureEvent(e) {
  L.DomEvent.stop(e);
  const raw = e.originalEvent;
  if (!raw) return;
  raw._measureHandled = true;
  raw._stopped = true;
}

function onMeasureShapeClick(e, item, hostMap) {
  if (isMapDragClick()) return;
  stopMeasureEvent(e);
  measureGuardAt = performance.now();
  if (measureLive?.session.isEditing()) return;
  if (item) { selectMeasure(item, hostMap); return; }
  // Đang chấm: click trên vùng tô / nét = thêm đỉnh (đa giác lõm cần điểm trong bao lồi hiện tại)
  if (state.activeMeasureType === 'area' || state.activeMeasureType === 'distance') {
    appendMeasurePoint(e.latlng, hostMap);
    return;
  }
}

function onMeasureShapeMenu(e, item, hostMap) {
  if (!item) {
    const near = nearestVertexIndex(hostMap, e.latlng, state.measurePoints);
    if (near >= 0) {
      stopMeasureEvent(e);
      measureContextHit = true;
      state.measurePoints.splice(near, 1);
      measureCursor = e.latlng;
      measureCursorMap = hostMap;
      measureHover = nearestVertexIndex(hostMap, e.latlng, state.measurePoints);
      measureSnapHost = hostMap;
      drawMeasure();
      return;
    }
  }
  stopMeasureEvent(e);
  measureContextHit = true;
  const target = item || finishMeasureDraft();
  if (target) openMeasureMenu(target, e.latlng, hostMap);
}

function onMeasureDblClick(e) {
  if (measureLive?.session.isEditing()) return;
  const type = state.activeMeasureType;
  if (type !== 'distance' && type !== 'area') return;
  if (state.measurePoints.length < (type === 'area' ? 3 : 2)) return;
  L.DomEvent.stop(e);
  finishMeasureDraft();
}

/** Click vùng trống khi đang Điều chỉnh: ghi phép đo, không chấm thêm đỉnh. */
export function consumeMeasureMapClick(e) {
  const recent = performance.now() - measureGuardAt < 40;
  if (!measureLive?.session.isEditing()) return recent && !!state.activeMeasureType;
  if (performance.now() - measureHandleApi().dragAt() < 450) return true;
  const t = e.originalEvent?.target;
  if (t?.closest?.('.sketch-handle, .sketch-menu, .sketch-popup, .leaflet-popup, .measure-label, .map-ctx-menu')) return true;
  const item = measureLive.item;
  if (item && hitMeasureGeom(e.target, e.latlng, item.pts, item.type)) {
    measureGuardAt = performance.now();
    return true;
  }
  finishMeasureEdit();
  measureGuardAt = performance.now();
  return true;
}

// Phác thảo / đo nằm trên lô QH, đô thị, dự án, vi phạm… (z ~450–650) để luôn bấm chọn được.
// SVG riêng: vùng trống không chặn chuột xuống lớp bên dưới. Chữ / núm / nhãn đo ở pane marker riêng phía trên nét.
// Tooltip / popup mặc định Leaflet (650 / 700) phải nâng lên trên drawToolPane kẻo tip bị khuất dưới nét.
export const DRAW_TOOL_PANE = 'drawToolPane';
export const DRAW_MARK_PANE = 'drawMarkPane';
const DRAW_TOOL_Z = 690;
const DRAW_MARK_Z = 695;
const DRAW_TIP_Z = 700;
const DRAW_POPUP_Z = 710;
const drawRenderers = new WeakMap();

function ensureDrawOverlayPanes(m) {
  if (!m) return;
  const tip = m.getPane('tooltipPane');
  if (tip) {
    tip.style.zIndex = String(DRAW_TIP_Z);
    tip.style.pointerEvents = 'none';
  }
  const pop = m.getPane('popupPane');
  if (pop) pop.style.zIndex = String(DRAW_POPUP_Z);
}

export function ensureDrawMarkPane(m) {
  if (!m) return null;
  if (!m.getPane(DRAW_MARK_PANE)) {
    const pane = m.createPane(DRAW_MARK_PANE);
    pane.style.zIndex = String(DRAW_MARK_Z);
  }
  ensureDrawOverlayPanes(m);
  return DRAW_MARK_PANE;
}

export function drawToolRenderer(m) {
  if (!m) return null;
  let renderer = drawRenderers.get(m);
  if (renderer) return renderer;
  if (!m.getPane(DRAW_TOOL_PANE)) {
    const pane = m.createPane(DRAW_TOOL_PANE);
    pane.style.zIndex = String(DRAW_TOOL_Z);
    pane.style.pointerEvents = 'none';
  }
  ensureDrawMarkPane(m);
  renderer = L.svg({ pane: DRAW_TOOL_PANE });
  drawRenderers.set(m, renderer);
  return renderer;
}

function addMeasureLabel(group, hostMap, latlng, color, label, ringLngLat, editing) {
  const btn = ringLngLat
    ? `<button type="button" class="measure-plan-btn" title="Quy hoạch sử dụng đất trong vùng đo, chuyển 4 cấp như bảng thửa">${ico('area')}Phân tích QH</button>`
    : '';
  const marker = L.marker(latlng, {
    interactive: false,
    keyboard: false,
    pane: ensureDrawMarkPane(hostMap),
    zIndexOffset: editing ? 700 : 0,
    icon: L.divIcon({
      className: `measure-label${editing ? ' measure-label-live' : ''}`,
      html: `<span style="border-color:${color};">${label}${btn}</span>`,
      iconSize: [0, 0]
    })
  }).addTo(group);
  const el = btn && marker.getElement();
  if (!el) return;
  L.DomEvent.disableClickPropagation(el);
  el.querySelector('.measure-plan-btn')?.addEventListener('click', () => {
    measurePlanApi().then(api => api.openMeasurePlan([...ringLngLat, ringLngLat[0]], hostMap));
  });
}

function paintMeasureShape(groups, pts, type, opt) {
  const lnglats = asLngLats(pts);
  if (!lnglats.length) return;
  const isArea = type === 'area';
  const isProfile = type === 'profile';
  const color = isArea ? '#f59e0b' : isProfile ? '#fb923c' : '#38bdf8';
  const latlngs = lnglats.map(([lng, lat]) => [lat, lng]);
  const label = measureText(type, pts);
  const item = opt.item || null;
  const editing = !!(item && measureLive?.item === item && measureLive.session.isEditing());
  const selected = !!(item && measureLive?.item === item);
  const min = isArea ? 3 : 2;
  const canPick = !isProfile && lnglats.length >= min;
  groups.forEach(({ group, map: hostMap }) => {
    const draw = { renderer: drawToolRenderer(hostMap), pane: DRAW_TOOL_PANE };
    latlngs.forEach(ll => L.circleMarker(ll, {
      radius: 4, color, fillColor: color, fillOpacity: 1, interactive: false, ...draw
    }).addTo(group));
    if (selected) {
      const halo = { color: '#ffffff', weight: isArea ? 8 : 10, opacity: 0.95, interactive: false, fill: false, ...draw };
      if (!isArea && latlngs.length >= 2) L.polyline(latlngs, halo).addTo(group);
      if (isArea && latlngs.length >= 3) L.polygon(latlngs, halo).addTo(group);
    }
    if (!isArea && latlngs.length >= 2) {
      const lineOpt = { color, weight: selected ? 5 : 3, interactive: false, ...draw };
      if (!isProfile) lineOpt.dashArray = '4,4';
      L.polyline(latlngs, lineOpt).addTo(group);
    }
    if (isArea && latlngs.length >= 3) {
      L.polygon(latlngs, {
        color, weight: selected ? 3 : 2, fillColor: color, fillOpacity: selected ? 0.28 : 0.2, interactive: false, ...draw
      }).addTo(group);
    }
    if (canPick) {
      const hitOpt = {
        color, weight: 18, opacity: 0, interactive: true, bubblingMouseEvents: false,
        className: isArea ? 'measure-hit measure-hit-area' : 'measure-hit', ...draw
      };
      // fillOpacity rất nhỏ: một số trình duyệt bỏ hit-test khi fill trong suốt hoàn toàn.
      if (isArea) { hitOpt.fillColor = color; hitOpt.fillOpacity = 0.01; }
      const hit = (isArea ? L.polygon(latlngs, hitOpt) : L.polyline(latlngs, hitOpt)).addTo(group);
      hit.on('click', (e) => onMeasureShapeClick(e, item, hostMap));
      hit.on('contextmenu', (e) => onMeasureShapeMenu(e, item, hostMap));
    }
    if (label) {
      addMeasureLabel(
        group, hostMap, latlngs[latlngs.length - 1], color, label,
        isArea && lnglats.length >= 3 ? lnglats : null, editing
      );
    }
  });
}

// Nét đang chấm và phép đo đã kết thúc. Nhãn số đo ở đỉnh cuối. Núm chỉnh nằm ở nhóm riêng.
function drawMeasure() {
  const groups = measureHosts();
  const hover = measureHover;
  const host = measureSnapHost;
  const draft = state.measurePoints;
  measureSnapMarks.forEach(dropSnapMarker);
  measureSnapMarks = [];
  groups.forEach(({ group }) => group.clearLayers());
  if (!measureLive?.session.isEditing()) dismissMeasurePlan();
  if (draft.length && state.activeMeasureType) paintMeasureShape(groups, draft, state.activeMeasureType, {});
  measureResults.forEach(item => paintMeasureShape(groups, item.pts, item.type, { item }));
  if (!draft.length && !measureResults.length) {
    measureHover = -1;
    notifyMeasure();
    return;
  }
  if (hover >= 0 && hover < draft.length) paintMeasureSnap(hover, host);
  else measureHover = -1;
  notifyMeasure();
}

// ============================ VẼ ĐIỂM HẠ TẦNG (TỐI ƯU CHO HÀNG NGHÌN ĐIỂM) ============================

function pointKey(p) {
  return `${p.scenario || 'HT'}|${p.id}|${p.lat}|${p.lng}|${isApproved(p.status) ? 1 : 0}|${p.planChange || ''}`;
}

function hasValidCoord(p) {
  return p.lat != null && p.lng != null && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
}

// Ranh lô đất CAD chỉ vẽ khi phóng to đủ gần (ở mức toàn thành phố hàng nghìn polygon vừa rối vừa nặng):
// từ PARCEL_MIN_ZOOM tô màu nền TT16, từ PARCEL_PATTERN_ZOOM (gần 1 lô cụ thể) tô hoa văn TT16.
// Chỉ bật ≤ FOCUS_PARCEL_MAX_GROUPS nhóm công trình (xem riêng 1 loại) thì lô ít: hiện từ FOCUS_PARCEL_MIN_ZOOM
// để thấy trọn các lô của nhóm đó trong phường
export const PARCEL_MIN_ZOOM = 15;
const FOCUS_PARCEL_MIN_ZOOM = 13;
const FOCUS_PARCEL_MAX_GROUPS = 3;
const PARCEL_PATTERN_ZOOM = TT16_PATTERN_ZOOM;

function parcelMinZoom(m, groups) {
  if (!m) return PARCEL_MIN_ZOOM;
  const on = Object.values(ICON_GROUP_KEYS).filter(k => groups[k] && m.hasLayer(groups[k])).length;
  return on > 0 && on <= FOCUS_PARCEL_MAX_GROUPS ? FOCUS_PARCEL_MIN_ZOOM : PARCEL_MIN_ZOOM;
}

// Zoom ≤ ngưỡng (mức toàn thành phố): mỗi phường 1 biểu đồ tròn số công trình theo loại thay cho icon chồng chéo.
// Zoom < PIE_CLICK_ZOOM mà khung nhìn có > PIE_ICON_LIMIT công trình (nhóm đang bật) cũng chuyển sang biểu đồ;
// từ PIE_CLICK_ZOOM trở lên luôn hiện icon/chấm để bấm biểu đồ (bay tới PIE_CLICK_ZOOM) không bị kẹt ở biểu đồ.
// Đang chọn 1 phường thì luôn hiện icon (phường rộng có thể vừa khung ở zoom thấp, 1 biểu đồ đơn lẻ không có ý nghĩa)
const PIE_MAX_ZOOM = 12;
const PIE_CLICK_ZOOM = 15;
const PIE_ICON_LIMIT = 200;
const PIE_MIN_PX = 22;
const PIE_MAX_PX = 46;
const PIE_SLICE_GAP_DEG = 1.6;
const PIE_GAP_COLOR = 'rgba(15, 23, 42, 0.85)';
// Zoom ≤ ngưỡng (thấy toàn bộ thành phố): gộp 40 biểu đồ phường thành 1 biểu đồ TP, làm nổi ranh giới thành phố
export const CITY_PIE_MAX_ZOOM = 10;
const CITY_PIE_PX = 64;
const CITY_OUTLINE_SIMPLIFY_DEG = 0.0004;

// Phường chứa điểm, ghi nhớ theo tọa độ (danh sách hiện trạng và quy hoạch dùng chung); đổi bộ ranh phường thì tính lại
const wardAtCache = new Map();
let wardAtSource = null;
export function wardNameAt(lat, lng) {
  if (wardAtSource !== state.wardLabelsList) {
    wardAtCache.clear();
    wardAtSource = state.wardLabelsList;
  }
  const key = `${lat},${lng}`;
  if (!wardAtCache.has(key)) wardAtCache.set(key, resolveWardNameFromCoords(Number(lat), Number(lng)));
  return wardAtCache.get(key);
}

function pieTooltipHtml(ward, counts, total, scenarioLabel, city) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([type, n]) => `
    <div class="ward-pie-row"><i style="background:${BUFFER_COLORS[type] || '#38bdf8'}"></i><span>${escapeHtml(infraLabels[type] || type)}</span><b>${fmtNum(n)}</b></div>`).join('');
  return `<div class="ward-pie-title">${escapeHtml(ward.name)}${scenarioLabel ? `<small>${scenarioLabel}</small>` : ''}</div>
    ${rows}<div class="ward-pie-total"><span>Tổng</span><b>${fmtNum(total)}</b></div>
    <div class="ward-pie-hint">Bấm để phóng to xem ${city ? 'từng phường/xã' : 'từng công trình'}</div>`;
}

// city = biểu đồ chung toàn thành phố: tên in hoa cỡ lớn, bấm vào phóng tới mức biểu đồ từng phường
function createWardPie(ward, counts, total, size, targetMap, scenarioLabel, city = false) {
  const entries = Object.entries(counts);
  // Vạch ngăn mảnh giữa các lát để phân biệt các màu gần nhau (cam/đỏ...)
  const gap = entries.length > 1 ? PIE_SLICE_GAP_DEG : 0;
  let acc = 0;
  const stops = entries.map(([type, n]) => {
    const from = acc;
    acc += (n / total) * 360;
    const color = BUFFER_COLORS[type] || '#38bdf8';
    const end = Math.max(from, acc - gap);
    return `${color} ${from.toFixed(2)}deg ${end.toFixed(2)}deg, ${PIE_GAP_COLOR} ${end.toFixed(2)}deg ${acc.toFixed(2)}deg`;
  }).join(', ');
  // Tâm biểu đồ đặt tại điểm sâu nhất trong ranh phường; tên phường gắn liền phía trên (nhãn rời bị ẩn ở chế độ này)
  const marker = L.marker([ward.lat, ward.lng], {
    icon: L.divIcon({
      className: `ward-pie-icon${city ? ' city-pie-icon' : ''}`,
      html: `<span class="ward-pie-name">${escapeHtml(city ? ward.name.toUpperCase() : ward.name)}</span><div class="ward-pie" style="width:${size}px;height:${size}px;background:conic-gradient(${stops})"><span>${total}</span></div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2]
    }),
    riseOnHover: true,
    bubblingMouseEvents: false
  });
  marker.bindTooltip(pieTooltipHtml(ward, counts, total, scenarioLabel, city), {
    direction: 'auto', offset: [size / 2 + 6, 0], className: 'ward-pie-tip', opacity: 1
  });
  marker.on('click', (e) => {
    if (passToolClick(targetMap, e, false)) return;
    if (city) targetMap.flyTo(CITY_CENTER, CITY_PIE_MAX_ZOOM + 1);
    else targetMap.flyTo([ward.lat, ward.lng], PIE_CLICK_ZOOM);
  });
  return marker;
}

// Ranh thành phố = các cạnh chỉ thuộc 1 phường (cạnh chung của 2 phường liền kề trùng đỉnh nên bị loại),
// nối thành các đường liên tục rồi giản lược; ~0,1 s so với vài giây nếu turf.union 40 phường.
// Tâm biểu đồ chung = trọng tâm các phường theo diện tích (rơi ra ngoài ranh thì lấy điểm đặt nhãn phường gần nhất)
let cityShape = null;
/** Ranh ngoài của một nhóm phường (mỗi đường [[lat, lng], ...]); dùng cho ranh TP và ranh vùng lõi QHC */
export function outerWardLines(wards) {
  const vkey = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  const edges = new Map();
  wards.forEach(w => {
    const g = w.geometry;
    if (!g) return;
    const polys = g.type === 'Polygon' ? [g.coordinates] : (g.type === 'MultiPolygon' ? g.coordinates : []);
    polys.forEach(poly => poly.forEach(ring => {
      for (let i = 0; i < ring.length - 1; i++) {
        const ka = vkey(ring[i]), kb = vkey(ring[i + 1]);
        if (ka === kb) continue;
        const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
        const e = edges.get(k);
        if (e) e.n++;
        else edges.set(k, { n: 1, a: ring[i], b: ring[i + 1], ka, kb });
      }
    }));
  });

  const outer = [...edges.values()].filter(e => e.n === 1);
  const adj = new Map();
  outer.forEach(e => {
    [e.ka, e.kb].forEach(k => { if (!adj.has(k)) adj.set(k, []); adj.get(k).push(e); });
  });
  const used = new Set();
  const walk = (k) => {
    const pts = [];
    for (;;) {
      const next = (adj.get(k) || []).find(e => !used.has(e));
      if (!next) return pts;
      used.add(next);
      const forward = next.ka === k;
      pts.push(forward ? next.b : next.a);
      k = forward ? next.kb : next.ka;
    }
  };
  const lines = [];
  outer.forEach(start => {
    if (used.has(start)) return;
    used.add(start);
    const ahead = walk(start.kb);
    const behind = walk(start.ka).reverse();
    const coords = [...behind, start.a, start.b, ...ahead];
    const simple = coords.length > 2
      ? turf.simplify(turf.lineString(coords), { tolerance: CITY_OUTLINE_SIMPLIFY_DEG }).geometry.coordinates
      : coords;
    lines.push(simple.map(([lng, lat]) => [lat, lng]));
  });
  return lines;
}

function cityShapeOf(wards) {
  if (cityShape && cityShape.source === wards) return cityShape;
  let sx = 0, sy = 0, sa = 0;
  wards.forEach(w => {
    if (!w.geometry) return;
    try {
      const area = geodesicAreaM2(w.geometry);
      const [x, y] = turf.centroid(w.geometry).geometry.coordinates;
      sx += x * area; sy += y * area; sa += area;
    } catch (e) { /* hình học lỗi: bỏ qua khi tính tâm */ }
  });
  const lines = cityOutlineLines();

  let center = sa ? { lat: sy / sa, lng: sx / sa } : { lat: CITY_CENTER[0], lng: CITY_CENTER[1] };
  if (!wardNameAt(center.lat, center.lng)) {
    const near = wards.filter(w => w.lat != null && w.lng != null)
      .sort((a, b) => ((a.lat - center.lat) ** 2 + (a.lng - center.lng) ** 2) - ((b.lat - center.lat) ** 2 + (b.lng - center.lng) ** 2))[0];
    if (near) center = { lat: near.lat, lng: near.lng };
  }
  cityShape = { source: wards, lines, center };
  return cityShape;
}

// Quầng vàng chỉ của vành thành phố. Cạnh nội bộ không đi qua hàm này.
function cityOutlineLines() {
  const pack = getWardDraw();
  return pack && pack.outer ? pack.outer : [];
}

// Ranh TP nổi bật: nét trắng trên quầng vàng nhấp nháy (SVG riêng để tạo hiệu ứng CSS; bản đồ chính vẽ canvas)
function createCityOutline(lines, renderer) {
  return L.layerGroup([
    L.polyline(lines, { renderer, className: 'city-outline-glow', color: '#facc15', weight: 11, opacity: 0.45, interactive: false }),
    L.polyline(lines, { renderer, className: 'city-outline-line', color: '#ffffff', weight: 2.4, opacity: 1, interactive: false })
  ]);
}

// Quầng vàng chỉ trên vành ngoài thành phố. Cạnh nội bộ giữ một nét mảnh, kể cả khi không ở QHC 1/25.000.
const cityEdgeOwned = new WeakSet();
const cityEdgeLayer = new WeakMap();
const cityOutlineRenderers = new WeakMap();

function qhc25BoundaryOn(m) {
  if (!m) return false;
  if (isLevelPair()) return sideOf(m) === 'qhc25';
  if (getLevel() !== 'qhc25') return false;
  if (getViewMode() === 'HT' && !isSplitOn()) return false;
  if (isSplitOn()) return m === planMap;
  return m === planMap || m === map;
}

function cityEdgeGlowOn(m) {
  return !!m && cityEdgeOwned.has(m) && qhc25BoundaryOn(m);
}

function cityRendererOf(m) {
  let renderer = cityOutlineRenderers.get(m);
  if (!renderer) cityOutlineRenderers.set(m, renderer = L.svg({ padding: 0.5 }));
  return renderer;
}

function paintWardGroup(group, host) {
  if (!group || !host) return;
  const on = qhc25BoundaryOn(host);
  const prev = cityEdgeLayer.get(host);
  if (prev) {
    group.removeLayer(prev);
    prev.remove();
    cityEdgeLayer.delete(host);
  }
  group.eachLayer(layer => {
    const role = layer.options && layer.options.wardRole;
    if (role === 'outline') layer.setStyle(WARD_BOUNDARY_OUTLINE_STYLE);
    else if (role === 'line') layer.setStyle(WARD_BOUNDARY_LINE_STYLE);
  });
  if (!on) { cityEdgeOwned.delete(host); return; }
  const lines = cityOutlineLines();
  if (!lines.length) { cityEdgeOwned.delete(host); return; }
  const outline = createCityOutline(lines, cityRendererOf(host));
  outline.options.wardRole = 'city';
  group.addLayer(outline);
  cityEdgeLayer.set(host, outline);
  cityEdgeOwned.add(host);
}

function syncWardBoundaryPaint() {
  if (map) paintWardGroup(layers.boundary, map);
  if (planMap) paintWardGroup(planLayers.boundary, planMap);
  try { leftRenderer.refreshPoints(); } catch (err) { /* renderer chưa sẵn */ }
  try { planRenderer.refreshPoints(); } catch (err) { /* bản đồ quy hoạch chưa mở */ }
}

// Bản đồ quy hoạch ưu tiên ranh QH, chưa có thì dùng ranh hiện trạng của cùng công trình → { geometry, layer }
function parcelFor(p) {
  const parcels = state.cadParcels;
  if (!parcels.size) return null;
  if (p.scenario === 'QH') return parcels.get(`QH|${p.id}`) || parcels.get(`HT|${p.id}`) || null;
  return parcels.get(`HT|${p.id}`) || null;
}

function parcelStyle(entry, detailed) {
  const p = entry.point;
  return tt16ParcelStyle(layerType(p), entry.parcel.layer, { scenario: p.scenario, detailed, approved: isApproved(p.status), name: p.name });
}

// Khoảng cách tiếp cận từ vị trí tra cứu tới công trình đích của tuyến (id → chữ), xóa cùng kết quả tra cứu
const accessNotes = new Map();

// Tên công trình bám theo con trỏ khi rê lên icon / chấm / ranh lô (chưa bấm)
function bindNameTip(layer, p) {
  layer.bindTooltip(() => {
    const note = accessNotes.get(p.id);
    return `${escapeHtml(p.name || '')}${note ? ` <span class="tip-note">(${escapeHtml(note)})</span>` : ''}`;
  }, { sticky: true, direction: 'top', offset: [0, -10], className: 'dot-tip' });
}

// Bật lớp Đồ án quy hoạch: lô của đồ án đang ẩn không vẽ; đồ án đã tải file thì lô do lớp Quy hoạch vẽ (redrawLands)
// khi bật "Lô hạ tầng trong đồ án", còn lại vẽ cùng marker theo 14 nhóm.
// Lô không thuộc đồ án nào (hoặc lớp Đồ án tắt) theo nút chung "Ranh lô theo lớp công trình"
function parcelShown(project, file) {
  const level = getLevel();
  const detailScale = level === 'qhpk' || level === 'qhct' || level === 'qhc10';
  if (file && state.showProjectInfra && state.projectInfraFiles.has(file) && projectLotsDrawn(file)) return false;
  if (project && (state.showProjects || detailScale)) {
    if (detailScale) return projectLotsDrawn(project);
    return lotShown(project);
  }
  return state.showParcels;
}

function createParcelShape(entry, targetMap, detailed) {
  const p = entry.point;
  entry.parcel = parcelFor(p);
  if (!entry.parcel || !parcelShown(p.tenQH, entry.parcel.file)) return null;
  const shape = L.geoJSON(entry.parcel.geometry, {
    style: parcelStyle(entry, detailed),
    bubblingMouseEvents: false
  });
  bindLotHover(shape);
  bindNameTip(shape, p);
  shape.on('click', (e) => {
    if (passToolClick(targetMap, e)) return;
    onPointClick(entry.point, targetMap, entry.parcel?.geometry || null);
  });
  return shape;
}

const ICON_SIZE = [26, 32];
const ICON_ANCHOR = [11, 26];
const DOT_HIT_PX = 8;

function createPointMarker(entry, mode, targetMap) {
  const p = entry.point;
  const approved = isApproved(p.status);
  // Chỉ đánh dấu trên bản đồ quy hoạch các điểm khác hiện trạng (mới/mở rộng/thu hẹp)
  const planInfo = p.scenario === 'QH' ? PLAN_CHANGE_INFO[p.planChange] : null;
  let marker;
  if (mode === 'icon') {
    const files = ICON_FILES[layerType(p)] || ICON_FILES["1-CV"];
    const iconUrl = `./icons/${approved ? files.approved : files.pending}`;
    const badgeHtml = planInfo ? `<span class="plan-badge" title="${planInfo.label}"></span>` : '';
    marker = L.marker([p.lat, p.lng], {
      icon: L.divIcon({
        className: 'custom-infra-icon-png',
        html: `${badgeHtml}<img src="${iconUrl}" alt="" style="position: relative; width: 22px; height: 27px; filter: drop-shadow(0px 2px 3px rgba(0,0,0,0.5));" />`,
        iconSize: ICON_SIZE,
        iconAnchor: ICON_ANCHOR
      })
    });
  } else {
    // Viền trắng để chấm nổi trên ảnh vệ tinh; điểm quy hoạch khác hiện trạng viền cyan như chấm biến động của icon
    marker = L.circleMarker([p.lat, p.lng], {
      radius: 5,
      weight: planInfo ? 2.5 : 1.5,
      color: planInfo ? PLAN_MARK_COLOR : '#ffffff',
      fillColor: approved ? (BUFFER_COLORS[layerType(p)] || '#38bdf8') : '#f87171',
      fillOpacity: 1,
      bubblingMouseEvents: false
    });
  }
  bindNameTip(marker, p);
  marker.on('click', (e) => {
    if (passToolClick(targetMap, e, false)) return;
    onPointClick(entry.point, targetMap);
  });
  return marker;
}

// Vùng phủ cùng loại chồng nhau không đậm thêm: nền tô đặc trên pane riêng của từng loại × trạng thái duyệt,
// độ trong suốt đặt cho cả pane (vùng hợp mờ đều); viền nét đứt vẽ riêng trên canvas chung
const BUFFER_FILL_Z = 390;
const BUFFER_VIEW_PAD = 0.25;
const M_PER_DEG_LAT = 111320;
const bufferFillRenderers = new WeakMap();

function bufferFillRenderer(m, key, approved, opacity) {
  let byPane = bufferFillRenderers.get(m);
  if (!byPane) bufferFillRenderers.set(m, byPane = new Map());
  const name = `bufFill-${key}-${approved ? 'a' : 'p'}`;
  if (!byPane.has(name)) {
    const pane = m.getPane(name) || m.createPane(name);
    pane.style.zIndex = BUFFER_FILL_Z;
    pane.style.pointerEvents = 'none';
    byPane.set(name, L.canvas({ pane: name }));
  }
  m.getPane(name).style.opacity = String(opacity);
  return byPane.get(name);
}

/**
 * Bộ vẽ cho 1 bản đồ:
 * - Chỉ tạo marker cho điểm nằm trong khung nhìn (nới 25%), khi kéo/zoom chỉ thêm/bớt phần chênh lệch.
 * - Nhiều điểm trong khung nhìn (> ICON_MAX_VISIBLE) thì chuyển sang chấm tròn canvas thay cho icon DOM.
 * - Buffer (chỉ hiển thị, không dùng cho heatmap / độ phủ) vẽ bằng L.circle trên canvas, chỉ dựng cho nhóm đang bật và
 *   vòng tròn chạm khung nhìn (nới 25%); kéo/zoom chỉ thêm/bớt phần chênh lệch như marker.
 * - Ranh lô CAD (nếu có) vẽ cùng nhóm với marker nên bật/tắt theo loại hạ tầng và lọc phường như icon.
 * - Zoom ≤ PIE_MAX_ZOOM, hoặc zoom < PIE_CLICK_ZOOM mà khung nhìn > PIE_ICON_LIMIT công trình: bỏ marker,
 *   mỗi phường 1 biểu đồ tròn đếm theo các loại đang bật.
 */
function createRenderer(getMap, groups, isActive, scenarioLabel) {
  let list = [];
  let listSeq = 0;
  let mode = null;
  let parcelsOn = false;
  let parcelDetail = false;
  let pieKey = null;
  const rendered = new Map();
  const bufferEntries = new Map(); // nhóm buffer → Map(pointKey → [vòng tô, vòng viền])
  const pieGroup = L.layerGroup();
  const outlineRenderer = L.svg({ padding: 0.3 });
  let outlineLayer = null;
  // Công trình trong phạm vi phục vụ của công trình đang chọn (pointKey); null = không chọn
  let selKeys = null;
  const markSel = (entry, key) => {
    const el = entry.marker.getElement && entry.marker.getElement();
    if (el) el.classList.toggle('sel-in', !!selKeys && selKeys.has(key));
  };

  const showCityOutline = (m, on) => {
    m.getContainer().classList.toggle('city-pie-mode', !!on);
    if (!on || cityEdgeGlowOn(m)) { outlineLayer?.remove(); return; }
    const shape = cityShapeOf(state.wardLabelsList);
    if (!outlineLayer || outlineLayer.source !== shape) {
      outlineLayer?.remove();
      outlineLayer = createCityOutline(shape.lines, outlineRenderer);
      outlineLayer.source = shape;
    }
    if (!m.hasLayer(outlineLayer)) outlineLayer.addTo(m);
  };

  const clearPies = () => {
    pieGroup.clearLayers();
    pieGroup.remove();
    pieKey = null;
    const m = getMap();
    if (m) showCityOutline(m, false);
  };

  /** @returns {boolean} true khi đã vẽ ít nhất một pie (mới gắn ward-pie-mode; pie rỗng không được ẩn tem Aa). */
  function renderPies(m) {
    const cityPie = m.getZoom() <= CITY_PIE_MAX_ZOOM;
    showCityOutline(m, cityPie);
    const activeTypes = Object.keys(ICON_GROUP_KEYS).filter(t => m.hasLayer(groups[ICON_GROUP_KEYS[t]]));
    const label = scenarioLabel();
    const key = `${listSeq}|${activeTypes.join(',')}|${state.wardLabelsList.length}|${label}|${cityPie}`;
    if (!m.hasLayer(pieGroup)) pieGroup.addTo(m);
    if (key === pieKey) return pieGroup.getLayers().length > 0;
    pieKey = key;
    pieGroup.clearLayers();

    const active = new Set(activeTypes);
    const byWard = new Map();
    list.forEach(p => {
      const type = layerType(p);
      if (!active.has(type) || !ntPointVisible(p)) return;
      const name = wardNameAt(p.lat, p.lng);
      if (!name) return;
      const counts = byWard.get(name) || {};
      counts[type] = (counts[type] || 0) + 1;
      byWard.set(name, counts);
    });
    const orderedOf = (counts) => Object.fromEntries(Object.keys(ICON_GROUP_KEYS).filter(t => counts[t]).map(t => [t, counts[t]]));
    if (cityPie) {
      const cityCounts = {};
      byWard.forEach(counts => Object.entries(counts).forEach(([t, n]) => { cityCounts[t] = (cityCounts[t] || 0) + n; }));
      const total = Object.values(cityCounts).reduce((s, n) => s + n, 0);
      if (!total) return false;
      const { center } = cityShapeOf(state.wardLabelsList);
      pieGroup.addLayer(createWardPie({ name: CITY_NAME, ...center }, orderedOf(cityCounts), total, CITY_PIE_PX, m, label, true));
      return true;
    }
    const totals = new Map([...byWard].map(([name, counts]) => [name, Object.values(counts).reduce((s, n) => s + n, 0)]));
    const maxTotal = Math.max(1, ...totals.values());
    state.wardLabelsList.forEach(ward => {
      const counts = byWard.get(ward.name);
      if (!counts || ward.lat == null || ward.lng == null) return;
      const total = totals.get(ward.name);
      const size = Math.round(PIE_MIN_PX + (PIE_MAX_PX - PIE_MIN_PX) * Math.sqrt(total / maxTotal));
      pieGroup.addLayer(createWardPie(ward, orderedOf(counts), total, size, m, label));
    });
    return pieGroup.getLayers().length > 0;
  }

  const removeEntry = (entry) => {
    entry.group.removeLayer(entry.marker);
    if (entry.shape) entry.group.removeLayer(entry.shape);
  };

  const clearPoints = () => {
    rendered.forEach(removeEntry);
    rendered.clear();
  };

  function refreshPoints() {
    const m = getMap();
    if (!m || !isActive()) return;
    const wardSelected = state.selectedWard && state.selectedWard !== CITY_NAME;
    // Nhóm đang tắt: không dựng marker và không tính vào ngưỡng PIE_ICON_LIMIT / ICON_MAX_VISIBLE (bật lại lớp sẽ gọi refreshPoints)
    const groupOf = (p) => groups[ICON_GROUP_KEYS[layerType(p)]] || groups.c9;
    const shown = (p) => m.hasLayer(groupOf(p)) && ntPointVisible(p);
    const tooMany = () => {
      const view = m.getBounds();
      let n = 0;
      return list.some(p => view.contains([p.lat, p.lng]) && shown(p) && ++n > PIE_ICON_LIMIT);
    };
    const zoom = m.getZoom();
    const pieZoom = zoom <= PIE_MAX_ZOOM || (zoom < PIE_CLICK_ZOOM && tooMany());
    // Chỉ gắn ward-pie-mode khi có pie thật. Zoom thành phố trên trục A (không lớp HTXH) từng để
    // pie rỗng + class này → CSS ẩn .ward-label-text trong khi nền tô ĐVHC/đô thị vẫn hiện.
    if (pieZoom && !wardSelected && state.wardLabelsList.some(w => w.geometry)) {
      if (renderPies(m)) {
        if (mode !== 'pie') {
          clearPoints();
          mode = 'pie';
          parcelsOn = false;
        }
        m.getContainer().classList.add('ward-pie-mode');
        return;
      }
      // renderPies có thể đã add pieGroup / outline rồi trả false — gỡ sạch.
      clearPies();
      m.getContainer().classList.remove('ward-pie-mode');
    } else if (mode === 'pie') {
      clearPies();
      m.getContainer().classList.remove('ward-pie-mode');
    }
    const bounds = m.getBounds().pad(0.25);
    const visible = list.filter(p => bounds.contains([p.lat, p.lng]) && shown(p));
    const nextMode = visible.length <= ICON_MAX_VISIBLE ? 'icon' : 'dot';
    // Ranh lô vẽ cùng marker trong nhóm công trình nên bật lớp nào hiện lô lớp đó; bản đồ quy hoạch lấy lô QH (parcelFor)
    const wantParcels = state.cadParcels.size > 0
      && ((state.showParcels && zoom >= parcelMinZoom(m, groups)) || (state.showProjects && zoom >= PARCEL_MIN_ZOOM));
    const detail = tt16Detailed(m.getZoom());
    if (nextMode !== mode || wantParcels !== parcelsOn) {
      clearPoints();
      mode = nextMode;
      parcelsOn = wantParcels;
    }
    // Qua ngưỡng hoa văn: chỉ đổi kiểu tô của ranh lô đang vẽ, giữ nguyên marker
    if (detail !== parcelDetail) {
      parcelDetail = detail;
      rendered.forEach(entry => { if (entry.shape) entry.shape.setStyle(parcelStyle(entry, detail)); });
    }

    const wanted = new Map();
    visible.forEach(p => wanted.set(pointKey(p), p));
    rendered.forEach((entry, key) => {
      if (wanted.has(key)) return;
      removeEntry(entry);
      rendered.delete(key);
    });
    wanted.forEach((p, key) => {
      const existing = rendered.get(key);
      if (existing) {
        existing.point = p;
        return;
      }
      const entry = { point: p, group: groupOf(p) };
      entry.shape = parcelsOn ? createParcelShape(entry, m, parcelDetail) : null;
      if (entry.shape) entry.group.addLayer(entry.shape);
      entry.marker = createPointMarker(entry, mode, m);
      entry.group.addLayer(entry.marker);
      if (selKeys) markSel(entry, key);
      rendered.set(key, entry);
    });
  }

  function highlight(keys) {
    selKeys = keys;
    rendered.forEach(markSel);
  }

  // Tem đang vẽ có khung (icon) / chấm chứa điểm pixel pt; nhiều tem chồng nhau lấy tem gần tâm nhất
  function pickAt(pt, m) {
    if (mode !== 'icon' && mode !== 'dot') return null;
    const cy = mode === 'icon' ? ICON_SIZE[1] / 2 - ICON_ANCHOR[1] : 0;
    let best = null;
    let bestD = Infinity;
    rendered.forEach(entry => {
      if (!m.hasLayer(entry.marker)) return;
      const p = m.latLngToContainerPoint(entry.marker.getLatLng());
      const dx = pt.x - p.x;
      const dy = pt.y - p.y;
      const hit = mode === 'icon'
        ? dx >= -ICON_ANCHOR[0] && dx <= ICON_SIZE[0] - ICON_ANCHOR[0] && dy >= -ICON_ANCHOR[1] && dy <= ICON_SIZE[1] - ICON_ANCHOR[1]
        : dx * dx + dy * dy <= DOT_HIT_PX * DOT_HIT_PX;
      const d = dx * dx + (dy - cy) * (dy - cy);
      if (hit && d < bestD) { best = entry; bestD = d; }
    });
    return best;
  }

  // Vẽ lại toàn bộ marker + ranh lô (dữ liệu ranh vừa tải hoặc bật/tắt lớp ranh)
  function reset() {
    clearPoints();
    if (mode === 'pie') {
      clearPies();
      getMap()?.getContainer().classList.remove('ward-pie-mode');
    }
    mode = null;
    pieKey = null;
    refreshPoints();
  }

  function syncBuffer(key, m, view) {
    const group = groups[key];
    const type = BUFFER_TYPE_BY_KEY[key];
    let entries = bufferEntries.get(key);
    if (!entries) bufferEntries.set(key, entries = new Map());
    const south = view.getSouth(), north = view.getNorth(), west = view.getWest(), east = view.getEast();
    const wanted = new Map();
    list.forEach(p => {
      if (layerType(p) !== type || !ntPointVisible(p)) return;
      const approved = isApproved(p.status);
      if (type === "12-CSD" && !approved) return;
      const radius = effectiveRadius(p);
      if (!(radius > 0)) return;
      const dLat = radius / M_PER_DEG_LAT;
      const dLng = dLat / Math.max(0.1, Math.cos(p.lat * Math.PI / 180));
      if (p.lat + dLat < south || p.lat - dLat > north || p.lng + dLng < west || p.lng - dLng > east) return;
      wanted.set(pointKey(p), { p, radius, approved });
    });
    entries.forEach((circles, k) => {
      if (wanted.has(k)) return;
      circles.forEach(c => group.removeLayer(c));
      entries.delete(k);
    });
    wanted.forEach(({ p, radius, approved }, k) => {
      if (entries.has(k)) return;
      const { fillColor, fillOpacity, ...stroke } = getBufferStyle(type, approved);
      const renderer = bufferFillRenderer(m, key, approved, fillOpacity);
      const circles = [
        L.circle([p.lat, p.lng], { radius, renderer, stroke: false, fillColor, fillOpacity: 1, interactive: false }),
        L.circle([p.lat, p.lng], { radius, ...stroke, fill: false, interactive: false })
      ];
      circles.forEach(c => group.addLayer(c));
      entries.set(k, circles);
    });
  }

  function refreshBuffers() {
    const m = getMap();
    if (!m || !isActive()) return;
    const view = m.getBounds().pad(BUFFER_VIEW_PAD);
    Object.values(BUFFER_KEYS).forEach(key => {
      if (m.hasLayer(groups[key])) syncBuffer(key, m, view);
    });
  }

  // Dữ liệu / bán kính giả lập đổi: bỏ hết vòng tròn đã dựng (cùng pointKey có thể đã đổi bán kính)
  function invalidateBuffers() {
    bufferEntries.clear();
    Object.values(BUFFER_KEYS).forEach(key => groups[key].clearLayers());
    refreshBuffers();
  }

  function setList(next) {
    list = next.filter(hasValidCoord);
    listSeq++;
    refreshPoints();
    invalidateBuffers();
  }

  return { setList, refreshPoints, refreshBuffers, invalidateBuffers, reset, highlight, pickAt };
}

const leftRenderer = createRenderer(() => map, layers, () => true, () => (isCompareOn() ? 'Hiện trạng' : ''));
const planRenderer = createRenderer(() => planMap, planLayers, () => isCompareOn(), () => 'Quy hoạch');

/** Click bản đồ trúng tem công trình (sự kiện lọt xuống nền do lớp khác đè) → mở công trình như bấm tem, true */
export function infraClickAt(e, targetMap) {
  const renderer = targetMap === map ? leftRenderer : targetMap === planMap ? planRenderer : null;
  const entry = renderer && e?.containerPoint ? renderer.pickAt(e.containerPoint, targetMap) : null;
  if (!entry) return false;
  onPointClick(entry.point, targetMap);
  return true;
}

// Diện tích theo phường đang chọn: lô vắt ranh đã tách (wardParts) chỉ tính phần nằm trong phường — trừ mảnh phường khác
// khỏi công trình trong phường, cộng mảnh nằm trong phường của công trình phường khác. partKey: 'sizeHT' / 'sizeQH'
function wardAreaList(fullList, filtered, partKey) {
  if (filtered === fullList || reviewScope) return filtered;
  const wardInfo = state.wardLabelsList.find(w => w.name === state.selectedWard);
  if (!wardInfo || !wardInfo.geometry) return filtered;
  const partSize = (pt) => Number(pt[partKey]) || 0;
  const inWard = (pt) => isPointInWard(Number(pt.lat), Number(pt.lng), wardInfo);
  const own = new Set(filtered);
  const out = filtered.map(it => (it.wardParts
    ? { ...it, size: Math.max(0, (Number(it.size) || 0) - it.wardParts.reduce((s, pt) => s + (inWard(pt) ? 0 : partSize(pt)), 0)) }
    : it));
  fullList.forEach(it => {
    if (!it.wardParts || own.has(it)) return;
    it.wardParts.forEach(pt => { if (partSize(pt) > 0 && inWard(pt)) out.push({ ...it, size: partSize(pt) }); });
  });
  return out;
}

export function renderGroupedPoints() {
  // MapLibre không có L.map: vẫn cập nhật pie / số lượng panel dưới; bỏ marker Leaflet.
  const sourceList = getWardFilteredList(state.rawDataList);
  const planFull = getPlanScenarioList();
  const planList = getWardFilteredList(planFull);
  updateInfraPieChart(sourceList, planList, {
    ht: wardAreaList(state.rawDataList, sourceList, 'sizeHT'),
    qh: wardAreaList(planFull, planList, 'sizeQH')
  });
  if (!map) return;
  const leftList = isLevelPair() ? infraListFor(sideOf(map), sourceList, planList) : sourceList;
  const rightList = isLevelPair() ? infraListFor(sideOf(planMap), sourceList, planList) : planList;
  leftRenderer.setList(leftList);
  planRenderer.setList(rightList);
  if (state.projectInfraLots.length || state.landParcels.length) redrawLands();
  holdPlanChrome();
}

// Bán kính buffer chung đổi: chỉ vẽ lại vùng phủ, không phải dựng lại marker
export function refreshBuffers() {
  leftRenderer.invalidateBuffers();
  planRenderer.invalidateBuffers();
}

// ============================ RANH LÔ ĐẤT CAD ============================

function redrawParcels() {
  leftRenderer.reset();
  planRenderer.reset();
}

/** Tải danh mục đồ án (index.json, không tải lô). Lô từng đồ án tải khi phóng tới / vào khung nhìn. */
export async function loadCadParcels() {
  try {
    await loadCatalog();
  } catch (err) {
    console.warn('Không tải được danh mục đồ án:', err);
    return;
  }
  composeNow();
  redrawParcels();
  redrawLands();
  document.dispatchEvent(new CustomEvent('cadparcels:loaded'));
  scheduleLots();
}

/** Lớp Đồ án quy hoạch đổi (bật/tắt, ẩn 1 đồ án, qua ngưỡng zoom): vẽ lại ranh lô công trình và lô đất */
export function refreshProjectLots() {
  composeNow();
  redrawParcels();
  redrawLands();
  scheduleLots();
}

/** Bấm phóng tới: tải file đồ án đó rồi mới vẽ lô */
export function focusProjectLots(name) {
  return focusProject(name);
}

export function setParcelsVisible(on) {
  state.showParcels = !!on;
  redrawParcels();
  scheduleLots();
}

// ============================ RANH ĐẤT ĐỒ ÁN (SHEET DXF-NN) ============================
// Đất ngoài 13 nhóm hạ tầng, viền màu theo loại đất. Không so sánh: bản đồ chính vẽ cả HT và QH (QH nét đứt);
// đang so sánh: bản đồ hiện trạng vẽ HT, bản đồ quy hoạch vẽ QH
const landGroups = new Map();
// Ranh projectOutlinePane = 405; hatch overlap = 430; lô phải trên cả hai, dưới glow 445.
export const PROJECT_LOT_PANE = 'projectLotPane';
const PROJECT_LOT_Z = 440;
const reviewLotActive = new WeakMap();

function ensureProjectLotPane(m) {
  let pane = m.getPane(PROJECT_LOT_PANE);
  if (!pane) {
    pane = m.createPane(PROJECT_LOT_PANE);
  }
  pane.style.zIndex = String(PROJECT_LOT_Z);
  return pane;
}

/** Bật PE projectLotPane khi có lô (mapEngine hoặc projectReview); tắt khi rỗng để không che ranh (z 405). */
function syncProjectLotPointer(m) {
  if (!m) return;
  const pane = ensureProjectLotPane(m);
  const hasLand = (landGroups.get(m)?.getLayers()?.length || 0) > 0;
  const active = hasLand || !!reviewLotActive.get(m);
  // 'auto' chứ không xóa style: canvas tạo lúc pane đang none sẽ kế thừa none và không nhận click.
  const pe = active ? 'auto' : 'none';
  pane.style.pointerEvents = pe;
  const canvas = landRenderers.get(m)?._container;
  if (canvas) canvas.style.pointerEvents = pe;
}

export function setReviewLotActive(m, active) {
  if (!m) return;
  reviewLotActive.set(m, !!active);
  syncProjectLotPointer(m);
}

// Tên lô từ file đồ án dạng "<layer> <mã lô> – <đồ án> #<stt>": rút còn mã lô; tên Admin đã sửa giữ nguyên
export function landCode(p) {
  let t = String(p.name || '').trim();
  if (p.layer && t.startsWith(p.layer)) t = t.slice(p.layer.length);
  const tail = p.file ? t.lastIndexOf(` – ${p.file}`) : -1;
  if (tail >= 0) t = t.slice(0, tail);
  return t.trim();
}

const LAND_STAGE_LABELS = { QHDD: 'QH đợt đầu', QHDH: 'QH dài hạn' };

function lotStatsHtml(plan) {
  return limitsHtml(plan);
}

function catalogEntry(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  return (state.projectCatalog || []).find(x => x && (x.tenQH === n || x.name === n)) || null;
}

function areaSpecHtml(text, note, noteColor) {
  if (!text) return '';
  const extra = note ? `<em class="lp-spec-note"${noteColor ? ` style="color:${noteColor}"` : ''}>${note}</em>` : '';
  return `<div class="lp-spec"><span class="lp-spec-k">Diện tích</span><b>${text}</b>${extra}</div>`;
}

function metaRow(label, valueHtml, cls = '') {
  return `<div class="pp-row${cls ? ` ${cls}` : ''}"><span>${label}</span><b>${valueHtml}</b></div>`;
}


let fillLotBuildup = () => {};
/** Gắn nút kiểm tra mật độ. Phép tính và tải dấu chân chỉ chạy khi bấm nút. */
export function setLotBuildup(fn) { fillLotBuildup = typeof fn === 'function' ? fn : () => {}; }

// Nhà tang lễ / hỏa táng và nghĩa trang cùng lớp 11-NT; hai ô trên panel lọc lúc vẽ, không tải thêm.
function ntPointVisible(p) {
  if (layerType(p) !== '11-NT') return true;
  const kind = ntKindOf(p);
  const funeral = kind === 'funeral' || kind === 'crematorium';
  const box = document.getElementById(funeral ? 'chk_nt_funeral' : 'chk_nt_grave');
  return !box || box.checked;
}

const LAND_LEVEL_EYEBROW = {
  QHC: 'Quy hoạch chung',
  QHPK: 'Quy hoạch phân khu',
  QHCT: 'Quy hoạch chi tiết'
};

function landPopupHtml(p, opts) {
  const facility = opts?.facility || null;
  // QH756: mã tỉnh (ONT, RPH…), không map sang TT16.
  const provincial = p.pickLevel === 'qh756';
  const key = provincial ? null : (landPatternKey(p.layer, p.name || p.lotCode) || (facility ? infraStyleKey(layerType(facility), p.layer, facility.name) : null));
  const style = key && TT16_STYLES[key];
  // Cùng lotTypeLabel với % thửa / đo diện tích / chép cite — không gom LAND_RULES.
  const type = lotBannerLandUse(p);
  const code = lotSymbol(facility ? (facility.name || p.name) : (p.name || landCode(p)), p.lotCode || facility?.lotCode);
  const tone = (style && style.color) || p.fillColor || landColor(p.layer) || '#94a3b8';
  const swatch = tt16SwatchCss(key, 0.6) || `background:${tone};`;
  const stage = LAND_STAGE_LABELS[String(p.layer || '').toUpperCase().split(/[_\s]/)[0]];
  // Badge chỉ khi khác eyebrow: Hiện trạng hoặc giai đoạn đợt đầu/dài hạn — không lặp «Quy hoạch».
  const phase = p.phase === 'QH' ? (stage || '') : 'Hiện trạng';
  // Eyebrow = «Lô đất ký hiệu CC.B-02»; thiếu mã mới hiện cấp QH. QH756: cấp «QH756».
  const eyebrow = lotEyebrowLabel(
    code,
    provincial ? 'QH756' : (LAND_LEVEL_EYEBROW[planLevelOf(p.file || facility?.tenQH)] || 'Quy hoạch')
  );
  const place = placeField(p.ward || facility?.ward);
  const projectFile = p.file || facility?.tenQH || '';
  const entry = opts?.hideProject ? null : catalogEntry(projectFile);
  const areaM2 = Number(p.area) || Number(facility?.size) || 0;
  const areaText = areaM2 > 0
    ? (provincial
      ? `${(areaM2 / 10000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ha`
      : formatPlanArea(areaM2, isQhcLot(p)))
    : '';
  const stamp = p.stampArea && areaM2 && Math.abs(p.stampArea - areaM2) / areaM2 > 0.1
    ? `<div class="lp-spec"><span class="lp-spec-k">Diện tích trên tem</span><b>${fmtNum(Math.round(p.stampArea))} m²</b></div>` : '';
  const ntKind = facility && facility.type === '11-NT' ? ntKindOf(facility) : null;
  const itemRadius = facility ? effectiveRadius(facility) : 0;
  const noZone = facility ? !(itemRadius > 0) : false;
  const radiusLabel = facility
    ? (facility.type === '13-BUS' ? 'Phạm vi đi bộ' : ntKind ? 'Khoảng cách an toàn' : 'Bán kính phục vụ')
    : '';
  const radiusRef = facility
    ? (facility.type === '13-BUS' ? 'Mục 2.8.3.3' : facility.type === '10-PCCC' ? 'Mục 2.5.13.1' : ntKind ? 'Bảng 23' : '')
    : '';
  const radiusText = facility
    ? (noZone ? 'không quy định' : `${fmtNum(itemRadius)} m`)
    : '';
  const radiusTip = facility && radiusRef ? `${radiusLabel} theo QCVN 01:2026/BXD (${radiusRef})` : radiusLabel;
  // Không dòng Đồ án: tên đã hiện ở brief phía trên.
  // QH756: loại đất chỉ ở dải banner (không lặp metaRow).
  const rows = [
    place.name ? metaRow(place.label, escapeHtml(place.name)) : '',
    facility && radiusText
      ? metaRow(radiusLabel, `<b class="c-cyan" title="${escapeHtml(radiusTip)}">${escapeHtml(radiusText)}</b>${radiusRef ? ` <span class="pp-sub">(${escapeHtml(radiusRef)})</span>` : ''}`)
      : ''
  ].filter(Boolean).join('');
  const swatchEl = `<i class="lp-swatch" style="${swatch}"></i>`;
  // Lô đất: không tiêu đề mô tả; ký hiệu gộp vào Chức năng SDĐ. Lô hạ tầng: giữ tên công trình.
  let titleRow = '';
  if (facility) {
    const nameSrc = infraTitle(facility.name);
    const title = lotHeading(nameSrc, code, type) || type;
    const foldTitle = title.trim().toLowerCase();
    const foldType = type.trim().toLowerCase();
    const sameAsType = !!(type && (foldTitle === foldType || foldTitle === `${foldType} ${String(code || '').toLowerCase()}`.trim()));
    titleRow = sameAsType ? '' : `<div class="lp-title-row"><span class="lp-title">${escapeHtml(title)}</span></div>`;
  }
  const banner = provincial
    ? landUseBannerHtml(type || p.nhom || p.layer || p.lotCode || '', swatchEl, { label: 'Loại đất' })
    : landUseBannerHtml(landUseWithSymbol(type, code), swatchEl);
  const tip = [facility?.name || p.name, p.layer, code].filter(Boolean).join(' · ');
  const phaseHtml = phase
    ? `<span class="lp-phase lp-phase-${p.phase === 'QH' ? 'qh' : 'ht'}">${escapeHtml(phase)}</span>`
    : '';
  const plan = p.plan || facility?.plan;
  // QH756: chỉ diện tích (ha) + dải Loại đất — không mật độ / tầng / hệ số / nút mật độ thực tế.
  const metrics = provincial
    ? metricGridHtml(areaText, null, { areaOnly: true })
    : metricGridHtml(areaText, plan);
  const buildupSlot = provincial ? '' : lotBuildupSlotHtml();
  return `<div class="pp land-popup land-popup-card">
    <div class="pp-title lp-head" title="${escapeHtml(tip)}">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">${escapeHtml(eyebrow)}</span>
          ${phaseHtml}
        </div>
        ${titleRow}
      </div>
    </div>
    ${landCardTabsHtml('chi-tieu')}
    <div class="lp-pane is-on" data-lp-pane="chi-tieu" role="tabpanel">
      ${metrics}
      ${stamp}
      ${banner}
      ${rows ? `<div class="lp-meta lp-info">${rows}</div>` : ''}
      ${buildupSlot}
    </div>
    <div class="lp-pane" data-lp-pane="quy-dinh" role="tabpanel" hidden>
      ${regulationsPaneHtml(entry)}
    </div>
  </div>`;
}

// Rê chuột lên lô: viền sáng trắng vẽ trên pane riêng (không đổi thứ tự vẽ lô: đồ án nhỏ trên đồ án lớn,
// giao thông dưới cùng — bringToFront trên canvas đảo thứ tự vĩnh viễn). Pane dưới viền sáng đồ án (445), không bắt chuột.
const LOT_HOVER_STYLE = { color: '#ffffff', weight: 3, opacity: 1, dashArray: null, fill: false, interactive: false };
const LOT_HOVER_PANE = 'lotHoverPane';
const LOT_HOVER_Z = 444;
let lotHoverMark = null;

function clearLotHover() {
  lotHoverMark?.remove();
  lotHoverMark = null;
}

export function bindLotHover(shape) {
  shape.on('mouseover', (e) => {
    const m = shape._map;
    const target = e.layer || e.target;
    if (isBusyTool() || !m || !target?.getLatLngs) return;
    clearLotHover();
    if (!m.getPane(LOT_HOVER_PANE)) {
      const pane = m.createPane(LOT_HOVER_PANE);
      pane.style.zIndex = LOT_HOVER_Z;
      pane.style.pointerEvents = 'none';
    }
    lotHoverMark = L.polygon(target.getLatLngs(), { ...LOT_HOVER_STYLE, pane: LOT_HOVER_PANE }).addTo(m);
  });
  shape.on('mouseout remove', clearLotHover);
}

const isBusyTool = () => state.isPickMode || state.activeMeasureType || state.adminDrawMode || state.sketchTool || state.lotShapeEdit;

// Lô hạ tầng: cùng kiểu tô landParcelStyle với lô đất; có điểm Sheet thì ưu tiên ký hiệu theo loại công trình.
// Bấm mở thẻ lô đất (tabs + lưới 2×2) kèm bán kính phục vụ — không dùng layout popup điểm riêng.
const landRenderers = new WeakMap();
function landRenderer(m) {
  let r = landRenderers.get(m);
  if (r) return r;
  ensureProjectLotPane(m);
  r = L.canvas({ padding: 0.35, pane: PROJECT_LOT_PANE });
  landRenderers.set(m, r);
  return r;
}

export function projectLotRenderer(m) {
  return landRenderer(m);
}

/** Đồng bộ PE pane+canvas lô theo trạng thái có lô hay rỗng. */
export function ensureProjectLotPointer(m) {
  syncProjectLotPointer(m);
}

function ringToLatLngs(ring) {
  return ring.map(c => [c[1], c[0]]);
}

/** Tạo trực tiếp L.polygon cho Polygon/MultiPolygon để giảm một nửa số đối tượng layer so với L.geoJSON. */
function polyLayer(geom, opts) {
  if (geom?.type === 'Polygon' && Array.isArray(geom.coordinates)) {
    return L.polygon(geom.coordinates.map(ringToLatLngs), opts);
  }
  if (geom?.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    return L.polygon(geom.coordinates.map(poly => poly.map(ringToLatLngs)), opts);
  }
  return L.geoJSON(geom, { style: opts, pane: opts.pane, renderer: opts.renderer, bubblingMouseEvents: opts.bubblingMouseEvents });
}

function withHatchOverlay(shape, geom, hatchPattern, hatchOpacity, m) {
  if (!hatchPattern || !shape) return shape;
  const hatch = polyLayer(geom, {
    stroke: false,
    fill: true,
    fillColor: hatchPattern,
    fillOpacity: hatchOpacity > 0 ? hatchOpacity : 1,
    interactive: false,
    pane: PROJECT_LOT_PANE,
    renderer: landRenderer(m),
    bubblingMouseEvents: false
  });
  shape._qhHatch = hatch;
  shape.on('add', () => {
    if (hatch && !m.hasLayer(hatch)) hatch.addTo(m);
  });
  shape.on('remove', () => {
    if (hatch && m.hasLayer(hatch)) m.removeLayer(hatch);
  });
  return shape;
}

function infraLotShape(lot, item, m, detailed) {
  const lotName = lot.name || lot.lotCode || item?.name;
  const style = item && !landPatternKey(lot.layer, lotName)
    ? tt16ParcelStyle(layerType(item), lot.layer, { scenario: lot.phase, detailed, approved: isApproved(item.status), name: item.name, geometry: lot.geometry })
    : landParcelStyle(lot.layer, {
      detailed, phase: lot.phase, name: lotName, geometry: lot.geometry
    });
  const { base, hatchPattern, hatchOpacity } = splitHatchStyle(style);
  const shape = polyLayer(lot.geometry, { ...base, pane: PROJECT_LOT_PANE, renderer: landRenderer(m), bubblingMouseEvents: false });
  withHatchOverlay(shape, lot.geometry, hatchPattern, hatchOpacity, m);
  bindLotHover(shape);
  if (item) bindNameTip(shape, item);
  shape.on('click', (e) => {
    if (item) {
      if (passToolClick(m, e)) return;
      if (e?.latlng && !allowLotOpen(e.latlng)) return;
      openLandPopup(lot, m, { facility: item });
      return;
    }
    clickLandLot(lot, m, e);
  });
  return shape;
}

function landLotShape(p, m, detailed) {
  const style = landParcelStyle(p.layer, { detailed, phase: p.phase, name: p.name, geometry: p.geometry });
  const { base, hatchPattern, hatchOpacity } = splitHatchStyle(style);
  const shape = polyLayer(p.geometry, { ...base, pane: PROJECT_LOT_PANE, renderer: landRenderer(m), bubblingMouseEvents: false });
  withHatchOverlay(shape, p.geometry, hatchPattern, hatchOpacity, m);
  bindLotHover(shape);
  shape.on('click', (e) => clickLandLot(p, m, e));
  return shape;
}

// ——— Chọn nhiều lô cùng một cấp quy hoạch (giữ Shift) ———
// pickLevel: qh756 | qhc25 | qhc10 | qhpk | qhct — không trộn lô khác cấp trong một lần chọn.
// Không trần số lô. Mỗi lần Shift+click tăng lotPickEpoch để thẻ multi cũ (đóng khi thay thẻ)
// không xóa nhầm tập chọn đang mở.
// Sau khi đã ≥2 lô (thẻ tổng hợp): click lô cùng cấp vẫn toggle dù trình duyệt mất trạng thái Shift
// (focus sang dock thường bắn keyup Shift giả → click 3 bị coi click thường và reset về 1).
let selectedLandLots = []; // [{ key, p, openSingle }]
let selectedLandMap = null;
let selectedPickLevel = null;
let landSelSeq = 0;
let lotPickEpoch = 0;
let shiftKeyHeld = false;
let shiftKeyTrackBound = false;
/** Bỏ qua keyup Shift giả ngay sau khi mở thẻ dock (ms epoch). */
let ignoreShiftReleaseUntil = 0;
const lotGeomKeyIds = new WeakMap();
let lotGeomKeySeq = 0;

const PICK_LEVEL_LABEL = {
  qh756: 'QH756',
  qhc25: 'QHC108',
  qhc10: 'QHC10K',
  qhpk: 'QHPK',
  qhct: 'QHCT'
};

function lotPickLevel(p) {
  if (p?.pickLevel) return p.pickLevel;
  const lv = planLevelOf(p?.file);
  if (lv === 'QHCT') return 'qhct';
  if (lv === 'QHC') return 'qhc10';
  return 'qhpk';
}

function armIgnoreShiftRelease() {
  ignoreShiftReleaseUntil = Date.now() + 500;
}

function bindShiftKeyTrack() {
  if (shiftKeyTrackBound || typeof window === 'undefined') return;
  shiftKeyTrackBound = true;
  const syncDown = (e) => { shiftKeyHeld = !!e.shiftKey; };
  const syncUp = (e) => {
    // Focus sang thẻ lô/dock có thể bắn keyup Shift dù phím còn giữ — giữ cờ trong cửa sổ ngắn.
    if ((e.key === 'Shift' || e.code === 'ShiftLeft' || e.code === 'ShiftRight')
      && Date.now() < ignoreShiftReleaseUntil) {
      return;
    }
    shiftKeyHeld = !!e.shiftKey;
  };
  // keydown/keyup + mousedown/pointerdown (capture): Canvas Leaflet đôi khi không giữ shiftKey tới click.
  window.addEventListener('keydown', syncDown, true);
  window.addEventListener('keyup', syncUp, true);
  window.addEventListener('mousedown', syncDown, true);
  window.addEventListener('pointerdown', syncDown, true);
  // Đổi cấp bản đồ: bỏ chọn nhiều lô (chỉ gom trong cùng cấp).
  document.addEventListener(LEVEL_EVENT, () => {
    if (!selectedLandLots.length) return;
    lotPickEpoch++;
    clearLandLotSelection();
    landSelSeq++;
    map?.closePopup();
    planMap?.closePopup();
    clearSingleIsochrone();
  });
}

/** Shift từ phím đang giữ hoặc sự kiện chuột (originalEvent / window.event). */
export function isShiftClick(e) {
  const oe = e?.originalEvent;
  const mod = typeof oe?.getModifierState === 'function' && oe.getModifierState('Shift');
  return !!(shiftKeyHeld || mod || oe?.shiftKey || e?.shiftKey
    || (typeof window !== 'undefined' && window.event?.shiftKey));
}

/**
 * Click thêm/bớt lô: giữ Shift, hoặc đang có thẻ tổng hợp (≥2 lô) cùng cấp/cùng bản đồ.
 * Nhánh ≥2 không cần Shift — khắc phục mất modifier sau khi focus dock.
 */
function isLandMultiPick(e, p, m) {
  if (isShiftClick(e)) return true;
  if (selectedLandLots.length < 2 || !selectedPickLevel) return false;
  if (selectedLandMap && m && selectedLandMap !== m) return false;
  return lotPickLevel(p) === selectedPickLevel;
}

/**
 * Khóa ổn định theo geometry (WeakMap) + id/meta/bbox.
 * Tránh hai lô cùng layer/tên bị coi là một (Shift+click lô 3 xóa nhầm lô 2 → còn lô 1).
 */
function landLotKey(p) {
  const g = p?.geometry;
  if (g && typeof g === 'object') {
    let gid = lotGeomKeyIds.get(g);
    if (gid == null) {
      gid = `g${++lotGeomKeySeq}`;
      lotGeomKeyIds.set(g, gid);
    }
    return [
      p?.phase || '', p?.file || '', p?.id || '', gid, p?.pickLevel || ''
    ].join('|');
  }
  let geo = '';
  let box = '';
  try {
    if (p?.geometry && typeof turf !== 'undefined') {
      const c = turf.centroid(p.geometry)?.geometry?.coordinates;
      if (Array.isArray(c) && c.length >= 2) geo = `${Number(c[0]).toFixed(6)},${Number(c[1]).toFixed(6)}`;
      const b = turf.bbox(p.geometry);
      if (Array.isArray(b) && b.length === 4) box = b.map((n) => Number(n).toFixed(5)).join(',');
    }
  } catch (e) { /* geometry lỗi thì chỉ dùng id/meta */ }
  if (!geo && p?._latlng) {
    const la = Number(p._latlng.lat);
    const ln = Number(p._latlng.lng);
    if (Number.isFinite(la) && Number.isFinite(ln)) geo = `${ln.toFixed(6)},${la.toFixed(6)}`;
  }
  const area = Number(p?.area);
  const areaPart = Number.isFinite(area) && area > 0 ? area.toFixed(2) : '';
  return [
    p?.phase || '', p?.file || '', p?.id || '', p?.layer || '',
    p?.lotCode || p?.name || '', geo, box, areaPart, p?.pickLevel || ''
  ].join('|');
}

function landLotAreaM2(p) {
  const n = Number(p.area);
  if (Number.isFinite(n) && n > 0) return n;
  try { return p.geometry ? geodesicAreaM2(p.geometry) : 0; } catch (e) { return 0; }
}

function landLotTypeMeta(p) {
  if (p?.mixLabel) {
    const label = shortLandUse(p.mixLabel) || p.mixLabel;
    return { id: p.mixId || label, label, color: p.mixColor || '#94a3b8' };
  }
  const key = landPatternKey(p.layer, p.name || p.lotCode);
  const style = key && TT16_STYLES[key];
  const label = lotBannerLandUse(p) || 'Đất khác';
  const color = (style && style.color) || landColor(p.layer) || '#94a3b8';
  return { id: key || label, label, color };
}

function clearLandLotSelection() {
  selectedLandLots = [];
  selectedLandMap = null;
  selectedPickLevel = null;
}

function defaultLandOpenSingle(lot, host) {
  openLandPopup(lot, host, { fromMulti: true });
}

function toggleLandLotSelection(p, m, openSingle) {
  const key = landLotKey(p);
  const level = lotPickLevel(p);
  // Đổi bản đồ hoặc đổi cấp (QHC ↔ QHPK ↔ QHCT): bắt đầu tập chọn mới.
  if ((selectedLandMap && selectedLandMap !== m)
    || (selectedPickLevel && selectedPickLevel !== level)) {
    selectedLandLots = [];
  }
  selectedLandMap = m;
  selectedPickLevel = level;
  const i = selectedLandLots.findIndex(x => x.key === key);
  if (i >= 0) selectedLandLots.splice(i, 1);
  else selectedLandLots.push({ key, p, openSingle: openSingle || defaultLandOpenSingle });
  if (!selectedLandLots.length) selectedPickLevel = null;
}

function attachMultiSelectionOutlines(m, lots, popup) {
  (m === map ? planMap : map)?.closePopup();
  clearSingleIsochrone();
  const group = m === planMap ? planLayers.singleIso : layers.singleIso;
  if (group && lots.length) {
    const marks = L.featureGroup();
    lots.forEach(p => {
      if (p?.geometry) addLotSelectMark(marks, p.geometry, m, planningLotTipHtml(p));
    });
    group.addLayer(marks);
  }
  setSketchCloneSources((lots || []).map(p => ({
    geometry: p?.geometry,
    label: p?.name || p?.lotCode || p?.ten || 'Lô quy hoạch',
    kind: 'lot'
  })), m);
  const seq = singleIsoSeq;
  popup.on('remove', () => { if (singleIsoSeq === seq) clearSingleIsochrone(); });
}

function openMultiLandPopup(m, epoch) {
  const sel = ++landSelSeq;
  const myEpoch = epoch || lotPickEpoch;
  ensureQuyHoachPane();
  if (map) map.closePopup();
  if (planMap) planMap.closePopup();
  const rows = selectedLandLots.map(({ p }) => {
    const meta = landLotTypeMeta(p);
    return { id: meta.id, label: meta.label, areaM2: landLotAreaM2(p), color: meta.color };
  });
  const summary = summarizeLotAreas(rows);
  const levelName = PICK_LEVEL_LABEL[selectedPickLevel] || PICK_LEVEL_LABEL[lotPickLevel(selectedLandLots[0]?.p)] || '';
  const n = summary.count || selectedLandLots.length;
  const popup = openDockPopup(m, 'land-lot-popup', multiLandCardHtml(summary, {
    areaQhc: selectedPickLevel === 'qhc10' || selectedPickLevel === 'qhc25',
    eyebrow: levelName ? `${levelName} · Đã chọn ${n} lô` : `Đã chọn ${n} lô`,
    hint: levelName
      ? `Bấm thêm lô ${levelName} để chọn tiếp (Shift không bắt buộc khi đã chọn từ 2 lô); bấm lại để bỏ chọn.`
      : 'Bấm thêm lô cùng cấp để chọn tiếp; bấm lại để bỏ chọn.'
  }));
  armIgnoreShiftRelease();
  attachMultiSelectionOutlines(m, selectedLandLots.map(x => x.p), popup);
  addPopupCollapseToggle(popup, 'viền các lô đã chọn', 'Bấm lô cùng cấp để thêm hoặc bỏ chọn');
  popup.on('remove', () => {
    // Microtask + epoch: đóng thẻ multi cũ khi thay bằng thẻ mới (lô 2→3) không được xóa tập chọn.
    queueMicrotask(() => {
      if (lotPickEpoch !== myEpoch) return;
      if (landSelSeq === sel) clearLandLotSelection();
    });
    if (openLandInfo?.popup === popup) openLandInfo = null;
  });
  openLandInfo = { popup, key: `multi:${selectedLandLots.map(x => x.key).sort().join('+')}`, map: m };
}

function openLandSelectionPopup(m, epoch) {
  if (!selectedLandLots.length) {
    clearLandLotSelection();
    m?.closePopup();
    clearSingleIsochrone();
    return;
  }
  if (selectedLandLots.length === 1) {
    const item = selectedLandLots[0];
    ++landSelSeq;
    armIgnoreShiftRelease();
    (item.openSingle || defaultLandOpenSingle)(item.p, m);
    return;
  }
  openMultiLandPopup(m, epoch);
}

// Viền sáng lô / vùng đang chọn. Cùng nhóm singleIso với popup công trình nên chọn đối tượng khác là gỡ viền cũ.
// meta: { label, kind } — kind: lot | qhc | qhct | area… (nhân bản phác thảo).
export function attachSelectionOutline(m, geometry, popup, meta = {}) {
  (m === map ? planMap : map)?.closePopup();
  clearSingleIsochrone();
  const group = m === planMap ? planLayers.singleIso : layers.singleIso;
  const lotKind = meta.kind === 'lot' || meta.kind === 'qhc' || meta.kind === 'qhct';
  if (geometry && group) {
    const marks = L.featureGroup();
    if (lotKind) addLotSelectMark(marks, geometry, m, meta.tipHtml || '');
    else addParcelOutline(marks, geometry, selRendererFor(m));
    group.addLayer(marks);
  }
  setSketchCloneSources(geometry ? [{
    geometry,
    label: meta.label || '',
    kind: meta.kind || 'area'
  }] : [], m);
  const seq = singleIsoSeq;
  popup.on('remove', () => { if (singleIsoSeq === seq) clearSingleIsochrone(); });
}

/** Mở popup kèm viền sáng lô / vùng đang chọn */
export function openOutlinedPopup(m, geometry, popup, latlng) {
  attachSelectionOutline(m, geometry, popup);
  popup.setLatLng(latlng).openOn(m);
  return popup;
}

let openLandInfo = null;

function landInfoKey(p, opts) {
  return [
    p.phase || '', p.file || '', p.id || '', p.layer || '', p.lotCode || p.name || '',
    opts?.hideProject ? 'lot' : '', opts?.facility?.id || ''
  ].join('|');
}

function trackLandInfo(popup, p, m, opts) {
  openLandInfo = { popup, key: landInfoKey(p, opts), map: m };
  popup.on('remove', () => { if (openLandInfo?.popup === popup) openLandInfo = null; });
}

function reuseLandInfo(p, m, opts) {
  return !!(openLandInfo && openLandInfo.key === landInfoKey(p, opts) && openLandInfo.map === m
    && expandCollapsedPopup(openLandInfo.popup));
}

function lotCenterOf(geometry, lat, lng) {
  const c = geometry && geometryCenter(geometry);
  if (c) return c;
  const la = Number(lat);
  const ln = Number(lng);
  if (Number.isFinite(la) && Number.isFinite(ln)) return { lat: la, lng: ln };
  return null;
}

function lotShareUrl(lat, lng, token, project) {
  const url = new URL(location.href);
  url.hash = '';
  const q = url.searchParams;
  const zRaw = map ? Math.max(Number(map.getZoom()) || 16, 16) : 17;
  const z = Number.isInteger(zRaw) ? String(zRaw) : zRaw.toFixed(2);
  q.set('ll', `${Number(lat).toFixed(5)},${Number(lng).toFixed(5)},${z}`);
  if (project) q.set('da', project);
  if (token) q.set('lo', token);
  url.search = q.toString();
  return url.toString();
}

async function sharedLotUrl(lat, lng, token, project) {
  try {
    const mod = await import('./viewLink.js');
    if (mod.viewUrlWithLot) return mod.viewUrlWithLot({ lat, lng, token, project });
  } catch { /* link tối thiểu: tâm, đồ án, mã lô */ }
  return lotShareUrl(lat, lng, token, project);
}

async function copyPlain(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

let citeMetaCache = null;
async function loadCiteMetaCatalog() {
  if (citeMetaCache) return citeMetaCache;
  let schemes = [];
  let soTay = [];
  try {
    const res = await fetch('data/chuyen-nganh/schemes.json');
    if (res.ok) {
      const data = await res.json();
      schemes = Array.isArray(data) ? data : (data.schemes || []);
    }
  } catch { /* giữ rỗng */ }
  try {
    const res = await fetch('data/qh-so-tay.json');
    if (res.ok) {
      const data = await res.json();
      soTay = Array.isArray(data) ? data : (data.items || []);
    }
  } catch { /* giữ rỗng */ }
  const wardsBySlug = new Map();
  const wardsByTen = new Map();
  try {
    const res = await fetch('data/qhc-xa/catalog.json');
    if (res.ok) {
      const data = await res.json();
      for (const p of (data.projects || [])) {
        if (!p) continue;
        const wards = Array.isArray(p.wards) ? p.wards : [];
        if (p.slug) wardsBySlug.set(String(p.slug), wards);
        if (p.tenQH) wardsByTen.set(foldCiteKey(p.tenQH), wards);
      }
    }
  } catch { /* giữ rỗng */ }
  citeMetaCache = { schemes, soTay, wardsBySlug, wardsByTen };
  return citeMetaCache;
}

function foldCiteKey(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

async function resolveCiteAgency(projectName, opts = {}) {
  const { schemes, soTay, wardsBySlug, wardsByTen } = await loadCiteMetaCatalog();
  const key = foldCiteKey(projectName);
  const rawSlug = opts.slug || '';
  const resolvedSlug = (rawSlug && LOT_SCHEME_ALIAS[rawSlug]) || rawSlug;
  const schemeFromRecords = (schemeRecords() || []).find((r) => r && (
    r.slug === resolvedSlug
    || r.slug === rawSlug
    || foldCiteKey(r.name) === key
    || foldCiteKey(r.slug) === key
  ));
  const slug = resolvedSlug || schemeFromRecords?.slug || '';
  const catalogWards = opts.catalogWards?.length
    ? opts.catalogWards
    : (wardsBySlug?.get(slug) || wardsByTen?.get(key) || []);
  return resolveLotCiteMeta({
    tenQH: projectName,
    slug,
    catalogScheme: opts.catalogScheme || '',
    mapid: schemeFromRecords?.mapid ?? opts.mapid ?? null,
    tenRutGon: opts.tenRutGon || '',
    pickLevel: opts.pickLevel || '',
    catalogWards
  }, { schemes, soTay });
}

export function lotCiteEligible(p) {
  if (lotCiteLevelOk(p?.pickLevel)) return true;
  const file = p?.file || p?.tenQH || '';
  const pl = planLevelOf(file);
  return pl === 'QHPK' || pl === 'QHCT' || pl === 'QHC';
}

export function bindLotCiteCopy(popup, p, opts) {
  const root = popup.getElement();
  const btn = root?.querySelector('[data-lot-cite]');
  if (!btn || !lotCiteEligible(p)) {
    btn?.remove();
    root?.classList.remove('pp-has-cite');
    return;
  }
  const facility = opts?.facility || null;
  L.DomEvent.disableClickPropagation(btn);
  L.DomEvent.on(btn, 'click', async (e) => {
    L.DomEvent.stop(e);
    const projectName = p.file || facility?.tenQH || '';
    const pickLevel = p.pickLevel || lotPickLevel(p);
    const meta = await resolveCiteAgency(projectName, {
      pickLevel,
      slug: p.slug || p.s || ''
    });
    const plan = p.plan || facility?.plan || {};
    // Cùng nhãn banner Chức năng SDĐ — lotBannerLandUse → lotTypeLabel.
    const landUse = lotBannerLandUse(facility ? { ...p, ...facility, layer: p.layer || facility.layer } : p);
    const text = buildLotCiteText({
      pickLevel,
      projectFullName: meta.planFullName
        || projectCiteDisplayName(projectName, pickLevel)
        || projectFullName(projectName) || projectName,
      agency: meta.agency,
      coQuan: meta.coQuan,
      authority: meta.authority,
      decision: meta.decision,
      decisionDate: meta.decisionDate,
      dvhc: meta.dvhc,
      lotCode: lotSymbol(facility ? (facility.name || p.name) : (p.name || ''), p.lotCode || facility?.lotCode),
      landUse,
      zoneName: p.visionZone || p.name || p.layer,
      zoneDesc: p.visionDesc || '',
      coverage: plan.coverage,
      floors: plan.floors,
      far: plan.far
    });
    const ok = await copyPlain(text);
    btn.classList.toggle('is-ok', ok);
    if (ok) showLotCiteCopiedTip(btn);
    else showToast('Không chép được văn bản', 'error');
  });
}


/**
 * Hàng icon bảng thông tin lô (trái → phải):
 * bán kính phục vụ › chép thông tin quy hoạch › mật độ xây dựng › chia sẻ › chỉ đường › chỉnh sửa › xóa › ẩn › tắt.
 * Chỉnh sửa / xóa / ẩn do module khác gắn; đây gắn bán kính, chép (QHPK/QHCT), mật độ, chia sẻ, chỉ đường.
 */
export function addLotLocateTools(popup, {
  lat, lng, token, project, title, analyzeLabel, analyzeTip, onAnalyze, buildup, cite
} = {}) {
  const container = popup.getElement();
  if (!container) return;
  const hasPoint = Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  if (hasPoint || typeof onAnalyze === 'function' || buildup || cite) container.classList.add('pp-located');
  const make = (cls, icon, label, attrs = {}) => {
    const btn = L.DomUtil.create('a', cls, container);
    btn.href = '#';
    btn.setAttribute('role', 'button');
    btn.innerHTML = ico(icon);
    btn.title = label;
    btn.setAttribute('aria-label', label);
    Object.entries(attrs).forEach(([k, v]) => btn.setAttribute(k, v));
    L.DomEvent.disableClickPropagation(btn);
    return btn;
  };
  if (typeof onAnalyze === 'function') {
    container.classList.add('pp-has-radius');
    const tip = analyzeTip || analyzeLabel || 'Xem bán kính phục vụ';
    const radius = make('pp-radius-btn', 'radius', tip);
    L.DomEvent.on(radius, 'click', (e) => {
      L.DomEvent.stop(e);
      onAnalyze();
    });
  }
  // Chép đứng ngay trái mật độ (CSS right lớn hơn pp-buildup-btn).
  if (cite) {
    container.classList.add('pp-has-cite');
    make('pp-cite-btn', 'copy', 'Chép thông tin quy hoạch', { 'data-lot-cite': '' });
  }
  if (buildup) {
    container.classList.add('pp-has-buildup');
    make('pp-buildup-btn', 'coverage', 'Xem mật độ xây dựng thực tế', { 'data-lot-buildup-run': '' });
  }
  if (!hasPoint) return;
  const share = make('pp-share-btn', 'send', 'Chia sẻ vị trí');
  const route = make('pp-route-btn', 'road', 'Chỉ đường');
  L.DomEvent.on(route, 'click', (e) => {
    L.DomEvent.stop(e);
    const dest = `${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`;
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${dest}`, '_blank', 'noopener');
  });
  L.DomEvent.on(share, 'click', async (e) => {
    L.DomEvent.stop(e);
    const link = await sharedLotUrl(lat, lng, token, project);
    const data = { title: 'Quy hoạch Huế', text: title || 'Vị trí lô đất', url: link };
    if (navigator.share) {
      try { await navigator.share(data); return; }
      catch (err) { if (err && err.name === 'AbortError') return; }
    }
    const ok = await copyPlain(link);
    showToast(ok ? 'Đã chép liên kết tới lô đất' : 'Không chép được liên kết', ok ? 'success' : 'error');
  });
}

function decisionFile(d, fallbackName) {
  return {
    slug: d.slug || '',
    kind: d.kind === 'link' ? 'link' : 'pdf',
    url: d.kind === 'link' ? String(d.url || '') : '',
    name: d.name || fallbackName,
    bytes: Number(d.bytes) || 0,
    at: Number(d.at) || 0,
    embed: d.kind === 'link' ? d.embed === true : true
  };
}

/**
 * Bấm ô đất khi đang info: thoát mask/brief → chế độ xem lô phẳng (giữ lotProjects).
 * Không còn chuyển brief theo lô — muốn xem info lại thì bấm tên đồ án trên panel.
 * Chế độ lô phẳng (không focus) → không đụng brief.
 */
export function syncFocusedProjectToLot(projectName) {
  const name = String(projectName || '').trim();
  if (!name || !state.focusedProject) return;
  document.dispatchEvent(new CustomEvent(PROJECT_TO_LOTS_EVENT, { detail: name }));
}

function bindDossier(popup, projectName) {
  const name = String(projectName || '').trim();
  if (!name) return;
  popup.getElement()?.querySelectorAll('[data-dossier]').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      L.DomEvent.stop(e);
      const entry = catalogEntry(name);
      if (!entry) return;
      // Đồ án nhập mọi cấp (QHC/QHPK/QHCT): luôn gửi tenQH; Admin chưa có file thì mở khung gắn.
      const { openDecision, openOrAssign, openAssign } = await import('./decisionViewer.js');
      const admin = isAdminUser();
      if (btn.dataset.dossier === 'quy-dinh' || btn.dataset.dossier === 'thuyet-minh') {
        const role = btn.dataset.dossier;
        const label = role === 'thuyet-minh' ? 'Thuyết minh' : 'Quy định quản lý';
        const doc = (entry.docs || []).find(d => d && d.role === role && d.id);
        const target = {
          key: `doc:${name}:${doc ? doc.id : 'new'}:${role}`,
          title: projectFullName(name) || name,
          noun: label,
          decision: doc ? decisionFile(doc, label) : null,
          slug: (doc && doc.slug) || entry.slug || '',
          body: { tenQH: name, docRole: role, docId: doc ? String(doc.id) : '' },
          isBusy: () => false,
          setBusy() {},
          onSaved: () => null
        };
        if (doc) openOrAssign(target);
        else if (admin) openAssign(target);
        return;
      }
      const target = {
        key: `project:${name}`,
        title: projectFullName(name) || name,
        noun: 'đồ án',
        decision: entry.decision ? decisionFile(entry.decision, 'Quyết định phê duyệt') : null,
        slug: entry.slug || (entry.decision && entry.decision.slug) || '',
        body: { tenQH: name },
        isBusy: () => false,
        setBusy() {},
        onSaved: () => null
      };
      if (entry.decision) openOrAssign(target);
      else if (admin) openAssign(target);
    });
  });
}

function facilityAnalyzeOpts(facility, m, popup) {
  const itemRadius = effectiveRadius(facility);
  if (!(itemRadius > 0) || facility.type === '12-CSD') return null;
  const isPlanScenario = facility.scenario === 'QH';
  const groups = isPlanScenario ? planLayers : layers;
  const ntKind = facility.type === '11-NT' ? ntKindOf(facility) : null;
  const roadArea = !(facility.type === '10-PCCC' || facility.type === '11-NT');
  const radiusLabel = facility.type === '13-BUS' ? 'Phạm vi đi bộ' : ntKind ? 'Khoảng cách an toàn' : 'Bán kính phục vụ';
  const radiusRef = facility.type === '13-BUS' ? 'Mục 2.8.3.3' : facility.type === '10-PCCC' ? 'Mục 2.5.13.1' : ntKind ? 'Bảng 23' : '';
  const geoWardNow = resolveWardNameFromCoords(Number(facility.lat), Number(facility.lng));
  const clip = serviceClipFor(facility, geoWardNow);
  const selType = layerType(facility);
  const inViewPoints = getWardFilteredList(isPlanScenario ? getPlanScenarioList() : state.rawDataList)
    .filter(q => layerType(q) === selType && (q.type !== '12-CSD' || q === facility) && hasValidCoord(q)
      && (!m?.hasLayer || m.hasLayer(groups[ICON_GROUP_KEYS[selType]])));
  let analysisDone = false;
  const runAnalysis = () => {
    if (!popup.isOpen() || analysisDone) return;
    analysisDone = true;
    popup.getElement()?.querySelector('.pp-radius-btn')?.classList.add('is-on');
    const showArea = roadArea;
    const showServed = facility.type !== '12-CSD';
    const servedLabel = ntKind ? 'Dân số trong vùng cách ly' : `Dân số phục vụ${isApproved(facility.status) ? '' : ' dự kiến'}`;
    const servedCls = isApproved(facility.status) ? 'c-orange' : 'c-red';
    let rows = '';
    if (showArea) rows += `<div class="pp-row js-area"><span>Phạm vi thực tế</span><span class="pp-loading">${ico('clock')}đang dựng theo mạng đường...</span></div>`;
    if (showServed) rows += `<div class="pp-row pp-served js-served"><span>${servedLabel}</span><span class="pp-loading">${ico('clock')}đang tính...</span></div>`;
    const info = popup.getElement()?.querySelector('.lp-info');
    if (info && rows) info.insertAdjacentHTML('beforeend', rows);
    popup._updateLayout?.();
    popup._updatePosition?.();
    const fill = (selector, content) => {
      if (!popup.isOpen()) return;
      const el = popup.getElement()?.querySelector(selector);
      if (!el) return;
      el.innerHTML = content;
      popup._updateLayout?.();
      popup._updatePosition?.();
    };
    const areaPromise = showArea
      ? highlightSingleIsochrone(facility.lat, facility.lng, itemRadius, groups.singleIso, inViewPoints, clip, true)
      : null;
    if (!showArea) highlightSingleIsochrone(facility.lat, facility.lng, itemRadius, groups.singleIso, inViewPoints, clip, false);
    focusServiceRadius(m, facility.lat, facility.lng, itemRadius);
    if (areaPromise) {
      areaPromise.then(r => {
        if (!r || r.plain) return;
        if (r.area) fill('.js-area', `<span>Phạm vi thực tế</span><b class="c-green">${r.area.areaKm2.toFixed(2)} km²</b>`);
        else fill('.js-area', `<span>Phạm vi thực tế</span><span class="pp-sub">máy chủ dữ liệu đường (OpenStreetMap) đang quá tải — tạm hiển thị vòng tròn bán kính.</span>`);
      });
    }
    if (showServed) {
      const scope = clip ? `, nội bộ ${escapeHtml(clip.name)}` : ', kể cả phường lân cận';
      Promise.resolve(areaPromise)
        .then(r => {
          const polygon = r ? r.polygon : turf.circle([Number(facility.lng), Number(facility.lat)], itemRadius / 1000, { steps: 64 });
          return fetchServedPop(facility, itemRadius, polygon).then(res => ({ res, real: !!(r && r.area) }));
        })
        .then(({ res, real }) => fill('.js-served', `<span>${servedLabel}</span><div><b class="${ntKind && res.servedPop > 0 ? 'c-red' : servedCls}">~${fmtNum(res.servedPop || 0)} người</b> <span class="pp-sub">(${real ? 'trong phạm vi thực tế' : 'trong vòng tròn'}${scope})</span></div>`))
        .catch(() => fill('.js-served', `<span>${servedLabel}</span><span class="pp-sub">chưa tính được (GEE đang bận), mở lại sau.</span>`));
    }
  };
  const refNote = radiusRef ? `, ${radiusRef}` : '';
  return {
    analyzeLabel: `Xem ${radiusLabel.toLowerCase()}`,
    analyzeTip: `Phóng tới toàn ${radiusLabel.toLowerCase()}, bật chế độ âm bản và tính dân số phục vụ (${fmtNum(itemRadius)} m${refNote})`,
    onAnalyze: runAnalysis
  };
}

/** Đang info: điểm thuộc đồ án khác → switch (preventDefault), không mở thẻ lô / sang phẳng. */
function allowLotOpen(latlng) {
  if (!latlng) return true;
  const ev = new CustomEvent(LOT_CLICK_EVENT, { cancelable: true, detail: { latlng } });
  return document.dispatchEvent(ev);
}

/** Chống layer click + map/qhcClick xử lý cùng một lô trong <150ms (QHC canvas). */
let lastLandPickKey = '';
let lastLandPickAt = 0;

/** Bấm lô đang vẽ bằng tile: cùng thẻ với polygon (lô hạ tầng kèm công trình nếu có). */
export function openProjectLotAt(p, m, e) {
  if (!p || !m || isMapDragClick()) return;
  if (p.kind && p.kind !== 'DXF') {
    const facilityId = touchPrimary(p.id) || p.id;
    const byId = new Map([...state.rawDataList, ...(state.planDataList || [])].map(it => [it.id, it]));
    const qhById = m === planMap ? new Map(getPlanScenarioList().map(it => [it.id, it])) : null;
    const item = (qhById && (qhById.get(p.id) || qhById.get(facilityId))) || byId.get(p.id) || byId.get(facilityId);
    if (item) {
      if (e && passToolClick(m, e)) return;
      if (e?.latlng && !allowLotOpen(e.latlng)) return;
      openLandPopup(p, m, { facility: item });
      return;
    }
  }
  clickLandLot(p, m, e);
}

/**
 * Bấm lô quy hoạch: thường = một lô; giữ Shift = thêm/bỏ chọn nhiều lô cùng cấp
 * (QHC 1/25 · QHC 1/10 · QHPK · QHCT). Highlight viền + panel tổng diện tích / tỷ lệ loại đất.
 * opts.openSingle(p, m): mở thẻ đúng cấp; mặc định thẻ DXF openLandPopup.
 */
export function clickLandLot(p, m, e, opts = {}) {
  if (!p || !m || isMapDragClick()) return;
  if (e && passToolClick(m, e)) return;
  if (e?.latlng && !allowLotOpen(e.latlng)) return;
  if (!p.pickLevel) p.pickLevel = lotPickLevel(p);
  const key = landLotKey(p);
  const now = performance.now();
  // QHC: cùng DOM click có thể vào clickLandLot hai lần (layer + qhcClick) → lần 2 toggle/reset.
  if (key && key === lastLandPickKey && now - lastLandPickAt < 150) return;
  lastLandPickKey = key;
  lastLandPickAt = now;
  const openSingle = opts.openSingle || defaultLandOpenSingle;
  // Shift, hoặc đang ≥2 lô cùng cấp: toggle thêm/bớt (không reset về 1 khi mất modifier).
  if (e && isLandMultiPick(e, p, m)) {
    const epoch = ++lotPickEpoch;
    if (typeof L !== 'undefined' && L.DomEvent && e) L.DomEvent.stop(e);
    e.originalEvent?.preventDefault?.();
    e.originalEvent?.stopPropagation?.();
    toggleLandLotSelection(p, m, openSingle);
    openLandSelectionPopup(m, epoch);
    return;
  }
  lotPickEpoch++;
  selectedLandLots = [{ key, p, openSingle }];
  selectedLandMap = m;
  selectedPickLevel = lotPickLevel(p);
  if (opts.openSingle) openSingle(p, m);
  else openLandPopup(p, m);
}

function openLandPopup(p, m, opts) {
  // Thẻ lô trong panel B (#planInfoSlot dưới brief), giữ bốn tab cấp — mọi cỡ màn hình.
  ++landSelSeq;
  ensureQuyHoachPane();
  const facility = opts?.facility || null;
  const projectName = p.file || facility?.tenQH || '';
  // hideProject (menu «Xem thông tin lô»): chỉ thẻ lô, không đổi bảng đồ án (ui-spec).
  if (!opts?.hideProject) syncFocusedProjectToLot(projectName);
  // Bấm thường: một lô. fromMulti: còn đúng 1 lô sau khi bỏ chọn bằng Shift.
  // Cập nhật trước reuseLandInfo để bấm lại cùng lô vẫn giữ đúng tập chọn.
  if (!opts?.fromMulti) {
    if (facility) {
      selectedLandLots = [];
      selectedLandMap = null;
      selectedPickLevel = null;
    } else {
      if (!p.pickLevel) p.pickLevel = lotPickLevel(p);
      selectedLandLots = [{ key: landLotKey(p), p, openSingle: defaultLandOpenSingle }];
      selectedLandMap = m;
      selectedPickLevel = lotPickLevel(p);
    }
  }
  if (reuseLandInfo(p, m, opts)) return;
  if (map) map.closePopup();
  if (planMap) planMap.closePopup();
  const popup = openDockPopup(m, 'land-lot-popup', landPopupHtml(p, opts));
  attachSelectionOutline(m, p.geometry, popup, {
    kind: 'lot',
    label: p.name || p.lotCode || p.ten || projectName || 'Lô quy hoạch',
    tipHtml: planningLotTipHtml(p)
  });
  addPopupCollapseToggle(
    popup,
    facility ? 'ranh khu đất và vùng phục vụ' : 'viền lô',
    facility ? 'Bấm lại vào lô đất để hiện bảng thông tin' : 'Bấm lại vào lô · giữ Shift để chọn thêm lô'
  );
  const center = lotCenterOf(p.geometry, facility?.lat, facility?.lng);
  const analyze = facility ? facilityAnalyzeOpts(facility, m, popup) : null;
  addLotLocateTools(popup, {
    lat: center?.lat, lng: center?.lng,
    token: facility?.id
      ? pointToken(facility.scenario, facility.id)
      : landToken(p.phase, p.file, p.id || p.lotCode || landCode(p)),
    project: projectName,
    title: lotHeading(facility ? infraTitle(facility.name) : (p.name || ''), p.lotCode || facility?.lotCode || landCode(p), ''),
    analyzeLabel: analyze?.analyzeLabel || '',
    analyzeTip: analyze?.analyzeTip || '',
    onAnalyze: analyze?.onAnalyze || null,
    buildup: p.pickLevel !== 'qh756',
    cite: lotCiteEligible(p)
  });
  bindLandCardTabs(popup.getElement());
  bindLotCiteCopy(popup, p, opts);
  if (!opts?.hideProject) bindDossier(popup, projectName);
  if (facility) {
    addLotEditButton(popup, { kind: 'INFRA', item: facility });
    pointPopup = { popup, id: facility.id, scenario: facility.scenario };
    popup.on('remove', () => {
      if (pointPopup?.popup === popup) pointPopup = null;
    });
  } else {
    addLotEditButton(popup, { kind: 'DXF', land: p }, redrawLands);
  }
  trackLandInfo(popup, p, m, opts);
  // Không xóa selectedLandLots khi đóng thẻ một lô: sync đồ án / dock có thể gỡ popup
  // giữa hai lần Shift+click. Tập chọn chỉ reset khi bấm thường hoặc đóng thẻ multi.
  if (p.pickLevel !== 'qh756') fillLotBuildup(popup, p);
}

/** Popup lô đồ án: lô đất và lô hạ tầng cùng thẻ sử dụng đất; lô hạ tầng kèm bán kính phục vụ. */
export function openLotPopup(p, m, latlng, opts) {
  if (!p || !m || !latlng) return;
  const facilityId = touchPrimary(p.id) || p.id;
  const item = p.kind === 'DXF' ? null
    : (m === planMap && getPlanScenarioList().find(it => it.id === facilityId))
      || state.rawDataList.find(it => it.id === facilityId) || state.planDataList.find(it => it.id === facilityId);
  if (item) openLandPopup(p, m, { ...opts, facility: item });
  else openLandPopup(p, m, opts);
}

// Thứ tự vẽ (vẽ sau nằm trên): đồ án diện tích lớn trước để đồ án nhỏ lồng bên trong không bị che và bấm được;
// trong 1 đồ án: đất giao thông dưới cùng, rồi lô đất khác, lô hạ tầng trên cùng
const LOT_RANK_TRAFFIC = 0;
const LOT_RANK_LAND = 1;
const LOT_RANK_INFRA = 2;

/** Admin: lô đất QH (QHPK/QHCT) chưa có ký hiệu/tầng/mật độ/HSSD → chấm đỏ giữa lô. */
function isAdminUser() {
  return state.currentUserRole === 'ADMIN' && !!state.authToken;
}

function landNeedsStampDot(p) {
  if (!p || p.phase !== 'QH') return false;
  if (p.kind && p.kind !== 'DXF') return false;
  // Đất giao thông không ghép tem → bỏ qua.
  if (landPatternKey(p.layer, p.name || p.lotCode) === 'GT') return false;
  const lv = planLevelOf(p.file);
  if (lv !== 'QHPK' && lv !== 'QHCT') return false;
  return lotMissingStampAttrs(p);
}

function stampGapDot(p, m) {
  const a = lotAnchor(p);
  if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) return null;
  ensureProjectLotPane(m);
  const mark = L.circleMarker([a.lat, a.lng], {
    pane: PROJECT_LOT_PANE,
    radius: 5,
    color: '#fff',
    weight: 1.5,
    fillColor: '#ef4444',
    fillOpacity: 0.95,
    interactive: true,
    bubblingMouseEvents: false
  });
  mark.bindTooltip('Lô chưa có thuộc tính tem — bấm để sửa', { sticky: true, direction: 'top' });
  mark.on('click', (e) => {
    if (isMapDragClick()) return;
    if (L.DomEvent) L.DomEvent.stop(e);
    openLandPopup(p, m);
  });
  return mark;
}

function schemeBoxHits(b, bounds) {
  if (!b || b.length < 4 || !bounds) return true;
  return b[0] <= bounds.getEast() && b[2] >= bounds.getWest() && b[1] <= bounds.getNorth() && b[3] >= bounds.getSouth();
}

function tileSchemesForMap(m) {
  if (!m || !qhpkTilesOn()) return [];
  // Dưới zoom 10 chỉ ranh đồ án. Từ zoom 10 tô màu lô; popup lô vẫn từ zoom 13.
  if (m.getZoom() < QHPK_TILE_MIN_Z) return [];
  // Lọc bbox để thả cache đồ án ngoài khung (heap). Đổi danh sách không được redraw toàn lưới
  // (xem syncMap trong qhpkTileLayer.js) — nếu redraw mỗi pan thì tô biến mất sau vài phút.
  let bounds = null;
  try { bounds = m.getBounds(); } catch { bounds = null; }
  const active = QHPK_TILE_SCHEMES.filter(s => projectLotsDrawn(s.name) && schemeBoxHits(s.bbox, bounds));
  const qhcLevel = isLevelPair() ? sideOf(m) === 'qhc10' : getLevel() === 'qhc10';
  const qhctLevel = isLevelPair() ? sideOf(m) === 'qhct' : getLevel() === 'qhct';
  const centerOn = qhcLevel && !!document.getElementById('chk_qhc10')?.checked;
  if (centerOn) {
    QHC_TILE_SCHEMES.forEach((s) => {
      if (!schemeBoxHits(s.bbox, bounds)) return;
      if (s.center || projectLotsDrawn(s.name)) active.push(s);
    });
  }
  if (qhctLevel) {
    QHCT_TILE_SCHEMES.forEach((s) => {
      if (!schemeBoxHits(s.bbox, bounds)) return;
      if (projectLotsDrawn(s.name)) active.push(s);
    });
  }
  if (!active.length) return [];
  if (isLevelPair()) {
    const side = sideOf(m);
    if (side !== 'qh' && side !== 'qhpk' && side !== 'qhct') return [];
  } else if (isCompareOn() && planMap) {
    if (m !== planMap) return [];
  } else if (m !== map) return [];
  return active;
}

/** Gắn lại lưới tile sau khi kéo / đổi zoom (đồ án giao khung, từ zoom 10). */
export function refreshQhpkTiles() {
  [map, planMap].filter(Boolean).forEach(m => noteQhpkTileMap(m, tileSchemesForMap(m)));
}

function drawLandsOn(m, list, infra = []) {
  const tilesOn = qhpkTilesOn();
  if (!tilesOn) {
    QHPK_TILE_SCHEMES.forEach((s) => {
      const hit = list.some(p => p && p.file === s.name) || infra.some(p => p && p.file === s.name);
      if (hit) markQhpkScheme(s.slug);
    });
  }
  // Tile QHPK/QHC/QHCT chỉ vẽ QH — vẫn giữ GeoJSON HT (lớp hien-trang) của đúng đồ án đó.
  if (tilesOn) {
    const keepGeo = (p) => !p || p.phase === 'HT'
      || (!isQhpkTileFile(p.file) && !isQhcTileFile(p.file) && !isQhctTileFile(p.file));
    list = list.filter(keepGeo);
    infra = infra.filter(keepGeo);
  }
  noteQhpkTileMap(m, tileSchemesForMap(m));
  const old = landGroups.get(m);
  if (old) {
    old.clearLayers();
    m.removeLayer(old);
    landGroups.delete(m);
  }
  if (!list.length && !infra.length) {
    syncProjectLotPointer(m);
    return;
  }
  const group = L.featureGroup();
  const detailed = tt16Detailed(m.getZoom());
  const ordered = [
    ...list.map(p => ({ p, rank: landPatternKey(p.layer, p.name || p.lotCode) === 'GT' ? LOT_RANK_TRAFFIC : LOT_RANK_LAND })),
    ...infra.map(p => ({ p, rank: LOT_RANK_INFRA }))
  ].sort((a, b) => byProjectAreaDesc(a.p.file, b.p.file) || a.rank - b.rank);
  // Popup công trình kịch bản QH chỉ dựng được trên bản đồ quy hoạch (planLayers), bản đồ chính dùng bản ghi gốc
  const byId = infra.length ? new Map([...state.rawDataList, ...state.planDataList].map(it => [it.id, it])) : null;
  const qhById = infra.length && m === planMap ? new Map(getPlanScenarioList().map(it => [it.id, it])) : null;
  const showGaps = isAdminUser();
  ordered.forEach(({ p, rank }) => {
    if (rank !== LOT_RANK_INFRA) {
      group.addLayer(landLotShape(p, m, detailed));
      if (showGaps && landNeedsStampDot(p)) {
        const dot = stampGapDot(p, m);
        if (dot) group.addLayer(dot);
      }
      return;
    }
    const facilityId = touchPrimary(p.id) || p.id;
    const item = (qhById && (qhById.get(p.id) || qhById.get(facilityId))) || byId.get(p.id) || byId.get(facilityId);
    group.addLayer(infraLotShape(p, item, m, detailed));
  });
  group.addTo(m);
  landGroups.set(m, group);
  syncProjectLotPointer(m);
}

let landsDetailed = null;

// Điểm đại diện của lô: lat/lng nếu có, không thì tâm hình. Ghi nhớ theo đối tượng lô.
const lotAnchorMemo = new WeakMap();
function lotAnchor(p) {
  const hit = lotAnchorMemo.get(p);
  if (hit) return hit;
  let lat = Number(p.lat);
  let lng = Number(p.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    try {
      const c = turf.centroid(p.geometry).geometry.coordinates;
      lng = Number(c[0]);
      lat = Number(c[1]);
    } catch (e) {
      lat = NaN;
      lng = NaN;
    }
  }
  const pt = { lat, lng };
  lotAnchorMemo.set(p, pt);
  return pt;
}

// Cùng phạm vi với điểm công trình: cả thành phố thì giữ nguyên; đang chọn 1 phường thì điểm phải nằm trong ranh;
// khung thẩm định thì nằm trong bbox đồ án (getWardFilteredList).
function scopeTag() {
  if (reviewScope) return `review:${reviewScope.key}`;
  if (!state.selectedWard || state.selectedWard === CITY_NAME) return '';
  const wardInfo = state.wardLabelsList.find(w => w.name === state.selectedWard);
  return wardInfo && wardInfo.geometry ? wardInfo.name : '';
}

function anchorInScope(p, wardInfo) {
  const a = lotAnchor(p);
  if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) return false;
  if (reviewScope) {
    const [w, s, e, n] = reviewScope.bbox;
    return a.lat >= s && a.lat <= n && a.lng >= w && a.lng <= e;
  }
  return !!wardInfo && isPointInWard(a.lat, a.lng, wardInfo);
}

// Tra cứu giao nhiều đồ án: bảng dưới chỉ mở đồ án nhỏ nhất nên khung bbox của nó cắt mất lô đồ án kia
// (cùng đang bật trong lotProjects). Đồ án của chính bảng thì bảng tự vẽ, không vẽ thêm ở lớp chung.
function inspectLotOutsideReview(lot) {
  return !!(reviewScope && lot?.file && state.lotProjects.has(lot.file) && lot.file !== reviewScope.project);
}

const lotScopeMemo = new WeakMap();
function lotsInWardScope(list) {
  const tag = scopeTag();
  if (!tag) return list;
  const memo = lotScopeMemo.get(list);
  if (memo && memo.tag === tag && memo.wards === state.wardLabelsList) return memo.result;
  const wardInfo = tag.startsWith('review:') ? null : state.wardLabelsList.find(w => w.name === tag);
  // ward gán lúc nhập (phần diện tích lớn nhất) giữ lô vắt ranh; không có ward thì thử tâm hình như điểm công trình
  const result = list.filter(p => inspectLotOutsideReview(p) || (wardInfo && p.ward === wardInfo.name) || anchorInScope(p, wardInfo));
  lotScopeMemo.set(list, { tag, wards: state.wardLabelsList, result });
  return result;
}

// Lô hạ tầng của đồ án bám điểm công trình: hiện khi chính điểm đó đang được lọc vào phạm vi (id + giai đoạn).
// Lô không khớp điểm nào thì thử tâm hình như lô đất.
function infraLotsInWardScope(list) {
  const tag = scopeTag();
  if (!tag) return list;
  const memo = lotScopeMemo.get(list);
  if (memo && memo.tag === tag && memo.wards === state.wardLabelsList && memo.version === state.dataVersion) return memo.result;
  const htIn = new Set(getWardFilteredList(state.rawDataList).map(p => p.id));
  const qhIn = new Set(getWardFilteredList(getPlanScenarioList()).map(p => p.id));
  const htAll = new Set(state.rawDataList.map(p => p.id));
  const qhAll = new Set(getPlanScenarioList().map(p => p.id));
  const wardInfo = tag.startsWith('review:') ? null : state.wardLabelsList.find(w => w.name === tag);
  const result = list.filter(lot => {
    if (inspectLotOutsideReview(lot)) return true;
    const known = lot.phase === 'QH' ? qhAll : htAll;
    if (!known.has(lot.id)) return anchorInScope(lot, wardInfo);
    return (lot.phase === 'QH' ? qhIn : htIn).has(lot.id);
  });
  lotScopeMemo.set(list, { tag, wards: state.wardLabelsList, version: state.dataVersion, result });
  return result;
}

// showLand (khung Thẩm định) vẽ lô đất các đồ án đang giao khung nhìn, mọi mức zoom.
// Lớp Đồ án: từ PARCEL_MIN_ZOOM, hoặc mọi zoom khi đang chọn 1 phường. QHPK toàn TP chỉ vẽ lô đồ án
// đang bấm hoặc đang tick. Chọn phường/xã thì chỉ giữ lô trong phạm vi đó.
function infraListFor(side, ht, qh) {
  if (side === 'ht') return ht;
  if (side === 'qh') return qh;
  return [];
}

const PLAN_SIDE = { qhc10: 'QHC', qhpk: 'QHPK', qhct: 'QHCT' };

// Bên đang xem một cấp QH thì gỡ heatmap / dân số để không che lớp đất; thoát so sánh thì trả lại
function holdPlanChrome() {
  const apply = (m, groups) => {
    if (!m || !groups) return;
    const hide = isLevelPair() && !['ht', 'qh'].includes(sideOf(m));
    ['pop', 'heatmap'].forEach(k => {
      const g = groups[k];
      if (!g) return;
      if (hide) {
        if (m.hasLayer(g)) { g._pairHeld = true; g.remove(); }
      } else if (g._pairHeld) {
        g._pairHeld = false;
        g.addTo(m);
      }
    });
  };
  apply(map, layers);
  apply(planMap, planLayers);
}

function redrawLands() {
  const own = reviewScope && reviewScope.project;
  const notOwn = (list) => (own ? list.filter(l => l.file !== own) : list);
  const landAll = notOwn(lotsInWardScope(state.landParcels));
  const infraAll = notOwn(infraLotsInWardScope(state.projectInfraLots));
  landsDetailed = map ? tt16Detailed(map.getZoom()) : null;
  const byPhase = (list, phase) => list.filter(p => p.phase === phase);
  if (isLevelPair()) {
    const legacyLand = state.showLand ? landAll : landAll.filter(l => projectLotsDrawn(l.file));
    const legacyInfra = state.showProjectInfra ? infraAll.filter(l => projectLotsDrawn(l.file)) : [];
    const paint = (m) => {
      if (!m) return;
      const side = sideOf(m);
      if (side === 'ht' || side === 'qh') {
        const phase = side === 'ht' ? 'HT' : 'QH';
        drawLandsOn(m, byPhase(legacyLand, phase), byPhase(legacyInfra, phase));
        return;
      }
      const level = PLAN_SIDE[side];
      if (!level || m.getZoom() < PARCEL_MIN_ZOOM) { drawLandsOn(m, [], []); return; }
      const match = (p) => p.phase === 'QH' && planLevelOf(p.file) === level && schemeInteriorOn(p.file);
      drawLandsOn(m, landAll.filter(match), state.showProjectInfra ? infraAll.filter(match) : []);
    };
    paint(map);
    paint(planMap);
    redrawNets();
    return;
  }
  const lands = state.showLand ? landAll : landAll.filter(l => projectLotsDrawn(l.file));
  const infra = state.showProjectInfra ? infraAll.filter(l => projectLotsDrawn(l.file)) : [];
  const compare = isCompareOn() && !!planMap;
  // Một bản đồ: compose đã lọc theo ô lớp a/b — vẽ cả HT lẫn QH (SDĐ QHPK/QHCT).
  // Chia đôi HT|QH: mỗi bên một phase. (Trước đây luôn pick HT → lô QH không tương tác.)
  const pick = (list, phase) => (compare ? byPhase(list, phase) : list);
  if (map) drawLandsOn(map, pick(lands, 'HT'), pick(infra, 'HT'));
  // QH phủ kín (#mapPlan, không chia đôi): vẽ đủ HT+QH GeoJSON lên planMap — #map bị che nên
  // chỉ pick QH sẽ mất tô màu hiện trạng. Chia đôi vẫn tách QH sang planMap qua pick.
  if (planMap) {
    if (compare && !isSplitOn()) drawLandsOn(planMap, lands, infra);
    else drawLandsOn(planMap, compare ? pick(lands, 'QH') : [], compare ? pick(infra, 'QH') : []);
  }
  redrawNets();
}

const netGroups = new Map();
const netRenderers = new WeakMap();
const NET_PANE = 'projectNetPane';

function netRenderer(m) {
  let r = netRenderers.get(m);
  if (r) return r;
  if (!m.getPane(NET_PANE)) {
    const pane = m.createPane(NET_PANE);
    pane.style.zIndex = 438;
  }
  r = L.canvas({ pane: NET_PANE, padding: 0.35 });
  netRenderers.set(m, r);
  return r;
}

function netWeight(f) {
  const loai = String(f.props && f.props.loai || '');
  if (loai === 'Đường bộ' || loai === 'Cầu') return 3.2;
  if (loai === 'Đường sắt' || loai === 'Đường thủy' || loai === 'Hầm') return 2.4;
  if (loai === 'Bó vỉa' || loai === 'Mặt cắt' || loai === 'Mặt đường') return 1.3;
  return String(f.geometry && f.geometry.type || '').includes('Line') ? 2.6 : 1.4;
}

function meterText(v) {
  const s = String(v).trim();
  return /^\d+(?:[.,]\d+)?$/.test(s) ? `${s} m` : s;
}

function netTip(f) {
  const p = f.props || {};
  const loai = String(p.loai || '');
  const capLabel = /sắt/.test(loai) ? 'cấp đường sắt' : /đầu mối|công trình/.test(loai) ? 'cấp công trình' : 'cấp đường';
  return [
    f.label,
    f.phase === 'QH' ? 'quy hoạch' : 'hiện trạng',
    f.name,
    loai,
    p.capDuong && `${capLabel} ${p.capDuong}`,
    p.loGioi && `lộ giới ${meterText(p.loGioi)}`,
    p.matCat && `mặt cắt ${p.matCat}`,
    p.quyMo && `quy mô ${p.quyMo}`,
    p.congSuat && `công suất ${p.congSuat}`
  ].filter(Boolean).join(' · ');
}

function drawNetsOn(m, list) {
  const old = netGroups.get(m);
  if (old) {
    old.clearLayers();
    m.removeLayer(old);
    netGroups.delete(m);
  }
  if (!list.length) return;
  const renderer = netRenderer(m);
  const group = L.featureGroup();
  list.forEach(f => {
    const line = String(f.geometry && f.geometry.type || '').includes('Line');
    const poly = String(f.geometry && f.geometry.type || '').includes('Polygon');
    const weight = netWeight(f);
    const layer = L.geoJSON(f.geometry, {
      pane: NET_PANE,
      renderer,
      style: {
        color: f.color,
        weight,
        opacity: 0.92,
        fillColor: f.color,
        fillOpacity: line ? 0 : (poly ? 0.2 : 0),
        dashArray: f.props && f.props.loai === 'Mặt cắt' ? '1 3' : null
      },
      pointToLayer: (geo, latlng) => L.circleMarker(latlng, {
        pane: NET_PANE, renderer, radius: 4.5, color: f.color, weight: 1.5, fillColor: f.color, fillOpacity: 0.9
      })
    });
    layer.bindTooltip(netTip(f), { sticky: true, opacity: 0.95 });
    group.addLayer(layer);
  });
  group.addTo(m);
  netGroups.set(m, group);
}

function redrawNets() {
  const compare = isCompareOn() && !!planMap;
  if (isLevelPair()) {
    const paint = (m) => {
      if (!m) return;
      const side = sideOf(m);
      if (side === 'ht' || side === 'qh') {
        const phase = side === 'ht' ? 'HT' : 'QH';
        drawNetsOn(m, (state.projectNets || []).filter(f => projectLotsDrawn(f.file) && f.phase === phase));
        return;
      }
      const level = PLAN_SIDE[side];
      if (!level || m.getZoom() < PARCEL_MIN_ZOOM) { drawNetsOn(m, []); return; }
      drawNetsOn(m, (state.projectNets || []).filter(f => f.phase === 'QH' && planLevelOf(f.file) === level && schemeInteriorOn(f.file)));
    };
    paint(map);
    paint(planMap);
    return;
  }
  const raw = (state.projectNets || []).filter(f => projectLotsDrawn(f.file));
  const pick = (phase) => (compare ? raw.filter(f => f.phase === phase) : raw);
  if (map) drawNetsOn(map, pick('HT'));
  if (planMap) {
    if (compare && !isSplitOn()) drawNetsOn(planMap, raw);
    else drawNetsOn(planMap, compare ? pick('QH') : []);
  }
}

// Qua ngưỡng hoa văn TT16: vẽ lại lô hạ tầng đồ án để đổi kiểu tô
function redrawLandsOnPattern() {
  if (!map || (!state.projectInfraLots.length && !state.landParcels.length)) return;
  const detailed = tt16Detailed(map.getZoom());
  if (detailed !== landsDetailed) redrawLands();
}

// Tìm lô trong đồ án (projectLayer.js): lô QH chỉ vẽ trên bản đồ quy hoạch, lô HT trên bản đồ hiện trạng
// nên chuyển chế độ xem cho đúng giai đoạn; zoom tối thiểu PARCEL_MIN_ZOOM để lớp lô hiện ra
// Viền nằm pane riêng trên lớp lô (lô vẽ lại sau khi phóng tới sẽ đè lên overlayPane); popup chừa thanh tiêu đề
const LOT_FIND_STYLE = { color: '#fde047', weight: 4, opacity: 1, fill: false, dashArray: '8 5' };
const LOT_FIND_MS = 10000;
const LOT_FIND_PANE = 'lotFindPane';
let lotFind = null;

export function showProjectLot(lot) {
  if (!map || !lot || !lot.geometry) return;
  const qh = lot.phase === 'QH';
  if (qh && !isCompareOn()) setViewMode('QH');
  else if (!qh && !isSplitOn() && getViewMode() === 'QH') setViewMode('HT');
  const m = qh && planMap ? planMap : map;
  if (!m.getPane(LOT_FIND_PANE)) {
    const pane = m.createPane(LOT_FIND_PANE);
    pane.style.zIndex = 450;
    pane.style.pointerEvents = 'none';
  }
  const outline = L.geoJSON(lot.geometry, { style: LOT_FIND_STYLE, interactive: false, pane: LOT_FIND_PANE });
  const bounds = outline.getBounds();
  if (!bounds.isValid()) return;
  const zoom = Math.min(18, Math.max(PARCEL_MIN_ZOOM, m.getBoundsZoom(bounds.pad(0.6))));
  m.setView(bounds.getCenter(), zoom, { animate: false });
  if (lotFind) lotFind.remove();
  lotFind = outline.addTo(m);
  const shown = lotFind;
  setTimeout(() => { if (lotFind === shown) { shown.remove(); lotFind = null; } }, LOT_FIND_MS);

  if (lot.kind === 'DXF') {
    openLandPopup(lot, m);
    return;
  }
  const list = qh ? getPlanScenarioList() : state.rawDataList;
  const facilityId = touchPrimary(lot.id) || lot.id;
  const item = list.find(it => it.id === facilityId) || state.rawDataList.find(it => it.id === facilityId);
  if (item) openLandPopup(lot, m, { facility: item });
  else openLandPopup(lot, m);
}

/** Mở lô từ tham số `lo` trên link chia sẻ. Chưa có dữ liệu thì trả về false để gọi lại. */
export function openSharedLot(token) {
  const parsed = parseLotToken(token);
  if (!parsed || !map) return false;
  if (parsed.type === 'point') {
    if (!state.rawDataList.length && !(state.planDataList || []).length) return false;
    const lists = parsed.scenario === 'QH'
      ? [getPlanScenarioList(), state.planDataList, state.rawDataList]
      : [state.rawDataList, state.planDataList, getPlanScenarioList()];
    const facilityId = touchPrimary(parsed.id) || parsed.id;
    let item = null;
    for (const list of lists) {
      item = (list || []).find(it => it && (String(it.id) === facilityId || String(it.id) === parsed.id));
      if (item) break;
    }
    if (!item) return false;
    const target = item.scenario === 'QH' && planMap ? planMap : map;
    onPointClick(item, target, parcelFor(item)?.geometry || null);
    return true;
  }
  const lot = [...(state.landParcels || []), ...(state.projectInfraLots || [])]
    .find(l => l && String(l.id) === parsed.id && (!parsed.file || l.file === parsed.file) && l.phase === parsed.phase);
  if (!lot?.geometry) return false;
  showProjectLot(lot);
  return true;
}

export function setProjectInfraVisible(on) {
  state.showProjectInfra = !!on;
  redrawParcels();
  redrawLands();
}

export function setLandVisible(on) {
  state.showLand = !!on;
  composeNow();
  redrawLands();
  scheduleLots();
}

// ============================ HEATMAP ============================

function isHeatOn() {
  return document.getElementById('chk_heat')?.checked !== false;
}

// Gửi điểm dạng gọn [lat, lng, bán kính] theo nhóm, server tự dựng buffer (nhẹ hơn nhiều so với gửi polygon)
function heatmapGroups(list) {
  const groups = {};
  list.forEach(p => {
    if (!INFRA_CODES.includes(p.type) || !isApproved(p.status) || !hasValidCoord(p)) return;
    (groups[p.type] = groups[p.type] || []).push([
      Number(Number(p.lat).toFixed(6)), Number(Number(p.lng).toFixed(6)), Math.round(effectiveRadius(p))
    ]);
  });
  return groups;
}

// Danh sách điểm lớn (~27 byte/điểm) nén gzip trước khi gửi; trình duyệt cũ không có CompressionStream thì gửi JSON thường
const HEAT_GZIP_MIN_CHARS = 20000;

async function requestHeatTile(list) {
  const json = JSON.stringify({ groups: heatmapGroups(list) });
  const gz = typeof CompressionStream === 'function' && json.length >= HEAT_GZIP_MIN_CHARS;
  const body = gz
    ? await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
    : json;
  const res = await fetch(geeApi(`action=getHeatmapTile${gz ? '&gz=1' : ''}`), {
    method: 'POST',
    headers: { 'Content-Type': gz ? 'application/octet-stream' : 'application/json' },
    body
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) || {}).urlFormat || '';
}

function setLeftHeatUrl(url) {
  currentHeatUrl = url;
  layers.heatmap.clearLayers();
  tileHeatmapLayer = null;
  if (!url) return;
  const heatOpacityEl = document.getElementById('heatOpacity');
  tileHeatmapLayer = watchTiles(geeTileLayer(url, geeTileOpts({ opacity: heatOpacityEl ? heatOpacityEl.value / 100 : 0.3 })), 'Độ phủ hạ tầng');
  layers.heatmap.addLayer(tileHeatmapLayer);
}

export function setHeatOpacity(val) {
  if (typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre' || document.documentElement?.dataset?.engine === 'maplibre')) {
    try { window.__maplibreAxes?.setHeatOpacity?.(val); } catch { /* */ }
  }
  if (tileHeatmapLayer) tileHeatmapLayer.setOpacity(val);
  setPlanHeatOpacity(val);
  reviewScope?.onHeatOpacity?.(val);
}

let heatTask = null;

// Heatmap chỉ gọi GEE khi đang bật; tắt thì đánh dấu cũ để lần bật sau tính lại theo địa bàn / bán kính hiện tại
export async function refreshHeatmapOnly() {
  const seq = ++heatmapFetchSeq;
  planHeatStale = true;
  heatTask?.cancel();
  heatTask = null;
  if (reviewScope) {
    heatStale = true;
    planHeatSeq++;
    setLeftHeatUrl('');
    setPlanHeatUrl('');
    reviewScope.onHeat?.(isHeatOn());
    return;
  }
  if (!isHeatOn()) {
    heatStale = true;
    return;
  }
  heatStale = false;
  const task = heatTask = startTaskProgress('Độ phủ hạ tầng');
  try {
    const url = await requestHeatTile(getWardFilteredList(state.rawDataList));
    if (seq !== heatmapFetchSeq) { task.cancel(); return; }
    task.done();
    setLeftHeatUrl(url);
    await refreshPlanHeat();
  } catch (err) {
    if (seq === heatmapFetchSeq) {
      heatStale = true;
      task.fail();
    } else task.cancel();
    console.error("Lỗi cập nhật heatmap theo địa bàn:", err);
  }
}

// Heatmap quy hoạch trùng hiện trạng nếu trong phạm vi không có công trình mới / di dời đã duyệt
async function refreshPlanHeat() {
  if (reviewScope || !isCompareOn() || !isHeatOn()) {
    planHeatStale = true;
    return;
  }
  const seq = ++planHeatSeq;
  planHeatStale = false;
  const htList = getWardFilteredList(state.rawDataList);
  const planList = getWardFilteredList(getPlanScenarioList());
  const differs = planList.some(p => p.planChange === 'new' && isApproved(p.status))
    || htList.some(p => p.planChange === 'relocate' && isApproved(p.status));
  if (!differs) {
    setPlanHeatUrl(currentHeatUrl);
    return;
  }
  try {
    const url = await requestHeatTile(planList);
    if (seq === planHeatSeq && !reviewScope) setPlanHeatUrl(url);
  } catch (err) {
    if (seq === planHeatSeq) planHeatStale = true;
    console.warn("Lỗi cập nhật heatmap quy hoạch:", err);
  }
}

// ============================ POPUP CÔNG TRÌNH ============================

let stopFlow = null;

// Chọn công trình = chế độ âm bản: phủ xanh dương thẫm (ngoài vòng bán kính nhạt, trong vòng đậm) trên pane riêng
// nằm trên canvas buffer/heatmap/chấm công trình, dưới icon và chấm sáng; nổi bật đường tiếp cận và công trình trong phạm vi
const SEL_PANE = 'selPane';
const SEL_PANE_Z = 420;
const SEL_NAVY = '#04112b';
const SEL_OUTER_OPACITY = 0.5;
const SEL_INNER_OPACITY = 0.84;
const SEL_ACCENT = '#22d3ee';
const SEL_RING_STEPS = 96;
const WORLD_RING = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
const selRenderers = new WeakMap();

function selRendererFor(m) {
  if (!m.getPane(SEL_PANE)) {
    // Canvas trong suốt của pane này nằm trên ranh lô: không bắt chuột để click lô / ranh đồ án bên dưới
    const pane = m.createPane(SEL_PANE);
    pane.style.zIndex = SEL_PANE_Z;
    pane.style.pointerEvents = 'none';
  }
  if (!selRenderers.has(m)) selRenderers.set(m, L.canvas({ pane: SEL_PANE }));
  return selRenderers.get(m);
}

const selSvgs = new WeakMap();
function selSvgFor(m) {
  selRendererFor(m);
  if (!selSvgs.has(m)) selSvgs.set(m, L.svg({ pane: SEL_PANE }));
  return selSvgs.get(m);
}

// Lô đang chọn: một nét trắng đặc chỉ mặt ngoài mép (cùng cách thửa), không phủ hatch.
const LOT_EDGE = { color: '#ffffff', weight: 5, opacity: 1, fill: false, lineJoin: 'round', className: 'cad-parcel-outer' };

function addLotSelectMark(fg, geometry, m, tipHtml) {
  const renderer = selSvgFor(m);
  const edge = L.geoJSON(geometry, { renderer, interactive: false, style: LOT_EDGE });
  fg.addLayer(edge);
  const unclip = bindOuterEdgeClip(edge, m);
  edge.on('remove', () => unclip?.());
  if (!tipHtml) return edge;
  edge.bindTooltip(tipHtml, {
    sticky: false,
    direction: 'top',
    offset: [0, -10],
    className: 'cad-tip',
    opacity: 1,
    interactive: false
  });
  const off = bindGeomHoverTip(edge, m, geometry);
  edge.on('remove', () => off?.());
  return edge;
}

// Nền âm bản: phủ xanh đen ngoài vòng bán kính (nhạt) + trong vòng (đậm), viền nét đứt; trả về vòng tròn turf
function addNegativeRing(group, m, lat, lng, radius, innerOpacity = SEL_INNER_OPACITY) {
  const renderer = selRendererFor(m);
  const circle = turf.circle([lng, lat], radius / 1000, { steps: SEL_RING_STEPS });
  const ring = circle.geometry.coordinates[0].map(([x, y]) => [y, x]);
  group.addLayer(L.polygon([WORLD_RING, ring], { renderer, stroke: false, fillColor: SEL_NAVY, fillOpacity: SEL_OUTER_OPACITY, interactive: false }));
  group.addLayer(L.polygon(ring, { renderer, color: '#7dd3fc', weight: 1.2, opacity: 0.85, dashArray: '4,5', fillColor: SEL_NAVY, fillOpacity: innerOpacity, interactive: false }));
  m.getContainer().classList.add('sel-active');
  return circle;
}

// Viền khu đất đang chọn vẽ trên pane âm bản để vẫn nổi khi bật vùng phục vụ; không tự bật chế độ âm bản.
// soft: tiếp cận HT — glow nhẹ hơn để lộ nền vệ tinh.
function addParcelOutline(fg, geometry, renderer, color = SEL_ACCENT, soft = false) {
  if (soft) {
    fg.addLayer(L.geoJSON(geometry, { renderer, interactive: false, style: { color, weight: 5, opacity: 0.22, fill: false } }));
    fg.addLayer(L.geoJSON(geometry, { renderer, interactive: false, style: { color: '#ffffff', weight: 2, opacity: 0.95, fillColor: color, fillOpacity: 0.08 } }));
    return;
  }
  fg.addLayer(L.geoJSON(geometry, { renderer, interactive: false, style: { color, weight: 7, opacity: 0.35, fill: false } }));
  fg.addLayer(L.geoJSON(geometry, { renderer, interactive: false, style: { color: '#ffffff', weight: 2.2, opacity: 1, fillColor: color, fillOpacity: 0.12 } }));
}

// Đường theo nhóm (serviceArea.js): nền = mọi đường quanh công trình (xanh mờ kiểu bản vẽ), tới được = phần đi được trong bán kính (phát sáng).
// Vẽ từ nhóm nhỏ lên nhóm lớn để trục chính nằm trên cùng; 'unknown' = mạng lưới lưu cũ chưa phân nhóm.
const ROAD_STYLES = [
  ['kiet',    { label: 'Đường nội bộ', title: 'Kiệt, hẻm, đường không tên, đường nội bộ', color: '#a5c8ff', base: 0.6, reach: 1.2 }],
  ['unknown', { label: 'Đường chưa phân nhóm', title: 'Mạng lưới đường lưu bản cũ — Admin tải lại mạng lưới đường', color: '#fde047', base: 0.9, reach: 1.8 }],
  ['named',   { label: 'Đường khu vực', title: 'Đường phố có tên', color: '#22d3ee', base: 1.1, reach: 2.2 }],
  ['bike',    { label: 'Đường xe đạp', title: 'Đường dành riêng cho xe đạp', color: '#4ade80', base: 1, reach: 2 }],
  ['main',    { label: 'Đường trục chính', title: 'Quốc lộ, tỉnh lộ, đường chính đô thị', color: '#fbbf24', base: 1.6, reach: 3.2 }]
];
const ROAD_BASE_COLOR = '#3b6fd8';
const ROAD_GLOW_SCALE = 3.2;

function addRoadLayers(group, area, renderer) {
  ROAD_STYLES.forEach(([key, s]) => {
    if (area.allRoads[key].length) {
      group.addLayer(L.polyline(area.allRoads[key], { renderer, color: ROAD_BASE_COLOR, weight: s.base, opacity: 0.55, interactive: false }));
    }
  });
  ROAD_STYLES.forEach(([key, s]) => {
    if (!area.reachRoads[key].length) return;
    group.addLayer(L.polyline(area.reachRoads[key], { renderer, color: s.color, weight: s.reach * ROAD_GLOW_SCALE, opacity: 0.18, lineCap: 'round', lineJoin: 'round', interactive: false }));
    group.addLayer(L.polyline(area.reachRoads[key], { renderer, color: s.color, weight: s.reach, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }));
  });
}

// Công trình trong phạm vi phục vụ: vòng sáng màu theo loại (thấy được cả khi đang vẽ chấm canvas), icon DOM được giữ sáng, icon ngoài phạm vi mờ đi
function addInRangePoints(group, points, polygon, renderer, m) {
  const keys = new Set();
  points.forEach(p => {
    if (!turf.booleanPointInPolygon([Number(p.lng), Number(p.lat)], polygon)) return;
    const color = isApproved(p.status) ? (BUFFER_COLORS[layerType(p)] || SEL_ACCENT) : '#f87171';
    group.addLayer(L.circleMarker([p.lat, p.lng], { renderer, radius: 8, color, weight: 2, opacity: 1, fillColor: color, fillOpacity: 0.3, interactive: false }));
    keys.add(pointKey(p));
  });
  (m === planMap ? planRenderer : leftRenderer).highlight(keys);
}

/** Ranh vừa gắn viền chọn (lô QH / vùng QHC…): nguồn nhân bản phác thảo. */
let sketchCloneSources = [];

function setSketchCloneSources(list, m) {
  sketchCloneSources = (list || [])
    .filter(x => x?.geometry && (x.geometry.type === 'Polygon' || x.geometry.type === 'MultiPolygon'))
    .map(x => ({
      geometry: x.geometry,
      label: x.label || '',
      kind: x.kind || '',
      map: m || x.map || null
    }));
}

/** Nguồn ranh đang có viền chọn trên bản đồ (phác thảo nhân bản). */
export function getSketchCloneSources() {
  return sketchCloneSources.slice();
}

function clearSingleIsochrone() {
  singleIsoSeq++;
  sketchCloneSources = [];
  if (stopFlow) stopFlow();
  stopFlow = null;
  clearAccessPinLayout();
  accessNotes.clear();
  layers.singleIso.clearLayers();
  planLayers.singleIso.clearLayers();
  try { window.__maplibreInfra?.clear?.(); } catch { /* */ }
  [map, planMap].forEach(m => {
    if (!m) return;
    m.getContainer().classList.remove('sel-active', 'inspect-pins-tight');
  });
  leftRenderer.highlight(null);
  planRenderer.highlight(null);
}

// Công trình cấp đơn vị ở chỉ phục vụ trong phường của nó (QCVN 01:2026: đơn vị ở ⊂ phường/xã);
// cấp đô thị (kể cả THPT) phục vụ liên phường. Ranh rút gọn ~10 m cho nhẹ phép cắt và giữ vòng gửi máy chủ dưới giới hạn đỉnh.
const WARD_CLIP_TOLERANCE_DEG = 0.0001;
const wardClipCache = new Map();

function serviceClipFor(p, wardName) {
  if (p.type === '12-CSD' || layerType(p) === '6-THPT' || isNetworkType(p.type)) return null;
  if (formatCapCongTrinhLabel(p.nhomHaTang || p.capCongTrinh) === 'Cấp đô thị') return null;
  const ward = wardName && (state.wardLabelsList || []).find(w => w.name === wardName);
  if (!ward || !ward.geometry) return null;
  if (!wardClipCache.has(ward.name)) {
    let feature = null;
    try {
      feature = turf.simplify(turf.feature(ward.geometry), { tolerance: WARD_CLIP_TOLERANCE_DEG, highQuality: true });
      feature.bbox = turf.bbox(feature);
    } catch (e) { /* ranh lỗi: không giới hạn */ }
    wardClipCache.set(ward.name, feature && { key: ward.name, feature, name: ward.name });
  }
  return wardClipCache.get(ward.name);
}

// Vùng phục vụ thực tế theo mạng đường + đường giao thông làm minh chứng, hiển thị kiểu âm bản.
// points: công trình đang hiển thị để làm nổi những công trình nằm trong phạm vi.
// clip: ranh phường giới hạn vùng phục vụ (serviceClipFor), null = không giới hạn.
// Trả về { area, polygon }: area = null khi không tải được đường (khi đó polygon là vòng tròn bán kính); null nếu đã có click khác.
// roads = false: chỉ vòng tròn bán kính (khoảng cách đường chim bay: PCCC, khoảng cách an toàn nghĩa trang) → { area: null, polygon, plain: true }
export async function highlightSingleIsochrone(lat, lng, radius, group = layers.singleIso, points = [], clip = null, roads = true) {
  clearSingleIsochrone();
  const seq = singleIsoSeq;
  const m = group === planLayers.singleIso ? planMap : map;
  if ((!group || !m) && window.__qhMapEngine === 'maplibre') {
    const infra = window.__maplibreInfra;
    lat = Number(lat);
    lng = Number(lng);
    const circle = turf.circle([lng, lat], Number(radius) / 1000, { steps: 64 });
    if (!roads) {
      try { await infra?.showRadius?.([lng, lat], Number(radius)); } catch { /* */ }
      return { area: null, polygon: circle, plain: true };
    }
    try {
      const iso = await infra?.showIsochrone?.([lng, lat], { radiusM: Number(radius), withLineMetrics: true });
      if (seq !== singleIsoSeq) return null;
      const geom = iso?.feature?.geometry || iso?.polygon?.geometry || iso?.geometry;
      const polygon = geom ? turf.feature(geom) : circle;
      let areaKm2 = Number(iso?.areaKm2);
      if (!(areaKm2 > 0)) {
        try { areaKm2 = geodesicAreaM2(polygon) / 1e6; } catch { areaKm2 = 0; }
      }
      return {
        area: iso?.ok && !iso?.fallback ? { areaKm2, polygon } : null,
        polygon
      };
    } catch (err) {
      if (seq !== singleIsoSeq) return null;
      try { await infra?.showRadius?.([lng, lat], Number(radius)); } catch { /* */ }
      return { area: null, polygon: circle };
    }
  }
  if (!group || !m) return null;
  lat = Number(lat);
  lng = Number(lng);
  const renderer = selRendererFor(m);
  const circle = addNegativeRing(group, m, lat, lng, radius);
  if (clip) {
    group.addLayer(L.geoJSON(clip.feature, { interactive: false, renderer, style: { color: '#fbbf24', weight: 1.6, opacity: 0.9, dashArray: '6,4', fill: false } }));
  }
  group.addLayer(L.marker([lat, lng], { icon: L.divIcon({ className: 'sel-pulse', iconSize: [18, 18] }), interactive: false, keyboard: false, zIndexOffset: -1000 }));
  if (!roads) {
    addInRangePoints(group, points, circle, renderer, m);
    return { area: null, polygon: circle, plain: true };
  }

  try {
    const area = await computeServiceArea(lat, lng, radius, clip);
    if (seq !== singleIsoSeq) return null;
    group.addLayer(L.geoJSON(area.polygon, {
      interactive: false,
      renderer,
      style: { color: SEL_ACCENT, weight: 1.8, opacity: 0.9, fillColor: SEL_ACCENT, fillOpacity: 0.07 }
    }));
    addRoadLayers(group, area, renderer);
    addInRangePoints(group, points, area.polygon, renderer, m);
    stopFlow = startFlowAnimation(m, group, area.flowPaths);
    return { area, polygon: area.polygon };
  } catch (err) {
    if (seq !== singleIsoSeq) return null;
    console.warn("Không dựng được vùng phục vụ theo mạng đường:", err);
    let polygon = circle;
    if (clip) {
      const inWard = turf.intersect(circle, clip.feature);
      if (inWard) {
        polygon = inWard.geometry.type === 'MultiPolygon'
          ? inWard.geometry.coordinates.map(c => turf.polygon([c[0]])).sort((a, b) => geodesicAreaM2(b) - geodesicAreaM2(a))[0]
          : inWard;
      }
    }
    group.addLayer(L.geoJSON(polygon, { renderer, interactive: false, style: { color: '#7dd3fc', weight: 1.2, dashArray: '3,3', fillColor: '#38bdf8', fillOpacity: 0.12 } }));
    addInRangePoints(group, points, polygon, renderer, m);
    return { area: null, polygon };
  }
}

// Gửi loại + diện tích để server giới hạn dân số phục vụ theo chỉ tiêu m²/người
async function fetchServedPop(p, radius, polygon) {
  const res = await fetch(geeApi(`action=analyzePoint&pop=${encodeURIComponent(popQuery())}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lat: Number(p.lat), lng: Number(p.lng), radius, polygon: polygon.geometry.coordinates[0],
      id: p.id || '', name: p.name || '', type: p.type || '', nhomHaTang: p.nhomHaTang || '', size: Number(p.size) || 0
    })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const QUOTA_FORMAT = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

// Đối chiếu dân trong phạm vi với số dân diện tích công trình đáp ứng theo chỉ tiêu m²/người
function servedQuotaHtml(res, size) {
  const quota = Number(res.quota) || 0;
  if (!(quota > 0)) return '';
  if (res.capacity == null) return `<div class="pp-sub">Chưa rõ diện tích nên chưa đối chiếu chỉ tiêu ${QUOTA_FORMAT.format(quota)} m²/người.</div>`;
  const formula = `${fmtNum(size)} m² ÷ ${QUOTA_FORMAT.format(quota)} m²/người = ${fmtNum(res.capacity)} người`;
  const reach = Number(res.reachPop) || 0;
  if (reach > res.capacity) {
    const lackArea = Math.ceil((reach - res.capacity) * quota);
    return `<div class="pp-sub pp-cap-warn">${ico('alert')}Phạm vi có ~${fmtNum(reach)} người nhưng quy mô chỉ đáp ứng theo chỉ tiêu: ${formula} (thiếu ~${fmtNum(lackArea)} m²).</div>`;
  }
  return `<div class="pp-sub">Quy mô theo chỉ tiêu đáp ứng tối đa: ${formula}.</div>`;
}

function formatCapCongTrinhLabel(raw) {
  if (!raw) return "Cấp đơn vị ở";
  const original = String(raw).trim();
  const s = original
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ");

  if (s.includes("do thi") || s.includes("urban")) return "Cấp đô thị";
  if (s.includes("don vi") || s.includes("dvo")) return "Cấp đơn vị ở";
  return original;
}

// Dòng "Cấp công trình" gọn một dòng: "<công trình> (cấp …)"; y tế phân bệnh viện / trạm y tế theo cấp
const CAP_NOUNS = {
  '2-BDX': 'Bãi đỗ xe', '3-MN': 'Trường mầm non', '4-TH': 'Trường tiểu học', '5-THCS': 'Trường trung học cơ sở', '6-THPT': 'Trường trung học phổ thông',
  '8-VH': 'Nhà văn hóa, thể dục thể thao', '9-TM': 'Chợ, trung tâm thương mại', '12-CSD': 'Cơ sở nhà đất', '14-NOXH': 'Chung cư'
};
function capCongTrinhText(p) {
  if (p.type === '1-CV') {
    const park = parkTierOf(p.size, p.nhomHaTang);
    if (park.key === 'city') return 'Công viên đô thị';
    return `${park.label} ${park.urban ? 'cấp đô thị' : 'cấp đơn vị ở'}`;
  }
  const cap = formatCapCongTrinhLabel(p.nhomHaTang || p.capCongTrinh || 'Cấp đơn vị ở');
  const urban = cap === 'Cấp đô thị';
  const noun = p.type === '7-YT' ? (urban ? 'Bệnh viện' : 'Trạm y tế') : CAP_NOUNS[layerType(p)];
  return noun && /^Cấp /.test(cap) ? `${noun} ${cap.toLowerCase()}` : expandPlanWords(cap);
}

function buildDiaBanHtml(geoWard, sheetWard) {
  const geo = placeField(geoWard);
  const sheet = placeField(sheetWard);
  const name = geo.name || sheet.name;
  if (!name) return escapeHtml('—');
  let html = escapeHtml(name);
  const clean = (s) => String(s || '').replace(/^Phường\s+/i, '').replace(/^Xã\s+/i, '').replace(/^Thị trấn\s+/i, '').trim().toLowerCase();
  if (geo.name && clean(sheet.name) !== clean(geo.name)) {
    html += ` <span class="pp-warn" title="Tên phường, xã trên bảng dữ liệu khác phường, xã theo tọa độ. Cần sửa cột tên phường, xã.">${ico('alert')}Bảng dữ liệu: ${escapeHtml(sheet.name || 'trống')}</span>`;
  }
  return html;
}

function placeLabelOf(geoWard, sheetWard) {
  const geo = placeField(geoWard);
  if (geo.name) return geo.label;
  return placeField(sheetWard).label;
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const err = new Error((body && body.message) || `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// Nút con mắt cạnh nút đóng: thu bảng về một nhãn ở mép trái để xem trọn vùng phục vụ / tuyến tiếp cận;
// bấm vào nhãn (hoặc bấm lại điểm công trình / lô đất) để mở lại.
// Khi đang thu gọn, bấm ra bản đồ không đóng popup (đóng popup sẽ xóa luôn lớp vùng phục vụ / tuyến tiếp cận).
// Leaflet gắn việc đóng khi bấm bản đồ vào sự kiện preclick; _updateLayout / _updatePosition đo lại khung mà không
// dựng lại nội dung (setContent / update sẽ mất phần kết quả đã nạp chậm vào DOM).
const popupCollapse = new WeakMap();

export function addPopupCollapseToggle(popup, keepWhat, restoreHint = 'Bấm để hiện lại bảng thông tin') {
  const container = popup.getElement();
  const ownerMap = popup._map;
  if (!container || !ownerMap) return;
  container.classList.add('pp-collapsible');
  const btn = L.DomUtil.create('a', 'pp-collapse-btn', container);
  btn.href = '#';
  btn.setAttribute('role', 'button');
  btn.innerHTML = ico('eye-off');
  btn.title = `Ẩn bảng thông tin (giữ ${keepWhat} trên bản đồ)`;
  btn.setAttribute('aria-label', 'Ẩn bảng thông tin');
  const fullMinWidth = popup.options.minWidth;
  const closesOnClick = popup.options.closeOnClick ?? ownerMap.options.closePopupOnClick;
  const setCollapsed = (collapsed) => {
    container.classList.toggle('pp-collapsed', collapsed);
    container.title = collapsed ? restoreHint : '';
    ownerMap.off('preclick', popup.close, popup);
    if (!collapsed && closesOnClick) ownerMap.on('preclick', popup.close, popup);
    popup.options.minWidth = collapsed ? 0 : fullMinWidth;
    popup._updateLayout();
    popup._updatePosition();
    if (!collapsed) popup._adjustPan();
  };
  popupCollapse.set(popup, {
    isCollapsed: () => container.classList.contains('pp-collapsed'),
    expand: () => setCollapsed(false)
  });
  L.DomEvent.disableClickPropagation(btn);
  L.DomEvent.on(btn, 'click', (e) => {
    L.DomEvent.stop(e);
    setCollapsed(true);
  });
  L.DomEvent.on(container, 'click', () => {
    if (container.classList.contains('pp-collapsed')) setCollapsed(false);
  });
}

/** Popup đang thu gọn → mở lại, trả về true; popup không thu gọn → false */
export function expandCollapsedPopup(popup) {
  const ctl = popup && popup.isOpen() && popupCollapse.get(popup);
  if (!ctl || !ctl.isCollapsed()) return false;
  ctl.expand();
  return true;
}

// ============================ LỖI 1 RANH LÔ CHỨA NHIỀU CÔNG TRÌNH ============================
// Ranh lô gắn với công trình theo ID (khóa HT|ID, QH|ID). Toạ độ công trình khác cùng kịch bản rơi vào ranh này
// thường do nhập trùng điểm trên Sheet: giữ công trình sở hữu ranh (xóa nó sẽ mất ranh lô), đề xuất xóa các điểm còn lại.
// Mức đề xuất: 'dup' trùng loại + trùng tên/quy mô (gần chắc chắn trùng), 'type' trùng loại, 'overlap' điểm có ranh riêng
// (lỗi chồng lấn ranh, không xóa), 'mixed' khác loại (có thể công trình hỗn hợp hoặc sai toạ độ, cần kiểm tra).
const CONFLICT_NAME_SIMILAR = 0.6;
const CONFLICT_SIZE_TOLERANCE = 0.05;
const CONFLICT_STOP_WORDS = new Set(['truong', 'thpt', 'thcs', 'th', 'mn', 'mam', 'non', 'tieu', 'hoc', 'tram', 'y', 'te', 'phuong', 'xa']);

function nameTokens(name) {
  return new Set(String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
    .split(/[^a-z0-9]+/).filter(t => t && !CONFLICT_STOP_WORDS.has(t)));
}

function nameSimilarity(a, b) {
  const ta = nameTokens(a), tb = nameTokens(b);
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  ta.forEach(t => { if (tb.has(t)) common++; });
  return common / Math.min(ta.size, tb.size);
}

function sameSize(a, b) {
  const x = Number(a) || 0, y = Number(b) || 0;
  return x > 0 && y > 0 && Math.abs(x - y) <= CONFLICT_SIZE_TOLERANCE * Math.max(x, y);
}

function conflictVerdict(owner, q) {
  if (parcelFor(q)) return { level: 'overlap', reason: 'có ranh lô riêng chồng lấn ranh này — sửa ranh lô, không xóa điểm' };
  if (layerType(q) !== layerType(owner)) return { level: 'mixed', reason: 'khác loại hạ tầng — kiểm tra công trình hỗn hợp hay sai toạ độ, xóa nếu trùng' };
  const similar = nameSimilarity(owner.name, q.name) >= CONFLICT_NAME_SIMILAR;
  const size = sameSize(owner.size, q.size);
  if (similar || size) return { level: 'dup', reason: `trùng loại${similar ? ', trùng tên' : ''}${size ? ', trùng quy mô' : ''} — đề xuất xóa` };
  return { level: 'type', reason: 'trùng loại hạ tầng trong cùng ranh lô — đề xuất xóa' };
}

const CONFLICT_ORDER = { dup: 0, type: 1, mixed: 2, overlap: 3 };

/** Công trình khác (cùng kịch bản) có toạ độ nằm trong ranh lô của owner → [{ point, level, reason, note }] */
function findParcelConflicts(owner, geometry) {
  if (!geometry) return [];
  let feature, bbox;
  try {
    feature = turf.feature(geometry);
    bbox = turf.bbox(feature);
  } catch (e) { return []; }
  const list = owner.scenario === 'QH' ? getPlanScenarioList() : state.rawDataList;
  return list
    .filter(q => q !== owner && q.id !== owner.id && hasValidCoord(q))
    .filter(q => {
      const x = Number(q.lng), y = Number(q.lat);
      return x >= bbox[0] && x <= bbox[2] && y >= bbox[1] && y <= bbox[3] && turf.booleanPointInPolygon([x, y], feature);
    })
    .map(q => {
      const v = conflictVerdict(owner, q);
      // Điểm đề xuất xóa nhưng đã duyệt / quy mô lớn hơn: chép thông tin sang điểm giữ lại trước khi xóa
      const keepInfo = [];
      if (v.level !== 'overlap' && v.level !== 'mixed') {
        if (isApproved(q.status) && !isApproved(owner.status)) keepInfo.push('đã duyệt');
        if ((Number(q.size) || 0) > (Number(owner.size) || 0) * (1 + CONFLICT_SIZE_TOLERANCE)) keepInfo.push(`quy mô lớn hơn (${fmtNum(q.size)} m²)`);
      }
      return { point: q, ...v, note: keepInfo.length ? `Điểm này ${keepInfo.join(', ')}: chép sang ${owner.id || owner.name} trước khi xóa.` : '' };
    })
    .sort((a, b) => CONFLICT_ORDER[a.level] - CONFLICT_ORDER[b.level]);
}

function parcelConflictHtml(owner, conflicts) {
  const label = (q) => `<b>${escapeHtml(q.name)}</b> <span class="pp-sub">${escapeHtml(q.id || 'chưa có mã')} · ${escapeHtml(infraLabels[layerType(q)] || q.type)}${isApproved(q.status) ? '' : ' · chờ phê duyệt'}</span>`;
  const drops = conflicts.filter(c => c.level === 'dup' || c.level === 'type').map(c => c.point.id).filter(Boolean);
  let html = `<div class="pp-section c-red">${ico('alert')}Ranh lô chứa ${conflicts.length + 1} công trình</div><div class="pp-conflict">`;
  html += `<div class="pp-conflict-row keep"><div>${label(owner)}</div><div class="pp-sub c-green">Giữ: công trình gắn với ranh lô</div></div>`;
  conflicts.forEach((c, idx) => {
    html += `<div class="pp-conflict-row ${c.level}"><div>${label(c.point)}</div><div class="pp-sub">${escapeHtml(c.reason)}</div>`
      + (c.note ? `<div class="pp-sub pp-cap-warn">${ico('alert')}${escapeHtml(c.note)}</div>` : '')
      + `<div class="pp-conflict-actions"><button type="button" class="proof-btn js-conflict-go" data-idx="${idx}">${ico('locate')}Định vị</button>`
      + (c.point.id ? `<button type="button" class="proof-btn js-conflict-copy" data-id="${escapeHtml(c.point.id)}">Chép ID</button>` : '')
      + `</div></div>`;
  });
  if (drops.length) html += `<div class="pp-note c-orange">Đề xuất xóa các dòng ${drops.map(escapeHtml).join(', ')} trên bảng dữ liệu (cột mã đối tượng). Bản đồ cập nhật sau khi đồng bộ.</div>`;
  return html + `</div>`;
}

// Vòng nét đứt quanh các điểm vi phạm: đỏ = đề xuất xóa, cam = cần kiểm tra
function addConflictRings(fg, conflicts, renderer) {
  conflicts.forEach(c => {
    const color = c.level === 'dup' || c.level === 'type' ? '#ef4444' : '#f59e0b';
    fg.addLayer(L.circleMarker([Number(c.point.lat), Number(c.point.lng)], { renderer, radius: 16, color, weight: 2.5, dashArray: '4,3', fill: false, interactive: false }));
  });
}

let pointPopup = null;   // { popup, id, scenario } của popup công trình đang mở

/** Đóng bảng công trình đang mở (vùng phục vụ, âm bản tự gỡ theo sự kiện remove của popup) */
export function closePointPopup() {
  if (pointPopup && pointPopup.popup.isOpen()) pointPopup.popup.remove();
  pointPopup = null;
}

// Ô đầu popup công trình: hoa văn TT16 như ranh lô; loại không có ký hiệu TT16 (PCCC, nghĩa trang, xe buýt...) dùng icon
function infraSwatchHtml(p, approved) {
  const type = layerType(p);
  const key = infraStyleKey(type, parcelFor(p)?.layer, p.name);
  const css = key ? tt16SwatchCss(key, 0.6) : '';
  if (css) return `<i class="lp-swatch" style="${css}"></i>`;
  const files = ICON_FILES[type] || ICON_FILES['1-CV'];
  return `<i class="lp-swatch lp-swatch-icon" style="background-image:url(./icons/${approved ? files.approved : files.pending});"></i>`;
}

// Công trình nhập từ đồ án mang đuôi " – <file> #<stt>": bỏ đuôi, tên đầy đủ ở tooltip đầu bảng
function infraTitle(name) {
  return String(name || '').replace(/\s+–\s+[^–]*#\d+$/, '').trim() || String(name || '');
}

// Click điểm: bảng công trình. Có ranh lô (bấm lô / mở từ lô) → cùng thẻ lô đất + bán kính phục vụ.
export function onPointClick(p, targetMap = map, parcelGeometry = null) {
  if (parcelGeometry) {
    const lot = parcelFor(p) || {
      geometry: parcelGeometry,
      name: p.name,
      layer: '',
      lotCode: p.lotCode || '',
      file: p.tenQH || '',
      phase: p.scenario === 'QH' ? 'QH' : 'HT',
      area: Number(p.size) || 0,
      plan: p.plan,
      id: p.id,
      ward: p.ward
    };
    if (!lot.geometry) lot.geometry = parcelGeometry;
    openLandPopup(lot, targetMap, { facility: p });
    return;
  }
  if (pointPopup && pointPopup.id === p.id && pointPopup.scenario === p.scenario) {
    const sameMap = useMaplibreAnchoredInfraPopup(targetMap)
      ? pointPopup.popup?.isOpen?.()
      : pointPopup.popup._map === targetMap;
    if (sameMap && expandCollapsedPopup(pointPopup.popup)) return;
  }
  const approved = isApproved(p.status);
  const isCSD = p.type === "12-CSD";
  const isCSDUnapproved = isCSD && !approved;
  const itemRadius = effectiveRadius(p);
  const isPlanScenario = p.scenario === 'QH';
  const isNetwork = isNetworkType(p.type);
  const ntKind = p.type === '11-NT' ? ntKindOf(p) : null;
  // Nhà tang lễ không có khoảng cách an toàn; PCCC và nghĩa trang xét vòng tròn bán kính, trạm xe buýt theo đường đi bộ
  const noZone = !(itemRadius > 0);
  const roadArea = !(p.type === '10-PCCC' || p.type === '11-NT');

  // Chỉ để mở 1 popup công trình trên 2 bản đồ; bỏ cả ghim vị trí của lần tra cứu điểm trước
  if (map) map.closePopup();
  if (planMap) planMap.closePopup();
  if (state.tempMarker) { state.tempMarker.remove(); state.tempMarker = null; }
  clearCsdProof();

  const groups = isPlanScenario ? planLayers : layers;
  const selMap = isPlanScenario ? planMap : map;
  const selType = layerType(p);
  const geoWardNow = resolveWardNameFromCoords(Number(p.lat), Number(p.lng));
  const clip = serviceClipFor(p, geoWardNow);
  const typeLayer = groups[ICON_GROUP_KEYS[selType]];
  const inViewPoints = isCSDUnapproved ? [] : getWardFilteredList(isPlanScenario ? getPlanScenarioList() : state.rawDataList)
    .filter((q) => layerType(q) === selType && (q.type !== '12-CSD' || q === p) && hasValidCoord(q)
      && (!targetMap?.hasLayer || !typeLayer || targetMap.hasLayer(typeLayer)));
  const hasZone = !isCSDUnapproved && !noZone;
  const conflicts = findParcelConflicts(p, parcelGeometry || parcelFor(p)?.geometry);
  let selMarks = null;
  const markSelection = () => {
    if (!selMap || (!parcelGeometry && !conflicts.length)) return;
    const renderer = selRendererFor(selMap);
    selMarks = L.featureGroup();
    if (parcelGeometry) addParcelOutline(selMarks, parcelGeometry, renderer);
    addConflictRings(selMarks, conflicts, renderer);
    groups.singleIso.addLayer(selMarks);
  };
  clearSingleIsochrone();
  markSelection();
  let selSeq = singleIsoSeq;

  const typeLabel = expandPlanWords(`${infraLabels[layerType(p)] || p.type}${ntKind ? ` · ${NT_KIND_LABELS[ntKind] || ''}` : ''}`);
  const capCongTrinh = expandPlanWords(capCongTrinhText(p));
  const kind = isNetwork ? typeLabel : capCongTrinh;
  const kindTip = p.type === '1-CV' && !(Number(p.size) > 0) ? ' title="Chưa rõ diện tích: hạng cây xanh suy theo cấp trên bảng dữ liệu"' : '';
  const title = lotHeading(infraTitle(p.name), p.lotCode, kind) || infraTitle(p.name);

  // Đầu bảng giữ .pp-title để nút ẩn thu popup về nhãn tên
  let html = `<div class="pp land-popup">`;
  html += `<div class="pp-title lp-head" title="${escapeHtml(p.name)}">${infraSwatchHtml(p, approved)}<div class="lp-head-main">`
    + `<div class="lp-title-row"><span class="lp-title">${escapeHtml(title)}</span>`
    + `<span class="lp-phase lp-phase-${isPlanScenario ? 'qh' : 'ht'}">${isPlanScenario ? 'Quy hoạch' : 'Hiện trạng'}</span>`
    + `${approved ? '' : '<span class="badge-pending">Chờ duyệt</span>'}</div>`
    + (kind ? `<div class="lp-kind"${kindTip}>${escapeHtml(kind)}</div>` : '')
    + `</div></div>`;
  const planInfo = PLAN_CHANGE_INFO[p.planChange];
  const showSize = !isNetwork || p.type === '11-NT' || p.type === '14-NOXH' || Number(p.size) > 0;
  let sizeText = `${fmtNum(p.size)}&nbsp;m²`;
  let sizeNote = '';
  let sizeColor = '';
  if (planInfo) {
    const otherSize = isPlanScenario
      ? (p.planChange === 'new' ? '' : ` · hiện trạng ${fmtNum(p.sizeHT)} m²`)
      : (p.planChange === 'relocate' ? '' : ` → quy hoạch ${fmtNum(p.sizeQH)} m²`);
    sizeNote = `${planInfo.label}${otherSize}`;
    sizeColor = planInfo.color;
  }
  if (showSize && ntKind && !(Number(p.size) > 0)) { sizeText = 'chưa rõ'; sizeNote = ''; sizeColor = ''; }
  html += `<div class="lp-specs">${showSize ? areaSpecHtml(sizeText, sizeNote, sizeColor) : ''}${lotStatsHtml(p.plan)}</div>`;

  const radiusLabel = p.type === '13-BUS' ? 'Phạm vi đi bộ' : ntKind ? 'Khoảng cách an toàn' : 'Bán kính phục vụ';
  const radiusRef = p.type === '13-BUS' ? 'Mục 2.8.3.3' : p.type === '10-PCCC' ? 'Mục 2.5.13.1' : ntKind ? 'Bảng 23' : '';
  const projectHtml = p.tenQH ? projectValueHtml(p.tenQH, catalogEntry(p.tenQH)) : '';
  html += `<div class="lp-meta lp-info">`;
  if (projectHtml) html += metaRow('Đồ án', projectHtml, 'lp-project-row');
  html += `<div class="pp-row"><span class="js-place-label">${escapeHtml(placeLabelOf(geoWardNow, p.ward))}</span><b class="js-ward">${buildDiaBanHtml(geoWardNow, p.ward)}</b></div>`;
  const splitKey = isPlanScenario ? 'sizeQH' : 'sizeHT';
  const splitParts = (p.wardParts || []).filter(pt => Number(pt[splitKey]) > 0);
  if (splitParts.length) {
    const rest = Math.max(0, Number(p.size) - splitParts.reduce((s, pt) => s + Number(pt[splitKey]), 0));
    const partLine = (ward, m2) => `${escapeHtml(placeField(ward).name || ward || 'Phần chính')}: ${fmtNum(Math.round(m2))}&nbsp;m²`;
    html += `<div class="pp-row"><span>Vắt ranh</span><b>${partLine(p.ward, rest)}${splitParts.map(pt => `<br>${partLine(pt.ward, Number(pt[splitKey]))}`).join('')}<br><span class="pp-sub">Diện tích chỉ tiêu phường tính theo từng phần</span></b></div>`;
  }
  if (!isCSDUnapproved && !parcelGeometry) {
    const refHtml = radiusRef ? ` <span class="pp-sub">(${radiusRef})</span>` : '';
    html += `<div class="pp-row"><span>${radiusLabel}</span><b class="c-cyan">${noZone ? 'không quy định' : `${fmtNum(itemRadius)}&nbsp;m`}${refHtml}</b></div>`;
  }
  if (p.qhProven) {
    html += `<div class="pp-row qh-proven"><span>Nguồn</span><b>Xác định từ file quy hoạch</b></div>`;
    if (p.qhReason) html += `<div class="pp-sub qh-proven-reason">${escapeHtml(expandPlanWords(p.qhReason))}</div>`;
  }
  const riskData = peekInfraRisk();
  if (riskData) html += `<div class="pp-row js-risk"><span>Rủi ro khí hậu</span><span class="pp-loading">${ico('clock')}đang tải...</span></div>`;
  html += `</div>`;

  const servedCls = approved ? 'c-orange' : 'c-red';
  const showServed = !isCSD && !noZone;
  const servedLabel = ntKind ? 'Dân số trong vùng cách ly' : `Dân số phục vụ${approved ? '' : ' dự kiến'}`;
  const showArea = hasZone && roadArea;
  const canAnalyze = showArea || showServed;
  let analyzeLabel = '';
  let analyzeTip = '';
  if (canAnalyze) {
    analyzeLabel = `Xem ${radiusLabel.toLowerCase()}`;
    if (parcelGeometry) {
      const refNote = radiusRef ? `, ${radiusRef}` : '';
      analyzeTip = `Phóng tới toàn ${radiusLabel.toLowerCase()}, bật chế độ âm bản, dựng phạm vi thực tế và tính dân số phục vụ (${fmtNum(itemRadius)} m${refNote})`;
    } else if (showArea) {
      analyzeTip = 'Bật chế độ âm bản, dựng vùng phục vụ theo mạng đường và tính dân số (tốn thời gian, chỉ chạy khi bấm)';
    } else {
      analyzeTip = `Bật chế độ âm bản theo ${radiusLabel.toLowerCase()} (đường chim bay) và tính dân số`;
    }
  }
  const lotGeom = parcelGeometry || parcelFor(p)?.geometry || null;
  if (lotGeom) html += lotBuildupSlotHtml();
  if (conflicts.length) html += parcelConflictHtml(p, conflicts);
  if (isCSD && approved) {
    html += `<div class="pp-section c-orange">${ico('bulb')}ĐỀ XUẤT CHUYỂN ĐỔI CÔNG NĂNG <span class="pp-sub">(căn cứ quy hoạch)</span></div>`;
    html += `<div class="js-csd"><div class="pp-loading">${ico('clock')}Đang tính toán không gian...</div></div>`;
  }
  if (!approved) {
    html += state.currentUserRole === "ADMIN"
      ? `<button type="button" class="js-approve popup-approve-btn">${ico('check')}PHÊ DUYỆT CHÍNH THỨC (ADMIN)</button>`
      : `<div class="pp-note c-orange">${ico('clock')}Đang chờ Quản trị viên (Admin) phê duyệt.</div>`;
  }
  html += `</div>`;

  let popup;
  if (useMaplibreAnchoredInfraPopup(targetMap)) {
    closeInfraPointPopup();
    popup = wrapInfraPopup(openInfraPointPopup(html, p.lng, p.lat));
  } else {
    popup = openDockPopup(targetMap, 'infra-popup', html);
  }
  if (!popup) return;
  popup.getElement()?.querySelector('.js-approve')?.addEventListener('click', () => approvePointStatus(p.id));
  popup.getElement()?.querySelectorAll('.js-conflict-go').forEach(btn => btn.addEventListener('click', (e) => {
    L.DomEvent.stop(e);
    onPointClick(conflicts[Number(btn.dataset.idx)].point, targetMap);
  }));
  popup.getElement()?.querySelectorAll('.js-conflict-copy').forEach(btn => btn.addEventListener('click', (e) => {
    L.DomEvent.stop(e);
    navigator.clipboard?.writeText(btn.dataset.id)
      .then(() => showToast(`Đã chép ID ${btn.dataset.id}`, 'success'))
      .catch(() => showToast(`Không chép được, ID: ${btn.dataset.id}`, 'error'));
  }));
  addPopupCollapseToggle(popup, parcelGeometry ? 'ranh khu đất và vùng phục vụ' : 'vùng phục vụ');

  // Kết quả tải chậm chỉ ghi vào đúng popup này (popup đã đóng / đã mở popup khác thì bỏ qua)
  const fill = (selector, content) => {
    if (!popup.isOpen()) return;
    const el = popup.getElement()?.querySelector(selector);
    if (!el) return;
    el.innerHTML = content;
    popup._updateLayout();
    popup._updatePosition();
  };

  let analysisDone = false;
  const runAnalysis = () => {
    if (!popup.isOpen() || analysisDone) return;
    analysisDone = true;
    popup.getElement()?.querySelector('.pp-radius-btn')?.classList.add('is-on');
    let rows = '';
    if (showArea) rows += `<div class="pp-row js-area"><span>Phạm vi thực tế</span><span class="pp-loading">${ico('clock')}đang dựng theo mạng đường...</span></div>`;
    if (showServed) rows += `<div class="pp-row pp-served js-served"><span>${servedLabel}</span><span class="pp-loading">${ico('clock')}đang tính...</span></div>`;
    const info = popup.getElement()?.querySelector('.lp-info');
    if (info && rows) info.insertAdjacentHTML('beforeend', rows);
    popup._updateLayout();
    popup._updatePosition();

    const areaPromise = showArea
      ? highlightSingleIsochrone(p.lat, p.lng, itemRadius, groups.singleIso, inViewPoints, clip, true)
      : null;
    if (!showArea) highlightSingleIsochrone(p.lat, p.lng, itemRadius, groups.singleIso, inViewPoints, clip, false);
    focusServiceRadius(targetMap, p.lat, p.lng, itemRadius);
    markSelection();
    selSeq = singleIsoSeq;

    if (areaPromise) {
      areaPromise.then(r => {
        if (r && selMarks && groups.singleIso.hasLayer(selMarks)) selMarks.bringToFront();
        if (!r || r.plain) return;
        if (r.area) {
          fill('.js-area', `<span>Phạm vi thực tế</span><b class="c-green">${r.area.areaKm2.toFixed(2)} km²</b>`);
        } else {
          fill('.js-area', `<span>Phạm vi thực tế</span><span class="pp-sub">máy chủ dữ liệu đường (OpenStreetMap) đang quá tải — tạm hiển thị vòng tròn bán kính, bấm lại công trình sau ít phút.</span>`);
        }
      });
    }

    if (showServed) {
      const scope = clip ? `, nội bộ ${escapeHtml(clip.name)}` : ', kể cả phường lân cận';
      // Bảng 23 áp dụng khi xây mới: nghĩa trang hiện hữu có dân trong vùng cách ly chỉ cảnh báo (đánh giá tác động môi trường)
      const ntNote = (n) => (!ntKind ? '' : n > 0
        ? `<div class="pp-sub pp-cap-warn">${ico('alert')}Có dân cư trong khoảng cách an toàn: nghĩa trang hiện hữu cần đánh giá tác động môi trường; xây mới phải bảo đảm khoảng cách theo Bảng 23.</div>`
        : `<div class="pp-sub">Không có dân cư trong khoảng cách an toàn.</div>`);
      Promise.resolve(areaPromise)
        .then(r => {
          const polygon = r ? r.polygon : turf.circle([Number(p.lng), Number(p.lat)], itemRadius / 1000, { steps: 64 });
          return fetchServedPop(p, itemRadius, polygon).then(res => ({ res, real: !!(r && r.area) }));
        })
        .then(({ res, real }) => fill('.js-served', `<span>${servedLabel}</span><div><b class="${ntKind && res.servedPop > 0 ? 'c-red' : servedCls}">~${fmtNum(res.servedPop || 0)} người</b> <span class="pp-sub">(${real ? 'trong phạm vi thực tế' : 'trong vòng tròn'}${scope})</span>${res.popFallback ? '<div class="pp-sub">Chưa có bảng điểm nhà ở, đang đếm pixel cũ.</div>' : ''}${res.popScaleNote ? `<div class="pp-sub">${escapeHtml(res.popScaleNote)}</div>` : ''}${servedQuotaHtml(res, p.size)}${ntNote(res.servedPop || 0)}</div>`))
        .catch(() => fill('.js-served', `<span>${servedLabel}</span><span class="pp-sub">chưa tính được (GEE đang bận), mở lại sau.</span>`));
    }
  };

  const center = lotCenterOf(parcelGeometry, p.lat, p.lng);
  // Icon mật độ trước fillLotBuildup: tránh attachLotBuildup gắn thêm nút chữ trùng.
  addLotLocateTools(popup, {
    lat: center?.lat, lng: center?.lng,
    token: p.id ? pointToken(p.scenario, p.id) : '',
    project: p.tenQH || '',
    title,
    analyzeLabel: canAnalyze ? analyzeLabel : '',
    analyzeTip: canAnalyze ? analyzeTip : '',
    onAnalyze: canAnalyze ? runAnalysis : null,
    buildup: !!lotGeom
  });
  if (lotGeom) fillLotBuildup(popup, { geometry: lotGeom });
  bindDossier(popup, p.tenQH);
  if (parcelGeometry) addLotEditButton(popup, { kind: 'INFRA', item: p });
  pointPopup = { popup, id: p.id, scenario: p.scenario };
  if (!parcelGeometry) {
    if (useMaplibreAnchoredInfraPopup(targetMap)) flyToVisible([p.lat, p.lng], 15, { animate: false, duration: 0 });
    else focusServiceRadius(targetMap, p.lat, p.lng, 0);
  } else {
    try { nudgeOffDock(targetMap, L.geoJSON(parcelGeometry).getBounds()); } catch (e) { /* ranh không đọc được thì giữ khung hình */ }
  }
  // Đóng popup thì thoát chế độ âm bản (trừ khi đã chọn công trình khác / chuyển sang thuyết minh CSD)
  popup.on('remove', () => { if (singleIsoSeq === selSeq) clearSingleIsochrone(); });
  riskData?.then(d => {
    const el = popup.isOpen() && popup.getElement()?.querySelector('.js-risk > :last-child');
    if (el) { el.outerHTML = `<b>${riskSummaryHtml(p, d)}</b>`; popup._updateLayout(); popup._updatePosition(); }
  }).catch(() => popup.getElement()?.querySelector('.js-risk')?.remove());

  if (!geoWardNow) {
    fetchJson(geeApi(`action=getWardFromPoint&lat=${p.lat}&lng=${p.lng}`))
      .then(res => {
        fill('.js-ward', buildDiaBanHtml(res.ward, p.ward));
        const lab = popup.isOpen() && popup.getElement()?.querySelector('.js-place-label');
        if (lab) lab.textContent = placeLabelOf(res.ward, p.ward);
      })
      .catch(() => {});
  }

  if (isCSD && approved) {
    const csdQuery = `id=${encodeURIComponent(p.id || '')}&lat=${p.lat}&lng=${p.lng}&size=${Number(p.size) || 0}`;
    fetchJson(geeApi(`action=analyzeCSD&${csdQuery}&pop=${encodeURIComponent(popQuery())}`))
      .then(res => {
        const suggestions = res.suggestions || [];
        let sugHtml = "";
        suggestions.forEach((s, idx) => {
          if (s.status === 'commercial') {
            sugHtml += `<div class="sug-card priority"><div>${ico('flag')}<b>${escapeHtml(s.label)}</b> <span class="badge-priority">ĐỀ XUẤT</span></div>
              <div class="pp-sub">${escapeHtml(s.note || '')}: khai thác quỹ đất cho thương mại, dịch vụ.</div></div>`;
            return;
          }
          const priorityBadge = s.isTopPriority ? `<span class="badge-priority">ƯU TIÊN HÀNG ĐẦU</span>` : "";
          const cls = s.isTopPriority ? "sug-card priority" : "sug-card";
          const estimateNote = s.coverageMethod === 'estimate' ? ` <span title="GEE bận: ước lượng theo diện tích">(ước lượng)</span>` : '';
          const basisNote = s.basis === 'scale'
            ? `Bù thiếu quy mô: theo quy hoạch phường đạt <b class="c-red">${fmtNum(s.currentScalePct)}%</b> → <b class="c-green">${fmtNum(Math.min(100, s.currentScalePct + s.scaleAddPct))}%</b> (độ phủ không tăng)`
            : `Bổ sung <b class="c-green">${fmtNum(s.scaleAddPct)}%</b> quy mô, <b class="c-cyan">${fmtNum(s.coverageAddPct)}%</b> độ phủ${estimateNote}`
              + (s.capacityLimited ? `<br>Quy mô chỉ đáp ứng ~${fmtNum(s.capacity)} người (${QUOTA_FORMAT.format(s.quota)} m²/người)` : '');
          sugHtml += `<div class="${cls}"><div>${ico('flag')}<b>${escapeHtml(s.label)}</b> ${priorityBadge}</div>
            <div class="pp-sub">${basisNote}</div>
            <button type="button" class="proof-btn" data-idx="${idx}">${ico('book')}Xem chi tiết</button></div>`;
        });
        (res.ineligible || []).forEach(inEl => {
          sugHtml += `<div class="sug-card ineligible">${ico('error')}<b>${escapeHtml(inEl.label)}</b> (Không đủ DT min: ${fmtNum(inEl.minSize)} m²)</div>`;
        });
        const base = sugHtml || `<div class="sug-card">${ico('check')}Theo quy hoạch, phường đã đủ quy mô các loại hạ tầng khu đất đáp ứng được diện tích tối thiểu.</div>`;
        fill('.js-csd', base + `<div class="pp-note c-red">(Cần phê duyệt)</div>`);
        popup.getElement()?.querySelectorAll('.proof-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const fitOpts = popupFitOptions(targetMap, 300, 50);
            clearSingleIsochrone();
            showCsdProof(p, suggestions[Number(btn.dataset.idx)], targetMap, {
              padTopLeft: fitOpts.autoPanPaddingTopLeft,
              padBottomRight: fitOpts.autoPanPaddingBottomRight
            });
          });
        });
      })
      .catch(err => fill('.js-csd', `<div class="sug-card ineligible">${err.status === 400
        ? escapeHtml(err.message)
        : 'Chưa tính được đề xuất (GEE đang bận), mở lại sau.'}</div>`));
  }
}

// Bay tới công trình (từ bảng chi tiết phường) rồi mở popup của nó
export function zoomToPoint(lat, lng, name) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  // MapLibre: fly + mở popup điểm HT nếu có trong state.
  const mlOn = typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre' || document.documentElement?.dataset?.engine === 'maplibre');
  if (!map && mlOn) {
    const near = (it) => Math.abs(Number(it.lat) - lat) < 1e-5 && Math.abs(Number(it.lng) - lng) < 1e-5;
    const item = (state.rawDataList || []).find(near) || getPlanScenarioList().find(near);
    flyToVisible([lat, lng], 17, { animate: true, duration: 0.8 });
    if (item) {
      try { onPointClick(item); } catch { /* */ }
    }
    return;
  }
  if (!map) return;
  map.closePopup();
  if (planMap) planMap.closePopup();
  const near = (it) => Math.abs(Number(it.lat) - lat) < 1e-5 && Math.abs(Number(it.lng) - lng) < 1e-5;
  // Công trình chỉ có ở quy hoạch: lấy bản ghi theo kịch bản QH (quy mô QH) và mở trên bản đồ quy hoạch nếu đang so sánh
  const item = state.rawDataList.find(near) || getPlanScenarioList().find(near);
  if (item) {
    onPointClick(item, item.scenario === 'QH' && isCompareOn() && planMap ? planMap : map);
    return;
  }

  let opened = false;
  const open = () => {
    if (opened) return;
    opened = true;
    L.popup(popupFitOptions(map, 300, 50))
      .setLatLng([lat, lng])
      .setContent(`<div class="pp"><div class="pp-title">${escapeHtml(name)}</div><div class="pp-row"><span>Tọa độ</span><b>${lat.toFixed(5)}, ${lng.toFixed(5)}</b></div></div>`)
      .openOn(map);
  };
  map.once('moveend', open);
  setTimeout(open, 1600);
  flyToVisible([lat, lng], 17, { animate: true, duration: 1.2 });
}

/** pv: phiên bản vùng hiệu chỉnh dân cư Admin vừa lưu (bỏ qua cache CDN, thay ảnh đang hiển thị) */
let popTask = null;

export let popLayerMeta = { popSource: null, popFallback: false, popFromTable: false, max: null };

function paintPopLegend(data) {
  const title = document.getElementById('popLegendTitle');
  const ticks = document.getElementById('popLegendTicks');
  if (!title || !ticks) return;
  const max = Number(data && data.max) || 30;
  const nha = max >= 30;
  title.textContent = nha ? 'Người / ô 30 m' : 'Pixel cũ (so sánh)';
  const mid = Math.round(max / 2);
  ticks.innerHTML = `<span>0</span><span>${mid}</span><span>≥${max}</span>`;
}

function popLayerHintText(data) {
  if (!data) return '';
  if (data.popFallback) {
    return data.popScaleNote ? `(tạm pixel cũ — ${data.popScaleNote})` : '(tạm pixel cũ — chưa có bảng điểm nhà ở)';
  }
  if (data.popFromTable) {
    const cell = Number(data.popScale) > 30 ? `${data.popScale} m` : '30 m';
    return data.popScaleNote ? `(nhà ở, ô ${cell}, từ bảng điểm)` : '(nhà ở, ô 30 m, từ bảng điểm)';
  }
  return data.popSource === 'nha' ? '(nhà ở, ô 30 m)' : '(pixel cũ)';
}

export async function loadPopulationLayer(pv) {
  if (!map) return;
  popTask?.cancel();
  const task = popTask = startTaskProgress('Phân bổ dân cư');
  try {
    const res = await fetch(geeApi(`action=getPopRasterTile&pop=${encodeURIComponent(popQuery())}${pv ? `&pv=${pv}` : ''}`));
    const data = await res.json();
    if (data.urlFormat) {
      popLayerMeta = { popSource: data.popSource || null, popFallback: !!data.popFallback, popFromTable: !!data.popFromTable, max: data.max || null };
      const hint = document.getElementById('popLayerHint');
      if (hint) hint.textContent = popLayerHintText(data);
      paintPopLegend(data);
      const popOpacityEl = document.getElementById('popOpacity');
      const opacity = popOpacityEl ? popOpacityEl.value / 100 : 0.6;
      layers.pop.clearLayers();
      planLayers.pop?.clearLayers();
      const left = watchTiles(geeTileLayer(data.urlFormat, geeTileOpts({ opacity })), 'Phân bổ dân cư');
      const right = watchTiles(geeTileLayer(data.urlFormat, geeTileOpts({ opacity })), 'Phân bổ dân cư');
      task.done();
      layers.pop.addLayer(left);
      planLayers.pop.addLayer(right);
      if (pv) popLayerPromise = Promise.resolve(true);
      return true;
    }
  } catch (err) {
    console.error("Lỗi tải lớp raster dân số:", err);
  }
  task.fail('Không tải được lớp phân bổ dân cư');
  return false;
}

// Lớp dân cư mặc định tắt: chỉ gọi GEE lần đầu người dùng bật (lỗi thì lần bật sau thử lại)
let popLayerPromise = null;
export function ensurePopulationLayer() {
  if (!popLayerPromise) {
    popLayerPromise = loadPopulationLayer().then(ok => {
      if (!ok) popLayerPromise = null;
      return ok;
    });
  }
  return popLayerPromise;
}

if (typeof window !== 'undefined') {
  window.addEventListener(POP_METHOD_EVENT, (e) => {
    if (!e.detail || e.detail.kind !== 'method') return;
    popLayerMeta = { popSource: null, popFallback: false, popFromTable: false, max: null };
    popLayerPromise = null;
    const hint = document.getElementById('popLayerHint');
    if (hint) hint.textContent = '';
    if (document.getElementById('chk_pop')?.checked) loadPopulationLayer();
  });
}

// ============================ TRA CỨU TẠI VỊ TRÍ ============================

const ROUTE_CANDIDATES = 4;   // mỗi nhóm thử vài công trình gần nhất theo đường chim bay (gần nhất chưa chắc đi đường gần nhất)
const WALK_M_PER_MIN = 80;    // đi bộ ~4,8 km/h
const fmtDist = (m) => (m >= 1000 ? `${fmtNum(Math.round(m / 100) / 10)} km` : `${fmtNum(Math.round(m / 10) * 10)} m`);

// legacy: đúng luật tra cứu cũ (8 nhóm, type gốc; Tiểu học không lấy trường mang tên THPT).
function routeCode(item, codes, legacy) {
  if (legacy) {
    if (!codes.includes(item.type)) return null;
    if (item.type === '4-TH' && layerType(item) !== '4-TH') return null;
    return item.type;
  }
  const code = layerType(item) || item.type;
  return codes.includes(code) ? code : null;
}

function coverageCode(item, codes, legacy) {
  if (legacy) return codes.includes(item.type) ? item.type : null;
  const code = layerType(item) || item.type;
  return codes.includes(code) ? code : null;
}

// PCCC dùng đúng ngưỡng Mục 2.5.13.1 đã có ở mục mạng lưới; các nhóm còn lại theo bán kính công trình.
function serveRadius(item, code, wardName, legacy) {
  if (!legacy && code === '10-PCCC') return /^xã\s/i.test(String(wardName || '').trim()) ? 5000 : 3000;
  return effectiveRadius(item);
}

// Ứng viên chỉ đường của mỗi nhóm: công trình đã duyệt gần nhất theo đường chim bay; nhóm Tiểu học không lấy trường THPT
function nearestByGroup(source, lat, lng, codes = INFRA_CODES, legacy = true) {
  const out = {};
  codes.forEach(code => { out[code] = []; });
  source.forEach(item => {
    const code = routeCode(item, codes, legacy);
    if (!code || !isApproved(item.status) || !hasValidCoord(item)) return;
    const ilat = Number(item.lat), ilng = Number(item.lng);
    out[code].push({ lat: ilat, lng: ilng, ref: item, d: distanceMeters(lat, lng, ilat, ilng) });
  });
  codes.forEach(code => { out[code] = out[code].sort((a, b) => a.d - b.d).slice(0, ROUTE_CANDIDATES); });
  return out;
}

// Nhãn biến động quy hoạch của công trình (chỉ ở bản đồ quy hoạch): Quy hoạch mới / Mở rộng / Thu hẹp
function planTagHtml(it, isPlan) {
  const info = isPlan ? PLAN_CHANGE_INFO[it.planChange] : null;
  return info ? ` <span class="plan-tag" style="--tag:${info.color};">${info.label}</span>` : '';
}

const ACCESS_NAME_CAP = 8;

function accessNameList(items) {
  const names = items.map(it => escapeHtml(infraTitle(it.name || 'Công trình')));
  if (names.length <= ACCESS_NAME_CAP) return names.join(', ');
  return `${names.slice(0, ACCESS_NAME_CAP).join(', ')} và ${names.length - ACCESS_NAME_CAP} công trình khác`;
}

// Gom tên Hiện trạng / Quy hoạch — một nhãn nhóm, không gắn tem từng công trình
function coveredAccessHtml(items, isPlan) {
  if (!items.length) return '';
  if (!isPlan) return `<div class="c-cyan">${accessNameList(items)}</div>`;
  const ht = [];
  const qh = [];
  items.forEach(it => {
    if (PLAN_CHANGE_INFO[it.planChange]) qh.push(it);
    else ht.push(it);
  });
  const rows = [];
  if (ht.length) {
    rows.push(`<div class="access-bucket"><span class="access-bucket-k">Hiện trạng</span>${accessNameList(ht)}</div>`);
  }
  if (qh.length) {
    rows.push(`<div class="access-bucket"><span class="access-bucket-k access-bucket-qh">Quy hoạch</span>${accessNameList(qh)}</div>`);
  }
  return rows.join('') || `<div class="c-cyan">${accessNameList(items)}</div>`;
}

const ACCESS_PIN_W = 168;
const ACCESS_PIN_H = 40;
const ACCESS_PIN_STEP = 28;
const ACCESS_PIN_ANGLES = [0, 45, -45, 90, -90, 135, -135, 180];
let accessPinLayout = null;

function clearAccessPinLayout() {
  if (!accessPinLayout) return;
  const { map: m, onView } = accessPinLayout;
  if (m && onView) {
    m.off('zoomend', onView);
    m.off('moveend', onView);
  }
  accessPinLayout = null;
}

function syncAccessPinZoom(m) {
  if (!m) return;
  m.getContainer().classList.toggle('inspect-pins-tight', m.getZoom() < 16);
}

function boxesOverlap(a, b) {
  return !(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y);
}

function layoutAccessPins(m, markers, anchors) {
  if (!m || !markers.length) return;
  const placed = [];
  markers.forEach((marker, i) => {
    const base = anchors[i];
    if (!base || !marker) return;
    const origin = L.latLng(base[0], base[1]);
    let chosen = origin;
    let chosenBox = null;
    for (const ang of ACCESS_PIN_ANGLES) {
      const rad = (ang * Math.PI) / 180;
      const pt = m.latLngToContainerPoint(origin);
      const dx = ang === 0 ? 0 : Math.cos(rad) * ACCESS_PIN_STEP;
      const dy = ang === 0 ? 0 : Math.sin(rad) * ACCESS_PIN_STEP;
      const cand = L.point(pt.x + dx, pt.y + dy);
      const box = {
        x: cand.x - ACCESS_PIN_W / 2,
        y: cand.y - ACCESS_PIN_H,
        w: ACCESS_PIN_W,
        h: ACCESS_PIN_H
      };
      if (placed.some((p) => boxesOverlap(box, p))) continue;
      chosen = m.containerPointToLatLng(cand);
      chosenBox = box;
      break;
    }
    if (!chosenBox) {
      const pt = m.latLngToContainerPoint(origin);
      chosenBox = { x: pt.x - ACCESS_PIN_W / 2, y: pt.y - ACCESS_PIN_H, w: ACCESS_PIN_W, h: ACCESS_PIN_H };
    }
    placed.push(chosenBox);
    marker.setLatLng(chosen);
  });
}

function bindAccessPinLayout(m, markers, anchors) {
  clearAccessPinLayout();
  if (!m || !markers.length) return;
  const apply = () => {
    if (accessPinLayout && accessPinLayout.seq !== singleIsoSeq) return;
    syncAccessPinZoom(m);
    layoutAccessPins(m, markers, anchors);
  };
  accessPinLayout = { map: m, markers, anchors, seq: singleIsoSeq, onView: apply };
  m.on('zoomend', apply);
  m.on('moveend', apply);
  apply();
}

function drawAccessRouteLines(group, renderer, routed) {
  const layers = [];
  routed.slice().reverse().forEach((r) => {
    const color = BUFFER_COLORS[r.code] || SEL_ACCENT;
    const line = { renderer, lineCap: 'round', lineJoin: 'round', interactive: false };
    layers.push(L.polyline(r.path, { ...line, color: '#020617', weight: 3.2, opacity: 0.28 }));
    layers.push(L.polyline(r.path, {
      ...line,
      color,
      weight: 2.2,
      opacity: 0.82,
      dashArray: '7,8'
    }));
  });
  layers.forEach((layer) => group.addLayer(layer));
  return layers;
}

// Tuyến theo mạng giao thông từ vị trí tra cứu tới công trình gần nhất mỗi nhóm: nét đứt cắt tại ranh lô,
// chấm sáng chạy dọc tuyến; nhóm không nối được đường thì ghi khoảng cách chim bay.
async function showAccessRoutes(lat, lng, m, cands, popup, seq, hiKeys) {
  const isPlan = m === planMap;
  const group = isPlan ? planLayers.singleIso : layers.singleIso;
  const box = () => (popup.isOpen() ? popup.getElement()?.querySelector('.js-routes') : null);
  const codes = Object.keys(cands).filter(code => cands[code].length);
  if (!codes.length) {
    const el = box();
    if (el) el.innerHTML = `<div class="sug-card ineligible">(Chưa có công trình đã duyệt)</div>`;
    return;
  }
  let result = null, error = null;
  try { result = await computeAccessRoutes(lat, lng, cands); } catch (err) { error = err; }
  if (seq !== singleIsoSeq) return;

  const rows = codes.map(code => {
    const r = result && result.routes[code];
    return r ? { code, item: r.ref, distM: r.distM, path: r.path } : { code, item: cands[code][0].ref, airM: cands[code][0].d };
  }).sort((a, b) => (a.path ? 0 : 1e9) + (a.distM ?? a.airM) - ((b.path ? 0 : 1e9) + (b.distM ?? b.airM)));

  const renderer = selRendererFor(m);
  let routed = rows.filter(r => r.path).map((r) => ({ ...r, path: r.path.slice() }));
  let routeLayers = drawAccessRouteLines(group, renderer, routed);
  const rings = rows.map(r => {
    const color = BUFFER_COLORS[r.code] || SEL_ACCENT;
    const ring = L.circleMarker([Number(r.item.lat), Number(r.item.lng)], { renderer, radius: 7, color, weight: 2, fillColor: color, fillOpacity: 0.2, interactive: false });
    group.addLayer(ring);
    hiKeys.add(pointKey(r.item));
    accessNotes.set(r.item.id, r.path ? fmtDist(r.distM) : `≈ ${fmtDist(r.airM)} chim bay`);
    return ring;
  });
  (isPlan ? planRenderer : leftRenderer).highlight(hiKeys);
  if (routed.length) stopFlow = startFlowAnimation(m, group, routed.map(r => r.path));

  const el = box();
  if (!el) return;
  let html = error ? `<div class="pp-note c-orange">${ico('alert')}Chưa tải được mạng đường (${escapeHtml(error.message)}) — tạm ghi khoảng cách đường chim bay.</div>` : '';
  html += rows.map((r, i) => {
    const dot = `<i class="route-dot" style="background:${BUFFER_COLORS[r.code] || SEL_ACCENT};"></i>`;
    const head = `${dot}<b>${escapeHtml(infraLabels[r.code] || r.code)}</b>${planTagHtml(r.item, isPlan)}<div class="c-cyan">${escapeHtml(r.item.name || 'Công trình')}</div>`;
    const lotLine = `<div class="pp-sub js-lot"></div>`;
    if (!r.path) {
      return `<div class="sug-card route-card ineligible" data-route="${i}" title="Bấm để xem vị trí công trình">${head}
        <div>≈ ${fmtDist(r.airM)} đường chim bay (chưa nối được theo đường)</div>${lotLine}</div>`;
    }
    const radius = effectiveRadius(r.item);
    const over = r.distM > radius ? ` <span class="c-orange">· vượt bán kính ${fmtNum(radius)} m</span>` : '';
    return `<div class="sug-card route-card" data-route="${i}" title="Bấm để xem trọn tuyến">${head}
      <div>${fmtDist(r.distM)} theo đường · ~${Math.max(1, Math.round(r.distM / WALK_M_PER_MIN))} phút đi bộ${over}</div>${lotLine}</div>`;
  }).join('');
  el.innerHTML = html;
  const lots = [];
  el.addEventListener('click', (e) => {
    const card = e.target.closest('[data-route]');
    const i = card ? Number(card.dataset.route) : -1;
    const r = rows[i];
    if (!r) return;
    const bounds = L.latLngBounds([[lat, lng], [Number(r.item.lat), Number(r.item.lng)]]);
    const shown = routed.find((x) => x.code === r.code);
    if (shown?.path) bounds.extend(L.latLngBounds(shown.path));
    else if (r.path) bounds.extend(L.latLngBounds(r.path));
    if (lots[i]) bounds.extend(L.geoJSON(lots[i].geometry).getBounds());
    m.fitBounds(bounds, { padding: [50, 50], maxZoom: 17 });
  });

  // Ranh khu đất: có ranh thì cắt tuyến tại mép, bỏ vòng tròn đích.
  const found = await Promise.all(rows.map(r => infraLotOf(r.item.id, r.item.tenQH, isPlan ? ['QH', 'HT'] : ['HT']).catch(() => null)));
  if (seq !== singleIsoSeq) return;
  let clipped = false;
  found.forEach((lot, i) => {
    if (!lot || !lot.geometry) return;
    lots[i] = lot;
    group.removeLayer(rings[i]);
    addParcelOutline(group, lot.geometry, renderer, BUFFER_COLORS[rows[i].code] || SEL_ACCENT, true);
    if (rows[i].path) {
      const next = clipPathAtParcel(rows[i].path, lot.geometry);
      const slot = routed.find((x) => x.code === rows[i].code);
      if (slot && next && next.length) {
        const prev = slot.path;
        const moved = prev.length !== next.length
          || prev[prev.length - 1][0] !== next[next.length - 1][0]
          || prev[prev.length - 1][1] !== next[next.length - 1][1];
        slot.path = next;
        if (moved) clipped = true;
      }
    }
    const sub = popup.isOpen() && popup.getElement()?.querySelector(`[data-route="${i}"] .js-lot`);
    if (!sub) return;
    const phase = lot.phase === 'QH' ? 'theo quy hoạch' : isPlan ? 'hiện trạng (chưa có ranh quy hoạch)' : 'hiện trạng';
    sub.textContent = `Ranh khu đất ${phase}${lot.file ? ` · ${lot.file}` : ''}`;
  });
  if (clipped) {
    routeLayers.forEach((layer) => group.removeLayer(layer));
    if (stopFlow) stopFlow();
    routeLayers = drawAccessRouteLines(group, renderer, routed);
    stopFlow = routed.length ? startFlowAnimation(m, group, routed.map((r) => r.path)) : null;
  }
}

// Mạng lưới tại vị trí tra cứu (đường chim bay): trạm xe buýt ≤ 500 m (Mục 2.8.3.3), trụ sở PCCC ≤ 3 km phường / 5 km xã
// (Mục 2.5.13.1), vị trí nằm trong khoảng cách an toàn nghĩa trang / cơ sở hỏa táng (Bảng 23)
function networkInspectHtml(source, lat, lng, wardName, num, skip = null) {
  const approvedOf = (type) => source.filter(it => it.type === type && isApproved(it.status) && hasValidCoord(it))
    .map(it => ({ it, d: distanceMeters(lat, lng, Number(it.lat), Number(it.lng)) }));
  const nearest = (list) => list.reduce((best, x) => (!best || x.d < best.d ? x : best), null);
  const row = (label, n, limit, ref) => {
    if (!n) return `<div class="sug-card ineligible"><b>${label}</b><div>(Chưa có dữ liệu đã duyệt)</div></div>`;
    const ok = n.d <= limit;
    return `<div class="sug-card${ok ? '' : ' ineligible'}">${ico(ok ? 'check' : 'error')}<b>${label}</b>
      <div class="c-cyan">${escapeHtml(n.it.name || 'Công trình')}</div>
      <div>${fmtDist(n.d)} đường chim bay · ${ok ? 'đạt' : 'vượt'} ${fmtDist(limit)} (${ref})</div></div>`;
  };
  const pcccLimit = /^xã\s/i.test(String(wardName || '').trim()) ? 5000 : 3000;
  let html = `<div class="pp-section c-orange">${num}. Mạng lưới hạ tầng khác</div>`;
  if (!skip?.has('13-BUS')) html += row('Trạm dừng xe buýt', nearest(approvedOf('13-BUS')), 500, 'Mục 2.8.3.3');
  if (!skip?.has('10-PCCC')) html += row('Trụ sở cảnh sát PCCC', nearest(approvedOf('10-PCCC')), pcccLimit, 'Mục 2.5.13.1');
  const inside = approvedOf('11-NT').filter(x => Number(x.it.radius) > 0 && x.d <= Number(x.it.radius));
  html += inside.length
    ? inside.map(x => `<div class="sug-card ineligible">${ico('alert')}<b>Trong khoảng cách an toàn (Bảng 23)</b>
        <div class="c-cyan">${escapeHtml(x.it.name || 'Nghĩa trang')}</div>
        <div>${escapeHtml(NT_KIND_LABELS[ntKindOf(x.it)] || '')}: cách ${fmtDist(x.d)} &lt; ${fmtDist(Number(x.it.radius))}</div></div>`).join('')
    : `<div class="sug-card">${ico('check')}<b>Ngoài khoảng cách an toàn của nghĩa trang, cơ sở hỏa táng</b></div>`;
  return html;
}

// Vòng âm bản quanh vị trí tra cứu: bán kính đi bộ cấp đơn vị ở (mầm non, tiểu học, THCS: 1 km) hoặc bán kính chung giả lập.
// Opacity thấp hơn để lộ nền vệ tinh khi đang xem nhãn / tuyến tiếp cận.
const INSPECT_RING_M = 1000;
const INSPECT_INNER_OPACITY = 0.42;
const PLAN_NEAR_MAX = 6;

// Công trình đã duyệt phủ tới vị trí, theo nhóm: { type: Map(tên → công trình) }. Buffer mỗi công trình là vòng tròn
// bán kính R: điểm được phục vụ khi khoảng cách ≤ R.
function coverageAt(list, lat, lng, codes = INFRA_CODES, legacy = true, wardName = '') {
  const out = {};
  list.forEach(item => {
    const code = coverageCode(item, codes, legacy);
    if (!code || !isApproved(item.status) || !hasValidCoord(item)) return;
    if (distanceMeters(lat, lng, Number(item.lat), Number(item.lng)) > serveRadius(item, code, wardName, legacy)) return;
    const names = out[code] || (out[code] = new Map());
    const name = item.name || 'Công trình';
    if (!names.has(name) || PLAN_CHANGE_INFO[item.planChange]) names.set(name, item);
  });
  return out;
}

// Công trình quy hoạch mới / mở rộng / thu hẹp (đã duyệt) trong vòng nét đứt, gần nhất trước
function planChangesHtml(source, lat, lng, ringRadius, num) {
  const near = source
    .filter(it => PLAN_CHANGE_INFO[it.planChange] && isApproved(it.status) && hasValidCoord(it))
    .map(it => ({ it, d: distanceMeters(lat, lng, Number(it.lat), Number(it.lng)) }))
    .filter(x => x.d <= ringRadius)
    .sort((a, b) => a.d - b.d);
  let html = `<div class="pp-section c-orange">${num}. Biến động quy hoạch trong ${fmtDist(ringRadius)}: ${near.length} công trình</div>`;
  if (!near.length) return `${html}<div class="sug-card ineligible">(Không có công trình quy hoạch mới / điều chỉnh quy mô)</div>`;
  html += near.slice(0, PLAN_NEAR_MAX).map(({ it, d }) => {
    const r = effectiveRadius(it);
    const serve = r > 0 && d <= r ? ` · <span class="c-green">phục vụ vị trí</span>` : '';
    return `<div class="sug-card"><b>${escapeHtml(infraLabels[layerType(it)] || it.type)}</b>${planTagHtml(it, true)}
      <div class="c-cyan">${escapeHtml(infraTitle(it.name || 'Công trình'))}</div>
      <div>${fmtDist(d)} đường chim bay${it.size ? ` · ${fmtNum(it.size)} m²` : ''}${serve}</div></div>`;
  }).join('');
  if (near.length > PLAN_NEAR_MAX) html += `<div class="pp-sub">và ${near.length - PLAN_NEAR_MAX} công trình khác</div>`;
  return html;
}

// Mỗi nhóm đang phủ tới vị trí: công trình gần nhất. Chip tên neo mép ngoài lô (chưa có ranh thì tại điểm công trình).
// Cả ký hiệu lẫn tên nằm trong singleIso nên tắt kiểm tra (clearSingleIsochrone) gỡ hết.
export function nearestCovered(groups, lat, lng, codes = INFRA_CODES) {
  const out = [];
  codes.forEach(code => {
    const bag = groups[code];
    if (!bag || !bag.size) return;
    let best = null;
    let bestD = Infinity;
    bag.forEach(it => {
      const d = distanceMeters(lat, lng, Number(it.lat), Number(it.lng));
      if (d < bestD) { best = it; bestD = d; }
    });
    if (best) out.push(best);
  });
  return out;
}

function accessLotMarker(it) {
  const files = ICON_FILES[layerType(it)] || ICON_FILES['1-CV'];
  const iconUrl = `./icons/${isApproved(it.status) ? files.approved : files.pending}`;
  const title = escapeHtml(infraTitle(it.name || 'Công trình'));
  return L.marker([Number(it.lat), Number(it.lng)], {
    interactive: true,
    keyboard: false,
    zIndexOffset: 900,
    icon: L.divIcon({
      className: 'inspect-lot-pin',
      html: `<div class="inspect-lot-chip"><img src="${iconUrl}" alt="" /><span class="inspect-lot-name">${title}</span></div>`,
      iconSize: [ACCESS_PIN_W, ACCESS_PIN_H],
      iconAnchor: [ACCESS_PIN_W / 2, ACCESS_PIN_H]
    })
  });
}

async function showAccessedLots(targetMap, items, seq, isPlan, clickLat, clickLng) {
  if (!items.length) return;
  const group = isPlan ? planLayers.singleIso : layers.singleIso;
  const renderer = selRendererFor(targetMap);
  const markers = items.map(it => {
    const marker = accessLotMarker(it);
    group.addLayer(marker);
    return marker;
  });
  const anchors = items.map((it) => [Number(it.lat), Number(it.lng)]);
  const found = await Promise.all(items.map(it => infraLotOf(it.id, it.tenQH, isPlan ? ['QH', 'HT'] : ['HT']).catch(() => null)));
  if (seq !== singleIsoSeq) return;
  found.forEach((lot, i) => {
    if (!lot?.geometry) return;
    addParcelOutline(group, lot.geometry, renderer, BUFFER_COLORS[layerType(items[i])] || SEL_ACCENT, true);
    anchors[i] = accessLabelAnchor(clickLat, clickLng, items[i], lot.geometry);
  });
  bindAccessPinLayout(targetMap, markers, anchors);
}

// Tính trực tiếp trên toàn TP (không phụ thuộc phường đang lọc). Bản đồ quy hoạch dò theo kịch bản QH (gồm công trình
// quy hoạch mới, bỏ công trình di dời) và so với hiện trạng tại cùng vị trí.
/** 10 nhóm hạ tầng xã hội đã có bán kính (công viên → PCCC), cùng luật phủ với tra cứu. */
export function inspectAccessAt(clickLat, clickLng, targetMap = map) {
  return handleInspectPointClick(clickLat, clickLng, targetMap, { codes: ACCESS_CODES, legacy: false });
}

/**
 * Tính dữ liệu + dựng HTML cho card «Mật độ hạ tầng» — không có lệnh Leaflet.
 * Dùng chung cho Leaflet (handleInspectPointClick) và MapLibre (inspectAccessGl.js).
 * @returns {{ html, source, coveredGroups, coveredCount, missingCodes, ringRadius, routeCands, hiKeys, isPlan, wardLocal, htGroups, codes }}
 */
export function buildInspectResult(clickLat, clickLng, isPlan, opts = {}) {
  const codes = opts.codes || INFRA_CODES;
  const legacy = opts.legacy !== false && !opts.codes;
  const source = isPlan ? getPlanScenarioList() : state.rawDataList;
  const wardLocal = resolveWardNameFromCoords(clickLat, clickLng);
  const coveredGroups = coverageAt(source, clickLat, clickLng, codes, legacy, wardLocal);
  const missingCodes = codes.filter(code => !coveredGroups[code]);
  const coveredCount = codes.length - missingCodes.length;
  const htGroups = isPlan ? coverageAt(state.rawDataList, clickLat, clickLng, codes, legacy, wardLocal) : null;
  const override = state.globalBufferRadiusOverride;
  const total = codes.length;
  const ringRadius = override !== null ? override : INSPECT_RING_M;

  const hiKeys = new Set(source
    .filter(it => hasValidCoord(it) && distanceMeters(clickLat, clickLng, Number(it.lat), Number(it.lng)) <= ringRadius)
    .map(pointKey));

  let html = `<div class="pp">
    <div class="pp-title">${ico('chart')}MẬT ĐỘ HẠ TẦNG TẠI VỊ TRÍ${isPlan ? ' (QUY HOẠCH)' : ''}</div>
    <div class="pp-row"><span>Tọa độ</span><b>${clickLat.toFixed(5)}, ${clickLng.toFixed(5)}</b></div>
    <div class="pp-row"><span>Địa bàn</span><b class="js-ward">${wardLocal ? escapeHtml(wardLocal) : ico('clock')}</b></div>
    <div class="pp-row"><span>Bán kính</span><b class="c-green">${override !== null ? `${fmtNum(override)} m (chung)` : 'theo từng công trình'}</b></div>
    <div class="pp-row"><span>Vòng nét đứt</span><b>${fmtNum(ringRadius)} m${override !== null ? '' : ' <span class="pp-sub">(đi bộ cấp đơn vị ở)</span>'}</b></div>`;
  if (htGroups) {
    const htCount = codes.filter(code => htGroups[code]).length;
    const diff = coveredCount - htCount;
    const cls = diff > 0 ? 'c-green' : diff < 0 ? 'c-red' : '';
    html += `<div class="pp-row"><span>Hiện trạng → Quy hoạch</span><b class="${cls}">${htCount}/${total} → ${coveredCount}/${total} nhóm</b></div>`;
  }
  html += `<div class="pp-section c-green">1. Tiếp cận: ${coveredCount}/${total} nhóm</div>`;

  if (coveredCount > 0) {
    codes.forEach(code => {
      if (!coveredGroups[code]) return;
      const items = [...coveredGroups[code].values()].sort((a, b) => {
        const ka = PLAN_CHANGE_INFO[a.planChange] ? 1 : 0;
        const kb = PLAN_CHANGE_INFO[b.planChange] ? 1 : 0;
        if (ka !== kb) return ka - kb;
        return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
      });
      const gained = htGroups && !htGroups[code] ? ` <span class="plan-tag" style="--tag:${PLAN_CHANGE_INFO.new.color};">Mới tiếp cận nhờ quy hoạch</span>` : '';
      html += `<div class="sug-card"><b>${escapeHtml(infraLabels[code] || code)}</b>${gained}${coveredAccessHtml(items, isPlan)}</div>`;
    });
  } else {
    html += `<div class="sug-card ineligible">(Chưa có hạ tầng phủ đến)</div>`;
  }

  html += `<div class="pp-section c-red">2. Chưa tiếp cận: ${missingCodes.length}/${total} nhóm</div>`;
  if (missingCodes.length > 0) {
    missingCodes.forEach(code => {
      const lost = htGroups && htGroups[code] ? ' <span class="pp-sub">(hiện trạng có, quy hoạch mất do di dời / thu hẹp)</span>' : '';
      html += `<div class="sug-card ineligible">${ico('error')}${escapeHtml(infraLabels[code] || code)}${lost}</div>`;
    });
  } else {
    html += `<div class="sug-card priority">${ico('check')}Vị trí tiếp cận đủ ${total} nhóm hạ tầng!</div>`;
  }
  let num = 3;
  if (isPlan) html += planChangesHtml(source, clickLat, clickLng, ringRadius, num++);
  const routeCands = nearestByGroup(source, clickLat, clickLng, codes, legacy);
  html += `<div class="pp-section c-cyan">${num++}. Đường đi tới công trình gần nhất${isPlan ? ' (theo quy hoạch)' : ''}</div>
    <div class="js-routes"><div class="pp-loading">${ico('clock')}đang tìm đường theo mạng giao thông...</div></div>`;
  html += networkInspectHtml(source, clickLat, clickLng, wardLocal, num, legacy ? null : new Set(codes));
  html += `</div>`;

  return { html, source, coveredGroups, coveredCount, missingCodes, ringRadius, routeCands, hiKeys, isPlan, wardLocal, htGroups, codes };
}

export function handleInspectPointClick(clickLat, clickLng, targetMap = map, opts = {}) {
  if (!targetMap) return;
  clearSingleIsochrone();
  const routeSeq = singleIsoSeq;
  const isPlan = !!planMap && targetMap === planMap;
  if (state.tempMarker) state.tempMarker.remove();
  state.tempMarker = L.marker([clickLat, clickLng], { interactive: false }).addTo(targetMap);

  const r = buildInspectResult(clickLat, clickLng, isPlan, opts);
  const { html, coveredGroups, ringRadius, routeCands, hiKeys, codes, wardLocal } = r;

  addNegativeRing(isPlan ? planLayers.singleIso : layers.singleIso, targetMap, clickLat, clickLng, ringRadius, INSPECT_INNER_OPACITY);
  (isPlan ? planRenderer : leftRenderer).highlight(hiKeys);
  showAccessedLots(targetMap, nearestCovered(coveredGroups, clickLat, clickLng, codes), routeSeq, isPlan, clickLat, clickLng);

  const inspectPopup = openDockPopup(targetMap, 'inspect-popup', html);
  focusServiceRadius(targetMap, clickLat, clickLng, ringRadius);
  addPopupCollapseToggle(inspectPopup, 'các tuyến kết nối');
  inspectPopup.on('remove', () => { if (singleIsoSeq === routeSeq) clearSingleIsochrone(); });
  showAccessRoutes(clickLat, clickLng, targetMap, routeCands, inspectPopup, routeSeq, hiKeys);

  if (!wardLocal) {
    fetchJson(geeApi(`action=getWardFromPoint&lat=${clickLat.toFixed(6)}&lng=${clickLng.toFixed(6)}`))
      .then(res => res.ward || "Ngoài ranh giới")
      .catch(() => "Không xác định")
      .then(name => {
        const el = inspectPopup.isOpen() && inspectPopup.getElement()?.querySelector('.js-ward');
        if (el) el.textContent = name;
      });
  }
}

// Tắt chế độ tra cứu: gỡ kết quả đang hiện (kể cả bảng đã ẩn — bảng ẩn không tự đóng khi click bản đồ)
export function clearInspectResult() {
  let had = false;
  [map, planMap].forEach(m => m?.eachLayer(l => {
    if (l instanceof L.Popup && l.options.className === 'inspect-popup') { m.closePopup(l); had = true; }
  }));
  if (had && state.tempMarker) {
    state.tempMarker.remove();
    state.tempMarker = null;
  }
  clearSingleIsochrone();
}

// ============================ PHÊ DUYỆT (ADMIN) ============================

export async function approvePointStatus(pointId) {
  if (state.currentUserRole !== "ADMIN" || !state.authToken) return;
  const target = state.rawDataList.find(x => x.id === pointId)
    || state.planDataList.find(x => x.id === pointId);
  if (!target) return;
  if (map) map.closePopup();
  if (planMap) planMap.closePopup();

  const applyStatus = (value) => {
    target.status = value;
    bumpDataVersion();
    renderGroupedPoints();
    refreshHeatmapOnly();
  };
  applyStatus(true);

  try {
    markDataWritten();
    const res = await fetch(geeApi('action=approvePoint'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify({ id: pointId })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    showToast(`✓ Đã phê duyệt ${target.name || pointId}`, 'success');
    reloadWardStats();
  } catch (err) {
    applyStatus(false);
    showToast(`❌ Không phê duyệt được: ${err.message}`, 'error');
  }
}

onSplitPair(() => {
  if (!map) return;
  renderGroupedPoints();
  redrawLands();
  holdPlanChrome();
});
