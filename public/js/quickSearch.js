/**
 * Thanh tìm nhanh dưới tiêu đề bản đồ: gõ → droplist (≥2) hoặc zoom ngay (1 kết quả).
 * Nguồn: phường/xã + schemes + sổ tay (file tĩnh, cache trình duyệt). Debounce; không geocode.
 * Chọn phường: tô ranh + phóng; giữ trục/tab/cấp đang xem — không nhảy A › ĐVHC.
 * Điện thoại: nút Ẩn bàn phím (#btnHideKeyboard) blur ô tìm mà giữ chữ; Enter / chọn kết quả / chạm bản đồ cũng blur.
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
let clearBtn = null;
let hideKbBtn = null;
let loadPromise = null;
let searchWardActive = false;
let mapClearWired = false;
let mapBlurWired = false;

function $(id) {
  return document.getElementById(id);
}

function blurSearch() {
  try { inputEl?.blur(); } catch { /* */ }
  rootEl?.classList.remove('is-focused');
}

function syncClearBtn() {
  if (!clearBtn) return;
  clearBtn.hidden = !String(inputEl?.value || '').length;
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

/** Chạm / bấm canvas bản đồ → blur ô tìm (đóng bàn phím ảo), giữ chữ và kết quả. */
function wireMapBlurOnce() {
  if (mapBlurWired) return;
  mapBlurWired = true;
  const onMapPointer = () => {
    if (document.activeElement === inputEl) blurSearch();
  };
  const bindGl = (map) => {
    if (!map?.on) return;
    try { map.on('mousedown', onMapPointer); } catch { /* */ }
    try { map.on('touchstart', onMapPointer); } catch { /* */ }
  };
  import('./mapEngine.js').then(({ map }) => {
    try { map?.on?.('mousedown', onMapPointer); } catch { /* */ }
    try { map?.on?.('touchstart', onMapPointer); } catch { /* */ }
  }).catch(() => {});
  bindGl(window.__maplibreProto?.map);
  // MapLibre có thể boot sau quickSearch — lắng nghe gắn lại.
  document.addEventListener('qh:maplibre-ready', () => {
    bindGl(window.__maplibreProto?.map);
  });
  const canvasHosts = ['#map', '#maplibreMap', '.maplibregl-canvas', '.leaflet-container'];
  document.addEventListener('pointerdown', (e) => {
    if (document.activeElement !== inputEl) return;
    const t = e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (rootEl?.contains(t)) return;
    if (canvasHosts.some((sel) => t.closest(sel))) blurSearch();
  }, true);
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
  blurSearch();
  if (!row) return;
  if (inputEl) inputEl.value = row.label;
  syncClearBtn();
  if (row.kind === 'ward') {
    await openWardResult(row);
    document.dispatchEvent(new CustomEvent('qh:quick-open'));
    return;
  }
  goAxis('quyhoach');
  const { setLevel } = await import('./mapLevel.js');
  const { openProjectByName } = await import('./projectLayer.js');
  if (row.mapLevel) setLevel(row.mapLevel, { keepView: true, fromHold: true });
  openProjectByName(row.openKey || row.label);
  document.dispatchEvent(new CustomEvent('qh:quick-open'));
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
  syncClearBtn();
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
      syncClearBtn();
      closeList();
      void clearSearchWardHighlight();
    }
    return;
  }
  if (listEl?.hidden || results.length < 2) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runSearch(inputEl?.value || '').then(() => blurSearch());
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

function wireHideKeyboard() {
  if (!hideKbBtn) return;
  const hide = (e) => {
    e.preventDefault();
    blurSearch();
  };
  // preventDefault trên pointerdown/mousedown để input không bị focus lại.
  hideKbBtn.addEventListener('pointerdown', hide);
  hideKbBtn.addEventListener('mousedown', hide);
  hideKbBtn.addEventListener('click', hide);
}

function wireClearBtn() {
  if (!clearBtn) return;
  clearBtn.addEventListener('pointerdown', (e) => e.preventDefault());
  clearBtn.addEventListener('mousedown', (e) => e.preventDefault());
  clearBtn.addEventListener('click', (e) => {
    e.preventDefault();
    if (!inputEl) return;
    inputEl.value = '';
    syncClearBtn();
    closeList();
    void clearSearchWardHighlight();
    inputEl.focus();
  });
}

export function initQuickSearch() {
  rootEl = $('quickLaunch');
  inputEl = $('quickLaunchInput');
  listEl = $('quickLaunchList');
  clearBtn = $('btnQuickClear');
  hideKbBtn = $('btnHideKeyboard');
  if (!rootEl || !inputEl || !listEl) return;
  void loadIndex();
  inputEl.addEventListener('input', onInput);
  inputEl.addEventListener('keydown', onKeyDown);
  inputEl.addEventListener('focus', () => {
    rootEl.classList.add('is-focused');
    syncClearBtn();
  });
  inputEl.addEventListener('blur', () => {
    // Trì hoãn nhẹ: click nút × / ẩn phím đã preventDefault nên không cần giữ focus.
    setTimeout(() => {
      if (document.activeElement === inputEl) return;
      rootEl.classList.remove('is-focused');
    }, 0);
  });
  wireHideKeyboard();
  wireClearBtn();
  wireMapBlurOnce();
  syncClearBtn();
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
