// Bảng theo dõi đô thị: chỉ hiện bảng tổng; bấm một dòng mới mở phiếu nhập của đơn vị đó.
import { escapeHtml, committedSearchOf, LAYER_SEARCH_EVENT } from './utils.js';
import { geeApi } from './api.js';
import { state } from './state.js';
import { foldText, packForUnit, parseDiem, parseHienTrang, scoreUnit, summaryRows, summaryTotal } from './theoDoiDoThiCore.js';
import { loadTheoDoiCatalog, loadTheoDoiStore, yearOf } from './theoDoiDoThiData.js';

const NF = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 });
const isAdmin = () => state.currentUserRole === 'ADMIN' && !!state.authToken;

let catalog = null;
let store = { v: 1, saved: 0, years: {} };
let nam = 2026;
let draft = null;
let picked = null;
let loading = false;
let note = '';
let summaryScroll = 0;
let dirty = false;

const rootEl = () => document.getElementById('chamDiemRoot');
const paneOn = () => {
  const pane = document.getElementById('adminPaneChamDiem');
  return !!pane && !pane.hidden;
};

function yearDraft() {
  if (!draft) draft = structuredClone(yearOf(store, nam, catalog && catalog.hueMinMacDinh));
  return draft;
}

function unitInput(id) {
  const year = yearDraft();
  if (!year.units[id]) year.units[id] = { ht: {}, diem: {} };
  if (!year.units[id].ht) year.units[id].ht = {};
  if (!year.units[id].diem) year.units[id].diem = {};
  return year.units[id];
}

function canEdit() {
  return isAdmin() && !yearDraft().khoa;
}

function showValue(spec, value) {
  if (value == null || value === '') return '';
  if (spec.phanTram && typeof value === 'number') return String(Math.round(value * 100000) / 1000);
  return String(value);
}

function gapText(gap) {
  if (gap === '' || gap == null) return '—';
  if (typeof gap === 'number') return NF.format(gap);
  return gap;
}

function ketClass(text) {
  if (/ĐẠT/.test(text)) return 'td-ok';
  if (/THIẾU/.test(text)) return 'td-bad';
  return 'td-mute';
}

function summaryHtml() {
  const q = foldText(committedSearchOf(document.getElementById('layerSearch')));
  const rows = summaryRows(catalog, yearDraft()).filter((r) => !q || foldText(r.ten).includes(q));
  const total = summaryTotal(summaryRows(catalog, yearDraft()));
  const groups = catalog.nhom;
  const body = groups.map((g) => {
    const list = rows.filter((r) => r.nhom === g.id);
    if (!list.length) return '';
    const head = `<tr class="td-group${g.uuTien ? ' td-priority' : ''}"><td colspan="4">${escapeHtml(g.ten)}${g.uuTien ? ' · ưu tiên' : ''}</td></tr>`;
    const lines = list.map((r) => {
      const ketQua = r.hue ? NF.format(r.ketQua) : (r.ketLuan === 'Chưa có điểm' ? '—' : NF.format(r.ketQua));
      return `<tr class="td-row" data-td-unit="${escapeHtml(r.id)}" tabindex="0">
        <td>${escapeHtml(r.ten)}</td>
        <td class="td-num td-formula">${escapeHtml(ketQua)}</td>
        <td class="td-num td-formula${r.thieu ? ' td-bad' : ''}">${NF.format(r.thieu)}</td>
        <td class="td-formula ${ketClass(r.ketLuan)}">${escapeHtml(r.ketLuan)}</td>
      </tr>`;
    }).join('');
    return head + lines;
  }).join('');
  const year = yearDraft();
  const edit = canEdit();
  return `<div class="td-bar">
      <label>Năm <input id="tdNam" type="number" min="2020" max="2045" value="${nam}"></label>
      <span class="td-mute">${year.khoa ? 'Đã khóa năm' : (dirty ? 'Chưa lưu' : 'Đã khớp bản lưu')}</span>
    </div>
    <p class="cd-mini">Bảng tổng chỉ đọc. Bấm một dòng để nhập Hiện trạng và Điểm của đơn vị đó. Phần B, C, D ưu tiên vì điểm duy trì có thể dưới 75.</p>
    <div class="td-scroll" id="tdSummaryScroll">
      <table class="td-table">
        <thead><tr><th>Đơn vị</th><th>Kết quả</th><th>Thiếu</th><th>Kết luận</th></tr></thead>
        <tbody>${body || '<tr><td colspan="4">Không khớp</td></tr>'}
          <tr class="td-total"><td>Tổng 40 lượt</td><td></td><td class="td-num">${NF.format(total.thieu)}</td><td>${escapeHtml(total.text)}</td></tr>
        </tbody>
      </table>
    </div>
    <div class="td-actions">
      ${isAdmin() ? `<button type="button" data-td-save ${edit || year.khoa ? '' : 'disabled'}>Lưu</button>
        <button type="button" data-td-lock>${year.khoa ? 'Mở khóa năm' : 'Khóa năm'}</button>` : '<span class="td-mute">Chỉ xem. Admin đăng nhập mới lưu được.</span>'}
    </div>
    ${note ? `<p class="cd-mini">${escapeHtml(note)}</p>` : ''}`;
}

