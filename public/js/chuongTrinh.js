// Tab «Chương trình – Kế hoạch» trên trục B. Không phải cấp bản đồ.
// PDF phục vụ qua /gcs/docs/ như QĐ 756 (scripts/upload-app-docs.sh). Không đưa PDF vào git.
import { SHELL_V } from './gbaVersion.js';
import { escapeHtml, ico, showToast, committedSearchOf, LAYER_SEARCH_EVENT } from './utils.js';
import { openInlinePdf } from './decisionViewer.js';
import { canAdminAxis } from './authRole.js';
import { setChuyenTiepRows, setNhaORows, statusLabel, placesOf, ctptnoKey, applyCtptnoEdits } from './chuongTrinhCore.js';
import { setCtptnoRows, setCtptnoVisible } from './chuongTrinhMap.js';
import { armCtptnoSketch, loadCtptnoEdits, saveCtptnoEdit } from './chuongTrinhEdit.js';

export const CTKH_PDF = {
  qd1372: {
    url: '/gcs/docs/1372-QD-UBND.pdf',
    name: '1372-QD-UBND.pdf',
    bytes: 2890860
  },
  qd3474: {
    url: '/gcs/docs/3474-QD-UBND.pdf',
    name: '3474-QD-UBND.pdf',
    bytes: 586311
  },
  qd3474tm: {
    url: '/gcs/docs/3474-QD-UBND-thuyet-minh.pdf',
    name: '3474-QD-UBND-thuyet-minh.pdf',
    bytes: 1486295
  },
  qd3474map: {
    url: '/gcs/docs/3474-QD-UBND-ban-do-minh-hoa.pdf',
    name: '3474-QD-UBND-ban-do-minh-hoa.pdf',
    bytes: 14360817
  },
  qd2369: {
    url: '/gcs/docs/2369-QD-UBND.pdf',
    name: '2369-QD-UBND.pdf',
    bytes: 672889
  },
  qd2369de: {
    url: '/gcs/docs/2369-QD-UBND-de-an.pdf',
    name: '2369-QD-UBND-de-an.pdf',
    bytes: 1429483
  }
};

const PROGRAMS = [
  {
    id: 'qd1372',
    pdf: 'qd1372',
    short: 'Chương trình phát triển đô thị',
    decision: 'QĐ 1372/QĐ-UBND',
    title: 'Chương trình phát triển đô thị tỉnh Thừa Thiên Huế (QĐ 1372/QĐ-UBND)',
    badge: 'Chuyển tiếp · NĐ 35/2026',
    badgeTitle: 'NĐ 35/2026 ngày 22/01/2026; phải lập lại chương trình trong 12 tháng.',
    notes: [
      'Thiếu Phụ lục 1, 2 (danh mục ĐVHC và dự án HTKT ưu tiên) — bổ sung sau.',
      'Dòng Vĩnh Tu ghi «(không xác định)» và trạng thái không rõ — không gắn vào thẻ xã/phường.'
    ],
    table: true
  },
  {
    id: 'qd3474',
    pdf: 'qd3474',
    short: 'Chương trình phát triển nhà ở',
    decision: 'QĐ 3474/QĐ-UBND · 2025',
    title: 'Chương trình phát triển nhà ở tỉnh Thừa Thiên Huế (QĐ 3474/QĐ-UBND năm 2025)',
    notes: [
      'Chỉ tiêu m² sàn là toàn thành phố, không tách theo xã/phường.',
      'Thuyết minh dẫn QĐ 2759/2024; Điều 2 QĐ 3474 dẫn QĐ 2579/QĐ-UBND ngày 07/10/2024. Giữ cả hai như nguồn.',
      'Thay thế QĐ 2814/QĐ-UBND ngày 04/11/2021, QĐ 3107/QĐ-UBND ngày 23/12/2022 và QĐ 2579/QĐ-UBND ngày 07/10/2024.',
      'Bản đồ minh họa là ảnh quét, chưa gắn tọa độ. Vị trí trên bản đồ chỉ khi đã khớp ranh trục F.'
    ],
    housing: true
  },
  {
    id: 'qd2369',
    pdf: 'qd2369',
    short: 'Đề án phát triển công nghiệp',
    decision: 'QĐ 2369/QĐ-UBND · 08/07/2026',
    title: 'Đề án Phát triển công nghiệp thành phố Huế giai đoạn 2025–2030, tầm nhìn đến năm 2045 (QĐ 2369/QĐ-UBND)',
    notes: [
      'QĐ 2369/QĐ-UBND ngày 08/07/2026 phê duyệt Đề án; file đề án chi tiết kèm theo (243 trang).',
      'Phạm vi toàn thành phố. Chỉ tiêu VA / IIP / cơ cấu lấy từ Điều 1 QĐ; danh mục dự án động lực nằm trong đề án chi tiết.',
      'Chưa gắn lớp bản đồ riêng — chỉ hồ sơ PDF trên /gcs/docs/.'
    ],
    industry: true
  }
];

