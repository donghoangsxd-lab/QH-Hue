// Địa hình MapLibre: raster-dem Terrarium (AWS) + color-relief theo LUT FABDEM của Leaflet (terrainLayer.js).
// Không proxy server / không GCS / không nguồn trả phí. Rủi ro: mỗi map (chính + planMap) giữ texture DEM;
// pan/zoom tải thêm ô AWS — GPU decode Terrarium rẻ hơn canvas CPU Leaflet, nhưng 2 map × DEM tăng VRAM.

const AWS_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const SRC = 'terrain-dem';
const LAYER = 'terrain-color-relief';
const ATTR = 'Cao độ bề mặt: SRTM/GMTED qua AWS Terrain Tiles (LUT màu khớp FABDEM Leaflet)';

// Khớp STOPS trong terrainLayer.js (Leaflet canvas LUT 0..2000 m)
const STOPS = [
  [0, '#08306b'], [2, '#08519c'], [4, '#2171b5'], [7, '#4292c6'], [10, '#4fb3d9'],
  [15, '#3cb8a0'], [25, '#7ccf6a'], [50, '#c7e35a'], [100, '#ffe14d'], [200, '#fdb240'],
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

function opacity() {
  const el = document.getElementById('terrainOpacity');
  return el ? Number(el.value) / 100 : 0.55;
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
  if (!map.getLayer(LAYER)) {
    const before = map.getLayer('slot-planning') ? 'slot-planning' : undefined;
    // Gỡ lớp raster cũ (bản STEP 5) nếu còn sót khi hot-reload
    if (map.getLayer('terrain-dem-fill')) {
      try { map.removeLayer('terrain-dem-fill'); } catch { /* */ }
    }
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
  }
}

function syncOne(map) {
  ensure(map);
  map.setLayoutProperty(LAYER, 'visibility', on ? 'visible' : 'none');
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
  setTerrainVisibleGl(!!chk?.checked);
}