function detailHtml(unit) {
  const pack = packForUnit(catalog, unit);
  const input = unitInput(unit.id);
  const scored = scoreUnit(pack, input, yearDraft().hueMin);
  const edit = canEdit();
  let last = '';
  const rows = pack.tieuChuan.map((spec, i) => {
    const row = scored.rows[i];
    const group = spec.nhom && spec.nhom !== last ? `<p class="td-group">${escapeHtml(spec.nhom)}</p>` : '';
    last = spec.nhom || last;
    const ht = showValue(spec, row.value === 'Chưa đạt' ? 'Thiếu' : row.value);
    const gapCls = row.thieu ? ' td-bad' : '';
    const htCtl = spec.kieu === 'qual'
      ? `<select data-td-ht="${escapeHtml(spec.id)}" ${edit ? '' : 'disabled'}><option value=""></option><option${ht === 'Đạt' ? ' selected' : ''}>Đạt</option><option${ht === 'Thiếu' ? ' selected' : ''}>Thiếu</option></select>`
      : `<input data-td-ht="${escapeHtml(spec.id)}" value="${escapeHtml(ht)}" ${edit ? '' : 'disabled'} inputmode="decimal">`;
    const diemCtl = pack.loai === 'hue'
      ? `<span class="td-formula ${row.dat ? 'td-ok' : (row.value == null ? 'td-mute' : 'td-bad')}" data-td-dat="${escapeHtml(spec.id)}">${row.value == null ? '—' : (row.dat ? 'Đạt' : 'Thiếu')}</span>`
      : `<input data-td-diem="${escapeHtml(spec.id)}" value="${row.score == null ? '' : escapeHtml(String(row.score))}" ${edit ? '' : 'disabled'} inputmode="decimal">`;
    const diemLabel = pack.loai === 'hue' ? 'Đạt' : 'Điểm';
    return `${group}<article class="td-crit">
      <p class="td-crit-name"><b>${escapeHtml(spec.id)}</b> ${escapeHtml(spec.ten)}</p>
      <p class="td-crit-meta">${escapeHtml(spec.donVi || '')}${spec.donVi ? ' · ' : ''}Ngưỡng ${escapeHtml(spec.nguongChu)}${spec.diemToiDa == null ? '' : ` · Tối đa ${NF.format(spec.diemToiDa)}`}</p>
      <div class="td-crit-in">
        <label class="td-input">Hiện trạng ${htCtl}</label>
        <span class="td-formula${gapCls}" data-td-gap="${escapeHtml(spec.id)}">${pack.loai === 'hue' ? 'Chênh' : 'Thiếu/Đạt'} ${escapeHtml(gapText(row.gap))}</span>
        <label class="${pack.loai === 'hue' ? 'td-formula' : 'td-input'}">${diemLabel} ${diemCtl}</label>
      </div>
    </article>`;
  }).join('');
  const hueMin = pack.loai === 'hue'
    ? `<label>Ngưỡng đạt <select data-td-huemin ${edit ? '' : 'disabled'}><option value="12"${yearDraft().hueMin !== 10 ? ' selected' : ''}>12/15</option><option value="10"${yearDraft().hueMin === 10 ? ' selected' : ''}>10/15</option></select></label>`
    : '';
  const foot = pack.loai === 'hue'
    ? `Đạt ${NF.format(scored.ketQua)} / ngưỡng ${scored.hueMin}. Còn thiếu ${NF.format(scored.thieu)} tiêu chuẩn. ${scored.ketLuan}`
    : `Tổng điểm ${scored.ketLuan === 'Chưa có điểm' ? '—' : NF.format(scored.ketQua)}. Thiếu ${NF.format(scored.thieu)} chỉ tiêu. ${scored.ketLuan}`;
  return `<button type="button" class="cd-back" data-td-back>Bảng tổng</button>
    <p class="cd-title">${escapeHtml(unit.ten)}</p>
    <p class="cd-mini">${pack.bang === 'I' ? 'Phụ lục I' : `Bảng ${pack.bang}, ngưỡng Loại ${pack.nguongLoai}`}. Ô xanh dương được nhập. Ô xanh lá là công thức. ${unit.nhom === 'A' && (unit.pack === 'hue' || unit.pack === '2a2' || unit.pack === '2a3') ? 'Sở Xây dựng nhập phiếu này.' : 'Phiếu phường, xã do Admin lưu.'}</p>
    ${hueMin}
    <div class="td-scroll td-detail">${rows}</div>
    <p class="td-formula ${ketClass(scored.ketLuan)}" data-td-foot>${escapeHtml(foot)}</p>
    <div class="td-actions">${isAdmin() ? '<button type="button" data-td-save>Lưu</button>' : '<span class="td-mute">Chỉ xem.</span>'}</div>
    ${note ? `<p class="cd-mini">${escapeHtml(note)}</p>` : ''}`;
}

