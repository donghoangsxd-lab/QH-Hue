// Dock dưới theo trục A–F: overview biểu đồ mặc định; catalog / thẩm định / lát cắt / in thắng khi mở.
// Nguồn sự thật: browseState().axis. Không đụng DOM trục D (.bp-part1 / .bp-part2).
import {
  AXES, browseState, FACET_LEVELS, schemesAt, getLayers, SECTORS,
  loadFacetCatalog, onFacet, catalogSource
} from './facetStore.js';
import { URBANS_614, WARDS_614 } from './urbanStatus.js';
import { URBANS } from './urbanClass.js';
import { DVHC_WARDS } from './dvhcStats.js';
import { summarizeGreenGrowth } from './greenGrowth.js';
import { renderAxisATables, syncAxisAWardSelector } from './uiComponents.js';
import { state } from './state.js';
import { LEVEL_EVENT, getLevel } from './mapLevel.js';
import { investGroupLabel } from './investClassify.js';
import { SHELL_V } from './gbaVersion.js';
import { escapeHtml } from './utils.js';
import { bottomPanelOverviewToolbarHtml } from './bottomPanelToolbar.js';

async function closeCatalogIfOpen() {
  if (!document.body.classList.contains('catalog-table-on')) return;
  try {
    const mod = await import('./catalogTable.js');
    mod.closeCatalogTable();
  } catch {
    document.body.classList.remove('catalog-table-on');
    const el = document.getElementById('catalogTableHost');
    if (el) el.hidden = true;
  }
}

const AXIS_META = Object.fromEntries(AXES.map((a) => [a.id, a]));
const AXIS_LETTER = {
  hanhchinh: 'A',
  quyhoach: 'B',
  hatang: 'C',
  xahoi: 'D',
  kientruc: 'E',
  dautu: 'F'
};
const AXIS_TITLES = {
  hanhchinh: {
    left: 'TRÌNH ĐỘ ĐÔ THỊ (QĐ 614)',
    right: 'TIÊU CHÍ PHÂN LOẠI ĐÔ THỊ',
    pager: ['Biểu đồ đô thị', 'Bảng chấm điểm']
  },
  quyhoach: {
    left: 'ĐỒ ÁN THEO CẤP',
    right: 'THEO CẤP ĐANG XEM',
    pager: ['Theo cấp', 'Cấp đang xem']
  },
  hatang: {
    left: 'LỚP THEO NGÀNH',
    right: 'MẠNG LƯỚI GIAO THÔNG',
    pager: ['Theo ngành', 'Giao thông']
  },
  xahoi: {
    left: 'CƠ CẤU ĐẤT HẠ TẦNG',
    right: 'BẢNG TỔNG HỢP HẠ TẦNG',
    pager: ['Cơ cấu đất', 'Bảng tổng hợp']
  },
  kientruc: {
    left: 'CÔNG TRÌNH THEO NHÓM',
    right: 'THEO PHƯỜNG / XÃ',
    pager: ['Theo nhóm', 'Theo phường']
  },
  dautu: {
    left: 'DỰ ÁN THEO NHÓM',
    right: 'TRẠNG THÁI RANH',
    pager: ['Theo nhóm', 'Theo ranh']
  }
};

const LEVEL_TO_FACET = {
  qhc25: 'QHC25',
  qhc10: 'QHC10',
  qhpk: 'QHPK',
  qhct: 'QHCT'
};

const CHART_COLORS = [
  '#38bdf8', '#22d3ee', '#34d399', '#a3e635', '#fbbf24',
  '#fb923c', '#f87171', '#e879f9', '#818cf8', '#94a3b8'
];

const built = new Set();
const charts = new Map();
let archItems = null;
let archPromise = null;
let wired = false;
let lastAxis = null;
let applySeq = 0;

function takeoverOn() {
  const b = document.body;
  if (b.classList.contains('catalog-table-on')) return true;
  if (b.classList.contains('project-review')) return true;
  if (b.classList.contains('print-preview-on')) return true;
  const tp = document.getElementById('terrainProfileHost');
  if (tp && !tp.hidden) return true;
  return false;
}

