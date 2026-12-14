/**
 * Lớp bản đồ Chấm điểm trên MapLibre — parity chamDiemMap.js (Leaflet).
 * Tô ranh phường/xã theo điểm số; pane z≈436, fillOpacity 0.72, nét 1.8px.
 */
import { state } from '../state.js';
import { wardDrawGeometry } from '../wardSeam.js';
import { ANCHOR } from './style.js';
import { isMapClickLocked } from './sketchSession.js';

const SRC = 'cham-diem';
const FILL_LYR = 'cham-diem-fill';
const LINE_LYR = 'cham-diem-line';

const EMPTY = { type: 'FeatureCollection', features: [] };

let mapRef = null;
let clickPickFn = null;

function mapGl() {
  return mapRef || window.__maplibreProto?.map || null;
}

function geometryOf(name) {
  return wardDrawGeometry(name)
    || (state.wardLabelsList || []).find((w) => w.name === name)?.geometry
    || null;
}

function ensureLayers(map) {
  if (!map) return false;
  mapRef = map;
  if (!map.getSource(SRC)) {
    map.addSource(SRC, { type: 'geojson', data: EMPTY });
  }
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  if (!map.getLayer(FILL_LYR)) {
    map.addLayer({
      id: FILL_LYR,
      type: 'fill',
      source: SRC,
      paint: {
        'fill-color': ['coalesce', ['get', 'fill'], '#94a3b8'],
        'fill-opacity': 0.72
      },
      filter: ['any', ['==', ['geometry-type'], 'Polygon'], ['==', ['geometry-type'], 'MultiPolygon']]
    }, before);
  }
  if (!map.getLayer(LINE_LYR)) {
    map.addLayer({
      id: LINE_LYR,
      type: 'line',
      source: SRC,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['coalesce', ['get', 'stroke'], '#64748b'],
        'line-width': 1.8,
        'line-dasharray': [
          'case',
          ['!=', ['coalesce', ['get', 'dash'], ''], ''],
          ['literal', [4, 3]],
          ['literal', [1]]
        ],
        'line-opacity': 1
      },
      filter: ['any', ['==', ['geometry-type'], 'Polygon'], ['==', ['geometry-type'], 'MultiPolygon']]
    }, before);
  }
  return true;
}

function buildGeoJSON(pieces) {
  const features = [];
  for (const piece of pieces) {
    for (const name of piece.names) {
      const geometry = geometryOf(name);
      if (!geometry) continue;
      features.push({
        type: 'Feature',
        geometry,
        properties: {
          id: piece.id,
          fill: piece.fill,
          stroke: piece.stroke,
          dash: piece.dash || ''
        }
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

export function clearChamDiemGl(map) {
  const gl = map || mapGl();
  if (!gl) return false;
  const src = gl.getSource?.(SRC);
  if (src) src.setData(EMPTY);
  clickPickFn = null;
  return true;
}

export function paintChamDiemGl(pieces, pick, map) {
  const gl = map || mapGl();
  if (!gl || !pieces?.length) return false;
  clickPickFn = pick || null;
  ensureLayers(gl);
  const fc = buildGeoJSON(pieces);
  gl.getSource(SRC)?.setData(fc);
  // Gắn click handler (idempotent — chỉ gắn một lần qua cờ trên map object).
  if (!gl.__chamDiemClickBound) {
    gl.__chamDiemClickBound = true;
    gl.on('click', FILL_LYR, (e) => {
      if (isMapClickLocked()) return;
      if (!clickPickFn) return;
      const id = e.features?.[0]?.properties?.id;
      if (!id) return;
      try {
        e.originalEvent?.stopPropagation?.();
        e.preventDefault?.();
      } catch { /* */ }
      clickPickFn(id);
    });
    gl.on('mouseenter', FILL_LYR, () => {
      try { gl.getCanvas().style.cursor = 'pointer'; } catch { /* */ }
    });
    gl.on('mouseleave', FILL_LYR, () => {
      try { gl.getCanvas().style.cursor = ''; } catch { /* */ }
    });
  }
  return true;
}

export { SRC as CHAM_DIEM_SRC, FILL_LYR as CHAM_DIEM_FILL, LINE_LYR as CHAM_DIEM_LINE };
