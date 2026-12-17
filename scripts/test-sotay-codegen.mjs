// Sinh mã đồ án / ĐCCB: web (public/js/soTayCodes.js) và Apps Script (apps-script/SoTayForm.gs) phải ra cùng kết quả.
import fs from 'fs';
import vm from 'vm';
import assert from 'assert';
import * as C from '../public/js/soTayCodes.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

// ---- Nạp SoTayForm.gs vào vm (stub dịch vụ Apps Script) ----
const gsSrc = read('../apps-script/SoTayForm.gs');
const ctx = vm.createContext({ console, Utilities: { formatDate: () => '' }, SpreadsheetApp: {}, LockService: {}, Session: {}, HtmlService: {} });
vm.runInContext(gsSrc, ctx);
const G = (name, ...args) => JSON.parse(JSON.stringify(ctx[name](...args)));
const J = (x) => JSON.parse(JSON.stringify(x));

// ---- Dữ liệu thật: sổ tay tĩnh (583 đồ án + 277 ĐCCB / đính chính) ----
const data = JSON.parse(read('../public/data/qh-so-tay.json'));
const records = [];
for (const it of data.items.filter((x) => !x.mapOnly)) { // mục mapOnly không phải hàng sổ tay
  records.push({ rowId: it.ma, ma: it.ma, ten: it.ten, cap: it.cap, phuong: it.dvhc, quyetDinh: it.quyetDinh, ngay: it.ngay, capPheDuyet: it.coQuan, hieuLuc: 'Còn hiệu lực' });
  for (const c of it.children || []) {
    const nn = /(\d+)$/.exec(c.id)[1];
    records.push({ rowId: it.ma + '/' + nn, ma: it.ma, ten: c.ten, cap: c.loaiDong === 'dinh_chinh' ? 'Đính chính' : 'ĐCCB', phuong: '', quyetDinh: c.quyetDinh, ngay: c.ngay, capPheDuyet: c.coQuan, hieuLuc: '' });
  }
}
assert.equal(records.filter((r) => !r.rowId.includes('/')).length, 583);
assert.equal(records.filter((r) => r.rowId.includes('/')).length, 277);

// 1. Số kế tiếp trong dãy
assert.equal(C.nextPlanCode(records, 'TH.C'), 'TH.C.134');
assert.equal(C.nextPlanCode(records, 'TH.A'), 'TH.A.013');
assert.equal(C.nextPlanCode(records, 'PL.C'), 'PL.C.072');
assert.equal(G('stfNextPlanCode_', records, 'TH.C'), 'TH.C.134');
assert.equal(C.nextPlanCode(records, 'ZZ.C'), 'ZZ.C.001');
assert.equal(C.nextPlanCode([{ rowId: 'X.C.001' }, { rowId: 'X.C.005' }], 'X.C'), 'X.C.006', 'không lấp chỗ trống');
assert.equal(C.nextPlanCode([{ rowId: 'X.C.0099' }], 'X.C'), 'X.C.0100', 'giữ độ rộng đang dùng');

// 2. Dãy theo cấp + tiền tố mặc định
const qhct = C.seriesForCap(records, 'QHCT').map((s) => s.prefix);
assert.ok(qhct.includes('TH.C') && qhct.every((p) => p.endsWith('.C')));
assert.ok(C.seriesForCap(records, 'QHC').every((s) => s.prefix.endsWith('.A')));
assert.ok(C.seriesForCap(records, 'QHPK').every((s) => s.prefix.endsWith('.B')));
assert.equal(C.defaultPrefix(records, 'QHCT', ''), 'TH.C');
assert.equal(C.defaultPrefix(records, 'QHC', 'Huyện A Lưới'), 'AL.A');
assert.equal(C.defaultPrefix(records, 'QHC', 'huyen a luoi, xa abc'), 'AL.A', 'không phân biệt dấu, lấy phường đầu');

