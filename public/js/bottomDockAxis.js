// Dock dưới theo trục A–F: overview biểu đồ mặc định; catalog / thẩm định / lát cắt / in thắng khi mở.
// Nguồn sự thật: browseState().axis. Không đụng DOM trục D (.bp-part1 / .bp-part2).
import {
  AXES, browseState, FACET_LEVELS, schemesAt, getLayers, SECTORS, WARD_NAMES,
  loadFacetCatalog, onFacet, catalogSource
} from './facetStore.js';
import { URBANS_614, WARDS_614 } from './urbanStatus.js';
import { URBANS } from './urbanClass.js';
import { DVHC_WARDS } from './dvhcStats.js';
import { summarizeGreenGrowth } from './greenGrowth.js';
import { renderAxisATables, syncAxisAWardSelector } from './uiComponents.js';
import { state } from './state.js';
import { LEVEL_EVENT } from './mapLevel.js';
import { investGroupLabel } from './investClassify.js';
import { findCatalogWardsInText } from './catalogTableCore.js';
import { SHELL_V } from './gbaVersion.js';
import { escapeHtml } from './utils.js';
import { bottomPanelOverviewToolbarHtml } from './bottomPanelToolbar.js';
import { mountDttmExportButton } from './dttmExport.js';

/** Người dùng đã đóng catalog trên trục B — không tự mở lại khi chỉ đổi cấp QHC/QHPK/QHCT. */
let bCatalogUserClosed = false;
/** Người dùng đã đóng catalog trên trục F — không tự mở lại đến khi bấm nút danh mục. */
let fCatalogUserClosed = false;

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

/**
 * Panel đáy chung mọi tab con trục B: danh mục «PHÂN LOẠI / THỐNG KÊ QUY HOẠCH».
 * Không lọc theo cấp bản đồ — lọc cấp qua droplist «Tất cả cấp» trong panel.
 */
async function openAxisBCatalogShared() {
  if (bCatalogUserClosed) return;
  // Dock đang thu (HTML bottom-collapsed / người dùng thu): không gọi openCatalogTable
  // vì hàm đó setBottomPanelCollapsed(false) — giữ thu lúc boot và khi đổi trục.
  if (document.body.classList.contains('bottom-collapsed')) return;
  if (document.body.classList.contains('catalog-table-on')) return;
  if (document.body.classList.contains('project-review')) return;
  if (document.body.classList.contains('print-preview-on')) return;
  const tp = document.getElementById('terrainProfileHost');
  if (tp && !tp.hidden) return;
  try {
    const mod = await import('./catalogTable.js');
    await mod.openCatalogTable({ source: 'plan' });
  } catch { /* catalog chưa sẵn sàng */ }
}