const LOAI_PL2 = [
  'Nhà ở thương mại, khu đô thị, khu dân cư',
  'Nhà ở xã hội',
  'Nhà ở phục vụ tái định cư'
];

const COLS = [
  ['xa_phuong_moi', 'Xã/phường mới'],
  ['do_thi_cu', 'Đô thị cũ'],
  ['don_vi_cu', 'Đơn vị cũ'],
  ['loai_cu', 'Loại cũ'],
  ['muc_tieu', 'Mục tiêu CT 1372'],
  ['giai_doan', 'Giai đoạn'],
  ['trang_thai', 'Trạng thái'],
  ['ghi_chu', 'Ghi chú'],
  ['trang', 'Trang']
];

let tableRows = [];
let nhaRows = [];
let chiRows = [];
let failed = false;
let nhaFailed = false;
let wardFilter = '';
let layerOn = false;
// Giống danh sách QHPK: mặc định thu gọn; mỗi dòng xổ độc lập.
const open = new Set();
const openLoai = new Set();

const fmtVi = (value, digits = 0) => {
  const n = Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(n)) return String(value ?? '');
  return n.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits || 2 });
};

function docChips(items) {
  return `<div class="ctkh-docs">${items.map(([id, label]) =>
    `<button type="button" class="ctkh-doc" data-ctkh-pdf="${id}">${escapeHtml(label)}</button>`
  ).join('')}</div>`;
}

function notesBlock(notes) {
  if (!notes?.length) return '';
  return `<details class="ctkh-details"><summary>Ghi chú nguồn</summary>${notes.map(line =>
    `<p class="ctkh-note">${escapeHtml(line)}</p>`
  ).join('')}</details>`;
}

function metric(label, value, unit = '') {
  return `<div class="ctkh-metric"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}${unit ? ` <small>${escapeHtml(unit)}</small>` : ''}</b></div>`;
}

function chiTieuHtml() {
  const san = chiRows.filter(row => row.nhom_chi_tieu.startsWith('Mục tiêu m² sàn') && row.loai_nha_o !== 'Tổng toàn thành phố');
  const dat = chiRows.filter(row => row.nhom_chi_tieu.startsWith('Quỹ đất'));
  const sanRows = san.map(row => `<tr><td>${escapeHtml(row.loai_nha_o)}</td><td>${escapeHtml(fmtVi(row.gia_tri))}</td></tr>`).join('');
  const datRows = dat.map(row => `<tr><td>${escapeHtml(row.loai_nha_o)}</td><td>${escapeHtml(fmtVi(row.gia_tri, 2))} ha</td></tr>`).join('');
  return `<details class="ctkh-details"><summary>Chi tiết chỉ tiêu theo loại</summary>
    <div class="ctkh-scroll"><table class="ctkh-table"><thead><tr><th>Loại</th><th>m² sàn tăng thêm</th></tr></thead><tbody>${sanRows}</tbody></table></div>
    <div class="ctkh-scroll"><table class="ctkh-table"><thead><tr><th>Quỹ đất</th><th>ha</th></tr></thead><tbody>${datRows}</tbody></table></div>
  </details>`;
}

