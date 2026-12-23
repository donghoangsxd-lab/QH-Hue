// Lớp QHCT 1/500 (quy hoạch chi tiết) trên bản đồ quy hoạch: lô tĩnh tại QHCT_URL + đồ án QHCT nhập (projectLayer.js vẽ
// theo planLevelOf). Định dạng lô tĩnh: FeatureCollection, properties { tenQH, kyHieu, chucNang, dienTich (m²), mau? }.
// Dòng lớp ghi số đồ án nhập và số lô tĩnh; chưa có cả hai thì "chưa có dữ liệu".
// Khi lớp QHCT tắt: ranh tím nét đứt chỉ hiện lúc đang mở một đồ án, và chỉ phần QHCT nằm trong ranh đồ án đó.
// Tổng quan QHPK 1/2.000 (chỉ ranh các đồ án) và chọn phường không vẽ các ranh này.
// Nhịp nét lệch nửa chu kỳ với ranh điều chỉnh cục bộ (adjustLayer.js, cyan, z 449) nên chỗ trùng ranh hiện xen kẽ tím / cyan.
import { state } from './state.js';
import {
  map, addPopupCollapseToggle, expandCollapsedPopup, syncFocusedProjectToLot, openDockPopup,
  attachSelectionOutline, ensureQuyHoachPane, clickLandLot, addLotLocateTools, bindLotCiteCopy,
  lotCiteEligible
} from './mapEngine.js';
import { planMap, isSplitOn, getViewMode, setViewMode, passToolClick, whenMapsIdle } from './planMap.js';
import { isLevelPair, mapsForLevel, onSplitPair } from './splitPair.js';
import { escapeHtml, fmtNum } from './utils.js';
import { planLevelOf, OPEN_PROJECT_EVENT } from './generalPlan.js';
import { analyzeParcelPlan, parcelPlanHtml, planPlace } from './planLandStats.js';
import { annotateCompliance } from './planCompliance.js';
import { landPatternKey, TT16_STYLES, LOT_OPACITY_EVENT, TRAFFIC_WASH_EVENT, lotFillAlpha, washTone, washFillOpacity } from './tt16Symbols.js';
import { attachLotBuildup } from './lotBuildup.js';
import { lotBuildupSlotHtml } from './lotScreen.js';
import { geodesicAreaM2 } from './workers/lib/measure.js';

import {
  lotHeading, lotSymbol, lotEyebrowLabel, landUseWithSymbol, shortLandUse, metricGridHtml, landUseBannerHtml,
  landCardTabsHtml, regulationsPaneHtml, bindLandCardTabs, planningLotTipHtml, lotBannerLandUse
} from './lotPopup.js';

export const QHCT_URL = 'data/qhct/index.json';
const PANE = 'qhctPane';
const DEFAULT_COLOR = '#f472b6';
// Dưới ranh điều chỉnh cục bộ (449) và tem đường (450)
const OUTLINE_PANE = 'qhctOutlinePane';
const OUTLINE_Z = 448;
// CB-136: xanh dương chấm-đứt, dày ~80% OUTLINE_QHC (weight 2.8).
const OUTLINE_STYLE = { color: '#2563eb', weight: 2.2, opacity: 1, dashArray: '1 3 6 3', lineCap: 'butt', fill: false };
const OUTLINE_HOVER = { color: '#60a5fa', weight: 4 };

const $ = (id) => document.getElementById(id);
const target = () => planMap || map;
let data = null;
let loading = null;
let outlines = null;
let outlineKey = null;
const outlineRenderers = new WeakMap();

function setHint(text) {
  const el = $('qhctHint');
  if (el) el.textContent = `(${text})`;
}

const qhctPlans = () => (state.projectCatalog || []).filter(p => p && p.tenQH && planLevelOf(p.tenQH) === 'QHCT');