/** Panel đáy trục F: danh mục dự án + biểu đồ (giống kiểu B). */
async function openAxisFCatalogShared() {
  if (fCatalogUserClosed) return;
  if (document.body.classList.contains('bottom-collapsed')) return;
  if (document.body.classList.contains('catalog-table-on')) return;
  if (document.body.classList.contains('project-review')) return;
  if (document.body.classList.contains('print-preview-on')) return;
  const tp = document.getElementById('terrainProfileHost');
  if (tp && !tp.hidden) return;
  try {
    const mod = await import('./catalogTable.js');
    await mod.openCatalogTable({ source: 'invest' });
  } catch { /* catalog chưa sẵn sàng */ }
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
    left: 'PHÂN LOẠI QUY HOẠCH',
    right: 'THỐNG KÊ QUY HOẠCH',
    pager: ['Phân loại', 'Thống kê']
  },
  hatang: {
    left: 'LỚP HTKT THEO NGÀNH',
    right: 'HIỆN TRẠNG / QUY HOẠCH THEO NGÀNH',
    pager: ['Theo ngành', 'Giao thông']
  },
  xahoi: {
    left: 'CƠ CẤU ĐẤT HẠ TẦNG',
    right: 'BẢNG TỔNG HỢP HẠ TẦNG',
    pager: ['Cơ cấu đất', 'Bảng tổng hợp']
  },
  kientruc: {
    left: 'CÔNG TRÌNH THEO NHÓM',
    right: 'QUY CHẾ QLKT: LOẠI CÔNG TRÌNH',
    pager: ['Theo nhóm', 'Theo phường']
  },
  dautu: {
    left: 'DỰ ÁN THEO NHÓM',
    right: 'SỐ DỰ ÁN THEO PHƯỜNG / XÃ',
    pager: ['Theo nhóm', 'Theo phường']
  }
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
    mountDttmExportButton(host);
    return host;
  }
  const wrap = document.getElementById('bottomAxisHosts');
  if (!wrap) return null;
  const titles = AXIS_TITLES[axisId] || { left: axisId, right: axisId };
  host = document.createElement('div');
  host.className = 'bp-axis-host';
  host.dataset.axis = axisId;
  host.innerHTML = CEF_AXES.has(axisId) ? cefHostHtml(axisId, titles) : `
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
  mountDttmExportButton(host);
  return host;
}


const CEF_AXES = new Set(['hatang', 'kientruc']);
const CEF_PAGES = {
  hatang: {
    left: [
      { title: 'LỚP HTKT THEO NGÀNH', next: 'Loại hình học', hint: 'Xoay trang: số lớp theo loại hình học (Đường / Điểm / Vùng)' },
      { title: 'LỚP HTKT THEO LOẠI HÌNH HỌC', next: 'Theo ngành', hint: 'Xoay trang: số lớp theo 7 ngành hạ tầng' }
    ]
  },
  kientruc: {
    left: [
      { title: 'CÔNG TRÌNH THEO NHÓM', next: 'Xếp hạng', hint: 'Xoay trang: công trình theo xếp hạng di sản' },
      { title: 'CÔNG TRÌNH THEO XẾP HẠNG', next: 'Theo nhóm', hint: 'Xoay trang: công trình theo nhóm A/B' }
    ],
    right: [
      { title: 'QUY CHẾ QLKT: LOẠI CÔNG TRÌNH', next: 'Phạm vi', hint: 'Xoay trang: 24 phạm vi áp dụng của Quy chế' },
      { title: 'QUY CHẾ QLKT: PHẠM VI ÁP DỤNG', next: 'Loại công trình', hint: 'Xoay trang: loại công trình theo nhóm quy chế' }
    ]
  }
};
const cefTurn = new Map();

function cefControls(axisId, side) {
  const pages = CEF_PAGES[axisId]?.[side];
  if (!pages) return '';
  return [
    '        <div class="flip-controls" data-html2canvas-ignore="true">',
    '          <span class="flip-dots" data-cef-dots="' + side + '"><i class="active" data-page="0" title="' + escapeHtml(pages[0].title) + '"></i><i data-page="1" title="' + escapeHtml(pages[1].title) + '"></i></span>',
    '          <button type="button" class="bp-btn" data-cef-flip="' + side + '" title="' + escapeHtml(pages[0].hint) + '"><svg class="ico"><use href="#i-flip"/></svg>' + escapeHtml(pages[0].next) + '</button>',
    '        </div>'
  ].join('\n');
}

function cefDonutFace(page, donutAttr, legendAttr) {
  return [
    '          <div class="flip-face ' + (page ? 'flip-back' : 'flip-front') + '" data-page="' + page + '"' + (page ? ' aria-hidden="true"' : '') + '>',
    '            <div class="bp-axis-body">',
    '              <div class="bp-pie-inner">',
    '                <div class="pie-chart-wrap"><canvas ' + donutAttr + '></canvas></div>',
    '                <div class="bp-axis-legend" ' + legendAttr + '></div>',
    '              </div>',
    '            </div>',
    '          </div>'
  ].join('\n');
}

function cefHostHtml(axisId, titles) {
  const leftFlip = !!CEF_PAGES[axisId]?.left;
  const rightFlip = !!CEF_PAGES[axisId]?.right;
  const leftBody = leftFlip
    ? '\n      <div class="flip-card bp-cef-flip" data-cef-card="left" data-page="0">\n        <div class="flip-inner">\n'
      + cefDonutFace(0, 'data-axis-donut', 'data-axis-legend') + '\n' + cefDonutFace(1, 'data-axis-donut2', 'data-axis-legend2')
      + '\n        </div>\n      </div>'
    : '\n      <div class="bp-axis-body">\n        <div class="bp-pie-inner">\n          <div class="pie-chart-wrap"><canvas data-axis-donut></canvas></div>\n          <div class="bp-axis-legend" data-axis-legend></div>\n        </div>\n      </div>';
  const rightBody = rightFlip
    ? '\n      <div class="flip-card bp-cef-flip" data-cef-card="right" data-page="0">\n        <div class="flip-inner">'
      + '\n          <div class="flip-face flip-front" data-page="0">\n            <div class="bp-axis-body bp-axis-body-right bp-cef-right"><div class="bp-chart-wrap"><canvas data-axis-bar></canvas></div></div>\n          </div>'
      + '\n          <div class="flip-face flip-back" data-page="1" aria-hidden="true">\n            <div class="bp-axis-body bp-axis-body-right"><div class="bp-chart-wrap"><canvas data-axis-bar2></canvas></div><div class="bp-axis-side" data-axis-side2></div></div>\n          </div>'
      + '\n        </div>\n      </div>'
    : '\n      <div class="bp-axis-body bp-axis-body-right bp-cef-right">\n        <div class="bp-chart-wrap"><canvas data-axis-bar></canvas></div>\n        <div class="bp-axis-side" data-axis-side></div>\n      </div>';
  return '\n    <div class="bp-part bp-part1">\n      <div class="bp-part-head">\n        <div class="bp-title-wrap">\n          <b class="bp-part-title" data-axis-title="left">' + escapeHtml(titles.left) + '</b>\n        </div>\n' + cefControls(axisId, 'left')
    + '\n      </div>' + leftBody
    + '\n    </div>\n    <div class="bp-part bp-part2">\n      <div class="bp-part-head">\n        <div class="bp-title-wrap">\n          <b class="bp-part-title" data-axis-title="right">' + escapeHtml(titles.right) + '</b>\n        </div>\n' + cefControls(axisId, 'right')
    + '\n        ' + bottomPanelOverviewToolbarHtml()
    + '\n      </div>' + rightBody
    + '\n    </div>';
}

function setCefTurn(host, side, turn) {
  const axisId = host.dataset.axis;
  const pages = CEF_PAGES[axisId]?.[side];
  const card = host.querySelector('[data-cef-card="' + side + '"]');
  if (!pages || !card) return;
  const t = Math.max(0, turn);
  cefTurn.set(axisId + ':' + side, t);
  const page = t % pages.length;
  card.dataset.page = String(page);
  card.querySelectorAll('.flip-face').forEach((f) => f.setAttribute('aria-hidden', String(Number(f.dataset.page) !== page)));
  const title = host.querySelector('[data-axis-title="' + side + '"]');
  if (title) title.textContent = pages[page].title;
  const btn = host.querySelector('[data-cef-flip="' + side + '"]');
  if (btn) {
    btn.innerHTML = '<svg class="ico"><use href="#i-flip"/></svg>' + escapeHtml(pages[page].next);
    btn.title = pages[page].hint;
  }
  host.querySelectorAll('[data-cef-dots="' + side + '"] i').forEach((d) => d.classList.toggle('active', Number(d.dataset.page) === page));
  requestAnimationFrame(() => charts.forEach((c) => { try { c.resize(); } catch { /* */ } }));
}

function wireCefFlip(host) {
  const axisId = host.dataset.axis;
  if (!CEF_AXES.has(axisId) || host.dataset.cefWired === '1') return;
  host.dataset.cefWired = '1';
  for (const side of ['left', 'right']) {
    if (!CEF_PAGES[axisId]?.[side]) continue;
    host.querySelector('[data-cef-flip="' + side + '"]')?.addEventListener('click', () => {
      setCefTurn(host, side, (cefTurn.get(axisId + ':' + side) || 0) + 1);
    });
    host.querySelector('[data-cef-dots="' + side + '"]')?.addEventListener('click', (e) => {
      const dot = e.target.closest('i[data-page]');
      if (dot) setCefTurn(host, side, Number(dot.dataset.page));
    });
    setCefTurn(host, side, cefTurn.get(axisId + ':' + side) || 0);
  }
}

function cefTilesHtml(items) {
  return '<div class="bp-axis-tiles bp-cef-tiles">' + items.map((it) =>
    '<div class="bp-axis-tile" title="' + escapeHtml(it.tip || it.label) + '"><b>' + escapeHtml(String(it.value)) + '</b><span>' + escapeHtml(it.label) + '</span></div>'
  ).join('') + '</div>';
}

const HT_QH_COLORS = { ht: '#38bdf8', qh: '#fbbf24' };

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

function buildB(host) {
  // Overview dự phòng khi đóng catalog: cùng nội dung mọi cấp (không tách panel QHC/QHPK/QHCT).
  const rows = facetLevelCounts();
  const labels = rows.map((r) => r.label);
  const data = rows.map((r) => r.n);
  paintDonut(host.querySelector('[data-axis-donut]'), 'b-donut', labels, data);
  const legend = host.querySelector('[data-axis-legend]');
  if (legend) legend.innerHTML = legendHtml(labels, data);

  const barColors = ['#38bdf8', '#f59e0b', '#a78bfa', '#22d3ee'];
  paintBar(host.querySelector('[data-axis-bar]'), 'b-bar', labels, data, barColors);
  const side = host.querySelector('[data-axis-side]');
  const total = data.reduce((s, n) => s + n, 0);
  if (side) {
    side.innerHTML = tilesHtml([
      { label: 'Tổng đồ án', value: total },
      ...rows.map((r) => ({ label: r.label, value: r.n, tip: 'Số đồ án cấp ' + r.label }))
    ]);
  }
  const leftTitle = host.querySelector('[data-axis-title="left"]');
  if (leftTitle) leftTitle.textContent = 'PHÂN LOẠI QUY HOẠCH';
  const rightTitle = host.querySelector('[data-axis-title="right"]');
  if (rightTitle) rightTitle.textContent = 'THỐNG KÊ QUY HOẠCH';
}

/** Đếm lớp HTKT từ catalog chuyên ngành (index.json qua loadFacetCatalog) — không phụ thuộc lớp đang bật. */
async function buildC(host) {
  wireCefFlip(host);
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

  // Mặt xoay trái: loại hình học.
  const geomDefs = [
    { label: 'Đường', test: (g) => g === 'LineString' || g === 'MultiLineString' },
    { label: 'Điểm', test: (g) => g === 'Point' || g === 'MultiPoint' },
    { label: 'Vùng', test: (g) => g === 'Polygon' || g === 'MultiPolygon' }
  ];
  const geomColors = ['#22d3ee', '#f472b6', '#a3e635', '#94a3b8'];
  const gData = geomDefs.map((d) => layers.filter((l) => d.test(String(l.geomType || ''))).length);
  const gLabels = geomDefs.map((d) => d.label);
  const other = layers.length - gData.reduce((a, b) => a + b, 0);
  if (other > 0) { gLabels.push('Hỗn hợp / khác'); gData.push(other); }
  paintDonut(host.querySelector('[data-axis-donut2]'), 'c-geom', gLabels, gData, geomColors);
  const legend2 = host.querySelector('[data-axis-legend2]');
  if (legend2) legend2.innerHTML = legendHtml(gLabels, gData, geomColors);

  // Phải: cột chồng 7 ngành × Hiện trạng / Quy hoạch.
  const ht = SECTORS.map((s) => layers.filter((l) => l.sector === s.id && l.kind === 'hien-trang').length);
  const qh = SECTORS.map((s) => layers.filter((l) => l.sector === s.id && l.kind !== 'hien-trang').length);
  paintGroupedBar(host.querySelector('[data-axis-bar]'), 'c-bar', labels, [
    { label: 'Hiện trạng', data: ht, backgroundColor: HT_QH_COLORS.ht, borderRadius: 2 },
    { label: 'Quy hoạch', data: qh, backgroundColor: HT_QH_COLORS.qh, borderRadius: 2 }
  ], { stacked: true });

  const side = host.querySelector('[data-axis-side]');
  const total = layers.length;
  const lvl = (ids) => layers.filter((l) => ids.includes(l.level)).length;
  const schemes = new Set(layers.map((l) => l.scheme).filter(Boolean)).size;
  if (side) {
    side.innerHTML = cefTilesHtml([
      { label: 'Tổng lớp HTKT', value: total, tip: 'Nguồn: catalog ' + (catalogSource() || '—') },
      { label: 'Lớp QHC', value: lvl(['QHC', 'QHC25', 'QHC10']) },
      { label: 'Lớp QHPK', value: lvl(['QHPK']) },
      { label: 'Lớp QHCT', value: lvl(['QHCT']) },
      { label: 'Đồ án có HTKT', value: schemes }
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

let quyCheDocs = null;
let quyChePromise = null;
/** Quy chế QLKT: 2 file tĩnh đã đóng gói sẵn (không gọi máy chủ mới). */
async function loadQuyCheDocs() {
  if (quyCheDocs) return quyCheDocs;
  if (quyChePromise) return quyChePromise;
  const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  quyChePromise = Promise.all([
    get('./data/kien-truc/quy-che-loai-ct.json?v=' + SHELL_V),
    get('./data/kien-truc/quy-che-pham-vi.json?v=' + SHELL_V)
  ]).then(([loai, phamVi]) => {
    quyCheDocs = { loai: loai || { items: [], nhom: [] }, phamVi: phamVi || { items: [] } };
    return quyCheDocs;
  });
  return quyChePromise;
}

const XEP_HANG_ORDER = ['Cấp quốc gia', 'Cấp tỉnh', 'Cấp thành phố', 'Không'];
const XEP_HANG_COLORS = { 'Cấp quốc gia': '#f87171', 'Cấp tỉnh': '#fbbf24', 'Cấp thành phố': '#38bdf8', 'Không': '#64748b' };

async function buildE(host) {
  wireCefFlip(host);
  const [items, qc] = await Promise.all([loadArchItems(), loadQuyCheDocs()]);
  const groups = countBy(items, (it) => {
    if (it.nhom === 'A') return 'A. Cơ quan NN';
    if (it.nhom === 'B') return 'B. Tổ chức';
    return it.nhom || 'Khác';
  });
  const labels = [...groups.keys()].sort();
  const data = labels.map((k) => groups.get(k) || 0);
  const grpColors = ['#38bdf8', '#a78bfa', '#94a3b8'];
  paintDonut(host.querySelector('[data-axis-donut]'), 'e-donut', labels.length ? labels : ['Chưa có'], labels.length ? data : [0], grpColors);
  const legend = host.querySelector('[data-axis-legend]');
  if (legend) legend.innerHTML = legendHtml(labels.length ? labels : ['Chưa có'], labels.length ? data : [0], grpColors);

  // Mặt xoay trái: xếp hạng.
  const xh = countBy(items, (it) => String(it.xepHang || '').trim() || 'Chưa rõ');
  const xLabels = [...xh.keys()].sort((a, b) => {
    const ia = XEP_HANG_ORDER.indexOf(a); const ib = XEP_HANG_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const xData = xLabels.map((k) => xh.get(k) || 0);
  const xColors = xLabels.map((k, i) => XEP_HANG_COLORS[k] || CHART_COLORS[i % CHART_COLORS.length]);
  paintDonut(host.querySelector('[data-axis-donut2]'), 'e-rank', xLabels.length ? xLabels : ['Chưa có'], xLabels.length ? xData : [0], xColors.length ? xColors : CHART_COLORS);
  const legend2 = host.querySelector('[data-axis-legend2]');
  if (legend2) legend2.innerHTML = legendHtml(xLabels.length ? xLabels : ['Chưa có'], xLabels.length ? xData : [0], xColors);

  // Phải mặt 0: loại công trình theo 6 nhóm quy chế.
  const loaiItems = qc.loai.items || [];
  const nhomDefs = Array.isArray(qc.loai.nhom) ? qc.loai.nhom : [];
  const shortName = (t) => String(t || '').replace(/\s*\(.*\)\s*$/, '').replace('Tôn giáo, tín ngưỡng & Di sản', 'Tôn giáo, di sản');
  const nLabels = nhomDefs.map((n) => shortName(n.ten || n.id));
  const nData = nhomDefs.map((n) => loaiItems.filter((it) => it.nhom === n.id).length);
  paintBar(host.querySelector('[data-axis-bar]'), 'e-bar', nLabels.length ? nLabels : ['—'], nLabels.length ? nData : [0], ['#38bdf8', '#22d3ee', '#34d399', '#fbbf24', '#fb923c', '#a78bfa']);

  // Phải mặt 1: phạm vi áp dụng.
  const pv = qc.phamVi.items || [];
  const withSoDo = pv.filter((x) => Array.isArray(x.trangSoDo) && x.trangSoDo.length).length;
  const withThumb = pv.filter((x) => x.thumb).length;
  const withDieu = pv.filter((x) => Array.isArray(x.trangDieuKhoan) && x.trangDieuKhoan.length).length;
  paintGroupedBar(host.querySelector('[data-axis-bar2]'), 'e-pv', ['Có sơ đồ', 'Có trang điều khoản', 'Có ảnh thu nhỏ'], [
    { label: 'Có', data: [withSoDo, withDieu, withThumb], backgroundColor: '#34d399', borderRadius: 2 },
    { label: 'Chưa có', data: [pv.length - withSoDo, pv.length - withDieu, pv.length - withThumb], backgroundColor: 'rgba(148,163,184,0.35)', borderRadius: 2 }
  ], { horizontal: true, stacked: true });
  const side2 = host.querySelector('[data-axis-side2]');
  if (side2) {
    side2.innerHTML = cefTilesHtml([
      { label: 'Công trình', value: items.length },
      { label: 'Loại CT quy chế', value: loaiItems.length },
      { label: 'Phạm vi áp dụng', value: pv.length }
    ]);
  }
}

function investSheetPlace(it) {
  const row = it?.sheet;
  if (!row || typeof row !== 'object') return '';
  const key = Object.keys(row).find((k) => /địa điểm/i.test(k));
  return key ? String(row[key] || '').trim() : '';
}

function shortWardTick(name) {
  return String(name || '')
    .replace(/^Phường\s+/i, 'P. ')
    .replace(/^Xã\s+/i, 'X. ');
}

/** Overview dự phòng khi đóng catalog F: 1/5 donut nhóm + 4/5 cột theo 40 phường/xã. */
async function buildF(host) {
  let items = [];
  try {
    const mod = await import('./investLayer.js');
    items = mod.listInvestCatalogItems() || [];
  } catch {
    items = [];
  }
  const byGroup = countBy(items, (it) => investGroupLabel(it.dtGroup || 'khac'));
  let labels = [...byGroup.keys()].sort((a, b) => (byGroup.get(b) || 0) - (byGroup.get(a) || 0));
  if (labels.length > 10) labels = labels.slice(0, 10);
  const data = labels.map((k) => byGroup.get(k) || 0);
  paintDonut(host.querySelector('[data-axis-donut]'), 'f-donut', labels.length ? labels : ['Chưa tải'], labels.length ? data : [0]);
  const legend = host.querySelector('[data-axis-legend]');
  if (legend) {
    legend.classList.add('bp-axis-legend-tight');
    legend.innerHTML = legendHtml(labels.length ? labels : ['Chưa tải'], labels.length ? data : [0]);
  }

  const wards = Array.isArray(WARD_NAMES) && WARD_NAMES.length ? WARD_NAMES : Object.keys(DVHC_WARDS || {});
  const counts = wards.map(() => 0);
  let unmatched = 0;
  for (const it of items) {
    const found = findCatalogWardsInText([investSheetPlace(it), it.title || ''].join(' '), wards);
    if (!found.length) {
      unmatched += 1;
      continue;
    }
    for (const w of found) {
      const i = wards.indexOf(w);
      if (i >= 0) counts[i] += 1;
    }
  }
  const barLabels = wards.map(shortWardTick);
  paintBar(host.querySelector('[data-axis-bar]'), 'f-ward', barLabels, counts, ['#38bdf8']);
  const side = host.querySelector('[data-axis-side]');
  if (side) {
    side.innerHTML = tilesHtml([
      { label: 'Tổng dự án', value: items.length, tip: items.length ? '' : 'Mở trục F để nạp pack nếu chưa có' },
      { label: 'Có gắn phường', value: items.length - unmatched },
      { label: 'Chưa gán PX', value: unmatched }
    ]);
  }
  const leftTitle = host.querySelector('[data-axis-title="left"]');
  if (leftTitle) leftTitle.textContent = 'DỰ ÁN THEO NHÓM';
  const rightTitle = host.querySelector('[data-axis-title="right"]');
  if (rightTitle) rightTitle.textContent = 'SỐ DỰ ÁN THEO PHƯỜNG / XÃ';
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
  if (axisChanged && id === 'quyhoach') bCatalogUserClosed = false;
  if (axisChanged && id === 'dautu') fCatalogUserClosed = false;
  lastAxis = id;
  syncBodyAxis(id);
  // Trục B: panel đáy chung = catalog thống kê (mọi tab con QHC/QHPK/QHCT…).
  if (id === 'quyhoach' && !bCatalogUserClosed) {
    await openAxisBCatalogShared();
    if (seq !== applySeq) return;
    if (document.body.classList.contains('catalog-table-on')) {
      lastAxis = id;
      syncBodyAxis(id);
      return;
    }
  }
  // Trục F: catalog dự án + biểu đồ (dock 1/5+4/5; phóng to giống B).
  if (id === 'dautu' && !fCatalogUserClosed) {
    await openAxisFCatalogShared();
    if (seq !== applySeq) return;
    if (document.body.classList.contains('catalog-table-on')) {
      lastAxis = id;
      syncBodyAxis(id);
      return;
    }
  }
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
  // Đổi cấp bản đồ (QHC/QHPK/QHCT…) không tách panel đáy — giữ catalog chung hoặc overview thống nhất.
  if ((browseState().axis || document.body.dataset.bottomAxis) !== 'quyhoach') return;
  if (document.body.classList.contains('catalog-table-on')) return;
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


/** Mở lại panel dưới (nút mũi tên góc phải): catalog B/F mặc định hoặc overview; resize biểu đồ. */
function watchBottomReopen() {
  let wasCollapsed = document.body.classList.contains('bottom-collapsed');
  new MutationObserver(() => {
    const now = document.body.classList.contains('bottom-collapsed');
    const reopened = wasCollapsed && !now;
    wasCollapsed = now;
    if (!reopened) return;
    const id = browseState().axis || document.body.dataset.bottomAxis || 'quyhoach';
    if (!takeoverOn()) {
      // Boot giữ thu → mở lại: áp catalog B/F (openCatalogTable mới được phép expand).
      if (id === 'quyhoach' && !bCatalogUserClosed) {
        void openAxisBCatalogShared();
      } else if (id === 'dautu' && !fCatalogUserClosed) {
        void openAxisFCatalogShared();
      } else if (id !== 'xahoi') {
        void ensureBuilt(id);
      }
    }
    const kick = () => {
      charts.forEach((c) => { try { c.resize(); c.update('none'); } catch { /* */ } });
      window.dispatchEvent(new Event('resize'));
    };
    requestAnimationFrame(kick);
    setTimeout(kick, 320);
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

export function initBottomDockAxis() {
  if (wired) return;
  wired = true;
  const axis = browseState().axis || 'quyhoach';
  lastAxis = axis;
  syncBodyAxis(axis);
  document.addEventListener('qh:axis-shown', onAxisShown);
  document.addEventListener(LEVEL_EVENT, onLevel);
  document.addEventListener('qh:catalog-user-closed', () => {
    const ax = browseState().axis || document.body.dataset.bottomAxis;
    if (ax === 'quyhoach') bCatalogUserClosed = true;
    if (ax === 'dautu') fCatalogUserClosed = true;
  });
  document.addEventListener('qh:catalog-user-opened', () => {
    bCatalogUserClosed = false;
    fCatalogUserClosed = false;
  });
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
  watchBottomReopen();
  void applyBottomDockAxis(axis, { closeCatalog: false });
  // Boot MapLibre: initChuyenNganh/showAxis có thể chạy sau bootBottomPanel — đồng bộ lại.
  setTimeout(() => { void syncBottomDockFromBrowse(); }, 0);
  setTimeout(() => { void syncBottomDockFromBrowse(); }, 800);
}

export function bottomDockAxisLetter(axisId) {
  return AXIS_LETTER[axisId] || '';
}
