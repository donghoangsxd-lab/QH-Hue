/**
 * Tiếp cận hạ tầng (inspect) trên MapLibre — parity với Leaflet handleInspectPointClick.
 *
 * API công khai:
 *   inspectAccessGlAt(lat, lng)   — gọi từ mapContext / toolbarWire khi engine = MapLibre
 *   clearInspectGl()              — dọn dẹp card, marker, GL layers
 */
import { buildInspectResult, ACCESS_CODES, nearestCovered } from '../mapEngine.js';
import { computeAccessRoutes } from '../serviceArea.js';
import { infraLotOf } from '../projectFiles.js';
import { clipPathAtParcel, accessLabelAnchor } from '../accessRouteGeom.js';
import { getViewMode } from '../planMap.js';
import { geeApi } from '../api.js';
import { BUFFER_COLORS, infraLabels, layerType } from '../state.js';
import { escapeHtml, isApproved } from '../utils.js';

// GL source / layer IDs cho inspect (tiền tố riêng, không đụng infra/lots)
const SRC_ROUTES = 'ia-routes-src';
const SRC_LOTS   = 'ia-lots-src';
const SRC_DESTS  = 'ia-dests-src';
// Negative ring (parity với Leaflet addNegativeRing): polygon-with-hole tô tối BÊN NGOÀI vòng
const SRC_RING       = 'ia-ring-src';
const LY_RING_FILL   = 'ia-ring-fill';   // polygon-with-hole: tối bên ngoài
const LY_RING_INNER  = 'ia-ring-inner';  // circle fill: hơi tối bên trong
const LY_RING_LINE   = 'ia-ring-line';   // border nét đứt cyan
const LY_ROUTE_BG  = 'ia-route-bg';
const LY_ROUTE_FG  = 'ia-route-fg';
const LY_LOTS_FILL = 'ia-lots-fill';
const LY_LOTS_LINE = 'ia-lots-line';
const LY_DEST_RING = 'ia-dest-ring';
// Chấm sáng chạy dọc tuyến tiếp cận (parity Leaflet flowAnimation.js)
const SRC_FLOW_DOTS  = 'ia-flow-dots-src';
const SRC_FLOW_ENDS  = 'ia-flow-ends-src';
const LY_FLOW_END      = 'ia-flow-end';
const LY_FLOW_DOT_GLOW = 'ia-flow-dot-glow';
const LY_FLOW_DOT      = 'ia-flow-dot';
const FLOW_DOTS_PER_PATH = 1;     // một chấm sáng trên mỗi tuyến nối
const FLOW_SPEED_MPS     = 130;   // như Leaflet
const FLOW_FRAME_MS      = 1000 / 30;

// Khớp ICON_FILES trong mapEngine.js (accessLotMarker)
const ICON_FILES = {
  '1-CV': { approved: 'Park.png', pending: 'Park2.png' },
  '2-BDX': { approved: 'Parking.png', pending: 'Parking2.png' },
  '3-MN': { approved: 'Mamnon.png', pending: 'Mamnon2.png' },
  '4-TH': { approved: 'Tieuhoc.png', pending: 'Tieuhoc2.png' },
  '5-THCS': { approved: 'THCS.png', pending: 'THCS2.png' },
  '6-THPT': { approved: 'THPT.png', pending: 'THPT2.png' },
  '7-YT': { approved: 'Yte.png', pending: 'Yte2.png' },
  '8-VH': { approved: 'Vanhoa.png', pending: 'Vanhoa2.png' },
  '9-TM': { approved: 'Cho.png', pending: 'Cho2.png' },
  '12-CSD': { approved: 'Unused.png', pending: 'Unused2.png' },
  '13-BUS': { approved: 'Bus.svg', pending: 'Bus2.svg' },
  '10-PCCC': { approved: 'Pccc.svg', pending: 'Pccc2.svg' },
  '11-NT': { approved: 'Nghiatrang.svg', pending: 'Nghiatrang2.svg' },
  '14-NOXH': { approved: 'Noxh.svg', pending: 'Noxh2.svg' }
};

