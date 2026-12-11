import { state, WARD_BOUNDARY_OUTLINE_STYLE, WARD_BOUNDARY_LINE_STYLE, WARD_FOCUS_STYLE } from './state.js';
import { getWardDraw, prepareWardDraw, wardDrawGeometry } from './wardSeam.js';
import { escapeHtml, wardLabelFontSize } from './utils.js';
import { addIslandFlags } from './islandFlags.js';
import { attachBasemap, MAP_MAX_ZOOM, geeTileOpts } from './basemap.js';
import { watchTiles } from './loadProgress.js';
import { geeTileLayer } from './geeTiles.js';
import { bindNotchZoom } from './wheelZoom.js';
import { bindMapGesture, isMapDragClick } from './mapGesture.js';

export let planMap = null;
let leftMap = null;
let leftLayers = null;
// compareOn: bản đồ quy hoạch đang hiện (chế độ xem QH hoặc chia đôi). Không chia đôi thì planMap phủ kín vùng bản đồ.
let compareOn = false;
let viewMode = 'QH';
let split = false;
// 'same' = cùng tâm (2 bản đồ chồng khít, kéo thanh trượt); 'offset' = lệch tâm (tâm mỗi bản đồ ở giữa nửa màn hình của nó)
let splitKind = 'same';
let dividerRatio = 0.5;
const SPLIT_KIND_KEY = 'qh_split_kind';
const planHighlightLayer = L.layerGroup();
const compareListeners = [];
const viewListeners = [];
const boundaryPainted = [];

/** Sau mỗi lần dựng lại ranh phường trên bản đồ quy hoạch. mapEngine gắn kiểu ranh QHC 1/25.000. */
export function onPlanBoundariesPainted(fn) {
  boundaryPainted.push(fn);
}

