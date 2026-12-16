import assert from 'node:assert/strict';
import { TT16_STYLES, landPatternKey, loaiDatAliasesForTt16Key } from '../public/js/tt16Symbols.js';
import { resolveLotKey, resolveLotPaint } from '../public/js/maplibre/symbology.js';

// QHPK Hương Vinh: lô DNN (DNN.01–DNN.16) lớp «Đất nông nghiệp đô thị, kết hợp du lịch sinh thái»
// bị xếp «Khu dịch vụ du lịch» vì cụm «du lịch» khớp luật DL trước NN (Dong 16/12/2026).
const HV = 'qhpk-huong-vinh-b96cb01b';
const LAYER = 'Đất nông nghiệp đô thị, kết hợp du lịch sinh thái';
const images = new Set(Object.keys(TT16_STYLES));
for (const n of ['DNN.09', 'DNN.01', 'DNN.16']) {
  const p = { s: HV, l: LAYER, n, ph: 'QH' };
  assert.equal(resolveLotKey(p), 'NN', n);
  const q = resolveLotPaint(p, { images });
  assert.equal(q.key, 'NN', n);
  assert.equal(q.patternName, TT16_STYLES.NN.pattern, n);
  assert.equal(q.solidColor, resolveLotPaint({ l: 'Đất sản xuất nông nghiệp', n: 'DNN-01' }, { images }).solidColor, n);
}
assert.equal(landPatternKey(LAYER), 'NN');
assert.equal(TT16_STYLES.NN.color, '#00ff00');
// Hatch NN lọc theo loai_dat/l: tên lớp tự do phải nằm trong alias NN.
assert.ok(loaiDatAliasesForTt16Key('NN').some((v) => v.toLowerCase() === LAYER.toLowerCase()));

// Đất du lịch thật ở Hương Vinh và các lô DNN nông nghiệp ở đồ án khác không đổi.
assert.equal(resolveLotKey({ s: HV, l: 'Đất phát triển du lịch sinh thái', n: 'DL.01' }), 'DL');
assert.equal(landPatternKey('Đất dịch vụ du lịch'), 'DL');
assert.equal(landPatternKey('Đất khu dịch vụ du lịch'), 'DL');
assert.equal(resolveLotKey({ s: 'qhpk-huong-chu-f46c7752', l: 'Đất sản xuất nông nghiệp', n: 'Đất sản xuất nông nghiệp DNN-A01 – QHPK Hương Chữ #192' }), 'NN');
assert.equal(landPatternKey('Đất công nghiệp nhẹ, TTCN, chế biến sản phẩm nông nghiệp'), 'SX-CN');

console.log('test-dnn-nong-nghiep: ok');
