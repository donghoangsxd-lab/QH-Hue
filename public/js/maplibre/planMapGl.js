// Bản đồ phụ so sánh / chia đôi — đồng bộ tâm·zoom; remove() khi đóng (§8 trần WebGL).
// CSS Leaflet: body.plan-on hiện #mapPlan; body.compare-on hiện #swipeDivider; clip chỉ trên planMap.

import { buildCoreStyle } from './style.js';
import { attachBasemapGl, detachBasemapGl, currentBasemapGl, selectBasemapGl } from './basemapGl.js';
import { attachTerrainGl, detachTerrainGl } from './terrainGl.js';
import { installOverlaySources } from './overlay.js';

const MAX_GL_MAPS = 2; // chính + tối đa 1 phụ

let mainMap = null;
let planMap = null;
let maplibregl = null;
let Protocol = null;
let clonePlanning = null;
let split = false;
let syncing = false;
let dividerRatio = 0.5;
let planPaintInfo = null;

function applyChrome() {
  const area = document.getElementById('mapArea');
  const planEl = document.getElementById('mapPlan');
  const div = document.getElementById('swipeDivider');
  const btn = document.getElementById('btnToggleCompare');
  const body = document.body.classList;

  // Khớp planMap.js Leaflet
  body.toggle('plan-on', split);
  body.toggle('compare-on', split);
  body.toggle('split-offset', false);
  body.remove('map-split');
  if (area) {
    area.classList.remove('is-split');
  }

  if (planEl) {
    // CSS body.plan-on #mapPlan { display:block } — bỏ inline ẩn
    if (split) {
      planEl.style.display = '';
      planEl.style.visibility = 'visible';
    } else {
      planEl.style.display = '';
      planEl.style.visibility = '';
      planEl.style.clipPath = '';
    }
  }
  if (div) {
    div.hidden = false; // CSS điều khiển display khi compare-on
  }
  if (btn) {
    btn.setAttribute('aria-pressed', String(split));
    btn.classList.toggle('active', split);
  }

  updateDivider();

  try {
    mainMap?.resize();
    planMap?.resize();
  } catch { /* */ }
}

function updateDivider() {
  const area = document.getElementById('mapArea');
  const divider = document.getElementById('swipeDivider');
  const planEl = document.getElementById('mapPlan');
  if (!area || !divider || !planEl) return;
  if (!split) {
    planEl.style.clipPath = '';
    return;
  }
  const x = Math.round(area.clientWidth * dividerRatio);
  divider.style.left = `${x}px`;
  divider.setAttribute('aria-valuenow', String(Math.round(dividerRatio * 100)));
  // Chỉ cắt planMap (chồng full); map chính không clip — giống Leaflet
  planEl.style.clipPath = `inset(0 0 0 ${x}px)`;
  const mapEl = document.getElementById('map');
  if (mapEl) mapEl.style.clipPath = '';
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
    // jumpTo đồng bộ — nhả cờ sau frame
    requestAnimationFrame(() => { syncing = false; });
  }
}