function housingSummary() {
  const tong = chiRows.find(row => row.nhom_chi_tieu.startsWith('Mục tiêu m² sàn') && row.loai_nha_o === 'Tổng toàn thành phố');
  const binh = chiRows.find(row => row.nhom_chi_tieu === 'Diện tích nhà ở bình quân' && row.loai_nha_o === 'Toàn thành phố');
  const dat = chiRows.filter(row => row.nhom_chi_tieu.startsWith('Quỹ đất'));
  const datHa = dat.reduce((sum, row) => sum + (Number(String(row.gia_tri).replace(',', '.')) || 0), 0);
  const pl2 = nhaRows.filter(row => row.nguon === 'Phụ lục II').length;
  const pl1 = nhaRows.filter(row => String(row.nguon || '').startsWith('Phụ lục I mục')).length;
  return `<div class="ctkh-metrics">
    ${metric('m² sàn tăng thêm', tong ? fmtVi(tong.gia_tri) : '18.507.613', 'đến 2030')}
    ${metric('Bình quân', binh ? fmtVi(binh.gia_tri, 1) : '33,0', 'm²/người')}
    ${metric('Quỹ đất', fmtVi(datHa, 1), 'ha')}
    ${metric('Khu vực · NOXH', `${pl2} · ${pl1}`, '')}
  </div>`;
}

function khuPasses(row) {
  if (!wardFilter) return true;
  return placesOf(row.xa_phuong_moi).some(place => place === wardFilter);
}

function khuLine(row) {
  const miss = row.confidence ? '' : '<span class="ctkh-miss">chưa xác định vị trí</span>';
  const meta = [row.xa_phuong_moi, row.dien_tich_ha ? `${row.dien_tich_ha} ha` : '', row.nguon_trang].filter(Boolean).join(' · ');
  const admin = canAdminAxis('dautu') ? `<span class="ctkh-admin">
      <button type="button" data-ctptno-link="${escapeHtml(ctptnoKey(row))}">Gắn dự án F</button>
      <button type="button" data-ctptno-scheme="${escapeHtml(ctptnoKey(row))}">Gắn đồ án đang mở</button>
      <button type="button" data-ctptno-draw="${escapeHtml(ctptnoKey(row))}">Vẽ ranh</button>
    </span>` : '';
  return `<div class="ctkh-kv"><b>${escapeHtml(row.ten_khu_vuc || '—')}</b> ${miss}<small>${escapeHtml(meta)}</small><em title="${escapeHtml(row.qd_quy_hoach || '')}">${escapeHtml(row.qd_quy_hoach || '')}</em>${admin}</div>`;
}

function housingHtml() {
  if (nhaFailed) return '<p class="ctkh-note">Chưa tải được danh mục nhà ở.</p>';
  const places = [...new Set(nhaRows.flatMap(row => placesOf(row.xa_phuong_moi)))].sort((a, b) => a.localeCompare(b, 'vi'));
  const options = ['<option value="">Tất cả xã/phường</option>']
    .concat(places.map(place => `<option value="${escapeHtml(place)}"${place === wardFilter ? ' selected' : ''}>${escapeHtml(place)}</option>`))
    .join('');
  const pl2 = nhaRows.filter(row => row.nguon === 'Phụ lục II');
  const pl1 = nhaRows.filter(row => String(row.nguon || '').startsWith('Phụ lục I mục'));
  const groups = LOAI_PL2.map(loai => {
    const list = pl2.filter(row => row.loai_nha_o === loai && khuPasses(row));
    if (!list.length) return '';
    const shown = openLoai.has(loai) || !!wardFilter;
    return `<div class="ctkh-group">
      <button type="button" class="ctkh-group-head${shown ? ' open' : ''}" data-ctkh-loai="${escapeHtml(loai)}" aria-expanded="${shown}">
        <span>${escapeHtml(loai)}</span><em>${list.length}</em>${ico('chev-down')}
      </button>
      ${shown ? `<div class="ctkh-group-body">${list.map(khuLine).join('')}</div>` : ''}
    </div>`;
  }).join('');
  const pl1Shown = pl1.filter(khuPasses);
  return `${housingSummary()}
    ${docChips([['qd3474tm', 'Thuyết minh'], ['qd3474map', 'Bản đồ minh họa']])}
    <label class="ctkh-layer"><input type="checkbox" id="chk_ctptno"${layerOn ? ' checked' : ''}> Hiện lớp CTPTNO trên bản đồ</label>
    ${chiTieuHtml()}
    <div class="ctkh-section-head">
      <h4 class="ctkh-h">Khu vực phát triển nhà ở</h4>
      <select class="ctkh-ward-filter" aria-label="Lọc xã phường">${options}</select>
    </div>
    ${groups || '<p class="ctkh-note">Không có khu vực trong bộ lọc.</p>'}
    <details class="ctkh-details"${pl1Shown.length && wardFilter ? ' open' : ''}>
      <summary>Dự án NOXH đang triển khai (${pl1Shown.length})</summary>
      ${pl1Shown.length ? pl1Shown.map(khuLine).join('') : '<p class="ctkh-note">Không có dự án trong bộ lọc.</p>'}
    </details>`;
}

