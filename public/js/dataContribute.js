// Modal «Tích hợp dữ liệu» 1 cửa — gửi gói A–F + hướng dẫn + hàng chờ Admin.
// Trục B: tự trích xuất metadata PDF (PDF.js) + gợi ý khớp đồ án (không LLM).
import { contributeApi } from './api.js';
import { state } from './state.js';
import { isAnyAdmin } from './authRole.js';
import { escapeHtml, ico, showToast } from './utils.js';
import {
  extractPlanPdfFromFile,
  parsePlanPdfMeta,
  matchProjects,
  docKindLabel
} from './pdfPlanParser.js';
import { planLevelOf } from './generalPlan.js';

const AXES = [
  { id: 'A', short: 'Hành chính' },
  { id: 'B', short: 'Quy hoạch' },
  { id: 'C', short: 'HTKT' },
  { id: 'D', short: 'HTXH' },
  { id: 'E', short: 'Kiến trúc' },
  { id: 'F', short: 'Đầu tư' }
];

const EXT_CAT = {
  pdf: 'pdf_doc',
  dxf: 'cad_dxf',
  geojson: 'gis_vector',
  json: 'gis_vector',
  kml: 'gis_vector',
  kmz: 'gis_vector',
  zip: 'gis_vector',
  xlsx: 'table_data',
  xls: 'table_data',
  csv: 'table_data',
  png: 'image',
  jpg: 'image',
  jpeg: 'image'
};

const CAT_LABEL = {
  pdf_doc: 'Hồ sơ PDF',
  cad_dxf: 'Bản vẽ CAD/DXF',
  gis_vector: 'Bản đồ GIS',
  table_data: 'Bảng Excel/CSV',
  image: 'Ảnh'
};

const ALLOWED = new Set(Object.keys(EXT_CAT));
const MAX_FILE = 20 * 1024 * 1024;
const MAX_TOTAL = 22 * 1024 * 1024;
const PDF_DECISION_MAX = 2 * 1024 * 1024;
const PDF_EXPLANATION_MAX = 10 * 1024 * 1024;
const PREVIEW_EXTS = new Set(['geojson', 'json', 'kml', 'dxf']);

const DOC_KIND_OPTS = [
  { id: 'decision', label: 'Quyết định' },
  { id: 'regulation', label: 'Quy định quản lý' },
  { id: 'explanation', label: 'Thuyết minh' },
  { id: 'drawing', label: 'Bản vẽ' },
  { id: 'other', label: 'Khác' }
];

let root = null;
let files = [];
let axis = 'B';
let activeTab = 'send';
let lastCode = '';
let formDraft = { title: '', unit: '', ward: '', plan: '', contact: '', note: '' };
/** @type {{ meta: object|null, matches: object[], selectedKey: string, parsing: boolean, error: string }} */
let extractUi = { meta: null, matches: [], selectedKey: '', parsing: false, error: '' };

function extOf(name) {
  const base = String(name || '').split(/[/\\]/).pop() || '';
  const i = base.lastIndexOf('.');
  return i < 0 ? '' : base.slice(i + 1).toLowerCase();
}

function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function authHeaders() {
  const h = { 'Content-Type': 'application/json' };
  if (state.authToken) h.Authorization = `Bearer ${state.authToken}`;
  return h;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('Không đọc được file'));
    r.readAsDataURL(file);
  });
}

function pdfMaxForKind(kind) {
  if (kind === 'decision') return PDF_DECISION_MAX;
  if (kind === 'explanation') return PDF_EXPLANATION_MAX;
  return null;
}

function pdfSizeErrorForKind(size, kind, name) {
  const max = pdfMaxForKind(kind);
  if (!max || !(size > max)) return '';
  const label = `${Math.round(max / (1024 * 1024))} MB`;
  if (kind === 'decision') {
    return `File PDF quyết định «${name}» vượt quá giới hạn ${label}. Nén file hoặc tách trang trước khi gửi.`;
  }
  if (kind === 'explanation') {
    return `File PDF thuyết minh «${name}» vượt quá giới hạn ${label}. Nén file trước khi gửi.`;
  }
  return `File PDF «${name}» vượt quá giới hạn ${label}.`;
}

function catalogForMatch() {
  const list = Array.isArray(state.projectCatalog) ? state.projectCatalog : [];
  return list.map((p) => ({
    ...p,
    level: p.level || planLevelOf(p.tenQH || p.name || ''),
    quyetDinh: p.quyetDinh || p.decision?.name || ''
  }));
}

