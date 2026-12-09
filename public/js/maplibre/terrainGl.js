// Địa hình MapLibre: raster-dem Terrarium (AWS) + color-relief theo LUT FABDEM của Leaflet (terrainLayer.js).
// Hillshade GL (cùng nguồn DEM) thay đổ bóng GCS khi không có API — làm tối vùng thấp gần Leaflet.
// Không proxy server / không GCS / không nguồn trả phí.

const AWS_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const SRC = 'terrain-dem';
const LAYER = 'terrain-color-relief';
const SHADE = 'terrain-hillshade';
const ATTR = 'Cao độ bề mặt: SRTM/GMTED qua AWS Terrain Tiles (LUT màu khớp FABDEM Leaflet)';

// Khớp STOPS Leaflet; vùng thấp hơi đậm hơn một bậc để color-relief GL (không multiply canvas) gần Leaflet+shade.
const STOPS = [
  [0, '#02101f'], [2, '#041e3a'], [4, '#073356'], [7, '#0f4f78'], [10, '#1a6b88'],
  [15, '#1f8570'], [25, '#4e9a48'], [50, '#8fb038'], [100, '#d4c03c'], [200, '#e09030'],
  [400, '#f7772f'], [700, '#e0402a'], [1100, '#b3151b'], [1700, '#67000d']
];
const LEGEND_TICKS = [0, 10, 50, 200, 700, 1700];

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

function opacity() {
  const el = document.getElementById('terrainOpacity');
  // Mặc định 0.55 khớp Leaflet; khi có hillshade hơi hạ để vùng thấp không cháy sáng.
  const raw = el ? Number(el.value) / 100 : 0.55;
  const base = Number.isFinite(raw) ? raw : 0.55;
  return shadeWanted() ? Math.min(base, 0.42) : base;
}

function shadeWanted() {
  const chk = document.getElementById('chk_hillshade');
  return chk ? !!chk.checked : shadeOn;
}

function ensure(map) {
  if (!map.getSource(SRC)) {
    map.addSource(SRC, {
      type: 'raster-dem',
      tiles: [AWS_URL],
      tileSize: 256,
      maxzoom: 15,
      encoding: 'terrarium',
      attribution: ATTR
    });
  }
  const before = map.getLayer('slot-planning') ? 'slot-planning' : undefined;
  if (map.getLayer('terrain-dem-fill')) {
    try { map.removeLayer('terrain-dem-fill'); } catch { /* */ }
  }
  // Hillshade dưới color-relief: bóng làm tối LUT khi color-relief bán trong suốt.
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
  ensure(map);
  const vis = on ? 'visible' : 'none';
  const shadeVis = on && shadeWanted() ? 'visible' : 'none';
  try { map.setLayoutProperty(SHADE, 'visibility', shadeVis); } catch { /* */ }
  try { map.setLayoutProperty(LAYER, 'visibility', vis); } catch { /* */ }
  try {
    map.setPaintProperty(LAYER, 'color-relief-opacity', opacity());
  } catch { /* */ }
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
