// Bản đồ phụ so sánh / chia đôi — đồng bộ tâm·zoom; remove() khi đóng (§8 trần WebGL).

import { buildCoreStyle } from './style.js';
import { attachBasemapGl, detachBasemapGl } from './basemapGl.js';
import { attachTerrainGl, detachTerrainGl } from './terrainGl.js';

const MAX_GL_MAPS = 2; // chính + tối đa 1 phụ

let mainMap = null;
let planMap = null;
let maplibregl = null;
let Protocol = null;
let clonePlanning = null;
let split = false;
let syncing = false;
let dividerRatio = 0.5;

function applyChrome() {
  const area = document.getElementById('mapArea');
  const planEl = document.getElementById('mapPlan');
  const div = document.getElementById('swipeDivider');
  const btn = document.getElementById('btnToggleCompare');
  if (area) {
    area.classList.toggle('is-split', split);
    area.classList.toggle('compare-on', split);
  }
  document.body.classList.toggle('map-split', split);
  if (planEl) {
    planEl.style.display = split ? '' : 'none';
    planEl.style.visibility = split ? 'visible' : 'hidden';
  }
  if (div) {
    div.hidden = !split;
    div.style.left = `${Math.round(dividerRatio * 100)}%`;
  }
  if (btn) {
    btn.setAttribute('aria-pressed', String(split));
    btn.classList.toggle('active', split);
  }
  if (split && mainMap && planMap) {
    const pct = Math.round(dividerRatio * 100);
    if (planEl) {
      planEl.style.clipPath = `inset(0 0 0 ${pct}%)`;
    }
    const mapEl = document.getElementById('map');
    if (mapEl) mapEl.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
  } else {
    const mapEl = document.getElementById('map');
    if (mapEl) mapEl.style.clipPath = '';
    if (planEl) planEl.style.clipPath = '';
  }
  try {
    mainMap?.resize();
    planMap?.resize();
  } catch { /* */ }
}

function syncFrom(src, dst) {
  if (!src || !dst || syncing) return;
  syncing = true;
  try {
    const c = src.getCenter();
    const z = src.getZoom();
    const b = src.getBearing?.() || 0;
    const p = src.getPitch?.() || 0;
    dst.jumpTo({ center: c, zoom: z, bearing: b, pitch: p });
  } finally {
    syncing = false;
  }
}

function bindSync(a, b) {
  const onMove = () => syncFrom(a, b);
  a.on('move', onMove);
  return () => a.off('move', onMove);
}

let unbindA = null;
let unbindB = null;

async function createPlanMap() {
  if (planMap) return planMap;
  const live = document.querySelectorAll('.maplibregl-map').length;
  if (live >= MAX_GL_MAPS && !planMap) {
    console.warn('[maplibre] trần WebGL: không tạo thêm planMap');
    return null;
  }
  const el = document.getElementById('mapPlan');
  if (!el || !maplibregl) return null;
  el.innerHTML = '';
  el.style.display = '';
  planMap = new maplibregl.Map({
    container: el,
    style: buildCoreStyle(),
    center: mainMap.getCenter(),
    zoom: mainMap.getZoom(),
    maxPitch: 60,
    attributionControl: false,
    fadeDuration: 0,
    interactive: true
  });
  await new Promise((resolve, reject) => {
    planMap.once('load', resolve);
    planMap.once('error', (e) => reject(e?.error || e));
  });
  attachBasemapGl(planMap);
  attachTerrainGl(planMap);
  if (typeof clonePlanning === 'function') {
    await clonePlanning(planMap);
  }
  unbindA = bindSync(mainMap, planMap);
  unbindB = bindSync(planMap, mainMap);
  return planMap;
}

export function destroyPlanMap() {
  if (unbindA) { unbindA(); unbindA = null; }
  if (unbindB) { unbindB(); unbindB = null; }
  if (planMap) {
    detachBasemapGl(planMap);
    detachTerrainGl(planMap);
    try { planMap.remove(); } catch { /* */ }
    planMap = null;
  }
  const el = document.getElementById('mapPlan');
  if (el) {
    el.innerHTML = '';
    el.style.display = 'none';
    el.style.clipPath = '';
  }
  const mapEl = document.getElementById('map');
  if (mapEl) mapEl.style.clipPath = '';
}

export function getPlanMapGl() {
  return planMap;
}

export function isSplitGlOn() {
  return split;
}

export async function setSplitGl(want) {
  split = !!want;
  if (split) {
    await createPlanMap();
    syncFrom(mainMap, planMap);
  } else {
    destroyPlanMap();
  }
  applyChrome();
  document.dispatchEvent(new CustomEvent('qh:view-change', {
    detail: { view: 'QH', split, kind: 'same', engine: 'maplibre' }
  }));
}

export async function toggleSplitGl() {
  await setSplitGl(!split);
  return split;
}

function initDividerDrag() {
  const div = document.getElementById('swipeDivider');
  if (!div || div.dataset.mlBound) return;
  div.dataset.mlBound = '1';
  let dragging = false;
  div.addEventListener('pointerdown', (e) => {
    if (!split) return;
    dragging = true;
    div.setPointerCapture?.(e.pointerId);
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const area = document.getElementById('mapArea');
    if (!area) return;
    const r = area.getBoundingClientRect();
    dividerRatio = Math.min(0.85, Math.max(0.15, (e.clientX - r.left) / r.width));
    applyChrome();
  });
  window.addEventListener('pointerup', () => { dragging = false; });
}

export function initPlanMapGl(main, libs, { clonePlanningLayers } = {}) {
  mainMap = main;
  maplibregl = libs.maplibregl;
  Protocol = libs.Protocol;
  clonePlanning = clonePlanningLayers || null;
  const btn = document.getElementById('btnToggleCompare');
  btn?.addEventListener('click', async (e) => {
    e.preventDefault();
    await toggleSplitGl();
  });
  // Chooser: STEP 5 chỉ hỗ trợ cùng tâm (same); lệch tâm ghi backlog.
  document.getElementById('compareChooser')?.querySelectorAll('[data-split]')?.forEach((el) => {
    el.addEventListener('click', async () => {
      await setSplitGl(true);
    });
  });
  initDividerDrag();
  applyChrome();
}

export function glMapCount() {
  return document.querySelectorAll('.maplibregl-map').length;
}

export { MAX_GL_MAPS };
