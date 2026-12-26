/**
 * Host thẻ lô MapLibre — cùng cấu trúc/class Leaflet dock (#planInfoSlot + leaflet-popup).
 * CSS nền đục inject từ module (không sửa style.css chung).
 */

/** Id riêng — không trùng #maplibreLotPopup của prototype bindLotClick. */
const HOST_ID = 'maplibreLotsPanel';
const HOST_ID_RIGHT = 'maplibreLotsPanelRight';
const STYLE_ID = 'maplibre-lots-panel-css';

const PANEL_CSS = `
/* MapLibre STEP 6 — thẻ lô đọc được (parity dock-card Leaflet). */
#maplibreLotsPanel.maplibre-lots-host.leaflet-popup.dock-card,
#maplibreLotsPanelRight.maplibre-lots-host.leaflet-popup.dock-card {
  position: absolute !important;
  z-index: 5000;
  display: none;
  flex-direction: column;
  pointer-events: auto;
  text-align: left;
  margin: 0 !important;
  transform: none !important;
  width: min(320px, calc(100% - var(--tb-btn, 48px) - var(--right-w, 56px) - 48px));
  max-height: calc(100% - var(--info-top, 72px) - var(--info-bottom, 24px) - var(--brief-stack, 0px));
  height: auto;
  background: transparent !important;
  border: 0 !important;
  box-shadow: none !important;
  overflow: visible;
  font-family: var(--axis-font, var(--font-ui, system-ui, sans-serif));
  font-size: var(--axis-fs-row, 12px);
  color: var(--text-main, #e2e8f0);
}
#maplibreLotsPanel.maplibre-lots-host.is-open,
#maplibreLotsPanelRight.maplibre-lots-host.is-open {
  display: flex !important;
}
/* Nổi trên bản đồ (chưa vào slot): neo trái như dock-card — chia đôi ghi đè bằng placeFloatingLotPanel */
body:not(.compare-on) #mapArea > #maplibreLotsPanel.maplibre-lots-host,
body:not(.compare-on) #map > #maplibreLotsPanel.maplibre-lots-host,
body:not(.compare-on) body > #maplibreLotsPanel.maplibre-lots-host {
  top: calc(var(--info-top, 72px) + var(--brief-stack, 0px)) !important;
  left: var(--info-left, 12px) !important;
  right: auto !important;
  bottom: auto !important;
}
/* Trong #planInfoSlot (parity Leaflet): full bề ngang slot */
#planInfoSlot > #maplibreLotsPanel.maplibre-lots-host {
  position: relative !important;
  inset: auto !important;
  top: auto !important;
  left: 0 !important;
  right: 0 !important;
  bottom: auto !important;
  width: 100% !important;
  max-width: none !important;
  max-height: 100%;
  flex: 0 1 auto;
  align-self: stretch;
  z-index: auto;
}
#maplibreLotsPanel.maplibre-lots-host .leaflet-popup-content-wrapper,
#maplibreLotsPanelRight.maplibre-lots-host .leaflet-popup-content-wrapper {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 0;
  /* Nền đục chắc (không alpha) — chữ đọc được trên bản đồ vệ tinh/pattern. */
  background: #0f172a !important;
  background-color: #0f172a !important;
  color: #e2e8f0 !important;
  border: 1px solid rgba(56, 189, 248, 0.55) !important;
  border-radius: var(--r-lg, 10px) !important;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.06) !important;
  backdrop-filter: none !important;
  opacity: 1 !important;
}
#planInfoSlot > #maplibreLotsPanel.maplibre-lots-host .leaflet-popup-content-wrapper {
  border: 1px solid rgba(249, 115, 22, 0.55) !important;
  background: #0f172a !important;
  background-color: #0f172a !important;
}
#maplibreLotsPanel.maplibre-lots-host .leaflet-popup-content,
#maplibreLotsPanelRight.maplibre-lots-host .leaflet-popup-content {
  width: auto !important;
  margin: 8px 10px !important;
  overflow-x: hidden;
  overflow-y: auto;
  flex: 1 1 auto;
  min-height: 0;
  line-height: 1.3;
  max-height: min(70vh, 520px);
  background: transparent !important;
  color: inherit;
}
#maplibreLotsPanel.maplibre-lots-host .leaflet-popup-tip-container,
#maplibreLotsPanelRight.maplibre-lots-host .leaflet-popup-tip-container { display: none !important; }
#maplibreLotsPanel.maplibre-lots-host a.leaflet-popup-close-button,
#maplibreLotsPanelRight.maplibre-lots-host a.leaflet-popup-close-button {
  position: absolute;
  top: 4px;
  right: 4px;
  z-index: 2;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0;
  padding: 0;
  text-decoration: none;
  color: var(--text-muted, #94a3b8);
  font: 16px/22px Tahoma, Verdana, sans-serif;
  background: transparent;
  border-radius: var(--r-sm, 6px);
}
#maplibreLotsPanel.maplibre-lots-host a.leaflet-popup-close-button:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.08);
}
#maplibreLotsPanel.maplibre-lots-host .land-popup,
#maplibreLotsPanel.maplibre-lots-host .pp {
  color: var(--text-main, #e2e8f0);
  font-family: var(--axis-font, inherit);
  font-size: var(--axis-fs-row, 12px);
}
#maplibreLotsPanel.maplibre-lots-host .lp-metric,
#maplibreLotsPanel.maplibre-lots-host .lp-landuse,
#maplibreLotsPanel.maplibre-lots-host .lp-mix-row,
#maplibreLotsPanel.maplibre-lots-host .lp-tabs {
  background-clip: padding-box;
}

#maplibreLotsPanel.maplibre-lots-host .lp-road-access {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid rgba(148, 163, 184, 0.2);
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-head {
  font-size: 11px;
  font-weight: 600;
  color: #94a3b8;
  margin-bottom: 4px;
  letter-spacing: 0.01em;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
  line-height: 1.3;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-name {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #e2e8f0;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-right {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-w {
  font-weight: 600;
  color: #38bdf8;
  white-space: nowrap;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-w.is-est {
  color: #fbbf24;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-src {
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.16);
  color: #cbd5e1;
  white-space: nowrap;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-t1 {
  background: rgba(16, 185, 129, 0.18);
  color: #6ee7b7;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-t2 {
  background: rgba(56, 189, 248, 0.18);
  color: #7dd3fc;
}
#maplibreLotsPanel.maplibre-lots-host .lp-road-t3 {
  background: rgba(251, 191, 36, 0.16);
  color: #fde68a;
}

/* Khi STEP 6 mở: ẩn thẻ prototype trùng giữa bản đồ. */
body:has(#maplibreLotsPanel.is-open) #maplibreLotPopup,
body:has(#maplibreLotsPanelRight.is-open) #maplibreLotPopup {
  display: none !important;
  visibility: hidden !important;
  pointer-events: none !important;
}

/* Chia đôi: thẻ lô neo tại điểm click, không mở panel trái. */
body.compare-on .maplibre-lots-host.leaflet-popup.dock-card.is-open {
  position: absolute !important;
  z-index: 5200;
  width: min(300px, 42vw);
  max-height: min(52vh, 420px);
  pointer-events: auto;
}
`;

