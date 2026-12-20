import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gapOf, packForUnit, parseDiem, parseHienTrang, scoreUnit, summaryRows, summaryTotal } from '../public/js/theoDoiDoThiCore.js';

const catalog = JSON.parse(fs.readFileSync(new URL('../public/data/theo-doi-do-thi.json', import.meta.url), 'utf8'));
assert.equal(catalog.donVi.length, 40);
assert.equal(catalog.packs.hue.tieuChuan.length, 15);
assert.equal(catalog.packs['2a2'].tieuChuan.length, 23);
assert.equal(catalog.packs['2a3'].tieuChuan.length, 23);
assert.equal(catalog.packs['2b2'].tieuChuan.length, 22);
assert.equal(catalog.packs['2b3'].tieuChuan.length, 22);

const poverty = catalog.packs['2b2'].tieuChuan.find((tc) => tc.id === '2B.I.03');
assert.equal(poverty.kieu, 'le');
assert.ok(Math.abs(gapOf(poverty, 0.02) - 0.005) < 1e-9);
assert.ok(gapOf(poverty, 0.03) < 0);
assert.equal(gapOf(poverty, null), '');

const land = catalog.packs['2b2'].tieuChuan.find((tc) => tc.id === '2B.III.22');
assert.equal(gapOf(land, 40), -10);
assert.equal(gapOf(land, 70), 0);
assert.equal(gapOf(land, 95), -5);

const dens2 = catalog.packs['2a2'].tieuChuan.find((tc) => tc.id === '2A.II.04');
const dens3 = catalog.packs['2a3'].tieuChuan.find((tc) => tc.id === '2A.II.04');
assert.equal(dens2.nguong, 1000);
assert.equal(dens3.nguong, 500);
const aLuoiXa = catalog.donVi.find((u) => u.id === 'x-a-luoi-2');
const densXa = packForUnit(catalog, aLuoiXa).tieuChuan.find((tc) => tc.id === '2B.II.04');
assert.equal(densXa.nguong, 3000);
assert.equal(gapOf(densXa, 3000), 0);
assert.ok(gapOf(densXa, 2999) < 0);
const hoaChau = catalog.donVi.find((u) => u.id === 'p-hoa-chau');
assert.equal(packForUnit(catalog, hoaChau).tieuChuan.find((tc) => tc.id === '2B.II.04').nguong, 6000);
assert.equal(parseHienTrang(catalog.packs['2b2'].tieuChuan.find((tc) => tc.id === '2B.III.36'), 'Thiếu'), 'Thiếu');

assert.equal(parseHienTrang(poverty, '3'), 0.03);
assert.equal(parseDiem(poverty, '4'), 4);
assert.equal(parseDiem(poverty, '4.5'), null);

const empty = scoreUnit(catalog.packs['2b2'], { ht: {}, diem: {} }, 12);
assert.equal(empty.ketLuan, 'Chưa có điểm');
assert.equal(empty.thieu, 0);

const short = scoreUnit(catalog.packs['2b2'], {
  ht: { '2B.I.03': 0.03, '2B.III.36': 'Chưa đạt' },
  diem: { '2B.I.01': 5, '2B.I.02': 6 }
}, 12);
assert.equal(short.ketLuan, 'THIẾU 64.0đ');
assert.ok(short.thieu >= 2);

const hueEmpty = scoreUnit(catalog.packs.hue, { ht: {} }, 12);
assert.equal(hueEmpty.ketLuan, 'Chưa nhập số liệu');

const hueHt = {};
for (const tc of catalog.packs.hue.tieuChuan) {
  if (tc.kieu === 'qual') hueHt[tc.id] = 'Đạt';
  else if (tc.kieu === 'le') hueHt[tc.id] = tc.nguong;
  else hueHt[tc.id] = tc.nguong;
}
const hue12 = scoreUnit(catalog.packs.hue, { ht: hueHt }, 12);
assert.equal(hue12.ketQua, 15);
assert.equal(hue12.ketLuan, 'ĐẠT ĐÔ THỊ LOẠI I');
const hueFail = scoreUnit(catalog.packs.hue, { ht: { ...hueHt, '1.I.01': 'Chưa đạt', '1.I.02': 0, '1.I.06': 'Chưa đạt' } }, 12);
assert.equal(hueFail.ketQua, 12);
assert.equal(hueFail.ketLuan, 'ĐẠT ĐÔ THỊ LOẠI I');
const hue10 = scoreUnit(catalog.packs.hue, { ht: { ...hueHt, '1.I.01': 'Chưa đạt', '1.I.02': 0, '1.I.03': 0, '1.I.06': 'Chưa đạt', '1.II.07': 0 } }, 10);
assert.equal(hue10.ketQua, 10);
assert.equal(hue10.ketLuan, 'ĐẠT ĐÔ THỊ LOẠI I');
const hueMiss = scoreUnit(catalog.packs.hue, { ht: { ...hueHt, '1.I.01': 'Chưa đạt', '1.I.02': 0, '1.I.03': 0, '1.I.06': 'Chưa đạt' } }, 12);
assert.equal(hueMiss.ketQua, 11);
assert.equal(hueMiss.ketLuan, 'THIẾU 1 TC');
assert.equal(hueMiss.thieu, 1);

const rows = summaryRows(catalog, {
  hueMin: 12,
  units: {
    hue: { ht: hueHt },
    'p-kim-long': { ht: { '2B.I.03': 0.03 }, diem: { '2B.I.01': 4 } }
  }
});
assert.equal(rows.length, 40);
assert.equal(rows[0].ketLuan, 'ĐẠT ĐÔ THỊ LOẠI I');
const kim = rows.find((r) => r.id === 'p-kim-long');
assert.equal(kim.thieu, 1);
assert.match(kim.ketLuan, /THIẾU/);
const total = summaryTotal(rows);
assert.ok(total.dat >= 1);
assert.ok(total.thieu >= 1);

const ui = fs.readFileSync(new URL('../public/js/theoDoiDoThiUi.js', import.meta.url), 'utf8');
assert.match(ui, /data-td-unit/);
assert.match(ui, /data-td-back/);
assert.match(ui, /disabled/);
assert.doesNotMatch(ui, /scoreDoThi|scoreXa|scoreHue/);

const api = fs.readFileSync(new URL('../api/gee.js', import.meta.url), 'utf8');
assert.match(api, /action === 'getTheoDoiDoThi'/);
assert.match(api, /action === 'saveTheoDoiDoThi'/);
assert.match(api, /requireAdmin\(req\)/);

console.log('theo doi do thi ok');