const fold = (value) => String(value || '').toLocaleLowerCase('vi');

function rowText(row) {
  return COLS.map(([key]) => (key === 'trang_thai' ? statusLabel(row.trang_thai) : row[key])).join(' ');
}

function visibleRows(query) {
  if (!query) return tableRows;
  const q = fold(query);
  return tableRows.filter(row => fold(rowText(row)).includes(q));
}

function programMatches(program, query, rows) {
  if (!query) return true;
  const q = fold(query);
  const blob = [program.title, program.badge, program.decision, program.short, ...(program.notes || [])].join(' ');
  if (fold(blob).includes(q)) return true;
  if (program.housing) {
    return nhaRows.some(row => fold([row.ten_khu_vuc, row.xa_phuong_moi, row.loai_nha_o].join(' ')).includes(q));
  }
  if (program.industry) return false;
  return program.table && rows.length > 0;
}

function tableHtml(rows) {
  const head = COLS.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('');
  const body = rows.map(row => `<tr>${COLS.map(([key]) => {
    const wrap = key === 'muc_tieu' || key === 'ghi_chu' ? ' ctkh-wrap' : '';
    const text = key === 'trang_thai' ? statusLabel(row.trang_thai) : (row[key] ?? '');
    return `<td class="${wrap.trim()}">${escapeHtml(text)}</td>`;
  }).join('')}</tr>`).join('');
  return `<details class="ctkh-details">
      <summary>Bảng chuyển tiếp (${rows.length} dòng)</summary>
      <p class="ctkh-note">a = còn hiệu lực · b = còn một phần · c = hết ý nghĩa · không rõ = chưa gán</p>
      <div class="ctkh-scroll"><table class="ctkh-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
    </details>`;
}

function programMeta(program) {
  if (program.housing) {
    if (nhaFailed) return 'Chưa tải được danh mục';
    const pl2 = nhaRows.filter(row => row.nguon === 'Phụ lục II').length;
    return `${program.decision} · ${pl2 || '…'} khu vực`;
  }
  if (program.industry) return `${program.decision} · 2025–2030, tầm nhìn 2045`;
  if (program.table) {
    if (failed) return 'Chưa tải được bảng chuyển tiếp';
    return `${program.decision} · ${tableRows.length || '…'} dòng ĐVHC`;
  }
  return program.decision;
}

function urbanBody(query, rows) {
  return `${notesBlock(PROGRAMS.find(p => p.id === 'qd1372')?.notes)}
    ${failed ? '<p class="ctkh-note">Chưa tải được bảng chuyển tiếp.</p>' : tableHtml(query && rows.length ? rows : tableRows)}`;
}

function industryHtml() {
  return `${industrySummary()}
    ${docChips([['qd2369de', 'Đề án chi tiết']])}
    ${notesBlock(PROGRAMS.find(p => p.id === 'qd2369')?.notes)}`;
}

