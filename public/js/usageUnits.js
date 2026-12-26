// Gom đơn vị từ hồ sơ tích hợp đã duyệt. Khóa so khớp bỏ dấu, giữ nhãn lần gặp đầu.

export function foldUnit(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function unitsFromApproved(items) {
  const map = new Map();
  (Array.isArray(items) ? items : []).forEach((item) => {
    const label = String((item && item.senderUnit) || '').replace(/\s+/g, ' ').trim();
    const key = foldUnit(label);
    if (!key) return;
    const prev = map.get(key);
    if (prev) prev.n += 1;
    else map.set(key, { label, n: 1 });
  });
  return [...map.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'vi'));
}
