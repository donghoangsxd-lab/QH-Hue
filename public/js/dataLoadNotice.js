// Khung giữa phía trên: tiến độ file/byte của các fetch dữ liệu đang có.
// Không phát request mới. Cache SW đọc header X-QH-Cache; cache HTTP đọc Resource Timing.

export const SLOW_MS = 1000;
export const HEAVY_UNITS = 8;
export const HEAVY_BYTES = 256 * 1024;

const IDLE_MS = 450;
const FADE_MS = 420;
const DATA_ACTIONS = new Set([
  'getProjectIndex', 'getProjectLots', 'getBoundaryVector', 'getWardStats', 'getWardParcels'
]);
const SKIP_ARCHIVE = /\/gba\/buildings\.pmtiles|\/cadastre\/|thuadat-2016/i;

let wave = null;
let opened = 0;
let seq = 0;
let paintQueued = false;
let bootFinished = false;

const LABEL = {
  plan: 'Đang tải dữ liệu quy hoạch…',
  qhpk: 'Đang tải lô QHPK 1/2.000…',
  both: 'Đang tải dữ liệu quy hoạch và lô QHPK…',
  qhc: 'Đang tải lô QHC 1/10.000…',
  planQhc: 'Đang tải dữ liệu quy hoạch và lô QHC 1/10.000…',
  lots: 'Đang tải lô QHC 1/10.000 và QHPK…',
  all: 'Đang tải dữ liệu quy hoạch và lô QHC, QHPK…'
};

export function isDataLoadUrl(raw, method = 'GET') {
  if (String(method || 'GET').toUpperCase() !== 'GET') return false;
  let u;
  try { u = new URL(String(raw || ''), 'https://qh-hue.local'); } catch (e) { return false; }
  const path = u.pathname || '';
  if (SKIP_ARCHIVE.test(path)) return false;
  if (/\.(png|jpe?g|webp|gif|svg|ico|pdf|css|mjs|js|woff2?|html|map)$/i.test(path)) return false;
  if (path.includes('/data/') || /\.(pmtiles|geojson|json)$/i.test(path)) return true;
  if (path === '/api/gee' || path.endsWith('/api/gee')) {
    const action = u.searchParams.get('action') || '';
    if (!action) return true;
    return DATA_ACTIONS.has(action);
  }
  return false;
}

export function classifyLoad({
  cacheHeader = '', workerStart = 0, transferSize = 0, decodedBodySize = 0, deliveryType = ''
} = {}) {
  const mark = String(cacheHeader || '').toLowerCase();
  if (mark === 'sw' || mark === 'hit') return 'cache';
  if (deliveryType === 'cache') return 'cache';
  if (workerStart > 0) return 'network';
  if (transferSize === 0 && decodedBodySize > 0) return 'cache';
  if (transferSize > 0) return 'network';
  return 'unknown';
}

export function loadRatio(units) {
  const list = Array.isArray(units) ? units : [];
  if (!list.length) return 0;
  let acc = 0;
  for (const u of list) {
    if (u && u.done) { acc += 1; continue; }
    const weight = Number(u && u.weight) || 0;
    const loaded = Number(u && u.loaded) || 0;
    acc += weight > 0 ? Math.max(0, Math.min(1, loaded / weight)) : 0;
  }
  return Math.max(0, Math.min(100, Math.round((100 * acc) / list.length)));
}

export function shouldShowNotice({
  elapsedMs = 0, anyNetwork = false, anyOpen = false, heavy = false
} = {}) {
  if (!heavy || !anyOpen) return false;
  if (anyNetwork) return true;
  return elapsedMs >= SLOW_MS;
}

export function waveIsHeavy({ boot = false, phases = [], count = 0, bytes = 0 } = {}) {
  const list = Array.isArray(phases) ? phases : [];
  if (boot || list.includes('plan') || list.includes('qhpk') || list.includes('qhc')) return true;
  return count >= HEAVY_UNITS || bytes >= HEAVY_BYTES;
}

export function phaseOf(raw, { bootFinished: done = false } = {}) {
  if (!isDataLoadUrl(raw)) return '';
  let path = '';
  try { path = new URL(String(raw || ''), 'https://qh-hue.local').pathname; } catch (e) { return ''; }
  if (/\/qhpk-pilot\/[^/]+\.pmtiles$/i.test(path)) return 'qhpk';
  if (/\/qhc10-tiles\/[^/]+\.pmtiles$/i.test(path)) return 'qhc';
  if (!done) return 'plan';
  return '';
}

