/**
 * Logic thuần phác thảo MapLibre — lịch sử undo/redo, chữ, kiểu nét.
 * Không phụ thuộc MapLibre map (unit test được).
 */

export const HISTORY_MAX = 20;
export const TEXT_SIZES = Object.freeze([
  { v: 12, label: 'Nhỏ' },
  { v: 16, label: 'Vừa' },
  { v: 22, label: 'Lớn' },
  { v: 30, label: 'Rất lớn' }
]);

export function cloneItems(items) {
  return JSON.parse(JSON.stringify(items || []));
}

export function clonePts(pts) {
  return (pts || []).map((p) => ({
    lat: p.lat != null ? +p.lat : +p[1],
    lng: p.lng != null ? +p.lng : +p[0]
  }));
}

export function makeTextItem({
  id,
  lng,
  lat,
  text,
  color = '#22d3ee',
  sizePx = 16,
  bold = false,
  italic = false,
  underline = false,
  opacity = 1
}) {
  return {
    id,
    tool: 'text',
    kind: 'sketch',
    pts: [{ lng: +lng, lat: +lat }],
    text: String(text || ''),
    color,
    sizePx: Number(sizePx) || 16,
    bold: !!bold,
    italic: !!italic,
    underline: !!underline,
    opacity: opacity == null ? 1 : +opacity,
    weight: 3,
    dash: false
  };
}

export function translatePts(pts, dLng, dLat) {
  return clonePts(pts).map((p) => ({ lat: p.lat + dLat, lng: p.lng + dLng }));
}

export function applyItemStyle(item, style = {}) {
  if (!item) return item;
  if (style.color != null) item.color = style.color;
  if (style.weight != null && item.tool !== 'text') item.weight = Number(style.weight) || item.weight;
  if (style.dash != null && item.tool !== 'text') item.dash = !!style.dash;
  if (style.opacity != null) item.opacity = Math.max(0, Math.min(1, +style.opacity));
  if (item.tool === 'text') {
    if (style.sizePx != null) item.sizePx = Number(style.sizePx) || item.sizePx;
    if (style.bold != null) item.bold = !!style.bold;
    if (style.italic != null) item.italic = !!style.italic;
    if (style.underline != null) item.underline = !!style.underline;
    if (style.text != null) item.text = String(style.text);
  }
  return item;
}

export function deleteItemById(items, id) {
  return (items || []).filter((it) => it.id !== id);
}

export function createHistory(max = HISTORY_MAX) {
  let undoStack = [];
  let redoStack = [];
  return {
    record(items) {
      undoStack.push(cloneItems(items));
      if (undoStack.length > max) undoStack.shift();
      redoStack = [];
    },
    canUndo() { return undoStack.length > 0; },
    canRedo() { return redoStack.length > 0; },
    undo(current) {
      if (!undoStack.length) return null;
      redoStack.push(cloneItems(current));
      return undoStack.pop();
    },
    redo(current) {
      if (!redoStack.length) return null;
      undoStack.push(cloneItems(current));
      return redoStack.pop();
    },
    clear() {
      undoStack = [];
      redoStack = [];
    }
  };
}

export function textStyleCss(style = {}) {
  const parts = [];
  if (style.bold) parts.push('font-weight:700');
  else parts.push('font-weight:400');
  if (style.italic) parts.push('font-style:italic');
  if (style.underline) parts.push('text-decoration:underline');
  return parts.length ? `;${parts.join(';')}` : '';
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function textHtml(text, color, sizePx, style = {}) {
  const css = textStyleCss(style);
  return `<div class="sketch-text-body" style="color:${color};font-size:${sizePx}px;opacity:${style.opacity == null ? 1 : style.opacity}${css}">${
    escapeHtml(text).replace(/\n/g, '<br>')
  }</div>`;
}
