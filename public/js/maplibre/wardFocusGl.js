/**
 * Tô ranh phường/xã đang chọn trên MapLibre (parity Leaflet wardFocusLayer).
 * GeoJSON đầy đủ từ state.wardLabelsList — không viền mép tile.
 * Nằm trên lớp quy hoạch, dưới nhãn (slot-labels).
 */
import { state, WARD_FOCUS_STYLE } from '../state.js';
import { wardDrawGeometry } from '../wardSeam.js';
import { ANCHOR } from './style.js';

export const WARD_FOCUS_SRC = 'ward-focus';
export const WARD_FOCUS_FILL = 'ward-focus-fill';
export const WARD_FOCUS_LINE = 'ward-focus-line';

const CITY_NAME = 'Thành phố Huế';
const EMPTY = { type: 'FeatureCollection', features: [] };

let mapRef = null;
let clickWired = false;
let clearHandler = null;
let activeNames = [];

function mapGl() {
  return mapRef || window.__maplibreProto?.map || null;
}

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

function featureFor(name) {
  if (!name || name === CITY_NAME) return null;
  const ward = (state.wardLabelsList || []).find((w) => w.name === name);
  const geometry = wardDrawGeometry(name) || ward?.geometry || null;
  if (!geometry) return null;
  return { type: 'Feature', properties: { name }, geometry };
}

function ensureLayers(map) {
  if (!map) return false;
  mapRef = map;
  if (!map.getSource(WARD_FOCUS_SRC)) {
    map.addSource(WARD_FOCUS_SRC, { type: 'geojson', data: EMPTY });
  }
  const before = beforeLabels(map);
  const fillColor = WARD_FOCUS_STYLE.fill.fillColor || '#ff1f1f';
  const fillOpacity = WARD_FOCUS_STYLE.fill.fillOpacity ?? 0.1;
  const lineColor = WARD_FOCUS_STYLE.line.color || '#ff1f1f';
  const lineWidth = WARD_FOCUS_STYLE.line.weight ?? 3.5;
  if (!map.getLayer(WARD_FOCUS_FILL)) {
    map.addLayer({
      id: WARD_FOCUS_FILL,
      type: 'fill',
      source: WARD_FOCUS_SRC,
      paint: {
        'fill-color': fillColor,
        'fill-opacity': fillOpacity
      },
      filter: [
        'any',
        ['==', ['geometry-type'], 'Polygon'],
        ['==', ['geometry-type'], 'MultiPolygon']
      ]
    }, before);
  }
  if (!map.getLayer(WARD_FOCUS_LINE)) {
    map.addLayer({
      id: WARD_FOCUS_LINE,
      type: 'line',
      source: WARD_FOCUS_SRC,
      layout: {
        'line-cap': 'round',
        'line-join': 'round'
      },
      paint: {
        'line-color': lineColor,
        'line-width': lineWidth,
        'line-opacity': 1
      }
    }, before);
  }
  // Luôn neo ngay dưới nhãn (trên planning / admin / ranh QH).
  try {
    if (map.getLayer(WARD_FOCUS_FILL) && before) map.moveLayer(WARD_FOCUS_FILL, before);
    if (map.getLayer(WARD_FOCUS_LINE) && before) map.moveLayer(WARD_FOCUS_LINE, before);
  } catch { /* */ }
  return true;
}

function setData(map, names) {
  const list = [...new Set((names || []).map((s) => String(s || '').trim()).filter(Boolean))];
  activeNames = list.filter((n) => n && n !== CITY_NAME);
  const features = activeNames.map(featureFor).filter(Boolean);
  const src = map.getSource(WARD_FOCUS_SRC);
  if (src && typeof src.setData === 'function') {
    src.setData({ type: 'FeatureCollection', features });
  }
  return features.length > 0;
}

/** Tô một hoặc nhiều phường (cùng kiểu Leaflet WARD_FOCUS_STYLE). */
export function setWardFocusGl(names, { map } = {}) {
  const gl = map || mapGl();
  if (!gl || typeof gl.getSource !== 'function') return false;
  if (!ensureLayers(gl)) return false;
  const list = Array.isArray(names) ? names : (names ? [names] : []);
  return setData(gl, list);
}

export function clearWardFocusGl({ map } = {}) {
  const gl = map || mapGl();
  activeNames = [];
  if (!gl?.getSource?.(WARD_FOCUS_SRC)) return false;
  const src = gl.getSource(WARD_FOCUS_SRC);
  if (src && typeof src.setData === 'function') src.setData(EMPTY);
  return true;
}

export function wardFocusActiveNames() {
  return activeNames.slice();
}

/**
 * Xóa tô khi bấm bản đồ (ô tìm nhanh). Không đụng chọn ĐVHC trên trục A.
 * Gọi lại được để cập nhật onClear (quickSearch gắn cờ searchWardActive).
 */
export function wireWardFocusMapClear(onClear) {
  if (typeof onClear === 'function') clearHandler = onClear;
  const gl = mapGl();
  if (!gl || clickWired) return;
  clickWired = true;
  gl.on('click', () => {
    if (!activeNames.length) return;
    if (document.body.classList.contains('dvhc-browse')
      || document.body.classList.contains('dothi-browse')) return;
    clearWardFocusGl({ map: gl });
    try { clearHandler?.(); } catch { /* */ }
  });
}
