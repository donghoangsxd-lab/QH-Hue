// Bản đồ phụ so sánh / chia đôi — đồng tâm (clip) hoặc lệch tâm (CSS nửa màn); sync pan/zoom; remove() khi đóng.
// Khớp planMap.js Leaflet: cùng tâm địa lý; lệch tâm = body.split-offset (mỗi nửa 50%).

import { buildCoreStyle } from './style.js';
import { attachBasemapGl, detachBasemapGl, currentBasemapGl, selectBasemapGl } from './basemapGl.js';
import { attachTerrainGl, detachTerrainGl } from './terrainGl.js';
import { installOverlaySources } from './overlay.js';

const MAX_GL_MAPS = 2; // chính + tối đa 1 phụ
const SPLIT_KIND_KEY = 'qh_split_kind';

let mainMap = null;
let planMap = null;
let maplibregl = null;
let Protocol = null;
let clonePlanning = null;
let split = false;
let splitKind = 'same';
let syncing = false;
let dividerRatio = 0.5;
let planPaintInfo = null;
let unbindA = null;
let unbindB = null;
let resizeObs = null;

function readStoredKind() {
  try {
    if (localStorage.getItem(SPLIT_KIND_KEY) === 'offset') return 'offset';
  } catch { /* chế độ riêng tư */ }
  return 'same';
}

function storeKind(k) {
  try { localStorage.setItem(SPLIT_KIND_KEY, k); } catch { /* chế độ riêng tư */ }
}

/** Boot MapLibre gắn inset/width inline trên #map — phải nới lại khi lệch tâm (CSS right:50% bị ghi đè). */
function applyMapBoxLayout(offset) {
  const mapEl = document.getElementById('map');
  const planEl = document.getElementById('mapPlan');
  if (mapEl) {
    if (offset) {
      mapEl.style.inset = '';
      mapEl.style.top = '0';
      mapEl.style.bottom = '0';
      mapEl.style.left = '0';
      mapEl.style.right = '50%';
      mapEl.style.width = 'auto';
      mapEl.style.height = 'auto';
    } else if (split) {
      // Đồng tâm: chồng full
      mapEl.style.inset = '0';
      mapEl.style.top = mapEl.style.right = mapEl.style.bottom = mapEl.style.left = '';
      mapEl.style.width = '100%';
      mapEl.style.height = '100%';
    } else {
      mapEl.style.inset = '0';
      mapEl.style.top = mapEl.style.right = mapEl.style.bottom = mapEl.style.left = '';
      mapEl.style.width = '100%';
      mapEl.style.height = '100%';
    }
  }
  if (planEl) {
    if (offset) {
      planEl.style.inset = '';
      planEl.style.top = '0';
      planEl.style.bottom = '0';
      planEl.style.left = '50%';
      planEl.style.right = '0';
      planEl.style.width = 'auto';
      planEl.style.height = 'auto';
      planEl.style.clipPath = '';
    } else {
      planEl.style.inset = '0';
      planEl.style.top = planEl.style.right = planEl.style.bottom = planEl.style.left = '';
      planEl.style.width = '';
      planEl.style.height = '';
    }
  }
}

function applyChrome() {
  const area = document.getElementById('mapArea');
  const planEl = document.getElementById('mapPlan');
  const div = document.getElementById('swipeDivider');
  const btn = document.getElementById('btnToggleCompare');
  const body = document.body.classList;
  const offset = split && splitKind === 'offset';

  body.toggle('plan-on', split);
  body.toggle('compare-on', split);
  body.toggle('split-offset', offset);
  document.dispatchEvent(new CustomEvent('qh-title-sync'));
  body.remove('map-split');
  if (area) area.classList.remove('is-split');

  applyMapBoxLayout(offset);

  if (planEl) {
    if (split) {
      planEl.style.display = '';
      planEl.style.visibility = 'visible';
      if (offset) planEl.style.clipPath = '';
    } else {
      planEl.style.display = '';
      planEl.style.visibility = '';
      planEl.style.clipPath = '';
      planEl.style.inset = '';
      planEl.style.top = planEl.style.right = planEl.style.bottom = planEl.style.left = '';
      planEl.style.width = planEl.style.height = '';
    }
  }
  if (div) div.hidden = false;
  if (btn) {
    btn.setAttribute('aria-pressed', String(split));
    btn.classList.toggle('active', split);
    btn.title = split
      ? 'Tắt chia đôi màn hình'
      : 'Chia đôi màn hình: chọn Đồng tâm hoặc Lệch tâm';
  }

  paintKindButtons();
  updateDivider();

  try {
    mainMap?.resize();
    planMap?.resize();
  } catch { /* */ }
}

