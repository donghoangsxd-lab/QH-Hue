// Sprite TT16 chỉ từ hatchTileCanvas (cùng pipeline Leaflet) — không đoán màu/hướng.

import { TT16_STYLES, hatchTileCanvas, patternDominantAxis, TT16_PATTERN_AXIS } from '../tt16Symbols.js';

export const IMAGE_PREFIX = 'tt16-';
export const EMPTY_PATTERN_ID = 'tt16-none';

export function imageIdForKey(key) {
  return `${IMAGE_PREFIX}${key}`;
}

/**
 * Đăng ký sprite TT16: nền #ffffff đặc + nét hatch (cùng hatchTileCanvas).
 * Pure fill-color #ffffff trên sat WebGL không hiện; nhúng trắng vào sprite thì hiện.
 * Hướng ô giữ nguyên từ TILES (C_HH/O-HH = nét dọc) — không xoay thêm.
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
      // Nền trắng đặc dưới nét — khoảng giữa nét = #ffffff thật trên sat.
      const baked = document.createElement('canvas');
      baked.width = canvas.width;
      baked.height = canvas.height;
      const bctx = baked.getContext('2d', { willReadFrequently: true });
      bctx.fillStyle = '#ffffff';
      bctx.fillRect(0, 0, baked.width, baked.height);
      bctx.drawImage(canvas, 0, 0);
      const img = bctx.getImageData(0, 0, baked.width, baked.height);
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
