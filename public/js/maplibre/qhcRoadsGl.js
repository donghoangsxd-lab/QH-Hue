/**
 * Mạng GT QHC 1/25.000 + 1/10.000 trên MapLibre (parity Leaflet qhc2045Layer canvas).
 * Nguồn giaothong{10,25}.json qua loadTraffic — GeoJSON source (không cắt theo tile).
 */

import {
  loadTraffic,
  trafficRank,
  isRail,
  ROAD_FOCUS_EVENT,
  ROAD_FOCUS_STATE,
  trafficKey,
  routeShieldOf,
  trafficPopupHtml,
  ROAD_CLASSES
} from '../qhcRoads.js';
import { ANCHOR } from './style.js';
import { isSketchSessionActive } from './sketchSession.js';

const SRC = { 10: 'qhc-roads-10', 25: 'qhc-roads-25' };
const FOCUS_SRC = { 10: 'qhc-roads-10-focus', 25: 'qhc-roads-25-focus' };
const SHIELD_SRC = { 10: 'qhc-roads-10-shield', 25: 'qhc-roads-25-shield' };

function layerIds(scale) {
  const s = String(scale);
  return {
    roadCasing: `qhc-roads-${s}-road-casing`,
    roadStroke: `qhc-roads-${s}-road-stroke`,
    railCasing: `qhc-roads-${s}-rail-casing`,
    railStroke: `qhc-roads-${s}-rail-stroke`,
    hit: `qhc-roads-${s}-hit`,
    focusGlow: `qhc-roads-${s}-focus-glow`,
    focusStroke: `qhc-roads-${s}-focus-stroke`,
    name: `qhc-roads-${s}-name`,
    shield: `qhc-roads-${s}-shield`,
    // alias cũ (test soak / shot)
    casing: `qhc-roads-${s}-casing`,
    stroke: `qhc-roads-${s}-stroke`
  };
}

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });
const $ = (id) => document.getElementById(id);

let mapRef = null;
let wired = false;
let popup = null;
const cache = { 10: null, 25: null };
const focusKey = { 10: null, 25: null };
/** Khóa đoạn đang chọn (L:c:n) — highlight cả chuỗi cùng tên. */
const selectKey = { 10: null, 25: null };
const gen = { 10: 0, 25: 0 };

/** Chuỗi nhãn từ object shield / FOL / JSON thô. */
export function parseMapLabel(raw) {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'object') {
    const o = raw;
    if (o.text != null) return String(o.text);
    if (o.FOL != null) return String(o.FOL);
    if (o.fol != null) return String(o.fol);
    if (o.label != null) return parseMapLabel(o.label);
    return '';
  }
  const s = String(raw).trim();
  if (!s) return '';
  if (s.charAt(0) === '{' || s.charAt(0) === '[') {
    try {
      return parseMapLabel(JSON.parse(s));
    } catch {
      return s;
    }
  }
  return s;
}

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

function selOf(f) {
  const p = f.properties || {};
  return `${p.L || ''}:${p.c || ''}:${parseMapLabel(p.n) || p.n || ''}`;
}

function filterFc(fc, scale) {
  const parts = roadPartsOn(scale);
  const feats = (fc?.features || [])
    .filter((f) => (isRail(f) ? parts.rails : parts.roads))
    .slice()
    .sort((a, b) => trafficRank(a) - trafficRank(b));
  return {
    type: 'FeatureCollection',
    features: feats.map((f, i) => {
      const p = f.properties || {};
      const label = parseMapLabel(p.n);
      const labeled = { ...f, properties: { ...p, n: label || p.n || '' } };
      const shield = routeShieldOf(labeled);
      const rail = isRail(f);
      const cls = ROAD_CLASSES[p.c] || ROAD_CLASSES.kv;
      const railColor = ({
        qg: '#1e293b', tdc: '#7c3aed', dsdt: '#0891b2', ngam: '#0891b2'
      })[p.c] || '#1e293b';
      const showLabel = shield ? String(shield.text || '') : label;
      return {
        ...f,
        properties: {
          ...p,
          n: label || p.n || '',
          _rank: trafficRank(f),
          _ord: i,
          _key: trafficKey(f),
          _sel: selOf({ properties: { ...p, n: label || p.n } }),
          _rail: rail ? 1 : 0,
          _label: showLabel,
          _isShield: shield ? 1 : 0,
          _shieldCls: shield?.cls || '',
          _color: rail ? railColor : ({
            ham: '#8b5cf6', kv: '#94a3b8', dothi: '#fbbf24',
            dt: '#facc15', ql: '#f97316', ct: '#dc2626'
          })[p.c] || cls.color,
          _w: rail ? 4 : cls.weight,
          _fid: `${p.L || ''}|${p.c || ''}|${label}|${p.l || 0}|${p.t ?? ''}|${i}`
        }
      };
    })
  };
}