// Cùng khóa với `layers` của bản đồ hiện trạng (mapEngine.js) để bật/tắt đồng thời
export const planLayers = {
  pop: L.layerGroup(),
  boundary: L.layerGroup(),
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
let planHeatTile = null;

export function initPlanMap(mainMap, mainLayers) {
  leftMap = mainMap;
  leftLayers = mainLayers;
  planMap = L.map('mapPlan', {
    zoomControl: false,
    attributionControl: true,
    renderer: L.canvas(),
    minZoom: leftMap.getMinZoom(),
    maxZoom: MAP_MAX_ZOOM,
    maxBounds: leftMap.options.maxBounds,
    maxBoundsViscosity: leftMap.options.maxBoundsViscosity ?? 1.0,
    touchZoom: true,
    zoomSnap: leftMap.options.zoomSnap,
    zoomDelta: leftMap.options.zoomDelta,
    // Đồng bộ map chính: Shift dùng chọn nhiều lô, không boxZoom.
    boxZoom: false
  }).setView(leftMap.getCenter(), leftMap.getZoom());
  bindNotchZoom(planMap);
  bindMapGesture(planMap);

  attachBasemap(planMap);

  planHighlightLayer.addTo(planMap);
  addIslandFlags(planMap);
  syncAllPlanLayers();
  syncMaps(leftMap, planMap);
  initDividerDrag();

  const updateLabelSize = () => {
    planMap.getContainer().style.setProperty('--ward-label-size', `${wardLabelFontSize(planMap.getZoom()).toFixed(1)}px`);
  };
  planMap.on('zoomend', updateLabelSize);
  updateLabelSize();

  const area = document.getElementById('mapArea');
  if (area && window.ResizeObserver) {
    new ResizeObserver(() => {
      leftMap?.invalidateSize({ pan: false });
      planMap.invalidateSize({ pan: false });
      updateDivider();
      if (compareOn && split) alignPlanView();
    }).observe(area);
  }

  try { if (localStorage.getItem(SPLIT_KIND_KEY) === 'offset') splitKind = 'offset'; } catch (e) { /* chế độ riêng tư */ }
  applyState({ view: viewMode, split: false, kind: splitKind });
  return planMap;
}

/** Bản đồ quy hoạch đang hiện (xem QH hoặc chia đôi): lớp QH vẽ lên planMap */
export function isCompareOn() {
  return compareOn;
}

/** Bản đồ đang thấy trên màn hình (chia đôi: cả hai). Bản đồ bị ẩn không tải ô ảnh nên không tính tiến độ tải */
export function shownMaps() {
  if (!planMap || !compareOn) return leftMap ? [leftMap] : [];
  return split ? [leftMap, planMap] : [planMap];
}

export function isSplitOn() {
  // MapLibre: trạng thái thật nằm ở planMapGl (setSplitGl), không dùng cờ Leaflet local.
  if (typeof window !== 'undefined' && window.__maplibreProto?.isSplitGlOn) {
    try { return !!window.__maplibreProto.isSplitGlOn(); } catch { /* */ }
  }
  return split;
}

export function getViewMode() {
  return viewMode;
}

export function getSplitKind() {
  return splitKind;
}

// Bản đồ quy hoạch chỉ vẽ điểm / buffer / heatmap khi đang hiện
export function onCompareChange(fn) {
  compareListeners.push(fn);
}

/** fn({ view, split, kind }) mỗi khi đổi chế độ xem / chia đôi */
export function onViewChange(fn) {
  viewListeners.push(fn);
}

// Hiện/ẩn lớp quy hoạch theo đúng trạng thái lớp cùng tên bên bản đồ hiện trạng
export function syncPlanLayer(key) {
  const group = planLayers[key];
  if (!planMap || !group || !leftLayers) return;
  const on = key === 'heatmap'
    ? document.getElementById('chk_heat')?.checked !== false
    : leftMap.hasLayer(leftLayers[key]);
  if (on) group.addTo(planMap);
  else group.remove();
}

export function syncAllPlanLayers() {
  Object.keys(planLayers).forEach(syncPlanLayer);
}

/**
 * Lô, ranh đồ án, icon công trình chặn click lan lên bản đồ (bubblingMouseEvents: false). Đang đo / ghim / vẽ thì chuyển
 * click cho bản đồ m (app.js xử lý). Tra cứu chỉ chuyển click trên vùng (area): bấm icon công trình vẫn mở bảng công trình.
 * Trả true khi click đã được xử lý theo công cụ (nơi gọi bỏ hành vi riêng của lô / icon).
 */
export function passToolClick(m, e, area = true) {
  // Kéo rồi thả: lớp không chọn, cũng không bắn lại click cho công cụ.
  if (isMapDragClick()) return true;
  if (state.lotShapeEdit) return true;
  const tool = state.isPickMode || state.activeMeasureType || state.adminDrawMode || state.sketchTool || (area && state.isInspectMode);
  if (!tool) return false;
  if (m && e && e.latlng) {
    const ev = { latlng: e.latlng, layerPoint: e.layerPoint, containerPoint: e.containerPoint, originalEvent: e.originalEvent };
    m.fire('preclick', ev).fire('click', ev);
  }
  return true;
}

export function renderPlanBoundaries() {
  const group = planLayers.boundary;
  group.clearLayers();
  const wards = state.wardLabelsList || [];
  if (!getWardDraw() && wards.length) {
    prepareWardDraw(wards.map(w => ({ type: 'Feature', geometry: w.geometry, properties: { tenXa: w.name } })));
  }
  const lines = getWardDraw()?.lines || [];
  if (lines.length) {
    const outline = L.polyline(lines, WARD_BOUNDARY_OUTLINE_STYLE);
    const line = L.polyline(lines, WARD_BOUNDARY_LINE_STYLE);
    outline.options.wardRole = 'outline';
    line.options.wardRole = 'line';
    group.addLayer(outline);
    group.addLayer(line);
  }
  // Đồng bộ mapEngine: trên tem đô thị và dvhcBadgePane (625).
  const WARD_LABEL_PANE = 'wardLabelPane';
  if (planMap) {
    const wardLabelPane = planMap.getPane(WARD_LABEL_PANE) || planMap.createPane(WARD_LABEL_PANE);
    wardLabelPane.style.zIndex = '650';
    wardLabelPane.style.pointerEvents = 'none';
  }
  wards.forEach(item => {
    if (item.lat == null || item.lng == null) return;
    const icon = L.divIcon({ className: 'ward-label-icon', html: `<span class="ward-label-text">${escapeHtml(item.name)}</span>`, iconSize: [0, 0] });
    group.addLayer(L.marker([item.lat, item.lng], {
      icon, interactive: false, pane: planMap ? WARD_LABEL_PANE : undefined
    }));
  });
  boundaryPainted.forEach(fn => { try { fn(); } catch (err) { console.warn('ranh phường:', err); } });
}

// Viền phường đang chọn nằm trên ranh đồ án (projectGlowPane 445) và lô đất, dưới nhãn đường (450) và biểu tượng (600)
const WARD_FOCUS_PANE = 'wardFocusPane';
const WARD_FOCUS_Z = 448;
const focusRenderers = new WeakMap();

/** Lớp phường đang chọn: nền đỏ nhạt và một viền đỏ. Không quầng. */
export function wardFocusLayer(m, geometry) {
  if (!m.getPane(WARD_FOCUS_PANE)) {
    const pane = m.createPane(WARD_FOCUS_PANE);
    pane.style.zIndex = WARD_FOCUS_Z;
    pane.style.pointerEvents = 'none';
  }
  if (!focusRenderers.has(m)) focusRenderers.set(m, L.canvas({ pane: WARD_FOCUS_PANE }));
  const renderer = focusRenderers.get(m);
  const feature = { type: 'Feature', geometry, properties: {} };
  const { fill, line } = WARD_FOCUS_STYLE;
  return L.featureGroup([
    L.geoJSON(feature, { style: fill, interactive: false }),
    L.geoJSON(feature, { style: line, interactive: false, renderer, pane: WARD_FOCUS_PANE })
  ]);
}

export function highlightPlanWard(wardName) {
  highlightPlanWards(wardName ? [wardName] : []);
}

export function highlightPlanWards(names) {
  planHighlightLayer.clearLayers();
  if (!planMap) return;
  (names || []).forEach(wardName => {
    if (!wardName || wardName === 'Thành phố Huế') return;
    const w = (state.wardLabelsList || []).find(x => x.name === wardName);
    if (w && w.geometry) planHighlightLayer.addLayer(wardFocusLayer(planMap, wardDrawGeometry(w.name) || w.geometry));
  });
}

export function setPlanHeatUrl(url) {
  planLayers.heatmap.clearLayers();
  planHeatTile = null;
  if (!url) return;
  const opacityEl = document.getElementById('heatOpacity');
  planHeatTile = watchTiles(geeTileLayer(url, geeTileOpts({ opacity: opacityEl ? opacityEl.value / 100 : 0.3 })), 'Độ phủ hạ tầng');
  planLayers.heatmap.addLayer(planHeatTile);
}

export function setPlanHeatOpacity(val) {
  if (planHeatTile) planHeatTile.setOpacity(val);
}

const applyView = (dst, center, zoom, options) => {
  const snap = dst.options.zoomSnap;
  dst.options.zoomSnap = 0;
  dst.setView(center, zoom, options);
  dst.options.zoomSnap = snap;
};

/** Đồng bộ khung nhìn bản đồ quy hoạch theo bản đồ hiện trạng (cùng tâm địa lý). */
export function alignPlanView() {
  if (!planMap || !leftMap) return;
  applyView(planMap, leftMap.getCenter(), leftMap.getZoom(), { animate: false });
}

// Hai bản đồ luôn cùng tâm địa lý và mức phóng.
// Đồng tâm: chồng full-width + clipPath, thanh kéo. Lệch tâm: mỗi bên nửa màn hình (CSS), tâm mỗi nửa = cùng điểm.
// leader: bản đồ người dùng đang zoom. Bản đồ kia chỉ đi theo — Leaflet nuốt setView khi _animatingZoom.
function syncMaps(a, b) {
  let lock = false;
  let leader = null;

  const stopZoomAnim = (m) => {
    if (!m._animatingZoom) return;
    m._animatingZoom = false;
    if (m._mapPane) m._mapPane.classList.remove('leaflet-zoom-anim');
  };

  const sizeMemo = new WeakMap();
  // invalidateSize({ pan: false }) vẫn phát move. Chỉ đồng bộ khi người dùng thực sự dịch khung.
  const resized = (m) => {
    const size = m.getSize();
    const prev = sizeMemo.get(m);
    sizeMemo.set(m, size.clone());
    return !!(prev && (prev.x !== size.x || prev.y !== size.y));
  };

  const bind = (src, dst) => {
    let zooming = false;
    src.on('zoomanim', (e) => {
      if (lock || !compareOn || (leader && leader !== src)) return;
      leader = src;
      zooming = true;
      lock = true;
      if (dst._animatingZoom) {
        stopZoomAnim(dst);
        applyView(dst, e.center, e.zoom, { animate: false });
      } else applyView(dst, e.center, e.zoom, { animate: true });
      lock = false;
    });
    src.on('zoomend', () => {
      zooming = false;
      if (leader === src) leader = null;
    });
    src.on('move', () => {
      if (lock || zooming || !compareOn || src._animatingZoom || (leader && leader !== src) || resized(src)) return;
      lock = true;
      if (dst._animatingZoom) stopZoomAnim(dst);
      applyView(dst, src.getCenter(), src.getZoom(), { animate: false });
      lock = false;
    });
  };

  bind(a, b);
  bind(b, a);
}

// Vẽ vector sau khi hết zoom. Canvas bỏ _update lúc _animatingZoom; nếu zoomend lỗi thì moveend không chạy, lớp không hiện lại.
export function whenMapsIdle(maps) {
  const list = (maps || []).filter(Boolean);
  if (!list.length || !list.some(m => m._animatingZoom)) return Promise.resolve();
  return new Promise(resolve => {
    let timer = 0;
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      list.forEach(m => m.off('zoomend', onEnd));
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(finish, 400);
    };
    const onEnd = () => { if (list.some(m => m._animatingZoom)) arm(); else finish(); };
    list.forEach(m => m.on('zoomend', onEnd));
    arm();
  });
}