function render() {
  const host = rootEl();
  if (!host) return;
  if (loading || !catalog) {
    host.innerHTML = '<p class="cd-mini">Đang đọc bảng theo dõi…</p>';
    return;
  }
  const unit = picked ? catalog.donVi.find((u) => u.id === picked) : null;
  host.innerHTML = unit ? detailHtml(unit) : summaryHtml();
  const sc = document.getElementById('tdSummaryScroll');
  if (sc) sc.scrollTop = summaryScroll;
}

function refreshGaps() {
  const unit = catalog && picked ? catalog.donVi.find((u) => u.id === picked) : null;
  if (!unit) return;
  const pack = packForUnit(catalog, unit);
  const scored = scoreUnit(pack, unitInput(unit.id), yearDraft().hueMin);
  scored.rows.forEach((row) => {
    const cell = document.querySelector(`[data-td-gap="${row.id}"]`);
    if (!cell) return;
    cell.textContent = `${pack.loai === 'hue' ? 'Chênh' : 'Thiếu/Đạt'} ${gapText(row.gap)}`;
    cell.classList.toggle('td-bad', row.thieu);
    const dat = document.querySelector(`[data-td-dat="${row.id}"]`);
    if (dat) {
      dat.textContent = row.value == null ? '—' : (row.dat ? 'Đạt' : 'Thiếu');
      dat.classList.toggle('td-ok', !!row.dat);
      dat.classList.toggle('td-bad', row.value != null && !row.dat);
      dat.classList.toggle('td-mute', row.value == null);
    }
  });
  const foot = document.querySelector('[data-td-foot]');
  if (!foot) return;
  const text = pack.loai === 'hue'
    ? `Đạt ${NF.format(scored.ketQua)} / ngưỡng ${scored.hueMin}. Còn thiếu ${NF.format(scored.thieu)} tiêu chuẩn. ${scored.ketLuan}`
    : `Tổng điểm ${scored.ketLuan === 'Chưa có điểm' ? '—' : NF.format(scored.ketQua)}. Thiếu ${NF.format(scored.thieu)} chỉ tiêu. ${scored.ketLuan}`;
  foot.textContent = text;
  foot.className = `td-formula ${ketClass(scored.ketLuan)}`;
}

async function openBoard() {
  if (!rootEl()) return;
  if (!catalog && !loading) {
    loading = true;
    render();
    try {
      catalog = await loadTheoDoiCatalog();
      nam = catalog.namMacDinh || 2026;
      try {
        const got = await loadTheoDoiStore(false);
        store = { v: 1, saved: Number(got.saved) || 0, years: got.years || {} };
        note = '';
      } catch (err) {
        store = { v: 1, saved: 0, years: {} };
        note = 'Chưa đọc được số đã lưu. Bảng vẫn tính trên máy.';
      }
      draft = structuredClone(yearOf(store, nam, catalog.hueMinMacDinh));
      dirty = false;
    } catch (err) {
      note = err.message || 'Không mở được bảng theo dõi';
    }
    loading = false;
  }
  render();
}

