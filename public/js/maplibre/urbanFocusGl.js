/**
 * Urban focus (tô phủ QHC/QHPK/QHCT + mask) trên MapLibre — parity urbanFocus.js Leaflet.
 * Gọi từ urbanFocus khi không có L.map (app.js return sớm sau boot ML).
 */

import { setUrbanFocusDimmed } from './axisLayers.js';

const SRC = {
  mask: 'axis-urban-focus-mask',
  areas: 'axis-urban-focus-areas',
  line: 'axis-urban-focus-line'
};

const LYR = {
  mask: 'axis-urban-focus-mask-fill',
  areas: 'axis-urban-focus-areas-fill',
  areasLine: 'axis-urban-focus-areas-line',
  lineOuter: 'axis-urban-focus-line-outer',
  lineMid: 'axis-urban-focus-line-mid',
  lineInner: 'axis-urban-focus-line-inner'
};

/** Thứ tự dưới→trên: mask → areas → line (badge đô thị vẫn trên cùng). */
const LYR_STACK = [
  LYR.mask,
  LYR.areas,
  LYR.areasLine,
  LYR.lineOuter,
  LYR.lineMid,
  LYR.lineInner
];

const KIND_COLOR = {
  QHC: '#22d3ee',
  QHPK: '#fb923c',
  QHCT: '#c084fc'
};

const KIND_FILL = {
  QHC: 0.2,
  QHPK: 0.4,
  QHCT: 0.5
};

const WORLD_RING = [
  [-179.9, -89.9],
  [179.9, -89.9],
  [179.9, 89.9],
  [-179.9, 89.9],
  [-179.9, -89.9]
];

function mapGl() {
  return (typeof window !== 'undefined' && window.__maplibreProto?.map) || null;
}

function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

function polysOf(g) {
  if (g?.type === 'Polygon') return [g.coordinates];
  if (g?.type === 'MultiPolygon') return g.coordinates;
  return [];
}

function ensureLayers(map) {
  if (!map.getSource(SRC.mask)) {
    map.addSource(SRC.mask, { type: 'geojson', data: emptyFc(), tolerance: 0 });
  }
  if (!map.getSource(SRC.areas)) {
    map.addSource(SRC.areas, { type: 'geojson', data: emptyFc(), tolerance: 0 });
  }
  if (!map.getSource(SRC.line)) {
    map.addSource(SRC.line, { type: 'geojson', data: emptyFc(), tolerance: 0 });
  }

  // getLayer() trả object — addLayer/moveLayer cần id string (trước đây '[object Object]' → không tạo lớp).
  const before = map.getLayer('axis-urban-circle')
    ? 'axis-urban-circle'
    : (map.getLayer('axis-urban-label') ? 'axis-urban-label' : undefined);

  const add = (spec) => {
    if (map.getLayer(spec.id)) return;
    try {
      if (before) map.addLayer(spec, before);
      else map.addLayer(spec);
    } catch {
      try { map.addLayer(spec); } catch { /* */ }
    }
  };

  add({
    id: LYR.mask,
    type: 'fill',
    source: SRC.mask,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': '#020617',
      'fill-opacity': 0.5,
      'fill-outline-color': 'rgba(0,0,0,0)'
    }
  });
  add({
    id: LYR.areas,
    type: 'fill',
    source: SRC.areas,
    layout: { visibility: 'none' },
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], '#22d3ee'],
      'fill-opacity': ['coalesce', ['get', 'fillOp'], 0.3],
      'fill-outline-color': 'rgba(0,0,0,0)'
    }
  });
  add({
    id: LYR.areasLine,
    type: 'line',
    source: SRC.areas,
    layout: {
      visibility: 'none',
      'line-cap': 'round',
      'line-join': 'round'
    },
    paint: {
      'line-color': ['coalesce', ['get', 'color'], '#22d3ee'],
      'line-width': 1.6,
      'line-opacity': 0.95
    },
    filter: ['!=', ['get', 'lots'], true]
  });
  add({
    id: LYR.lineOuter,
    type: 'line',
    source: SRC.line,
    layout: {
      visibility: 'none',
      'line-cap': 'round',
      'line-join': 'round'
    },
    paint: {
      'line-color': '#0f172a',
      'line-width': 9,
      'line-opacity': 0.55
    }
  });
  add({
    id: LYR.lineMid,
    type: 'line',
    source: SRC.line,
    layout: {
      visibility: 'none',
      'line-cap': 'round',
      'line-join': 'round'
    },
    paint: {
      'line-color': '#38bdf8',
      'line-width': 6,
      'line-opacity': 0.55
    }
  });
  add({
    id: LYR.lineInner,
    type: 'line',
    source: SRC.line,
    layout: {
      visibility: 'none',
      'line-cap': 'round',
      'line-join': 'round'
    },
    paint: {
      'line-color': '#ffffff',
      'line-width': 2.5,
      'line-opacity': 1
    }
  });
}

function setVis(map, on) {
  const v = on ? 'visible' : 'none';
  for (const id of Object.values(LYR)) {
    if (map.getLayer(id)) {
      try { map.setLayoutProperty(id, 'visibility', v); } catch { /* */ }
    }
  }
}

