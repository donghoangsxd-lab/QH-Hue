/**
 * Nhãn hiển thị đồ án trên map/list/brief = tên sổ tay (sau patches / gán ranh),
 * khóa kỹ thuật vẫn là tenQH trên bucket (không rename).
 * Hai loại tên:
 *   byMapKey    → tenDayDu  (Ten). Dùng ở brief/tiêu đề panel, danh mục, text copy.
 *   byTomTat    → tenTomTat (TenTomTat). Dùng ở danh sách panel trái.
 * Năm phê duyệt lấy từ hàng bảng tổng hợp (cột Ngày ban hành / year).
 * Dân số quy hoạch (cột Dân số) dùng cho thẩm định.
 */
import { parseVnNumber } from './catalogLinkCore.js';

export const SOTAY_DISPLAY_EVENT = 'sotay:display';

/** @type {Map<string, string>} tenQH|slug → tenDayDu */
const byMapKey = new Map();
/** @type {Map<string, string>} tenQH|slug → tenTomTat */
const byTomTat = new Map();
/** @type {Map<string, number>} tenQH|slug → năm phê duyệt */
const yearByMapKey = new Map();
/** @type {Map<string, number>} tenQH|slug → dân số quy hoạch (người) */
const popByMapKey = new Map();

function keysOf(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  return [s, s.toLowerCase()];
}

function yearOfRow(r) {
  const y = Number(r?.year);
  if (Number.isFinite(y) && y >= 1990 && y <= 2035) return y;
  return null;
}

/**
 * Cập nhật từ hàng bảng plan đã khớp (hasBoundary + zoomKey + name sổ tay).
 * @param {Array<{ hasBoundary?: boolean, zoomKey?: string, name?: string, fullName?: string, slug?: string, year?: number|null }>} rows
 */
export function rebuildSoTayDisplayFromPlanRows(rows) {
  byMapKey.clear();
  byTomTat.clear();
  yearByMapKey.clear();
  popByMapKey.clear();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r?.hasBoundary) continue;
    const key = String(r.zoomKey || r.fullName || '').trim();
    if (!key) continue;
    const ten = String(r.name || '').trim();
    const tomTat = String(r.tenTomTat || r.short || ten || '').trim();
    const year = yearOfRow(r);
    const pop = parseVnNumber(r.danSo);
    const mapKeys = [...keysOf(key), ...keysOf(r.slug), ...keysOf(r.fullName), ...keysOf(r.short)];
    if (ten) {
      for (const k of mapKeys) byMapKey.set(k, ten);
    }
    if (tomTat) {
      for (const k of mapKeys) byTomTat.set(k, tomTat);
    }
    if (year) {
      for (const k of mapKeys) yearByMapKey.set(k, year);
    }
    if (pop > 0) {
      for (const k of mapKeys) popByMapKey.set(k, pop);
    }
  }
  try {
    document.dispatchEvent(new CustomEvent(SOTAY_DISPLAY_EVENT));
  } catch { /* môi trường không có document */ }
}

/** Đồng bộ nhanh một mã đã gán (trước khi refresh cả bảng). */
export function setSoTayDisplayName(tenQH, displayTen) {
  const key = String(tenQH || '').trim();
  const ten = String(displayTen || '').trim();
  if (!key || !ten) return;
  for (const k of keysOf(key)) byMapKey.set(k, ten);
  try {
    document.dispatchEvent(new CustomEvent(SOTAY_DISPLAY_EVENT));
  } catch { /* ignore */ }
}

/** Tên đầy đủ (tenDayDu) để hiển thị ở brief/tiêu đề; rỗng nếu chưa gắn. */
export function displayNameForTenQH(tenQH) {
  const s = String(tenQH || '').trim();
  if (!s) return '';
  return byMapKey.get(s) || byMapKey.get(s.toLowerCase()) || '';
}

/** Tên tóm tắt (tenTomTat) để hiển thị ở danh sách panel trái; rỗng nếu chưa gắn. */
export function tomTatNameForTenQH(tenQH) {
  const s = String(tenQH || '').trim();
  if (!s) return '';
  return byTomTat.get(s) || byTomTat.get(s.toLowerCase()) || '';
}

/** Tên tóm tắt (tenTomTat) theo tenQH / tên rút / slug đồ án trên bản đồ; rỗng nếu chưa gắn. */
export function tomTatNameOfProject(p) {
  if (!p) return '';
  for (const raw of [p.slug, p.name, p.full, p.short, p.tenQH]) {
    const hit = tomTatNameForTenQH(raw);
    if (hit) return hit;
  }
  return '';
}

/** Tra tên sổ tay theo tenQH / tên rút / slug đồ án trên bản đồ. */
export function displayNameOfProject(p) {
  if (!p) return '';
  for (const raw of [p.name, p.full, p.short, p.slug, p.tenQH]) {
    const hit = displayNameForTenQH(raw);
    if (hit) return hit;
  }
  return '';
}

/** Dân số quy hoạch từ sổ tay đã ghép ranh; 0 nếu chưa khớp hoặc cột Dân số trống. */
export function plannedPopForTenQH(tenQH) {
  const s = String(tenQH || '').trim();
  if (!s) return 0;
  const n = popByMapKey.get(s) || popByMapKey.get(s.toLowerCase()) || 0;
  return n > 0 ? n : 0;
}

/** Năm phê duyệt từ bảng tổng hợp (sổ tay); null nếu chưa khớp / thiếu ngày. */
export function decisionYearForTenQH(tenQH) {
  const s = String(tenQH || '').trim();
  if (!s) return null;
  const y = yearByMapKey.get(s) || yearByMapKey.get(s.toLowerCase());
  return Number.isFinite(y) ? y : null;
}
