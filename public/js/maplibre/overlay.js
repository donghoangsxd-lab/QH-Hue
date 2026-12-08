// Nguồn GeoJSON nhỏ cho dữ liệu vừa sửa (updateData) — đúng slot neo §6.
// Admin / ranh đồ án / ĐCCB patch: setData, không turf trên main thread.

import { ANCHOR } from './style.js';

export const OVERLAY_SOURCES = {
  admin: 'overlay-admin',
  ranh: 'overlay-ranh',
  adjust: 'overlay-adjust',
  tools: 'overlay-tools'
};

const EMPTY = { type: 'FeatureCollection', features: [] };

const LAYER_DEFS = [
  {
    sourceId: OVERLAY_SOURCES.admin,
    fillId: 'overlay-admin-fill',
    lineId: 'overlay-admin-line',
    before: ANCHOR.labels,
    fill: { 'fill-color': '#38bdf8', 'fill-opacity': 0.08 },
    line: { 'line-color': '#0ea5e9', 'line-width': 2, 'line-opacity': 0.9 }
  },
  {
    sourceId: OVERLAY_SOURCES.ranh,
    fillId: 'overlay-ranh-fill',
    lineId: 'overlay-ranh-line',
    before: ANCHOR.admin,
    fill: { 'fill-color': '#f59e0b', 'fill-opacity': 0.04 },
    line: { 'line-color': '#f59e0b', 'line-width': 2.2, 'line-opacity': 0.95 }
  },
  {
    sourceId: OVERLAY_SOURCES.adjust,
    fillId: 'overlay-adjust-fill',
    lineId: 'overlay-adjust-line',
    before: ANCHOR.admin,
    fill: { 'fill-color': '#a78bfa', 'fill-opacity': 0.18 },
    line: { 'line-color': '#7c3aed', 'line-width': 1.5, 'line-opacity': 0.9 }
  },
  {
    sourceId: OVERLAY_SOURCES.tools,
    fillId: 'overlay-tools-fill',
    lineId: 'overlay-tools-line',
    before: ANCHOR.tools,
    fill: { 'fill-color': '#22d3ee', 'fill-opacity': 0.2 },
    line: { 'line-color': '#0891b2', 'line-width': 2, 'line-opacity': 1 }
  }
];

export function installOverlaySources(map) {
  for (const def of LAYER_DEFS) {
    if (!map.getSource(def.sourceId)) {
      map.addSource(def.sourceId, { type: 'geojson', data: EMPTY });
    }
    if (!map.getLayer(def.fillId)) {
      map.addLayer({
        id: def.fillId,
        type: 'fill',
        source: def.sourceId,
        paint: def.fill,
        filter: ['==', ['geometry-type'], 'Polygon']
      }, def.before);
    }
    if (!map.getLayer(def.lineId)) {
      map.addLayer({
        id: def.lineId,
        type: 'line',
        source: def.sourceId,
        paint: def.line
      }, def.before);
    }
  }
}

/** Cập nhật GeoJSON nhỏ (tương đương Leaflet clear+add / updateData). */
export function setOverlayData(map, which, data) {
  const sid = OVERLAY_SOURCES[which] || which;
  const src = map?.getSource?.(sid);
  if (!src || typeof src.setData !== 'function') return false;
  src.setData(data && data.type ? data : EMPTY);
  return true;
}

export function clearOverlay(map, which) {
  return setOverlayData(map, which, EMPTY);
}
