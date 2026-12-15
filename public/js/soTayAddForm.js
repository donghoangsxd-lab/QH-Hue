// Form «Thêm» (Admin): thêm đồ án mới hoặc ĐCCB / đính chính vào tab SoTayQH, mã tự sinh.
// Quy tắc sinh mã: public/js/soTayCodes.js. Ghi qua đường sẵn có (POST action=saveSoTayRow → Apps Script upsertSoTayRow).
import { escapeHtml } from './utils.js';
import {
  buildPlanRow, buildChildRow, seriesForCap, nextPlanCode, searchPlans, distinctValues, findRecord, isExpiredText, childHieuLuc
} from './soTayCodes.js';

const TSV_COLS = ['rowId', 'ma', 'ten', 'cap', 'phuong', 'quyetDinh', 'ngay', 'capPheDuyet', 'dienTich', 'danSo', 'dayDu', 'updatedAt', 'updatedBy', 'hieuLuc'];

/** Dòng dán thẳng vào Sheet (cột A–N của SoTayQH) khi máy chủ chưa ghi được. */
export function soTayRowToTsv(row) {
  return TSV_COLS.map((k) => {
    if (k === 'dayDu') return 'FALSE';
    if (k === 'updatedAt' || k === 'updatedBy') return '';
    return String(row[k] == null ? '' : row[k]).replace(/[\t\r\n]+/g, ' ');
  }).join('\t');
}