// Đồ án đang mở: chỉ phần QHCT nằm trong ranh đồ án. Cắt lỗi thì giữ nguyên nếu còn giao nhau.
function clipToProject(geom, mask) {
  if (!mask || typeof turf === 'undefined') return null;
  try {
    const area = turf.feature(geom);
    const host = turf.feature(mask);
    if (!turf.booleanIntersects(area, host)) return null;
    try {
      const hit = turf.intersect(area, host);
      return hit ? hit.geometry : geom;
    } catch (e) { return geom; }
  } catch (e) { return null; }
}

function focusedHost() {
  const name = state.focusedProject;
  if (!name) return null;
  const p = (state.projectCatalog || []).find(x => x && x.tenQH === name && x.boundary);
  return p || null;
}

function idleHint() {
  const plans = qhctPlans().length;
  const lots = data ? data.features.length : 0;
  const parts = [plans && `${fmtNum(plans)} đồ án`, lots && `${fmtNum(lots)} lô`].filter(Boolean);
  return parts.join(', ') || 'chưa có dữ liệu';
}

function outlineRenderer(m) {
  let r = outlineRenderers.get(m);
  if (!r) {
    if (!m.getPane(OUTLINE_PANE)) m.createPane(OUTLINE_PANE).style.zIndex = OUTLINE_Z;
    // Canvas phủ kín khung (z 448, trên lô 440) và nuốt click dù chỉ vẽ nét.
    // SVG để chỗ không có nét xuyên xuống lô QHPK / QHCT; nét vẫn bấm được.
    r = L.svg({ pane: OUTLINE_PANE });
    outlineRenderers.set(m, r);
  }
  return r;
}

function drawOutlines(m, plans) {
  const r = outlineRenderer(m);
  outlines = L.layerGroup().addTo(m);
  plans.forEach(p => {
    const openLine = (e) => {
      if (L.DomEvent) L.DomEvent.stopPropagation(e);
      if (!passToolClick(m, e)) document.dispatchEvent(new CustomEvent(OPEN_PROJECT_EVENT, { detail: p.tenQH }));
    };
    const line = L.geoJSON(p.boundary, {
      renderer: r,
      bubblingMouseEvents: false,
      style: OUTLINE_STYLE,
      // SVG bắn click vào path con, không vào group.
      onEachFeature: (_f, layer) => {
        layer.on('click', openLine);
        layer.on('mouseover', () => line.setStyle(OUTLINE_HOVER));
        layer.on('mouseout', () => line.setStyle(OUTLINE_STYLE));
      }
    });
    line.bindTooltip(`Đã có QHCT 1/500 · ${escapeHtml(p.tenQH)}`, { sticky: true, direction: 'top', className: 'dot-tip' });
    outlines.addLayer(line);
  });
  if (r._container) r._container.style.pointerEvents = 'none';
}

// Ranh khu vực đã có QHCT khi lớp QHCT tắt: chỉ đồ án đang mở, cắt theo ranh đồ án đó
function refreshOutlines() {
  if (isLevelPair()) {
    outlines?.remove();
    outlines = null;
    outlineKey = null;
    return;
  }
  const m = target();
  const host = focusedHost();
  const on = !!m && !$('chk_qhct')?.checked && !!host;
  const key = on ? `${host.tenQH}|${state.projectCatalog}` : null;
  if (key === outlineKey && (!on || outlines)) return;
  outlineKey = key;
  outlines?.remove();
  outlines = null;
  if (!on || typeof L === 'undefined') return;
  const plans = qhctPlans().filter(p => p.boundary && p.tenQH !== host.tenQH).map(p => {
    const boundary = clipToProject(p.boundary, host.boundary);
    return boundary ? { ...p, boundary } : null;
  }).filter(Boolean);
  if (plans.length) drawOutlines(m, plans);
}

/** Cập nhật dòng lớp + ranh khu vực QHCT khi danh mục đồ án đổi (projectLayer.js) */
export function refreshQhct() {
  if (!loading) setHint(idleHint());
  refreshOutlines();
}

function load() {
  if (data) return Promise.resolve(data);
  if (!loading) {
    loading = fetch(QHCT_URL)
      .then(res => (res.ok ? res.json() : null))
      .then(fc => { data = fc && Array.isArray(fc.features) ? fc : { type: 'FeatureCollection', features: [] }; return data; })
      .finally(() => { loading = null; });
  }
  return loading;
}

