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
  return `<section class="admin-info-block ctkh-ward" data-ctkh-do-thi><header>CT phát triển đô thị (chuyển tiếp)</header><ul>${items}</ul></section>`;
}

let nhaRows = [];
let nhaLoaded = false;
let markNha = () => {};
export const nhaReady = new Promise((resolve) => { markNha = resolve; });

export const nhaORows = () => nhaRows;
export const nhaOLoaded = () => nhaLoaded;

export function setNhaORows(list) {
  nhaRows = Array.isArray(list) ? list : [];
  nhaLoaded = true;
  markNha(nhaRows);
  return nhaRows;
}

export function ctptnoKey(row) {
  return [row?.nguon, row?.stt, row?.ten_khu_vuc].map(part => String(part || '').trim()).join('|').slice(0, 180);
}

export function lotCodesOf(text) {
  const found = new Set();
  const re = /\b(OTM\d+|OTT\d+|XH\d+|CC\d+|OM\d+|LK\d+)\b/gi;
  const src = String(text || '').replace(/-/g, '');
  let match;
  while ((match = re.exec(src))) found.add(match[1].toUpperCase());
  return [...found];
}

function qdNumbers(text) {
  return new Set(String(text || '').match(/\d{2,5}(?=\s*\/\s*QĐ)/gi) || []);
}

/** Khớp một lô QHPK/QHCT. Không trả về nếu chỉ có mã mà lệch xã hoặc lệch số QĐ. */
export function scoreLotMatch(row, lot) {
  const codes = new Set(lotCodesOf(`${row?.ten_khu_vuc || ''} ${row?.khu_vuc_theo_quy_hoach || ''}`));
  const lotCode = String(lot?.code || '').toUpperCase().replace(/-/g, '');
  if (!lotCode || !codes.has(lotCode)) return null;
  const places = placesOf(row?.xa_phuong_moi).map(barePlace);
  const lotPlace = barePlace(lot?.ward || '');
  const wardOk = !places.length || !lotPlace || places.includes(lotPlace);
  if (!wardOk) return null;
  const rowQd = qdNumbers(row?.qd_quy_hoach);
  const lotQd = qdNumbers(`${lot?.qd || ''} ${lot?.schemeName || ''}`);
  const qdOk = !rowQd.size || !lotQd.size || [...rowQd].some(n => lotQd.has(n));
  if (!qdOk) return null;
  const strong = (places.length && lotPlace && places.includes(lotPlace)) || (rowQd.size && [...rowQd].some(n => lotQd.has(n)));
  if (!strong) return null;
  return {
    match_source: 'qh-lot',
    match_id: String(lot.id || `${lot.scheme || ''}:${lotCode}`),
    match_name: String(lot.schemeName || lot.code || ''),
    confidence: 'high'
  };
}

export function applyCtptnoEdits(rows, items) {
  const byKey = new Map((items || []).map(item => [item.key, item]));
  return (rows || []).map(row => {
    const edit = byKey.get(ctptnoKey(row));
    if (!edit) return row;
    const next = { ...row };
    if (edit.geometry) {
      next.match_source = 'admin-draw';
      next.match_id = edit.key;
      next.match_name = row.ten_khu_vuc || '';
      next.confidence = 'high';
      next.match_geometry = edit.geometry;
    } else if (edit.link && edit.link.name) {
      next.match_source = edit.link.source || 'invest-sheet';
      next.match_id = edit.link.id || edit.link.name;
      next.match_name = edit.link.name;
      next.confidence = 'high';
    }
    return next;
  });
}

export function wardNhaOHtml(name, list = nhaRows) {
  const hit = rowsForPlace(name, list).filter(row => String(row.ten_khu_vuc || '').trim());
  if (!hit.length) return '';
  const items = hit.map(row => `<li>${escapeHtml(row.ten_khu_vuc)} <small>${escapeHtml(row.loai_nha_o || '')}</small></li>`).join('');
  return `<section class="admin-info-block ctkh-ward" data-ctkh-nha><header>CT phát triển nhà ở</header>
    <p>${hit.length} khu vực</p>
    <details><summary>Xem tên</summary><ul>${items}</ul></details></section>`;
}
