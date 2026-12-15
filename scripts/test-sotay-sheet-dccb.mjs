
import assert from 'assert';
import { readFileSync } from 'fs';
import { applySoTaySheetRows } from '../public/js/catalogTableCore.js';

const soTay = JSON.parse(readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8')).items;

function parseCsv(t) {
  const out = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); out.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); out.push(row); }
  return out;
}
const cam = (h) => h[0].toLowerCase() + h.slice(1);
function csvRows(text) {
  const rows = parseCsv(text.replace(/^\uFEFF/, ''));
  const H = rows[0];
  return rows.slice(1).filter((r) => r.some((x) => x !== '')).map((r) => Object.fromEntries(H.map((h, k) => [cam(h), r[k] ?? ''])));
}

// 1) 277 dòng con «<gốc>/<nn>» đang có trên Sheet khớp đúng con hiện có: hiển thị không đổi, không nhân đôi.
const sheetPath = process.env.SOTAY_SHEET_CSV;
if (sheetPath) {
  const live = csvRows(readFileSync(sheetPath, 'utf8'));
  const parentsOnly = live.filter((r) => !String(r.rowId).includes('/'));
  const before = applySoTaySheetRows(soTay, parentsOnly);
  const after = applySoTaySheetRows(soTay, live);
  assert.equal(after.length, before.length, 'không sinh đồ án mới từ dòng con');
  assert.equal(JSON.stringify(after), JSON.stringify(before), 'dòng con slash hiện có không đổi dữ liệu');
  const kids = after.reduce((s, x) => s + (x.children || []).length, 0);
  assert.equal(kids, soTay.reduce((s, x) => s + (x.children || []).length, 0));
  console.log('live sheet ok:', after.length, 'đồ án,', kids, 'dòng con');
}

const base = [
  { ma: 'PD.A.001', ten: 'QHC Phong Điền', cap: 'QHC', children: [
    { id: 'PD.A.001.01', loaiDong: 'dccb', ten: 'ĐCCB 1', quyetDinh: '1/QĐ', ngay: '01/01/2020', coQuan: 'UBND tỉnh', dienTichText: '', danSo: '', ghiChu: '' },
    { id: 'PD.A.001.02', loaiDong: 'dinh_chinh', ten: 'Đính chính 2', quyetDinh: '2/QĐ', ngay: '01/01/2021', coQuan: 'UBND tỉnh', dienTichText: '', danSo: '', ghiChu: '' }
  ] },
  { ma: 'TH.B.019', ten: 'QHPK Khu A', cap: 'QHPK', children: [] }
];

// 2) Thêm ĐCCB mới bằng RowId slash → nằm dưới đồ án gốc, không thành đồ án mới.
let out = applySoTaySheetRows(base, [{ rowId: 'PD.A.001/03', ma: 'PD.A.001', ten: 'ĐCCB thử', cap: 'ĐCCB', quyetDinh: '9/QĐ-UBND', ngay: '02/02/2026', capPheDuyet: 'UBND TPTW', dienTich: '1,50' }]);
assert.equal(out.length, 2);
let pd = out.find((x) => x.ma === 'PD.A.001');
assert.deepEqual(pd.children.map((c) => c.id), ['PD.A.001.01', 'PD.A.001.02', 'PD.A.001.03']);
assert.equal(pd.children[2].ten, 'ĐCCB thử');
assert.equal(pd.children[2].coQuan, 'UBND TPTW');
assert.equal(pd.children[2].dienTichText, '1,50');
assert.equal(pd.children[2].loaiDong, 'dccb');
assert.equal(pd.ten, 'QHC Phong Điền', 'đồ án gốc không bị ghi đè');

// 3) Sửa con có sẵn qua dòng slash; ô trống không dayDu thì giữ nguyên.
out = applySoTaySheetRows(base, [{ rowId: 'PD.A.001/02', ma: 'PD.A.001', ten: '', cap: 'Đính chính', quyetDinh: '22/QĐ', dayDu: 'FALSE' }]);
pd = out.find((x) => x.ma === 'PD.A.001');
assert.equal(pd.children.length, 2);
assert.equal(pd.children[1].quyetDinh, '22/QĐ');
assert.equal(pd.children[1].ten, 'Đính chính 2');
assert.equal(pd.children[1].loaiDong, 'dinh_chinh');

// 4) RowId dạng chấm + Cap ĐCCB + Ma là đồ án gốc → cũng là con (không tạo đồ án mới).
out = applySoTaySheetRows(base, [{ rowId: 'TH.B.019.01', ma: 'TH.B.019', ten: 'ĐCCB chấm', cap: 'Điều chỉnh cục bộ' }]);
assert.equal(out.length, 2);
assert.deepEqual(out.find((x) => x.ma === 'TH.B.019').children.map((c) => [c.id, c.ten, c.loaiDong]), [['TH.B.019.01', 'ĐCCB chấm', 'dccb']]);

// 5) RowId ghi trùng mã gốc nhưng Cap ĐCCB → con mới, gốc giữ nguyên.
out = applySoTaySheetRows(base, [{ rowId: 'TH.B.019', ma: 'TH.B.019', ten: 'ĐCCB trùng mã', cap: 'ĐCCB' }]);
assert.equal(out.length, 2);
const tb = out.find((x) => x.ma === 'TH.B.019');
assert.equal(tb.ten, 'QHPK Khu A');
assert.equal(tb.children.length, 1);

// 6) Đồ án gốc lạ → bỏ qua, không tạo đồ án.
const warns = [];
const origWarn = console.warn;
console.warn = (...a) => warns.push(a.join(' '));
out = applySoTaySheetRows(base, [{ rowId: 'ZZ.Z.999/01', ma: 'ZZ.Z.999', ten: 'Mồ côi', cap: 'ĐCCB' }]);
console.warn = origWarn;
assert.equal(out.length, 2);
assert.equal(warns.length, 1);

// 7) Chèn nn nhỏ hơn → xếp theo nn như thứ tự bảng.
out = applySoTaySheetRows(base, [{ rowId: 'PD.A.001/04', ma: 'PD.A.001', ten: 'bốn', cap: 'ĐCCB' }]);
assert.deepEqual(out.find((x) => x.ma === 'PD.A.001').children.map((c) => c.id), ['PD.A.001.01', 'PD.A.001.02', 'PD.A.001.04']);

// 8) Dòng đồ án mới bình thường vẫn tạo đồ án.
out = applySoTaySheetRows(base, [{ rowId: 'XX.C.001', ma: 'XX.C.001', ten: 'Mới', cap: 'QHCT' }]);
assert.equal(out.length, 3);

console.log('test-sotay-sheet-dccb ok');