function infraTitle(name) {
  return String(name || '').replace(/\s+–\s+[^–]*#\d+$/, '').trim() || String(name || '');
}

const WALK_M_PER_MIN = 80;
const SEL_ACCENT = '#22d3ee';
// Giống hằng số Leaflet addNegativeRing / INSPECT_INNER_OPACITY
const SEL_NAVY          = '#04112b';
const SEL_OUTER_OPACITY = 0.5;
const INSPECT_INNER_OPA = 0.42;
const SEL_RING_STEPS    = 96;
const PANEL_HOST_ID = 'maplibreInspectPanel';
const PANEL_CSS_ID  = 'maplibre-inspect-panel-css';

const PANEL_CSS = `
#${PANEL_HOST_ID}.maplibre-inspect-host {
  position: absolute;
  z-index: 5050;
  display: none;
  flex-direction: column;
  max-height: calc(100vh - 120px);
  width: 300px;
  min-width: 260px;
  pointer-events: auto;
}
#${PANEL_HOST_ID}.maplibre-inspect-host.is-open { display: flex !important; }
/* Trong planInfoSlot: chiều rộng theo slot */
#planInfoSlot > #${PANEL_HOST_ID}.maplibre-inspect-host {
  position: relative !important;
  inset: auto !important;
  width: 100%;
  max-height: none;
}
/* Nổi khi panel thu */
#mapArea > #${PANEL_HOST_ID}.maplibre-inspect-host,
#map > #${PANEL_HOST_ID}.maplibre-inspect-host {
  top: 60px !important;
  left: 12px !important;
}
#${PANEL_HOST_ID} .leaflet-popup-content-wrapper {
  background: #0f172a;
  border: 1px solid rgba(56,189,248,.35);
  border-radius: 8px;
  overflow: hidden auto;
  flex: 1 1 auto;
  max-height: calc(100vh - 160px);
}
#planInfoSlot > #${PANEL_HOST_ID} .leaflet-popup-content-wrapper {
  max-height: 70vh;
}
#${PANEL_HOST_ID} .leaflet-popup-content {
  margin: 0;
  padding: 10px 12px;
  color: #e2e8f0;
  font-size: 13px;
  line-height: 1.5;
}
#${PANEL_HOST_ID} .leaflet-popup-close-button {
  position: absolute;
  top: 4px;
  right: 6px;
  font-size: 18px;
  line-height: 1;
  color: #94a3b8;
  background: none;
  border: none;
  cursor: pointer;
  z-index: 1;
  padding: 2px 4px;
}
#${PANEL_HOST_ID} .leaflet-popup-close-button:hover { color: #f1f5f9; }
/* Chip: dùng .inspect-lot-chip trong style.css (parity Leaflet accessLotMarker) */
.ia-chip-marker {
  display: block;
  overflow: visible;
  pointer-events: auto;
}
`;

function injectCss() {
  if (document.getElementById(PANEL_CSS_ID)) return;
  const s = document.createElement('style');
  s.id = PANEL_CSS_ID;
  s.textContent = PANEL_CSS;
  document.head.appendChild(s);
}

function getGlMap() {
  return window.__maplibreContext?.map || window.__maplibreProto?.map || null;
}

function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

// ---- Negative ring helpers ----

/**
 * Tọa độ vòng tròn GeoJSON [lng, lat] CCW (counterclockwise, right-hand rule).
 * CCW: east → north → west → south → east (dùng cos(a) cho lng, sin(a) cho lat).
 * Parity với turf.circle (cũng CCW).
 */
function circleCoords(lat, lng, radiusM, steps = SEL_RING_STEPS) {
  const cosLat = Math.cos(lat * Math.PI / 180);
  const coords = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * 2 * Math.PI;
    // cos(a) → east component (CCW), sin(a) → north component (CCW)
    coords.push([
      lng + (cosLat > 0.001 ? (radiusM / (111320 * cosLat)) * Math.cos(a) : 0),
      lat + (radiusM / 111320) * Math.sin(a)
    ]);
  }
  return coords; // CCW
}

