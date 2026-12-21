// Xuất chỉ tiêu ĐTTM Mức 1: nút «Xuất ĐTTM» Trục A + bảng 4 cột khớp tab Nguon_Web (Excel v3.1).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const mod = await import('../public/js/dttmExport.js');
const { buildDttmRows, dttmToCsv, dttmToTsv, dttmDateVN, DTTM_COLUMNS } = mod;

const EXPECTED = [
  'II.QH.03.01', 'II.QH.03.03', 'II.CT.04.04', 'III.GT.05.04', 'III.GT.05.05', 'III.GT.05.06',
  'III.GT.05.09', 'III.NL.06.02', 'III.TNT.08.01', 'III.CTR.10.01', 'III.ĐM.12.01',
  'IV.GD.14.02', 'IV.VH.17.02', 'V.NS.20.03'
];

// 1) Cột chuẩn + 14 mã đúng thứ tự.
assert.deepEqual(DTTM_COLUMNS, ['Ma_chi_so', 'Gia_tri_hien_trang', 'Mau_so_va_ghi_chu', 'Ngay_cap_nhat']);

const soTay = JSON.parse(read('public/data/qh-so-tay.json')).items;
const schemes = JSON.parse(read('public/data/chuyen-nganh/schemes.json')).schemes;
const dash = JSON.parse(read('public/data/planning-dashboard.json'));
// Danh mục đồ án GIS tối thiểu dựng từ schemes.json (dữ liệu thật trong repo) để test không cần mạng.
const catalog = schemes.map((s) => ({ tenQH: s.name, slug: s.catalogScheme || s.slug, mapid: s.mapid, boundary: { type: 'Polygon', coordinates: [] } }));

const infraRaw = [
  { type: '2-BDX', planChange: 'keep' },
  { type: '2-BDX', planChange: 'relocate' },
  { type: '13-BUS', note: 'Tuyến 03,04; Đặt biển báo' },
  { type: '13-BUS', note: 'Tuyến 04, 06' },
  { type: '13-BUS', note: '' },
  { type: '4-TH', planChange: 'keep' },
  { type: '5-THCS', planChange: 'keep' },
  { type: '3-MN', planChange: 'keep' },
  { type: '8-VH', planChange: 'keep' }
];

const rows = buildDttmRows({ soTayItems: soTay, catalog, schemes, infraRaw, qh756Groups: dash.landUse.qh756.groups, now: new Date('2026-12-21T18:30:00Z') });
assert.equal(rows.length, 14);
assert.deepEqual(rows.map((r) => r.Ma_chi_so), EXPECTED);
// Ngày UTC+7: 18:30Z ngày 21/12 = 01:30 ngày 22/12 giờ VN.
assert.ok(rows.every((r) => r.Ngay_cap_nhat === '22/12/2026'), 'ngày theo UTC+7');
assert.equal(dttmDateVN(new Date('2026-12-21T16:59:00Z')), '21/12/2026');

const by = Object.fromEntries(rows.map((r) => [r.Ma_chi_so, r]));
// II.QH.03.03: tỷ lệ thật, trong [0, 1], ghi rõ tử/mẫu.
const v = by['II.QH.03.03'].Gia_tri_hien_trang;
assert.ok(typeof v === 'number' && v >= 0 && v <= 1, 'II.QH.03.03 là tỷ lệ');
assert.match(by['II.QH.03.03'].Mau_so_va_ghi_chu, /\d+\/\d+ đồ án/);
assert.match(by['II.QH.03.01'].Mau_so_va_ghi_chu, /^Mẫu số: \d+ đồ án/);

// 5 quỹ đất: không bịa số → để trống, ghi nguồn thiếu.
for (const c of ['III.GT.05.09', 'III.NL.06.02', 'III.TNT.08.01', 'III.CTR.10.01', 'III.ĐM.12.01']) {
  assert.equal(by[c].Gia_tri_hien_trang, '', c + ' để trống khi thiếu nguồn');
  assert.match(by[c].Mau_so_va_ghi_chu, /Chưa có số liệu hiện trạng/);
}
// Mẫu số HTXH từ dữ liệu truyền vào; 8 dòng mẫu số không ghi giá trị hiện trạng.
assert.match(by['III.GT.05.04'].Mau_so_va_ghi_chu, /Mẫu số: 1 bãi đỗ xe/);
assert.match(by['III.GT.05.05'].Mau_so_va_ghi_chu, /Mẫu số: 3 tuyến/);
assert.match(by['III.GT.05.06'].Mau_so_va_ghi_chu, /Mẫu số: 3 trạm/);
assert.match(by['IV.GD.14.02'].Mau_so_va_ghi_chu, /Mẫu số: 2 trường phổ thông/);
for (const c of ['II.QH.03.01', 'II.CT.04.04', 'III.GT.05.04', 'III.GT.05.05', 'III.GT.05.06', 'IV.GD.14.02', 'IV.VH.17.02', 'V.NS.20.03']) {
  assert.equal(by[c].Gia_tri_hien_trang, '', c + ' chỉ cung cấp mẫu số');
}
// Không có dữ liệu → trống + ghi chú, không lỗi.
const empty = buildDttmRows({});
assert.equal(empty.length, 14);
assert.ok(empty.every((r) => r.Gia_tri_hien_trang === '' && r.Mau_so_va_ghi_chu));

// 2) CSV UTF-8 BOM, TSV dán được.
const csv = dttmToCsv(rows);
assert.ok(csv.startsWith('\uFEFFMa_chi_so,Gia_tri_hien_trang,Mau_so_va_ghi_chu,Ngay_cap_nhat\r\n'));
const tsv = dttmToTsv(rows).split('\n');
assert.equal(tsv.length, 15);
assert.ok(tsv.every((l) => l.split('\t').length === 4));

// 3) Nút chỉ gắn Trục A, cùng hàng thanh công cụ panel dưới.
const src = read('public/js/dttmExport.js');
const dock = read('public/js/bottomDockAxis.js');
assert.match(src, /host\.dataset\.axis !== 'hanhchinh'/);
assert.match(src, /btn\.textContent = 'Xuất ĐTTM'/);
assert.match(dock, /import \{ mountDttmExportButton \} from '\.\/dttmExport\.js'/);
assert.equal((dock.match(/mountDttmExportButton\(host\)/g) || []).length, 2);
assert.doesNotMatch(src, /https?:\/\//, 'không gọi API ngoài');

// 4) Đăng ký vào npm test.
assert.match(read('package.json'), /node scripts\/test-dttm-export\.mjs/);

console.log('test-dttm-export: OK');
