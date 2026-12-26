// Quản trị: facade hàng chờ — ChoDuyet (B/C-net/E/F) + điểm FALSE (C-điểm/D) trên máy.
import { map, approvePointStatus } from './mapEngine.js';
import { mlReady } from './maplibre/hostGl.js';
import { showReviewPreviewGl, clearReviewPreviewGl } from './maplibre/adminHostGl.js';
import { planMap, getViewMode, isSplitOn } from './planMap.js';
import { state } from './state.js';
import { geeApi } from './api.js';
import { escapeHtml } from './utils.js';
import { DRAW_SUPPORTS } from './entrySteps.js';
import { HTKT_POINT_CODES } from './pointEntrySchema.js';
import { isAnyAdmin, isFullAdmin, canAdminAxis } from './authRole.js';

const $ = (id) => document.getElementById(id);
/** Cùng entryFlows / cadImportUi: preview lên bản đồ đang hiện. */
const viewMap = () => (planMap && getViewMode() === 'QH' && !isSplitOn() ? planMap : map);
const LOT_PREVIEW_Z = 635;
const KIND_LABEL = {
  'chi-tieu': 'Chỉ tiêu đô thị',
  'kien-truc': 'Công trình kiến trúc',
  'su-dung-dat': 'Sử dụng đất quy hoạch',
  'hien-trang': 'Sử dụng đất hiện trạng',
  'ranh-gioi': 'Ranh giới',
  'ban-ve': 'Bản vẽ hạ tầng',
  'van-ban': 'Văn bản PDF',
  'quy-che': 'Quy chế kiến trúc',
  'du-an': 'Dự án đầu tư',
  'so-tay-dccb': 'ĐCCB sổ tay (text)'
};
const PDF_KIND = new Set(['van-ban', 'quy-che']);
const HTKT_SET = new Set(HTKT_POINT_CODES);

let preview = null;
let previewRenderer = null;
let previewHost = null;
let pdfUrl = '';

function lotRenderer() {
  const m = viewMap();
  if (!m) return null;
  if (!m.getPane('lotPreview')) {
    const pane = m.createPane('lotPreview');
    pane.style.zIndex = String(LOT_PREVIEW_Z);
  } else {
    m.getPane('lotPreview').style.zIndex = String(LOT_PREVIEW_Z);
  }
  if (previewHost !== m) {
    previewRenderer = null;
    previewHost = m;
  }
  if (!previewRenderer) previewRenderer = L.canvas({ pane: 'lotPreview' });
  return previewRenderer;
}
let openId = '';

function clearKeep() {
  openId = '';
  const box = $('choKeep');
  if (box) box.innerHTML = '';
}

function clearPreview() {
  [previewHost, map, planMap].filter(Boolean).forEach((m) => {
    if (preview) try { m.removeLayer(preview); } catch (e) { /* khác host */ }
  });
  preview = null;
  if (!map && mlReady()) clearReviewPreviewGl();
}

