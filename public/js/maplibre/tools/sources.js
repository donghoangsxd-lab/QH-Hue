/**
 * Nguồn GeoJSON + lớp vẽ/đo — chèn trước slot-tools (§6).
 * Cập nhật bằng setData; nếu runtime có updateData thì dùng cho diff nhỏ.
 */
import {
  SRC,
  LAYER,
  TOOLS_SLOT,
  EMPTY_FC,
  DEFAULT_SKETCH_COLOR,
  MEASURE_COLOR,
  HOUSE_COLOR,
  HANDLE_COLOR,
  SNAP_COLOR
} from './constants.js';

function beforeId(map) {
  return map.getLayer(TOOLS_SLOT) ? TOOLS_SLOT : undefined;
}

function addSrc(map, id) {
  if (map.getSource(id)) return;
  map.addSource(id, {
    type: 'geojson',
    data: EMPTY_FC,
    promoteId: 'id'
  });
}

function addLayer(map, spec) {
  if (map.getLayer(spec.id)) return;
  map.addLayer(spec, beforeId(map));
}

const lineWidthExpr = [
  '+',
  ['coalesce', ['get', 'weight'], 3],
  ['case', ['==', ['get', 'selected'], true], 1, 0]
];

const lineOpacityExpr = ['coalesce', ['get', 'opacity'], 0.95];