function saveDraftFromDom() {
  if (!root) return;
  formDraft = {
    title: root.querySelector('#dcTitleIn')?.value || formDraft.title,
    unit: root.querySelector('#dcUnitIn')?.value || formDraft.unit,
    ward: root.querySelector('#dcWardIn')?.value || formDraft.ward,
    plan: root.querySelector('#dcPlanIn')?.value || formDraft.plan,
    contact: root.querySelector('#dcContactIn')?.value || formDraft.contact,
    note: root.querySelector('#dcNoteIn')?.value || formDraft.note
  };
  const kindSel = root.querySelector('#dcDocKind');
  if (kindSel && extractUi.meta) {
    extractUi.meta = { ...extractUi.meta, docKind: kindSel.value };
  }
  const fields = [
    'decisionNo',
    'decisionDate',
    'approvingAgency',
    'areaText',
    'populationCurrentText',
    'populationPlannedText'
  ];
  for (const key of fields) {
    const el = root.querySelector(`[data-dc-meta="${key}"]`);
    if (el && extractUi.meta) extractUi.meta[key] = el.value.trim();
  }
  if (extractUi.meta) {
    const parsePop = (s) => {
      const m = String(s || '').replace(/\./g, '').replace(/,/g, '').match(/(\d{1,9})/);
      if (!m) return null;
      const n = Number(m[1]);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    extractUi.meta.populationCurrent = parsePop(extractUi.meta.populationCurrentText);
    extractUi.meta.populationPlanned = parsePop(extractUi.meta.populationPlannedText);
    extractUi.meta.population = extractUi.meta.populationPlanned
      ?? extractUi.meta.populationCurrent
      ?? null;
    extractUi.meta.populationText = extractUi.meta.populationPlannedText
      || extractUi.meta.populationCurrentText
      || '';
  }
  const localChk = root.querySelector('#dcLocalAdj');
  if (localChk && extractUi.meta) extractUi.meta.isLocalAdjustment = !!localChk.checked;
}

function ensureRoot() {
  if (root) return root;
  root = document.createElement('div');
  root.className = 'dc-root';
  root.hidden = true;
  root.innerHTML = `
    <div class="dc-dialog" role="dialog" aria-modal="true" aria-labelledby="dcTitle">
      <header class="dc-head">
        <div class="dc-head-text">
          <h2 class="dc-title" id="dcTitle">Tích hợp dữ liệu QH-Hue</h2>
          <p class="dc-sub">Gửi hồ sơ / bản vẽ / bảng vào hàng chờ Sở Xây dựng duyệt xuất bản.</p>
        </div>
        <button type="button" class="dc-x" data-dc-close title="Đóng" aria-label="Đóng">${ico('close')}</button>
      </header>
      <div class="dc-tabs" role="tablist">
        <button type="button" class="dc-tab is-on" role="tab" data-dc-tab="send" aria-selected="true">Gửi dữ liệu</button>
        <button type="button" class="dc-tab" role="tab" data-dc-tab="guide" aria-selected="false">Hướng dẫn chuẩn file</button>
        <button type="button" class="dc-tab dc-tab-admin" role="tab" data-dc-tab="queue" aria-selected="false" hidden>Chờ duyệt (Admin)</button>
      </div>
      <div class="dc-body">
        <section class="dc-pane is-on" data-dc-pane="send"></section>
        <section class="dc-pane" data-dc-pane="guide" hidden></section>
        <section class="dc-pane" data-dc-pane="queue" hidden></section>
      </div>
    </div>`;
  document.body.appendChild(root);

  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('[data-dc-close]')) {
      closeDataContribute();
      return;
    }
    const tab = e.target.closest('[data-dc-tab]');
    if (tab) {
      setTab(tab.dataset.dcTab);
      return;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!isOpen() || e.key !== 'Escape') return;
    closeDataContribute();
  });
  return root;
}

function isOpen() {
  return !!root && !root.hidden;
}

