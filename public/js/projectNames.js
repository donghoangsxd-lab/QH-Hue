/**
 * Tên đồ án.
 * Hai loại tên được chuẩn hóa:
 *   tenDayDu  = Ten (sổ tay). Danh mục, text copy lô, tiêu đề panel info đồ án.
 *   tenTomTat = TenTomTat (sổ tay). Danh sách panel trái, nhãn tâm đồ án.
 *
 * Nguồn ưu tiên: planKey registry (slug → {tenDayDu, tenTomTat}).
 * Fallback: trường tenDayDu / tenRutGon / ten trên entry catalog khi registry chưa nạp.
 *
 * splitProjectName giữ lại như stub tương thích ngược; không còn logic tính tên.
 */

import { getPlanNames } from './planKey.js';

function squash(s) {
  return String(s || '').normalize('NFC').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Thêm tiền tố cấp (QHC/QHPK/QHCT) trước tên nếu tên chưa có.
 * Dùng ở chú thích lô «Theo Quy hoạch …».
 */
export function withLevelPrefix(level, rawName) {
  const raw = String(rawName || '').trim();
  const prefix = String(level || '').toUpperCase();
  if (!(prefix === 'QHC' || prefix === 'QHPK' || prefix === 'QHCT') || !raw) return raw;
  if (new RegExp(`^${prefix}(?![A-Za-z])`, 'i').test(raw)) return raw;
  const stripped = raw
    .replace(new RegExp(`\\b${prefix}\\b[\\s.:–—_-]*`, 'gi'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${prefix} ${stripped || raw}`;
}

/**
 * Stub tương thích ngược. Gọi từ code cũ còn import splitProjectName.
 * Trả về ten/tenTomTat từ registry nếu có slug; nếu không, trả raw string.
 * Callers nên chuyển sang dùng namesOfProject hoặc getPlanNames(slug).
 */
export function splitProjectName(raw) {
  const s = squash(raw);
  if (!s) return { tenDayDu: '', tenRutGon: '' };
  return { tenDayDu: s, tenRutGon: s };
}

/**
 * Tên đồ án từ entry catalog.
 * Ưu tiên: planKey registry (theo slug) → trường sẵn có trên entry → tenQH.
 *
 * @param {{ tenQH?: string, slug?: string, tenDayDu?: string, tenTomTat?: string,
 *           tenRutGon?: string, ten?: string, name?: string }} entry
 * @returns {{ tenQH: string, tenDayDu: string, tenTomTat: string, tenRutGon: string }}
 */
export function namesOfProject(entry) {
  if (!entry) return { tenQH: '', tenDayDu: '', tenTomTat: '', tenRutGon: '' };
  const tenQH = squash(entry.tenQH || entry.name);
  const slug = squash(entry.slug);
  const fromRegistry = slug ? getPlanNames(slug) : null;

  const tenDayDu = fromRegistry?.tenDayDu
    || squash(entry.tenDayDu || entry.ten)
    || tenQH;

  const tenTomTat = fromRegistry?.tenTomTat
    || squash(entry.tenTomTat || entry.tenRutGon)
    || tenDayDu;

  return { tenQH, tenDayDu, tenTomTat, tenRutGon: tenTomTat };
}