/** Đăng ký nguồn + lớp công cụ lên map (idempotent). */
export function ensureToolLayers(map) {
  addSrc(map, SRC.features);
  addSrc(map, SRC.draft);
  addSrc(map, SRC.handles);
  addSrc(map, SRC.snap);

  addLayer(map, {
    id: LAYER.fill,
    type: 'fill',
    source: SRC.features,
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], DEFAULT_SKETCH_COLOR],
      'fill-opacity': [
        '*',
        ['coalesce', ['get', 'opacity'], 1],
        ['case',
          ['==', ['get', 'kind'], 'house'], 0.35,
          ['==', ['get', 'selected'], true], 0.32,
          ['==', ['get', 'hovered'], true], 0.26,
          0.22]
      ]
    }
  });

  // Halo: chọn = trắng đậm; hover = cùng motif hệ thống (rgba 0.45 / ~4px); mặc định = quầng tối nhẹ.
  addLayer(map, {
    id: LAYER.lineHalo,
    type: 'line',
    source: SRC.features,
    filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
    paint: {
      'line-color': [
        'case',
        ['==', ['get', 'selected'], true], '#ffffff',
        ['==', ['get', 'hovered'], true], 'rgba(255,255,255,0.45)',
        ['coalesce', ['get', 'color'], DEFAULT_SKETCH_COLOR]
      ],
      'line-width': [
        'case',
        ['==', ['get', 'hovered'], true], 4,
        [
          '+',
          ['coalesce', ['get', 'weight'], 3],
          ['case',
            ['==', ['get', 'selected'], true], 4,
            2]
        ]
      ],
      'line-opacity': [
        'case',
        ['==', ['get', 'selected'], true], 0.85,
        ['==', ['get', 'hovered'], true], 0.45,
        0.38
      ]
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' }
  });

  addLayer(map, {
    id: LAYER.line,
    type: 'line',
    source: SRC.features,
    filter: [
      'all',
      ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
      ['!', ['to-boolean', ['get', 'dash']]]
    ],
    paint: {
      'line-color': ['coalesce', ['get', 'color'], DEFAULT_SKETCH_COLOR],
      'line-width': lineWidthExpr,
      'line-opacity': lineOpacityExpr
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' }
  });

  // Nét đứt — lớp riêng (MapLibre không data-drive dasharray ổn định trên mọi bản).
  addLayer(map, {
    id: LAYER.lineDash,
    type: 'line',
    source: SRC.features,
    filter: [
      'all',
      ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
      ['to-boolean', ['get', 'dash']]
    ],
    paint: {
      'line-color': ['coalesce', ['get', 'color'], DEFAULT_SKETCH_COLOR],
      'line-width': lineWidthExpr,
      'line-opacity': lineOpacityExpr,
      'line-dasharray': [2.2, 1.6]
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' }
  });

  addLayer(map, {
    id: LAYER.point,
    type: 'circle',
    source: SRC.features,
    filter: [
      'all',
      ['==', ['geometry-type'], 'Point'],
      ['!=', ['get', 'tool'], 'text']
    ],
    paint: {
      'circle-radius': [
        'case',
        ['==', ['get', 'selected'], true], 8,
        ['==', ['get', 'hovered'], true], 5,
        6
      ],
      'circle-color': [
        'case',
        ['==', ['get', 'hovered'], true], 'rgba(255,255,255,0)',
        ['coalesce', ['get', 'color'], DEFAULT_SKETCH_COLOR]
      ],
      'circle-opacity': ['coalesce', ['get', 'opacity'], 1],
      'circle-stroke-width': [
        'case',
        ['==', ['get', 'selected'], true], 3,
        ['==', ['get', 'hovered'], true], 1.8,
        2
      ],
      'circle-stroke-color': [
        'case',
        ['==', ['get', 'selected'], true], '#ffffff',
        ['==', ['get', 'hovered'], true], '#ffffff',
        '#020617'
      ]
    }
  });

  addLayer(map, {
    id: LAYER.draftFill,
    type: 'fill',
    source: SRC.draft,
    filter: ['==', ['geometry-type'], 'Polygon'],
    paint: {
      'fill-color': ['coalesce', ['get', 'color'], MEASURE_COLOR],
      'fill-opacity': 0.18
    }
  });

  addLayer(map, {
    id: LAYER.draftLine,
    type: 'line',
    source: SRC.draft,
    filter: ['in', ['geometry-type'], ['literal', ['LineString', 'Polygon']]],
    paint: {
      'line-color': ['coalesce', ['get', 'color'], MEASURE_COLOR],
      'line-width': 3,
      'line-opacity': 0.95,
      'line-dasharray': ['literal', [1.5, 1.5]]
    },
    layout: { 'line-cap': 'round', 'line-join': 'round' }
  });

  addLayer(map, {
    id: LAYER.draftPoint,
    type: 'circle',
    source: SRC.draft,
    filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': 5,
      'circle-color': '#fff',
      'circle-stroke-width': 2,
      'circle-stroke-color': ['coalesce', ['get', 'color'], MEASURE_COLOR]
    }
  });

  addLayer(map, {
    id: LAYER.handle,
    type: 'circle',
    source: SRC.handles,
    filter: ['==', ['get', 'role'], 'vertex'],
    paint: {
      'circle-radius': 7,
      'circle-color': HANDLE_COLOR,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#0f172a'
    }
  });

  addLayer(map, {
    id: LAYER.handleMid,
    type: 'circle',
    source: SRC.handles,
    filter: ['==', ['get', 'role'], 'mid'],
    paint: {
      'circle-radius': 5,
      'circle-color': '#94a3b8',
      'circle-stroke-width': 1.5,
      'circle-stroke-color': '#0f172a'
    }
  });

  addLayer(map, {
    id: LAYER.snap,
    type: 'circle',
    source: SRC.snap,
    paint: {
      'circle-radius': 8,
      'circle-color': SNAP_COLOR,
      'circle-opacity': 0.9,
      'circle-stroke-width': 2,
      'circle-stroke-color': '#14532d'
    }
  });

  return {
    sources: { ...SRC },
    layers: { ...LAYER },
    houseColor: HOUSE_COLOR
  };
}

/**
 * Ghi FeatureCollection vào nguồn. Ưu tiên updateData nếu có (MapLibre ≥4),
 * không thì setData.
 */
export function writeSource(map, sourceId, fc, { preferUpdate = false } = {}) {
  const src = map.getSource(sourceId);
  if (!src) return false;
  const data = fc || EMPTY_FC;
  if (preferUpdate && typeof src.updateData === 'function' && data.type === 'FeatureCollection') {
    try {
      src.updateData({ add: data.features });
      return true;
    } catch {
      /* fallback setData */
    }
  }
  src.setData(data);
  return true;
}

export function clearSource(map, sourceId) {
  return writeSource(map, sourceId, EMPTY_FC);
}

export function removeToolLayers(map) {
  for (const id of Object.values(LAYER)) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  for (const id of Object.values(SRC)) {
    if (map.getSource(id)) map.removeSource(id);
  }
}
