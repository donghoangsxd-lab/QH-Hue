/**
 * Sổ tay QH — form thêm đồ án / ĐCCB, mã tự sinh. Dán file này vào dự án Apps Script gắn với Google Sheet
 * (cùng dự án với Code.gs), kèm file SoTayFormUi.html (Apps Script không cho .gs và .html trùng tên). Không cần Deploy lại web app.
 *
 * Chỉ THÊM dòng vào tab SoTayQH (chèn ngay sau dòng cuối của đồ án gốc / dãy mã). Không xóa, không ghi đè dòng
 * cũ, không đổi tên tiêu đề cột. Cột tìm theo tên tiêu đề, không theo vị trí.
 *
 * QUY TẮC SINH MÃ (giống public/js/soTayCodes.js trên web; test so sánh hai bản):
 *  1. Mã đồ án = <tiền tố>.<số>, vd TH.C.134. Tiền tố = phần trước dấu chấm cuối (TH.C). Chữ cuối của tiền tố là
 *     cấp: A = QHC, B = QHPK, C = QHCT. Số kế tiếp = số lớn nhất đã có trong tiền tố + 1 (không lấp chỗ trống),
 *     đệm 0 tới ít nhất 3 chữ số.
 *  2. Tiền tố mặc định: trong các tiền tố cùng cấp, tiền tố có nhiều đồ án nhất ở phường/xã đã chọn; nếu không có
 *     thì tiền tố có nhiều đồ án nhất của cấp.
 *  3. ĐCCB / đính chính: RowId = <mã gốc>/<nn> (nn = số lớn nhất đang có + 1, 2 chữ số), Ma = mã gốc,
 *     Cap = «ĐCCB» hoặc «Đính chính».
 *  4. Hiệu lực: đồ án mới «Còn hiệu lực». Dòng con của đồ án gốc đã hết hiệu lực (trừ «Hết hiệu lực 1 phần …»)
 *     ghi «Hết hiệu lực – theo đồ án gốc <Ma>»; còn lại để trống.
 *  5. Trùng số quyết định chỉ cảnh báo, người dùng bấm xác nhận mới ghi.
 */

var STF_SHEET_NAME = 'SoTayQH';
var STF_TZ = 'Asia/Ho_Chi_Minh';
var STF_CAP_LETTER = { QHC: 'A', QHPK: 'B', QHCT: 'C' };
var STF_CHILD_KIND = { dccb: 'ĐCCB', dinh_chinh: 'Đính chính' };
var STF_HL_OK = 'Còn hiệu lực';
var STF_CODE_RE = /^(.+)\.(\d+)$/;
var STF_CHILD_RE = /^(.+)\/(\d+)$/;
var STF_NUM_RE = /^\d[\d.,]*$/;

// ===== Menu =====
// Chỉ được có MỘT hàm onOpen trong cả dự án. Nếu dự án đã có onOpen ở file khác, xóa hàm này và
// thêm hai dòng addItem bên dưới vào onOpen cũ.
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Sổ tay QH')
    .addItem('Thêm đồ án', 'soTayFormOpenPlan')
    .addItem('Thêm ĐCCB / đính chính', 'soTayFormOpenChild')
    .addToUi();
}

function soTayFormOpenPlan() { stfShow_('plan'); }
function soTayFormOpenChild() { stfShow_('child'); }

function stfShow_(mode) {
  var t = HtmlService.createTemplateFromFile('SoTayFormUi');
  t.mode = mode;
  var html = t.evaluate().setTitle('Sổ tay QH');
  SpreadsheetApp.getUi().showSidebar(html);
}

// ===== Logic sinh mã (hàm thuần) =====
function stfFold_(s) {
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
}

function stfIsExpired_(t) {
  var f = stfFold_(t);
  if (!/^het (hieu luc|hl)/.test(f)) return false;
  return !/^het (hieu luc|hl) (1|mot) phan/.test(f);
}

function stfIsChild_(id) { return String(id || '').indexOf('/') >= 0; }

