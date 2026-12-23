// Giao diện Modal Dashboard thống kê hạ tầng và quy hoạch toàn TP. Huế (#planDashModal).
// Tải lười snapshot tĩnh + dữ liệu sống, vẽ biểu đồ Chart.js (dọn instance cũ trước khi vẽ lại)
// và hỗ trợ tương tác 2 chiều sang bảng danh mục B, bản đồ (sáu trục A–F).
import { escapeHtml, showToast } from './utils.js';
import { state, getPlanScenarioList } from './state.js';
import { DVHC_CITY } from './dvhcStats.js';
import { urbanizationRateHt2025 } from './doThiQd756.js';
import { qhpkCoverRows } from './qhpkCover.js';
import { ensureInvestCatalogLoaded, listInvestCatalogItems } from './investLayer.js';
import { selectWardDetail } from './uiComponents.js';
import { zoomToProjectBoundary, openProjectByName } from './projectLayer.js';
import { openLayerTab } from './overviewDemo.js';
import { NO_WARD_FILTER } from './catalogTableCore.js';
import { loadFacetCatalog, getLayers } from './facetStore.js';
import {
  DASH_DEFAULT_FILTER, computeDashboardMetrics, buildDashboardCsv
} from './planningDashboardCore.js';

const $ = (id) => document.getElementById(id);

const COLOR = {
  QHC: '#38bdf8',
  QHPK: '#fb923c',
  QHCT: '#4ade80',
  dccb: '#facc15',
  du: '#22c55e',
  thieu: '#f59e0b',
  chi_so_tay: '#94a3b8',
  chi_ban_do: '#38bdf8',
  palette: ['#38bdf8', '#fb923c', '#4ade80', '#c084fc', '#facc15', '#f87171', '#2dd4bf', '#818cf8']
};

let wired = false;
let filter = { ...DASH_DEFAULT_FILTER };
let activeTab = 'overview';
let bSubTab = 'progress';
let landTab = 'qh756';
let wardShowAll = false;
let ageListOpen = false;
let charts = {};
let staticBundlePromise = null;
let liveCoverCache = null;
let liveCoverLoading = false;
let currentPlanRows = [];
let currentInvestItems = [];
let currentHtLayers = null;
let currentArchPack = null;
let lastMetrics = null;
let planRowsProvider = null;

const AXIS_TAB = {
  overview: 'overview',
  A: 'A', B: 'B', C: 'C', D: 'D', E: 'E', F: 'F',
  progress: 'B', spatial: 'B', quality: 'B',
  invest: 'F', all: 'overview',
  axisA: 'A', axisC: 'C', axisD: 'D', axisE: 'E'
};
const AXIS_MAP = { A: 'hanhchinh', B: 'quyhoach', C: 'hatang', D: 'xahoi', E: 'kientruc', F: 'dautu' };
const AXIS_OPEN_LABEL = {
  A: 'Mở trục A trên bản đồ',
  C: 'Mở trục C trên bản đồ',
  D: 'Mở trục D trên bản đồ',
  E: 'Mở trục E trên bản đồ',
  F: 'Mở trục F trên bản đồ'
};

function fmtInt(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Math.round(Number(n)).toLocaleString('vi-VN');
}

function fmtDec(n, digits = 1) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return Number(n).toLocaleString('vi-VN', { maximumFractionDigits: digits });
}

function fmtPct(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—';
  return `${fmtDec(n, 1)}%`;
}

