// Chia đôi màn hình MapLibre — chọn cấp quy hoạch / lớp độc lập cho nửa trái và nửa phải (#splitSideLeft / #splitSideRight).
// Parity Leaflet: splitPair.js giữ trạng thái cặp; các lớp Leaflet (urbanAreaLayer, qh756SddLayer, qhc2045Layer,
// projectLayer, mapEngine) không chạy trên MapLibre nên module này tô từng nửa bằng lớp MapLibre tương ứng.
//   ht    → hệ thống đô thị hiện trạng (QĐ 614)
//   qh    → hệ thống đô thị quy hoạch (QĐ 756)
//   qh756 → SDĐ QH thành phố Huế (756)
//   qhc25 → sơ đồ tổ chức không gian QHC 1/25.000 (108) + ranh phường
//   qhc10 → lô QHC 1/10.000 + ranh đồ án QHC
//   qhpk  → lô QHPK 1/2.000 (+ bridge pilot)
//   qhct  → ranh đồ án QHCT (+ lô nếu đang bật như cấp QHCT)
import {
  initSplitPair, getSplitSides, isLevelPair, isAdminUrbanSplit, onSplitPair, SPLIT_PAIR_EVENT
} from '../splitPair.js';
import { isSplitGlOn, getPlanMapGl } from './planMapGl.js';
import { setMapPlanAllow } from './planning.js';
import { sourcesForLevel } from './planCatalog.js';
import { browseState } from '../facetStore.js';

const URBAN_LAYERS = [
  'overlay-admin-fill', 'overlay-admin-line',
  'axis-urban-areas-fill', 'axis-urban-outline-line', 'axis-urban-circle', 'axis-urban-label'
];
const QHC25_LAYERS = [
  'axis-qhc25-vision-fill', 'axis-qhc25-vision-water', 'axis-qhc25-vision-green',
  'axis-qhc25-vision-line', 'axis-qhc25-vision-line-dash', 'overlay-admin-line'
];
const QH756_LAYERS = ['axis-qh756-sdd-fill', 'axis-qh756-sdd-line', 'axis-qh756-sdd-label'];
const QHC10_RANH = ['axis-qhc10-catalog-ranh-fill', 'axis-qhc10-catalog-ranh-line', 'axis-qhc10-catalog-ranh-label'];
const QHCT_RANH = ['axis-qhct-catalog-ranh-fill', 'axis-qhct-catalog-ranh-line'];
const AXIS_SIDE_LAYERS = [...new Set([
  ...URBAN_LAYERS, ...QHC25_LAYERS, ...QH756_LAYERS, ...QHC10_RANH, ...QHCT_RANH
])];

let mainMap = null;
let mainPaint = null;
let active = false;
let seq = 0;
let timer = 0;
let lastReport = null;

const proto = () => window.__maplibreProto || {};
const mainInfo = () => mainPaint || proto().paintInfo || null;
const cloneInfo = () => proto().planPaintInfo || null;

function setVis(map, ids, on) {
  if (!map?.getLayer) return;
  for (const id of ids) {
    if (!map.getLayer(id)) continue;
    try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
  }
}

function visOf(map, id) {
  if (!map?.getLayer?.(id)) return 'missing';
  try { return map.getLayoutProperty(id, 'visibility') === 'none' ? 'none' : 'visible'; } catch { return 'visible'; }
}

/** Chép source + layer (kể cả đang ẩn) từ bản đồ chính sang planMap, giữ dữ liệu thật đã tải. */
function copyLayersToPlan(plan, ids) {
  if (!mainMap || !plan || plan === mainMap) return 0;
  let copied = 0;
  const layers = (mainMap.getStyle()?.layers || []).filter((l) => ids.includes(String(l.id || '')));
  for (const layer of layers) {
    const sid = layer.source;
    if (sid && !plan.getSource(sid) && mainMap.getSource(sid)) {
      try {
        const spec = mainMap.getSource(sid).serialize();
        delete spec.id;
        plan.addSource(sid, spec);
      } catch (err) {
        console.warn('[split-pair-gl] copy source', sid, err);
      }
    }
    if (plan.getLayer(layer.id)) continue;
    if (sid && !plan.getSource(sid)) continue;
    try {
      plan.addLayer(JSON.parse(JSON.stringify(layer)));
      copied += 1;
    } catch (err) {
      console.warn('[split-pair-gl] copy layer', layer.id, err);
    }
  }
  return copied;
}

