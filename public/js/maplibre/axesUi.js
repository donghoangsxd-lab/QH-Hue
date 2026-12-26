// STEP 11 — Sáu trục A–F trên MapLibre: dùng lại panel Leaflet (chuyenNganh / mapLevel),
// nối droplist + checkbox → lớp GL. Không chiếm DOM bằng shell stub.

import { initMapLevel, getLevel, LEVEL_EVENT, DEFAULT_LEVEL } from '../mapLevel.js';
import { initChuyenNganh } from '../chuyenNganh.js';
import { loadFacetCatalog, browseState } from '../facetStore.js';
import { initLegendPanel } from '../legendPanel.js';
import { initLayerDecisions } from '../layerDecisions.js';
import { initProjectLayer } from '../projectLayer.js';
import { initChuongTrinh } from '../chuongTrinh.js';
import { initViewFlow } from '../viewFlow.js';
import { state, parkTierOf, bumpDataVersion } from '../state.js';
import { htPointsForView } from './htScenario.js';
import { onViewChange } from '../planMap.js';
import { infraListUrl } from '../api.js';
import { withAssetVersion } from '../gbaVersion.js';
import { applyTouchGroups, setTouchAlias } from '../touchGroups.js';
import { isMapClickLocked } from './sketchSession.js';
import { applyQhClassification } from '../qhClass.js';
import { refreshGeneralPlanPanel, initGeneralPlanEvents } from '../generalPlanUi.js';
import { LAYER as INFRA_LAYER, HEATMAP_OPACITY } from './infra/constants.js';
import {
  schemesForLevel,
  mergedSourceLevels,
  sourcesForLevel,
  catalogLevelFromUi,
  allSchemeCatalog
} from './planCatalog.js';
import {
  syncAxisLayers,
  syncBridgesToTraffic,
  syncCnFromCheckboxes,
  setAdminUrbanSide,
  setUrbanFillOpacityMul,
  setUrbanFocusDimmed,
  syncUrbanFillOpacity,
  countAdminUrbanFills,
  countDLayersVisible,
  countAxisFeatures,
  countQhctRanhProjects,
  countQhc10RanhProjects,
  ensureQhctCatalogRanh,
  ensureQhc10CatalogRanh,
  AXIS_DATA_GAPS,
  ensureQhc25Raster,
  ensureQhc25Vision,
  ensureQhc10RasterNyi,
  ensureQh756Sdd,
  syncQh756Outlines,
  syncWardLabelVisibility,
  applyBaseBoundVisibility
} from './axisLayers.js';
import { initQhcRasterLayer, rasterRowsHtml, refreshQhcRasterPaint } from '../qhcRasterLayer.js';
import { initQhcRasterOverlay } from './qhcRasterOverlay.js';
import { syncPlanLabelsB } from './planLabelsB.js';
import { initSchemeBridgeGl } from './schemeBridgeGl.js';
import { initQhpkOverlapGl } from './qhpkOverlapGl.js';
import { setWardNames } from '../basemap.js';
import { initRoadNetworkGl } from './roadNetworkGl.js';
import { initQhcRoadsGl } from './qhcRoadsGl.js';
import { initGt25GisGl } from './gt25GisGl.js';
import { initHtktGisGl } from './htktGisGl.js';
import { initQhpkRanhGl, ensureQhpkCatalogRanh, countQhpkRanhProjects } from './qhpkRanhGl.js';
import {
  onRanhAxisLevel,
  registerRanhProviders,
  registerRanhRuntime,
  wireRanhLegend,
  applyRanhVisibility
} from './ranhLayer.js';
import { initCadastreGl } from './cadastreGl.js';
import { initGbaFootprintGl } from './gbaFootprintGl.js';
import { qhc10SchemeListLabel } from '../qhc10ListLabels.js';
import { initViolateGl } from './violateGl.js';
import { initNguonNuocGl } from './nguonNuocGl.js';
import { initOsmOpenGl } from './osmOpenGl.js';
import { initSatRasterGl } from './satRasterGl.js';
import { initPopRasterGl } from './popRasterGl.js';
import { initDrainageGl } from './drainageGl.js';
import { initBasinGl } from './basinGl.js';
import { initFloodSimGl } from './floodSimGl.js';
import { initTruotLoGl } from './truotLoGl.js';
import { initTreePriorityGl } from './treePriorityGl.js';
import { initRiskInfraGl } from './riskInfraGl.js';
import { hasSharedCamera } from '../viewLink.js';

/** chk_* HTXH → mã type điểm (TT16). */
const CHK_TO_TYPES = {
  chk_c1: ['1-CV'],
  chk_c2: ['2-BDX'],
  chk_c3: ['3-MN'],
  chk_c4: ['4-TH'],
  chk_c5: ['5-THCS'],
  chk_c10: ['6-THPT'],
  chk_c6: ['7-YT'],
  chk_c7: ['8-VH'],
  chk_c8: ['9-TM'],
  chk_c9: ['12-CSD'],
  chk_c11: ['13-BUS'],
  chk_c12: ['10-PCCC'],
  chk_c13: ['11-NT'],
  chk_nt_grave: ['11-NT'],
  chk_nt_funeral: ['11-NT'],
  chk_c14: ['14-NOXH']
};

const ICON_GROUPS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c10', 'c6', 'c7', 'c8', 'c9', 'c11', 'c12', 'c13'];

/** Cấp droplist Leaflet → slug nguồn PMTiles gộp (null = tắt lô gộp). */
const LEVEL_TO_SOURCE = {
  urban: null,
  qh756: null,
  qhc25: null,
  qhc10: 'qhc_10000',
  qhpk: 'qhpk_2000',
  qhct: 'qhct_500',
  ctkh: null
};

const SECTOR_TO_CN = {
  'giao-thong': 'cn_giao_thong',
  'cap-nuoc': 'cn_cap_nuoc',
  'cap-dien': 'cn_cap_dien',
  'san-nen-thoat-mua': 'cn_san_nen_thoat_mua',
  'thoat-nuoc-thai': 'cn_thoat_nuoc_thai',
  'chat-thai-ran-nghia-trang': 'cn_chat_thai_ran_nghia_trang',
  'thong-tin-lien-lac': 'cn_thong_tin_lien_lac',
  sdd: 'cn_sdd'
};

let booted = false;
let ctx = null;

function isMapLibre() {
  return window.__qhMapEngine === 'maplibre' || document.documentElement.dataset.engine === 'maplibre';
}

function paintInfo() {
  return ctx?.paintInfo || window.__maplibreProto?.paintInfo || null;
}

function infraApi() {
  return window.__maplibreInfra || window.__maplibreProto?.infraApi || null;
}

function mapGl() {
  return ctx?.map || window.__maplibreProto?.map || null;
}

function withMergedRadius(list, qh) {
  return (list || []).map((it) => {
    if (!it.touchIds || it.type !== '1-CV') return it;
    const size = qh ? (Number(it.sizeQH) || 0) : (Number(it.sizeHT) || Number(it.size) || 0);
    if (!(size > 0)) return it;
    return { ...it, radius: parkTierOf(size, it.nhomHaTang).radius };
  });
}

async function loadTouchGroups() {
  try {
    const res = await fetch('data/infra-touch-groups.json');
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.groups) ? data.groups : [];
  } catch {
    return [];
  }
}

function syncLayerCount() {
  const layerCount = document.getElementById('layerCount');
  const tabCount = document.getElementById('infraTabCount');
  const on = ICON_GROUPS.filter((k) => document.getElementById(`chk_${k}`)?.checked).length;
  if (layerCount) {
    layerCount.textContent = `${on}/${ICON_GROUPS.length}`;
    layerCount.classList.toggle('none', on === 0);
  }
  if (tabCount) tabCount.textContent = `(${on}/${ICON_GROUPS.length})`;
}

function activeHtTypes() {
  const types = new Set();
  for (const [chk, codes] of Object.entries(CHK_TO_TYPES)) {
    if (!document.getElementById(chk)?.checked) continue;
    codes.forEach((c) => types.add(c));
  }
  return { types };
}

