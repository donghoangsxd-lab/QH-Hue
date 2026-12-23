/**
 * Thửa đất địa chính 2016 — MapLibre (#chk_cadastre). PMTiles lớp thuadat + viền GeoJSON (tileEdgeLine).
 */

import { geeApi } from '../api.js';
import { trackWork } from '../loadProgress.js';
import { ANCHOR } from './style.js';
import {
  outlineFeaturesFromPolygon,
  EMPTY_OUTLINE_FC
} from './tileEdgeLine.js';
import { clearParcelGl, initParcelGl } from './lots/parcel.js';
import { openParcelAt, initCadastreSearchMl } from '../cadastreLayer.js';
import { planningQueryLayers } from './planning.js';
import { isMapClickLocked } from './sketchSession.js';

const SRC = 'base-cadastre';
const OUTLINE_SRC = 'base-cadastre-outline';
const FILL_ID = 'base-cadastre-fill';
const OUTLINE_ID = 'base-cadastre-outline';
const SOURCE_LAYER = 'thuadat';
const MIN_ZOOM = 15;
const NATIVE_MAX_Z = 16;
const OUTLINE_FEAT_CAP = 8000;
const FILL_ALPHA = 0.35;
/** Ranh thửa trên nền tô loại đất — đen rõ, không lẫn màu fill. */
const PARCEL_STROKE = '#000000';
const PARCEL_LINE_OPACITY = 1;
const PARCEL_LINE_WIDTH = [
  'interpolate', ['linear'], ['zoom'],
  15, 1.05,
  17, 1.45,
  19, 2.0,
  21, 2.6
];

const PUBLIC = '#ffaaa0';
const LAND_COLORS = {
  LUC: '#ffff64', LUK: '#ffff78', LUN: '#ffff8c', LUA: '#ffff78', BHK: '#fff0b4', NHK: '#fff0b4', HNK: '#fff0b4',
  CLN: '#ffd7aa', NKH: '#f5f08c', RSX: '#b4ffb4', RPH: '#beff1e', RDD: '#6eff64', NTS: '#aaffff', LMU: '#fafafa',
  ODT: '#ffa0ff', ONT: '#ffd0ff', CQP: '#ff5046', CAN: '#ff5046', DGT: '#ffaa32', DTL: '#aaffff',
  SON: '#a0ffff', MNC: '#b4ffff', NTD: '#d2d2d2', SKS: '#cdaacd', SKX: '#cdaacd', DRA: '#cdaacd',
  BCS: '#fafafa', DCS: '#fafafa', NCS: '#e6e6c8'
};
const NO_CODE_COLOR = '#d4d4d4';

const GCS_PM = 'https://storage.googleapis.com/hue-infra-data-us/cadastre/thuadat-2016.pmtiles';

const $ = (id) => document.getElementById(id);

let mapRef = null;
let visible = false;
let wired = false;
let mountP = null;
const planMountP = new WeakMap();
const planOutlineBound = new WeakSet();
// Chạm giữ (mobile long-press) → chọn thửa
let longPressTimer = null;
const LONG_PRESS_MS = 500;

/** Bản đồ phải khi chia đôi (planMapGl). */
function planMapRef() {
  try {
    const p = window.__maplibreProto;
    return p?.getPlanMapGl?.() || p?.planMap || null;
  } catch {
    return null;
  }
}

function cadastreMaps() {
  const out = [];
  if (mapRef) out.push(mapRef);
  const plan = planMapRef();
  if (plan && plan !== mapRef) out.push(plan);
  return out;
}

function landCodeExpr() {
  const code = ['upcase', ['coalesce', ['slice', ['to-string', ['get', 'l']], 0, 3], '']];
  const pairs = Object.entries(LAND_COLORS).flatMap(([k, v]) => [k, v]);
  return [
    'case',
    ['==', code, ''], NO_CODE_COLOR,
    ['match', code, ...pairs, PUBLIC]
  ];
}

function fillOpacity() {
  const raw = Number($('cadastreOpacity')?.value ?? 100) / 100;
  const o = Number.isFinite(raw) ? raw : 1;
  return FILL_ALPHA * o;
}

function insertBefore(map) {
  if (map.getLayer(ANCHOR.tools)) return ANCHOR.tools;
  if (map.getLayer(ANCHOR.labels)) return ANCHOR.labels;
  if (map.getLayer(ANCHOR.admin)) return ANCHOR.admin;
  return undefined;
}

function toPmtilesUrl(href) {
  const abs = new URL(href, document.baseURI).href;
  return `pmtiles://${abs}`;
}

