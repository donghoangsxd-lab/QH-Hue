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

/** Kiểu khung chữ phác thảo — `none` mặc định (tương thích dữ liệu cũ). */
export const BOX_STYLES = Object.freeze(['none', 'box', 'callout']);

export function cloneItems(items) {
  return JSON.parse(JSON.stringify(items || []));
}

export function clonePts(pts) {
  return (pts || []).map((p) => ({
    lat: p.lat != null ? +p.lat : +p[1],
    lng: p.lng != null ? +p.lng : +p[0]
  }));
}

/** Hệ số phóng chữ theo zoom: 2^(zoom - baseZoom). */
export function textMapScaleFactor(zoom, baseZoom) {
  const z = Number(zoom);
  const b = Number(baseZoom);
  if (!Number.isFinite(z) || !Number.isFinite(b)) return 1;
  return Math.pow(2, z - b);
}

/** Mét / pixel tại vĩ độ + zoom (Web Mercator, khớp Leaflet sketchLayer). */
export function metersPerPixelAt(lat, zoom) {
  const φ = Number(lat);
  const z = Number(zoom);
  if (!Number.isFinite(φ) || !Number.isFinite(z)) return NaN;
  return 40075016.686 * Math.cos((φ * Math.PI) / 180) / Math.pow(2, z + 8);
}

export function isTextScaleWithMap(item) {
  return !!(item && (item.scaleWithMap || item.mapLock));
}

export function normalizeBoxStyle(raw) {
  const v = String(raw || 'none').toLowerCase();
  return BOX_STYLES.includes(v) ? v : 'none';
}

/** Chuẩn hóa {lng,lat} mũi nhọn; null nếu thiếu. */
export function normalizePointerLngLat(raw, fallback) {
  if (raw && Number.isFinite(+raw.lng) && Number.isFinite(+raw.lat)) {
    return { lng: +raw.lng, lat: +raw.lat };
  }
  if (Array.isArray(raw) && raw.length >= 2) {
    const lng = +raw[0];
    const lat = +raw[1];
    if (Number.isFinite(lng) && Number.isFinite(lat)) return { lng, lat };
  }
  if (fallback && Number.isFinite(+fallback.lng) && Number.isFinite(+fallback.lat)) {
    return { lng: +fallback.lng, lat: +fallback.lat };
  }
  return null;
}

/** Mũi nhọn mặc định: lệch nhẹ về phía nam điểm neo chữ. */
export function defaultPointerLngLat(anchor, sizePx = 16) {
  const lat = +anchor.lat;
  const lng = +anchor.lng;
  const dy = Math.max(0.00008, (Number(sizePx) || 16) * 0.000012);
  return { lng, lat: lat - dy };
}

/**
 * Cỡ px trên màn hình.
 * - Tắt khóa: sizePx cố định.
 * - Bật khóa: ưu tiên heightM (Leaflet), không thì sizePx · 2^(zoom − baseZoom).
 */
export function textDisplayPx(item, zoom) {
  if (!item) return 16;
  const sizePx = Number(item.sizePx) || 16;
  if (!isTextScaleWithMap(item)) return sizePx;
  const z = Number(zoom);
  if (item.heightM > 0 && item.pts?.[0]?.lat != null && Number.isFinite(z)) {
    const mpp = metersPerPixelAt(item.pts[0].lat, z);
    if (mpp > 0) return Math.max(5, Math.round(item.heightM / mpp));
  }
  if (item.baseZoom != null && Number.isFinite(z)) {
    return Math.max(5, Math.round(sizePx * textMapScaleFactor(z, item.baseZoom)));
  }
  return sizePx;
}

/**
 * Gắn cờ khóa tỷ lệ + baseZoom/heightM khi bật.
 * @param {object} item
 * @param {boolean} on
 * @param {{ zoom?: number, lat?: number }} ctx
 */
