/**
 * MapLibre STEP 8 — hằng số lớp nhà 3D (fill-extrusion).
 * Màu khớp VOLUME_FILL / GBA_FLOOR_COLORS trong phanTich3d.js + gbaStats.js (không đoán).
 */

export const SOURCE_ID = 'maplibre-buildings3d';

export const LAYER = {
  bldg: 'maplibre-bldg-extrusion',
  parts: 'maplibre-bldg-parts-extrusion',
  thieu: 'maplibre-bldg-thieu-extrusion',
  hover: 'maplibre-bldg-hover'
};

export const SOURCE_LAYER = {
  bldg: 'bldg',
  parts: 'parts',
  thieu: 'thieu'
};

/** Chỉ hiện từ z15 (tile có từ z13 nhưng 3D chỉ bật gần). */
export const MIN_ZOOM = 15;

/** Tile maxzoom buildings3d (overzoom phía client). */
export const MAX_ZOOM = 16;

/**
 * Bốn nhóm tầng — khớp GBA_FLOOR_COLORS (gbaStats.js) và VOLUME_FILL hex (phanTich3d.js).
 * Tô màu theo `fc` (floorClassIndex), KHÔNG theo `c` (phân vị GBA cũ trong tile nguồn).
 * Xem bảng đối chiếu docs/maplibre-3d.md.
 */
export const FLOOR_COLORS = ['#ffedd5', '#fdba74', '#ea580c', '#9a3412'];

/** RGB + alpha deck.gl VOLUME_FILL — cùng hex FLOOR_COLORS (đối chiếu parity). */
export const VOLUME_FILL_RGBA = [
  [255, 237, 213, 235],
  [253, 186, 116, 240],
  [234, 88, 12, 242],
  [154, 52, 18, 248]
];

/** Dấu chân bổ sung (`thieu`) — MISSING_FILL trong bldgMissing.js. */
export const MISSING_COLOR = '#94a3b8';

/** Nhãn nhóm tầng (GBA_FLOOR_CLASSES). */
export const FLOOR_CLASS_LABELS = ['1–2 tầng', '3–5 tầng', '6–10 tầng', '11–50 tầng'];

/** Mét/tầng khi thiếu `h` (acceptance bước 8). */
export const METERS_PER_FLOOR = 3.3;

/** Chiều cao tối thiểu khi thiếu cả h và tang. */
export const FALLBACK_HEIGHT_M = 4;

/** Trần map WebGL đồng thời (migration §8): 1 chính + tối đa 1 phụ. */
export const MAX_WEBGL_MAPS = 2;

export const POPUP_HOST_ID = 'maplibreBldgPopup';

/** Khóa manifest: `maplibre/buildings3d.<hash12>.pmtiles`. */
export const MANIFEST_KEY_RE = /^maplibre\/buildings3d\.[0-9a-f]{12}\.pmtiles$/i;
export const LOGICAL_LAYER = 'buildings3d';
