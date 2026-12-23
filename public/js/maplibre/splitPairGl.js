// Chia đôi màn hình MapLibre — chọn cấp quy hoạch / lớp độc lập cho nửa trái và nửa phải (#splitSideLeft / #splitSideRight).
// Parity Leaflet: splitPair.js giữ trạng thái cặp; các lớp Leaflet (urbanAreaLayer, qh756SddLayer, qhc2045Layer,
// projectLayer, mapEngine) không chạy trên MapLibre nên module này tô từng nửa bằng lớp MapLibre tương ứng.
//   ht    → hệ thống đô thị hiện trạng (QĐ 614)
//   qh    → hệ thống đô thị quy hoạch (QĐ 756)
//   qh756 → SDĐ QH thành phố Huế (756) — mount trực tiếp lên đúng map (không chỉ copy)
//   qhc25 → sơ đồ tổ chức không gian QHC 1/25.000 (108) + ranh phường
//   qhc10 → lô QHC 1/10.000 + ranh đồ án QHC (nới minzoom khi chia đôi)
//   qhpk  → lô QHPK 1/2.000 (+ bridge pilot)
//   qhct  → ranh đồ án QHCT (+ lô nếu đang bật như cấp QHCT)
import {
  initSplitPair, getSplitSides, isLevelPair, isAdminUrbanSplit, onSplitPair, SPLIT_PAIR_EVENT
} from '../splitPair.js';
import { isSplitGlOn, getPlanMapGl } from './planMapGl.js';
import { setMapPlanAllow, setSplitPlanLowZoom } from './planning.js';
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

/** Mọi id droplist — dùng trong test + mountSide. */
export const SPLIT_SIDE_IDS = ['ht', 'qh', 'qh756', 'qhc25', 'qhc10', 'qhpk', 'qhct'];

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

