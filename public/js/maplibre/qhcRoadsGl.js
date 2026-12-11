/**
 * Mạng GT QHC 1/25.000 + 1/10.000 trên MapLibre (parity Leaflet qhc2045Layer canvas).
 * Nguồn đầy đủ giaothong{10,25}.json qua loadTraffic — GeoJSON source, không clip theo viewport/tile.
 */

import {
  loadTraffic,
  trafficRank,
  isRail,
  ROAD_FOCUS_EVENT,
  ROAD_FOCUS_STATE,
  trafficKey,
  pickRouteShields
} from '../qhcRoads.js';
import { ANCHOR } from './style.js';

const SRC = { 10: 'qhc-roads-10', 25: 'qhc-roads-25' };
const FOCUS_SRC = { 10: 'qhc-roads-10-focus', 25: 'qhc-roads-25-focus' };
const SHIELD_SRC = { 10: 'qhc-roads-10-shield', 25: 'qhc-roads-25-shield' };

/** Hai pass (casing + stroke) × roads/rails — id cố định để bật/tắt. */
function layerIds(scale) {
  const s = String(scale);
  return {
    casing: `qhc-roads-${s}-casing`,
    stroke: `qhc-roads-${s}-stroke`,
    focusGlow: `qhc-roads-${s}-focus-glow`,
    focusStroke: `qhc-roads-${s}-focus-stroke`,
    shield: `qhc-roads-${s}-shield`
  };
}

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });
const $ = (id) => document.getElementById(id);

let mapRef = null;
let wired = false;
const cache = { 10: null, 25: null };
const focusKey = { 10: null, 25: null };
const gen = { 10: 0, 25: 0 };

/** GT25: lớp con data-gt25-canvas (không import qhc2045Layer — tránh Leaflet). */
function gt25Parts() {
  const box = document.getElementById('gt25Children');
  if (!box) {
    const head = !!$('chk_gt25')?.checked;
    return { roads: head, rails: head };
  }
  return {
    roads: !!box.querySelector('[data-gt25-canvas="roads"]:checked'),
    rails: !!box.querySelector('[data-gt25-canvas="rails"]:checked')
  };
}

function roadPartsOn(scale) {
  if (String(scale) === '25') return gt25Parts();
  return {
    roads: !!$('chk_gt10')?.checked,
    rails: !!$('chk_gt10')?.checked && $('chk_gt10rail')?.checked !== false
  };
}

function roadsWanted(scale) {
  const p = roadPartsOn(scale);
  return !!(p.roads || p.rails);
}

function filterFc(fc, scale) {
  const parts = roadPartsOn(scale);
  const feats = (fc?.features || [])
    .filter((f) => {
      if (String(scale) === '10' && f.properties?.t != null) {
        // Leaflet shownStages — mặc định hiện mọi giai đoạn khi không có bộ lọc UI riêng.
      }
      return isRail(f) ? parts.rails : parts.roads;
    })
    .slice()
    .sort((a, b) => trafficRank(a) - trafficRank(b));
  return {
    type: 'FeatureCollection',
    features: feats.map((f, i) => ({
      ...f,
      properties: {
        ...(f.properties || {}),
        _rank: trafficRank(f),
        _ord: i,
        _key: trafficKey(f),
        _rail: isRail(f) ? 1 : 0
      }
    }))
  };
}

/** Paint expression: pass 0 = casing, 1 = stroke — đọc từ trafficStyles mẫu theo class. */
function styleExprs(pass) {
  // Màu/độ dày theo c (class) + L (bộ/sắt) — khớp qhcRoads.trafficStyles.
  const colorByClass = [
    'match', ['coalesce', ['get', 'c'], ''],
    'ham', pass === 0 ? '#0f172a' : '#a78bfa',
    'kv', pass === 0 ? '#0f172a' : '#cbd5e1',
    'dothi', pass === 0 ? '#0f172a' : '#fde68a',
    'dt', pass === 0 ? '#0f172a' : '#facc15',
    'ql', pass === 0 ? '#0f172a' : '#f97316',
    'ct', pass === 0 ? '#0f172a' : '#dc2626',
    'qg', pass === 0 ? '#1e293b' : '#e2e8f0',
    'tdc', pass === 0 ? '#0f172a' : '#7c3aed',
    'dsdt', pass === 0 ? '#0f172a' : '#0891b2',
    'ngam', pass === 0 ? '#0f172a' : '#0891b2',
    pass === 0 ? '#0f172a' : '#cbd5e1'
  ];
  const widthByClass = [
    'match', ['coalesce', ['get', 'c'], ''],
    'ham', pass === 0 ? 5.4 : 3.2,
    'kv', pass === 0 ? 3.8 : 1.6,
    'dothi', pass === 0 ? 4.8 : 2.6,
    'dt', pass === 0 ? 5.4 : 3.2,
    'ql', pass === 0 ? 6.2 : 4,
    'ct', pass === 0 ? 7.2 : 5,
    'qg', pass === 0 ? 5.5 : 4,
    'tdc', pass === 0 ? 5.5 : 4,
    'dsdt', pass === 0 ? 5.5 : 4,
    'ngam', pass === 0 ? 5 : 3,
    pass === 0 ? 3.8 : 1.6
  ];
  return { color: colorByClass, width: widthByClass };
}

