/**
 * Paint / filter fill-extrusion — height=h (thiếu → tang×3.3), base=h0 cho parts;
 * màu theo `fc` (floorClassIndex) = Leaflet deck.gl floorBin → VOLUME_FILL;
 * ẩn mo=1 và khối gốc có ov (để parts thay).
 *
 * Thuộc tính `c` trong tile là phân vị GBA cũ — không dùng tô màu tầng (gbaLayer.js).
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

/**
 * Bin tầng 0–3 từ `tang` — cùng ngưỡng floorClassIndex / floorBin (≤2 / ≤5 / ≤10).
 */
export function floorBinFromTangExpr() {
  return [
    'case',
    ['<=', ['coalesce', ['to-number', ['get', 'tang']], 1], 2], 0,
    ['<=', ['to-number', ['get', 'tang']], 5], 1,
    ['<=', ['to-number', ['get', 'tang']], 10], 2,
    3
  ];
}

/**
 * Chỉ số nhóm màu: `fc` → suy từ tang → 0.
 * Không đọc `c` (phân vị cũ ≠ nhóm tầng Leaflet).
 */
export function floorClassExpr() {
  return [
    'coalesce',
    ['to-number', ['get', 'fc']],
    floorBinFromTangExpr(),
    0
  ];
}

/** Màu theo nhóm tầng — bảng FLOOR_COLORS = GBA_FLOOR_COLORS / VOLUME_FILL. */
export function colorByFloorExpr() {
  return [
    'match',
    floorClassExpr(),
    0, FLOOR_COLORS[0],
    1, FLOOR_COLORS[1],
    2, FLOOR_COLORS[2],
    3, FLOOR_COLORS[3],
    FLOOR_COLORS[0]
  ];
}

/** @deprecated Dùng colorByFloorExpr — giữ alias để smoke/unit cũ không gãy tên. */
export function colorByCExpr() {
  return colorByFloorExpr();
}

/** Parts thường không có `fc`/`c` — suy từ tang. */
export function colorByTangExpr() {
  return [
    'match',
    floorBinFromTangExpr(),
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
        'fill-extrusion-color': colorByFloorExpr(),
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