function applyHtPointFilter() {
  const map = mapGl();
  if (!map) return;
  const { types } = activeHtTypes();
  const allowed = [...types];
  const typeFilter = allowed.length
    ? ['in', ['get', 'type'], ['literal', allowed]]
    : ['==', ['get', 'type'], '__none__'];
  // Giữ tách approved/pending như layers.js — không đè mất filter duyệt.
  const approveFilter = {
    [INFRA_LAYER.htCircle]: ['!=', ['get', 'approved'], false],
    [INFRA_LAYER.htPending]: ['any',
      ['==', ['get', 'approved'], false],
      ['==', ['get', 'TrangThai'], false]
    ]
  };
  for (const lid of [INFRA_LAYER.htCircle, INFRA_LAYER.htPending]) {
    if (!map.getLayer(lid)) continue;
    try {
      map.setFilter(lid, ['all', typeFilter, approveFilter[lid]]);
    } catch { /* */ }
  }
  // Checkbox → pie; visibility icon do htPieCluster (ẩn khi pie, hiện khi bung).
  try { window.__maplibreHtPie?.refresh?.(); } catch { /* */ }
  if (window.__maplibreHtPie?.getMode?.() !== 'pie') {
    for (const lid of [INFRA_LAYER.htCircle, INFRA_LAYER.htPending]) {
      if (!map.getLayer(lid)) continue;
      try {
        map.setLayoutProperty(lid, 'visibility', allowed.length ? 'visible' : 'none');
      } catch { /* */ }
    }
  }
}

function applyLevelToGl(level) {
  const info = paintInfo();
  if (!info?.setPlanVisible) return;
  const want = LEVEL_TO_SOURCE[level] ?? null;
  const catLevel = catalogLevelFromUi(level);
  // QHPK: qhpk_2000 + bridge qhpk-pilot (z10–13) + qhct_500 (z≥14 handoff).
  const needed = new Set(catLevel ? sourcesForLevel(catLevel) : []);
  const knownMerged = new Set(mergedSourceLevels().map((row) => row.sourceSlug));
  for (const row of mergedSourceLevels()) {
    info.setPlanVisible(row.sourceSlug, needed.has(row.sourceSlug));
  }
  // Bật/tắt nguồn bridge lẻ (slug qhct-* → plan-<slug>).
  for (const sid of needed) {
    if (knownMerged.has(sid)) continue;
    info.setPlanVisible(sid, true);
  }
  if (info.plans) {
    for (const plan of info.plans) {
      if (!plan?.pilotBridge) continue;
      if (!needed.has(plan.slug)) info.setPlanVisible(plan.slug, false);
    }
  }
  if (catLevel === 'qhpk') {
    const allow = schemesForLevel('qhpk').map((s) => s.slug);
    info.setSchemeAllowlist?.(allow, allSchemeCatalog().map((s) => s.slug));
  } else {
    info.clearSchemeVisibility?.();
    // Rời QHPK → tắt bridge để khỏi đè QHCT gộp / tốn Range.
    if (info.plans) {
      for (const plan of info.plans) {
        if (plan?.pilotBridge) info.setPlanVisible(plan.slug, false);
      }
    }
  }
  // QHC10/QHCT/QHPK: ranh catalog GeoJSON → ẩn PMTiles ranh (tránh bbox cam + tileEdgeLine mất cạnh).
  // PMTiles ranh_do_an chỉ còn fill opacity 0 — luôn ẩn; nét ranh từ GeoJSON LineString (ranhLayer.js).
  info.setPlanVisible?.('ranh_do_an', false);
  const cap = level === 'qhct' ? 'qhct'
    : level === 'qhpk' ? null
      : level === 'qhc10' ? 'qhc'
        : null;
  try { info.styleRanhForCap?.(cap); } catch { /* */ }
  try { syncPlanLabelsB(mapGl(), { cap, paintInfo: info }); } catch { /* */ }
  ensureQhc25Raster(level === 'qhc25').catch(() => {});
  // Vision vector: không chỉ dựa syncAxisLayers (boot dài / timeout 40s) — bật theo checkbox.
  {
    const wantVision = level === 'qhc25' && !!document.getElementById('chk_qhc25')?.checked;
    ensureQhc25Vision(wantVision).catch(() => {});
  }
  ensureQhc10RasterNyi(level === 'qhc10');
  ensureQh756Sdd(level === 'qh756').catch(() => {});
  // Mở tab trục B (QHC10/QHPK/QHCT) → ranh quy hoạch mặc định ẨN; bật từ chú giải «Ranh quy hoạch».
  onRanhAxisLevel(level);
}

function applySectorCn(sector, on) {
  const api = infraApi();
  const key = SECTOR_TO_CN[sector];
  if (!api || !key) return;
  // Tôn trọng on nếu gọi tường minh; mặc định đồng bộ từ mọi checkbox ngành.
  const want = on == null ? undefined : !!on;
  if (want != null) {
    try { api.setLayerVisible(key, want); } catch (err) {
      console.warn('[maplibre-axes] cn layer', key, err);
    }
  } else {
    syncCnFromCheckboxes();
    return;
  }
  if (sector === 'giao-thong' || key === 'cn_giao_thong') {
    try { syncBridgesToTraffic(); } catch { /* */ }
  }
}

/**
 * Bay tới điểm — zoom MapLibre = Leaflet − 1; lệch panel trái/phải như Leaflet flyToVisible.
 * @param {number} lat
 * @param {number} lng
 * @param {number} [leafletZoom=17]
 * @param {{ duration?: number, animate?: boolean }} [opts]
 */
export function flyToVisibleGl(lat, lng, leafletZoom = 17, opts = {}) {
  const map = mapGl();
  if (!map || !Number.isFinite(+lat) || !Number.isFinite(+lng)) return false;
  const zoom = Math.max(0, Number(leafletZoom) - 1);
  const { left, right } = glSidePad();
  const shift = (left - right) / 2;
  let center = [+lng, +lat];
  try {
    if (shift && typeof map.project === 'function' && typeof map.unproject === 'function') {
      const p = map.project(center, zoom);
      const shifted = map.unproject([p.x - shift, p.y], zoom);
      center = [shifted.lng, shifted.lat];
    }
  } catch { /* */ }
  const ms = opts.animate === false ? 0 : Math.round((opts.duration ?? 0.8) * 1000);
  try {
    map.flyTo({ center, zoom, duration: ms, essential: true });
    return true;
  } catch {
    return false;
  }
}

function setHeatVisibleGl(on) {
  const api = infraApi();
  const map = mapGl();
  const id = INFRA_LAYER.heatmap;
  // Bảo đảm nguồn điểm đã nạp (loadInfraForGl có thể xong sau boot).
  const heatPts = htPointsForView();
  if (on && api?.setHtPoints && Array.isArray(heatPts) && heatPts.length) {
    try { api.setHtPoints(heatPts); } catch { /* */ }
  }
  try { api?.setLayerVisible?.('heatmap', !!on); } catch { /* */ }
  // P4: lớp mật độ điểm cũ luôn ẩn — api điều khiển ảnh lưới số nhóm 0–8.
  if (map?.getLayer(id)) {
    try { map.setLayoutProperty(id, 'visibility', 'none'); } catch { /* */ }
  }
  const heatBox = document.getElementById('heatBox');
  const heatLegend = document.getElementById('heatLegend');
  if (heatBox) heatBox.style.display = on ? '' : 'none';
  if (heatLegend) heatLegend.hidden = !on;
  return !!on;
}

function setHeatOpacityGl(val) {
  const map = mapGl();
  const id = INFRA_LAYER.heatmap;
  const opacity = Math.max(0, Math.min(1, Number(val)));
  if (!map?.getLayer(id) || !Number.isFinite(opacity)) return;
  try { window.__maplibreInfra?.setHeatOpacity?.(opacity); } catch { /* */ }
  try { if (map.getLayer(id) && map.getLayer(id).type === 'heatmap') map.setPaintProperty(id, 'heatmap-opacity', opacity); } catch { /* */ }
}