/** Lô QHCT 1/500 (FeatureCollection rỗng khi chưa có file) */
export const loadQhct = () => load();

/** Hình (thửa hoặc vùng đo) cắt với đồ án QHCT đã nạp rồi tới lô tĩnh, kể cả khi lớp QHCT đang tắt */
export async function parcelQhctHtml(geometry, recorded, place) {
  const w = planPlace(place);
  const fc = await load();
  const extras = (fc.features || []).filter(f => f && f.geometry).map(f => {
    const p = f.properties || {};
    const name = p.kyHieu || p.chucNang || 'Lô QHCT';
    return {
      geometry: f.geometry,
      label: p.chucNang || 'Lô QHCT',
      color: p.mau || DEFAULT_COLOR,
      key: '',
      name,
      sub: [p.tenQH, p.kyHieu && p.chucNang ? p.chucNang : ''].filter(Boolean).join(' · '),
      file: p.tenQH || ''
    };
  });
  const res = await analyzeParcelPlan(geometry, { level: 'QHCT', includeHidden: true, extras });
  await annotateCompliance('QHCT', geometry, res.parts);
  return {
    html: parcelPlanHtml(res, recorded, {
      title: 'Thông tin quy hoạch:',
      noneLabel: 'Chưa có lô QHCT',
      empty: `${w.it} chưa nằm trong lô QHCT 1/500 (lô tĩnh hoặc đồ án đã nạp).`,
      place,
      compact: place !== 'measure'
    }),
    shapes: res.shapes
  };
}

function popupHtml(p) {
  const type = lotBannerLandUse({
    chucNang: p.chucNang,
    layer: p.chucNang || '',
    name: p.chucNang || '',
    lotCode: p.kyHieu || ''
  }) || shortLandUse(p.chucNang || 'Lô đất QHCT 1/500');
  const code = lotSymbol(p.chucNang, p.kyHieu);
  const areaText = p.dienTich ? `${fmtNum(Math.round(p.dienTich))} m²` : '';
  const key = landPatternKey([p.chucNang, p.kyHieu].filter(Boolean).join(' '));
  const tone = (key && TT16_STYLES[key]?.color) || p.mau || DEFAULT_COLOR;
  const swatch = `<i class="lp-swatch" style="background:${tone};"></i>`;
  // Eyebrow = «Lô đất ký hiệu …»; thiếu mã mới ghi cấp QH. Ký hiệu vẫn gộp thêm vào Chức năng SDĐ.
  const eyebrow = lotEyebrowLabel(code, 'Quy hoạch chi tiết');
  return `<div class="pp land-popup land-popup-card">
    <div class="pp-title lp-head" title="${escapeHtml([p.chucNang, code].filter(Boolean).join(' · '))}">
      <div class="lp-head-main">
        <div class="lp-eyebrow">
          <span class="lp-eyebrow-label">${escapeHtml(eyebrow)}</span>
          <span class="lp-phase lp-phase-qh">Quy hoạch</span>
        </div>
      </div>
    </div>
    ${landCardTabsHtml('chi-tieu')}
    <div class="lp-pane is-on" data-lp-pane="chi-tieu" role="tabpanel">
      ${metricGridHtml(areaText, null)}
      ${landUseBannerHtml(landUseWithSymbol(type, code), swatch)}
      ${lotBuildupSlotHtml()}
    </div>
    <div class="lp-pane" data-lp-pane="quy-dinh" role="tabpanel" hidden>
      ${regulationsPaneHtml(null)}
    </div>
  </div>`;
}

const drawn = new WeakMap();
let qhctLotPop = null;

function clearLots(m) {
  const d = drawn.get(m);
  if (!d) return;
  d.layer?.remove();
  drawn.delete(m);
}