// 3. ĐCCB: nn kế tiếp
const withKids = records.filter((r) => !r.rowId.includes('/') && records.some((k) => k.rowId.startsWith(r.rowId + '/')));
const noKids = records.filter((r) => !r.rowId.includes('/') && !records.some((k) => k.rowId.startsWith(r.rowId + '/')));
assert.ok(withKids.length && noKids.length);
assert.equal(C.nextChildCode(records, 'AL.A.001'), 'AL.A.001/03');
assert.equal(C.nextChildCode(records, noKids[0].rowId), noKids[0].rowId + '/01');
assert.equal(G('stfNextChildCode_', records, 'AL.A.001'), 'AL.A.001/03');
assert.equal(C.nextChildCode([{ rowId: 'P.C.001' }, { rowId: 'P.C.001/01' }, { rowId: 'P.C.001/07' }], 'P.C.001'), 'P.C.001/08');
assert.equal(C.nextChildCode([{ rowId: 'P.C.001' }, { rowId: 'P.C.0011/05' }], 'P.C.001'), 'P.C.001/01', 'không lẫn mã gốc có tiền tố giống');

// 4. Hiệu lực kế thừa từ đồ án gốc
const hl = (v) => [{ rowId: 'P.C.001', ma: 'P.C.001', hieuLuc: v }];
assert.equal(C.childHieuLuc(hl('Hết hiệu lực theo QĐ 41/QĐ-KKTCN'), 'P.C.001'), 'Hết hiệu lực – theo đồ án gốc P.C.001');
assert.equal(C.childHieuLuc(hl('Hết HL theo QĐ 41'), 'P.C.001'), 'Hết hiệu lực – theo đồ án gốc P.C.001');
assert.equal(C.childHieuLuc(hl('Hết hiệu lực – thay bằng QHPK X'), 'P.C.001'), 'Hết hiệu lực – theo đồ án gốc P.C.001');
assert.equal(C.childHieuLuc(hl('Hết hiệu lực 1 phần do dự án bị thu hồi'), 'P.C.001'), '', 'hết 1 phần: con không bị hết');
assert.equal(C.childHieuLuc(hl('Còn hiệu lực'), 'P.C.001'), '');
assert.equal(C.childHieuLuc(hl(''), 'P.C.001'), '');
for (const v of ['Hết hiệu lực theo QĐ 41', 'Hết hiệu lực 1 phần do dự án', 'Còn hiệu lực', '']) {
  assert.equal(G('stfChildHieuLuc_', hl(v), 'P.C.001'), C.childHieuLuc(hl(v), 'P.C.001'));
}

// 5. Ngày
assert.deepEqual(C.normalizeNgay('2026-12-15'), { value: '15/12/2026' });
assert.deepEqual(C.normalizeNgay('5/3/2026'), { value: '05/03/2026' });
assert.ok(C.normalizeNgay('31/02/2026').error);
assert.ok(C.normalizeNgay('abc').error);
assert.deepEqual(C.normalizeNgay(''), { value: '' });
for (const v of ['2026-12-15', '5/3/2026', '31/02/2026', 'abc', '', '1/1/1800']) assert.deepEqual(G('stfNormalizeNgay_', v), J(C.normalizeNgay(v)));

// 6. Kiểm tra đồ án mới
const good = { cap: 'QHCT', prefix: 'TH.C', phuong: 'Phường Thuận Hóa', ten: '  Quy hoạch chi tiết khu A  ', quyetDinh: '999/QĐ-UBND', ngay: '2026-12-15', capPheDuyet: 'UBND TP', dienTich: '12,50', danSo: '1.200' };
let b = C.buildPlanRow(good, records);
assert.deepEqual(b.errors, []);
assert.equal(b.row.rowId, 'TH.C.134');
assert.equal(b.row.ma, 'TH.C.134');
assert.equal(b.row.ten, 'Quy hoạch chi tiết khu A');
assert.equal(b.row.ngay, '15/12/2026');
assert.equal(b.row.hieuLuc, 'Còn hiệu lực');
assert.equal(b.row.dayDu, false);
assert.deepEqual(J(b), G('stfBuildPlan_', good, records));
b = C.buildPlanRow({ cap: 'QHCT' }, records);
assert.ok(b.errors.length >= 3 && b.row === null);
assert.deepEqual(J(b), G('stfBuildPlan_', { cap: 'QHCT' }, records));
b = C.buildPlanRow({ ...good, dienTich: '12 ha', ngay: '32/13/2026' }, records);
assert.ok(b.errors.some((e) => /Diện tích/.test(e)) && b.errors.some((e) => /Ngày/.test(e)));
b = C.buildPlanRow({ ...good, prefix: 'KHONG.CO' }, records);
assert.equal(b.row.rowId, 'TH.C.134', 'tiền tố lạ → về mặc định');
b = C.buildPlanRow({ ...good, prefix: 'TH.B' }, records);
assert.equal(b.row.rowId, 'TH.C.134', 'tiền tố khác cấp bị loại');
b = C.buildPlanRow({ ...good, ten: '=HYPERLINK("x")' }, records);
assert.ok(!b.row.ten.startsWith('='));
// Trùng quyết định chỉ cảnh báo
const dupQd = records.find((r) => r.quyetDinh).quyetDinh;
b = C.buildPlanRow({ ...good, quyetDinh: dupQd.toLowerCase().replace('/', ' / ') }, records);
assert.ok(b.duplicates.length && b.warnings.some((w) => /đã có/.test(w)) && b.row);