function stfStr_(v) { return String(v == null ? '' : v).replace(/^\s+|\s+$/g, ''); }

function stfNorm_(r) {
  var rowId = stfStr_(r && (r.rowId || r.ma));
  return {
    rowId: rowId, ma: stfStr_(r && r.ma) || rowId, ten: stfStr_(r && r.ten), cap: stfStr_(r && r.cap),
    phuong: stfStr_(r && r.phuong), quyetDinh: stfStr_(r && r.quyetDinh), ngay: stfStr_(r && r.ngay),
    capPheDuyet: stfStr_(r && r.capPheDuyet), hieuLuc: stfStr_(r && r.hieuLuc)
  };
}

function stfLetterOfPrefix_(prefix) {
  var m = /\.([A-Za-z])$/.exec(String(prefix || ''));
  return m ? m[1].toUpperCase() : '';
}

function stfPad_(n, width) {
  var s = String(n);
  while (s.length < width) s = '0' + s;
  return s;
}

function stfPlanSeries_(records) {
  var map = {};
  var list = [];
  for (var i = 0; i < records.length; i++) {
    var r = stfNorm_(records[i]);
    if (!r.rowId || stfIsChild_(r.rowId)) continue;
    var m = STF_CODE_RE.exec(r.rowId);
    if (!m) continue;
    var s = map[m[1]];
    if (!s) { s = { prefix: m[1], letter: stfLetterOfPrefix_(m[1]), count: 0, max: 0, width: 0 }; map[m[1]] = s; list.push(s); }
    s.count += 1;
    s.max = Math.max(s.max, Number(m[2]));
    s.width = Math.max(s.width, m[2].length);
  }
  list.sort(function (a, b) { return a.prefix < b.prefix ? -1 : a.prefix > b.prefix ? 1 : 0; });
  return list;
}

function stfSeriesForCap_(records, cap) {
  var letter = STF_CAP_LETTER[cap];
  if (!letter) return [];
  return stfPlanSeries_(records).filter(function (s) { return s.letter === letter; });
}

function stfDefaultPrefix_(records, cap, phuong) {
  var series = stfSeriesForCap_(records, cap);
  if (!series.length) return '';
  var byPrefix = {};
  series.forEach(function (s) { byPrefix[s.prefix] = s; });
  var first = stfFold_(String(phuong || '').split(',')[0]);
  if (first) {
    var hits = {};
    var order = [];
    for (var i = 0; i < records.length; i++) {
      var r = stfNorm_(records[i]);
      if (!r.rowId || stfIsChild_(r.rowId)) continue;
      var m = STF_CODE_RE.exec(r.rowId);
      if (!m || !byPrefix[m[1]]) continue;
      if (stfFold_(r.phuong).indexOf(first) < 0) continue;
      if (hits[m[1]] == null) { hits[m[1]] = 0; order.push(m[1]); }
      hits[m[1]] += 1;
    }
    var best = '';
    var bestN = 0;
    for (var k = 0; k < order.length; k++) {
      var p = order[k];
      var n = hits[p];
      var better = n > bestN || (n === bestN && best && byPrefix[p].count > byPrefix[best].count);
      if (better) { best = p; bestN = n; }
    }
    if (best) return best;
  }
  return series.slice().sort(function (a, b) {
    return (b.count - a.count) || (a.prefix < b.prefix ? -1 : 1);
  })[0].prefix;
}

function stfNextPlanCode_(records, prefix) {
  var p = stfStr_(prefix);
  if (!p) return '';
  var s = null;
  var all = stfPlanSeries_(records);
  for (var i = 0; i < all.length; i++) if (all[i].prefix === p) s = all[i];
  var used = {};
  for (var j = 0; j < records.length; j++) used[stfStr_(records[j] && (records[j].rowId || records[j].ma))] = true;
  var n = (s ? s.max : 0) + 1;
  var width = Math.max(3, s ? s.width : 3);
  while (used[p + '.' + stfPad_(n, width)]) n += 1;
  return p + '.' + stfPad_(n, width);
}

