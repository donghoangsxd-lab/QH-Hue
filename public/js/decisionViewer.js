// Khung xem / gắn quyết định phê duyệt dùng chung cho đồ án (projectLayer.js) và lớp bản đồ (layerDecisions.js).
// Admin: PDF tối đa 10 MB hoặc link đã kiểm tra ghi thẳng (putProjectDecision / putProjectDoc) qua máy chủ.
// Người dùng: tối đa 3 PDF gửi chờ duyệt (Quyết định bắt buộc; Quy định quản lý / Thuyết minh tùy chọn): ≤ 2 MB/file, riêng Thuyết minh ≤ 5 MB;
// admin xem từng file rồi Đồng ý gắn cả bộ (hoặc Từ chối).
// target: { key, title, noun, decision, proposal, slug, body: { tenQH } | { layer }, isBusy(), setBusy(on),
//           onSaved(decision | null, data), onProposed(proposal), onResolved(decision | null, data) }
import { state } from './state.js';
import { geeApi } from './api.js';
import { signOutAdmin } from './uiComponents.js';
import { ico, showToast, announceFloat, FLOAT_OPEN_EVENT } from './utils.js';
import { PDF_ADMIN_MAX_BYTES, PDF_USER_MAX_BYTES, fileToPdfBase64, pdfSizeError, pdfRoleSizeError } from './pdfLimits.js';

// Xem PDF bằng iframe + blob (trình xem sẵn của trình duyệt). Không dùng PDF.js canvas —
// vẽ nhiều trang / hủy / resize chồng nhau từng làm xoay ngược hoặc mất trang.
let pdfPaintSeq = 0;
let viewerPdfBlob = '';
let viewerPdfBase = '';

const PANE_WIDTH_KEY = 'qhhue_decision_pane_w';
const PANE_MIN_PX = 360;
const PANE_MAX_VW = 0.9;
const PANE_MOBILE_MQ = '(max-width: 640px)';
let paneBeforeExpandPx = 0;

function isMobilePane() {
  return typeof window !== 'undefined' && window.matchMedia(PANE_MOBILE_MQ).matches;
}

function paneMaxPx() {
  return Math.max(PANE_MIN_PX, Math.floor(window.innerWidth * PANE_MAX_VW));
}

function clampPaneWidth(px) {
  return Math.min(paneMaxPx(), Math.max(PANE_MIN_PX, Math.round(px)));
}

function notifyMapLayout() {
  queueMicrotask(() => {
    import('./mapEngine.js').then((mod) => {
      try { mod.map?.invalidateSize?.({ pan: false }); } catch { /* */ }
    }).catch(() => {});
    import('./planMap.js').then((mod) => {
      try { mod.planMap?.invalidateSize?.({ pan: false }); } catch { /* */ }
    }).catch(() => {});
    try { window.__maplibreProto?.map?.resize?.(); } catch { /* */ }
  });
}

function refitPdfFrame(el) {
  const frame = el?.querySelector?.('[data-decision-frame]');
  if (!frame || frame.hidden) return;
  const src = frame.getAttribute('src') || '';
  if (!src) return;
  frame.removeAttribute('src');
  requestAnimationFrame(() => { frame.src = src; });
}

function syncExpandBtn(el) {
  const btn = el.querySelector('[data-decision-expand]');
  if (!btn) return;
  const expanded = el.classList.contains('is-expanded');
  btn.textContent = expanded ? 'Thu lại' : 'Mở rộng';
  btn.title = expanded ? 'Thu nhỏ khung xem' : 'Mở rộng gần full màn hình';
}

function clearCustomPaneWidth(el) {
  el.style.width = '';
  el.classList.remove('has-custom-width');
}

function setCustomPaneWidth(el, px, persist) {
  const w = clampPaneWidth(px);
  el.classList.remove('is-expanded');
  el.classList.add('has-custom-width');
  el.style.width = `${w}px`;
  syncExpandBtn(el);
  if (persist) {
    try { localStorage.setItem(PANE_WIDTH_KEY, String(w)); } catch { /* */ }
  }
}

function resetPaneWidth(el) {
  clearCustomPaneWidth(el);
  el.classList.remove('is-expanded');
  try { localStorage.removeItem(PANE_WIDTH_KEY); } catch { /* */ }
  syncExpandBtn(el);
  refitPdfFrame(el);
  notifyMapLayout();
}

function applyStoredPaneWidth(el) {
  if (isMobilePane()) {
    el.classList.add('is-expanded');
    clearCustomPaneWidth(el);
    syncExpandBtn(el);
    return;
  }
  let stored = 0;
  try { stored = parseInt(localStorage.getItem(PANE_WIDTH_KEY) || '', 10); } catch { /* */ }
  if (Number.isFinite(stored) && stored >= PANE_MIN_PX && stored <= paneMaxPx()) {
    setCustomPaneWidth(el, stored, false);
    return;
  }
  clearCustomPaneWidth(el);
  el.classList.remove('is-expanded');
  syncExpandBtn(el);
}

function revealPaneChrome(el) {
  applyStoredPaneWidth(el);
  const handle = el.querySelector('[data-decision-resize]');
  const expand = el.querySelector('[data-decision-expand]');
  if (handle) handle.hidden = isMobilePane();
  if (expand) expand.hidden = false;
}

function togglePaneExpand(el) {
  if (el.classList.contains('is-expanded')) {
    if (isMobilePane()) {
      el.classList.remove('is-expanded');
    } else if (paneBeforeExpandPx >= PANE_MIN_PX) {
      setCustomPaneWidth(el, paneBeforeExpandPx, true);
    } else {
      let stored = 0;
      try { stored = parseInt(localStorage.getItem(PANE_WIDTH_KEY) || '', 10); } catch { /* */ }
      if (Number.isFinite(stored) && stored >= PANE_MIN_PX) setCustomPaneWidth(el, stored, false);
      else {
        el.classList.remove('is-expanded');
        clearCustomPaneWidth(el);
      }
    }
  } else {
    if (!isMobilePane()) paneBeforeExpandPx = el.getBoundingClientRect().width;
    clearCustomPaneWidth(el);
    el.classList.add('is-expanded');
    syncExpandBtn(el);
  }
  refitPdfFrame(el);
  notifyMapLayout();
}

