import assert from 'node:assert/strict';
import { TT16_STYLES, landPatternKey, loaiDatAliasesForTt16Key, isSchemeTitleLayer } from '../public/js/tt16Symbols.js';
import { resolveLotKey, resolveLotPaint, remapBakedTourismKey, schemePatternFilter, TOURISM_BAKE_UNMAPPED } from '../public/js/maplibre/symbology.js';
import { lotBannerLandUse } from '../public/js/lotPopup.js';
import { resolveLoaiDat } from './maplibre-data/lib/loai-dat.mjs';
import { remapMergedLotProps } from './lib/remap-merged-loai-dat.mjs';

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

// Tile gộp MapLibre nướng loai_dat=DL (luật «du lịch» lúc dựng); layer_goc còn tên gốc.
const mergedDnn = {
  ma_do_an: HV,
  loai_dat: 'DL',
  layer_goc: LAYER,
  ten_lo: 'DNN.09',
  cap: 'qhpk'
};
assert.equal(remapBakedTourismKey(mergedDnn), 'NN');
assert.equal(resolveLotKey(mergedDnn), 'NN');
{
  const q = resolveLotPaint(mergedDnn, { images });
  assert.equal(q.key, 'NN');
  assert.equal(q.patternName, TT16_STYLES.NN.pattern);
  assert.equal(q.solidColor, resolveLotPaint({ l: 'Đất sản xuất nông nghiệp', n: 'DNN-01' }, { images }).solidColor);
}
assert.equal(lotBannerLandUse({ layer: LAYER, name: 'DNN.09' }), LAYER);
assert.equal(resolveLotKey({
  ma_do_an: HV, loai_dat: 'DL', layer_goc: 'Đất phát triển du lịch sinh thái', ten_lo: 'DL.01'
}), 'DL');
assert.equal(resolveLotKey({
  ma_do_an: 'qhp-1-557fea01', loai_dat: 'DL', layer_goc: TMDV_DL, ten_lo: 'h_tmdv_hatch'
}), '9-TM');
assert.equal(resolveLotKey({
  ma_do_an: 'qhpk-xay-dung-khu-phia-nam-truc-trung-tam-khu-di-lich-lang-c-41f07169',
  loai_dat: 'DL',
  layer_goc: HH_DL,
  ten_lo: 'A-HH01'
}), 'O-HH');

function ev(e, p) {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e;
  const v = (x) => ev(x, p);
  switch (op) {
    case 'get': return p[a[0]];
    case 'coalesce': for (const x of a) { const r = v(x); if (r != null && r !== '') return r; } return '';
    case 'to-string': return String(v(a[0]) ?? '');
    case 'downcase': return String(v(a[0]) ?? '').toLowerCase();
    case '==': return v(a[0]) === v(a[1]);
    case 'in': return v(a[1]).includes(v(a[0]));
    case 'any': return a.some(v);
    case 'all': return a.every(v);
    case '!': return !v(a[0]);
    case 'match': {
      const x = v(a[0]);
      for (let i = 1; i < a.length - 1; i += 2) {
        if ((Array.isArray(a[i]) ? a[i] : [a[i]]).includes(x)) return v(a[i + 1]);
      }
      return v(a[a.length - 1]);
    }
    default: throw new Error(op);
  }
}
const baseOf = (k) => {
  const al = loaiDatAliasesForTt16Key(k).map((s) => s.toLowerCase());
  return ['match', ['downcase', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']], al, true, false];
};
assert.equal(ev(schemePatternFilter('NN', baseOf('NN')), mergedDnn), true);
assert.equal(ev(schemePatternFilter('DL', baseOf('DL')), mergedDnn), false);
assert.equal(ev(schemePatternFilter('DL', baseOf('DL')), {
  ma_do_an: HV, loai_dat: 'DL', layer_goc: 'Đất phát triển du lịch sinh thái', ten_lo: 'DL.01'
}), true);
assert.equal(ev(schemePatternFilter('9-TM', baseOf('9-TM')), {
  ma_do_an: 'qhp-1-557fea01', loai_dat: 'DL', layer_goc: TMDV_DL, ten_lo: 'h_tmdv_hatch'
}), true);
assert.equal(ev(schemePatternFilter('DL', baseOf('DL')), {
  ma_do_an: 'qhp-1-557fea01', loai_dat: 'DL', layer_goc: TMDV_DL, ten_lo: 'h_tmdv_hatch'
}), false);
assert.equal(ev(schemePatternFilter('O-HH', baseOf('O-HH')), {
  ma_do_an: 'qhpk-xay-dung-khu-phia-nam-truc-trung-tam-khu-di-lich-lang-c-41f07169',
  loai_dat: 'DL', layer_goc: HH_DL, ten_lo: 'A-HH01'
}), true);

// Lớp = tên đồ án: không lấy chữ «du lịch» trong tên đồ án làm đất du lịch.
const NGU_HO = 'QH-QHPK Xây dựng Khu du lịch sinh thái Ngũ Hồ';
assert.equal(isSchemeTitleLayer(NGU_HO), true);
assert.equal(landPatternKey(NGU_HO, `${NGU_HO} – QHPK Xây dựng Khu du lịch sinh thái Ngũ Hồ #72`), '');
assert.equal(landPatternKey('QH-QHPK Thủy Biều', 'QH-QHPK Thủy Biều DDL2 – QHPK Thủy Biều #15'), 'DL');
assert.equal(landPatternKey('QH-QHPK Thủy Biều', 'Trung tâm du lịch nghĩ dưỡng'), 'DL');
assert.equal(landPatternKey('Đất dịch vụ du lịch'), 'DL');
const mergedTitle = {
  ma_do_an: 'qhpk-xay-dung-khu-du-lich-sinh-thai-ngu-ho-e2a247d5',
  loai_dat: 'DL',
  layer_goc: NGU_HO,
  ten_lo: `${NGU_HO} – QHPK Xây dựng Khu du lịch sinh thái Ngũ Hồ #72`,
  cap: 'qhpk'
};
assert.equal(remapBakedTourismKey(mergedTitle), TOURISM_BAKE_UNMAPPED);
assert.equal(resolveLotKey(mergedTitle), '');
assert.equal(resolveLotPaint(mergedTitle, { images }).key, '');
assert.equal(resolveLoaiDat({ layer: LAYER, name: 'DNN.09', ma: 'DL', loaiDat: 'DL', cap: 'qhpk' }).code, 'NN');
assert.equal(resolveLoaiDat({ layer: TMDV_DL, name: '', ma: 'DL', loaiDat: 'DL', cap: 'qhpk' }).code, '9-TM');
assert.equal(resolveLoaiDat({ layer: NGU_HO, name: mergedTitle.ten_lo, ma: 'DL', loaiDat: 'DL', cap: 'qhpk' }).known, false);
assert.equal(remapMergedLotProps(mergedDnn).props.loai_dat, 'NN');
assert.equal(remapMergedLotProps({
  loai_dat: 'DL', layer_goc: 'Đất phát triển du lịch sinh thái', ten_lo: 'DL.01', ma_do_an: HV
}).changed, false);
assert.equal(remapMergedLotProps(mergedTitle).props.loai_dat, 'UNKNOWN');
console.log('test-dnn-nong-nghiep: ok');