async function ensureSideData(ids) {
  const ax = await import('./axisLayers.js');
  const set = new Set(ids);
  const jobs = [];
  const mount = (slug) => {
    try { mainInfo()?.setPlanVisible?.(slug, true); } catch { /* */ }
    try { cloneInfo()?.setPlanVisible?.(slug, true); } catch { /* */ }
  };
  if (set.has('qh756')) jobs.push(ax.ensureQh756Sdd(true));
  if (set.has('qhc25')) {
    jobs.push(ax.ensureQhc25Vision(true));
    jobs.push(ax.ensureQhc25Boundaries());
  }
  if (set.has('qhc10')) {
    jobs.push(ax.ensureQhc10CatalogRanh(true));
    mount('qhc_10000');
  }
  if (set.has('qhct')) {
    jobs.push(ax.ensureQhctCatalogRanh(true));
    jobs.push(ax.ensureQhc25Boundaries());
  }
  if (set.has('qhpk')) {
    for (const slug of sourcesForLevel('qhpk')) mount(slug);
  }
  await Promise.all(jobs.map((p) => Promise.resolve(p).catch((err) => console.warn('[split-pair-gl] ensure', err))));
}

function allowedSlugs(side) {
  if (side === 'qhc10') return ['qhc_10000'];
  if (side === 'qhpk') return sourcesForLevel('qhpk');
  if (side === 'qhct') return ['qhct_500'];
  return [];
}

function applySide(map, side, info) {
  if (!map) return;
  setMapPlanAllow(map, allowedSlugs(side));
  try { info?.resync?.(); } catch { /* */ }
  if (side === 'ht' || side === 'qh') {
    setVis(map, [...QHC25_LAYERS.filter((id) => id !== 'overlay-admin-line'), ...QH756_LAYERS, ...QHC10_RANH, ...QHCT_RANH], false);
    return; // lớp đô thị do paintUrbanOnMap bật
  }
  setVis(map, AXIS_SIDE_LAYERS, false);
  if (side === 'qh756') setVis(map, QH756_LAYERS, true);
  else if (side === 'qhc25') setVis(map, QHC25_LAYERS, true);
  else if (side === 'qhc10') setVis(map, QHC10_RANH, true);
  else if (side === 'qhct') setVis(map, [...QHCT_RANH, 'overlay-admin-line'], true);
}

async function restoreMain() {
  if (!active) return;
  active = false;
  setMapPlanAllow(mainMap, null);
  try {
    const { syncAxisLayers } = await import('./axisLayers.js');
    const axis = browseState().axis || document.getElementById('layerMain')?.dataset?.active || 'quyhoach';
    await syncAxisLayers(axis);
  } catch (err) {
    console.warn('[split-pair-gl] restore', err);
  }
  try { mainInfo()?.resync?.(); } catch { /* */ }
}

let chain = Promise.resolve();
export function applySplitPairGl() {
  const run = chain.then(() => applySplitPairGlNow(), () => applySplitPairGlNow());
  chain = run.catch(() => {});
  return run;
}