export function noticeLabel(openPhases, etaSec) {
  const phases = new Set(openPhases || []);
  const hasPlan = phases.has('plan');
  const hasQhpk = phases.has('qhpk');
  const hasQhc = phases.has('qhc');
  const key = hasPlan && hasQhpk && hasQhc ? 'all'
    : hasPlan && hasQhpk ? 'both'
      : hasPlan && hasQhc ? 'planQhc'
        : hasQhpk && hasQhc ? 'lots'
          : hasQhc ? 'qhc'
            : hasQhpk ? 'qhpk'
              : 'plan';
  let text = LABEL[key];
  const sec = Math.round(Number(etaSec));
  if (sec >= 1 && sec <= 180) text = `${text.replace(/…$/, '')} · còn khoảng ${sec} giây`;
  return text;
}

export function estimateRemainSec({ elapsedMs = 0, loaded = 0, total = 0 } = {}) {
  if (!(elapsedMs >= 800) || !(loaded > 0) || !(total > loaded)) return null;
  const frac = loaded / total;
  if (frac < 0.08 || frac > 0.92) return null;
  const rate = loaded / (elapsedMs / 1000);
  if (!(rate > 0)) return null;
  const sec = (total - loaded) / rate;
  if (!Number.isFinite(sec) || sec < 1 || sec > 180) return null;
  return Math.round(sec);
}

export function smoothEta(prev, next) {
  if (next == null || prev == null) return null;
  if (Math.abs(next - prev) / Math.max(prev, 1) > 0.45) return null;
  return next;
}

function progressMass(units) {
  let loaded = 0;
  let total = 0;
  for (const u of units) {
    const weight = u && u.weight > 0 ? u.weight : 1;
    const got = u && u.done ? weight : Math.min(weight, Number(u && u.loaded) || 0);
    total += weight;
    loaded += got;
  }
  return { loaded, total };
}