async function probeUrl(abs) {
  try {
    const res = await fetch(abs, { headers: { Range: 'bytes=0-7' } });
    return res.ok || res.status === 206;
  } catch {
    return false;
  }
}

async function resolvePmtilesUrl() {
  try {
    const res = await fetch(geeApi('action=getCadastreInfo'));
    if (res.ok) {
      const info = await res.json();
      if (info?.pmtiles) return toPmtilesUrl(info.pmtiles);
    }
  } catch { /* API tắt — fallback */ }
  const worker = new URL('/gcs/cadastre/thuadat-2016.pmtiles', document.baseURI).href;
  if (await probeUrl(worker)) return toPmtilesUrl(worker);
  if (await probeUrl(GCS_PM)) return toPmtilesUrl(GCS_PM);
  return toPmtilesUrl(worker);
}

function setHint(text) {
  const el = $('cadastreHint');
  if (el) el.textContent = text;
}

function syncUiChrome() {
  const op = $('cadastreOpBox');
  if (op) op.style.display = visible ? '' : 'none';
  if (!visible) return setHint('(zoom để xem)');
  const z = mapRef?.getZoom?.() ?? 0;
  setHint(z < MIN_ZOOM ? '(phóng to mức 15 để xem)' : '');
}

function setOutlineData(map, fc) {
  const src = map.getSource(OUTLINE_SRC);
  if (src && typeof src.setData === 'function') src.setData(fc || EMPTY_OUTLINE_FC);
}

