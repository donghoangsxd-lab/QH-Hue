// QHPK TT phía Đông: lô ở ký hiệu OCT (lớp «N - QH - dat lang xom chinh trang», tile nướng O-LX) → Đất nhóm nhà ở O-NO.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveLotKey, resolveLotPaint, schemeLotCodeRule, schemePatternFilter } from '../public/js/maplibre/symbology.js';
import { landPatternKey } from '../public/js/tt16Symbols.js';
import { lotBannerLandUse } from '../public/js/lotPopup.js';

const DONG = 'qhpk-tt-phia-dong-26123071';
const dong = (ten, extra = {}) => ({ ma_do_an: DONG, loai_dat: 'O-LX', layer_goc: 'N - QH - dat lang xom chinh trang', ten_lo: ten, ...extra });

// Lô OCT và lô cùng lớp không ký hiệu → O-NO, nhãn như phía Nam.
for (const p of [
  dong('N - QH - dat lang xom chinh trang OCT-76 – QHPK TT phía Đông #120'),
  dong('N - QH - dat lang xom chinh trang – QHPK TT phía Đông #44'),
  dong('Đình Giáp Trung Xuân Phú'),
  { s: DONG, l: 'O-LX', n: 'N - QH - dat lang xom chinh trang OCT-10' }
]) {
  assert.equal(resolveLotKey(p), 'O-NO', JSON.stringify(p));
  assert.equal(resolveLotPaint(p).key, 'O-NO', JSON.stringify(p));
  const label = (schemeLotCodeRule(p) || {}).label || lotBannerLandUse({ layer: resolveLotKey(p), name: '', mixLabel: resolveLotKey(p) });
  assert.equal(label, 'Nhóm nhà ở');
}
// Lô khác của phía Đông không đổi.
assert.equal(resolveLotKey({ ma_do_an: DONG, loai_dat: 'O-NO', layer_goc: 'N - QH - dat o MOI', ten_lo: 'N - QH - dat o MOI OM-05' }), 'O-NO');
assert.equal(resolveLotKey({ ma_do_an: DONG, loai_dat: 'DT-TG', layer_goc: 'N - QH - dat di tich', ten_lo: 'Niệm Phật đường Xuân Phú' }), 'DT-TG');

// Đồ án khác có làng xóm thật (kể cả ký hiệu OCT) giữ O-LX.
for (const p of [
  { ma_do_an: 'qhpk-thuy-bieu-3c2fbc98', loai_dat: 'O-LX', layer_goc: 'Đất ở làng xóm chỉnh trang', ten_lo: 'Đất ở làng xóm chỉnh trang OCT1 – QHPK Thủy Biều #29' },
  { ma_do_an: 'qhpk-vy-da-1b5f0ef9', loai_dat: 'O-LX', layer_goc: 'Đất ở nông thôn', ten_lo: 'Đất ở nông thôn OCT-3' },
  { ma_do_an: 'qhpk-an-tay-6d71f2e1', loai_dat: 'O-LX', layer_goc: 'DAT_O_Langxom', ten_lo: 'ONT-2' }
]) assert.equal(resolveLotKey(p), 'O-LX', JSON.stringify(p));
// Quy tắc cũ vẫn chạy.
assert.equal(resolveLotKey({ ma_do_an: 'qhct-xay-dung-khu-vuc-huong-long-af939c14', loai_dat: 'SX-CN', ten_lo: 'SN4.5' }), 'CQ');

// Thống kê / thông tin đồ án đọc su-dung-dat (lớp gốc).
assert.equal(landPatternKey('N - QH - dat lang xom chinh trang', 'OCT-76'), 'O-NO');
assert.equal(landPatternKey('Đất ở làng xóm chỉnh trang', 'OCT1'), 'O-LX');
assert.equal(landPatternKey('DAT_O_Langxom', ''), 'O-LX');

// Hatch: lớp O-NO nhận thêm lô Đông bị đổi, lớp O-LX bỏ các lô đó.
const base = ['==', ['get', 'loai_dat'], 'X'];
const fNo = schemePatternFilter('O-NO', base);
const fLx = schemePatternFilter('O-LX', base);
assert.equal(fNo[0], 'any'); assert.equal(fLx[0], 'all'); assert.equal(fLx[2][0], '!');
assert.deepEqual(schemePatternFilter('1-CV', base), base);
function ev(e, p) {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e;
  const v = x => ev(x, p);
  switch (op) {
    case 'get': return p[a[0]];
    case 'coalesce': for (const x of a) { const r = v(x); if (r != null && r !== '') return r; } return '';
    case 'to-string': return String(v(a[0]) ?? '');
    case 'downcase': return v(a[0]).toLowerCase();
    case '==': return v(a[0]) === v(a[1]);
    case 'in': return v(a[1]).includes(v(a[0]));
    case 'any': return a.some(v);
    case 'all': return a.every(v);
    case '!': return !v(a[0]);
    case 'match': { const x = v(a[0]); for (let i = 1; i < a.length - 1; i += 2) if ((Array.isArray(a[i]) ? a[i] : [a[i]]).includes(x)) return v(a[i + 1]); return v(a[a.length - 1]); }
    default: throw new Error(op);
  }
}
const { loaiDatAliasesForTt16Key } = await import('../public/js/tt16Symbols.js');
const baseOf = k => { const al = loaiDatAliasesForTt16Key(k).map(s => s.toLowerCase()); return al.length ? ['match', ['downcase', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']], al, true, false] : ['==', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], ''], k]; };
const oct = dong('N - QH - dat lang xom chinh trang OCT-76 – QHPK TT phía Đông #120');
const tb = { ma_do_an: 'qhpk-thuy-bieu-3c2fbc98', loai_dat: 'O-LX', layer_goc: 'Đất ở làng xóm chỉnh trang', ten_lo: 'Đất ở làng xóm chỉnh trang OCT1' };
const nam = { ma_do_an: 'qhpk-tt-phia-nam-0f29aa49', loai_dat: 'O-NO', layer_goc: 'HT_DAT_O_Nhomnhao', ten_lo: 'HT_DAT_O_Nhomnhao' };
assert.equal(ev(schemePatternFilter('O-NO', baseOf('O-NO')), oct), true);
assert.equal(ev(schemePatternFilter('O-LX', baseOf('O-LX')), oct), false);
assert.equal(ev(schemePatternFilter('O-LX', baseOf('O-LX')), tb), true);
assert.equal(ev(schemePatternFilter('O-NO', baseOf('O-NO')), tb), false);
assert.equal(ev(schemePatternFilter('O-NO', baseOf('O-NO')), nam), true);

const planning = fs.readFileSync(new URL('../public/js/maplibre/planning.js', import.meta.url), 'utf8');
assert.equal((planning.match(/schemePatternFilter\(/g) || []).length, 2);
const tools = fs.readFileSync(new URL('../public/js/maplibre/lots/tools.js', import.meta.url), 'utf8');
assert.match(tools, /landUse: \(schemeLotCodeRule\(model\.props \|\| \{\}\) \|\| \{\}\)\.label/);
console.log('test-oct-trung-tam-dong: ok');
