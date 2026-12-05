// Khi một lớp giao thông đang bật, tô và viền lô sử dụng đất pha trắng.
// Chú giải không đi qua washTone / washFillOpacity.
// Alpha gốc của lô quy hoạch thường chỉ 0,40 (slider 50% × 0,80). Pha trắng trên alpha đó
// bị ảnh vệ tinh kéo xám, nhìn như tăng trong suốt. washFillOpacity thu phần lộ nền
// theo (1 - TRAFFIC_LAND_WASH)² để lô đặc, màu pastel, nền không lộ thêm.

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

/** Alpha tô khi đang pha trắng. Tắt giao thông thì trả đúng alpha gốc. */
export function washFillOpacity(alpha) {
  const a = Math.min(1, Math.max(0, Number(alpha) || 0));
  if (!active) return a;
  const leak = 1 - TRAFFIC_LAND_WASH;
  return 1 - (1 - a) * leak * leak;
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
