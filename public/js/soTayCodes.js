// Sổ tay QH: sinh mã đồ án / ĐCCB tự động. Hàm thuần, không DOM, không mạng.
// Logic này có BẢN TƯƠNG ĐƯƠNG trong apps-script/SoTayForm.gs (hàm stf*_). Sửa một nơi thì sửa cả hai;
// scripts/test-sotay-codegen.mjs chạy cả hai bản trên cùng dữ liệu và so kết quả.
//
// Bản ghi (record) — cùng dạng với một dòng tab SoTayQH:
//   { rowId, ma, ten, cap, phuong, quyetDinh, ngay, capPheDuyet, hieuLuc }
//   Đồ án: rowId = ma = «<tiền tố>.<số>» (vd TH.C.133).
//   ĐCCB / đính chính: rowId = «<ma đồ án gốc>/<nn>» (vd TH.C.131/03), ma = mã đồ án gốc.
//
// QUY TẮC
//  1. Mã đồ án = <tiền tố>.<số>. Tiền tố = phần trước dấu chấm cuối, vd «TH.C». Chữ cuối của tiền tố là cấp:
//     A = QHC, B = QHPK, C = QHCT. Số kế tiếp = số lớn nhất đã có trong đúng tiền tố đó + 1 (không lấp chỗ trống),
//     đệm 0 tới ít nhất 3 chữ số (hoặc bằng độ rộng đang dùng). Bỏ qua nếu mã đã tồn tại.
//  2. Tiền tố mặc định: trong các tiền tố cùng cấp, chọn tiền tố có nhiều đồ án nhất ở phường/xã đã chọn
//     (so khớp theo tên phường/xã đầu tiên); không có thì tiền tố có nhiều đồ án nhất của cấp đó.
//  3. ĐCCB / đính chính: rowId = <mã gốc>/<nn>, nn = số nn lớn nhất đang có của mã gốc + 1, 2 chữ số
//     (Ma = mã gốc; Cap = «ĐCCB» hoặc «Đính chính»).
//  4. Hiệu lực: đồ án mới mặc định «Còn hiệu lực». Dòng con của đồ án gốc đã hết hiệu lực (ô HieuLuc bắt đầu
//     «Hết hiệu lực» / «Hết HL», trừ «Hết hiệu lực 1 phần …») ghi «Hết hiệu lực – theo đồ án gốc <Ma>»; còn lại để trống.
//  5. Quyết định trùng số với dòng khác chỉ CẢNH BÁO (một quyết định có thể chỉnh nhiều đồ án), không chặn.

export const SOTAY_CAP_LETTER = { QHC: 'A', QHPK: 'B', QHCT: 'C' };
export const SOTAY_CHILD_KIND = { dccb: 'ĐCCB', dinh_chinh: 'Đính chính' };
export const SOTAY_HL_OK = 'Còn hiệu lực';

const CODE_RE = /^(.+)\.(\d+)$/;
const CHILD_RE = /^(.+)\/(\d+)$/;

