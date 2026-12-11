/**
 * Lớp GIS GT25 (cầu / đầu mối / đường thủy) trên MapLibre — parity Leaflet showFile.
 * Nguồn catalog chuyen-nganh qua /data/… (Worker) hoặc /gcs/….
 */

import { withAssetVersion } from '../gbaVersion.js';
import { toFeatureCollection } from '../geoDoc.js';
import { gcsObjectPath } from '../htktModel.js';
import { gtTt16Kind, htktTt16Svg, htktDropSvg, htktSectorLook } from '../htktMarkers.js';
import { escapeHtml } from '../utils.js';
import { ANCHOR } from './style.js';
import { parseMapLabel } from './qhcRoadsGl.js';

const SRC = {
  bridge: 'gt25-gis-bridge',
  hub: 'gt25-gis-hub',
  water: 'gt25-gis-water'
};
const FOCUS = {
  bridge: 'gt25-gis-bridge-focus',
  hub: 'gt25-gis-hub-focus',
  water: 'gt25-gis-water-focus'
};

const WATER_COLOR = '#0f766e';
const BRIDGE_COLOR = '#f97316';
const BRIDGE_CASING = '#0f172a';

const emptyFc = () => ({ type: 'FeatureCollection', features: [] });

let mapRef = null;
let popup = null;
let tipPopup = null;
let iconsReady = false;
const cache = new Map();
const liveFc = {
  bridge: { type: 'FeatureCollection', features: [] },
  hub: { type: 'FeatureCollection', features: [] },
  water: { type: 'FeatureCollection', features: [] }
};
const wanted = { bridge: false, hub: false, water: false };
const selectId = { bridge: null, hub: null, water: null };
const layerMeta = { bridge: null, hub: null, water: null };

function assetHref(file) {
  const raw = String(file || '');
  const path = gcsObjectPath(raw);
  if (path) return `/gcs/${path}`;
  if (/^projects\//.test(raw)) return `/gcs/${raw}`;
  // Catalog chuyên ngành trên Worker: /data/chuyen-nganh/…
  if (/^data\//.test(raw)) return `/${raw}`;
  return raw;
}

const HUB_LABELS = {
  benxe: 'Bến xe',
  benxe_tai: 'Bến xe tải',
  parking: 'Bãi đỗ xe',
  tramxang: 'Trạm xăng',
  tuynen: 'Hầm / tuy nen',
  ga: 'Ga',
  ga_ngam: 'Ga ngầm',
  bencang_1: 'Cảng',
  bencang_2: 'Cảng hành khách',
  bencang_3: 'Cảng hàng hóa',
  bencang_4: 'Cảng chuyên dụng',
  bencang_pha: 'Bến thuyền / phà',
  bencang_cangcan: 'Cảng cạn',
  nutgiao: 'Nút giao',
  sanbay: 'Cảng hàng không',
  cuakhau: 'Cửa khẩu',
  khac: 'Công trình GT'
};

function titleOf(props, layer, hubKind = '') {
  return parseMapLabel(props.tencongtrinh)
    || parseMapLabel(props.tendoituong)
    || parseMapLabel(props.tenduong)
    || parseMapLabel(props.ten)
    || parseMapLabel(props.name)
    || parseMapLabel(props.nhanbando)
    || (hubKind && HUB_LABELS[hubKind])
    || (layer && layer.name)
    || 'Công trình';
}

function popupHtml(layer, props) {
  const title = titleOf(props, layer);
  let html = `<div class="qhc-pop"><div class="qhc-pop-head"><b>${escapeHtml(String(title))}</b></div>`;
  html += '<table class="qhc-pop-table">';
  const row = (k, v) => (v != null && v !== ''
    ? `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(String(v))}</td></tr>`
    : '');
  html += row('Loại', props.loaicongtrinh || props.loaicaugiaothong || props.loaiduong);
  html += row('Cấp', props.caphangcongtrinh || props.caphangduongbo || props.caphangduongthuy || props.caphangduongsat);
  html += row('Trình bày', props.trinhbaydulieu);
  html += row('Vị trí', props.vitri);
  html += row('Ghi chú', props.ghichu);
  html += '</table>';
  if (layer?.name) {
    html += `<div class="qhc-pop-src">${escapeHtml(layer.name)}</div>`;
  }
  html += '</div>';
  return html;
}

function hubKindOf(layer, props) {
  const tt = gtTt16Kind(layer || { sector: 'giao-thong', kind: 'quy-hoach' }, props);
  if (tt) return tt;
  const code = String(props.loaicongtrinh || '').trim();
  if (code === '17') return 'nutgiao';
  if (code === '8') return 'sanbay';
  if (code === '19') return 'cuakhau';
  return 'khac';
}

function hubIconId(kind) {
  return `gt25-hub-${kind}`;
}

async function rasterSvg(svg, size = 32) {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('svg icon'));
      el.src = url;
    });
    const pr = 2;
    const canvas = document.createElement('canvas');
    canvas.width = size * pr;
    canvas.height = size * pr;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio: pr };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function junctionSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="10" fill="#fff" stroke="#334155" stroke-width="2"/>
    <path d="M16 6v20M6 16h20" stroke="#334155" stroke-width="2.2" stroke-linecap="round"/>
  </svg>`;
}

function airportSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="13" fill="#fff" stroke="#0369a1" stroke-width="1.8"/>
    <path d="M8 18l8-10 8 10h-5v6h-6v-6z" fill="#0369a1"/>
  </svg>`;
}

function borderSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" aria-hidden="true">
    <rect x="4" y="4" width="24" height="24" rx="2" fill="#fff" stroke="#b45309" stroke-width="1.8"/>
    <path d="M8 16h16M16 8v16" stroke="#b45309" stroke-width="2"/>
  </svg>`;
}

async function ensureHubIcons(map) {
  if (iconsReady || !map) return;
  const kinds = [
    'benxe', 'benxe_tai', 'parking', 'tramxang', 'tuynen',
    'ga', 'ga_ngam', 'bencang_1', 'bencang_2', 'bencang_3',
    'bencang_4', 'bencang_pha', 'bencang_cangcan',
    'nutgiao', 'sanbay', 'cuakhau', 'khac'
  ];
  const layer = { sector: 'giao-thong', kind: 'quy-hoach' };
  for (const kind of kinds) {
    const id = hubIconId(kind);
    if (map.hasImage?.(id)) continue;
    let svg = '';
    if (kind === 'nutgiao') svg = junctionSvg();
    else if (kind === 'sanbay') svg = airportSvg();
    else if (kind === 'cuakhau') svg = borderSvg();
    else if (kind === 'khac') {
      svg = htktDropSvg(htktSectorLook('giao-thong'), 'htkt-drop');
    } else {
      svg = htktTt16Svg(kind, { dashed: true, className: 'htkt-tt16' });
    }
    if (!svg) continue;
    try {
      const packed = await rasterSvg(svg, kind === 'khac' ? 28 : 32);
      if (map.hasImage?.(id)) map.removeImage(id);
      map.addImage(id, packed.data, { pixelRatio: packed.pixelRatio });
    } catch (err) {
      console.warn('[gt25GisGl] icon', kind, err);
    }
  }
  iconsReady = true;
}

const HUB_COLORS = {
  nutgiao: '#334155',
  bencang_pha: '#2563eb',
  bencang_1: '#2563eb',
  bencang_2: '#2563eb',
  bencang_3: '#2563eb',
  bencang_4: '#2563eb',
  bencang_cangcan: '#2563eb',
  ga: '#4f46e5',
  ga_ngam: '#4f46e5',
  benxe: '#0f172a',
  benxe_tai: '#0f172a',
  parking: '#15803d',
  tramxang: '#b45309',
  sanbay: '#0369a1',
  cuakhau: '#b45309',
  khac: '#0284c7'
};

function enrich(fc, kind, layer) {
  const feats = (fc?.features || []).map((f, i) => {
    const props = f.properties || {};
    const hubKind = kind === 'hub' ? hubKindOf(layer, props) : '';
    const label = titleOf(props, layer, hubKind);
    return {
      ...f,
      properties: {
        ...props,
        _kind: kind,
        _hub: hubKind,
        _hubColor: HUB_COLORS[hubKind] || HUB_COLORS.khac,
        _label: label,
        _fid: `${kind}:${props.madoituong || props.malienket || props.objectid || i}`
      }
    };
  });
  return { type: 'FeatureCollection', features: feats };
}

function ensureSources(map) {
  for (const key of Object.keys(SRC)) {
    if (!map.getSource(SRC[key])) {
      map.addSource(SRC[key], { type: 'geojson', data: emptyFc() });
    }
    if (!map.getSource(FOCUS[key])) {
      map.addSource(FOCUS[key], { type: 'geojson', data: emptyFc() });
    }
  }
}

function ensureLayers(map) {
  ensureSources(map);
  const before = map.getLayer(ANCHOR.labels)
    ? ANCHOR.labels
    : (map.getLayer(ANCHOR.admin) ? ANCHOR.admin : undefined);
  const add = (def) => {
    if (map.getLayer(def.id)) return;
    try { map.addLayer(def, before); }
    catch (err) {
      try { map.addLayer(def); }
      catch (err2) {
        console.warn('[gt25GisGl] addLayer', def.id, err2?.message || err?.message || err2);
      }
    }
  };

  add({
    id: 'gt25-water-casing',
    type: 'line',
    source: SRC.water,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': '#042f2e',
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 14, 5, 17, 8],
      'line-opacity': 0.45
    }
  });
  add({
    id: 'gt25-water-stroke',
    type: 'line',
    source: SRC.water,
    layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': WATER_COLOR,
      'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 14, 3.2, 17, 5.5],
      'line-opacity': 0.95,
      'line-dasharray': ['literal', [2, 1.2]]
    }
  });
  add({
    id: 'gt25-water-hit',
    type: 'line',
    source: SRC.water,
    layout: { visibility: 'none' },
    paint: { 'line-color': '#000', 'line-width': 14, 'line-opacity': 0 }
  });
  add({
    id: 'gt25-water-focus',
    type: 'line',
    source: FOCUS.water,
    layout: { visibility: 'none' },
    paint: {
      'line-color': '#38bdf8',
      'line-width': 8,
      'line-opacity': 0.9
    }
  });

  add({
    id: 'gt25-bridge-casing',
    type: 'line',
    source: SRC.bridge,
    layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': BRIDGE_CASING,
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 4, 15, 8, 17, 11],
      'line-opacity': 0.85
    }
  });
  add({
    id: 'gt25-bridge-stroke',
    type: 'line',
    source: SRC.bridge,
    layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: 'none' },
    paint: {
      'line-color': BRIDGE_COLOR,
      'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 15, 4.5, 17, 7],
      'line-opacity': 1,
      'line-dasharray': ['literal', [1.5, 0.6]]
    }
  });
  add({
    id: 'gt25-bridge-hit',
    type: 'line',
    source: SRC.bridge,
    layout: { visibility: 'none' },
    paint: { 'line-color': '#000', 'line-width': 14, 'line-opacity': 0 }
  });
  add({
    id: 'gt25-bridge-focus',
    type: 'line',
    source: FOCUS.bridge,
    layout: { visibility: 'none' },
    paint: {
      'line-color': '#38bdf8',
      'line-width': 9,
      'line-opacity': 0.9
    }
  });

  // Circle tạm (luôn add được); symbol TT16 gắn sau khi sprite sẵn.
  add({
    id: 'gt25-hub-circle',
    type: 'circle',
    source: SRC.hub,
    minzoom: 11,
    filter: [
      'any',
      ['!=', ['get', '_hub'], 'nutgiao'],
      ['>=', ['zoom'], 13]
    ],
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': 5,
      'circle-color': ['coalesce', ['get', '_hubColor'], '#0284c7'],
      'circle-stroke-width': 1.5,
      'circle-stroke-color': '#f8fafc',
      'circle-opacity': 0.95
    }
  });
  add({
    id: 'gt25-hub-focus',
    type: 'circle',
    source: FOCUS.hub,
    layout: { visibility: 'none' },
    paint: {
      'circle-radius': 16,
      'circle-color': '#38bdf8',
      'circle-opacity': 0.35,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#e0f2fe'
    }
  });
}

function ensureHubSymbolLayer(map) {
  if (!map || map.getLayer('gt25-hub-symbol')) return;
  const before = map.getLayer('gt25-hub-circle')
    ? 'gt25-hub-circle'
    : (map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined);
  try {
    map.addLayer({
      id: 'gt25-hub-symbol',
      type: 'symbol',
      source: SRC.hub,
      minzoom: 11,
      layout: {
        'icon-image': ['concat', 'gt25-hub-', ['coalesce', ['get', '_hub'], 'khac']],
        'icon-size': [
          'interpolate', ['linear'], ['zoom'],
          11, 0.55,
          13, 0.75,
          15, 0.95
        ],
        'icon-allow-overlap': false,
        'icon-ignore-placement': false,
        'symbol-sort-key': [
          'match', ['coalesce', ['get', '_hub'], ''],
          'nutgiao', 0,
          'khac', 1,
          5
        ],
        'text-field': [
          'step', ['zoom'],
          '',
          14, ['coalesce', ['get', '_label'], '']
        ],
        'text-size': 11,
        'text-offset': [0, 1.4],
        'text-anchor': 'top',
        'text-optional': true,
        'text-font': ['Noto Sans Regular', 'Open Sans Regular'],
        visibility: 'none'
      },
      paint: {
        'text-color': '#f8fafc',
        'text-halo-color': '#0f172a',
        'text-halo-width': 1.2,
        'icon-opacity': [
          'case',
          ['==', ['get', '_hub'], 'nutgiao'],
          ['step', ['zoom'], 0, 13, 0.9],
          1
        ]
      }
    }, before);
    // Ẩn circle khi đã có sprite.
    if (map.getLayer('gt25-hub-circle')) {
      map.setLayoutProperty('gt25-hub-circle', 'visibility', 'none');
    }
  } catch (err) {
    console.warn('[gt25GisGl] hub symbol', err?.message || err);
  }
}

function setKindVisible(map, kind, on) {
  const vis = on ? 'visible' : 'none';
  const ids = kind === 'water'
    ? ['gt25-water-casing', 'gt25-water-stroke', 'gt25-water-hit', 'gt25-water-focus']
    : kind === 'bridge'
      ? ['gt25-bridge-casing', 'gt25-bridge-stroke', 'gt25-bridge-hit', 'gt25-bridge-focus']
      : ['gt25-hub-symbol', 'gt25-hub-circle', 'gt25-hub-focus'];
  for (const id of ids) {
    if (!map.getLayer(id)) continue;
    // Ưu tiên symbol nếu có; circle chỉ khi chưa có sprite.
    if (id === 'gt25-hub-circle' && on && map.getLayer('gt25-hub-symbol')) {
      try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
      continue;
    }
    if (id === 'gt25-hub-symbol' && on && !map.getLayer('gt25-hub-symbol')) continue;
    try { map.setLayoutProperty(id, 'visibility', vis); } catch { /* */ }
  }
}

async function loadLayer(layer) {
  const file = layer?.file;
  if (!file) return emptyFc();
  if (cache.has(file)) return cache.get(file);
  const href = withAssetVersion(assetHref(file));
  const task = fetch(href)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    })
    .then((data) => toFeatureCollection(data))
    .catch((err) => {
      cache.delete(file);
      throw err;
    });
  cache.set(file, task);
  return task;
}

function clearPopup() {
  try { popup?.remove?.(); } catch { /* */ }
  popup = null;
}

function clearTip() {
  try { tipPopup?.remove?.(); } catch { /* */ }
  tipPopup = null;
}

function setFocus(kind, fid, fc) {
  selectId[kind] = fid;
  const map = mapRef;
  if (!map) return;
  const src = map.getSource(FOCUS[kind]);
  if (!src) return;
  if (!fid) {
    src.setData(emptyFc());
    return;
  }
  src.setData({
    type: 'FeatureCollection',
    features: (fc?.features || []).filter((f) => f.properties?._fid === fid)
  });
}

export async function setGt25GisLayer(layer, on) {
  const map = mapRef;
  if (!map || !layer) return { ok: false };
  const kind = gt25GisKind(layer);
  if (!kind) return { ok: false, reason: 'not-gt25-gis' };
  ensureLayers(map);
  wanted[kind] = !!on;
  layerMeta[kind] = on ? layer : null;
  if (!on) {
    liveFc[kind] = emptyFc();
    map.getSource(SRC[kind])?.setData(liveFc[kind]);
    setFocus(kind, null, null);
    setKindVisible(map, kind, false);
    return { ok: true, kind, on: false };
  }
  if (kind === 'hub') {
    await ensureHubIcons(map);
    ensureHubSymbolLayer(map);
  }
  try {
    const raw = await loadLayer(layer);
    const fc = enrich(raw, kind, layer);
    liveFc[kind] = fc;
    map.getSource(SRC[kind])?.setData(fc);
    setKindVisible(map, kind, true);
    if (selectId[kind]) setFocus(kind, selectId[kind], fc);
    return { ok: true, kind, on: true, n: fc.features.length };
  } catch (err) {
    console.warn('[gt25GisGl]', kind, err);
    setKindVisible(map, kind, false);
    return { ok: false, kind, error: String(err?.message || err) };
  }
}

/** Phân loại lớp con GT25 GIS (không gồm đường bộ/sắt canvas). */
export function gt25GisKind(layer) {
  if (!layer || layer.sector !== 'giao-thong' || layer.kind !== 'quy-hoach') return '';
  if (layer.scheme && layer.scheme !== 'qhc-hue-2045') return '';
  const name = String(layer.name || '');
  const file = String(layer.file || '');
  const blob = `${name} ${file}`.toLowerCase();
  if (/cau-giao-thong|cầu giao thông/.test(blob)) return 'bridge';
  if (/dau-moi|đầu mối/.test(blob)) return 'hub';
  if (/duong-thuy|đường thủy/.test(blob)) return 'water';
  return '';
}

function onClick(e) {
  const map = mapRef;
  if (!map || !e?.lngLat) return;
  // Ưu tiên hit mạng đường qhcRoadsGl nếu cùng điểm.
  const roadHits = [
    'qhc-roads-25-hit', 'qhc-roads-25-stroke',
    'qhc-roads-10-hit', 'qhc-roads-10-stroke'
  ].filter((id) => map.getLayer(id));
  if (roadHits.length) {
    try {
      const rh = map.queryRenderedFeatures(e.point, { layers: roadHits }) || [];
      if (rh.some((f) => f?.properties?._fid || f?.properties?._sel)) return;
    } catch { /* */ }
  }
  const layers = [
    wanted.hub && 'gt25-hub-symbol',
    wanted.hub && 'gt25-hub-circle',
    wanted.bridge && 'gt25-bridge-hit',
    wanted.bridge && 'gt25-bridge-stroke',
    wanted.water && 'gt25-water-hit',
    wanted.water && 'gt25-water-stroke'
  ].filter(Boolean);
  if (!layers.length) return;
  let feats = [];
  try { feats = map.queryRenderedFeatures(e.point, { layers }) || []; }
  catch { feats = []; }
  const f = feats[0];
  if (!f?.properties?._fid) return;
  const kind = f.properties._kind;
  const layer = layerMeta[kind];
  setFocus(kind, f.properties._fid, liveFc[kind] || { type: 'FeatureCollection', features: [f] });
  const M = window.maplibregl;
  if (!M?.Popup) return;
  clearPopup();
  popup = new M.Popup({ closeOnClick: true, maxWidth: '300px', className: 'qhc-popup' })
    .setLngLat(e.lngLat)
    .setHTML(popupHtml(layer || { name: kind }, f.properties))
    .addTo(map);
}

function onMove(e) {
  const map = mapRef;
  if (!map || !wanted.hub || !e?.point) {
    clearTip();
    return;
  }
  let feats = [];
  try {
    feats = map.queryRenderedFeatures(e.point, { layers: ['gt25-hub-symbol'] }) || [];
  } catch { feats = []; }
  const f = feats[0];
  const name = f?.properties?._label;
  if (!name) {
    clearTip();
    map.getCanvas().style.cursor = '';
    return;
  }
  map.getCanvas().style.cursor = 'pointer';
  const M = window.maplibregl;
  if (!M?.Popup) return;
  if (!tipPopup) {
    tipPopup = new M.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'gt25-hub-tip'
    });
  }
  tipPopup.setLngLat(e.lngLat).setText(String(name)).addTo(map);
}

/**
 * @param {import('maplibre-gl').Map} map
 */
export function initGt25GisGl(map) {
  if (!map) return null;
  mapRef = map;
  ensureLayers(map);
  map.on('click', onClick);
  map.on('mousemove', onMove);
  map.on('mouseleave', () => {
    clearTip();
    try { map.getCanvas().style.cursor = ''; } catch { /* */ }
  });
  const api = {
    setLayer: setGt25GisLayer,
    kindOf: gt25GisKind,
    destroy() {
      map.off('click', onClick);
      map.off('mousemove', onMove);
      clearPopup();
      clearTip();
      mapRef = null;
    }
  };
  window.__maplibreGt25Gis = api;
  return api;
}

/** HTML chú giải điểm đầu mối + cầu + thủy (panel Chú giải). */
export function gt25GisLegendHtml() {
  const row = (color, label) => `<span><i style="background:${color}"></i>${escapeHtml(label)}</span>`;
  return [
    row(BRIDGE_COLOR, 'Cầu giao thông'),
    row(WATER_COLOR, 'Đường thủy'),
    row('#334155', 'Nút giao'),
    row('#1d4ed8', 'Bến / cảng / ga (TT16)')
  ].join('');
}
