// Phóng theo khung (Zoom Window): kéo hình chữ nhật, bản đồ phóng vừa khung đó.
// fitBounds / setZoom của Leaflet làm tròn theo zoomSnap. Tạm đặt zoomSnap = 0
// để giữ mức lẻ vừa khung (ví dụ 16,3), không nhảy lên cấp nguyên kế tiếp.

import { state } from './state.js';
import { announceTool, TOOL_START_EVENT, showToast, ico } from './utils.js';
import { setNotchZoomBlocked } from './wheelZoom.js';

export const ZOOM_WINDOW_MIN_PX = 8;

/** Mức phóng lẻ để khung `spanAt0` (pixel ở zoom 0) vừa `size`. Trả null nếu không tính được. */
export function zoomToFitBox(size, spanAt0, minZoom, maxZoom) {
  const bw = Math.abs(Number(spanAt0 && spanAt0.x) || 0);
  const bh = Math.abs(Number(spanAt0 && spanAt0.y) || 0);
  const sx = Number(size && size.x) || 0;
  const sy = Number(size && size.y) || 0;
  if (!(sx > 0) || !(sy > 0) || !(bw > 0) || !(bh > 0)) return null;
  const z = Math.min(Math.log2(sx / bw), Math.log2(sy / bh));
  if (!Number.isFinite(z)) return null;
  const min = Number.isFinite(minZoom) ? minZoom : -Infinity;
  const max = Number.isFinite(maxZoom) ? maxZoom : Infinity;
  return Math.max(min, Math.min(max, z));
}

let maps = [];
let armed = false;
let drag = null;
let swallowClick = false;

export function isZoomWindowOn() {
  return armed;
}

/** Nuốt click bản đồ khi đang chọn khung, hoặc ngay sau khi thả khung (tránh chọn phường). */
export function consumeZoomWindowClick() {
  if (armed || swallowClick) {
    swallowClick = false;
    return true;
  }
  return false;
}

function paintButton() {
  const btn = document.getElementById('btnZoomWindow');
  if (!btn) return;
  btn.classList.toggle('active', armed);
  btn.setAttribute('aria-pressed', String(armed));
  const icon = ico(armed ? 'close' : 'zoom-window');
  btn.innerHTML = btn.classList.contains('tb-menu-item') ? `${icon}Phóng theo khung` : icon;
}

function syncChrome() {
  const blockDbl = armed
    || !!state.sketchTool
    || state.activeMeasureType === 'distance'
    || state.activeMeasureType === 'area';
  maps.forEach(m => {
    m.getContainer()?.classList.toggle('zoom-window-mode', armed);
    setNotchZoomBlocked(m, armed);
    if (armed) m.dragging.disable();
    else m.dragging.enable();
    if (!m.doubleClickZoom) return;
    if (blockDbl) m.doubleClickZoom.disable();
    else m.doubleClickZoom.enable();
  });
  paintButton();
}

function clearBox(m) {
  m?.getContainer()?.querySelector(':scope > .zoom-window-box')?.remove();
}

function cancelDrag() {
  if (!drag) return;
  const { map: m, pointerId } = drag;
  clearBox(m);
  try { m.getContainer().releasePointerCapture(pointerId); } catch { /* đã thả */ }
  window.removeEventListener('pointermove', onPointerMove, true);
  window.removeEventListener('pointerup', onPointerUp, true);
  window.removeEventListener('pointercancel', onPointerUp, true);
  drag = null;
}

function setArmed(next) {
  if (armed === next) return;
  armed = next;
  if (!armed) cancelDrag();
  syncChrome();
}

export function toggleZoomWindow() {
  if (!armed) announceTool('zoom-window');
  const turningOn = !armed;
  setArmed(turningOn);
  if (turningOn) showToast('Kéo một khung trên bản đồ để phóng tới đúng phạm vi đó. Esc để hủy.');
}

function pointOf(m, e) {
  const r = m.getContainer().getBoundingClientRect();
  return L.point(e.clientX - r.left, e.clientY - r.top);
}

function paintBox(m, a, b) {
  const el = m.getContainer();
  let box = el.querySelector(':scope > .zoom-window-box');
  if (!box) {
    box = document.createElement('div');
    box.className = 'zoom-window-box';
    el.appendChild(box);
  }
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  box.style.left = `${x}px`;
  box.style.top = `${y}px`;
  box.style.width = `${Math.abs(b.x - a.x)}px`;
  box.style.height = `${Math.abs(b.y - a.y)}px`;
}

function fitWindow(m, a, b) {
  const bounds = L.latLngBounds(m.containerPointToLatLng(a), m.containerPointToLatLng(b));
  const span = m.project(bounds.getSouthEast(), 0).subtract(m.project(bounds.getNorthWest(), 0));
  const zoom = zoomToFitBox(m.getSize(), span, m.getMinZoom(), m.getMaxZoom());
  if (zoom == null) return;
  const snap = m.options.zoomSnap;
  m.options.zoomSnap = 0;
  try {
    m.setView(bounds.getCenter(), zoom, { animate: true });
  } finally {
    m.options.zoomSnap = snap;
  }
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.last = pointOf(drag.map, e);
  paintBox(drag.map, drag.start, drag.last);
}

function onPointerUp(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const { map: m, start } = drag;
  const end = pointOf(m, e);
  cancelDrag();
  const w = Math.abs(end.x - start.x);
  const h = Math.abs(end.y - start.y);
  if (w < ZOOM_WINDOW_MIN_PX || h < ZOOM_WINDOW_MIN_PX) return;
  swallowClick = true;
  setTimeout(() => { swallowClick = false; }, 400);
  fitWindow(m, start, end);
  setArmed(false);
}

function onPointerDown(m, e) {
  if (!armed || e.button !== 0) return;
  if (e.target?.closest?.('.leaflet-popup, .leaflet-control, .map-ctx-menu, .sketch-handle, .sketch-menu')) return;
  e.preventDefault();
  e.stopPropagation();
  cancelDrag();
  const start = pointOf(m, e);
  drag = { map: m, start, last: start, pointerId: e.pointerId };
  try { m.getContainer().setPointerCapture(e.pointerId); } catch { /* trình duyệt từ chối */ }
  window.addEventListener('pointermove', onPointerMove, true);
  window.addEventListener('pointerup', onPointerUp, true);
  window.addEventListener('pointercancel', onPointerUp, true);
}

function bindMap(m) {
  const el = m.getContainer();
  el.addEventListener('pointerdown', (e) => onPointerDown(m, e), true);
  el.addEventListener('contextmenu', (e) => {
    if (!armed) return;
    e.preventDefault();
    e.stopPropagation();
    setArmed(false);
  }, true);
}

export function initZoomWindow(mapList) {
  maps = (mapList || []).filter(Boolean);
  maps.forEach(bindMap);
  document.getElementById('btnZoomWindow')?.addEventListener('click', () => toggleZoomWindow());
  document.addEventListener('keydown', (e) => {
    if (!armed || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    setArmed(false);
  }, true);
  document.addEventListener(TOOL_START_EVENT, (e) => {
    if (e.detail !== 'zoom-window' && armed) setArmed(false);
  });
}