async function post(action, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.authToken) headers.Authorization = `Bearer ${state.authToken}`;
  const res = await fetch(geeApi(`action=${action}`), {
    method: 'POST',
    headers,
    body: JSON.stringify(body || {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.message || `Lỗi ${res.status}`);
  return data;
}

function showFeatures(features, review) {
  clearPreview();
  const rows = [];
  (review || []).forEach(item => {
    if (!item || !item.geometry) return;
    rows.push({ geometry: item.geometry, props: { _mau: 'do', _status: item.status, nhan: item.name || '' } });
  });
  (features || []).forEach(row => rows.push(row));
  if (!map && mlReady()) {
    if (!rows.length) { clearReviewPreviewGl(); return; }
    showReviewPreviewGl({
      type: 'FeatureCollection',
      features: rows.map(row => ({
        type: 'Feature',
        geometry: row.geometry,
        properties: row.props || {}
      }))
    });
    return;
  }
  const host = viewMap();
  if (!host || typeof L === 'undefined' || !rows.length) return;
  const fc = {
    type: 'FeatureCollection',
    features: rows.map(row => ({
      type: 'Feature',
      geometry: row.geometry,
      properties: row.props || {}
    }))
  };
  const renderer = lotRenderer();
  preview = L.geoJSON(fc, {
    pane: 'lotPreview',
    renderer,
    style: (f) => {
      if (f.properties && f.properties._mau === 'do') {
        const cut = f.properties._status === 'cat';
        return {
          color: '#dc2626',
          weight: cut ? 3 : 2,
          dashArray: cut ? '5 4' : null,
          fillColor: '#f87171',
          fillOpacity: cut ? 0.12 : 0.45
        };
      }
      return { color: '#b45309', weight: 2, fillColor: '#fdba74', fillOpacity: 0.35 };
    },
    pointToLayer: (_f, latlng) => L.circleMarker(latlng, {
      pane: 'lotPreview', renderer,
      radius: 6, color: '#9a3412', weight: 2, fillColor: '#fb923c', fillOpacity: 0.95
    })
  });
  preview.addTo(host);
  previewHost = host;
  try {
    const bounds = preview.getBounds();
    if (bounds.isValid()) host.fitBounds(bounds.pad(0.15));
  } catch (e) { /* ranh rỗng */ }
}

function isPendingStatus(status) {
  return status === false || status === 'FALSE' || status === 0 || status === '0';
}

function pendingPoints() {
  const seen = new Set();
  const rows = [];
  [...(state.rawDataList || []), ...(state.planDataList || [])].forEach(p => {
    if (!p || !p.id || seen.has(p.id) || !isPendingStatus(p.status)) return;
    seen.add(p.id);
    rows.push(p);
  });
  return rows.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
}

function rowHtml(row) {
  const id = escapeHtml(row.id || '');
  const kind = KIND_LABEL[row.kind] || row.kind || '';
  const view = PDF_KIND.has(row.kind)
    ? 'Xem PDF'
    : (row.kind === 'so-tay-dccb' ? 'Xem tóm tắt' : 'Xem trên bản đồ');
  return `<article class="cad-item">
    <b>${escapeHtml(kind)}</b>
    <span>${escapeHtml(row.unit || '')}${row.tenQH ? ` · ${escapeHtml(row.tenQH)}` : ''}</span>
    <span>${escapeHtml(row.summary || '')}</span>
    <span>${escapeHtml(row.email || '')}</span>
    <button type="button" class="btn-submit btn-secondary" data-act="preview" data-id="${id}" data-kind="${escapeHtml(row.kind || '')}">${view}</button>
    <button type="button" class="btn-submit" data-act="approve" data-id="${id}">Duyệt</button>
    <input data-reason="${id}" maxlength="300" placeholder="Lý do từ chối">
    <button type="button" class="btn-submit btn-secondary" data-act="reject" data-id="${id}">Từ chối</button>
  </article>`;
}

function pointRowHtml(p) {
  const id = escapeHtml(p.id || '');
  const domain = HTKT_SET.has(p.type) ? 'HTKT' : 'HTXH';
  return `<article class="cad-item">
    <b>Điểm ${domain}</b>
    <span>${escapeHtml(p.type || '')} · ${escapeHtml(p.ward || '')}</span>
    <span>${escapeHtml(p.name || '')}</span>
    <span>TrangThai = FALSE</span>
    <button type="button" class="btn-submit btn-secondary" data-act="focus-point" data-id="${id}">Xem trên bản đồ</button>
    <button type="button" class="btn-submit" data-act="approve-point" data-id="${id}">Duyệt điểm</button>
  </article>`;
}

function paintKeep(id, review, clip) {
  openId = id;
  const box = $('choKeep');
  if (!box) return;
  if (!review.length) {
    box.innerHTML = '';
    return;
  }
  const bo = review.filter(item => item.status === 'bo').length;
  const cat = review.length - bo;
  const edge = clip && clip.edgeM ? clip.edgeM : 5;
  box.innerHTML = `<p class="entry-note lot-flag">Đỏ: ${review.length} lô (bỏ ${bo}, cắt ${cat}). Dung sai ${edge} m. Tick lô muốn giữ nguyên hình gốc. Lựa chọn ghi vào dòng ChoDuyet khi bấm Duyệt.</p>
    <div class="lot-keep">${review.map(item => `<label><input type="checkbox" data-keep="${escapeHtml(item.id)}"> ${escapeHtml(item.name || item.id)} — ${item.status === 'bo' ? 'bỏ, ngoài ranh' : 'cắt theo ranh'}</label>`).join('')}</div>`;
}

function formatNote(hosoN, pointN) {
  const formats = Object.entries(DRAW_SUPPORTS)
    .map(([ext, modes]) => `${ext}: ${modes.join('+')}`)
    .join('; ');
  return `${hosoN} hồ sơ ChoDuyet · ${pointN} điểm chờ (FALSE). CAD/adjust vẫn ở panel riêng. Định dạng bản vẽ — ${formats}.`;
}

async function loadList() {
  const status = $('choStatus');
  const list = $('choList');
  if (!list) return;
  clearPreview();
  clearKeep();
  if (!isAnyAdmin()) {
    list.innerHTML = '<p class="entry-note">Cần đăng nhập quản trị để xem hàng chờ.</p>';
    if (status) status.textContent = '';
    return;
  }
  if (status) status.textContent = 'Đang tải hàng chờ.';
  try {
    const data = await post('listChoDuyet', {});
    let rows = data.rows || [];
    if (!isFullAdmin()) {
      rows = rows.filter(r => r && r.kind === 'du-an' && canAdminAxis('dautu'));
    }
    const points = isFullAdmin() ? pendingPoints() : [];
    const parts = [];
    if (rows.length) {
      parts.push(`<p class="entry-note"><b>${isFullAdmin() ? 'Hồ sơ cán bộ / đề xuất F' : 'Đề xuất ranh / dự án đầu tư (F)'}</b></p>`);
      parts.push(rows.map(rowHtml).join(''));
    }
    if (points.length) {
      parts.push('<p class="entry-note"><b>Điểm hạ tầng chờ duyệt (C / D)</b></p>');
      parts.push(points.map(pointRowHtml).join(''));
    }
    list.innerHTML = parts.length ? parts.join('') : '<p class="entry-note">Không có hồ sơ hoặc điểm chờ duyệt.</p>';
    if (status) status.textContent = formatNote(rows.length, points.length);
  } catch (err) {
    if (status) status.textContent = err.message;
  }
}

async function onListClick(event) {
  const button = event.target.closest('[data-act]');
  if (!button) return;
  const id = button.dataset.id || '';
  const status = $('choStatus');
  try {
    if (button.dataset.act === 'focus-point') {
      const p = pendingPoints().find(row => row.id === id);
      if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || (!map && !mlReady())) {
        if (status) status.textContent = 'Không tìm thấy tọa độ điểm.';
        return;
      }
      showFeatures([{ name: p.name, geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, props: {} }], []);
      if (status) status.textContent = `Đang xem điểm ${p.name || id}. Duyệt trên hàng này hoặc popup bản đồ.`;
      return;
    }
    if (button.dataset.act === 'approve-point') {
      if (!isFullAdmin()) {
        if (status) status.textContent = 'Chỉ quản trị cấp 1 được duyệt điểm hạ tầng.';
        return;
      }
      if (status) status.textContent = 'Đang duyệt điểm.';
      await approvePointStatus(id);
      await loadList();
      return;
    }
    if (button.dataset.act === 'preview') {
      const data = await post('previewChoDuyet', { id });
      if ((button.dataset.kind || data.kind) === 'so-tay-dccb') {
        clearPreview();
        clearKeep();
        const f = data.fields || {};
        const bits = [
          f.ma && `Mã cha: ${f.ma}`,
          f.ten && `Tên: ${f.ten}`,
          f.quyetDinh && `QĐ: ${f.quyetDinh}`,
          f.ngay && `Ngày: ${f.ngay}`,
          f.coQuan && `Cấp: ${f.coQuan}`
        ].filter(Boolean);
        if (status) status.textContent = bits.length
          ? `ĐCCB text chờ duyệt — ${bits.join(' · ')}. Bấm Duyệt để ghi vào sổ tay.`
          : (data.summary || 'ĐCCB text chờ duyệt.');
        return;
      }
      if (data.pdf || PDF_KIND.has(button.dataset.kind || '')) {
        clearPreview();
        clearKeep();
        const headers = { 'Content-Type': 'application/json' };
        if (state.authToken) headers.Authorization = `Bearer ${state.authToken}`;
        const res = await fetch(geeApi('action=getChoDuyetPdf'), {
          method: 'POST',
          headers,
          body: JSON.stringify({ id })
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.message || `Không mở được PDF (${res.status})`);
        }
        if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        pdfUrl = URL.createObjectURL(await res.blob());
        if (status) {
          status.textContent = `PDF chờ duyệt: ${data.pdf?.name || data.summary || 'file'}. Chưa công bố. `;
          const link = document.createElement('a');
          link.href = pdfUrl;
          link.target = '_blank';
          link.rel = 'noopener';
          link.textContent = 'Mở file';
          status.appendChild(link);
        }
        return;
      }
      const features = data.features || [];
      const review = data.lotReview || [];
      if (features.length || review.length) showFeatures(features, review);
      else clearPreview();
      paintKeep(id, review, data.clip);
      const red = review.length;
      if (status) status.textContent = (features.length || red)
        ? `Đang xem ${features.length} đối tượng${red ? `, ${red} lô đỏ` : ''}. Chưa công bố.`
        : (data.summary || 'Hồ sơ này không có hình để vẽ.');
      return;
    }
    if (button.dataset.act === 'approve') {
      if (status) status.textContent = 'Đang duyệt.';
      const keepIds = openId === id
        ? [...document.querySelectorAll('#choKeep input[data-keep]:checked')].map(el => el.dataset.keep)
        : [];
      const data = await post('approveChoDuyet', { id, keepIds });
      clearPreview();
      clearKeep();
      await loadList();
      if (status) status.textContent = data.note || (data.published ? 'Đã công bố.' : 'Đã xử lý.');
      return;
    }
    if (button.dataset.act === 'reject') {
      const reason = document.querySelector(`[data-reason="${CSS.escape(id)}"]`)?.value.trim() || '';
      if (!reason) {
        if (status) status.textContent = 'Nhập lý do từ chối.';
        return;
      }
      await post('rejectChoDuyet', { id, reason });
      clearPreview();
      clearKeep();
      if (status) status.textContent = 'Đã từ chối.';
      await loadList();
    }
  } catch (err) {
    if (status) status.textContent = err.message;
  }
}

export function paintPendingReview(features, review, clip) {
  showFeatures(features, review);
  paintKeep('xem', review, clip);
}

export function initReviewQueue() {
  $('btnChoLoad')?.addEventListener('click', loadList);
  $('choList')?.addEventListener('click', onListClick);
  document.addEventListener('qh-admin-changed', () => {
    if (!isAnyAdmin()) {
      clearPreview();
      clearKeep();
    }
  });
}
