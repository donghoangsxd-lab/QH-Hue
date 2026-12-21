/**
 * Nút 2D/3D trên cột công cụ bên phải (MapLibre).
 * 2D → nhãn «3D» (Bật chế độ xem 3D); 3D → nhãn «2D», active (Quay lại chế độ 2D (Esc)).
 * Dùng chung cờ window.__maplibreBuildings3d.pitchMode với lớp nhà 3D (wireBoot / gbaFootprintGl).
 */
const BTN_ID = 'btnToggle2d3d';
const PITCH_3D = 60;
const TILT_EPS = 1;

function slot() {
  return window.__maplibreBuildings3d || (window.__maplibreBuildings3d = {});
}

function glMap() {
  return window.__maplibreProto?.map || slot().map || null;
}

function b3dApi() {
  return slot().api || window.__maplibreProto?.buildings3d || null;
}

function isLeaflet() {
  return window.__qhMapEngine === 'leaflet';
}

/** Đang ở 3D: đã bật bằng nút, hoặc người dùng tự kéo nghiêng bản đồ. */
export function is3dOn() {
  const s = slot();
  if (s.pitchMode) return true;
  const map = glMap();
  return !!map && (map.getPitch?.() || 0) > TILT_EPS;
}

export function syncToggle2d3dButton() {
  const btn = document.getElementById(BTN_ID);
  if (!btn) return;
  const on = is3dOn();
  const label = btn.querySelector('.tb-2d3d-label');
  if (label) label.textContent = on ? '2D' : '3D';
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
  const tip = on ? 'Quay lại chế độ 2D (Esc)' : 'Bật chế độ xem 3D';
  btn.title = tip;
  btn.setAttribute('aria-label', tip);
}

export function enter3d() {
  const map = glMap();
  if (!map) return false;
  const s = slot();
  if (!s.pitchMode) s.gbaWasChecked = !!document.getElementById('chk_gba')?.checked;
  s.pitchMode = true;
  const ease = { pitch: PITCH_3D, duration: 600 };
  if ((map.getZoom?.() || 0) < 15) ease.zoom = 15;
  try { map.easeTo(ease); } catch { /* */ }
  try { b3dApi()?.show?.(); } catch { /* */ }
  syncToggle2d3dButton();
  return true;
}

export function exit3d() {
  const map = glMap();
  if (!map) return false;
  const s = slot();
  const wasPitchMode = !!s.pitchMode;
  s.pitchMode = false;
  try { map.easeTo({ pitch: 0, bearing: 0, duration: 500 }); } catch { /* */ }
  if (wasPitchMode) {
    const keep = !!s.gbaWasChecked;
    s.gbaWasChecked = false;
    try {
      if (keep) b3dApi()?.show?.();
      else b3dApi()?.hide?.();
    } catch { /* */ }
  }
  syncToggle2d3dButton();
  return true;
}

export function toggle2d3d() {
  return is3dOn() ? exit3d() : enter3d();
}

function visible(el) {
  if (!el || el.hidden) return false;
  const st = getComputedStyle(el);
  return st.display !== 'none' && st.visibility !== 'hidden';
}

/** Esc chỉ về 2D khi không đang vẽ / đo / mở menu hay hộp thoại khác. */
export function escBusy() {
  const ae = document.activeElement;
  if (ae && (/^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) || ae.isContentEditable)) return true;
  if (visible(document.getElementById('sketchPalette'))) return true;
  if (document.querySelector('.tb-chooser:not([hidden])')) return true;
  if (document.body.classList.contains('print-preview-on')) return true;
  if (window.__maplibreProto?.toolsApi?.getTool?.()) return true;
  // Phiên phác thảo / đo trên MapLibre (kể cả đang ở chế độ chọn): Esc thuộc về công cụ đó.
  if (document.querySelector('.maplibregl-canvas-container.tools-active, .maplibregl-canvas-container[data-tool]')) return true;
  for (const d of document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open], .view3d-panel')) {
    if (visible(d)) return true;
  }
  return false;
}

let wired = false;
let boundMap = null;

function bindMap(map) {
  if (!map || boundMap === map) return;
  boundMap = map;
  map.on('pitchend', () => {
    const s = slot();
    // Người dùng tự đưa về phẳng (la bàn / kéo): tắt pitchMode, trả nhà 3D như khi bấm nút.
    if (s.pitchMode && (map.getPitch?.() || 0) <= TILT_EPS) {
      s.pitchMode = false;
      const keep = !!s.gbaWasChecked;
      s.gbaWasChecked = false;
      try { if (keep) b3dApi()?.show?.(); else b3dApi()?.hide?.(); } catch { /* */ }
    }
    syncToggle2d3dButton();
  });
}

export function initToggle2d3d() {
  const btn = document.getElementById(BTN_ID);
  if (!btn) return;
  if (isLeaflet()) { btn.hidden = true; return; }
  if (!wired) {
    wired = true;
    btn.addEventListener('click', () => { toggle2d3d(); });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (!is3dOn()) return;
      if (escBusy()) return;
      exit3d();
    });
  }
  const map = glMap();
  if (map) bindMap(map);
  else {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      const m = glMap();
      if (m) { bindMap(m); syncToggle2d3dButton(); clearInterval(timer); }
      else if (tries > 60 || isLeaflet()) { if (isLeaflet()) btn.hidden = true; clearInterval(timer); }
    }, 500);
  }
  syncToggle2d3dButton();
}