function ensureLayers(map, scale) {
  const sid = SRC[scale];
  const fid = FOCUS_SRC[scale];
  const shid = SHIELD_SRC[scale];
  const ids = layerIds(scale);
  if (!map.getSource(sid)) {
    map.addSource(sid, { type: 'geojson', data: emptyFc(), tolerance: 0.375 });
  }
  if (!map.getSource(fid)) {
    map.addSource(fid, { type: 'geojson', data: emptyFc(), tolerance: 0.375 });
  }
  if (!map.getSource(shid)) {
    map.addSource(shid, { type: 'geojson', data: emptyFc() });
  }
  const before = map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined;
  const casing = styleExprs(0);
  const stroke = styleExprs(1);
  const add = (def) => {
    if (map.getLayer(def.id)) return;
    try {
      map.addLayer(def, before);
    } catch {
      try { map.addLayer(def); } catch { /* */ }
    }
  };
  add({
    id: ids.casing,
    type: 'line',
    source: sid,
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
      'line-sort-key': ['coalesce', ['get', '_rank'], 0],
      visibility: 'none'
    },
    paint: {
      'line-color': casing.color,
      'line-width': casing.width,
      'line-opacity': 0.55
    }
  });
  add({
    id: ids.stroke,
    type: 'line',
    source: sid,
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
      'line-sort-key': ['+', ['coalesce', ['get', '_rank'], 0], 0.5],
      visibility: 'none'
    },
    paint: {
      'line-color': stroke.color,
      'line-width': stroke.width,
      'line-opacity': 1,
      // Dash giai đoạn: t=1 ngắn hạn, t=2 dài hạn; hầm / sắt ngầm riêng.
      'line-dasharray': [
        'case',
        ['==', ['get', 'c'], 'ngam'],
        ['literal', [1, 1]],
        ['==', ['get', 'c'], 'ham'],
        ['literal', [0.5, 1]],
        ['==', ['to-number', ['coalesce', ['get', 't'], 0]], 1],
        ['literal', [2.5, 1.5]],
        ['==', ['to-number', ['coalesce', ['get', 't'], 0]], 2],
        ['literal', [0.75, 1.25]],
        ['literal', [1, 0]]
      ]
    }
  });
  add({
    id: ids.focusGlow,
    type: 'line',
    source: fid,
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
      visibility: 'none'
    },
    paint: {
      'line-color': '#f8fafc',
      'line-width': 10,
      'line-opacity': 0.35,
      'line-blur': 1.2
    }
  });
  add({
    id: ids.focusStroke,
    type: 'line',
    source: fid,
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
      visibility: 'none'
    },
    paint: {
      'line-color': stroke.color,
      'line-width': ['+', stroke.width, 1.5],
      'line-opacity': 1
    }
  });
  add({
    id: ids.shield,
    type: 'symbol',
    source: shid,
    layout: {
      'text-field': ['get', 'label'],
      'text-size': 11,
      'text-font': ['Noto Sans Bold'],
      'text-allow-overlap': true,
      visibility: 'none'
    },
    paint: {
      'text-color': '#0f172a',
      'text-halo-color': '#f8fafc',
      'text-halo-width': 1.4
    }
  });
}

function setVisible(map, scale, on) {
  const ids = layerIds(scale);
  const vis = on ? 'visible' : 'none';
  for (const id of Object.values(ids)) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', vis); } catch { /* */ }
  }
}

function setHint(scale, text) {
  const el = $(`gt${scale}Hint`);
  if (el) el.textContent = text || '';
}