function destroyChart(key) {
  const c = charts.get(key);
  if (c) {
    try { c.destroy(); } catch { /* */ }
    charts.delete(key);
  }
}

function paintDonut(canvas, key, labels, data, colors = CHART_COLORS) {
  if (!canvas || typeof Chart === 'undefined') return;
  const bg = labels.map((_, i) => colors[i % colors.length]);
  const empty = !data.some((n) => n > 0);
  const vals = empty ? [1] : data;
  const labs = empty ? ['Chưa có dữ liệu'] : labels;
  const cols = empty ? ['rgba(255,255,255,0.08)'] : bg;
  const prev = charts.get(key);
  if (prev && prev.canvas === canvas) {
    prev.data.labels = labs;
    Object.assign(prev.data.datasets[0], { data: vals, backgroundColor: cols });
    prev.update('none');
    return;
  }
  destroyChart(key);
  charts.set(key, new Chart(canvas.getContext('2d'), {
    type: 'doughnut',
    data: {
      labels: labs,
      datasets: [{ data: vals, backgroundColor: cols, borderWidth: 1, borderColor: 'rgba(15, 23, 42, 0.8)' }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: 0 },
      cutout: '62%',
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: !empty,
          callbacks: {
            label: (ctx) => {
              const sum = ctx.dataset.data.reduce((s, x) => s + x, 0) || 1;
              const pct = ((ctx.raw / sum) * 100).toFixed(1).replace('.', ',');
              return ` ${ctx.label}: ${ctx.raw} (${pct}%)`;
            }
          }
        }
      }
    }
  }));
}

function paintBar(canvas, key, labels, data, colors = CHART_COLORS) {
  if (!canvas || typeof Chart === 'undefined') return;
  const bg = labels.map((_, i) => colors[i % colors.length]);
  const prev = charts.get(key);
  if (prev && prev.canvas === canvas) {
    prev.data.labels = labels;
    Object.assign(prev.data.datasets[0], { data, backgroundColor: bg });
    prev.update('none');
    return;
  }
  destroyChart(key);
  charts.set(key, new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels,
      datasets: [{ data, backgroundColor: bg, borderWidth: 0, borderRadius: 2 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 4, right: 4, bottom: 0, left: 0 } },
      scales: {
        x: {
          ticks: { color: '#94a3b8', font: { size: 10 }, maxRotation: 45, minRotation: 0 },
          grid: { display: false }
        },
        y: {
          beginAtZero: true,
          ticks: { color: '#94a3b8', font: { size: 10 }, precision: 0 },
          grid: { color: 'rgba(148,163,184,0.15)' }
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: (ctx) => ` ${ctx.label}: ${ctx.raw}` }
        }
      }
    }
  }));
}

function legendHtml(labels, data, colors = CHART_COLORS) {
  const sum = data.reduce((s, n) => s + n, 0) || 1;
  return `<div class="pie-legend-row pie-legend-head"><span>Ký hiệu</span><span>Số lượng</span><span>Tỷ lệ</span></div>`
    + labels.map((lab, i) => {
      const n = data[i] || 0;
      const pct = ((n / sum) * 100).toFixed(1).replace('.', ',');
      const col = colors[i % colors.length];
      return `<div class="pie-legend-row">
        <span class="pie-legend-name"><i class="pie-dot" style="background:${col}"></i>
        <span class="pie-legend-text">${escapeHtml(lab)}</span></span>
        <b class="c-cyan">${n}</b><b>${pct}%</b></div>`;
    }).join('');
}

function tilesHtml(items) {
  if (!items.length) {
    return '<div class="bp-axis-tiles bp-axis-tiles-empty"><div class="bp-axis-tile"><b>0</b><span>Chưa có số liệu</span></div></div>';
  }
  return `<div class="bp-axis-tiles">${items.map((it) =>
    `<div class="bp-axis-tile" title="${escapeHtml(it.tip || it.label)}"><b>${escapeHtml(String(it.value))}</b><span>${escapeHtml(it.label)}</span></div>`
  ).join('')}</div>`;
}

