/**
 * Hover hệ thống — một mô típ «viền sáng mỏng» cho mọi đối tượng bấm được trên MapLibre.
 *
 * Polygon/Line: quầng trắng mềm ~4px + nét sáng ~1.6px (không tô đặc).
 * Point: vòng trắng mỏng + halo mềm, fill trong suốt.
 * Chỉ setData khi đổi identity; mousemove throttle bằng rAF; nhường draw/pan/sketch.
 */

import { isMapClickLocked } from './sketchSession.js';
import {
  DRAW_CURSOR_TOOLS,
  applyMapCursor,
  resolveMapCursor
} from './tools/mapCursors.js';

import { trafficWashOn } from '../trafficWash.js';

/** Tránh import planning/htkt/cadastre tĩnh (kéo Leaflet/planMap → gãy pure-Node). */
function qhcRoadPriorityHitIds() {
  return [
    'qhc-roads-25-hit', 'qhc-roads-25-stroke',
    'qhc-roads-10-hit', 'qhc-roads-10-stroke'
  ];
}

function collectHtktPickLayerIds(liveEntries) {
  const out = [];
  for (const entry of liveEntries || []) {
    const srcId = entry?.srcId || '';
    if (!srcId) continue;
    // Khớp htktGisLayerIds / htktGisPickLayerIds (hit + hình).
    out.push(
      `${srcId}-hit`, `${srcId}-line`, `${srcId}-line-dash`,
      `${srcId}-fill`, `${srcId}-circle`
    );
  }
  // API htkt có thể cung cấp pickLayerIds chính xác hơn.
  try {
    const api = window.__maplibreHtktGis;
    if (api?.live && api?.pickLayerIds) {
      const ids = [];
      for (const row of api.live() || []) {
        for (const id of api.pickLayerIds(row.srcId) || []) ids.push(id);
      }
      if (ids.length) return ids;
    }
  } catch { /* */ }
  return out;
}

function lotQueryLayers(map) {
  try {
    const fromLots = window.__maplibreLots?.api?.layerIds?.()
      || window.__maplibreLots?.layerIds?.();
    if (Array.isArray(fromLots) && fromLots.length) return liveIds(map, fromLots);
  } catch { /* */ }
  const fallback = [
    'axis-qh756-sdd-fill',
    'axis-qhc25-vision-fill', 'axis-qhc25-vision-water', 'axis-qhc25-vision-green',
    'project-import-lot-fill',
    'adjust-lot-fill', 'adjust-ranh-fill', 'adjust-ranh-line'
  ];
  // plan-*-solid / white / pat-* đang live trên style
  try {
    const layers = map.getStyle()?.layers || [];
    for (const ly of layers) {
      const id = String(ly.id || '');
      if (/^plan-.+-(solid|white)$/.test(id) || /-pat-/.test(id)) fallback.push(id);
    }
  } catch { /* */ }
  return liveIds(map, fallback);
}

/** Mô típ viền sáng mỏng — dùng chung GIS + phác thảo. */
export const HOVER_MOTIF = Object.freeze({
  HALO_COLOR: 'rgba(255,255,255,0.45)',
  HALO_WIDTH: 4,
  LINE_COLOR: '#e0f2fe',
  LINE_WIDTH: 1.6,
  POINT_STROKE: '#ffffff',
  POINT_STROKE_WIDTH: 1.8,
  POINT_HALO_COLOR: 'rgba(255,255,255,0.45)',
  POINT_HALO_RADIUS: 7,
  POINT_RADIUS: 5,
  POINT_FILL: 'rgba(255,255,255,0)'
});

export const HOVER_SRC = 'qh-unified-hover';
export const HOVER_LAYER = Object.freeze({
  polyHalo: 'qh-unified-hover-poly-halo',
  polyLine: 'qh-unified-hover-poly-line',
  lineHalo: 'qh-unified-hover-line-halo',
  line: 'qh-unified-hover-line',
  pointHalo: 'qh-unified-hover-point-halo',
  point: 'qh-unified-hover-point'
});

