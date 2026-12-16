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

// Xếp theo chữ loại đất đứng đầu tên, trước luật «du lịch» (Dong 16/12/2026 22:02).
const TMDV_DL = 'Đất thương mại dịch vụ (Dịch vụ du lịch)'; // QHPK Phía Bắc trục trung tâm Lăng Cô (2023), 14 lô
const HH_DL = 'Đất sử dụng hỗn hợp (TMDV, căn hộ du lịch, nghỉ dưỡng, khách'; // QHPK Phía Nam trục trung tâm Lăng Cô (2021), 8 lô
for (const p of [
  { s: 'qhp-1-557fea01', l: TMDV_DL, n: 'h_tmdv_hatch' },
  { s: 'qhp-1-557fea01', l: TMDV_DL, n: '' }
]) {
  assert.equal(resolveLotKey(p), '9-TM', JSON.stringify(p));
  const q = resolveLotPaint(p, { images });
  assert.equal(q.key, '9-TM');
  assert.equal(q.patternName, TT16_STYLES['9-TM'].pattern);
  assert.equal(q.solidColor, resolveLotPaint({ l: 'Đất thương mại dịch vụ', n: '' }, { images }).solidColor);
}
for (const n of ['A-HH01', 'D-HH02']) {
  const p = { s: 'qhpk-xay-dung-khu-phia-nam-truc-trung-tam-khu-di-lich-lang-c-41f07169', l: HH_DL, n: HH_DL + ' ' + n + ' – QHPK #1' };
  assert.equal(resolveLotKey(p), 'O-HH', n);
  const q = resolveLotPaint(p, { images });
  assert.equal(q.key, 'O-HH', n);
  assert.equal(q.patternName, TT16_STYLES['O-HH'].pattern, n);
}
assert.equal(landPatternKey('Đất SD hỗn hợp (TMDV, căn hộ du lịch, nghỉ dưỡng)'), 'O-HH');
assert.equal(landPatternKey('Đất TMDV (Dịch vụ du lịch)'), '9-TM');
// Hatch lọc theo loai_dat/l: tên lớp tự do phải nằm trong alias của khóa đích.
assert.ok(loaiDatAliasesForTt16Key('9-TM').some((v) => v.toLowerCase() === TMDV_DL.toLowerCase()));
assert.ok(loaiDatAliasesForTt16Key('O-HH').some((v) => v.toLowerCase() === HH_DL.toLowerCase()));
// Đất du lịch thật và hỗn hợp «kết hợp nhà ở» không đổi.
assert.equal(landPatternKey('Đất du lịch'), 'DL');
assert.equal(landPatternKey('Đất du lịch nghỉ dưỡng thấp tầng'), 'DL');
assert.equal(landPatternKey('Đất thương mại dịch vụ kết hợp nhà ở'), 'O-HH');
assert.equal(landPatternKey('Đất hỗn hợp nhóm nhà ở và dịch vụ'), 'O-HH');
console.log('test-dnn-nong-nghiep: ok');
