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

/** Nền khung box/callout mặc định — 50% để thấy quy hoạch bên dưới. */
export const DEFAULT_BOX_FILL = 'rgba(255,255,255,0.5)';
export const DEFAULT_BOX_OPACITY = 0.5;

/** Ngưỡng kéo chuột phải tip/box (px): dưới ngưỡng → mở menu, không dịch khung. */
export const TEXT_RIGHT_DRAG_THRESHOLD_PX = 5;

/** true khi kéo chuột phải đã vượt ngưỡng kích hoạt di chuyển khung. */
export function rightClickDragPastThreshold(dx, dy, threshold = TEXT_RIGHT_DRAG_THRESHOLD_PX) {
  return Math.hypot(+dx || 0, +dy || 0) >= threshold;
}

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
 * SVG `<path>` khép kín duy nhất cho callout (hộp bo góc + mũi nhọn liền mạch).
 * Tọa độ tuyệt đối (px). Không ghép 2 shape — một `M … Z` với fill/stroke liên tục.
 *
 * @param {{ cx: number, cy: number, halfW: number, halfH: number, tipX: number, tipY: number, radius?: number, baseHalf?: number }} opts
 * @returns {string} thuộc tính `d` của path
 */
export function buildCalloutBubblePath(opts = {}) {
  const cx = +opts.cx || 0;
  const cy = +opts.cy || 0;
  const hw = Math.max(10, +opts.halfW || 10);
  const hh = Math.max(8, +opts.halfH || 8);
  const r = Math.max(0, Math.min(+opts.radius || 8, hw - 1, hh - 1));
  let tipX = +opts.tipX;
  let tipY = +opts.tipY;
  if (!Number.isFinite(tipX) || !Number.isFinite(tipY)) {
    tipX = cx;
    tipY = cy + hh + 24;
  }
  const dx = tipX - cx;
  const dy = tipY - cy;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const edgePad = Math.max(r + 2, 4);
  const candidates = [
    { side: 'top', x: clamp(dx, -hw + edgePad, hw - edgePad), y: -hh },
    { side: 'bottom', x: clamp(dx, -hw + edgePad, hw - edgePad), y: hh },
    { side: 'left', x: -hw, y: clamp(dy, -hh + edgePad, hh - edgePad) },
    { side: 'right', x: hw, y: clamp(dy, -hh + edgePad, hh - edgePad) }
  ];
  let best = candidates[0];
  let bestD = Infinity;
  for (const c of candidates) {
    const d = (c.x - dx) ** 2 + (c.y - dy) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  const maxBase = best.side === 'top' || best.side === 'bottom'
    ? Math.max(4, hw - edgePad)
    : Math.max(4, hh - edgePad);
  const bh = Math.max(5, Math.min(+opts.baseHalf || 10, maxBase));
  let f1;
  let f2;
  if (best.side === 'top' || best.side === 'bottom') {
    const x1 = clamp(best.x - bh, -hw + edgePad, hw - edgePad);
    const x2 = clamp(best.x + bh, -hw + edgePad, hw - edgePad);
    f1 = { x: Math.min(x1, x2), y: best.y };
    f2 = { x: Math.max(x1, x2), y: best.y };
  } else {
    const y1 = clamp(best.y - bh, -hh + edgePad, hh - edgePad);
    const y2 = clamp(best.y + bh, -hh + edgePad, hh - edgePad);
    f1 = { x: best.x, y: Math.min(y1, y2) };
    f2 = { x: best.x, y: Math.max(y1, y2) };
  }
  const ax = (x) => +(cx + x).toFixed(2);
  const ay = (y) => +(cy + y).toFixed(2);
  const TX = +tipX.toFixed(2);
  const TY = +tipY.toFixed(2);
  // Clockwise rounded rect; on tip side: foot → tip → foot (không có cạnh đáy mũi nhọn).
  const parts = [];
  const move = (x, y) => { parts.push(`M ${ax(x)} ${ay(y)}`); };
  const line = (x, y) => { parts.push(`L ${ax(x)} ${ay(y)}`); };
  const arc = (x, y) => { parts.push(`A ${r} ${r} 0 0 1 ${ax(x)} ${ay(y)}`); };
  move(-hw + r, -hh);
  if (best.side === 'top') {
    line(f1.x, -hh);
    parts.push(`L ${TX} ${TY}`);
    line(f2.x, -hh);
    line(hw - r, -hh);
  } else {
    line(hw - r, -hh);
  }
  arc(hw, -hh + r);
  if (best.side === 'right') {
    line(hw, f1.y);
    parts.push(`L ${TX} ${TY}`);
    line(hw, f2.y);
    line(hw, hh - r);
  } else {
    line(hw, hh - r);
  }
  arc(hw - r, hh);
  if (best.side === 'bottom') {
    line(f2.x, hh);
    parts.push(`L ${TX} ${TY}`);
    line(f1.x, hh);
    line(-hw + r, hh);
  } else {
    line(-hw + r, hh);
  }
  arc(-hw, hh - r);
  if (best.side === 'left') {
    line(-hw, f2.y);
    parts.push(`L ${TX} ${TY}`);
    line(-hw, f1.y);
    line(-hw, -hh + r);
  } else {
    line(-hw, -hh + r);
  }
  arc(-hw + r, -hh);
  parts.push('Z');
  return parts.join(' ');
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
 * HTML chữ (+ khung box). Callout: chỉ body/hit — nền+viền+mũi do 1 SVG path liền khối vẽ ở overlay.
 */
export function textHtml(text, color, sizePx, style = {}) {
  const css = textStyleCss(style);
  const boxStyle = normalizeBoxStyle(style.boxStyle);
  const fillOp = style.boxOpacity != null ? +style.boxOpacity : DEFAULT_BOX_OPACITY;
  const fill = style.boxFill || DEFAULT_BOX_FILL;
  const body = `<div class="sketch-text-body" data-sketch-text-hit="box" style="color:${color};font-size:${sizePx}px;opacity:${style.opacity == null ? 1 : style.opacity}${css}">${
    escapeHtml(text).replace(/\n/g, '<br>')
  }</div>`;
  if (boxStyle === 'none') return body;
  // Callout: khung trong suốt — bubble SVG unified path chịu fill 50% + stroke liền mạch.
  if (boxStyle === 'callout') {
    return `<div class="sketch-text-frame sketch-text-frame--callout" data-sketch-text-hit="box" style="background:transparent;border:none;box-shadow:none;padding:4px 8px;--sketch-box-fill-op:${fillOp}">${body}</div>`;
  }
  return `<div class="sketch-text-frame sketch-text-frame--box" data-sketch-text-hit="box" style="background:${fill};opacity:1;border:1.5px solid rgba(15,23,42,0.75);border-radius:2px;box-shadow:0 1px 4px rgba(0,0,0,0.18);--sketch-box-fill-op:${fillOp}">${body}</div>`;
}
