/**
 * Logic thuần: phân biệt đổi đồ án do tick/ẩn với lọc bbox khi pan,
 * rồi gộp nhiều lần bật/tắt thành một lần tô lại ô.
 * Dùng trong qhpkTileLayer.syncMap — không đụng Leaflet/PMTiles.
 */

export const TOGGLE_REPAINT_MS = 200;

/** So sánh hai danh sách slug: thêm / bớt. */
export function diffSchemeSlugs(prevSlugs, nextSlugs) {
  const prev = new Set((prevSlugs || []).filter(Boolean));
  const next = new Set((nextSlugs || []).filter(Boolean));
  const added = [];
  const removed = [];
  for (const s of next) {
    if (!prev.has(s)) added.push(s);
  }
  for (const s of prev) {
    if (!next.has(s)) removed.push(s);
  }
  return { added, removed };
}

/**
 * Chỉ tô lại khi chữ ký hiển thị (tick/focus/ẩn) đổi và có slug thêm/bớt.
 * Đổi danh sách chỉ vì pan/bbox → visibilitySig giữ nguyên → không tô.
 */
export function shouldRepaintForSchemeChange({ visibilityChanged, added, removed }) {
  if (!visibilityChanged) return false;
  return (added && added.length > 0) || (removed && removed.length > 0);
}

/** Gộp slug bị ảnh hưởng trong cửa sổ debounce thành một lần repaint(union). */
export function createToggleRepaintScheduler({ delay = TOGGLE_REPAINT_MS, repaint, now = () => Date.now() } = {}) {
  let timer = 0;
  let pending = new Set();
  let lastFireAt = 0;
  let fireCount = 0;

  function clearTimer() {
    if (!timer) return;
    if (typeof clearTimeout === 'function') clearTimeout(timer);
    timer = 0;
  }

  function flush() {
    clearTimer();
    if (!pending.size) return [];
    const union = [...pending];
    pending = new Set();
    fireCount += 1;
    lastFireAt = now();
    if (typeof repaint === 'function') repaint(union);
    return union;
  }

  return {
    schedule(slugs) {
      for (const s of slugs || []) {
        if (s) pending.add(s);
      }
      if (!pending.size) return;
      clearTimer();
      if (typeof setTimeout !== 'function') {
        flush();
        return;
      }
      timer = setTimeout(() => {
        timer = 0;
        flush();
      }, delay);
    },
    flush,
    cancel() {
      clearTimer();
      pending = new Set();
    },
    pendingSlugs() {
      return [...pending];
    },
    stats() {
      return { fireCount, lastFireAt, pending: pending.size, delay };
    }
  };
}
