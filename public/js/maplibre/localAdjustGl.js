/**
 * Mini map trước/sau ĐCCB trên MapLibre — không tạo L.map ẩn.
 */
import { isMapLibreEngine, fitBoundsGl, bboxFromGeometry, EMPTY_FC } from './cadDxfShared.js';
import { landSymbol, UNDETERMINED_KEY } from '../projectReviewCore.js';

const STYLE = {
  version: 8,
  sources: {
    sat: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      ],
      tileSize: 256,
      attribution: 'Esri'
    }
  },
  layers: [{ id: 'sat', type: 'raster', source: 'sat' }],
  glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf'
};

const minis = new Map();

function padOf(box, d = 0.001) {
  return box ? [box[0] - d, box[1] - d, box[2] + d, box[3] + d] : null;
}

function bboxHit(a, b) {
  if (!a || !b) return true;
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

function bboxOf(feature) {
  try {
    if (typeof turf !== 'undefined' && turf.bbox) return turf.bbox(feature);
  } catch { /* */ }
  return bboxFromGeometry(feature?.geometry || feature);
}

function landOf(lots, box) {
  return (lots || []).filter((l) => l.feature && bboxHit(bboxOf(l.feature), box));
}

function destroyOne(id) {
  const m = minis.get(id);
  if (!m) return;
  try { m.remove(); } catch { /* */ }
  minis.delete(id);
}

export function destroyLocalAdjustMinisGl() {
  for (const id of [...minis.keys()]) destroyOne(id);
}

function mountOne(elId, lots, mask, kind, viewBbox) {
  const el = document.getElementById(elId);
  if (!el || typeof maplibregl === 'undefined') return null;
  destroyOne(elId);
  el.innerHTML = '';
  const map = new maplibregl.Map({
    container: el,
    style: STYLE,
    interactive: false,
    attributionControl: false,
    fadeDuration: 0
  });
  minis.set(elId, map);

  const box = padOf(viewBbox);
  const land = landOf(lots, box);
  const features = land.map((l, i) => {
    const tone = landSymbol(kind, l.landKey || UNDETERMINED_KEY, l.subKey).tone;
    return {
      type: 'Feature',
      id: i,
      properties: { fill: tone || '#94a3b8', code: String(l.lotCode || l.code || '') },
      geometry: l.feature.geometry || l.feature
    };
  });
  if (mask) {
    features.push({
      type: 'Feature',
      id: 'mask',
      properties: { role: 'mask' },
      geometry: mask.type === 'Feature' ? mask.geometry : mask
    });
  }

  map.on('load', () => {
    map.addSource('la', { type: 'geojson', data: { type: 'FeatureCollection', features } });
    map.addLayer({
      id: 'la-fill',
      type: 'fill',
      source: 'la',
      filter: ['!=', ['get', 'role'], 'mask'],
      paint: {
        'fill-color': ['coalesce', ['get', 'fill'], '#94a3b8'],
        'fill-opacity': 0.78
      }
    });
    map.addLayer({
      id: 'la-line',
      type: 'line',
      source: 'la',
      filter: ['!=', ['get', 'role'], 'mask'],
      paint: { 'line-color': '#1f2937', 'line-width': 0.8 }
    });
    map.addLayer({
      id: 'la-mask',
      type: 'line',
      source: 'la',
      filter: ['==', ['get', 'role'], 'mask'],
      paint: {
        'line-color': '#dc2626',
        'line-width': 3,
        'line-dasharray': [2, 1.5]
      }
    });
    // Nhãn mã lô (symbol)
    map.addLayer({
      id: 'la-label',
      type: 'symbol',
      source: 'la',
      filter: ['all', ['!=', ['get', 'role'], 'mask'], ['!=', ['get', 'code'], '']],
      layout: {
        'text-field': ['get', 'code'],
        'text-size': 11,
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-allow-overlap': false
      },
      paint: {
        'text-color': '#111827',
        'text-halo-color': '#fff',
        'text-halo-width': 1.2
      }
    });

    const b = bboxFromGeometry(mask) || viewBbox;
    if (b) {
      const pad = Math.max(28, Math.round(Math.min(el.clientWidth, el.clientHeight) * 0.14));
      fitBoundsGl(map, b, { padding: pad, maxZoom: 18, animate: false });
    }
  });

  return map;
}

/**
 * @param {[string,string]} ids — ['laMapBefore','laMapAfter']
 * @param {object} s — sheet state (mask, maskBox, beforeLots, afterLots, kind)
 */
export function drawLocalAdjustMapsGl(ids, s) {
  if (!isMapLibreEngine()) return null;
  destroyLocalAdjustMinisGl();
  const viewBbox = s.maskBox || bboxFromGeometry(s.mask);
  const out = [];
  out.push(mountOne(ids[0], s.beforeLots, s.mask, s.kind, viewBbox));
  out.push(mountOne(ids[1], s.afterLots, s.mask, s.kind, viewBbox));
  requestAnimationFrame(() => {
    for (const m of out) {
      try { m?.resize?.(); } catch { /* */ }
    }
  });
  setTimeout(() => {
    for (const m of out) {
      try { m?.resize?.(); } catch { /* */ }
    }
  }, 60);
  return out.filter(Boolean);
}

export { isMapLibreEngine };