export function stfFold(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function isExpiredText(t) {
  const f = stfFold(t);
  if (!/^het (hieu luc|hl)/.test(f)) return false;
  return !/^het (hieu luc|hl) (1|mot) phan/.test(f);
}

export function isChildRowId(id) { return String(id || '').indexOf('/') >= 0; }

export function normRecord(r) {
  const rowId = String((r && (r.rowId || r.ma)) || '').trim();
  return {
    rowId,
    ma: String((r && r.ma) || rowId).trim(),
    ten: String((r && r.ten) || '').trim(),
    cap: String((r && r.cap) || '').trim(),
    phuong: String((r && r.phuong) || '').trim(),
    quyetDinh: String((r && r.quyetDinh) || '').trim(),
    ngay: String((r && r.ngay) || '').trim(),
    capPheDuyet: String((r && r.capPheDuyet) || '').trim(),
    hieuLuc: String((r && r.hieuLuc) || '').trim()
  };
}

export function capLetterOfPrefix(prefix) {
  const m = /\.([A-Za-z])$/.exec(String(prefix || ''));
  return m ? m[1].toUpperCase() : '';
}

/** Các tiền tố đồ án: [{prefix, letter, count, max, width}] xếp theo tiền tố. */
export function planSeries(records) {
  const map = new Map();
  for (const raw of records || []) {
    const r = normRecord(raw);
    if (!r.rowId || isChildRowId(r.rowId)) continue;
    const m = CODE_RE.exec(r.rowId);
    if (!m) continue;
    let s = map.get(m[1]);
    if (!s) { s = { prefix: m[1], letter: capLetterOfPrefix(m[1]), count: 0, max: 0, width: 0 }; map.set(m[1], s); }
    s.count += 1;
    s.max = Math.max(s.max, Number(m[2]));
    s.width = Math.max(s.width, m[2].length);
  }
  return [...map.values()].sort((a, b) => (a.prefix < b.prefix ? -1 : a.prefix > b.prefix ? 1 : 0));
}

export function seriesForCap(records, cap) {
  const letter = SOTAY_CAP_LETTER[cap];
  if (!letter) return [];
  return planSeries(records).filter((s) => s.letter === letter);
}

export function defaultPrefix(records, cap, phuong) {
  const series = seriesForCap(records, cap);
  if (!series.length) return '';
  const byPrefix = new Map(series.map((s) => [s.prefix, s]));
  const first = stfFold(String(phuong || '').split(',')[0]);
  if (first) {
    const hits = new Map();
    for (const raw of records || []) {
      const r = normRecord(raw);
      if (!r.rowId || isChildRowId(r.rowId)) continue;
      const m = CODE_RE.exec(r.rowId);
      if (!m || !byPrefix.has(m[1])) continue;
      if (stfFold(r.phuong).indexOf(first) < 0) continue;
      hits.set(m[1], (hits.get(m[1]) || 0) + 1);
    }
    let best = '';
    let bestN = 0;
    for (const [p, n] of hits) {
      const better = n > bestN || (n === bestN && best && byPrefix.get(p).count > byPrefix.get(best).count);
      if (better) { best = p; bestN = n; }
    }
    if (best) return best;
  }
  return series.slice().sort((a, b) => b.count - a.count || (a.prefix < b.prefix ? -1 : 1))[0].prefix;
}

function pad(n, width) {
  const s = String(n);
  return s.length >= width ? s : '0'.repeat(width - s.length) + s;
}

export function nextPlanCode(records, prefix) {
  const p = String(prefix || '').trim();
  if (!p) return '';
  const s = planSeries(records).find((x) => x.prefix === p);
  const used = new Set((records || []).map((r) => String((r && (r.rowId || r.ma)) || '').trim()));
  let n = (s ? s.max : 0) + 1;
  const width = Math.max(3, s ? s.width : 3);
  while (used.has(p + '.' + pad(n, width))) n += 1;
  return p + '.' + pad(n, width);
}

export function nextChildNn(records, parentMa) {
  const parent = String(parentMa || '').trim();
  let max = 0;
  for (const raw of records || []) {
    const id = String((raw && (raw.rowId || raw.ma)) || '').trim();
    const m = CHILD_RE.exec(id);
    if (m && m[1] === parent) max = Math.max(max, Number(m[2]));
  }
  return max + 1;
}

export function nextChildCode(records, parentMa) {
  const parent = String(parentMa || '').trim();
  if (!parent) return '';
  return parent + '/' + pad(nextChildNn(records, parent), 2);
}

export function findRecord(records, rowId) {
  const id = String(rowId || '').trim();
  const r = (records || []).find((x) => String((x && (x.rowId || x.ma)) || '').trim() === id);
  return r ? normRecord(r) : null;
}

/** Hiệu lực của dòng con theo đồ án gốc: '' (để trống) hoặc «Hết hiệu lực – theo đồ án gốc <Ma>». */
export function childHieuLuc(records, parentMa) {
  const parent = findRecord(records, parentMa);
  return parent && isExpiredText(parent.hieuLuc) ? 'Hết hiệu lực – theo đồ án gốc ' + parent.rowId : '';
}

/** Nhận yyyy-mm-dd (ô chọn ngày) hoặc d/m/yyyy, d-m-yyyy, d.m.yyyy. Trả {value:'dd/mm/yyyy'} hoặc {error}. */
export function normalizeNgay(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return { value: '' };
  let d; let m; let y;
  let x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (x) { y = +x[1]; m = +x[2]; d = +x[3]; } else {
    x = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(s);
    if (!x) return { error: 'Ngày phải dạng dd/mm/yyyy.' };
    d = +x[1]; m = +x[2]; y = +x[3];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2100 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return { error: 'Ngày không hợp lệ.' };
  }
  return { value: pad(d, 2) + '/' + pad(m, 2) + '/' + y };
}

export function cleanText(v, max) {
  let s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[=+\-@]+/, '');
  return s.length > max ? s.slice(0, max) : s;
}

