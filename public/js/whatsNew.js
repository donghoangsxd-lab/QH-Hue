// Chuông «Có gì mới»: file tĩnh, không gọi máy chủ. Không tự mở panel.
// Lần đầu ghi lastSeen = nay nên không có chấm đỏ; bấm chuông vẫn xem 5 mục gần nhất.
import { dataAssetVersion } from './dataManifest.js';
import { escapeHtml, announceFloat, FLOAT_OPEN_EVENT } from './utils.js';
import { pickWhatsNew, hasUnread } from './whatsNewCore.js';

const SEEN_KEY = 'qhhue_whats_new_seen';
const $ = (id) => document.getElementById(id);

let items = [];
let openedSeen = null;
let loaded = false;
let failed = false;

function readSeen() {
  try {
    const n = Date.parse(localStorage.getItem(SEEN_KEY) || '');
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

function writeSeen(ms) {
  try { localStorage.setItem(SEEN_KEY, new Date(ms).toISOString()); } catch { /* chế độ riêng tư */ }
}

function ensureSeen() {
  if (readSeen() == null) writeSeen(Date.now());
}

function formatDay(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

function setDot(on) {
  const dot = $('whatsNewDot');
  if (dot) dot.hidden = !on;
}

function setOpen(on) {
  const panel = $('whatsNewPanel');
  const btn = $('btnWhatsNew');
  if (!panel || !btn) return;
  panel.hidden = !on;
  btn.setAttribute('aria-expanded', on ? 'true' : 'false');
  if (on) announceFloat('whats-new');
}

function render(seenMs) {
  const list = $('whatsNewList');
  const more = $('whatsNewMore');
  if (!list) return;
  if (!loaded) {
    list.innerHTML = `<p class="wn-empty">${failed ? 'Chưa tải được danh sách.' : 'Đang tải…'}</p>`;
    if (more) more.hidden = true;
    return;
  }
  const pick = pickWhatsNew(items, seenMs);
  if (!pick.shown.length) {
    list.innerHTML = '<p class="wn-empty">Chưa có mục nào.</p>';
    if (more) more.hidden = true;
    return;
  }
  list.innerHTML = pick.shown.map((it) => `<article class="wn-item">
    <h3>${escapeHtml(it.title)}</h3>
    <p>${escapeHtml(it.text)}</p>
    <time datetime="${escapeHtml(String(it.updated))}">${escapeHtml(formatDay(it.updated))}</time>
  </article>`).join('');
  if (more) {
    more.hidden = pick.more < 1;
    more.textContent = pick.more > 0 ? `và ${pick.more} cải tiến khác` : '';
  }
}

function refreshDot() {
  const panel = $('whatsNewPanel');
  if (panel && !panel.hidden) { setDot(false); return; }
  setDot(hasUnread(items, readSeen()));
}

function openPanel() {
  openedSeen = readSeen();
  render(openedSeen);
  writeSeen(Date.now());
  setDot(false);
  setOpen(true);
}

export function initWhatsNew() {
  const btn = $('btnWhatsNew');
  const panel = $('whatsNewPanel');
  if (!btn || !panel) return;
  ensureSeen();
  setDot(false);
  btn.addEventListener('click', () => {
    if (!panel.hidden) { setOpen(false); return; }
    openPanel();
  });
  $('whatsNewClose')?.addEventListener('click', () => setOpen(false));
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  btn.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !panel.hidden) setOpen(false);
  });
  document.addEventListener('pointerdown', (e) => {
    if (panel.hidden) return;
    if (e.target.closest?.('#whatsNewPanel, #btnWhatsNew')) return;
    setOpen(false);
  });
  document.addEventListener(FLOAT_OPEN_EVENT, (e) => {
    if (e.detail !== 'whats-new' && !panel.hidden) setOpen(false);
  });
  const url = new URL('data/whats-new.json', document.baseURI);
  url.searchParams.set('v', dataAssetVersion(url.pathname));
  fetch(url.href)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('whats-new'))))
    .then((data) => {
      items = Array.isArray(data?.items) ? data.items : [];
      loaded = true;
      failed = false;
      if (!panel.hidden) render(openedSeen);
      else refreshDot();
    })
    .catch(() => {
      failed = true;
      loaded = false;
      if (!panel.hidden) render(openedSeen);
    });
}
