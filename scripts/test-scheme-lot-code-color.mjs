import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TT16_STYLES } from '../public/js/tt16Symbols.js';
import { resolveLotKey, resolveLotPaint, schemeLotCodeRule } from '../public/js/maplibre/symbology.js';

const HL = 'qhct-xay-dung-khu-vuc-huong-long-af939c14';
const CM = 'qhct-khu-do-thi-chan-may-cfa632bd';
const images = new Set(Object.keys(TT16_STYLES));
const paint = (p) => resolveLotPaint(p, { images });

// QHCT 1/2000 Hương Long: lô SN (đất công trình sự nghiệp) mượn màu + hatch đất cơ quan, trụ sở.
// Tile gộp ghi loai_dat = SX-CN (lớp gốc «Đất sân bãi»); tile lẻ ghi l = «Đất sân bãi».
const snMerged = { ma_do_an: HL, loai_dat: 'SX-CN', ten_lo: 'SN4.5', layer_goc: 'Đất sân bãi' };
const snPilot = { s: HL, l: 'Đất sân bãi', n: 'SN4.5' };
for (const p of [snMerged, snPilot, { ma_do_an: HL, loai_dat: 'O-NO', ten_lo: 'SN2.12' }]) {
  assert.equal(resolveLotKey(p), 'CQ', JSON.stringify(p));
  const q = paint(p);
  assert.equal(q.key, 'CQ');
  assert.equal(q.patternName, TT16_STYLES.CQ.pattern);
  assert.equal(q.solidColor, paint({ loai_dat: 'CQ' }).solidColor);
  assert.equal(schemeLotCodeRule(p)?.label, 'Đất công trình sự nghiệp');
}
assert.equal(TT16_STYLES.CQ.color, '#994c00');
assert.equal(TT16_STYLES.CQ.pattern, 'Coquan');
// Lô công nghiệp thật trong Hương Long và lô SN ở đồ án khác không đổi.
assert.equal(resolveLotKey({ ma_do_an: HL, loai_dat: 'SX-CN', ten_lo: 'SX2.1' }), 'SX-CN');
assert.equal(resolveLotKey({ ma_do_an: HL, loai_dat: 'SX-CN', ten_lo: 'Đất sân bãi' }), 'SX-CN');
assert.equal(resolveLotKey({ ma_do_an: 'qhpk-e-do-thi-moi-an-van-duong-fcef7c2e', loai_dat: 'CC-DV', ten_lo: 'Đất trung tâm, công cộng SN1 – QHPK E' }), 'CC-DV');
assert.equal(resolveLotKey({ loai_dat: 'SX-CN', ten_lo: 'SN4.5' }), 'SX-CN');

// QHCT 1/2000 khu đô thị Chân Mây: CX / CXBT → cây xanh 1-CV kể cả khi tile gộp nướng loai_dat = CC-DV.
for (const p of [
  { ma_do_an: CM, loai_dat: 'CC-DV', ten_lo: 'Đất có mục đích công cộng CX-27 – QHCT Khu đô Thị Chân Mây #1597' },
  { ma_do_an: CM, loai_dat: 'CC-DV', ten_lo: 'Đất có mục đích công cộng CXBT-03 – QHCT Khu đô Thị Chân Mây #1365' },
  { s: CM, l: 'Đất có mục đích công cộng', n: 'Đất có mục đích công cộng CX-62 – QHCT Khu đô Thị Chân Mây #907' }
]) {
  assert.equal(resolveLotKey(p), '1-CV', JSON.stringify(p));
  const q = paint(p);
  assert.equal(q.key, '1-CV');
  assert.equal(q.patternName, 'CayxanhCC');
}
assert.equal(TT16_STYLES['1-CV'].color, '#66cc00');
// Lô công cộng thật ở Chân Mây và CX trên CC-DV ở đồ án khác giữ CC-DV.
assert.equal(resolveLotKey({ ma_do_an: CM, loai_dat: 'CC-DV', ten_lo: 'Đất có mục đích công cộng CC-02 – QHCT Khu đô Thị Chân Mây #1' }), 'CC-DV');
assert.equal(resolveLotKey({ ma_do_an: 'qhpk-a-6cfacf24', loai_dat: 'CC-DV', ten_lo: 'CX-3' }), 'CC-DV');

// Thẻ lô dùng nhãn riêng của quy tắc đồ án.
const card = fs.readFileSync(new URL('../public/js/maplibre/lots/card.js', import.meta.url), 'utf8');
assert.match(card, /schemeLotCodeRule\(model\.props \|\| \{\}\)/);

console.log('test-scheme-lot-code-color: ok');