function wireHeatmap() {
  const chk = document.getElementById('chk_heat');
  if (chk && !chk.dataset.mlHeat) {
    chk.dataset.mlHeat = '1';
    chk.addEventListener('change', () => setHeatVisibleGl(!!chk.checked));
  }
  const slider = document.getElementById('heatOpacity');
  if (slider && !slider.dataset.mlHeat) {
    slider.dataset.mlHeat = '1';
    slider.addEventListener('input', () => setHeatOpacityGl(Number(slider.value) / 100));
  }
  setHeatVisibleGl(!!chk?.checked);
  if (slider) setHeatOpacityGl(Number(slider.value) / 100);
  else setHeatOpacityGl(HEATMAP_OPACITY);
}

function wireArchClicks() {
  const map = mapGl();
  if (!map || map.__archClickBound) return;
  map.__archClickBound = true;
  map.on('click', 'axis-arch-circle', (e) => {
    if (isMapClickLocked()) return;
    const id = e.features?.[0]?.properties?.id;
    if (!id) return;
    e.originalEvent?.stopPropagation?.();
    import('../chuyenNganh.js').then((m) => {
      if (typeof m.revealArch === 'function') m.revealArch(id);
      else if (typeof m.focusArch === 'function') m.focusArch(id);
    }).catch(() => {});
  });
  map.on('mouseenter', 'axis-arch-circle', () => {
    try { map.getCanvas().style.cursor = 'pointer'; } catch { /* */ }
  });
  map.on('mouseleave', 'axis-arch-circle', () => {
    try { map.getCanvas().style.cursor = ''; } catch { /* */ }
  });
}

function wireHtEyeButtons() {
  const btnEye = document.getElementById('btnToggleAllIcons');
  if (btnEye && !btnEye.dataset.mlAxes) {
    btnEye.dataset.mlAxes = '1';
    btnEye.addEventListener('click', () => {
      const allOn = ICON_GROUPS.every((k) => document.getElementById(`chk_${k}`)?.checked);
      ICON_GROUPS.forEach((k) => {
        const chk = document.getElementById(`chk_${k}`);
        if (!chk || chk.checked === !allOn) return;
        chk.checked = !allOn;
        chk.dispatchEvent(new Event('change', { bubbles: true }));
      });
      syncLayerCount();
      applyHtPointFilter();
    });
  }
  ICON_GROUPS.forEach((k) => {
    const chk = document.getElementById(`chk_${k}`);
    if (!chk || chk.dataset.mlAxes) return;
    chk.dataset.mlAxes = '1';
    chk.addEventListener('change', () => {
      syncLayerCount();
      applyHtPointFilter();
    });
  });
  ['chk_nt_grave', 'chk_nt_funeral'].forEach((id) => {
    const chk = document.getElementById(id);
    if (!chk || chk.dataset.mlAxes) return;
    chk.dataset.mlAxes = '1';
    chk.addEventListener('change', () => applyHtPointFilter());
  });
  syncLayerCount();
}

function wireAdminOverlay() {
  if (document.documentElement.dataset.mlBaseBound) return;
  document.documentElement.dataset.mlBaseBound = '1';
  const sync = () => {
    applyBaseBoundVisibility().catch(() => {});
  };
  // #chk_bound = Lớp nền «Ranh giới 40 Phường Xã» (độc lập trục).
  // #chk_urban / #chk_dvhc = tô/badge trục A.
  ['chk_bound', 'chk_urban', 'chk_dvhc'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el || el.dataset.mlAxes) return;
    el.dataset.mlAxes = '1';
    el.addEventListener('change', sync);
  });
  const btnNames = document.getElementById('btnWardNames');
  if (btnNames && !btnNames.dataset.mlAxes) {
    btnNames.dataset.mlAxes = '1';
    // app.js return sớm trên MapLibre → initBasemapUi không chạy; gắn setWardNames tại đây.
    btnNames.addEventListener('click', () => {
      setWardNames(document.body.classList.contains('ward-names-off'));
      queueMicrotask(() => syncWardLabelVisibility());
    });
  }
  setWardNames(!document.body.classList.contains('ward-names-off'));
  sync();
  wireAdminUrbanClick();
}

/**
 * Click trục A trên MapLibre: tab Đô thị / ĐVHC → consumeAdminHybridClick
 * (Leaflet gắn qua map.on('click') trong app.js; ML không có L.map).
 * Badge đô thị → URBAN_PICK_EVENT (parity urbanAreaLayer).
 *
 * Ưu tiên hit-test: badge (circle/label) trước outline/fill — tránh ký hiệu loại I
 * («Thành phố Huế») nằm trên polygon loại II («Khu vực đô thị trung tâm») bị chọn nhầm.
 */
