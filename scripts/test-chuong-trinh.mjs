import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  barePlace, placesOf, rowsForPlace, setChuyenTiepRows, wardProgramHtml, statusLabel
} from '../public/js/chuongTrinhCore.js';

const raw = JSON.parse(fs.readFileSync(new URL('../public/data/chuong-trinh/qd1372-chuyen-tiep.json', import.meta.url), 'utf8'));
const rows = raw.rows;
assert.ok(rows.length >= 30, 'thiếu dòng chuyển tiếp');
setChuyenTiepRows(rows);

const facet = fs.readFileSync(new URL('../public/js/facetStore.js', import.meta.url), 'utf8');
const block = facet.slice(facet.indexOf('export const WARD_NAMES'), facet.indexOf('];', facet.indexOf('export const WARD_NAMES')));
const wards = [...block.matchAll(/'([^']+)'/g)].map(hit => hit[1]);
const known = new Set(wards.map(barePlace));
known.add(barePlace('Thành phố Huế'));

for (const row of rows) {
  assert.ok(['', 'a', 'b', 'c'].includes(row.trang_thai), row.do_thi_cu);
  assert.equal(typeof row.trang, 'number');
  for (const place of placesOf(row.xa_phuong_moi)) {
    assert.ok(known.has(barePlace(place)), `xã/phường lạ: ${place}`);
  }
}

assert.equal(placesOf('Phường Thanh Thủy; Phường Hương Thủy; Phường Phú Bài').length, 3);
const thuy = rowsForPlace('Phường Hương Thủy');
assert.ok(thuy.some(row => row.trang_thai === 'a' && row.do_thi_cu === 'Đô thị Hương Thủy'));
assert.ok(thuy.some(row => row.muc_tieu.includes('Tân Lương')));
assert.equal(rowsForPlace('Hương Thủy').length, thuy.length);
assert.equal(rowsForPlace('Phường Vỹ Dạ').length, 0);
assert.ok(rowsForPlace('Thành phố Huế').some(row => row.trang_thai === 'c'));
assert.equal(rowsForPlace('').length, 0);

const html = wardProgramHtml('xã phú lộc');
assert.match(html, /CT phát triển đô thị \(chuyển tiếp\)/);
assert.match(html, /còn một phần/);
assert.equal(wardProgramHtml('Phường Vỹ Dạ'), '');
assert.equal(statusLabel('a'), 'a · còn hiệu lực');
assert.equal(statusLabel(''), '—');

const ui = fs.readFileSync(new URL('../public/js/chuongTrinh.js', import.meta.url), 'utf8');
assert.match(ui, /Thiếu Phụ lục 1, 2/);
assert.match(ui, /Khu vực phát triển nhà ở \/ chỉ tiêu m² sàn: chờ Thuyết minh/);
assert.match(ui, /2814\/QĐ-UBND/);
assert.match(ui, /Chuyển tiếp đến khi có CT mới theo NĐ 35\/2026/);
assert.equal(fs.existsSync(new URL('../public/docs/1372-QD-UBND.pdf', import.meta.url)), false);
assert.equal(fs.existsSync(new URL('../public/docs/3474-QD-UBND.pdf', import.meta.url)), false);

console.log('test-chuong-trinh: ok', rows.length);