async function saveBoard() {
  if (!isAdmin()) {
    note = 'Cần đăng nhập Admin để lưu.';
    render();
    return;
  }
  note = 'Đang lưu…';
  render();
  try {
    const res = await fetch(geeApi('action=saveTheoDoiDoThi'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${state.authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ nam, base: store.saved || 0, year: yearDraft() })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) throw new Error('Phiên Admin hết hạn — đăng nhập lại');
    if (!res.ok || !data.saved) throw new Error(data.message || `Lỗi máy chủ (${res.status})`);
    store.saved = data.at;
    store.years[String(nam)] = data.year;
    draft = structuredClone(data.year);
    dirty = false;
    note = 'Đã lưu.';
  } catch (err) {
    note = err.message || 'Không lưu được';
  }
  render();
}

export function setTheoDoiOpen(on) {
  if (!on) {
    picked = null;
    return;
  }
  picked = null;
  openBoard();
}

export function isTheoDoiOpen() {
  return paneOn();
}

let wired = false;

export function initTheoDoiDoThi() {
  const host = rootEl();
  if (!host || wired) return;
  wired = true;
  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-td-back]')) {
      const sc = document.getElementById('tdSummaryScroll');
      if (sc) summaryScroll = sc.scrollTop;
      picked = null;
      render();
      const again = document.getElementById('tdSummaryScroll');
      if (again) again.scrollTop = summaryScroll;
      return;
    }
    if (e.target.closest('[data-td-save]')) { saveBoard(); return; }
    if (e.target.closest('[data-td-lock]')) {
      if (!isAdmin()) return;
      yearDraft().khoa = !yearDraft().khoa;
      dirty = true;
      note = yearDraft().khoa ? 'Năm sẽ khóa khi bấm Lưu.' : 'Năm sẽ mở khi bấm Lưu.';
      render();
      return;
    }
    const row = e.target.closest('[data-td-unit]');
    if (row) {
      const sc = document.getElementById('tdSummaryScroll');
      if (sc) summaryScroll = sc.scrollTop;
      picked = row.dataset.tdUnit;
      render();
    }
  });
  host.addEventListener('change', (e) => {
    if (e.target.id === 'tdNam') {
      const next = Number(e.target.value);
      if (Number.isInteger(next) && next >= 2020 && next <= 2045) {
        nam = next;
        draft = structuredClone(yearOf(store, nam, catalog && catalog.hueMinMacDinh));
        dirty = false;
        picked = null;
        render();
      }
      return;
    }
    if (e.target.matches('[data-td-huemin]')) {
      yearDraft().hueMin = e.target.value === '10' ? 10 : 12;
      dirty = true;
      render();
      return;
    }
    if (e.target.matches('select[data-td-ht]')) {
      e.target.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  host.addEventListener('input', (e) => {
    const unit = picked && catalog ? catalog.donVi.find((u) => u.id === picked) : null;
    if (!unit || !canEdit()) return;
    const pack = packForUnit(catalog, unit);
    const input = unitInput(unit.id);
    const htId = e.target.getAttribute('data-td-ht');
    const diemId = e.target.getAttribute('data-td-diem');
    if (htId) {
      const spec = pack.tieuChuan.find((s) => s.id === htId);
      const raw = e.target.value;
      if (!String(raw).trim()) delete input.ht[htId];
      else {
        const value = parseHienTrang(spec, raw);
        if (value != null) input.ht[htId] = value;
      }
      dirty = true;
      refreshGaps();
    }
    if (diemId) {
      const spec = pack.tieuChuan.find((s) => s.id === diemId);
      const raw = e.target.value;
      if (!String(raw).trim()) delete input.diem[diemId];
      else {
        const score = parseDiem(spec, raw);
        if (score == null) {
          e.target.setCustomValidity('Điểm không vượt điểm tối đa');
          return;
        }
        e.target.setCustomValidity('');
        input.diem[diemId] = score;
      }
      dirty = true;
      refreshGaps();
    }
  });
  document.addEventListener(LAYER_SEARCH_EVENT, () => { if (paneOn() && !picked) render(); });
}