function wireAdminUrbanClick() {
  const map = mapGl();
  if (!map || document.documentElement.dataset.mlAdminUrbanClick) return;
  document.documentElement.dataset.mlAdminUrbanClick = '1';

  const BADGE_LAYERS = ['axis-urban-circle', 'axis-urban-label'];
  const GEOM_LAYERS = ['axis-urban-outline-line', 'axis-urban-areas-fill'];
  const BADGE_PAD_PX = 10;
  let urbanPickHandled = false;

  const liveLayer = (id) => {
    try {
      return !!(map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none');
    } catch {
      return false;
    }
  };

  /** Badge trước, rồi nét/tô — cùng điểm có thể trúng cả I và II. */
  const preferUrbanIdAt = (point) => {
    if (!point) return null;
    const box = [
      [point.x - BADGE_PAD_PX, point.y - BADGE_PAD_PX],
      [point.x + BADGE_PAD_PX, point.y + BADGE_PAD_PX]
    ];
    for (const id of BADGE_LAYERS) {
      if (!liveLayer(id)) continue;
      try {
        const hits = map.queryRenderedFeatures(box, { layers: [id] });
        const uid = hits[0]?.properties?.id;
        if (uid) return String(uid);
      } catch { /* */ }
    }
    for (const id of GEOM_LAYERS) {
      if (!liveLayer(id)) continue;
      try {
        const hits = map.queryRenderedFeatures(point, { layers: [id] });
        const uid = hits[0]?.properties?.id;
        if (uid) return String(uid);
      } catch { /* */ }
    }
    return null;
  };

  const markUrbanHandled = (e) => {
    urbanPickHandled = true;
    queueMicrotask(() => { urbanPickHandled = false; });
    try {
      e.originalEvent?.stopImmediatePropagation?.();
      e.originalEvent?.stopPropagation?.();
      e.preventDefault?.();
    } catch { /* */ }
  };

  const dispatchUrbanPick = (id) => {
    const side = document.body.classList.contains('urban-plan-on-base') ? 'QH' : 'HT';
    // qh:urban-pick → viewFlow/onUrbanPick (initViewFlow từ bootAxesUi).
    document.dispatchEvent(new CustomEvent('qh:urban-pick', { detail: { id, side } }));
  };

  const onUrbanLayer = (e) => {
    if (isMapClickLocked() || urbanPickHandled) return;
    if (!document.body.classList.contains('dothi-browse')
      && !document.body.classList.contains('dvhc-browse')) return;
    // Không tin e.features[0] của lớp vừa bắn — lớp fill loại II có thể nằm dưới badge I.
    const id = preferUrbanIdAt(e.point) || e.features?.[0]?.properties?.id;
    if (!id) return;
    markUrbanHandled(e);
    if (document.body.classList.contains('dvhc-browse')) {
      document.dispatchEvent(new CustomEvent('qh:dvhc-at', {
        detail: { lat: e.lngLat.lat, lng: e.lngLat.lng }
      }));
      return;
    }
    dispatchUrbanPick(id);
  };

  const onMap = async (e) => {
    if (isMapClickLocked() || urbanPickHandled) return;
    if (!document.body.classList.contains('dothi-browse')
      && !document.body.classList.contains('dvhc-browse')) return;
    if (e?.originalEvent?.defaultPrevented) return;
    // Badge/ranh đã chọn ở layer handler — không gọi at() (bỏ qua city → loại II).
    if (document.body.classList.contains('dothi-browse')) {
      const id = preferUrbanIdAt(e.point);
      if (id) {
        markUrbanHandled(e);
        dispatchUrbanPick(id);
        return;
      }
    }
    try {
      const { consumeAdminHybridClick } = await import('../adminMapPick.js');
      const latlng = { lat: e.lngLat.lat, lng: e.lngLat.lng };
      const handled = await consumeAdminHybridClick(latlng, null, e.originalEvent);
      if (handled) {
        try {
          e.originalEvent?.stopImmediatePropagation?.();
          e.originalEvent?.stopPropagation?.();
          e.preventDefault?.();
        } catch { /* */ }
      }
    } catch (err) {
      console.warn('[maplibre-axes] adminUrbanClick', err);
    }
  };

  // Badge + label + ranh/tô → cùng handler ưu tiên; map click sau.
  for (const lyr of [...BADGE_LAYERS, ...GEOM_LAYERS]) {
    try { map.on('click', lyr, onUrbanLayer); } catch { /* */ }
  }
  map.on('click', onMap);
  document.documentElement.dataset.mlAdminUrbanClickBound = '1';
  // Hover tip đô thị/phường — tách click; một Popup + throttle rAF.
  import('./urbanHoverGl.js').then((m) => {
    try { m.wireUrbanHoverGl(map); } catch (err) {
      console.warn('[maplibre-axes] urbanHover', err);
    }
  }).catch((err) => console.warn('[maplibre-axes] urbanHover import', err));
}

/** Click ranh / ghim đầu tư (axis-invest-* + infra-invest-*) → #investCard. */
function wireInvestMapClicks() {
  const map = mapGl();
  if (!map || map.__investClickBound) return;
  map.__investClickBound = true;
  const layers = ['infra-invest-fill', 'infra-invest-line', 'axis-invest-circle'];
  const onHit = (e) => {
    if (isMapClickLocked()) return;
    const props = e.features?.[0]?.properties;
    if (!props) return;
    try { e.originalEvent?.stopPropagation?.(); } catch { /* */ }
    import('../investLayer.js').then((m) => {
      if (typeof m.openInvestFromMapHit === 'function') {
        void m.openInvestFromMapHit(props);
      }
    }).catch(() => {});
  };
  for (const id of layers) {
    map.on('click', id, onHit);
    map.on('mouseenter', id, () => {
      try { map.getCanvas().style.cursor = 'pointer'; } catch { /* */ }
    });
    map.on('mouseleave', id, () => {
      try { map.getCanvas().style.cursor = ''; } catch { /* */ }
    });
  }
}

/**
 * Ghim + ranh đầu tư theo checkbox nhóm Chú giải (pinGroupsOn).
 * Mặc định tắt hết nhóm → không hiện symbol lẫn fill/line; tick nhóm thì cả hai cùng lọc theo dtGroup.
 */
function wireInvestPinLegend() {
  const map = mapGl();
  if (!map || document.documentElement.dataset.mlInvestPin) return;
  document.documentElement.dataset.mlInvestPin = '1';
  const syncPins = () => {
    const boxes = [...document.querySelectorAll('#legendDauTu input[data-invest-pin]')];
    const allowed = boxes
      .filter((el) => el.checked && el.getAttribute('data-invest-pin') !== 'all')
      .map((el) => el.getAttribute('data-invest-pin'));
    const master = !!document.getElementById('chk_invest')?.checked;
    const on = master && allowed.length > 0;
    const groupFilter = allowed.length
      ? ['in', ['coalesce', ['get', 'dtGroup'], ['get', 'groupId'], ''], ['literal', allowed]]
      : ['==', ['coalesce', ['get', 'dtGroup'], ['get', 'groupId'], ''], '__none__'];
    const pinId = 'axis-invest-circle';
    if (map.getLayer(pinId)) {
      try { map.setLayoutProperty(pinId, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
      if (on) {
        try { map.setFilter(pinId, groupFilter); } catch { /* */ }
      }
    }
    for (const id of [INFRA_LAYER.investFill, INFRA_LAYER.investLine]) {
      if (!map.getLayer(id)) continue;
      try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
      if (on) {
        try { map.setFilter(id, groupFilter); } catch { /* */ }
      }
    }
  };
  document.addEventListener('change', (e) => {
    if (!isMapLibre()) return;
    const t = e.target;
    if (t?.matches?.('input[data-invest-pin]') || t?.id === 'chk_invest') syncPins();
  });
  document.addEventListener('qh:invest-pins', () => {
    if (isMapLibre()) queueMicrotask(syncPins);
  });
  document.addEventListener('qh:axis-shown', (e) => {
    if (e.detail?.id === 'dautu') queueMicrotask(syncPins);
  });
  queueMicrotask(syncPins);
}

function wireInvestLayers() {
  const api = infraApi();
  if (!api) return;
  const sync = () => {
    const apt = !!document.getElementById('chk_c14')?.checked;
    api.setLayerVisible?.(INFRA_LAYER.apartment, apt);
    // Fill/line do wireInvestPinLegend (chk_invest × nhóm chú giải).
    document.dispatchEvent(new CustomEvent('qh:invest-pins'));
  };
  ['chk_invest', 'chk_c14'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el || el.dataset.mlAxes) return;
    el.dataset.mlAxes = '1';
    el.addEventListener('change', sync);
  });
  sync();
}

/** PMTiles CN (màu sector đồng loạt) chỉ trục C; trên B GT25 dùng qhcRoadsGl + gt25GisGl. */
function hideCnPmtiles() {
  const api = infraApi();
  for (const key of api?.getCnLayers?.() || []) {
    try { api.setLayerVisible(key, false); } catch { /* */ }
  }
  try { api?.setLayerVisible?.('roads', false); } catch { /* */ }
  try { syncBridgesToTraffic(); } catch { /* */ }
}

function activeAxisId() {
  try { return browseState()?.axis || document.getElementById('layerMain')?.dataset?.active; }
  catch { return null; }
}

function wireCnLayerChecks() {
  if (document.documentElement.dataset.mlCnWire) return;
  document.documentElement.dataset.mlCnWire = '1';
  document.addEventListener('change', (e) => {
    if (!isMapLibre()) return;
    const t = e.target;
    if (!t || t.type !== 'checkbox') return;
    if (t.hasAttribute('data-cn-layer') || t.hasAttribute('data-cn-scheme')
      || t.hasAttribute('data-htkt-sector') || t.hasAttribute('data-qhc25-sector')) {
      // Đồng bộ theo cờ facetStore sau khi chuyenNganh setLayerOn.
      queueMicrotask(() => {
        if (activeAxisId() === 'hatang') syncCnFromCheckboxes();
        else hideCnPmtiles();
      });
    }
  });
  document.addEventListener('qh:axis-shown', (e) => {
    if (e.detail?.id === 'hatang') {
      queueMicrotask(() => syncCnFromCheckboxes());
    } else if (e.detail?.id) {
      queueMicrotask(() => hideCnPmtiles());
    }
  });
  // PMTiles CN mount xong (async) — chỉ áp checkbox khi đang trục C; không thì giữ tắt.
  document.addEventListener('maplibre-infra:cn-ready', () => {
    if (!isMapLibre()) return;
    if (activeAxisId() === 'hatang') syncCnFromCheckboxes();
    else hideCnPmtiles();
  });
}

async function loadInfraForGl() {
  try {
    const groupsP = loadTouchGroups();
    let res = await fetch(infraListUrl());
    // Wrangler local (:8787) thường 503 khi chưa có API_UPSTREAM — fallback production.
    if (!res.ok) {
      res = await fetch('https://qh-hue.donghoangsxd.workers.dev/api/gee');
    }
    const groups = await groupsP;
    if (!res.ok) throw new Error(`infra ${res.status}`);
    const data = await res.json();
    let raw = data.rawDataList || [];
    let plan = data.planDataList || [];
    if (!data.qhApplied) {
      try {
        const pack = await fetch(withAssetVersion('data/gba/qh-hientrang.json')).then((r) => (r.ok ? r.json() : null));
        if (pack) {
          const applied = applyQhClassification(raw, plan, pack);
          raw = applied.raw;
          plan = applied.plan;
        }
      } catch { /* */ }
    }
    setTouchAlias(groups);
    raw = withMergedRadius(applyTouchGroups(raw, groups), false);
    plan = withMergedRadius(applyTouchGroups(plan, groups), true);
    state.rawDataList = raw;
    state.planDataList = plan;
    bumpDataVersion();

    const api = infraApi();
    if (api?.setHtPoints) api.setHtPoints(htPointsForView());
    applyHtPointFilter();
    document.dispatchEvent(new CustomEvent('infra:ready'));
  } catch (err) {
    console.warn('[maplibre-axes] loadInfra', err);
  }
}

/** Khớp CITY_BOUNDS Leaflet (mapEngine) — [west,south]→[east,north] cho MapLibre. */
export const CITY_BOUNDS_GL = [[107.034, 15.995], [108.195, 16.743]];
/** Cùng CITY_FRAME_SLACK / CITY_FRAME_MIN_PAD trong mapEngine.js. */
const CITY_FRAME_SLACK = 0.16;
const CITY_FRAME_MIN_PAD = 28;
/** Tỷ lệ bề rộng/cao địa lý CITY_BOUNDS — căn hộp fit tránh letterbox Lào bên trái. */
const CITY_BOUNDS_ASPECT = (108.195 - 107.034) / (16.743 - 15.995);
/** Thành phố chiếm ~83% cạnh hạn chế của vùng giữa hai rail. */
const CITY_FRAME_FILL = 0.83;
/** Trần pad trái khi panel thu (chỉ dải trục ~56–78px + khe) — chặn phantom 280px. */
const COLLAPSED_LEFT_MAX = 120;

/** Viewport điện thoại / ngang thấp: không cộng slack 16% lên rail. */
function isCompactCityViewport(w, h) {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('is-phone')) {
    return true;
  }
  return h <= 560 || w <= 840;
}

