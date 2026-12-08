// Địa hình: raster Terrarium AWS (fallback khi GEE chưa có) + hillshade đơn giản qua opacity.
// Gắn cả map chính và planMap; tôn trọng #chk_terrain.

const AWS_URL = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png';
const SRC = 'terrain-dem';
const LAYER = 'terrain-dem-fill';

let maps = [];
let on = false;

function ensure(map) {
  if (!map.getSource(SRC)) {
    map.addSource(SRC, {
      type: 'raster',
      tiles: [AWS_URL],
      tileSize: 256,
      maxzoom: 15,
      attribution: 'Cao độ bề mặt: SRTM/GMTED qua AWS Terrain Tiles'
    });
  }
  if (!map.getLayer(LAYER)) {
    // Chèn trên basemap, dưới planning.
    const before = map.getLayer('slot-planning') ? 'slot-planning' : undefined;
    map.addLayer({
      id: LAYER,
      type: 'raster',
      source: SRC,
      paint: {
        'raster-opacity': 0.55,
        'raster-saturation': -0.2,
        'raster-contrast': 0.15
      },
      layout: { visibility: 'none' }
    }, before);
  }
}

function syncOne(map) {
  ensure(map);
  map.setLayoutProperty(LAYER, 'visibility', on ? 'visible' : 'none');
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
  if (legend) legend.hidden = !on;
}

export function initTerrainUiGl() {
  const chk = document.getElementById('chk_terrain');
  if (!chk) return;
  chk.addEventListener('change', () => setTerrainVisibleGl(chk.checked));
  setTerrainVisibleGl(chk.checked);
}