function bindSync(a, b) {
  const onMove = () => {
    if (syncing) return;
    syncFrom(a, b);
  };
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
  if (!el || !maplibregl || !mainMap) return null;

  // Hiện container TRƯỚC khi tạo Map (tránh canvas 0×0 → đen)
  document.body.classList.add('plan-on', 'compare-on');
  el.innerHTML = '';
  el.style.display = '';
  el.style.visibility = 'visible';
  el.style.clipPath = '';

  // Ép layout có kích thước
  void el.offsetWidth;

  planMap = new maplibregl.Map({
    container: el,
    style: buildCoreStyle(),
    center: mainMap.getCenter(),
    zoom: mainMap.getZoom(),
    bearing: mainMap.getBearing?.() || 0,
    pitch: mainMap.getPitch?.() || 0,
    maxPitch: 60,
    attributionControl: false,
    fadeDuration: 0,
    interactive: true
  });
  // Chỉ chờ load — lỗi tile/glyph sau load không hủy tạo map
  await new Promise((resolve, reject) => {
    const onLoad = () => {
      planMap.off('error', onErr);
      resolve();
    };
    const onErr = (e) => {
      planMap.off('load', onLoad);
      reject(e?.error || e);
    };
    planMap.once('load', onLoad);
    planMap.once('error', onErr);
    setTimeout(() => {
      planMap.off('error', onErr);
      resolve();
    }, 12000);
  });

  planMap.resize();
  attachBasemapGl(planMap);
  try {
    await selectBasemapGl(currentBasemapGl());
  } catch { /* */ }
  attachTerrainGl(planMap);
  installOverlaySources(planMap);

  try {
    if (typeof clonePlanning === 'function') {
      planPaintInfo = await Promise.resolve(clonePlanning(planMap));
    } else {
      console.warn('[maplibre] clonePlanningLayers chưa gắn');
    }
  } catch (err) {
    console.error('[maplibre] clone planning → planMap thất bại', err);
  }

  // Chờ tile + sync symbology
  await new Promise((r) => {
    let n = 0;
    const done = () => { if (++n === 1) r(); };
    planMap.once('idle', done);
    setTimeout(done, 4000);
  });
  try { planPaintInfo?.resync?.(); } catch { /* */ }
  planMap.resize();
  syncFrom(mainMap, planMap);

  unbindA = bindSync(mainMap, planMap);
  unbindB = bindSync(planMap, mainMap);

  if (window.__maplibreProto) {
    window.__maplibreProto.planMap = planMap;
    window.__maplibreProto.planPaintInfo = planPaintInfo;
  }
  const layerN = (planMap.getStyle()?.layers || []).filter((l) => String(l.id).startsWith('plan-')).length;
  console.info('[maplibre] planMap ready, plan-* layers:', layerN);
  return planMap;
}

export function destroyPlanMap() {
  if (unbindA) { unbindA(); unbindA = null; }
  if (unbindB) { unbindB(); unbindB = null; }
  if (planPaintInfo?.destroy) {
    try { planPaintInfo.destroy(); } catch { /* */ }
  }
  planPaintInfo = null;
  if (planMap) {
    detachBasemapGl(planMap);
    detachTerrainGl(planMap);
    try { planMap.remove(); } catch { /* */ }
    planMap = null;
  }
  if (window.__maplibreProto) {
    window.__maplibreProto.planMap = null;
    window.__maplibreProto.planPaintInfo = null;
  }
  const el = document.getElementById('mapPlan');
  if (el) {
    el.innerHTML = '';
    el.style.clipPath = '';
    el.style.visibility = '';
    el.style.display = '';
  }
  const mapEl = document.getElementById('map');
  if (mapEl) mapEl.style.clipPath = '';
  document.body.classList.remove('plan-on', 'compare-on', 'split-offset', 'map-split');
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
    applyChrome();
    // Resize lần nữa sau khi clip/layout ổn
    requestAnimationFrame(() => {
      try {
        mainMap?.resize();
        planMap?.resize();
        if (mainMap && planMap) syncFrom(mainMap, planMap);
      } catch { /* */ }
    });
  } else {
    destroyPlanMap();
    applyChrome();
  }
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
  const area = document.getElementById('mapArea');
  if (!div || !area || div.dataset.mlBound) return;
  div.dataset.mlBound = '1';
  div.addEventListener('pointerdown', (e) => {
    if (!split) return;
    if (e.target?.closest?.('.swipe-label, select')) return;
    e.preventDefault();
    div.setPointerCapture?.(e.pointerId);
    div.classList.add('dragging');
  });
  div.addEventListener('pointermove', (e) => {
    if (!div.hasPointerCapture?.(e.pointerId)) return;
    const r = area.getBoundingClientRect();
    dividerRatio = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width));
    updateDivider();
  });
  const release = (e) => {
    if (div.hasPointerCapture?.(e.pointerId)) div.releasePointerCapture(e.pointerId);
    div.classList.remove('dragging');
  };
  div.addEventListener('pointerup', release);
  div.addEventListener('pointercancel', release);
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