export function applyTextMapScale(item, on, ctx = {}) {
  if (!item || item.tool !== 'text') return item;
  const locked = !!on;
  item.mapLock = locked;
  item.scaleWithMap = locked;
  if (!locked) return item;
  const zoom = Number(ctx.zoom);
  const lat = ctx.lat != null ? +ctx.lat : +item.pts?.[0]?.lat;
  const sizePx = Number(item.sizePx) || 16;
  if (Number.isFinite(zoom)) item.baseZoom = zoom;
  if (Number.isFinite(lat) && Number.isFinite(zoom)) {
    item.heightM = sizePx * metersPerPixelAt(lat, zoom);
  }
  return item;
}

/** Serialize thuộc tính chữ mở rộng (JSON / history / xuất). */
export function serializeTextExtras(item = {}) {
  const boxStyle = normalizeBoxStyle(item.boxStyle);
  const pointer = normalizePointerLngLat(item.pointerLngLat);
  const scale = isTextScaleWithMap(item);
  return {
    mapLock: scale,
    scaleWithMap: scale,
    baseZoom: item.baseZoom != null && Number.isFinite(+item.baseZoom) ? +item.baseZoom : undefined,
    heightM: item.heightM > 0 ? +item.heightM : undefined,
    boxStyle,
    pointerLngLat: pointer,
    boxFill: item.boxFill || undefined,
    boxOpacity: item.boxOpacity != null ? +item.boxOpacity : undefined
  };
}

/**
 * Phân loại chuột phải trên DOM chữ phác thảo.
 * @returns {'tip'|'box'|null}
 */
export function classifyTextRightClickTarget(target) {
  const el = target?.closest?.('[data-sketch-text-hit]');
  if (!el) return null;
  const hit = String(el.dataset.sketchTextHit || '').toLowerCase();
  if (hit === 'tip' || hit === 'box') return hit;
  return null;
}

/**
 * Đổi kiểu khung chữ đã tạo: none ↔ box ↔ callout.
 * - Sang callout: khởi tạo pointerLngLat (mũi nhọn) cạnh hộp nếu thiếu.
 * - Rời callout: gỡ pointerLngLat sạch (không để stem/tip thừa).
 * @param {object} item
 * @param {string} boxStyle
 * @param {{ pointerLngLat?: object, boxFill?: string, boxOpacity?: number }} [opts]
 */
export function applyTextBoxStyle(item, boxStyle, opts = {}) {
  if (!item || item.tool !== 'text') return item;
  const next = normalizeBoxStyle(boxStyle);
  item.boxStyle = next;
  if (next === 'callout') {
    const tip = normalizePointerLngLat(opts.pointerLngLat ?? item.pointerLngLat);
    if (tip) item.pointerLngLat = tip;
    else if (item.pts?.[0]) {
      item.pointerLngLat = defaultPointerLngLat(item.pts[0], item.sizePx);
    }
  } else {
    item.pointerLngLat = null;
  }
  if (opts.boxFill != null) item.boxFill = opts.boxFill;
  else if (next === 'none' && opts.clearFill) delete item.boxFill;
  if (opts.boxOpacity != null) item.boxOpacity = +opts.boxOpacity;
  else if (next === 'none' && opts.clearFill) delete item.boxOpacity;
  return item;
}

/**
 * Cập nhật kéo khung: tip = chỉ mũi nhọn; box = dịch hộp chữ (giữ tip callout).
 * @returns {object|null} item đã sửa
 */
