
// Hồi quy 16/12: bấm tên đồ án (nhãn sổ tay «QHPK phường Hương An») → bảng thông tin «—», QCVN «Chưa có lô đất»;
// cây lớp báo «Quy hoạch sử dụng đất: trống»; lớp HT SDĐ phải mặc định tắt.
import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const pf = read('public/js/projectFiles.js');
const pb = read('public/js/projectBrief.js');
const pl = read('public/js/projectLayer.js');
const sb = read('public/js/maplibre/schemeBridgeGl.js');

// 1) Bấm tên đồ án trên MapLibre mở brief theo slug của dòng, rồi theo tenQH catalog.
assert.match(sb, /openBriefForScheme\(slug \|\| idxKey \|\| label\)/, 'bấm tên phải mở brief theo slug (checkbox hoặc slug của dòng), không theo nhãn sổ tay');
assert.match(sb, /const rowSlug = slugAttr \|\| rowSlugByIndex\(box\);/, 'thiếu slug trên checkbox thì lấy slug đồ án của chính dòng');
assert.match(sb, /const name = keyed \|\| cat\?\.tenQH \|\| row\?\.name \|\| wanted;/, 'brief phải dùng tenQH catalog theo khóa ổn định / slug');
assert.match(pf, /export function resolveProjectTenQH/, 'thiếu resolveProjectTenQH');
assert.match(pb, /const project = resolveProjectTenQH\(String\(name \|\| ''\)\.trim\(\)\);/, 'brief phải giải tên hiển thị');

// 2) QCVN: cache lazy (deferred / htOnly) không có lô QH → tải file gốc.
assert.match(pb, /parcelsOfScheme\(name\)/, 'QCVN phải tải file gốc khi cache không có lô QH');

// 3) Cây lớp: QH có tile / lands > 0 thì không báo «trống»; HT có trong catalog chuyên ngành thì bật được.
assert.match(pf, /qhRow\.source = tiled \? 'pmtiles' : 'catalog';/, 'lớp QH phải hiện diện khi có tile hoặc lands');
assert.match(pf, /htRow\.source = 'chuyen-nganh';/, 'lớp HT phải hiện diện khi catalog chuyên ngành có HT SDĐ');

// 4) HT mặc định tắt, người dùng tự bật.
assert.match(pl, /function applyDefaultHtOff\(\)/, 'thiếu mặc định tắt HT');
assert.match(pl, /projects = collectProjects\(\);[\s\S]{0,400}?applyDefaultHtOff\(\);/, 'rebuild phải áp mặc định tắt HT');
assert.match(pl, /if \(g\.key === 'hien-trang'\) \{ if \(on\) htUserOn\.add/, 'bật HT bằng tay phải được ghi nhận');

// Chạy thật resolveProjectTenQH với state giả (không DOM).
const src = pf
  .replace(/^import[\s\S]*?from '[^']+';\r?\n/gm, '')
  .replace(/export /g, '');
const start = pf.indexOf('export function resolveProjectTenQH');
const end = pf.indexOf('\n}', start) + 2;
const fnSrc = pf.slice(start, end).replace('export ', '');
const state = { projectCatalog: [
  { tenQH: 'QHPK Hương An', slug: 'qhpk-huong-an-a1028a1f', tenRutGon: 'Hương An' },
  { tenQH: 'QHPK phường Hương An', slug: 'qhpk-phuong-huong-an-94c99d2d', tenRutGon: 'phường Hương An', legacy: true },
  { tenQH: 'QHPK Hương Xuân', slug: 'qhpk-huong-xuan-c682ec7d', tenRutGon: 'Hương Xuân' }
] };
const display = new Map([['QHPK Hương Xuân', 'QHPK phường Hương Xuân'], ['qhpk-huong-xuan-c682ec7d', 'QHPK phường Hương Xuân']]);
const displayNameForTenQH = (k) => display.get(k) || '';
// Sổ đăng ký khóa ổn định rỗng trong bài này: canonicalTenQH trả '' → resolveProjectTenQH giữ cách giải cũ.
const canonicalTenQH = () => '';
const resolve = new Function('state', 'displayNameForTenQH', 'canonicalTenQH', fnSrc + '; return resolveProjectTenQH;')(state, displayNameForTenQH, canonicalTenQH);
assert.equal(resolve('qhpk-huong-an-a1028a1f'), 'QHPK Hương An', 'slug → tenQH');
assert.equal(resolve('QHPK phường Hương Xuân'), 'QHPK Hương Xuân', 'tên sổ tay → tenQH');
assert.equal(resolve('QHPK Hương Xuân'), 'QHPK Hương Xuân', 'tenQH giữ nguyên');
assert.equal(resolve('QHPK phường Hương An'), 'QHPK phường Hương An', 'tenQH trùng tên sổ tay của đồ án khác: ưu tiên tenQH đúng');
assert.equal(resolve('Không có'), 'Không có');
void src;

console.log('test-qh-sdd-ht-shadow: ok');