/**
 * Độ dày theo zoom từ `_w` (Leaflet trafficStyles: casing = weight+2.2, stroke = weight).
 * z9–z12 tăng mul để nổi trên fill QHC saturated; extra thêm minimum floor cho stroke.
 */
function zoomWidth(mul = 1, extra = 0) {
  return [
    'interpolate', ['linear'], ['zoom'],
    9,  ['+', ['*', ['coalesce', ['get', '_w'], 1.6], 0.70 * mul], extra * 0.6],
    11, ['+', ['*', ['coalesce', ['get', '_w'], 1.6], 1.05 * mul], extra * 0.8],
    13, ['+', ['*', ['coalesce', ['get', '_w'], 1.6], 1.35 * mul], extra * 1.0],
    15, ['+', ['*', ['coalesce', ['get', '_w'], 1.6], 1.80 * mul], extra * 1.2],
    17, ['+', ['*', ['coalesce', ['get', '_w'], 1.6], 2.30 * mul], extra * 1.4]
  ];
}

/** Đưa lớp GT lên ngay dưới labels — lô/vision thêm sau không che. */
function raiseRoadStack(map, scale) {
  const before = map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
  if (!before) return;
  const ids = layerIds(scale);
  const order = [
    ids.casing, ids.stroke, ids.railCasing, ids.railStroke,
    ids.hit, ids.focusGlow, ids.focusStroke, ids.name, ids.shield
  ];
  for (const id of order) {
    if (!map.getLayer(id)) continue;
    try { map.moveLayer(id, before); } catch { /* */ }
  }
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
  // Trên vision/fill QHC25 — neo labels (không chìm dưới tô cam).
  const before = map.getLayer(ANCHOR.labels)
    ? ANCHOR.labels
    : (map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined);
  const add = (def) => {
    if (map.getLayer(def.id)) return;
    try {
      map.addLayer(def, before);
    } catch (err) {
      try {
        map.addLayer(def);
      } catch (err2) {
        console.warn('[qhcRoadsGl] addLayer', def.id, err2?.message || err?.message || err2);
      }
    }
  };

  // Alias id cũ = road casing/stroke (soak/shot).
  add({
    id: ids.casing,
    type: 'line',
    source: sid,
    filter: ['!=', ['get', '_rail'], 1],
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
      'line-sort-key': ['coalesce', ['get', '_rank'], 0],
      visibility: 'none'
    },
    paint: {
      'line-color': '#0f172a',
      'line-width': zoomWidth(1, 2.2),
      'line-opacity': 0.9
    }
  });
  add({
    id: ids.stroke,
    type: 'line',
    source: sid,
    filter: ['!=', ['get', '_rail'], 1],
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
      'line-sort-key': ['+', ['coalesce', ['get', '_rank'], 0], 0.5],
      visibility: 'none'
    },
    paint: {
      'line-color': ['coalesce', ['get', '_color'], '#cbd5e1'],
      'line-width': zoomWidth(1, 0.75),
      'line-opacity': 1,
      // Chỉ nét đứt khi hầm / quy hoạch — không gán [1,0] (MapLibre dễ vẽ thành dải xám).
      'line-dasharray': [
        'case',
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
    id: ids.railCasing,
    type: 'line',
    source: sid,
    filter: ['==', ['get', '_rail'], 1],
    layout: {
      'line-cap': 'butt',
      'line-join': 'round',
      'line-sort-key': 20,
      visibility: 'none'
    },
    paint: {
      'line-color': ['coalesce', ['get', '_color'], '#1e293b'],
      'line-width': zoomWidth(1.15, 0),
      'line-opacity': 1,
      'line-dasharray': [
        'case',
        ['==', ['get', 'c'], 'ngam'],
        ['literal', [1, 1]],
        ['literal', [1, 0]]
      ]
    }
  });
  add({
    id: ids.railStroke,
    type: 'line',
    source: sid,
    filter: ['==', ['get', '_rail'], 1],
    layout: {
      'line-cap': 'butt',
      'line-join': 'round',
      'line-sort-key': 21,
      visibility: 'none'
    },
    paint: {
      'line-color': '#f8fafc',
      'line-width': zoomWidth(0.45, 0),
      'line-opacity': 0.95,
      'line-dasharray': ['literal', [1.2, 1.2]]
    }
  });

  add({
    id: ids.hit,
    type: 'line',
    source: sid,
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
      visibility: 'none'
    },
    paint: {
      'line-color': '#000',
      'line-width': 14,
      'line-opacity': 0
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
      'line-width': 12,
      'line-opacity': 0.4,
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
      'line-color': '#38bdf8',
      'line-width': [
        'interpolate', ['linear'], ['zoom'],
        10, 4, 13, 6, 16, 9
      ],
      'line-opacity': 0.95
    }
  });

  add({
    id: ids.name,
    type: 'symbol',
    source: sid,
    minzoom: 12,
    filter: [
      'all',
      ['!=', ['get', '_rail'], 1],
      ['!=', ['get', '_isShield'], 1],
      ['>', ['length', ['to-string', ['coalesce', ['get', '_label'], '']]], 0]
    ],
    layout: {
      'symbol-placement': 'line',
      'text-field': ['to-string', ['coalesce', ['get', '_label'], '']],
      'text-size': [
        'interpolate', ['linear'], ['zoom'],
        12, 10,
        16, 12
      ],
      'text-font': ['Roboto Regular'],
      'text-max-angle': 30,
      'text-padding': 2,
      'symbol-spacing': 280,
      'text-keep-upright': true,
      visibility: 'none'
    },
    paint: {
      'text-color': '#f8fafc',
      'text-halo-color': '#0f172a',
      'text-halo-width': 1.4
    }
  });

  // Tem QL/ĐT/CT trên chính source đường (line) — luôn hiện trong viewport mọi zoom.
  add({
    id: ids.shield,
    type: 'symbol',
    source: sid,
    minzoom: 9,
    filter: [
      'all',
      ['==', ['get', '_isShield'], 1],
      ['>', ['length', ['to-string', ['coalesce', ['get', '_label'], '']]], 0]
    ],
    layout: {
      'symbol-placement': 'line',
      'text-field': ['to-string', ['coalesce', ['get', '_label'], '']],
      'text-size': [
        'interpolate', ['linear'], ['zoom'],
        9, 10,
        14, 12,
        17, 13
      ],
      'text-font': ['Roboto Regular'],
      'text-max-angle': 25,
      // Khoảng cách nhỏ hơn → đảm bảo ít nhất 1 nhãn giữa mỗi đoạn tuyến QL/ĐT.
      'symbol-spacing': [
        'interpolate', ['linear'], ['zoom'],
        9, 200,
        12, 180,
        15, 160,
        17, 140
      ],
      'text-padding': 1,
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'text-keep-upright': true,
      visibility: 'none'
    },
    paint: {
      'text-color': [
        'match', ['coalesce', ['get', '_shieldCls'], ''],
        'ct', '#111111',
        'ql', '#ffffff',
        'dt', '#1e3a8a',
        '#0f172a'
      ],
      'text-halo-color': [
        'match', ['coalesce', ['get', '_shieldCls'], ''],
        'ct', '#facc15',
        'ql', '#1d4ed8',
        'dt', '#ffffff',
        '#f8fafc'
      ],
      'text-halo-width': 3.4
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

/** Giữ source shield trống (alias cũ); tem vẽ trên layer line của sid. */
function paintShields(map, scale) {
  const src = map.getSource(SHIELD_SRC[scale]);
  if (src) src.setData(emptyFc());
}

function focusFc(fc, scale) {
  const classKey = focusKey[scale];
  const roadKey = selectKey[scale];
  if (!classKey && !roadKey) return emptyFc();
  return {
    type: 'FeatureCollection',
    features: (fc.features || []).filter((f) => {
      const p = f.properties || {};
      if (roadKey && p._sel === roadKey) return true;
      if (classKey && p._key === classKey) return true;
      return false;
    })
  };
}

function clearPopup() {
  try { popup?.remove?.(); } catch { /* */ }
  popup = null;
}

function openRoadPopupGl(map, f, scale, lngLat) {
  const M = window.maplibregl;
  if (!M?.Popup || !map) return;
  clearPopup();
  const html = trafficPopupHtml(f, String(scale), '');
  popup = new M.Popup({
    closeOnClick: true,
    maxWidth: '320px',
    className: 'qhc-popup'
  })
    .setLngLat(lngLat)
    .setHTML(html)
    .addTo(map);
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
    selectKey[scale] = null;
    if (focusKey[scale]) {
      focusKey[scale] = null;
      document.dispatchEvent(new CustomEvent(ROAD_FOCUS_STATE, {
        detail: { scale: String(scale), key: null }
      }));
    }
    clearPopup();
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
  map.getSource(FOCUS_SRC[scale])?.setData(focusFc(fc, scale));
  setVisible(map, scale, true);
  raiseRoadStack(map, scale);
  // Đẩy icon đầu mối/cầu/thủy lên trên đường sau khi road stack đã nằm đúng chỗ.
  window.__maplibreGt25Gis?.raiseStack?.();
  paintShields(map, scale);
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
  // Bấm chú giải → bỏ chọn đoạn riêng.
  if (key) selectKey[scale] = null;
  setRoads(Number(scale));
}

function hitLayerIds(scale) {
  const ids = layerIds(scale);
  return [ids.hit, ids.stroke, ids.casing, ids.railStroke, ids.railCasing]
    .filter((id) => mapRef?.getLayer?.(id));
}

function onMapClick(e) {
  const map = mapRef;
  if (!map || !e?.lngLat) return;
  if (isSketchSessionActive()) return;
  for (const scale of [25, 10]) {
    if (!roadsWanted(scale)) continue;
    const layers = hitLayerIds(scale);
    if (!layers.length) continue;
    let feats = [];
    try {
      feats = map.queryRenderedFeatures(e.point, { layers }) || [];
    } catch { feats = []; }
    const f = feats.find((x) => x?.properties?._fid || x?.properties?._sel);
    if (!f) continue;
    const sel = f.properties._sel || selOf(f);
    selectKey[scale] = sel;
    focusKey[scale] = null;
    document.dispatchEvent(new CustomEvent(ROAD_FOCUS_STATE, {
      detail: { scale: String(scale), key: null }
    }));
    const fc = filterFc(cache[scale], scale);
    map.getSource(FOCUS_SRC[scale])?.setData(focusFc(fc, scale));
    // Ghép props gốc cho popup (trafficPopupHtml đọc L/c/n/t/l/s).
    const full = (fc.features || []).find((x) => x.properties?._fid === f.properties._fid)
      || { type: 'Feature', properties: f.properties, geometry: f.geometry };
    openRoadPopupGl(map, full, scale, e.lngLat);
    return;
  }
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
      if (!roadsWanted(scale)) continue;
      raiseRoadStack(map, scale);
    }
    window.__maplibreGt25Gis?.raiseStack?.();
  };
  map.on('zoomend', onMove);
  map.on('moveend', onMove);
  map.on('click', onMapClick);
  queueMicrotask(() => { refreshAllQhcRoads(); });
  const api = {
    refresh: refreshAllQhcRoads,
    refreshGt25: refreshGt25Roads,
    refreshGt10: refreshGt10Roads,
    destroy() {
      map.off('zoomend', onMove);
      map.off('moveend', onMove);
      map.off('click', onMapClick);
      document.removeEventListener(ROAD_FOCUS_EVENT, onFocusEvent);
      clearPopup();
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
  const layers = [ids.stroke, ids.casing, ids.railStroke].filter((id) => map?.getLayer?.(id));
  if (!layers.length) return 0;
  try {
    return (map.queryRenderedFeatures({ layers }) || []).length;
  } catch {
    return 0;
  }
}
