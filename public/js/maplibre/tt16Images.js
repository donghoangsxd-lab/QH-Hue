// Sprite TT16 từ định nghĩa hiện có (hatchTileCanvas) — không đoán màu/hướng.

import {
  TT16_STYLES,
  hatchTileCanvas,
  tt16FillColor,
  tt16HatchColor,
  landPatternKey,
  tt16MatchTokens,
  TYPE_CODE_PATTERN
} from '../tt16Symbols.js';

export const IMAGE_PREFIX = 'tt16-';

export function imageIdForKey(key) {
  return `${IMAGE_PREFIX}${key}`;
}

/** Đăng ký mọi khóa TT16 có pattern; thiếu/ lỗi ảnh → bỏ qua (lớp dùng màu fallback). */
export function registerTt16Images(map) {
  const registered = new Set();
  const missing = [];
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
  return ['upcase', ['coalesce', ['get', 'l'], '']];
}

function layerRawExpr() {
  return ['coalesce', ['get', 'l'], ''];
}

/** Case theo hậu tố «→ VH» / từ khóa tự do (cùng tinh thần landPatternKey, thu hẹp cho biểu thức GL). */
function freeTextColorCases(outputForKey) {
  const cases = [];
  for (const [code, key] of Object.entries(TYPE_CODE_PATTERN)) {
    if (!TT16_STYLES[key]) continue;
    const out = outputForKey(key);
    cases.push(['in', `→ ${code}`, layerRawExpr()], out);
    cases.push(['in', `→ ${code}`, layerTokenExpr()], out);
  }
  // Từ khóa thường gặp trên tile QHPK Huế (đã fold trong Leaflet; ở đây kiểm chuỗi gốc).
  // Khớp chuỗi gốc có dấu (tile QHPK/QHCT Huế) + bản không dấu thường gặp.
  const keywords = [
    ['lang xom', 'O-LX'], ['làng xóm', 'O-LX'],
    ['nhom nha', 'O-NO'], ['nhóm nhà', 'O-NO'], ['đất ở', 'O-NO'],
    ['hon hop', 'O-HH'], ['hỗn hợp', 'O-HH'],
    ['cay xanh', '1-CV'], ['cây xanh', '1-CV'],
    ['giao thong', 'GT'], ['giao thông', 'GT'],
    ['mat nuoc', 'HO'], ['mặt nước', 'HO'],
    ['cong vien', '1-CV'], ['công viên', '1-CV'],
    ['truong', '4-TH'], ['trường', '4-TH'],
    ['van hoa', '8-VH'], ['văn hóa', '8-VH'],
    ['y te', '7-YT'], ['y tế', '7-YT'],
    ['du lich', 'DL'], ['du lịch', 'DL'],
    ['cong nghiep', 'SX-CN'], ['công nghiệp', 'SX-CN'],
    ['dich vu', '9-TM'], ['dịch vụ', '9-TM'],
    ['co quan', 'CQ'], ['cơ quan', 'CQ'],
    ['nghia trang', 'NTR'], ['nghĩa trang', 'NTR']
  ];
  for (const [needle, key] of keywords) {
    if (!TT16_STYLES[key]) continue;
    cases.push(['in', needle, ['downcase', layerRawExpr()]], outputForKey(key));
  }
  return cases;
}

/** match(upcase(l)) + case hậu tố → / từ khóa → giá trị theo khóa TT16. */
export function landKeyMatchExpression(outputForKey, fallback) {
  const tokens = tt16MatchTokens();
  const matchExpr = ['match', layerTokenExpr()];
  for (const [token, key] of tokens) {
    matchExpr.push(token, outputForKey(key));
  }
  matchExpr.push(fallback);

  const cases = freeTextColorCases(outputForKey);
  if (!cases.length) return matchExpr;
  return ['case', ...cases, matchExpr];
}

export function solidColorExpression() {
  return landKeyMatchExpression(
    (key) => TT16_STYLES[key].color || '#94a3b8',
    '#94a3b8'
  );
}

export function patternImageExpression(registered) {
  const tokens = tt16MatchTokens().filter(([, key]) => registered.has(key));
  const cases = [];
  for (const [code, key] of Object.entries(TYPE_CODE_PATTERN)) {
    if (!registered.has(key)) continue;
    const id = imageIdForKey(key);
    cases.push(['in', `→ ${code}`, layerRawExpr()], id);
  }
  if (!tokens.length && !cases.length) return null;
  const matchExpr = ['match', layerTokenExpr()];
  for (const [token, key] of tokens) {
    matchExpr.push(token, imageIdForKey(key));
  }
  matchExpr.push(tokens.length ? imageIdForKey(tokens[0][1]) : imageIdForKey(Object.values(TYPE_CODE_PATTERN)[0]));
  if (!cases.length) return matchExpr;
  return ['case', ...cases, matchExpr];
}

/** Filter: có pattern (token DAT_* hoặc hậu tố → CODE đã đăng ký). */
export function hasPatternKeyFilter(registered) {
  const tokens = tt16MatchTokens()
    .filter(([, key]) => registered.has(key))
    .map(([token]) => token);
  const any = [];
  if (tokens.length) any.push(['in', layerTokenExpr(), ['literal', tokens]]);
  for (const [code, key] of Object.entries(TYPE_CODE_PATTERN)) {
    if (!registered.has(key)) continue;
    any.push(['in', `→ ${code}`, layerRawExpr()]);
  }
  if (!any.length) return false;
  if (any.length === 1) return any[0];
  return ['any', ...any];
}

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