/** Nhóm lớp clickable — test + audit đăng ký. */
export const HOVER_GROUPS = Object.freeze({
  sketch: 'sketch',
  lots: 'lots-sdd-dccb',
  gtHtkt: 'gt-htkt',
  qhcRoads: 'qhc-roads',
  gt25: 'gt25-gis',
  cadastre: 'cadastre',
  adminUrban: 'admin-urban',
  boundariesProjects: 'boundaries-projects',
  invest: 'invest'
});

const HIT_PAD = 6;
const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let wired = false;
let mapRef = null;
let raf = 0;
let pending = null;
let lastKey = '';
let lastGroup = '';
let featureHover = false;
let mapDragging = false;
/** @type {null | ((feat: object|null) => void)} */
let lotsHoverFn = null;

export function isGisFeatureHover() {
  return featureHover;
}

export function getHoverLastKey() {
  return lastKey;
}

/** Lots gắn callback feature-state (tránh mép tile khi hover lô PMTiles). */
export function bindLotsHoverHandler(fn) {
  lotsHoverFn = typeof fn === 'function' ? fn : null;
}

function liveIds(map, ids) {
  return (ids || []).filter((id) => {
    try {
      return map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none';
    } catch {
      return false;
    }
  });
}

function ensureLayers(map) {
  if (!map?.addSource) return;
  if (!map.getSource(HOVER_SRC)) {
    map.addSource(HOVER_SRC, { type: 'geojson', data: emptyFc() });
  }
  const M = HOVER_MOTIF;
  const add = (spec) => {
    if (map.getLayer(spec.id)) return;
    try { map.addLayer(spec); } catch { /* style đang đổi */ }
  };
  add({
    id: HOVER_LAYER.polyHalo,
    type: 'line',
    source: HOVER_SRC,
    filter: ['any',
      ['==', ['geometry-type'], 'Polygon'],
      ['==', ['geometry-type'], 'MultiPolygon']],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': M.HALO_COLOR,
      'line-width': M.HALO_WIDTH,
      'line-opacity': 1,
      'line-blur': 0.6
    }
  });
  add({
    id: HOVER_LAYER.polyLine,
    type: 'line',
    source: HOVER_SRC,
    filter: ['any',
      ['==', ['geometry-type'], 'Polygon'],
      ['==', ['geometry-type'], 'MultiPolygon']],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': M.LINE_COLOR,
      'line-width': M.LINE_WIDTH,
      'line-opacity': 1
    }
  });
  add({
    id: HOVER_LAYER.lineHalo,
    type: 'line',
    source: HOVER_SRC,
    filter: ['any',
      ['==', ['geometry-type'], 'LineString'],
      ['==', ['geometry-type'], 'MultiLineString']],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': M.HALO_COLOR,
      'line-width': M.HALO_WIDTH,
      'line-opacity': 1,
      'line-blur': 0.6
    }
  });
  add({
    id: HOVER_LAYER.line,
    type: 'line',
    source: HOVER_SRC,
    filter: ['any',
      ['==', ['geometry-type'], 'LineString'],
      ['==', ['geometry-type'], 'MultiLineString']],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': M.LINE_COLOR,
      'line-width': M.LINE_WIDTH,
      'line-opacity': 1
    }
  });
  add({
    id: HOVER_LAYER.pointHalo,
    type: 'circle',
    source: HOVER_SRC,
    filter: ['any',
      ['==', ['geometry-type'], 'Point'],
      ['==', ['geometry-type'], 'MultiPoint']],
    paint: {
      'circle-radius': M.POINT_HALO_RADIUS,
      'circle-color': M.POINT_HALO_COLOR,
      'circle-opacity': 1,
      'circle-blur': 0.35,
      'circle-stroke-width': 0
    }
  });
  add({
    id: HOVER_LAYER.point,
    type: 'circle',
    source: HOVER_SRC,
    filter: ['any',
      ['==', ['geometry-type'], 'Point'],
      ['==', ['geometry-type'], 'MultiPoint']],
    paint: {
      'circle-radius': M.POINT_RADIUS,
      'circle-color': M.POINT_FILL,
      'circle-stroke-width': M.POINT_STROKE_WIDTH,
      'circle-stroke-color': M.POINT_STROKE,
      'circle-opacity': 1
    }
  });
  raiseHoverLayers(map);
}