function stfNextChildCode_(records, parentMa) {
  var parent = stfStr_(parentMa);
  if (!parent) return '';
  var max = 0;
  for (var i = 0; i < records.length; i++) {
    var m = STF_CHILD_RE.exec(stfStr_(records[i] && (records[i].rowId || records[i].ma)));
    if (m && m[1] === parent) max = Math.max(max, Number(m[2]));
  }
  return parent + '/' + stfPad_(max + 1, 2);
}

function stfFind_(records, rowId) {
  var id = stfStr_(rowId);
  for (var i = 0; i < records.length; i++) {
    if (stfStr_(records[i] && (records[i].rowId || records[i].ma)) === id) return stfNorm_(records[i]);
  }
  return null;
}

function stfChildHieuLuc_(records, parentMa) {
  var parent = stfFind_(records, parentMa);
  return parent && stfIsExpired_(parent.hieuLuc) ? 'Hết hiệu lực – theo đồ án gốc ' + parent.rowId : '';
}

function stfNormalizeNgay_(v) {
  var s = stfStr_(v);
  if (!s) return { value: '' };
  var d, m, y;
  var x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (x) { y = +x[1]; m = +x[2]; d = +x[3]; } else {
    x = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(s);
    if (!x) return { error: 'Ngày phải dạng dd/mm/yyyy.' };
    d = +x[1]; m = +x[2]; y = +x[3];
  }
  var dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 1900 || y > 2100 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return { error: 'Ngày không hợp lệ.' };
  }
  return { value: stfPad_(d, 2) + '/' + stfPad_(m, 2) + '/' + y };
}

function stfClean_(v, max) {
  var s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  s = s.replace(/^[=+\-@]+/, '');
  return s.length > max ? s.substring(0, max) : s;
}

function stfFindDupQd_(records, quyetDinh) {
  var key = stfFold_(quyetDinh).replace(/\s+/g, '');
  if (!key) return [];
  var out = [];
  for (var i = 0; i < records.length; i++) {
    var r = stfNorm_(records[i]);
    if (r.rowId && stfFold_(r.quyetDinh).replace(/\s+/g, '') === key) out.push(r.rowId);
  }
  return out;
}

function stfDupWarning_(quyetDinh, dups) {
  return 'Số quyết định ' + quyetDinh + ' đã có ở: ' + dups.slice(0, 5).join(', ') + (dups.length > 5 ? '…' : '') + '.';
}

function stfBuildPlan_(input, records) {
  var errors = [];
  var warnings = [];
  var inp = input || {};
  var cap = stfStr_(inp.cap);
  if (!STF_CAP_LETTER[cap]) errors.push('Chọn cấp quy hoạch (QHC / QHPK / QHCT).');
  var ten = stfClean_(inp.ten, 240);
  if (!ten) errors.push('Nhập tên quy hoạch.');
  var quyetDinh = stfClean_(inp.quyetDinh, 80);
  if (!quyetDinh) errors.push('Nhập số quyết định.');
  var ng = stfNormalizeNgay_(inp.ngay);
  if (ng.error) errors.push(ng.error);
  else if (!ng.value) errors.push('Chọn ngày ban hành.');
  var dienTich = stfClean_(inp.dienTich, 40);
  if (dienTich && !STF_NUM_RE.test(dienTich)) errors.push('Diện tích chỉ gồm chữ số, dấu chấm, dấu phẩy (vd 1.850,00).');
  var danSo = stfClean_(inp.danSo, 40);
  if (danSo && !STF_NUM_RE.test(danSo)) errors.push('Dân số chỉ gồm chữ số, dấu chấm, dấu phẩy (vd 25.000).');
  var phuong = stfClean_(inp.phuong, 180);
  var prefix = stfStr_(inp.prefix);
  if (STF_CAP_LETTER[cap]) {
    var ok = stfSeriesForCap_(records, cap).some(function (s) { return s.prefix === prefix; });
    if (!ok) prefix = stfDefaultPrefix_(records, cap, phuong);
    if (!prefix) errors.push('Chưa có dãy mã cho cấp này.');
  }
  var code = prefix ? stfNextPlanCode_(records, prefix) : '';
  var dups = stfFindDupQd_(records, quyetDinh);
  if (dups.length) warnings.push(stfDupWarning_(quyetDinh, dups));
  if (!phuong) warnings.push('Chưa chọn phường/xã.');
  var hieuLuc = stfClean_(inp.hieuLuc, 120) || STF_HL_OK;
  var row = errors.length ? null : {
    rowId: code, ma: code, ten: ten, cap: cap, phuong: phuong, quyetDinh: quyetDinh, ngay: ng.value,
    capPheDuyet: stfClean_(inp.capPheDuyet, 80), dienTich: dienTich, danSo: danSo, hieuLuc: hieuLuc, dayDu: false
  };
  return { errors: errors, warnings: warnings, row: row, code: code, prefix: prefix, duplicates: dups };
}

