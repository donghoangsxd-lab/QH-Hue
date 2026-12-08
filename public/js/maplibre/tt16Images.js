// Sprite TT16 từ định nghĩa hiện có (hatchTileCanvas) — không đoán màu/hướng.

import {
  TT16_STYLES,
  hatchTileCanvas,
  tt16FillColor,
  tt16HatchColor,
  landPatternKey,
  tt16MatchTokens
} from '../tt16Symbols.js';

export const IMAGE_PREFIX = 'tt16-';

export function imageIdForKey(key) {
  return `${IMAGE_PREFIX}${key}`;
}

/** Đăng ký mọi khóa TT16 có pattern; thiếu/ lỗi ảnh → bỏ qua (lớp dùng màu fallback). */
export function registerTt16Images(map) {
  const registered = new Set();
  const missing = [];
  // Sprite 1×: tránh lệch kích thước ImageData khi dpr > 1 trên headless/GPU khác nhau.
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

function layerTokenExpr() {
  // Tile `l` có thể lẫn hoa thường — upcase trước khi match token.
  return ['upcase', ['coalesce', ['get', 'l'], '']];
}

/** match(upcase(l)) → giá trị theo khóa TT16; fallback khi không khớp. */
export function landKeyMatchExpression(outputForKey, fallback) {
  const tokens = tt16MatchTokens();
  const expr = ['match', layerTokenExpr()];
  for (const [token, key] of tokens) {
    expr.push(token, outputForKey(key));
  }
  expr.push(fallback);
  return expr;
}

export function solidColorExpression() {
  return landKeyMatchExpression(
    (key) => TT16_STYLES[key].color || '#94a3b8',
    '#94a3b8'
  );
}

export function patternImageExpression(registered) {
  const tokens = tt16MatchTokens().filter(([, key]) => registered.has(key));
  if (!tokens.length) return null;
  const expr = ['match', layerTokenExpr()];
  for (const [token, key] of tokens) {
    expr.push(token, imageIdForKey(key));
  }
  // Fallback: ảnh đầu (filter phía dưới sẽ loại token không có pattern).
  expr.push(imageIdForKey(tokens[0][1]));
  return expr;
}

/** Filter: upcase(l) nằm trong token có pattern đã đăng ký. */
export function hasPatternKeyFilter(registered) {
  const tokens = tt16MatchTokens()
    .filter(([, key]) => registered.has(key))
    .map(([token]) => token);
  if (!tokens.length) return false;
  return ['in', layerTokenExpr(), ['literal', tokens]];
}

/** Resolve khóa từ props tile (cùng tinh thần qhpkTileLayer.styleOf). */
export function resolveLandKey(props = {}) {
  const layerName = String(props.l || '');
  const lotName = String(props.n || '');
  if (layerName && TT16_STYLES[layerName]) return layerName;
  return landPatternKey(layerName, lotName) || null;
}

export function colorForProps(props) {
  const key = resolveLandKey(props);
  if (key && TT16_STYLES[key]) return tt16HatchColor(key) || TT16_STYLES[key].color;
  const tone = props.c != null && String(props.c).trim() ? String(props.c).trim() : '';
  if (tone && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(tone)) return tone;
  return '#94a3b8';
}

export function fillColorForProps(props) {
  const key = resolveLandKey(props);
  if (key && TT16_STYLES[key]?.pattern) return tt16FillColor(key) || '#ffffff';
  return colorForProps(props);
}
