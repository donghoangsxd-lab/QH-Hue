/**
 * Ranh QHPK 1/2.000 trên MapLibre từ projectCatalog.boundary (OUTLINE_QHPK đỏ đứt).
 *
 * Nét ranh = LineString dựng từ polygon ĐẦY ĐỦ của catalog (GeoJSON), không stroke polygon
 * đã cắt theo ô PMTiles. Không còn fallback đọc mảnh tile ranh_do_an (mảnh bị cắt theo lưới ô
 * → lộ đường thẳng dọc mép ô, đổi chỗ theo zoom).
 * Hiện/ẩn do ranhLayer.js điều khiển (ô chú giải «Ranh quy hoạch» + tick đồ án ở panel trái).
 */

import { state } from '../state.js';
import { loadCatalog } from '../projectFiles.js';
import { planLevelOf } from '../generalPlan.js';
import { schemesForLevel } from './planCatalog.js';
import { ranhOutlineFeatures } from './tileEdgeLine.js';
import { applyRanhVisibility } from './ranhLayer.js';
import { ANCHOR } from './style.js';

const SRC = {
  fill: 'axis-qhpk-catalog-ranh',
  outline: 'axis-qhpk-catalog-ranh-outline'
};
// Không có lớp fill: chỉ viền đỏ đứt (như Leaflet OUTLINE_QHPK, fillOpacity bằng 0) để màu lô bên dưới đúng.
// Nguồn SRC.fill (polygon) vẫn giữ để đếm đồ án / diện tích (querySourceFeatures).
const LYR = {
  line: 'axis-qhpk-catalog-ranh-line'
};
/** Lớp fill cũ (≤ 20261215e) — gỡ nếu còn trong style. */
const LEGACY_FILL = 'axis-qhpk-catalog-ranh-fill';

/** Khớp QHC10_OUTLINE / planning.js OUTLINE_QHPK. */
const OUTLINE = {
  color: '#ef4444',
  weight: 4,
  opacity: 0.95,
  dash: [8 / 4, 4 / 4, 1 / 4, 4 / 4]
};

let lastN = 0;
let mapRef = null;
let paintInfoFn = null;

/** Polygon ranh đầy đủ theo slug — chỉ từ catalog (không đọc mảnh tile). */
export function buildQhpkRanhFeatures() {
  const bySlug = new Map();
  const byName = new Map();
  for (const p of state.projectCatalog || []) {
    if (!p?.boundary) continue;
    const name = p.tenQH || p.name || '';
    const levelHint = String(p.level || '').toUpperCase();
    const lvl = planLevelOf(name);
    if (lvl !== 'QHPK' && levelHint !== 'QHPK' && !/QHPK|phân khu/i.test(name)) continue;
    if (p.slug) bySlug.set(p.slug, p);
    if (name) byName.set(name, p);
  }
  const rows = schemesForLevel('qhpk');
  const feats = [];
  for (const row of rows) {
    if (!row?.slug) continue;
    const hit = bySlug.get(row.slug) || byName.get(row.name);
    const geom = hit?.boundary || null;
    if (!geom) continue;
    const name = row.name || hit?.tenQH || row.slug;
    feats.push({
      type: 'Feature',
      properties: {
        id: row.slug,
        slug: row.slug,
        name,
        ma_do_an: row.slug,
        cap: 'qhpk',
        source: 'catalog',
        approximate: false
      },
      geometry: geom
    });
  }
  return feats;
}

function setVisible() {
  applyRanhVisibility();
}

/**
 * Dựng nguồn + lớp ranh QHPK (ẩn mặc định; ranhLayer.js quyết định hiện).
 * @param {boolean} on
 * @param {{ map?: object, paintInfo?: function }} opts
 */