export function applyTextFrameDrag(item, mode, lngLat) {
  if (!item || item.tool !== 'text' || !lngLat) return null;
  const ll = { lng: +lngLat.lng, lat: +lngLat.lat };
  if (!Number.isFinite(ll.lng) || !Number.isFinite(ll.lat)) return null;
  if (mode === 'tip') {
    item.pointerLngLat = ll;
    if (normalizeBoxStyle(item.boxStyle) === 'none') item.boxStyle = 'callout';
    return item;
  }
  if (mode === 'box') {
    const prev = item.pts?.[0];
    item.pts = [ll];
    // Callout: mũi nhọn giữ nguyên chỉ địa điểm cũ trong lúc hộp trượt.
    if (normalizeBoxStyle(item.boxStyle) === 'callout' && !item.pointerLngLat && prev) {
      item.pointerLngLat = { lng: +prev.lng, lat: +prev.lat };
    }
    return item;
  }
  return null;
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
  opacity = 1,
  mapLock = false,
  scaleWithMap = false,
  baseZoom = undefined,
  heightM = undefined,
  boxStyle = 'none',
  pointerLngLat = null,
  boxFill = undefined,
  boxOpacity = undefined
}) {
  const scale = !!(scaleWithMap || mapLock);
  const style = normalizeBoxStyle(boxStyle);
  const anchor = { lng: +lng, lat: +lat };
  let tip = normalizePointerLngLat(pointerLngLat);
  if (style === 'callout' && !tip) tip = defaultPointerLngLat(anchor, sizePx);
  const item = {
    id,
    tool: 'text',
    kind: 'sketch',
    pts: [anchor],
    text: String(text || ''),
    color,
    sizePx: Number(sizePx) || 16,
    bold: !!bold,
    italic: !!italic,
    underline: !!underline,
    opacity: opacity == null ? 1 : +opacity,
    weight: 3,
    dash: false,
    mapLock: scale,
    scaleWithMap: scale,
    boxStyle: style,
    pointerLngLat: tip
  };
  if (baseZoom != null && Number.isFinite(+baseZoom)) item.baseZoom = +baseZoom;
  if (heightM > 0) item.heightM = +heightM;
  if (boxFill) item.boxFill = boxFill;
  if (boxOpacity != null) item.boxOpacity = +boxOpacity;
  return item;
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
    if (style.mapLock != null || style.scaleWithMap != null) {
      applyTextMapScale(item, style.scaleWithMap ?? style.mapLock, {
        zoom: style.baseZoom ?? item.baseZoom,
        lat: item.pts?.[0]?.lat
      });
      if (style.baseZoom != null) item.baseZoom = +style.baseZoom;
      if (style.heightM > 0) item.heightM = +style.heightM;
    }
    if (style.boxStyle != null) {
      applyTextBoxStyle(item, style.boxStyle, style);
    } else {
      if (style.pointerLngLat !== undefined) {
        item.pointerLngLat = normalizePointerLngLat(style.pointerLngLat);
      }
      if (style.boxFill != null) item.boxFill = style.boxFill;
      if (style.boxOpacity != null) item.boxOpacity = +style.boxOpacity;
    }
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

/**
 * HTML chữ (+ khung box/callout). Callout stem/tip gắn thêm ở textOverlay theo pixel.
 */
export function textHtml(text, color, sizePx, style = {}) {
  const css = textStyleCss(style);
  const boxStyle = normalizeBoxStyle(style.boxStyle);
  const fill = style.boxFill || 'rgba(255,255,255,0.92)';
  const fillOp = style.boxOpacity != null ? +style.boxOpacity : 0.92;
  const body = `<div class="sketch-text-body" data-sketch-text-hit="box" style="color:${color};font-size:${sizePx}px;opacity:${style.opacity == null ? 1 : style.opacity}${css}">${
    escapeHtml(text).replace(/\n/g, '<br>')
  }</div>`;
  if (boxStyle === 'none') return body;
  const radius = boxStyle === 'callout' ? '8px' : '2px';
  return `<div class="sketch-text-frame sketch-text-frame--${boxStyle}" data-sketch-text-hit="box" style="background:${fill};opacity:1;border:1.5px solid rgba(15,23,42,0.75);border-radius:${radius};box-shadow:0 1px 4px rgba(0,0,0,0.18);--sketch-box-fill-op:${fillOp}">${body}</div>`;
}