export function getCoveredRightWidth() {
  if (!compareOn || !split) return 0;
  const area = document.getElementById('mapArea');
  if (!area) return 0;
  const w = area.clientWidth;
  const ratio = splitKind === 'offset' ? 0.5 : dividerRatio;
  const covered = Math.round(w * (1 - ratio));
  return (w - covered) < 240 ? 0 : covered;
}

function updateDivider() {
  const area = document.getElementById('mapArea');
  const divider = document.getElementById('swipeDivider');
  const planEl = document.getElementById('mapPlan');
  if (!area || !divider || !planEl) return;
  if (!split) {
    planEl.style.clipPath = 'none';
    return;
  }
  // Lệch tâm: hai nửa thật (CSS), không clipPath. Đồng tâm: chồng lớp + thanh kéo.
  if (splitKind === 'offset') {
    planEl.style.clipPath = 'none';
    divider.style.left = '50%';
    divider.setAttribute('aria-valuenow', '50');
    return;
  }
  const x = Math.round(area.clientWidth * dividerRatio);
  divider.style.left = `${x}px`;
  divider.setAttribute('aria-valuenow', String(Math.round(dividerRatio * 100)));
  planEl.style.clipPath = `inset(0 0 0 ${x}px)`;
}

function initDividerDrag() {
  const area = document.getElementById('mapArea');
  const divider = document.getElementById('swipeDivider');
  if (!area || !divider) return;

  divider.addEventListener('pointerdown', (e) => {
    if (splitKind === 'offset') return;
    // Droplist lớp từng nửa gắn trên nhãn tiêu đề: không bắt đầu kéo thanh chia.
    if (e.target?.closest?.('.swipe-label, select')) return;
    e.preventDefault();
    e.stopPropagation();
    divider.setPointerCapture(e.pointerId);
    divider.classList.add('dragging');
  });
  divider.addEventListener('pointermove', (e) => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const rect = area.getBoundingClientRect();
    dividerRatio = Math.min(0.98, Math.max(0.02, (e.clientX - rect.left) / rect.width));
    updateDivider();
  });
  const release = (e) => {
    if (divider.hasPointerCapture(e.pointerId)) divider.releasePointerCapture(e.pointerId);
    divider.classList.remove('dragging');
  };
  divider.addEventListener('pointerup', release);
  divider.addEventListener('pointercancel', release);

  // Bàn phím: ←/→ dịch 2%, giữ Shift dịch 10%, Home/End về 2 mép
  divider.addEventListener('keydown', (e) => {
    if (splitKind === 'offset') return;
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') dividerRatio -= step;
    else if (e.key === 'ArrowRight') dividerRatio += step;
    else if (e.key === 'Home') dividerRatio = 0.02;
    else if (e.key === 'End') dividerRatio = 0.98;
    else return;
    e.preventDefault();
    dividerRatio = Math.min(0.98, Math.max(0.02, dividerRatio));
    updateDivider();
  });
}