function qdKey(s) { return stfFold(s).replace(/\s+/g, ''); }

/** Dòng có cùng số quyết định (không phân biệt hoa thường / khoảng trắng): trả mảng rowId. */
export function findDuplicateQd(records, quyetDinh) {
  const key = qdKey(quyetDinh);
  if (!key) return [];
  const out = [];
  for (const raw of records || []) {
    const r = normRecord(raw);
    if (r.rowId && qdKey(r.quyetDinh) === key) out.push(r.rowId);
  }
  return out;
}

const NUM_RE = /^\d[\d.,]*$/;

/** Kiểm tra đồ án mới → {errors, warnings, row, code, prefix}. row: dạng gửi lên Sheet. */
export function buildPlanRow(input, records) {
  const errors = [];
  const warnings = [];
  const inp = input || {};
  const cap = String(inp.cap || '').trim();
  if (!SOTAY_CAP_LETTER[cap]) errors.push('Chọn cấp quy hoạch (QHC / QHPK / QHCT).');
  const ten = cleanText(inp.ten, 240);
  if (!ten) errors.push('Nhập tên quy hoạch.');
  const quyetDinh = cleanText(inp.quyetDinh, 80);
  if (!quyetDinh) errors.push('Nhập số quyết định.');
  const ng = normalizeNgay(inp.ngay);
  if (ng.error) errors.push(ng.error);
  else if (!ng.value) errors.push('Chọn ngày ban hành.');
  const dienTich = cleanText(inp.dienTich, 40);
  if (dienTich && !NUM_RE.test(dienTich)) errors.push('Diện tích chỉ gồm chữ số, dấu chấm, dấu phẩy (vd 1.850,00).');
  const danSo = cleanText(inp.danSo, 40);
  if (danSo && !NUM_RE.test(danSo)) errors.push('Dân số chỉ gồm chữ số, dấu chấm, dấu phẩy (vd 25.000).');
  const phuong = cleanText(inp.phuong, 180);
  let prefix = String(inp.prefix || '').trim();
  if (SOTAY_CAP_LETTER[cap]) {
    const ok = seriesForCap(records, cap).some((s) => s.prefix === prefix);
    if (!ok) prefix = defaultPrefix(records, cap, phuong);
    if (!prefix) errors.push('Chưa có dãy mã cho cấp này.');
  }
  const code = prefix ? nextPlanCode(records, prefix) : '';
  const dups = findDuplicateQd(records, quyetDinh);
  if (dups.length) warnings.push('Số quyết định ' + quyetDinh + ' đã có ở: ' + dups.slice(0, 5).join(', ') + (dups.length > 5 ? '…' : '') + '.');
  if (!phuong) warnings.push('Chưa chọn phường/xã.');
  const hieuLuc = cleanText(inp.hieuLuc, 120) || SOTAY_HL_OK;
  const row = errors.length ? null : {
    rowId: code, ma: code, ten, cap, phuong, quyetDinh, ngay: ng.value,
    capPheDuyet: cleanText(inp.capPheDuyet, 80), dienTich, danSo, hieuLuc, dayDu: false
  };
  return { errors, warnings, row, code, prefix, duplicates: dups };
}

