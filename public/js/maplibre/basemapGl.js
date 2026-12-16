// Ảnh nền MapLibre native: vệ tinh Google ↔ đường phố (Liberty / Esri fallback).
// Đồng bộ #basemapSelect trong Lớp nền (ui-spec).

import { preferVietnameseLabels } from '../basemap.js';
import { ANCHOR } from './style.js';
import { GOOGLE_RASTER_TILE_SIZE, GOOGLE_SAT_TILE_URLS } from './googleRasterTiles.js';

export const BASEMAP_EVENT = 'qh:basemap';
export { GOOGLE_RASTER_TILE_SIZE, googleSatTileZoom, GOOGLE_SAT_TILE_URLS } from './googleRasterTiles.js';

/** Cùng URL Leaflet basemap.js (lyrs=s, không hl) — dùng lại DOM sat khi bật raster QHC. */
export const GOOGLE_SAT_TILES = GOOGLE_SAT_TILE_URLS;
const GOOGLE_TILES = GOOGLE_SAT_TILES;

const ESRI_LIGHT = {
  tiles: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'
  ],
  attribution: 'Nền © Esri, HERE, Garmin, © OpenStreetMap'
};

/** World Imagery công khai — tuỳ chọn vệ tinh thay Google (không API key). */
const ESRI_SAT = {
  tiles: [
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
  ],
  attribution: 'Ảnh © Esri',
  maxzoom: 19
};

const LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const LABEL_TILES = [
  'https://mt0.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff',
  'https://mt1.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff',
  'https://mt2.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff',
  'https://mt3.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff'
];

let current = 'google';
// Mặc định bật nhãn (tem đường, tên công trình) trên nền vệ tinh khi mở bản đồ. Không lưu lựa chọn lên máy.
let labelsOn = true;
let maps = [];

function ensureSatSource(map) {
  if (map.getSource('basemap-sat')) return;
  map.addSource('basemap-sat', {
    type: 'raster',
    tiles: GOOGLE_TILES,
    tileSize: GOOGLE_RASTER_TILE_SIZE,
    attribution: 'Ảnh © Google'
  });
}

function ensureEsriSource(map) {
  if (map.getSource('basemap-esri')) return;
  map.addSource('basemap-esri', {
    type: 'raster',
    tiles: ESRI_LIGHT.tiles,
    tileSize: 256,
    attribution: ESRI_LIGHT.attribution,
    maxzoom: 16
  });
}

function ensureEsriSatSource(map) {
  if (map.getSource('basemap-esri-sat')) return;
  map.addSource('basemap-esri-sat', {
    type: 'raster',
    tiles: ESRI_SAT.tiles,
    tileSize: 256,
    attribution: ESRI_SAT.attribution,
    maxzoom: ESRI_SAT.maxzoom
  });
}

function ensureLabelsSource(map) {
  if (map.getSource('basemap-labels')) return;
  map.addSource('basemap-labels', {
    type: 'raster',
    tiles: LABEL_TILES,
    // Cùng tileSize vệ tinh — nhãn Google khớp cấp ảnh nền.
    tileSize: GOOGLE_RASTER_TILE_SIZE,
    attribution: 'Nhãn © Google'
  });
}