function isMapLibreEngine() {
  return window.__qhMapEngine === 'maplibre'
    || window.__QH_ENGINE__ === 'maplibre'
    || document.documentElement.dataset.engine === 'maplibre'
    || !!window.__maplibreProto?.map;
}

// compareOn phải bật SAU khi planMap đã khớp view, nếu không sự kiện move của invalidateSize sẽ kéo bản đồ kia đi
function applyState(next) {
  compareOn = false;
  viewMode = next.view === 'HT' ? 'HT' : 'QH';
  split = !!next.split;
  splitKind = next.kind === 'offset' ? 'offset' : 'same';
  const shown = split || viewMode === 'QH';
  const offset = split && splitKind === 'offset';
  const body = document.body.classList;
  // MapLibre: lớp QH nằm trên #map chính; #mapPlan chỉ khi chia đôi (planMapGl).
  // Bật plan-on khi QH không-split → #mapPlan trống phủ kín → bản đồ đen (STEP 11).
  const showPlanEl = isMapLibreEngine() ? split : shown;
  body.toggle('plan-on', showPlanEl);
  body.toggle('compare-on', split);
  body.toggle('split-offset', offset);
  body.toggle('view-ht', !shown);
  document.dispatchEvent(new CustomEvent('qh-title-sync'));
  const btn = document.getElementById('btnToggleCompare');
  if (btn) {
    btn.classList.toggle('active', split);
    btn.setAttribute('aria-pressed', String(split));
    btn.title = split
      ? 'Tắt chia đôi màn hình'
      : 'Chia đôi màn hình: chọn Đồng tâm hoặc Lệch tâm';
  }
  if (planMap && leftMap) {
    // Giữ tâm địa lý đang xem; đổi bố cục (full / nửa màn) rồi invalidateSize + setView lại.
    const focus = leftMap.getCenter();
    const zoom = leftMap.getZoom();
    leftMap.invalidateSize({ pan: false });
    if (shown) {
      planMap.invalidateSize({ pan: false });
      applyView(leftMap, focus, zoom, { animate: false });
      applyView(planMap, focus, zoom, { animate: false });
    }
    updateDivider();
  }
  compareOn = shown;
  compareListeners.forEach(fn => fn(shown));
  const info = { view: viewMode, split, kind: splitKind };
  viewListeners.forEach(fn => fn(info));
}