/** Chép source GeoJSON + layer từ map chính sang planMap; cập nhật data nếu source đã có. */
function copyLayersToPlan(plan, ids) {
  if (!mainMap || !plan || plan === mainMap) return 0;
  let copied = 0;
  const layers = (mainMap.getStyle()?.layers || []).filter((l) => ids.includes(String(l.id || '')));
  for (const layer of layers) {
    const sid = layer.source;
    if (sid && mainMap.getSource(sid)) {
      try {
        const spec = mainMap.getSource(sid).serialize();
        delete spec.id;
        if (!plan.getSource(sid)) {
          plan.addSource(sid, spec);
        } else if (spec.data != null && typeof plan.getSource(sid).setData === 'function') {
          plan.getSource(sid).setData(spec.data);
        }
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

function allowedSlugs(side) {
  if (side === 'qhc10') return ['qhc_10000'];
  if (side === 'qhpk') return sourcesForLevel('qhpk');
  if (side === 'qhct') return ['qhct_500'];
  return null;
}

function mountPlanSources(info, slugs) {
  if (!info?.setPlanVisible) return;
  for (const slug of slugs || []) {
    try { info.setPlanVisible(slug, true); } catch { /* */ }
  }
}

/**
 * Tô một nửa màn hình theo id droplist — mount dữ liệu trực tiếp lên `map`
 * (QH756 / QHC25 trước đây chỉ gắn map chính → nửa phải / đổi pane bị trống mọi zoom).
 */
async function mountSide(map, side, info) {
  if (!map) return;
  const ax = await import('./axisLayers.js');
  const plans = allowedSlugs(side);

  // Ẩn mọi lớp trục so sánh trước khi bật lớp của side.
  setVis(map, AXIS_SIDE_LAYERS, false);
  setSplitPlanLowZoom(map, false);

  if (side === 'ht' || side === 'qh') {
    setMapPlanAllow(map, []);
    try { info?.resync?.(); } catch { /* */ }
    await ax.paintUrbanOnMap(map, side === 'qh' ? 'qh' : 'ht');
    setVis(map, URBAN_LAYERS, true);
    return;
  }

  if (side === 'qh756') {
    setMapPlanAllow(map, []);
    try { info?.resync?.(); } catch { /* */ }
    await ax.ensureQh756Sdd(true, map);
    setVis(map, QH756_LAYERS, true);
    return;
  }

  if (side === 'qhc25') {
    setMapPlanAllow(map, []);
    try { info?.resync?.(); } catch { /* */ }
    // Cần overlay-admin (ranh vàng) trên đúng map; paint HT rồi ẩn tô đô thị.
    await ax.paintUrbanOnMap(map, 'ht');
    setVis(map, URBAN_LAYERS, false);
    await ax.ensureQhc25Vision(true, map);
    if (map === mainMap) {
      try { await ax.ensureQhc25Boundaries(); } catch { /* */ }
    } else {
      // planMap: chỉ cần viền ward + vision (ensureQhc25Boundaries gắn map chính).
      try {
        if (map.getLayer('overlay-admin-fill')) {
          map.setPaintProperty('overlay-admin-fill', 'fill-opacity', 0);
        }
        if (map.getLayer('overlay-admin-line')) {
          map.setLayoutProperty('overlay-admin-line', 'visibility', 'visible');
        }
      } catch { /* */ }
    }
    setVis(map, QHC25_LAYERS, true);
    return;
  }

  // Cấp có PMTiles lô: bật cờ low-zoom TRƯỚC mount để ensurePlanMounted dùng srcMinZ=0.
  if (side === 'qhc10') {
    setSplitPlanLowZoom(map, true);
    if (map === mainMap) {
      try { await ax.ensureQhc10CatalogRanh(true); } catch { /* */ }
    } else {
      copyLayersToPlan(map, QHC10_RANH);
    }
    mountPlanSources(info, plans);
    setMapPlanAllow(map, plans);
    setSplitPlanLowZoom(map, true);
    try { info?.resync?.(); } catch { /* */ }
    setVis(map, QHC10_RANH, true);
    return;
  }

  if (side === 'qhpk') {
    setSplitPlanLowZoom(map, true);
    mountPlanSources(info, plans);
    setMapPlanAllow(map, plans);
    setSplitPlanLowZoom(map, true);
    try { info?.resync?.(); } catch { /* */ }
    return;
  }

  if (side === 'qhct') {
    setSplitPlanLowZoom(map, true);
    if (map === mainMap) {
      try { await ax.ensureQhctCatalogRanh(true); } catch { /* */ }
      try { await ax.ensureQhc25Boundaries(); } catch { /* */ }
    } else {
      copyLayersToPlan(map, [...QHCT_RANH, 'overlay-admin-line']);
    }
    mountPlanSources(info, plans);
    setMapPlanAllow(map, plans);
    setSplitPlanLowZoom(map, true);
    try { info?.resync?.(); } catch { /* */ }
    setVis(map, [...QHCT_RANH, 'overlay-admin-line'], true);
  }
}

async function restoreMain() {
  if (!active) return;
  active = false;
  setSplitPlanLowZoom(mainMap, false);
  const plan = getPlanMapGl();
  if (plan) setSplitPlanLowZoom(plan, false);
  setMapPlanAllow(mainMap, null);
  if (plan) setMapPlanAllow(plan, null);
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

  // Cặp mặc định: trái HT hệ thống đô thị (614) | phải QH hệ thống đô thị (756).
  if (!isLevelPair()) {
    setMapPlanAllow(mainMap, null);
    setMapPlanAllow(plan, null);
    setSplitPlanLowZoom(mainMap, false);
    setSplitPlanLowZoom(plan, false);
    try { mainInfo()?.resync?.(); cloneInfo()?.resync?.(); } catch { /* */ }
    const { paintUrbanSplitPair } = await import('./axisLayers.js');
    const r = await paintUrbanSplitPair(mainMap, plan);
    if (my !== seq) return null;
    lastReport = { mode: 'classic', sides, ok: !!r?.ok };
    return lastReport;
  }

  document.body.classList.remove('admin-urban-split');
  if (my !== seq || !isSplitGlOn()) return null;
  const plan2 = getPlanMapGl();
  if (!plan2) return null;

  await mountSide(mainMap, sides.left, mainInfo());
  if (my !== seq) return null;
  await mountSide(plan2, sides.right, cloneInfo());
  if (my !== seq) return null;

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
    urbanBadge: visOf(map, 'axis-urban-circle'),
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
