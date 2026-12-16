// Hồi quy: cột «Hiện trạng» trong panel thông tin đồ án trống với nhiều đồ án.
// Khi lô đồ án không có HT, panel lấy thống kê HT SDĐ dựng sẵn public/data/ht-sdd-stats.json;
// có HT sẵn thì không ghi đè. Thống kê HT giữ diện tích giao thông theo lô (không lấy phần còn lại của ranh).
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { landUseSummary, LANDUSE_TABLES } from '../public/js/projectReviewCore.js';
import { htStatsForSlug, htStatsLots, hasHtLots } from '../public/js/htSddStats.js';
import { LOT_SCHEME_ALIAS } from '../public/js/lotSchemeAliasMap.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const stats = JSON.parse(read('public/data/ht-sdd-stats.json'));
const schemes = stats.schemes;

// 1) Dữ liệu: đủ đồ án, mỗi mục có diện tích dương và đầu mục thuộc bảng của loại hồ sơ.
assert.ok(Object.keys(schemes).length >= 120, 'thiếu đồ án trong ht-sdd-stats.json');
for (const [slug, e] of Object.entries(schemes)) {
  assert.ok(e.kind === 'QHC' || e.kind === 'QHPK', slug + ': kind');
  assert.ok(e.totalM2 > 0, slug + ': tổng 0');
  const keys = new Set(LANDUSE_TABLES[e.kind].rows.filter(r => r.key).map(r => r.key));
  keys.add('undetermined');
  let sum = 0;
  for (const [k, v] of Object.entries(e.m2)) {
    assert.ok(keys.has(k), slug + ': đầu mục lạ ' + k);
    assert.ok(v > 0, slug + ': diện tích không dương ' + k);
    sum += v;
  }
  assert.ok(Math.abs(sum - e.totalM2) <= Object.keys(e.m2).length, slug + ': tổng lệch');
}

// 2) Hương Xuân (QHC) và Phú Hậu (QHPK, lớp chỉ có mã loại đất) có số liệu.
const hx = schemes['qhc-do-an-quy-hoach-chung-xay-dung-xa-huong-xuan-ce7747f1'];
assert.ok(hx && hx.kind === 'QHC' && hx.m2.nnk_nn > 0, 'Hương Xuân thiếu thống kê');
const ph = schemes['qhpk-phu-hau-phu-hiep-phu-cat-a90b5eea'];
assert.ok(ph && ph.kind === 'QHPK' && ph.m2.o > 0 && ph.m2.gt > 0, 'Phú Hậu: mã loại đất chưa được nhận diện');

// 3) Tra theo slug đồ án, kể cả slug tile khác slug chuyên ngành.
assert.equal(htStatsForSlug(schemes, 'qhc-do-an-quy-hoach-chung-xay-dung-xa-huong-xuan-ce7747f1'), hx);
const aliasHit = Object.entries(LOT_SCHEME_ALIAS).find(([tile, cn]) => schemes[cn] && !schemes[tile]);
if (aliasHit) assert.equal(htStatsForSlug(schemes, aliasHit[0]), schemes[aliasHit[1]], 'alias slug tile');
assert.equal(htStatsForSlug(schemes, 'khong-co'), null);

// 4) Lô tổng hợp: chỉ HT, đầu mục chưa xác định → landKey null.
const lots = htStatsLots({ kind: 'QHPK', m2: { o: 1000, undetermined: 50, gt: 0 } }, 'QHPK');
assert.deepEqual(lots.map(l => [l.phase, l.landKey, l.area]), [['HT', 'o', 1000], ['HT', null, 50]]);
assert.equal(htStatsLots(ph, 'QHC').length, 0, 'không dùng thống kê khác loại bảng');
assert.equal(hasHtLots([{ phase: 'QH' }]), false);
assert.equal(hasHtLots([{ phase: 'QH' }, { phase: 'HT' }]), true);

// 5) Bảng: thống kê HT hiện ở cột Hiện trạng; giao thông giữ diện tích lô dù có ranh.
const sum = landUseSummary(htStatsLots(ph, 'QHPK'), 'QHPK', { boundaryM2: ph.totalM2 * 1.5, htHatch: true, pad: false });
const row = (k) => sum.rows.find(r => r.key === k);
assert.ok(row('o') && row('o').htHa > 0, 'cột Hiện trạng vẫn trống');
assert.equal(row('gt').htHa, Math.round((ph.m2.gt || 0) / 1000) / 10, 'giao thông HT bị thay bằng phần còn lại của ranh');
const plain = landUseSummary([{ phase: 'HT', landKey: 'o', area: 10000 }, { phase: 'HT', landKey: 'gt', area: 1000 }], 'QHPK', { boundaryM2: 20000 });
assert.equal(plain.rows.find(r => r.key === 'gt').htHa, 1, 'mặc định vẫn lấy phần còn lại của ranh cho giao thông');

// 6) Panel chỉ dùng thống kê khi chưa có lô HT.
const pr = read('public/js/projectReview.js');
assert.match(pr, /if \(!hasHtLots\(lots\)\) \{[\s\S]*?htStatsLots\(htStatsForSlug\(schemes, entry\.slug\), kind\)/, 'panel chưa nối thống kê HT SDĐ');
assert.match(pr, /extra\.length && !hasHtLots\(session\.lots\)/, 'không được ghi đè HT đã có');
assert.match(read('scripts/build-ht-sdd-stats.mjs'), /turf\.area/, 'script sinh thống kê');

console.log('test-ht-sdd-stats: ok', Object.keys(schemes).length, 'đồ án');