/**
 * Tạo FeatureCollection 3 feature cho negative ring (parity Leaflet addNegativeRing):
 *  1. polygon-with-hole: outer bbox CCW + hole circle CW → fill tối BÊN NGOÀI
 *  2. circle polygon CCW                                 → fill nhẹ BÊN TRONG
 *  3. circle linestring                                   → nét đứt cyan
 *
 * Dùng bbox viewport-local (2° quanh điểm click) thay toàn cầu để tránh vấn đề
 * antimeridian và polygon clipping của MapLibre GL.
 */
function negativeRingData(lat, lng, radiusM) {
  // Hộp 4°×4° quanh điểm click — đủ lớn với mọi zoom nhưng không gây antimeridian
  const D = 2.0;
  // CCW: SW → SE → NE → NW → SW (east, north, west, south)
  const outer = [
    [lng - D, lat - D], [lng + D, lat - D],
    [lng + D, lat + D], [lng - D, lat + D],
    [lng - D, lat - D]
  ];
  const ccw = circleCoords(lat, lng, radiusM);
  // Hole phải CW → đảo ngược CCW
  const cw = [...ccw].reverse();
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Polygon', coordinates: [outer, cw] }, properties: { k: 'outer' } },
      { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ccw] },       properties: { k: 'inner' } },
      { type: 'Feature', geometry: { type: 'LineString', coordinates: ccw },      properties: { k: 'border' } }
    ]
  };
}

// ---- GL sources / layers ----

function ensureGlArtifacts(map) {
  if (!map.getSource(SRC_RING)) {
    map.addSource(SRC_RING, { type: 'geojson', data: emptyFc() });
    map.addLayer({
      id: LY_RING_FILL, type: 'fill', source: SRC_RING,
      filter: ['==', ['get', 'k'], 'outer'],
      paint: { 'fill-color': SEL_NAVY, 'fill-opacity': SEL_OUTER_OPACITY }
    });
    map.addLayer({
      id: LY_RING_INNER, type: 'fill', source: SRC_RING,
      filter: ['==', ['get', 'k'], 'inner'],
      paint: { 'fill-color': SEL_NAVY, 'fill-opacity': INSPECT_INNER_OPA }
    });
    map.addLayer({
      id: LY_RING_LINE, type: 'line', source: SRC_RING,
      filter: ['==', ['get', 'k'], 'border'],
      paint: { 'line-color': '#7dd3fc', 'line-width': 1.2, 'line-opacity': 0.85, 'line-dasharray': [4, 5] },
      layout: { 'line-cap': 'round' }
    });
  }
  if (!map.getSource(SRC_ROUTES)) {
    map.addSource(SRC_ROUTES, { type: 'geojson', data: emptyFc() });
    map.addLayer({
      id: LY_ROUTE_BG, type: 'line', source: SRC_ROUTES,
      paint: { 'line-color': '#020617', 'line-width': 3.5, 'line-opacity': 0.28 },
      layout: { 'line-cap': 'round', 'line-join': 'round' }
    });
    map.addLayer({
      id: LY_ROUTE_FG, type: 'line', source: SRC_ROUTES,
      paint: {
        'line-color': ['get', 'color'],
        'line-width': 2,
        'line-opacity': 0.92
      },
      layout: { 'line-cap': 'round', 'line-join': 'round' }
    });
  }
  if (!map.getSource(SRC_LOTS)) {
    map.addSource(SRC_LOTS, { type: 'geojson', data: emptyFc() });
    map.addLayer({
      id: LY_LOTS_FILL, type: 'fill', source: SRC_LOTS,
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.08 }
    });
    map.addLayer({
      id: LY_LOTS_LINE, type: 'line', source: SRC_LOTS,
      paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-opacity': 0.9 },
      layout: { 'line-join': 'round' }
    });
  }
  if (!map.getSource(SRC_DESTS)) {
    map.addSource(SRC_DESTS, { type: 'geojson', data: emptyFc() });
    map.addLayer({
      id: LY_DEST_RING, type: 'circle', source: SRC_DESTS,
      paint: {
        'circle-radius': 7,
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.2,
        'circle-stroke-width': 2,
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-opacity': 0.9
      }
    });
  }

  if (!map.getSource(SRC_FLOW_ENDS)) {
    map.addSource(SRC_FLOW_ENDS, { type: 'geojson', data: emptyFc() });
    map.addLayer({
      id: LY_FLOW_END, type: 'circle', source: SRC_FLOW_ENDS,
      paint: {
        'circle-radius': 3.5,
        'circle-color': '#0f172a',
        'circle-opacity': 1,
        'circle-stroke-width': 2,
        'circle-stroke-color': SEL_ACCENT,
        'circle-stroke-opacity': 1
      }
    });
  }
  if (!map.getSource(SRC_FLOW_DOTS)) {
    map.addSource(SRC_FLOW_DOTS, { type: 'geojson', data: emptyFc() });
    // Quầng sáng: nét viền bán trong suốt của chấm Leaflet (radius 4.5 + weight 4)
    map.addLayer({
      id: LY_FLOW_DOT_GLOW, type: 'circle', source: SRC_FLOW_DOTS,
      paint: { 'circle-radius': 6.5, 'circle-color': SEL_ACCENT, 'circle-opacity': 0.45 }
    });
    map.addLayer({
      id: LY_FLOW_DOT, type: 'circle', source: SRC_FLOW_DOTS,
      paint: { 'circle-radius': 4.5, 'circle-color': '#ffffff', 'circle-opacity': 1 }
    });
  }
  raiseFlowLayers(map);
}

