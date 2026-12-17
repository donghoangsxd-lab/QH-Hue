import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MIX_NOISE_PCT, presentLandMix, balanceParcelMix, sumLandUses, landUseHint, parcelMixSlices } from '../public/js/planMix.js';
import { lotTypeLabel } from '../public/js/lotPopup.js';
import { landPatternKey, TT16_STYLES, landLabel } from '../public/js/tt16Symbols.js';
import { cadLayerName } from '../public/js/cadLayerNames.js';

assert.equal(MIX_NOISE_PCT, 1);

const edu = presentLandMix([
  { label: 'Đất đào tạo, nghiên cứu', area: 17184, pct: 98.7 },
  { label: 'Đất ở', area: 52, pct: 0.3 },
  { label: 'Đất dịch vụ, thương mại', area: 17, pct: 0.1 },
  { label: 'Đất khác', area: 157, pct: 0.9 }
]);
assert.equal(edu.length, 1);
assert.equal(edu[0].label, 'Đất đào tạo, nghiên cứu');
assert.ok(Math.abs(edu[0].pct - 100) < 1e-9);
assert.equal(edu[0].rawPct, 98.7);
assert.equal(edu[0].area, 17184);

const kept = presentLandMix([
  { label: 'A', area: 600, pct: 60 },
  { label: 'B', area: 390, pct: 39 },
  { label: 'C', area: 10, pct: 1 },
  { label: 'D', area: 9, pct: 0.9 }
]);
assert.deepEqual(kept.map(s => s.label), ['A', 'B', 'C']);
assert.ok(Math.abs(kept.reduce((n, s) => n + s.pct, 0) - 100) < 1e-6);
assert.equal(kept[2].rawPct, 1);
assert.ok(kept[2].pct >= 1);

const noise = presentLandMix([
  { label: 'A', area: 4, pct: 0.4 },
  { label: 'B', area: 5, pct: 0.5 }
]);
assert.equal(noise.length, 2);
assert.ok(Math.abs(noise.reduce((n, s) => n + s.pct, 0) - 100) < 1e-6);
assert.equal(noise[0].rawPct, 0.4);

const total = 1000;
const balanced = balanceParcelMix([
  { key: 'A', label: 'A', area: 600, pct: 60 },
  { key: 'B', label: 'B', area: 8, pct: 0.8 },
  { key: '__none', label: 'Ngoài các vùng chức năng', area: 392, pct: 39.2 }
], total);
assert.equal(balanced.find(s => s.key === 'B'), undefined);
const none = balanced.find(s => s.key === '__none');
assert.equal(none.area, 400);
assert.equal(none.pct, 40);
assert.equal(balanced.find(s => s.key === 'A').pct, 60);
assert.ok(Math.abs(balanced.reduce((n, s) => n + s.area, 0) - total) < 1e-6);
assert.ok(Math.abs(balanced.reduce((n, s) => n + s.pct, 0) - 100) < 1e-6);

const src = fs.readFileSync(new URL('../public/js/planLandStats.js', import.meta.url), 'utf8');
assert.match(src, /parcelMixSlices\(parts, res\?\.area, res\?\.none\?\.area \|\| 0, noneLabel, NONE_COLOR, flags\)/);
assert.match(src, /absorbSmall: true/);
const groupCalls = src.match(/landUseGroupsHtml\(slices, res\.area/g) || [];
assert.equal(groupCalls.length, 4, 'thẻ thửa (QH + QHC), ranh dự án và vùng đo cùng một danh sách');
assert.match(src, /pieHtml\(res, opts\.none, w\.pie, !!opts\.areaQhc, slices\)/);
assert.match(src, /pieHtml\(res, noneLabel, w\.pie, !!opts\.areaQhc, slices\)/);
assert.match(src, /pieHtml\(res, opts\.none, w\.pie, qhc, slices\)/);
assert.match(src, /pieHtml\(res, noneLabel, w\.pie, !!opts\.areaQhc, slices\)/);

const duLich = 'Khu vực phát triển du lịch tập trung';
const parts = [
  { label: duLich, name: duLich, area: 385200 },
  { label: duLich, name: duLich, area: 101200 },
  { label: 'Không gian cây xanh', area: 611900 },
  { label: 'Khác', name: 'Tên riêng', area: 279604 }
];
const merged = sumLandUses(parts);
assert.equal(merged.filter(r => r.label === duLich).length, 1);
const du = merged.find(r => r.label === duLich);
assert.equal(du.area, 385200 + 101200);
const parcel = parts.reduce((n, p) => n + p.area, 0);
const shown = parcelMixSlices(parts, parcel, 0, 'Ngoài các vùng chức năng');
const duSlice = shown.find(s => s.label === duLich);
assert.equal(Math.round(duSlice.pct * 10) / 10, Math.round((du.area / parcel) * 1000) / 10);
assert.equal(Math.round((du.area / parcel) * 1000) / 10, 35.3);
assert.ok(Math.abs(shown.reduce((n, s) => n + s.area, 0) - parcel) < 1e-6);
assert.equal(landUseHint(duLich, [duLich]), duLich);
assert.equal(landUseHint('Khác', ['Khác', 'Tên riêng']), 'Khác — Tên riêng');
assert.match(src, /pls-type-group/);
assert.match(src, /mixEntries\(res, noneLabel\)/);
const tiny = parcelMixSlices(
  [{ label: 'ODT', area: 4, color: '#ffa0ff', key: '' }, { label: 'CKS', area: 996, color: '#ffa0aa', key: '' }],
  1000, 0, 'Ngoài', '#475569', { keepSmall: true }
);
assert.equal(tiny.filter(s => s.label === 'ODT').length, 1);
assert.equal(tiny.find(s => s.label === 'ODT').lots.length, 1);
const folded = parcelMixSlices(
  [{ label: 'ODT', area: 4, color: '#ffa0ff', key: '' }, { label: 'CKS', area: 996, color: '#ffa0aa', key: '' }],
  1000, 0, 'Ngoài'
);
assert.equal(folded.filter(s => s.label === 'ODT').length, 0);
assert.match(src, /key === '__none'/);
assert.match(src, /fmtPct\(s\.pct\)/);
assert.match(src, /s\.rawPct != null \? s\.rawPct : s\.pct/);
assert.match(src, /landStatLabel/);
assert.doesNotMatch(src, /landLabel\(lot\.layer\)/);

// % thửa / đo: tên loại đất = tên trên bản đồ, không gom LAND_RULES
const greenLayer = 'Đất cây xanh sử dụng công cộng';
assert.equal(landLabel(greenLayer), 'Đất công cộng - dịch vụ', 'LAND_RULES vẫn gom sai — không đổi');
assert.equal(lotTypeLabel({ layer: greenLayer }), greenLayer);
assert.equal(landPatternKey(greenLayer), '1-CV');
assert.equal(TT16_STYLES['1-CV'].color, '#66cc00');
assert.equal(lotTypeLabel({ layer: 'DAT_HTXH_CayxanhCC' }), 'Đất cây xanh công cộng');
assert.equal(cadLayerName('QHDD_DAT_HTXH_CayxanhCC'), 'Đất cây xanh công cộng');
assert.notEqual(lotTypeLabel({ layer: greenLayer }), 'Đất công cộng - dịch vụ');

console.log('test-plan-mix ok');
