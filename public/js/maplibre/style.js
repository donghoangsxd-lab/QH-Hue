// Style neo: basemap → planning → admin → labels → tools.
// Glyph Roboto self-host (public/fonts); STEP 3 chuyển GCS sau duyệt owner.

export const ANCHOR = {
  basemap: 'slot-basemap',
  planning: 'slot-planning',
  admin: 'slot-admin',
  labels: 'slot-labels',
  tools: 'slot-tools'
};

// Self-host tạm trong repo; STEP 3 chuyển GCS (cần owner duyệt Class A).
// Không dùng `new URL(...{fontstack}...)` — trình duyệt encode `{}` thành %7B/%7D và MapLibre không nhận token.
export function glyphsUrl() {
  return './fonts/{fontstack}/{range}.pbf';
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

/** Style tối thiểu: nền vệ tinh Esri + slot neo + glyphs Roboto. */
export function buildPrototypeStyle() {
  return {
    version: 8,
    name: 'qh-hue-maplibre-step1',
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
        tileSize: 256,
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
        id: 'proto-label-sample',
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
