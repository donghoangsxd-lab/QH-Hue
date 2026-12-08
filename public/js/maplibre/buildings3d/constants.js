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
 * Bốn nhóm màu theo thuộc tính `c` (0–3) — cùng bảng GBA_FLOOR_COLORS / VOLUME_FILL.
 * Leaflet 2D dùng GBA_FLOOR_COLORS; deck.gl 3D dùng VOLUME_FILL tương đương.
 */
export const FLOOR_COLORS = ['#ffedd5', '#fdba74', '#ea580c', '#9a3412'];

/** Dấu chân bổ sung (`thieu`) — MISSING_FILL trong bldgMissing.js. */
export const MISSING_COLOR = '#94a3b8';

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
