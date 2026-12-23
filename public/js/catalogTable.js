// Bảng danh mục độc lập: trục B mở đồ án quy hoạch (sổ tay + đối soát bản đồ); trục F mở dự án đầu tư.
import { state } from './state.js';
import { createSoTayAddForm } from './soTayAddForm.js';
import { escapeHtml, ico, showToast, loadHtml2Pdf, inlineSpriteIcons, RIGHT_TAB_EVENT, bindCommitSearch, setCommittedSearch } from './utils.js';
import {
  setBottomPanelCollapsed, setBottomPanelMaximized, toggleBottomPanelMaximized, phoneBottomShell
} from './uiComponents.js';
import { loadCatalog, projectAreaOf } from './projectFiles.js';
import { zoomToProjectBoundary, openProjectByName, openProjectDocByName } from './projectLayer.js';
import {
  listInvestCatalogItems, focusInvest, ensureInvestCatalogLoaded
} from './investLayer.js';
import { postAdmin } from './wardRoads.js';
import { gcsUrl, geeApi } from './api.js';
import { postEntry } from './entryKernel.js';
import { setLevel } from './mapLevel.js';
import {
  startLinkPick, setCatalogLinkPickHandler, initCatalogLinkPickKeys,
  cancelCatalogLinkPick, catalogLinkLevelTab, diffLinkFields, buildLinkPatch,
  resolveFieldsHtml, readResolveChoices
} from './catalogLinkPick.js';
import { rebuildSoTayDisplayFromPlanRows, setSoTayDisplayName, displayNameForTenQH } from './soTayDisplay.js';
import { rebuildValidityFromPlanRows } from './schemeValidity.js';
import { enrichCatalogWithSchemes } from './soTayMatch.js';
import { schemeRecords } from './facetStore.js';
import { sendAdjustment } from './adjustLayer.js';
import { closeCatalogLocal, initCatalogLocal, openCatalogLocal } from './catalogLocal.js';
import { normalizeAuthority, computeDashboardMetrics } from './planningDashboardCore.js';
import { createPlanTimelineChart, planAgeBarsHtml } from './planningDashboard.js';
import { loadPlanNames, registerSoTayPlanRows } from './planKey.js';
import { countPlanDocs, countPendingDecisionFiles,
  planRowsFromSoTay, investRowsFromItems, filterCatalogRows, pairStatsFromPlanRows,
  catalogFilterOptions, catalogStatusOptions, catalogWardFilterOptions,
  catalogStatusStats, catalogWardLevelStats, catalogYearLevelStats,
  catalogInvestWardStats, catalogInvestGroupStats, catalogInvestBoundStats,
  catalogInvestPriorityStats, catalogInvestAreaStats,
  catalogQueryStats, catalogYearOptions, NO_WARD_FILTER, yearRangeOf,
  groupPlanRowsByLevel, arrangePlanRowsDefault, sortPlanRowsByKeys, levelLabelOf, rowsToCsv, downloadCsv,
  STATUS, PLAN_TABLE_COLS, INVEST_TABLE_COLS, PLAN_SORT_COLUMNS, formatPhaseLayerLabel,
  mergeSoTayEdits, emptySoTayEdits, nextDccbId, planYearOf,
  newAdjustId, soTayMaForTenQH, tenQHOfSoTayItem,
  applySoTaySheetRows, sheetRowFromSoTayItem, soTaySheetMaOk, areaNoteExpired, isLegacyWardText
} from './catalogTableCore.js';

export { displayNameForTenQH };

const $ = (id) => document.getElementById(id);
/* ?v= đổi khi rebuild catalog để trình duyệt/SW không giữ bản JSON cũ. */
const SO_TAY_URL = './data/qh-so-tay.json?v=20261216r';
const EDITS_KEY = 'qh-so-tay-edits-v1';
const EDITS_GCS = 'catalog/so-tay-edits.json';

let source = 'plan';
let filterLevel = '';
let filterStatus = '';
let filterWard = '';
/** Khoảng năm phê duyệt (bảng B); '' = không giới hạn. */
let filterYearFrom = '';
let filterYearTo = '';
let query = '';
/** true = tab đang hiệu lực; false = hết hiệu lực (chỉ plan). */
let validityOn = true;
let rowsCache = [];
let visibleRows = [];
let soTayBase = null;
let soTayItems = null;
let soTayPromise = null;
let soTayEdits = emptySoTayEdits();
let pdfBusy = false;
let editBusy = false;
let ready = false;
let statusChart = null;
let levelChart = null;
let yearChart = null;
let wardChart = null;
let topWardChart = null;
let topYearChart = null;
/** 'year' | 'ward' — mặt cột phải; lật bằng #btnCatalogFlipChart. */
let chartPage = 'year';
/** Dai tren desktop: 'ward' | 'year' — lat trang bang ‹ › hoac cham trang. */
let topPage = 'year';
/** Chuỗi đang ẩn trên biểu đồ THỐNG KÊ (QHC / QHPK / QHCT / DCCB). */
const hiddenChartSeries = new Set();
const CHART_SERIES_INDEX = { QHC: 0, QHPK: 1, QHCT: 2, DCCB: 3 };
const CHART_SERIES_LABEL = { QHC: 'QHC', QHPK: 'QHPK', QHCT: 'QHCT', DCCB: 'Lượt ĐCCB' };
/** Thứ tự ưu tiên sắp xếp cột (bấm mũi tên header); chỉ xếp đồ án cha. */
let sortKeys = [];
// Đồ án đang xổ các dòng điều chỉnh cục bộ (mặc định thu gọn).
const expandedDccb = new Set();
/** Dòng tab SoTayQH đã kéo. Khóa rowId, không theo số dòng. */
let sheetRows = [];
let sheetFetchedAt = 0;
const localSheetWrites = new Map();
let sheetPoll = 0;
let sheetBusy = false;
const SHEET_POLL_MS = 90000;
const SHEET_CLIENT_MS = 20000;

const isAdmin = () => state.currentUserRole === 'ADMIN' && !!state.authToken;

function canWriteSoTay() {
  if (!state.authToken) return false;
  if (isAdmin()) return true;
  return Array.isArray(state.entryUnits) && state.entryUnits.length > 0;
}

function host() { return $('catalogTableHost'); }

function setCatalogMode(on) {
  document.body.classList.toggle('catalog-table-on', !!on);
  const el = host();
  if (el) el.hidden = !on;
}

function syncMaxBtn() {
  const btn = $('btnCatalogMax');
  if (!btn) return;
  const max = document.body.classList.contains('bottom-max');
  btn.innerHTML = ico(max ? 'minimize' : 'maximize');
  btn.title = max ? 'Thu về 1/4 màn hình' : 'Phóng to toàn màn hình';
  btn.setAttribute('aria-label', btn.title);
}

const CATALOG_CHARTS_COMPACT_MQ = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(max-height: 500px), (max-width: 600px)')
  : null;

function isCatalogChartsCompactViewport() {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth || document.documentElement.clientWidth || 0;
  const h = window.innerHeight || document.documentElement.clientHeight || 0;
  return h <= 500 || w <= 600 || !!CATALOG_CHARTS_COMPACT_MQ?.matches;
}

/** Màn thấp / hẹp: gập biểu đồ mặc định để bảng cuộn; desktop giữ nguyên. */
function syncCatalogChartsCompact() {
  const btn = $('btnCatalogToggleCharts');
  const charts = $('catalogCharts');
  const planOpen = (source === 'plan' || source === 'invest') && charts && !charts.hidden;
  const fullScreenPanel = document.body.classList.contains('bottom-max');
  const compact = planOpen && isCatalogChartsCompactViewport()
    && (!fullScreenPanel || phoneBottomShell());
  document.body.classList.toggle('catalog-compact-view', compact);
  if (!compact) {
    document.body.classList.remove('catalog-charts-folded', 'catalog-charts-user-open', 'catalog-compact-view');
    if (btn) btn.hidden = true;
    return;
  }
  if (btn) btn.hidden = false;
  const expanded = document.body.classList.contains('catalog-charts-user-open');
  document.body.classList.toggle('catalog-charts-folded', !expanded);
  if (btn) {
    btn.setAttribute('aria-expanded', String(expanded));
    btn.textContent = expanded ? 'Thu gọn biểu đồ thống kê' : 'Mở biểu đồ thống kê';
  }
}

function toggleCatalogChartsCompact() {
  const next = !document.body.classList.contains('catalog-charts-user-open');
  document.body.classList.toggle('catalog-charts-user-open', next);
  syncCatalogChartsCompact();
  if (!next) return;
  requestAnimationFrame(() => {
    statusChart?.resize();
    levelChart?.resize();
    yearChart?.resize();
    wardChart?.resize();
    paintCharts();
  });
}

function syncChartPageUi() {
  const bars = $('catalogChartBars');
  const title = $('catalogBarTitle');
  const yearWrap = document.querySelector('#catalogCharts [data-catalog-bar="year"]');
  const wardWrap = document.querySelector('#catalogCharts [data-catalog-bar="ward"]');
  const note = $('catalogWardNote');
  const flip = $('btnCatalogFlipChart');
  const isWard = chartPage === 'ward';
  if (bars) bars.dataset.page = chartPage;
  if (yearWrap) yearWrap.hidden = isWard;
  if (wardWrap) wardWrap.hidden = !isWard;
  if (note) note.hidden = !isWard;
  if (title) {
    title.textContent = isWard
      ? 'Số đồ án theo 40 phường / xã'
      : 'Số đồ án theo năm phê duyệt';
  }
  if (flip) {
    const tip = isWard
      ? 'Xem biểu đồ theo năm phê duyệt'
      : 'Xem biểu đồ theo phường / xã';
    flip.title = tip;
    flip.setAttribute('aria-label', tip);
    flip.setAttribute('aria-pressed', isWard ? 'true' : 'false');
  }
  if (bDockLayoutOn) syncBDockLegend();
}

/** Dock desktop truc B: tach header thanh 1/5 trai «PHÂN LOẠI QUY HOẠCH» + 4/5 phai «THỐNG KÊ QUY HOẠCH».
    Chi doi cho DOM khi dang o dock desktop; phong to / dien thoai / danh muc du an tra ve dung vi tri goc. */
const B_DOCK_DESKTOP_MQ = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 901px)') : null;
const bDockHome = new Map();
let bDockLayoutOn = false;

function bDockAnchor(node, key) {
  if (!node) return;
  if (!bDockHome.has(key)) {
    const mark = document.createComment('b-dock-home:' + key);
    node.parentNode.insertBefore(mark, node);
    bDockHome.set(key, { mark, node });
  }
}

function bDockRestore(key) {
  const home = bDockHome.get(key);
  if (home && home.mark.parentNode) home.mark.parentNode.insertBefore(home.node, home.mark.nextSibling);
}

function isBDockDesktop() {
  const strip = $('catalogTopStrip');
  return (source === 'plan' || source === 'invest')
    && document.body.classList.contains('catalog-table-on')
    && !!B_DOCK_DESKTOP_MQ?.matches
    && !!strip && !strip.hidden;
}

/** Phóng to desktop: bọc 3 biểu đồ dưới cột trái vào một ô lưới (hàng 2 của subgrid) để chia đều chiều cao. Dock/điện thoại: trả về chỗ cũ. */
const bLowerHome = new Map();
function rememberBLowerHome() {
  const charts = $('catalogCharts');
  if (!charts || bLowerHome.size || charts.querySelector('.catalog-b-lower')) return;
  for (const k of ['status', 'authority', 'docs']) {
    const el = charts.querySelector("[data-b-chart='" + k + "']");
    if (el) bLowerHome.set(k, { parent: el.parentNode, next: el.nextSibling });
  }
}
function syncBLowerWrap() {
  const charts = $('catalogCharts');
  if (!charts) return;
  const on = document.body.classList.contains('bottom-max') && document.body.classList.contains('catalog-table-on') && !!B_DOCK_DESKTOP_MQ?.matches;
  let wrap = charts.querySelector('.catalog-b-lower');
  const keys = ['status', 'authority', 'docs'];
  if (on) {
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'catalog-b-lower';
      const st = charts.querySelector("[data-b-chart='status']");
      st.parentNode.insertBefore(wrap, st);
    }
    for (const k of keys) {
      const el = charts.querySelector("[data-b-chart='" + k + "']");
      if (el && el.parentNode !== wrap) wrap.appendChild(el);
    }
  } else if (wrap) {
    for (const k of keys) {
      const el = wrap.querySelector("[data-b-chart='" + k + "']");
      const home = bLowerHome.get(k);
      if (el && home && home.parent) home.parent.insertBefore(el, home.next && home.next.parentNode === home.parent ? home.next : null);
    }
    wrap.remove();
  }
}

function syncBDockHeader() {
  const head = host()?.querySelector(':scope > .catalog-toolbar');
  const left = $('catalogBLeftHead');
  const right = $('catalogBRightHead');
  if (!head || !left || !right) return;
  const want = isBDockDesktop();
  if (want !== bDockLayoutOn) {
    if (want) {
      const validity = $('catalogValidityTabs');
      const filtersEl = head.querySelector(':scope > .catalog-toolbar-filters');
      const actionsEl = head.querySelector(':scope > .catalog-toolbar-actions');
      if (!validity || !filtersEl || !actionsEl) return;
      bDockAnchor(validity, 'validity');
      bDockAnchor(filtersEl, 'filters');
      bDockAnchor(actionsEl, 'actions');
      head.insertBefore(left, head.firstChild);
      left.appendChild(validity);
      left.hidden = false;
      head.appendChild(right);
      right.appendChild(filtersEl);
      right.appendChild(actionsEl);
      right.hidden = false;
      head.classList.add('catalog-b-dock-head');
      bDockLayoutOn = true;
    } else {
      bDockRestore('validity');
      bDockRestore('filters');
      bDockRestore('actions');
      left.hidden = true;
      right.hidden = true;
      head.classList.remove('catalog-b-dock-head');
      bDockLayoutOn = false;
    }
    const vflip = $('btnCatalogValidityFlip');
    if (vflip) vflip.hidden = !want;
    requestAnimationFrame(() => {
      topYearChart?.resize();
      topWardChart?.resize();
      levelChart?.resize();
    });
  }
  syncBDockLegend();
  rememberBLowerHome();
  syncBLowerWrap();
}

/** Dock: an chu giai Chart.js trong bieu do nam (da dua len header); trang 2 chi QHC/QHPK/QHCT. */
function syncBDockLegend() {
  const dock = bDockLayoutOn;
  if (topYearChart) {
    const lg = topYearChart.options.plugins.legend;
    const show = !dock;
    if (lg.display !== show) { lg.display = show; topYearChart?.update('none'); }
  }
  const legend = $('catalogChartLegend');
  if (legend) legend.classList.toggle('is-ward-page', dock && topPage === 'ward');
  const flip = $('btnCatalogFlipChart');
  if (flip && dock) {
    const tip = topPage === 'ward' ? 'Xem biểu đồ theo năm phê duyệt' : 'Xem biểu đồ theo phường / xã';
    flip.title = tip;
    flip.setAttribute('aria-label', tip);
    flip.setAttribute('aria-pressed', topPage === 'ward' ? 'true' : 'false');
  }
  syncChartLegendToggleUi();
}

function syncChartLegendToggleUi() {
  const legend = $('catalogChartLegend');
  if (!legend) return;
  legend.querySelectorAll('[data-chart-series]').forEach((el) => {
    const key = el.dataset.chartSeries;
    const on = !hiddenChartSeries.has(key);
    const label = CHART_SERIES_LABEL[key] || key;
    el.classList.toggle('is-off', !on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    el.title = on ? `Ẩn chuỗi ${label}` : `Hiện chuỗi ${label}`;
  });
}

function applyChartSeriesVisibility(chart, { allowDccb = true } = {}) {
  if (!chart?.data?.datasets) return;
  chart.data.datasets.forEach((_ds, i) => {
    const key = i === 3 ? 'DCCB' : ['QHC', 'QHPK', 'QHCT'][i];
    if (!key) return;
    if (key === 'DCCB' && !allowDccb) return;
    const show = !hiddenChartSeries.has(key);
    if (typeof chart.setDatasetVisibility === 'function') {
      chart.setDatasetVisibility(i, show);
    } else {
      chart.data.datasets[i].hidden = !show;
    }
  });
}

function refreshChartSeriesVisibility() {
  applyChartSeriesVisibility(topYearChart, { allowDccb: true });
  applyChartSeriesVisibility(yearChart, { allowDccb: true });
  applyChartSeriesVisibility(topWardChart, { allowDccb: false });
  applyChartSeriesVisibility(wardChart, { allowDccb: false });
  try { topYearChart?.update('none'); } catch { /* */ }
  try { yearChart?.update('none'); } catch { /* */ }
  try { topWardChart?.update('none'); } catch { /* */ }
  try { wardChart?.update('none'); } catch { /* */ }
  syncChartLegendToggleUi();
}

function toggleChartSeries(key) {
  if (!(key in CHART_SERIES_INDEX)) return;
  if (hiddenChartSeries.has(key)) hiddenChartSeries.delete(key);
  else hiddenChartSeries.add(key);
  refreshChartSeriesVisibility();
}

function wireChartLegendToggle() {
  const legend = $('catalogChartLegend');
  if (!legend || legend.dataset.seriesToggleWired === '1') return;
  legend.dataset.seriesToggleWired = '1';
  legend.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-chart-series]');
    if (!btn || !legend.contains(btn)) return;
    e.preventDefault();
    toggleChartSeries(btn.dataset.chartSeries);
  });
  syncChartLegendToggleUi();
}

function syncBDockValidityFlip() {
  const vflip = $('btnCatalogValidityFlip');
  if (!vflip) return;
  const tip = validityOn ? 'Chuyển sang đồ án hết hiệu lực' : 'Chuyển sang đồ án đang có hiệu lực';
  vflip.title = tip;
  vflip.setAttribute('aria-label', tip);
}

function paintChrome() {
  const title = $('catalogTableTitle');
  const colName = $('catalogColName');
  const colScale = $('catalogColScale');
  const statusFilter = $('catalogStatusFilter');
  const wardFilter = $('catalogWardFilter');
  const yearFromSel = $('catalogYearFrom');
  const yearToSel = $('catalogYearTo');
  const queryStat = $('catalogQueryStat');
  const charts = $('catalogCharts');
  const summary = $('catalogChartSummary');
  const legend = $('catalogChartLegend');
  const dashBtn = $('btnOpenPlanDashboard');
  const flip = $('btnCatalogFlipChart');
  const addBtn = $('btnCatalogAdd');
  const count = $('catalogCount');
  const validityTabs = $('catalogValidityTabs');
  const planOnly = source === 'plan';
  const investOnly = source === 'invest';
  document.body.classList.toggle('catalog-invest-mode', investOnly);
  document.body.classList.toggle('catalog-plan-mode', planOnly);
  if (statusFilter) statusFilter.hidden = !planOnly;
  if (wardFilter) wardFilter.hidden = !(planOnly || investOnly);
  if (yearFromSel) yearFromSel.hidden = !planOnly;
  if (yearToSel) yearToSel.hidden = !planOnly;
  if (queryStat) queryStat.hidden = !planOnly;
  if (charts) charts.hidden = !(planOnly || investOnly);
  const topStrip = $('catalogTopStrip');
  if (topStrip) topStrip.hidden = !(planOnly || investOnly);
  if (summary) summary.hidden = !planOnly;
  if (legend) legend.hidden = !planOnly;
  if (dashBtn) dashBtn.hidden = !planOnly;
  if (flip) flip.hidden = !planOnly;
  if (addBtn) {
    addBtn.hidden = !(planOnly && canWriteSoTay());
    if (planOnly) {
      addBtn.title = isAdmin()
        ? 'Thêm đồ án / điều chỉnh cục bộ'
        : 'Thêm dòng đồ án lên Google Sheet';
    }
  }
  const sheetAddBtn = $('btnCatalogSheetAdd');
  if (sheetAddBtn) sheetAddBtn.hidden = !(planOnly && isAdmin());
  if (validityTabs) validityTabs.hidden = !planOnly;
  // Plan: tóm tắt đã có tổng — ẩn chip «N / N đồ án» trùng trên toolbar.
  if (count) count.hidden = planOnly;
  if (!planOnly || !isAdmin()) closeEditPanel();
  const leftHead = $('catalogBLeftHead')?.querySelector('.catalog-b-head-title');
  const rightHead = $('catalogBRightHead')?.querySelector('.catalog-b-head-title');
  if (source === 'invest') {
    if (title) title.textContent = 'DANH MỤC DỰ ÁN ĐẦU TƯ';
    if (colName) colName.textContent = 'Tên dự án';
    if (colScale) colScale.textContent = 'Chỉ tiêu';
    if (leftHead) leftHead.textContent = 'PHÂN LOẠI DỰ ÁN';
    if (rightHead) rightHead.textContent = 'THỐNG KÊ DỰ ÁN';
    if (topStrip) {
      const yearCard = topStrip.querySelector('[data-b-top="year"] .catalog-chart-title');
      const wardCard = topStrip.querySelector('[data-b-top="ward"] .catalog-chart-title');
      if (yearCard) yearCard.textContent = 'Ưu tiên × trạng thái ranh';
      if (wardCard) wardCard.textContent = 'Số dự án theo 40 phường / xã';
    }
    const levelTitle = document.querySelector('#catalogCharts [data-b-chart="level"] .catalog-chart-title');
    const statusTitle = document.querySelector('#catalogCharts [data-b-chart="status"] .catalog-chart-title');
    const authTitle = document.querySelector('#catalogCharts [data-b-chart="authority"] .catalog-chart-title');
    const docsTitle = document.querySelector('#catalogCharts [data-b-chart="docs"] .catalog-chart-title');
    if (levelTitle) levelTitle.textContent = 'Theo nhóm dự án';
    if (statusTitle) statusTitle.textContent = 'Trạng thái ranh';
    if (authTitle) authTitle.textContent = 'Mức độ ưu tiên';
    if (docsTitle) docsTitle.textContent = 'Phân bố diện tích';
  } else {
    if (title) title.textContent = 'DANH MỤC ĐỒ ÁN QUY HOẠCH';
    if (colName) colName.textContent = 'Tên quy hoạch';
    if (colScale) colScale.textContent = 'Cấp';
    if (leftHead) leftHead.textContent = 'PHÂN LOẠI QUY HOẠCH';
    if (rightHead) rightHead.textContent = 'THỐNG KÊ QUY HOẠCH';
    syncChartPageUi();
  }
  syncPlanColumns(planOnly);
  paintValidityTabs();
  syncCatalogChartsCompact();
  syncBDockHeader();
  syncBDockValidityFlip();
}