function stfBuildChild_(input, records) {
  var errors = [];
  var warnings = [];
  var inp = input || {};
  var parentMa = stfStr_(inp.parent);
  var parent = parentMa && !stfIsChild_(parentMa) ? stfFind_(records, parentMa) : null;
  if (!parent) errors.push('Chọn đồ án gốc.');
  var label = STF_CHILD_KIND[inp.kind];
  if (!label) errors.push('Chọn loại: ĐCCB hoặc Đính chính.');
  var ten = stfClean_(inp.ten, 240);
  if (!ten) errors.push('Nhập nội dung điều chỉnh / đính chính.');
  var quyetDinh = stfClean_(inp.quyetDinh, 80);
  if (!quyetDinh) errors.push('Nhập số quyết định.');
  var ng = stfNormalizeNgay_(inp.ngay);
  if (ng.error) errors.push(ng.error);
  else if (!ng.value) errors.push('Chọn ngày ban hành.');
  var code = parent ? stfNextChildCode_(records, parent.rowId) : '';
  var hieuLuc = parent ? stfChildHieuLuc_(records, parent.rowId) : '';
  var dups = stfFindDupQd_(records, quyetDinh);
  if (dups.length) warnings.push(stfDupWarning_(quyetDinh, dups));
  if (parent && stfIsExpired_(parent.hieuLuc)) warnings.push('Đồ án gốc đã hết hiệu lực — dòng mới ghi «' + hieuLuc + '».');
  var row = errors.length ? null : {
    rowId: code, ma: parent.rowId, ten: ten, cap: label, phuong: '', quyetDinh: quyetDinh, ngay: ng.value,
    capPheDuyet: stfClean_(inp.capPheDuyet, 80), dienTich: '', danSo: '', hieuLuc: hieuLuc, dayDu: false
  };
  return { errors: errors, warnings: warnings, row: row, code: code, parent: parent ? parent.rowId : '', duplicates: dups };
}

/**
 * Vị trí chèn: số dòng của dòng cuối thuộc cùng đồ án gốc (ĐCCB) hoặc cùng tiền tố mã (đồ án mới;
 * không có thì cuối nhóm cùng cấp). 0 = cuối sheet. records có thêm .row (số dòng trên sheet), xếp theo sheet.
 */
function stfPlaceAfter_(records, row) {
  var i;
  if (stfIsChild_(row.rowId)) {
    var parent = row.ma;
    var last = 0;
    var seen = false;
    for (i = 0; i < records.length; i++) {
      var r = records[i];
      if (!seen) {
        if (r.rowId === parent) { seen = true; last = r.row; }
        continue;
      }
      if (stfIsChild_(r.rowId) && r.ma === parent) last = r.row; else break;
    }
    return last;
  }
  var prefix = row.rowId.replace(/\.\d+$/, '');
  var curCap = '';
  var curPrefix = '';
  var lastSeries = 0;
  var lastCap = 0;
  for (i = 0; i < records.length; i++) {
    var rec = records[i];
    if (!stfIsChild_(rec.rowId)) {
      curCap = rec.cap;
      curPrefix = rec.rowId.replace(/\.\d+$/, '');
    }
    if (curCap === row.cap) lastCap = rec.row;
    if (curPrefix === prefix && curCap === row.cap) lastSeries = rec.row;
  }
  return lastSeries || lastCap || 0;
}