// Chấm sáng luôn nằm trên cùng trong GL (trên tuyến nối, vùng tối, lô); marker HTML vẫn ở trên canvas.
function raiseFlowLayers(map) {
  [LY_FLOW_END, LY_FLOW_DOT_GLOW, LY_FLOW_DOT].forEach((id) => {
    if (!map.getLayer(id)) return;
    try { map.moveLayer(id); } catch { /* */ }
  });
}

// ---- Chấm sáng di chuyển (parity Leaflet startFlowAnimation) ----

let _flow = null;

function flowDistM(a, b) {
  const R = 6371008.8, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLng = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function flowPointAt(d, s) {
  const { path, cum } = d;
  let i = d.seg;
  if (i >= cum.length || cum[i - 1] > s) i = 1;
  while (i < cum.length - 1 && cum[i] < s) i++;
  d.seg = i;
  const t = Math.min(1, Math.max(0, (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
  const a = path[i - 1], b = path[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function stopFlowGl() {
  if (_flow) { try { _flow.stop(); } catch { /* */ } _flow = null; }
}

/**
 * paths: [[lat, lng]...] từ vị trí tra cứu tới công trình. Một chấm sáng / tuyến chạy từ điểm bấm về công trình,
 * 30 khung/giây, tạm dừng khi kéo/zoom. Dừng và xóa sạch khi đóng hoặc tra vị trí khác.
 */
function startFlowGl(map, paths) {
  stopFlowGl();
  const tracks = (paths || []).filter(p => Array.isArray(p) && p.length >= 2).map((path) => {
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + flowDistM(path[i - 1], path[i]));
    return { path, cum, len: cum[cum.length - 1] };
  }).filter(t => t.len > 0);
  if (!map || !tracks.length) return;

  const endsFc = {
    type: 'FeatureCollection',
    features: tracks.map(t => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [t.path[0][1], t.path[0][0]] }, properties: {} }))
  };
  const dots = [];
  tracks.forEach((t, j) => {
    for (let k = 0; k < FLOW_DOTS_PER_PATH; k++) {
      dots.push({ t, phase: ((k / FLOW_DOTS_PER_PATH) + j * 0.137) % 1, seg: 1, path: t.path, cum: t.cum });
    }
  });
  const dotsFc = (travelled) => ({
    type: 'FeatureCollection',
    features: dots.map((d) => {
      const [la, ln] = flowPointAt(d, (travelled + d.phase * d.t.len) % d.t.len);
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [ln, la] }, properties: {} };
    })
  });

  const paint = (travelled) => {
    try {
      if (!map.getSource(SRC_FLOW_DOTS) || !map.getSource(SRC_FLOW_ENDS)) {
        ensureGlArtifacts(map);
        writeGlSource(map, SRC_FLOW_ENDS, endsFc);
      }
      writeGlSource(map, SRC_FLOW_DOTS, dotsFc(travelled));
    } catch { /* style đang đổi */ }
  };
  try { ensureGlArtifacts(map); } catch { /* */ }
  writeGlSource(map, SRC_FLOW_ENDS, endsFc);
  raiseFlowLayers(map);

  let frame = 0, last = 0, paused = false, stopped = false;
  const start = performance.now();
  const tick = (now) => {
    if (stopped) return;
    frame = requestAnimationFrame(tick);
    if (paused || now - last < FLOW_FRAME_MS) return;
    last = now;
    paint(((now - start) / 1000) * FLOW_SPEED_MPS);
  };
  const pause = () => { paused = true; };
  const resume = () => { paused = false; };
  // Lớp mới thêm sau (bật lớp khác) có thể đè lên chấm: đưa chấm lên lại.
  let raising = false;
  const onStyleData = () => {
    if (stopped || raising) return;
    const ids = map.getStyle()?.layers?.map(l => l.id) || [];
    const top = ids.slice(-3);
    if (top.includes(LY_FLOW_DOT) && top.includes(LY_FLOW_DOT_GLOW)) return;
    raising = true;
    try { raiseFlowLayers(map); } finally { raising = false; }
  };
  map.on('movestart', pause); map.on('zoomstart', pause);
  map.on('moveend', resume); map.on('zoomend', resume);
  map.on('styledata', onStyleData);
  paint(0);
  frame = requestAnimationFrame(tick);

  _flow = {
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      map.off('movestart', pause); map.off('zoomstart', pause);
      map.off('moveend', resume); map.off('zoomend', resume);
      map.off('styledata', onStyleData);
      writeGlSource(map, SRC_FLOW_DOTS, emptyFc());
      writeGlSource(map, SRC_FLOW_ENDS, emptyFc());
    }
  };
}
function writeGlSource(map, id, fc) {
  const src = map.getSource(id);
  if (src && typeof src.setData === 'function') src.setData(fc);
}

