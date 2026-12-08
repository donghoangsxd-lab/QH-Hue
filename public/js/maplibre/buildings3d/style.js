/**
 * Paint / filter fill-extrusion — height=h (thiếu → tang×3.3), base=h0 cho parts;
 * màu theo `c`; ẩn mo=1 và khối gốc có ov (để parts thay).
 */

import {
  FALLBACK_HEIGHT_M,
  FLOOR_COLORS,
  LAYER,
  METERS_PER_FLOOR,
  MIN_ZOOM,
  MISSING_COLOR,
  SOURCE_ID,
  SOURCE_LAYER
} from './constants.js';

/** Chiều cao mét: h → tang×3.3 → 4 m. */
export function heightExpr() {
  return [
    'coalesce',
    ['to-number', ['get', 'h']],
    ['*', ['to-number', ['get', 'tang']], METERS_PER_FLOOR],
    FALLBACK_HEIGHT_M
  ];
}

export function baseExpr() {
  return ['coalesce', ['to-number', ['get', 'h0']], 0];
}

/** Màu theo thuộc tính `c` (0–3) — bảng FLOOR_COLORS. */
export function colorByCExpr() {
  return [
    'match',
    ['coalesce', ['to-number', ['get', 'c']], 0],
    0, FLOOR_COLORS[0],
    1, FLOOR_COLORS[1],
    2, FLOOR_COLORS[2],
    3, FLOOR_COLORS[3],
    FLOOR_COLORS[0]
  ];
}

/** Parts không có `c` — suy từ tang (cùng ngưỡng floorClassIndex). */
export function colorByTangExpr() {
  const bin = [
    'case',
    ['<=', ['coalesce', ['to-number', ['get', 'tang']], 1], 2], 0,
    ['<=', ['to-number', ['get', 'tang']], 5], 1,
    ['<=', ['to-number', ['get', 'tang']], 10], 2,
    3
  ];
  return [
    'match',
    bin,
    0, FLOOR_COLORS[0],
    1, FLOOR_COLORS[1],
    2, FLOOR_COLORS[2],
    3, FLOOR_COLORS[3],
    FLOOR_COLORS[1]
  ];
}

/**
 * Ẩn mộ (mo=1) và nhà gốc bị parts đè (có ov khác rỗng) — parity gbaLayer + pipeline.
 */
export function bldgFilter() {
  return [
    'all',
    ['!=', ['coalesce', ['to-number', ['get', 'mo']], 0], 1],
    [
      'any',
      ['!', ['has', 'ov']],
      ['==', ['to-string', ['coalesce', ['get', 'ov'], '']], '']
    ]
  ];
}

export function opacityPaint(opacity) {
  const o = Math.max(0, Math.min(1, Number(opacity) || 1));
  return o;
}

/**
 * @param {{ beforeId?: string|null, opacity?: number }} [opts]
 * @returns {object[]} định nghĩa lớp (chưa add)
 */
export function buildExtrusionLayerDefs(opts = {}) {
  const op = opacityPaint(opts.opacity == null ? 0.92 : opts.opacity);
  return [
    {
      id: LAYER.bldg,
      type: 'fill-extrusion',
      source: SOURCE_ID,
      'source-layer': SOURCE_LAYER.bldg,
      minzoom: MIN_ZOOM,
      filter: bldgFilter(),
      paint: {
        'fill-extrusion-color': colorByCExpr(),
        'fill-extrusion-height': heightExpr(),
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': op
      }
    },
    {
      id: LAYER.parts,
      type: 'fill-extrusion',
      source: SOURCE_ID,
      'source-layer': SOURCE_LAYER.parts,
      minzoom: MIN_ZOOM,
      paint: {
        'fill-extrusion-color': colorByTangExpr(),
        'fill-extrusion-height': heightExpr(),
        'fill-extrusion-base': baseExpr(),
        'fill-extrusion-opacity': op
      }
    },
    {
      id: LAYER.thieu,
      type: 'fill-extrusion',
      source: SOURCE_ID,
      'source-layer': SOURCE_LAYER.thieu,
      minzoom: MIN_ZOOM,
      paint: {
        'fill-extrusion-color': MISSING_COLOR,
        'fill-extrusion-height': FALLBACK_HEIGHT_M,
        'fill-extrusion-base': 0,
        'fill-extrusion-opacity': Math.min(op, 0.75)
      }
    }
  ];
}

export function queryLayerIds() {
  return [LAYER.bldg, LAYER.parts, LAYER.thieu];
}