function readLocalEdits() {
  try {
    const raw = localStorage.getItem(EDITS_KEY);
    if (!raw) return emptySoTayEdits();
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return emptySoTayEdits();
    return {
      v: 1,
      saved: Number(data.saved) || 0,
      projects: Array.isArray(data.projects) ? data.projects : [],
      dccb: Array.isArray(data.dccb) ? data.dccb : [],
      links: Array.isArray(data.links) ? data.links : [],
      patches: Array.isArray(data.patches) ? data.patches : []
    };
  } catch {
    return emptySoTayEdits();
  }
}

function writeLocalEdits(edits) {
  try { localStorage.setItem(EDITS_KEY, JSON.stringify(edits)); } catch { /* private mode */ }
}

function applyEditsToBase() {
  soTayItems = mergeSoTayEdits(soTayBase || [], soTayEdits);
  // Nạp registry tên theo slug ngay sau khi sổ tay được cập nhật.
  loadPlanNames(soTayItems);
}

async function loadRemoteEdits() {
  try {
    const res = await fetch(gcsUrl(EDITS_GCS), { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== 'object') return null;
    return {
      v: 1,
      saved: Number(data.saved) || 0,
      projects: Array.isArray(data.projects) ? data.projects : [],
      dccb: Array.isArray(data.dccb) ? data.dccb : [],
      links: Array.isArray(data.links) ? data.links : [],
      patches: Array.isArray(data.patches) ? data.patches : []
    };
  } catch {
    return null;
  }
}

async function persistEdits(edits) {
  writeLocalEdits(edits);
  if (!isAdmin()) return { remote: false };
  try {
    await postAdmin('saveSoTayEdits', { edits, base: soTayEdits.saved || 0 });
    return { remote: true };
  } catch (err) {
    // GAS chưa deploy hoặc API chưa có — giữ localStorage.
    return { remote: false, error: err?.message || String(err) };
  }
}

function closeEditPanel() {
  const panel = $('catalogEditPanel');
  if (panel) panel.hidden = true;
  const resolveBox = $('catalogResolveBox');
  if (resolveBox) resolveBox.hidden = true;
}

function syncDisplayNamesFromRows() {
  if (source !== 'plan') return;
  rebuildSoTayDisplayFromPlanRows(rowsCache);
  rebuildValidityFromPlanRows(rowsCache);
  // Khóa ổn định: mã sổ tay / RowId / tên sổ tay → slug đồ án đã ghép.
  registerSoTayPlanRows(rowsCache, schemeRecords());
}

const PLAN_GROUP_FULL_LABEL = { QHC: 'A. Quy hoạch chung', QHPK: 'B. Quy hoạch phân khu', QHCT: 'C. Quy hoạch chi tiết' };

/** Dong rac (chi an tren web, khong sua So tay): ten trong hoac ten = ma, khong co QD, khong co ngay. */
function isJunkPlanRow(r) {
  if (!r || r.orphanDccbGroup) return false;
  const ma = String(r.maDoAn || '').trim();
  const name = String(r.fullName || r.name || '').trim();
  const noName = !name || name === '—' || (!!ma && name === ma);
  const qd = String(r.quyetDinh || '').trim();
  const ngay = String(r.ngay || '').trim();
  return noName && (!qd || qd === '—') && (!ngay || ngay === '—');
}

function paintValidityTabs() {
  const onBtn = $('catalogTabHieuLuc');
  const offBtn = $('catalogTabHetHieuLuc');
  const nOn = $('catalogCountHieuLuc');
  const nOff = $('catalogCountHetHieuLuc');
  const planRows = source === 'plan' ? rowsCache.filter((r) => !isJunkPlanRow(r)) : [];
  let active = 0;
  let expired = 0;
  for (const r of planRows) {
    if (r.hieuLuc === false) expired += 1;
    else active += 1;
  }
  if (nOn) nOn.textContent = String(active);
  if (nOff) nOff.textContent = String(expired);
  if (onBtn) {
    onBtn.classList.toggle('is-on', validityOn);
    onBtn.setAttribute('aria-selected', validityOn ? 'true' : 'false');
  }
  if (offBtn) {
    offBtn.classList.toggle('is-on', !validityOn);
    offBtn.setAttribute('aria-selected', validityOn ? 'false' : 'true');
  }
  syncBDockValidityFlip();
}

function setValidityTab(on) {
  validityOn = !!on;
  paintValidityTabs();
  paintTable();
}

/** Ghi patch hieuLuc (Admin) rồi refresh bảng + map. */
async function setRowHieuLuc(ma, hieuLuc) {
  if (!isAdmin() || editBusy) return;
  const code = String(ma || '').trim();
  if (!code) return;
  const item = (soTayItems || []).find((it) => it.ma === code);
  if (!item) {
    showToast('Không tìm thấy đồ án trong sổ tay', 'error');
    return;
  }
  if (hieuLuc === false) {
    const ok = window.confirm(
      `Đánh dấu hết hiệu lực «${item.ten || code}»?\nĐồ án (kèm ĐCCB) chuyển sang tab Hết hiệu lực và nhóm Lưu trữ trên bản đồ.`
    );
    if (!ok) return;
  }
  editBusy = true;
  try {
    const next = {
      v: 1,
      saved: soTayEdits.saved || 0,
      projects: [...(soTayEdits.projects || [])],
      dccb: [...(soTayEdits.dccb || [])],
      links: [...(soTayEdits.links || [])],
      patches: [...(soTayEdits.patches || [])]
    };
    const email = String(state.authUser?.email || '').trim();
    const patch = {
      ma: code,
      hieuLuc: !!hieuLuc,
      hetHieuLucAt: hieuLuc ? '' : new Date().toISOString(),
      hetHieuLucBy: hieuLuc ? '' : email
    };
    // Giữ các field patch cũ nếu đã có.
    const i = next.patches.findIndex((x) => String(x?.ma || '') === code);
    if (i >= 0) next.patches[i] = { ...next.patches[i], ...patch };
    else next.patches.push(patch);
    const saved = await persistEdits(next);
    soTayEdits = { ...next, saved: Date.now() };
    writeLocalEdits(soTayEdits);
    applyEditsToBase();
    if (!hieuLuc) validityOn = false;
    else validityOn = true;
    await refresh();
    showToast(
      hieuLuc
        ? (saved.remote ? 'Đã khôi phục hiệu lực (máy chủ)' : 'Đã khôi phục hiệu lực trên máy này')
        : (saved.remote ? 'Đã chuyển sang hết hiệu lực (máy chủ)' : 'Đã chuyển sang hết hiệu lực trên máy này'),
      saved.remote ? 'success' : 'info'
    );
  } finally {
    editBusy = false;
  }
}

function boundCatalogOptions() {
  const list = Array.isArray(state.projectCatalog) ? state.projectCatalog : [];
  return list
    .filter((p) => p && p.boundary && p.tenQH && !p.sheetOnly)
    .map((p) => ({ value: p.tenQH, label: p.tenQH }))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
}

/** Droplist mã sổ tay khi ghi ngược đồ án ngoài sổ tay → ghép mapTenQH. */
function soTayPickOptions(excludeTenQH = '') {
  const force = String(excludeTenQH || '').trim();
  const items = Array.isArray(soTayItems) ? soTayItems : [];
  return items
    .filter((it) => it && it.ma && it.ten)
    .map((it) => {
      const linked = String(it.mapTenQH || '').trim();
      const note = linked
        ? (linked === force ? ' · đang gắn ranh này' : ' · đã gắn ranh khác')
        : '';
      return {
        value: it.ma,
        label: `${it.ma} — ${it.ten}${note}`,
        linked
      };
    })
    .sort((a, b) => {
      const aHit = a.linked === force ? 0 : (a.linked ? 2 : 1);
      const bHit = b.linked === force ? 0 : (b.linked ? 2 : 1);
      if (aHit !== bHit) return aHit - bHit;
      return a.label.localeCompare(b.label, 'vi');
    });
}

function syncAdoptKindUi() {
  const kind = $('catalogAdoptKind')?.value || 'link';
  const isNew = kind === 'new';
  const panel = $('catalogEditPanel');
  if (!panel || $('catalogEditMode')?.value !== 'adopt') return;
  panel.querySelectorAll('[data-edit="adopt-link"]').forEach((el) => {
    el.hidden = isNew;
  });
  panel.querySelectorAll('[data-edit="project"]').forEach((el) => {
    el.hidden = !isNew;
  });
  panel.querySelectorAll('[data-edit="project-only"]').forEach((el) => {
    el.hidden = !isNew;
  });
  panel.querySelectorAll('[data-edit="facts"]').forEach((el) => {
    el.hidden = !isNew;
  });
  panel.querySelectorAll('[data-edit="meta"]').forEach((el) => {
    el.hidden = !isNew;
  });
  const maInp = $('catalogEditMa');
  if (maInp) {
    maInp.readOnly = false;
    maInp.required = isNew;
    if (!isNew) maInp.removeAttribute('required');
  }
  const tenInp = $('catalogEditTen');
  if (tenInp) {
    tenInp.required = isNew;
    if (!isNew) tenInp.removeAttribute('required');
  }
  const soTaySel = $('catalogEditSoTayMa');
  if (soTaySel) soTaySel.required = !isNew;
  $('catalogEditHint').textContent = isNew
    ? 'Tạo mã/tên mới trong sổ tay và gắn với ranh đang có trên bản đồ (mapTenQH).'
    : 'Chọn mã sổ tay đã có để gắn ranh đồ án ngoài sổ tay — không đổi file tĩnh, chỉ overlay.';
}

function setEditMode(mode, parentMa = '') {
  const panel = $('catalogEditPanel');
  const form = $('catalogEditForm');
  if (!panel || !form) return;
  form.reset();
  $('catalogEditMode').value = mode;
  $('catalogEditParentMa').value = parentMa || '';
  const tenQHField = $('catalogEditTenQH');
  if (tenQHField) tenQHField.value = mode === 'adopt' ? (parentMa || '') : '';
  const isDccb = mode === 'dccb';
  const isLink = mode === 'link';
  const isResolve = mode === 'resolve';
  const isAdopt = mode === 'adopt';
  const isEdit = mode === 'edit';
  const isProject = mode === 'project';
  $('catalogEditTitle').textContent = isResolve
    ? `Đồng bộ sau gán · ${parentMa}`
    : (isLink
      ? `Gán ranh · ${parentMa}`
      : (isAdopt
        ? `Ghi sổ tay · ${parentMa}`
        : (isEdit
          ? `Sửa đồ án · ${parentMa}`
          : (isDccb ? `Thêm ĐCCB · ${parentMa}` : 'Thêm đồ án quy hoạch'))));
  $('catalogEditHint').textContent = isResolve
    ? 'Chọn lần lượt giá trị giữ lại (sổ tay hoặc bản đồ). OK ghi liên kết và đồng bộ overlay.'
    : (isLink
      ? 'Chọn một ranh đồ án đã có trên bản đồ (droplist dự phòng). Ưu tiên: bấm tên đồ án chưa gán rồi chọn ranh trên bản đồ.'
      : (isAdopt
        ? 'Đồ án đang có trên bản đồ nhưng chưa có trong sổ tay: ghép mã có sẵn hoặc thêm tên mới.'
        : (isEdit
          ? 'Sửa tên, phường/xã, quyết định, diện tích, dân số — lưu overlay và ghi một dòng tab SoTayQH (khóa mã đồ án).'
          : (isDccb
            ? (isAdmin()
              ? 'Ghi ĐCCB text dưới mã đồ án cha. File PDF/DXF/KML/GeoJSON dùng nút Đề xuất bên phải.'
              : 'Gửi ĐCCB text chờ Admin duyệt. File PDF/DXF/KML/GeoJSON dùng nút Đề xuất bên phải.')
            : 'Admin ghi thêm đồ án vào sổ tay (đối soát với bản đồ sau).'))));

  panel.querySelectorAll('[data-edit="project"]').forEach((el) => {
    el.hidden = !(isProject || isEdit);
  });
  panel.querySelectorAll('[data-edit="project-only"]').forEach((el) => {
    el.hidden = !isProject;
  });
  panel.querySelectorAll('[data-edit="facts"]').forEach((el) => {
    // ĐCCB chỉ cần tên + QĐ (+ meta ngày/cơ quan); ẩn DT / dân số / PX.
    const id = el.querySelector('input,select')?.id || '';
    const dccbHide = id === 'catalogEditArea' || id === 'catalogEditDanSo' || id === 'catalogEditDvhc';
    el.hidden = isDccb ? dccbHide : !(isProject || isEdit);
  });
  panel.querySelectorAll('[data-edit="meta"]').forEach((el) => {
    el.hidden = !(isProject || isDccb);
  });
  panel.querySelectorAll('[data-edit="link"]').forEach((el) => {
    el.hidden = !isLink;
  });
  panel.querySelectorAll('[data-edit="resolve"]').forEach((el) => {
    el.hidden = !isResolve;
  });
  panel.querySelectorAll('[data-edit="adopt"]').forEach((el) => {
    el.hidden = !isAdopt;
  });
  panel.querySelectorAll('[data-edit="adopt-link"]').forEach((el) => {
    el.hidden = !isAdopt;
  });

  const maInp = $('catalogEditMa');
  if (maInp) {
    maInp.readOnly = isEdit;
    maInp.required = isProject || isEdit;
    if (!(isProject || isEdit)) maInp.removeAttribute('required');
  }
  const tenInp = $('catalogEditTen');
  if (tenInp) {
    tenInp.required = isProject || isEdit || isDccb;
    if (isLink || isAdopt || isResolve) tenInp.removeAttribute('required');
  }
  const boundSel = $('catalogEditBound');
  if (boundSel) {
    const opts = boundCatalogOptions();
    boundSel.innerHTML = `<option value="">— Chọn ranh đồ án —</option>${
      opts.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')
    }`;
    boundSel.required = isLink;
    if (!isLink) boundSel.removeAttribute('required');
  }
  const soTaySel = $('catalogEditSoTayMa');
  if (soTaySel) {
    const opts = soTayPickOptions(isAdopt ? parentMa : '');
    soTaySel.innerHTML = `<option value="">— Chọn mã sổ tay —</option>${
      opts.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')
    }`;
    soTaySel.required = false;
  }
  if (isAdopt) {
    const kind = $('catalogAdoptKind');
    if (kind) kind.value = 'link';
    if (tenInp) {
      tenInp.placeholder = 'Tên trong sổ tay';
      tenInp.value = parentMa || '';
    }
    syncAdoptKindUi();
  } else if (isDccb) {
    if (tenInp) {
      tenInp.placeholder = 'ĐCCB …';
      tenInp.value = 'ĐCCB ';
    }
  } else if (tenInp) {
    tenInp.placeholder = 'Tên đồ án quy hoạch';
  }
  const saveBtn = $('btnCatalogEditSave');
  if (saveBtn) saveBtn.textContent = (isDccb && !isAdmin())
    ? 'Gửi chờ duyệt'
    : (isResolve ? 'OK · Đồng bộ' : 'Ghi');
  panel.hidden = false;
  if (isResolve) $('btnCatalogEditSave')?.focus();
  else if (isLink) boundSel?.focus();
  else if (isAdopt) ($('catalogEditSoTayMa') || $('catalogAdoptKind'))?.focus();
  else if (isEdit) tenInp?.focus();
  else tenInp?.focus();
}

/** Droplist dự phòng — đường chính là startLinkPick (bấm ranh trên map). */
function openLinkBound(ma) {
  if (!isAdmin()) {
    showToast('Cần đăng nhập Admin để gán ranh', 'info');
    return;
  }
  if (!ma) return;
  if (!boundCatalogOptions().length) {
    showToast('Chưa có ranh đồ án nào trên bản đồ để gán', 'info');
    return;
  }
  setEditMode('link', ma);
}

/** Admin: mở tab cấp đúng tỷ lệ rồi bấm ranh trên bản đồ để gán / gán lại. */
function openLinkPick(ma, level, { relink = false } = {}) {
  if (!isAdmin()) {
    showToast(relink ? 'Cần đăng nhập Admin để gán lại ranh' : 'Cần đăng nhập Admin để gán ranh', 'info');
    return;
  }
  const code = String(ma || '').trim();
  if (!code) return;
  if (!boundCatalogOptions().length) {
    showToast('Chưa có ranh đồ án nào trên bản đồ để gán', 'info');
    return;
  }
  closeEditPanel();
  startLinkPick({ ma: code, level: level || 'QHPK', relink: !!relink });
}

function openResolveLink(ma, tenQH, project) {
  const item = (soTayItems || []).find((it) => it.ma === ma);
  if (!item) {
    showToast('Không tìm thấy đồ án trong sổ tay', 'error');
    return;
  }
  const fields = diffLinkFields(item, tenQH, project);
  setEditMode('resolve', ma);
  const tenQHField = $('catalogEditTenQH');
  if (tenQHField) tenQHField.value = tenQH;
  const prevLink = String(item.mapTenQH || '').trim();
  const lead = $('catalogResolveLead');
  if (lead) {
    const reassign = prevLink && prevLink !== tenQH
      ? ` (thay «${prevLink}»)`
      : '';
    lead.textContent = fields.length
      ? `Đã chọn ranh «${tenQH}»${reassign}. Có ${fields.length} trường lệch — chọn giá trị giữ lại:`
      : `Đã chọn ranh «${tenQH}»${reassign}. Không có trường lệch — bấm OK để ghi liên kết.`;
  }
  const box = $('catalogResolveFields');
  if (box) box.innerHTML = resolveFieldsHtml(fields);
  const resolveBox = $('catalogResolveBox');
  if (resolveBox) resolveBox.hidden = false;
}

async function commitLinkAndSync(ma, tenQH, project, choices) {
  const item = (soTayItems || []).find((it) => it.ma === ma);
  if (!item) {
    showToast('Không tìm thấy đồ án trong sổ tay', 'error');
    return;
  }
  const patch = buildLinkPatch(ma, item, tenQH, project, choices);
  const next = {
    v: 1,
    saved: soTayEdits.saved || 0,
    projects: [...(soTayEdits.projects || [])],
    dccb: [...(soTayEdits.dccb || [])],
    links: [...(soTayEdits.links || [])],
    patches: [...(soTayEdits.patches || [])]
  };
  const li = next.links.findIndex((x) => String(x?.ma || '') === ma);
  if (li >= 0) next.links[li] = { ma, tenQH };
  else next.links.push({ ma, tenQH });
  const pi = next.patches.findIndex((x) => String(x?.ma || '') === ma);
  if (pi >= 0) next.patches[pi] = { ...next.patches[pi], ...patch };
  else next.patches.push(patch);

  const saved = await persistEdits(next);
  soTayEdits = { ...next, saved: Date.now() };
  writeLocalEdits(soTayEdits);
  applyEditsToBase();
  closeEditPanel();
  setSoTayDisplayName(tenQH, patch.ten);
  await refresh();
  showToast(
    saved.remote ? 'Đã gán ranh và đồng bộ lên máy chủ' : 'Đã gán ranh trên máy này (chưa đồng bộ bucket)',
    saved.remote ? 'success' : 'info'
  );
  offerCatalogSchemeEntry(tenQH, 'add');
}

/** Đồ án ngoài sổ tay (chi_ban_do): ghép mã sổ tay có sẵn hoặc thêm tên mới + mapTenQH. */
function openAdoptSoTay(tenQH) {
  if (!isAdmin()) {
    showToast('Cần đăng nhập Admin để ghi sổ tay', 'info');
    return;
  }
  const name = String(tenQH || '').trim();
  if (!name) return;
  if (!(soTayItems || []).length) {
    showToast('Chưa tải sổ tay — thử mở lại bảng danh mục', 'info');
    return;
  }
  setEditMode('adopt', name);
}

function openAddProject() {
  if (!canWriteSoTay()) {
    showToast('Cần đăng nhập Admin hoặc cán bộ đang bật trên tab CanBo.', 'info');
    return;
  }
  if (!isAdmin()) {
    beginSheetAdd();
    return;
  }
  setEditMode('project');
}

function openAddDccb(ma) {
  if (!ma) return;
  // User/cán bộ: gửi text ĐCCB chờ duyệt; Admin ghi thẳng. File bản vẽ → nút Đề xuất bên phải.
  if (!isAdmin() && !state.authToken) {
    showToast('Đăng nhập Google rồi bấm lại + để gửi ĐCCB text chờ duyệt. File PDF/DXF/… dùng nút Đề xuất bên phải.', 'info');
    return;
  }
  setEditMode('dccb', ma);
}

async function ensureAdjustStubForDccb({ tenQH, title, adjustId, soTayMa, dccbId }) {
  const name = String(tenQH || '').trim();
  if (!name || !adjustId) return null;
  try {
    const data = await postEntry('ensureAdjustStub', {
      tenQH: name,
      title: title || 'Điều chỉnh cục bộ',
      id: adjustId,
      soTayMa,
      dccbId
    });
    return data.item || null;
  } catch (err) {
    // Đồ án chưa có trên catalog bản đồ — ĐCCB text vẫn giữ adjustId.
    return null;
  }
}

async function openDccbAttach(parentRow, child) {
  const ma = String(parentRow?.maDoAn || parentRow?.id || '').trim();
  const parent = (soTayItems || []).find((it) => it.ma === ma) || parentRow;
  const tenQH = String(parentRow?.zoomKey || parentRow?.fullName || tenQHOfSoTayItem(parent) || '').trim();
  const title = String(child?.ten || 'Điều chỉnh cục bộ').trim();
  let adjustId = String(child?.adjustId || '').trim().toLowerCase();
  if (!/^[a-f0-9]{16}$/.test(adjustId)) adjustId = newAdjustId();
  if (!tenQH) {
    showToast('Đồ án chưa có tên trên bản đồ — gắn ranh trước hoặc mở Đề xuất › Điều chỉnh thủ công.', 'info');
    return;
  }
  await ensureAdjustStubForDccb({
    tenQH,
    title,
    adjustId,
    soTayMa: ma,
    dccbId: child?.id
  });
  // Ghi adjustId vào overlay nếu dòng ĐCCB chưa có (Admin).
  if (isAdmin() && ma && child?.id && !child.adjustId) {
    try {
      const next = {
        v: 1,
        saved: soTayEdits.saved || 0,
        projects: [...(soTayEdits.projects || [])],
        dccb: [...(soTayEdits.dccb || [])],
        links: [...(soTayEdits.links || [])],
        patches: [...(soTayEdits.patches || [])]
      };
      const i = next.dccb.findIndex((x) => String(x?.child?.id || '') === String(child.id));
      const row = { ma, child: { ...child, adjustId, ten: title } };
      if (i >= 0) next.dccb[i] = row;
      else next.dccb.push(row);
      await persistEdits(next);
      soTayEdits = { ...next, saved: Date.now() };
      writeLocalEdits(soTayEdits);
      applyEditsToBase();
      await refresh();
    } catch (err) { /* vẫn mở form gắn file */ }
  }
  document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabAdd', open: true } }));
  const { openEntryFlow } = await import('./entryFlows.js');
  const { focusAdjustSupplement } = await import('./adjustImport.js');
  openEntryFlow('flowQuyHoach', { qmode: 'adjust' });
  focusAdjustSupplement(tenQH, adjustId);
  showToast(`Đã mở Đề xuất › Điều chỉnh — gắn PDF/DXF cho «${title}».`, 'info');
}

async function submitPendingDccb() {
  const ma = String($('catalogEditParentMa')?.value || '').trim();
  const ten = String($('catalogEditTen')?.value || '').trim();
  const qd = String($('catalogEditQd')?.value || '').trim();
  const ngay = String($('catalogEditNgay')?.value || '').trim();
  const coQuan = String($('catalogEditCoQuan')?.value || '').trim();
  if (!ma || !ten) {
    showToast('Nhập tên ĐCCB', 'info');
    return;
  }
  if (ngay && !planYearOf(ngay)) {
    showToast('Ngày ban hành cần dạng dd/mm/yyyy', 'info');
    return;
  }
  const parent = (soTayItems || []).find((it) => it.ma === ma);
  if (!parent) {
    showToast('Không tìm thấy đồ án cha', 'error');
    return;
  }
  const adjustId = newAdjustId();
  const dccbId = nextDccbId(ma, parent.children);
  editBusy = true;
  try {
    await postEntry('submitChoDuyet', {
      kind: 'so-tay-dccb',
      unitKey: 'tp:TP',
      tenQH: tenQHOfSoTayItem(parent) || parent.ten || ma,
      summary: `ĐCCB · ${ten}`.slice(0, 180),
      fields: {
        ma,
        ten,
        quyetDinh: qd,
        ngay,
        coQuan,
        id: dccbId,
        adjustId
      }
    });
    closeEditPanel();
    showToast('Đã gửi ĐCCB chờ Admin duyệt. Sau khi duyệt, dùng «Gắn hồ sơ» trên dòng ĐCCB để thêm PDF/DXF.', 'success');
  } catch (err) {
    showToast(err?.message || 'Không gửi được ĐCCB', 'error');
  } finally {
    editBusy = false;
  }
}

function openEditProject(ma) {
  if (!isAdmin()) {
    showToast('Cần đăng nhập Admin để sửa đồ án', 'info');
    return;
  }
  const code = String(ma || '').trim();
  if (!code) return;
  const item = (soTayItems || []).find((it) => it.ma === code);
  if (!item) {
    showToast('Không tìm thấy đồ án trong sổ tay', 'info');
    return;
  }
  setEditMode('edit', code);
  const maInp = $('catalogEditMa');
  if (maInp) maInp.value = code;
  const tenInp = $('catalogEditTen');
  if (tenInp) tenInp.value = item.ten || '';
  const qd = $('catalogEditQd');
  if (qd) qd.value = item.quyetDinh || '';
  const area = $('catalogEditArea');
  if (area) area.value = item.dienTichText || (item.dienTichHa != null ? String(item.dienTichHa) : '');
  const danSo = $('catalogEditDanSo');
  if (danSo) danSo.value = item.danSo || '';
  const dvhc = $('catalogEditDvhc');
  if (dvhc) dvhc.value = item.dvhc || item.diaDiem || '';
}

function parseAreaHa(raw) {
  const text = String(raw || '').trim();
  if (!text) return { ha: null, text: '' };
  if (/[a-zA-ZÀ-ỹ]/.test(text)) return { ha: null, text };
  const s = text.replace(/\s/g, '').replace(/[^\d,.\-]/g, '');
  if (!s) return { ha: null, text };
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  return {
    ha: Number.isFinite(n) && n >= 0 && n < 1e6 ? n : null,
    text
  };
}

async function submitEdit(e) {
  e.preventDefault();
  if (editBusy) return;
  const mode = $('catalogEditMode')?.value || 'project';
  // Chỉ ĐCCB text cho phép user gửi chờ duyệt; thêm/sửa đồ án và gán ranh vẫn chỉ Admin.
  if (mode === 'dccb' && !isAdmin()) {
    await submitPendingDccb();
    return;
  }
  if (!isAdmin()) return;
  const ten = String($('catalogEditTen')?.value || '').trim();
  const qd = String($('catalogEditQd')?.value || '').trim();
  const ngay = String($('catalogEditNgay')?.value || '').trim();
  const coQuan = String($('catalogEditCoQuan')?.value || '').trim();
  if (mode !== 'link' && mode !== 'adopt' && mode !== 'resolve') {
    if (!ten) {
      showToast('Nhập tên quy hoạch / ĐCCB', 'info');
      return;
    }
    if (mode !== 'edit' && ngay && !planYearOf(ngay)) {
      showToast('Ngày ban hành cần dạng dd/mm/yyyy', 'info');
      return;
    }
  }
  editBusy = true;
  try {
    if (mode === 'resolve') {
      const ma = String($('catalogEditParentMa')?.value || '').trim();
      const tenQH = String($('catalogEditTenQH')?.value || '').trim();
      if (!ma || !tenQH) {
        showToast('Thiếu mã hoặc ranh đồ án', 'info');
        return;
      }
      const choices = readResolveChoices($('catalogResolveFields'));
      const project = (state.projectCatalog || []).find((p) => p && p.tenQH === tenQH) || null;
      await commitLinkAndSync(ma, tenQH, project, choices);
      return;
    }
    const next = {
      v: 1,
      saved: soTayEdits.saved || 0,
      projects: [...(soTayEdits.projects || [])],
      dccb: [...(soTayEdits.dccb || [])],
      links: [...(soTayEdits.links || [])],
      patches: [...(soTayEdits.patches || [])]
    };
    if (mode === 'link') {
      const ma = String($('catalogEditParentMa')?.value || '').trim();
      const tenQH = String($('catalogEditBound')?.value || '').trim();
      if (!ma || !tenQH) {
        showToast('Chọn ranh đồ án trên bản đồ', 'info');
        return;
      }
      const i = next.links.findIndex((x) => String(x?.ma || '') === ma);
      if (i >= 0) next.links[i] = { ma, tenQH };
      else next.links.push({ ma, tenQH });
    } else if (mode === 'adopt') {
      const tenQH = String($('catalogEditTenQH')?.value || $('catalogEditParentMa')?.value || '').trim();
      if (!tenQH) {
        showToast('Thiếu tên đồ án trên bản đồ', 'info');
        return;
      }
      const adoptKind = $('catalogAdoptKind')?.value || 'link';
      let ma = '';
      if (adoptKind === 'new') {
        ma = String($('catalogEditMa')?.value || '').trim().toUpperCase();
        const name = String($('catalogEditTen')?.value || '').trim() || tenQH;
        const cap = String($('catalogEditCap')?.value || 'QHPK').trim();
        if (!ma) {
          showToast('Nhập mã đồ án mới', 'info');
          return;
        }
        if ((soTayItems || []).some((it) => it.ma === ma) || next.projects.some((p) => p.ma === ma)) {
          showToast(`Mã ${ma} đã có trong sổ tay`, 'info');
          return;
        }
        if (ngay && !planYearOf(ngay)) {
          showToast('Ngày ban hành cần dạng dd/mm/yyyy', 'info');
          return;
        }
        const area = parseAreaHa($('catalogEditArea')?.value);
        next.projects.push({
          ma,
          ten: name,
          cap,
          dvhc: String($('catalogEditDvhc')?.value || '').trim(),
          diaDiem: String($('catalogEditDvhc')?.value || '').trim(),
          dienTichHa: area.ha,
          dienTichText: area.text,
          danSo: String($('catalogEditDanSo')?.value || '').trim(),
          quyetDinh: qd,
          ngay,
          coQuan,
          children: [],
          soDccb: 0,
          soDinhChinh: 0,
          sheetNguon: 'admin',
          ghiChu: 'Thêm bởi admin (từ bản đồ)'
        });
      } else {
        ma = String($('catalogEditSoTayMa')?.value || '').trim();
        if (!ma) {
          showToast('Chọn mã sổ tay để ghép', 'info');
          return;
        }
        if (!(soTayItems || []).some((it) => it.ma === ma) && !next.projects.some((p) => p.ma === ma)) {
          showToast('Không tìm thấy mã sổ tay', 'error');
          return;
        }
      }
      const i = next.links.findIndex((x) => String(x?.ma || '') === ma);
      if (i >= 0) next.links[i] = { ma, tenQH };
      else next.links.push({ ma, tenQH });
    } else if (mode === 'edit') {
      const ma = String($('catalogEditParentMa')?.value || $('catalogEditMa')?.value || '').trim();
      if (!ma) {
        showToast('Thiếu mã đồ án', 'info');
        return;
      }
      const area = parseAreaHa($('catalogEditArea')?.value);
      const patch = {
        ma,
        ten,
        quyetDinh: qd,
        dvhc: String($('catalogEditDvhc')?.value || '').trim(),
        dienTichHa: area.ha,
        dienTichText: area.text,
        danSo: String($('catalogEditDanSo')?.value || '').trim()
      };
      const i = next.patches.findIndex((x) => String(x?.ma || '') === ma);
      if (i >= 0) next.patches[i] = patch;
      else next.patches.push(patch);
    } else if (mode === 'dccb') {
      const ma = String($('catalogEditParentMa')?.value || '').trim();
      const parent = (soTayItems || []).find((it) => it.ma === ma);
      if (!parent) {
        showToast('Không tìm thấy đồ án cha', 'error');
        return;
      }
      const adjustId = newAdjustId();
      const dccbId = nextDccbId(ma, parent.children);
      next.dccb.push({
        ma,
        child: {
          id: dccbId,
          loaiDong: 'dccb',
          ten,
          quyetDinh: qd,
          ngay,
          coQuan,
          dienTichText: '',
          danSo: '',
          ghiChu: 'Thêm bởi admin',
          adjustId
        }
      });
      // Stub hồ sơ điều chỉnh để nút «Gắn hồ sơ» mở đúng id.
      const tenQH = tenQHOfSoTayItem(parent);
      if (tenQH) {
        try {
          await ensureAdjustStubForDccb({ tenQH, title: ten, adjustId, soTayMa: ma, dccbId });
        } catch (stubErr) { /* ĐCCB text vẫn lưu */ }
      }
    } else {
      const ma = String($('catalogEditMa')?.value || '').trim().toUpperCase();
      const cap = String($('catalogEditCap')?.value || 'QHPK').trim();
      if (!ma) {
        showToast('Nhập mã đồ án', 'info');
        return;
      }
      if ((soTayItems || []).some((it) => it.ma === ma) || next.projects.some((p) => p.ma === ma)) {
        showToast(`Mã ${ma} đã có trong sổ tay`, 'info');
        return;
      }
      const area = parseAreaHa($('catalogEditArea')?.value);
      next.projects.push({
        ma,
        ten,
        cap,
        dvhc: String($('catalogEditDvhc')?.value || '').trim(),
        diaDiem: String($('catalogEditDvhc')?.value || '').trim(),
        dienTichHa: area.ha,
        dienTichText: area.text,
        danSo: String($('catalogEditDanSo')?.value || '').trim(),
        quyetDinh: qd,
        ngay,
        coQuan,
        children: [],
        soDccb: 0,
        soDinhChinh: 0,
        sheetNguon: 'admin',
        ghiChu: 'Thêm bởi admin'
      });
    }
    let offerTenQH = '';
    let offerMode = '';
    if (mode === 'link') {
      offerTenQH = String($('catalogEditBound')?.value || '').trim();
      offerMode = 'add';
    } else if (mode === 'adopt') {
      offerTenQH = String($('catalogEditTenQH')?.value || $('catalogEditParentMa')?.value || '').trim();
      offerMode = ($('catalogAdoptKind')?.value === 'new') ? 'new' : 'add';
    }
    // ĐCCB: không mở Điều chỉnh file — PDF/DXF/KML/GeoJSON qua nút Đề xuất bên phải.
    const saved = await persistEdits(next);
    soTayEdits = { ...next, saved: Date.now() };
    writeLocalEdits(soTayEdits);
    applyEditsToBase();
    let sheetNote = '';
    if (mode === 'edit' || mode === 'project') {
      const sheetMa = mode === 'edit'
        ? String($('catalogEditParentMa')?.value || $('catalogEditMa')?.value || '').trim()
        : String($('catalogEditMa')?.value || '').trim().toUpperCase();
      const sheetItem = (soTayItems || []).find((it) => it.ma === sheetMa);
      if (sheetItem && soTaySheetMaOk(sheetItem.ma)) {
        try {
          const row = sheetRowFromSoTayItem(sheetItem);
          if (mode === 'edit') {
            const prevItems = mergeSoTayEdits(soTayBase || [], {
              ...soTayEdits,
              patches: (soTayEdits.patches || []).filter((p) => String(p?.ma || '') !== sheetMa)
            });
            const prev = prevItems.find((it) => it.ma === sheetMa);
            const nextPhuong = sheetItem.dvhc || '';
            const prevPhuong = prev ? (prev.dvhc || '') : '';
            if (nextPhuong === prevPhuong) delete row.phuong;
            else row.phuong = nextPhuong;
            row.dayDu = false;
          }
          const saved = await postSoTaySheet(row);
          rememberSheetRow({ ...row, updatedAt: saved?.updatedAt || '', dayDu: row.dayDu === true });
          sheetNote = ' Đã ghi Sheet SoTayQH.';
        } catch (err) {
          sheetNote = ` Chưa ghi Sheet: ${err.message || err}`;
        }
      }
    }
    if (mode === 'edit' || mode === 'link' || mode === 'adopt') {
      const linkedTenQH = mode === 'link'
        ? String($('catalogEditBound')?.value || '').trim()
        : (mode === 'adopt'
          ? String($('catalogEditTenQH')?.value || $('catalogEditParentMa')?.value || '').trim()
          : '');
      const editMa = mode === 'edit'
        ? String($('catalogEditParentMa')?.value || $('catalogEditMa')?.value || '').trim()
        : '';
      if (mode === 'edit' && editMa && ten) {
        const linked = (soTayItems || []).find((it) => it.ma === editMa);
        const mapKey = String(linked?.mapTenQH || '').trim();
        if (mapKey) setSoTayDisplayName(mapKey, ten);
      } else if (linkedTenQH && ten) {
        setSoTayDisplayName(linkedTenQH, ten);
      }
    }
    closeEditPanel();
    await refresh();
    const okRemote = saved.remote ? 'lên máy chủ' : 'trên máy này (chưa đồng bộ bucket)';
    const label = mode === 'link'
      ? 'Đã gán ranh'
      : (mode === 'adopt'
        ? 'Đã ghi sổ tay'
        : (mode === 'edit' ? 'Đã sửa đồ án' : (mode === 'dccb' ? 'Đã ghi ĐCCB' : 'Đã ghi đồ án')));
    const fileHint = mode === 'dccb' ? ' Dùng «Gắn hồ sơ» trên dòng ĐCCB để thêm PDF/DXF.' : '';
    showToast(`${label} ${okRemote}.${sheetNote}${fileHint}`, saved.remote ? 'success' : 'info');
    if (offerTenQH && offerMode) offerCatalogSchemeEntry(offerTenQH, offerMode);
  } finally {
    editBusy = false;
  }
}

/** Toast + nút tùy chọn mở Bổ sung / Điều chỉnh — không auto-ingest DXF. */
function offerCatalogSchemeEntry(tenQH, qmode) {
  const name = String(tenQH || '').trim();
  if (!name) return;
  const el = document.getElementById('appToast');
  if (!el) return;
  const row = document.createElement('div');
  row.className = 'app-toast-actions';
  const isAdj = qmode === 'adjust';
  row.innerHTML = `<span class="app-toast-hint">Chỉ meta sổ tay — chưa có bản vẽ.</span>
    <button type="button" class="bp-btn" data-catalog-open-scheme>${escapeHtml(isAdj ? 'Mở Điều chỉnh' : 'Mở Bổ sung')}</button>`;
  el.appendChild(row);
  clearTimeout(el._catalogOfferTimer);
  el._catalogOfferTimer = setTimeout(() => row.remove(), 8000);
  row.querySelector('[data-catalog-open-scheme]')?.addEventListener('click', async () => {
    document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabAdd', open: true } }));
    if (isAdj) {
      const { openEntryFlow } = await import('./entryFlows.js');
      const { focusAdjustSupplement } = await import('./adjustImport.js');
      openEntryFlow('flowQuyHoach', { qmode: 'adjust' });
      focusAdjustSupplement(name);
    } else {
      const { focusHoSoSupplement } = await import('./entryFlows.js');
      focusHoSoSupplement(name, { qmode: qmode === 'new' ? 'new' : 'add' });
    }
    showToast(isAdj
      ? `Đã mở Đề xuất › Điều chỉnh cho «${name}».`
      : `Đã mở Đề xuất › ${qmode === 'new' ? 'Đồ án mới' : 'Bổ sung'} cho «${name}».`, 'info');
  });
}

function sortHeaderHtml(label, key, opts = {}) {
  const idAttr = opts.id ? ` id="${escapeHtml(opts.id)}"` : '';
  if (!key) return `<th${idAttr}>${escapeHtml(label)}</th>`;
  const idx = sortKeys.findIndex((s) => s.key === key);
  const on = idx >= 0;
  const pri = on ? String(idx + 1) : '';
  const title = on
    ? `Bỏ sắp xếp «${label}» (ưu tiên ${pri})`
    : `Sắp xếp theo «${label}»`;
  return `<th${idAttr} class="catalog-sort-th">
    <span class="catalog-sort-label">${escapeHtml(label)}</span>
    <button type="button" class="catalog-sort-btn${on ? ' is-on' : ''}" data-catalog-sort="${escapeHtml(key)}" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}" aria-pressed="${on ? 'true' : 'false'}">
      ${pri ? `<span class="catalog-sort-pri" aria-hidden="true">${escapeHtml(pri)}</span>` : ''}
      <span class="catalog-sort-arrow" aria-hidden="true"></span>
    </button>
  </th>`;
}

function togglePlanSort(key) {
  if (!PLAN_SORT_COLUMNS.some((c) => c.key === key)) return;
  const i = sortKeys.findIndex((s) => s.key === key);
  if (i >= 0) sortKeys.splice(i, 1);
  else sortKeys.push({ key });
  syncPlanColumns(true);
  paintTable();
}

function syncPlanColumns(planOnly) {
  const table = $('catalogTable');
  if (!table) return;
  table.classList.toggle('catalog-plan-mode', !!planOnly);
  const head = table.querySelector('thead tr');
  if (!head) return;
  if (planOnly) {
    // colgroup % khớp CSS — 11 cột (thêm Cấp độ sau Tên); PX ngay trước Quyết định.
    let colgroup = table.querySelector('colgroup');
    if (!colgroup) {
      colgroup = document.createElement('colgroup');
      table.insertBefore(colgroup, table.firstChild);
    }
    colgroup.innerHTML = "<col style=\"width:42px\"><col style=\"width:59px\"><col style=\"width:auto\"><col style=\"width:75px\"><col style=\"width:92px\"><col style=\"width:134px\"><col style=\"width:64px\"><col style=\"width:148px\"><col style=\"width:72px\"><col style=\"width:60px\"><col style=\"width:82px\"><col style=\"width:68px\"><col style=\"width:32px\">";
    head.innerHTML = `<th>STT</th>
      ${sortHeaderHtml('Mã', 'ma')}
      ${sortHeaderHtml('Tên quy hoạch', 'name', { id: 'catalogColName' })}
      ${sortHeaderHtml('Cấp độ', 'level')}
      ${sortHeaderHtml('Phường / xã', 'ward')}
      ${sortHeaderHtml('Quyết định', 'quyetDinh')}
      ${sortHeaderHtml('Ngày', 'ngay')}
      ${sortHeaderHtml('Cấp phê duyệt', 'coQuan')}
      ${sortHeaderHtml('Diện tích (ha)', 'area')}
      ${sortHeaderHtml('Dân số', 'danSo')}
      ${sortHeaderHtml('Văn bản', 'vanBan')}
      ${sortHeaderHtml('Dữ liệu', 'duLieu')}
      <th class="catalog-add-th" title="+ ĐCCB hoặc Bổ sung hồ sơ QH">Thêm</th>`;
  } else {
    const colgroup = table.querySelector('colgroup');
    if (colgroup) colgroup.remove();
    head.innerHTML = `<th>STT</th>
      <th id="catalogColName">Tên dự án</th>
      <th>Phường / xã</th>
      <th>Diện tích</th>
      <th id="catalogColScale">Chỉ tiêu</th>
      <th>Ranh giới</th>
      <th>Ghi chú</th>`;
  }
}

function paintFilterOptions() {
  const sel = $('catalogFilter');
  if (sel) {
    const opts = catalogFilterOptions(source);
    const cur = filterLevel;
    sel.innerHTML = opts.map(o =>
      `<option value="${escapeHtml(o.value)}"${o.value === cur ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
    ).join('');
    if (![...sel.options].some(o => o.value === cur)) {
      filterLevel = '';
      sel.value = '';
    }
  }
  const st = $('catalogStatusFilter');
  if (st && source === 'plan') {
    const opts = catalogStatusOptions();
    const cur = filterStatus;
    st.innerHTML = opts.map(o =>
      `<option value="${escapeHtml(o.value)}"${o.value === cur ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
    ).join('');
    if (![...st.options].some(o => o.value === cur)) {
      filterStatus = '';
      st.value = '';
    }
  }
  const wd = $('catalogWardFilter');
  if (wd && source === 'plan') {
    const opts = catalogWardFilterOptions().concat([{ value: NO_WARD_FILTER, label: 'Chưa gán phường' }]);
    const cur = filterWard;
    wd.innerHTML = opts.map(o =>
      `<option value="${escapeHtml(o.value)}"${o.value === cur ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
    ).join('');
    if (![...wd.options].some(o => o.value === cur)) {
      filterWard = '';
      wd.value = '';
    }
  }
  if (source === 'plan') {
    const years = catalogYearOptions(rowsCache);
    fillYearSelect($('catalogYearFrom'), years, filterYearFrom, 'Từ năm');
    fillYearSelect($('catalogYearTo'), years, filterYearTo, 'Đến năm');
  }
}

function fillYearSelect(sel, years, cur, placeholder) {
  if (!sel) return;
  const opts = [{ value: '', label: placeholder }].concat(years.map((y) => ({ value: String(y), label: String(y) })));
  sel.innerHTML = opts.map(o =>
    `<option value="${escapeHtml(o.value)}"${o.value === cur ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
  ).join('');
  if (![...sel.options].some(o => o.value === cur)) sel.value = '';
}

/** Từ năm > Đến năm thì kéo đầu còn lại theo, tránh khoảng rỗng. */
function setYearFilter(which, value) {
  if (which === 'from') filterYearFrom = value;
  else filterYearTo = value;
  const { from, to } = yearRangeOf(filterYearFrom, filterYearTo);
  if (from && to && from > to) {
    if (which === 'from') filterYearTo = value;
    else filterYearFrom = value;
  }
  paintFilterOptions();
  paintTable();
}

function yearFilterLabel() {
  const { from, to } = yearRangeOf(filterYearFrom, filterYearTo);
  if (from && to) return from === to ? `năm ${from}` : `${from}–${to}`;
  if (from) return `từ ${from}`;
  if (to) return `đến ${to}`;
  return 'mọi năm';
}

/** Dải thống kê dưới thanh lọc (bảng B): phản ánh đúng phạm vi đang lọc. */
function paintQueryStat() {
  const el = $('catalogQueryStat');
  if (!el) return;
  if (source !== 'plan') {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const s = catalogQueryStats(visibleRows);
  const scope = [yearFilterLabel(), filterWard ? (filterWard === NO_WARD_FILTER ? 'chưa gán phường' : filterWard.replace(/^Phường\s+/, 'P. ')) : '']
    .filter(Boolean).join(' · ');
  const peak = s.peakCount
    ? `năm nhiều đồ án nhất: <b>${s.peakYears.join(', ')}</b> (${s.peakCount} đồ án)`
    : 'chưa có năm phê duyệt';
  el.innerHTML = `<span class="catalog-qs-scope">${escapeHtml(scope)}</span>: `
    + `<b>${s.approvals}</b> đồ án · <b>${s.dccb}</b> ĐCCB · ${peak} · `
    + `<span class="${s.unassigned ? 'catalog-sum-warn' : 'catalog-sum-muted'}"><b>${s.unassigned}</b> chưa gán phường</span>`;
  el.title = 'Đếm theo bộ lọc hiện tại. ĐCCB tính theo ngày điều chỉnh; đồ án ngoài kỳ chỉ hiện khi có ĐCCB trong kỳ.';
}

async function loadSoTay() {
  if (soTayItems) return soTayItems;
  if (soTayPromise) return soTayPromise;
  soTayPromise = (async () => {
    try {
      const res = await fetch(SO_TAY_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      soTayBase = Array.isArray(data.items) ? data.items : [];
    } catch (err) {
      console.warn('Không tải được sổ tay QH:', err);
      showToast('Chưa tải được sổ tay đồ án từ sheet — đang hiện danh mục bản đồ', 'info');
      soTayBase = [];
    }
    const remote = await loadRemoteEdits();
    const local = readLocalEdits();
    soTayEdits = (remote && remote.saved >= (local.saved || 0)) ? remote : local;
    if ((soTayEdits.projects?.length || soTayEdits.dccb?.length) && soTayEdits !== remote) {
      writeLocalEdits(soTayEdits);
    }
    applyEditsToBase();
    return soTayItems;
  })().finally(() => { soTayPromise = null; });
  return soTayPromise;
}

/** Cùng nguồn sổ tay với bảng danh mục trục B — droplist Bổ sung / điều chỉnh tái dùng. */
export async function ensureSoTayItems() {
  return loadSoTay();
}

function areaHaOfProject(p) {
  const m2 = projectAreaOf(p.tenQH);
  if (!Number.isFinite(m2) || m2 === Infinity || m2 <= 0) return null;
  return m2 / 10000;
}

/** Catalog live + mapid/QĐ từ schemes.json để pair sổ tay (API thường thiếu mapid). */
function catalogForPairing() {
  return enrichCatalogWithSchemes(state.projectCatalog || [], schemeRecords());
}

async function ensureData() {
  if (source === 'plan') {
    if (!state.projectCatalog?.length) {
      try { await loadCatalog(); } catch (err) {
        showToast(`Chưa tải được danh mục đồ án: ${err.message}`, 'error');
      }
    }
    await loadSoTay();
    await pullSoTaySheet(false);
    rebuildPlanFromSources();
    return;
  }
  await ensureInvestCatalogLoaded();
  rowsCache = investRowsFromItems(listInvestCatalogItems());
}

function displayName(r) {
  const name = String(r.name || '').trim();
  if (name) return name;
  const full = String(r.fullName || '').trim();
  if (full) return full;
  const ma = String(r.maDoAn || '').trim();
  return ma || '—';
}

/** Cấp phê duyệt hiển thị: một hàm chuẩn hóa chung (normalizeAuthority) — TTCP / Thủ tướng Chính phủ → «Thủ tướng CP». Rỗng vẫn «—». */
function agencyCell(v) {
  const raw = String(v || '').trim();
  return raw ? escapeHtml(normalizeAuthority(raw)) : '—';
}

function cellOrDash(v) {
  const s = String(v || '').trim();
  return s ? escapeHtml(s) : '—';
}

/** Cot Dien tich: cung don vi ha (nguon So tay la ha), luon 2 so le, dinh dang VN: 2.976,20. */
function formatAreaHaVn(text) {
  const raw = String(text || '').trim().replace(/\s/g, '');
  if (!raw || !/^[\d.,]+$/.test(raw)) return String(text || '').trim();
  const norm = raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : (/^\d{1,3}(\.\d{3})+$/.test(raw) ? raw.replace(/\./g, '') : raw);
  const n = Number(norm);
  if (!Number.isFinite(n)) return String(text || '').trim();
  return n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function areaCellHtml(text, hasBoundary) {
  const s = formatAreaHaVn(text);
  if (!s) return '<td class="catalog-area">—</td>';
  if (/[a-zA-Z]/.test(s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) {
    return '<td class="catalog-area" title="' + escapeHtml(s) + '">—</td>';
  }
  const cls = 'catalog-area ' + (hasBoundary ? 'catalog-has-bound' : 'catalog-no-bound');
  const tip = s + ' — ' + (hasBoundary ? 'Đã có ranh trên bản đồ' : 'Chưa có ranh trên bản đồ');
  return '<td class="' + cls + '" title="' + escapeHtml(tip) + '">' + escapeHtml(s) + '</td>';
}

/** Bảng màu trạng thái đối soát — cùng màu với donut «Trạng thái đối soát». */
function statusDotHtml(row) {
  const st = row && STATUS[row.status];
  if (!st) return '';
  return '<span class="catalog-status-dot" data-status="' + escapeHtml(st.id) + '" style="background:' + st.color + '" title="' + escapeHtml(st.label) + '"></span>';
}

/** Chip hiệu lực cạnh tên: ghi chú «Hết hiệu lực …» tách khỏi cột Diện tích. */
function validityChipHtml(row, parentExpired) {
  if (parentExpired) {
    return '<span class="catalog-hl-chip is-expired" title="Hết hiệu lực theo đồ án gốc">Hết hiệu lực</span>';
  }
  if (!row) return '';
  const note = String(row.areaNote || '').trim();
  if (row.hieuLuc === false) {
    return '<span class="catalog-hl-chip is-expired" title="' + escapeHtml(note || 'Hết hiệu lực') + '">Hết hiệu lực</span>';
  }
  if (note) {
    return '<span class="catalog-hl-chip is-partial" title="' + escapeHtml(note) + '">' + (areaNoteExpired(note) ? 'Hết hiệu lực' : 'Hết HL 1 phần') + '</span>';
  }
  return '';
}

function nameCellHtml(name, extraClass = '', row = null, parentRow = null) {
  const s = String(name || '').trim() || '—';
  const cls = extraClass ? `st-name ${extraClass}` : 'st-name';
  // Hàng ĐCCB / không có row: chỉ text.
  if (!row || extraClass.includes('catalog-dccb-name')) {
    const chip = parentRow && parentRow.hieuLuc === false ? validityChipHtml(null, true) : '';
    return '<td class="' + cls + '" title="' + escapeHtml(s) + '"><span class="catalog-name-text">' + escapeHtml(s) + '</span>' + chip + '</td>';
  }
  const ma = String(row.maDoAn || '').trim();
  const zoom = String(row.zoomKey || '').trim();
  const level = String(row.level || '').trim();
  const linked = !!(row.hasBoundary && zoom);
  if (linked) {
    const tip = isAdmin() && ma
      ? `${s} — phóng tới đồ án và hiện lô. Shift+click hoặc nút liên kết: gán lại ranh khi khớp sai`
      : `${s} — phóng tới đồ án và hiện lô`;
    return `<td class="${cls}" title="${escapeHtml(tip)}">
      <button type="button" class="catalog-name-btn" data-catalog-open-name="${escapeHtml(zoom)}" data-catalog-open-level="${escapeHtml(level)}"${ma ? ` data-catalog-relink-ma="${escapeHtml(ma)}" data-catalog-relink-level="${escapeHtml(level)}"` : ''}>
        ${row ? statusDotHtml(row) : ''}<span class="catalog-name-text">${escapeHtml(s)}</span>${row ? validityChipHtml(row) : ''}
      </button>
    </td>`;
  }
  if (ma) {
    // data-catalog-link-ma giữ cho test/handler droplist; click chính → pick trên map.
    return `<td class="${cls}" title="${escapeHtml(s)} — Admin: gán ranh trên bản đồ">
      <button type="button" class="catalog-name-btn catalog-bound-link" data-catalog-link-ma="${escapeHtml(ma)}" data-catalog-link-level="${escapeHtml(level)}">
        ${row ? statusDotHtml(row) : ''}<span class="catalog-name-text">${escapeHtml(s)}</span>${row ? validityChipHtml(row) : ''}
      </button>
    </td>`;
  }
  return `<td class="${cls}" title="${escapeHtml(s)}">${row ? statusDotHtml(row) : ''}<span class="catalog-name-text">${escapeHtml(s)}</span>${row ? validityChipHtml(row) : ''}</td>`;
}

function wardCellHtml(r) {
  const list = Array.isArray(r?.wards) ? r.wards.filter(Boolean) : [];
  const full = list.length ? list.join(', ') : String(r?.ward || '').trim();
  if (!full) return '<td class="catalog-ward">—</td>';
  if (isLegacyWardText(full)) {
    return '<td class="catalog-ward catalog-ward-legacy" title="Địa danh cũ – cần cập nhật phường/xã mới">' + escapeHtml(full) + '</td>';
  }
  return '<td class="catalog-ward" title="' + escapeHtml(full) + '">' + escapeHtml(full) + '</td>';
}

/** Cột Văn bản: QĐ/TM/QL — thiếu hiện --; chữ cái bấm được thì zoom + mở PDF. */
/** Cột Văn bản: 3 chip QĐ / QL / TM — xanh lá khi đã có file, xám khi thiếu; chip có file bấm mở PDF. */
function docsCellHtml(r) {
  const tenQH = String(r.zoomKey || r.fullName || '').trim();
  const part = (on, code, role, title) => {
    const cls = 'catalog-chip ' + (on ? 'is-has' : 'is-miss');
    const tip = title + (on ? ' — đã có' : ' — chưa có');
    if (!on || !tenQH) return '<span class="' + cls + '" title="' + escapeHtml(tip) + '">' + code + '</span>';
    return '<button type="button" class="' + cls + ' catalog-doc-link" data-catalog-doc-tenqh="' + escapeHtml(tenQH) + '" data-catalog-doc-role="' + escapeHtml(role) + '" title="' + escapeHtml(tip + ', bấm để phóng ranh và mở file') + '">' + code + '</button>';
  };
  return '<td class="catalog-docs" title="' + escapeHtml(r.docsLabel || '--/--/--') + '">' + part(r.docsQd, 'QĐ', 'phe-duyet', 'Quyết định phê duyệt') + part(r.docsQl, 'QL', 'quy-dinh', 'Quy định quản lý') + part(r.docsTm, 'TM', 'thuyet-minh', 'Thuyết minh') + '</td>';
}

/** Cột Dữ liệu: 2 chip HT / QH — xanh dương khi có lớp (kèm số lớp), xám khi chưa có. */
function dataCellHtml(r) {
  const ht = Number(r.htLayers) || 0;
  const qh = Number(r.qhLayers) || 0;
  const chip = (n, code, label) => '<span class="catalog-chip ' + (n > 0 ? 'is-data' : 'is-miss') + '" title="' + escapeHtml(label + ': ' + (n > 0 ? n + ' lớp' : 'chưa có')) + '">' + code + (n > 0 ? '<small>' + n + '</small>' : '') + '</span>';
  const inner = chip(ht, 'HT', 'Lớp hiện trạng') + chip(qh, 'QH', 'Lớp quy hoạch');
  if (r.hasBoundary && r.zoomKey) {
    return '<td class="catalog-data"><button type="button" class="catalog-data-btn catalog-chip-group" data-catalog-zoom="' + escapeHtml(r.zoomKey) + '" title="Lớp hiện trạng / quy hoạch — phóng tới ranh">' + inner + '</button></td>';
  }
  return '<td class="catalog-data" title="Lớp hiện trạng / quy hoạch">' + inner + '</td>';
}

/** Hai nút tách riêng cuối hàng: «+ ĐCCB» (form ĐCCB) và «Bổ sung hồ sơ QH» (Đề xuất › Bổ sung). */
function addDataCellHtml(r) {
  const tenQH = String(r.zoomKey || r.fullName || r.name || '').trim();
  const ma = String(r.maDoAn || '').trim();
  if (!ma) return '<td class="catalog-add-cell">—</td>';
  const level = String(r.level || '').trim();
  const name = String(r.name || r.fullName || tenQH || ma).trim();
  const attrs = [
    tenQH ? `data-catalog-add-tenqh="${escapeHtml(tenQH)}"` : '',
    `data-catalog-add-ma="${escapeHtml(ma)}"`,
    name ? `data-catalog-add-name="${escapeHtml(name)}"` : '',
    r.status ? `data-catalog-add-status="${escapeHtml(r.status)}"` : '',
    r.hasBoundary ? 'data-catalog-add-bound="1"' : '',
    level ? `data-catalog-add-level="${escapeHtml(level)}"` : ''
  ].filter(Boolean).join(' ');
  return `<td class="catalog-add-cell"><div class="catalog-add-split" role="group" aria-label="Thêm ĐCCB hoặc bổ sung hồ sơ">`
    + `<button type="button" class="catalog-add-local" ${attrs} title="Mở form ĐCCB (quyết định điều chỉnh cục bộ)" aria-label="+ ĐCCB">+ ĐCCB</button>`
    + `<button type="button" class="catalog-add-data catalog-add-hoso" ${attrs} title="Bổ sung hồ sơ QH (mở Đề xuất › Bổ sung, chọn sẵn đồ án)" aria-label="Bổ sung hồ sơ QH">Bổ sung hồ sơ QH</button>`
    + `</div></td>`;
}

function levelCellHtml(r) {
  const label = levelLabelOf(r?.level);
  if (!label || label === '—') return '<td class="catalog-level">—</td>';
  return `<td class="catalog-level" title="${escapeHtml(label)}">${escapeHtml(label)}</td>`;
}

function planChildRowHtml(parent, child, isLast) {
  const tag = child.loaiDong === 'dinh_chinh' ? 'Đính chính' : 'ĐCCB';
  const name = String(child.ten || tag).trim() || tag;
  const attach = child.loaiDong !== 'dinh_chinh'
    ? `<button type="button" class="catalog-dccb-attach" data-catalog-dccb-attach="${escapeHtml(parent.id)}" data-catalog-child="${escapeHtml(child.id || '')}" title="Gắn hồ sơ PDF/DXF (Đề xuất › Điều chỉnh)" aria-label="Gắn hồ sơ điều chỉnh">${ico('plus')}</button>`
    : '';
  // Đủ 13 <td> giống hàng cha; cấp độ + PX kế thừa đồ án cha (không tách khi sắp xếp).
  return `<tr class="catalog-dccb-row${isLast ? ' is-last' : ''}"${expandedDccb.has(String(parent.id)) ? '' : ' hidden'} data-catalog-parent="${escapeHtml(parent.id)}" data-catalog-child="${escapeHtml(child.id)}"${child.adjustId ? ` data-catalog-adjust="${escapeHtml(child.adjustId)}"` : ''}>
    <td class="st-num catalog-dccb-empty"></td>
    <td class="catalog-ma catalog-dccb-empty"></td>
    ${nameCellHtml(name, 'catalog-dccb-name', null, parent)}
    <td class="catalog-level catalog-dccb-empty" title="Theo đồ án cha">—</td>
    ${wardCellHtml(parent)}
    <td class="catalog-qd" title="${escapeHtml(child.quyetDinh || '')}">${cellOrDash(child.quyetDinh)}</td>
    <td class="catalog-date">${cellOrDash(child.ngay)}</td>
    <td class="catalog-agency">${agencyCell(child.coQuan)}</td>
    ${areaCellHtml(child.dienTichText, !!(parent.hasBoundary && parent.zoomKey))}
    <td class="catalog-pop">${cellOrDash(child.danSo)}</td>
    <td class="catalog-docs catalog-dccb-empty" title="${escapeHtml(tag)}">—</td>
    <td class="catalog-data catalog-dccb-empty">—</td>
    <td class="catalog-add-cell">${attach}</td>
  </tr>`;
}

/** Cột Quyết định: bấm số QĐ → mở PDF phê duyệt (khi đã gắn bản đồ). */
function qdCellHtml(r) {
  const qd = String(r?.quyetDinh || '').trim();
  if (!qd) return '<td class="catalog-qd">—</td>';
  const tenQH = String(r.zoomKey || r.fullName || '').trim();
  if (!tenQH) {
    return `<td class="catalog-qd ${r.docsQd ? 'catalog-doc-yes' : 'catalog-doc-no'}" title="${escapeHtml(r.docsQd ? `${qd} — có file PDF` : `${qd} — chưa có file PDF`)}">${escapeHtml(qd)}</td>`;
  }
  const tip = r.docsQd
    ? `${qd} — có file PDF, bấm để mở`
    : `${qd} — chưa có file PDF`;
  return `<td class="catalog-qd" title="${escapeHtml(tip)}">
    <button type="button" class="catalog-qd-btn ${r.docsQd ? 'catalog-doc-yes' : 'catalog-doc-no'}" data-catalog-qd-tenqh="${escapeHtml(tenQH)}" data-catalog-qd-role="phe-duyet">${escapeHtml(qd)}</button>
  </td>`;
}

function validityActionHtml(r) {
  const ma = String(r?.maDoAn || '').trim();
  if (!isAdmin() || !ma) return '';
  if (r.hieuLuc === false) {
    return `<button type="button" class="catalog-validity-btn catalog-validity-restore" data-catalog-restore-ma="${escapeHtml(ma)}" title="Khôi phục hiệu lực" aria-label="Khôi phục hiệu lực">Khôi phục</button>`;
  }
  return `<button type="button" class="catalog-validity-btn catalog-validity-expire" data-catalog-expire-ma="${escapeHtml(ma)}" title="Đánh dấu hết hiệu lực — chuyển lưu trữ" aria-label="Hết hiệu lực">Hết HL</button>`;
}

function rebuildPlanFromSources() {
  soTayItems = applySoTaySheetRows(mergeSoTayEdits(soTayBase || [], soTayEdits), sheetRows);
  loadPlanNames(soTayItems);
  if (source !== 'plan') return;
  rowsCache = planRowsFromSoTay(soTayItems || [], catalogForPairing(), { areaHaOf: areaHaOfProject });
}

function rememberSheetRow(row) {
  const id = String(row?.rowId || row?.ma || '').trim();
  if (!id) return;
  const next = { ...row, rowId: id, ma: String(row.ma || id).trim() || id, dayDu: row.dayDu === true };
  const i = sheetRows.findIndex((r) => String(r.rowId || r.ma || '') === id);
  if (i >= 0) sheetRows[i] = { ...sheetRows[i], ...next };
  else sheetRows.push(next);
  localSheetWrites.set(id, { at: Date.now(), row: sheetRows[i >= 0 ? i : sheetRows.length - 1] });
  sheetFetchedAt = Date.now();
}

async function pullSoTaySheet(force) {
  if (!force && sheetFetchedAt && Date.now() - sheetFetchedAt < SHEET_CLIENT_MS) return;
  try {
    const res = await fetch(geeApi('action=getSoTayCatalog'), { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    const incoming = Array.isArray(data.rows) ? data.rows : [];
    const now = Date.now();
    const byId = new Map();
    for (const r of incoming) {
      const id = String(r?.rowId || r?.ma || '').trim();
      if (id) byId.set(id, r);
    }
    for (const [id, rec] of localSheetWrites) {
      if (now - rec.at > 45000) {
        localSheetWrites.delete(id);
        continue;
      }
      byId.set(id, rec.row);
    }
    sheetRows = [...byId.values()];
    sheetFetchedAt = now;
  } catch {
    // Giữ sổ tay tĩnh khi Apps Script chưa deploy hoặc mạng lỗi.
  }
}

async function postSoTaySheet(row) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.authToken) headers.Authorization = `Bearer ${state.authToken}`;
  const res = await fetch(geeApi('action=saveSoTayRow'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ row })
  });
  let data = {};
  try { data = await res.json(); } catch { /* phản hồi không phải JSON */ }
  if (!res.ok || data.error) throw new Error(data.message || `HTTP ${res.status}`);
  return data.row || row;
}

// ===== Form «Thêm» (Admin): đồ án mới / ĐCCB, mã tự sinh — quy tắc ở soTayCodes.js =====
/** Bản ghi cho bộ sinh mã: đồ án (rowId = ma), dòng con (rowId = «mã gốc/nn»). */
function soTayCodeRecords() {
  const expired = new Set((rowsCache || []).filter((r) => r && r.hieuLuc === false).map((r) => String(r.maDoAn || '').trim()));
  const sheetHl = new Map();
  for (const r of sheetRows) {
    const id = String(r?.rowId || r?.ma || '').trim();
    if (id && String(r.hieuLuc || '').trim()) sheetHl.set(id, String(r.hieuLuc).trim());
  }
  const out = [];
  for (const it of soTayItems || []) {
    const ma = String(it.ma || '').trim();
    if (!ma) continue;
    out.push({
      rowId: ma,
      ma,
      ten: it.ten,
      cap: it.cap,
      phuong: it.phuongSheet != null ? it.phuongSheet : it.dvhc,
      quyetDinh: it.quyetDinh,
      ngay: it.ngay,
      capPheDuyet: it.coQuan,
      hieuLuc: sheetHl.get(ma) || (expired.has(ma) ? 'Hết hiệu lực' : 'Còn hiệu lực')
    });
    for (const c of it.children || []) {
      const m = /(\d+)$/.exec(String(c.id || ''));
      if (!m) continue;
      const childId = ma + '/' + m[1].padStart(2, '0');
      out.push({
        rowId: childId,
        ma,
        ten: c.ten,
        cap: c.loaiDong === 'dinh_chinh' ? 'Đính chính' : 'ĐCCB',
        phuong: '',
        quyetDinh: c.quyetDinh,
        ngay: c.ngay,
        capPheDuyet: c.coQuan,
        hieuLuc: sheetHl.get(childId) || ''
      });
    }
  }
  return out;
}

async function saveSoTayFormRow(row) {
  if (!isAdmin()) throw new Error('Chỉ Admin được thêm dòng bằng form này.');
  if (sheetBusy) throw new Error('Đang ghi dòng khác, thử lại sau giây lát.');
  sheetBusy = true;
  try {
    let saved;
    try {
      saved = await postSoTaySheet(row);
    } catch (err) {
      const msg = String(err?.message || err);
      if (/không hợp lệ|Thiếu mã đồ án/.test(msg)) {
        throw new Error('Máy chủ hoặc Apps Script chưa được cập nhật để nhận dòng này (mã dạng …/nn hoặc cột HieuLuc). Dùng «Sao chép dòng» hoặc menu «Sổ tay QH» trong Google Sheet. ' + msg);
      }
      throw err;
    }
    rememberSheetRow({ ...row, updatedAt: saved?.updatedAt || '' });
    rebuildPlanFromSources();
    paintTable();
    syncDisplayNamesFromRows();
  } finally {
    sheetBusy = false;
  }
}

let soTayAddForm = null;
function openSoTayAddForm() {
  if (!isAdmin()) {
    showToast('Chỉ Admin được thêm đồ án / ĐCCB vào Sổ tay.', 'info');
    return;
  }
  if (!soTayItems) {
    showToast('Sổ tay chưa tải xong, thử lại sau giây lát.', 'info');
    return;
  }
  if (!soTayAddForm) {
    soTayAddForm = createSoTayAddForm({ getRecords: soTayCodeRecords, save: saveSoTayFormRow, toast: showToast });
  }
  soTayAddForm.open('plan');
}

function stopSheetPoll() {
  if (sheetPoll) clearInterval(sheetPoll);
  sheetPoll = 0;
}

function startSheetPoll() {
  stopSheetPoll();
  sheetPoll = setInterval(() => {
    if (document.hidden) return;
    if (!document.body.classList.contains('catalog-table-on') || source !== 'plan') return;
    if (sheetBusy || document.querySelector('#catalogTableBody tr.is-sheet-editing')) return;
    void refreshSheetLive();
  }, SHEET_POLL_MS);
}

async function refreshSheetLive() {
  const before = sheetRows.map((r) => String(r.rowId || r.ma || '')).sort().join('\n')
    + JSON.stringify(sheetRows);
  await pullSoTaySheet(false);
  const after = sheetRows.map((r) => String(r.rowId || r.ma || '')).sort().join('\n')
    + JSON.stringify(sheetRows);
  if (before === after) return;
  rebuildPlanFromSources();
  paintTable();
  syncDisplayNamesFromRows();
}

const SHEET_FIELDS = [
  ['ten', 'td.st-name', 'Tên quy hoạch', 240],
  ['cap', 'td.catalog-level', 'QHC / QHPK / QHCT', 40],
  ['phuong', 'td.catalog-ward', 'Phường / xã', 180],
  ['quyetDinh', 'td.catalog-qd', 'Số quyết định', 80],
  ['ngay', 'td.catalog-date', 'dd/mm/yyyy', 20],
  ['capPheDuyet', 'td.catalog-agency', 'Cấp phê duyệt', 80],
  ['dienTich', 'td.catalog-area', 'ha', 40],
  ['danSo', 'td.catalog-pop', 'người', 40]
];

function sheetInputHtml(field, value, placeholder, max) {
  return `<input class="catalog-sheet-input" data-catalog-field="${field}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" maxlength="${max}" autocomplete="off">`;
}

function plainCellText(td) {
  const t = String(td?.innerText || '').replace(/\s+/g, ' ').trim();
  return t === '—' ? '' : t;
}

function sheetSaveButtons() {
  return `<button type="button" class="catalog-sheet-save" data-catalog-sheet-save="1" title="Ghi dòng lên Sheet" aria-label="Ghi dòng">OK</button><button type="button" class="catalog-sheet-cancel" data-catalog-sheet-cancel="1" title="Hủy" aria-label="Hủy sửa">×</button>`;
}

function beginSheetEdit(ma) {
  if (!canWriteSoTay()) {
    showToast('Đăng nhập bằng email đang bật trên tab CanBo để sửa Sheet.', 'info');
    return;
  }
  if (document.querySelector('#catalogTableBody tr.is-sheet-editing')) {
    showToast('Đang sửa một dòng — lưu hoặc hủy trước.', 'info');
    return;
  }
  const tr = document.querySelector(`#catalogTableBody tr[data-catalog-id="${CSS.escape(String(ma))}"]`);
  if (!tr || tr.classList.contains('catalog-dccb-row')) return;
  tr.classList.add('is-sheet-editing');
  tr.dataset.catalogSheetMa = ma;
  for (const [field, sel, placeholder, max] of SHEET_FIELDS) {
    const td = tr.querySelector(sel);
    if (!td) continue;
    const value = plainCellText(td);
    td.dataset.sheetHtml = td.innerHTML;
    td.innerHTML = sheetInputHtml(field, value, placeholder, max);
  }
  const edit = tr.querySelector('.catalog-sheet-edit');
  if (edit) edit.insertAdjacentHTML('afterend', sheetSaveButtons());
  if (edit) edit.hidden = true;
  tr.querySelector('[data-catalog-field="ten"]')?.focus();
}

function beginSheetAdd() {
  if (!canWriteSoTay()) {
    showToast('Đăng nhập bằng email đang bật trên tab CanBo để thêm dòng.', 'info');
    return;
  }
  if (document.querySelector('#catalogTableBody tr.is-sheet-editing')) {
    showToast('Đang sửa một dòng — lưu hoặc hủy trước.', 'info');
    return;
  }
  const body = $('catalogTableBody');
  if (!body) return;
  const tr = document.createElement('tr');
  tr.className = 'catalog-parent-row is-sheet-editing';
  tr.dataset.catalogSheetNew = '1';
  const cells = SHEET_FIELDS.map(([field, , placeholder, max]) => {
    const cls = field === 'ten' ? 'st-name' : '';
    return `<td class="${cls}">${sheetInputHtml(field, '', placeholder, max)}</td>`;
  });
  tr.innerHTML = `<td class="st-num">+</td>
    <td class="catalog-ma">${sheetInputHtml('ma', '', 'Mã đồ án', 80)}${sheetSaveButtons()}</td>
    ${cells[0]}${cells[1]}${cells[2]}${cells[3]}${cells[4]}${cells[5]}${cells[6]}${cells[7]}
    <td class="catalog-docs">—</td>
    <td class="catalog-data">—</td>
    <td class="catalog-add-cell">—</td>`;
  const empty = body.querySelector('.catalog-empty');
  if (empty) empty.closest('tr').replaceWith(tr);
  else body.prepend(tr);
  tr.querySelector('[data-catalog-field="ma"]')?.focus();
}

function cancelSheetEdit() {
  const tr = document.querySelector('#catalogTableBody tr.is-sheet-editing');
  if (!tr) return;
  if (tr.dataset.catalogSheetNew === '1') {
    tr.remove();
    if (!$('catalogTableBody')?.children.length) paintTable();
    return;
  }
  for (const [, sel] of SHEET_FIELDS) {
    const td = tr.querySelector(sel);
    if (td && td.dataset.sheetHtml != null) {
      td.innerHTML = td.dataset.sheetHtml;
      delete td.dataset.sheetHtml;
    }
  }
  tr.querySelectorAll('[data-catalog-sheet-save],[data-catalog-sheet-cancel]').forEach((el) => el.remove());
  const edit = tr.querySelector('.catalog-sheet-edit');
  if (edit) edit.hidden = false;
  tr.classList.remove('is-sheet-editing');
}

function readSheetInputs(tr) {
  const val = (field) => String(tr.querySelector(`[data-catalog-field="${field}"]`)?.value || '').trim();
  const ma = val('ma') || String(tr.dataset.catalogSheetMa || tr.dataset.catalogId || '').trim();
  return sheetRowFromSoTayItem(null, {
    ma,
    ten: val('ten'),
    cap: val('cap'),
    phuong: val('phuong'),
    quyetDinh: val('quyetDinh'),
    ngay: val('ngay'),
    capPheDuyet: val('capPheDuyet'),
    dienTich: val('dienTich'),
    danSo: val('danSo')
  });
}

async function commitSheetEdit() {
  if (sheetBusy) return;
  const tr = document.querySelector('#catalogTableBody tr.is-sheet-editing');
  if (!tr) return;
  if (!canWriteSoTay()) {
    showToast('Phiên đăng nhập đã hết. Đăng nhập lại rồi ghi.', 'info');
    return;
  }
  const isNew = tr.dataset.catalogSheetNew === '1';
  const row = readSheetInputs(tr);
  if (!soTaySheetMaOk(row.rowId)) {
    showToast('Mã đồ án chỉ gồm chữ, số, dấu chấm hoặc gạch (vd. TH.B.001).', 'info');
    return;
  }
  if (!row.ten) {
    showToast('Nhập tên quy hoạch.', 'info');
    return;
  }
  const baseItems = mergeSoTayEdits(soTayBase || [], soTayEdits);
  if (isNew && baseItems.some((it) => it.ma === row.rowId)) {
    showToast(`Mã ${row.rowId} đã có trong sổ tay.`, 'info');
    return;
  }
  if (isNew && sheetRows.some((r) => String(r.rowId || r.ma) === row.rowId)) {
    showToast(`Mã ${row.rowId} đã có trên Sheet.`, 'info');
    return;
  }
  const prevItems = soTayItems;
  const prevRows = sheetRows.map((r) => ({ ...r }));
  const prevWrites = new Map(localSheetWrites);
  sheetBusy = true;
  try {
    rememberSheetRow(row);
    rebuildPlanFromSources();
    paintTable();
    syncDisplayNamesFromRows();
    const saved = await postSoTaySheet(row);
    rememberSheetRow({ ...row, updatedAt: saved?.updatedAt || '', dayDu: true });
    rebuildPlanFromSources();
    paintTable();
    syncDisplayNamesFromRows();
    showToast('Đã ghi dòng lên Google Sheet.', 'success');
  } catch (err) {
    soTayItems = prevItems;
    sheetRows = prevRows;
    localSheetWrites.clear();
    prevWrites.forEach((v, k) => localSheetWrites.set(k, v));
    if (source === 'plan') {
      rowsCache = planRowsFromSoTay(soTayItems || [], catalogForPairing(), { areaHaOf: areaHaOfProject });
    }
    paintTable();
    syncDisplayNamesFromRows();
    showToast(`Chưa ghi được Sheet — đã trả dòng cũ. ${err.message || err}`, 'error');
  } finally {
    sheetBusy = false;
  }
}

function planRowHtml(r, stt) {
  const name = displayName(r);
  const ma = String(r.maDoAn || '').trim();
  // Sửa/xóa chỉ Admin; thêm ĐCCB text dùng cột + cuối hàng (mọi user đã đăng nhập).
  const editBtn = (isAdmin() && ma)
    ? `<button type="button" class="catalog-edit-row" data-catalog-edit-ma="${escapeHtml(ma)}" title="Sửa tên, phường/xã, quyết định, diện tích, dân số (chỉ Admin)" aria-label="Sửa đồ án">${ico('pen')}</button>`
    : '';
  const sheetBtn = (canWriteSoTay() && ma)
    ? `<button type="button" class="catalog-sheet-edit" data-catalog-sheet-ma="${escapeHtml(ma)}" title="Sửa dòng trên Google Sheet" aria-label="Sửa dòng trên Sheet">S</button>`
    : '';
  // Admin: gán lại ranh khi khớp nhầm (ví dụ tên «Điều chỉnh» dính đồ án khác).
  const relinkBtn = (isAdmin() && ma && r.hasBoundary && r.hieuLuc !== false)
    ? `<button type="button" class="catalog-relink-row" data-catalog-relink-ma="${escapeHtml(ma)}" data-catalog-relink-level="${escapeHtml(String(r.level || '').trim())}" title="Gán lại ranh trên bản đồ (khi khớp sai)" aria-label="Gán lại ranh">${ico('link')}</button>`
    : '';
  const validityBtn = validityActionHtml(r);
  const kids = Array.isArray(r.children) ? r.children : [];
  const hasKids = kids.length > 0;
  const kidsOpen = hasKids && expandedDccb.has(String(r.id));
  const parent = `<tr class="catalog-parent-row${hasKids ? ' has-kids' : ''}${r.orphanDccbGroup ? ' catalog-dccb-orphan-group' : ''}${r.hieuLuc === false ? ' is-expired' : ''}${r.rangeHit === false ? ' is-outrange' : ''}" data-catalog-id="${escapeHtml(r.id)}" data-status="${escapeHtml(r.status || '')}">
    <td class="st-num"><span class="catalog-stt-n">${stt}</span>${hasKids ? `<button type="button" class="catalog-dccb-toggle" data-catalog-dccb-toggle="${escapeHtml(String(r.id))}" aria-expanded="${kidsOpen ? 'true' : 'false'}" title="${kidsOpen ? 'Thu gọn' : 'Xổ'} ${kids.length} điều chỉnh cục bộ / đính chính" aria-label="${kidsOpen ? 'Thu gọn' : 'Xổ'} ${kids.length} điều chỉnh cục bộ">${kidsOpen ? '▾' : '▸'}<span class="catalog-dccb-n">${kids.length}</span></button>` : ''}</td>
    <td class="catalog-ma" title="${escapeHtml(ma)}">${cellOrDash(ma)}${editBtn}${sheetBtn}${relinkBtn}${validityBtn}</td>
    ${nameCellHtml(name, '', r)}
    ${levelCellHtml(r)}
    ${wardCellHtml(r)}
    ${qdCellHtml(r)}
    <td class="catalog-date">${cellOrDash(r.ngay)}</td>
    <td class="catalog-agency">${agencyCell(r.coQuan)}</td>
    ${areaCellHtml(r.areaText, !!(r.hasBoundary && r.zoomKey))}
    <td class="catalog-pop">${cellOrDash(r.danSo)}</td>
    ${docsCellHtml(r)}
    ${dataCellHtml(r)}
    ${addDataCellHtml(r)}
  </tr>`;
  return parent + kids.map((c, i) => planChildRowHtml(r, c, i === kids.length - 1)).join('');
}

/** Mobile dạng thẻ: ô trống («—» / rỗng, không có nút) được đánh dấu để CSS ẩn thay vì hiện «—». */
function markCatalogMobileEmpties(html) {
  return String(html).replace(/<td\b([^>]*)>([\s\S]*?)<\/td>/g, (m, attrs, inner) => {
    if (/<(button|input|select|a)\b/i.test(inner)) return m;
    const text = inner.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
    if (text && text !== '—' && text !== '--' && text !== '-') return m;
    if (/\bcatalog-m-empty\b/.test(attrs)) return m;
    if (/\bclass="/.test(attrs)) return '<td' + attrs.replace(/\bclass="/, 'class="catalog-m-empty ') + '>' + inner + '</td>';
    return '<td class="catalog-m-empty"' + attrs + '>' + inner + '</td>';
  });
}

function paintTable() {
  let base = rowsCache;
  if (source === 'plan') {
    base = rowsCache.filter((r) => !isJunkPlanRow(r) && (r.hieuLuc !== false) === validityOn);
  }
  visibleRows = filterCatalogRows(base, {
    query,
    level: filterLevel,
    status: source === 'plan' ? filterStatus : '',
    ward: source === 'plan' ? filterWard : '',
    yearFrom: source === 'plan' ? filterYearFrom : '',
    yearTo: source === 'plan' ? filterYearTo : ''
  });
  if (source === 'plan') {
    // Cục bộ đứng riêng luôn đi theo đồ án gốc; mặc định xếp QHC → QHPK → QHCT, bấm cột thì xếp theo cột.
    visibleRows = arrangePlanRowsDefault(visibleRows);
    if (sortKeys.length) visibleRows = sortPlanRowsByKeys(visibleRows, sortKeys);
  }
  paintValidityTabs();
  const body = $('catalogTableBody');
  const count = $('catalogCount');
  const unit = source === 'invest' ? 'dự án' : 'đồ án';
  if (count) count.textContent = `${visibleRows.length} / ${rowsCache.length} ${unit}`;
  paintQueryStat();
  if (!body) return;
  if (!visibleRows.length) {
    const cols = source === 'plan' ? PLAN_TABLE_COLS : INVEST_TABLE_COLS;
    const emptyMsg = source === 'plan'
      ? (validityOn ? 'Không có đồ án đang hiệu lực khớp bộ lọc.' : 'Không có đồ án hết hiệu lực khớp bộ lọc.')
      : 'Không có dòng khớp bộ lọc.';
    body.innerHTML = `<tr><td colspan="${cols}" class="catalog-empty st-msg">${emptyMsg}</td></tr>`;
    paintCharts();
    return;
  }
  if (source === 'plan') {
    const parts = [];
    let stt = 0;
    // Có sắp xếp cột → danh sách phẳng (không nhóm A/B/C); ĐCCB vẫn gắn ngay dưới cha.
    const items = sortKeys.length
      ? visibleRows.map((row) => ({ type: 'row', row }))
      : groupPlanRowsByLevel(visibleRows);
    for (const item of items) {
      if (item.type === 'group') {
        parts.push(
          `<tr class="catalog-group-row"><td colspan="${PLAN_TABLE_COLS}">${escapeHtml(PLAN_GROUP_FULL_LABEL[item.id] || item.label)} (${item.count} đồ án)</td></tr>`
        );
        continue;
      }
      stt += 1;
      parts.push(planRowHtml(item.row, stt));
    }
    body.innerHTML = markCatalogMobileEmpties(parts.join(''));
  } else {
    body.innerHTML = visibleRows.map((r, i) => {
      const name = displayName(r);
      const bound = r.hasBoundary
        ? `<button type="button" class="catalog-bound-yes" data-catalog-zoom="${escapeHtml(r.zoomKey)}" title="Phóng tới ranh giới">Có</button>`
        : `<span class="catalog-bound-no">Chưa</span>`;
      const scaleTitle = r.scaleLabel ? `${r.scaleLabel}: ${r.scale || '—'}` : (r.scale || '—');
      return `<tr data-catalog-id="${escapeHtml(r.id)}">
        <td class="st-num">${i + 1}</td>
        <td class="st-name" title="${escapeHtml(name)}">${escapeHtml(name)}</td>
        <td class="st-name">${escapeHtml(r.ward || '—')}</td>
        <td class="catalog-scale">${escapeHtml(r.areaText || '—')}</td>
        <td class="catalog-scale" title="${escapeHtml(scaleTitle)}">${escapeHtml(r.scale || '—')}</td>
        <td>${bound}</td>
        <td class="catalog-note" title="${escapeHtml(r.note || '')}">${escapeHtml(r.note || '')}</td>
      </tr>`;
    }).join('');
  }
  paintCharts();
  syncCatalogChartsCompact();
}


const B_LEVELS = ['QHC', 'QHPK', 'QHCT'];
const B_LEVEL_COLORS = { QHC: '#38bdf8', QHPK: '#f59e0b', QHCT: '#a78bfa' };
function bLevelOf(r) {
  const lv = String(r?.level || '').toUpperCase();
  return B_LEVELS.includes(lv) ? lv : '';
}
function bCapChipsHtml(byLv) {
  return '<span class="catalog-b-caps">' + B_LEVELS.map((lv) => '<span class="catalog-b-cap" style="--cap:' + B_LEVEL_COLORS[lv] + '" title="' + lv + ': ' + (byLv[lv] || 0) + ' đồ án"><i></i><b>' + (byLv[lv] || 0) + '</b></span>').join('') + '</span>';
}
function bStackHtml(byLv, n, max) {
  const w = max ? Math.max(0, Math.min(100, (n / max) * 100)) : 0;
  const segs = B_LEVELS.map((lv) => '<i style="flex:' + (byLv[lv] || 0) + ' 0 0;background:' + B_LEVEL_COLORS[lv] + '"></i>').join('');
  return '<span class="catalog-b-stack"><span class="catalog-b-stack-in" style="width:' + w.toFixed(1) + '%">' + segs + '</span></span>';
}
function bIsFsDesktop() {
  return document.body.classList.contains('bottom-max') && !!B_DOCK_DESKTOP_MQ?.matches;
}

/** Phóng to desktop: làm dày «Trạng thái đối soát» — mỗi trạng thái thêm thanh mini chồng theo cấp + số QHC/QHPK/QHCT, dòng tổng. */
function paintStatusDetail(chartRows) {
  const lg = $('catalogStatusLegend');
  if (!lg) return;
  lg.querySelectorAll('.catalog-b-detail, .catalog-b-total').forEach((e) => e.remove());
  if (!bIsFsDesktop()) return;
  const order = ['du', 'thieu', 'chi_so_tay', 'chi_ban_do'];
  const by = new Map(order.map((id) => [id, { QHC: 0, QHPK: 0, QHCT: 0, n: 0 }]));
  let total = 0;
  for (const r of chartRows || []) {
    if (!r || r.orphanDccbGroup) continue;
    total += 1;
    const e = by.get(r.status);
    if (!e) continue;
    e.n += 1;
    const lv = bLevelOf(r);
    if (lv) e[lv] += 1;
  }
  const rows = [...lg.querySelectorAll(':scope > .catalog-leg-row')];
  const max = Math.max(1, ...order.map((id) => by.get(id).n));
  rows.forEach((row, i) => {
    const e = by.get(order[i]);
    if (!e) return;
    const d = document.createElement('div');
    d.className = 'catalog-b-detail';
    d.innerHTML = bStackHtml(e, e.n, max) + bCapChipsHtml(e);
    row.after(d);
  });
  const t = document.createElement('div');
  t.className = 'catalog-b-total';
  t.innerHTML = '<span>Tổng</span><b>' + total + ' đồ án</b><span class="catalog-b-caps-legend">' + B_LEVELS.map((lv) => '<span class="catalog-b-cap" style="--cap:' + B_LEVEL_COLORS[lv] + '"><i></i>' + lv + '</span>').join('') + '</span>';
  lg.appendChild(t);
}

/** Phóng to desktop: «Hồ sơ QĐ / QL / TM» thêm bảng độ phủ theo cấp (QHC/QHPK/QHCT × QĐ/QL/TM). */
function paintDocsDetail(chartRows) {
  const dEl = $('catalogDocsBars');
  if (!dEl) return;
  dEl.querySelectorAll('.catalog-b-docs-cap, .catalog-b-total').forEach((e) => e.remove());
  if (!bIsFsDesktop()) return;
  const list = (chartRows || []).filter((r) => r && !r.orphanDccbGroup);
  const stat = new Map(B_LEVELS.map((lv) => [lv, { total: 0, qd: 0, ql: 0, tm: 0, none: 0 }]));
  for (const r of list) {
    const qd = !!r.docsQd; const ql = !!r.docsQl; const tm = !!r.docsTm;
    const e = stat.get(bLevelOf(r));
    if (!e) continue;
    e.total += 1;
    if (qd) e.qd += 1;
    if (ql) e.ql += 1;
    if (tm) e.tm += 1;
    if (!qd && !ql && !tm) e.none += 1;
  }
  const pct = (n, t) => (t ? Math.round((n / t) * 1000) / 10 : 0);
  const cell = (n, t, c) => '<td><span class="catalog-b-cov"><i style="width:' + pct(n, t) + '%;background:' + c + '"></i></span><b>' + n + '</b><small>/' + t + '</small></td>';
  const tbl = document.createElement('table');
  tbl.className = 'catalog-b-docs-cap';
  tbl.innerHTML = '<thead><tr><th>Cấp</th><th>QĐ</th><th>QL</th><th>TM</th><th>Thiếu cả 3</th></tr></thead><tbody>'
    + B_LEVELS.map((lv) => { const e = stat.get(lv); return '<tr><th><span class="catalog-b-cap" style="--cap:' + B_LEVEL_COLORS[lv] + '"><i></i>' + lv + '</span></th>' + cell(e.qd, e.total, '#38bdf8') + cell(e.ql, e.total, '#f59e0b') + cell(e.tm, e.total, '#22c55e') + '<td><b>' + e.none + '</b><small> (' + pct(e.none, e.total) + '%)</small></td></tr>'; }).join('')
    + '</tbody>';
  dEl.appendChild(tbl);
}

/** Bốn nhóm thẩm quyền trên cột trái danh mục B. Thủ tướng và dòng chưa ghi cơ quan vào nhóm tỉnh/TPTW để đủ tổng. */
const AUTH_GROUPS = [
  { id: 'tinh', label: 'UBND tỉnh/TPTW' },
  { id: 'huyen', label: 'UBND quận/huyện/thị xã/TP cũ' },
  { id: 'phuong', label: 'UBND phường/xã' },
  { id: 'bql', label: 'BQL KKT, CN' }
];

function catalogAuthorityGroup(coQuan) {
  const name = normalizeAuthority(coQuan);
  if (name === 'BQL KKT, CN') return 'bql';
  if (name === 'UBND phường/xã') return 'phuong';
  if (name === 'UBND quận' || name === 'UBND huyện' || name === 'UBND thị xã' || name === 'UBND TP Huế (cũ)') return 'huyen';
  return 'tinh';
}

function paintAuthorityTable(chartRows) {
  const lg = $('catalogAuthLegend');
  if (!lg) return;
  const bag = new Map(AUTH_GROUPS.map((g) => [g.id, { n: 0, QHC: 0, QHPK: 0, QHCT: 0 }]));
  let total = 0;
  for (const r of chartRows || []) {
    if (!r || r.orphanDccbGroup) continue;
    total += 1;
    const e = bag.get(catalogAuthorityGroup(r.coQuan));
    e.n += 1;
    const lv = bLevelOf(r);
    if (lv) e[lv] += 1;
  }
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  lg.innerHTML = '<table class="catalog-auth-table"><thead><tr><th>Cơ quan</th><th>Số</th><th>%</th><th>QHC</th><th>QHPK</th><th>QHCT</th></tr></thead><tbody>'
    + AUTH_GROUPS.map((g) => {
      const e = bag.get(g.id);
      return '<tr><th>' + escapeHtml(g.label).replaceAll('/', '/<wbr>') + '</th><td>' + e.n + '</td><td>' + pct(e.n) + '%</td><td>' + e.QHC + '</td><td>' + e.QHPK + '</td><td>' + e.QHCT + '</td></tr>';
    }).join('')
    + '</tbody></table>';
}

/** Cột trái hẹp: ẩn nhãn trục X khi mỗi cột không đủ chỗ; chú giải bên cạnh vẫn ghi đủ tên. */
function syncStatusTickFit(chart) {
  const ticks = chart?.options?.scales?.x?.ticks;
  if (!ticks || !chart.chartArea) return;
  const slot = (chart.chartArea.right - chart.chartArea.left) / Math.max(1, chart.data.labels.length);
  const show = slot >= 46;
  if (ticks.display === show) return;
  ticks.display = show;
  chart.update('none');
}

function upsertBarChart(prev, canvas, labels, datasets, options) {
  if (prev && prev.canvas === canvas) {
    prev.data.labels = labels;
    prev.data.datasets.forEach((ds, i) => {
      ds.data = datasets[i].data;
      if (datasets[i].fullNames) ds.fullNames = datasets[i].fullNames;
    });
    prev.update();
    return prev;
  }
  if (prev) prev.destroy();
  return new Chart(canvas.getContext('2d'), { type: 'bar', data: { labels, datasets }, options });
}

/** Dai tren (phong to + dock 1/4 desktop): phuong/xa va nam phe duyet canh nhau, cung du lieu voi bieu do cu. */
function syncTopPageUi() {
  const strip = $('catalogTopStrip');
  if (!strip) return;
  strip.dataset.topPage = topPage;
  strip.querySelectorAll('[data-top-dot]').forEach((d) => {
    const on = d.dataset.topDot === topPage;
    d.classList.toggle('is-on', on);
    d.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  syncBDockLegend();
}

function setTopPage(page) {
  topPage = page === 'ward' ? 'ward' : 'year';
  syncTopPageUi();
  requestAnimationFrame(() => {
    paintCharts();
    (topPage === 'ward' ? topWardChart : topYearChart)?.resize();
  });
}

function paintTopStrip(yearStats, wardStats, tickColor, chartRows = []) {
  const strip = $('catalogTopStrip');
  if (!strip || strip.hidden || getComputedStyle(strip).display === 'none') return;
  syncTopPageUi();
  const wC = $('catalogTopWardChart');
  const yC = $('catalogTopYearChart');
  if (wC) {
    const ds = levelStackDatasets(wardStats, { fullNames: wardStats.fullNames });
    const opts = stackedBarOpts({
      tickColor,
      xTick: { autoSkip: false, minRotation: 45, maxRotation: 45, callback(value) { return shortWardTick(this.getLabelForValue(value)); } }
    });
    opts.plugins.tooltip.callbacks.title = (items) => {
      const i = items[0]?.dataIndex ?? 0;
      return wardStats.fullNames[i] || wardStats.labels[i] || '';
    };
    topWardChart = upsertBarChart(topWardChart, wC, wardStats.labels, ds, opts);
    applyChartSeriesVisibility(topWardChart, { allowDccb: false });
    try { topWardChart?.update('none'); } catch { /* */ }
  }
  if (yC) {
    const metrics = computeDashboardMetrics({ planRows: chartRows, filter: { validity: 'all' } });
    const timeline = metrics.progress.timeline;
    if (topYearChart && topYearChart.canvas === yC) {
      topYearChart.data.labels = timeline.map((x) => String(x.year));
      topYearChart.data.datasets[0].data = timeline.map((x) => x.QHC);
      topYearChart.data.datasets[1].data = timeline.map((x) => x.QHPK);
      topYearChart.data.datasets[2].data = timeline.map((x) => x.QHCT);
      if (topYearChart) ['QHC', 'QHPK', 'QHCT'].forEach((lv, i) => { topYearChart.data.datasets[i].backgroundColor = B_LEVEL_COLORS[lv]; });
      topYearChart.data.datasets[3].data = timeline.map((x) => x.dccb + x.dinhChinh);
      applyChartSeriesVisibility(topYearChart, { allowDccb: true });
      topYearChart.update();
    } else {
      if (topYearChart) topYearChart.destroy();
      topYearChart = createPlanTimelineChart(yC, timeline, { legendDisplay: false });
      if (topYearChart) ['QHC', 'QHPK', 'QHCT'].forEach((lv, i) => { topYearChart.data.datasets[i].backgroundColor = B_LEVEL_COLORS[lv]; });
      applyChartSeriesVisibility(topYearChart, { allowDccb: true });
      topYearChart?.update('none');
    }
    const ageEl = $('catalogAgeBars');
    if (ageEl) ageEl.innerHTML = planAgeBarsHtml(metrics.progress.age);
  }
  const note = $('catalogTopWardNote');
  if (note) note.textContent = wardStats.unmatched ? wardStats.unmatched + ' đồ án chưa gán được vào 40 phường/xã.' : '';
  const lg = $('catalogTopYearLegend');
  if (lg && !lg.childElementCount) {
    lg.innerHTML = [['QHC', '#38bdf8'], ['QHPK', '#f59e0b'], ['QHCT', '#a78bfa']]
      .map(([lb, c]) => '<span class="catalog-leg-chip"><i style="background:' + c + '"></i>' + lb + '</span>').join('');
  }
}

function destroyCharts() {
  if (statusChart) { statusChart.destroy(); statusChart = null; }
  if (levelChart) { levelChart.destroy(); levelChart = null; }
  if (yearChart) { yearChart.destroy(); yearChart = null; }
  if (wardChart) { wardChart.destroy(); wardChart = null; }
  if (topWardChart) { topWardChart.destroy(); topWardChart = null; }
  if (topYearChart) { topYearChart.destroy(); topYearChart = null; }
}

/** Giống shortWardTick ở biểu đồ độ phủ panel dưới: tên dài viết tắt vế sau dấu -. */
function shortWardTick(name) {
  if (name.length <= 13) return name;
  const parts = name.split(/\s*-\s*/);
  if (parts.length < 2) return name;
  const tail = parts.pop().split(' ');
  const last = tail.pop();
  return `${parts.join('-')}-${tail.map((w) => w[0] + '.').join('')}${last}`;
}

function stackedBarOpts({ tickColor, xTick }) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    // Chừa đáy canvas để nhãn năm/PX không bị cắt khi mở lần đầu (panel dock thấp).
    layout: { padding: { top: 2, right: 4, bottom: 4, left: 0 } },
    plugins: {
      legend: { display: false },
      tooltip: {
        mode: 'index',
        intersect: false,
        callbacks: {
          label: (item) => ` ${item.dataset.label}: ${item.parsed.y || 0}`,
          footer: (items) => {
            const total = items.reduce((s, it) => s + (it.parsed.y || 0), 0);
            return `Tổng: ${total}`;
          }
        }
      }
    },
    scales: {
      x: {
        stacked: true,
        ticks: {
          autoSkip: true,
          maxRotation: 0,
          minRotation: 0,
          color: tickColor,
          font: { size: 9 },
          padding: 2,
          ...(xTick || {})
        },
        grid: { color: 'rgba(255,255,255,0.05)' }
      },
      y: {
        stacked: true,
        beginAtZero: true,
        ticks: { color: '#94a3b8', precision: 0, font: { size: 10 }, padding: 2 },
        grid: { color: 'rgba(255,255,255,0.05)' }
      }
    }
  };
}

function levelStackDatasets(stats, extra = {}) {
  return [
    {
      label: 'QHC',
      data: stats.qhc,
      backgroundColor: '#38bdf8',
      stack: 'plan',
      barPercentage: 0.9,
      categoryPercentage: 0.85,
      ...extra
    },
    {
      label: 'QHPK',
      data: stats.qhpk,
      backgroundColor: '#f59e0b',
      stack: 'plan',
      barPercentage: 0.9,
      categoryPercentage: 0.85,
      ...extra
    },
    {
      label: 'QHCT',
      data: stats.qhct,
      backgroundColor: '#a78bfa',
      stack: 'plan',
      barPercentage: 0.9,
      categoryPercentage: 0.85,
      ...extra
    }
  ];
}


/** Cột trái danh mục B: chú giải HTML cho 2 donut + cột năm, và thanh phủ hồ sơ QĐ / QL / TM (cùng cờ cột Văn bản). */
function catalogLegendHtml(labels, data, colors) {
  const total = data.reduce((a, b) => a + (Number(b) || 0), 0);
  return labels.map((lb, i) => {
    const n = Number(data[i]) || 0;
    const pct = total ? Math.round((n / total) * 100) : 0;
    return `<div class="catalog-leg-row"><i style="background:${colors[i]}"></i><span class="catalog-leg-name">${escapeHtml(String(lb))}</span><b>${n}</b><small>${pct}%</small></div>`;
  }).join('');
}

function paintCatalogSideLegends({ status, level, docs }) {
  const sEl = $('catalogStatusLegend');
  if (sEl) sEl.innerHTML = catalogLegendHtml(...status);
  const lEl = $('catalogLevelLegend');
  if (lEl) lEl.innerHTML = catalogLegendHtml(...level);
  const yEl = $('catalogYearLegend');
  if (yEl && !yEl.childElementCount) {
    yEl.innerHTML = [['QHC', '#38bdf8'], ['QHPK', '#f59e0b'], ['QHCT', '#a78bfa']]
      .map(([lb, c]) => `<span class="catalog-leg-chip"><i style="background:${c}"></i>${lb}</span>`).join('');
  }
  const dEl = $('catalogDocsBars');
  if (dEl && docs) {
    const total = docs.total || 0;
    const pct = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0);
    dEl.innerHTML = [
      ['QĐ phê duyệt', docs.qd, '#38bdf8'],
      ['Quy định quản lý', docs.ql, '#f59e0b'],
      ['Thuyết minh', docs.tm, '#22c55e']
    ].map(([lb, n, c]) => {
      const p = pct(n);
      return `<div class="catalog-doc-row"><span class="catalog-doc-name">${lb}</span><b>${n}${total ? `/${total}` : ''}</b><small>${p}%</small><div class="catalog-doc-track"><div class="catalog-doc-fill" style="width:${Math.min(100, p)}%;background:${c}"></div></div></div>`;
    }).join('');
  }
}

function paintInvestCharts() {
  syncCatalogChartsCompact();
  const wrap = $('catalogCharts');
  if (!wrap || typeof Chart === 'undefined') {
    destroyCharts();
    return;
  }
  if (document.body.classList.contains('catalog-charts-folded')) return;
  const chartRows = visibleRows.length ? visibleRows : rowsCache;
  const group = catalogInvestGroupStats(chartRows);
  const bound = catalogInvestBoundStats(chartRows);
  const pri = catalogInvestPriorityStats(chartRows);
  const area = catalogInvestAreaStats(chartRows);
  const wardStats = catalogInvestWardStats(chartRows);
  const tickColor = getComputedStyle(document.documentElement).getPropertyValue('--text-main').trim() || '#cbd5e1';

  const common = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: 4 },
    plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${ctx.parsed?.y ?? ctx.parsed}` } } }
  };

  const lCanvas = $('catalogLevelChart');
  if (lCanvas) {
    if (levelChart && levelChart.canvas === lCanvas) {
      levelChart.data.labels = group.labels.length ? group.labels : ['Chưa tải'];
      levelChart.data.datasets[0].data = group.labels.length ? group.data : [0];
      levelChart.update();
    } else {
      if (levelChart) levelChart.destroy();
      levelChart = new Chart(lCanvas.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: group.labels.length ? group.labels : ['Chưa tải'],
          datasets: [{
            data: group.labels.length ? group.data : [0],
            backgroundColor: group.labels.map((_, i) => ['#38bdf8', '#22d3ee', '#34d399', '#a3e635', '#fbbf24', '#fb923c', '#f87171', '#e879f9', '#818cf8', '#94a3b8'][i % 10]),
            borderWidth: 0,
            hoverOffset: 2
          }]
        },
        options: { ...common, cutout: '62%' }
      });
    }
  }

  const sCanvas = $('catalogStatusChart');
  if (sCanvas) {
    if (statusChart && statusChart.canvas === sCanvas) {
      statusChart.data.labels = bound.labels;
      statusChart.data.datasets[0].data = bound.data;
      statusChart.data.datasets[0].backgroundColor = bound.colors;
      statusChart.update();
    } else {
      if (statusChart) statusChart.destroy();
      statusChart = new Chart(sCanvas.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: bound.labels,
          datasets: [{ data: bound.data, backgroundColor: bound.colors, borderWidth: 0, hoverOffset: 2 }]
        },
        options: { ...common, cutout: '62%' }
      });
    }
  }

  paintCatalogSideLegends({
    status: [bound.labels, bound.data, bound.colors],
    level: [group.labels.length ? group.labels : ['Chưa tải'], group.labels.length ? group.data : [0], group.labels.map((_, i) => ['#38bdf8', '#22d3ee', '#34d399', '#a3e635', '#fbbf24', '#fb923c', '#f87171', '#e879f9', '#818cf8', '#94a3b8'][i % 10])]
  });

  const authLeg = $('catalogAuthLegend');
  if (authLeg) {
    authLeg.innerHTML = pri.labels.map((lab, i) =>
      `<div class="catalog-leg-row"><i style="background:${pri.colors[i]}"></i><span>${lab}</span><b>${pri.data[i]}</b></div>`
    ).join('');
  }
  const docsBars = $('catalogDocsBars');
  if (docsBars) {
    const sum = area.data.reduce((a, b) => a + b, 0) || 1;
    docsBars.innerHTML = area.labels.map((lab, i) => {
      const n = area.data[i] || 0;
      const pct = Math.round((n / sum) * 1000) / 10;
      return `<div class="catalog-doc-row"><span class="catalog-doc-name">${lab}</span><b>${n}</b><small>${pct}%</small><div class="catalog-doc-track"><div class="catalog-doc-fill" style="width:${Math.min(100, pct)}%;background:${area.colors[i]}"></div></div></div>`;
    }).join('');
  }

  // Top strip: mặc định cột 40 phường; trang «year» = ưu tiên (cột đơn).
  const strip = $('catalogTopStrip');
  if (strip && !strip.hidden) {
    syncTopPageUi();
    const wC = $('catalogTopWardChart');
    if (wC) {
      const ds = [{
        label: 'Dự án',
        data: wardStats.counts,
        backgroundColor: '#38bdf8',
        borderWidth: 0,
        maxBarThickness: 18,
        fullNames: wardStats.fullNames
      }];
      const opts = stackedBarOpts({
        tickColor,
        xTick: { autoSkip: false, minRotation: 45, maxRotation: 45, callback(value) { return shortWardTick(this.getLabelForValue(value)); } }
      });
      opts.plugins.tooltip.callbacks.title = (items) => {
        const i = items[0]?.dataIndex ?? 0;
        return wardStats.fullNames[i] || wardStats.labels[i] || '';
      };
      topWardChart = upsertBarChart(topWardChart, wC, wardStats.labels, ds, opts);
      try { topWardChart?.update('none'); } catch { /* */ }
    }
    const yC = $('catalogTopYearChart');
    if (yC) {
      const ds = [{
        label: 'Số dự án',
        data: pri.data,
        backgroundColor: pri.colors,
        borderWidth: 0,
        maxBarThickness: 48
      }];
      const opts = stackedBarOpts({ tickColor });
      topYearChart = upsertBarChart(topYearChart, yC, pri.labels, ds, opts);
      try { topYearChart?.update('none'); } catch { /* */ }
    }
    const note = $('catalogTopWardNote');
    if (note) {
      note.textContent = wardStats.unmatched
        ? `${wardStats.unmatched} dự án chưa gán được vào 40 phường/xã.`
        : '';
      note.hidden = topPage !== 'ward';
    }
  }
}

function paintCharts() {
  syncCatalogChartsCompact();
  const wrap = $('catalogCharts');
  if (!wrap || typeof Chart === 'undefined') {
    destroyCharts();
    return;
  }
  if (source === 'invest') {
    paintInvestCharts();
    return;
  }
  if (source !== 'plan') {
    destroyCharts();
    return;
  }
  if (document.body.classList.contains('catalog-charts-folded')) {
    return;
  }
  // Đồ án cha ngoài khoảng năm (chỉ giữ vì có ĐCCB trong kỳ) không đưa vào biểu đồ.
  const yearActive = !!(filterYearFrom || filterYearTo);
  const inScope = visibleRows.filter((r) => r.rangeHit !== false);
  const chartRows = visibleRows.length || yearActive ? inScope : rowsCache;
  const stats = catalogStatusStats(chartRows);
  const yearStats = catalogYearLevelStats(chartRows);
  const wardStats = catalogWardLevelStats(chartRows);
  const statusOrder = ['du', 'thieu', 'chi_so_tay', 'chi_ban_do'];
  const statusLabels = statusOrder.map((id) => STATUS[id].short);
  const statusTicks = ['Đủ', 'Thiếu', 'Chưa BĐ', 'Ngoài ST'];
  const statusColors = statusOrder.map((id) => STATUS[id].color);
  const statusData = statusOrder.map((id) => stats.byStatus[id] || 0);

  const levelOrder = ['QHC', 'QHPK', 'QHCT'];
  const levelLabels = ['QHC', 'QHPK', 'QHCT'];
  const levelColors = ['#38bdf8', '#f59e0b', '#a78bfa'];
  const levelData = levelOrder.map((id) => stats.byLevel[id] || 0);

  const sumEl = $('catalogChartSummary');
  if (sumEl) {
    const shown = visibleRows.length;
    const all = rowsCache.length;
    const head = shown === all
      ? `<b>${all}</b> đồ án`
      : `<b>${shown}</b>/${all} đồ án`;
    const pair = pairStatsFromPlanRows(rowsCache);
    sumEl.innerHTML = `${head} ·
      <span class="catalog-sum-ok">${pair.paired} đã pair</span> ·
      <span class="catalog-sum-muted">${pair.sheetUnpaired} sổ tay chưa pair</span> ·
      <span class="catalog-sum-info">${pair.mapUnpaired} bản đồ chưa pair</span> ·
      <span class="catalog-sum-ok">${stats.byStatus.du} đủ</span> ·
      <span class="catalog-sum-warn">${stats.byStatus.thieu} thiếu</span>`;
  }

  const noteEl = $('catalogWardNote');
  if (noteEl) {
    noteEl.textContent = wardStats.unmatched
      ? `${wardStats.unmatched} đồ án chưa gán được vào 40 phường/xã (chỉ có cấp huyện/thị xã cũ hoặc thiếu địa bàn).`
      : '';
  }
  syncChartPageUi();

  const sCanvas = $('catalogStatusChart');
  const lCanvas = $('catalogLevelChart');
  const yCanvas = $('catalogYearChart');
  const wCanvas = $('catalogWardChart');
  if (!sCanvas || !lCanvas || !yCanvas) return;

  const common = {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: 4 },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx) => ` ${ctx.label}: ${ctx.parsed?.y ?? ctx.parsed}`
        }
      }
    }
  };

  const statusOpts = {
    ...common,
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (ctx) => ` ${statusLabels[ctx.dataIndex] || ctx.label}: ${ctx.parsed.y}` } }
    },
    scales: {
      x: {
        ticks: { color: '#94a3b8', font: { size: 9 }, maxRotation: 0, minRotation: 0, autoSkip: false },
        grid: { display: false }
      },
      y: {
        beginAtZero: true,
        ticks: { color: '#94a3b8', precision: 0, font: { size: 9 } },
        grid: { color: 'rgba(148,163,184,0.12)' }
      }
    },
    onResize: (chart) => syncStatusTickFit(chart)
  };
  if (statusChart && statusChart.canvas === sCanvas && statusChart.config.type === 'bar') {
    statusChart.data.labels = statusTicks;
    statusChart.data.datasets[0].data = statusData;
    statusChart.update();
    syncStatusTickFit(statusChart);
  } else {
    if (statusChart) statusChart.destroy();
    statusChart = new Chart(sCanvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels: statusTicks,
        datasets: [{ data: statusData, backgroundColor: statusColors, borderWidth: 0, maxBarThickness: 36, categoryPercentage: 0.72, barPercentage: 0.86 }]
      },
      options: statusOpts
    });
    syncStatusTickFit(statusChart);
  }

  if (levelChart && levelChart.canvas === lCanvas) {
    levelChart.data.datasets[0].data = levelData;
    levelChart.update();
  } else {
    if (levelChart) levelChart.destroy();
    levelChart = new Chart(lCanvas.getContext('2d'), {
      type: 'doughnut',
      data: {
        labels: levelLabels,
        datasets: [{ data: levelData, backgroundColor: levelColors, borderWidth: 0, hoverOffset: 2 }]
      },
      options: { ...common, cutout: '62%' }
    });
  }

  paintCatalogSideLegends({
    status: [statusLabels, statusData, statusColors],
    level: [levelLabels, levelData, levelColors],
    docs: countPlanDocs(chartRows, { activeOnly: false })
  });
  paintStatusDetail(chartRows);
  paintDocsDetail(chartRows);

  const tickColor = getComputedStyle(document.documentElement).getPropertyValue('--text-main').trim() || '#cbd5e1';
  const yearDatasets = levelStackDatasets(yearStats);
  const yearOpts = stackedBarOpts({ tickColor });
  paintAuthorityTable(chartRows);
  paintTopStrip(yearStats, wardStats, tickColor, chartRows);

  if (chartPage === 'year' || !wCanvas) {
    if (yearChart && yearChart.canvas === yCanvas) {
      yearChart.data.labels = yearStats.labels;
      yearChart.data.datasets.forEach((ds, i) => { ds.data = yearDatasets[i].data; });
      applyChartSeriesVisibility(yearChart, { allowDccb: true });
      yearChart.update();
    } else {
      if (yearChart) yearChart.destroy();
      yearChart = new Chart(yCanvas.getContext('2d'), {
        type: 'bar',
        data: { labels: yearStats.labels, datasets: yearDatasets },
        options: yearOpts
      });
      applyChartSeriesVisibility(yearChart, { allowDccb: true });
      yearChart.update('none');
    }
  }

  if (!wCanvas || chartPage !== 'ward') {
    if (chartPage !== 'ward' && wardChart) {
      wardChart.destroy();
      wardChart = null;
    }
    syncChartLegendToggleUi();
    return;
  }

  const wardDatasets = levelStackDatasets(wardStats, { fullNames: wardStats.fullNames });
  const wardOpts = stackedBarOpts({
    tickColor,
    xTick: {
      autoSkip: false,
      minRotation: 45,
      maxRotation: 45,
      callback(value) {
        return shortWardTick(this.getLabelForValue(value));
      }
    }
  });
  wardOpts.plugins.tooltip.callbacks.title = (items) => {
    const i = items[0]?.dataIndex ?? 0;
    return wardStats.fullNames[i] || wardStats.labels[i] || '';
  };

  if (wardChart && wardChart.canvas === wCanvas) {
    wardChart.data.labels = wardStats.labels;
    wardChart.data.datasets.forEach((ds, i) => {
      ds.data = wardDatasets[i].data;
      ds.fullNames = wardStats.fullNames;
    });
    applyChartSeriesVisibility(wardChart, { allowDccb: false });
    wardChart.update();
  } else {
    if (wardChart) wardChart.destroy();
    wardChart = new Chart(wCanvas.getContext('2d'), {
      type: 'bar',
      data: { labels: wardStats.labels, datasets: wardDatasets },
      options: wardOpts
    });
    applyChartSeriesVisibility(wardChart, { allowDccb: false });
    wardChart.update('none');
  }
  syncChartLegendToggleUi();
}

async function refresh() {
  paintChrome();
  paintFilterOptions();
  await ensureData();
  paintTable();
  syncDisplayNamesFromRows();
}

async function getPlanRowsForDashboard() {
  if (!soTayItems) {
    try { await ensureSoTayItems(); } catch { /* vẫn dựng từ catalog nếu có */ }
  }
  return planRowsFromSoTay(soTayItems || [], catalogForPairing(), { areaHaOf: areaHaOfProject });
}

/**
 * Số đồ án có QĐ / QL / TM trên bảng danh mục quy hoạch (đồ án còn hiệu lực).
 * Dùng lại sổ tay + danh mục bản đồ đã nạp lúc khởi động — không gọi thêm máy chủ.
 * Danh mục bản đồ chưa có thì trả null (thông báo hiện câu chung, không số sai).
 */
export async function getPlanDocCounts() {
  if (!state.projectCatalog?.length) return null;
  const rows = await getPlanRowsForDashboard();
  const counts = countPlanDocs(rows);
  if (!(counts.total > 0)) return null;
  // File PDF chờ duyệt: cùng danh mục đã nạp, không gọi thêm máy chủ.
  const pendingFiles = countPendingDecisionFiles(state.projectCatalog);
  return Number.isInteger(pendingFiles) ? { ...counts, pendingFiles } : counts;
}

async function launchPlanDashboard(opts = {}) {
  const mod = await import('./planningDashboard.js');
  mod.registerPlanRowsProvider(getPlanRowsForDashboard);
  const planRows = source === 'plan' && rowsCache.length
    ? rowsCache
    : await getPlanRowsForDashboard();
  await mod.openPlanningDashboard({ ...opts, planRows });
}

export async function openCatalogTable(opts = {}) {
  source = opts.source === 'invest' ? 'invest' : 'plan';
  const preset = opts.filterPreset && typeof opts.filterPreset === 'object' ? opts.filterPreset : null;
  query = preset?.query != null ? String(preset.query) : '';
  filterStatus = preset?.status != null ? String(preset.status) : '';
  filterWard = preset?.ward != null ? String(preset.ward) : '';
  filterYearFrom = preset?.yearFrom != null ? String(preset.yearFrom) : '';
  filterYearTo = preset?.yearTo != null ? String(preset.yearTo) : '';
  sortKeys = [];
  expandedDccb.clear();
  chartPage = source === 'invest' ? 'ward' : 'year';
  topPage = source === 'invest' ? 'ward' : 'year';
  validityOn = preset?.validity === 'expired' ? false : true;
  const search = $('catalogSearch');
  if (search) {
    search.value = query;
    setCommittedSearch(search, query);
  }
  if (source === 'plan') {
    // Mặc định «Tất cả cấp» để hiện đủ sổ tay; chỉ lọc khi gọi kèm opts.level hoặc filterPreset.level.
    filterLevel = opts.level != null ? String(opts.level) : '';
    if (preset?.level != null) filterLevel = String(preset.level);
  } else {
    filterLevel = opts.group != null
      ? String(opts.group)
      : '';
  }
  setCatalogMode(true);
  document.body.classList.remove('catalog-charts-user-open');
  // Mặc định dock 1/4 như bảng HT toàn TP (2 chart); maximize chỉ khi bấm nút phóng.
  setBottomPanelMaximized(false);
  setBottomPanelCollapsed(false);
  document.dispatchEvent(new CustomEvent('qh:catalog-user-opened', { detail: { source } }));
  await refresh();
  if (source === 'plan') startSheetPoll();
  else stopSheetPoll();
  syncMaxBtn();
  syncCatalogChartsCompact();
  syncChartLegendToggleUi();
  // Sau khi panel dock ổn định kích thước — resize lại để nhãn năm không bị cắt lần mở đầu.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      statusChart?.resize();
      levelChart?.resize();
      yearChart?.resize();
      wardChart?.resize();
      refreshChartSeriesVisibility();
    });
  });
}

export function closeCatalogTable({ user = false } = {}) {
  if (!document.body.classList.contains('catalog-table-on')) return;
  stopSheetPoll();
  cancelSheetEdit();
  cancelCatalogLinkPick();
  closeCatalogLocal();
  closeEditPanel();
  setCatalogMode(false);
  destroyCharts();
  document.body.classList.remove(
    'catalog-charts-folded',
    'catalog-charts-user-open',
    'catalog-compact-view',
    'catalog-invest-mode',
    'catalog-plan-mode'
  );
  syncMaxBtn();
  if (user) document.dispatchEvent(new CustomEvent('qh:catalog-user-closed'));
}

function exportCsv() {
  if (!visibleRows.length) {
    showToast('Không có dòng để xuất CSV', 'info');
    return;
  }
  const name = source === 'invest' ? 'danh-muc-du-an-dau-tu.csv' : 'danh-muc-do-an-quy-hoach.csv';
  downloadCsv(name, rowsToCsv(visibleRows, source));
}

async function exportPdf() {
  const scroll = $('catalogTableScroll');
  if (!scroll || pdfBusy) return;
  if (!visibleRows.length) {
    showToast('Không có dòng để xuất PDF', 'info');
    return;
  }
  pdfBusy = true;
  try {
    await loadHtml2Pdf();
  } catch {
    pdfBusy = false;
    showToast('Không tải được thư viện xuất PDF', 'error');
    return;
  }
  const fileName = source === 'invest' ? 'Danh-muc-du-an-dau-tu.pdf' : 'Danh-muc-do-an-quy-hoach.pdf';
  const done = () => { pdfBusy = false; };
  window.html2pdf().from(scroll).set({
    margin: 8,
    filename: fileName,
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, scrollY: 0, onclone: inlineSpriteIcons },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' }
  }).save().then(done, done);
}

/** Click tên đồ án đã gán: đổi tab cấp + openProject (zoom + lô + brief). */
function onOpenLinkedProject(tenQH, level) {
  const name = String(tenQH || '').trim();
  if (!name) return;
  setLevel(catalogLinkLevelTab(level), { keepView: false });
  const ok = openProjectByName(name);
  if (!ok) {
    const zoomed = zoomToProjectBoundary(name);
    if (!zoomed) showToast('Chưa mở được đồ án (thiếu ranh hoặc chưa tải catalog)', 'info');
  }
}

async function onZoom(key) {
  if (!key) return;
  if (source === 'plan') {
    const ok = zoomToProjectBoundary(key);
    if (!ok) showToast('Chưa phóng được tới ranh (thiếu ranh hoặc chưa tải catalog)', 'info');
    return;
  }
  try {
    await focusInvest(key);
  } catch {
    showToast('Chưa phóng được tới dự án', 'info');
  }
}

/** Nút «+ ĐCCB»: mở form ĐCCB (PDF quyết định) — tách riêng khỏi Bổ sung hồ sơ QH. */
function onAddDccbClick(btn) {
  const ma = String(btn.dataset.catalogAddMa || '').trim();
  const tenQH = String(btn.dataset.catalogAddTenqh || '').trim();
  const name = String(btn.dataset.catalogAddName || tenQH || ma).trim();
  if (!ma) {
    showToast('Đồ án chưa có mã sổ tay — không mở form ĐCCB được.', 'info');
    return;
  }
  const item = (soTayItems || []).find((it) => it.ma === ma);
  closeEditPanel();
  openCatalogLocal({
    ma,
    tenQH,
    name: item?.ten || name,
    children: item?.children || []
  });
}

/** Nút «Bổ sung hồ sơ QH»: mở Đề xuất › Quy hoạch › Bổ sung, chọn sẵn đồ án của dòng. */
function onAddDataClick(btn) {
  void openSupplementForRow(btn);
}

async function openSupplementForRow(btn) {
  const tenQH = String(btn.dataset.catalogAddTenqh || '').trim();
  if (!tenQH) { showToast('Dòng này chưa gắn tên đồ án trên bản đồ — chọn đồ án trong Đề xuất › Bổ sung.', 'info'); return; }
  document.dispatchEvent(new CustomEvent(RIGHT_TAB_EVENT, { detail: { tab: 'tabAdd', open: true } }));
  const { focusHoSoSupplement } = await import('./entryFlows.js');
  focusHoSoSupplement(tenQH, { qmode: 'add' });
  showToast(`Đã mở Đề xuất › Bổ sung cho «${tenQH}».`, 'info');
}

/** Ghi quyết định ĐCCB từ form cục bộ. Bản vẽ gắn sau trên dòng sổ tay. */
async function saveLocalDecision(rec) {
  if (!planYearOf(rec.ngay)) throw new Error('Ngày ban hành cần dạng dd/mm/yyyy');
  const parent = (soTayItems || []).find((it) => it.ma === rec.ma);
  if (!parent) throw new Error('Không tìm thấy đồ án trong sổ tay');
  const adjustId = newAdjustId();
  const dccbId = nextDccbId(rec.ma, parent.children);
  const tenQH = String(rec.tenQH || '').trim();
  let approved = false;
  let pending = false;
  let serverOk = false;
  if (tenQH) {
    try {
      const out = await sendAdjustment({
        tenQH,
        title: rec.tomTat,
        pdfOnly: true,
        id: adjustId,
        soTayMa: rec.ma,
        dccbId,
        quyetDinh: rec.quyetDinh,
        ngay: rec.ngay,
        coQuan: rec.coQuan
      }, rec.pdfFile, null);
      serverOk = true;
      approved = !!out.approved;
      pending = !approved;
    } catch (err) {
      if (!isAdmin()) throw err;
      if (!/Chưa có đồ án/i.test(String(err?.message || ''))) throw err;
    }
  } else if (!isAdmin()) {
    throw new Error('Đồ án chưa gắn bản đồ — cần Admin ghi quyết định vào sổ tay');
  }
  if (serverOk && approved) {
    const remote = await loadRemoteEdits();
    if (remote) {
      soTayEdits = remote;
      writeLocalEdits(soTayEdits);
      applyEditsToBase();
    }
  }
  const already = (soTayEdits.dccb || []).some((row) => String(row?.child?.adjustId || '') === adjustId);
  if (isAdmin() && !pending && !already) {
    const next = {
      v: 1,
      saved: soTayEdits.saved || 0,
      projects: [...(soTayEdits.projects || [])],
      dccb: [...(soTayEdits.dccb || [])],
      links: [...(soTayEdits.links || [])],
      patches: [...(soTayEdits.patches || [])]
    };
    next.dccb.push({
      ma: rec.ma,
      child: {
        id: dccbId,
        loaiDong: 'dccb',
        ten: rec.tomTat,
        quyetDinh: rec.quyetDinh,
        ngay: rec.ngay,
        coQuan: rec.coQuan,
        dienTichText: '',
        danSo: '',
        ghiChu: serverOk ? 'Quyết định điều chỉnh cục bộ' : 'Quyết định điều chỉnh cục bộ — gắn PDF khi đồ án có trên bản đồ',
        adjustId
      }
    });
    await persistEdits(next);
    soTayEdits = { ...next, saved: Date.now() };
    writeLocalEdits(soTayEdits);
    applyEditsToBase();
  }
  await refresh();
  const pdfHeld = !serverOk;
  showToast(
    pending
      ? 'Đã gửi quyết định chờ duyệt. Bản vẽ gắn sau trên dòng ĐCCB.'
      : pdfHeld
        ? 'Đã ghi quyết định vào sổ tay. PDF gắn khi đồ án có trên bản đồ.'
        : 'Đã ghi quyết định điều chỉnh cục bộ. Bản vẽ gắn sau trên dòng ĐCCB.',
    pending || pdfHeld ? 'info' : 'success'
  );
}

function onAddDataClickLegacy(btn) {
  const tenQH = String(btn.dataset.catalogAddTenqh || '').trim();
  const ma = String(btn.dataset.catalogAddMa || '').trim();
  const status = String(btn.dataset.catalogAddStatus || '').trim();
  const hasBound = btn.dataset.catalogAddBound === '1';
  const level = String(btn.dataset.catalogAddLevel || '').trim();
  if (isAdmin() && status === 'chi_ban_do' && tenQH) {
    openAdoptSoTay(tenQH);
    return;
  }
  if (isAdmin() && !hasBound && ma) {
    openLinkPick(ma, level);
    return;
  }
  if (!ma) {
    showToast('Đồ án chưa có mã sổ tay — không bổ sung ĐCCB text được. File bản vẽ dùng nút Đề xuất bên phải.', 'info');
    return;
  }
  openAddDccb(ma);
}

export function initCatalogTable() {
  if (ready) return;
  ready = true;
  wireChartLegendToggle();
  // Nạp sổ tay sớm để map/panel B biết đồ án hết hiệu lực (nhóm Lưu trữ).
  void ensureSoTayItems().then(async () => {
    if (!state.projectCatalog?.length) {
      try { await loadCatalog(); } catch { /* catalog map tự tải */ }
    }
    const prev = source;
    source = 'plan';
    rowsCache = planRowsFromSoTay(soTayItems || [], catalogForPairing(), { areaHaOf: areaHaOfProject });
    syncDisplayNamesFromRows();
    source = prev;
  }).catch(() => {});
  $('btnOpenCatalogPlan')?.addEventListener('click', () => {
    void openCatalogTable({ source: 'plan' });
  });
  $('btnOpenCatalogInvest')?.addEventListener('click', () => {
    void openCatalogTable({ source: 'invest' });
  });
  bindCommitSearch($('catalogSearch'), (v) => {
    query = v;
    paintTable();
  });
  $('catalogFilter')?.addEventListener('change', (e) => {
    filterLevel = e.target.value || '';
    paintTable();
  });
  $('catalogStatusFilter')?.addEventListener('change', (e) => {
    filterStatus = e.target.value || '';
    paintTable();
  });
  $('catalogWardFilter')?.addEventListener('change', (e) => {
    filterWard = e.target.value || '';
    paintTable();
  });
  $('catalogYearFrom')?.addEventListener('change', (e) => setYearFilter('from', e.target.value || ''));
  $('catalogYearTo')?.addEventListener('change', (e) => setYearFilter('to', e.target.value || ''));
  $('catalogValidityTabs')?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-catalog-validity]');
    if (!tab || source !== 'plan') return;
    setValidityTab(tab.dataset.catalogValidity !== '0');
  });
  $('btnOpenPlanDashboard')?.addEventListener('click', () => {
    const presetFilter = source === 'plan'
      ? {
          validity: validityOn ? 'active' : 'expired',
          ward: filterWard || '',
          yearFrom: filterYearFrom || '',
          yearTo: filterYearTo || '',
          level: filterLevel || '',
          loai: ''
        }
      : undefined;
    void launchPlanDashboard({ filter: presetFilter });
  });
  document.addEventListener('qh:open-plan-dashboard', (e) => {
    void launchPlanDashboard(e.detail || {});
  });
  document.addEventListener('qh:open-catalog-plan', (e) => {
    void openCatalogTable({ source: 'plan', ...(e.detail || {}) });
  });
  $('btnCatalogToggleCharts')?.addEventListener('click', toggleCatalogChartsCompact);
  CATALOG_CHARTS_COMPACT_MQ?.addEventListener?.('change', () => syncCatalogChartsCompact());
  window.addEventListener('resize', () => syncCatalogChartsCompact());
  document.addEventListener('qh:plan-dashboard-closed', () => syncCatalogChartsCompact());
  $('btnCatalogTopPrev')?.addEventListener('click', () => setTopPage(topPage === 'ward' ? 'year' : 'ward'));
  $('btnCatalogTopNext')?.addEventListener('click', () => setTopPage(topPage === 'ward' ? 'year' : 'ward'));
  $('catalogTopDots')?.addEventListener('click', (e) => {
    const d = e.target.closest('[data-top-dot]');
    if (d) setTopPage(d.dataset.topDot);
  });
  $('btnCatalogValidityFlip')?.addEventListener('click', () => {
    if (source !== 'plan') return;
    setValidityTab(!validityOn);
  });
  $('btnCatalogFlipChart')?.addEventListener('click', () => {
    if (bDockLayoutOn) {
      // Dock: nut lat o header lat 2 trang cua dai 4/5 phai (nam & song DCCB <-> 40 phuong/xa).
      setTopPage(topPage === 'ward' ? 'year' : 'ward');
      return;
    }
    chartPage = chartPage === 'ward' ? 'year' : 'ward';
    syncChartPageUi();
    requestAnimationFrame(() => {
      paintCharts();
      if (chartPage === 'year') yearChart?.resize();
      else wardChart?.resize();
    });
  });
  $('btnCatalogAdd')?.addEventListener('click', openAddProject);
  $('btnCatalogSheetAdd')?.addEventListener('click', openSoTayAddForm);
  $('btnCatalogEditClose')?.addEventListener('click', closeEditPanel);
  $('catalogAdoptKind')?.addEventListener('change', syncAdoptKindUi);
  $('catalogEditForm')?.addEventListener('submit', (e) => { void submitEdit(e); });
  $('btnCatalogExportCsv')?.addEventListener('click', exportCsv);
  $('btnCatalogExportPdf')?.addEventListener('click', () => { void exportPdf(); });
  $('btnCatalogMax')?.addEventListener('click', () => {
    toggleBottomPanelMaximized();
    syncMaxBtn();
    syncCatalogChartsCompact();
    requestAnimationFrame(() => {
      statusChart?.resize();
      levelChart?.resize();
      yearChart?.resize();
      wardChart?.resize();
      paintCharts();
    });
  });
  new MutationObserver(() => syncBDockHeader()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  B_DOCK_DESKTOP_MQ?.addEventListener?.('change', () => syncBDockHeader());
  $('btnCatalogClose')?.addEventListener('click', () => {
    closeEditPanel();
    closeCatalogTable({ user: true });
    setBottomPanelCollapsed(true);
  });
  $('catalogTable')?.querySelector('thead')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-catalog-sort]');
    if (!btn || source !== 'plan') return;
    e.preventDefault();
    togglePlanSort(btn.dataset.catalogSort);
  });
  $('catalogTableBody')?.addEventListener('keydown', (e) => {
    if (!e.target.closest('.catalog-sheet-input')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitSheetEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelSheetEdit();
    }
  });
  $('catalogTableBody')?.addEventListener('click', (e) => {
    const dccbToggle = e.target.closest('[data-catalog-dccb-toggle]');
    if (dccbToggle) {
      e.preventDefault();
      e.stopPropagation();
      const pid = String(dccbToggle.dataset.catalogDccbToggle || '');
      if (expandedDccb.has(pid)) expandedDccb.delete(pid); else expandedDccb.add(pid);
      paintTable();
      return;
    }
    if (e.target.closest('[data-catalog-sheet-save]')) {
      void commitSheetEdit();
      return;
    }
    if (e.target.closest('[data-catalog-sheet-cancel]')) {
      cancelSheetEdit();
      return;
    }
    const sheetEdit = e.target.closest('[data-catalog-sheet-ma]');
    if (sheetEdit) {
      beginSheetEdit(sheetEdit.dataset.catalogSheetMa);
      return;
    }
    const attach = e.target.closest('[data-catalog-dccb-attach]');
    if (attach) {
      const parentId = attach.dataset.catalogDccbAttach;
      const childId = attach.dataset.catalogChild;
      const parent = visibleRows.find((r) => r.id === parentId)
        || rowsCache.find((r) => r.id === parentId);
      const child = (parent?.children || []).find((c) => String(c.id) === String(childId));
      if (!parent || !child) {
        showToast('Không tìm thấy dòng ĐCCB', 'info');
        return;
      }
      if (!isAdmin() && !state.authToken) {
        showToast('Đăng nhập Google để gắn PDF/DXF cho ĐCCB.', 'info');
        return;
      }
      void openDccbAttach(parent, child);
      return;
    }
    const edit = e.target.closest('[data-catalog-edit-ma]');
    if (edit) {
      openEditProject(edit.dataset.catalogEditMa);
      return;
    }
    const expire = e.target.closest('[data-catalog-expire-ma]');
    if (expire) {
      void setRowHieuLuc(expire.dataset.catalogExpireMa, false);
      return;
    }
    const restore = e.target.closest('[data-catalog-restore-ma]');
    if (restore) {
      void setRowHieuLuc(restore.dataset.catalogRestoreMa, true);
      return;
    }
    const qdBtn = e.target.closest('[data-catalog-qd-tenqh]');
    if (qdBtn) {
      const ok = openProjectDocByName(
        qdBtn.dataset.catalogQdTenqh,
        qdBtn.dataset.catalogQdRole || 'phe-duyet'
      );
      if (!ok) showToast('Chưa mở được quyết định (thiếu PDF hoặc đồ án trên bản đồ)', 'info');
      return;
    }
    const relink = e.target.closest('[data-catalog-relink-ma]');
    // Nút liên kết cạnh mã, hoặc Shift+click tên đã gắn → gán lại ranh.
    if (relink && (relink.classList.contains('catalog-relink-row') || e.shiftKey)) {
      if (!isAdmin()) {
        showToast('Cần đăng nhập Admin để gán lại ranh', 'info');
        return;
      }
      openLinkPick(relink.dataset.catalogRelinkMa, relink.dataset.catalogRelinkLevel, { relink: true });
      return;
    }
    const openName = e.target.closest('[data-catalog-open-name]');
    if (openName) {
      onOpenLinkedProject(openName.dataset.catalogOpenName, openName.dataset.catalogOpenLevel);
      return;
    }
    const link = e.target.closest('[data-catalog-link-ma]');
    if (link) {
      // Click tên chưa gán → pick trên map; Shift+click giữ droplist dự phòng (openLinkBound).
      if (e.shiftKey) openLinkBound(link.dataset.catalogLinkMa);
      else openLinkPick(link.dataset.catalogLinkMa, link.dataset.catalogLinkLevel);
      return;
    }
    const adopt = e.target.closest('[data-catalog-adopt-tenqh]');
    if (adopt) {
      openAdoptSoTay(adopt.dataset.catalogAdoptTenqh);
      return;
    }
    const doc = e.target.closest('[data-catalog-doc-tenqh]');
    if (doc) {
      const ok = openProjectDocByName(doc.dataset.catalogDocTenqh, doc.dataset.catalogDocRole);
      if (!ok) showToast('Chưa mở được hồ sơ (thiếu đồ án trên bản đồ)', 'info');
      return;
    }
    const addLocal = e.target.closest('.catalog-add-local');
    if (addLocal) {
      onAddDccbClick(addLocal);
      return;
    }
    const addData = e.target.closest('.catalog-add-data');
    if (addData) {
      onAddDataClick(addData);
      return;
    }
    const btn = e.target.closest('[data-catalog-zoom]');
    if (!btn) return;
    void onZoom(btn.dataset.catalogZoom);
  });
  document.addEventListener('auth:change', () => {
    if (!document.body.classList.contains('catalog-table-on')) return;
    paintChrome();
    if (source === 'plan') paintTable();
  });
  // Admin gắn/sửa ranh trục F → làm mới cột «Có/Chưa» khi bảng danh mục đang mở.
  document.addEventListener('qh:invest-data', () => {
    if (source !== 'invest' || !document.body.classList.contains('catalog-table-on')) return;
    rowsCache = investRowsFromItems(listInvestCatalogItems());
    paintTable();
  });
  document.getElementById('btnExpandBottomPanel')?.addEventListener('click', () => {
    if (document.body.classList.contains('catalog-table-on')) closeCatalogTable({ user: true });
  });
  document.getElementById('btnCollapseBottomPanel')?.addEventListener('click', () => {
    closeCatalogTable({ user: true });
  });
  setCatalogLinkPickHandler(({ ma, tenQH, project }) => {
    openResolveLink(ma, tenQH, project);
  });
  initCatalogLinkPickKeys();
  initCatalogLocal({ save: saveLocalDecision, isAdmin });
}