function attachOverviewToolbar(partHead) {
  if (!partHead || partHead.querySelector('.bp-overview-toolbar')) return;
  partHead.insertAdjacentHTML('beforeend', bottomPanelOverviewToolbarHtml());
}

function ensureHost(axisId) {
  let host = document.querySelector(`.bp-axis-host[data-axis="${axisId}"]`);
  if (host) {
    attachOverviewToolbar(host.querySelector('.bp-part2 .bp-part-head'));
    return host;
  }
  const wrap = document.getElementById('bottomAxisHosts');
  if (!wrap) return null;
  const titles = AXIS_TITLES[axisId] || { left: axisId, right: axisId };
  host = document.createElement('div');
  host.className = 'bp-axis-host';
  host.dataset.axis = axisId;
  host.innerHTML = `
    <div class="bp-part bp-part1">
      <div class="bp-part-head">
        <div class="bp-title-wrap">
          <b class="bp-part-title" data-axis-title="left">${escapeHtml(titles.left)}</b>
        </div>
      </div>
      <div class="bp-axis-body">
        <div class="bp-pie-inner">
          <div class="pie-chart-wrap"><canvas data-axis-donut></canvas></div>
          <div class="bp-axis-legend" data-axis-legend></div>
        </div>
      </div>
    </div>
    <div class="bp-part bp-part2">
      <div class="bp-part-head">
        <div class="bp-title-wrap">
          <b class="bp-part-title" data-axis-title="right">${escapeHtml(titles.right)}</b>
        </div>
        ${bottomPanelOverviewToolbarHtml()}
      </div>
      <div class="bp-axis-body bp-axis-body-right">
        <div class="bp-chart-wrap"><canvas data-axis-bar></canvas></div>
        <div class="bp-axis-side" data-axis-side></div>
      </div>
    </div>`;
  wrap.appendChild(host);
  return host;
}

function countBy(list, keyFn) {
  const map = new Map();
  for (const it of list) {
    const k = keyFn(it);
    if (!k) continue;
    map.set(k, (map.get(k) || 0) + 1);
  }
  return map;
}

const AXIS_A_PART1_PAGES = [
  { title: 'TRÌNH ĐỘ ĐÔ THỊ (QĐ 614)', next: 'Mục tiêu 756', hint: 'Xoay trang: đối chiếu hệ thống đô thị QĐ 614 ↔ mục tiêu QĐ 756' },
  { title: 'HỆ THỐNG ĐÔ THỊ (QĐ 614 ↔ 756)', next: 'Tăng trưởng xanh', hint: 'Xoay trang: tiến độ 24 chỉ tiêu tăng trưởng xanh theo 4 nhóm' },
  { title: 'TĂNG TRƯỞNG XANH (TT 01/2018)', next: 'Trình độ 614', hint: 'Xoay trang: quay lại trình độ đô thị 40 ĐVHC theo QĐ 614' }
];
let axisAPart1Turn = 0;
let axisAPart1Wired = false;

function setAxisAPart1Turn(turn) {
  const card = document.getElementById('axisAPart1Flip');
  if (!card) return;
  axisAPart1Turn = Math.max(0, turn);
  const page = axisAPart1Turn % AXIS_A_PART1_PAGES.length;
  const cur = AXIS_A_PART1_PAGES[page];
  card.style.setProperty('--turn', String(axisAPart1Turn));
  card.dataset.page = String(page);
  card.querySelectorAll('.flip-face').forEach((f) => f.setAttribute('aria-hidden', String(Number(f.dataset.page) !== page)));
  const title = document.getElementById('axisAPart1Title');
  if (title) title.textContent = cur.title;
  const btn = document.getElementById('btnFlipAxisAPart1');
  if (btn) {
    btn.innerHTML = `<svg class="ico"><use href="#i-flip"/></svg>${cur.next}`;
    btn.title = cur.hint;
  }
  document.querySelectorAll('#axisAPart1Dots i').forEach((dot) => dot.classList.toggle('active', Number(dot.dataset.page) === page));
  requestAnimationFrame(() => charts.forEach((c) => { try { c.resize(); } catch { /* */ } }));
}