function paintKindButtons() {
  document.querySelectorAll('[data-split-kind]').forEach((el) => {
    const on = el.dataset.splitKind === splitKind;
    el.setAttribute('aria-checked', String(on));
  });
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
  // Lệch tâm: hai nửa thật (CSS), không clipPath. Đồng tâm: chồng lớp + thanh kéo.
  if (splitKind === 'offset') {
    planEl.style.clipPath = '';
    divider.style.left = '50%';
    divider.setAttribute('aria-valuenow', '50');
    return;
  }
  const x = Math.round(area.clientWidth * dividerRatio);
  divider.style.left = `${x}px`;
  divider.setAttribute('aria-valuenow', String(Math.round(dividerRatio * 100)));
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
    requestAnimationFrame(() => { syncing = false; });
  }
}

/** Khớp CITY_BOUNDS Leaflet — [west,south]→[east,north]. */
const CITY_BOUNDS_GL = [[107.034, 15.995], [108.195, 16.743]];

/** Padding trong từng nửa khung (lệch tâm): slack + phần panel/cột nút đè lên container. */
function halfPanePadding(map, side) {
  const el = map?.getContainer?.() || (side === 'left'
    ? document.getElementById('map')
    : document.getElementById('mapPlan'));
  const w = el?.clientWidth || 640;
  const h = el?.clientHeight || 800;
  const slack = Math.max(24, Math.round(Math.min(w, h) * 0.08));
  let left = slack;
  let right = slack;
  const mr = el?.getBoundingClientRect?.();
  if (side === 'left' && mr) {
    const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
    if (panel && !panel.hidden && !document.body.classList.contains('right-collapsed')) {
      const pr = panel.getBoundingClientRect();
      if (pr.width > 40 && pr.right > mr.left) {
        left = Math.max(left, Math.round(pr.right - mr.left) + 8);
      }
    }
  }
  if (side === 'right' && mr) {
    const tools = document.getElementById('rightTools')
      || document.querySelector('.right-tools, #toolColumn, #mapTools');
    if (tools) {
      const tr = tools.getBoundingClientRect();
      if (tr.width > 24 && tr.left < mr.right) {
        right = Math.max(right, Math.round(mr.right - tr.left) + 8);
      }
    } else {
      right = Math.max(right, 56);
    }
  }
  return { top: slack, bottom: slack, left, right };
}

/**
 * Fit cùng CITY_BOUNDS vào phần nhìn thấy mỗi khung (padding nửa màn),
 * rồi đồng bộ tâm/zoom hai chiều (parity Leaflet offset).
 */
export function alignSplitCityFrames() {
  if (!mainMap || !planMap || !split) return null;
  try {
    mainMap.resize();
    planMap.resize();
  } catch { /* */ }
  syncing = true;
  try {
    const padL = halfPanePadding(mainMap, 'left');
    const padR = halfPanePadding(planMap, 'right');
    // Cùng slack tương đối: fit trái rồi nhảy phải cùng tâm/zoom → lệch tâm <1%.
    mainMap.fitBounds(CITY_BOUNDS_GL, { padding: padL, duration: 0, essential: true });
    const c = mainMap.getCenter();
    const z = mainMap.getZoom();
    const b = mainMap.getBearing?.() || 0;
    const p = mainMap.getPitch?.() || 0;
    planMap.jumpTo({ center: c, zoom: z, bearing: b, pitch: p });
    // Nếu phải lệch nhiều do pad khác: fit phải rồi lấy trung bình zoom nhỏ hơn (giữ cả thành phố).
    try {
      const before = planMap.getZoom();
      planMap.fitBounds(CITY_BOUNDS_GL, { padding: padR, duration: 0, essential: true });
      const zR = planMap.getZoom();
      const zUse = Math.min(before, zR);
      const cUse = mainMap.getCenter();
      mainMap.jumpTo({ center: cUse, zoom: zUse, bearing: b, pitch: p });
      planMap.jumpTo({ center: cUse, zoom: zUse, bearing: b, pitch: p });
    } catch { /* */ }
  } catch { /* */ }
  finally {
    requestAnimationFrame(() => { syncing = false; });
  }
  const lc = mainMap.getCenter();
  const rc = planMap.getCenter();
  return {
    left: { lng: lc.lng, lat: lc.lat, zoom: mainMap.getZoom() },
    right: { lng: rc.lng, lat: rc.lat, zoom: planMap.getZoom() },
    pad: { left: halfPanePadding(mainMap, 'left'), right: halfPanePadding(planMap, 'right') }
  };
}

