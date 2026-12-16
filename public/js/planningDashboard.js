// Giao diện Modal Dashboard thống kê quy hoạch toàn TP. Huế (#planDashModal).
// Tải lười snapshot tĩnh + dữ liệu sống, vẽ biểu đồ Chart.js (dọn instance cũ trước khi vẽ lại)
// và hỗ trợ tương tác 2 chiều sang bảng danh mục B, bản đồ Leaflet (Trục A/B/F).
import { escapeHtml, showToast } from './utils.js';
import { state } from './state.js';
import { DVHC_CITY } from './dvhcStats.js';
import { urbanizationRateHt2025 } from './doThiQd756.js';
import { qhpkCoverRows } from './qhpkCover.js';
import { ensureInvestCatalogLoaded, listInvestCatalogItems } from './investLayer.js';
import { selectWardDetail } from './uiComponents.js';
import { zoomToProjectBoundary, openProjectByName } from './projectLayer.js';
import { openLayerTab } from './overviewDemo.js';
import { NO_WARD_FILTER } from './catalogTableCore.js';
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
let activeTab = 'progress';
let landTab = 'qh756';
let wardShowAll = false;
let ageListOpen = false;
let charts = {};
let staticBundlePromise = null;
let liveCoverCache = null;
let liveCoverLoading = false;
let currentPlanRows = [];
let currentInvestItems = [];
let lastMetrics = null;
let planRowsProvider = null;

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
      fetchJsonSafe('./data/chuong-trinh/qd1372-chuyen-tiep.json')
    ]).then(([snapshot, qd108, qd3474, qd1372]) => ({ snapshot, qd108, qd3474, qd1372 }));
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
  });
}