async function fetchJsonSafe(url) {
  try {
    const res = await fetch(url, { cache: 'default' });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

function loadStaticBundle() {
  if (!staticBundlePromise) {
    staticBundlePromise = Promise.all([
      fetchJsonSafe('./data/planning-dashboard.json'),
      fetchJsonSafe('./data/htkt/qd-108-htkt.json'),
      fetchJsonSafe('./data/chuong-trinh/qd3474-chi-tieu.json'),
      fetchJsonSafe('./data/chuong-trinh/qd1372-chuyen-tiep.json'),
      fetchJsonSafe('./data/htkt/cong-suat.json'),
      fetchJsonSafe('./data/htkt/synth.json'),
      fetchJsonSafe('./data/kien-truc/cong-trinh.json'),
      fetchJsonSafe('./data/kien-truc/quy-che.json'),
      fetchJsonSafe('./data/kien-truc/quy-che-pham-vi.json')
    ]).then(([snapshot, qd108, qd3474, qd1372, congSuat, synth, congTrinh, quyChe, quyChePhamVi]) => ({
      snapshot, qd108, qd3474, qd1372, congSuat, synth, congTrinh, quyChe, quyChePhamVi
    }));
  }
  return staticBundlePromise;
}

function destroyChart(key) {
  if (charts[key]) {
    try { charts[key].destroy(); } catch { /* đã gỡ */ }
    delete charts[key];
  }
}

function destroyAllCharts() {
  for (const key of Object.keys(charts)) destroyChart(key);
}

function resizeAllCharts() {
  requestAnimationFrame(() => {
    for (const c of Object.values(charts)) {
      try { c?.resize(); } catch { /* bỏ qua */ }
    }
    fitXaHoiWardChartWidth(charts.xahoiWard?.data?.labels?.length || 0);
  });
}

function normalizeTab(tab) {
  if (tab === 'progress' || tab === 'spatial' || tab === 'quality') {
    bSubTab = tab;
    return 'B';
  }
  return AXIS_TAB[tab] || 'overview';
}

function paneForTab(tab) {
  if (tab === 'B') return bSubTab;
  if (tab === 'F') return 'invest';
  if (tab === 'A') return 'axisA';
  if (tab === 'C') return 'axisC';
  if (tab === 'D') return 'axisD';
  if (tab === 'E') return 'axisE';
  return 'overview';
}

function syncDashChrome() {
  const onB = activeTab === 'B' || activeTab === 'overview';
  document.querySelectorAll('#pdFilters .pd-filter-b').forEach((el) => {
    el.hidden = !onB;
  });
  const chips = $('pdBChips');
  if (chips) chips.hidden = activeTab !== 'B';
  document.querySelectorAll('#pdBChips [data-pd-bsub]').forEach((btn) => {
    const on = btn.dataset.pdBsub === bSubTab;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  const tableBtn = $('pdBtnOpenTable');
  if (tableBtn) tableBtn.hidden = activeTab !== 'B';
  const axisBtn = $('pdBtnOpenAxis');
  if (axisBtn) {
    const show = !!AXIS_OPEN_LABEL[activeTab];
    axisBtn.hidden = !show;
    const span = axisBtn.querySelector('span');
    if (span && show) span.textContent = AXIS_OPEN_LABEL[activeTab];
  }
}

function setActiveTab(tab) {
  activeTab = normalizeTab(tab);
  const paneId = paneForTab(activeTab);
  const body = $('pdBody');
  if (body) {
    body.dataset.activeTab = activeTab;
    body.dataset.bSub = bSubTab;
    body.scrollTop = 0;
  }
  document.querySelectorAll('#pdTabs [data-pd-tab]').forEach((btn) => {
    const on = btn.dataset.pdTab === activeTab;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('#pdBody [data-pd-pane]').forEach((pane) => {
    pane.classList.toggle('is-active', pane.dataset.pdPane === paneId);
  });
  syncDashChrome();
  resizeAllCharts();
}

function getChartCtor() {
  return typeof window !== 'undefined' && typeof window.Chart === 'function' ? window.Chart : null;
}

/**
 * Biểu đồ «Đồ án phê duyệt theo năm & sóng điều chỉnh cục bộ»: cột chồng QHC/QHPK/QHCT + đường vàng «Lượt ĐCCB».
 * Dùng chung cho Dashboard và dải biểu đồ của danh mục trục B.
 */
export function createPlanTimelineChart(canvas, timeline, { onYearClick = null, legendDisplay = true } = {}) {
  const ChartCtor = getChartCtor();
  if (!ChartCtor || !canvas) return null;
  return new ChartCtor(canvas, {
    type: 'bar',
    data: {
      labels: timeline.map((x) => String(x.year)),
      datasets: [
        { label: 'QHC', data: timeline.map((x) => x.QHC), backgroundColor: COLOR.QHC, stack: 'plans' },
        { label: 'QHPK', data: timeline.map((x) => x.QHPK), backgroundColor: COLOR.QHPK, stack: 'plans' },
        { label: 'QHCT', data: timeline.map((x) => x.QHCT), backgroundColor: COLOR.QHCT, stack: 'plans' },
        {
          type: 'line',
          label: 'Lượt ĐCCB',
          data: timeline.map((x) => x.dccb + x.dinhChinh),
          borderColor: COLOR.dccb,
          backgroundColor: COLOR.dccb,
          borderWidth: 2,
          pointRadius: 2.5,
          tension: 0.25,
          yAxisID: 'y'
        }
      ]
    },
    options: baseChartOpts({
      onClick: (_evt, els) => {
        if (!els?.length) return;
        const yr = timeline[els[0].index]?.year;
        if (!yr) return;
        if (typeof onYearClick === 'function') onYearClick(yr);
      },
      scales: {
        x: { stacked: true, ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { display: false } },
        y: { stacked: true, beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } }
      },
      plugins: {
        legend: {
          display: !!legendDisplay,
          labels: { color: '#cbd5e1', font: { size: 11 }, boxWidth: 11, padding: 10 }
        }
      }
    })
});
}


/** Khối «Rà soát tuổi đồ án» (thanh <3, 3–5, 5–10, >10 năm, Chưa rõ) — dùng chung Dashboard và cột trái danh mục B. */
export function planAgeBarsHtml(age) {
  return age.buckets.map((b) => `
    <div class="pd-age-row ${b.overFive ? 'is-warn' : ''}">
      <span class="pd-age-lbl">${escapeHtml(b.label)}</span>
      <div class="pd-bar-track"><div class="pd-bar-fill" style="width:${Math.min(100, b.pct)}%"></div></div>
      <span class="pd-age-num">${fmtInt(b.count)} <small>(${fmtPct(b.pct)})</small></span>
    </div>
  `).join('');;
}

function baseChartOpts(extra = {}) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 220 },
    plugins: {
      legend: {
        labels: { color: '#cbd5e1', font: { size: 11 }, boxWidth: 11, padding: 10 }
      },
      tooltip: {
        backgroundColor: 'rgba(15, 23, 42, 0.96)',
        borderColor: 'rgba(148, 163, 184, 0.3)',
        borderWidth: 1,
        titleColor: '#f8fafc',
        bodyColor: '#e2e8f0'
      },
      ...(extra.plugins || {})
    },
    ...extra
  };
}

function populateFilterOptions(meta) {
  const wardSel = $('pdFilterWard');
  if (wardSel && wardSel.options.length <= 2) {
    const opts = ['<option value="">Toàn thành phố (40 ĐVHC)</option>'];
    opts.push(`<option value="${NO_WARD_FILTER}">Chưa gán phường / xã</option>`);
    for (const w of meta.wardOptions || []) {
      opts.push(`<option value="${escapeHtml(w)}">${escapeHtml(w)}</option>`);
    }
    wardSel.innerHTML = opts.join('');
  }

  const years = meta.yearOptions || [];
  const fillYear = (sel, placeholder) => {
    if (!sel) return;
    const prev = sel.value;
    const opts = [`<option value="">${placeholder}</option>`];
    for (const y of years) opts.push(`<option value="${y}">${y}</option>`);
    sel.innerHTML = opts.join('');
    sel.value = prev;
  };
  if ($('pdFilterYearFrom')?.options.length <= 1) {
    fillYear($('pdFilterYearFrom'), 'Từ năm');
    fillYear($('pdFilterYearTo'), 'Đến năm');
  }

  if ($('pdFilterValidity')) $('pdFilterValidity').value = filter.validity;
  if ($('pdFilterWard')) $('pdFilterWard').value = filter.ward;
  if ($('pdFilterYearFrom')) $('pdFilterYearFrom').value = filter.yearFrom;
  if ($('pdFilterYearTo')) $('pdFilterYearTo').value = filter.yearTo;
  if ($('pdFilterLevel')) $('pdFilterLevel').value = filter.level;
  if ($('pdFilterLoai')) $('pdFilterLoai').value = filter.loai;

  const zoomWardBtn = $('pdBtnZoomWard');
  if (zoomWardBtn) {
    const canZoom = !!filter.ward && filter.ward !== NO_WARD_FILTER;
    zoomWardBtn.hidden = !canZoom;
  }
}

function drillToCatalog(preset = {}) {
  closePlanningDashboard();
  const detail = {
    source: 'plan',
    filterPreset: {
      validity: filter.validity,
      ward: filter.ward,
      yearFrom: filter.yearFrom,
      yearTo: filter.yearTo,
      level: filter.level,
      status: '',
      query: '',
      ...preset
    }
  };
  document.dispatchEvent(new CustomEvent('qh:open-catalog-plan', { detail }));
}

function drillToWardOnMap(wardName) {
  if (!wardName || wardName === NO_WARD_FILTER) return;
  closePlanningDashboard();
  openLayerTab({ main: 'hanhchinh' });
  selectWardDetail(wardName, { fitView: true });
}

function drillToInvestGroup(groupId) {
  closePlanningDashboard();
  openLayerTab({ main: 'dautu', dt: groupId || 'all' });
}

function kpiCardsHtml(cards) {
  return cards.map((c) => `
    <button type="button" class="pd-kpi ${c.cls}" ${c.action ? `data-pd-kpi="${c.action}"` : 'disabled'} title="${escapeHtml(`${c.label}: ${c.value} — ${c.sub} (${c.foot})`)}">
      <div class="pd-kpi-top">
        <span class="pd-kpi-label">${escapeHtml(c.label)}</span>
        <strong class="pd-kpi-val">${escapeHtml(c.value)}</strong>
      </div>
      <span class="pd-kpi-sub">${escapeHtml(c.sub)}</span>
      <span class="pd-kpi-foot">${escapeHtml(c.foot)}</span>
    </button>
  `).join('');
}

function renderKpi(m) {
  const host = $('pdKpiGrid');
  if (!host) return;
  if (activeTab === 'overview') {
    const ov = m.overview || {};
    host.innerHTML = kpiCardsHtml(['A', 'B', 'C', 'D', 'E', 'F'].map((id, i) => {
      const row = ov[id] || {};
      const cls = ['pd-kpi-cyan', 'pd-kpi-yellow', 'pd-kpi-orange', 'pd-kpi-green', 'pd-kpi-purple', 'pd-kpi-teal'][i];
      const value = row.value == null ? '—' : (id === 'A' ? fmtPct(row.value) : fmtInt(row.value));
      return {
        cls,
        label: row.label || id,
        value,
        sub: row.unit || '',
        foot: row.sub || '',
        action: `tab-${id}`
      };
    }));
    return;
  }
  if (activeTab === 'A') {
    const a = m.axisA || {};
    host.innerHTML = kpiCardsHtml([
      { cls: 'pd-kpi-cyan', label: 'Đơn vị hành chính', value: fmtInt(a.wardCount), sub: '40 phường / xã hiện hành', foot: 'Bấm mở trục A', action: 'open-A' },
      { cls: 'pd-kpi-yellow', label: 'Dân số', value: a.pop != null ? fmtInt(a.pop) : '—', sub: 'Dân số khống chế 2025', foot: a.km2 != null ? `${fmtDec(a.km2, 2)} km²` : '—', action: 'open-A' },
      { cls: 'pd-kpi-orange', label: 'Diện tích', value: a.km2 != null ? `${fmtDec(a.km2, 1)} km²` : '—', sub: 'Diện tích chính thức', foot: 'Lọc theo phường nếu đang chọn', action: 'open-A' },
      { cls: 'pd-kpi-green', label: 'Đô thị hóa 2025', value: a.urbanPct != null ? fmtPct(a.urbanPct) : '—', sub: a.urbanPop != null ? `${fmtInt(a.urbanPop)} người đô thị` : (filter.ward ? 'Tỷ lệ toàn thành phố' : 'QĐ 614'), foot: filter.ward ? 'Không tách theo phường' : 'Tỷ lệ hiện trạng', action: 'open-A' },
      { cls: 'pd-kpi-purple', label: 'Đô thị QĐ 614', value: fmtInt(a.urbansHt), sub: 'Hiện trạng, không kể toàn TP', foot: 'Bấm mở trục A', action: 'open-A' },
      { cls: 'pd-kpi-teal', label: 'Đô thị QĐ 756', value: fmtInt(a.urbansQh), sub: 'Sau năm 2030', foot: 'Bấm mở trục A', action: 'open-A' }
    ]);
    return;
  }
  if (activeTab === 'C') {
    const c = m.axisC || {};
    host.innerHTML = kpiCardsHtml([
      { cls: 'pd-kpi-cyan', label: 'Tổng lớp HTKT', value: c.totalLayers != null ? fmtInt(c.totalLayers) : '—', sub: c.source === 'catalog' ? 'Catalog chuyên ngành' : (c.source === 'snapshot' ? 'Snapshot dashboard' : 'Chưa nạp'), foot: 'Bảy ngành, không gồm SDĐ', action: 'open-C' },
      { cls: 'pd-kpi-yellow', label: 'Lớp hiện trạng', value: c.ht != null ? fmtInt(c.ht) : '—', sub: 'kind hiện trạng', foot: 'Bấm mở trục C', action: 'open-C' },
      { cls: 'pd-kpi-orange', label: 'Lớp quy hoạch', value: c.qh != null ? fmtInt(c.qh) : '—', sub: 'kind quy hoạch', foot: 'Bấm mở trục C', action: 'open-C' },
      { cls: 'pd-kpi-green', label: 'Ngành có lớp', value: c.sectorsWithLayers != null ? fmtInt(c.sectorsWithLayers) : '—', sub: 'Trên 7 ngành', foot: c.wardNote || 'Toàn thành phố', action: 'open-C' },
      { cls: 'pd-kpi-purple', label: 'Trần QĐ 108 đã chốt', value: `${fmtInt(c.setCeilings)}/${fmtInt(c.ceilingTotal)}`, sub: 'Cấp nước và cấp điện', foot: 'Ô trống không tính là đạt', action: 'open-C' },
      { cls: 'pd-kpi-teal', label: 'Công suất đồ án', value: c.congSuatTotal ? `${fmtInt(c.congSuatFilled)}/${fmtInt(c.congSuatTotal)}` : '—', sub: 'Dòng có số trong cong-suat.json', foot: 'QĐ 108', action: 'open-C' }
    ]);
    return;
  }
  if (activeTab === 'D') {
    const d = m.axisD || {};
    host.innerHTML = kpiCardsHtml([
      { cls: 'pd-kpi-cyan', label: 'Điểm đã duyệt', value: d.approved != null ? fmtInt(d.approved) : '—', sub: 'TrangThai TRUE', foot: d.ready ? 'Hiện trạng HTXH' : 'Chưa nạp điểm', action: 'open-D' },
      { cls: 'pd-kpi-yellow', label: 'Điểm đề xuất', value: d.pending != null ? fmtInt(d.pending) : '—', sub: 'TrangThai FALSE', foot: 'Vẫn hiện trên bản đồ', action: 'open-D' },
      { cls: 'pd-kpi-orange', label: 'Điểm quy hoạch', value: d.planCount != null ? fmtInt(d.planCount) : '—', sub: 'Kịch bản QH', foot: 'Gồm hiện trạng giữ lại', action: 'open-D' },
      { cls: 'pd-kpi-green', label: 'Loại có dữ liệu', value: d.typesWithData != null ? fmtInt(d.typesWithData) : '—', sub: 'Theo nhóm công trình', foot: 'Bấm mở trục D', action: 'open-D' },
      { cls: 'pd-kpi-purple', label: 'Tổng điểm HT', value: d.htCount != null ? fmtInt(d.htCount) : '—', sub: 'Đã duyệt + đề xuất', foot: 'Không gồm chung cư F', action: 'open-D' },
      { cls: 'pd-kpi-teal', label: 'Tổng điểm QH', value: d.qhCount != null ? fmtInt(d.qhCount) : '—', sub: 'Kịch bản quy hoạch', foot: 'Bấm mở trục D', action: 'open-D' }
    ]);
    return;
  }
  if (activeTab === 'E') {
    const e = m.axisE || {};
    host.innerHTML = kpiCardsHtml([
      { cls: 'pd-kpi-cyan', label: 'Công trình giá trị', value: e.total != null ? fmtInt(e.total) : '—', sub: 'QĐ 1152/QĐ-UBND', foot: 'Bấm mở trục E', action: 'open-E' },
      { cls: 'pd-kpi-yellow', label: 'Nhóm A', value: e.groupA != null ? fmtInt(e.groupA) : '—', sub: 'Cơ quan nhà nước', foot: 'Danh mục Pháp', action: 'open-E' },
      { cls: 'pd-kpi-orange', label: 'Nhóm B', value: e.groupB != null ? fmtInt(e.groupB) : '—', sub: 'Tổ chức', foot: 'Danh mục Pháp', action: 'open-E' },
      { cls: 'pd-kpi-green', label: 'Phường / xã', value: e.wardCount != null ? fmtInt(e.wardCount) : '—', sub: 'Có công trình', foot: 'Bấm mở trục E', action: 'open-E' },
      { cls: 'pd-kpi-purple', label: 'Quy chế kiến trúc', value: e.quyCheCount != null ? fmtInt(e.quyCheCount) : '—', sub: 'Quy chế đã ghi danh mục', foot: 'Không tải PDF trên dashboard', action: 'open-E' },
      { cls: 'pd-kpi-teal', label: 'Vùng phạm vi', value: e.phamViCount != null ? fmtInt(e.phamViCount) : '—', sub: 'PV01–PV24', foot: 'QĐ 131/2026', action: 'open-E' }
    ]);
    return;
  }
  if (activeTab === 'F') {
    const inv = m.kpi?.invest || {};
    host.innerHTML = kpiCardsHtml([
      { cls: 'pd-kpi-teal', label: 'Dự án đầu tư', value: inv.total > 0 ? fmtInt(inv.total) : '—', sub: inv.total > 0 ? `Có ranh: ${fmtInt(inv.withBoundary)} (${fmtPct(inv.boundaryPct)})` : 'Chưa nạp danh mục F', foot: 'Bấm mở Trục F trên bản đồ', action: 'open-invest' },
      { cls: 'pd-kpi-green', label: 'Có ranh bản đồ', value: inv.total > 0 ? fmtInt(inv.withBoundary) : '—', sub: inv.boundaryPct != null ? fmtPct(inv.boundaryPct) : '—', foot: 'Trục F', action: 'open-invest' },
      { cls: 'pd-kpi-orange', label: 'Chưa có ranh', value: inv.total > 0 ? fmtInt((inv.total || 0) - (inv.withBoundary || 0)) : '—', sub: 'Cần gắn ranh', foot: 'Trục F', action: 'open-invest' },
      { cls: 'pd-kpi-cyan', label: 'Diện tích có số', value: inv.areaWithValue > 0 ? `${fmtInt(inv.totalAreaHa)} ha` : '—', sub: `${fmtInt(inv.areaWithValue)} dự án`, foot: 'Tổng ha', action: 'open-invest' },
      { cls: 'pd-kpi-yellow', label: 'Nhóm dự án', value: fmtInt((m.invest?.groups || []).filter((g) => g.total > 0).length), sub: 'Nhóm có dự án', foot: '20 nhóm chi tiết', action: 'open-invest' },
      { cls: 'pd-kpi-purple', label: 'Tỷ lệ có ranh', value: inv.boundaryPct != null ? fmtPct(inv.boundaryPct) : '—', sub: 'Trên tổng dự án', foot: 'Bấm mở Trục F', action: 'open-invest' }
    ]);
    return;
  }
  const k = m.kpi;
  const gisReady = (state.projectCatalog || []).length > 0 || k.gis.mappedCount > 0 || k.docs.qd > 0;
  const cards = [
    {
      cls: 'pd-kpi-cyan',
      label: 'Tổng đồ án quy hoạch',
      value: fmtInt(k.plans.total),
      sub: `QHC ${fmtInt(k.plans.byLevel.QHC)} · QHPK ${fmtInt(k.plans.byLevel.QHPK)} · QHCT ${fmtInt(k.plans.byLevel.QHCT)}`,
      foot: m.meta.expiredRawPlans > 0 ? `Hết hiệu lực toàn TP: ${fmtInt(m.meta.expiredRawPlans)}` : 'Bấm để mở bảng danh mục B',
      action: 'open-table'
    },
    {
      cls: 'pd-kpi-yellow',
      label: 'Điều chỉnh cục bộ & đính chính',
      value: fmtInt(k.adjustments.total),
      sub: `ĐCCB ${fmtInt(k.adjustments.dccb)} · Đính chính ${fmtInt(k.adjustments.dinhChinh)}`,
      foot: `${fmtInt(k.adjustments.plansWithAdjust)} đồ án từng điều chỉnh (${fmtPct(k.adjustments.adjustedRatePct)})`,
      action: 'open-table'
    },
    {
      cls: 'pd-kpi-orange',
      label: 'Quy mô diện tích & dân số',
      value: k.scale.areaWithValue ? `${fmtInt(k.scale.totalAreaHa)} ha` : '—',
      sub: `${fmtInt(k.scale.areaWithValue)}/${fmtInt(k.scale.areaTotal)} đồ án có diện tích`,
      foot: `Dân số 2025: ${fmtInt(k.scale.cityPop)} · QĐ 108 (2030: 1,50 tr · 2045: 1,85 tr)`,
      action: ''
    },
    {
      cls: 'pd-kpi-green',
      label: 'Tỷ lệ số hóa bản đồ GIS',
      value: gisReady ? fmtPct(k.gis.mappedRatePct) : '—',
      sub: gisReady ? `${fmtInt(k.gis.mappedCount)}/${fmtInt(k.gis.totalForRate)} đồ án ghép ranh` : 'Chưa tải danh mục GIS bản đồ',
      foot: gisReady ? `Có ranh bản đồ: ${fmtInt(k.gis.withBoundaryCount)} · Có lớp: ${fmtInt(k.gis.withLayersCount)}` : 'Số liệu tự cập nhật khi có kết nối danh mục GIS',
      action: 'status-ok'
    },
    {
      cls: 'pd-kpi-purple',
      label: 'Độ đầy đủ hồ sơ pháp lý',
      value: gisReady ? fmtPct(k.docs.allThreePct) : '—',
      sub: gisReady ? `QĐ ${fmtInt(k.docs.qd)} · QL ${fmtInt(k.docs.ql)} · TM ${fmtInt(k.docs.tm)}` : 'Chưa tải kho hồ sơ văn bản',
      foot: gisReady ? `Đủ cả 3 bộ văn bản: ${fmtInt(k.docs.allThree)} đồ án` : 'Số liệu QĐ/QL/TM lấy từ kho hồ sơ pháp lý',
      action: 'status-thieu'
    },
    {
      cls: 'pd-kpi-teal',
      label: 'Dự án đầu tư liên kết (Trục F)',
      value: k.invest.total > 0 ? fmtInt(k.invest.total) : '—',
      sub: k.invest.total > 0 ? `Có ranh: ${fmtInt(k.invest.withBoundary)} (${fmtPct(k.invest.boundaryPct)})` : 'Chưa nạp danh mục F',
      foot: k.invest.areaWithValue > 0 ? `Tổng diện tích: ${fmtInt(k.invest.totalAreaHa)} ha (${fmtInt(k.invest.areaWithValue)} DA)` : 'Bấm mở Trục F trên bản đồ',
      action: 'open-invest'
    }
  ];

  host.innerHTML = kpiCardsHtml(cards);
}

function renderBlock2(m) {
  const ChartCtor = getChartCtor();
  const { timeline, authorities, byLoai, age, topDccb } = m.progress;

  // 2.1 Biểu đồ kết hợp theo năm + đường ĐCCB
  destroyChart('timeline');
  const tlCanvas = $('pdChartTimeline');
  if (tlCanvas) {
    const c = createPlanTimelineChart(tlCanvas, timeline, {
      onYearClick: (yr) => drillToCatalog({ yearFrom: String(yr), yearTo: String(yr) })
    });
    if (c) charts.timeline = c;
  }

  // 2.2 Doughnut Loại quy hoạch
  destroyChart('loai');
  const loaiCanvas = $('pdChartLoai');
  if (ChartCtor && loaiCanvas) {
    charts.loai = new ChartCtor(loaiCanvas, {
      type: 'doughnut',
      data: {
        labels: byLoai.map((x) => x.label),
        datasets: [{
          data: byLoai.map((x) => x.count),
          backgroundColor: byLoai.map((_, i) => COLOR.palette[i % COLOR.palette.length]),
          borderColor: '#0f172a',
          borderWidth: 2
        }]
      },
      options: baseChartOpts({
        cutout: '58%',
        onClick: (_evt, els) => {
          if (!els?.length) return;
          const label = byLoai[els[0].index]?.label;
          if (!label || label === 'Chưa phân loại') return;
          filter.loai = filter.loai === label ? '' : label;
          renderAll();
        },
        plugins: { legend: { display: false } }
      })
    });
  }
  const loaiList = $('pdLoaiList');
  if (loaiList) {
    loaiList.innerHTML = byLoai.map((x, i) => `
      <button type="button" class="pd-mini-row ${filter.loai === x.label ? 'is-on' : ''}" data-pd-loai="${escapeHtml(x.label)}">
        <span class="pd-dot" style="background:${COLOR.palette[i % COLOR.palette.length]}"></span>
        <span class="pd-mini-name">${escapeHtml(x.label)}</span>
        <span class="pd-mini-val">${fmtInt(x.count)} (${fmtPct(x.pct)})</span>
      </button>
    `).join('');
  }

  // 2.3 Cơ quan phê duyệt (top 10)
  destroyChart('authority');
  const authCanvas = $('pdChartAuthority');
  const topAuth = authorities.slice(0, 10);
  if (ChartCtor && authCanvas) {
    charts.authority = new ChartCtor(authCanvas, {
      type: 'bar',
      data: {
        labels: topAuth.map((x) => x.name),
        datasets: [
          { label: 'QHC', data: topAuth.map((x) => x.QHC), backgroundColor: COLOR.QHC, stack: 'a' },
          { label: 'QHPK', data: topAuth.map((x) => x.QHPK), backgroundColor: COLOR.QHPK, stack: 'a' },
          { label: 'QHCT', data: topAuth.map((x) => x.QHCT), backgroundColor: COLOR.QHCT, stack: 'a' }
        ]
      },
      options: baseChartOpts({
        indexAxis: 'y',
        scales: {
          x: { stacked: true, beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } },
          y: { stacked: true, ticks: { color: '#cbd5e1', font: { size: 11 } }, grid: { display: false } }
        }
      })
    });
  }

  // 2.4 Tuổi đồ án & Top 10 ĐCCB
  const ageHead = $('pdAgeHeadline');
  if (ageHead) {
    const known = age.knownDateCount ?? age.knownYearCount;
    const unknown = age.unknownDateCount || 0;
    if (known > 0 || unknown > 0) {
      const unknownBit = unknown > 0 ? ` · chưa rõ ngày: ${fmtInt(unknown)}` : '';
      ageHead.innerHTML = `<button type="button" class="pd-age-link" id="pdAgeListToggle" aria-expanded="${ageListOpen ? 'true' : 'false'}">Quá 5 năm (cần rà soát): <b>${fmtInt(age.overFiveCount)}</b>/${fmtInt(known)} đồ án (${fmtPct(age.overFivePct)})</button>${unknownBit}`;
    } else {
      ageHead.textContent = 'Chưa có dữ liệu ngày phê duyệt';
    }
  }
  const ageList = $('pdAgeList');
  if (ageList) {
    const plans = Array.isArray(age.overFivePlans) ? age.overFivePlans : [];
    ageList.hidden = !ageListOpen;
    if (!plans.length) {
      ageList.innerHTML = '<p class="pd-empty">Không có đồ án quá 5 năm trong phạm vi lọc.</p>';
    } else {
      ageList.innerHTML = `
        <div class="pd-age-list-head">Tên đồ án · năm duyệt (${fmtInt(plans.length)})</div>
        <ul class="pd-age-list-ul">
          ${plans.map((p) => `
            <li>
              <span class="pd-age-list-name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
              <span class="pd-age-list-year">${p.year || '—'}</span>
            </li>
          `).join('')}
        </ul>
      `;
    }
  }
  const ageBars = $('pdAgeBars');
  if (ageBars) {
    ageBars.innerHTML = planAgeBarsHtml(age);
  }

  const dccbBody = $('pdTopDccbTable')?.querySelector('tbody');
  if (dccbBody) {
    if (!topDccb.length) {
      dccbBody.innerHTML = '<tr><td colspan="5" class="pd-empty">Không có đồ án nào phát sinh ĐCCB trong phạm vi lọc.</td></tr>';
    } else {
      dccbBody.innerHTML = topDccb.map((it, idx) => `
        <tr class="pd-row-click" data-pd-plan-ma="${escapeHtml(it.maDoAn)}" data-pd-plan-zoom="${escapeHtml(it.zoomKey)}" data-pd-plan-name="${escapeHtml(it.name)}">
          <td>${idx + 1}</td>
          <td title="${escapeHtml(it.name)}">${escapeHtml(it.name)}</td>
          <td><span class="pd-lv pd-lv-${escapeHtml(it.level.toLowerCase())}">${escapeHtml(it.level || '—')}</span></td>
          <td>${it.year || '—'}</td>
          <td class="num"><b>${fmtInt(it.totalChildren)}</b></td>
        </tr>
      `).join('');
    }
  }
}

function renderBlock3(m) {
  const ChartCtor = getChartCtor();
  const { wards, unassignedCount, qhpkCover, landUse } = m.spatial;

  const btnTop = $('pdWardModeTop');
  const btnAll = $('pdWardModeAll');
  const btnUn = $('pdWardUnassignedBtn');
  if (btnTop) btnTop.classList.toggle('is-on', !wardShowAll);
  if (btnAll) btnAll.classList.toggle('is-on', wardShowAll);
  if (btnUn) {
    btnUn.textContent = `Chưa gán: ${fmtInt(unassignedCount)}`;
    btnUn.classList.toggle('is-on', filter.ward === NO_WARD_FILTER);
  }

  // 3.1 Biểu đồ 40 phường / xã
  const list = wardShowAll ? wards : wards.slice(0, 15);
  const wardBox = $('pdWardChartBox');
  if (wardBox) wardBox.style.height = wardShowAll ? `${Math.max(760, list.length * 21 + 48)}px` : '100%';

  destroyChart('wards');
  const wardCanvas = $('pdChartWards');
  if (ChartCtor && wardCanvas) {
    charts.wards = new ChartCtor(wardCanvas, {
      type: 'bar',
      data: {
        labels: list.map((w) => w.short),
        datasets: [
          { label: 'QHC', data: list.map((w) => w.QHC), backgroundColor: COLOR.QHC, stack: 'w' },
          { label: 'QHPK', data: list.map((w) => w.QHPK), backgroundColor: COLOR.QHPK, stack: 'w' },
          { label: 'QHCT', data: list.map((w) => w.QHCT), backgroundColor: COLOR.QHCT, stack: 'w' }
        ]
      },
      options: baseChartOpts({
        indexAxis: 'y',
        onClick: (_evt, els) => {
          if (!els?.length) return;
          const target = list[els[0].index];
          if (!target) return;
          filter.ward = filter.ward === target.name ? '' : target.name;
          renderAll();
        },
        scales: {
          x: { stacked: true, beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } },
          y: { stacked: true, ticks: { color: '#e2e8f0', font: { size: 11 } }, grid: { display: false } }
        }
      })
    });
  }

  // 3.2 Cơ cấu sử dụng đất (QHTP 756 | QHC 108)
  document.querySelectorAll('[data-pd-land]').forEach((b) => {
    b.classList.toggle('is-on', b.dataset.pdLand === landTab);
  });
  const landData = landUse ? landUse[landTab] : null;
  const landMeta = $('pdLandMeta');
  if (landMeta) {
    if (!landData) {
      landMeta.textContent = 'Thiếu snapshot';
    } else if (landTab === 'qhc108') {
      landMeta.textContent = `${fmtInt(landData.totalLandHa)} ha đất liền · ${fmtInt(landData.waterSeaHa)} ha biển`;
    } else {
      landMeta.textContent = `${fmtInt(landData.totalHa)} ha · ${fmtInt(landData.groups.length)} mã`;
    }
  }

  destroyChart('land');
  const landCanvas = $('pdChartLand');
  const topLand = landData ? landData.groups.slice(0, 8) : [];
  if (ChartCtor && landCanvas && topLand.length) {
    charts.land = new ChartCtor(landCanvas, {
      type: 'bar',
      data: {
        labels: topLand.map((g) => g.name.length > 24 ? `${g.name.slice(0, 23)}…` : g.name),
        datasets: [{
          label: 'Diện tích (ha)',
          data: topLand.map((g) => g.ha),
          backgroundColor: topLand.map((_, i) => COLOR.palette[i % COLOR.palette.length])
        }]
      },
      options: baseChartOpts({
        indexAxis: 'y',
        plugins: { legend: { display: false } },
        scales: {
          x: { beginAtZero: true, ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { color: 'rgba(148,163,184,0.12)' } },
          y: { ticks: { color: '#cbd5e1', font: { size: 10 } }, grid: { display: false } }
        }
      })
    });
  }

  const landTbody = $('pdLandTable')?.querySelector('tbody');
  if (landTbody) {
    if (!topLand.length) {
      landTbody.innerHTML = '<tr><td colspan="4" class="pd-empty">—</td></tr>';
    } else {
      landTbody.innerHTML = landData.groups.slice(0, 12).map((g) => `
        <tr>
          <td><code>${escapeHtml(g.tt16Key || g.code)}</code></td>
          <td>${escapeHtml(g.name)}</td>
          <td class="num">${fmtInt(g.ha)}</td>
          <td class="num">${fmtPct(g.pct)}</td>
        </tr>
      `).join('');
    }
  }

  // 3.3 Bảng phủ kín QHPK theo đô thị
  const coverStatus = $('pdQhpkCoverStatus');
  const coverBody = $('pdQhpkCoverTable')?.querySelector('tbody');
  if (coverStatus) {
    if (liveCoverCache) {
      coverStatus.textContent = `Đã hợp nhất ranh hình học ${fmtInt(liveCoverCache.qhpkCount)} đồ án QHPK (phần chồng lấn tính 1 lần)`;
    } else if (liveCoverLoading) {
      coverStatus.textContent = 'Đang tính tỷ lệ phủ kín hình học từ ranh QHPK…';
    } else {
      coverStatus.textContent = 'Hiển thị phạm vi QHC & số QHPK theo Sổ tay (chưa có ranh GIS để tính % hình học)';
    }
  }
  if (coverBody) {
    if (!qhpkCover.length) {
      coverBody.innerHTML = '<tr><td colspan="6" class="pd-empty">Chưa có dữ liệu phạm vi đô thị QHC.</td></tr>';
    } else {
      coverBody.innerHTML = qhpkCover.map((r) => {
        const pct = r.ratioPct;
        const pad = r.depth ? `style="padding-left:${10 + r.depth * 14}px"` : '';
        const note = r.overlapNote || (pct != null && pct > 100 ? '(chồng lấn ranh)' : '');
        const barHtml = pct != null
          ? `<div class="pd-cover-bar"><div class="pd-bar-track"><div class="pd-bar-fill pd-bar-cyan" style="width:${Math.min(100, pct)}%"></div></div><span>${fmtPct(pct)}${note ? ` <small class="pd-cover-note">${escapeHtml(note)}</small>` : ''}</span></div>`
          : '<span class="pd-muted">—</span>';
        return `
          <tr class="${r.depth === 0 ? 'pd-cover-top' : ''}${r.exceeds100 ? ' pd-cover-over' : ''}">
            <td ${pad}>${escapeHtml(r.label)}</td>
            <td class="num">${fmtInt(r.totalHa)}</td>
            <td class="num">${r.coveredHa != null ? fmtInt(r.coveredHa) : '—'}</td>
            <td class="pd-bar-col">${barHtml}</td>
            <td class="num">${r.gisProjects != null ? fmtInt(r.gisProjects) : '—'}</td>
            <td class="num">${fmtInt(r.soTayProjects)}</td>
          </tr>
        `;
      }).join('');
    }
  }
}