/** Tô HT|QH đô thị lên hai khung chỉ khi cặp droplist đang là ht|qh (không ép theo trục A). */
async function paintUrbanPairIfNeeded() {
  if (!mainMap || !planMap || !split) return null;
  try {
    const { getSplitSides, isLevelPair } = await import('../splitPair.js');
    if (isLevelPair()) return null;
    const sides = getSplitSides();
    if (sides.left !== 'ht' || sides.right !== 'qh') return null;
    document.body.classList.add('admin-urban-split');
    const { paintUrbanSplitPair } = await import('./axisLayers.js');
    return await paintUrbanSplitPair(mainMap, planMap);
  } catch (err) {
    console.warn('[maplibre] paintUrbanSplitPair', err);
    return null;
  }
}

function bindSync(a, b) {
  const onMove = () => {
    if (syncing || !split) return;
    syncFrom(a, b);
  };
  a.on('move', onMove);
  return () => a.off('move', onMove);
}

function clearSync() {
  if (unbindA) { unbindA(); unbindA = null; }
  if (unbindB) { unbindB(); unbindB = null; }
}

async function createPlanMap() {
  if (planMap) return planMap;
  const live = document.querySelectorAll('.maplibregl-map').length;
  if (live >= MAX_GL_MAPS && !planMap) {
    console.warn('[maplibre] trần WebGL: không tạo thêm planMap');
    return null;
  }
  const el = document.getElementById('mapPlan');
  if (!el || !maplibregl || !mainMap) return null;

  document.body.classList.add('plan-on', 'compare-on');
  if (splitKind === 'offset') document.body.classList.add('split-offset');
  applyMapBoxLayout(splitKind === 'offset');
  el.innerHTML = '';
  el.style.display = '';
  el.style.visibility = 'visible';
  el.style.clipPath = '';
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
    interactive: true,
    // Shift dành cho chọn nhiều lô (như Leaflet planMap boxZoom:false).
    boxZoom: false
  });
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

  await new Promise((r) => {
    let n = 0;
    const done = () => { if (++n === 1) r(); };
    planMap.once('idle', done);
    setTimeout(done, 4000);
  });
  try { planPaintInfo?.resync?.(); } catch { /* */ }
  planMap.resize();
  mainMap?.resize();
  syncFrom(mainMap, planMap);
  // Resize nửa màn xong: sync lại sau 1 frame để tránh lệch zoom/tâm
  requestAnimationFrame(() => {
    try {
      mainMap?.resize();
      planMap?.resize();
      if (mainMap && planMap) syncFrom(mainMap, planMap);
    } catch { /* */ }
  });

  clearSync();
  unbindA = bindSync(mainMap, planMap);
  unbindB = bindSync(planMap, mainMap);

  try { await paintUrbanPairIfNeeded(); } catch { /* */ }
  if (splitKind === 'offset') {
    try { alignSplitCityFrames(); } catch { /* */ }
  } else {
    syncFrom(mainMap, planMap);
  }

  if (window.__maplibreProto) {
    window.__maplibreProto.planMap = planMap;
    window.__maplibreProto.planPaintInfo = planPaintInfo;
  }
  // Chọn lô độc lập trên nửa phải (không xóa chọn bên trái).
  try {
    await ensureRightLotInteraction(planMap);
  } catch (err) {
    console.warn('[maplibre] right lots', err);
  }
  // Giải thửa đang bật → gắn PMTiles lên planMap (cả hai nửa).
  try {
    const { syncCadastreSplitMaps } = await import('./cadastreGl.js');
    syncCadastreSplitMaps();
  } catch (err) {
    console.warn('[maplibre] cadastre split', err);
  }
  const layerN = (planMap.getStyle()?.layers || []).filter((l) => String(l.id).startsWith('plan-')).length;
  console.info('[maplibre] planMap ready, plan-* layers:', layerN, 'kind:', splitKind);
  return planMap;
}

