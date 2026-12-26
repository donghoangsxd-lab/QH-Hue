// Đếm lượt mở trang, tính năng và từ khóa. Gộp trên máy khách, tối đa hai lần gửi mỗi phiên.
import { geeApi, contributeApi } from './api.js';
import { unitsFromApproved } from './usageUnits.js';
import { state } from './state.js';
import { isFullAdmin } from './authRole.js';
import { escapeHtml } from './utils.js';
import { LAYER_SEARCH_EVENT } from './utils.js';

const OPEN_KEY = 'qh_usage_opened';
const SEND_KEY = 'qh_usage_sends';
const STATIC_PORTS = new Set(['5500', '5501', '8080', '8000', '8766', '8791']);
const CLICKS = {
  btnMeasurePick: 'measure',
  btnPrintA3: 'print',
  btnToggleCompare: 'split',
  btnPropose: 'propose',
  btnDataContribute: 'contribute',
  btnSketch: 'sketch',
  btnToggle2d3d: 'view3d',
  btnOpenCatalogPlan: 'catalog-plan',
  btnOpenCatalogInvest: 'catalog-invest',
  btnOverview: 'intro',
  btnWhatsNew: 'whats-new',
  btnDockLegend: 'legend',
  btnDockBase: 'basemap',
  btnDockEnv: 'env'
};
const AXES = new Set(['hanhchinh', 'quyhoach', 'hatang', 'xahoi', 'kientruc', 'dautu']);

const pending = { opens: 0, features: {}, keywords: [] };
let flushTimer = 0;
let started = false;
let axisReadyAt = 0;
let lastKeyword = '';
let lastKeywordAt = 0;

function skipSend() {
  return location.protocol === 'file:' || STATIC_PORTS.has(String(location.port));
}

function sends() {
  try { return Number(sessionStorage.getItem(SEND_KEY)) || 0; } catch { return 0; }
}

function bumpSend() {
  try { sessionStorage.setItem(SEND_KEY, String(sends() + 1)); } catch { /* */ }
}

function hasPending() {
  return pending.opens > 0 || pending.keywords.length > 0 || Object.keys(pending.features).length > 0;
}

function noteFeature(id) {
  if (!id) return;
  pending.features[id] = Math.min(20, (pending.features[id] || 0) + 1);
  scheduleFlush();
}

function noteKeyword(raw, featureId) {
  const label = String(raw || '').replace(/\s+/g, ' ').trim();
  if (label.length < 2 || label.length > 40) return;
  const now = Date.now();
  if (label === lastKeyword && now - lastKeywordAt < 800) return;
  lastKeyword = label;
  lastKeywordAt = now;
  if (pending.keywords.length < 8) pending.keywords.push(label);
  if (featureId) noteFeature(featureId);
  else scheduleFlush();
}

function takePending() {
  const body = {
    opens: pending.opens ? 1 : 0,
    features: { ...pending.features },
    keywords: pending.keywords.slice()
  };
  pending.opens = 0;
  pending.features = {};
  pending.keywords = [];
  return body;
}

function scheduleFlush() {
  if (flushTimer || sends() >= 2) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = 0;
    void flush(false);
  }, 4000);
}

async function flush(leaving) {
  if (skipSend() || !hasPending() || sends() >= 2) return;
  const body = takePending();
  bumpSend();
  const url = geeApi('action=recordUsage');
  const payload = JSON.stringify(body);
  try {
    if (leaving && navigator.sendBeacon) {
      const ok = navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }));
      if (ok) return;
    }
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true
    });
  } catch { /* mạng lỗi thì bỏ lượt này, không thử vòng */ }
}

function onClick(e) {
  const btn = e.target && e.target.closest ? e.target.closest('button, [id]') : null;
  if (!btn || !btn.id) return;
  const id = CLICKS[btn.id];
  if (id) noteFeature(id);
}

function wireSearch() {
  const quick = document.getElementById('quickLaunchInput');
  if (quick) {
    quick.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') noteKeyword(quick.value, 'search-quick');
    });
  }
  document.getElementById('quickLaunchList')?.addEventListener('mousedown', () => {
    if (quick) noteKeyword(quick.value, 'search-quick');
  });
  document.addEventListener(LAYER_SEARCH_EVENT, (e) => {
    noteKeyword(e.detail && e.detail.query, 'search-layer');
  });
  const catalog = document.getElementById('catalogSearch');
  if (catalog) {
    catalog.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') noteKeyword(catalog.value, 'search-catalog');
    });
  }
}

