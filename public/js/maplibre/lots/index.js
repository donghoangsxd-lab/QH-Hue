/**
 * MapLibre STEP 6 — tương tác lô (chọn, thẻ, multi-pick, thống kê %, chép, mật độ, định vị, tìm).
 *
 * Gắn sau khi style/planning sẵn sàng:
 *   import { initLotInteraction } from './lots/index.js';
 *   const lots = initLotInteraction(map, { layerIds, sourceIds, plans });
 *   // … lots.destroy()
 *
 * Không sửa boot.js trong PR này — wire 3–5 dòng sau khi bước 5 merge (xem docs/maplibre-lots.md).
 */

import { PROTO_PLANS } from '../plans.js';
import { featurePriority, planningQueryLayers } from '../planning.js';
import { QH756_PICK_LAYERS, qh756FullFeature, qhc25FullFeature } from '../qh756Pick.js';
import { pickTopFeature } from './pick.js';
import { createSelectionStore } from './selection.js';
import { singleLotCardHtml, multiLotCardHtml, bindCardUi } from './card.js';
import { attachLotTools, searchRenderedLots } from './tools.js';
import { enrichLotFeature } from './fullLot.js';
import { areaM2FromProps, planMetricsFromProps, rawLotIdFromProps } from './area.js';
import { addLotEditButton, lotEditPopupAdapter } from '../../lotEdit.js';
import { attachLotBuildup } from '../../lotBuildup.js';
import { ensureCachedLot } from '../../projectFiles.js';
import { featureStableId } from './pick.js';
import { ensureWardsLoaded } from '../htPieCluster.js';
import { enrichLotMetrics, projectNameForFeat, catalogTenQHForSlug } from './enrich.js';
import { resolveLotRoadAccess } from '../../lotRoadAccess.js';
import { state } from '../../state.js';
import { isMapClickLocked } from '../sketchSession.js';
import { adjustHitAt, adjustLotFeatureAt } from '../adjustGl.js';
import { PROJECT_INFO_EVENT } from '../../projectFiles.js';
import { displayNameForTenQH, plannedPopForTenQH, SOTAY_DISPLAY_EVENT } from '../../soTayDisplay.js';
import {
  ensureLotPanelHost,
  setLotPanelHtml,
  hideLotPanel,
  injectPanelCss,
  repairLotPanelShell,
  HOST_ID_RIGHT
} from './panel.js';
import { ringLineFeaturesFromGeom, ringLinesDropClipEdges } from '../tileEdgeLine.js';
import { LEVEL_EVENT } from '../../mapLevel.js';
import { bindLotsHoverHandler } from '../hoverHighlightGl.js';

/** tenQH catalog — cùng khóa Leaflet dùng cho tên sổ tay + dân số QH. */
function resolveBriefTenQH(projectName) {
  const raw = String(projectName || '').trim();
  if (!raw) return '';
  const cat = state.projectCatalog || [];
  const exact = cat.find((p) => p && p.tenQH === raw);
  if (exact?.tenQH) return exact.tenQH;
  const bySlug = cat.find((p) => p && String(p.slug || '') === raw);
  if (bySlug?.tenQH) return bySlug.tenQH;
  return catalogTenQHForSlug(raw, raw) || raw;
}

/**
 * Mở #projectBrief trong #planBriefSlot khi chọn một lô (ui-spec: brief ngay trên thẻ lô).
 * Chỉ bắn PROJECT_INFO_EVENT — không openProject/mask (tránh thoát brief khi bấm lô tiếp).
 * Đợi sổ tay (cùng nguồn Leaflet) nếu tên đầy đủ / dân số QH chưa sẵn.
 */
