// GBA_V: bust cache JSON dân số / nhà khi pipeline ghi đè cùng tên.
// Lô QHPK/QHC/QHCT và JSON dữ liệu dùng hash trong dataManifest.js — không dùng GBA_V/SHELL_V.
export const GBA_V = '20260325a';
/** Bust cache vỏ HTML/JS/CSS (index, app, sw). Đổi khi sửa UI/logic client. */
export const SHELL_V = '20261210ap';

/** Gắn ?v=GBA_V cho asset tĩnh (vision, QH756, GBA JSON…) — không dùng cho lô PMTiles. */
export function withAssetVersion(href, base) {
  const root = base || (typeof document !== 'undefined' ? document.baseURI : 'https://local.invalid/');
  const u = new URL(href, root);
  u.searchParams.set('v', GBA_V);
  return u.href;
}
