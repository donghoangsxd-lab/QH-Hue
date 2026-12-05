// Khi một lớp giao thông đang bật, tô và viền lô sử dụng đất pha trắng.
// Giữ nguyên fillOpacity: ảnh nền không lộ thêm. Chú giải không đi qua washTone.

/** 0 = màu gốc, 1 = trắng. Sửa một chỗ này để đổi độ nhạt. */
export const TRAFFIC_LAND_WASH = 0.55;
export const TRAFFIC_WASH_EVENT = 'qh:traffic-wash';

const catalogOn = new Set();
const extraOn = new Set();
let active = false;

export function trafficWashOn() {
  return active;
}

export function mixWhite(hex, ratio = TRAFFIC_LAND_WASH) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m || !(ratio > 0)) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c) => Math.round(c + (255 - c) * ratio);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/** Chuỗi #rrggbb thì pha trắng khi đang bật giao thông; pattern / màu khác giữ nguyên. */
export function washTone(hex) {
  if (!active || typeof hex !== 'string') return hex;
  return mixWhite(hex);
}

function publish() {
  const next = catalogOn.size > 0 || extraOn.size > 0;
  if (next === active) return;
  active = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TRAFFIC_WASH_EVENT, { detail: active }));
  }
}

/** Lớp catalog sector giao-thong. */
export function setTrafficFlag(id, on) {
  if (!id) return;
  if (on) catalogOn.add(id);
  else catalogOn.delete(id);
  publish();
}

/** Dựng lại tập catalog (đổi manifest). Không đụng lớp ngoài catalog như #chk_gt10. */
export function replaceTrafficLayers(ids) {
  catalogOn.clear();
  for (const id of ids || []) catalogOn.add(id);
  publish();
}

/** Lớp giao thông không có cờ catalog (canvas QHC 1/10.000 trung tâm). */
export function noteTrafficLayer(id, on) {
  if (!id) return;
  if (on) extraOn.add(id);
  else extraOn.delete(id);
  publish();
}