function setRasterVisibility(map, id, on) {
  if (!map.getLayer(id)) return;
  map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

/** Nền sáng khi đường phố (Liberty bỏ background → canvas MapLibre mặc định đen). */
const STREET_BG = '#f8f9fa';

function ensureStreetBg(map) {
  if (map.getLayer('basemap-street-bg')) return;
  const before = map.getLayer('basemap-sat-fill')
    ? 'basemap-sat-fill'
    : (map.getLayer(ANCHOR.basemap) ? ANCHOR.basemap : undefined);
  const spec = {
    id: 'basemap-street-bg',
    type: 'background',
    paint: { 'background-color': STREET_BG },
    layout: { visibility: 'none' }
  };
  try {
    if (before) map.addLayer(spec, before);
    else map.addLayer(spec);
  } catch { /* */ }
}

function setStreetBg(map, on) {
  ensureStreetBg(map);
  setRasterVisibility(map, 'basemap-street-bg', on);
}

function removeLibertyLayers(map) {
  const style = map.getStyle();
  if (!style?.layers) return;
  for (const layer of [...style.layers]) {
    if (String(layer.id || '').startsWith('ofm-')) {
      try { map.removeLayer(layer.id); } catch { /* */ }
    }
  }
  for (const sid of Object.keys(style.sources || {})) {
    if (sid.startsWith('ofm-')) {
      try { map.removeSource(sid); } catch { /* */ }
    }
  }
}

function libertyBackgroundColor(style) {
  for (const layer of style?.layers || []) {
    if (layer.type !== 'background') continue;
    const c = layer.paint?.['background-color'];
    if (typeof c === 'string' && c) return c;
  }
  return STREET_BG;
}

async function applyLiberty(map) {
  removeLibertyLayers(map);
  try {
    const res = await fetch(LIBERTY_STYLE, { cache: 'force-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const style = preferVietnameseLabels(await res.json());
    const bg = libertyBackgroundColor(style);
    ensureStreetBg(map);
    try { map.setPaintProperty('basemap-street-bg', 'background-color', bg); } catch { /* */ }
    setStreetBg(map, true);
    const before = map.getLayer(ANCHOR.basemap) ? ANCHOR.basemap : undefined;
    for (const [sid, src] of Object.entries(style.sources || {})) {
      const id = `ofm-${sid}`;
      if (!map.getSource(id)) map.addSource(id, src);
    }
    for (const layer of style.layers || []) {
      // Nền đã gắn basemap-street-bg (tránh canvas đen); không nhân đôi layer background.
      if (layer.type === 'background') continue;
      const id = `ofm-${layer.id}`;
      if (map.getLayer(id)) continue;
      const copy = {
        ...layer,
        id,
        source: layer.source ? `ofm-${layer.source}` : undefined
      };
      try {
        map.addLayer(copy, before);
      } catch (err) {
        console.warn('[maplibre] liberty layer skip', id, err);
      }
    }
    return true;
  } catch (err) {
    console.warn('[maplibre] Liberty lỗi → Esri Light Gray', err);
    return false;
  }
}

function applyMode(map, id) {
  ensureSatSource(map);
  ensureEsriSource(map);
  ensureEsriSatSource(map);
  ensureStreetBg(map);
  if (!map.getLayer('basemap-sat-fill') && map.getSource('basemap-sat')) {
    map.addLayer({
      id: 'basemap-sat-fill',
      type: 'raster',
      source: 'basemap-sat',
      layout: { visibility: 'none' }
    }, ANCHOR.basemap);
  }
  if (!map.getLayer('basemap-esri-fill') && map.getSource('basemap-esri')) {
    map.addLayer({
      id: 'basemap-esri-fill',
      type: 'raster',
      source: 'basemap-esri',
      layout: { visibility: 'none' }
    }, ANCHOR.basemap);
  }
  if (!map.getLayer('basemap-esri-sat-fill') && map.getSource('basemap-esri-sat')) {
    map.addLayer({
      id: 'basemap-esri-sat-fill',
      type: 'raster',
      source: 'basemap-esri-sat',
      layout: { visibility: 'none' }
    }, ANCHOR.basemap);
  }

  if (id === 'google') {
    removeLibertyLayers(map);
    setStreetBg(map, false);
    setRasterVisibility(map, 'basemap-sat-fill', true);
    setRasterVisibility(map, 'basemap-esri-fill', false);
    setRasterVisibility(map, 'basemap-esri-sat-fill', false);
    return Promise.resolve();
  }

  if (id === 'esri') {
    removeLibertyLayers(map);
    setStreetBg(map, false);
    setRasterVisibility(map, 'basemap-sat-fill', false);
    setRasterVisibility(map, 'basemap-esri-fill', false);
    setRasterVisibility(map, 'basemap-esri-sat-fill', true);
    return Promise.resolve();
  }

  // positron / đường phố — tông sáng như Leaflet (Liberty hoặc Esri Light Gray).
  setRasterVisibility(map, 'basemap-sat-fill', false);
  setRasterVisibility(map, 'basemap-esri-sat-fill', false);
  setStreetBg(map, true);
  return applyLiberty(map).then((ok) => {
    if (!ok) {
      setRasterVisibility(map, 'basemap-esri-fill', true);
    } else {
      setRasterVisibility(map, 'basemap-esri-fill', false);
    }
  });
}

function syncLabels(map) {
  ensureLabelsSource(map);
  if (!map.getLayer('basemap-labels-fill')) {
    map.addLayer({
      id: 'basemap-labels-fill',
      type: 'raster',
      source: 'basemap-labels',
      layout: { visibility: 'none' }
    }, ANCHOR.planning);
  }
  setRasterVisibility(map, 'basemap-labels-fill', labelsOn && current === 'google');
}

export function attachBasemapGl(map) {
  if (!map || maps.includes(map)) return;
  maps.push(map);
  applyMode(map, current).then(() => syncLabels(map));
}

export function detachBasemapGl(map) {
  maps = maps.filter((m) => m !== map);
}

export function selectBasemapGl(id) {
  current = id === 'positron' ? 'positron' : (id === 'esri' ? 'esri' : 'google');
  const sel = document.getElementById('basemapSelect');
  if (sel && sel.value !== current) sel.value = current;
  return Promise.all(maps.map((m) => applyMode(m, current).then(() => syncLabels(m)))).then(() => {
    document.dispatchEvent(new CustomEvent(BASEMAP_EVENT, { detail: { id: current } }));
  });
}

export function setRoadLabelsGl(on) {
  labelsOn = !!on;
  maps.forEach(syncLabels);
}

export function currentBasemapGl() {
  return current;
}

export function initBasemapUiGl() {
  const sel = document.getElementById('basemapSelect');
  if (sel) {
    sel.value = current;
    sel.addEventListener('change', () => {
      const v = sel.value;
      selectBasemapGl(v === 'positron' ? 'positron' : (v === 'esri' ? 'esri' : 'google'));
    });
  }
  const btnLabels = document.getElementById('btnRoadLabels');
  if (btnLabels) {
    btnLabels.classList.toggle('active', labelsOn);
    btnLabels.setAttribute('aria-pressed', String(labelsOn));
    btnLabels.addEventListener('click', () => {
      const next = !labelsOn;
      setRoadLabelsGl(next);
      btnLabels.setAttribute('aria-pressed', String(next));
      btnLabels.classList.toggle('active', next);
    });
  }
}
