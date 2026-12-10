// Địa hình MapLibre: ưu tiên FABDEM (getDemTile) raster-dem Terrarium + color-relief LUT Leaflet; fallback AWS.
// Hillshade cùng nguồn DEM; không proxy / không GCS hillshade khi FABDEM khả dụng.

import { geeApi } from '../api.js';

const AWS_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const SRC = 'terrain-dem';
const LAYER = 'terrain-dem-fill';
const SHADE = 'terrain-hillshade';
const ATTR_SRTM = 'Cao độ bề mặt: SRTM/GMTED qua AWS Terrain Tiles (LUT màu khớp FABDEM Leaflet)';
const ATTR_FABDEM = 'Cao độ nền: FABDEM (Terrarium) — khớp terrainLayer.js';

const LEGEND_TICKS = [0, 10, 50, 200, 700, 1700];
const STOPS = [
  [0, '#08306b'], [2, '#08519c'], [4, '#2171b5'], [7, '#4292c6'], [10, '#4fb3d9'],
  [15, '#3cb8a0'], [25, '#7ccf6a'], [50, '#c7e35a'], [100, '#ffe14d'], [200, '#fdb240'],
  [400, '#f7772f'], [700, '#e0402a'], [1100, '#b3151b'], [1700, '#67000d']
];

/** Biểu thức color-relief-color — interpolate tuyến tính theo ["elevation"] (mét). */
export function fabdemColorReliefExpr() {
  const expr = ['interpolate', ['linear'], ['elevation']];
  for (const [m, c] of STOPS) {
    expr.push(m, c);
  }
  return expr;
}

let maps = [];
let on = false;
let shadeOn = true;
let demUrl = null;
let demAttr = ATTR_SRTM;
let demPromise = null;

function opacity() {
  const el = document.getElementById('terrainOpacity');
  const raw = el ? Number(el.value) / 100 : 0.55;
  return Number.isFinite(raw) ? raw : 0.55;
}

function shadeWanted() {
  const chk = document.getElementById('chk_hillshade');
  return chk ? !!chk.checked : shadeOn;
}

function resolveDemUrl() {
  if (demUrl) return Promise.resolve(demUrl);
  if (!demPromise) {
    demPromise = fetch(geeApi('action=getDemTile&dem=fabdem'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => {
        if (!d?.urlFormat) throw new Error('no urlFormat');
        demUrl = d.urlFormat;
        demAttr = ATTR_FABDEM;
        return demUrl;
      })
      .catch((err) => {
        console.warn('[terrainGl] FABDEM, dùng AWS:', err.message);
        demUrl = AWS_URL;
        demAttr = ATTR_SRTM;
        return demUrl;
      });
  }
  return demPromise;
}

function addDemSource(map, url) {
  if (map.getSource(SRC)) return;
  try {
    map.addSource(SRC, {
      type: 'raster-dem',
      tiles: [url],
      tileSize: 256,
      maxzoom: 15,
      encoding: 'terrarium',
      attribution: demAttr
    });
  } catch { /* */ }
}

function ensure(map) {
  const before = map.getLayer('slot-planning') ? 'slot-planning' : undefined;
  if (!map.getLayer(SHADE)) {
    map.addLayer({
      id: SHADE,
      type: 'hillshade',
      source: SRC,
      paint: {
        'hillshade-exaggeration': 0.55,
        'hillshade-shadow-color': '#0b1220',
        'hillshade-highlight-color': '#ffffff',
        'hillshade-accent-color': '#1e293b',
        'hillshade-illumination-direction': 315,
        'hillshade-illumination-anchor': 'map'
      },
      layout: { visibility: 'none' }
    }, before);
  }
  if (!map.getLayer(LAYER)) {
    map.addLayer({
      id: LAYER,
      type: 'color-relief',
      source: SRC,
      paint: {
        'color-relief-opacity': opacity(),
        'color-relief-color': fabdemColorReliefExpr()
      },
      layout: { visibility: 'none' }
    }, before);
  } else {
    try {
      map.setPaintProperty(LAYER, 'color-relief-color', fabdemColorReliefExpr());
    } catch { /* */ }
  }
}

function syncOne(map) {
  resolveDemUrl().then((url) => {
    if (!map || map._removed) return;
    if (!map.getSource(SRC)) addDemSource(map, url);
    if (!map.getSource(SRC)) return;
    ensure(map);
    const vis = on ? 'visible' : 'none';
    const shadeVis = on && shadeWanted() ? 'visible' : 'none';
    try { map.setLayoutProperty(SHADE, 'visibility', shadeVis); } catch { /* */ }
    try { map.setLayoutProperty(LAYER, 'visibility', vis); } catch { /* */ }
    try { map.setPaintProperty(LAYER, 'color-relief-opacity', opacity()); } catch { /* */ }
  });
}

function syncOpacity() {
  const o = opacity();
  maps.forEach((map) => {
    if (!map.getLayer(LAYER)) return;
    try { map.setPaintProperty(LAYER, 'color-relief-opacity', o); } catch { /* */ }
  });
}

function renderLegend() {
  const bar = document.getElementById('terrainLegendBar');
  const ticks = document.getElementById('terrainLegendTicks');
  if (!bar || !ticks) return;
  const last = STOPS.length - 1;
  bar.style.background = `linear-gradient(90deg, ${STOPS.map(([, c], i) => `${c} ${(i / last * 100).toFixed(1)}%`).join(', ')})`;
  ticks.innerHTML = LEGEND_TICKS.map((m) => {
    const i = STOPS.findIndex(([e]) => e === m);
    return `<span style="left:${(i / last * 100).toFixed(1)}%">${m}</span>`;
  }).join('');
}

export function attachTerrainGl(map) {
  if (!map || maps.includes(map)) return;
  maps.push(map);
  syncOne(map);
}

export function detachTerrainGl(map) {
  maps = maps.filter((m) => m !== map);
}

export function setTerrainVisibleGl(want) {
  on = !!want;
  shadeOn = shadeWanted();
  maps.forEach(syncOne);
  const chk = document.getElementById('chk_terrain');
  if (chk && chk.checked !== on) chk.checked = on;
  const legend = document.getElementById('terrainLegend');
  if (legend) {
    legend.hidden = !on;
    legend.style.display = on ? '' : 'none';
  }
  const box = document.getElementById('terrainBox');
  if (box) box.style.display = on ? '' : 'none';
}

export function initTerrainUiGl() {
  renderLegend();
  const chk = document.getElementById('chk_terrain');
  if (chk && !chk.dataset.mlTerrain) {
    chk.dataset.mlTerrain = '1';
    chk.addEventListener('change', () => setTerrainVisibleGl(chk.checked));
  }
  const slider = document.getElementById('terrainOpacity');
  if (slider && !slider.dataset.mlTerrain) {
    slider.dataset.mlTerrain = '1';
    slider.addEventListener('input', syncOpacity);
  }
  const shade = document.getElementById('chk_hillshade');
  if (shade && !shade.dataset.mlTerrain) {
    shade.dataset.mlTerrain = '1';
    shade.addEventListener('change', () => {
      shadeOn = !!shade.checked;
      maps.forEach(syncOne);
    });
  }
  setTerrainVisibleGl(!!chk?.checked);
}

export function terrainGlLayerIds() {
  return [LAYER, SHADE];
}