function syncOutlineOn(map) {
  if (!map || !visible || !map.getLayer(FILL_ID)) {
    if (map) setOutlineData(map, EMPTY_OUTLINE_FC);
    return;
  }
  const z = map.getZoom() || 0;
  if (z < MIN_ZOOM - 0.05) {
    setOutlineData(map, EMPTY_OUTLINE_FC);
    return;
  }
  let feats = [];
  try {
    feats = map.queryRenderedFeatures({ layers: [FILL_ID] }) || [];
  } catch {
    setOutlineData(map, EMPTY_OUTLINE_FC);
    return;
  }
  const clipZ = Math.min(Math.max(0, Math.floor(z)), NATIVE_MAX_Z);
  const out = [];
  const seen = new Set();
  for (const f of feats) {
    if (!f?.geometry) continue;
    const props = f.properties || {};
    const fid = f.id ?? props.id ?? props.i;
    const c0 = f.geometry.type === 'Polygon'
      ? f.geometry.coordinates?.[0]?.[0]
      : f.geometry.coordinates?.[0]?.[0]?.[0];
    const sig = `${f.source}:${fid}:${c0?.[0]}:${c0?.[1]}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push(...outlineFeaturesFromPolygon(f, clipZ, { ink: PARCEL_STROKE }));
    if (out.length >= OUTLINE_FEAT_CAP) break;
  }
  setOutlineData(map, {
    type: 'FeatureCollection',
    features: out.length > OUTLINE_FEAT_CAP ? out.slice(0, OUTLINE_FEAT_CAP) : out
  });
}

function syncOutline() {
  for (const map of cadastreMaps()) syncOutlineOn(map);
}

function bindPlanOutline(map) {
  if (!map || planOutlineBound.has(map)) return;
  planOutlineBound.add(map);
  const run = () => {
    if (!visible) return;
    syncOutlineOn(map);
  };
  map.on('moveend', run);
  map.on('idle', run);
}

function ensureFillLayer(map) {
  if (!map.getSource(SRC)) return;
  if (map.getLayer(FILL_ID)) {
    try {
      map.setPaintProperty(FILL_ID, 'fill-outline-color', 'rgba(0,0,0,0)');
      map.setPaintProperty(FILL_ID, 'fill-antialias', false);
    } catch { /* */ }
    return;
  }
  const before = insertBefore(map);
  const spec = {
    id: FILL_ID,
    type: 'fill',
    source: SRC,
    'source-layer': SOURCE_LAYER,
    minzoom: MIN_ZOOM,
    maxzoom: 22,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': landCodeExpr(),
      'fill-opacity': fillOpacity(),
      // Tắt outline mặc định (= fill-color): mép ô tile lẫn màu đất; ranh đen = OUTLINE_ID.
      'fill-outline-color': 'rgba(0,0,0,0)',
      'fill-antialias': false
    }
  };
  if (before) map.addLayer(spec, before);
  else map.addLayer(spec);
}


function ensureLayers(map) {
  const before = insertBefore(map);
  if (!map.getSource(OUTLINE_SRC)) {
    map.addSource(OUTLINE_SRC, { type: 'geojson', data: EMPTY_OUTLINE_FC });
  }
  if (!map.getLayer(OUTLINE_ID)) {
    const spec = {
      id: OUTLINE_ID,
      type: 'line',
      source: OUTLINE_SRC,
      minzoom: MIN_ZOOM,
      layout: { visibility: 'none' },
      paint: {
        'line-color': PARCEL_STROKE,
        'line-width': PARCEL_LINE_WIDTH,
        'line-opacity': PARCEL_LINE_OPACITY
      }
    };
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  } else {
    try {
      map.setPaintProperty(OUTLINE_ID, 'line-color', PARCEL_STROKE);
      map.setPaintProperty(OUTLINE_ID, 'line-opacity', PARCEL_LINE_OPACITY);
      map.setPaintProperty(OUTLINE_ID, 'line-width', PARCEL_LINE_WIDTH);
    } catch { /* */ }
  }
}

async function mountSource(map) {
  if (map.getSource(SRC)) {
    ensureFillLayer(map);
    ensureLayers(map);
    return;
  }
  // Chép URL đã resolve từ bản đồ chính — tránh HEAD/GET lại khi chia đôi.
  if (mapRef && map !== mapRef && mapRef.getSource(SRC)) {
    try {
      const spec = mapRef.getSource(SRC).serialize();
      delete spec.id;
      map.addSource(SRC, spec);
      ensureFillLayer(map);
      ensureLayers(map);
      return;
    } catch (err) {
      console.warn('[cadastreGl] copy source → planMap', err?.message || err);
    }
  }
  const url = await trackWork('Thửa đất địa chính', resolvePmtilesUrl());
  if (map.getSource(SRC)) {
    ensureFillLayer(map);
    ensureLayers(map);
    return;
  }
  map.addSource(SRC, {
    type: 'vector',
    url,
    minzoom: MIN_ZOOM,
    maxzoom: NATIVE_MAX_Z
  });
  ensureFillLayer(map);
  ensureLayers(map);
}

async function ensureMounted(map) {
  if (!map) return;
  if (map === mapRef) {
    if (!mountP) mountP = mountSource(map);
    await mountP;
    return;
  }
  let p = planMountP.get(map);
  if (!p) {
    p = mountSource(map);
    planMountP.set(map, p);
  }
  await p;
  bindPlanOutline(map);
}

function setLayerVis(map, on) {
  for (const id of [FILL_ID, OUTLINE_ID]) {
    if (!map.getLayer(id)) continue;
    try {
      map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
    } catch { /* */ }
  }
  if (!on) setOutlineData(map, EMPTY_OUTLINE_FC);
}

function syncFillOpacity(map) {
  if (!map.getLayer(FILL_ID)) return;
  try {
    map.setPaintProperty(FILL_ID, 'fill-opacity', fillOpacity());
  } catch { /* */ }
}

async function applyVisible(on) {
  visible = !!on;
  syncUiChrome();
  const maps = cadastreMaps();
  if (!maps.length) return;
  if (!visible) {
    for (const map of maps) setLayerVis(map, false);
    return;
  }
  try {
    await Promise.all(maps.map((m) => ensureMounted(m)));
  } catch (err) {
    console.warn('[cadastreGl] mount', err?.message || err);
    setHint('chưa tải được dữ liệu thửa');
    return;
  }
  for (const map of maps) {
    setLayerVis(map, true);
    syncFillOpacity(map);
  }
  syncOutline();
}

export function setCadastreVisibleGl(on) {
  applyVisible(on).catch((err) => console.warn('[cadastreGl] visible', err));
}

/** Sau khi tạo planMap chia đôi: gắn lại lớp thửa nếu đang bật. */
export function syncCadastreSplitMaps() {
  if (!visible && !$('chk_cadastre')?.checked) return;
  applyVisible(true).catch((err) => console.warn('[cadastreGl] sync split', err));
}

export function cadastreGlLayerIds() {
  return [FILL_ID, OUTLINE_ID];
}

/** Mở thẻ thửa đầy đủ (#cadParcelCard: tab QHTP / QHC / QHPK / QHCT + biểu đồ tròn) trong panel trái. */
function openParcelCardGl(lngLat) {
  if (!lngLat) return;
  // Thẻ MapLibre cũ (rút gọn, không có tab) không dùng nữa — dọn nếu còn sót.
  try { clearParcelGl(); } catch { /* */ }
  const facade = window.__maplibreContext?.facade || { _maplibre: mapRef };
  Promise.resolve(openParcelAt({ lat: lngLat.lat, lng: lngLat.lng }, facade, { revealPlan: false }))
    .then((ok) => { if (ok === false) console.info('[cadastreGl] không có thửa tại điểm'); })
    .catch((err) => console.warn('[cadastreGl] mở thẻ thửa', err?.message || err));
}

function lotHitAt(map, point) {
  let layers = [];
  try { layers = (planningQueryLayers() || []).filter((id) => map.getLayer(id)); } catch { layers = []; }
  if (!layers.length) return false;
  try { return (map.queryRenderedFeatures(point, { layers }) || []).length > 0; } catch { return false; }
}

export function initCadastreGl(map) {
  if (!map) return;
  mapRef = map;
  ensureLayers(map);
  initParcelGl(map);
  try { initCadastreSearchMl(); } catch (err) { console.warn('[cadastreGl] tìm thửa', err?.message || err); }

  const runSync = () => {
    if (!visible) return;
    syncOutline();
  };
  map.on('moveend', runSync);
  map.on('idle', runSync);

  if (wired) return;
  wired = true;

  const onCadContext = (e) => {
    if (isMapClickLocked()) return;
    if (!visible || !map.getLayer(FILL_ID)) return;
    const z = map.getZoom() || 0;
    if (z < MIN_ZOOM) return;
    const rect = map.getCanvas().getBoundingClientRect();
    const point = [e.clientX - rect.left, e.clientY - rect.top];
    let feats = [];
    try {
      feats = map.queryRenderedFeatures(point, { layers: [FILL_ID] }) || [];
    } catch { return; }
    if (!feats.length) return;
    e._cadastreHandled = true;
    try { e.preventDefault(); e.stopPropagation(); } catch { /* */ }
    const lngLat = map.unproject(point);
    openParcelCardGl(lngLat);
  };
  map.getCanvas().addEventListener('contextmenu', onCadContext, { capture: true });
  map.on('contextmenu', (e) => {
    if (e.originalEvent?._cadastreHandled) {
      try { e.preventDefault(); } catch { /* */ }
    }
  });

  // Long-press mobile: touchstart → chờ 500ms → chọn thửa
  const canvas = map.getCanvas();
  canvas.addEventListener('touchstart', (ev) => {
    if (isMapClickLocked()) return;
    if (!visible || !map.getLayer(FILL_ID)) return;
    if (ev.touches.length !== 1) return;
    const touch = ev.touches[0];
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      const z = map.getZoom() || 0;
      if (z < MIN_ZOOM) return;
      const point = map.project([touch.clientX, touch.clientY]);
      let feats = [];
      try { feats = map.queryRenderedFeatures(point, { layers: [FILL_ID] }) || []; } catch { return; }
      if (!feats.length) return;
      const lngLat = map.unproject(point);
      openParcelCardGl(lngLat);
    }, LONG_PRESS_MS);
  }, { passive: true });
  canvas.addEventListener('touchend', () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } }, { passive: true });
  canvas.addEventListener('touchmove', () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } }, { passive: true });

  // Chuột trái lên lớp thửa (không trúng lô quy hoạch, hoặc Shift+click khi chồng lô) → thẻ thửa panel trái.
  map.on('click', (e) => {
    if (isMapClickLocked()) return;
    if (!visible || !map.getLayer(FILL_ID)) return;
    if ((map.getZoom() || 0) < MIN_ZOOM) return;
    const point = e.point;
    let feats = [];
    try { feats = map.queryRenderedFeatures(point, { layers: [FILL_ID] }) || []; } catch { return; }
    if (!feats.length) return;
    const shift = !!e.originalEvent?.shiftKey;
    if (!shift && lotHitAt(map, point)) return;
    openParcelCardGl(e.lngLat || map.unproject(point));
  });

  const chk = $('chk_cadastre');
  if (chk && !chk.dataset.mlCadastre) {
    chk.dataset.mlCadastre = '1';
    chk.addEventListener('change', (ev) => setCadastreVisibleGl(!!ev.target.checked));
    if (chk.checked) setCadastreVisibleGl(true);
  }
  const slider = $('cadastreOpacity');
  if (slider && !slider.dataset.mlCadastre) {
    slider.dataset.mlCadastre = '1';
    slider.addEventListener('input', () => {
      for (const m of cadastreMaps()) syncFillOpacity(m);
    });
  }
  if (!document.documentElement.dataset.mlCadastreSplit) {
    document.documentElement.dataset.mlCadastreSplit = '1';
    document.addEventListener('qh:view-change', (e) => {
      if (!e.detail?.split) return;
      if (!visible && !$('chk_cadastre')?.checked) return;
      syncCadastreSplitMaps();
    });
  }
  syncUiChrome();
}