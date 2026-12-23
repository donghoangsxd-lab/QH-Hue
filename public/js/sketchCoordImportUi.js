// Khung «Nhập tọa độ» bên trái panel phác thảo: xem trước, tạo polygon/polyline.

import { escapeHtml } from './utils.js';
import {
  buildCoordImport,
  removeTextLine,
  formatAreaHa,
  formatAreaM2,
  formatLengthM
} from './sketchCoordImport.js';

const $ = (id) => document.getElementById(id);

let wired = false;
let onCreate = null;
let lastPack = null;

function readOpts() {
  const crs = $('sketchCoordCrs')?.value === 'wgs84' ? 'wgs84' : 'vn2000';
  const shape = $('sketchCoordShape')?.value === 'polyline' ? 'polyline' : 'polygon';
  const orderRaw = $('sketchCoordOrder')?.value || 'auto';
  const order = orderRaw === 'xy' || orderRaw === 'yx' ? orderRaw : 'auto';
  return { crs, shape, order };
}

function refreshPreview() {
  const ta = $('sketchCoordText');
  const meta = $('sketchCoordMeta');
  const warn = $('sketchCoordWarn');
  const tbody = $('sketchCoordPreviewBody');
  const btn = $('btnSketchCoordCreate');
  if (!ta || !tbody) return;

  const pack = buildCoordImport(ta.value, readOpts());
  lastPack = pack;

  const orderNote = pack.orderAuto
    ? (pack.order === 'xy' ? 'tự nhận: X Bắc → Y Đông' : 'tự nhận: Y Đông → X Bắc')
    : (pack.order === 'xy' ? 'X Bắc, Y Đông' : 'Y Đông, X Bắc');
  const crsNote = pack.crs === 'wgs84' ? 'WGS84' : 'VN-2000 Huế';
  const measure = pack.shape === 'polygon' && pack.points.length >= 3
    ? ` · Diện tích ${formatAreaHa(pack.areaHa)} (${formatAreaM2(pack.areaM2)}) · Chu vi ${formatLengthM(pack.lengthM)}`
    : (pack.points.length >= 2 ? ` · Chiều dài ${formatLengthM(pack.lengthM)}` : '');

  if (meta) {
    meta.textContent = `${pack.points.length} đỉnh hợp lệ · ${crsNote} · ${orderNote}${measure}`
      + (pack.closedDropped ? ' · đã bỏ điểm cuối trùng điểm đầu' : '');
  }

  if (warn) {
    if (pack.warnings.length) {
      warn.hidden = false;
      warn.textContent = pack.warnings.join(' · ');
    } else {
      warn.hidden = true;
      warn.textContent = '';
    }
  }

  tbody.innerHTML = pack.points.map((p) => {
    const x = pack.crs === 'vn2000'
      ? (p.x != null ? p.x.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : '—')
      : p.lat.toFixed(6);
    const y = pack.crs === 'vn2000'
      ? (p.y != null ? p.y.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) : '—')
      : p.lng.toFixed(6);
    return `<tr class="${p.outside ? 'is-out' : ''}" data-line="${p.lineIndex}">
      <td>${escapeHtml(p.label)}</td>
      <td class="num">${escapeHtml(String(x))}</td>
      <td class="num">${escapeHtml(String(y))}</td>
      <td><button type="button" class="sc-del" data-line="${p.lineIndex}" title="Xóa dòng" aria-label="Xóa dòng">×</button></td>
    </tr>`;
  }).join('');
  // Chưa có đỉnh thì nhường hết chỗ cho ô dán
  const preview = $('sketchCoordPreview');
  if (preview) preview.hidden = !pack.points.length;

  const xTh = $('sketchCoordThX');
  const yTh = $('sketchCoordThY');
  if (xTh) xTh.textContent = pack.crs === 'vn2000' ? 'X (Bắc)' : 'Vĩ độ';
  if (yTh) yTh.textContent = pack.crs === 'vn2000' ? 'Y (Đông)' : 'Kinh độ';

  if (btn) btn.disabled = !pack.ready;
}

function setOpen(on) {
  const dlg = $('sketchCoordDialog');
  if (!dlg) return;
  dlg.hidden = !on;
  $('btnSketchCoords')?.setAttribute('aria-expanded', String(on));
  if (on) {
    refreshPreview();
    queueMicrotask(() => $('sketchCoordText')?.focus());
  }
}

async function createShape() {
  refreshPreview();
  const pack = lastPack;
  const btn = $('btnSketchCoordCreate');
  if (!pack?.ready || !onCreate) return;
  if (btn) btn.disabled = true;
  try {
    await onCreate(pack);
    setOpen(false);
  } catch (err) {
    if (btn) btn.disabled = !pack.ready;
    throw err;
  }
}

/**
 * Gắn khung một lần. `handler(pack)` nhận kết quả buildCoordImport (có shapes).
 */
export function wireSketchCoordImport(handler) {
  onCreate = handler;
  if (wired) return;
  const dlg = $('sketchCoordDialog');
  const btnOpen = $('btnSketchCoords');
  if (!dlg || !btnOpen) return;
  wired = true;

  btnOpen.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen(dlg.hidden);
  });

  $('btnSketchCoordClose')?.addEventListener('click', () => setOpen(false));
  // Tắt panel phác thảo thì đóng luôn khung tọa độ; nội dung đã dán vẫn giữ.
  const pal = $('sketchPalette');
  if (pal) {
    new MutationObserver(() => {
      if (pal.hidden && !dlg.hidden) setOpen(false);
    }).observe(pal, { attributes: true, attributeFilter: ['hidden'] });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dlg && !dlg.hidden) {
      e.preventDefault();
      setOpen(false);
    }
  });

  $('btnSketchCoordClear')?.addEventListener('click', () => {
    const ta = $('sketchCoordText');
    if (ta) ta.value = '';
    refreshPreview();
    ta?.focus();
  });

  $('btnSketchCoordCreate')?.addEventListener('click', () => {
    createShape().catch((err) => {
      console.warn('[sketchCoord]', err);
    });
  });

  ['sketchCoordCrs', 'sketchCoordShape', 'sketchCoordOrder'].forEach((id) => {
    $(id)?.addEventListener('change', refreshPreview);
  });
  $('sketchCoordText')?.addEventListener('input', refreshPreview);

  $('sketchCoordPreviewBody')?.addEventListener('click', (e) => {
    const del = e.target.closest?.('.sc-del');
    if (!del) return;
    const line = Number(del.dataset.line);
    const ta = $('sketchCoordText');
    if (!ta || !Number.isFinite(line)) return;
    ta.value = removeTextLine(ta.value, line);
    refreshPreview();
  });
}

export function openSketchCoordDialog() {
  setOpen(true);
}

export function closeSketchCoordDialog() {
  setOpen(false);
}
