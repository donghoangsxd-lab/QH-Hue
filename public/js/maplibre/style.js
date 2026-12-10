// Style neo: basemap → planning → admin → labels → tools (§6).
// Glyph Roboto trên GCS qua Worker /gcs/maplibre/glyphs/….

import { GOOGLE_RASTER_TILE_SIZE } from './googleRasterTiles.js';

export const ANCHOR = {
  basemap: 'slot-basemap',
  planning: 'slot-planning',
  admin: 'slot-admin',
  labels: 'slot-labels',
  tools: 'slot-tools'
};

/** Glyph Roboto trên GCS qua Worker (`/gcs/maplibre/glyphs/…`). Token `{}` giữ nguyên — MapLibre tự thay. */
export function glyphsUrl() {
  return '/gcs/maplibre/glyphs/{fontstack}/{range}.pbf';
}

const EMPTY = {
  type: 'FeatureCollection',
  features: []
};

function slotLayer(id) {
  return {
    id,
    type: 'background',
    paint: { 'background-opacity': 0 },
    layout: { visibility: 'none' }
  };
}

/** Style lõi STEP 5: vệ tinh + slot neo + glyphs. Basemap đường phố gắn runtime. */
export function buildCoreStyle() {
  return {
    version: 8,
    name: 'qh-hue-maplibre-step5',
    glyphs: glyphsUrl(),
    sources: {
      'basemap-sat': {
        type: 'raster',
        tiles: [
          'https://mt0.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt1.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt2.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}',
          'https://mt3.google.com/vt/lyrs=s&hl=vi&x={x}&y={y}&z={z}'
        ],
        // 256: cùng khung với Leaflet (xem googleRasterTiles.js). Không hạ 512 / không 128 theo DPR.
        tileSize: GOOGLE_RASTER_TILE_SIZE,
        attribution: 'Ảnh &copy; Google'
      },
      'anchor-empty': {
        type: 'geojson',
        data: EMPTY
      }
    },
    layers: [
      {
        id: 'basemap-sat-fill',
        type: 'raster',
        source: 'basemap-sat',
        minzoom: 0,
        maxzoom: 22
      },
      slotLayer(ANCHOR.basemap),
      slotLayer(ANCHOR.planning),
      slotLayer(ANCHOR.admin),
      {
        id: 'core-label-sample',
        type: 'symbol',
        source: 'anchor-empty',
        layout: {
          'text-field': 'Huế',
          'text-font': ['Roboto Regular'],
          'text-size': 12,
          visibility: 'none'
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': '#0f172a',
          'text-halo-width': 1.2
        }
      },
      slotLayer(ANCHOR.labels),
      slotLayer(ANCHOR.tools)
    ]
  };
}

/** @deprecated alias STEP 1 */
export function buildPrototypeStyle() {
  return buildCoreStyle();
}
