/**
 * CB-125 — z tile Google vệ tinh trên MapLibre.
 *
 * Leaflet (không detectRetina cho Google): cùng khung fitBounds → zoom số Z, xin tile z=Z.
 * MapLibre: cùng khung → zoom số ≈ Z−1 (world 512px vs Leaflet 256px).
 * Nguồn raster tileSize 256 → coveringZoom ≈ mapZoom+1 → xin đúng z=Z như Leaflet.
 * tileSize 512 → xin z=mapZoom (thấp hơn Leaflet, dễ mây hơn).
 * tileSize 128 → xin z=mapZoom+2 (cao hơn Leaflet; không dùng).
 *
 * Đo DPR 1/2 viewport 1366×768: Leaflet không tăng z theo DPR; giả thuyết detectRetina sai với Google hiện tại.
 */

/** Khớp Leaflet cùng khung — giữ 256, không đổi 128/512. */
export const GOOGLE_RASTER_TILE_SIZE = 256;

/**
 * z XYZ cho lưới DOM vệ tinh (qhcRasterOverlay) — cùng quy ước basemap-sat tileSize 256.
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