function clearGlSources(map) {
  if (!map) return;
  writeGlSource(map, SRC_RING, emptyFc());
  writeGlSource(map, SRC_ROUTES, emptyFc());
  writeGlSource(map, SRC_LOTS, emptyFc());
  writeGlSource(map, SRC_DESTS, emptyFc());
  writeGlSource(map, SRC_FLOW_DOTS, emptyFc());
  writeGlSource(map, SRC_FLOW_ENDS, emptyFc());
}

// ---- Panel DOM (parity dock-card Leaflet) ----

function getOrCreatePanel() {
  let host = document.getElementById(PANEL_HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = PANEL_HOST_ID;
  }
  host.className = 'leaflet-popup dock-card inspect-popup maplibre-inspect-host';
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-label', 'Thông tin tiếp cận hạ tầng');
  return host;
}

function resolvePanelParent() {
  const slot = document.getElementById('planInfoSlot');
  const pane = document.getElementById('layerPaneQuyHoach');
  if (slot && pane && !pane.hidden) return slot;
  return document.getElementById('mapArea') || document.body;
}

function showPanel(html, onClose) {
  injectCss();
  const host = getOrCreatePanel();
  host.innerHTML = `
    <div class="leaflet-popup-content-wrapper">
      <div class="leaflet-popup-content">${html}</div>
    </div>
    <button class="leaflet-popup-close-button" aria-label="Đóng">×</button>`;
  host.querySelector('.leaflet-popup-close-button').addEventListener('click', (e) => {
    e.preventDefault();
    onClose();
  });

  const parent = resolvePanelParent();
  if (host.parentElement !== parent) parent.appendChild(host);

  if (parent.id === 'planInfoSlot') {
    parent.hidden = false;
    document.body.classList.add('plan-info-open');
    try { document.dispatchEvent(new CustomEvent('qh-plan-info')); } catch { /* */ }
  }
  document.body.classList.remove('panel-collapsed', 'right-collapsed');
  host.classList.add('is-open');
  return host;
}

