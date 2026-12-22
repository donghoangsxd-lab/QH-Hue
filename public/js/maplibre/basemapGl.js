// Ảnh nền MapLibre native: vệ tinh Google ↔ đường phố (Liberty / Esri fallback).
// Đồng bộ #basemapSelect trong Lớp nền (ui-spec).

import { preferVietnameseLabels } from '../basemap.js';
import { ANCHOR } from './style.js';
import { GOOGLE_RASTER_TILE_SIZE, GOOGLE_SAT_MAX_ZOOM, GOOGLE_SAT_TILE_URLS } from './googleRasterTiles.js';

export const BASEMAP_EVENT = 'qh:basemap';
export { GOOGLE_RASTER_TILE_SIZE, GOOGLE_SAT_MAX_ZOOM, googleSatTileZoom, GOOGLE_SAT_TILE_URLS } from './googleRasterTiles.js';

/** Cùng URL Leaflet basemap.js (lyrs=s, scale=2, không hl) — dùng lại DOM sat khi bật raster QHC. */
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

/** Ảnh vệ tinh lịch sử (chỉ hiển thị). 2020/2015: Esri World Imagery Wayback (XYZ, thứ tự {z}/{y}/{x}).
 *  2010/2005/2000: Esri Landsat GLS chỉ có exportImage → protocol glsexp đổi z/x/y thành bbox EPSG:3857. */
export const WAYBACK_ATTR = 'Esri, Vantor, Earthstar Geographics, CNES/Airbus DS, USDA FSA, USGS, Aerogrid, IGN, IGP, and the GIS User Community';
export const GLS_ATTR = 'Esri, USGS, NASA';
export const GLS_PROTOCOL = 'glsexp';
export const HIST_BASEMAPS = {
  sat2020: {
    label: 'Vệ tinh 2020 (ảnh 14/07/2020)',
    tiles: ['https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/15423/{z}/{y}/{x}'],
    maxzoom: 17,
    attribution: WAYBACK_ATTR
  },
  sat2015: {
    label: 'Vệ tinh 2015 (ảnh 12/05/2014)',
    tiles: ['https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/31026/{z}/{y}/{x}'],
    maxzoom: 17,
    attribution: WAYBACK_ATTR
  },
  sat2010: { label: 'Vệ tinh 2010 (Landsat 30 m)', glsId: 2244, tiles: ['glsexp://2244/{z}/{x}/{y}'], maxzoom: 14, attribution: GLS_ATTR },
  sat2005: { label: 'Vệ tinh 2005 (Landsat 30 m)', glsId: 15058, tiles: ['glsexp://15058/{z}/{x}/{y}'], maxzoom: 14, attribution: GLS_ATTR },
  sat2000: { label: 'Vệ tinh 2000 (Landsat 30 m, ảnh 2001)', glsId: 24289, tiles: ['glsexp://24289/{z}/{x}/{y}'], maxzoom: 14, attribution: GLS_ATTR }
};
export const HIST_IDS = Object.keys(HIST_BASEMAPS);
export const isHistBasemap = (id) => Object.prototype.hasOwnProperty.call(HIST_BASEMAPS, id);
const histSourceId = (id) => 'basemap-' + id;
const histLayerId = (id) => 'basemap-' + id + '-fill';

const ORIGIN_3857 = 20037508.342789244;

/** Ô XYZ (z/x/y) → bbox [xmin, ymin, xmax, ymax] theo EPSG:3857. */
export function tileBBox3857(z, x, y) {
  const n = 2 ** z;
  const size = (2 * ORIGIN_3857) / n;
  const xmin = -ORIGIN_3857 + x * size;
  const ymax = ORIGIN_3857 - y * size;
  return [xmin, ymax - size, xmin + size, ymax];
}

/** URL exportImage Landsat GLS cho một ô, khóa đúng cảnh (lockRasterIds) của năm. */
export function glsExportUrl(lockId, z, x, y) {
  const b = tileBBox3857(z, x, y).map((v) => v.toFixed(3)).join(',');
  return 'https://landsat.arcgis.com/arcgis/rest/services/LandsatGLS/MS/ImageServer/exportImage'
    + '?bbox=' + b + '&bboxSR=3857&imageSR=3857&size=256,256&format=jpg'
    + '&renderingRule=' + encodeURIComponent('{"rasterFunction":"Natural Color with DRA"}')
    + '&mosaicRule=' + encodeURIComponent('{"mosaicMethod":"esriMosaicLockRaster","lockRasterIds":[' + Number(lockId) + ']}')
    + '&f=image';
}

// PNG 1×1 trong suốt: ô ngoài phạm vi cảnh hoặc lỗi mạng thì để trống, không báo lỗi.
const EMPTY_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  0, 0, 0, 11, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2, 0, 0, 5, 0, 1, 226, 38, 5, 155, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130
]);