function rankHtml(rows, empty) {
  if (!rows || !rows.length) return `<p class="usage-empty">${empty}</p>`;
  return `<ol class="usage-rank">${rows.map((row) => (
    `<li><span>${escapeHtml(row.label)}</span><b>${Number(row.n) || 0}</b></li>`
  )).join('')}</ol>`;
}

function unitHtml(units, unitError) {
  if (unitError) return `<p class="usage-empty">${escapeHtml(unitError)}</p>`;
  if (!units || !units.length) return '<p class="usage-empty">Chưa có phòng ban, đơn vị nào có hồ sơ đã duyệt.</p>';
  return `<ol class="usage-rank">${units.map((row) => (
    `<li><span>${escapeHtml(row.label)}</span><b>${Number(row.n) || 0}</b></li>`
  )).join('')}</ol>`;
}

function renderDashboard(data, units, unitError) {
  const body = document.getElementById('usageStatsBody');
  if (!body) return;
  body.innerHTML = `
    <div class="usage-kpis">
      <div><small>Hôm nay</small><b>${Number(data.today) || 0}</b></div>
      <div><small>Tháng này</small><b>${Number(data.month) || 0}</b></div>
      <div><small>Tổng lượt mở</small><b>${Number(data.opens) || 0}</b></div>
    </div>
    <h3>10 tính năng dùng nhiều nhất</h3>
    ${rankHtml(data.features, 'Chưa có lượt dùng tính năng.')}
    <h3>10 từ khóa tìm kiếm nhiều nhất</h3>
    ${rankHtml(data.keywords, 'Chưa có từ khóa tìm kiếm.')}
    <h3>Phòng ban, đơn vị đã cung cấp dữ liệu</h3>
    <p class="usage-note">Gom từ hồ sơ tích hợp đã duyệt. Số bên phải là số gói.</p>
    ${unitHtml(units, unitError)}
  `;
}

async function openDashboard() {
  if (!isFullAdmin()) return;
  const modal = document.getElementById('usageStatsModal');
  const body = document.getElementById('usageStatsBody');
  if (!modal || !body) return;
  modal.hidden = false;
  body.textContent = 'Đang tải…';
  try {
    const res = await fetch(geeApi('action=getUsageStats'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.authToken || ''}`
      },
      body: '{}'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || 'Không đọc được thống kê');
    let units = [];
    let unitError = '';
    try {
      const unitRes = await fetch(contributeApi('', 'status=approved'), {
        headers: { Authorization: `Bearer ${state.authToken || ''}` },
        cache: 'no-store'
      });
      const unitData = await unitRes.json().catch(() => ({}));
      if (!unitRes.ok || unitData.error) throw new Error(unitData.message || 'Không đọc được danh sách đơn vị');
      units = unitsFromApproved(unitData.items);
    } catch (err) {
      unitError = err.message || 'Không đọc được danh sách đơn vị';
    }
    renderDashboard(data, units, unitError);
  } catch (err) {
    body.textContent = err.message || 'Không đọc được thống kê';
  }
}

function closeDashboard() {
  const modal = document.getElementById('usageStatsModal');
  if (modal) modal.hidden = true;
}

function syncAdminButton() {
  const btn = document.getElementById('btnUsageStats');
  if (btn) btn.style.display = isFullAdmin() ? '' : 'none';
  if (!isFullAdmin()) closeDashboard();
}

export function initUsageStats() {
  if (started) return;
  started = true;
  axisReadyAt = Date.now() + 2000;
  try {
    if (!sessionStorage.getItem(OPEN_KEY)) {
      sessionStorage.setItem(OPEN_KEY, '1');
      pending.opens = 1;
      scheduleFlush();
    }
  } catch {
    pending.opens = 1;
    scheduleFlush();
  }
  document.addEventListener('click', onClick, true);
  document.addEventListener('qh:axis-tab', (e) => {
    if (Date.now() < axisReadyAt) return;
    const id = e.detail && e.detail.id;
    if (AXES.has(id)) noteFeature(`axis-${id}`);
  });
  document.addEventListener('qh-plan-info', () => noteFeature('lot'));
  document.addEventListener('qh:project-info', () => noteFeature('scheme'));
  wireSearch();
  document.getElementById('btnUsageStats')?.addEventListener('click', () => { void openDashboard(); });
  document.getElementById('btnUsageStatsClose')?.addEventListener('click', closeDashboard);
  document.getElementById('usageStatsModal')?.addEventListener('click', (e) => {
    if (e.target && e.target.id === 'usageStatsModal') closeDashboard();
  });
  document.addEventListener('auth:change', syncAdminButton);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeDashboard();
  });
  window.addEventListener('pagehide', () => { void flush(true); });
  syncAdminButton();
}
