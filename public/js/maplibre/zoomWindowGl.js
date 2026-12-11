// Phóng theo khung trên MapLibre — nút #btnZoomWindow (parity zoom-window).

import { announceTool, showToast, ico } from '../utils.js';

let mapRef = null;
let armed = false;
let drag = null;

function paintButton() {
  const btn = document.getElementById('btnZoomWindow');
  if (!btn) return;
  btn.classList.toggle('active', armed);
  btn.setAttribute('aria-pressed', String(armed));
  try {
    const icon = ico(armed ? 'close' : 'zoom-window');
    // Trong menu «Khung nhìn» giữ nhãn chữ; cột nút vuông chỉ icon.
    btn.innerHTML = btn.classList.contains('tb-menu-item') ? `${icon}Phóng theo khung` : icon;
  } catch { /* icon sprite có thể thiếu trên shell tối giản */ }
}

function clearBox() {
  document.querySelector('#map > .zoom-window-box')?.remove();
}

function setArmed(next) {
  armed = next;
  if (!armed) {
    clearBox();
    drag = null;
  }
  const canvas = mapRef?.getCanvas?.();
  if (canvas) canvas.style.cursor = armed ? 'crosshair' : '';
  mapRef?.getContainer()?.classList.toggle('zoom-window-mode', armed);
  if (mapRef) {
    if (armed) mapRef.dragPan.disable();
    else mapRef.dragPan.enable();
  }
  paintButton();
}

export function isZoomWindowGlOn() {
  return armed;
}

export function toggleZoomWindowGl() {
  if (!armed) announceTool?.('zoom-window');
  setArmed(!armed);
  if (armed) showToast?.('Kéo một khung trên bản đồ để phóng tới đúng phạm vi đó. Esc để hủy.');
}

function onPointerDown(e) {
  if (!armed || !mapRef || e.button !== 0) return;
  e.preventDefault();
  clearBox();
  const box = document.createElement('div');
  box.className = 'zoom-window-box';
  box.style.cssText = 'position:absolute;border:2px solid #38bdf8;background:rgba(56,189,248,.15);pointer-events:none;z-index:40';
  mapRef.getContainer().appendChild(box);
  const r = mapRef.getContainer().getBoundingClientRect();
  drag = {
    x0: e.clientX - r.left,
    y0: e.clientY - r.top,
    box
  };
}

function onPointerMove(e) {
  if (!drag || !mapRef) return;
  const r = mapRef.getContainer().getBoundingClientRect();
  const x1 = e.clientX - r.left;
  const y1 = e.clientY - r.top;
  const left = Math.min(drag.x0, x1);
  const top = Math.min(drag.y0, y1);
  const w = Math.abs(x1 - drag.x0);
  const h = Math.abs(y1 - drag.y0);
  Object.assign(drag.box.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${w}px`,
    height: `${h}px`
  });
}

function onPointerUp(e) {
  if (!drag || !mapRef) return;
  const r = mapRef.getContainer().getBoundingClientRect();
  const x1 = e.clientX - r.left;
  const y1 = e.clientY - r.top;
  const x0 = drag.x0;
  const y0 = drag.y0;
  clearBox();
  drag = null;
  if (Math.abs(x1 - x0) < 8 || Math.abs(y1 - y0) < 8) return;
  const sw = mapRef.unproject([Math.min(x0, x1), Math.max(y0, y1)]);
  const ne = mapRef.unproject([Math.max(x0, x1), Math.min(y0, y1)]);
  mapRef.fitBounds([[sw.lng, sw.lat], [ne.lng, ne.lat]], { padding: 24, duration: 400 });
  setArmed(false);
}

function onKey(e) {
  if (e.key === 'Escape' && armed) setArmed(false);
}

export function initZoomWindowGl(map) {
  mapRef = map;
  const btn = document.getElementById('btnZoomWindow');
  btn?.addEventListener('click', () => toggleZoomWindowGl());
  const el = map.getContainer();
  el.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('keydown', onKey);
  paintButton();
}
