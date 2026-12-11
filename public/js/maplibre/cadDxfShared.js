/**
 * Tiện ích chung CAD/DXF trên MapLibre (CB-138).
 * Highlight bằng feature-state / props — không clone geometry từ queryRenderedFeatures.
 */

import { ANCHOR } from './style.js';

export const EMPTY_FC = { type: 'FeatureCollection', features: [] };

export function isMapLibreEngine() {
  return typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre'
      || document.documentElement?.dataset?.engine === 'maplibre');
}

export function mapGl(preferred) {
  if (preferred && typeof preferred.getSource === 'function' && !preferred._leaflet_id) {
    return preferred;
  }
  return window.__maplibreProto?.map || null;
}

export function planMapGl() {
  return window.__maplibreProto?.planMap || null;
}

/** Padding chừa panel phải — khớp cadImportUi.viewPadding. */
export function rightPanelPad(base = 40) {
  const mapEl = document.getElementById('map');
  const m = mapEl?.getBoundingClientRect?.();
  const panel = document.getElementById('rightPanel');
  const r = panel?.offsetWidth ? panel.getBoundingClientRect() : null;
  if (!m || !r) return { top: base, bottom: base, left: base, right: base };
  const cover = r.left < m.right && r.bottom > m.top
    ? Math.min(m.right - r.left, m.width * 0.6)
    : 0;
  return {
    top: base,
    bottom: base,
    left: base,
    right: base + Math.max(0, cover)
  };
}

export function fitBoundsGl(map, bbox, opts = {}) {
  if (!map || !bbox) return;
  const [w, s, e, n] = bbox;
  if (![w, s, e, n].every(Number.isFinite) || w > e || s > n) return;
  const pad = opts.padding != null
    ? opts.padding
    : rightPanelPad(opts.pad != null ? opts.pad : 40);
  try {
    map.fitBounds([[w, s], [e, n]], {
      padding: pad,
      maxZoom: opts.maxZoom != null ? opts.maxZoom : 17,
      duration: opts.animate === false ? 0 : (opts.duration != null ? opts.duration : 450),
      essential: true
    });
  } catch { /* */ }
}

export function bboxFromCoords(coords, acc = [Infinity, Infinity, -Infinity, -Infinity]) {
  if (!coords) return acc;
  if (typeof coords[0] === 'number') {
    const [lng, lat] = coords;
    if (Number.isFinite(lng) && Number.isFinite(lat)) {
      acc[0] = Math.min(acc[0], lng);
      acc[1] = Math.min(acc[1], lat);
      acc[2] = Math.max(acc[2], lng);
      acc[3] = Math.max(acc[3], lat);
    }
    return acc;
  }
  for (const c of coords) bboxFromCoords(c, acc);
  return acc;
}

export function bboxFromGeometry(geom) {
  if (!geom) return null;
  const b = bboxFromCoords(geom.coordinates);
  if (!Number.isFinite(b[0]) || b[0] === Infinity) return null;
  return b;
}

export function bboxFromFeatures(features) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const f of features || []) {
    if (f?.geometry) bboxFromCoords(f.geometry.coordinates, b);
  }
  if (!Number.isFinite(b[0]) || b[0] === Infinity) return null;
  return b;
}

export function ensureGeoJsonSource(map, sourceId, beforeId = ANCHOR.tools) {
  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, { type: 'geojson', data: EMPTY_FC, promoteId: 'id' });
  }
  return beforeId;
}

