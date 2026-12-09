// Raster IMAGE từ gisHue mapid 21817 (XYZ Web Mercator đã nắn).
// Pane dưới qhcPane (350): trên tilePane vệ tinh (200), dưới lô vector QHC.
// Phân cấp catalog.level = qhc25 | qhc10; phase HT | QH. sector = ngành HTKT (thiếu = slot đầu a/b).
// Không crossOrigin (ACAO gisHue lỗi).
import { map } from './mapEngine.js';
import { planMap } from './planMap.js';
import { getLevel, LEVEL_EVENT } from './mapLevel.js';

const PANE = 'qhcRasterPane';
const PANE_Z = 250;
/** Host gisHue — dùng chung Leaflet + MapLibre DOM overlay (không crossOrigin). */
export const QHC_RASTER_HOST = 'https://gissonganh.hue.gov.vn';
const HOST = QHC_RASTER_HOST;
const CAT = 'data/qhc-raster/catalog.json?v=20261124b';
export const QHC_RASTER_DEFAULT_OPACITY = 70;
const DEFAULT_OPACITY = QHC_RASTER_DEFAULT_OPACITY;
const SLOT = {
  qhc25: { HT: 'qhcRasterSlot25Ht', QH: 'qhcRasterSlot25Qh' },
  qhc10: { HT: 'qhcRasterSlot10Ht', QH: 'qhcRasterSlot10Qh' }
};

const $ = (id) => document.getElementById(id);

let catalog = null;
// map → Map(layerId → L.TileLayer)
const layersByMap = new WeakMap();
const opacityById = new Map();
/** Ô raster đã bật — giữ qua lần sơn lại DOM (cây a/b QHC 1/25.000). Không gắn với tick ngành. */
const onById = new Set();
let uiBound = false;

function ensurePane(m) {
  if (!m) return;
  const pane = m.getPane(PANE) || m.createPane(PANE);
  pane.style.zIndex = String(PANE_Z);
  pane.style.pointerEvents = 'none';
}

function hosts() {
  return [map, planMap].filter(Boolean);
}

function bag(m) {
  let b = layersByMap.get(m);
  if (!b) {
    b = new Map();
    layersByMap.set(m, b);
  }
  return b;
}

export function tileUrl(entry) {
  const path = String(entry.path || '').replace(/\$\{z\}/g, '{z}').replace(/\$\{x\}/g, '{x}').replace(/\$\{y\}/g, '{y}');
  return `${HOST}${path}`;
}

/** URL XYZ cụ thể (DOM <img>). */
export function tileUrlAt(entry, z, x, y) {
  return tileUrl(entry)
    .replace(/\{z\}/g, String(z))
    .replace(/\{x\}/g, String(x))
    .replace(/\{y\}/g, String(y));
}

export function listQhcRasterLayers() {
  return layerList();
}

export function getQhcRasterOpacity(id) {
  return opacityOf(id);
}

export function qhcRasterWantedIds() {
  return wantedIds();
}

export function isQhcRasterEngineMapLibre() {
  return window.__qhMapEngine === 'maplibre'
    || document.documentElement?.dataset?.engine === 'maplibre';
}

function notifyMapLibreOverlay(kind = 'sync', id = null) {
  try {
    const api = window.__maplibreQhcRaster;
    if (!api) return;
    if (kind === 'opacity' && id && api.applyOverlayOpacity) {
      api.applyOverlayOpacity(id);
      return;
    }
    api.syncFromPanel?.();
  } catch (err) {
    console.warn('[qhc-raster] overlay sync', err);
  }
}

function chkId(id) {
  return `chk_qhcRaster_${id}`;
}

function opId(id) {
  return `qhcRasterOp_${id}`;
}

function opBoxId(id) {
  return `qhcRasterOpBox_${id}`;
}