function renderBlock4(m) {
  const ChartCtor = getChartCtor();
  const { reconcile, docsMatrix } = m.quality;

  // 4.1 Đối soát Sổ tay <-> Bản đồ
  destroyChart('reconcile');
  const recCanvas = $('pdChartReconcile');
  if (ChartCtor && recCanvas) {
    charts.reconcile = new ChartCtor(recCanvas, {
      type: 'doughnut',
      data: {
        labels: reconcile.map((x) => x.label),
        datasets: [{
          data: reconcile.map((x) => x.count),
          backgroundColor: reconcile.map((x) => COLOR[x.key] || '#64748b'),
          borderColor: '#0f172a',
          borderWidth: 2
        }]
      },
      options: baseChartOpts({
        cutout: '56%',
        onClick: (_evt, els) => {
          if (!els?.length) return;
          const st = reconcile[els[0].index]?.key;
          if (st) drillToCatalog({ status: st });
        },
        plugins: { legend: { display: false } }
      })
    });
  }
  const recList = $('pdReconcileList');
  if (recList) {
    recList.innerHTML = reconcile.map((x) => `
      <button type="button" class="pd-mini-row" data-pd-status="${escapeHtml(x.key)}">
        <span class="pd-dot" style="background:${COLOR[x.key] || '#64748b'}"></span>
        <span class="pd-mini-name">${escapeHtml(x.label)}</span>
        <span class="pd-mini-val">${fmtInt(x.count)} (${fmtPct(x.pct)})</span>
      </button>
    `).join('');
  }

  // 4.2 Ma trận QĐ / QL / TM theo cấp
  const docBox = $('pdDocsMatrix');
  if (docBox) {
    docBox.innerHTML = docsMatrix.map((row) => `
      <div class="pd-doc-group">
        <div class="pd-doc-head">
          <span class="pd-lv pd-lv-${row.level.toLowerCase()}">${row.level}</span>
          <span>${fmtInt(row.total)} đồ án · Đủ 3 bộ: <b>${fmtInt(row.allThree)} (${fmtPct(row.allThreePct)})</b></span>
        </div>
        ${[
          ['QĐ phê duyệt', row.qd, row.qdPct, 'pd-bar-cyan'],
          ['Quy định quản lý', row.ql, row.qlPct, 'pd-bar-orange'],
          ['Thuyết minh', row.tm, row.tmPct, 'pd-bar-green']
        ].map(([lbl, cnt, p, cls]) => `
          <div class="pd-doc-bar-row">
            <span>${lbl}</span>
            <div class="pd-bar-track"><div class="pd-bar-fill ${cls}" style="width:${Math.min(100, p)}%"></div></div>
            <span class="pd-doc-num">${fmtInt(cnt)} <small>(${fmtPct(p)})</small></span>
          </div>
        `).join('')}
      </div>
    `).join('');
  }

}