// 7. Kiểm tra ĐCCB / đính chính mới
const child = { parent: 'AL.A.001', kind: 'dinh_chinh', ten: 'Đính chính số liệu', quyetDinh: '1/QĐ-X', ngay: '10/10/2026', capPheDuyet: 'UBND TP' };
let c = C.buildChildRow(child, records);
assert.deepEqual(c.errors, []);
assert.equal(c.row.rowId, 'AL.A.001/03');
assert.equal(c.row.ma, 'AL.A.001');
assert.equal(c.row.cap, 'Đính chính');
assert.equal(c.row.hieuLuc, '');
assert.deepEqual(J(c), G('stfBuildChild_', child, records));
const expiredRecs = records.map((r) => (r.rowId === 'AL.A.001' ? { ...r, hieuLuc: 'Hết hiệu lực theo QĐ 1' } : r));
c = C.buildChildRow({ ...child, kind: 'dccb' }, expiredRecs);
assert.equal(c.row.hieuLuc, 'Hết hiệu lực – theo đồ án gốc AL.A.001');
assert.equal(c.row.cap, 'ĐCCB');
assert.ok(c.warnings.some((w) => /hết hiệu lực/.test(w)));
assert.deepEqual(J(c), G('stfBuildChild_', { ...child, kind: 'dccb' }, expiredRecs));
assert.ok(C.buildChildRow({ ...child, parent: 'AL.A.001/01' }, records).errors.length, 'không chọn dòng con làm đồ án gốc');
assert.ok(C.buildChildRow({ ...child, parent: 'KHONG.CO.001' }, records).errors.length);
assert.ok(C.buildChildRow({ ...child, kind: '' }, records).errors.length);

// 8. Tìm đồ án gốc
assert.equal(C.searchPlans(records, 'al.a.001')[0].rowId, 'AL.A.001');
assert.ok(C.searchPlans(records, 'quy hoach chung do thi a luoi').length >= 1);
assert.ok(C.searchPlans(records, 'AL.A.001/01').length === 0 || C.searchPlans(records, 'al.a.001').every((r) => !r.rowId.includes('/')));

// 9. Song song JS ↔ GS trên toàn bộ ward × cấp
const wards = [...new Set(records.map((r) => r.phuong).filter(Boolean))];
for (const cap of ['QHC', 'QHPK', 'QHCT']) {
  for (const w of ['', ...wards]) {
    assert.equal(G('stfDefaultPrefix_', records, cap, w), C.defaultPrefix(records, cap, w), cap + '|' + w);
  }
  assert.deepEqual(G('stfPlanSeries_', records).filter((s) => s.letter === 'ABC'['QHC QHPK QHCT'.split(' ').indexOf(cap)]), J(C.seriesForCap(records, cap)));
}
for (const r of records.filter((x) => !x.rowId.includes('/')).slice(0, 80)) {
  assert.equal(G('stfNextChildCode_', records, r.rowId), C.nextChildCode(records, r.rowId));
}

