/**
 * Đăng ký / gỡ nguồn + lớp GeoJSON và vector PMTiles cho hạ tầng.
 */

import {
  SRC,
  LAYER,
  EMPTY_FC,
  BUFFER_COLORS,
  PENDING_COLOR,
  FALLBACK_POINT,
  APARTMENT_PIN,
  INVEST_FILL,
  INVEST_LINE,
  INVEST_FILL_OPACITY,
  ISO_FILL,
  ISO_FILL_OPACITY,
  ISO_LINE,
  RADIUS_LINE,
  RADIUS_FILL,
  RADIUS_INNER_OPACITY,
  RADIUS_LINE_OPACITY,
  RADIUS_LINE_WIDTH,
  RADIUS_LINE_DASH,
  FLOOD_FILL,
  FLOOD_STROKE,
  PARCEL_FILL_OPACITY,
  PARCEL_LINE,
  COVERAGE_FILL,
  COVERAGE_OPACITY,
  FLOW_GRADIENT,
  CN_PAINT,
  INFRA_BEFORE_DEFAULT,
  HEAT_TYPE_CODES,
  HEATMAP_OPACITY
} from './constants.js';
import {
  htIconImageExpr,
  apartmentIconImageExpr,
  cnSectorIconId
} from './icons.js';

/** Symbol layout chung: đặt mọi icon (icon-allow-overlap luôn true) để queryRenderedFeatures bắt được. */
function pointSymbolLayout(iconImage, {
  minzoom = 11,
  textMinzoom = 16,
  overlapFromZoom = 15  // giữ tham số để tương thích caller, không còn dùng cho overlap
} = {}) {
  return {
    'icon-image': iconImage,
    'icon-size': 1,
    'icon-anchor': 'bottom',
    'icon-allow-overlap': true,
    'icon-optional': true,
    'icon-ignore-placement': false,
    'icon-padding': 2,
    'text-field': [
      'step', ['zoom'],
      '',
      textMinzoom, ['coalesce', ['get', 'name'], '']
    ],
    'text-size': 11,
    'text-font': ['Roboto Regular'],
    'text-anchor': 'top',
    'text-offset': [0, 0.35],
    'text-optional': true,
    'text-allow-overlap': false,
    'symbol-sort-key': ['coalesce', ['get', 'sort'], 0],
    visibility: 'none'
  };
}

function pointSymbolPaint() {
  return {
    'text-color': '#ffffff',
    'text-halo-color': '#0f172a',
    'text-halo-width': 1.25,
    'icon-opacity': 1
  };
}

function beforeOf(map, beforeId) {
  const id = beforeId || INFRA_BEFORE_DEFAULT;
  return map.getLayer(id) ? id : undefined;
}

function addLayer(map, spec, beforeId) {
  if (map.getLayer(spec.id)) return;
  map.addLayer(spec, beforeOf(map, beforeId));
}

function ensureGeoJson(map, sourceId, extra = {}) {
  if (map.getSource(sourceId)) return map.getSource(sourceId);
  map.addSource(sourceId, {
    type: 'geojson',
    data: EMPTY_FC,
    ...extra
  });
  return map.getSource(sourceId);
}

/** Match-expression màu theo properties.type (BUFFER_COLORS). */
function htColorExpr() {
  const expr = ['match', ['get', 'type']];
  for (const [code, color] of Object.entries(BUFFER_COLORS)) {
    expr.push(code, color);
  }
  expr.push(FALLBACK_POINT);
  return [
    'case',
    ['==', ['get', 'approved'], false], PENDING_COLOR,
    ['==', ['get', 'TrangThai'], false], PENDING_COLOR,
    ['==', ['downcase', ['to-string', ['get', 'TrangThai']]], 'false'], PENDING_COLOR,
    expr
  ];
}

function apartmentColorExpr() {
  return [
    'match',
    ['get', 'kind'],
    'noxh', APARTMENT_PIN.noxh,
    'thuongmai', APARTMENT_PIN.thuongmai,
    APARTMENT_PIN.thuongmai
  ];
}

/**
 * Tạo nguồn + lớp GeoJSON phân tích / điểm (chưa gồm PMTiles CN).
 * @returns {{ sourceIds: string[], layerIds: string[] }}
 */
