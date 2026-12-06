// Kéo bản đồ rồi thả không được tính là click (chọn lô, đồ án, thửa, điểm).
// Ngưỡng dịch: chuột > 5 px, cảm ứng > 10 px. dragstart luôn là kéo.
// movestart chỉ tính khi ngón/chuột còn giữ: flyTo, bánh xe và double-click zoom
// bắn movestart sau khi đã nhả, không được nuốt click kế tiếp.

import { consumeZoomWindowClick } from './zoomWindow.js';

export const MAP_DRAG_MOUSE_PX = 5;
export const MAP_DRAG_TOUCH_PX = 10;

const SURFACE_SKIP = '.leaflet-control, .leaflet-popup, .map-ctx-menu, .cad-card, .invest-card, .sketch-menu, .sketch-popup';

export function createMapGesture() {
  let tracking = null;
  let suppress = false;
  let downAt = 0;

  return {
    pointerDown(p) {
      if (p && p.isPrimary === false) return;
      suppress = false;
      tracking = null;
      const type = (p && p.pointerType) || 'mouse';
      const button = p && p.button != null ? p.button : 0;
      const onMap = !p || p.onMap !== false;
      downAt = p && p.time != null ? p.time : 0;
      if (!onMap) return;
      if (type === 'mouse' && button !== 0) return;
      tracking = {
        x: Number(p && p.x) || 0,
        y: Number(p && p.y) || 0,
        touch: type === 'touch',
        t: downAt,
        id: p ? p.pointerId : undefined
      };
    },
    pointerMove(p) {
      if (!tracking || !p) return;
      if (tracking.id != null && p.pointerId != null && p.pointerId !== tracking.id) return;
      const dx = (Number(p.x) || 0) - tracking.x;
      const dy = (Number(p.y) || 0) - tracking.y;
      const slop = tracking.touch ? MAP_DRAG_TOUCH_PX : MAP_DRAG_MOUSE_PX;
      if (dx * dx + dy * dy > slop * slop) suppress = true;
    },
    pointerUp(p) {
      if (!tracking) return;
      if (p && tracking.id != null && p.pointerId != null && p.pointerId !== tracking.id) return;
      tracking = null;
    },
    pointerCancel(p) {
      if (tracking) suppress = true;
      this.pointerUp(p);
    },
    noteDragStart() {
      suppress = true;
    },
    noteMoveStart() {
      if (tracking) suppress = true;
    },
    isDragClick() {
      return suppress;
    },
    downAt() {
      return downAt;
    }
  };
}

const live = createMapGesture();
let hooked = false;

function onMapSurface(e) {
  const t = e.target;
  if (!t || typeof t.closest !== 'function') return false;
  if (!t.closest('.leaflet-container')) return false;
  if (t.closest(SURFACE_SKIP)) return false;
  return true;
}

function eventPoint(e) {
  return {
    x: e.clientX,
    y: e.clientY,
    pointerType: e.pointerType || 'mouse',
    button: e.button,
    isPrimary: e.isPrimary,
    pointerId: e.pointerId,
    time: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    onMap: onMapSurface(e)
  };
}

function ensureHooks() {
  if (hooked || typeof document === 'undefined') return;
  hooked = true;
  document.addEventListener('pointerdown', (e) => live.pointerDown(eventPoint(e)), true);
  document.addEventListener('pointermove', (e) => live.pointerMove(eventPoint(e)), true);
  document.addEventListener('pointerup', (e) => live.pointerUp(eventPoint(e)), true);
  document.addEventListener('pointercancel', (e) => live.pointerCancel(eventPoint(e)), true);
}

/** Gắn một lần cho mỗi bản đồ Leaflet (chính, quy hoạch, bản đồ ghép ảnh). */
export function bindMapGesture(map) {
  ensureHooks();
  if (!map || map._qhDragGuard) return;
  map._qhDragGuard = true;
  map.on('dragstart', () => live.noteDragStart());
  map.on('movestart', () => live.noteMoveStart());
  const el = map.getContainer?.();
  if (!el) return;
  // Capture trước handler của lớp và popup Leaflet: click sau kéo không tới lô / đồ án / thửa.
  el.addEventListener('click', (ev) => {
    if (!live.isDragClick()) return;
    consumeZoomWindowClick();
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);
}

/** true khi cú click vừa thả là hệ quả của một lần kéo. Giữ đến pointerdown kế tiếp. */
export function isMapDragClick() {
  return live.isDragClick();
}
