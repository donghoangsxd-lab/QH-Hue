/**
 * CB-125 — z tile + URL Google vệ tinh trên MapLibre khớp Leaflet cùng khung.
 *
 * Leaflet (không detectRetina): zoom Z → tile z=Z; URL mt{s}.google.com/vt/lyrs=s&x=&y=&z=&scale=2.
 * MapLibre cùng khung: zoom ≈ Z−1; tileSize 256 → coveringZoom ≈ mapZoom+1 → tile z=Z.
 * &scale=2 trả JPEG/PNG 512×512; tileSize 256 → mật độ 2× trong 256 CSS px (sắc nét như Google Maps web).
 * maxzoom native 21: z=22&scale=2 → HTTP 404; MapLibre/Leaflet overzoom ô z21 tại map zoom 22.
 */

/** Khớp Leaflet cùng khung — giữ 256 (ô ảnh 512×512 hiển thị ở mật độ 2×). */
export const GOOGLE_RASTER_TILE_SIZE = 256;

/** Trần z native Google vt &scale=2 (z22+scale=2 → 404). */
export const GOOGLE_SAT_MAX_ZOOM = 21;

/** Cùng template Leaflet `basemap.js` (lyrs=s, scale=2, không hl). */
export const GOOGLE_SAT_TILE_URLS = [
  'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}&scale=2',
  'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}&scale=2',
  'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}&scale=2',
  'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}&scale=2'
];

/**
 * z XYZ cho lưới DOM 256px (vệ tinh Google + raster gisHue) — khớp Leaflet cùng khung.
 * MapLibre zoom ≈ Leaflet−1 → tile z = floor(mapZoom)+1 (clamp zMin/zMax native).
 * @param {number} mapZoom
 * @param {{ zMin?: number, zMax?: number }} [clamp]
 */
export function googleSatTileZoom(mapZoom, clamp = {}) {
  const hi = Math.max(0, Math.min(clamp.zMax ?? GOOGLE_SAT_MAX_ZOOM, GOOGLE_SAT_MAX_ZOOM));
  const lo = Math.max(0, Math.min(clamp.zMin ?? 0, hi));
  let z = Math.floor(Number(mapZoom) + 1e-6) + 1;
  if (!Number.isFinite(z)) z = lo;
  if (z > hi) z = hi;
  if (z < lo) z = lo;
  return z;
}
