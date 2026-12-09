/**
 * Audit hoa văn TT16 MapLibre vs Leaflet/TILES — không đoán.
 * node scripts/test-maplibre-tt16-patterns.mjs
 */
import assert from 'node:assert/strict';
import {
  TT16_STYLES,
  patternDominantAxis,
  TT16_PATTERN_AXIS,
  tt16FillColor,
  tt16HatchColor
} from '../public/js/tt16Symbols.js';
import {
  PATTERN_PIXEL_RATIO,
  PATTERN_FILL_WHITE,
  WHITE_LAYER_COLOR,
  buildTt16PatternAudit,
  imageIdForKey
} from '../public/js/maplibre/tt16PatternsGl.js';

assert.equal(PATTERN_PIXEL_RATIO, 2, 'addImage phải pixelRatio 2');
assert.equal(PATTERN_FILL_WHITE, '#ffffff');
assert.equal(WHITE_LAYER_COLOR, '#ffffee');
assert.equal(imageIdForKey('O-NO'), 'tt16-O-NO');

// Hỗn hợp / nhóm nhà ở: nét dọc theo mẫu TT16 Mục 04 (đã transpose C_HH).
assert.equal(patternDominantAxis('C_HH'), 'v', 'C_HH phải nét dọc');
assert.equal(patternDominantAxis('Nhomnhao'), 'v', 'Nhomnhao phải nét dọc');
assert.equal(patternDominantAxis('Honhop'), 'v', 'Honhop (QHCT) phải nét dọc');
assert.equal(TT16_STYLES['O-HH']?.pattern, 'C_HH');
assert.equal(TT16_STYLES['C-HH']?.pattern, 'C_HH');
assert.equal(TT16_PATTERN_AXIS.C_HH, 'v');

const rows = buildTt16PatternAudit();
assert.ok(rows.length > 40, `thiếu hàng audit (${rows.length})`);

let fail = 0;
for (const r of rows) {
  const fill = tt16FillColor(r.key);
  assert.equal(fill, '#ffffff', `${r.key} nền phải trắng, được ${fill}`);
  const hatch = tt16HatchColor(r.key);
  assert.ok(hatch, `${r.key} thiếu màu nét`);
  // Không tô nền bằng màu hoa văn
  assert.notEqual(fill.toLowerCase(), hatch.toLowerCase(), `${r.key} nền trùng màu nét`);
  if (!r.ok) {
    console.error('lệch', r);
    fail += 1;
  }
}
assert.equal(fail, 0, `${fail} loại đất audit không đạt`);

// Các khóa có kỳ vọng hướng tường minh trong TT16_PATTERN_AXIS
for (const [pat, expect] of Object.entries(TT16_PATTERN_AXIS)) {
  if (expect === 'mixed') continue;
  const got = patternDominantAxis(pat);
  assert.equal(got, expect, `pattern ${pat}: expect ${expect} got ${got}`);
}

console.log(`test-maplibre-tt16-patterns: ok (${rows.length} loại, pixelRatio=${PATTERN_PIXEL_RATIO})`);