function renderBlock5(m) {
  const { urbanRoadmap, htktCeilings, housing3474, transition1372 } = m.linked;

  const roadBox = $('pdUrbanRoadmap');
  if (roadBox) {
    roadBox.innerHTML = urbanRoadmap.map((s) => `
      <div class="pd-road-step">
        <div class="pd-road-top">
          <b>${escapeHtml(s.stage)}</b>
          <span class="pd-road-basis">${escapeHtml(s.basis)}</span>
        </div>
        <div class="pd-road-nums">
          <span>Dân số: <b>${s.pop != null ? fmtInt(s.pop) : '—'}</b></span>
          <span>Đô thị hóa: <b>${s.urbanPct != null ? fmtPct(s.urbanPct) : '—'}</b></span>
          ${s.builtHa != null ? `<span>Đất XD: <b>${fmtInt(s.builtHa)} ha</b></span>` : ''}
        </div>
        <div class="pd-road-note">${escapeHtml(s.note)}</div>
      </div>
    `).join('');
  }

  const htktBox = $('pdHtktCeilings');
  if (htktBox) {
    if (!htktCeilings.length) {
      htktBox.innerHTML = '<div class="pd-empty">Chưa tải được dữ liệu QĐ 108/QĐ-TTg.</div>';
    } else {
      htktBox.innerHTML = htktCeilings.map((t) => {
        const tip = t.status === 'da-dien' ? `${t.metricName} (mốc ${t.year || '—'})` : t.reason;
        return `
        <div class="pd-htkt-row ${t.status === 'da-dien' ? 'is-set' : 'is-wait'}" title="${escapeHtml(tip)}">
          <div class="pd-htkt-top">
            <span class="pd-htkt-name">${escapeHtml(t.label)}</span>
            ${t.status === 'da-dien'
              ? `<strong class="pd-htkt-val">${fmtInt(t.value)} ${escapeHtml(t.unit)}</strong>`
              : '<span class="pd-htkt-none">Chưa chốt trần</span>'}
          </div>
        </div>
      `;
      }).join('');
    }
  }

  const houseNote = $('pdHousingTotalNote');
  if (houseNote) {
    houseNote.textContent = housing3474.totalFloorM2
      ? `Tổng 2021–2030: ${fmtInt(housing3474.totalFloorM2)} m² sàn`
      : 'Giai đoạn 2021–2030';
  }
  const houseBox = $('pdHousingBars');
  if (houseBox) {
    if (!housing3474.types.length) {
      houseBox.innerHTML = '<div class="pd-empty">Chưa tải được chỉ tiêu QĐ 3474.</div>';
    } else {
      houseBox.innerHTML = housing3474.types.map((t) => `
        <div class="pd-housing-row">
          <div class="pd-housing-top">
            <span title="${escapeHtml(t.label)}">${escapeHtml(t.label)}</span>
            <span class="pd-doc-num">${fmtInt(t.m2)} <small>(${fmtPct(t.pct)})</small></span>
          </div>
          <div class="pd-bar-track"><div class="pd-bar-fill pd-bar-purple" style="width:${Math.min(100, t.pct)}%"></div></div>
        </div>
      `).join('');
    }
  }

  const transBox = $('pdTransition1372');
  if (transBox) {
    const st = transition1372.byStatus;
    transBox.innerHTML = transition1372.total > 0
      ? `<span class="pd-transition-line"><b>Chuyển tiếp QĐ 1372:</b> ${fmtInt(transition1372.total)} hạng mục</span>`
        + `<span class="pd-transition-line">(a) Giữ mục tiêu/hạ tầng: <b>${st.a}</b></span>`
        + `<span class="pd-transition-line">(b) Điều chỉnh phạm vi: <b>${st.b}</b></span>`
        + `<span class="pd-transition-line">(c) Hết ý nghĩa (bỏ cấp quận): <b>${st.c}</b></span>`
      : 'Chưa tải được bảng chuyển tiếp QĐ 1372.';
  }
}