function isSplitCompareOn() {
  return typeof document !== 'undefined'
    && (document.body.classList.contains('compare-on')
      || !!window.__maplibreProto?.isSplitGlOn?.());
}

export function injectPanelCss() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = PANEL_CSS;
  document.head.appendChild(style);
}

function axisPanelEl() {
  return document.getElementById('rightPanel')
    || document.getElementById('layerPanel')
    || document.querySelector('.right-panel')
    || document.querySelector('.layer-panel')
    || document.getElementById('leftPanel');
}

function openQuyHoachPane() {
  // Chia đôi: không mở panel / không đổi trục (tránh syncAxisLayers ghi đè lớp từng nửa).
  if (isSplitCompareOn()) return;
  try {
    document.dispatchEvent(new CustomEvent('qh:axis-tab', {
      detail: { id: 'quyhoach', openPanel: true, keepCamera: true }
    }));
  } catch { /* */ }
  const pane = document.getElementById('layerPaneQuyHoach');
  const panel = axisPanelEl();
  if (pane) pane.hidden = false;
  if (panel) {
    panel.hidden = false;
    panel.classList.remove('is-collapsed', 'collapsed');
  }
  // Cùng shell MapLibre / syncPlanInfoDock: mở panel trái đủ rộng cho #planInfoSlot.
  document.body.classList.remove('panel-collapsed', 'right-collapsed');
}