export function ensureAnalysisLayers(map, beforeId) {
  const sourceIds = [];
  const layerIds = [];

  // Điểm HTXH — symbol icon Leaflet ./icons (approved / pending)
  ensureGeoJson(map, SRC.htPoints);
  sourceIds.push(SRC.htPoints);

  // Bản đồ nhiệt client (type heatmap) — cùng nguồn điểm; không gọi GEE.
  addLayer(map, {
    id: LAYER.heatmap,
    type: 'heatmap',
    source: SRC.htPoints,
    maxzoom: 18,
    filter: [
      'all',
      ['!=', ['get', 'approved'], false],
      ['in', ['get', 'type'], ['literal', HEAT_TYPE_CODES]]
    ],
    layout: { visibility: 'none' },
    paint: {
      'heatmap-weight': [
        'interpolate', ['linear'],
        ['coalesce', ['to-number', ['get', 'radiusM']], 300],
        0, 0,
        200, 0.35,
        500, 0.7,
        1200, 1
      ],
      'heatmap-intensity': [
        'interpolate', ['linear'], ['zoom'],
        9, 0.45,
        12, 0.85,
        15, 1.35
      ],
      'heatmap-radius': [
        'interpolate', ['linear'], ['zoom'],
        9, 10,
        12, 22,
        15, 36
      ],
      'heatmap-opacity': HEATMAP_OPACITY,
      'heatmap-color': [
        'interpolate', ['linear'], ['heatmap-density'],
        0, 'rgba(0,0,0,0)',
        0.12, '#5dade2',
        0.28, '#2ecc71',
        0.45, '#f1c40f',
        0.62, '#f39c12',
        0.78, '#e67e22',
        0.9, '#e74c3c',
        1, '#900c3f'
      ]
    }
  }, beforeId);
  layerIds.push(LAYER.heatmap);

  addLayer(map, {
    id: LAYER.htCircle,
    type: 'symbol',
    source: SRC.htPoints,
    minzoom: 11,
    filter: ['!=', ['get', 'approved'], false],
    layout: pointSymbolLayout(htIconImageExpr(), {
      minzoom: 11,
      textMinzoom: 16,
      overlapFromZoom: 15
    }),
    paint: pointSymbolPaint()
  }, beforeId);
  layerIds.push(LAYER.htCircle);

  addLayer(map, {
    id: LAYER.htPending,
    type: 'symbol',
    source: SRC.htPoints,
    minzoom: 11,
    filter: ['any',
      ['==', ['get', 'approved'], false],
      ['==', ['get', 'TrangThai'], false]
    ],
    layout: pointSymbolLayout(htIconImageExpr(), {
      minzoom: 11,
      textMinzoom: 16,
      overlapFromZoom: 14
    }),
    paint: {
      ...pointSymbolPaint(),
      'icon-opacity': 0.92
    }
  }, beforeId);
  layerIds.push(LAYER.htPending);

  // Chung cư — giọt nước apartmentLayer.js
  ensureGeoJson(map, SRC.apartment);
  sourceIds.push(SRC.apartment);
  addLayer(map, {
    id: LAYER.apartment,
    type: 'symbol',
    source: SRC.apartment,
    minzoom: 12,
    layout: pointSymbolLayout(apartmentIconImageExpr(), {
      minzoom: 12,
      textMinzoom: 16,
      overlapFromZoom: 15
    }),
    paint: pointSymbolPaint()
  }, beforeId);
  layerIds.push(LAYER.apartment);

  // Đầu tư (fill)
  ensureGeoJson(map, SRC.invest);
  sourceIds.push(SRC.invest);
  addLayer(map, {
    id: LAYER.investFill,
    type: 'fill',
    source: SRC.invest,
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], INVEST_FILL],
      'fill-opacity': INVEST_FILL_OPACITY
    }
  }, beforeId);
  addLayer(map, {
    id: LAYER.investLine,
    type: 'line',
    source: SRC.invest,
    paint: {
      'line-color': INVEST_LINE,
      'line-width': 2.5,
      'line-dasharray': [2, 1.4]
    }
  }, beforeId);
  layerIds.push(LAYER.investFill, LAYER.investLine);

  // Vòng bán kính mét (âm bản Leaflet addNegativeRing — trước slot-tools, trên lớp quy hoạch)
  ensureGeoJson(map, SRC.radius);
  sourceIds.push(SRC.radius);
  addLayer(map, {
    id: LAYER.radiusFill,
    type: 'fill',
    source: SRC.radius,
    paint: {
      'fill-color': ['coalesce', ['get', 'fill'], RADIUS_FILL],
      'fill-opacity': ['coalesce', ['get', 'fillOpacity'], RADIUS_INNER_OPACITY]
    }
  }, beforeId);
  addLayer(map, {
    id: LAYER.radiusLine,
    type: 'line',
    source: SRC.radius,
    filter: ['!=', ['get', 'role'], 'radius-outer'],
    paint: {
      'line-color': RADIUS_LINE,
      'line-width': RADIUS_LINE_WIDTH,
      'line-opacity': RADIUS_LINE_OPACITY,
      'line-dasharray': RADIUS_LINE_DASH
    }
  }, beforeId);
  layerIds.push(LAYER.radiusFill, LAYER.radiusLine);

  // Đẳng thời / vùng phục vụ
  ensureGeoJson(map, SRC.isochrone);
  sourceIds.push(SRC.isochrone);
  addLayer(map, {
    id: LAYER.isoFill,
    type: 'fill',
    source: SRC.isochrone,
    paint: {
      'fill-color': ['coalesce', ['get', 'fill'], ISO_FILL],
      'fill-opacity': ['coalesce', ['get', 'fillOpacity'], ISO_FILL_OPACITY]
    }
  }, beforeId);
  addLayer(map, {
    id: LAYER.isoLine,
    type: 'line',
    source: SRC.isochrone,
    paint: {
      'line-color': ['coalesce', ['get', 'line'], ISO_LINE],
      'line-width': 1.8,
      'line-opacity': 0.9
    }
  }, beforeId);
  layerIds.push(LAYER.isoFill, LAYER.isoLine);

  // line-gradient + lineMetrics
  if (!map.getSource(SRC.flow)) {
    map.addSource(SRC.flow, {
      type: 'geojson',
      data: EMPTY_FC,
      lineMetrics: true
    });
  }
  sourceIds.push(SRC.flow);
  addLayer(map, {
    id: LAYER.flowLine,
    type: 'line',
    source: SRC.flow,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      // ~ reach*glow Leaflet ROAD_STYLES named (2.2) + nét nổi trên vệ tinh
      'line-width': [
        'interpolate', ['linear'], ['zoom'],
        12, 2.4,
        14, 4.2,
        16, 5.5
      ],
      'line-gradient': FLOW_GRADIENT
    }
  }, beforeId);
  layerIds.push(LAYER.flowLine);

  // Lưới phủ
  ensureGeoJson(map, SRC.coverage);
  sourceIds.push(SRC.coverage);
  addLayer(map, {
    id: LAYER.coverageFill,
    type: 'fill',
    source: SRC.coverage,
    paint: {
      'fill-color': COVERAGE_FILL,
      'fill-opacity': COVERAGE_OPACITY,
      'fill-outline-color': '#0ea5e9'
    }
  }, beforeId);
  layerIds.push(LAYER.coverageFill);

  // Ngập
  ensureGeoJson(map, SRC.flood);
  sourceIds.push(SRC.flood);
  addLayer(map, {
    id: LAYER.floodDot,
    type: 'circle',
    source: SRC.flood,
    paint: {
      'circle-radius': 4,
      'circle-color': FLOOD_FILL,
      'circle-stroke-width': 1,
      'circle-stroke-color': FLOOD_STROKE
    }
  }, beforeId);
  layerIds.push(LAYER.floodDot);

  // Tô thửa
  ensureGeoJson(map, SRC.parcel);
  sourceIds.push(SRC.parcel);
  addLayer(map, {
    id: LAYER.parcelFill,
    type: 'fill',
    source: SRC.parcel,
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], ISO_FILL],
      'fill-opacity': PARCEL_FILL_OPACITY
    }
  }, beforeId);
  addLayer(map, {
    id: LAYER.parcelLine,
    type: 'line',
    source: SRC.parcel,
    paint: {
      'line-color': PARCEL_LINE,
      'line-width': 2.2,
      'line-opacity': 0.95
    }
  }, beforeId);
  layerIds.push(LAYER.parcelFill, LAYER.parcelLine);

  return { sourceIds, layerIds };
}

