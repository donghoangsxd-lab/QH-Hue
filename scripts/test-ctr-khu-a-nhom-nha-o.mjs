// QHPK Khu A - ĐTM An Vân Dương: lô ký hiệu CTR (lớp gốc «Đất ở hỗn hợp») → Nhóm nhà ở O-NO (Dong 15/12/2026).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveLotKey, resolveLotPaint, schemeLotCodeRule, schemePatternFilter } from '../public/js/maplibre/symbology.js';
import { TT16_STYLES, loaiDatAliasesForTt16Key } from '../public/js/tt16Symbols.js';
import { protoLotPopupHtml } from '../public/js/maplibre/lotPopupHtml.js';

const A = 'qhpk-a-6cfacf24';
const ctr = (n, extra = {}) => ({ i: 'DXF-010', s: A, l: 'Đất ở hỗn hợp', n, k: 'D', ph: 'QH', g: '0', ...extra });
const lots = ['CTR1', 'CTR3', 'CTR4', 'CTR12', 'CTR18', 'CTR19'].map((c) => ctr('Đất ở hỗn hợp ' + c + ' – QHPK A #14'));
const lkA = { s: A, l: 'Đất ở liền kề', n: 'Đất ở liền kề LK6 – QHPK A #5' };

for (const p of [...lots, { ma_do_an: A, loai_dat: 'Đất ở hỗn hợp', ten_lo: 'Đất ở hỗn hợp CTR7 – QHPK A #29' }]) {
  assert.equal(resolveLotKey(p), 'O-NO', JSON.stringify(p));
  assert.equal(resolveLotPaint(p).key, 'O-NO', JSON.stringify(p));
  assert.equal(schemeLotCodeRule(p)?.label, 'Nhóm nhà ở', JSON.stringify(p));
}
assert.equal(TT16_STYLES['O-NO'].label, 'Nhóm nhà ở');
// Màu tô = màu Nhóm nhà ở của lô liền kề cùng đồ án.
assert.equal(resolveLotPaint(lots[0]).solidColor, resolveLotPaint(lkA).solidColor);

// Popup: nhãn «Nhóm nhà ở», không còn «hỗn hợp».
const html = protoLotPopupHtml(lots[4], { name: 'QHPK Khu A - ĐTM An Vân Dương', slug: A, level: 'qhpk' });
assert.match(html, /Nhóm nhà ở<\/b>/);

// Lô khác của Khu A không đổi.
assert.equal(resolveLotKey(lkA), 'O-NO');

// QHPK E (cũ): CTR là «Đất làng xóm» → giữ nguyên, không áp quy tắc Khu A.
const e = { s: 'qhpk-e-do-thi-moi-an-van-duong-fcef7c2e', l: 'Đất làng xóm', n: 'Đất làng xóm CTR1 – QHPK E - Đô thị mới An Vân Dương - #1' };
assert.equal(resolveLotKey(e), 'O-LX');
assert.equal(schemeLotCodeRule(e), null);
// Hỗn hợp thật ở đồ án khác giữ O-HH.
const hhOther = { s: 'qhpk-tt-phia-nam-0f29aa49', l: 'Đất ở hỗn hợp', n: 'Đất ở hỗn hợp HH3' };
assert.equal(resolveLotKey(hhOther), 'O-HH');
// Quy tắc cũ vẫn chạy.
assert.equal(resolveLotKey({ ma_do_an: 'qhct-xay-dung-khu-vuc-huong-long-af939c14', loai_dat: 'SX-CN', ten_lo: 'SN4.5' }), 'CQ');
assert.equal(resolveLotKey({ ma_do_an: 'qhpk-tt-phia-dong-26123071', loai_dat: 'O-LX', layer_goc: 'N - QH - dat lang xom chinh trang', ten_lo: 'OCT-76' }), 'O-NO');

// Hatch: lớp O-NO nhận lô CTR Khu A, lớp O-HH bỏ các lô đó; đồ án khác không bị ảnh hưởng.
function ev(e, p) {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e;
  const v = (x) => ev(x, p);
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
const baseOf = (k) => { const al = loaiDatAliasesForTt16Key(k).map((s) => s.toLowerCase()); return ['match', ['downcase', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']], al, true, false]; };
assert.equal(ev(baseOf('O-HH'), { s: A, l: 'O-HH', n: lots[0].n }), true);
assert.equal(ev(schemePatternFilter('O-NO', baseOf('O-NO')), lots[0]), true);
assert.equal(ev(schemePatternFilter('O-HH', baseOf('O-HH')), lots[0]), false);
assert.equal(ev(schemePatternFilter('O-HH', baseOf('O-HH')), hhOther), ev(baseOf('O-HH'), hhOther));
assert.equal(ev(schemePatternFilter('O-NO', baseOf('O-NO')), lkA), ev(baseOf('O-NO'), lkA));
assert.equal(ev(schemePatternFilter('O-LX', baseOf('O-LX')), { ...e, l: 'O-LX' }), true);
assert.equal(ev(schemePatternFilter('O-NO', baseOf('O-NO')), e), false);

const planning = fs.readFileSync(new URL('../public/js/maplibre/planning.js', import.meta.url), 'utf8');
assert.equal((planning.match(/schemePatternFilter\(/g) || []).length, 2);
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.match(pkg.scripts.test, /test-ctr-khu-a-nhom-nha-o\.mjs/);
console.log('test-ctr-khu-a-nhom-nha-o: ok');