// ===== Đọc / ghi sheet =====
function stfHeaderMap_(sheet) {
  var width = Math.max(sheet.getLastColumn(), 1);
  var head = sheet.getRange(1, 1, 1, width).getValues()[0];
  var map = {};
  for (var c = 0; c < head.length; c++) {
    var key = String(head[c] || '').replace(/\s+/g, '');
    if (key && map[key] == null) map[key] = c + 1;
  }
  return map;
}

function stfCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, STF_TZ, 'dd/MM/yyyy');
  return stfStr_(v);
}

function stfReadRecords_(sheet, map) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  var width = sheet.getLastColumn();
  var values = sheet.getRange(2, 1, last - 1, width).getValues();
  function at(row, name) { return map[name] ? stfCell_(row[map[name] - 1]) : ''; }
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var rowId = at(values[i], 'RowId');
    if (!rowId) continue;
    out.push({
      row: i + 2, rowId: rowId, ma: at(values[i], 'Ma') || rowId, ten: at(values[i], 'Ten'), cap: at(values[i], 'Cap'),
      phuong: at(values[i], 'Phuong'), quyetDinh: at(values[i], 'QuyetDinh'), ngay: at(values[i], 'Ngay'),
      capPheDuyet: at(values[i], 'CapPheDuyet'), hieuLuc: at(values[i], 'HieuLuc')
    });
  }
  return out;
}

function stfOpen_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(STF_SHEET_NAME);
  if (!sheet) throw new Error('Không thấy tab ' + STF_SHEET_NAME + '.');
  var map = stfHeaderMap_(sheet);
  if (!map.RowId) throw new Error('Tab ' + STF_SHEET_NAME + ' thiếu cột RowId.');
  return { sheet: sheet, map: map };
}

function stfUser_() {
  var u = '';
  try { u = Session.getActiveUser().getEmail(); } catch (e) { u = ''; }
  if (!u) { try { u = Session.getEffectiveUser().getEmail(); } catch (e2) { u = ''; } }
  return u || 'Form Sổ tay QH';
}

function stfDistinct_(records, field, max) {
  var count = {};
  var keys = [];
  for (var i = 0; i < records.length; i++) {
    var v = stfNorm_(records[i])[field];
    if (!v) continue;
    if (count[v] == null) { count[v] = 0; keys.push(v); }
    count[v] += 1;
  }
  keys.sort(function (a, b) { return (count[b] - count[a]) || (a < b ? -1 : 1); });
  return keys.slice(0, max);
}

function stfSeriesView_(records, cap) {
  return stfSeriesForCap_(records, cap).map(function (s) {
    return { prefix: s.prefix, count: s.count, next: stfNextPlanCode_(records, s.prefix) };
  });
}

// ===== Hàm gọi từ sidebar =====
function soTayFormInit() {
  var o = stfOpen_();
  var records = stfReadRecords_(o.sheet, o.map);
  var plans = [];
  for (var i = 0; i < records.length; i++) {
    var r = records[i];
    if (stfIsChild_(r.rowId)) continue;
    plans.push({ ma: r.rowId, ten: r.ten, cap: r.cap, qd: r.quyetDinh, hl: r.hieuLuc });
  }
  return {
    user: stfUser_(),
    hasHieuLuc: !!o.map.HieuLuc,
    plans: plans,
    wards: stfDistinct_(records, 'phuong', 200),
    approvers: stfDistinct_(records, 'capPheDuyet', 60),
    defaultCap: 'QHCT'
  };
}