/**
 * Thêm một lớp chuyên ngành PMTiles (poly/line/point).
 * Lỗi addSource/addLayer → trả false (caller bỏ qua).
 */
export function addCnPmtilesLayer(map, layerId, entry, beforeId) {
  if (!entry?.url) return { ok: false, reason: 'no-url' };
  const sid = `infra-cn-${layerId}`;
  const paint = CN_PAINT[layerId] || { line: '#64748b', fill: '#94a3b8', point: '#64748b' };
  const layerIds = [];
  try {
    if (!map.getSource(sid)) {
      map.addSource(sid, {
        type: 'vector',
        url: entry.url,
        promoteId: entry.promoteId || 'id',
        minzoom: entry.minzoom ?? 8,
        maxzoom: entry.maxzoom ?? 16
      });
    }
  } catch {
    return { ok: false, reason: 'add-source-failed', sourceId: sid };
  }

  const has = (name) => (entry.sourceLayers || []).includes(name) || !entry.sourceLayers?.length;

  if (has('poly')) {
    const id = `${sid}-fill`;
    addLayer(map, {
      id,
      type: 'fill',
      source: sid,
      'source-layer': 'poly',
      paint: {
        'fill-color': paint.fill,
        'fill-opacity': 0.28
      },
      layout: { visibility: 'none' }
    }, beforeId);
    layerIds.push(id);
  }
  if (has('line')) {
    const id = `${sid}-line`;
    addLayer(map, {
      id,
      type: 'line',
      source: sid,
      'source-layer': 'line',
      paint: {
        'line-color': paint.line,
        'line-width': 1.6,
        'line-opacity': 0.85
      },
      layout: { visibility: 'none' }
    }, beforeId);
    layerIds.push(id);
  }
  if (has('point')) {
    const id = `${sid}-circle`;
    const iconId = cnSectorIconId(layerId);
    addLayer(map, {
      id,
      type: 'symbol',
      source: sid,
      'source-layer': 'point',
      minzoom: 12,
      layout: {
        ...pointSymbolLayout(iconId, {
          minzoom: 12,
          textMinzoom: 16,
          overlapFromZoom: 15
        }),
        'text-field': [
          'step', ['zoom'],
          '',
          16, ['coalesce', ['get', 'name'], ['get', 'ten'], '']
        ],
        visibility: 'none'
      },
      paint: pointSymbolPaint()
    }, beforeId);
    layerIds.push(id);
  }

  return { ok: true, sourceId: sid, layerIds };
}