function now() {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function requestUrl(input) {
  try {
    if (typeof input === 'string') return new URL(input, location.href).href;
    if (typeof URL !== 'undefined' && input instanceof URL) return new URL(input.href, location.href).href;
    if (input && input.url) return new URL(input.url, location.href).href;
  } catch (e) { /* URL hỏng */ }
  return '';
}

function requestMethod(input, init) {
  return String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
}

function latestEntry(url) {
  if (!url || typeof performance === 'undefined' || !performance.getEntriesByName) return null;
  const list = performance.getEntriesByName(url);
  return list.length ? list[list.length - 1] : null;
}

function kindOf(header, requestedUrl, responseUrl) {
  const entry = latestEntry(responseUrl) || latestEntry(requestedUrl);
  return classifyLoad({
    cacheHeader: header,
    workerStart: entry && entry.workerStart || 0,
    transferSize: entry && entry.transferSize || 0,
    decodedBodySize: entry && entry.decodedBodySize || 0,
    deliveryType: entry && entry.deliveryType || ''
  });
}

function ensureWave() {
  if (wave && wave.fading) cancelFade();
  if (!wave || wave.closed) {
    opened += 1;
    wave = {
      boot: opened === 1,
      t0: now(),
      units: new Map(),
      anyNetwork: false,
      shown: false,
      fading: false,
      closed: false,
      idle: 0,
      fade: 0,
      slow: 0
    };
    wave.slow = setTimeout(() => schedulePaint(), SLOW_MS);
  }
  clearTimeout(wave.idle);
  return wave;
}

function refreshNetwork() {
  if (!wave) return;
  let any = false;
  for (const u of wave.units.values()) if (u.kind === 'network') any = true;
  wave.anyNetwork = any;
}

function onStart(phase) {
  const w = ensureWave();
  const id = ++seq;
  w.units.set(id, { weight: 0, loaded: 0, done: false, bytes: 0, kind: 'unknown', phase: phase || 'plan' });
  schedulePaint();
  return id;
}

function unitOf(id) {
  return wave && wave.units.get(id);
}

function openLeft() {
  if (!wave) return false;
  for (const u of wave.units.values()) if (!u.done) return true;
  return false;
}

function finish(id) {
  const u = unitOf(id);
  if (!u || u.done) return;
  u.done = true;
  if (!(u.weight > 0)) u.weight = 1;
  u.loaded = u.weight;
  schedulePaint();
  armIdle();
}

function noteKind(id, kind) {
  const u = unitOf(id);
  if (!u || kind === 'unknown') return;
  u.kind = kind;
  refreshNetwork();
  if (kind === 'network') paint();
  else schedulePaint();
}

function armIdle() {
  if (!wave || openLeft()) return;
  clearTimeout(wave.idle);
  wave.idle = setTimeout(() => {
    if (!wave || openLeft()) return;
    if (wave.shown) beginFade();
    else closeWave();
  }, IDLE_MS);
}

function beginFade() {
  if (!wave || wave.fading) return;
  wave.fading = true;
  const el = noticeEl();
  if (el) el.classList.add('is-fading');
  clearTimeout(wave.fade);
  wave.fade = setTimeout(() => closeWave(), FADE_MS);
}

function cancelFade() {
  if (!wave) return;
  clearTimeout(wave.fade);
  wave.fade = 0;
  wave.fading = false;
  const el = noticeEl();
  if (el) el.classList.remove('is-fading');
}

function closeWave() {
  if (!wave) return;
  if ([...wave.units.values()].some((u) => u.phase === 'plan')) bootFinished = true;
  clearTimeout(wave.idle);
  clearTimeout(wave.fade);
  clearTimeout(wave.slow);
  wave.closed = true;
  const el = noticeEl();
  if (el) {
    el.hidden = true;
    el.classList.remove('is-fading');
    el.setAttribute('aria-hidden', 'true');
  }
  wave = null;
  syncDataLoadFrame();
}

function noticeEl() {
  return typeof document !== 'undefined' ? document.getElementById('dataLoadNotice') : null;
}

function titleDismissed() {
  return typeof document !== 'undefined' && document.documentElement.classList.contains('title-dismissed');
}

/** Gắn khung sát đáy tiêu đề (cùng bề rộng) hoặc đưa lên giữa khi tiêu đề tắt. */
export function syncDataLoadFrame() {
  const el = noticeEl();
  const title = typeof document !== 'undefined' ? document.getElementById('mapTitle') : null;
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  if (!el || !root) return;
  const visible = !el.hidden;
  const docked = visible && !!title && !titleDismissed();
  el.classList.toggle('is-docked', docked);
  el.classList.toggle('is-solo', visible && !docked);
  if (!visible) {
    el.style.left = '';
    el.style.top = '';
    el.style.width = '';
    el.style.transform = '';
    // Trả --title-h về đúng cao tiêu đề (hoặc 0 khi tắt) — không giữ chiều cao khung tải.
    if (titleDismissed()) root.style.setProperty('--title-h', '0px');
    else if (title) {
      const box = title.getBoundingClientRect();
      const h = Math.round(box.height);
      if (h > 8) root.style.setProperty('--title-h', `${h}px`);
      const w = Math.round(box.width);
      if (w > 8) {
        root.style.setProperty('--map-title-w', `${w}px`);
        root.style.setProperty('--map-title-left', `${Math.round(box.left)}px`);
      }
    }
    return;
  }
  if (!docked) {
    el.style.left = '';
    el.style.top = '';
    el.style.width = '';
    el.style.transform = '';
    const h = Math.ceil(el.offsetHeight + 4);
    if (h > 8) root.style.setProperty('--title-h', `${h}px`);
    return;
  }
  const map = document.getElementById('mapArea') || document.body;
  const tb = title.getBoundingClientRect();
  const mb = map.getBoundingClientRect();
  el.style.transform = 'none';
  el.style.left = `${Math.round(tb.left - mb.left)}px`;
  el.style.width = `${Math.round(tb.width)}px`;
  el.style.top = `${Math.round(tb.bottom - mb.top - 1)}px`;
  const block = Math.ceil(tb.height + el.offsetHeight - 1);
  if (block > 8) root.style.setProperty('--title-h', `${block}px`);
}

function schedulePaint() {
  if (paintQueued || typeof requestAnimationFrame !== 'function') {
    if (!paintQueued && typeof requestAnimationFrame !== 'function') paint();
    return;
  }
  paintQueued = true;
  requestAnimationFrame(() => {
    paintQueued = false;
    paint();
  });
}

function paint() {
  const el = noticeEl();
  if (!el || !wave || wave.closed || wave.fading) return;
  const units = [...wave.units.values()];
  const open = units.filter((u) => !u.done);
  const anyOpen = open.length > 0;
  const bytes = units.reduce((sum, u) => sum + (Number(u.bytes) || 0), 0);
  const phases = [...new Set(open.map((u) => u.phase).filter(Boolean))];
  const show = shouldShowNotice({
    elapsedMs: now() - wave.t0,
    anyNetwork: !!wave.anyNetwork,
    anyOpen,
    heavy: waveIsHeavy({ boot: wave.boot, phases, count: units.length, bytes })
  });
  const pct = loadRatio(units);
  const mass = progressMass(units);
  const rawEta = estimateRemainSec({ elapsedMs: now() - wave.t0, loaded: mass.loaded, total: mass.total });
  const eta = smoothEta(wave.lastEta, rawEta);
  wave.lastEta = rawEta;
  if (show) {
    el.hidden = false;
    el.classList.remove('is-fading');
    el.setAttribute('aria-hidden', 'false');
    wave.shown = true;
    const text = el.querySelector('#dataLoadText') || el.querySelector('p');
    if (text) text.textContent = noticeLabel(phases.length ? phases : ['plan'], eta);
    const pctEl = el.querySelector('#dataLoadPct');
    if (pctEl) pctEl.textContent = `${pct}%`;
    const bar = el.querySelector('.data-load-bar');
    const fill = bar && bar.querySelector('i');
    if (bar) bar.setAttribute('aria-valuenow', String(pct));
    // Cùng một nhịp với chữ %: không transition bề rộng, kẻo ảnh bắt thanh còn đang trượt.
    if (fill) fill.style.width = `${pct}%`;
    syncDataLoadFrame();
    return;
  }
  if (wave.shown && anyOpen && now() - wave.t0 < SLOW_MS) {
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    wave.shown = false;
    syncDataLoadFrame();
  }
}

function watch(res, requestedUrl, id) {
  const header = (res && res.headers && res.headers.get('x-qh-cache')) || '';
  const apply = (kind) => noteKind(id, kind);
  const len = Number(res && res.headers && res.headers.get('content-length')) || 0;
  const u0 = unitOf(id);
  if (u0 && len > 0) {
    u0.weight = len;
    u0.bytes = len;
  }
  const first = kindOf(header, requestedUrl, res && res.url);
  if (first === 'cache') { apply('cache'); finish(id); return; }
  if (first === 'network') apply('network');
  if (!res || !res.ok || !res.body) { finish(id); return; }

  let reader;
  try { reader = res.clone().body.getReader(); }
  catch (e) { finish(id); return; }

  const pump = () => reader.read().then(({ done, value }) => {
    const u = unitOf(id);
    if (!u || u.done) return;
    if (done) {
      const kind = kindOf(header, requestedUrl, res.url);
      if (kind === 'unknown') {
        setTimeout(() => {
          const u = unitOf(id);
          if (!u || u.done) return;
          const again = kindOf(header, requestedUrl, res.url);
          apply(again === 'cache' ? 'cache' : 'network');
          finish(id);
        }, 40);
        return;
      }
      apply(kind);
      finish(id);
      return;
    }
    if (u.weight > 0 && value) u.loaded = Math.min(u.weight, u.loaded + value.byteLength);
    schedulePaint();
    return pump();
  }).catch(() => finish(id));
  pump();

  if (first === 'unknown') {
    setTimeout(() => {
      const u = unitOf(id);
      if (!u || u.done || u.kind === 'network' || u.kind === 'cache') return;
      const kind = kindOf(header, requestedUrl, res.url);
      if (kind === 'cache') { apply('cache'); finish(id); return; }
      if (kind === 'network') apply('network');
    }, 80);
  }
}

export function installDataLoadWatch(fetchImpl) {
  const root = typeof window !== 'undefined' ? window : null;
  if (!root || !root.fetch || root.fetch.__qhDataLoad) return;
  const native = fetchImpl || root.fetch.bind(root);
  const wrapped = function(input, init) {
    const method = requestMethod(input, init);
    const url = requestUrl(input);
    const phase = url ? phaseOf(url, { bootFinished }) : '';
    const id = phase && method === 'GET' ? onStart(phase) : 0;
    return native(input, init).then((res) => {
      if (id) watch(res, url, id);
      return res;
    }, (err) => {
      if (id) finish(id);
      throw err;
    });
  };
  wrapped.__qhDataLoad = true;
  root.fetch = wrapped;
}

if (typeof window !== 'undefined') installDataLoadWatch();