async function applySplitPairGlNow() {
  const my = ++seq;
  const plan = getPlanMapGl();
  if (!isSplitGlOn() || !mainMap || !plan) {
    await restoreMain();
    return null;
  }
  const sides = getSplitSides();
  active = true;

  // Chỉ theo cặp đã chọn trên droplist — không ép theo trục A (tránh click lô / đổi view ghi đè QH756→QHC25).
  if (!isLevelPair()) {
    // Cặp mặc định: trái HT hệ thống đô thị (614) | phải QH hệ thống đô thị (756).
    setMapPlanAllow(mainMap, null);
    setMapPlanAllow(plan, null);
    try { mainInfo()?.resync?.(); cloneInfo()?.resync?.(); } catch { /* */ }
    const { paintUrbanSplitPair } = await import('./axisLayers.js');
    const r = await paintUrbanSplitPair(mainMap, plan);
    if (my !== seq) return null;
    lastReport = { mode: 'classic', sides, ok: !!r?.ok };
    return lastReport;
  }

  document.body.classList.remove('admin-urban-split');
  await ensureSideData([sides.left, sides.right]);
  if (my !== seq || !isSplitGlOn()) return null;
  const plan2 = getPlanMapGl();
  if (!plan2) return null;

  copyLayersToPlan(plan2, AXIS_SIDE_LAYERS);
  const ax = await import('./axisLayers.js');
  if (sides.left === 'ht' || sides.left === 'qh') {
    await ax.paintUrbanOnMap(mainMap, sides.left === 'qh' ? 'qh' : 'ht');
  }
  if (sides.right === 'ht' || sides.right === 'qh') {
    await ax.paintUrbanOnMap(plan2, sides.right === 'qh' ? 'qh' : 'ht');
  }
  if (my !== seq) return null;
  applySide(mainMap, sides.left, mainInfo());
  applySide(plan2, sides.right, cloneInfo());

  lastReport = {
    mode: 'level',
    sides,
    left: describeSide(mainMap, sides.left),
    right: describeSide(plan2, sides.right)
  };
  return lastReport;
}

function describeSide(map, side) {
  return {
    side,
    plans: (map?.getStyle?.()?.layers || [])
      .filter((l) => /^plan-/.test(l.id) && /-solid$/.test(l.id))
      .map((l) => l.id + ':' + visOf(map, l.id)),
    urbanFill: visOf(map, 'overlay-admin-fill'),
    adminLine: visOf(map, 'overlay-admin-line'),
    qhc25: visOf(map, 'axis-qhc25-vision-fill'),
    qh756: visOf(map, 'axis-qh756-sdd-fill'),
    qhc10Ranh: visOf(map, 'axis-qhc10-catalog-ranh-line'),
    qhctRanh: visOf(map, 'axis-qhct-catalog-ranh-line')
  };
}

export function splitPairGlReport() {
  const plan = getPlanMapGl();
  const sides = getSplitSides();
  return {
    split: isSplitGlOn(),
    levelPair: isLevelPair(),
    adminUrban: isAdminUrbanSplit(),
    sides,
    last: lastReport,
    left: mainMap ? describeSide(mainMap, sides.left) : null,
    right: plan ? describeSide(plan, sides.right) : null,
    leftOptions: [...(document.getElementById('splitSideLeft')?.options || [])].map((o) => o.value),
    rightOptions: [...(document.getElementById('splitSideRight')?.options || [])].map((o) => o.value),
    leftValue: document.getElementById('splitSideLeft')?.value,
    rightValue: document.getElementById('splitSideRight')?.value
  };
}

function schedule(delay = 60) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    applySplitPairGl().catch((err) => console.warn('[split-pair-gl]', err));
  }, delay);
}

export function initSplitPairGl(map, paintInfo) {
  mainMap = map;
  mainPaint = paintInfo || null;
  initSplitPair(map);
  onSplitPair(() => schedule(40));
  document.addEventListener(SPLIT_PAIR_EVENT, () => schedule(40));
  document.addEventListener('qh:view-change', (e) => {
    if (e.detail?.engine !== 'maplibre') return;
    // Đổi đồng tâm/lệch tâm (kindOnly): không tô lại lớp — chỉ layout/resize đã xử lý ở planMapGl.
    if (e.detail?.kindOnly) return;
    // Chờ chuyenNganh đặt cặp mặc định HT|QH khi vừa bật chia đôi.
    schedule(e.detail?.split ? 350 : 30);
  });
  const p = proto();
  p.applySplitPairGl = applySplitPairGl;
  p.splitPairGlReport = splitPairGlReport;
}
