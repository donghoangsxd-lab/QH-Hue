// Tab «Chương trình – Kế hoạch» trên trục B. Không phải cấp bản đồ.
// PDF phục vụ qua /gcs/docs/ như QĐ 756 (scripts/upload-app-docs.sh). Không đưa PDF vào git.
import { SHELL_V } from './gbaVersion.js';
import { escapeHtml, ico } from './utils.js';
import { openInlinePdf } from './decisionViewer.js';
import { setChuyenTiepRows, statusLabel } from './chuongTrinhCore.js';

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
  }
};

const PROGRAMS = [
  {
    id: 'qd1372',
    pdf: 'qd1372',
    title: 'Chương trình phát triển đô thị tỉnh Thừa Thiên Huế (QĐ 1372/QĐ-UBND)',
    badge: 'Chuyển tiếp đến khi có CT mới theo NĐ 35/2026',
    badgeTitle: 'NĐ 35/2026 ngày 22/01/2026; phải lập lại chương trình trong 12 tháng.',
    notes: [
      'Thiếu Phụ lục 1, 2 (danh mục ĐVHC và dự án HTKT ưu tiên) — bổ sung sau.',
      'Bảng tạm: xã/phường mới khớp theo danh mục chuyển tiếp QĐ 614 trong ứng dụng. Dòng trống cột xã/phường là chưa có Phụ lục 1.'
    ],
    table: true
  },
  {
    id: 'qd3474',
    pdf: 'qd3474',
    title: 'Chương trình phát triển nhà ở tỉnh Thừa Thiên Huế (QĐ 3474/QĐ-UBND năm 2025)',
    notes: [
      'Khu vực phát triển nhà ở / chỉ tiêu m² sàn: chờ Thuyết minh – bổ sung sau.',
      'Thay thế QĐ 2814/QĐ-UBND ngày 04/11/2021, QĐ 3107/QĐ-UBND ngày 23/12/2022 và QĐ 2579/QĐ-UBND ngày 07/10/2024.'
    ],
    table: false
  }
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
let failed = false;
const open = new Set();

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
  const blob = [program.title, program.badge, ...(program.notes || [])].join(' ');
  if (fold(blob).includes(q)) return true;
  return program.table && rows.length > 0;
}

function tableHtml(rows) {
  const head = COLS.map(([, label]) => `<th>${escapeHtml(label)}</th>`).join('');
  const body = rows.map(row => `<tr>${COLS.map(([key]) => {
    const wrap = key === 'muc_tieu' || key === 'ghi_chu' ? ' ctkh-wrap' : '';
    const text = key === 'trang_thai' ? statusLabel(row.trang_thai) : (row[key] ?? '');
    return `<td class="${wrap.trim()}">${escapeHtml(text)}</td>`;
  }).join('')}</tr>`).join('');
  return `<p class="ctkh-note">Trạng thái: a = còn hiệu lực, b = còn một phần, c = hết ý nghĩa.</p>
    <div class="ctkh-scroll"><table class="ctkh-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

function paint() {
  const pane = document.getElementById('chuongTrinhPane');
  if (!pane) return;
  const query = document.getElementById('layerSearch')?.value?.trim() || '';
  const rows = visibleRows(query);
  pane.innerHTML = PROGRAMS.filter(program => programMatches(program, query, program.table ? rows : [])).map((program, index) => {
    const shown = open.has(program.id) || (!!query && program.table && rows.length > 0 && !fold([program.title, program.badge].join(' ')).includes(fold(query)));
    const pdf = CTKH_PDF[program.pdf];
    const notes = (program.notes || []).map(line => `<p class="ctkh-note">${escapeHtml(line)}</p>`).join('');
    const body = shown ? `<div class="ctkh-child">
      <div class="project-row">
        <button type="button" class="project-name" data-ctkh-pdf="${program.pdf}" data-ctkh-title="${escapeHtml(program.title)}">Quyết định</button>
      </div>
      ${notes}
      ${program.table ? (failed ? '<p class="ctkh-note">Chưa tải được bảng chuyển tiếp.</p>' : tableHtml(query && rows.length ? rows : tableRows)) : ''}
    </div>` : '';
    const badge = program.badge
      ? `<div class="ctkh-badge-row"><span class="ctkh-badge" title="${escapeHtml(program.badgeTitle || program.badge)}">${escapeHtml(program.badge)}</span></div>`
      : '';
    return `<div class="ctkh-item">
      <div class="project-row">
        <span class="project-name">${index + 1}. ${escapeHtml(program.title)}</span>
        <button type="button" class="project-btn project-expand${shown ? ' open' : ''}" data-ctkh-toggle="${program.id}" aria-expanded="${shown ? 'true' : 'false'}" title="${shown ? 'Thu gọn' : 'Xem'}">${ico('chev-down')}</button>
      </div>
      ${badge}
      ${body}
    </div>`;
  }).join('') || '<p class="ctkh-note">Không có chương trình khớp ô tìm.</p>';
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

export function initChuongTrinh() {
  const pane = document.getElementById('chuongTrinhPane');
  pane?.addEventListener('click', (e) => {
    const pdfBtn = e.target.closest('[data-ctkh-pdf]');
    if (pdfBtn) {
      const doc = CTKH_PDF[pdfBtn.dataset.ctkhPdf];
      if (doc) openInlinePdf(doc.url, pdfBtn.dataset.ctkhTitle || doc.name, doc.name);
      return;
    }
    const toggle = e.target.closest('[data-ctkh-toggle]');
    if (!toggle) return;
    const id = toggle.dataset.ctkhToggle;
    if (open.has(id)) open.delete(id);
    else open.add(id);
    paint();
  });
  document.getElementById('layerSearch')?.addEventListener('input', () => {
    if (document.body.classList.contains('plan-ctkh')) paint();
  });
  document.addEventListener('qh:program-tab', () => paint());
  paint();
  loadRows();
}