function industrySummary() {
  return `<div class="ctkh-metrics">
    ${metric('VA công nghiệp', '11–12%', '/năm · 2026–2030')}
    ${metric('IIP', '12–14%', '/năm')}
    ${metric('CN chế biến, chế tạo', '85–90%', 'GTSX')}
    ${metric('CN–XD trong GRDP', '36–38%', 'đến 2030')}
  </div>`;
}

function programBody(program, query, rows) {
  if (program.housing) return `${housingHtml()}${notesBlock(program.notes)}`;
  if (program.industry) return industryHtml();
  return urbanBody(query, rows);
}

function paint() {
  const pane = document.getElementById('chuongTrinhPane');
  if (!pane) return;
  const query = committedSearchOf(document.getElementById('layerSearch')).trim();
  const rows = visibleRows(query);
  const list = PROGRAMS.filter(program => programMatches(program, query, program.table ? rows : []));
  if (!list.length) {
    pane.innerHTML = '<p class="ctkh-note">Không có chương trình khớp ô tìm.</p>';
    return;
  }
  pane.innerHTML = `<div class="project-list ctkh-list">${list.map((program, i) => {
    const shown = open.has(program.id)
      || (!!query && program.table && rows.length > 0 && !fold([program.title, program.badge].join(' ')).includes(fold(query)));
    const metaLine = [programMeta(program), program.badge].filter(Boolean).join(' · ');
    const body = shown ? `<div class="ctkh-child">
      <p class="ctkh-note"${program.badgeTitle ? ` title="${escapeHtml(program.badgeTitle)}"` : ''}>${escapeHtml(metaLine)}</p>
      ${programBody(program, query, rows)}
    </div>` : '';
    return `<div class="project-row${shown ? ' is-picked' : ''}">
      <span class="project-name" title="${escapeHtml(program.title)}">
        <span>${i + 1}. ${escapeHtml(program.short)}</span>
      </span>
      <span class="project-tools">
        <button type="button" class="project-btn project-expand${shown ? ' open' : ''}" data-ctkh-toggle="${program.id}" title="${shown ? 'Ẩn' : 'Xem'} thông tin chương trình" aria-label="Thông tin chương trình" aria-expanded="${shown ? 'true' : 'false'}">${ico('chev-down')}</button>
        <button type="button" class="project-btn has-decision" data-ctkh-pdf="${program.pdf}" data-ctkh-title="${escapeHtml(program.decision)}" title="Xem ${escapeHtml(program.decision)}" aria-label="Xem quyết định đính kèm">${ico('file')}</button>
      </span>
    </div>${body}`;
  }).join('')}</div>`;
}

async function loadRows() {
  const url = new URL('../data/chuong-trinh/qd1372-chuyen-tiep.json', import.meta.url);
  url.searchParams.set('v', SHELL_V);
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    tableRows = Array.isArray(data?.rows) ? data.rows : [];
    failed = false;
  } catch {
    tableRows = [];
    failed = true;
  }
  setChuyenTiepRows(tableRows);
  if (document.body.classList.contains('plan-ctkh')) paint();
}

async function loadHousing() {
  const khuUrl = new URL('../data/chuong-trinh/qd3474-khu-vuc.json', import.meta.url);
  const chiUrl = new URL('../data/chuong-trinh/qd3474-chi-tieu.json', import.meta.url);
  khuUrl.searchParams.set('v', SHELL_V);
  chiUrl.searchParams.set('v', SHELL_V);
  try {
    const [khuRes, chiRes] = await Promise.all([fetch(khuUrl), fetch(chiUrl)]);
    if (!khuRes.ok || !chiRes.ok) throw new Error('housing');
    const khu = await khuRes.json();
    const chi = await chiRes.json();
    const base = Array.isArray(khu?.rows) ? khu.rows : [];
    chiRows = Array.isArray(chi?.rows) ? chi.rows : [];
    const edits = await loadCtptnoEdits();
    nhaRows = applyCtptnoEdits(base, edits);
    nhaFailed = false;
  } catch {
    nhaRows = [];
    chiRows = [];
    nhaFailed = true;
  }
  setNhaORows(nhaRows);
  setCtptnoRows(nhaRows);
  if (document.body.classList.contains('plan-ctkh')) paint();
}