/** 'QH' = bản đồ quy hoạch (đồ án), 'HT' = bản đồ hiện trạng. Đang chia đôi thì chỉ ghi nhớ, áp dụng khi tắt chia đôi */
export function setViewMode(mode) {
  if (split) { viewMode = mode === 'HT' ? 'HT' : 'QH'; return; }
  applyState({ view: mode, split: false, kind: splitKind });
}

export function toggleViewMode() {
  setViewMode(viewMode === 'QH' ? 'HT' : 'QH');
}

export function setSplit(on) {
  // MapLibre: phải đi setSplitGl — applyState chỉ bật plan-on/#mapPlan trống → canvas đen (Thẩm định autoCompare).
  if (isMapLibreEngine()) {
    const want = !!on;
    const proto = typeof window !== 'undefined' ? window.__maplibreProto : null;
    if (proto?.setSplitGl) {
      if (!!proto.isSplitGlOn?.() === want) return;
      void proto.setSplitGl(want);
      return;
    }
  }
  if (!!on === split) return;
  applyState({ view: viewMode, split: !!on, kind: splitKind });
}

export function toggleSplit() {
  if (isMapLibreEngine()) {
    const proto = typeof window !== 'undefined' ? window.__maplibreProto : null;
    if (proto?.toggleSplitGl) {
      void proto.toggleSplitGl();
      return;
    }
    if (proto?.setSplitGl) {
      void proto.setSplitGl(!proto.isSplitGlOn?.());
      return;
    }
  }
  setSplit(!split);
}

export function setSplitKind(kind) {
  const k = kind === 'offset' ? 'offset' : 'same';
  try { localStorage.setItem(SPLIT_KIND_KEY, k); } catch (e) { /* chế độ riêng tư */ }
  if (isMapLibreEngine()) {
    const proto = typeof window !== 'undefined' ? window.__maplibreProto : null;
    if (proto?.setSplitKindGl) {
      void proto.setSplitKindGl(k);
      return;
    }
  }
  if (k === splitKind) return;
  if (!split) { splitKind = k; return; }
  applyState({ view: viewMode, split: true, kind: k });
}

export const toggleCompareMode = toggleSplit;

// MapLibre planMapGl phát qh:view-change — đồng bộ cờ + viewListeners (splitPair nhãn HT|QH).
if (typeof document !== 'undefined') {
  document.addEventListener('qh:view-change', (e) => {
    if (e.detail?.engine !== 'maplibre') return;
    split = !!e.detail.split;
    splitKind = e.detail.kind === 'offset' ? 'offset' : 'same';
    compareOn = split;
    const info = { view: viewMode, split, kind: splitKind };
    viewListeners.forEach((fn) => {
      try { fn(info); } catch { /* */ }
    });
  });
}