function raiseHoverLayers(map) {
  for (const id of Object.values(HOVER_LAYER)) {
    if (!map.getLayer(id)) continue;
    try { map.moveLayer(id); } catch { /* */ }
  }
}

function featureKey(group, f) {
  if (!f) return '';
  const p = f.properties || {};
  const id = f.id ?? p.id ?? p.i ?? p._fid ?? p._key ?? p._sel ?? p.name ?? p.tenQH ?? '';
  const lid = f.layer?.id || '';
  const src = f.source || '';
  return `${group}|${src}|${lid}|${id}`;
}

function setGeoHover(map, feat, key, group) {
  if (!map) return;
  ensureLayers(map);
  if (key === lastKey) {
    setFeatureHoverFlag(true);
    return;
  }
  lastKey = key;
  lastGroup = group;
  // Lô PMTiles: chỉ feature-state (lots handler) — không setData geometry clip tile.
  if (group === HOVER_GROUPS.lots) {
    try { map.getSource(HOVER_SRC)?.setData(emptyFc()); } catch { /* */ }
    setFeatureHoverFlag(true);
    return;
  }
  if (!feat?.geometry) {
    try { map.getSource(HOVER_SRC)?.setData(emptyFc()); } catch { /* */ }
    setFeatureHoverFlag(false);
    return;
  }
  try {
    map.getSource(HOVER_SRC)?.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: feat.geometry }]
    });
  } catch { /* */ }
  raiseHoverLayers(map);
  setFeatureHoverFlag(true);
}

function setFeatureHoverFlag(on) {
  const next = !!on;
  if (featureHover === next) {
    if (next) syncPointerCursor();
    return;
  }
  featureHover = next;
  syncPointerCursor();
  try { window.__maplibreTools?.syncCursor?.(); } catch { /* */ }
}

function syncPointerCursor() {
  if (!mapRef) return;
  const container = mapRef.getContainer?.();
  if (!container) return;
  const tools = window.__maplibreTools;
  const tool = tools?.getTool?.() || null;
  // Draw / pan / sketch thắng pointer GIS.
  if (tool && DRAW_CURSOR_TOOLS.has(tool)) return;
  if (tools?.getHoveredId?.()) return;
  if (mapDragging || container.classList.contains('map-panning')) return;
  if (isMapClickLocked()) return;
  const mode = resolveMapCursor({
    tool,
    featureHover,
    hoveredId: tools?.getHoveredId?.() || null,
    selectedId: tools?.getSelectedId?.() || null,
    mapPanning: false
  });
  applyMapCursor(container, mapRef, mode);
}

/** Xóa highlight GIS (giữ sketch tự quản). */
export function clearUnifiedHover(map = mapRef) {
  if (lastKey || featureHover) {
    lastKey = '';
    lastGroup = '';
    try { map?.getSource?.(HOVER_SRC)?.setData(emptyFc()); } catch { /* */ }
    try { lotsHoverFn?.(null); } catch { /* */ }
    setFeatureHoverFlag(false);
  }
}

function sketchOwnsHover() {
  try {
    return !!window.__maplibreTools?.getHoveredId?.();
  } catch {
    return false;
  }
}

function toolsBlocking() {
  const tools = window.__maplibreTools;
  const tool = tools?.getTool?.();
  if (tool && DRAW_CURSOR_TOOLS.has(tool)) return true;
  if (typeof tools?.isHoverBlocked === 'function' && tools.isHoverBlocked()) return true;
  return false;
}

function queryBox(map, point, layers) {
  if (!layers.length) return [];
  const box = [
    [point.x - HIT_PAD, point.y - HIT_PAD],
    [point.x + HIT_PAD, point.y + HIT_PAD]
  ];
  try {
    return map.queryRenderedFeatures(box, { layers }) || [];
  } catch {
    return [];
  }
}

function pickTop(feats) {
  if (!feats?.length) return null;
  // Ưu tiên lớp pat / solid theo thứ tự query (MapLibre top-most trước).
  return feats[0];
}