/** Panel trục (#rightPanel) đủ rộng — parity deskPlanSlot + syncPlanInfoDock. */
function panelShellOpenEnough() {
  if (document.body.classList.contains('right-collapsed')) return false;
  const panel = axisPanelEl();
  if (!panel || panel.hidden) return false;
  if (panel.classList.contains('is-collapsed') || panel.classList.contains('collapsed')) return false;
  const w = panel.getBoundingClientRect?.().width || 0;
  // CSS --right-w ~320; khi mới gỡ right-collapsed layout có thể chưa đo kịp.
  return w >= 180 || panel.offsetWidth >= 180;
}

function clearPlanInfoOpen() {
  const slot = document.getElementById('planInfoSlot');
  if (slot) {
    const hasLot = slot.querySelector('.maplibre-lots-host.is-open');
    const cad = document.getElementById('cadParcelCard');
    const hasParcel = slot.querySelector('#maplibreParcelPanel.is-open') || !!(cad && !cad.hidden);
    const hasAdj = !!slot.querySelector('#adjDccbCard');
    if (hasLot || hasParcel || hasAdj) return;
    slot.hidden = true;
  }
  document.body.classList.remove('plan-info-open');
}

/**
 * Cùng Leaflet openDockPopup/deskPlanSlot: thẻ lô vào #planInfoSlot khi trục B mở
 * (ui-spec — trong panel trái). Fallback #mapArea khi panel thu.
 * Chia đôi: luôn neo trên #mapArea (thẻ nổi tại điểm click).
 */
export function resolvePanelParent({ forShow = false } = {}) {
  const mapArea = document.getElementById('mapArea')
    || document.getElementById('map')
    || document.body;
  if (isSplitCompareOn()) return mapArea;
  const slot = document.getElementById('planInfoSlot');
  const pane = document.getElementById('layerPaneQuyHoach');
  if (!forShow || !slot) return mapArea;
  if (!pane || pane.hidden || !panelShellOpenEnough()) {
    openQuyHoachPane();
  }
  const paneNow = document.getElementById('layerPaneQuyHoach');
  if (paneNow && !paneNow.hidden && (panelShellOpenEnough() || !document.body.classList.contains('right-collapsed'))) {
    slot.hidden = false;
    document.body.classList.add('plan-info-open');
    return slot;
  }
  return mapArea;
}

function bindClose(host, onClose) {
  const close = host.querySelector('a.leaflet-popup-close-button');
  if (!close || close.dataset.maplibreLotsClose === '1') return;
  close.dataset.maplibreLotsClose = '1';
  close.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (typeof onClose === 'function') onClose();
    else hideLotPanel(host);
  });
}

function buildLotPanelShell(host) {
  host.className = 'leaflet-popup dock-card land-lot-popup maplibre-lots-host';
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-label', 'Thông tin lô quy hoạch');
  host.innerHTML = '';
  host.removeAttribute('style');

  const close = document.createElement('a');
  close.href = '#';
  close.className = 'leaflet-popup-close-button';
  close.setAttribute('role', 'button');
  close.setAttribute('aria-label', 'Đóng');
  close.textContent = '×';

  const wrap = document.createElement('div');
  wrap.className = 'leaflet-popup-content-wrapper';
  const content = document.createElement('div');
  content.className = 'leaflet-popup-content';
  wrap.appendChild(content);
  host.appendChild(close);
  host.appendChild(wrap);
}

export function ensureLotPanelHost({ onClose, hostId } = {}) {
  injectPanelCss();
  const id = hostId || HOST_ID;
  let host = document.getElementById(id);
  if (!host) {
    host = document.createElement('div');
    host.id = id;
    buildLotPanelShell(host);
  } else if (!host.querySelector('.leaflet-popup-content-wrapper')) {
    // Prototype bindLotClick dùng cùng id nhưng thiếu wrapper → dựng lại.
    buildLotPanelShell(host);
  } else {
    host.classList.add('leaflet-popup', 'dock-card', 'land-lot-popup', 'maplibre-lots-host');
  }
  bindClose(host, onClose);

  // Chỉ gắn host — không bật plan-info-open (tránh ẩn danh sách đồ án lúc boot).
  const parent = resolvePanelParent({ forShow: false });
  if (host.parentElement !== parent) parent.appendChild(host);
  return host;
}

export function panelContentEl(host) {
  return host?.querySelector?.('.leaflet-popup-content') || null;
}