function renderBlock6(m) {
  const ChartCtor = getChartCtor();
  const inv = m.invest;
  const note = $('pdInvestSummaryNote');
  if (note) {
    note.textContent = inv.total > 0
      ? `${fmtInt(inv.total)} dự án · ${fmtInt(inv.withBoundary)} có ranh (${fmtPct(inv.boundaryPct)}) · ${fmtInt(inv.totalAreaHa)} ha`
      : 'Chưa nạp danh mục dự án đầu tư (Trục F)';
  }

  const nonZero = inv.groups.filter((g) => g.total > 0).sort((a, b) => b.total - a.total);
  const displayGroups = nonZero.length ? nonZero : inv.groups;

  destroyChart('invest');
  const invCanvas = $('pdChartInvest');
  if (ChartCtor && invCanvas) {
    charts.invest = new ChartCtor(invCanvas, {
      type: 'bar',
      data: {
        labels: displayGroups.map((g) => g.label),
        datasets: [
          { label: 'Đã có ranh bản đồ', data: displayGroups.map((g) => g.withBoundary), backgroundColor: COLOR.du, stack: 'inv' },
          { label: 'Chưa có ranh', data: displayGroups.map((g) => g.withoutBoundary), backgroundColor: 'rgba(148,163,184,0.45)', stack: 'inv' }
        ]
      },
      options: baseChartOpts({
        indexAxis: 'y',
        onClick: (_evt, els) => {
          if (!els?.length) return;
          const g = displayGroups[els[0].index];
          if (g) drillToInvestGroup(g.id);
        },
        scales: {
          x: { stacked: true, beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } },
          y: { stacked: true, ticks: { color: '#e2e8f0', font: { size: 11 } }, grid: { display: false } }
        }
      })
    });
  }

  const tbody = $('pdInvestTable')?.querySelector('tbody');
  if (tbody) {
    if (!inv.groups.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="pd-empty">Chưa có dữ liệu Trục F.</td></tr>';
    } else {
      tbody.innerHTML = displayGroups.map((g) => {
        const scaleStr = g.scaleCount > 0 ? `${fmtInt(g.scaleSum)} ${escapeHtml(g.scaleUnit)}` : '—';
        return `
          <tr class="pd-row-click" data-pd-invest-group="${escapeHtml(g.id)}">
            <td>${escapeHtml(g.label)}</td>
            <td class="num"><b>${fmtInt(g.total)}</b></td>
            <td class="num">${fmtInt(g.withBoundary)}</td>
            <td class="num">${g.areaCount > 0 ? fmtInt(g.areaHa) : '—'}</td>
            <td class="num">${scaleStr}</td>
          </tr>
        `;
      }).join('');
    }
  }
}