let rightLotsApi = null;

async function ensureRightLotInteraction(map) {
  if (!map) return null;
  if (rightLotsApi) return rightLotsApi;
  const { initLotInteraction } = await import('./lots/index.js');
  const { HOST_ID_RIGHT } = await import('./lots/panel.js');
  rightLotsApi = initLotInteraction(map, {
    exposeGlobal: true,
    hostId: HOST_ID_RIGHT,
    globalKey: '__maplibreLotsRight'
  });
  if (window.__maplibreProto) window.__maplibreProto.rightLotsApi = rightLotsApi;
  return rightLotsApi;
}

function destroyRightLotInteraction() {
  try { rightLotsApi?.destroy?.(); } catch { /* */ }
  rightLotsApi = null;
  try { delete window.__maplibreLotsRight; } catch { window.__maplibreLotsRight = null; }
  if (window.__maplibreProto) window.__maplibreProto.rightLotsApi = null;
  try {
    document.getElementById('maplibreLotsPanelRight')?.remove();
  } catch { /* */ }
}

export function destroyPlanMap() {
  clearSync();
  destroyRightLotInteraction();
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

export function getSplitKindGl() {
  return splitKind;
}

export async function setSplitKindGl(kind) {
  const k = kind === 'offset' ? 'offset' : 'same';
  storeKind(k);
  if (k === splitKind) return;
  splitKind = k;
  if (!split) {
    paintKindButtons();
    return;
  }
  // Chỉ đổi layout CSS + resize + giữ camera — không destroy/recreate, không tô lại lớp, không fit thành phố.
  const focus = mainMap?.getCenter?.();
  const zoom = mainMap?.getZoom?.();
  const bearing = mainMap?.getBearing?.() || 0;
  const pitch = mainMap?.getPitch?.() || 0;
  applyChrome();
  await new Promise((r) => requestAnimationFrame(r));
  try {
    mainMap?.resize();
    planMap?.resize();
    if (mainMap && planMap && focus) {
      syncing = true;
      try {
        const cam = { center: focus, zoom, bearing, pitch };
        mainMap.jumpTo(cam);
        planMap.jumpTo(cam);
      } finally {
        requestAnimationFrame(() => { syncing = false; });
      }
    }
  } catch { /* */ }
  document.dispatchEvent(new CustomEvent('qh:view-change', {
    detail: { view: 'QH', split, kind: splitKind, engine: 'maplibre', kindOnly: true }
  }));
}

export async function setSplitGl(want) {
  split = !!want;
  if (split) {
    // Khôi phục tiêu đề (pill) nếu từng ẩn — cần nút × tắt chia đôi.
    try {
      document.documentElement.classList.remove('title-dismissed');
      localStorage.removeItem('qhhue_title_off');
    } catch { /* */ }
    await createPlanMap();
    applyChrome();
    await new Promise((r) => requestAnimationFrame(r));
    try {
      mainMap?.resize();
      planMap?.resize();
      await paintUrbanPairIfNeeded();
      if (splitKind === 'offset') alignSplitCityFrames();
      else if (mainMap && planMap) syncFrom(mainMap, planMap);
    } catch { /* */ }
    const x = document.getElementById('btnTitleDismiss');
    if (x) {
      x.title = 'Tắt chia đôi màn hình';
      x.setAttribute('aria-label', 'Tắt chia đôi màn hình');
    }
  } else {
    try { window.__maplibreLots?.api?.clear?.(); } catch { /* */ }
    destroyPlanMap();
    applyChrome();
    const x = document.getElementById('btnTitleDismiss');
    if (x) {
      x.title = 'Ẩn tiêu đề';
      x.setAttribute('aria-label', 'Ẩn tiêu đề');
    }
  }
  document.dispatchEvent(new CustomEvent('qh:view-change', {
    detail: { view: 'QH', split, kind: splitKind, engine: 'maplibre' }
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
    if (!split || splitKind === 'offset') return;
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
  div.addEventListener('keydown', (e) => {
    if (!split || splitKind === 'offset') return;
    const step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === 'ArrowLeft') dividerRatio -= step;
    else if (e.key === 'ArrowRight') dividerRatio += step;
    else if (e.key === 'Home') dividerRatio = 0.02;
    else if (e.key === 'End') dividerRatio = 0.98;
    else return;
    e.preventDefault();
    dividerRatio = Math.min(0.98, Math.max(0.02, dividerRatio));
    updateDivider();
  });
}

/** Menu Đồng tâm / Lệch tâm — MapLibre boot sớm thoát app.js nên gắn tại đây. */
function initCompareChooserGl() {
  const btn = document.getElementById('btnToggleCompare');
  const menu = document.getElementById('compareChooser');
  if (!btn || !menu || btn.dataset.mlCompare) return;
  btn.dataset.mlCompare = '1';

  const close = () => {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  };
  const open = () => {
    paintKindButtons();
    menu.hidden = false;
    const r = btn.getBoundingClientRect();
    const top = Math.max(4, Math.min(r.top, window.innerHeight - menu.offsetHeight - 4));
    menu.style.left = `${Math.round(r.left - menu.offsetWidth - 6)}px`;
    menu.style.top = `${Math.round(top)}px`;
    btn.setAttribute('aria-expanded', 'true');
  };

  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (split) {
      await setSplitGl(false);
      close();
      return;
    }
    if (menu.hidden) open();
    else close();
  });

  menu.addEventListener('click', async (e) => {
    const item = e.target.closest('[data-split-kind]');
    if (!item) return;
    e.stopPropagation();
    const kind = item.dataset.splitKind === 'offset' ? 'offset' : 'same';
    await setSplitKindGl(kind);
    if (!split) await setSplitGl(true);
    close();
  });

  // Seg trên tiêu đề bản đồ (nếu có)
  document.querySelectorAll('.map-title-seg[data-split-kind]').forEach((el) => {
    if (el.dataset.mlSeg) return;
    el.dataset.mlSeg = '1';
    el.addEventListener('click', async () => {
      const kind = el.dataset.splitKind === 'offset' ? 'offset' : 'same';
      await setSplitKindGl(kind);
      if (!split) await setSplitGl(true);
    });
  });

  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#tbViewPick, #compareChooser, #btnToggleCompare, #viewChooser')) return;
    close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}

function initResizeWatch() {
  const area = document.getElementById('mapArea');
  if (!area || !window.ResizeObserver || resizeObs) return;
  resizeObs = new ResizeObserver(() => {
    if (!split) return;
    try {
      mainMap?.resize();
      planMap?.resize();
    } catch { /* */ }
    updateDivider();
    if (mainMap && planMap) syncFrom(mainMap, planMap);
  });
  resizeObs.observe(area);
}

export function initPlanMapGl(main, libs, { clonePlanningLayers } = {}) {
  mainMap = main;
  maplibregl = libs.maplibregl;
  Protocol = libs.Protocol;
  clonePlanning = clonePlanningLayers || null;
  splitKind = readStoredKind();
  initCompareChooserGl();
  initDividerDrag();
  initResizeWatch();
  applyChrome();
  attachPlanMapGlApi(window.__maplibreProto);
}

/** Gắn API chia đôi lên `__maplibreProto` (gọi lại sau khi boot gán object mới). */
export function attachPlanMapGlApi(target) {
  const t = target || (window.__maplibreProto ||= {});
  t.setSplitGl = setSplitGl;
  t.setSplitKindGl = setSplitKindGl;
  t.getSplitKindGl = getSplitKindGl;
  t.isSplitGlOn = isSplitGlOn;
  t.getPlanMapGl = getPlanMapGl;
  t.alignSplitCityFrames = alignSplitCityFrames;
  t.paintUrbanPairIfNeeded = paintUrbanPairIfNeeded;
  if (planMap) t.planMap = planMap;
  return t;
}

export function glMapCount() {
  return document.querySelectorAll('.maplibregl-map').length;
}

export { MAX_GL_MAPS };
