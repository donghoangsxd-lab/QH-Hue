import assert from 'node:assert/strict';
import { parseDecisionText } from '../public/js/decisionPdfCore.js';

const sample = `
ỦY BAN NHÂN DÂN
THÀNH PHỐ HUẾ
Số: 1288/QĐ-UBND
Huế, ngày 5 tháng 3 năm 2024
QUYẾT ĐỊNH
Về việc phê duyệt điều chỉnh cục bộ quy hoạch phân khu phường An Cựu
ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ
Điều 1. Phê duyệt điều chỉnh cục bộ ô đất A.
Điều 2. Tổ chức thực hiện.
`;

const got = parseDecisionText(sample);
assert.equal(got.scanned, false);
assert.equal(got.quyetDinh, '1288/QĐ-UBND');
assert.equal(got.ngay, '05/03/2024');
assert.equal(got.coQuan, 'UBND thành phố Huế');
assert.match(got.tomTat, /điều chỉnh cục bộ quy hoạch phân khu phường An Cựu/i);

const ascii = parseDecisionText('So: 45/QD-UBND ngay 21 thang 1 nam 2025 Ve viec dieu chinh cuc bo khu A UBND thanh pho');
assert.equal(ascii.quyetDinh, '45/QĐ-UBND');
assert.equal(ascii.ngay, '21/01/2025');

const ttg = parseDecisionText('THỦ TƯỚNG CHÍNH PHỦ\nSố: 108/QĐ-TTg\nHà Nội, ngày 26 tháng 01 năm 2024\nVề việc phê duyệt quy hoạch chung');
assert.equal(ttg.quyetDinh, '108/QĐ-TTg');
assert.equal(ttg.coQuan, 'Thủ tướng Chính phủ');
assert.equal(ttg.ngay, '26/01/2024');

const joined = parseDecisionText('ỦY BAN NHÂN DÂN THÀNH PHỐ HUẾ CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM Số: 1288/QĐ-UBND Huế, ngày 5 tháng 3 năm 2024 QUYẾT ĐỊNH Về việc phê duyệt điều chỉnh cục bộ quy hoạch phân khu phường An Cựu');
assert.equal(joined.quyetDinh, '1288/QĐ-UBND');
assert.equal(joined.ngay, '05/03/2024');
assert.equal(joined.coQuan, 'UBND thành phố Huế');
assert.match(joined.tomTat, /điều chỉnh cục bộ quy hoạch phân khu phường An Cựu/i);

const scan = parseDecisionText('   ');
assert.equal(scan.scanned, true);
assert.equal(scan.quyetDinh, '');
assert.equal(scan.tomTat, '');

console.log('test-decision-pdf: ok');