/** Đảm bảo còn wrapper dù prototype bindLotClick đã ghi đè innerHTML. */
export function repairLotPanelShell(host, { onClose } = {}) {
  if (!host) return null;
  if (!host.querySelector('.leaflet-popup-content-wrapper')) {
    buildLotPanelShell(host);
    bindClose(host, onClose);
  } else {
    host.classList.add('leaflet-popup', 'dock-card', 'land-lot-popup', 'maplibre-lots-host');
  }
  return host.querySelector('.leaflet-popup-content');
}

/**
 * Neo thẻ nổi tại điểm click (tọa độ client) trong #mapArea khi chia đôi.
 * @param {HTMLElement} host
 * @param {{ clientX?: number, clientY?: number } | null} anchor
 */
export function placeFloatingLotPanel(host, anchor) {
  if (!host || !isSplitCompareOn()) return;
  const parent = resolvePanelParent({ forShow: true });
  if (host.parentElement !== parent) parent.appendChild(host);
  clearPlanInfoOpen();
  const pr = parent.getBoundingClientRect?.() || { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
  const cx = Number(anchor?.clientX);
  const cy = Number(anchor?.clientY);
  const pad = 12;
  const w = Math.min(300, Math.max(200, pr.width * 0.4));
  let left = Number.isFinite(cx) ? (cx - pr.left + 14) : (pr.width * 0.08);
  let top = Number.isFinite(cy) ? (cy - pr.top + 14) : (pr.height * 0.12);
  // Giữ trong nửa màn chứa điểm click (trái / phải).
  const mid = pr.width / 2;
  const clickInLeft = Number.isFinite(cx) ? (cx - pr.left) < mid : host.id !== HOST_ID_RIGHT;
  const minL = clickInLeft ? pad : mid + pad;
  const maxL = (clickInLeft ? mid : pr.width) - w - pad;
  left = Math.max(minL, Math.min(maxL, left));
  top = Math.max(pad + 48, Math.min(pr.height - 120, top));
  host.style.position = 'absolute';
  host.style.left = `${Math.round(left)}px`;
  host.style.top = `${Math.round(top)}px`;
  host.style.right = 'auto';
  host.style.bottom = 'auto';
  host.style.transform = 'none';
  host.style.maxWidth = `${Math.round(w)}px`;
  host.style.width = `${Math.round(w)}px`;
}

export function showLotPanel(host, { anchor } = {}) {
  if (!host) return;
  const parent = resolvePanelParent({ forShow: true });
  if (host.parentElement !== parent) parent.appendChild(host);
  if (isSplitCompareOn()) {
    placeFloatingLotPanel(host, anchor || null);
  } else if (parent.id === 'planInfoSlot') {
    parent.hidden = false;
    document.body.classList.add('plan-info-open');
    try { document.dispatchEvent(new CustomEvent('qh-plan-info')); } catch { /* */ }
    // Gỡ inline absolute từ prototype bindLotClick.placePopup.
    host.style.left = '';
    host.style.top = '';
    host.style.right = '';
    host.style.bottom = '';
    host.style.transform = '';
    host.style.position = '';
    host.style.background = '';
    host.style.maxWidth = '';
  } else {
    clearPlanInfoOpen();
    host.style.left = '';
    host.style.top = '';
    host.style.right = '';
    host.style.bottom = '';
    host.style.transform = '';
    host.style.position = '';
    host.style.background = '';
    host.style.maxWidth = '';
  }
  host.classList.add('is-open');
  host.style.display = 'flex';
}

export function hideLotPanel(host) {
  if (!host) return;
  try { host.dispatchEvent(new Event('qh-lot-panel-close')); } catch { /* */ }
  host.classList.remove('is-open');
  host.style.display = 'none';
  const content = panelContentEl(host);
  if (content) content.innerHTML = '';
  // Chỉ gỡ plan-info-open nếu không còn thẻ lô nào đang mở.
  const otherOpen = [...document.querySelectorAll('.maplibre-lots-host.is-open')]
    .some((el) => el !== host);
  if (!otherOpen) clearPlanInfoOpen();
}

export function setLotPanelHtml(host, html, { onClose, anchor } = {}) {
  if (!host) return;
  const content = repairLotPanelShell(host, { onClose });
  if (!content) return;
  content.innerHTML = html;
  showLotPanel(host, { anchor });
}

export { HOST_ID, HOST_ID_RIGHT };