function hidePanel() {
  const host = document.getElementById(PANEL_HOST_ID);
  if (!host) return;
  host.classList.remove('is-open');
  host.remove();
  const slot = document.getElementById('planInfoSlot');
  if (slot && !slot.querySelector('.is-open')) {
    slot.hidden = true;
    document.body.classList.remove('plan-info-open');
  }
}

function fmtDist(m) {
  return m >= 1000 ? `${(Math.round(m / 100) / 10).toLocaleString('vi-VN')} km` : `${(Math.round(m / 10) * 10).toLocaleString('vi-VN')} m`;
}

// ---- Chip markers ----

let _chipMarkers = [];
let _clickMarker = null;
let _activeSeq = 0;

function clearChipMarkers() {
  _chipMarkers.forEach(m => { try { m.remove(); } catch { /* */ } });
  _chipMarkers = [];
}

function addChipMarker(map, lngLat, it) {
  const type = layerType(it) || it.type;
  const files = ICON_FILES[type] || ICON_FILES['1-CV'];
  const iconUrl = `./icons/${isApproved(it.status) ? files.approved : files.pending}`;
  const title = escapeHtml(infraTitle(it.name || 'Công trình'));
  const el = document.createElement('div');
  el.className = 'ia-chip-marker';
  el.innerHTML = `<div class="inspect-lot-chip"><img src="${iconUrl}" alt="" /><span class="inspect-lot-name">${title}</span></div>`;
  const ml = window.maplibregl;
  if (!ml) return;
  const marker = new ml.Marker({ element: el, anchor: 'bottom' })
    .setLngLat(lngLat)
    .addTo(map);
  _chipMarkers.push(marker);
}

// ---- Routes: async draw ----