/** Đo panel trái / dải trục / cột nút phải — khớp khung nhìn giữa hai rail. */
function glSidePad(mapArg) {
  const map = mapArg || mapGl();
  const host = map?.getContainer?.() || document.getElementById('map') || document.body;
  const mr = host.getBoundingClientRect?.() || {
    left: 0, right: window.innerWidth, width: window.innerWidth, top: 0, bottom: window.innerHeight
  };
  let left = 0;
  let right = 0;
  const collapsed = document.body.classList.contains('right-collapsed');
  // Chỉ đo panel khi đang mở — panel thu (opacity/translate) vẫn có getBoundingClientRect ~280px.
  if (!collapsed) {
    const panel = document.getElementById('rightPanel')
      || document.getElementById('layerPanel')
      || document.getElementById('leftPanel');
    if (panel && !panel.hidden) {
      const pr = panel.getBoundingClientRect();
      if (pr.width > 40 && pr.right > mr.left && pr.left < mr.left + mr.width * 0.55) {
        left = Math.max(0, Math.round(pr.right - mr.left));
      }
    }
    if (!left) left = 280;
  } else {
    // Panel thu: CHỈ #axisDock (không fallback 280 — lệch TP sang phải / thấy Lào).
    const dock = document.getElementById('axisDock');
    if (dock && dock.offsetParent !== null) {
      const dr = dock.getBoundingClientRect();
      if (dr.width > 20 && dr.right > mr.left && dr.left < mr.left + 160) {
        left = Math.max(0, Math.round(dr.right - mr.left + 8));
      }
    }
    if (!left) left = 72; // --edge + --phone-axis-w (~56) + khe
    left = Math.min(left, COLLAPSED_LEFT_MAX);
  }
  const tools = document.querySelector('.map-toolbar')
    || document.getElementById('rightTools')
    || document.querySelector('.right-tools, #toolColumn, #mapTools');
  if (tools) {
    const tr = tools.getBoundingClientRect();
    if (tr.width > 24 && tr.left < mr.right && tr.right > mr.left + mr.width * 0.55) {
      right = Math.max(0, Math.round(mr.right - tr.left));
    }
  }
  if (!right) right = 56;
  return { left, right };
}

/** Mép dưới tiêu đề / ô tìm trong khung bản đồ — để fitBounds căn dọc giữa canvas trống. */
function glTopChromePad(map) {
  const host = map?.getContainer?.();
  const mr = host?.getBoundingClientRect?.();
  if (!mr) return 0;
  let bottom = 0;
  for (const id of ['quickLaunchCluster', 'quickLaunch', 'mapTitle']) {
    const el = document.getElementById(id);
    if (!el || el.hidden) continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom > mr.top && r.top < mr.bottom) {
      bottom = Math.max(bottom, Math.round(r.bottom - mr.top + 8));
    }
  }
  return bottom;
}

/**
 * Padding fit CITY_BOUNDS: giữa hai rail thật; ngang thấp không cộng slack 16%.
 * Hộp fit khớp tỷ lệ bounds (~83% chiều cao khả dụng) → TP Huế giữa, không lệch phải / letterbox Lào.
 */
export function cityFramePaddingForMap(map) {
  const canvas = map?.getCanvas?.() || map?.getContainer?.();
  const w = Math.max(1, canvas?.clientWidth || window.innerWidth || 1440);
  const h = Math.max(1, canvas?.clientHeight || window.innerHeight || 900);
  const side = glSidePad(map);
  const topChrome = glTopChromePad(map);
  const compact = isCompactCityViewport(w, h);
  const short = h <= 520;

  let topChromePad;
  let bottomBase;
  if (compact) {
    // Ngang thấp: top ~42 dưới ô tìm gọn; không để chrome + slack 16% nuốt chiều cao.
    topChromePad = short
      ? Math.max(42, Math.min(topChrome || 42, 52))
      : Math.max(42, topChrome || 42);
    bottomBase = short ? 12 : 14;
  } else {
    const y = Math.max(CITY_FRAME_MIN_PAD, Math.round(h * CITY_FRAME_SLACK / 2));
    topChromePad = Math.max(y, topChrome);
    bottomBase = y;
  }

  const left0 = side.left;
  const right0 = side.right;
  const innerW = Math.max(64, w - left0 - right0);
  const innerH = Math.max(64, h - topChromePad - bottomBase);

  // Hộp đích: CITY_BOUNDS chiếm CITY_FRAME_FILL cạnh hạn chế, đúng tỷ lệ lon/lat.
  let targetH = innerH * CITY_FRAME_FILL;
  let targetW = targetH * CITY_BOUNDS_ASPECT;
  if (targetW > innerW * CITY_FRAME_FILL) {
    targetW = innerW * CITY_FRAME_FILL;
    targetH = targetW / CITY_BOUNDS_ASPECT;
  }
  const padX = Math.max(0, Math.round((innerW - targetW) / 2));
  const padY = Math.max(0, Math.round((innerH - targetH) / 2));

  return {
    top: topChromePad + padY,
    bottom: bottomBase + padY,
    left: left0 + padX,
    right: right0 + padX
  };
}

export function cityFramePaddingGl() {
  return cityFramePaddingForMap(mapGl());
}

/** Fit khung toàn thành phố — cùng bounds + padding Leaflet centerOnCity. */
export function fitCityFrameGl({ animate = false } = {}) {
  const map = mapGl();
  if (!map?.fitBounds) return null;
  const padding = cityFramePaddingGl();
  try {
    map.fitBounds(CITY_BOUNDS_GL, {
      padding,
      duration: animate ? 500 : 0,
      essential: true
    });
  } catch { /* */ }
  return getCityFrameBoundsGl();
}

/**
 * PMTiles qhc_10000 header minZoom=10 — dưới đó không có tile → chỉ thấy ranh đỏ.
 * Kẹp zoom ≥ 10 (giữ tâm) khi đang xem QHC 1/10.000 để tô SDĐ như Leaflet tile.
 */
