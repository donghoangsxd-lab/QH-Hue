// Bảng chuyển tiếp CT 1372 theo xã/phường mới. Tách `xa_phuong_moi` bằng «; ».
import { escapeHtml } from './utils.js';

export const STATUS_LABEL = {
  a: 'a · còn hiệu lực',
  b: 'b · còn một phần',
  c: 'c · hết ý nghĩa'
};

let rows = [];
let loaded = false;
let markReady = () => {};
export const rowsReady = new Promise((resolve) => { markReady = resolve; });

export const statusLabel = (code) => STATUS_LABEL[code] || (code === 'không rõ' ? 'không rõ' : '—');
export const chuyenTiepLoaded = () => loaded;
export const chuyenTiepRows = () => rows;

export function barePlace(name) {
  return String(name || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ').trim().toUpperCase()
    .replace(/^(PHUONG|XA)\s+/, '');
}

const UNASSIGNED = '(KHONG XAC DINH)';

export function placesOf(cell) {
  return String(cell || '').split('; ').map(part => part.trim()).filter(Boolean)
    .filter(part => barePlace(part) !== UNASSIGNED);
}

export function rowsForPlace(name, list = rows) {
  const want = barePlace(name);
  if (!want || want === UNASSIGNED) return [];
  return (list || []).filter(row => placesOf(row.xa_phuong_moi).some(place => barePlace(place) === want));
}

export function setChuyenTiepRows(list) {
  rows = Array.isArray(list) ? list : [];
  loaded = true;
  markReady(rows);
  return rows;
}

export function wardProgramHtml(name, list = rows) {
  const hit = rowsForPlace(name, list);
  if (!hit.length) return '';
  const items = hit.map(row => {
    const who = row.do_thi_cu || row.don_vi_cu || '';
    const tail = [row.giai_doan, row.trang].filter(Boolean).join(' · ');
    return `<li><b>${escapeHtml(statusLabel(row.trang_thai))}</b>${who ? ` · ${escapeHtml(who)}` : ''}`
      + `<br>${escapeHtml(row.muc_tieu || '')}${tail ? ` <small>${escapeHtml(tail)}</small>` : ''}</li>`;
  }).join('');
  return `<section class="admin-info-block ctkh-ward"><header>CT phát triển đô thị (chuyển tiếp)</header><ul>${items}</ul></section>`;
}
