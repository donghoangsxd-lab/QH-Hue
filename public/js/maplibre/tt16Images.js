// Sprite TT16 chỉ từ hatchTileCanvas (cùng pipeline Leaflet) — không đoán màu/hướng.

import { TT16_STYLES, hatchTileCanvas, patternDominantAxis, TT16_PATTERN_AXIS } from '../tt16Symbols.js';

export const IMAGE_PREFIX = 'tt16-';
export const EMPTY_PATTERN_ID = 'tt16-none';

export function imageIdForKey(key) {
  return `${IMAGE_PREFIX}${key}`;
}

/**
 * Đăng ký mọi khóa TT16 có pattern qua hatchTileCanvas (nền trong suốt + nét màu).
 * Hướng ô giữ nguyên từ TILES (vd. C_HH = nét dọc sau transpose Mục 04) — không xoay thêm.
 * Nền trắng do lớp `*-white` MapLibre; không nhúng màu pattern vào nền sprite.
 */
export function registerTt16Images(map) {
  const registered = new Set();
  const missing = [];
  const axisWarn = [];

  // Ảnh trống 1×1 trong suốt — fill-pattern khi chưa có / không pattern.
  if (!map.hasImage(EMPTY_PATTERN_ID)) {
    map.addImage(EMPTY_PATTERN_ID, {
      width: 1,
      height: 1,
      data: new Uint8Array([0, 0, 0, 0])
    });
  }

  const prevDpr = window.devicePixelRatio;
  try {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 1 });
  } catch { /* */ }

  for (const key of Object.keys(TT16_STYLES)) {
    const style = TT16_STYLES[key];
    if (!style?.pattern) continue;
    const expect = TT16_PATTERN_AXIS[style.pattern];
    if (expect && expect !== 'mixed') {
      const got = patternDominantAxis(style.pattern);
      if (expect === 'v' && got !== 'v') axisWarn.push(`${key}:${style.pattern} expect=v got=${got}`);
      if (expect === 'h' && got !== 'h') axisWarn.push(`${key}:${style.pattern} expect=h got=${got}`);
      if (expect === 'd' && got !== 'd') axisWarn.push(`${key}:${style.pattern} expect=d got=${got}`);
    }
    let canvas = null;
    try {
      canvas = hatchTileCanvas(key, false);
    } catch {
      missing.push(key);
      continue;
    }
    if (!canvas || !canvas.width || !canvas.height) {
      missing.push(key);
      continue;
    }
    const id = imageIdForKey(key);
    try {
      if (map.hasImage(id)) map.removeImage(id);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      // pixelRatio 1: ô pt→px đã trong hatchTileCanvas; MapLibre không xoay sprite.
      map.addImage(id, img, { pixelRatio: 1 });
      registered.add(key);
    } catch (err) {
      console.warn('[maplibre] addImage', key, err);
      missing.push(key);
    }
  }
  if (axisWarn.length) {
    console.warn('[maplibre] TT16 pattern axis lệch mẫu', axisWarn.slice(0, 12));
  }

  try {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => prevDpr });
  } catch { /* */ }

  return { registered, missing };
}