/** Đưa lớp focus lên trên tô admin/urban, dưới badge (parity pane Leaflet). */
function raiseFocusLayers(map) {
  const before = map.getLayer('axis-urban-circle')
    ? 'axis-urban-circle'
    : (map.getLayer('axis-urban-label') ? 'axis-urban-label' : undefined);
  for (const id of LYR_STACK) {
    if (!map.getLayer(id)) continue;
    try {
      if (before) map.moveLayer(id, before);
      else map.moveLayer(id);
    } catch { /* */ }
  }
}

function outlineFcFromGeom(geometry) {
  const feats = [];
  for (const poly of polysOf(geometry)) {
    for (const ring of poly || []) {
      if (!ring || ring.length < 2) continue;
      feats.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: ring }
      });
    }
  }
  return { type: 'FeatureCollection', features: feats };
}

function maskFcFromGeom(geometry) {
  const holes = [];
  for (const poly of polysOf(geometry)) {
    const outer = poly?.[0];
    if (outer?.length >= 4) holes.push(outer);
  }
  if (!holes.length) return emptyFc();
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [WORLD_RING, ...holes]
      }
    }]
  };
}

/**
 * @param {{ geometry: object, items: Array<{ kind: string, name: string, geometry: object, lots?: boolean }> }} payload
 */
export function paintUrbanFocusGl(payload) {
  const map = mapGl();
  if (!map || !payload?.geometry) return { ok: false };
  ensureLayers(map);
  const geom = payload.geometry;
  map.getSource(SRC.mask)?.setData(maskFcFromGeom(geom));
  map.getSource(SRC.line)?.setData(outlineFcFromGeom(geom));

  const areaFeats = [];
  for (const it of payload.items || []) {
    if (!it?.geometry || !polysOf(it.geometry).length) continue;
    const color = KIND_COLOR[it.kind] || '#22d3ee';
    const fillOp = KIND_FILL[it.kind] ?? 0.3;
    areaFeats.push({
      type: 'Feature',
      properties: {
        kind: it.kind,
        name: it.name || '',
        color,
        fillOp,
        lots: !!it.lots
      },
      geometry: it.geometry
    });
  }
  // Đồ án lớn dưới, nhỏ trên — cùng thứ tự Leaflet (QHC → QHPK → QHCT, diện tích giảm).
  const order = { QHC: 0, QHPK: 1, QHCT: 2 };
  areaFeats.sort((a, b) => {
    const ka = order[a.properties.kind] ?? 9;
    const kb = order[b.properties.kind] ?? 9;
    if (ka !== kb) return ka - kb;
    return 0;
  });
  map.getSource(SRC.areas)?.setData({ type: 'FeatureCollection', features: areaFeats });
  setVis(map, true);
  raiseFocusLayers(map);
  // Leaflet: .urban-focused { .leaflet-urbanArea-pane, .leaflet-urbanTown-pane { opacity: 0 } }
  try { setUrbanFocusDimmed(true); } catch { /* */ }
  try {
    map.getContainer()?.classList.add('urban-focused');
  } catch { /* */ }
  return { ok: true, n: areaFeats.length };
}

export function clearUrbanFocusGl() {
  const map = mapGl();
  if (!map) return { ok: false };
  ensureLayers(map);
  map.getSource(SRC.mask)?.setData(emptyFc());
  map.getSource(SRC.areas)?.setData(emptyFc());
  map.getSource(SRC.line)?.setData(emptyFc());
  setVis(map, false);
  try { setUrbanFocusDimmed(false); } catch { /* */ }
  try {
    map.getContainer()?.classList.remove('urban-focused');
  } catch { /* */ }
  return { ok: true };
}

export function fitUrbanFocusGl(geometry, { padding = 40 } = {}) {
  const map = mapGl();
  if (!map || !geometry || typeof map.fitBounds !== 'function') return { ok: false };
  const coords = [];
  for (const poly of polysOf(geometry)) {
    for (const ring of poly || []) {
      for (const c of ring || []) {
        if (Number.isFinite(+c[0]) && Number.isFinite(+c[1])) coords.push(c);
      }
    }
  }
  if (!coords.length) return { ok: false };
  let w = Infinity;
  let s = Infinity;
  let e = -Infinity;
  let n = -Infinity;
  for (const [lng, lat] of coords) {
    if (lng < w) w = lng;
    if (lat < s) s = lat;
    if (lng > e) e = lng;
    if (lat > n) n = lat;
  }
  if (!(w < e && s < n)) return { ok: false };
  try {
    map.fitBounds([[w, s], [e, n]], {
      padding: typeof padding === 'number'
        ? { top: padding, bottom: padding, left: padding, right: padding }
        : padding,
      duration: 800,
      maxZoom: 14
    });
  } catch {
    return { ok: false };
  }
  return { ok: true };
}

export function isMapLibreUrbanFocus() {
  return typeof window !== 'undefined'
    && (window.__qhMapEngine === 'maplibre'
      || document.documentElement?.dataset?.engine === 'maplibre'
      || !!window.__maplibreProto?.map);
}