function paintShields(map, scale, feats) {
  const src = map.getSource(SHIELD_SRC[scale]);
  if (!src) return;
  const z = map.getZoom?.() || 14;
  const picks = pickRouteShields(feats || [], z, { focusKey: focusKey[scale] });
  src.setData({
    type: 'FeatureCollection',
    features: (picks || []).map(({ shield, lnglat }) => ({
      type: 'Feature',
      properties: { label: shield },
      geometry: { type: 'Point', coordinates: lnglat }
    }))
  });
}

async function setRoads(scale) {
  const map = mapRef;
  if (!map) return;
  const g = ++gen[scale];
  ensureLayers(map, scale);
  if (!roadsWanted(scale)) {
    const sid = map.getSource(SRC[scale]);
    if (sid) sid.setData(emptyFc());
    const fid = map.getSource(FOCUS_SRC[scale]);
    if (fid) fid.setData(emptyFc());
    setVisible(map, scale, false);
    setHint(scale, '');
    if (focusKey[scale]) {
      focusKey[scale] = null;
      document.dispatchEvent(new CustomEvent(ROAD_FOCUS_STATE, {
        detail: { scale: String(scale), key: null }
      }));
    }
    return;
  }
  if (!cache[scale]) {
    setHint(scale, 'đang tải…');
    try {
      cache[scale] = await loadTraffic(String(scale));
    } catch (err) {
      console.warn(`[qhcRoadsGl] gt${scale}`, err);
      setHint(scale, 'lỗi tải');
      return;
    }
    if (g !== gen[scale]) return;
  }
  const fc = filterFc(cache[scale], scale);
  map.getSource(SRC[scale])?.setData(fc);
  const focus = focusKey[scale];
  const focusFeats = focus
    ? {
      type: 'FeatureCollection',
      features: fc.features.filter((f) => f.properties?._key === focus)
    }
    : emptyFc();
  map.getSource(FOCUS_SRC[scale])?.setData(focusFeats);
  setVisible(map, scale, true);
  paintShields(map, scale, fc.features);
  setHint(scale, '');
}

export function refreshGt25Roads() {
  return setRoads(25);
}

export function refreshGt10Roads() {
  return setRoads(10);
}

export function refreshAllQhcRoads() {
  return Promise.all([setRoads(25), setRoads(10)]);
}

function onFocusEvent(e) {
  const scale = String(e?.detail?.scale || '');
  if (scale !== '10' && scale !== '25') return;
  const key = e.detail?.key || null;
  focusKey[scale] = key;
  setRoads(Number(scale));
}

function wireChecks() {
  if (wired) return;
  wired = true;
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!t) return;
    if (t.id === 'chk_gt25' || t.hasAttribute?.('data-gt25-head') || t.hasAttribute?.('data-gt25-canvas')) {
      refreshGt25Roads();
    }
    if (t.id === 'chk_gt10' || t.id === 'chk_gt10rail') {
      refreshGt10Roads();
    }
  });
  document.addEventListener(ROAD_FOCUS_EVENT, onFocusEvent);
}

/**
 * @param {import('maplibre-gl').Map} map
 */
export function initQhcRoadsGl(map) {
  if (!map) return null;
  mapRef = map;
  ensureLayers(map, 25);
  ensureLayers(map, 10);
  wireChecks();
  const onMove = () => {
    for (const scale of [10, 25]) {
      if (!roadsWanted(scale) || !cache[scale]) continue;
      const fc = filterFc(cache[scale], scale);
      paintShields(map, scale, fc.features);
    }
  };
  map.on('zoomend', onMove);
  // Đồng bộ trạng thái checkbox lúc boot (có thể đã tick từ URL / viewLink).
  queueMicrotask(() => { refreshAllQhcRoads(); });
  const api = {
    refresh: refreshAllQhcRoads,
    refreshGt25: refreshGt25Roads,
    refreshGt10: refreshGt10Roads,
    destroy() {
      map.off('zoomend', onMove);
      document.removeEventListener(ROAD_FOCUS_EVENT, onFocusEvent);
      mapRef = null;
      wired = false;
    }
  };
  window.__maplibreQhcRoads = api;
  return api;
}

/** Đếm feature đang render (test chống tái phát). */
export function countRenderedQhcRoads(map, scale) {
  const ids = layerIds(scale);
  const layers = [ids.stroke, ids.casing].filter((id) => map?.getLayer?.(id));
  if (!layers.length) return 0;
  try {
    return (map.queryRenderedFeatures({ layers }) || []).length;
  } catch {
    return 0;
  }
}
