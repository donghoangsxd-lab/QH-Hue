// Panel Cục bộ trên bảng danh mục: đọc PDF quyết định, điền gợi ý, ghi khi người dùng bấm Đồng ý.
import { pdfProblem } from './adjustLayer.js';
import { readDecisionPdf } from './decisionPdf.js';
import { showToast } from './utils.js';

const $ = (id) => document.getElementById(id);

let ctx = null;
let pdfFile = null;
let busy = false;
let readSeq = 0;
let saveFn = null;
let adminFn = () => false;

function setNote(text) {
  const el = $('catalogLocalNote');
  if (el) el.textContent = text;
}

function fillIfEmpty(id, value) {
  const el = $(id);
  if (el && value && !String(el.value || '').trim()) el.value = value;
}

async function takePdf(file) {
  const bad = pdfProblem(file, adminFn());
  if (bad) {
    showToast(bad, 'info');
    return;
  }
  pdfFile = file;
  ['catalogLocalQd', 'catalogLocalNgay', 'catalogLocalCoQuan', 'catalogLocalTomTat'].forEach((id) => {
    const el = $(id);
    if (el) el.value = '';
  });
  const nameEl = $('catalogLocalFileName');
  if (nameEl) nameEl.textContent = file.name;
  const seq = ++readSeq;
  setNote('Đang đọc PDF…');
  try {
    const got = await readDecisionPdf(file);
    if (seq !== readSeq) return;
    fillIfEmpty('catalogLocalQd', got.quyetDinh);
    fillIfEmpty('catalogLocalNgay', got.ngay);
    fillIfEmpty('catalogLocalCoQuan', got.coQuan);
    fillIfEmpty('catalogLocalTomTat', got.tomTat);
    if (got.scanned) {
      setNote('PDF dạng ảnh, chưa đọc được chữ. Nhập số, ngày, cơ quan rồi bấm Đồng ý.');
    } else if (!got.quyetDinh && !got.ngay) {
      setNote('Chưa thấy số hoặc ngày trong PDF. Kiểm tra và nhập trước khi bấm Đồng ý.');
    } else {
      setNote('Đã điền gợi ý từ PDF. Sửa nếu cần, rồi bấm Đồng ý để ghi.');
    }
  } catch (err) {
    if (seq !== readSeq) return;
    setNote(err?.message || 'Không đọc được PDF. Nhập tay rồi bấm Đồng ý.');
  }
}

export function closeCatalogLocal() {
  const panel = $('catalogLocalPanel');
  if (panel) panel.hidden = true;
  ctx = null;
  pdfFile = null;
  readSeq += 1;
}

export function openCatalogLocal(next) {
  ctx = next || null;
  pdfFile = null;
  const panel = $('catalogLocalPanel');
  const form = $('catalogLocalForm');
  if (!panel || !form || !ctx) return;
  form.reset();
  const scheme = $('catalogLocalScheme');
  if (scheme) scheme.textContent = ctx.name || ctx.tenQH || ctx.ma || '';
  const fileName = $('catalogLocalFileName');
  if (fileName) fileName.textContent = '';
  setNote('Chọn PDF để đọc số quyết định, ngày và cơ quan ban hành. Kiểm tra lại rồi bấm Đồng ý.');
  panel.hidden = false;
}

async function submitLocal(e) {
  e.preventDefault();
  if (busy || !ctx || typeof saveFn !== 'function') return;
  if (!pdfFile) {
    showToast('Chọn PDF quyết định điều chỉnh cục bộ', 'info');
    return;
  }
  const quyetDinh = String($('catalogLocalQd')?.value || '').trim();
  const ngay = String($('catalogLocalNgay')?.value || '').trim();
  const coQuan = String($('catalogLocalCoQuan')?.value || '').trim();
  const tomTat = String($('catalogLocalTomTat')?.value || '').trim();
  if (!quyetDinh) {
    showToast('Nhập số quyết định', 'info');
    return;
  }
  if (!ngay) {
    showToast('Nhập ngày ban hành', 'info');
    return;
  }
  if (!coQuan) {
    showToast('Nhập cơ quan ban hành', 'info');
    return;
  }
  if (!tomTat) {
    showToast('Nhập nội dung điều chỉnh cục bộ', 'info');
    return;
  }
  busy = true;
  const okBtn = $('btnCatalogLocalOk');
  if (okBtn) okBtn.disabled = true;
  try {
    await saveFn({ ...ctx, quyetDinh, ngay, coQuan, tomTat, pdfFile });
    closeCatalogLocal();
  } catch (err) {
    showToast(err?.message || 'Chưa ghi được quyết định', 'error');
  } finally {
    busy = false;
    if (okBtn) okBtn.disabled = false;
  }
}

export function initCatalogLocal({ save, isAdmin } = {}) {
  saveFn = save;
  if (typeof isAdmin === 'function') adminFn = isAdmin;
  const panel = $('catalogLocalPanel');
  if (!panel || panel.dataset.bound === '1') return;
  panel.dataset.bound = '1';
  $('btnCatalogLocalClose')?.addEventListener('click', closeCatalogLocal);
  $('btnCatalogLocalCancel')?.addEventListener('click', closeCatalogLocal);
  $('catalogLocalForm')?.addEventListener('submit', (e) => { void submitLocal(e); });
  const drop = $('catalogLocalDrop');
  const input = $('catalogLocalFile');
  input?.addEventListener('change', () => {
    const file = input.files && input.files[0];
    input.value = '';
    if (file) void takePdf(file);
  });
  drop?.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('is-over');
  });
  drop?.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop?.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    const file = e.dataTransfer?.files && e.dataTransfer.files[0];
    if (file) void takePdf(file);
  });
}
