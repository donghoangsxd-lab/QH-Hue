// Tăng khi đổi file nặng GBA (buildings.pmtiles, agg, bldg-hf, bldg-overrides, qh-hientrang, QHC 2045).
// Lô QHPK/QHC/QHCT và JSON dữ liệu dùng hash trong dataManifest.js — không dùng GBA_V/SHELL_V.
export const GBA_V = '20261026';
// Đối chiếu query trên index.html. Đổi khi muốn cắt URL cũ của app.js / style.css.
// Khớp tên SHELL_CACHE trong sw.js. Đổi số này chỉ bỏ cache vỏ, không xóa DATA_CACHE.
export const SHELL_V = '20261223z23';

/**
 * Gắn ?v= cache-buster. Proxy /gcs/… (chuyên ngành immutable trên CF) và
 * đường dẫn chuyen-nganh dùng SHELL_V — bump shell là đủ lấy GeoJSON GCS mới.
 * Asset GBA nặng vẫn GBA_V (đổi khi pipeline ghi đè buildings.pmtiles…).
 * searchParams.set không nhân đôi ?v= nếu URL đã có.
 */
export function withAssetVersion(href, base) {
  const root = base || (typeof document !== 'undefined' ? document.baseURI : 'https://local.invalid/');
  const u = new URL(href, root);
  const path = u.pathname || '';
  const useShell = /\/gcs\//.test(path) || /chuyen-nganh/i.test(path);
  u.searchParams.set('v', useShell ? SHELL_V : GBA_V);
  return u.href;
}
