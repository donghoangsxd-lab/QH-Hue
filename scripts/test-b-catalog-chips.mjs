// Danh muc do an truc B: cot vua noi dung (khong cat Cap do...), header 1 hang, dia danh cu mau nau do, bieu do 40 phuong/xa.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLegacyWardText, catalogWardLevelStats, planRowsFromSoTay, applySoTaySheetRows } from '../public/js/catalogTableCore.js';
import { WARD_NAMES } from '../public/js/facetStore.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8').split(String.fromCharCode(13)).join('');
const css = read('public/css/style.css');
const js = read('public/js/catalogTable.js');
const pkg = JSON.parse(read('package.json'));

// Dia danh cu
for (const v of ['Quận Thuận Hóa', 'Huyện Phú Lộc', 'Thị xã Hương Thủy', 'Thành phố Huế', 'QUẬN Phú Xuân', 'Phường A, Huyện B']) assert.ok(isLegacyWardText(v), 'cu: ' + v);
for (const v of ['Phường Thuận Hóa', 'Xã Phú Lộc', 'Phường Hương Thủy', '', '—']) assert.ok(!isLegacyWardText(v), 'moi: ' + v);
assert.ok(js.includes('catalog-ward-legacy') && js.includes('Địa danh cũ – cần cập nhật phường/xã mới'), 'tooltip dia danh cu');
assert.match(css, /td\.catalog-ward\.catalog-ward-legacy \{ color: #d2794a !important;/, 'mau nau do');

// Bieu do phuong/xa: dung 40 don vi hien hanh
assert.equal(WARD_NAMES.length, 40);
const base = JSON.parse(read('public/data/qh-so-tay.json')).items;
const rows = planRowsFromSoTay(base, [], {});
const st = catalogWardLevelStats(rows);
assert.equal(st.fullNames.length, 40, 'bieu do co dung 40 phuong/xa');
assert.equal(st.labels.length, 40);
assert.ok(!st.fullNames.some((n) => /quận|huyện|thị xã/i.test(n)), 'khong co Quan/Huyen tren bieu do');
const txt = (r) => ((r.wards || []).length ? r.wards.join(', ') : String(r.ward || ''));
const legacyOnly = rows.filter((r) => !r.orphanDccbGroup && isLegacyWardText(txt(r)) && !(r.wards || []).some((w) => WARD_NAMES.includes(w))).length;
assert.ok(legacyOnly > 0, 'du lieu tinh co dia danh cu');

// Header desktop gon, bo dong thong ke
const hm = css.indexOf('B CATALOG HEADER');
assert.ok(hm >= 0);
const head = css.slice(hm);
assert.match(head, /@media \(min-width: 901px\)/);
assert.match(head, /flex-wrap: nowrap;/);
assert.match(head, /\.catalog-query-stat,[\s\S]*\.catalog-chart-summary,[\s\S]*display: none !important;/, 'bo dong thong ke dai');

// Cot: px vua noi dung
assert.match(css, /catalog-plan-mode td:nth-child\(4\) \{ width: 75px;/, 'Cap do 75px vua QHC 1/10.000');
assert.match(css, /catalog-plan-mode td:nth-child\(3\) \{ width: auto;/, 'Ten lay phan con lai');

assert.ok(pkg.scripts.test.includes('scripts/test-b-catalog-chips.mjs'), 'test chua co trong npm test');
console.log('test-b-catalog-chips: ok; legacyOnly(static) =', legacyOnly);