function openBriefAboveLot(projectName) {
  const name = resolveBriefTenQH(projectName);
  if (!name) return;
  const fire = () => {
    const brief = document.getElementById('projectBrief');
    if (brief) brief.dataset.briefName = name;
    // fromLot: chi mo the tom tat do an (#projectBrief); projectReview khong mo bang Thong tin do an (khong thu panel trai).
    const ev = new CustomEvent(PROJECT_INFO_EVENT, { detail: name });
    ev.fromLot = true;
    document.dispatchEvent(ev);
  };
  const brief = document.getElementById('projectBrief');
  const already = brief && !brief.hidden && brief.dataset?.briefName === name
    && displayNameForTenQH(name) && plannedPopForTenQH(name) > 0;
  if (already) return;
  fire();
  if (displayNameForTenQH(name) && plannedPopForTenQH(name) > 0) return;
  const onSoTay = () => {
    if (!displayNameForTenQH(name) && !(plannedPopForTenQH(name) > 0)) return;
    document.removeEventListener(SOTAY_DISPLAY_EVENT, onSoTay);
    fire();
  };
  document.addEventListener(SOTAY_DISPLAY_EVENT, onSoTay);
  setTimeout(() => document.removeEventListener(SOTAY_DISPLAY_EVENT, onSoTay), 15000);
}

function geomCoordCount(geom) {
  if (!geom?.coordinates) return 0;
  let n = 0;
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (node.length >= 2 && typeof node[0] === 'number') {
      n += 1;
      return;
    }
    for (const child of node) walk(child);
  };
  walk(geom.coordinates);
  return n;
}

function lotRefreshSig(lots) {
  return (lots || []).map((row) => {
    const f = row.feat || row;
    const props = f?.properties || row.props || {};
    return [
      featureStableId(f) || row.key || '',
      areaM2FromProps(props) || 0,
      geomCoordCount(f?.geometry)
    ].join(':');
  }).join('|');
}

function dossierEntryForProject(name) {
  const n = String(name || '').trim();
  if (!n) return null;
  return (state.projectCatalog || []).find((x) => x && (x.tenQH === n || x.name === n)) || null;
}

const OUTLINE_SOURCE = 'maplibre-lots-outline';
const OUTLINE_FILL = 'maplibre-lots-outline-fill';
const OUTLINE_LINE = 'maplibre-lots-outline-line';
const OUTLINE_LINE_OUTER = 'maplibre-lots-outline-line-outer';
const OUTLINE_HOVER = 'maplibre-lots-outline-hover';