export function ensureQhc10FillZoomGl() {
  const map = mapGl();
  if (!map?.getZoom) return null;
  const z = map.getZoom();
  if (!(z < 10)) return { zoom: z, bumped: false };
  try {
    map.jumpTo({ center: map.getCenter(), zoom: 10 });
  } catch { /* */ }
  return { zoom: map.getZoom(), bumped: true };
}

/** Bounds địa lý đang hiện (sau fit) — parity so với Leaflet ≤ 5% chiều rộng. */
export function getCityFrameBoundsGl() {
  const map = mapGl();
  if (!map?.getBounds) return null;
  try {
    const b = map.getBounds();
    const west = b.getWest();
    const east = b.getEast();
    const south = b.getSouth();
    const north = b.getNorth();
    return {
      west, south, east, north,
      widthDeg: east - west,
      heightDeg: north - south,
      zoom: map.getZoom?.() ?? null,
      padding: cityFramePaddingGl()
    };
  } catch {
    return null;
  }
}

function zoomToSchemeBbox(slug) {
  const map = mapGl();
  if (!map || !slug) return;
  const row = schemesForLevel('qhct').concat(schemesForLevel('qhpk'), schemesForLevel('qhc'))
    .find((s) => s.slug === slug);
  const b = row?.bbox;
  if (!Array.isArray(b) || b.length < 4) return;
  const [w, s, e, n] = b.map(Number);
  if (![w, s, e, n].every(Number.isFinite)) return;
  try {
    map.fitBounds([[w, s], [e, n]], {
      padding: 48,
      maxZoom: 16,
      duration: 450,
      essential: true
    });
    // CB-136: qhct_500 minzoom 11 — bbox rộng có thể fit dưới 11 → lô biến mất.
    const bump = () => {
      if (typeof map.getZoom !== 'function') return;
      if (map.getZoom() >= 11.05) return;
      map.jumpTo({ center: map.getCenter(), zoom: 11.1 });
    };
    map.once?.('moveend', bump);
    bump();
  } catch { /* */ }
}

function syncQhc10ListCheckboxes() {
  if (!isMapLibre() || getLevel() !== 'qhc10') return;
  const info = paintInfo();
  if (!info?.isSchemeVisible) return;
  const syncChk = (chk) => {
    const slug = String(chk.getAttribute('data-ml-scheme')
      || chk.getAttribute('data-scheme-slug') || '').trim();
    if (!slug) return;
    const on = info.isSchemeVisible(slug) !== false;
    if (chk.checked !== on) chk.checked = on;
    chk.closest('.project-row, .project-row-wrap')?.classList.toggle('is-off', !on);
  };
  document.querySelectorAll('[data-ml-scheme], [data-project][data-scheme-slug]').forEach(syncChk);
  // Ô cha «QHC đô thị TTHuế 2045 (Trung tâm)» phản ánh các lớp con (sử dụng đất, giao thông), như syncQhcHead Leaflet.
  const head = document.getElementById('chk_qhc10head');
  const kids = [...document.querySelectorAll('[data-qhc-child="10"]')];
  if (head && kids.length) {
    const on = kids.filter((k) => k.checked).length;
    head.checked = on === kids.length;
    head.indeterminate = on > 0 && on < kids.length;
    head.closest('.project-row')?.classList.toggle('is-off', on === 0);
  }
}

// Cây đồ án QHCT (parity Leaflet): projectLayer dựng dòng đồ án có nút expand + danh sách lớp a/b.
// Khi danh sách chưa có hàng đồ án (catalog tải sau initProjectLayer / lần paint bị lỡ), nạp lại
// projectLayer từ projectCatalog thật (cadparcels:loaded → rebuild → renderList) — không dựng list phẳng ML.
let qhctTreeBackfillBusy = false;
let qhctTreeBackfillTries = 0;
function backfillQhctSchemeTree(box) {
  if (box.querySelector('[data-project]')) { qhctTreeBackfillTries = 0; return; }
  if (qhctTreeBackfillBusy || qhctTreeBackfillTries >= 3) return;
  // Đang tìm kiếm: danh sách phẳng theo từ khóa do projectLayer quyết định.
  const search = document.getElementById('projectSearch');
  if (search && String(search.value || '').trim()) return;
  qhctTreeBackfillBusy = true;
  qhctTreeBackfillTries += 1;
  (async () => {
    try {
      if (!(state.projectCatalog || []).length) {
        const { loadCatalog } = await import('../projectFiles.js');
        await loadCatalog();
      }
      if ((state.projectCatalog || []).length) {
        document.dispatchEvent(new CustomEvent('cadparcels:loaded'));
      }
    } catch (err) {
      console.warn('[maplibre-axes] backfill cây đồ án QHCT', err);
    } finally {
      qhctTreeBackfillBusy = false;
    }
    // Catalog về nhưng projectLayer chưa gắn listener (boot sớm): thử lại sau khi list được paint.
    if (!box.querySelector('[data-project]') && qhctTreeBackfillTries < 3) {
      setTimeout(() => {
        if (getLevel() === 'qhct' && !box.querySelector('[data-project]')) backfillQhctSchemeTree(box);
      }, 1500);
    }
  })();
}

/**
 * Khi projectLayer chưa có catalog nhập (MapLibre không loadCadParcels):
 * liệt kê đồ án từ index tile. Luôn dựng lại cho qhc/qhpk/qhct — QHCT tĩnh
 * chỉ có #chk_qhct ẩn nên panel Leaflet trống nếu không backfill.
 */
function paintMergedSchemeList(level) {
  const box = document.getElementById('projectList');
  if (!box || browseState()?.axis !== 'quyhoach') return;
  const glLevel = LEVEL_TO_SOURCE[level];
  const catLevel = glLevel === 'qhc_10000' ? 'qhc'
    : glLevel === 'qhct_500' ? 'qhct'
      : glLevel === 'qhpk_2000' ? 'qhpk'
        : null;
  if (!catLevel) return;
  const schemes = schemesForLevel(catLevel);
  if (!schemes.length) return;
  // Đã có hàng đồ án (data-project) — giữ projectLayer (có expand lớp, gồm Bản đồ phân lô).
  // Không chèn «Bản đồ phân lô» dưới tên đồ án trong list phẳng ML.
  const imported = box.querySelectorAll('[data-project]');
  if (imported.length > 0) return;
  // QHCT: không backfill list phẳng ML — cần nút expand + danh sách lớp (QH SĐĐ / phân lô…).
  // Thiếu hàng đồ án projectLayer → dựng lại cây đồ án QHCT từ projectCatalog (parity Leaflet).
  if (catLevel === 'qhct') {
    backfillQhctSchemeTree(box);
    return;
  }

  const info = paintInfo();
  info?.setSchemesVisible?.(schemes.map((s) => s.slug), true);
  // Trả ô tĩnh (#chk_qhct…) về #planStaticRows trước khi innerHTML (giống parkStatic).
  document.getElementById('planStaticRows')
    ?.append(...box.querySelectorAll('[data-plan-static]'));
  const label = catLevel === 'qhpk' ? 'QH phân khu 1/2.000'
    : catLevel === 'qhc' ? 'QHC 1/10.000'
      : 'QH chi tiết';
  // QHC 1/10.000: hiện dòng raster pháp lý trên danh sách đồ án (panel B).
  if (catLevel === 'qhc') {
    ['qhcRasterSlot10Ht', 'qhcRasterSlot10Qh'].forEach((sid) => {
      const slot = document.getElementById(sid);
      if (slot) {
        slot.innerHTML = '';
        slot.hidden = true;
      }
    });
  }
  const rasterBlock = catLevel === 'qhc'
    ? (rasterRowsHtml('qhc10', 'QH', '') + rasterRowsHtml('qhc10', 'HT', ''))
    : '';
  const rows = schemes.map((s, i) => {
    const on = info?.isSchemeVisible?.(s.slug) !== false;
    return `<div class="project-row-wrap" data-ml-wrap="${s.slug}">
      <label class="project-row" data-ml-row="${s.slug}">
        <input type="checkbox" data-ml-scheme="${s.slug}"${on ? ' checked' : ''}>
        <span class="project-name" data-ml-zoom="${s.slug}">${i + 1}. ${catLevel === 'qhc' ? qhc10SchemeListLabel(s.name, s.slug) : s.name}</span>
      </label>
    </div>`;
  }).join('');
  box.innerHTML = `<div class="project-list" id="maplibreSchemeList">
    ${rasterBlock ? `<div class="axis-group-title">Raster pháp lý QHC</div>${rasterBlock}` : ''}
    <div class="axis-group-title">${label}: ${schemes.length} đồ án</div>
    ${rows}
  </div>`;
  try { refreshQhcRasterPaint(); } catch { /* */ }
  syncQhc10ListCheckboxes();
  if (!box.dataset.mlSchemeWire) {
    box.dataset.mlSchemeWire = '1';
    box.addEventListener('change', (e) => {
      const chk = e.target?.closest?.('[data-ml-scheme]');
      if (!chk) return;
      const slug = chk.getAttribute('data-ml-scheme');
      paintInfo()?.setSchemeVisible?.(slug, chk.checked);
      if (chk.checked) zoomToSchemeBbox(slug);
    });
    box.addEventListener('click', (e) => {
      const zoomEl = e.target?.closest?.('[data-ml-zoom]');
      if (!zoomEl || e.target?.closest?.('input')) return;
      const slug = zoomEl.getAttribute('data-ml-zoom');
      const chk = box.querySelector(`[data-ml-scheme="${slug}"]`);
      if (chk && !chk.checked) {
        chk.checked = true;
        paintInfo()?.setSchemeVisible?.(slug, true);
      }
      zoomToSchemeBbox(slug);
    });
  }
}