function doughnutChart(key, canvas, slices, colors) {
  const ChartCtor = getChartCtor();
  destroyChart(key);
  if (!ChartCtor || !canvas) return;
  charts[key] = new ChartCtor(canvas, {
    type: 'doughnut',
    data: {
      labels: slices.map((x) => x.label),
      datasets: [{
        data: slices.map((x) => x.count || 0),
        backgroundColor: slices.map((_, i) => (colors || COLOR.palette)[i % (colors || COLOR.palette).length]),
        borderColor: '#0f172a',
        borderWidth: 2
      }]
    },
    options: baseChartOpts({ cutout: '58%', plugins: { legend: { display: false } } })
  });
}

/** Cột phường đủ rộng để tên nghiêng 45° không chồng; hẹp thì cuộn ngang trong ô. */
function fitXaHoiWardChartWidth(count) {
  const canvas = $('pdChartXaHoiWard');
  const box = canvas?.parentElement;
  const scroller = box?.parentElement;
  if (!box || !scroller?.classList.contains('pd-ward-x')) return;
  const n = Math.max(1, count);
  const need = scroller.clientWidth / n < 24 ? Math.max(scroller.clientWidth, n * 28) : scroller.clientWidth;
  box.style.width = `${need}px`;
  charts.xahoiWard?.resize();
}

function barChart(key, canvas, labels, data, color, onClick) {
  const ChartCtor = getChartCtor();
  destroyChart(key);
  if (!ChartCtor || !canvas) return;
  charts[key] = new ChartCtor(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{ label: '', data, backgroundColor: color || COLOR.QHC }]
    },
    options: baseChartOpts({
      indexAxis: 'y',
      onClick: onClick || undefined,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } },
        y: { ticks: { color: '#cbd5e1', font: { size: 10 } }, grid: { display: false } }
      }
    })
  });
}

function renderOverview(m) {
  const host = $('pdOverviewGrid');
  if (!host) return;
  const ov = m.overview || {};
  host.innerHTML = ['A', 'B', 'C', 'D', 'E', 'F'].map((id) => {
    const row = ov[id] || {};
    const value = row.value == null ? '—' : (id === 'A' ? fmtPct(row.value) : fmtInt(row.value));
    return `
      <button type="button" class="pd-ov-card" data-pd-open-tab="${id}">
        <span class="pd-ov-kicker">${escapeHtml(row.label || id)}</span>
        <strong class="pd-ov-val">${escapeHtml(value)}</strong>
        <span class="pd-ov-unit">${escapeHtml(row.unit || '')}</span>
        <span class="pd-ov-sub">${escapeHtml(row.sub || '')}</span>
        <span class="pd-ov-go">Mở tab ${id}</span>
      </button>
    `;
  }).join('');
}

