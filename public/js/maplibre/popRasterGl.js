/**
 * Phân bổ dân cư — raster MapLibre (parity loadPopulationLayer trong mapEngine.js).
 */

import { geeApi, gcsUrl } from '../api.js';
import { popQuery, POP_METHOD_EVENT } from '../popMethod.js';
import { startTaskProgress } from '../utils.js';
import { ANCHOR } from './style.js';

const GCS_PREFIX = 'https://storage.googleapis.com/hue-infra-data-us/';
function maplibrePopTiles(urlFormat) {
  if (typeof urlFormat === 'string' && urlFormat.startsWith(GCS_PREFIX)) {
    return gcsUrl(urlFormat.slice(GCS_PREFIX.length));
  }
  return urlFormat;
}

const SRC = 'base-pop-raster-src';
const LAYER = 'base-pop-raster';
const MIN_ZOOM = 14;
const $ = (id) => document.getElementById(id);

let mapRef = null;
let wired = false;
let visible = false;
let loadPromise = null;
let popTask = null;
let meta = null;

function beforeLabels(map) {
  return map.getLayer(ANCHOR.labels) ? ANCHOR.labels : undefined;
}

function opacity() {
  const el = $('popOpacity');
  return el ? Number(el.value) / 100 : 0.6;
}

function paintPopLegend(data) {
  const title = document.getElementById('popLegendTitle');
  const ticks = document.getElementById('popLegendTicks');
  if (!title || !ticks) return;
  const max = Number(data && data.max) || 30;
  const nha = max >= 30;
  title.textContent = nha ? 'Người / ô 30 m' : 'Pixel cũ (so sánh)';
  const mid = Math.round(max / 2);
  ticks.innerHTML = `<span>0</span><span>${mid}</span><span>≥${max}</span>`;
}

function popLayerHintText(data) {
  if (!data) return '';
  if (data.popFallback) {
    return data.popScaleNote ? `(tạm pixel cũ — ${data.popScaleNote})` : '(tạm pixel cũ — chưa có bảng điểm nhà ở)';
  }
  if (data.popFromTable) {
    const cell = Number(data.popScale) > 30 ? `${data.popScale} m` : '30 m';
    return data.popScaleNote ? `(nhà ở, ô ${cell}, từ bảng điểm)` : '(nhà ở, ô 30 m, từ bảng điểm)';
  }
  return data.popSource === 'nha' ? '(nhà ở, ô 30 m)' : '(pixel cũ)';
}

function ensureLayer(map, url) {
  const before = beforeLabels(map);
  if (!map.getSource(SRC)) {
    map.addSource(SRC, {
      type: 'raster',
      tiles: [url],
      tileSize: 256,
      minzoom: MIN_ZOOM,
      maxzoom: 22
    });
  } else {
    const src = map.getSource(SRC);
    if (src && typeof src.setTiles === 'function' && src.tiles?.[0] !== url) {
      src.setTiles([url]);
    }
  }
  if (!map.getLayer(LAYER)) {
    map.addLayer({
      id: LAYER,
      type: 'raster',
      source: SRC,
      minzoom: MIN_ZOOM,
      paint: { 'raster-opacity': opacity(), 'raster-fade-duration': 0 },
      layout: { visibility: 'none' }
    }, before);
  }
}

function setVis(on) {
  if (!mapRef?.getLayer(LAYER)) return;
  try {
    mapRef.setLayoutProperty(LAYER, 'visibility', on ? 'visible' : 'none');
  } catch { /* */ }
}

async function loadTiles(pv) {
  popTask?.cancel();
  const task = popTask = startTaskProgress('Phân bổ dân cư');
  try {
    const res = await fetch(geeApi(`action=getPopRasterTile&pop=${encodeURIComponent(popQuery())}${pv ? `&pv=${pv}` : ''}`));
    const data = await res.json();
    if (!data.urlFormat) throw new Error('máy chủ chưa trả urlFormat');
    meta = {
      popSource: data.popSource || null,
      popFallback: !!data.popFallback,
      popFromTable: !!data.popFromTable,
      max: data.max || null,
      popScale: data.popScale,
      popScaleNote: data.popScaleNote
    };
    const hint = $('popLayerHint');
    if (hint) hint.textContent = popLayerHintText(data);
    paintPopLegend(data);
    if (mapRef) {
      ensureLayer(mapRef, maplibrePopTiles(data.urlFormat));
      try { mapRef.setPaintProperty(LAYER, 'raster-opacity', opacity()); } catch { /* */ }
      if (visible) setVis(true);
    }
    task.done();
    return true;
  } catch (err) {
    console.warn('[popRasterGl]', err);
    task.fail('Không tải được lớp phân bổ dân cư');
    return false;
  }
}

function ensureLoaded() {
  if (!loadPromise) {
    loadPromise = loadTiles().then((ok) => {
      if (!ok) loadPromise = null;
      return ok;
    });
  }
  return loadPromise;
}

export function setPopVisibleGl(on) {
  visible = !!on;
  const box = document.getElementById('popBox');
  const legend = document.getElementById('popLegend');
  if (box) box.style.display = visible ? '' : 'none';
  if (legend) legend.style.display = visible ? '' : 'none';
  if (!visible) {
    setVis(false);
    return;
  }
  ensureLoaded();
}

export function popRasterGlLayerIds() {
  return [LAYER];
}

export function initPopRasterGl(map) {
  if (!map) return;
  mapRef = map;
  if (wired) return;
  wired = true;

  const chk = $('chk_pop');
  if (chk && !chk.dataset.mlPop) {
    chk.dataset.mlPop = '1';
    chk.addEventListener('change', (e) => setPopVisibleGl(!!e.target.checked));
    if (chk.checked) setPopVisibleGl(true);
  }
  $('popOpacity')?.addEventListener('input', () => {
    if (mapRef?.getLayer(LAYER)) {
      try { mapRef.setPaintProperty(LAYER, 'raster-opacity', opacity()); } catch { /* */ }
    }
  });

  window.addEventListener(POP_METHOD_EVENT, (e) => {
    if (!e.detail || e.detail.kind !== 'method') return;
    meta = null;
    loadPromise = null;
    const hint = $('popLayerHint');
    if (hint) hint.textContent = '';
    if (visible) loadTiles();
  });

  window.__maplibrePopRaster = {
    setVisible: setPopVisibleGl,
    layerIds: popRasterGlLayerIds
  };
}