function wireLevelToGl() {
  if (document.documentElement.dataset.mlLevelGl) return;
  document.documentElement.dataset.mlLevelGl = '1';
  document.addEventListener(LEVEL_EVENT, (e) => {
    if (!isMapLibre()) return;
    const level = e.detail?.level || getLevel();
    applyLevelToGl(level);
    // Sau projectLayer.renderList (cùng tick) — queueMicrotask để backfill QHCT không bị xoá.
    queueMicrotask(() => {
      paintMergedSchemeList(level);
      syncQhc10ListCheckboxes();
    });
    const axis = browseState()?.axis
      || document.getElementById('layerMain')?.dataset?.active
      || 'quyhoach';
    if (axis === 'quyhoach') {
      syncAxisLayers('quyhoach', { level }).then(() => syncQhc10ListCheckboxes()).catch(() => {});
    }
  });
  // projectLayer có thể paint lại sau LEVEL_EVENT (async) — dựng lại list ML nếu bị trống.
  document.addEventListener('qh:project-list-painted', () => {
    if (!isMapLibre()) return;
    if (browseState()?.axis !== 'quyhoach') return;
    const level = getLevel();
    if (!LEVEL_TO_SOURCE[level]) return;
    const box = document.getElementById('projectList');
    const hasMl = !!box?.querySelector('[data-ml-scheme]');
    const hasImported = !!box?.querySelector('[data-project]');
    if (!hasMl && !hasImported) paintMergedSchemeList(level);
    syncQhc10ListCheckboxes();
  });
}

/**
 * Boot UI sáu trục sau MapLibre map sẵn sàng.
 * @param {{ map: object, paintInfo: object }} bootCtx
 */
