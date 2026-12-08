// Sprite TT16 chỉ từ hatchTileCanvas (cùng pipeline Leaflet) — không đoán.

import { TT16_STYLES, hatchTileCanvas } from '../tt16Symbols.js';

export const IMAGE_PREFIX = 'tt16-';
export const EMPTY_PATTERN_ID = 'tt16-none';

export function imageIdForKey(key) {
  return `${IMAGE_PREFIX}${key}`;
}

/** Đăng ký mọi khóa TT16 có pattern qua hatchTileCanvas; thiếu → bỏ qua. */
export function registerTt16Images(map) {
  const registered = new Set();
  const missing = [];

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
      map.addImage(id, img, { pixelRatio: 1 });
      registered.add(key);
    } catch (err) {
      console.warn('[maplibre] addImage', key, err);
      missing.push(key);
    }
  }

  try {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => prevDpr });
  } catch { /* */ }

  return { registered, missing };
}