/** Kiểm tra ĐCCB / đính chính mới. input: {parent, kind:'dccb'|'dinh_chinh', ten, quyetDinh, ngay, capPheDuyet}. */
export function buildChildRow(input, records) {
  const errors = [];
  const warnings = [];
  const inp = input || {};
  const parentMa = String(inp.parent || '').trim();
  const parent = parentMa && !isChildRowId(parentMa) ? findRecord(records, parentMa) : null;
  if (!parent) errors.push('Chọn đồ án gốc.');
  const label = SOTAY_CHILD_KIND[inp.kind];
  if (!label) errors.push('Chọn loại: ĐCCB hoặc Đính chính.');
  const ten = cleanText(inp.ten, 240);
  if (!ten) errors.push('Nhập nội dung điều chỉnh / đính chính.');
  const quyetDinh = cleanText(inp.quyetDinh, 80);
  if (!quyetDinh) errors.push('Nhập số quyết định.');
  const ng = normalizeNgay(inp.ngay);
  if (ng.error) errors.push(ng.error);
  else if (!ng.value) errors.push('Chọn ngày ban hành.');
  const code = parent ? nextChildCode(records, parent.rowId) : '';
  const hieuLuc = parent ? childHieuLuc(records, parent.rowId) : '';
  const dups = findDuplicateQd(records, quyetDinh);
  if (dups.length) warnings.push('Số quyết định ' + quyetDinh + ' đã có ở: ' + dups.slice(0, 5).join(', ') + (dups.length > 5 ? '…' : '') + '.');
  if (parent && isExpiredText(parent.hieuLuc)) warnings.push('Đồ án gốc đã hết hiệu lực — dòng mới ghi «' + hieuLuc + '».');
  const row = errors.length ? null : {
    rowId: code, ma: parent.rowId, ten, cap: label, phuong: '', quyetDinh, ngay: ng.value,
    capPheDuyet: cleanText(inp.capPheDuyet, 80), dienTich: '', danSo: '', hieuLuc, dayDu: false
  };
  return { errors, warnings, row, code, parent: parent ? parent.rowId : '', duplicates: dups };
}

/** Tìm đồ án gốc theo mã hoặc tên (không dấu). Trả tối đa limit bản ghi đồ án, mã khớp đầu xếp trước. */
export function searchPlans(records, query, limit = 8) {
  const q = stfFold(query);
  if (!q) return [];
  const hits = [];
  for (const raw of records || []) {
    const r = normRecord(raw);
    if (!r.rowId || isChildRowId(r.rowId)) continue;
    const ma = stfFold(r.rowId);
    const hay = ma + ' ' + stfFold(r.ten) + ' ' + stfFold(r.quyetDinh);
    if (hay.indexOf(q) < 0) continue;
    hits.push({ r, rank: ma.indexOf(q) === 0 ? 0 : ma.indexOf(q) > 0 ? 1 : 2 });
  }
  hits.sort((a, b) => a.rank - b.rank || (a.r.rowId < b.r.rowId ? -1 : 1));
  return hits.slice(0, limit).map((h) => h.r);
}

/** Danh sách giá trị khác nhau (đã có) của một trường, nhiều nhất trước. */
export function distinctValues(records, field) {
  const count = new Map();
  for (const raw of records || []) {
    const v = normRecord(raw)[field];
    if (v) count.set(v, (count.get(v) || 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map((e) => e[0]);
}
