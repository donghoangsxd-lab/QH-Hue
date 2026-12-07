// Tăng khi đổi file nặng (pmtiles lô QHPK/QHC/QHCT, agg, bldg-hf, bldg-overrides, qh-hientrang, QHC 2045).
// ?v= là tên phiên bản: trình duyệt và DATA_CACHE giữ bản immutable, file mới chỉ cần tăng số này.
// Không gắn SHELL_V: bump vỏ trang không đổi URL dữ liệu, SW vẫn trả X-QH-Cache: sw.
export const GBA_V = '20261026';
// Đối chiếu query trên index.html. Đổi khi muốn cắt URL cũ của app.js / style.css.
// Khớp tên SHELL_CACHE trong sw.js. Đổi số này chỉ bỏ cache vỏ, không xóa DATA_CACHE.
export const SHELL_V = '20261207j';

export function withAssetVersion(href, base) {
  const root = base || (typeof document !== 'undefined' ? document.baseURI : 'https://local.invalid/');
  const u = new URL(href, root);
  u.searchParams.set('v', GBA_V);
  return u.href;
}