export async function bootAxesUi(bootCtx) {
  if (booted) return { ok: true, already: true };
  booted = true;
  ctx = bootCtx || {};
  window.__qhMapEngine = 'maplibre';

  // Gỡ stub shell STEP 5 chiếm droplist / trục — chuyenNganh + mapLevel mới là nguồn sự thật.
  const sel = document.getElementById('qhLevelSelect');
  if (sel) delete sel.dataset.mlShell;
  const main = document.getElementById('layerMain');
  if (main) delete main.dataset.mlShell;
  const btnAll = document.getElementById('btnAxisAll');
  if (btnAll) delete btnAll.dataset.mlShell;

  // Gỡ host lọc đồ án stub (tránh che #projectList thật của projectLayer).
  const stub = document.getElementById('maplibrePlanFilter');
  if (stub) stub.remove();

  // Gắn LEVEL_EVENT trước initMapLevel để không bỏ lỡ lần setLevel mặc định (qhc25).
  wireLevelToGl();
  wireHtEyeButtons();
  wireAdminOverlay();
  try { initRoadNetworkGl(mapGl()); } catch (err) {
    console.warn('[maplibre-axes] roadNetworkGl', err);
  }
  try { initQhcRoadsGl(mapGl()); } catch (err) {
    console.warn('[maplibre-axes] qhcRoadsGl', err);
  }
  try { initGt25GisGl(mapGl()); } catch (err) {
    console.warn('[maplibre-axes] gt25GisGl', err);
  }
  try { initHtktGisGl(mapGl()); } catch (err) {
    console.warn('[maplibre-axes] htktGisGl', err);
  }
  try {
    initQhpkRanhGl(mapGl(), paintInfo);
  } catch (err) {
    console.warn('[maplibre-axes] qhpkRanhGl', err);
  }
  try {
    registerRanhRuntime({ getMap: mapGl, getInfo: paintInfo });
    registerRanhProviders({
      qhc: () => ensureQhc10CatalogRanh(true),
      qhpk: () => ensureQhpkCatalogRanh(true, { map: mapGl(), paintInfo }),
      qhct: () => ensureQhctCatalogRanh(true)
    });
    wireRanhLegend();
    applyRanhVisibility();
  } catch (err) {
    console.warn('[maplibre-axes] ranhLayer', err);
  }
  const mlMap = mapGl();
  for (const [label, fn] of [
    ['cadastreGl', () => initCadastreGl(mlMap)],
    ['gbaFootprintGl', () => initGbaFootprintGl(mlMap)],
    ['violateGl', () => initViolateGl(mlMap)],
    ['nguonNuocGl', () => initNguonNuocGl(mlMap)],
    ['osmOpenGl', () => initOsmOpenGl(mlMap)],
    ['satRasterGl', () => initSatRasterGl(mlMap)],
    ['popRasterGl', () => initPopRasterGl(mlMap)],
    ['drainageGl', () => initDrainageGl(mlMap)],
    ['basinGl', () => initBasinGl(mlMap)],
    ['truotLoGl', () => initTruotLoGl(mlMap)],
    ['floodSimGl', () => initFloodSimGl(mlMap)],
    ['treePriorityGl', () => initTreePriorityGl(mlMap)],
    ['riskInfraGl', () => initRiskInfraGl(mlMap)]
  ]) {
    try { fn(); } catch (err) {
      console.warn(`[maplibre-axes] ${label}`, err);
    }
  }
  wireInvestLayers();
  wireInvestPinLegend();
  wireInvestMapClicks();
  import('./investHoverGl.js').then((m) => {
    try { m.wireInvestHoverGl(mapGl()); } catch (err) {
      console.warn('[maplibre-axes] investHover', err);
    }
  }).catch((err) => console.warn('[maplibre-axes] investHover import', err));
  wireCnLayerChecks();
  wireHeatmap();
  wireArchClicks();

  // Expose stub ngay — initMapLevel/sync0 có thể >40s; shot không được đợi hết boot.
  window.__maplibreAxes = {
    applyLevelToGl,
    applyHtPointFilter,
    syncLayerCount,
    syncAxisLayers,
    syncCnFromCheckboxes,
    syncBridgesToTraffic,
    setAdminUrbanSide,
    setUrbanFillOpacityMul,
    setUrbanFocusDimmed,
    syncUrbanFillOpacity,
    countAdminUrbanFills,
    countDLayersVisible,
    countAxisFeatures,
    countQhctRanhProjects,
    countQhc10RanhProjects,
    countQhpkRanhProjects,
    ensureQhctCatalogRanh,
    ensureQhc10CatalogRanh,
    ensureQhpkCatalogRanh,
    ensureQhc25Vision,
    paintMergedSchemeList,
    fitCityFrameGl,
    ensureQhc10FillZoomGl,
    flyToVisibleGl,
    getCityFrameBoundsGl,
    cityFramePaddingGl,
    setHeatVisible: setHeatVisibleGl,
    setHeatOpacity: setHeatOpacityGl,
    gaps: AXIS_DATA_GAPS,
    version: 14,
    bootSyncPending: true
  };

  initMapLevel();
  initLegendPanel();
  // app.js return sớm khi ML boot — không tới initLayerDecisions (nút «Xem file» QĐ 614/756).
  try { initLayerDecisions(); } catch (err) {
    console.warn('[maplibre-axes] initLayerDecisions', err);
  }
  // URBAN_PICK_EVENT + urbanFocus (thẻ phủ QHC/QHPK/QHCT) — Leaflet gắn qua app.js.
  try { initViewFlow(); } catch (err) {
    console.warn('[maplibre-axes] initViewFlow', err);
  }
  initChuongTrinh();
  try {
    initProjectLayer({});
  } catch (err) {
    console.warn('[maplibre-axes] initProjectLayer', err);
  }
  try {
    const { bindQhcExpandButtons } = await import('../qhc2045Layer.js');
    bindQhcExpandButtons();
    const { bindQhcTickAndName } = await import('../qhc2045Layer.js');
    bindQhcTickAndName();
  } catch (err) {
    console.warn('[maplibre-axes] bindQhcExpandButtons', err);
  }

  await loadFacetCatalog().catch((err) => console.warn('[maplibre-axes] facet', err));
  // Overlay/catalog có thể đã gắn từ boot.js — gọi lại an toàn (idempotent).
  try {
    const map = mapGl();
    if (map) initQhcRasterOverlay(map);
  } catch (err) {
    console.warn('[maplibre-axes] qhcRasterOverlay', err);
  }
  try { initQhcRasterLayer(); } catch (err) {
    console.warn('[maplibre-axes] initQhcRasterLayer', err);
  }
  try {
    initSchemeBridgeGl(mapGl());
  } catch (err) {
    console.warn('[maplibre-axes] schemeBridge', err);
  }
  try {
    initQhpkOverlapGl(mapGl());
  } catch (err) {
    console.warn('[maplibre-axes] qhpkOverlap', err);
  }
  try {
    const { initQhctPhanLoGl } = await import('./qhctPhanLoGl.js');
    initQhctPhanLoGl(mapGl());
  } catch (err) {
    console.warn('[maplibre-axes] qhctPhanLoGl', err);
  }
  // Checkbox QH756 tĩnh → lớp GL.
  const chk756 = document.getElementById('chk_qh756');
  if (chk756 && !chk756.dataset.mlQh756) {
    chk756.dataset.mlQh756 = '1';
    chk756.addEventListener('change', () => {
      if (!isMapLibre()) return;
      ensureQh756Sdd(!!chk756.checked && getLevel() === 'qh756').catch(() => {});
    });
  }
  // chk_qhc25: Leaflet setVision; MapLibre → ensureQhc25Vision (tránh chỉ tích ô mà GL trống).
  const chkQhc25 = document.getElementById('chk_qhc25');
  if (chkQhc25 && !chkQhc25.dataset.mlQhc25) {
    chkQhc25.dataset.mlQhc25 = '1';
    chkQhc25.addEventListener('change', () => {
      if (!isMapLibre()) return;
      const on = !!chkQhc25.checked && getLevel() === 'qhc25';
      ensureQhc25Vision(on).catch(() => {});
    });
  }
  initChuyenNganh();
  // Tab Đô thị (A): gpList + listener qh:view-column (Leaflet gắn qua initBottomPanelEvents).
  try {
    initGeneralPlanEvents(document.getElementById('gpView'), () => {
      try { refreshGeneralPlanPanel(); } catch { /* */ }
    });
  } catch (err) {
    console.warn('[maplibre-axes] gpEvents', err);
    try { refreshGeneralPlanPanel(); } catch (e2) {
      console.warn('[maplibre-axes] gpList', e2);
    }
  }
  document.addEventListener('qh:axis-shown', (e) => {
    const id = e.detail?.id;
    // Khớp Leaflet: chỉ A gọi centerOnCity; Mag/shell truyền keepCamera thì giữ khung.
    if (id === 'hanhchinh' && !e.detail?.keepCamera && !e.detail?.keepView) {
      requestAnimationFrame(() => fitCityFrameGl({ animate: false }));
    }
    if (id === 'hanhchinh') {
      try { refreshGeneralPlanPanel(); } catch { /* */ }
    }
    if (id) {
      syncAxisLayers(id, { level: getLevel() }).then((rep) => {
        window.__maplibreAxesLast = rep;
      }).catch((err) => console.warn('[maplibre-axes] sync', err));
    }
  });

  // Tránh #mapPlan trống phủ #map khi setViewMode('QH') từ chuyenNganh (Leaflet dual-map).
  if (!document.body.classList.contains('compare-on')) {
    document.body.classList.remove('plan-on');
  }

  // Infra điểm lazy — không chặn boot; panel D cập nhật khi xong.
  loadInfraForGl().then(() => {
    const ax = browseState()?.axis || document.getElementById('layerMain')?.dataset?.active;
    if (ax === 'xahoi' || ax === 'dautu') {
      syncAxisLayers(ax, { level: getLevel() }).catch(() => {});
    }
  }).catch(() => {});

  // Đổi HT ↔ QH / chia đôi: điểm + pie trục D theo đúng kịch bản như Leaflet (QH = getPlanScenarioList).
  onViewChange(() => {
    const api = infraApi();
    const list = htPointsForView();
    if (!api?.setHtPoints || !Array.isArray(list) || !list.length) return;
    try { api.setHtPoints(list); } catch { /* */ }
    applyHtPointFilter();
  });

  const {
    paintUrbanSplitPair,
    paintUrbanOnMap,
    paintUrbanScope,
    clearUrbanScope,
    LEVEL_FILL,
    buildUrbanAreaFills
  } = await import('./axisLayers.js');
  Object.assign(window.__maplibreAxes, {
    paintUrbanSplitPair,
    paintUrbanOnMap,
    paintUrbanScope,
    clearUrbanScope,
    setUrbanFillOpacityMul,
    setUrbanFocusDimmed,
    syncUrbanFillOpacity,
    LEVEL_FILL,
    buildUrbanAreaFills,
    applyBaseBoundVisibility,
    syncWardLabelVisibility,
    adminUrbanClickBound: !!document.documentElement.dataset.mlAdminUrbanClickBound,
    ensureQhpkCatalogRanh,
    countQhpkRanhProjects,
    version: 14
  });

  // Đồng bộ lớp theo trục đang mở (sau initChuyenNganh thường là quyhoach).
  const axis0 = browseState()?.axis
    || document.getElementById('layerMain')?.dataset?.active
    || 'quyhoach';
  // Luôn fit lại sau layout cuối (kể cả khi boot.js đã fit sớm — padding lúc đó dễ lệch).
  const bootCam = window.__maplibreBootCamera;
  if (!hasSharedCamera() && !bootCam?.userMoved) {
    fitCityFrameGl({ animate: false });
    if (bootCam) bootCam.cityFrameAtBoot = true;
  }
  await syncAxisLayers(axis0, { level: getLevel() || DEFAULT_LEVEL }).catch((err) => {
    console.warn('[maplibre-axes] sync0', err);
  });
  paintMergedSchemeList(getLevel() || DEFAULT_LEVEL);
  try { syncWardLabelVisibility(); } catch { /* */ }
  try { window.__maplibreAxes.bootSyncPending = false; } catch { /* */ }

  // Không gỡ right-collapsed lúc boot — panel trái giữ thu như HTML.
  const panel = document.getElementById('layerPanel') || document.getElementById('leftPanel');
  if (panel) {
    panel.hidden = false;
    panel.classList.remove('is-collapsed', 'collapsed');
  }

  return { ok: true };
}

export {
  LEVEL_TO_SOURCE,
  CHK_TO_TYPES,
  applyLevelToGl,
  applyHtPointFilter,
  syncAxisLayers,
  countAxisFeatures,
  paintMergedSchemeList
};