function soTayFormPreview(payload) {
  var o = stfOpen_();
  var records = stfReadRecords_(o.sheet, o.map);
  var p = payload || {};
  if (p.mode === 'child') {
    var c = stfBuildChild_(p, records);
    return { errors: c.errors, warnings: c.warnings, code: c.code, hieuLuc: c.row ? c.row.hieuLuc : stfChildHieuLuc_(records, p.parent), duplicates: c.duplicates };
  }
  var cap = stfStr_(p.cap);
  var series = stfSeriesView_(records, cap);
  var res = stfBuildPlan_(p, records);
  return { errors: res.errors, warnings: res.warnings, code: res.code, prefix: res.prefix, series: series, duplicates: res.duplicates };
}

function soTayFormSave(payload) {
  var p = payload || {};
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var o = stfOpen_();
    var records = stfReadRecords_(o.sheet, o.map);
    var res = p.mode === 'child' ? stfBuildChild_(p, records) : stfBuildPlan_(p, records);
    if (res.errors.length) return { ok: false, errors: res.errors };
    if (res.duplicates.length && p.force !== true) return { ok: false, needConfirm: true, warnings: res.warnings };
    var row = res.row;
    for (var i = 0; i < records.length; i++) {
      if (records[i].rowId === row.rowId) return { ok: false, errors: ['Mã ' + row.rowId + ' đã có trên sheet. Thử lại.'] };
    }
    var maxCol = 14;
    Object.keys(o.map).forEach(function (k) { if (o.map[k] > maxCol) maxCol = o.map[k]; });
    var line = [];
    for (var c = 0; c < maxCol; c++) line.push('');
    function put(header, value) { if (o.map[header]) line[o.map[header] - 1] = value; }
    put('RowId', row.rowId);
    put('Ma', row.ma);
    put('Ten', row.ten);
    put('Cap', row.cap);
    put('Phuong', row.phuong);
    put('QuyetDinh', row.quyetDinh);
    put('Ngay', row.ngay);
    put('CapPheDuyet', row.capPheDuyet);
    put('DienTich', row.dienTich);
    put('DanSo', row.danSo);
    put('DayDu', 'FALSE');
    put('UpdatedAt', Utilities.formatDate(new Date(), STF_TZ, 'dd/MM/yyyy HH:mm:ss'));
    put('UpdatedBy', stfUser_());
    put('HieuLuc', row.hieuLuc);
    var after = stfPlaceAfter_(records, row);
    var target;
    if (after > 0) {
      o.sheet.insertRowAfter(after);
      target = after + 1;
    } else {
      target = o.sheet.getLastRow() + 1;
    }
    var range = o.sheet.getRange(target, 1, 1, maxCol);
    range.setNumberFormat('@');
    range.setValues([line]);
    SpreadsheetApp.flush();
    return { ok: true, code: row.rowId, row: target, hieuLuc: row.hieuLuc, warnings: res.warnings, missingHieuLuc: !o.map.HieuLuc };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Dùng chung cho đường ghi của web (upsertSoTayRow trong Code.gs): chèn dòng mới đúng chỗ thay vì cuối sheet.
 * line: mảng ô đã dựng theo tiêu đề. Chỉ THÊM dòng; lỗi thì Code.gs quay về appendRow.
 */
function soTayInsertOrdered_(sheet, map, line) {
  var records = stfReadRecords_(sheet, map);
  var row = {
    rowId: stfStr_(line[map.RowId - 1]),
    ma: stfStr_(map.Ma ? line[map.Ma - 1] : '') || stfStr_(line[map.RowId - 1]),
    cap: stfStr_(map.Cap ? line[map.Cap - 1] : '')
  };
  var after = stfPlaceAfter_(records, row);
  var target;
  if (after > 0) {
    sheet.insertRowAfter(after);
    target = after + 1;
  } else {
    target = sheet.getLastRow() + 1;
  }
  var range = sheet.getRange(target, 1, 1, line.length);
  range.setNumberFormat('@');
  range.setValues([line]);
  return target;
}
