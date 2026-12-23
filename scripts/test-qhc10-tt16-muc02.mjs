/**
 * QHC 1/10.000: mọi đồ án (cũ và mới) dùng chung Mục 02 C-* — không rẽ theo slug.
 * Pure-Node; không Playwright.
 */
import assert from 'node:assert/strict';
import {
  MUC04_TO_QHC,
  QHC_FORBIDDEN_MUC04,
  QHC_LEGEND_KEYS,
  LEGEND_SETS,
  isQhc10000Cap,
  toQhcMuc02Key,
  normalizeLoaiDatForCap,
  landPatternKey,
  landPatternKeyForScheme,
  loaiDatAliasesForTt16Key,
  TT16_STYLES
} from '../public/js/tt16Symbols.js';
import { resolveLoaiDat } from './maplibre-data/lib/loai-dat.mjs';
import { resolveLotKey } from '../public/js/maplibre/symbology.js';
import { QHC_10000_PATTERN_ZOOM } from '../public/js/maplibre/planning.js';

assert.ok(QHC_10000_PATTERN_ZOOM === 15, 'hatch QHC10 bật từ z15');

assert.equal(isQhc10000Cap('qhc'), true);
assert.equal(isQhc10000Cap('qhc_10000'), true);
assert.equal(isQhc10000Cap('qhc-trung-tam'), true);
assert.equal(isQhc10000Cap('qhc-do-thi-moi-vinh-hung-8899f27b'), true);
assert.equal(isQhc10000Cap('qhc-xa-moi-tuong-lai-abcdef12'), true);
assert.equal(isQhc10000Cap('qhpk-a-6cfacf24'), false);
assert.equal(isQhc10000Cap('qhct-khu-do-thi-chan-may-cfa632bd'), false);
assert.equal(isQhc10000Cap('qhpk'), false);

assert.equal(toQhcMuc02Key('O-NO'), 'C-DVO');
assert.equal(toQhcMuc02Key('NN'), 'C-NN');
assert.equal(toQhcMuc02Key('CX-CD'), 'C-CXCD');
assert.equal(toQhcMuc02Key('C-DVO'), 'C-DVO');
assert.equal(toQhcMuc02Key('BBC'), 'BBC');
assert.equal(toQhcMuc02Key('9-TM'), 'C-DVCC');
assert.equal(toQhcMuc02Key('1-CV'), 'C-CXDT');

assert.equal(normalizeLoaiDatForCap('O-NO', 'qhc'), 'C-DVO');
assert.equal(normalizeLoaiDatForCap('O-NO', 'qhpk'), 'O-NO');
assert.equal(normalizeLoaiDatForCap('O-NO', 'qhct'), 'O-NO');

assert.equal(landPatternKey('DAT_O_Nhomnhao'), 'O-NO');
assert.equal(landPatternKeyForScheme('qhc-trung-tam', 'DAT_O_Nhomnhao'), 'C-DVO');
assert.equal(landPatternKeyForScheme('qhc-xa-huong-son-442d7813', 'DAT_NN_Nongnghiep'), 'C-NN');
assert.equal(landPatternKeyForScheme('qhpk-vy-da-1b5f0ef9', 'DAT_O_Nhomnhao'), 'O-NO');
assert.equal(
  landPatternKeyForScheme('qhc-do-an-moi-chua-co-trong-repo-deadbeef', 'Đất nhóm nhà ở'),
  'C-DVO'
);

assert.equal(resolveLoaiDat({ layer: 'DAT_O_Nhomnhao', cap: 'qhc' }).code, 'C-DVO');
assert.equal(resolveLoaiDat({ layer: 'DAT_O_Nhomnhao', cap: 'qhpk' }).code, 'O-NO');
assert.equal(resolveLoaiDat({ layer: 'C-HH', cap: 'qhc' }).code, 'C-HH');
assert.equal(resolveLoaiDat({ layer: '30', cap: 'qhc' }).code, 'C-SS');
assert.equal(resolveLoaiDat({ layer: 'BBC', cap: 'qhc' }).code, 'BBC');
assert.equal(resolveLoaiDat({ layer: 'Chưa xác định', cap: 'qhc' }).known, false);
assert.equal(resolveLoaiDat({ layer: 'QH-QHC Quảng Phú', cap: 'qhc' }).known, false);

assert.equal(resolveLotKey({ ma_do_an: 'qhc-chan-may-lang-co-a44cfad0', loai_dat: 'O-NO', cap: 'qhc' }), 'C-DVO');
assert.equal(resolveLotKey({ ma_do_an: 'qhpk-a-6cfacf24', loai_dat: 'O-NO', cap: 'qhpk' }), 'O-NO');

const aliases = loaiDatAliasesForTt16Key('C-DVO');
assert.ok(aliases.map((a) => a.toLowerCase()).includes('o-no'));
assert.ok(aliases.map((a) => a.toLowerCase()).includes('c-dvo'));

for (const k of QHC_LEGEND_KEYS) {
  assert.ok(TT16_STYLES[k] || k === 'BBC', `thiếu style ${k}`);
}
assert.ok(Array.isArray(LEGEND_SETS.QHC.groups) && LEGEND_SETS.QHC.groups.length >= 3);
for (const muc04 of QHC_FORBIDDEN_MUC04) {
  assert.ok(MUC04_TO_QHC[muc04], muc04);
  assert.ok(!String(muc04).startsWith('C-'), muc04);
}

console.log('test-qhc10-tt16-muc02: ok');