export function createSoTayAddForm({ getRecords, save, toast }) {
  let root = null;
  let mode = 'plan';
  let picked = '';
  let busy = false;
  let records = [];
  let lastRow = null;

  const $ = (id) => root && root.querySelector('#' + id);

  function ensureRoot() {
    if (root) return;
    root = document.createElement('div');
    root.className = 'sotay-add-overlay';
    root.hidden = true;
    root.innerHTML = `<form class="sotay-add-card" id="sotayAddForm" autocomplete="off" novalidate>
      <header class="catalog-edit-head">
        <b>Thêm vào Sổ tay (Google Sheet)</b>
        <button type="button" class="bp-btn bp-icon" id="sotayAddClose" title="Đóng" aria-label="Đóng">×</button>
      </header>
      <div class="sotay-add-tabs" role="tablist">
        <button type="button" class="sotay-add-tab" data-mode="plan" role="tab">Thêm đồ án</button>
        <button type="button" class="sotay-add-tab" data-mode="child" role="tab">Thêm ĐCCB / đính chính</button>
      </div>
      <div class="catalog-edit-grid" id="sotayAddPlan">
        <label class="catalog-edit-field">Cấp quy hoạch
          <select id="saCap"><option value="QHC">QHC</option><option value="QHPK">QHPK</option><option value="QHCT" selected>QHCT</option></select>
        </label>
        <label class="catalog-edit-field">Dãy mã
          <select id="saPrefix"></select>
        </label>
        <label class="catalog-edit-field catalog-edit-span">Phường / xã <input id="saPhuong" list="saWards" maxlength="180" placeholder="Chọn có sẵn hoặc gõ"></label>
        <label class="catalog-edit-field catalog-edit-span">Tên quy hoạch <input id="saTen" maxlength="240"></label>
        <label class="catalog-edit-field">Số quyết định <input id="saQd" maxlength="80" placeholder="VD: 432/QĐ-UBND"></label>
        <label class="catalog-edit-field">Ngày ban hành <input id="saNgay" type="date"></label>
        <label class="catalog-edit-field">Cấp phê duyệt <input id="saCpd" list="saApprovers" maxlength="80"></label>
        <label class="catalog-edit-field">Hiệu lực
          <select id="saHl"><option>Còn hiệu lực</option><option>Hết hiệu lực</option></select>
        </label>
        <label class="catalog-edit-field">Diện tích (ha) <input id="saDt" maxlength="40" placeholder="1.850,00"></label>
        <label class="catalog-edit-field">Dân số <input id="saDs" maxlength="40" placeholder="25.000"></label>
      </div>
      <div class="catalog-edit-grid" id="sotayAddChild" hidden>
        <label class="catalog-edit-field catalog-edit-span">Đồ án gốc (gõ mã hoặc tên)
          <input id="sbSearch" placeholder="VD: TH.C.131 hoặc tên quy hoạch">
        </label>
        <div class="sotay-add-hits catalog-edit-span" id="sbHits" hidden></div>
        <div class="sotay-add-picked catalog-edit-span" id="sbPicked" hidden></div>
        <label class="catalog-edit-field">Loại
          <select id="sbKind"><option value="dccb">ĐCCB</option><option value="dinh_chinh">Đính chính</option></select>
        </label>
        <label class="catalog-edit-field">Cấp phê duyệt <input id="sbCpd" list="saApprovers" maxlength="80"></label>
        <label class="catalog-edit-field catalog-edit-span">Nội dung điều chỉnh / đính chính <input id="sbTen" maxlength="240"></label>
        <label class="catalog-edit-field">Số quyết định <input id="sbQd" maxlength="80" placeholder="VD: 1227/QĐ-UBND"></label>
        <label class="catalog-edit-field">Ngày ban hành <input id="sbNgay" type="date"></label>
      </div>
      <datalist id="saWards"></datalist><datalist id="saApprovers"></datalist>
      <div class="sotay-add-preview" id="sotayAddPreview" aria-live="polite"></div>
      <div class="sotay-add-msgs" id="sotayAddMsgs" aria-live="polite"></div>
      <label class="sotay-add-force" id="sotayAddForceBox" hidden><input type="checkbox" id="sotayAddForce"> Vẫn ghi dù trùng số quyết định</label>
      <footer class="catalog-edit-foot">
        <span class="catalog-edit-hint">Chỉ thêm dòng mới; không sửa, không xóa dòng cũ.</span>
        <button type="button" class="bp-btn" id="sotayAddCopy" hidden>Sao chép dòng</button>
        <button type="submit" class="bp-btn" id="sotayAddSave">Ghi</button>
      </footer>
    </form>`;
    document.body.appendChild(root);
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    $('sotayAddClose').addEventListener('click', close);
    root.querySelectorAll('.sotay-add-tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
    root.querySelector('#sotayAddForm').addEventListener('submit', (e) => { e.preventDefault(); void submit(); });
    root.querySelector('#sotayAddForm').addEventListener('input', refresh);
    root.querySelector('#sotayAddForm').addEventListener('change', refresh);
    $('saCap').addEventListener('change', () => { $('saPrefix').value = ''; refresh(); });
    $('saPhuong').addEventListener('change', () => { $('saPrefix').value = ''; refresh(); });
    $('sbSearch').addEventListener('input', renderHits);
    $('sbHits').addEventListener('click', (e) => {
      const el = e.target.closest('[data-ma]');
      if (el) pick(el.dataset.ma);
    });
    $('sotayAddCopy').addEventListener('click', copyRow);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && root && !root.hidden) close(); });
  }

  function fillLists() {
    $('saWards').innerHTML = distinctValues(records, 'phuong').map((v) => `<option value="${escapeHtml(v)}">`).join('');
    $('saApprovers').innerHTML = distinctValues(records, 'capPheDuyet').map((v) => `<option value="${escapeHtml(v)}">`).join('');
  }

  function planInput() {
    return {
      cap: $('saCap').value, prefix: $('saPrefix').value, phuong: $('saPhuong').value, ten: $('saTen').value,
      quyetDinh: $('saQd').value, ngay: $('saNgay').value, capPheDuyet: $('saCpd').value,
      dienTich: $('saDt').value, danSo: $('saDs').value, hieuLuc: $('saHl').value
    };
  }

  function childInput() {
    return {
      parent: picked, kind: $('sbKind').value, ten: $('sbTen').value, quyetDinh: $('sbQd').value,
      ngay: $('sbNgay').value, capPheDuyet: $('sbCpd').value
    };
  }

  function refresh() {
    if (!root) return;
    const preview = $('sotayAddPreview');
    const msgs = $('sotayAddMsgs');
    let res;
    if (mode === 'plan') {
      res = buildPlanRow(planInput(), records);
      const sel = $('saPrefix');
      const keep = res.prefix;
      sel.innerHTML = seriesForCap(records, $('saCap').value).map((s) => (
        `<option value="${escapeHtml(s.prefix)}"${s.prefix === keep ? ' selected' : ''}>${escapeHtml(s.prefix)} (${s.count} đồ án, kế tiếp ${escapeHtml(nextPlanCode(records, s.prefix))})</option>`
      )).join('');
      preview.innerHTML = res.code
        ? `Mã sẽ ghi: <b>${escapeHtml(res.code)}</b> · Hiệu lực: ${escapeHtml($('saHl').value)}`
        : 'Chưa xác định được mã.';
    } else {
      res = buildChildRow(childInput(), records);
      preview.innerHTML = res.code
        ? `Mã sẽ ghi: <b>${escapeHtml(res.code)}</b> · Ma = ${escapeHtml(res.parent)} · Hiệu lực: ${escapeHtml(childHieuLuc(records, res.parent) || '(để trống)')}`
        : 'Chọn đồ án gốc để thấy mã.';
    }
    msgs.innerHTML = res.warnings.map((w) => `<div class="sotay-add-warn">${escapeHtml(w)}</div>`).join('');
    $('sotayAddForceBox').hidden = !(res.duplicates && res.duplicates.length);
    if ($('sotayAddForceBox').hidden) $('sotayAddForce').checked = false;
    $('sotayAddCopy').hidden = true;
    lastRow = null;
    return res;
  }

  function setMode(m) {
    mode = m === 'child' ? 'child' : 'plan';
    root.querySelectorAll('.sotay-add-tab').forEach((b) => b.classList.toggle('is-on', b.dataset.mode === mode));
    $('sotayAddPlan').hidden = mode !== 'plan';
    $('sotayAddChild').hidden = mode !== 'child';
    refresh();
  }

  function renderHits() {
    const box = $('sbHits');
    const q = $('sbSearch').value;
    if (!q.trim()) { box.hidden = true; return; }
    const hits = searchPlans(records, q, 8);
    box.innerHTML = hits.length
      ? hits.map((r) => `<button type="button" class="sotay-add-hit" data-ma="${escapeHtml(r.rowId)}"><b>${escapeHtml(r.rowId)}</b> ${escapeHtml(r.ten)}${isExpiredText(r.hieuLuc) ? ' <em>(hết hiệu lực)</em>' : ''}</button>`).join('')
      : '<span class="sotay-add-none">Không thấy đồ án.</span>';
    box.hidden = false;
  }

  function pick(ma) {
    const r = findRecord(records, ma);
    if (!r) return;
    picked = r.rowId;
    $('sbHits').hidden = true;
    $('sbSearch').value = '';
    const el = $('sbPicked');
    el.innerHTML = `<b>${escapeHtml(r.rowId)}</b> — ${escapeHtml(r.ten)}<br><small>${escapeHtml(r.quyetDinh)}${r.hieuLuc ? ' · ' + escapeHtml(r.hieuLuc) : ''}</small>`;
    el.hidden = false;
    refresh();
  }

  function showError(text, row) {
    $('sotayAddMsgs').innerHTML = `<div class="sotay-add-err">${escapeHtml(text)}</div>`;
    lastRow = row || null;
    $('sotayAddCopy').hidden = !row;
  }

  async function copyRow() {
    if (!lastRow) return;
    try {
      await navigator.clipboard.writeText(soTayRowToTsv(lastRow));
      toast('Đã sao chép dòng — dán vào ô A của dòng trống trong tab SoTayQH.', 'info');
    } catch {
      toast('Không sao chép được. Chọn và chép tay.', 'error');
    }
  }

  async function submit() {
    if (busy) return;
    const res = refresh();
    if (res.errors.length) { showError(res.errors.join(' ')); return; }
    if (res.duplicates.length && !$('sotayAddForce').checked) {
      $('sotayAddForceBox').hidden = false;
      showError('Trùng số quyết định. Tick «Vẫn ghi dù trùng số quyết định» rồi bấm Ghi lại.');
      return;
    }
    busy = true;
    $('sotayAddSave').disabled = true;
    $('sotayAddSave').textContent = 'Đang ghi…';
    try {
      await save(res.row);
      toast(`Đã ghi ${res.row.rowId} lên Sổ tay.`, 'success');
      records = getRecords();
      if (mode === 'plan') { $('saTen').value = ''; $('saQd').value = ''; $('saDt').value = ''; $('saDs').value = ''; fillLists(); } else { $('sbTen').value = ''; $('sbQd').value = ''; }
      refresh();
      $('sotayAddMsgs').insertAdjacentHTML('afterbegin', `<div class="sotay-add-ok">Đã ghi ${escapeHtml(res.row.rowId)}.</div>`);
    } catch (err) {
      showError(`Chưa ghi được: ${err && err.message ? err.message : err}`, res.row);
    } finally {
      busy = false;
      $('sotayAddSave').disabled = false;
      $('sotayAddSave').textContent = 'Ghi';
    }
  }

  function open(m) {
    ensureRoot();
    records = getRecords();
    picked = '';
    $('sbPicked').hidden = true;
    $('sbHits').hidden = true;
    fillLists();
    root.hidden = false;
    setMode(m || 'plan');
  }

  function close() {
    if (root) root.hidden = true;
  }

  return { open, close };
}
