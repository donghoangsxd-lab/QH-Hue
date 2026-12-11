/**
 * CB-125 — z tile + URL Google vệ tinh trên MapLibre khớp Leaflet cùng khung.
 *
 * Leaflet (không detectRetina): zoom Z → tile z=Z; URL mt{s}.google.com/vt/lyrs=s&x=&y=&z= (không hl).
 * MapLibre cùng khung: zoom ≈ Z−1; tileSize 256 → coveringZoom ≈ mapZoom+1 → tile z=Z.
 * Cùng template URL (không &hl=) để Google không chọn lớp ảnh khác.
 */

/** Khớp Leaflet cùng khung — giữ 256. */
export const GOOGLE_RASTER_TILE_SIZE = 256;

/** Cùng template Leaflet `basemap.js` (lyrs=s, không hl/scale/v). */
export const GOOGLE_SAT_TILE_URLS = [
  'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
];

/**
 * z XYZ cho lưới DOM 256px (vệ tinh Google + raster gisHue) — khớp Leaflet cùng khung.
 * MapLibre zoom ≈ Leaflet−1 → tile z = floor(mapZoom)+1 (clamp zMin/zMax native).
 * @param {number} mapZoom
 * @param {{ zMin?: number, zMax?: number }} [clamp]
 */
export function googleSatTileZoom(mapZoom, clamp = {}) {
  const hi = Math.max(0, Math.min(clamp.zMax ?? 22, 22));
  const lo = Math.max(0, Math.min(clamp.zMin ?? 0, hi));
  let z = Math.floor(Number(mapZoom) + 1e-6) + 1;
  if (!Number.isFinite(z)) z = lo;
  if (z > hi) z = hi;
  if (z < lo) z = lo;
  return z;
}
