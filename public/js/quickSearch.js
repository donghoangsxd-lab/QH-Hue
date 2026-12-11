/**
 * Thanh tìm nhanh dưới tiêu đề bản đồ: gõ → droplist (≥2) hoặc zoom ngay (1 kết quả).
 * Nguồn: phường/xã + schemes + sổ tay (file tĩnh, cache trình duyệt). Debounce; không geocode.
 * Chọn phường: tô ranh + phóng; giữ trục/tab/cấp đang xem — không nhảy A › ĐVHC.
 */
import { WARD_NAMES } from './facetStore.js';
import { buildQuickIndex, searchQuick } from './quickSearchCore.js';
import { escapeHtml } from './utils.js';

const DEBOUNCE_MS = 180;
const DROP_LIMIT = 12;

let index = [];
let results = [];
let active = -1;
let timer = 0;
let rootEl = null;
let inputEl = null;
let listEl = null;
let loadPromise = null;
let searchWardActive = false;
let mapClearWired = false;

function $(id) {
  return document.getElementById(id);
}

async function loadIndex() {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    let schemes = [];
    let soTay = [];
    try {
      const res = await fetch('data/chuyen-nganh/schemes.json');
      if (res.ok) {
        const data = await res.json();
        schemes = Array.isArray(data) ? data : (data.schemes || data.items || []);
      }
    } catch { /* giữ rỗng */ }
    try {
      const res = await fetch('data/qh-so-tay.json');
      if (res.ok) {
        const data = await res.json();
        soTay = Array.isArray(data) ? data : (data.items || []);
      }
    } catch { /* giữ rỗng */ }
    index = buildQuickIndex({ wards: WARD_NAMES, schemes, soTay });
    return index;
  })();
  return loadPromise;
}

function closeList() {
  active = -1;
  results = [];
  if (listEl) {
    listEl.hidden = true;
    listEl.innerHTML = '';
  }
  rootEl?.classList.remove('is-open');
  inputEl?.setAttribute('aria-expanded', 'false');
}

function paintList() {
  if (!listEl) return;
  if (results.length < 2) {
    closeList();
    return;
  }
  listEl.hidden = false;
  rootEl?.classList.add('is-open');
  inputEl?.setAttribute('aria-expanded', 'true');
  listEl.innerHTML = results.map((r, i) => {
    const meta = [r.typeLabel, r.scaleLabel].filter(Boolean).join(' · ');
    return `<button type="button" class="quick-launch-item${i === active ? ' is-active' : ''}" role="option" data-qi="${i}" aria-selected="${i === active ? 'true' : 'false'}">
      <span class="quick-launch-item-main">${escapeHtml(r.label)}</span>
      <span class="quick-launch-item-meta">${escapeHtml(meta)}</span>
    </button>`;
  }).join('');
}

function setActive(i) {
  if (!results.length) return;
  active = ((i % results.length) + results.length) % results.length;
  paintList();
  listEl?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
}

function goAxis(id) {
  document.dispatchEvent(new CustomEvent('qh:axis-tab', { detail: { id, keepCamera: true } }));
}

async function clearSearchWardHighlight() {
  if (!searchWardActive) return;
  searchWardActive = false;
  try {
    const { clearWardHighlight } = await import('./mapEngine.js');
    clearWardHighlight();
  } catch { /* */ }
}

function wireMapClearOnce() {
  if (mapClearWired) return;
  mapClearWired = true;
  const onMapClick = () => {
    if (!searchWardActive) return;
    if (document.body.classList.contains('dvhc-browse')
      || document.body.classList.contains('dothi-browse')) return;
    void clearSearchWardHighlight();
  };
  import('./mapEngine.js').then(({ map }) => {
    try { map?.on?.('click', onMapClick); } catch { /* */ }
  }).catch(() => {});
  const gl = window.__maplibreProto?.map;
  try { gl?.on?.('click', onMapClick); } catch { /* */ }
  import('./maplibre/wardFocusGl.js').then((m) => {
    try {
      m.wireWardFocusMapClear(() => {
        searchWardActive = false;
      });
    } catch { /* */ }
  }).catch(() => {});
}

async function openWardResult(row) {
  const name = row.openKey || row.label;
  try {
    const { ensureWardsLoaded } = await import('./maplibre/htPieCluster.js');
    await ensureWardsLoaded();
  } catch { /* Leaflet / chưa boot ML */ }
  const { highlightWardBoundary } = await import('./mapEngine.js');
  highlightWardBoundary(name, { fitView: true });
  searchWardActive = true;
  wireMapClearOnce();
}

async function openResult(row) {
  closeList();
  if (!row) return;
  if (inputEl) inputEl.value = row.label;
  if (row.kind === 'ward') {
    await openWardResult(row);
    return;
  }
  goAxis('quyhoach');
  const { setLevel } = await import('./mapLevel.js');
  const { openProjectByName } = await import('./projectLayer.js');
  if (row.mapLevel) setLevel(row.mapLevel, { keepView: true, fromHold: true });
  openProjectByName(row.openKey || row.label);
}

async function runSearch(raw) {
  await loadIndex();
  const q = String(raw || '').trim();
  if (!q) {
    closeList();
    await clearSearchWardHighlight();
    return;
  }
  results = searchQuick(index, q, { limit: DROP_LIMIT });
  active = results.length ? 0 : -1;
  if (results.length === 1) {
    await openResult(results[0]);
    return;
  }
  if (results.length >= 2) paintList();
  else closeList();
}

function onInput() {
  clearTimeout(timer);
  const value = inputEl?.value || '';
  timer = setTimeout(() => { void runSearch(value); }, DEBOUNCE_MS);
}

function onKeyDown(e) {
  if (e.key === 'Escape') {
    if (!listEl?.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeList();
      return;
    }
    if (inputEl?.value) {
      e.preventDefault();
      inputEl.value = '';
      closeList();
      void clearSearchWardHighlight();
    }
    return;
  }
  if (listEl?.hidden || results.length < 2) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runSearch(inputEl?.value || '');
    }
    return;
  }
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    setActive(active + 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setActive(active - 1);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    void openResult(results[active] || results[0]);
  }
}

export function initQuickSearch() {
  rootEl = $('quickLaunch');
  inputEl = $('quickLaunchInput');
  listEl = $('quickLaunchList');
  if (!rootEl || !inputEl || !listEl) return;
  void loadIndex();
  inputEl.addEventListener('input', onInput);
  inputEl.addEventListener('keydown', onKeyDown);
  listEl.addEventListener('mousedown', (e) => {
    const btn = e.target.closest('[data-qi]');
    if (!btn) return;
    e.preventDefault();
    const i = Number(btn.dataset.qi);
    void openResult(results[i]);
  });
  document.addEventListener('click', (e) => {
    if (!rootEl.contains(e.target)) closeList();
  });
  const sync = () => {
    const h = Math.ceil(rootEl.getBoundingClientRect().height || 36);
    document.documentElement.style.setProperty('--quick-h', `${h}px`);
  };
  sync();
  window.addEventListener('resize', sync);
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
}
