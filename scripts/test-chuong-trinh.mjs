import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  barePlace, placesOf, rowsForPlace, setChuyenTiepRows, wardProgramHtml, statusLabel
} from '../public/js/chuongTrinhCore.js';

const raw = JSON.parse(fs.readFileSync(new URL('../public/data/chuong-trinh/qd1372-chuyen-tiep.json', import.meta.url), 'utf8'));
const rows = raw.rows;
assert.equal(rows.length, 32);
setChuyenTiepRows(rows);

const facet = fs.readFileSync(new URL('../public/js/facetStore.js', import.meta.url), 'utf8');
const block = facet.slice(facet.indexOf('export const WARD_NAMES'), facet.indexOf('];', facet.indexOf('export const WARD_NAMES')));
const wards = [...block.matchAll(/'([^']+)'/g)].map(hit => hit[1]);
const known = new Set(wards.map(barePlace));

const vinhTu = rows.find(row => row.do_thi_cu.startsWith('Đô thị Vĩnh Tu'));
assert.equal(vinhTu.xa_phuong_moi, '(không xác định)');
assert.equal(vinhTu.trang_thai, 'không rõ');
assert.equal(vinhTu.trang, 'tr.10');

for (const row of rows) {
  assert.ok(['a', 'b', 'c', 'không rõ'].includes(row.trang_thai), row.do_thi_cu);
  assert.equal(typeof row.trang, 'string');
  if (row === vinhTu) continue;
  for (const place of placesOf(row.xa_phuong_moi)) {
    assert.ok(known.has(barePlace(place)), `xã/phường lạ: ${place}`);
  }
}

assert.equal(placesOf('Phú Xuân; Thuận Hóa; Kim Long').length, 3);
assert.equal(placesOf('(không xác định)').length, 0);
const thuy = rowsForPlace('Phường Hương Thủy');
assert.equal(thuy.length, 1);
assert.equal(thuy[0].trang_thai, 'c');
assert.match(thuy[0].muc_tieu, /Tân Lương/);
assert.equal(rowsForPlace('Hương Thủy').length, thuy.length);
const vy = rowsForPlace('Phường Vỹ Dạ');
assert.equal(vy.length, 1);
assert.equal(vy[0].trang_thai, 'a');
assert.match(vy[0].do_thi_cu, /trung tâm/);
const xuan = rowsForPlace('Phú Xuân');
assert.ok(xuan.some(row => row.trang_thai === 'a'));
assert.ok(xuan.some(row => row.trang_thai === 'c' && row.do_thi_cu.startsWith('Quận Phú Xuân')));
assert.equal(rowsForPlace('Chân Mây - Lăng Cô')[0].trang_thai, 'b');
assert.equal(rowsForPlace('(không xác định)').length, 0);
assert.equal(rowsForPlace('Quảng Điền').some(row => row.trang_thai === 'không rõ'), false);
assert.equal(rowsForPlace('').length, 0);

const html = wardProgramHtml('xã phú lộc');
assert.match(html, /CT phát triển đô thị \(chuyển tiếp\)/);
assert.match(html, /hết ý nghĩa/);
assert.match(html, /tr\.8/);
assert.doesNotMatch(html, /tr\. tr\./);
assert.match(wardProgramHtml('Phường Vỹ Dạ'), /còn hiệu lực/);
assert.equal(statusLabel('a'), 'a · còn hiệu lực');
assert.equal(statusLabel('không rõ'), 'không rõ');
assert.equal(statusLabel(''), '—');

const ui = fs.readFileSync(new URL('../public/js/chuongTrinh.js', import.meta.url), 'utf8');
assert.match(ui, /Thiếu Phụ lục 1, 2/);
assert.match(ui, /Khu vực phát triển nhà ở \/ chỉ tiêu m² sàn: chờ Thuyết minh/);
assert.match(ui, /2814\/QĐ-UBND/);
assert.match(ui, /Chuyển tiếp đến khi có CT mới theo NĐ 35\/2026/);
assert.equal(fs.existsSync(new URL('../public/docs/1372-QD-UBND.pdf', import.meta.url)), false);
assert.equal(fs.existsSync(new URL('../public/docs/3474-QD-UBND.pdf', import.meta.url)), false);

console.log('test-chuong-trinh: ok', rows.length);