/** Layer ids theo nhóm — dùng cho audit + hit-test. */
export function hoverLayersForGroup(group, map) {
  switch (group) {
    case HOVER_GROUPS.gtHtkt: {
      const live = window.__maplibreHtktGis?.live?.()
        || window.__maplibreProto?.htktGis?.live?.()
        || [];
      return liveIds(map, collectHtktPickLayerIds(live));
    }
    case HOVER_GROUPS.qhcRoads:
      return liveIds(map, qhcRoadPriorityHitIds());
    case HOVER_GROUPS.gt25:
      return liveIds(map, [
        'gt25-hub-circle', 'gt25-hub-symbol',
        'gt25-bridge-hit', 'gt25-water-hit'
      ]);
    case HOVER_GROUPS.lots:
      return lotQueryLayers(map);
    case HOVER_GROUPS.cadastre:
      return liveIds(map, ['base-cadastre-fill']);
    case HOVER_GROUPS.adminUrban:
      return liveIds(map, [
        'axis-urban-circle', 'axis-urban-outline-line', 'axis-urban-areas-fill',
        'overlay-admin-fill', 'axis-arch-circle'
      ]);
    case HOVER_GROUPS.boundariesProjects:
      return liveIds(map, [
        'axis-qhct-catalog-ranh-fill', 'axis-qhct-catalog-ranh-line',
        'axis-qhc10-catalog-ranh-fill', 'axis-qhc10-catalog-ranh-line',
        'plan-ranh_do_an-ranh-fill', 'axis-qhpk-catalog-ranh-line',
        'project-import-ranh-fill', 'project-import-ranh-line'
      ]);
    case HOVER_GROUPS.invest:
      return liveIds(map, ['infra-invest-fill', 'infra-invest-line']);
    case HOVER_GROUPS.sketch:
      return ['tools-fill', 'tools-line', 'tools-line-halo', 'tools-point'];
    default:
      return [];
  }
}

/**
 * Thứ tự ưu tiên hover ≈ click: GT/HTKT → lô (trừ khi wash) → thửa → ranh/đồ án → đầu tư → hành chính.
 */
function pickHoverHit(map, point) {
  // 1) Giao thông / HTKT / QHC roads / GT25
  for (const g of [HOVER_GROUPS.qhcRoads, HOVER_GROUPS.gtHtkt, HOVER_GROUPS.gt25]) {
    const layers = hoverLayersForGroup(g, map);
    const feats = queryBox(map, point, layers);
    if (feats[0]) return { group: g, feat: feats[0] };
  }

  // Nét ranh điều chỉnh: adjustGl highlight ranh, không hover lô / thửa / ranh đồ án bên dưới.
  try {
    if (map.getLayer('adj-items-ranh')) {
      const box = [[point.x - HIT_PAD, point.y - HIT_PAD], [point.x + HIT_PAD, point.y + HIT_PAD]];
      if ((map.queryRenderedFeatures(box, { layers: ['adj-items-ranh'] }) || []).length) return null;
    }
  } catch { /* */ }

  // 2) Lô SDĐ / ĐCCB — khóa khi pha trắng giao thông
  if (!trafficWashOn()) {
    let adjLot = null;
    try {
      if (map.getLayer('adj-items-fill')) {
        adjLot = (map.queryRenderedFeatures(point, { layers: ['adj-items-fill'] }) || [])
          .find((f) => f.properties?.kind === 'lot' && !f.properties?.preview) || null;
      }
    } catch { /* */ }
    if (adjLot) return { group: HOVER_GROUPS.lots, feat: adjLot };
    const layers = hoverLayersForGroup(HOVER_GROUPS.lots, map);
    const feats = queryBox(map, point, layers);
    const top = pickTop(feats);
    if (top) return { group: HOVER_GROUPS.lots, feat: top };
  }

  // 3) Thửa địa chính
  {
    const layers = hoverLayersForGroup(HOVER_GROUPS.cadastre, map);
    const feats = queryBox(map, point, layers);
    if (feats[0]) return { group: HOVER_GROUPS.cadastre, feat: feats[0] };
  }

  // 4) Ranh đồ án / project import
  {
    const layers = hoverLayersForGroup(HOVER_GROUPS.boundariesProjects, map);
    const feats = queryBox(map, point, layers);
    if (feats[0]) return { group: HOVER_GROUPS.boundariesProjects, feat: feats[0] };
  }

  // 5) Đầu tư
  {
    const layers = hoverLayersForGroup(HOVER_GROUPS.invest, map);
    const feats = queryBox(map, point, layers);
    if (feats[0]) return { group: HOVER_GROUPS.invest, feat: feats[0] };
  }

  // 6) Hành chính / đô thị / kiến trúc
  {
    const layers = hoverLayersForGroup(HOVER_GROUPS.adminUrban, map);
    const feats = queryBox(map, point, layers);
    if (feats[0]) return { group: HOVER_GROUPS.adminUrban, feat: feats[0] };
  }

  return null;
}