function renderAxisA(m) {
  const a = m.axisA || {};
  doughnutChart('urbanClass', $('pdChartUrbanClass'), a.classSlices || [], ['#f87171', '#fb923c', '#4ade80']);
  const list = $('pdUrbanClassList');
  if (list) {
    list.innerHTML = (a.classSlices || []).map((x, i) => `
      <div class="pd-mini-row">
        <span class="pd-dot" style="background:${['#f87171', '#fb923c', '#4ade80'][i]}"></span>
        <span class="pd-mini-name">${escapeHtml(x.label)}</span>
        <span class="pd-mini-val">${fmtInt(x.count)}</span>
      </div>
    `).join('');
  }
  const wards = a.wards || [];
  const ChartCtorPop = getChartCtor();
  destroyChart('urbanPop');
  const popCanvas = $('pdChartUrbanPop');
  if (ChartCtorPop && popCanvas) {
    charts.urbanPop = new ChartCtorPop(popCanvas, {
      type: 'bar',
      data: {
        labels: wards.map((w) => w.name.replace(/^Phường |^Xã /, '')),
        datasets: [{
          label: 'Dân số',
          data: wards.map((w) => w.pop),
          backgroundColor: '#38bdf8',
          maxBarThickness: 14,
          categoryPercentage: 0.9,
          barPercentage: 0.85
        }]
      },
      options: baseChartOpts({
        onClick: (_evt, els) => {
          if (!els?.length) return;
          const name = wards[els[0].index]?.name;
          if (name) drillToWardOnMap(name);
        },
        plugins: { legend: { display: false } },
        layout: { padding: { bottom: 6, left: 2, right: 2 } },
        scales: {
          x: {
            ticks: {
              color: '#cbd5e1',
              font: { size: 8 },
              maxRotation: 45,
              minRotation: 45,
              autoSkip: false,
              crossAlign: 'far'
            },
            grid: { display: false }
          },
          y: {
            beginAtZero: true,
            ticks: { color: '#94a3b8', precision: 0, font: { size: 10 } },
            grid: { color: 'rgba(148,163,184,0.12)' }
          }
        }
      })
    });
  }
  const tbody = $('pdUrbanTable')?.querySelector('tbody');
  if (tbody) {
    const rows = a.urbanRows || [];
    tbody.innerHTML = rows.length
      ? rows.map((u) => `
        <tr class="pd-row-click" data-pd-urban="${escapeHtml(u.id)}" data-pd-ward="${escapeHtml(u.ward || '')}">
          <td>${escapeHtml(u.name)}</td>
          <td>${escapeHtml(u.clsHt)}</td>
          <td>${escapeHtml(u.clsQh)}</td>
          <td>${escapeHtml(u.units || '—')}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="pd-empty">Không có đô thị trong phạm vi lọc.</td></tr>';
  }
}

function renderAxisC(m) {
  const c = m.axisC || {};
  const sectors = c.sectors || [];
  const ChartCtor = getChartCtor();
  const gisNote = $('pdGisMatrixNote');
  if (gisNote) {
    gisNote.textContent = c.ready
      ? `${fmtInt(c.totalLayers)} lớp · HT ${fmtInt(c.ht)} · QH ${fmtInt(c.qh)}`
      : 'Chưa nạp catalog lớp HTKT';
  }
  destroyChart('chuyenNganh');
  const cnCanvas = $('pdChartChuyenNganh');
  if (ChartCtor && cnCanvas && sectors.length) {
    charts.chuyenNganh = new ChartCtor(cnCanvas, {
      type: 'bar',
      data: {
        labels: sectors.map((s) => s.label),
        datasets: [
          { label: 'QHC 1/25.000', data: sectors.map((s) => s.byLevel.QHC25), backgroundColor: '#818cf8', stack: 'g' },
          { label: 'QHC 1/10.000', data: sectors.map((s) => s.byLevel.QHC10), backgroundColor: COLOR.QHC, stack: 'g' },
          { label: 'QHPK', data: sectors.map((s) => s.byLevel.QHPK), backgroundColor: COLOR.QHPK, stack: 'g' },
          { label: 'QHCT', data: sectors.map((s) => s.byLevel.QHCT), backgroundColor: COLOR.QHCT, stack: 'g' }
        ]
      },
      options: baseChartOpts({
        indexAxis: 'y',
        onClick: (_evt, els) => {
          if (!els?.length) return;
          drillToAxis('C');
        },
        scales: {
          x: { stacked: true, beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } },
          y: { stacked: true, ticks: { color: '#cbd5e1', font: { size: 10.5 } }, grid: { display: false } }
        }
      })
    });
  }
  doughnutChart('htktKind', $('pdChartHtktKind'), [
    { label: 'Hiện trạng', count: c.ht || 0 },
    { label: 'Quy hoạch', count: c.qh || 0 }
  ], ['#38bdf8', '#fbbf24']);
  const kindList = $('pdHtktKindList');
  if (kindList) {
    kindList.innerHTML = `
      <div class="pd-mini-row"><span class="pd-dot" style="background:#38bdf8"></span><span class="pd-mini-name">Hiện trạng</span><span class="pd-mini-val">${c.ht != null ? fmtInt(c.ht) : '—'}</span></div>
      <div class="pd-mini-row"><span class="pd-dot" style="background:#fbbf24"></span><span class="pd-mini-name">Quy hoạch</span><span class="pd-mini-val">${c.qh != null ? fmtInt(c.qh) : '—'}</span></div>
    `;
  }
  const hook = $('pdHtktHookNote');
  if (hook) hook.textContent = [c.qhpkHookNote, c.wardNote].filter(Boolean).join(' · ') || 'Bấm hàng mở trục C';
  const tbody = $('pdHtktSectorTable')?.querySelector('tbody');
  if (tbody) {
    tbody.innerHTML = sectors.length
      ? sectors.map((s) => `
        <tr class="pd-row-click" data-pd-htkt-sector="${escapeHtml(s.key)}">
          <td>${escapeHtml(s.label)}</td>
          <td class="num">${fmtInt(s.total)}</td>
          <td class="num">${fmtInt(s.ht)}</td>
          <td class="num">${fmtInt(s.qh)}</td>
          <td class="num">${fmtInt(s.byLevel?.QHPK)}</td>
        </tr>`).join('')
      : '<tr><td colspan="5" class="pd-empty">Chưa có lớp HTKT.</td></tr>';
  }
}

function renderAxisD(m) {
  const d = m.axisD || {};
  const types = d.types || [];
  doughnutChart('xahoiType', $('pdChartXaHoiType'), types.map((t) => ({ label: t.label, count: t.approved })), COLOR.palette);
  const list = $('pdXaHoiTypeList');
  if (list) {
    list.innerHTML = types.length
      ? types.map((t, i) => `
        <button type="button" class="pd-mini-row" data-pd-xahoi-type="${escapeHtml(t.id)}">
          <span class="pd-dot" style="background:${COLOR.palette[i % COLOR.palette.length]}"></span>
          <span class="pd-mini-name">${escapeHtml(t.label)}</span>
          <span class="pd-mini-val">${fmtInt(t.approved)}</span>
        </button>`).join('')
      : '<div class="pd-empty">Chưa nạp điểm hạ tầng xã hội.</div>';
  }
  const wards = (d.wards || []).filter((w) => w.total > 0).slice(0, 40);
  const ChartCtorWard = getChartCtor();
  destroyChart('xahoiWard');
  const wardCanvas = $('pdChartXaHoiWard');
  if (ChartCtorWard && wardCanvas) {
    charts.xahoiWard = new ChartCtorWard(wardCanvas, {
      type: 'bar',
      data: {
        labels: wards.map((w) => w.name.replace(/^Phường |^Xã /, '')),
        datasets: [{ data: wards.map((w) => w.total), backgroundColor: '#4ade80', maxBarThickness: 18 }]
      },
      options: baseChartOpts({
        onClick: (_evt, els) => {
          if (!els?.length) return;
          const name = wards[els[0].index]?.name;
          drillToAxis('D', name ? { ward: name } : {});
        },
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#cbd5e1', font: { size: 9 }, maxRotation: 45, minRotation: 45, autoSkip: false }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } }
        }
      })
    });
    fitXaHoiWardChartWidth(wards.length);
  }
  const ChartCtor = getChartCtor();
  destroyChart('xahoiPhase');
  const phaseCanvas = $('pdChartXaHoiPhase');
  if (ChartCtor && phaseCanvas) {
    charts.xahoiPhase = new ChartCtor(phaseCanvas, {
      type: 'bar',
      data: {
        labels: ['Hiện trạng', 'Quy hoạch'],
        datasets: [{ data: [d.htCount || 0, d.qhCount || 0], backgroundColor: ['#38bdf8', '#fb923c'] }]
      },
      options: baseChartOpts({
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: '#94a3b8' }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } }
        }
      })
    });
  }
  const note = $('pdXaHoiPhaseNote');
  if (note) note.textContent = d.ready ? `HT ${fmtInt(d.htCount)} · QH ${fmtInt(d.qhCount)}` : 'Chưa nạp điểm hạ tầng';
  const bars = $('pdXaHoiChangeBars');
  if (bars) {
    const rows = d.planChange || [];
    const max = Math.max(1, ...rows.map((r) => r.count || 0));
    bars.innerHTML = d.ready
      ? rows.map((r) => `
        <div class="pd-doc-bar-row">
          <span>${escapeHtml(r.label)}</span>
          <div class="pd-bar-track"><div class="pd-bar-fill pd-bar-cyan" style="width:${Math.min(100, (r.count / max) * 100)}%"></div></div>
          <span class="pd-doc-num">${fmtInt(r.count)}</span>
        </div>`).join('')
      : '<div class="pd-empty">Chưa nạp điểm hạ tầng xã hội.</div>';
  }
  const tbody = $('pdXaHoiTypeTable')?.querySelector('tbody');
  if (tbody) {
    tbody.innerHTML = types.length
      ? types.map((t) => `
        <tr class="pd-row-click" data-pd-xahoi-type="${escapeHtml(t.id)}">
          <td>${escapeHtml(t.label)}</td>
          <td class="num">${fmtInt(t.approved)}</td>
          <td class="num">${fmtInt(t.pending)}</td>
          <td class="num">${fmtInt(t.plan)}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="pd-empty">Chưa nạp điểm hạ tầng xã hội.</td></tr>';
  }
}

function renderAxisE(m) {
  const e = m.axisE || {};
  doughnutChart('archGroup', $('pdChartArchGroup'), e.groups || [], ['#38bdf8', '#c084fc']);
  const list = $('pdArchGroupList');
  if (list) {
    list.innerHTML = (e.groups || []).map((g, i) => `
      <div class="pd-mini-row">
        <span class="pd-dot" style="background:${['#38bdf8', '#c084fc'][i]}"></span>
        <span class="pd-mini-name">${escapeHtml(g.label)}</span>
        <span class="pd-mini-val">${e.ready ? fmtInt(g.count) : '—'}</span>
      </div>`).join('');
  }
  const wards = e.wards || [];
  barChart('archWard', $('pdChartArchWard'), wards.map((w) => w.name.replace(/^Phường |^Xã /, '')), wards.map((w) => w.count), '#c084fc', (_evt, els) => {
    if (!els?.length) return;
    const name = wards[els[0].index]?.name;
    drillToAxis('E', name ? { ward: name } : {});
  });
  const note = $('pdArchNote');
  if (note) {
    note.textContent = e.ready
      ? `${fmtInt(e.total)} công trình · quy chế ${e.quyCheCount ?? '—'} · vùng ${e.phamViCount ?? '—'}`
      : 'Chưa nạp danh mục kiến trúc';
  }
  const tbody = $('pdArchTable')?.querySelector('tbody');
  if (tbody) {
    const rows = e.rows || [];
    tbody.innerHTML = rows.length
      ? rows.map((r) => `
        <tr class="pd-row-click" data-pd-arch="${escapeHtml(r.id)}" data-pd-arch-ward="${escapeHtml(r.phuong || '')}">
          <td title="${escapeHtml(r.chatLuong || r.ten)}">${escapeHtml(r.ten)}</td>
          <td>${escapeHtml(r.nhom || '—')}</td>
          <td>${escapeHtml(r.phuong || '—')}</td>
          <td>${escapeHtml(r.xepHang || '—')}</td>
        </tr>`).join('')
      : '<tr><td colspan="4" class="pd-empty">Chưa nạp danh mục kiến trúc.</td></tr>';
  }
}

function drillToAxis(axisId, extra = {}) {
  closePlanningDashboard();
  const main = AXIS_MAP[axisId];
  if (!main) return;
  openLayerTab({ main });
  if (extra.ward) selectWardDetail(extra.ward, { fitView: true });
}

async function renderAll() {
  const modal = $('planDashModal');
  if (!modal || modal.hidden) return;
  const bundle = await loadStaticBundle();
  const htPoints = (state.rawDataList || []).length ? state.rawDataList : null;
  let planPoints = null;
  try {
    planPoints = htPoints ? getPlanScenarioList() : null;
  } catch {
    planPoints = null;
  }
  const m = computeDashboardMetrics({
    planRows: currentPlanRows,
    investItems: currentInvestItems,
    snapshot: bundle.snapshot,
    qd108: bundle.qd108,
    qd3474: bundle.qd3474,
    qd1372: bundle.qd1372,
    dvhcCity: DVHC_CITY,
    urbanizationHt2025: urbanizationRateHt2025(),
    qhpkCoverLive: liveCoverCache,
    htLayers: Array.isArray(currentHtLayers) && currentHtLayers.length ? currentHtLayers : null,
    htPoints,
    planPoints,
    archItems: currentArchPack?.items || bundle.congTrinh?.items || null,
    quyChe: bundle.quyChe,
    quyChePhamVi: bundle.quyChePhamVi,
    congSuat: bundle.congSuat,
    qhpkHookNote: bundle.synth?.qhpkHook?.note || '',
    filter
  });
  lastMetrics = m;

  const metaEl = $('pdSourceMeta');
  if (metaEl) {
    const snapDate = m.meta.snapshotGeneratedAt ? `Snapshot ${m.meta.snapshotGeneratedAt}` : 'Thiếu snapshot';
    metaEl.textContent = `${fmtInt(m.kpi.plans.total)}/${fmtInt(m.meta.totalRawPlans)} đồ án khớp lọc · ${snapDate}`;
  }

  populateFilterOptions(m.meta);
  syncDashChrome();
  renderKpi(m);
  renderOverview(m);
  renderBlock2(m);
  renderBlock3(m);
  renderBlock4(m);
  renderBlock5(m);
  renderBlock6(m);
  renderAxisA(m);
  renderAxisC(m);
  renderAxisD(m);
  renderAxisE(m);
}

function kickoffLiveQhpkCover() {
  if (liveCoverCache || liveCoverLoading) return;
  liveCoverLoading = true;
  qhpkCoverRows((text) => {
    const el = $('pdQhpkCoverStatus');
    if (el && !$('planDashModal')?.hidden) el.textContent = text;
  })
    .then((data) => {
      liveCoverCache = data;
      liveCoverLoading = false;
      if (!$('planDashModal')?.hidden) void renderAll();
    })
    .catch(() => {
      liveCoverLoading = false;
      const el = $('pdQhpkCoverStatus');
      if (el && !$('planDashModal')?.hidden) {
        el.textContent = 'Chưa tính được % hình học QHPK (giữ phạm vi QHC & số QHPK theo Sổ tay)';
      }
    });
}

function downloadDashboardCsv() {
  if (!lastMetrics) return;
  const csv = buildDashboardCsv(lastMetrics);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `dashboard-ha-tang-quy-hoach-hue-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Đã xuất tệp CSV báo cáo thống kê hạ tầng và quy hoạch', 'success');
}

function wireEvents() {
  if (wired) return;
  wired = true;

  const modal = $('planDashModal');
  $('pdBtnClose')?.addEventListener('click', closePlanningDashboard);
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) closePlanningDashboard();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.hidden) {
      e.preventDefault();
      closePlanningDashboard();
    }
  });

  $('pdBtnReset')?.addEventListener('click', () => {
    filter = { ...DASH_DEFAULT_FILTER };
    void renderAll();
  });
  $('pdTabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pd-tab]');
    if (btn) {
      setActiveTab(btn.dataset.pdTab);
      if (lastMetrics) renderKpi(lastMetrics);
    }
  });
  $('pdBChips')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pd-bsub]');
    if (btn) {
      setActiveTab(btn.dataset.pdBsub);
      if (lastMetrics) renderKpi(lastMetrics);
    }
  });
  $('pdBtnCsv')?.addEventListener('click', downloadDashboardCsv);
  $('pdBtnPrint')?.addEventListener('click', () => window.print());
  $('pdBtnOpenTable')?.addEventListener('click', () => drillToCatalog());
  $('pdBtnOpenAxis')?.addEventListener('click', () => drillToAxis(activeTab));
  $('pdBtnZoomWard')?.addEventListener('click', () => drillToWardOnMap(filter.ward));

  const bindSelect = (id, key) => {
    $(id)?.addEventListener('change', (e) => {
      filter[key] = e.target.value;
      void renderAll();
    });
  };
  bindSelect('pdFilterValidity', 'validity');
  bindSelect('pdFilterWard', 'ward');
  bindSelect('pdFilterYearFrom', 'yearFrom');
  bindSelect('pdFilterYearTo', 'yearTo');
  bindSelect('pdFilterLevel', 'level');
  bindSelect('pdFilterLoai', 'loai');

  $('pdWardModeTop')?.addEventListener('click', () => { wardShowAll = false; void renderAll(); });
  $('pdWardModeAll')?.addEventListener('click', () => { wardShowAll = true; void renderAll(); });
  $('pdWardUnassignedBtn')?.addEventListener('click', () => {
    filter.ward = filter.ward === NO_WARD_FILTER ? '' : NO_WARD_FILTER;
    void renderAll();
  });

  const onDashClick = (e) => {
    const ageToggle = e.target.closest('#pdAgeListToggle');
    if (ageToggle) {
      ageListOpen = !ageListOpen;
      void renderAll();
      return;
    }

    const landBtn = e.target.closest('[data-pd-land]');
    if (landBtn) {
      landTab = landBtn.dataset.pdLand === 'qhc108' ? 'qhc108' : 'qh756';
      void renderAll();
      return;
    }

    const overviewCard = e.target.closest('[data-pd-open-tab]');
    if (overviewCard) {
      setActiveTab(overviewCard.dataset.pdOpenTab);
      if (lastMetrics) renderKpi(lastMetrics);
      return;
    }

    const kpiBtn = e.target.closest('[data-pd-kpi]');
    if (kpiBtn) {
      const act = kpiBtn.dataset.pdKpi;
      if (act === 'open-table') drillToCatalog();
      else if (act === 'status-ok') drillToCatalog({ status: 'du' });
      else if (act === 'status-thieu') drillToCatalog({ status: 'thieu' });
      else if (act === 'open-invest') drillToInvestGroup('all');
      else if (act?.startsWith('tab-')) {
        setActiveTab(act.slice(4));
        if (lastMetrics) renderKpi(lastMetrics);
      } else if (act?.startsWith('open-')) drillToAxis(act.slice(5));
      return;
    }

    const urbanRow = e.target.closest('[data-pd-urban]');
    if (urbanRow) {
      const ward = urbanRow.dataset.pdWard || '';
      drillToAxis('A', ward ? { ward } : {});
      return;
    }
    if (e.target.closest('[data-pd-htkt-sector]')) {
      drillToAxis('C');
      return;
    }
    const xhType = e.target.closest('[data-pd-xahoi-type]');
    if (xhType) {
      drillToAxis('D');
      return;
    }
    const xhWard = e.target.closest('[data-pd-xahoi-ward]');
    if (xhWard) {
      drillToAxis('D', { ward: xhWard.dataset.pdXahoiWard });
      return;
    }
    const archRow = e.target.closest('[data-pd-arch]');
    if (archRow) {
      drillToAxis('E', archRow.dataset.pdArchWard ? { ward: archRow.dataset.pdArchWard } : {});
      return;
    }

    const loaiBtn = e.target.closest('[data-pd-loai]');
    if (loaiBtn) {
      const val = loaiBtn.dataset.pdLoai;
      if (val && val !== 'Chưa phân loại') {
        filter.loai = filter.loai === val ? '' : val;
        void renderAll();
      }
      return;
    }

    const statusBtn = e.target.closest('[data-pd-status]');
    if (statusBtn) {
      drillToCatalog({ status: statusBtn.dataset.pdStatus });
      return;
    }

    const planRow = e.target.closest('[data-pd-plan-ma]');
    if (planRow) {
      const zoomKey = planRow.dataset.pdPlanZoom || '';
      const ma = planRow.dataset.pdPlanMa || '';
      const name = planRow.dataset.pdPlanName || '';
      if (zoomKey) {
        closePlanningDashboard();
        openLayerTab({ main: 'quyhoach' });
        const ok = zoomToProjectBoundary(zoomKey);
        if (!ok && name) openProjectByName(name);
      } else {
        drillToCatalog({ query: ma || name });
      }
      return;
    }

    const invRow = e.target.closest('[data-pd-invest-group]');
    if (invRow) {
      drillToInvestGroup(invRow.dataset.pdInvestGroup);
    }
  };
  $('planDashModal')?.addEventListener('click', onDashClick);
}

/** Đăng ký hàm lấy danh sách planRows sống từ catalogTable.js (tránh vòng import). */
export function registerPlanRowsProvider(fn) {
  planRowsProvider = typeof fn === 'function' ? fn : null;
}

export async function openPlanningDashboard(opts = {}) {
  wireEvents();
  const modal = $('planDashModal');
  if (!modal) return;
  if (opts.filter && typeof opts.filter === 'object') {
    filter = { ...DASH_DEFAULT_FILTER, ...opts.filter };
  }

  modal.hidden = false;
  document.body.classList.add('plan-dash-open');
  const metaEl = $('pdSourceMeta');
  if (metaEl) metaEl.textContent = 'Đang tổng hợp dữ liệu sáu trục…';

  const [planRows] = await Promise.all([
    Array.isArray(opts.planRows)
      ? Promise.resolve(opts.planRows)
      : (planRowsProvider ? planRowsProvider().catch(() => []) : Promise.resolve([])),
    loadStaticBundle(),
    ensureInvestCatalogLoaded().catch(() => {}),
    loadFacetCatalog().catch(() => {})
  ]);

  currentPlanRows = Array.isArray(planRows) ? planRows : [];
  currentInvestItems = listInvestCatalogItems() || [];
  try {
    currentHtLayers = getLayers();
  } catch {
    currentHtLayers = null;
  }
  const bundle = await loadStaticBundle();
  currentArchPack = bundle.congTrinh || null;

  setActiveTab(opts.tab || 'overview');
  await renderAll();
  kickoffLiveQhpkCover();
  watchLiveDashSources();
}

function watchLiveDashSources() {
  const started = Date.now();
  const tick = () => {
    if ($('planDashModal')?.hidden) return;
    const hasHt = (state.rawDataList || []).length > 0;
    const dReady = !!lastMetrics?.axisD?.ready;
    if (hasHt && !dReady) {
      void renderAll();
      return;
    }
    if (!hasHt && Date.now() - started < 90000) setTimeout(tick, 800);
  };
  if (!(state.rawDataList || []).length || !lastMetrics?.axisD?.ready) setTimeout(tick, 800);
}

export function closePlanningDashboard() {
  const modal = $('planDashModal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.classList.remove('plan-dash-open');
  destroyAllCharts();
  document.dispatchEvent(new CustomEvent('qh:plan-dashboard-closed'));
}
