/**
 * Dòng bộ nhớ trang — trình duyệt không đọc RAM/CPU của cả máy.
 * Chrome/Edge: performance.memory (usedJSHeapSize / jsHeapSizeLimit).
 * Trình duyệt khác: ẩn dòng, không bịa số.
 */

export const FULL_PCT = 85;
const POLL_MS = 2000;

export function heapLoad(mem) {
  if (!mem) return null;
  const used = Number(mem.usedJSHeapSize);
  const limit = Number(mem.jsHeapSizeLimit);
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0 || used < 0) return null;
  const pct = Math.max(0, Math.min(100, Math.round((used / limit) * 100)));
  return {
    pct,
    usedMb: Math.round(used / 1048576),
    limitMb: Math.round(limit / 1048576)
  };
}

export function loadLabel(pct) {
  const n = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  if (n >= FULL_PCT) return `Bộ nhớ trang ${n}% — tắt bớt tab hoặc ứng dụng khác`;
  return `Bộ nhớ trang ${n}%`;
}

function paint(el, sample) {
  const pct = sample.pct;
  el.hidden = false;
  el.removeAttribute('aria-hidden');
  el.style.setProperty('--ml-pct', `${pct}%`);
  el.style.setProperty('--ml-hue', String(Math.round(120 - pct * 1.2)));
  el.classList.toggle('is-full', pct >= FULL_PCT);
  const text = el.querySelector('.ml-text');
  if (text) text.textContent = loadLabel(pct);
  el.setAttribute('aria-valuenow', String(pct));
  el.setAttribute('aria-label', loadLabel(pct));
  el.title = `Bộ nhớ JavaScript của trang này: ${sample.usedMb} / ${sample.limitMb} MB. Trình duyệt không đo RAM của cả máy.`;
}

export function initMachineLoad() {
  const el = document.getElementById('machineLoad');
  if (!el) return;
  const mem = typeof performance !== 'undefined' ? performance.memory : null;
  if (!heapLoad(mem)) {
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    return;
  }
  const tick = () => {
    if (document.hidden) return;
    const sample = heapLoad(performance.memory);
    if (!sample) return;
    paint(el, sample);
  };
  tick();
  setInterval(tick, POLL_MS);
  document.addEventListener('visibilitychange', tick);
}