async function linkOpenScheme(key) {
  const { focusedProjectSketchSource } = await import('./projectLayer.js');
  const src = focusedProjectSketchSource();
  if (!src) {
    showToast('Mở một đồ án quy hoạch trên trục B, rồi bấm lại «Gắn đồ án đang mở».');
    return;
  }
  try {
    await saveCtptnoEdit({
      key,
      geometry: src.geometry,
      link: { source: 'qh-scheme', id: src.label, name: src.label }
    });
    showToast('Đã gắn ranh đồ án đang mở');
    await loadHousing();
  } catch (err) {
    showToast(err.message || 'Không gắn được đồ án', 'error');
  }
}

async function linkInvestProject(key) {
  const name = window.prompt('Tên dự án trục F, đúng như danh sách');
  if (!name) return;
  try {
    const { ensureInvestCatalogLoaded } = await import('./investLayer.js');
    const items = await ensureInvestCatalogLoaded();
    const want = name.replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi');
    const hit = items.find(item => String(item.title || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('vi') === want);
    if (!hit) {
      showToast('Không thấy dự án này trên trục F');
      return;
    }
    await saveCtptnoEdit({
      key,
      link: { source: 'invest-sheet', id: hit.id, name: hit.title }
    });
    showToast('Đã gắn dự án trục F');
    await loadHousing();
  } catch (err) {
    showToast(err.message || 'Không gắn được dự án', 'error');
  }
}

export function initChuongTrinh() {
  const pane = document.getElementById('chuongTrinhPane');
  pane?.addEventListener('click', (e) => {
    const drawBtn = e.target.closest('[data-ctptno-draw]');
    if (drawBtn) { armCtptnoSketch(drawBtn.getAttribute('data-ctptno-draw')); return; }
    const schemeBtn = e.target.closest('[data-ctptno-scheme]');
    if (schemeBtn) { void linkOpenScheme(schemeBtn.getAttribute('data-ctptno-scheme')); return; }
    const linkBtn = e.target.closest('[data-ctptno-link]');
    if (linkBtn) { void linkInvestProject(linkBtn.getAttribute('data-ctptno-link')); return; }
    const pdfBtn = e.target.closest('[data-ctkh-pdf]');
    if (pdfBtn) {
      const doc = CTKH_PDF[pdfBtn.dataset.ctkhPdf];
      if (doc) openInlinePdf(doc.url, pdfBtn.dataset.ctkhTitle || doc.name, doc.name);
      return;
    }
    const loaiBtn = e.target.closest('[data-ctkh-loai]');
    if (loaiBtn) {
      const loai = loaiBtn.getAttribute('data-ctkh-loai');
      if (openLoai.has(loai)) openLoai.delete(loai);
      else openLoai.add(loai);
      paint();
      return;
    }
    const toggle = e.target.closest('[data-ctkh-toggle]');
    if (!toggle) return;
    const id = toggle.dataset.ctkhToggle;
    if (open.has(id)) open.delete(id);
    else open.add(id);
    paint();
  });
  pane?.addEventListener('change', (e) => {
    if (e.target.id === 'chk_ctptno') {
      layerOn = e.target.checked;
      setCtptnoVisible(layerOn);
    }
    if (e.target.classList?.contains('ctkh-ward-filter')) {
      wardFilter = e.target.value;
      paint();
    }
  });
  document.addEventListener(LAYER_SEARCH_EVENT, () => {
    if (document.body.classList.contains('plan-ctkh')) paint();
  });
  document.addEventListener('qh:program-tab', () => paint());
  document.addEventListener('qh:ctptno-edits', () => { void loadHousing(); });
  paint();
  loadRows();
  loadHousing();
}