function bindPaneChrome(el) {
  if (el.dataset.paneBound) return;
  el.dataset.paneBound = '1';
  const handle = el.querySelector('[data-decision-resize]');
  const expand = el.querySelector('[data-decision-expand]');
  expand?.addEventListener('click', () => togglePaneExpand(el));
  if (!handle) return;
  let drag = null;
  const endDrag = (e) => {
    if (!drag) return;
    const w = clampPaneWidth(el.getBoundingClientRect().width);
    drag = null;
    el.classList.remove('is-resizing');
    try { handle.releasePointerCapture(e.pointerId); } catch { /* */ }
    setCustomPaneWidth(el, w, true);
    refitPdfFrame(el);
    notifyMapLayout();
  };
  handle.addEventListener('pointerdown', (e) => {
    if (isMobilePane() || e.button !== 0) return;
    if (el.classList.contains('is-expanded')) {
      el.classList.remove('is-expanded');
      syncExpandBtn(el);
    }
    drag = { x: e.clientX, w: el.getBoundingClientRect().width };
    el.classList.add('is-resizing');
    handle.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    setCustomPaneWidth(el, drag.w + (drag.x - e.clientX), false);
  });
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);
  handle.addEventListener('dblclick', (e) => {
    e.preventDefault();
    resetPaneWidth(el);
  });
  window.addEventListener('resize', () => {
    const pane = document.getElementById('decisionView');
    if (!pane || pane.hidden) return;
    if (isMobilePane()) {
      clearCustomPaneWidth(pane);
      if (!pane.classList.contains('is-expanded')) pane.classList.add('is-expanded');
      if (handle) handle.hidden = true;
    } else if (handle) handle.hidden = false;
    syncExpandBtn(pane);
    notifyMapLayout();
  });
}

