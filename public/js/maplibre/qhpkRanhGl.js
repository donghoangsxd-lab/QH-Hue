/**
 * Ranh QHPK 1/2.000 trên MapLibre từ projectCatalog.boundary (OUTLINE_QHPK đỏ đứt).
 * Tránh tileEdgeLine trên PMTiles ranh_do_an — cạnh thẳng bị lọc hết sau #328.
 */

import { state } from '../state.js';
import { loadCatalog } from '../projectFiles.js';
import { planLevelOf } from '../generalPlan.js';
import { schemesForLevel } from './planCatalog.js';
import { ranhOutlineFeatures } from './tileEdgeLine.js';
import { assembleLotGeometry, pickBestLotPieces, unionLotGeometry } from './lots/fullLot.js';
import { ANCHOR } from './style.js';

const SRC = {
  fill: 'axis-qhpk-catalog-ranh',
  outline: 'axis-qhpk-catalog-ranh-outline'
};
const LYR = {
  fill: 'axis-qhpk-catalog-ranh-fill',
  line: 'axis-qhpk-catalog-ranh-line'
};

/** Khớp QHC10_OUTLINE / planning.js OUTLINE_QHPK. */
const OUTLINE = {
  color: '#ef4444',
  weight: 4,
  opacity: 0.95,
  dash: [8 / 4, 4 / 4, 1 / 4, 4 / 4],
  fillOpacity: 0.08
};

let lastN = 0;
let mapRef = null;
let paintInfoFn = null;

function waitIdle(ms = 1500) {
  const map = mapRef;
  if (!map) return Promise.resolve();
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const t = setTimeout(finish, ms);
    try {
      map.once('idle', () => {
        clearTimeout(t);
        finish();
      });
    } catch {
      clearTimeout(t);
      finish();
    }
  });
}

function ranhDoAnQhpkGeomBySlug(map) {
  const bySlug = new Map();
  if (!map?.querySourceFeatures || !map.getSource?.('plan-ranh_do_an')) return new Map();
  try {
    const feats = map.querySourceFeatures('plan-ranh_do_an', {
      sourceLayer: 'ranh',
      filter: ['==', ['get', 'cap'], 'qhpk']
    }) || [];
    for (const f of feats) {
      const slug = f.properties?.ma_do_an || f.properties?.slug;
      if (!slug || !f.geometry) continue;
      if (f.properties?.loai_dat === 'RANH_BBOX' || f.properties?.approximate) continue;
      const g = f.geometry;
      const ring = g.type === 'Polygon' ? g.coordinates?.[0] : null;
      if (ring && ring.length <= 6) {
        const xs = new Set(ring.map((p) => Number(p[0]).toFixed(5)));
        const ys = new Set(ring.map((p) => Number(p[1]).toFixed(5)));
        if (xs.size <= 2 && ys.size <= 2) continue;
      }
      const key = String(slug);
      if (!bySlug.has(key)) bySlug.set(key, []);
      bySlug.get(key).push(f);
    }
  } catch { /* */ }
  const out = new Map();
  for (const [slug, pieces] of bySlug) {
    const best = pickBestLotPieces(pieces);
    const assembled = assembleLotGeometry(best);
    const geom = unionLotGeometry(assembled) || assembled;
    if (geom) out.set(slug, geom);
  }
  return out;
}

function buildQhpkRanhFeatures(map) {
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
  const fromRanh = ranhDoAnQhpkGeomBySlug(map);
  const rows = schemesForLevel('qhpk');
  const feats = [];
  for (const row of rows) {
    if (!row?.slug) continue;
    const hit = bySlug.get(row.slug) || byName.get(row.name);
    let geom = hit?.boundary || null;
    let source = 'catalog';
    if (!geom && fromRanh.has(row.slug)) {
      geom = fromRanh.get(row.slug);
      source = 'ranh_do_an';
    }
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
        source,
        approximate: false
      },
      geometry: geom
    });
  }
  return feats;
}

function setVisible(on) {
  const map = mapRef;
  if (!map) return;
  const vis = on ? 'visible' : 'none';
  for (const id of [LYR.fill, LYR.line]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis);
  }
}

/**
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
    setVisible(false);
    return { n: 0, expected };
  }
  if (!(state.projectCatalog || []).length) {
    try { await loadCatalog(); } catch { /* */ }
  }
  try { info()?.setPlanVisible?.('ranh_do_an', true); } catch { /* */ }
  try { info()?.styleRanhForCap?.(null); } catch { /* */ }
  await waitIdle(1200);
  const feats = buildQhpkRanhFeatures(map);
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
  const fillOk = add({
    id: LYR.fill,
    type: 'fill',
    source: SRC.fill,
    paint: {
      'fill-color': OUTLINE.color,
      'fill-opacity': OUTLINE.fillOpacity,
      'fill-antialias': false,
      'fill-outline-color': 'rgba(0,0,0,0)'
    }
  });
  const lineOk = add({
    id: LYR.line,
    type: 'line',
    source: SRC.outline,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': OUTLINE.color,
      'line-width': OUTLINE.weight,
      'line-opacity': OUTLINE.opacity,
      'line-dasharray': OUTLINE.dash
    }
  });
  setVisible(fillOk || lineOk);
  for (const id of [LYR.fill, LYR.line]) {
    if (!map.getLayer(id)) continue;
    try {
      if (before) map.moveLayer(id, before);
      else map.moveLayer(id);
    } catch { /* */ }
  }
  if (feats.length) {
    try { info()?.setPlanVisible?.('ranh_do_an', false); } catch { /* */ }
  }
  return {
    n: feats.length,
    real: feats.length,
    bbox: 0,
    expected,
    layers: { fillOk, lineOk }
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
  const hasLayer = !!(map?.getLayer?.(LYR.line) || map?.getLayer?.(LYR.fill));
  return { n, expected, hasLayer, ok: hasLayer && n > 0 };
}

export function initQhpkRanhGl(map, paintInfo) {
  mapRef = map;
  paintInfoFn = typeof paintInfo === 'function' ? paintInfo : () => paintInfo;
  return { ensureQhpkCatalogRanh, countQhpkRanhProjects };
}

export { LYR as QHPK_RANH_LAYERS, SRC as QHPK_RANH_SOURCES };