function ensureOutlineLayers(map) {
  if (!map.getSource(OUTLINE_SOURCE)) {
    map.addSource(OUTLINE_SOURCE, {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] }
    });
  }
  // Parity Leaflet LOT_EDGE / LOT_HOVER: nét trắng mép ngoài, không tô, không quầng cyan.
  // FILL/LINE ẩn hẳn — opacity 0 vẫn che OUTER trên WebGL nếu đứng trên.
  if (!map.getLayer(OUTLINE_FILL)) {
    map.addLayer({
      id: OUTLINE_FILL,
      type: 'fill',
      source: OUTLINE_SOURCE,
      // Polygon tô nhẹ — tách role khỏi LineString viền (tránh stroke mép tile).
      filter: ['==', ['get', 'role'], 'sel-fill'],
      layout: { visibility: 'none' },
      paint: {
        'fill-color': '#ffffff',
        'fill-opacity': 0,
        'fill-antialias': false,
        'fill-outline-color': 'rgba(0,0,0,0)'
      }
    });
  } else {
    try {
      map.setFilter(OUTLINE_FILL, ['==', ['get', 'role'], 'sel-fill']);
      map.setLayoutProperty(OUTLINE_FILL, 'visibility', 'none');
    } catch { /* */ }
  }
  if (!map.getLayer(OUTLINE_LINE_OUTER)) {
    map.addLayer({
      id: OUTLINE_LINE_OUTER,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'sel'],
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': '#ffffff',
        'line-width': 3.5,
        'line-opacity': 1
      }
    });
  } else {
    try {
      map.setFilter(OUTLINE_LINE_OUTER, ['==', ['get', 'role'], 'sel']);
      map.setPaintProperty(OUTLINE_LINE_OUTER, 'line-color', '#ffffff');
      map.setPaintProperty(OUTLINE_LINE_OUTER, 'line-width', 3.5);
      map.setPaintProperty(OUTLINE_LINE_OUTER, 'line-opacity', 1);
      map.setLayoutProperty(OUTLINE_LINE_OUTER, 'visibility', 'visible');
    } catch { /* */ }
  }
  if (!map.getLayer(OUTLINE_LINE)) {
    map.addLayer({
      id: OUTLINE_LINE,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'sel'],
      layout: { 'line-join': 'round', 'line-cap': 'butt', visibility: 'none' },
      paint: {
        'line-color': '#FFD400',
        'line-width': 1.5,
        'line-opacity': 1
      }
    });
  } else {
    try {
      map.setFilter(OUTLINE_LINE, ['==', ['get', 'role'], 'sel']);
      map.setPaintProperty(OUTLINE_LINE, 'line-color', '#FFD400');
      map.setPaintProperty(OUTLINE_LINE, 'line-width', 1.5);
      map.setPaintProperty(OUTLINE_LINE, 'line-opacity', 1);
      map.setLayoutProperty(OUTLINE_LINE, 'visibility', 'none');
    } catch { /* */ }
  }
  // Hover lô: GeoJSON đã ghép mảnh — không stroke polygon tile (mép cắt ô).
  if (!map.getLayer(OUTLINE_HOVER)) {
    map.addLayer({
      id: OUTLINE_HOVER,
      type: 'line',
      source: OUTLINE_SOURCE,
      filter: ['==', ['get', 'role'], 'hover'],
      layout: { 'line-join': 'round', 'line-cap': 'butt', visibility: 'none' },
      paint: {
        'line-color': '#e0f2fe',
        'line-width': 1.6,
        'line-opacity': 1
      }
    });
  } else {
    try {
      map.setFilter(OUTLINE_HOVER, ['==', ['get', 'role'], 'hover']);
      map.setPaintProperty(OUTLINE_HOVER, 'line-color', '#e0f2fe');
      map.setPaintProperty(OUTLINE_HOVER, 'line-width', 1.6);
      map.setPaintProperty(OUTLINE_HOVER, 'line-opacity', 1);
      map.setLayoutProperty(OUTLINE_HOVER, 'visibility', 'none');
    } catch { /* */ }
  }
  raiseOutlineLayers(map);
}

function raiseOutlineLayers(map) {
  for (const id of [OUTLINE_FILL, OUTLINE_HOVER, OUTLINE_LINE_OUTER, OUTLINE_LINE]) {
    if (!map.getLayer(id)) continue;
    try { map.moveLayer(id); } catch { /* */ }
  }
}

function geomForOutline(feat) {
  if (!feat?.geometry) return null;
  const src = String(feat.source || '');
  if (src === 'axis-qh756-sdd' || /qh756-sdd/.test(String(feat.layer?.id || ''))) {
    const full = typeof qh756FullFeature === 'function'
      ? qh756FullFeature(feat.id ?? feat.properties?.id)
      : null;
    if (full?.geometry) return full.geometry;
  }
  if (src === 'axis-qhc25-vision' || /qhc25-vision/.test(String(feat.layer?.id || ''))) {
    const full = qhc25FullFeature(feat.id ?? feat.properties?.id);
    if (full?.geometry) return full.geometry;
  }
  return feat.geometry;
}

/**
 * Viền chọn/hover từ geometry đã ghép mảnh (fullLot). Không stroke polygon
 * PMTiles — cạnh clip mép ô thành đường cắt thẳng.
 */
function outlineLineFeats(map, feat, role) {
  const g = geomForOutline(feat);
  if (!g) return [];
  if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') return [];
  const src = String(feat?.source || '');
  if (src.startsWith('axis-') || src === 'maplibre-lots-outline' || g.type === 'Polygon') {
    return ringLineFeaturesFromGeom(g, { role });
  }
  const clipZ = Math.max(0, Math.floor(Number(map?.getZoom?.()) || 0));
  return ringLinesDropClipEdges(g, { role }, clipZ);
}