function opacityOf(id) {
  if (opacityById.has(id)) return opacityById.get(id);
  const el = $(opId(id));
  const n = el ? Number(el.value) : DEFAULT_OPACITY;
  const o = Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : DEFAULT_OPACITY / 100;
  opacityById.set(id, o);
  return o;
}

function layerList() {
  return (catalog && catalog.layers) || [];
}

function wantedIds() {
  const level = getLevel();
  return layerList()
    .filter((row) => row.level === level && onById.has(row.id))
    .map((row) => row.id);
}

function entryOf(id) {
  return layerList().find((row) => row.id === id) || null;
}

function clearOne(m, id) {
  const b = bag(m);
  const prev = b.get(id);
  if (!prev) return;
  try { m.removeLayer(prev); } catch (e) { /* */ }
  b.delete(id);
}

function paintOne(m, id) {
  if (!m) return;
  clearOne(m, id);
  const entry = entryOf(id);
  if (!entry) return;
  ensurePane(m);
  const layer = L.tileLayer(tileUrl(entry), {
    pane: PANE,
    minZoom: entry.zMin || 9,
    maxZoom: Math.max(entry.zMax || 18, 19),
    maxNativeZoom: entry.zMax || 18,
    opacity: opacityOf(id),
    attribution: 'gisHue mapid 21817'
  });
  layer.addTo(m);
  bag(m).set(id, layer);
}

function paintAll() {
  if (isQhcRasterEngineMapLibre()) {
    // MapLibre: ô DOM trong qhcRasterOverlay.js (CORS WebGL không dùng được).
    notifyMapLibreOverlay();
    syncOpBoxes();
    return;
  }
  const want = new Set(wantedIds());
  hosts().forEach((m) => {
    const b = bag(m);
    [...b.keys()].forEach((id) => {
      if (!want.has(id)) clearOne(m, id);
    });
    want.forEach((id) => {
      if (!b.has(id)) paintOne(m, id);
      else {
        const layer = b.get(id);
        if (layer) layer.setOpacity(opacityOf(id));
      }
    });
  });
  syncOpBoxes();
}

function applyOpacity(id) {
  if (isQhcRasterEngineMapLibre()) {
    notifyMapLibreOverlay('opacity', id);
    return;
  }
  const o = opacityOf(id);
  hosts().forEach((m) => {
    const layer = bag(m).get(id);
    if (layer) layer.setOpacity(o);
  });
}

function syncOpBoxes() {
  layerList().forEach((row) => {
    const box = $(opBoxId(row.id));
    if (box) box.style.display = onById.has(row.id) ? '' : 'none';
  });
}