// 10. Vị trí chèn (GS): đồ án mới cuối dãy mã, ĐCCB ngay sau con cuối của đồ án gốc
const sheet = [
  ['A.A.001', 'A.A.001', 'QHC'], ['A.A.001/01', 'A.A.001', 'ĐCCB'], ['A.A.002', 'A.A.002', 'QHC'],
  ['B.A.001', 'B.A.001', 'QHC'], ['A.B.001', 'A.B.001', 'QHPK'],
  ['A.C.001', 'A.C.001', 'QHCT'], ['A.C.002', 'A.C.002', 'QHCT'], ['A.C.002/01', 'A.C.002', 'ĐCCB'], ['A.C.002/02', 'A.C.002', 'ĐCCB'], ['B.C.001', 'B.C.001', 'QHCT']
].map(([rowId, ma, cap], i) => ({ row: i + 2, rowId, ma, cap }));
const place = (row) => ctx.stfPlaceAfter_(sheet, row);
assert.equal(place({ rowId: 'A.A.003', ma: 'A.A.003', cap: 'QHC' }), 4, 'cuối dãy A.A');
assert.equal(place({ rowId: 'C.A.001', ma: 'C.A.001', cap: 'QHC' }), 5, 'dãy mới: cuối nhóm QHC');
assert.equal(place({ rowId: 'A.B.002', ma: 'A.B.002', cap: 'QHPK' }), 6);
assert.equal(place({ rowId: 'A.C.003', ma: 'A.C.003', cap: 'QHCT' }), 10, 'cuối dãy A.C (sau ĐCCB cuối)');
assert.equal(place({ rowId: 'A.C.002/03', ma: 'A.C.002', cap: 'ĐCCB' }), 10, 'sau con cuối của đồ án gốc');
assert.equal(place({ rowId: 'A.A.001/02', ma: 'A.A.001', cap: 'ĐCCB' }), 3);
assert.equal(place({ rowId: 'A.A.002/01', ma: 'A.A.002', cap: 'ĐCCB' }), 4);
assert.equal(place({ rowId: 'Z.Z.001/01', ma: 'Z.Z.001', cap: 'ĐCCB' }), 0, 'không thấy đồ án gốc → cuối sheet');