async function drawRoutesGl(lat, lng, routeCands, map, panelEl, seq) {
  const codes = Object.keys(routeCands).filter(c => routeCands[c].length);
  const routesBox = () => panelEl?.querySelector?.('.js-routes');

  if (!codes.length) {
    const el = routesBox();
    if (el) el.innerHTML = `<div class="sug-card ineligible">(Chưa có công trình đã duyệt)</div>`;
    return;
  }

  let result = null, error = null;
  try { result = await computeAccessRoutes(lat, lng, routeCands); } catch (err) { error = err; }
  if (seq !== _activeSeq || !map) return;

  const rows = codes.map(code => {
    const r = result?.routes?.[code];
    return r ? { code, item: r.ref, distM: r.distM, path: r.path }
             : { code, item: routeCands[code][0].ref, airM: routeCands[code][0].d };
  }).sort((a, b) => (a.path ? 0 : 1e9) + (a.distM ?? a.airM) - ((b.path ? 0 : 1e9) + (b.distM ?? b.airM)));

  ensureGlArtifacts(map);

  // Vòng tròn đích (trước khi có ranh lô)
  const destFeatures = rows.map(r => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [Number(r.item.lng), Number(r.item.lat)] },
    properties: { color: BUFFER_COLORS[r.code] || SEL_ACCENT, code: r.code }
  }));
  writeGlSource(map, SRC_DESTS, { type: 'FeatureCollection', features: destFeatures });

  // Tuyến đường
  const routeFeatures = rows.filter(r => r.path).map(r => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: r.path.map(([la, ln]) => [ln, la]) },
    properties: { color: BUFFER_COLORS[r.code] || SEL_ACCENT, code: r.code }
  }));
  writeGlSource(map, SRC_ROUTES, { type: 'FeatureCollection', features: routeFeatures });
  startFlowGl(map, rows.filter(r => r.path).map(r => r.path));

  // HTML kết quả
  const el = routesBox();
  if (el) {
    let html = error ? `<div class="pp-note c-orange">Chưa tải mạng đường (${escapeHtml(error.message)}) — khoảng cách chim bay.</div>` : '';
    html += rows.map((r, i) => {
      const dot = `<i class="route-dot" style="background:${BUFFER_COLORS[r.code] || SEL_ACCENT};"></i>`;
      const head = `${dot}<b>${escapeHtml(infraLabels[r.code] || r.code)}</b><div class="c-cyan">${escapeHtml(r.item.name || 'Công trình')}</div>`;
      const lotLine = `<div class="pp-sub js-lot-${i}"></div>`;
      if (!r.path) {
        return `<div class="sug-card ineligible">${head}<div>≈ ${fmtDist(r.airM)} đường chim bay</div>${lotLine}</div>`;
      }
      const over = r.distM > 0 ? ` · ~${Math.max(1, Math.round(r.distM / WALK_M_PER_MIN))} phút đi bộ` : '';
      return `<div class="sug-card">${head}<div>${fmtDist(r.distM)} theo đường${over}</div>${lotLine}</div>`;
    }).join('');
    el.innerHTML = html;
  }

  // Chip tên + ranh lô (async)
  const isPlan = getViewMode() === 'QH';
  const found = await Promise.all(
    rows.map(r => infraLotOf(r.item.id, r.item.tenQH, isPlan ? ['QH', 'HT'] : ['HT']).catch(() => null))
  );
  if (seq !== _activeSeq || !map) return;

  const lotFeatures = [];
  const usedDests = new Set();

  found.forEach((lot, i) => {
    const r = rows[i];
    const color = BUFFER_COLORS[r.code] || SEL_ACCENT;
    if (lot?.geometry) {
      lotFeatures.push({
        type: 'Feature',
        geometry: lot.geometry,
        properties: { color, code: r.code }
      });
      usedDests.add(r.code);
      // Cắt tuyến tại ranh lô
      if (r.path) {
        const clipped = clipPathAtParcel(r.path, lot.geometry);
        if (clipped?.length) r.path = clipped;
      }
      // Anchor chip
      const anchor = accessLabelAnchor(lat, lng, r.item, lot.geometry);
      addChipMarker(map, [anchor[1], anchor[0]], r.item);

      const sub = panelEl?.querySelector(`.js-lot-${i}`);
      if (sub) {
        const phase = lot.phase === 'QH' ? 'theo quy hoạch' : isPlan ? 'hiện trạng' : 'hiện trạng';
        sub.textContent = `Ranh khu đất ${phase}${lot.file ? ` · ${lot.file}` : ''}`;
      }
    } else {
      addChipMarker(map, [Number(r.item.lng), Number(r.item.lat)], r.item);
    }
  });

  if (lotFeatures.length) {
    writeGlSource(map, SRC_LOTS, { type: 'FeatureCollection', features: lotFeatures });
  }

  // Cập nhật tuyến sau khi cắt
  const routeFeaturesClipped = rows.filter(r => r.path).map(r => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: r.path.map(([la, ln]) => [ln, la]) },
    properties: { color: BUFFER_COLORS[r.code] || SEL_ACCENT, code: r.code }
  }));
  writeGlSource(map, SRC_ROUTES, { type: 'FeatureCollection', features: routeFeaturesClipped });
  startFlowGl(map, rows.filter(r => r.path).map(r => r.path));

  // Ẩn vòng tròn đích khi đã có ranh lô
  const remainDests = destFeatures.filter(f => !usedDests.has(f.properties.code));
  writeGlSource(map, SRC_DESTS, { type: 'FeatureCollection', features: remainDests });

  // fitBounds gộp điểm, tuyến, lô
  const allCoords = [[lng, lat]];
  rows.forEach(r => {
    allCoords.push([Number(r.item.lng), Number(r.item.lat)]);
    if (r.path) r.path.forEach(([la, ln]) => allCoords.push([ln, la]));
  });
  found.forEach(lot => {
    if (!lot?.geometry) return;
    try {
      const coords = lot.geometry.type === 'Polygon'
        ? lot.geometry.coordinates[0]
        : lot.geometry.type === 'MultiPolygon'
          ? lot.geometry.coordinates.flat(2)
          : [];
      coords.forEach(c => allCoords.push(c));
    } catch { /* */ }
  });
  if (allCoords.length > 1) {
    const lngs = allCoords.map(c => c[0]);
    const lats = allCoords.map(c => c[1]);
    const bounds = [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)]
    ];
    try {
      map.fitBounds(bounds, { padding: { top: 60, right: 60, bottom: 60, left: 320 }, maxZoom: 16, duration: 600 });
    } catch { /* */ }
  }
}