function wireAxisAPart1Flip() {
  if (axisAPart1Wired) return;
  const btn = document.getElementById('btnFlipAxisAPart1');
  const dots = document.getElementById('axisAPart1Dots');
  if (!btn && !dots) return;
  axisAPart1Wired = true;
  btn?.addEventListener('click', () => setAxisAPart1Turn(axisAPart1Turn + 1));
  dots?.addEventListener('click', (e) => {
    const dot = e.target.closest('i[data-page]');
    if (!dot) return;
    const steps = (Number(dot.dataset.page) - (axisAPart1Turn % AXIS_A_PART1_PAGES.length) + AXIS_A_PART1_PAGES.length) % AXIS_A_PART1_PAGES.length;
    if (steps) setAxisAPart1Turn(axisAPart1Turn + steps);
  });
}

function paintGroupedBar(canvas, key, labels, datasets, { horizontal = false, stacked = false } = {}) {
  if (!canvas || typeof Chart === 'undefined') return;
  const prev = charts.get(key);
  if (prev && prev.canvas === canvas) {
    prev.data.labels = labels;
    prev.data.datasets = datasets;
    prev.update('none');
    return;
  }
  destroyChart(key);
  charts.set(key, new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: { labels, datasets },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 2, right: 6, bottom: 0, left: 0 } },
      scales: {
        x: {
          stacked,
          beginAtZero: true,
          ticks: { color: '#94a3b8', font: { size: 10 }, precision: 0 },
          grid: { display: horizontal, color: 'rgba(148,163,184,0.14)' }
        },
        y: {
          stacked,
          beginAtZero: true,
          ticks: { color: '#cbd5e1', font: { size: 10 }, precision: 0 },
          grid: { display: !horizontal, color: 'rgba(148,163,184,0.14)' }
        }
      },
      plugins: {
        legend: { display: true, position: 'top', labels: { color: '#cbd5e1', boxWidth: 10, padding: 6, font: { size: 10 } } },
        tooltip: { callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${ctx.raw}` } }
      }
    }
  }));
}

function buildA(host) {
  wireAxisAPart1Flip();
  // Mặt 0: Trình độ phát triển đô thị 40 ĐVHC theo QĐ 614/QĐ-UBND (Phụ lục II)
  const totalWards = Object.keys(DVHC_WARDS || {}).length || 40;
  const lvII = (WARDS_614 || []).filter((w) => w.level === 'II').length;
  const lvIII = (WARDS_614 || []).filter((w) => w.level === 'III').length;
  const rural = Math.max(0, totalWards - lvII - lvIII);
  const dLabels = ['Phường loại II', 'Phường loại III', 'Xã nông thôn'];
  const dData = [lvII, lvIII, rural];
  const dColors = ['#38bdf8', '#fbbf24', '#64748b'];
  paintDonut(host.querySelector('#axisADonutChart'), 'a-donut', dLabels, dData, dColors);
  const legend = host.querySelector('#axisADonutLegend');
  if (legend) legend.innerHTML = legendHtml(dLabels, dData, dColors);

  // Mặt 1: Đối chiếu hệ thống đô thị QĐ 614 (hiện trạng) ↔ QĐ 756 (mục tiêu 2030)
  const classes = ['I', 'II', 'III'];
  const cLabels = classes.map((c) => `Loại ${c}`);
  const now614 = classes.map((c) => (URBANS_614 || []).filter((u) => u.cls === c).length);
  const plan756 = classes.map((c) => (URBANS || []).filter((u) => u.cls === c).length);
  paintGroupedBar(host.querySelector('#axisACompareChart'), 'a-compare', cLabels, [
    { label: 'QĐ 614 (Hiện trạng)', data: now614, backgroundColor: '#38bdf8', borderRadius: 2 },
    { label: 'QĐ 756 (Mục tiêu 2030)', data: plan756, backgroundColor: '#34d399', borderRadius: 2 }
  ]);
  const cmpFoot = host.querySelector('#axisACompareStats');
  if (cmpFoot) {
    cmpFoot.innerHTML = `<span>QĐ 614: <b>${(URBANS_614 || []).length}</b> đô thị</span><span>QĐ 756: <b>${(URBANS || []).length}</b> đô thị</span><span>Phường ĐT: <b>${lvII + lvIII}/${totalWards}</b></span>`;
  }

  // Mặt 2: Tiến độ 24 chỉ tiêu Tăng trưởng xanh (TT 01/2018) theo 4 nhóm
  const gtx = summarizeGreenGrowth({
    wardName: state.selectedWard && state.selectedWard !== 'TP Huế' ? state.selectedWard : '',
    wards: state.wardStatsData || []
  });
  const gLabels = gtx.byGroup.map((g) => g.name);
  paintGroupedBar(host.querySelector('#axisAGtxChart'), 'a-gtx', gLabels, [
    { label: 'Có số liệu', data: gtx.byGroup.map((g) => g.ready), backgroundColor: '#34d399', borderRadius: 2 },
    { label: 'Chờ bổ sung', data: gtx.byGroup.map((g) => g.pending), backgroundColor: 'rgba(148,163,184,0.35)', borderRadius: 2 }
  ], { horizontal: true, stacked: true });
  const gtxFoot = host.querySelector('#axisAGtxStats');
  if (gtxFoot) {
    gtxFoot.innerHTML = `<span>Đã có số liệu: <b>${gtx.ready}/${gtx.total}</b> chỉ tiêu</span><span>TT 01/2018 · VBHN 97/2026</span>`;
  }

  syncAxisAWardSelector();
  renderAxisATables();
}

function facetLevelCounts() {
  const catalog = state.projectCatalog || [];
  return FACET_LEVELS.map((lv) => ({
    id: lv.id,
    label: lv.label,
    n: schemesAt(lv.id, catalog).length
  }));
}

function mapLevelLabel() {
  const lv = getLevel();
  const map = {
    urban: 'Hệ thống đô thị',
    qh756: 'QH756',
    qhc25: 'QHC108',
    qhc10: 'QHC 1/10.000',
    qhpk: 'QHPK',
    qhct: 'QHCT',
    ctkh: 'Chương trình'
  };
  return map[lv] || lv || '—';
}

function buildB(host) {
  const rows = facetLevelCounts();
  const labels = rows.map((r) => r.label);
  const data = rows.map((r) => r.n);
  paintDonut(host.querySelector('[data-axis-donut]'), 'b-donut', labels, data);
  const legend = host.querySelector('[data-axis-legend]');
  if (legend) legend.innerHTML = legendHtml(labels, data);

  const facetId = LEVEL_TO_FACET[getLevel()] || null;
  const focus = facetId
    ? rows.filter((r) => r.id === facetId)
    : rows;
  const barLabels = focus.length ? focus.map((r) => r.label) : ['—'];
  const barData = focus.length ? focus.map((r) => r.n) : [0];
  paintBar(host.querySelector('[data-axis-bar]'), 'b-bar', barLabels, barData, ['#38bdf8', '#22d3ee', '#34d399']);
  const side = host.querySelector('[data-axis-side]');
  const total = data.reduce((s, n) => s + n, 0);
  const sel = focus[0];
  if (side) {
    side.innerHTML = tilesHtml([
      { label: 'Tổng đồ án', value: total },
      { label: 'Cấp đang xem', value: mapLevelLabel() },
      { label: sel ? sel.label : '—', value: sel ? sel.n : 0, tip: 'Số đồ án cấp đang chọn' }
    ]);
  }
  const rightTitle = host.querySelector('[data-axis-title="right"]');
  if (rightTitle) rightTitle.textContent = `CẤP ĐANG XEM · ${mapLevelLabel().toUpperCase()}`;
}

/** Đếm lớp HTKT từ catalog chuyên ngành (index.json qua loadFacetCatalog) — không phụ thuộc lớp đang bật. */
async function buildC(host) {
  try {
    await loadFacetCatalog();
  } catch {
    /* fallback: getLayers() có thể đã có từ lần nạp trước */
  }
  // Chỉ bảy ngành trục C (bỏ sdd / lớp quy hoạch khác).
  const layers = (getLayers() || []).filter((l) => l && l.sector && SECTORS.some((s) => s.id === l.sector));
  const bySector = SECTORS.map((s) => ({
    id: s.id,
    label: s.label,
    n: layers.filter((l) => l.sector === s.id).length
  }));
  const labels = bySector.map((r) => r.label);
  const data = bySector.map((r) => r.n);
  paintDonut(host.querySelector('[data-axis-donut]'), 'c-donut', labels, data);
  const legend = host.querySelector('[data-axis-legend]');
  if (legend) legend.innerHTML = legendHtml(labels, data);

  const gt = layers.filter((l) => l.sector === 'giao-thong');
  const gtKinds = countBy(gt, (l) => (l.kind === 'hien-trang' ? 'Hiện trạng' : l.kind === 'quy-hoach' ? 'Quy hoạch' : 'Khác'));
  let gLabels = [...gtKinds.keys()];
  let gData = gLabels.map((k) => gtKinds.get(k) || 0);
  // Giữ thứ tự HT → QH khi có cả hai.
  const order = ['Hiện trạng', 'Quy hoạch', 'Khác'];
  if (gLabels.length) {
    const pairs = order.filter((k) => gtKinds.has(k)).map((k) => [k, gtKinds.get(k) || 0]);
    if (pairs.length) {
      gLabels = pairs.map((p) => p[0]);
      gData = pairs.map((p) => p[1]);
    }
  } else {
    gLabels = ['Hiện trạng', 'Quy hoạch'];
    gData = [0, 0];
  }
  paintBar(host.querySelector('[data-axis-bar]'), 'c-bar', gLabels, gData, ['#38bdf8', '#fbbf24', '#94a3b8']);
  const side = host.querySelector('[data-axis-side]');
  const total = data.reduce((s, n) => s + n, 0);
  if (side) {
    side.innerHTML = tilesHtml([
      { label: 'Tổng lớp HTKT', value: total, tip: `Nguồn: catalog ${catalogSource() || '—'}` },
      { label: 'Ngành có lớp', value: bySector.filter((r) => r.n > 0).length },
      { label: 'Lớp giao thông', value: gt.length }
    ]);
  }
}

async function loadArchItems() {
  if (archItems) return archItems;
  if (archPromise) return archPromise;
  archPromise = fetch(`./data/kien-truc/cong-trinh.json?v=${SHELL_V}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((doc) => {
      archItems = doc?.items || [];
      return archItems;
    })
    .catch(() => {
      archItems = [];
      return archItems;
    });
  return archPromise;
}

async function buildE(host) {
  const items = await loadArchItems();
  const groups = countBy(items, (it) => {
    if (it.nhom === 'A') return 'A. Cơ quan NN';
    if (it.nhom === 'B') return 'B. Tổ chức';
    return it.nhom || 'Khác';
  });
  const labels = [...groups.keys()].sort();
  const data = labels.map((k) => groups.get(k) || 0);
  paintDonut(host.querySelector('[data-axis-donut]'), 'e-donut', labels.length ? labels : ['Chưa có'], labels.length ? data : [0]);
  const legend = host.querySelector('[data-axis-legend]');
  if (legend) legend.innerHTML = legendHtml(labels.length ? labels : ['Chưa có'], labels.length ? data : [0]);

  const wards = countBy(items, (it) => it.phuong || 'Chưa gán');
  const wLabels = [...wards.keys()].sort((a, b) => (wards.get(b) || 0) - (wards.get(a) || 0));
  const wData = wLabels.map((k) => wards.get(k) || 0);
  paintBar(host.querySelector('[data-axis-bar]'), 'e-bar', wLabels.length ? wLabels : ['—'], wLabels.length ? wData : [0]);
  const side = host.querySelector('[data-axis-side]');
  if (side) {
    side.innerHTML = tilesHtml([
      { label: 'Công trình', value: items.length },
      { label: 'Nhóm', value: labels.length },
      { label: 'Phường/xã', value: wLabels.length }
    ]);
  }
}

async function buildF(host) {
  // Chỉ đọc pack đã có trên máy khách (listInvestCatalogItems); không ensure* / không GCS.
  let items = [];
  try {
    const mod = await import('./investLayer.js');
    items = mod.listInvestCatalogItems() || [];
  } catch {
    items = [];
  }
  const byGroup = countBy(items, (it) => investGroupLabel(it.dtGroup || 'khac'));
  let labels = [...byGroup.keys()].sort((a, b) => (byGroup.get(b) || 0) - (byGroup.get(a) || 0));
  if (labels.length > 8) labels = labels.slice(0, 8);
  const data = labels.map((k) => byGroup.get(k) || 0);
  paintDonut(host.querySelector('[data-axis-donut]'), 'f-donut', labels.length ? labels : ['Chưa tải'], labels.length ? data : [0]);
  const legend = host.querySelector('[data-axis-legend]');
  if (legend) legend.innerHTML = legendHtml(labels.length ? labels : ['Chưa tải'], labels.length ? data : [0]);

  const bound = items.filter((it) => it.hasBoundary).length;
  const noBound = items.length - bound;
  paintBar(host.querySelector('[data-axis-bar]'), 'f-bar', ['Có ranh', 'Chưa ranh'], [bound, Math.max(0, noBound)], ['#34d399', '#f87171']);
  const side = host.querySelector('[data-axis-side]');
  if (side) {
    side.innerHTML = tilesHtml([
      { label: 'Tổng dự án', value: items.length, tip: items.length ? '' : 'Mở trục F để nạp pack nếu chưa có' },
      { label: 'Có ranh', value: bound },
      { label: 'Nhóm', value: byGroup.size }
    ]);
  }
}

async function ensureBuilt(axisId) {
  if (axisId === 'xahoi') return;
  const host = ensureHost(axisId);
  if (!host) return;
  if (built.has(axisId) && axisId !== 'quyhoach' && axisId !== 'hatang' && axisId !== 'dautu') {
    // B/C/F có thể đổi khi catalog/level/lớp sẵn sàng — luôn refresh nhẹ
  }
  if (axisId === 'hanhchinh') buildA(host);
  else if (axisId === 'quyhoach') buildB(host);
  else if (axisId === 'hatang') await buildC(host);
  else if (axisId === 'kientruc') await buildE(host);
  else if (axisId === 'dautu') await buildF(host);
  built.add(axisId);
}

function syncPager(axisId) {
  const titles = AXIS_TITLES[axisId];
  if (!titles) return;
  const buttons = document.querySelectorAll('#bpPhonePager button');
  if (buttons[0]) buttons[0].textContent = titles.pager[0];
  if (buttons[1]) buttons[1].textContent = titles.pager[1];
}

function syncBodyAxis(axisId) {
  const id = AXIS_META[axisId] ? axisId : 'quyhoach';
  document.body.dataset.bottomAxis = id;
  document.body.setAttribute('data-bottom-axis', id);
  syncPager(id);
}

/**
 * Áp overview theo trục. Đổi trục thì đóng catalog (dừng poll 90s).
 * Không đổi collapsed; chế độ takeover giữ nguyên.
 */
export async function applyBottomDockAxis(axisId, { closeCatalog = true } = {}) {
  const id = AXIS_META[axisId] ? axisId : (browseState().axis || 'quyhoach');
  const seq = ++applySeq;
  const axisChanged = lastAxis != null && lastAxis !== id;
  if (closeCatalog && axisChanged && document.body.classList.contains('catalog-table-on')) {
    await closeCatalogIfOpen();
  }
  if (seq !== applySeq) return;
  lastAxis = id;
  syncBodyAxis(id);
  if (takeoverOn()) return;
  await ensureBuilt(id);
  if (seq !== applySeq) return;
  // Khẳng định lại sau await (tránh race deep link / đổi trục chồng).
  lastAxis = id;
  syncBodyAxis(id);
  requestAnimationFrame(() => {
    if (seq !== applySeq) return;
    charts.forEach((c) => {
      try { c.resize(); } catch { /* */ }
    });
  });
}

/** Deep link / boot: axis có thể đã set trước listener — gọi lại sau khi panel trục sẵn sàng. */
export function syncBottomDockFromBrowse() {
  return applyBottomDockAxis(browseState().axis || 'quyhoach', { closeCatalog: false });
}

export function refreshBottomDockAxis() {
  const id = browseState().axis || document.body.dataset.bottomAxis || 'quyhoach';
  if (id === 'xahoi' || takeoverOn()) return;
  built.delete(id);
  void ensureBuilt(id);
}

function onAxisShown(e) {
  const id = e?.detail?.id || browseState().axis;
  // Deep link cùng trục: changed=false → không đóng catalog; đổi trục: đóng.
  void applyBottomDockAxis(id, { closeCatalog: e?.detail?.changed !== false });
}

function onLevel() {
  if ((browseState().axis || document.body.dataset.bottomAxis) !== 'quyhoach') return;
  if (takeoverOn()) return;
  built.delete('quyhoach');
  void ensureBuilt('quyhoach');
}

function watchTakeover() {
  const obs = new MutationObserver(() => {
    if (takeoverOn()) return;
    const id = browseState().axis || document.body.dataset.bottomAxis || 'quyhoach';
    void ensureBuilt(id);
  });
  obs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const tp = document.getElementById('terrainProfileHost');
  if (tp) {
    new MutationObserver(() => {
      if (takeoverOn()) return;
      const id = browseState().axis || document.body.dataset.bottomAxis || 'quyhoach';
      void ensureBuilt(id);
    }).observe(tp, { attributes: true, attributeFilter: ['hidden'] });
  }
}

export function initBottomDockAxis() {
  if (wired) return;
  wired = true;
  const axis = browseState().axis || 'quyhoach';
  lastAxis = axis;
  syncBodyAxis(axis);
  document.addEventListener('qh:axis-shown', onAxisShown);
  document.addEventListener(LEVEL_EVENT, onLevel);
  document.addEventListener('infra:ready', () => refreshBottomDockAxis());
  document.addEventListener('qh:axis-a-metrics', () => {
    if ((browseState().axis || document.body.dataset.bottomAxis) === 'hanhchinh' && !takeoverOn()) {
      built.delete('hanhchinh');
      void ensureBuilt('hanhchinh');
    }
  });
  document.addEventListener('qh:invest-data', () => {
    if ((browseState().axis || '') === 'dautu') {
      built.delete('dautu');
      void ensureBuilt('dautu');
    }
  });
  // Catalog chuyên ngành xong → làm mới overview C nếu đang mở.
  onFacet((kind) => {
    if (kind !== 'catalog') return;
    if ((browseState().axis || document.body.dataset.bottomAxis) !== 'hatang') return;
    if (takeoverOn()) return;
    built.delete('hatang');
    void ensureBuilt('hatang');
  });
  watchTakeover();
  void applyBottomDockAxis(axis, { closeCatalog: false });
  // Boot MapLibre: initChuyenNganh/showAxis có thể chạy sau bootBottomPanel — đồng bộ lại.
  setTimeout(() => { void syncBottomDockFromBrowse(); }, 0);
  setTimeout(() => { void syncBottomDockFromBrowse(); }, 800);
}

export function bottomDockAxisLetter(axisId) {
  return AXIS_LETTER[axisId] || '';
}