// 11. Cấu trúc file: đúng MỘT onOpen, sidebar gọi đúng hàm có thật, Code.gs nhận dòng con
const gsFiles = ['Code.gs', 'SoTayForm.gs'];
const onOpenCount = gsFiles.reduce((n, f) => n + (read('../apps-script/' + f).match(/^function onOpen\s*\(/gm) || []).length, 0);
assert.equal(onOpenCount, 1, 'dự án Apps Script chỉ được có một onOpen');
const html = read('../apps-script/SoTayFormUi.html');
for (const fn of ['soTayFormInit', 'soTayFormPreview', 'soTayFormSave']) {
  assert.match(gsSrc, new RegExp('^function ' + fn + '\\('.replace('\\\\', '\\'), 'm'));
  assert.ok(html.includes(fn), fn);
}
assert.match(gsSrc, /addItem\('Thêm đồ án'/);
assert.match(gsSrc, /addItem\('Thêm ĐCCB \/ đính chính'/);
assert.match(read('../apps-script/appsscript.json'), /script\.container\.ui/);
// Tên file HTML sidebar không được trùng SoTayForm.gs; thẻ script đóng phải là </script> thật
assert.ok(!fs.existsSync(new URL('../apps-script/SoTayForm.html', import.meta.url)), 'không còn apps-script/SoTayForm.html');
assert.match(gsSrc, /createTemplateFromFile\('SoTayFormUi'\)/);
assert.doesNotMatch(gsSrc, /createTemplateFromFile\('SoTayForm'\)/);
assert.doesNotMatch(gsSrc, /SoTayForm\.html/);
{
  const open = (html.match(/<script\b/gi) || []).length;
  const close = (html.match(/<\/script\s*>/gi) || []).length;
  assert.ok(open >= 1, 'HTML có thẻ script');
  assert.equal(close, open, 'số </script> phải bằng số <script');
  const escaped = '<' + '\\' + '/script>';
  assert.ok(!html.split(/\r?\n/).some((l) => l.trim() === escaped), 'không có dòng </script> bị escape');
}
const code = read('../apps-script/Code.gs');
assert.match(code, /\(\\\/\[0-9\]\{1,4\}\)\?\$\/\.test\(id\)/);
assert.match(code, /"HieuLuc": \["hieuLuc", 120\]/);
assert.match(code, /typeof soTayInsertOrdered_ === "function"/);
assert.match(read('../api/gee.js'), /SOTAY_ROW_RE = \/\^\[A-Za-z0-9\]\[A-Za-z0-9\._-\]\{0,79\}\(\\\/\[0-9\]\{1,4\}\)\?\$\//);

// 12. Web: nút Admin, form, SHELL_V ba nơi
const idx = read('../public/index.html');
assert.match(idx, /id="btnCatalogSheetAdd"[^>]*hidden/);
const ct = read('../public/js/catalogTable.js');
assert.match(ct, /sheetAddBtn\.hidden = !\(planOnly && isAdmin\(\)\)/);
assert.match(ct, /if \(!isAdmin\(\)\) throw new Error\('Chỉ Admin/);
assert.match(ct, /createSoTayAddForm\(\{ getRecords: soTayCodeRecords, save: saveSoTayFormRow/);
assert.match(read('../public/css/style.css'), /\.sotay-add-overlay \{/);
const vs = [read('../public/js/gbaVersion.js').match(/SHELL_V = '(\d{8}[a-z])'/)[1], read('../public/sw.js').match(/const SHELL_V = '(\d{8}[a-z])'/)[1]];
const htmlVs = new Set([...idx.matchAll(/(?:\?v=|purge = ')(20\d{6}[a-z])/g)].map((m) => m[1]));
assert.equal(new Set([...vs, ...htmlVs]).size, 1, 'SHELL_V phải giống nhau ở gbaVersion.js, sw.js, index.html');
assert.ok(read('../package.json').includes('node scripts/test-sotay-codegen.mjs'));

// 13. Chạy thật soTayFormInit / Preview / Save trên sheet giả lập (chèn dòng, không đụng dòng cũ)
const HEAD = ['RowId', 'Ma', 'Ten', 'Cap', 'Phuong', 'QuyetDinh', 'Ngay', 'CapPheDuyet', 'DienTich', 'DanSo', 'DayDu', 'UpdatedAt', 'UpdatedBy', 'HieuLuc'];
function mockSheet(recs) {
  const values = [HEAD.slice()].concat(recs.map((r) => HEAD.map((h) => {
    const k = { RowId: 'rowId', Ma: 'ma', Ten: 'ten', Cap: 'cap', Phuong: 'phuong', QuyetDinh: 'quyetDinh', Ngay: 'ngay', CapPheDuyet: 'capPheDuyet', HieuLuc: 'hieuLuc' }[h];
    return k ? r[k] : '';
  })));
  const fmt = new Map();
  const sheet = {
    values, fmt,
    getLastRow: () => values.length,
    getLastColumn: () => HEAD.length,
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => values.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc)),
        setValues: (v) => { v.forEach((row, i) => row.forEach((x, j) => { values[r - 1 + i][c - 1 + j] = x; })); },
        setNumberFormat: (f) => { fmt.set(r, f); }
      };
    },
    insertRowAfter(n) { values.splice(n, 0, HEAD.map(() => '')); }
  };
  return sheet;
}
function bindMock(sheet) {
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getSheetByName: (n) => (n === 'SoTayQH' ? sheet : null) }), flush() {} };
  ctx.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
  ctx.Utilities = { formatDate: () => '15/12/2026 23:00:00' };
  ctx.Session = { getActiveUser: () => ({ getEmail: () => 'dong@example.com' }), getEffectiveUser: () => ({ getEmail: () => '' }) };
}
const sh = mockSheet(records.map((r) => (r.rowId === 'TH.B.027' ? { ...r, hieuLuc: 'Hết hiệu lực – thay bằng QHPK Khu E' } : r)));
bindMock(sh);
const before = sh.values.map((r) => r.slice());
const init = JSON.parse(JSON.stringify(ctx.soTayFormInit()));
assert.equal(init.plans.length, 583);
assert.ok(init.wards.length > 10 && init.approvers.includes('UBND tỉnh'));
const pv = JSON.parse(JSON.stringify(ctx.soTayFormPreview({ mode: 'plan', cap: 'QHCT', ten: 'x' })));
assert.equal(pv.code, 'TH.C.134');
assert.ok(pv.series.some((s) => s.prefix === 'TH.C' && s.next === 'TH.C.134'));
// đồ án mới
let res = JSON.parse(JSON.stringify(ctx.soTayFormSave({ mode: 'plan', ...good, quyetDinh: 'MOI-1/QĐ' })));
assert.equal(res.ok, true);
assert.equal(res.code, 'TH.C.134');
const lastIdx = sh.values.length - 1;
assert.equal(sh.values[lastIdx][0], 'TH.C.134', 'TH.C.134 nằm sau TH.C.133 (cuối dãy)');
assert.equal(sh.values[lastIdx][13], 'Còn hiệu lực');
assert.equal(sh.values[lastIdx][10], 'FALSE');
assert.equal(sh.values[lastIdx][12], 'dong@example.com');
assert.equal(sh.fmt.get(lastIdx + 1), '@');
// dòng con của đồ án gốc đã hết hiệu lực: chèn ngay sau con cuối
res = JSON.parse(JSON.stringify(ctx.soTayFormSave({ mode: 'child', parent: 'TH.B.027', kind: 'dccb', ten: 'ĐCCB thử', quyetDinh: 'MOI-2/QĐ', ngay: '2026-12-15' })));
assert.equal(res.ok, true);
const nKids = records.filter((r) => r.rowId.startsWith('TH.B.027/')).length;
assert.equal(res.code, 'TH.B.027/' + String(nKids + 1).padStart(2, '0'));
const at = sh.values.findIndex((r) => r[0] === res.code);
assert.equal(sh.values[at - 1][0], nKids ? 'TH.B.027/' + String(nKids).padStart(2, '0') : 'TH.B.027');
assert.equal(sh.values[at][1], 'TH.B.027');
assert.equal(sh.values[at][3], 'ĐCCB');
assert.equal(sh.values[at][13], 'Hết hiệu lực – theo đồ án gốc TH.B.027');
// trùng quyết định: cần xác nhận
res = JSON.parse(JSON.stringify(ctx.soTayFormSave({ mode: 'plan', ...good, quyetDinh: 'MOI-1/QĐ' })));
assert.equal(res.ok, false);
assert.equal(res.needConfirm, true);
res = JSON.parse(JSON.stringify(ctx.soTayFormSave({ mode: 'plan', ...good, quyetDinh: 'MOI-1/QĐ', force: true })));
assert.equal(res.code, 'TH.C.135');
// lỗi nhập: không ghi gì
const lenNow = sh.values.length;
res = JSON.parse(JSON.stringify(ctx.soTayFormSave({ mode: 'plan', cap: 'QHCT' })));
assert.equal(res.ok, false);
assert.equal(sh.values.length, lenNow);
// dòng cũ nguyên vẹn: chỉ có 3 dòng mới, thứ tự dòng cũ không đổi
const survivors = sh.values.filter((r) => !['TH.C.134', 'TH.C.135'].includes(r[0]) && r[0] !== 'TH.B.027/' + String(nKids + 1).padStart(2, '0'));
assert.deepEqual(survivors, before);
assert.equal(sh.values.length, before.length + 3);
// đường ghi của web dùng cùng hàm chèn
const sh2 = mockSheet(records);
bindMock(sh2);
const line = HEAD.map(() => '');
line[0] = 'PD.A.016'; line[1] = 'PD.A.016'; line[3] = 'QHC';
const map = {}; HEAD.forEach((h, i) => { map[h] = i + 1; });
const row2 = ctx.soTayInsertOrdered_(sh2, map, line);
assert.equal(sh2.values[row2 - 1][0], 'PD.A.016');
assert.equal(sh2.values[row2 - 2][0].startsWith('PD.A.0'), true, 'chèn sau dãy PD.A');
console.log('OK mock-sheet');

console.log('OK test-sotay-codegen');