export async function ensureQhpkCatalogRanh(on, opts = {}) {
  if (opts.map) mapRef = opts.map;
  if (opts.paintInfo) paintInfoFn = opts.paintInfo;
  const map = mapRef || opts.map;
  const info = () => (paintInfoFn ? paintInfoFn() : window.__maplibrePaintInfo);
  const expected = schemesForLevel('qhpk').length;
  if (!map) return { n: 0, expected };
  if (!on) {
    setVisible();
    return { n: 0, expected };
  }
  if (!(state.projectCatalog || []).length) {
    try { await loadCatalog(); } catch { /* */ }
  }
  const feats = buildQhpkRanhFeatures();
  lastN = feats.length;
  const fc = { type: 'FeatureCollection', features: feats };
  const outlineFeats = [];
  for (const f of feats) {
    outlineFeats.push(...ranhOutlineFeatures(f, 14, 'full'));
  }
  const outlineFc = { type: 'FeatureCollection', features: outlineFeats };
  try {
    if (!map.getSource(SRC.fill)) map.addSource(SRC.fill, { type: 'geojson', data: fc });
    else map.getSource(SRC.fill).setData(fc);
    if (!map.getSource(SRC.outline)) map.addSource(SRC.outline, { type: 'geojson', data: outlineFc });
    else map.getSource(SRC.outline).setData(outlineFc);
  } catch (err) {
    return { n: 0, expected, err: String(err?.message || err) };
  }
  // Trên ranh 40 phường/xã, dưới nhãn (parity Leaflet projectOutlinePane > ward).
  const before = map.getLayer(ANCHOR.labels)
    ? ANCHOR.labels
    : (map.getLayer('axis-ward-label') ? 'axis-ward-label' : undefined);
  const add = (def) => {
    if (map.getLayer(def.id)) return true;
    try {
      map.addLayer(def, before);
      return !!map.getLayer(def.id);
    } catch {
      try {
        map.addLayer(def);
        return !!map.getLayer(def.id);
      } catch (err2) {
        console.warn('[qhpk-ranh]', def.id, err2);
        return false;
      }
    }
  };
  try { if (map.getLayer(LEGACY_FILL)) map.removeLayer(LEGACY_FILL); } catch { /* */ }
  const lineOk = add({
    id: LYR.line,
    type: 'line',
    source: SRC.outline,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': OUTLINE.color,
      'line-width': OUTLINE.weight,
      'line-opacity': OUTLINE.opacity,
      'line-dasharray': OUTLINE.dash
    }
  });
  if (map.getLayer(LYR.line)) {
    try {
      if (before) map.moveLayer(LYR.line, before);
      else map.moveLayer(LYR.line);
    } catch { /* */ }
  }
  setVisible();
  if (feats.length) {
    // PMTiles ranh_do_an chỉ còn fill opacity 0 (bắt click) — luôn ẩn khi catalog đã có ranh.
    try { info()?.setPlanVisible?.('ranh_do_an', false); } catch { /* */ }
  }
  return {
    n: feats.length,
    real: feats.length,
    bbox: 0,
    expected,
    layers: { lineOk }
  };
}

export function countQhpkRanhProjects() {
  const map = mapRef;
  const expected = schemesForLevel('qhpk').length;
  let n = lastN;
  if ((!n || !map?.getLayer?.(LYR.line)) && map?.querySourceFeatures && map.getSource?.(SRC.fill)) {
    try {
      const ids = new Set();
      for (const f of map.querySourceFeatures(SRC.fill) || []) {
        const id = f.properties?.id || f.properties?.slug || f.id;
        if (id != null) ids.add(String(id));
      }
      if (ids.size) n = ids.size;
    } catch { /* */ }
  }
  const hasLayer = !!map?.getLayer?.(LYR.line);
  return { n, expected, hasLayer, ok: hasLayer && n > 0 };
}

export function initQhpkRanhGl(map, paintInfo) {
  mapRef = map;
  paintInfoFn = typeof paintInfo === 'function' ? paintInfo : () => paintInfo;
  return { ensureQhpkCatalogRanh, countQhpkRanhProjects };
}

export { LYR as QHPK_RANH_LAYERS, SRC as QHPK_RANH_SOURCES };