function setActiveTab(tab) {
  const valid = ['progress', 'spatial', 'quality', 'invest', 'all'];
  activeTab = valid.includes(tab) ? tab : 'progress';
  const body = $('pdBody');
  if (body) {
    body.dataset.activeTab = activeTab;
    body.scrollTop = 0;
  }
  document.querySelectorAll('#pdTabs [data-pd-tab]').forEach((btn) => {
    const on = btn.dataset.pdTab === activeTab;
    btn.classList.toggle('is-on', on);
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('#pdBody [data-pd-pane]').forEach((pane) => {
    pane.classList.toggle('is-active', activeTab === 'all' || pane.dataset.pdPane === activeTab);
  });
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

function renderKpi(m) {
  const host = $('pdKpiGrid');
  if (!host) return;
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

  host.innerHTML = cards.map((c) => `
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
  const { reconcile, docsMatrix, chuyenNganh } = m.quality;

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

  // 4.3 2.862 lớp chuyên ngành GIS theo 8 ngành
  const gisNote = $('pdGisMatrixNote');
  if (gisNote && chuyenNganh) {
    gisNote.textContent = `${fmtInt(chuyenNganh.totalLayers)} lớp · ${fmtInt(chuyenNganh.totalSchemes)} đồ án (QH: ${fmtInt(chuyenNganh.byStatus['quy-hoach'])} · HT: ${fmtInt(chuyenNganh.byStatus['hien-trang'])})`;
  }
  destroyChart('chuyenNganh');
  const cnCanvas = $('pdChartChuyenNganh');
  const sectors = chuyenNganh?.sectors || [];
  if (ChartCtor && cnCanvas && sectors.length) {
    charts.chuyenNganh = new ChartCtor(cnCanvas, {
      type: 'bar',
      data: {
        labels: sectors.map((s) => s.label),
        datasets: [
          { label: 'QHC', data: sectors.map((s) => s.byLevel.QHC), backgroundColor: COLOR.QHC, stack: 'g' },
          { label: 'QHPK', data: sectors.map((s) => s.byLevel.QHPK), backgroundColor: COLOR.QHPK, stack: 'g' },
          { label: 'QHCT', data: sectors.map((s) => s.byLevel.QHCT), backgroundColor: COLOR.QHCT, stack: 'g' }
        ]
      },
      options: baseChartOpts({
        indexAxis: 'y',
        scales: {
          x: { stacked: true, beginAtZero: true, ticks: { color: '#94a3b8', precision: 0 }, grid: { color: 'rgba(148,163,184,0.12)' } },
          y: { stacked: true, ticks: { color: '#cbd5e1', font: { size: 10.5 } }, grid: { display: false } }
        }
      })
    });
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
        <div class="pd-doc-bar-row">
          <span title="${escapeHtml(t.label)}">${escapeHtml(t.label)}</span>
          <div class="pd-bar-track"><div class="pd-bar-fill pd-bar-purple" style="width:${Math.min(100, t.pct)}%"></div></div>
          <span class="pd-doc-num">${fmtInt(t.m2)} <small>(${fmtPct(t.pct)})</small></span>
        </div>
      `).join('');
    }
  }

  const transBox = $('pdTransition1372');
  if (transBox) {
    const st = transition1372.byStatus;
    transBox.innerHTML = transition1372.total > 0
      ? `<b>Chuyển tiếp QĐ 1372:</b> ${fmtInt(transition1372.total)} hạng mục · Giữ mục tiêu/hạ tầng (a): <b>${st.a}</b> · Điều chỉnh phạm vi (b): <b>${st.b}</b> · Hết ý nghĩa do bỏ cấp quận (c): <b>${st.c}</b>`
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

async function renderAll() {
  const modal = $('planDashModal');
  if (!modal || modal.hidden) return;
  const bundle = await loadStaticBundle();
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
    filter
  });
  lastMetrics = m;

  const metaEl = $('pdSourceMeta');
  if (metaEl) {
    const snapDate = m.meta.snapshotGeneratedAt ? `Snapshot ${m.meta.snapshotGeneratedAt}` : 'Thiếu snapshot';
    metaEl.textContent = `${fmtInt(m.kpi.plans.total)}/${fmtInt(m.meta.totalRawPlans)} đồ án khớp lọc · ${snapDate}`;
  }

  populateFilterOptions(m.meta);
  renderKpi(m);
  renderBlock2(m);
  renderBlock3(m);
  renderBlock4(m);
  renderBlock5(m);
  renderBlock6(m);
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
  a.download = `dashboard-quy-hoach-hue-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Đã xuất tệp CSV báo cáo thống kê quy hoạch', 'success');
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
    if (btn) setActiveTab(btn.dataset.pdTab);
  });
  $('pdBtnCsv')?.addEventListener('click', downloadDashboardCsv);
  $('pdBtnPrint')?.addEventListener('click', () => window.print());
  $('pdBtnOpenTable')?.addEventListener('click', () => drillToCatalog());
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

  $('pdBody')?.addEventListener('click', (e) => {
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

    const kpiBtn = e.target.closest('[data-pd-kpi]');
    if (kpiBtn) {
      const act = kpiBtn.dataset.pdKpi;
      if (act === 'open-table') drillToCatalog();
      else if (act === 'status-ok') drillToCatalog({ status: 'du' });
      else if (act === 'status-thieu') drillToCatalog({ status: 'thieu' });
      else if (act === 'open-invest') drillToInvestGroup('all');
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
  });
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
  if (metaEl) metaEl.textContent = 'Đang tổng hợp dữ liệu quy hoạch…';

  // Tải song song dữ liệu sống (đã có cache) và snapshot tĩnh
  const [planRows] = await Promise.all([
    Array.isArray(opts.planRows)
      ? Promise.resolve(opts.planRows)
      : (planRowsProvider ? planRowsProvider().catch(() => []) : Promise.resolve([])),
    loadStaticBundle(),
    ensureInvestCatalogLoaded().catch(() => {})
  ]);

  currentPlanRows = Array.isArray(planRows) ? planRows : [];
  currentInvestItems = listInvestCatalogItems() || [];

  await renderAll();
  setActiveTab(opts.tab || activeTab);
  kickoffLiveQhpkCover();
}

export function closePlanningDashboard() {
  const modal = $('planDashModal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.classList.remove('plan-dash-open');
  destroyAllCharts();
  document.dispatchEvent(new CustomEvent('qh:plan-dashboard-closed'));
}