function lotFill(f) {
  const p = f.properties || {};
  const key = landPatternKey([p.chucNang, p.kyHieu].filter(Boolean).join(' '));
  const c = washTone((key === 'BBC' && TT16_STYLES.BBC.color) || p.mau || DEFAULT_COLOR);
  return { color: c, weight: 1, fillColor: c, fillOpacity: washFillOpacity(lotFillAlpha()) };
}

function restyleLots() {
  qhctMaps().forEach(m => drawn.get(m)?.layer?.setStyle(lotFill));
}

function pointInFeature(f, lng, lat) {
  if (!f?.geometry) return false;
  let box = f._qhBox;
  if (!box) {
    try { box = turf.bbox(f); } catch { box = null; }
    f._qhBox = box;
  }
  if (!box || lng < box[0] || lng > box[2] || lat < box[1] || lat > box[3]) return false;
  try { return turf.booleanPointInPolygon([lng, lat], f); } catch { return false; }
}

/** Lô tĩnh QHCT 1/500 nhỏ nhất chứa điểm. null nếu không có. */
export async function qhctFeatureAt(latlng) {
  if (!latlng) return null;
  const fc = await load();
  let best = null;
  let bestA = Infinity;
  for (const f of fc.features || []) {
    if (!pointInFeature(f, latlng.lng, latlng.lat)) continue;
    const a = Number(f.properties?.dienTich) || 0;
    let area = a;
    if (!area) {
      try { area = geodesicAreaM2(f); } catch { area = Infinity; }
    }
    if (area < bestA) { best = f; bestA = area; }
  }
  return best;
}

/** Cùng popup bấm trái lên lô tĩnh. hideProject: không hiện dòng đồ án. */
export function showQhctLot(m, f, latlng, opts) {
  // Không có sự kiện chuột (menu / đối chiếu): mở một lô, không Shift.
  openQhctPopup(m, f, latlng, opts);
}

function openQhctPopup(m, f, latlng, opts) {
  if (qhctLotPop && qhctLotPop.f === f && qhctLotPop.map === m && expandCollapsedPopup(qhctLotPop.popup)) return;
  const props = f.properties || {};
  if (!opts?.hideProject && props.tenQH) syncFocusedProjectToLot(props.tenQH);
  ensureQuyHoachPane();
  const popup = openDockPopup(m, 'qhct-popup land-lot-popup', popupHtml(props));
  const lot = qhctLot(f, latlng);
  attachSelectionOutline(m, f.geometry, popup, {
    kind: 'qhct',
    label: props.chucNang || props.kyHieu || props.tenQH || 'Lô quy hoạch',
    tipHtml: planningLotTipHtml(lot)
  });
  qhctLotPop = { popup, f, map: m };
  const center = latlngOfQhct(lot, latlng);
  addLotLocateTools(popup, {
    lat: center?.lat,
    lng: center?.lng,
    token: landTokenQhct(lot),
    project: props.tenQH || '',
    title: lotHeading(props.chucNang || '', props.kyHieu || '', ''),
    buildup: true,
    cite: lotCiteEligible(lot)
  });
  attachLotBuildup(popup, {
    geometry: f.geometry,
    plan: null,
    phase: 'QH',
    file: props.tenQH || '',
    id: props.kyHieu || '',
    layer: props.chucNang || '',
    name: props.chucNang || ''
  });
  bindLandCardTabs(popup.getElement());
  bindLotCiteCopy(popup, lot, opts);
  addPopupCollapseToggle(popup, 'viền lô', 'Bấm lại vào lô · giữ Shift để chọn thêm lô');
  popup.on('remove', () => { if (qhctLotPop?.popup === popup) qhctLotPop = null; });
}

function landTokenQhct(lot) {
  return ['qhct', lot?.file || '', lot?.id || lot?.lotCode || ''].join(':');
}

const qhctFeatIds = new WeakMap();
let qhctFeatSeq = 0;
function qhctFeatureId(f) {
  let id = qhctFeatIds.get(f);
  if (id == null) { id = `qhct${++qhctFeatSeq}`; qhctFeatIds.set(f, id); }
  return id;
}