function setOutlineData(map, { selectedFeats = [], hoverFeat = null } = {}) {
  if (!map?.getSource(OUTLINE_SOURCE)) return;
  const features = [];
  const selectedIds = new Set();
  for (const f of selectedFeats) {
    const geometry = geomForOutline(f);
    if (!geometry || (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon')) continue;
    const id = f?.id ?? f?.properties?.id ?? f?.properties?.i;
    if (id != null) selectedIds.add(String(id));
    features.push(...outlineLineFeats(map, f, 'sel'));
  }
  let hoverN = 0;
  if (hoverFeat) {
    const hid = hoverFeat.id ?? hoverFeat.properties?.id ?? hoverFeat.properties?.i;
    if (hid == null || !selectedIds.has(String(hid))) {
      const hoverLines = outlineLineFeats(map, hoverFeat, 'hover');
      hoverN = hoverLines.length;
      features.push(...hoverLines);
    }
  }
  map.getSource(OUTLINE_SOURCE).setData({ type: 'FeatureCollection', features });
  try {
    map.setLayoutProperty(OUTLINE_FILL, 'visibility', 'none');
    map.setPaintProperty(OUTLINE_FILL, 'fill-opacity', 0);
    const showSel = selectedFeats.length ? 'visible' : 'none';
    map.setLayoutProperty(OUTLINE_LINE_OUTER, 'visibility', showSel);
    map.setLayoutProperty(OUTLINE_LINE, 'visibility', showSel);
    map.setLayoutProperty(OUTLINE_HOVER, 'visibility', hoverN ? 'visible' : 'none');
  } catch { /* */ }
  raiseOutlineLayers(map);
}

function removeOutlineLayers(map) {
  for (const id of [OUTLINE_HOVER, OUTLINE_LINE, OUTLINE_LINE_OUTER, OUTLINE_FILL]) {
    if (map.getLayer(id)) {
      try { map.removeLayer(id); } catch { /* */ }
    }
  }
  if (map.getSource(OUTLINE_SOURCE)) {
    try { map.removeSource(OUTLINE_SOURCE); } catch { /* */ }
  }
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {object} opts
 * @param {string[]} [opts.layerIds] — lớp fill để query (mặc định planningQueryLayers)
 * @param {string[]} [opts.sourceIds]
 * @param {object[]} [opts.plans]
 * @param {string} [opts.sourceLayer='lots']
 * @param {boolean} [opts.includeSuperseded=false]
 * @param {(feat, plans)=>number} [opts.getPriority]
 * @param {(ctx)=>void} [opts.onBuildup]
 * @param {(ctx)=>void} [opts.onLocate]
 * @param {boolean} [opts.exposeGlobal=true] — gắn window.__maplibreLots
 * @param {string} [opts.hostId] — id host thẻ (mặc định maplibreLotsPanel; nửa phải dùng maplibreLotsPanelRight)
 * @param {string} [opts.globalKey='__maplibreLots'] — khóa window cho API (nửa phải: __maplibreLotsRight)
 * @returns {{ destroy(): void, clear(): void, search(q: string): object, getSelection(): object[] }}
 */
export function initLotInteraction(map, opts = {}) {
  if (!map) throw new Error('initLotInteraction: cần map MapLibre');

  const plans = opts.plans || PROTO_PLANS;
  const sourceLayer = opts.sourceLayer || 'lots';
  const includeSuperseded = !!opts.includeSuperseded;
  const getPriority = opts.getPriority || ((feat, pl) => featurePriority(feat, pl));
  const hostId = opts.hostId || undefined;
  const globalKey = opts.globalKey || '__maplibreLots';
  const resolveLayers = () => {
    // Luôn lấy planningQueryLayers() sống (gồm QHC10 solid/pat mới mount + QHC25 vision).
    // QH756_PICK_LAYERS nối tại đây — không sửa planning.js (agent khác đang đụng).
    // Không khóa snapshot layerIds lúc wireBoot — trước đây QHC10 click chết vì thiếu id.
    const live = typeof planningQueryLayers === 'function' ? planningQueryLayers() : [];
    const fromOpt = Array.isArray(opts.layerIds) ? opts.layerIds : [];
    const qh756 = Array.isArray(QH756_PICK_LAYERS) ? QH756_PICK_LAYERS : [];
    const ids = [...new Set(['adj-items-fill', ...live, ...fromOpt, ...qh756])];
    return ids.filter((id) => map.getLayer(id));
  };

  injectPanelCss();
  let toolsCleanup = () => {};
  let destroyed = false;
  let lastHoverFeat = null;
  let lastRefreshSig = '';
  let enrichSeq = 0;
  let lastAnchor = null;
  const store = createSelectionStore({ map, sourceLayer, plans });

  const onPanelClose = () => {
    toolsCleanup();
    toolsCleanup = () => {};
    store.clearAll();
    lastRefreshSig = '';
    lastAnchor = null;
    hideLotPanel(host);
    setOutlineData(map, { selectedFeats: [], hoverFeat: lastHoverFeat });
  };
  const host = ensureLotPanelHost({ onClose: onPanelClose, hostId });

  try { ensureOutlineLayers(map); } catch { /* style chưa load — thử lại khi click */ }

  const pickOpts = {
    plans,
    getPriority,
    includeSuperseded
  };

  function queryAt(point) {
    // Lô điều chỉnh nằm trên lô gốc: chọn đúng lô đang thấy, không lấy lô bị che bên dưới.
    const adj = adjustLotFeatureAt(map, point);
    if (adj) return [adj];
    const layers = resolveLayers().filter((id) => id !== 'adj-items-fill');
    if (!layers.length) return [];
    try {
      return map.queryRenderedFeatures(point, { layers });
    } catch {
      return [];
    }
  }

  function enrich(feat) {
    if (!feat) return null;
    const src = String(feat.source || '');
    if (src === 'axis-qhc25-vision' || src.startsWith('axis-qhc25')) {
      // Thay geometry tile-clipped bằng geometry đầy đủ từ index (diện tích và viền chính xác).
      const full = qhc25FullFeature(feat.id ?? feat.properties?.id);
      if (full?.geometry) return { ...feat, geometry: full.geometry };
      return feat;
    }
    // GeoJSON nguồn không-tile khác: không ghép mảnh PMTiles.
    if (!src.startsWith('plan-')) return feat;
    return enrichLotFeature(map, feat, { sourceLayer }) || feat;
  }

  /** Khi tile mới load: ghép lại geometry lô đang chọn (tránh viền chỉ một mảnh). */
  function refreshSelectionGeom({ render = true } = {}) {
    if (!store.count) return;
    const rows = store.selectedLots();
    // enrich giữ geometry cũ nếu mảnh mới nhỏ hơn (fullLot.enrichLotFeature).
    const next = rows.map((row) => enrich(row.feat)).filter(Boolean);
    if (!next.length) return;
    const sig = lotRefreshSig(next.map((feat) => ({ feat })));
    if (sig === lastRefreshSig) return;
    lastRefreshSig = sig;
    store.replaceFeats(next);
    if (render) renderPopup(next.length >= 2 ? 'multi' : 'single');
  }

  function clearAdminLotEdit(panel) {
    if (!panel) return;
    panel.querySelectorAll('.pp-edit-btn, .pp-del-btn').forEach((el) => el.remove());
    panel.classList.remove('pp-editable');
  }

  /** Admin: nút bút / xóa trên thẻ lô MapLibre, cùng form Leaflet. */
  function attachAdminLotEdit(panel, feat, planList, onSaved) {
    clearAdminLotEdit(panel);
    if (state.currentUserRole !== 'ADMIN' || !state.authToken) return () => {};
    const props = feat?.properties || {};
    const file = projectNameForFeat(feat, planList);
    const id = rawLotIdFromProps(props);
    if (!panel || !file || !id) return () => {};
    const land = {
      id,
      file,
      layer: String(props.layer_goc || props.l || props.loai_dat || ''),
      name: String(props.n || props.ten_lo || props.ky_hieu || ''),
      lotCode: String(props.n || props.ten_lo || props.ky_hieu || ''),
      phase: props.ph === 'HT' || props.trang_thai === 'hien_trang' ? 'HT' : 'QH',
      plan: planMetricsFromProps(props) || {},
      geometry: feat.geometry || null,
      area: areaM2FromProps(props),
      kind: 'DXF'
    };
    const popup = lotEditPopupAdapter(panel, { onClose: onPanelClose });
    popup._map = map;
    addLotEditButton(popup, { kind: 'DXF', land }, onSaved);
    let alive = true;
    ensureCachedLot(file, id).then((cached) => {
      if (!alive || !cached) return;
      Object.assign(land, cached, { id, file, kind: 'DXF' });
    }).catch(() => { /* form vẫn sửa được từ thuộc tính tile */ });
    return () => {
      alive = false;
      clearAdminLotEdit(panel);
    };
  }

  function renderPopup(mode) {
    toolsCleanup();
    toolsCleanup = () => {};
    // Prototype bindLotClick có thể đã phá shell cùng #maplibreLotPopup.
    repairLotPanelShell(host, { onClose: onPanelClose });
    const lots = store.selectedLots();
    if (!lots.length || mode === 'empty') {
      hideLotPanel(host);
      setOutlineData(map, { selectedFeats: [], hoverFeat: lastHoverFeat });
      return;
    }

    // QHC 1/25.000 cần wardNameAt — nạp ranh phường nếu boot MapLibre bỏ loadBoundaryLayer.
    if (store.pickLevel === 'qhc25') {
      ensureWardsLoaded().then((ok) => {
        if (!ok || destroyed) return;
        if (store.pickLevel !== 'qhc25' || !store.selectedLots().length) return;
        paintPopup(mode === 'multi' || store.selectedLots().length >= 2 ? 'multi' : 'single');
      });
    }
    paintPopup(mode);
  }

  function paintPopup(mode) {
    toolsCleanup();
    toolsCleanup = () => {};
    const lots = store.selectedLots();
    if (!lots.length || mode === 'empty') {
      hideLotPanel(host);
      setOutlineData(map, { selectedFeats: [], hoverFeat: lastHoverFeat });
      return;
    }
    const splitOn = document.body.classList.contains('compare-on');
    const anchorOpt = splitOn && lastAnchor ? { anchor: lastAnchor } : {};

    if (mode === 'multi' || lots.length >= 2) {
      const { html } = multiLotCardHtml(lots, { pickLevel: store.pickLevel });
      host.classList.remove('pp-located', 'pp-has-cite', 'pp-has-buildup');
      setLotPanelHtml(host, html, { onClose: onPanelClose, ...anchorOpt });
      bindCardUi(host);
      setOutlineData(map, {
        selectedFeats: lots.map((l) => l.feat).filter(Boolean),
        hoverFeat: lastHoverFeat
      });
      return;
    }

    const feat = lots[0].feat;
    const projectName = projectNameForFeat(feat, plans);
    const dossierEntry = dossierEntryForProject(projectName);
    // Chia đôi: không mở brief/panel trái (tránh đổi trục + ghi đè lớp).
    if (!splitOn) openBriefAboveLot(projectName);
    const cardState = { plan: null, facilityName: '', roadAccess: null };
    const paint = () => {
      const { html } = singleLotCardHtml(feat, plans, {
        dossierEntry,
        ...(cardState.plan ? { plan: cardState.plan } : {}),
        ...(cardState.facilityName ? { facilityName: cardState.facilityName } : {}),
        ...(cardState.roadAccess ? { roadAccess: cardState.roadAccess } : {})
      });
      setLotPanelHtml(host, html, { onClose: onPanelClose, ...anchorOpt });
      bindCardUi(host);
      const toolsOff = attachLotTools(host, {
        feat,
        plans,
        map,
        onBuildup: opts.onBuildup,
        onLocate: opts.onLocate
      }) || (() => {});
      attachLotBuildup({
        getElement: () => host,
        isOpen: () => host.classList.contains('is-open'),
        once(ev, fn) { if (ev === 'remove' && typeof fn === 'function') host.addEventListener('qh-lot-panel-close', fn, { once: true }); },
        on(ev, fn) { if (ev === 'remove' && typeof fn === 'function') host.addEventListener('qh-lot-panel-close', fn); },
        _updateLayout() {},
        _updatePosition() {}
      }, { geometry: feat.geometry, plan: planMetricsFromProps(feat.properties || {}) || null });
      const editOff = attachAdminLotEdit(host, feat, plans, () => renderPopup('single'));
      toolsCleanup = () => {
        toolsOff();
        editOff();
      };
    };
    paint();
    setOutlineData(map, {
      selectedFeats: [feat].filter(Boolean),
      hoverFeat: lastHoverFeat
    });
    // Lazy: facility Sheet / parcel cache (parity Leaflet openProjectLotAt) + đường tiếp cận & lộ giới.
    const enrichToken = ++enrichSeq;
    enrichLotMetrics(feat, plans).then((got) => {
      if (destroyed || enrichToken !== enrichSeq) return;
      if (!got?.plan) return;
      const still = store.selectedLots();
      if (still.length !== 1 || still[0].feat !== feat) return;
      cardState.plan = got.plan;
      cardState.facilityName = got.facility?.name || got.facility?.Ten_CongTrinh || '';
      paint();
    }).catch(() => { /* giữ thẻ tile */ });
    if (store.pickLevel !== 'qhc25' && store.pickLevel !== 'qh756') {
      resolveLotRoadAccess(map, feat, { sourceLayer }).then((roadAccess) => {
        if (destroyed || enrichToken !== enrichSeq) return;
        if (!roadAccess?.frontages?.length) return;
        const still = store.selectedLots();
        if (still.length !== 1 || still[0].feat !== feat) return;
        cardState.roadAccess = roadAccess;
        paint();
      }).catch(() => { /* bỏ qua nếu lỗi mạng */ });
    }
  }
  const onClick = (e) => {
    if (destroyed) return;
    if (isMapClickLocked()) return;
    // Trúng nét ranh điều chỉnh cục bộ: mở hồ sơ, không chọn lô. Lòng vùng vẫn chọn lô như thường.
    if (adjustHitAt(map, e.point)) return;
    // Kéo bản đồ: MapLibre không fire click khi drag đủ xa — vẫn chặn nếu đang đo/công cụ.
    if (e?.originalEvent?.defaultPrevented) return;
    // Trục A (Đô thị / ĐVHC): Leaflet ưu tiên consumeAdminHybridClick trước lô quy hoạch.
    // Chia đôi: vẫn cho chọn lô trên từng nửa (không phụ thuộc tab A).
    if (!document.body.classList.contains('compare-on')
      && (document.body.classList.contains('dothi-browse')
        || document.body.classList.contains('dvhc-browse'))) return;
    try { ensureOutlineLayers(map); } catch { /* */ }
    const feats = queryAt(e.point);
    const top = enrich(pickTopFeature(feats, pickOpts));
    // Không có lô → để handler ranh đồ án (schemeBridge) nhận click.
    if (!top) return;
    const oe = e?.originalEvent;
    lastAnchor = oe && Number.isFinite(oe.clientX)
      ? { clientX: oe.clientX, clientY: oe.clientY }
      : null;
    const mode = store.applyClick(top, e);
    // Chặn listener prototype (bindLotClick) cùng map khi cả hai còn gắn tạm.
    try {
      e.originalEvent?.stopImmediatePropagation?.();
      e.originalEvent?.stopPropagation?.();
      e.preventDefault?.();
    } catch { /* */ }
    lastRefreshSig = lotRefreshSig(store.selectedLots());
    renderPopup(mode);
    // Prototype bindLotClick cùng map có thể vừa mở #maplibreLotPopup — ẩn ngay.
    try {
      const proto = document.getElementById('maplibreLotPopup');
      if (proto) {
        proto.style.display = 'none';
        proto.hidden = true;
        proto.innerHTML = '';
      }
    } catch { /* */ }
  };

  let shotLock = false;
  let idleRefreshTimer = 0;

  /** Hover lô qua hoverHighlightGl (feature-state, không canvas.style.cursor). */
  const applyLotsHover = (top) => {
    if (destroyed || shotLock) return;
    if (!top) {
      store.clearHover();
      lastHoverFeat = null;
      setOutlineData(map, {
        selectedFeats: store.selectedLots().map((l) => l.feat).filter(Boolean),
        hoverFeat: null
      });
      return;
    }
    const feat = enrich(top);
    store.setHover(feat);
    lastHoverFeat = feat;
    setOutlineData(map, {
      selectedFeats: store.selectedLots().map((l) => l.feat).filter(Boolean),
      hoverFeat: feat
    });
  };
  bindLotsHoverHandler(applyLotsHover);

  const onIdleRefresh = () => {
    if (destroyed || shotLock || !store.count) return;
    if (idleRefreshTimer) clearTimeout(idleRefreshTimer);
    idleRefreshTimer = setTimeout(() => {
      idleRefreshTimer = 0;
      refreshSelectionGeom({ render: true });
    }, 120);
  };

  // Leaflet: đổi cấp bản đồ thì bỏ tập chọn nhiều lô (chỉ gom trong cùng cấp).
  const onLevelChange = () => { if (!destroyed && store.count >= 2) onPanelClose(); };
  document.addEventListener(LEVEL_EVENT, onLevelChange);
  const onAdminChange = () => {
    if (destroyed || store.count !== 1) return;
    renderPopup('single');
  };
  document.addEventListener('qh-admin-changed', onAdminChange);
  map.on('click', onClick);
  map.on('idle', onIdleRefresh);

  const api = {
    get _shotLock() { return shotLock; },
    set _shotLock(v) { shotLock = !!v; },
    /** Gỡ listener + outline + thẻ. */
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (idleRefreshTimer) clearTimeout(idleRefreshTimer);
      document.removeEventListener(LEVEL_EVENT, onLevelChange);
      document.removeEventListener('qh-admin-changed', onAdminChange);
      map.off('click', onClick);
      map.off('idle', onIdleRefresh);
      bindLotsHoverHandler(null);
      toolsCleanup();
      store.clearAll();
      hideLotPanel(host);
      removeOutlineLayers(map);
      if (window[globalKey]?.api === api) {
        try { delete window[globalKey]; } catch { window[globalKey] = null; }
      }
    },
    clear() {
      store.clearAll();
      lastRefreshSig = '';
      lastAnchor = null;
      toolsCleanup();
      hideLotPanel(host);
      setOutlineData(map, {});
    },
    search(query) {
      return searchRenderedLots(map, {
        query,
        layerIds: resolveLayers(),
        plans
      });
    },
    getSelection() {
      return store.selectedLots();
    },
    layerIds: resolveLayers,
    /** Chọn programatically (smoke / deep-link). */
    selectFeature(feat, { multi = false } = {}) {
      const event = multi ? { originalEvent: { shiftKey: true } } : {};
      const mode = store.applyClick(enrich(feat), event);
      lastRefreshSig = lotRefreshSig(store.selectedLots());
      renderPopup(mode);
      return mode;
    },
    refreshSelectionGeom,
    host,
    store
  };

  if (opts.exposeGlobal !== false) {
    window[globalKey] = {
      api,
      version: 6,
      layerIds: () => resolveLayers(),
      sourceIds: opts.sourceIds || null,
      hostId: host.id || hostId || null,
      side: hostId === HOST_ID_RIGHT ? 'right' : 'left'
    };
  }

  return api;
}

export { pickTopFeature, isSupersededHidden, featurePickScore, lotPickLevel } from './pick.js';
export { areaM2FromProps, planMetricsFromProps, geometryAreaM2 } from './area.js';
export { enrichLotFeature, fullLotGeometry, resolveLotArea } from './fullLot.js';
export { singleLotCardHtml, multiLotCardHtml } from './card.js';
export { searchRenderedLots } from './tools.js';