export function ensureFillLineCircle(map, {
  sourceId,
  fillId,
  lineId,
  circleId,
  beforeId = ANCHOR.tools,
  fillPaint = {},
  linePaint = {},
  circlePaint = {},
  fillFilter,
  lineFilter,
  circleFilter
}) {
  ensureGeoJsonSource(map, sourceId, beforeId);
  if (fillId && !map.getLayer(fillId)) {
    map.addLayer({
      id: fillId,
      type: 'fill',
      source: sourceId,
      filter: fillFilter || ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]],
      paint: {
        'fill-color': ['coalesce', ['get', 'fill'], '#38bdf8'],
        'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.35],
        ...fillPaint
      }
    }, beforeId);
  }
  if (lineId && !map.getLayer(lineId)) {
    map.addLayer({
      id: lineId,
      type: 'line',
      source: sourceId,
      filter: lineFilter || [
        'any',
        ['==', ['geometry-type'], 'LineString'],
        ['==', ['geometry-type'], 'MultiLineString'],
        ['==', ['geometry-type'], 'Polygon'],
        ['==', ['geometry-type'], 'MultiPolygon']
      ],
      paint: {
        'line-color': ['coalesce', ['get', 'stroke'], '#fff'],
        'line-width': ['coalesce', ['get', 'strokeWidth'], 2],
        'line-opacity': ['coalesce', ['get', 'strokeOpacity'], 1],
        'line-dasharray': [
          'case',
          ['==', ['get', 'dash'], 'pending'], ['literal', [2, 1.5]],
          ['==', ['get', 'dash'], 'out'], ['literal', [1.5, 1.5]],
          ['==', ['get', 'dash'], 'reject'], ['literal', [0.8, 1.5]],
          ['==', ['get', 'dash'], 'cross'], ['literal', [2, 1.5]],
          ['==', ['get', 'dash'], 'merged'], ['literal', [1, 1.6]],
          ['==', ['get', 'dash'], 'ranh'], ['literal', [2.5, 1.5]],
          ['==', ['get', 'dash'], 'flash'], ['literal', [2, 1.5]],
          ['literal', [1, 0]]
        ],
        ...linePaint
      }
    }, beforeId);
  }
  if (circleId && !map.getLayer(circleId)) {
    map.addLayer({
      id: circleId,
      type: 'circle',
      source: sourceId,
      filter: circleFilter || ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': ['coalesce', ['get', 'radius'], 5],
        'circle-color': ['coalesce', ['get', 'fill'], '#fb923c'],
        'circle-opacity': ['coalesce', ['get', 'fillOpacity'], 0.95],
        'circle-stroke-width': ['coalesce', ['get', 'strokeWidth'], 1.5],
        'circle-stroke-color': ['coalesce', ['get', 'stroke'], '#fff'],
        ...circlePaint
      }
    }, beforeId);
  }
}

export function setSourceData(map, sourceId, data) {
  const src = map?.getSource?.(sourceId);
  if (!src || typeof src.setData !== 'function') return false;
  src.setData(data?.type ? data : EMPTY_FC);
  return true;
}

export function removeLayers(map, ids) {
  if (!map) return;
  for (const id of ids) {
    try { if (map.getLayer(id)) map.removeLayer(id); } catch { /* */ }
  }
}

export function removeSources(map, ids) {
  if (!map) return;
  for (const id of ids) {
    try { if (map.getSource(id)) map.removeSource(id); } catch { /* */ }
  }
}

/** Tip nổi gần con trỏ — tái dùng class tip Leaflet. */
export function showTip(html, point) {
  let el = document.getElementById('cadDxfTip');
  if (!el) {
    el = document.createElement('div');
    el.id = 'cadDxfTip';
    el.className = 'leaflet-tooltip leaflet-zoom-animated leaflet-tooltip-top cad-dxf-tip';
    el.style.cssText = 'position:absolute;z-index:5600;pointer-events:none;display:none;';
    (document.getElementById('mapArea') || document.body).appendChild(el);
  }
  el.innerHTML = html || '';
  el.style.display = html ? 'block' : 'none';
  if (html && point) {
    el.style.left = `${Math.round(point.x + 12)}px`;
    el.style.top = `${Math.round(point.y - 8)}px`;
  }
}

export function hideTip() {
  const el = document.getElementById('cadDxfTip');
  if (el) el.style.display = 'none';
}

export function pointAround(lat, lng, meters = 60) {
  const dLat = meters / 111320;
  const dLng = meters / (111320 * Math.cos((lat * Math.PI) / 180));
  return [lng - dLng, lat - dLat, lng + dLng, lat + dLat];
}