function qhctLot(f, latlng) {
  const prop = f.properties || {};
  const label = prop.chucNang || 'Lô QHCT';
  const key = landPatternKey([prop.chucNang, prop.kyHieu].filter(Boolean).join(' '));
  const color = (key && TT16_STYLES[key]?.color) || prop.mau || DEFAULT_COLOR;
  let areaM2 = Number(prop.dienTich) || 0;
  if (!areaM2) {
    try { areaM2 = geodesicAreaM2(f); } catch (e) { areaM2 = 0; }
  }
  return {
    geometry: f.geometry,
    phase: 'QH',
    file: prop.tenQH || 'QHCT 1/500',
    pickLevel: 'qhct',
    id: qhctFeatureId(f),
    layer: prop.chucNang || '',
    name: label,
    lotCode: prop.kyHieu || '',
    area: areaM2,
    mixId: key || label,
    mixLabel: shortLandUse(label) || label,
    mixColor: color,
    _feature: f,
    _latlng: latlng
  };
}

function latlngOfQhct(p, fallback) {
  if (fallback?.lat != null) return fallback;
  if (p?._latlng?.lat != null) return p._latlng;
  try {
    const c = turf.centroid(p.geometry || p._feature?.geometry).geometry.coordinates;
    return { lat: c[1], lng: c[0] };
  } catch (e) {
    return fallback || map?.getCenter?.();
  }
}

function clickQhctLot(m, f, latlng, e, opts) {
  const lot = qhctLot(f, latlng);
  clickLandLot(lot, m, e, {
    openSingle: (p, host) => openQhctPopup(host || m, p._feature || f, latlngOfQhct(p, latlng), opts)
  });
}

function draw(m) {
  clearLots(m);
  const pane = m.getPane(PANE) || m.createPane(PANE);
  pane.style.zIndex = 380;
  const renderer = L.canvas({ pane: PANE });
  const layer = L.geoJSON(data, {
    pane: PANE,
    renderer,
    style: lotFill
  }).on('click', (e) => {
    if (passToolClick(m, e)) return;
    clickQhctLot(m, e.layer.feature, e.latlng, e);
  });
  layer.addTo(m);
  drawn.set(m, { layer, renderer });
}

function qhctMaps() {
  if (isLevelPair()) return mapsForLevel('qhct') || [];
  return $('chk_qhct')?.checked && target() ? [target()] : [];
}

async function setVisible(on) {
  const maps = isLevelPair() ? qhctMaps() : (on && target() ? [target()] : []);
  [map, planMap].filter(Boolean).forEach(m => { if (!maps.includes(m)) clearLots(m); });
  if (!maps.length) {
    setHint(idleHint());
    return;
  }
  if (!isLevelPair() && planMap && !isSplitOn() && getViewMode() !== 'QH') setViewMode('QH');
  setHint('đang tải…');
  await load();
  if (!isLevelPair() && !$('chk_qhct')?.checked) return;
  await whenMapsIdle([map, planMap]);
  if (!isLevelPair() && !$('chk_qhct')?.checked) return;
  const shown = qhctMaps();
  [map, planMap].filter(Boolean).forEach(m => { if (!shown.includes(m)) clearLots(m); });
  shown.forEach(m => { if (data?.features?.length) draw(m); });
  setHint(idleHint());
}

export function initQhctLayer() {
  $('chk_qhct')?.addEventListener('change', (e) => {
    if (isLevelPair()) { setVisible(true); refreshOutlines(); return; }
    setVisible(e.target.checked);
    refreshOutlines();
  });
  $('chk_projects')?.addEventListener('change', refreshOutlines);
  onSplitPair(() => {
    // So sánh cấp: vẽ theo droplist nửa màn hình, không phụ thuộc ô chk_qhct (có thể đang tắt sau setLevel urban).
    setVisible(isLevelPair() || !!$('chk_qhct')?.checked);
    refreshOutlines();
  });
  window.addEventListener(LOT_OPACITY_EVENT, restyleLots);
  window.addEventListener(TRAFFIC_WASH_EVENT, restyleLots);
}
