// Chọn mục «Có gì mới». priority nhỏ hơn hiện trước. Cùng thời điểm thì priority thắng.
// seenMs null hoặc không còn mục mới: 5 mục updated gần nhất, không dòng «cải tiến khác».

export const WHATS_NEW_LIMIT = 5;

export function itemTime(item) {
  const t = Date.parse(item && item.updated);
  return Number.isFinite(t) ? t : 0;
}

function priorityOf(item) {
  const n = Number(item && item.priority);
  return Number.isFinite(n) ? n : 99;
}

function usable(items) {
  return (Array.isArray(items) ? items : []).filter((it) => it && it.id && it.title && it.text && itemTime(it));
}

export function pickWhatsNew(items, seenMs, limit = WHATS_NEW_LIMIT) {
  const list = usable(items);
  const cap = Math.max(1, limit);
  const seen = Number.isFinite(seenMs) ? seenMs : null;
  const unread = seen == null ? [] : list.filter((it) => itemTime(it) > seen);
  if (unread.length) {
    unread.sort((a, b) => priorityOf(a) - priorityOf(b) || itemTime(b) - itemTime(a));
    return { mode: 'new', shown: unread.slice(0, cap), more: Math.max(0, unread.length - cap) };
  }
  const recent = [...list].sort((a, b) => itemTime(b) - itemTime(a) || priorityOf(a) - priorityOf(b));
  return { mode: 'recent', shown: recent.slice(0, cap), more: 0 };
}

export function hasUnread(items, seenMs) {
  if (!Number.isFinite(seenMs)) return false;
  return usable(items).some((it) => itemTime(it) > seenMs);
}
