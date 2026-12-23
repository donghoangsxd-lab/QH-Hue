// Tăng khi đổi file nặng GBA (buildings.pmtiles, agg, bldg-hf, bldg-overrides, qh-hientrang, QHC 2045).
// Lô QHPK/QHC/QHCT và JSON dữ liệu dùng hash trong dataManifest.js — không dùng GBA_V/SHELL_V.
export const GBA_V = '20261026';
// Đối chiếu query trên index.html. Đổi khi muốn cắt URL cũ của app.js / style.css.
// Khớp tên SHELL_CACHE trong sw.js. Đổi số này chỉ bỏ cache vỏ, không xóa DATA_CACHE.
export const SHELL_V = '20261223z13';

export function withAssetVersion(href, base) {
  const root = base || (typeof document !== 'undefined' ? document.baseURI : 'https://local.invalid/');
  const u = new URL(href, root);
  u.searchParams.set('v', GBA_V);
  return u.href;
}