/** Roads PMTiles (tuỳ chọn). */
export function addRoadsPmtiles(map, entry, beforeId) {
  if (!entry?.url) return { ok: false, reason: 'no-url' };
  const sid = 'infra-roads';
  try {
    if (!map.getSource(sid)) {
      map.addSource(sid, {
        type: 'vector',
        url: entry.url,
        promoteId: entry.promoteId || 'id',
        minzoom: entry.minzoom ?? 8,
        maxzoom: entry.maxzoom ?? 16
      });
    }
  } catch {
    return { ok: false, reason: 'add-source-failed' };
  }
  const id = 'infra-roads-line';
  addLayer(map, {
    id,
    type: 'line',
    source: sid,
    'source-layer': (entry.sourceLayers && entry.sourceLayers[0]) || 'roads',
    paint: {
      'line-color': '#94a3b8',
      'line-width': 1.1,
      'line-opacity': 0.55
    },
    layout: { visibility: 'none' }
  }, beforeId);
  return { ok: true, sourceId: sid, layerIds: [id] };
}

export function writeSource(map, sourceId, data) {
  const src = map.getSource(sourceId);
  if (!src || typeof src.setData !== 'function') return false;
  src.setData(data || EMPTY_FC);
  return true;
}

export function setLayerVisible(map, layerId, on) {
  if (!map.getLayer(layerId)) return false;
  map.setLayoutProperty(layerId, 'visibility', on ? 'visible' : 'none');
  return true;
}

export function removeInfraArtifacts(map, { sourceIds = [], layerIds = [] } = {}) {
  for (const id of [...layerIds].reverse()) {
    if (map.getLayer(id)) {
      try { map.removeLayer(id); } catch { /* */ }
    }
  }
  for (const id of sourceIds) {
    if (map.getSource(id)) {
      try { map.removeSource(id); } catch { /* */ }
    }
  }
}