// ---- Public API ----

/** Gọi từ mapContext.js / toolbarWire.js khi engine = MapLibre. */
export async function inspectAccessGlAt(lat, lng) {
  const map = getGlMap();
  if (!map) {
    console.error('[inspect-gl] getGlMap() = null; __maplibreContext:', typeof window.__maplibreContext, '__maplibreProto:', typeof window.__maplibreProto);
    return;
  }

  clearInspectGl();
  const seq = ++_activeSeq;

  const isPlan = getViewMode() === 'QH';
  const opts = { codes: ACCESS_CODES, legacy: false };
  let result;
  try {
    result = buildInspectResult(lat, lng, isPlan, opts);
  } catch (err) {
    console.error('[inspect-gl] buildInspectResult loi:', err);
    throw err;
  }

  try {
    ensureGlArtifacts(map);
  } catch (err) {
    console.error('[inspect-gl] ensureGlArtifacts loi (bo qua):', err);
    // Tiep tuc — card van hien du khong co GL layers
  }

  // 1. Marker tại điểm bấm
  const ml = window.maplibregl;
  if (ml) {
    _clickMarker = new ml.Marker({ color: '#38bdf8' })
      .setLngLat([lng, lat])
      .addTo(map);
  }

  // 2. Vòng nét đứt: polygon-with-hole tô tối bên ngoài, nét đứt cyan bên trong (parity LF addNegativeRing)
  try { writeGlSource(map, SRC_RING, negativeRingData(lat, lng, result.ringRadius)); } catch { /* */ }

  // 3. Card trong planInfoSlot
  const panelEl = showPanel(result.html, () => clearInspectGl());

  // 4. fitBounds ban đầu (cập nhật lại sau khi có route)
  try {
    const r = result.ringRadius / 111320;
    map.fitBounds(
      [[lng - r, lat - r], [lng + r, lat + r]],
      { padding: { top: 50, right: 50, bottom: 50, left: 300 }, maxZoom: 15, duration: 400 }
    );
  } catch { /* */ }

  // 5. Async routes
  drawRoutesGl(lat, lng, result.routeCands, map, panelEl, seq).catch(err => {
    console.warn('[inspect-gl] routes', err);
  });

  // 6. Async ward nếu chưa có
  if (!result.wardLocal) {
    fetch(geeApi(`action=getWardFromPoint&lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}`))
      .then(r => r.json())
      .then(d => d.ward || 'Ngoài ranh giới')
      .catch(() => 'Không xác định')
      .then(name => {
        if (seq !== _activeSeq) return;
        const el = document.getElementById(PANEL_HOST_ID)?.querySelector?.('.js-ward');
        if (el) el.textContent = name;
      });
  }
}

/** Dọn dẹp toàn bộ trạng thái inspect GL. */
export function clearInspectGl() {
  _activeSeq++;
  stopFlowGl();
  hidePanel();
  if (_clickMarker) { try { _clickMarker.remove(); } catch { /* */ } _clickMarker = null; }
  clearChipMarkers();
  const map = getGlMap();
  if (map) clearGlSources(map);
}