function syncCheckboxes() {
  layerList().forEach((row) => {
    const el = $(chkId(row.id));
    if (!el) return;
    const on = onById.has(row.id);
    if (el.checked !== on) el.checked = on;
  });
  syncOpBoxes();
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function rowPhase(row) {
  if (row.phase === 'HT' || row.phase === 'QH') return row.phase;
  const s = String(row.name || row.short || '').toLowerCase();
  if (s.includes('hiện trạng') || /\b2[a-e]\b/i.test(s) || /\b3[a-e]\b/i.test(s) || /\b04\b/.test(s)) return 'HT';
  return 'QH';
}

function rowSector(row) {
  const s = String(row.sector || '').trim();
  return s || '';
}

function rowHtml(row) {
  const label = `${row.short || row.name} (raster)`;
  const tip = `${row.name}. Tile XYZ gisHue (mapid 21817), trên vệ tinh, dưới lớp vector QHC. Chỉ hiện khi tích ô này — không theo tick ngành.`;
  const op = Math.round(opacityOf(row.id) * 100);
  const on = onById.has(row.id);
  // Không gắn data-qhc-child: ô đầu dòng / tick ngành QHC không được bật hết raster.
  return `<div class="project-layer" data-qhc-raster="${escapeHtml(row.level === 'qhc25' ? '25' : '10')}">
    <label class="project-layer-name" title="${escapeHtml(tip)}">
      <input type="checkbox" id="${escapeHtml(chkId(row.id))}" data-qhc-raster-id="${escapeHtml(row.id)}"${on ? ' checked' : ''}>
      <i class="project-layer-dot" style="--dot:#f59e0b"></i>
      <span>${escapeHtml(label)}</span>
    </label>
    <span id="${escapeHtml(opBoxId(row.id))}" class="layer-slider" style="${on ? '' : 'display:none;'}">
      <input type="range" id="${escapeHtml(opId(row.id))}" class="opacity-slider" min="0" max="100" value="${op}" title="Độ trong suốt ${escapeHtml(label)}" aria-label="Độ trong suốt ${escapeHtml(label)}">
    </span>
  </div>`;
}

/** HTML các dòng raster theo cấp / phase / ngành (sector rỗng = lớp không gian, slot đầu a/b). */
export function rasterRowsHtml(level, phase, sector = '') {
  const want = String(sector || '');
  return layerList()
    .filter((row) => row.level === level && rowPhase(row) === phase && rowSector(row) === want)
    .map(rowHtml)
    .join('');
}

export function rasterSectorHas(level, phase, sector) {
  const want = String(sector || '');
  return layerList().some((row) => row.level === level && rowPhase(row) === phase && rowSector(row) === want);
}

function paintSlots() {
  Object.entries(SLOT).forEach(([level, phases]) => {
    Object.entries(phases).forEach(([phase, slotId]) => {
      const slot = $(slotId);
      if (!slot) return;
      // QHC 1/25.000: raster không gian nằm trong hàng «Sơ đồ / Hiện trạng không gian» (cùng cấp ngành).
      if (level === 'qhc25') {
        slot.innerHTML = '';
        slot.hidden = true;
        return;
      }
      // QHC 1/10.000: tạm giữ slot đầu a/b cho lớp không gắn ngành.
      const rows = layerList().filter((row) => row.level === level && rowPhase(row) === phase && !rowSector(row));
      slot.innerHTML = rows.map(rowHtml).join('');
      slot.hidden = !rows.length;
    });
  });
  syncOpBoxes();
}

function bindUi() {
  if (uiBound) return;
  uiBound = true;
  document.addEventListener('change', (e) => {
    const id = e.target?.dataset?.qhcRasterId;
    if (!id) return;
    if (e.target.checked) onById.add(id);
    else onById.delete(id);
    paintAll();
  });
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el?.id?.startsWith('qhcRasterOp_')) return;
    const id = el.id.slice('qhcRasterOp_'.length);
    const n = Number(el.value);
    opacityById.set(id, Number.isFinite(n) ? Math.min(1, Math.max(0, n / 100)) : DEFAULT_OPACITY / 100);
    applyOpacity(id);
    syncOpBoxes();
  });
}

/** Sau khi cây a/b sơn lại DOM: khôi phục ô đã tick và đồng bộ tile trên bản đồ. */
export function refreshQhcRasterPaint() {
  syncCheckboxes();
  paintAll();
}

async function loadCatalog() {
  if (catalog) return catalog;
  try {
    const res = await fetch(CAT, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    catalog = await res.json();
  } catch (err) {
    console.warn('Không tải catalog raster QHC:', err.message);
    catalog = { layers: [] };
  }
  return catalog;
}

function refreshUi() {
  paintSlots();
  paintAll();
  document.dispatchEvent(new Event('qh:qhc-raster-ready'));
}

export function initQhcRasterLayer() {
  bindUi();
  loadCatalog().then(refreshUi);
  document.addEventListener(LEVEL_EVENT, () => paintAll());
  // Danh sách đồ án park/mount lại ô tĩnh — sơn lại slot nếu lần đầu bị bỏ trống
  document.addEventListener('qh:axis-all-paint', () => {
    if (catalog && layerList().length && !document.querySelector('[id^="chk_qhcRaster_"]')) refreshUi();
  });
}
