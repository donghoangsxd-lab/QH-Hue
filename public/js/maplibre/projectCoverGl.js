/**
 * «Độ phủ hạ tầng» của Thẩm định chỉ tiêu đồ án trên MapLibre — parity projectCover.showProjectCover (Leaflet):
 * vùng trong/ngoài bán kính phục vụ, đất ở xanh/đỏ, viền trắng đứt ranh vùng phủ, thêm viền nổi các lô cơ sở
 * đang xét (nhóm hạ tầng được chọn). Dữ liệu là kết quả computeProjectCover trong bộ nhớ (GeoJSON), không đọc tile.
 */
import { isMapLibreEngine, mapGl, planMapGl, ensureGeoJsonSource, setSourceData, EMPTY_FC } from './cadDxfShared.js';
import { ANCHOR } from './style.js';

export const COVER_SRC = 'project-cover';
export const COVER_LAYERS = {
  zone: 'project-cover-zone',
  housing: 'project-cover-housing',
  housingLine: 'project-cover-housing-line',
  edge: 'project-cover-edge',
  facCase: 'project-cover-fac-case',
  facFill: 'project-cover-fac-fill',
  facLine: 'project-cover-fac-line'
};
const POLY = ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]];
const kindIs = (...k) => ['in', ['get', 'kind'], ['literal', k]];
const GREEN = '#00c853';
const RED = '#e53935';
const FAC = '#facc15';

let drawn = new Map(); // map → FeatureCollection đang vẽ (để dựng lại sau khi đổi style)
let hooked = new WeakSet();

const isPoly = (g) => g && (g.type === 'Polygon' || g.type === 'MultiPolygon');

/** Kết quả computeProjectCover → FeatureCollection (mọi geometry dạng GeoJSON thường). */
export function buildCoverFeatures(result) {
  const features = [];
  if (!result) return { type: 'FeatureCollection', features };
  const add = (geom, kind) => {
    if (!isPoly(geom)) return;
    features.push({ type: 'Feature', properties: { kind }, geometry: geom });
  };
  const onHousing = !!(result.housingCoveredGeom || result.housingGapGeom);
  const gap = onHousing ? result.housingGapGeom : result.gapGeom;
  const covered = onHousing ? result.housingCoveredGeom : result.coveredGeom;
  add(result.gapGeom, 'zoneOut');
  add(result.coveredGeom, 'zoneIn');
  add(gap, 'out');
  add(covered, 'in');
  add(result.coveredGeom, 'edge');
  (result.facilityGeoms || []).forEach((g) => add(g, 'facility'));
  return { type: 'FeatureCollection', features };
}

function ensureLayers(map) {
  ensureGeoJsonSource(map, COVER_SRC);
  const before = map.getLayer(ANCHOR.tools) ? ANCHOR.tools : undefined;
  const add = (spec) => { if (!map.getLayer(spec.id)) map.addLayer({ source: COVER_SRC, ...spec }, before); };
  const colorBy = (a, b) => ['case', kindIs(a), GREEN, RED];
  add({
    id: COVER_LAYERS.zone, type: 'fill',
    filter: ['all', POLY, kindIs('zoneIn', 'zoneOut')],
    paint: { 'fill-color': colorBy('zoneIn'), 'fill-opacity': 0.5 }
  });
  add({
    id: COVER_LAYERS.housing, type: 'fill',
    filter: ['all', POLY, kindIs('in', 'out')],
    paint: { 'fill-color': colorBy('in'), 'fill-opacity': 0.9 }
  });
  add({
    id: COVER_LAYERS.housingLine, type: 'line',
    filter: ['all', POLY, kindIs('in', 'out')],
    paint: { 'line-color': colorBy('in'), 'line-width': 1.25, 'line-opacity': 1 }
  });
  add({
    id: COVER_LAYERS.edge, type: 'line',
    filter: ['all', POLY, kindIs('edge')],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 3, 'line-dasharray': [3.3, 2] }
  });
  add({
    id: COVER_LAYERS.facFill, type: 'fill',
    filter: ['all', POLY, kindIs('facility')],
    paint: { 'fill-color': FAC, 'fill-opacity': 0.3 }
  });
  add({
    id: COVER_LAYERS.facCase, type: 'line',
    filter: ['all', POLY, kindIs('facility')],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': '#111827', 'line-width': 5.5, 'line-opacity': 0.9 }
  });
  add({
    id: COVER_LAYERS.facLine, type: 'line',
    filter: ['all', POLY, kindIs('facility')],
    layout: { 'line-join': 'round' },
    paint: { 'line-color': FAC, 'line-width': 3 }
  });
}

function paint(map, fc) {
  if (!map || typeof map.getSource !== 'function') return;
  ensureLayers(map);
  setSourceData(map, COVER_SRC, fc);
  if (!hooked.has(map) && typeof map.on === 'function') {
    hooked.add(map);
    // Đổi nền / nạp lại style làm mất nguồn + lớp → dựng lại từ dữ liệu đang giữ.
    map.on('styledata', () => {
      const cur = drawn.get(map);
      if (cur && !map.getSource(COVER_SRC)) {
        try { paint(map, cur); } catch { /* style chưa sẵn sàng */ }
      }
    });
  }
}

function targets() {
  const list = [];
  const m = mapGl();
  if (m) list.push(m);
  const pm = planMapGl();
  const planOn = typeof document !== 'undefined' && document.body?.classList.contains('plan-on');
  if (pm && pm !== m && (planOn || opts.pair())) list.push(pm);
  return list;
}

const opts = { pair: () => false };
/** projectCover truyền isLevelPair (tránh vòng import). */
export function setCoverPairProbe(fn) { opts.pair = typeof fn === 'function' ? fn : () => false; }

/** Vẽ độ phủ trên mọi bản đồ MapLibre đang thấy. Trả true nếu có bản đồ GL được vẽ. */
export function showCoverGl(result, maps = targets()) {
  clearCoverGl();
  if (!result) return false;
  const fc = buildCoverFeatures(result);
  let ok = false;
  maps.forEach((m) => {
    try { paint(m, fc); drawn.set(m, fc); ok = true; } catch { /* map chưa sẵn sàng */ }
  });
  return ok;
}

export function clearCoverGl() {
  drawn.forEach((_fc, m) => {
    try { setSourceData(m, COVER_SRC, EMPTY_FC); } catch { /* đã gỡ */ }
  });
  drawn = new Map();
}

export { isMapLibreEngine };