function setTab(tab) {
  activeTab = tab === 'guide' || tab === 'queue' ? tab : 'send';
  if (activeTab === 'queue' && !isAnyAdmin()) activeTab = 'send';
  root.querySelectorAll('[data-dc-tab]').forEach((el) => {
    const on = el.dataset.dcTab === activeTab;
    el.classList.toggle('is-on', on);
    el.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  root.querySelectorAll('[data-dc-pane]').forEach((el) => {
    const on = el.dataset.dcPane === activeTab;
    el.classList.toggle('is-on', on);
    el.hidden = !on;
  });
  if (activeTab === 'send') paintSend();
  else if (activeTab === 'guide') paintGuide();
  else paintQueue();
}

function extractCardHtml() {
  if (extractUi.parsing) {
    return `<div class="dc-extract is-busy"><p>Đang đọc PDF…</p></div>`;
  }
  if (extractUi.error) {
    return `<div class="dc-extract is-err"><p>${escapeHtml(extractUi.error)}</p></div>`;
  }
  const m = extractUi.meta;
  if (!m) return '';
  const badge = m.docKind === 'decision'
    ? (m.isLocalAdjustment
      ? '<span class="dc-badge dc-badge-dccb">QĐ Điều chỉnh cục bộ</span>'
      : '<span class="dc-badge dc-badge-qd">QĐ Phê duyệt QH</span>')
    : `<span class="dc-badge">${escapeHtml(docKindLabel(m.docKind, m.isLocalAdjustment))}</span>`;
  const scan = m.isScanPdf
    ? `<p class="dc-scan-note">${escapeHtml(m.scanNote || 'PDF dạng ảnh scan — đã đọc từ tên file, có thể chỉnh/bổ sung thêm')}</p>`
    : '';
  const kindOpts = DOC_KIND_OPTS.map((o) => (
    `<option value="${o.id}"${m.docKind === o.id ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
  )).join('');
  const matches = extractUi.matches || [];
  const matchRows = matches.map((hit) => {
    const on = extractUi.selectedKey === hit.key;
    return `<button type="button" class="dc-match${on ? ' is-on' : ''}" data-dc-match="${escapeHtml(hit.key)}">
      <span class="dc-match-pct">${hit.confidence}%</span>
      <span class="dc-match-name">${escapeHtml(hit.tenTomTat || hit.tenQH)}</span>
      <span class="dc-match-sub">${escapeHtml([hit.level, hit.quyetDinh, hit.ward].filter(Boolean).join(' · '))}</span>
    </button>`;
  }).join('');
  const newOn = extractUi.selectedKey === '__new__' || (!extractUi.selectedKey && !matches.length);
  return `<div class="dc-extract">
    <div class="dc-extract-h">
      <strong>Kết quả trích xuất PDF</strong>
      ${badge}
    </div>
    ${scan}
    <div class="dc-extract-grid">
      <label class="dc-field">Loại hồ sơ
        <select id="dcDocKind">${kindOpts}</select>
      </label>
      <label class="dc-check dc-check-inline"><input type="checkbox" id="dcLocalAdj"${m.isLocalAdjustment ? ' checked' : ''}> Điều chỉnh cục bộ (ĐCCB)</label>
      <label class="dc-field">Số QĐ<input type="text" data-dc-meta="decisionNo" value="${escapeHtml(m.decisionNo || '')}" maxlength="80"></label>
      <label class="dc-field">Ngày ban hành<input type="text" data-dc-meta="decisionDate" value="${escapeHtml(m.decisionDate || '')}" maxlength="20" placeholder="dd/mm/yyyy"></label>
      <label class="dc-field">Cơ quan phê duyệt<input type="text" data-dc-meta="approvingAgency" value="${escapeHtml(m.approvingAgency || '')}" maxlength="160"></label>
      <label class="dc-field">Diện tích<input type="text" data-dc-meta="areaText" value="${escapeHtml(m.areaText || '')}" maxlength="80" placeholder="VD: 125,5 ha"></label>
      <label class="dc-field">Dân số hiện trạng<input type="text" data-dc-meta="populationCurrentText" value="${escapeHtml(m.populationCurrentText || '')}" maxlength="80" placeholder="VD: 33.300 người"></label>
      <label class="dc-field">Dân số quy hoạch<input type="text" data-dc-meta="populationPlannedText" value="${escapeHtml(m.populationPlannedText || '')}" maxlength="80" placeholder="VD: 37.000 người"></label>
    </div>
    <div class="dc-match-block">
      <div class="dc-extract-h"><strong>Khớp đồ án (top 3)</strong></div>
      <div class="dc-matches">${matchRows || '<p class="dc-muted">Không tìm thấy đồ án gần giống trong danh mục.</p>'}
        <button type="button" class="dc-match${newOn ? ' is-on' : ''}" data-dc-match="__new__">
          <span class="dc-match-pct">—</span>
          <span class="dc-match-name">Đồ án mới / chưa có trong danh mục</span>
        </button>
      </div>
    </div>
  </div>`;
}

function paintSend() {
  const pane = root.querySelector('[data-dc-pane="send"]');
  if (!pane) return;
  saveDraftFromDom();
  const total = files.reduce((s, f) => s + f.file.size, 0);
  const admin = isAnyAdmin();
  const showExtract = axis === 'B' && (extractUi.meta || extractUi.parsing || extractUi.error);
  pane.innerHTML = `
    <div class="dc-step">
      <div class="dc-step-h"><span class="dc-step-n">1</span> Chọn trục &amp; tên</div>
      <div class="dc-axes" role="group" aria-label="Trục A–F">
        ${AXES.map((a) => `<button type="button" class="dc-axis${axis === a.id ? ' is-on' : ''}" data-dc-axis="${a.id}" title="${escapeHtml(a.short)}"><b>${a.id}</b><span>${escapeHtml(a.short)}</span></button>`).join('')}
      </div>
      <div class="dc-grid2">
        <label class="dc-field">Tên dữ liệu / đồ án <em>*</em>
          <input type="text" id="dcTitleIn" maxlength="200" placeholder="VD: QHPK khu đô thị An Văn Dương" value="${escapeHtml(formDraft.title)}" required>
        </label>
        <label class="dc-field">Đơn vị gửi <em>*</em>
          <input type="text" id="dcUnitIn" maxlength="200" placeholder="Phòng / UBND / đơn vị tư vấn" value="${escapeHtml(formDraft.unit)}" required>
        </label>
      </div>
      <details class="dc-more">
        <summary>Thông tin tùy chọn</summary>
        <div class="dc-grid2">
          <label class="dc-field">Phường / Xã<input type="text" id="dcWardIn" maxlength="120" placeholder="Tùy chọn" value="${escapeHtml(formDraft.ward)}"></label>
          <label class="dc-field">Mã đồ án<input type="text" id="dcPlanIn" maxlength="80" placeholder="Tùy chọn" value="${escapeHtml(formDraft.plan)}"></label>
          <label class="dc-field">SĐT / Email<input type="text" id="dcContactIn" maxlength="120" placeholder="Tùy chọn" value="${escapeHtml(formDraft.contact)}"></label>
          <label class="dc-field">Ghi chú<input type="text" id="dcNoteIn" maxlength="500" placeholder="Tọa độ hoặc mô tả ngắn" value="${escapeHtml(formDraft.note)}"></label>
        </div>
      </details>
    </div>
    <div class="dc-step">
      <div class="dc-step-h"><span class="dc-step-n">2</span> Kéo thả file</div>
      <div class="dc-drop" id="dcDrop" tabindex="0" role="button" aria-label="Kéo thả hoặc bấm chọn file">
        <strong>Kéo thả file vào đây</strong>
        <span>hoặc bấm để chọn · PDF, DXF, GeoJSON/KML, Excel/CSV, ảnh · ≤ ${Math.round(MAX_FILE / 1048576)} MB/file (Quyết định PDF ≤ 2 MB · Thuyết minh ≤ 10 MB), tổng ≤ ${Math.round(MAX_TOTAL / 1048576)} MB</span>
        <input type="file" id="dcFileIn" multiple hidden accept=".pdf,.dxf,.geojson,.json,.kml,.kmz,.zip,.xlsx,.xls,.csv,.png,.jpg,.jpeg">
      </div>
      <ul class="dc-files" id="dcFiles">${files.length ? files.map((f, i) => fileRow(f, i)).join('') : '<li class="dc-files-empty">Chưa chọn file — có thể gửi chỉ với ghi chú.</li>'}</ul>
      <p class="dc-total">Tổng: <b>${fmtBytes(total)}</b> / ${fmtBytes(MAX_TOTAL)}</p>
      ${showExtract ? extractCardHtml() : ''}
    </div>
    <div class="dc-step dc-step-send">
      <div class="dc-step-h"><span class="dc-step-n">3</span> Gửi tích hợp</div>
      ${admin ? '<label class="dc-check"><input type="checkbox" id="dcAutoApprove"> Duyệt &amp; lưu ngay (Admin)</label>' : ''}
      <div class="dc-send-row">
        <button type="button" class="dc-primary" id="dcSubmit">${ico('plus')}Gửi tích hợp</button>
        <div class="dc-progress" id="dcProgress" hidden><i></i><span>Đang gửi…</span></div>
      </div>
      <p class="dc-send-msg" id="dcSendMsg" hidden role="status"></p>
      <div class="dc-done" id="dcDone" ${lastCode ? '' : 'hidden'}>
        <p>Đã tiếp nhận. Mã: <b id="dcCode">${escapeHtml(lastCode)}</b></p>
        <div class="dc-done-btns">
          <button type="button" class="dc-ghost" id="dcCopy">Sao chép mã</button>
          <button type="button" class="dc-ghost" id="dcAgain">Gửi thêm gói khác</button>
        </div>
      </div>
    </div>`;

  pane.querySelectorAll('[data-dc-axis]').forEach((btn) => {
    btn.addEventListener('click', () => {
      saveDraftFromDom();
      axis = btn.dataset.dcAxis;
      if (axis !== 'B') {
        extractUi = { meta: null, matches: [], selectedKey: '', parsing: false, error: '' };
      }
      paintSend();
    });
  });
  const drop = pane.querySelector('#dcDrop');
  const input = pane.querySelector('#dcFileIn');
  drop?.addEventListener('click', () => input?.click());
  drop?.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
  drop?.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop?.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    void addFiles(e.dataTransfer?.files);
  });
  input?.addEventListener('change', () => {
    void addFiles(input.files);
    input.value = '';
  });
  pane.querySelector('#dcFiles')?.addEventListener('click', onFileListClick);
  pane.querySelector('#dcSubmit')?.addEventListener('click', () => void submitPackage());
  pane.querySelector('#dcCopy')?.addEventListener('click', copyCode);
  pane.querySelector('#dcAgain')?.addEventListener('click', resetForm);

  pane.querySelectorAll('[data-dc-match]').forEach((btn) => {
    btn.addEventListener('click', () => {
      extractUi.selectedKey = btn.dataset.dcMatch || '';
      paintSend();
    });
  });
  // Ép <select> khớp meta đã parse (tránh lệch option / race saveDraftFromDom).
  const kindSel = pane.querySelector('#dcDocKind');
  if (kindSel && extractUi.meta && extractUi.meta.docKind) {
    kindSel.value = extractUi.meta.docKind;
  }
  const localChk = pane.querySelector('#dcLocalAdj');
  if (localChk && extractUi.meta) {
    localChk.checked = !!extractUi.meta.isLocalAdjustment;
  }
  kindSel?.addEventListener('change', (e) => {
    if (!extractUi.meta) return;
    const kind = e.target.value;
    extractUi.meta = { ...extractUi.meta, docKind: kind };
    const pdf = files.find((f) => extOf(f.file.name) === 'pdf');
    if (pdf) {
      const err = pdfSizeErrorForKind(pdf.file.size, kind, pdf.file.name);
      if (err) {
        extractUi.error = err;
        showToast(err, 'warn');
      } else if (extractUi.error && /vượt quá giới hạn/.test(extractUi.error)) {
        extractUi.error = '';
      }
    }
    paintSend();
  });
  localChk?.addEventListener('change', () => {
    if (!extractUi.meta) return;
    extractUi.meta = { ...extractUi.meta, isLocalAdjustment: !!localChk.checked };
    paintSend();
  });
}

function fileRow(entry, index) {
  const ext = extOf(entry.file.name);
  const cat = EXT_CAT[ext] || '';
  const preview = PREVIEW_EXTS.has(ext)
    ? `<button type="button" class="dc-mini" data-dc-preview="${index}">Xem thử nhanh</button>`
    : '';
  return `<li class="dc-file" data-i="${index}">
    <span class="dc-file-tag" data-cat="${cat}">${escapeHtml(CAT_LABEL[cat] || ext)}</span>
    <span class="dc-file-name" title="${escapeHtml(entry.file.name)}">${escapeHtml(entry.file.name)}</span>
    <span class="dc-file-size">${fmtBytes(entry.file.size)}</span>
    ${preview}
    <span class="dc-file-preview" data-dc-prev-out="${index}" hidden></span>
    <button type="button" class="dc-mini dc-danger" data-dc-rm="${index}" title="Gỡ">×</button>
  </li>`;
}

function onFileListClick(e) {
  const rm = e.target.closest('[data-dc-rm]');
  if (rm) {
    saveDraftFromDom();
    files.splice(Number(rm.dataset.dcRm), 1);
    if (!files.some((f) => extOf(f.file.name) === 'pdf')) {
      extractUi = { meta: null, matches: [], selectedKey: '', parsing: false, error: '' };
    }
    paintSend();
    return;
  }
  const prev = e.target.closest('[data-dc-preview]');
  if (prev) void previewFile(Number(prev.dataset.dcPreview));
}

async function addFiles(list) {
  if (!list?.length) return;
  saveDraftFromDom();
  let total = files.reduce((s, f) => s + f.file.size, 0);
  const addedPdf = [];
  for (const file of list) {
    const ext = extOf(file.name);
    if (!ALLOWED.has(ext)) {
      showToast(`Bỏ qua «${file.name}»: đuôi không được nhận`, 'warn');
      continue;
    }
    if (file.size > MAX_FILE) {
      showToast(`«${file.name}» vượt ${Math.round(MAX_FILE / 1048576)} MB`, 'warn');
      continue;
    }
    // Sơ bộ: PDF chưa biết loại → cho phép tới 10 MB (thuyết minh); quyết định sẽ chặn sau khi nhận diện.
    if (ext === 'pdf' && file.size > PDF_EXPLANATION_MAX) {
      showToast(`File PDF «${file.name}» vượt quá giới hạn 10 MB.`, 'warn');
      continue;
    }
    if (total + file.size > MAX_TOTAL) {
      showToast(`Tổng dung lượng vượt ${Math.round(MAX_TOTAL / 1048576)} MB`, 'warn');
      break;
    }
    total += file.size;
    files.push({ file, preview: '' });
    if (ext === 'pdf') addedPdf.push(file);
  }
  paintSend();
  if (axis === 'B' && addedPdf.length) {
    await runPdfExtract(addedPdf[addedPdf.length - 1]);
  }
}

async function runPdfExtract(file) {
  extractUi = { ...extractUi, parsing: true, error: '', meta: null, matches: [] };
  paintSend();
  try {
    let meta;
    try {
      meta = await extractPlanPdfFromFile(file);
    } catch {
      meta = parsePlanPdfMeta({ text: '', fileName: file.name });
    }
    const sizeErr = pdfSizeErrorForKind(file.size, meta.docKind, file.name);
    if (sizeErr) {
      extractUi = { meta, matches: [], selectedKey: '', parsing: false, error: sizeErr };
      // Gỡ PDF vượt hạn vừa thêm
      const idx = files.findIndex((f) => f.file === file);
      if (idx >= 0) files.splice(idx, 1);
      showToast(sizeErr, 'warn');
      paintSend();
      return;
    }
    const matches = matchProjects(meta, catalogForMatch(), 3);
    const titleIn = root?.querySelector('#dcTitleIn');
    if (titleIn && !String(titleIn.value || '').trim() && meta.suggestedTitle) {
      titleIn.value = meta.suggestedTitle;
      formDraft.title = meta.suggestedTitle;
    }
    extractUi = {
      meta,
      matches,
      selectedKey: matches[0]?.key || '__new__',
      parsing: false,
      error: ''
    };
  } catch (err) {
    extractUi = {
      meta: parsePlanPdfMeta({ text: '', fileName: file.name }),
      matches: [],
      selectedKey: '__new__',
      parsing: false,
      error: err.message || 'Không đọc được PDF'
    };
  }
  paintSend();
}

async function previewFile(index) {
  const entry = files[index];
  if (!entry) return;
  const out = root.querySelector(`[data-dc-prev-out="${index}"]`);
  if (!out) return;
  out.hidden = false;
  out.textContent = 'Đang đọc…';
  try {
    const text = await entry.file.text();
    const ext = extOf(entry.file.name);
    let msg = '';
    if (ext === 'geojson' || ext === 'json') {
      const g = JSON.parse(text);
      const feats = g.type === 'FeatureCollection' ? (g.features || []).length
        : g.type === 'Feature' ? 1 : 0;
      const crs = g.crs?.properties?.name || g.crs?.type || 'không ghi (thường WGS84)';
      msg = `${feats} đối tượng · CRS: ${crs}`;
    } else if (ext === 'kml') {
      const n = (text.match(/<(?:Placemark|Polygon|LineString|Point)\b/gi) || []).length;
      msg = `KML: ~${n} thẻ hình học · khuyến nghị WGS84`;
    } else if (ext === 'dxf') {
      const ok = /SECTION/i.test(text) && /ENTITIES/i.test(text);
      const layers = new Set([...text.matchAll(/^\s*2\s*\r?\n\s*([^\r\n]+)/gm)].map((m) => m[1].trim()).filter(Boolean));
      msg = ok
        ? `DXF hợp lệ · ~${Math.min(layers.size, 40)} lớp nhận diện · VN-2000 Huế (107°)`
        : 'DXF thiếu SECTION/ENTITIES — kiểm tra lại file';
    }
    out.textContent = msg || 'Đã đọc file';
  } catch (err) {
    out.textContent = err.message || 'Không xem thử được';
  }
}

function buildMatchedProject() {
  const m = extractUi.meta;
  if (!m) return null;
  if (extractUi.selectedKey === '__new__' || !extractUi.selectedKey) {
    return {
      tenQH: '',
      key: '',
      docKind: m.docKind,
      isNew: true,
      isLocalAdjustment: !!m.isLocalAdjustment,
      confidence: 0
    };
  }
  const hit = (extractUi.matches || []).find((x) => x.key === extractUi.selectedKey);
  if (!hit) {
    return {
      tenQH: '',
      key: '',
      docKind: m.docKind,
      isNew: true,
      isLocalAdjustment: !!m.isLocalAdjustment,
      confidence: 0
    };
  }
  return {
    tenQH: hit.tenQH,
    key: hit.key,
    docKind: m.docKind,
    confidence: hit.confidence,
    isNew: false,
    isLocalAdjustment: !!m.isLocalAdjustment
  };
}

const SUBMIT_TIMEOUT_MS = 45000;

function resetSubmitUi() {
  const btn = root?.querySelector('#dcSubmit');
  const prog = root?.querySelector('#dcProgress');
  if (btn) btn.disabled = false;
  if (prog) prog.hidden = true;
}

/** Thông báo nằm trong modal — toast z-index thấp hơn lớp phủ nên bị che khi hộp mở. */
function setSendMsg(text, kind) {
  const el = root?.querySelector('#dcSendMsg');
  if (!el) return;
  const msg = String(text || '').trim();
  el.hidden = !msg;
  el.textContent = msg;
  el.className = msg ? `dc-send-msg is-${kind || 'info'}` : 'dc-send-msg';
  if (msg) el.scrollIntoView({ block: 'nearest' });
}

function failSend(text, focusSel) {
  setSendMsg(text, 'warn');
  showToast(text, 'warn');
  const field = focusSel ? root?.querySelector(focusSel) : null;
  if (field) {
    field.focus();
    field.scrollIntoView({ block: 'nearest' });
  }
}

async function submitPackage() {
  saveDraftFromDom();
  const title = root.querySelector('#dcTitleIn')?.value?.trim() || '';
  const senderUnit = root.querySelector('#dcUnitIn')?.value?.trim() || '';
  const note = root.querySelector('#dcNoteIn')?.value?.trim() || '';
  if (extractUi.parsing) {
    failSend('Đang đọc PDF. Đợi xong rồi bấm Gửi tích hợp.');
    return;
  }
  if (!title || !senderUnit) {
    failSend('Nhập tên dữ liệu và đơn vị gửi', !title ? '#dcTitleIn' : '#dcUnitIn');
    return;
  }
  if (!files.length && !note) {
    failSend('Cần ít nhất một file hoặc ghi chú');
    return;
  }

  const meta = extractUi.meta;
  if (meta) {
    const pdf = files.find((f) => extOf(f.file.name) === 'pdf');
    if (pdf) {
      const err = pdfSizeErrorForKind(pdf.file.size, meta.docKind, pdf.file.name);
      if (err) {
        failSend(err);
        return;
      }
    }
  }

  const btn = root.querySelector('#dcSubmit');
  const prog = root.querySelector('#dcProgress');
  const done = root.querySelector('#dcDone');
  if (btn) btn.disabled = true;
  if (prog) prog.hidden = false;
  if (done) done.hidden = true;
  setSendMsg('Đang gửi…', 'busy');

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), SUBMIT_TIMEOUT_MS);
  try {
    const payloadFiles = [];
    for (const entry of files) {
      const dataUrl = await fileToBase64(entry.file);
      payloadFiles.push({
        name: entry.file.name,
        contentBase64: dataUrl,
        docKind: meta?.docKind || undefined
      });
    }
    const matchedProject = axis === 'B' ? buildMatchedProject() : null;
    const autoApprove = !!(isAnyAdmin() && root.querySelector('#dcAutoApprove')?.checked);
    const body = {
      axis,
      title,
      senderUnit,
      ward: root.querySelector('#dcWardIn')?.value?.trim() || '',
      planCode: root.querySelector('#dcPlanIn')?.value?.trim() || '',
      contact: root.querySelector('#dcContactIn')?.value?.trim() || '',
      note,
      files: payloadFiles,
      autoApprove,
      extractedMeta: meta || undefined,
      matchedProject: matchedProject || undefined,
      docKind: meta?.docKind || undefined
    };
    const res = await fetch(contributeApi(), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(body),
      signal: ac.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.message || `Lỗi HTTP ${res.status}`);
    lastCode = data.code || '';
    const codeEl = root.querySelector('#dcCode');
    if (codeEl) codeEl.textContent = lastCode;
    if (done) done.hidden = false;
    let msg = data.status === 'approved' ? 'Đã duyệt & lưu ngay' : 'Đã gửi vào hàng chờ duyệt';
    if (data.attach?.ok) msg += ' · đã gắn PDF vào đồ án';
    else if (data.attach && data.attach.ok === false && !data.attach.skipped) {
      showToast(data.attach.message || 'Duyệt xong nhưng chưa gắn PDF', 'warn');
    }
    setSendMsg(lastCode ? `${msg}. Mã: ${lastCode}` : msg, 'ok');
    showToast(msg, 'ok');
  } catch (err) {
    const aborted = err && (err.name === 'AbortError' || ac.signal.aborted);
    const msg = aborted
      ? 'Hết thời gian chờ (45 giây). Máy chủ chưa phản hồi — thử lại hoặc bỏ chọn «Duyệt & lưu ngay» nếu đang gắn PDF vào đồ án.'
      : (err.message || 'Không gửi được');
    setSendMsg(msg, 'error');
    showToast(msg, 'error');
  } finally {
    clearTimeout(timer);
    resetSubmitUi();
  }
}

function copyCode() {
  if (!lastCode) return;
  navigator.clipboard?.writeText(lastCode).then(
    () => showToast('Đã sao chép mã tiếp nhận', 'ok'),
    () => showToast(lastCode, 'info')
  );
}

function resetForm() {
  files = [];
  lastCode = '';
  formDraft = { title: '', unit: '', ward: '', plan: '', contact: '', note: '' };
  extractUi = { meta: null, matches: [], selectedKey: '', parsing: false, error: '' };
  paintSend();
}

function paintGuide() {
  const pane = root.querySelector('[data-dc-pane="guide"]');
  if (!pane) return;
  pane.innerHTML = `
    <p class="dc-guide-flow"><b>Quy trình 3 bước:</b> Gửi file → Sở Xây dựng kiểm tra ranh &amp; thuộc tính → Duyệt xuất bản lên bản đồ QH-Hue.</p>
    <div class="dc-guide-grid">
      <article class="dc-guide-card">
        <h3>1. Hồ sơ pháp lý (.pdf)</h3>
        <p>QĐ phê duyệt, Quy định quản lý, Thuyết minh, ĐCCB. Đặt tên kèm số QĐ / tên đồ án.</p>
        <p class="dc-limit"><b>Giới hạn dung lượng (GCS):</b> Quyết định (phê duyệt QH / ĐCCB) ≤ <b>2 MB</b>; Thuyết minh ≤ <b>10 MB</b>.</p>
      </article>
      <article class="dc-guide-card">
        <h3>2. Bản vẽ CAD (.dxf)</h3>
        <p>Hệ tọa độ <b>VN-2000 múi 3°, kinh tuyến trục 107°00' (Thừa Thiên Huế)</b>. Tách lớp ranh giới / lô đất khép kín.</p>
      </article>
      <article class="dc-guide-card">
        <h3>3. Dữ liệu GIS</h3>
        <p><code>.geojson</code>, <code>.kml</code>, <code>.kmz</code>, <code>.zip</code> Shapefile. Khuyến nghị WGS84 (<code>EPSG:4326</code>) hoặc VN-2000 Huế; thuộc tính UTF-8.</p>
      </article>
      <article class="dc-guide-card">
        <h3>4. Bảng danh mục / điểm</h3>
        <p>Cột cơ bản: Tên, Phường/Xã, Địa chỉ, Kinh độ/Vĩ độ hoặc X/Y VN-2000, Ghi chú.</p>
        <button type="button" class="dc-ghost" id="dcSampleCsv">Tải CSV mẫu</button>
      </article>
    </div>`;
  pane.querySelector('#dcSampleCsv')?.addEventListener('click', downloadSampleCsv);
}

function downloadSampleCsv() {
  const csv = [
    'Ten,Phuong_Xa,DiaChi,KinhDo,ViDo,GhiChu',
    'Cong vien mau,Phuong An Cuu,Duong xyz,107.5900,16.4630,Vi du tich hop QH-Hue'
  ].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'mau-tich-hop-qh-hue.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

async function paintQueue() {
  const pane = root.querySelector('[data-dc-pane="queue"]');
  if (!pane) return;
  if (!isAnyAdmin()) {
    pane.innerHTML = '<p class="dc-empty">Chỉ Admin đã đăng nhập mới xem hàng chờ.</p>';
    return;
  }
  pane.innerHTML = '<p class="dc-empty">Đang tải hàng chờ…</p>';
  try {
    const res = await fetch(contributeApi('', 'status=pending'), {
      headers: authHeaders(),
      cache: 'no-store'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.message || `HTTP ${res.status}`);
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      pane.innerHTML = '<p class="dc-empty">Không có gói đang chờ duyệt.</p>';
      return;
    }
    pane.innerHTML = `<ul class="dc-queue">${items.map(queueRow).join('')}</ul>`;
    pane.querySelectorAll('[data-dc-approve]').forEach((btn) => {
      btn.addEventListener('click', () => void reviewItem(btn.dataset.dcApprove, 'approve', '', true));
    });
    pane.querySelectorAll('[data-dc-approve-only]').forEach((btn) => {
      btn.addEventListener('click', () => void reviewItem(btn.dataset.dcApproveOnly, 'approve', '', false));
    });
    pane.querySelectorAll('[data-dc-reject]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.dcReject;
        const reason = window.prompt('Lý do từ chối:', '') || '';
        if (!reason.trim()) {
          showToast('Cần lý do từ chối', 'warn');
          return;
        }
        void reviewItem(id, 'reject', reason.trim(), false);
      });
    });
    pane.querySelectorAll('[data-dc-dl]').forEach((btn) => {
      btn.addEventListener('click', () => void downloadAdminFile(btn.dataset.dcDl, btn.dataset.dcName));
    });
  } catch (err) {
    pane.innerHTML = `<p class="dc-empty">${escapeHtml(err.message || 'Không tải được hàng chờ')}</p>`;
  }
}

function queueExtractHtml(it) {
  const m = it.extractedMeta;
  if (!m) return '';
  const badge = m.docKind === 'decision'
    ? (m.isLocalAdjustment
      ? '<span class="dc-badge dc-badge-dccb">ĐCCB</span>'
      : '<span class="dc-badge dc-badge-qd">Phê duyệt QH</span>')
    : `<span class="dc-badge">${escapeHtml(docKindLabel(m.docKind, m.isLocalAdjustment))}</span>`;
  const bits = [
    m.decisionNo && `Số QĐ: ${m.decisionNo}`,
    m.decisionDate && `Ngày: ${m.decisionDate}`,
    m.approvingAgency && `CQ: ${m.approvingAgency}`,
    m.areaText && `DT: ${m.areaText}`,
    (m.populationCurrentText || m.populationCurrent) && `DS HT: ${m.populationCurrentText || m.populationCurrent}`,
    (m.populationPlannedText || m.populationPlanned || m.populationText) && `DS QH: ${m.populationPlannedText || m.populationText || m.populationPlanned}`
  ].filter(Boolean);
  return `<div class="dc-q-extract">${badge} ${escapeHtml(bits.join(' · '))}</div>`;
}

function queueMatchControls(it) {
  const mp = it.matchedProject || {};
  const kind = mp.docKind || it.extractedMeta?.docKind || 'decision';
  const kindOpts = DOC_KIND_OPTS.map((o) => (
    `<option value="${o.id}"${kind === o.id ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
  )).join('');
  const catalog = catalogForMatch().slice(0, 80);
  const opts = [`<option value="">— Đồ án mới / chưa khớp —</option>`]
    .concat(catalog.map((p) => {
      const ten = p.tenQH || p.name || '';
      const sel = mp.tenQH && mp.tenQH === ten ? ' selected' : '';
      return `<option value="${escapeHtml(ten)}"${sel}>${escapeHtml(ten)}</option>`;
    }))
    .join('');
  return `<div class="dc-q-edit">
    <label class="dc-field">Đồ án khớp
      <select data-dc-q-ten="${escapeHtml(it.id)}">${opts}</select>
    </label>
    <label class="dc-field">Loại hồ sơ
      <select data-dc-q-kind="${escapeHtml(it.id)}">${kindOpts}</select>
    </label>
  </div>`;
}

function queueRow(it) {
  const filesHtml = (it.files || []).map((f) => (
    `<button type="button" class="dc-q-file" data-dc-dl="${escapeHtml(it.id)}" data-dc-name="${escapeHtml(f.name)}">${escapeHtml(f.name)}</button>`
  )).join(' · ');
  const when = it.createdAt ? new Date(it.createdAt).toLocaleString('vi-VN') : '—';
  const hasPdf = (it.files || []).some((f) => f.fileCategory === 'pdf_doc' || /\.pdf$/i.test(f.name || ''));
  const canAttach = hasPdf && it.axis === 'B';
  return `<li class="dc-q-item" data-id="${escapeHtml(it.id)}">
    <div class="dc-q-top">
      <span class="dc-q-axis">${escapeHtml(it.axis || '')}</span>
      <strong>${escapeHtml(it.title || '')}</strong>
      <span class="dc-q-code">${escapeHtml(it.code || '')}</span>
    </div>
    <div class="dc-q-meta">${escapeHtml(it.senderUnit || '')} · ${escapeHtml(when)}</div>
    ${queueExtractHtml(it)}
    ${queueMatchControls(it)}
    <div class="dc-q-files">${filesHtml || 'Không có file'}</div>
    <div class="dc-q-actions">
      ${canAttach
        ? `<button type="button" class="dc-primary dc-sm" data-dc-approve="${escapeHtml(it.id)}">Duyệt &amp; Gắn vào đồ án</button>
           <button type="button" class="dc-ghost dc-sm" data-dc-approve-only="${escapeHtml(it.id)}">Chỉ duyệt</button>`
        : `<button type="button" class="dc-primary dc-sm" data-dc-approve="${escapeHtml(it.id)}">Duyệt</button>`}
      <button type="button" class="dc-ghost dc-sm" data-dc-reject="${escapeHtml(it.id)}">Từ chối</button>
    </div>
  </li>`;
}

async function downloadAdminFile(id, name) {
  try {
    const res = await fetch(contributeApi(`${encodeURIComponent(id)}/file/${encodeURIComponent(name)}`), {
      headers: authHeaders(),
      cache: 'no-store'
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.message || `HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name || 'file.bin';
    a.click();
    URL.revokeObjectURL(a.href);
  } catch (err) {
    showToast(err.message || 'Không tải được file', 'error');
  }
}

function readQueueEdits(id) {
  const tenSel = root?.querySelector(`[data-dc-q-ten="${CSS.escape(id)}"]`);
  const kindSel = root?.querySelector(`[data-dc-q-kind="${CSS.escape(id)}"]`);
  const tenQH = tenSel?.value?.trim() || '';
  const docKind = kindSel?.value || 'decision';
  return {
    matchedProject: tenQH
      ? { tenQH, key: tenQH, docKind, isNew: false, confidence: 0 }
      : { tenQH: '', key: '', docKind, isNew: true, confidence: 0 },
    docKind,
    extractedMeta: { docKind }
  };
}

async function reviewItem(id, action, reason = '', attach = true) {
  try {
    const edits = action === 'approve' ? readQueueEdits(id) : {};
    const res = await fetch(contributeApi(`${encodeURIComponent(id)}/review`), {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        action,
        reason,
        attach: action === 'approve' ? !!attach : false,
        matchedProject: edits.matchedProject,
        docKind: edits.docKind,
        extractedMeta: edits.extractedMeta
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) throw new Error(data.message || `HTTP ${res.status}`);
    let msg = action === 'approve' ? 'Đã duyệt' : 'Đã từ chối';
    if (action === 'approve' && attach && data.attach?.ok) msg = 'Đã duyệt & gắn PDF vào đồ án';
    else if (action === 'approve' && attach && data.attach && !data.attach.ok && !data.attach.skipped) {
      showToast(data.attach.message || 'Duyệt xong nhưng chưa gắn PDF', 'warn');
      paintQueue();
      return;
    }
    showToast(msg, 'ok');
    paintQueue();
  } catch (err) {
    showToast(err.message || 'Không cập nhật được', 'error');
  }
}

function syncAdminTab() {
  const tab = root?.querySelector('.dc-tab-admin');
  if (!tab) return;
  tab.hidden = !isAnyAdmin();
}

export function openDataContribute(tab = 'send') {
  ensureRoot();
  syncAdminTab();
  root.hidden = false;
  document.getElementById('btnDataContribute')?.setAttribute('aria-expanded', 'true');
  setTab(tab);
}

export function closeDataContribute() {
  if (!root) return;
  root.hidden = true;
  document.getElementById('btnDataContribute')?.setAttribute('aria-expanded', 'false');
}

export function initDataContribute() {
  if (window.__qhDataContributeWired) return;
  window.__qhDataContributeWired = true;
  document.getElementById('btnDataContribute')?.addEventListener('click', () => {
    if (isOpen()) closeDataContribute();
    else openDataContribute('send');
  });
  document.addEventListener('auth:change', () => {
    if (isOpen()) {
      syncAdminTab();
      if (activeTab === 'queue' && !isAnyAdmin()) setTab('send');
      else if (activeTab === 'queue') paintQueue();
    }
  });
}