function splitPdfViewerSrc(src) {
  const s = String(src || '').trim();
  const hashIdx = s.indexOf('#');
  const base = hashIdx >= 0 ? s.slice(0, hashIdx) : s;
  const hash = hashIdx >= 0 ? s.slice(hashIdx) : '';
  const pageMatch = hash.match(/#page=(\d+)/i);
  const pageHash = pageMatch ? `#page=${pageMatch[1]}` : '';
  return { base, pageHash };
}

export const DECISION_MAX_BYTES = PDF_ADMIN_MAX_BYTES;
export const PROPOSE_MAX_BYTES = PDF_USER_MAX_BYTES;
const ASSIGN_HINT = 'PDF tối đa 10 MB: chọn file để xem trước. Link chỉ nhận trang/PDF mở được ngay trong khung (từ chối link phải mở tab mới). Chỉ gán sau khi chấp nhận.';
const PROPOSE_HINT = 'Kéo thả PDF vào khung này, hoặc bấm «Chọn PDF». Có thể gửi Quyết định (bắt buộc), Quy định quản lý và Thuyết minh; Quyết định và Quy định quản lý tối đa 2 MB, Thuyết minh tối đa 5 MB. Xem trước rồi bấm «Gửi chờ duyệt».';
const PROPOSE_SLOTS = [
  { id: 'phe-duyet', label: 'Quyết định phê duyệt', required: true },
  { id: 'quy-dinh', label: 'Quy định quản lý', required: false },
  { id: 'thuyet-minh', label: 'Thuyết minh', required: false }
];
const PROPOSE_DOC_ROLES = new Set(['quy-dinh', 'thuyet-minh']);

const isAdmin = () => state.currentUserRole === 'ADMIN' && !!state.authToken;

function isAttachedDoc(t) {
  return !!(t && t.body && t.body.docRole);
}

function kindLabel(t) {
  if (t && t.readOnly) return t.noun || 'Văn bản';
  if (isAttachedDoc(t)) return t.noun || 'Văn bản';
  return 'Quyết định';
}

function viewTitle(t) {
  const name = (t && t.title) || '';
  if (t && t.readOnly) return name || kindLabel(t);
  if (t && t.body && t.body.layer) return name;
  return [kindLabel(t), name].filter(Boolean).join(' · ');
}

function commitLabel(t) {
  return isAttachedDoc(t) ? `Gán ${kindLabel(t)}` : `Gán vào ${t && t.noun || 'đồ án'}`;
}

function paintHeading(el, t) {
  const title = viewTitle(t);
  const head = el.querySelector('[data-decision-title]');
  if (head) head.textContent = title;
  // Chỉ iframe khung xem (không đụng iframe con khác nếu có)
  const frame = el.querySelector('[data-decision-frame]');
  if (frame) frame.title = title;
  const pdfHost = el.querySelector('[data-decision-pdf]');
  if (pdfHost) pdfHost.setAttribute('aria-label', title);
  const close = el.querySelector('[data-decision-close]');
  if (close) close.setAttribute('aria-label', `Đóng ${kindLabel(t).toLowerCase()}`);
}

function setDecisionFile(el, text) {
  const label = String(text || '');
  const file = el.querySelector('[data-decision-file]');
  if (file) file.textContent = label;
  const head = el.querySelector('[data-decision-title]');
  if (head) {
    const base = head.textContent || '';
    head.title = label ? `${base} · ${label}` : base;
  }
}

let current = null;
let pickTarget = null;
let fileInput = null;
let pendingReview = null;
let pendingPdf = null;
/** role → { key, file, blobUrl } cho form gửi chờ duyệt 3 ô. */
let pendingPropose = {};
let pickMode = 'assign';
let pickProposeRole = 'phe-duyet';
let proposalBlob = '';
let proposalPreviewRole = '';

export function decisionUrl(t) {
  const d = t && t.decision;
  if (!d) return '';
  if (d.url && (d.kind === 'link' || d.kind === 'pdf')) return d.url;
  const slug = d.slug || t.slug;
  if (!slug) return '';
  const doc = t.body && t.body.docId ? `&doc=${encodeURIComponent(t.body.docId)}` : '';
  return geeApi(`action=getProjectDecision&slug=${encodeURIComponent(slug)}${doc}&v=${d.at || 0}`);
}

function writeAction(t) {
  return t && t.body && t.body.docRole ? 'putProjectDoc' : 'putProjectDecision';
}

/** Body ghi API: luôn có layer (lớp tĩnh) hoặc tenQH (đồ án QHC/QHPK/QHCT nhập). */
function writeBody(t, extra = {}) {
  const body = { ...(t && t.body ? t.body : {}), ...extra };
  let layer = String(body.layer || '').trim();
  let tenQH = String(body.tenQH || '').trim();
  if (!layer && !tenQH) {
    const slug = String((t && t.slug) || body.slug || '');
    if (slug.startsWith('lop-')) layer = slug.slice(4);
    else if (t && t.title) tenQH = String(t.title).trim().slice(0, 120);
  }
  if (layer) {
    body.layer = layer;
    delete body.tenQH;
  } else if (tenQH) {
    body.tenQH = tenQH;
    delete body.layer;
  }
  return body;
}

export function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v ? `${v} B` : '';
  if (v < 1024 * 1024) return `${Math.round(v / 1024)} KB`;
  return `${(v / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

const busyOf = (t) => !!(t && t.isBusy && t.isBusy());
const setBusy = (t, on) => { if (t && t.setBusy) t.setBusy(on); };

async function postJson(action, body, auth = true) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth && state.authToken) headers.Authorization = `Bearer ${state.authToken}`;
  // layer/tenQH/docRole trên query: nếu thân JSON lỗi parse (PDF base64 lớn) API vẫn biết đích gắn.
  let q = `action=${encodeURIComponent(action)}`;
  if (body && body.layer) q += `&layer=${encodeURIComponent(String(body.layer).slice(0, 40))}`;
  else if (body && body.tenQH) q += `&tenQH=${encodeURIComponent(String(body.tenQH).slice(0, 120))}`;
  if (body && body.docRole) q += `&docRole=${encodeURIComponent(String(body.docRole).slice(0, 20))}`;
  if (body && body.docId) q += `&docId=${encodeURIComponent(String(body.docId).slice(0, 16))}`;
  const res = await fetch(geeApi(q), {
    method: 'POST',
    headers,
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (auth && (res.status === 401 || res.status === 403)) signOutAdmin();
  if (!res.ok || !data.success) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
  return data;
}

function proposeSlotsHtml() {
  return PROPOSE_SLOTS.map(slot => `<div class="propose-slot" data-propose-slot="${slot.id}">
      <span class="propose-slot-label">${slot.label}${slot.required ? ' *' : ''}</span>
      <button type="button" class="propose-file-btn" data-propose-pick="${slot.id}">Chọn PDF ≤ ${slot.id === 'thuyet-minh' ? 5 : 2} MB</button>
      <button type="button" data-propose-preview data-propose-role="${slot.id}" disabled>Xem</button>
      <span class="propose-slot-file" data-propose-file="${slot.id}">Chưa chọn</span>
    </div>`).join('');
}

function ensureViewer() {
  let el = document.getElementById('decisionView');
  // Khung cũ (thiếu data-decision-frame / 3 ô propose) phải tạo lại.
  if (el && (!el.querySelector('[data-decision-frame]') || !el.querySelector('[data-propose-pick]')
    || !el.querySelector('[data-decision-resize]'))) {
    el.remove();
    el = null;
  }
  if (el) return el;
  el = document.createElement('div');
  el.id = 'decisionView';
  el.className = 'decision-view';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'decisionViewTitle');
  el.innerHTML = `<button type="button" class="decision-resize-handle" data-decision-resize aria-label="Kéo để đổi bề rộng khung xem" title="Kéo đổi bề rộng · double-click về mặc định"></button>
    <div class="decision-bar">
      <b id="decisionViewTitle" data-decision-title></b>
      <span data-decision-file></span>
      <button type="button" data-decision-expand hidden>Mở rộng</button>
      <a data-decision-open href="#" target="_blank" rel="noopener" title="Mở tab mới">Tab</a>
      <span data-decision-admin hidden>
        <button type="button" data-decision-replace>Thay</button>
        <button type="button" data-decision-remove>Gỡ</button>
      </span>
      <button type="button" data-decision-close aria-label="Đóng quyết định">${ico('close')}</button>
    </div>
    <form class="decision-assign" data-decision-assign hidden>
      <input type="url" data-decision-url placeholder="https://… link xem quyết định" aria-label="Link quyết định phê duyệt" autocomplete="off">
      <button type="submit" data-decision-check>Kiểm tra link</button>
      <button type="button" data-decision-filepick>Chọn PDF tối đa 10 MB</button>
      <p data-decision-review>${ASSIGN_HINT}</p>
      <button type="button" data-decision-commit disabled>Gán quyết định</button>
    </form>
    <form class="decision-assign decision-propose" data-decision-propose hidden>
      <p data-propose-review>${PROPOSE_HINT}</p>
      <div class="propose-slots" data-propose-slots>${proposeSlotsHtml()}</div>
      <button type="button" data-propose-commit disabled>Gửi chờ duyệt</button>
    </form>
    <div class="decision-assign decision-propose" data-decision-pending hidden>
      <div class="propose-slots" data-proposal-slots></div>
      <span data-proposal-note></span>
      <button type="button" data-proposal-approve>Đồng ý</button>
      <button type="button" data-proposal-reject>Từ chối</button>
    </div>
    <div class="decision-note" data-decision-note hidden></div>
    <div class="decision-pdf" data-decision-pdf hidden>
      <p class="decision-pdf-wait" data-decision-pdf-wait hidden>Đang tải PDF…</p>
    </div>
    <iframe data-decision-frame title="Quyết định phê duyệt" hidden></iframe>`;
  document.body.appendChild(el);
  el.querySelector('[data-decision-close]').addEventListener('click', closeDecision);
  el.querySelector('[data-decision-assign]').addEventListener('submit', (e) => {
    e.preventDefault();
    if (current) checkLink(current);
  });
  el.querySelector('[data-decision-url]').addEventListener('input', () => {
    pendingReview = null;
    el.querySelector('[data-decision-commit]').disabled = true;
  });
  el.querySelector('[data-decision-filepick]').addEventListener('click', () => { if (current) pickFile(current); });
  el.querySelector('[data-decision-commit]').addEventListener('click', () => { if (current) commit(current); });
  el.querySelector('[data-propose-slots]').addEventListener('click', (e) => {
    const pick = e.target.closest('[data-propose-pick]');
    if (pick && current) {
      pickPropose(current, pick.getAttribute('data-propose-pick') || 'phe-duyet');
      return;
    }
    const prev = e.target.closest('[data-propose-preview]');
    if (prev && current) showProposePreview(current, prev.dataset.proposeRole || 'phe-duyet');
  });
  el.querySelector('[data-propose-commit]').addEventListener('click', () => { if (current) submitPropose(current); });
  bindProposeDrop(el);
  el.querySelector('[data-proposal-slots]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-proposal-view]');
    if (btn && current) loadProposalPreview(current, btn.dataset.proposalView || '');
  });
  el.querySelector('[data-proposal-approve]').addEventListener('click', () => { if (current) approveProposal(current); });
  el.querySelector('[data-proposal-reject]').addEventListener('click', () => { if (current) rejectProposal(current); });
  el.querySelector('[data-decision-replace]').addEventListener('click', () => { if (current) openAssign(current); });
  el.querySelector('[data-decision-remove]').addEventListener('click', () => { if (current) remove(current); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.hidden) { e.preventDefault(); closeDecision(); }
  });
  document.addEventListener('auth:change', () => {
    if (current && current.readOnly) el.querySelector('[data-decision-admin]').hidden = true;
    else el.querySelector('[data-decision-admin]').hidden = !isAdmin();
  });
  document.addEventListener(FLOAT_OPEN_EVENT, (e) => {
    if (e.detail !== 'decision' && !el.hidden) closeDecision();
  });
  bindPaneChrome(el);
  return el;
}

function proposePdfFromDrop(dt) {
  const list = dt && dt.files ? [...dt.files] : [];
  return list.find(f => f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) || null;
}

function bindProposeDrop(el) {
  const proposeOn = () => !el.querySelector('[data-decision-propose]')?.hidden;
  const over = (e) => {
    if (!proposeOn() || !current) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    el.classList.add('is-drop');
  };
  el.addEventListener('dragenter', over);
  el.addEventListener('dragover', over);
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove('is-drop');
  });
  el.addEventListener('drop', (e) => {
    el.classList.remove('is-drop');
    if (!proposeOn() || !current) return;
    e.preventDefault();
    const file = proposePdfFromDrop(e.dataTransfer);
    if (!file) {
      const dropSlot = e.target.closest?.('[data-propose-slot]');
      showToast(`Chỉ nhận file PDF (tối đa ${dropSlot && dropSlot.dataset.proposeSlot === 'thuyet-minh' ? 5 : 2} MB).`, 'error');
      return;
    }
    const slot = e.target.closest?.('[data-propose-slot]');
    previewPropose(current, file, (slot && slot.dataset.proposeSlot) || 'phe-duyet');
  });
}

function showMode(el, mode) {
  el.querySelector('[data-decision-assign]').hidden = mode !== 'assign';
  el.querySelector('[data-decision-propose]').hidden = mode !== 'propose';
  el.querySelector('[data-decision-pending]').hidden = mode !== 'pending';
}

function isPdfSrc(src) {
  const url = String(src || '').trim();
  if (!url) return false;
  if (/^blob:|^data:application\/pdf/i.test(url)) return true;
  if (/\.pdf(\?|#|$)/i.test(url)) return true;
  return /[?&]action=(getProjectDecision|getChoDuyetPdf|getPendingPdf|getDecisionProposal)\b/i.test(url)
    || /^\/gcs\/.+\.pdf(\?|#|$)/i.test(url);
}

function revokeViewerPdfBlob() {
  if (!viewerPdfBlob) return;
  URL.revokeObjectURL(viewerPdfBlob);
  viewerPdfBlob = '';
  viewerPdfBase = '';
}

function clearViewerMedia(el) {
  pdfPaintSeq += 1;
  revokeViewerPdfBlob();
  const host = el && el.querySelector('[data-decision-pdf]');
  const wait = el && el.querySelector('[data-decision-pdf-wait]');
  const frame = el && el.querySelector('[data-decision-frame]');
  if (host) {
    host.hidden = true;
    delete host.dataset.src;
  }
  if (wait) {
    wait.hidden = true;
    wait.textContent = 'Đang tải PDF…';
  }
  if (frame) {
    frame.hidden = true;
    frame.removeAttribute('src');
  }
}

/** PDF và HTML đều qua một iframe cố định (cùng kiểu adjustLayer) — không tạo/hủy iframe con. */
async function paintPdf(el, src) {
  const seq = ++pdfPaintSeq;
  revokeViewerPdfBlob();
  const host = el.querySelector('[data-decision-pdf]');
  const wait = el.querySelector('[data-decision-pdf-wait]');
  const frame = el.querySelector('[data-decision-frame]');
  const box = el.querySelector('[data-decision-note]');
  if (box) { box.hidden = true; box.textContent = ''; }
  if (frame) {
    frame.hidden = true;
    frame.removeAttribute('src');
  }
  if (host) {
    host.hidden = false;
    host.dataset.src = src;
  }
  if (wait) {
    wait.hidden = false;
    wait.textContent = 'Đang tải PDF…';
  }
  try {
    let url = String(src || '').trim();
    if (!url) throw new Error('Thiếu đường dẫn PDF.');
    const { base, pageHash } = splitPdfViewerSrc(url);
    if (!/^blob:/i.test(url)) {
      const res = await fetch(base, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`Không tải được PDF (${res.status})`);
      const buf = await res.arrayBuffer();
      if (seq !== pdfPaintSeq) return;
      viewerPdfBlob = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
      viewerPdfBase = base;
      url = viewerPdfBlob;
    }
    if (seq !== pdfPaintSeq) return;
    if (wait) wait.hidden = true;
    if (host) host.hidden = true;
    if (!frame) throw new Error('Thiếu khung xem PDF.');
    frame.hidden = false;
    frame.src = url + pageHash;
  } catch (err) {
    if (seq !== pdfPaintSeq) return;
    if (wait) {
      wait.hidden = false;
      wait.textContent = err.message || 'Không xem được PDF trong khung.';
    }
    if (host) host.hidden = false;
    if (frame) {
      frame.hidden = true;
      frame.removeAttribute('src');
    }
  }
}

function showFrame(el, src, note) {
  const frame = el.querySelector('[data-decision-frame]');
  const host = el.querySelector('[data-decision-pdf]');
  const wait = el.querySelector('[data-decision-pdf-wait]');
  const box = el.querySelector('[data-decision-note]');
  clearViewerMedia(el);
  if (note) {
    if (box) {
      box.hidden = false;
      box.textContent = note;
    }
    return;
  }
  if (box) { box.hidden = true; box.textContent = ''; }
  if (!src) return;
  if (isPdfSrc(src)) {
    paintPdf(el, src);
    return;
  }
  if (host) host.hidden = true;
  if (wait) wait.hidden = true;
  if (frame) {
    frame.hidden = false;
    frame.src = src;
  }
}

export function openDecision(t) {
  const url = t && decisionUrl(t);
  if (!url) {
    const what = isAttachedDoc(t) ? kindLabel(t).toLowerCase() : 'quyết định phê duyệt';
    alert(`${t && t.noun === 'lớp' ? 'Lớp' : 'Đồ án'} chưa có ${what}.`);
    return;
  }
  const el = ensureViewer();
  current = t;
  pendingReview = null;
  el.hidden = false;
  revealPaneChrome(el);
  showMode(el, 'view');
  paintHeading(el, t);
  const d = t.decision;
  const fallback = isAttachedDoc(t) ? kindLabel(t) : 'Quyết định phê duyệt';
  setDecisionFile(el, [d.name || fallback, d.kind === 'link' ? 'link' : 'PDF', fmtBytes(d.bytes)].filter(Boolean).join(' · '));
  el.querySelector('[data-decision-admin]').hidden = !!(t && t.readOnly) || !isAdmin();
  const open = el.querySelector('[data-decision-open]');
  open.hidden = false;
  open.href = url;
  const embed = d.kind !== 'link' || d.embed === true;
  showFrame(el, embed ? url : '', embed ? '' : `Trang này không xem được trong khung. Bấm «Mở tab mới» để đọc ${kindLabel(t).toLowerCase()}.`);
  announceFloat('decision');
}

/** PDF/link nội bộ chỉ xem (quyết định kiến trúc, quy chế…): không nút Thay/Gỡ. */
export function openInlinePdf(url, title = '', name = '') {
  const src = String(url || '').trim();
  if (!src) return;
  const label = String(title || 'Văn bản').trim();
  const docName = String(name || label).trim();
  const { base, pageHash } = splitPdfViewerSrc(src);
  const el = ensureViewer();
  const frame = el.querySelector('[data-decision-frame]');
  if (viewerPdfBlob && viewerPdfBase === base && pageHash && frame) {
    current = {
      title: label,
      noun: 'văn bản',
      readOnly: true,
      decision: { kind: 'pdf', url: src, name: docName, embed: true }
    };
    pendingReview = null;
    el.hidden = false;
    revealPaneChrome(el);
    showMode(el, 'view');
    paintHeading(el, current);
    setDecisionFile(el, [docName, 'PDF'].filter(Boolean).join(' · '));
    const admin = el.querySelector('[data-decision-admin]');
    if (admin) admin.hidden = true;
    const open = el.querySelector('[data-decision-open]');
    if (open) { open.hidden = false; open.href = src; }
    const host = el.querySelector('[data-decision-pdf]');
    const wait = el.querySelector('[data-decision-pdf-wait]');
    const box = el.querySelector('[data-decision-note]');
    if (box) { box.hidden = true; box.textContent = ''; }
    if (host) host.hidden = true;
    if (wait) wait.hidden = true;
    frame.hidden = false;
    frame.src = viewerPdfBlob + pageHash;
    announceFloat('decision');
    return;
  }
  openDecision({
    title: label,
    noun: 'văn bản',
    readOnly: true,
    decision: {
      kind: /\.pdf(\?|#|$)/i.test(src) || /^blob:|^data:application\/pdf/i.test(src) ? 'pdf' : 'link',
      url: src,
      name: String(name || label).trim(),
      embed: true
    }
  });
}

function revokePdfPreview() {
  if (pendingPdf && pendingPdf.blobUrl) URL.revokeObjectURL(pendingPdf.blobUrl);
  pendingPdf = null;
}

function revokeProposePreviews() {
  Object.keys(pendingPropose).forEach(role => {
    const hit = pendingPropose[role];
    if (hit && hit.blobUrl) URL.revokeObjectURL(hit.blobUrl);
  });
  pendingPropose = {};
}

function paintProposeSlots(el, t) {
  const form = el.querySelector('[data-decision-propose]');
  if (!form) return;
  PROPOSE_SLOTS.forEach(slot => {
    const hit = pendingPropose[slot.id];
    const same = hit && t && hit.key === t.key;
    const fileEl = form.querySelector(`[data-propose-file="${slot.id}"]`);
    const prev = form.querySelector(`[data-propose-preview][data-propose-role="${slot.id}"]`);
    if (fileEl) fileEl.textContent = same ? `${hit.file.name} · ${fmtBytes(hit.file.size)}` : 'Chưa chọn';
    if (prev) prev.disabled = !same;
  });
  const btn = form.querySelector('[data-propose-commit]');
  const ready = !!(pendingPropose['phe-duyet'] && t && pendingPropose['phe-duyet'].key === t.key);
  if (btn) {
    btn.disabled = !ready;
    btn.title = ready ? 'Gửi hồ sơ chờ admin duyệt' : 'Chọn PDF Quyết định phê duyệt trước';
  }
}

function showProposePreview(t, role) {
  const hit = pendingPropose[role];
  if (!hit || !t || hit.key !== t.key || !hit.blobUrl) return;
  const el = ensureViewer();
  const open = el.querySelector('[data-decision-open]');
  open.hidden = false;
  open.href = hit.blobUrl;
  const label = (PROPOSE_SLOTS.find(s => s.id === role) || {}).label || role;
  showFrame(el, hit.blobUrl, '');
  setDecisionFile(el, `${label} · ${hit.file.name}`);
}

export function openAssign(t) {
  if (!t) return;
  if (!isAdmin()) {
    showToast('Cần đăng nhập quản trị để gắn PDF.', 'error');
    return;
  }
  const el = ensureViewer();
  current = t;
  pendingReview = null;
  revokePdfPreview();
  el.hidden = false;
  revealPaneChrome(el);
  showMode(el, 'assign');
  paintHeading(el, t);
  setDecisionFile(el, t.decision ? `Thay ${kindLabel(t).toLowerCase()}` : 'Chưa gán');
  el.querySelector('[data-decision-admin]').hidden = false;
  const assign = el.querySelector('[data-decision-assign]');
  assign.hidden = false;
  assign.querySelector('[data-decision-url]').value = t.decision && t.decision.kind === 'link' ? t.decision.url : '';
  assign.querySelector('[data-decision-review]').textContent = ASSIGN_HINT;
  const btn = assign.querySelector('[data-decision-commit]');
  btn.disabled = true;
  btn.textContent = commitLabel(t);
  el.querySelector('[data-decision-open]').hidden = !t.decision;
  el.querySelector('[data-decision-open]').href = t.decision ? decisionUrl(t) : '#';
  if (t.decision) {
    const url = decisionUrl(t);
    const embed = t.decision.kind !== 'link' || t.decision.embed === true;
    showFrame(el, embed && url ? url : '', embed ? '' : `Đang gắn thay thế. Bấm «Chọn PDF» hoặc dán link phía trên.`);
  } else {
    showFrame(el, '', `Chọn PDF hoặc dán link ở thanh phía trên để gắn «${kindLabel(t)}», rồi bấm «${commitLabel(t)}».`);
    // Tự mở hộp chọn file — tránh chỉ thấy khung trống bên phải.
    requestAnimationFrame(() => {
      if (current === t && !pendingPdf) pickFile(t);
    });
  }
  announceFloat('decision');
}

/** Có quyết định thì mở xem, chưa có thì Admin mở khung gắn. */
export function openOrAssign(t) {
  if (t && t.decision) openDecision(t);
  else openAssign(t);
}

function proposalWaitingNote(proposal) {
  if (!proposal) return '';
  const parts = [`Quyết định: ${proposal.name}`];
  const docs = proposal.docs || {};
  if (docs['quy-dinh']) parts.push(`Quy định quản lý: ${docs['quy-dinh'].name}`);
  if (docs['thuyet-minh']) parts.push(`Thuyết minh: ${docs['thuyet-minh'].name}`);
  return parts.join(' · ');
}

function paintProposalSlots(el, proposal) {
  const host = el.querySelector('[data-proposal-slots]');
  if (!host) return;
  const items = [
    { id: '', label: 'Quyết định phê duyệt', name: proposal.name, bytes: proposal.bytes }
  ];
  const docs = proposal.docs || {};
  if (docs['quy-dinh']) items.push({ id: 'quy-dinh', label: 'Quy định quản lý', name: docs['quy-dinh'].name, bytes: docs['quy-dinh'].bytes });
  if (docs['thuyet-minh']) items.push({ id: 'thuyet-minh', label: 'Thuyết minh', name: docs['thuyet-minh'].name, bytes: docs['thuyet-minh'].bytes });
  host.innerHTML = items.map(it => `<div class="propose-slot">
      <span class="propose-slot-label">${it.label}</span>
      <button type="button" data-proposal-view="${it.id}">Xem</button>
      <span class="propose-slot-file">${[it.name, fmtBytes(it.bytes)].filter(Boolean).join(' · ')}</span>
    </div>`).join('');
}

/** Người dùng gửi tối đa 3 PDF (Quyết định bắt buộc). Đang có file chờ thì chỉ báo, không gửi thêm. */
export function openPropose(t) {
  if (!t || isAdmin()) return;
  const el = ensureViewer();
  current = t;
  pendingReview = null;
  revokePdfPreview();
  revokeProposePreviews();
  el.hidden = false;
  revealPaneChrome(el);
  paintHeading(el, t);
  el.querySelector('[data-decision-admin]').hidden = true;
  el.querySelector('[data-decision-open]').hidden = true;
  el.querySelector('[data-decision-open]').href = '#';
  if (t.proposal) {
    showMode(el, 'view');
    setDecisionFile(el, `Chờ duyệt · ${t.proposal.name}`);
    showFrame(el, '', `Hồ sơ đang chờ admin duyệt (${proposalWaitingNote(t.proposal)}) nên chưa gắn vào đồ án. Gửi file khác sau khi admin đồng ý hoặc từ chối.`);
    announceFloat('decision');
    return;
  }
  showMode(el, 'propose');
  setDecisionFile(el, 'Gửi chờ duyệt');
  const form = el.querySelector('[data-decision-propose]');
  form.querySelector('[data-propose-review]').textContent = PROPOSE_HINT;
  paintProposeSlots(el, t);
  showFrame(el, '', 'Kéo thả PDF vào khung, hoặc bấm «Chọn PDF». Quyết định bắt buộc; Quy định quản lý và Thuyết minh tùy chọn. Quyết định và Quy định quản lý tối đa 2 MB, Thuyết minh tối đa 5 MB.');
  announceFloat('decision');
}

async function loadProposalPreview(t, docRole) {
  if (!isAdmin() || !t || !t.proposal) return;
  const el = ensureViewer();
  const role = String(docRole || '');
  const label = role === 'quy-dinh' ? 'Quy định quản lý'
    : role === 'thuyet-minh' ? 'Thuyết minh'
      : 'Quyết định phê duyệt';
  revokeProposalPreview();
  proposalPreviewRole = role;
  showFrame(el, '', `Đang tải ${label.toLowerCase()}…`);
  setBusy(t, true);
  try {
    const body = { ...t.body };
    if (role) body.docRole = role;
    const res = await fetch(geeApi('action=getDecisionProposal'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify(body)
    });
    if (res.status === 401 || res.status === 403) signOutAdmin();
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    }
    proposalBlob = URL.createObjectURL(await res.blob());
    if (current !== t) { revokeProposalPreview(); return; }
    const open = el.querySelector('[data-decision-open]');
    open.hidden = false;
    open.href = proposalBlob;
    setDecisionFile(el, `Chờ duyệt · ${label}`);
    showFrame(el, proposalBlob, '');
  } catch (err) {
    if (current === t) showFrame(el, '', err.message || 'Không tải được file chờ duyệt.');
  } finally {
    setBusy(t, false);
  }
}

/** Admin xem từng file đang chờ; Đồng ý ghi cả bộ vào đồ án. */
export async function openProposalReview(t) {
  if (!isAdmin() || !t || !t.proposal) return;
  const el = ensureViewer();
  current = t;
  pendingReview = null;
  revokePdfPreview();
  revokeProposePreviews();
  revokeProposalPreview();
  el.hidden = false;
  revealPaneChrome(el);
  showMode(el, 'pending');
  paintHeading(el, t);
  setDecisionFile(el, `Chờ duyệt · ${t.proposal.name}`);
  el.querySelector('[data-decision-admin]').hidden = true;
  paintProposalSlots(el, t.proposal);
  el.querySelector('[data-proposal-note]').textContent = proposalWaitingNote(t.proposal);
  el.querySelector('[data-decision-open]').hidden = true;
  el.querySelector('[data-decision-open]').href = '#';
  announceFloat('decision');
  await loadProposalPreview(t, '');
}

function revokeProposalPreview() {
  if (proposalBlob) URL.revokeObjectURL(proposalBlob);
  proposalBlob = '';
}

export function closeDecision() {
  const el = document.getElementById('decisionView');
  if (!el || el.hidden) return;
  el.hidden = true;
  clearViewerMedia(el);
  const frame = el.querySelector('iframe');
  if (frame) {
    frame.hidden = true;
    frame.removeAttribute('src');
  }
  current = null;
  revokePdfPreview();
  revokeProposePreviews();
  revokeProposalPreview();
  pendingReview = null;
  proposalPreviewRole = '';
}

function ensureFileInput() {
  if (fileInput) return fileInput;
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/pdf,.pdf';
  input.className = 'decision-file-input';
  input.setAttribute('aria-hidden', 'true');
  input.tabIndex = -1;
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    const t = pickTarget;
    const mode = pickMode;
    const role = pickProposeRole;
    input.value = '';
    pickTarget = null;
    pickMode = 'assign';
    pickProposeRole = 'phe-duyet';
    if (!file || !t) return;
    if (mode === 'propose') previewPropose(t, file, role);
    else previewFile(t, file);
  });
  document.body.appendChild(input);
  fileInput = input;
  return input;
}

function pickFile(t) {
  if (!isAdmin() || busyOf(t)) return;
  pickMode = 'assign';
  pickTarget = t;
  ensureFileInput().click();
}

function pickPropose(t, role) {
  if (isAdmin() || busyOf(t) || (t && t.proposal)) return;
  const id = String(role || 'phe-duyet');
  if (!PROPOSE_SLOTS.some(s => s.id === id)) return;
  pickMode = 'propose';
  pickProposeRole = id;
  pickTarget = t;
  ensureFileInput().click();
}

async function checkLink(t) {
  if (!isAdmin() || busyOf(t)) return;
  const el = ensureViewer();
  const input = el.querySelector('[data-decision-url]');
  const review = el.querySelector('[data-decision-review]');
  const btn = el.querySelector('[data-decision-commit]');
  const url = String(input.value || '').trim();
  pendingReview = null;
  revokePdfPreview();
  btn.disabled = true;
  if (!url) { review.textContent = 'Chưa có link.'; return; }
  review.textContent = 'Đang mở link…';
  setBusy(t, true);
  try {
    const data = await postJson('reviewProjectDecision', { url });
    if (data.embed !== true) {
      pendingReview = null;
      btn.disabled = true;
      review.textContent = data.note || 'Link không mở được trong khung (phải mở tab mới). Từ chối — hãy tải PDF lên hoặc dùng link xem trực tiếp được.';
      showFrame(el, '', review.textContent);
      return;
    }
    pendingReview = { key: t.key, url: data.url };
    review.textContent = [data.note, data.name, fmtBytes(data.bytes)].filter(Boolean).join(' · ') + `. Bấm «${commitLabel(t)}» nếu đây đúng ${kindLabel(t).toLowerCase()}.`;
    btn.disabled = false;
    const open = el.querySelector('[data-decision-open]');
    open.hidden = false;
    open.href = data.url;
    showFrame(el, data.url, '');
  } catch (err) {
    pendingReview = null;
    btn.disabled = true;
    review.textContent = err.message;
    showFrame(el, '', '');
  } finally {
    setBusy(t, false);
  }
}

function commit(t) {
  if (pendingPdf && pendingPdf.key === t.key) return uploadPdf(t, pendingPdf.file);
  return commitLink(t);
}

function readPdfRoleError(file, role) {
  if (!file) return 'File PDF rỗng.';
  const sizeErr = pdfRoleSizeError(file.size, role, false);
  if (sizeErr) return sizeErr;
  if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return 'Chỉ nhận file PDF.';
  return '';
}

function readPdfError(file, maxBytes = DECISION_MAX_BYTES) {
  if (!file) return 'File PDF rỗng.';
  const sizeErr = pdfSizeError(file.size, maxBytes > PDF_USER_MAX_BYTES);
  if (sizeErr) return sizeErr;
  if (file.type && file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return 'Chỉ nhận file PDF.';
  return '';
}

async function readPdfBytes(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 5 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== '%PDF') {
    throw new Error('Nội dung không phải file PDF.');
  }
  return bytes;
}

async function previewFile(t, file) {
  if (!isAdmin() || busyOf(t)) return;
  const el = ensureViewer();
  const review = el.querySelector('[data-decision-review]');
  const btn = el.querySelector('[data-decision-commit]');
  pendingReview = null;
  revokePdfPreview();
  btn.disabled = true;
  const bad = readPdfError(file);
  if (bad) { review.textContent = bad; return; }
  let bytes;
  try { bytes = await readPdfBytes(file); }
  catch (e) { review.textContent = e.message || 'Không đọc được file.'; return; }
  const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  pendingPdf = { key: t.key, file, blobUrl };
  review.textContent = `${file.name} · ${fmtBytes(file.size)}. Đã xem trước. Bấm «${commitLabel(t)}» để ghi PDF lên bucket.`;
  btn.disabled = false;
  const open = el.querySelector('[data-decision-open]');
  open.hidden = false;
  open.href = blobUrl;
  showFrame(el, blobUrl, '');
}

async function previewPropose(t, file, role) {
  if (isAdmin()) return;
  if (busyOf(t) || (t && t.proposal)) {
    showToast(t.proposal ? 'Đồ án đang có hồ sơ chờ duyệt.' : 'Đang gửi hồ sơ, đợi xong rồi chọn file khác.', 'info');
    return;
  }
  const id = String(role || 'phe-duyet');
  if (!PROPOSE_SLOTS.some(s => s.id === id)) return;
  const el = ensureViewer();
  const review = el.querySelector('[data-propose-review]');
  const bad = readPdfRoleError(file, id);
  if (bad) {
    review.textContent = bad;
    paintProposeSlots(el, t);
    return;
  }
  let bytes;
  try { bytes = await readPdfBytes(file); }
  catch (e) {
    review.textContent = e.message || 'Không đọc được file.';
    paintProposeSlots(el, t);
    return;
  }
  const prev = pendingPropose[id];
  if (prev && prev.blobUrl) URL.revokeObjectURL(prev.blobUrl);
  const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  pendingPropose[id] = { key: t.key, file, blobUrl };
  const label = (PROPOSE_SLOTS.find(s => s.id === id) || {}).label || id;
  review.textContent = PROPOSE_HINT;
  paintProposeSlots(el, t);
  showProposePreview(t, id);
  setDecisionFile(el, `${label} · ${file.name}`);
}

async function submitPropose(t) {
  const decision = pendingPropose['phe-duyet'];
  if (isAdmin() || busyOf(t) || !decision || decision.key !== t.key || t.proposal) return;
  const bad = readPdfError(decision.file, PROPOSE_MAX_BYTES);
  if (bad) { alert(bad); return; }
  let bytes;
  try { bytes = await readPdfBytes(decision.file); }
  catch (e) { alert(e.message || 'Không đọc được file.'); return; }
  const docs = [];
  for (const role of PROPOSE_DOC_ROLES) {
    const hit = pendingPropose[role];
    if (!hit || hit.key !== t.key) continue;
    const err = readPdfRoleError(hit.file, role);
    if (err) { alert(`${role}: ${err}`); return; }
    let docBytes;
    try { docBytes = await readPdfBytes(hit.file); }
    catch (e) { alert(e.message || 'Không đọc được file.'); return; }
    docs.push({ role, name: hit.file.name, pdf: bytesToBase64(docBytes) });
  }
  setBusy(t, true);
  try {
    const body = { ...t.body, name: decision.file.name, pdf: bytesToBase64(bytes) };
    if (docs.length) body.docs = docs;
    const data = await postJson('submitDecisionProposal', body, false);
    revokeProposePreviews();
    closeDecision();
    if (t.onProposed) t.onProposed(data.proposal);
    showToast(docs.length
      ? 'Đã gửi hồ sơ PDF (quyết định và văn bản kèm), chờ admin duyệt.'
      : 'Đã gửi file quyết định, chờ admin duyệt.', 'success');
  } catch (err) {
    alert(`Không gửi được file: ${err.message}`);
  } finally {
    setBusy(t, false);
  }
}

function decisionFrom(data) {
  return {
    slug: data.slug, kind: 'pdf', url: '', name: data.name, bytes: data.bytes, at: data.at, embed: true
  };
}

async function approveProposal(t) {
  if (!isAdmin() || busyOf(t) || !t.proposal) return;
  const replace = t.decision ? `\nQuyết định đang gắn («${t.decision.name}») sẽ được thay bằng file này.` : '';
  const extra = proposalWaitingNote(t.proposal);
  if (!confirm(`Đồng ý gắn hồ sơ chờ duyệt vào ${t.noun || 'đồ án'} «${t.title}»?\n${extra}${replace}`)) return;
  setBusy(t, true);
  try {
    const data = await postJson('approveDecisionProposal', t.body);
    closeDecision();
    const next = t.onResolved ? t.onResolved(decisionFrom(data), data) : null;
    if (next) openDecision(next);
    showToast(Array.isArray(data.docs) && data.docs.length
      ? 'Đã duyệt quyết định và văn bản kèm.'
      : 'Đã duyệt quyết định phê duyệt.', 'success');
  } catch (err) {
    alert(`Không duyệt được: ${err.message}`);
  } finally {
    setBusy(t, false);
  }
}

async function rejectProposal(t) {
  if (!isAdmin() || busyOf(t) || !t.proposal) return;
  if (!confirm(`Từ chối hồ sơ chờ duyệt của ${t.noun || 'đồ án'} «${t.title}»?\n${proposalWaitingNote(t.proposal)}`)) return;
  setBusy(t, true);
  try {
    await postJson('rejectDecisionProposal', t.body);
    closeDecision();
    if (t.onResolved) t.onResolved(null, null);
    showToast('Đã từ chối hồ sơ chờ duyệt.', 'info');
  } catch (err) {
    alert(`Không từ chối được: ${err.message}`);
  } finally {
    setBusy(t, false);
  }
}

function saved(t, decision, data) {
  const next = t.onSaved ? t.onSaved(decision, data) : null;
  if (next) openDecision(next);
}

async function commitLink(t) {
  if (!isAdmin() || busyOf(t) || !pendingReview || pendingReview.key !== t.key) return;
  const el = ensureViewer();
  if (!String(el.querySelector('[data-decision-url]').value || '').trim()) return;
  const body = writeBody(t, { url: pendingReview.url });
  if (!body.layer && !body.tenQH) {
    alert('Thiếu tên đồ án hoặc mã lớp bản đồ để gắn văn bản.');
    return;
  }
  setBusy(t, true);
  try {
    const data = await postJson(writeAction(t), body);
    pendingReview = null;
    const decision = t.body && t.body.docRole
      ? data.doc
      : { slug: data.slug, kind: 'link', url: data.url, name: data.name, bytes: data.bytes, at: data.at, embed: data.embed === true };
    saved(t, decision, data);
  } catch (err) {
    alert(`Không gán được link: ${err.message}`);
  } finally {
    setBusy(t, false);
  }
}

function bytesToBase64(bytes) {
  let binary = '';
  const size = 0x8000;
  for (let i = 0; i < bytes.length; i += size) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + size));
  }
  return btoa(binary);
}

async function uploadPdf(t, file) {
  if (!isAdmin() || busyOf(t)) return;
  const bad = readPdfError(file);
  if (bad) { alert(bad); return; }
  const body = writeBody(t, {
    name: file.name,
    pdf: await fileToPdfBase64(file)
  });
  if (!body.layer && !body.tenQH) {
    alert('Thiếu tên đồ án hoặc mã lớp bản đồ để gắn văn bản.');
    return;
  }
  setBusy(t, true);
  try {
    const data = await postJson(writeAction(t), body);
    revokePdfPreview();
    const decision = t.body && t.body.docRole
      ? data.doc
      : { slug: data.slug, kind: 'pdf', url: '', name: data.name, bytes: data.bytes, at: data.at, embed: true };
    saved(t, decision, data);
  } catch (err) {
    alert(`Không ghi được ${kindLabel(t).toLowerCase()}: ${err.message}`);
  } finally {
    setBusy(t, false);
  }
}

async function remove(t) {
  if (!isAdmin() || busyOf(t) || !t.decision) return;
  const what = t.body && t.body.docId ? (t.decision && t.decision.name) || 'văn bản này' : 'quyết định phê duyệt';
  if (!confirm(`Gỡ «${what}» khỏi đồ án «${t.title}»?`)) return;
  const body = writeBody(t);
  if (!body.layer && !body.tenQH) {
    alert('Thiếu tên đồ án hoặc mã lớp bản đồ để gỡ văn bản.');
    return;
  }
  setBusy(t, true);
  try {
    const action = t.body && t.body.docId ? 'deleteProjectDoc' : 'deleteProjectDecision';
    const data = await postJson(action, body);
    closeDecision();
    if (t.onSaved) t.onSaved(null, data);
  } catch (err) {
    alert(`Không gỡ được ${kindLabel(t).toLowerCase()}: ${err.message}`);
  } finally {
    setBusy(t, false);
  }
}
