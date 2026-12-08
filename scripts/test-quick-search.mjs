import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildQuickIndex, searchQuick, foldText } from '../public/js/quickSearchCore.js';

assert.equal(foldText('Phường Hóa Châu'), 'phuong hoa chau');

const wards = ['Phường Hóa Châu', 'Xã Quảng Vinh', 'Phường Thuận Hóa'];
const schemes = JSON.parse(fs.readFileSync(new URL('../public/data/chuyen-nganh/schemes.json', import.meta.url), 'utf8'));
const soTay = JSON.parse(fs.readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8'));
const index = buildQuickIndex({
  wards,
  schemes: Array.isArray(schemes) ? schemes : schemes.schemes || [],
  soTay: Array.isArray(soTay) ? soTay : soTay.items || []
});
assert.ok(index.length > 50);

const one = searchQuick(index, 'hoa chau', { limit: 12 });
assert.ok(one.length >= 1);
assert.ok(one.some((r) => /hoa chau/i.test(foldText(r.label))));

const many = searchQuick(index, 'quy hoach', { limit: 12 });
assert.ok(many.length >= 2);

const empty = searchQuick(index, 'zzzz-not-found-xyz', { limit: 12 });
assert.equal(empty.length, 0);

console.log('test-quick-search: ok', { index: index.length, one: one.length, many: many.length });
