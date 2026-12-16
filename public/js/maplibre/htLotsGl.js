/**
 * MapLibre: vẽ lô «Hiện trạng sử dụng đất» (GeoJSON) của đồ án đang mở / đang tick.
 * PMTiles QHC / QHPK / QHCT chỉ tô quy hoạch. Trước đây lô HT chỉ được Leaflet vẽ
 * (state.landParcels / projectInfraLots → redrawLands), nên trên MapLibre mọi lớp HT SDĐ trống.
 */
import { state } from '../state.js';
import {
  ensureHtLots, loadCatalog, lotShown, isLayerHidden, focusedProjectName
} from '../projectFiles.js';
import { resolveLotPaint } from './symbology.js';
import { lotFillAlpha, LOT_OPACITY_EVENT } from '../tt16Symbols.js';
import { ANCHOR } from './style.js';

export const HT_SRC = 'ht-sdd-src';
export const HT_FILL = 'ht-sdd-fill';
export const HT_LINE = 'ht-sdd-line';
const HT_KEY = 'hien-trang';

let bound = false;
let seq = 0;
let timer = 0;
let lastKey = '';

const isGl = () => typeof window !== 'undefined'
  && (window.__qhMapEngine === 'maplibre' || !!window.__maplibreProto?.map);

function targetNames() {
  const names = new Set();
  const f = focusedProjectName();
  if (f) names.add(f);
  (state.lotProjects || new Set()).forEach(n => { if (n) names.add(n); });
  return [...names].filter(n => lotShown(n) && !isLayerHidden(n, HT_KEY));
}

function ensureLayers(map) {
  if (!map.getSource(HT_SRC)) {
    map.addSource(HT_SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  }
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  if (!map.getLayer(HT_FILL)) {
    map.addLayer({
      id: HT_FILL,
      type: 'fill',
      source: HT_SRC,
      paint: { 'fill-color': ['coalesce', ['get', 'fill'], '#94a3b8'], 'fill-opacity': lotFillAlpha() }
    }, before);
  }
  if (!map.getLayer(HT_LINE)) {
    map.addLayer({
      id: HT_LINE,
      type: 'line',
      source: HT_SRC,
      paint: { 'line-color': ['coalesce', ['get', 'stroke'], '#475569'], 'line-width': 0.6, 'line-opacity': 0.9 }
    }, before);
  }
}

function setData(map, features) {
  ensureLayers(map);
  const src = map.getSource(HT_SRC);
  if (src && src.setData) src.setData({ type: 'FeatureCollection', features });
}

function toFeature(p, tenQH, slug) {
  const layer = p.layer || '';
  let paint = null;
  try {
    paint = resolveLotPaint({ l: layer, n: p.name || p.lotCode || layer, s: slug || '', ph: 'HT' });
  } catch { paint = null; }
  return {
    type: 'Feature',
    geometry: p.geometry,
    properties: {
      l: layer,
      n: p.name || p.lotCode || layer,
      ph: 'HT',
      file: tenQH,
      fill: (paint && paint.solidColor) || '#94a3b8',
      stroke: (paint && paint.strokeColor) || '#475569'
    }
  };
}

export async function refreshHtLotsGl(map = window.__maplibreProto?.map) {
  if (!map || !isGl()) return { names: [], features: 0 };
  const my = ++seq;
  try {
    if (!(state.projectCatalog || []).length) await loadCatalog();
  } catch { /* catalog lỗi: vẫn thử tên đang có */ }
  const names = targetNames();
  const key = names.join('\u0000');
  const slugOf = (n) => ((state.projectCatalog || []).find(p => p && p.tenQH === n) || {}).slug || '';
  const features = [];
  for (const n of names) {
    let lots = [];
    try { lots = await ensureHtLots(n); } catch { lots = []; }
    lots.forEach(p => { if (p && p.geometry) features.push(toFeature(p, n, slugOf(n))); });
  }
  if (my !== seq) return { names, features: features.length, stale: true };
  // Trong lúc tải người dùng có thể đã đổi lớp.
  const now = targetNames().join('\u0000');
  if (now !== key) { schedule(map); return { names, features: features.length, stale: true }; }
  lastKey = key;
  try { setData(map, features); } catch (err) { console.warn('[htLotsGl] vẽ HT lỗi:', err); }
  window.__htLotsGl = { names, features: features.length };
  return { names, features: features.length };
}

function schedule(map) {
  clearTimeout(timer);
  timer = setTimeout(() => { refreshHtLotsGl(map).catch(() => {}); }, 120);
}

export function initHtLotsGl(map) {
  if (!map || bound) return;
  bound = true;
  const later = () => schedule(map);
  document.addEventListener('qh:project-list-painted', later);
  document.addEventListener('qh:level', later);
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t && t.closest && t.closest('[data-layer], [data-project], [data-adj-layer]')) later();
  }, true);
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t && t.closest && (t.closest('[data-project-name], .project-row, .project-name, [data-focus]'))) later();
  }, true);
  window.addEventListener(LOT_OPACITY_EVENT, () => {
    try { if (map.getLayer(HT_FILL)) map.setPaintProperty(HT_FILL, 'fill-opacity', lotFillAlpha()); } catch { /* */ }
  });
  map.on('style.load', later);
  later();
  // focusedProject đổi không luôn phát sự kiện: soát nhẹ khi bản đồ đứng yên.
  map.on('moveend', () => {
    if (targetNames().join('\u0000') !== lastKey) later();
  });
}