/** glsexp://<lockId>/<z>/<x>/<y> → ảnh exportImage. MapLibre 5 gọi dạng promise (request, abortController). */
export async function glsProtocolLoad(params, abortController) {
  const empty = () => ({ data: EMPTY_PNG.buffer.slice(0) });
  try {
    const m = /^glsexp:\/\/(\d+)\/(\d+)\/(\d+)\/(\d+)/.exec(String((params && params.url) || ''));
    if (!m) return empty();
    const res = await fetch(glsExportUrl(m[1], Number(m[2]), Number(m[3]), Number(m[4])), {
      signal: abortController ? abortController.signal : undefined
    });
    const type = String((res.headers && res.headers.get('content-type')) || '');
    if (!res.ok || !/^image\//i.test(type)) return empty();
    return { data: await res.arrayBuffer() };
  } catch (err) {
    if (abortController && abortController.signal && abortController.signal.aborted) throw err;
    return empty();
  }
}

let glsProtocolReady = false;
/** Đăng ký protocol glsexp đúng một lần. */
export function ensureGlsProtocol() {
  if (glsProtocolReady) return true;
  const ml = typeof globalThis !== 'undefined' ? globalThis.maplibregl : null;
  if (!ml || typeof ml.addProtocol !== 'function') return false;
  try { ml.addProtocol(GLS_PROTOCOL, glsProtocolLoad); } catch { /* đã đăng ký */ }
  glsProtocolReady = true;
  return true;
}

const LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const LABEL_TILES = [
  'https://mt0.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff&scale=2',
  'https://mt1.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff&scale=2',
  'https://mt2.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff&scale=2',
  'https://mt3.google.com/vt/lyrs=h&hl=vi&x={x}&y={y}&z={z}&apistyle=s.t%3A33%7Cp.v%3Aoff&scale=2'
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
    maxzoom: GOOGLE_SAT_MAX_ZOOM,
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

function ensureHistSources(map) {
  ensureGlsProtocol();
  for (const id of HIST_IDS) {
    const def = HIST_BASEMAPS[id];
    if (!map.getSource(histSourceId(id))) {
      map.addSource(histSourceId(id), {
        type: 'raster',
        tiles: def.tiles,
        tileSize: 256,
        attribution: def.attribution,
        maxzoom: def.maxzoom
      });
    }
    if (!map.getLayer(histLayerId(id)) && map.getSource(histSourceId(id))) {
      map.addLayer({
        id: histLayerId(id),
        type: 'raster',
        source: histSourceId(id),
        layout: { visibility: 'none' }
      }, ANCHOR.basemap);
    }
  }
}

function setHistVisibility(map, activeId) {
  for (const id of HIST_IDS) setRasterVisibility(map, histLayerId(id), id === activeId);
}

function ensureLabelsSource(map) {
  if (map.getSource('basemap-labels')) return;
  map.addSource('basemap-labels', {
    type: 'raster',
    tiles: LABEL_TILES,
    // Cùng tileSize vệ tinh — nhãn Google khớp cấp ảnh nền.
    tileSize: GOOGLE_RASTER_TILE_SIZE,
    maxzoom: GOOGLE_SAT_MAX_ZOOM,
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
  ensureHistSources(map);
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
    setHistVisibility(map, null);
    return Promise.resolve();
  }

  if (id === 'esri') {
    removeLibertyLayers(map);
    setStreetBg(map, false);
    setRasterVisibility(map, 'basemap-sat-fill', false);
    setRasterVisibility(map, 'basemap-esri-fill', false);
    setRasterVisibility(map, 'basemap-esri-sat-fill', true);
    setHistVisibility(map, null);
    return Promise.resolve();
  }

  if (isHistBasemap(id)) {
    removeLibertyLayers(map);
    setStreetBg(map, false);
    setRasterVisibility(map, 'basemap-sat-fill', false);
    setRasterVisibility(map, 'basemap-esri-fill', false);
    setRasterVisibility(map, 'basemap-esri-sat-fill', false);
    setHistVisibility(map, id);
    return Promise.resolve();
  }

  // positron / đường phố — tông sáng như Leaflet (Liberty hoặc Esri Light Gray).
  setRasterVisibility(map, 'basemap-sat-fill', false);
  setRasterVisibility(map, 'basemap-esri-sat-fill', false);
  setHistVisibility(map, null);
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

function normalizeBasemapId(id) {
  if (id === 'positron' || id === 'esri' || isHistBasemap(id)) return id;
  return 'google';
}

export function selectBasemapGl(id) {
  current = normalizeBasemapId(id);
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
      selectBasemapGl(v);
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