function onFrame(map) {
  raf = 0;
  const ev = pending;
  pending = null;
  if (!ev?.point) return;
  if (mapDragging || isMapClickLocked() || toolsBlocking()) {
    clearUnifiedHover(map);
    return;
  }
  if (sketchOwnsHover()) {
    // Sketch đã highlight — không double-highlight GIS.
    if (lastKey) clearUnifiedHover(map);
    else setFeatureHoverFlag(false);
    return;
  }

  const hit = pickHoverHit(map, ev.point);
  if (!hit) {
    clearUnifiedHover(map);
    return;
  }
  const key = featureKey(hit.group, hit.feat);
  if (hit.group === HOVER_GROUPS.lots) {
    try { lotsHoverFn?.(hit.feat); } catch { /* */ }
  } else {
    try { lotsHoverFn?.(null); } catch { /* */ }
  }
  setGeoHover(map, hit.feat, key, hit.group);
}

/**
 * Gắn hover hệ thống. Idempotent.
 * @param {import('maplibre-gl').Map} map
 */
export function wireUnifiedHoverGl(map) {
  if (!map || wired) return { ok: !!wired, bound: false };
  wired = true;
  mapRef = map;
  ensureLayers(map);

  const schedule = (e) => {
    pending = e;
    if (raf) return;
    raf = requestAnimationFrame(() => onFrame(map));
  };

  const onDragStart = () => {
    mapDragging = true;
    clearUnifiedHover(map);
  };
  const onDragEnd = () => { mapDragging = false; };
  const onMoveStart = () => {
    // Zoom/rotate cũng bỏ hover để tránh jank.
    if (map.isMoving?.() || map.isZooming?.() || map.isRotating?.()) {
      clearUnifiedHover(map);
    }
  };

  map.on('mousemove', schedule);
  map.on('mouseout', () => clearUnifiedHover(map));
  map.on('dragstart', onDragStart);
  map.on('dragend', onDragEnd);
  map.on('movestart', onMoveStart);
  map.getContainer()?.addEventListener('mouseleave', () => clearUnifiedHover(map));

  document.addEventListener('qh:axis-shown', () => clearUnifiedHover(map));
  document.addEventListener('qh:invest-pins', () => clearUnifiedHover(map));

  return {
    ok: true,
    bound: true,
    groups: { ...HOVER_GROUPS },
    motif: { ...HOVER_MOTIF }
  };
}

/** Paint helpers — sketch / Leaflet / layer khác đồng bộ cùng motif. */
export function hoverLineHaloPaint() {
  return {
    'line-color': HOVER_MOTIF.HALO_COLOR,
    'line-width': HOVER_MOTIF.HALO_WIDTH,
    'line-opacity': 1
  };
}

export function hoverLinePaint() {
  return {
    'line-color': HOVER_MOTIF.LINE_COLOR,
    'line-width': HOVER_MOTIF.LINE_WIDTH,
    'line-opacity': 1
  };
}

export function hoverPointPaint() {
  return {
    'circle-radius': HOVER_MOTIF.POINT_RADIUS,
    'circle-color': HOVER_MOTIF.POINT_FILL,
    'circle-stroke-width': HOVER_MOTIF.POINT_STROKE_WIDTH,
    'circle-stroke-color': HOVER_MOTIF.POINT_STROKE
  };
}
