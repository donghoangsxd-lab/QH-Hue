// CB-181: mọi luồng chọn thửa đất trên MapLibre (chuột trái lớp thửa, chuột phải, nhấn giữ,
// menu chuột phải, tìm thửa) mở thẻ thửa đầy đủ #cadParcelCard trong #planInfoSlot (panel trái),
// không popup nổi; nút đóng thẻ thửa / thẻ lô chỉ đóng riêng thẻ đó.
// node scripts/test-parcel-left-panel.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const cg = read('public/js/maplibre/cadastreGl.js');
const cad = read('public/js/cadastreLayer.js');
const panel = read('public/js/maplibre/lots/panel.js');
const css = read('public/css/style.css');
const ctx = read('public/js/mapContext.js');

// Không còn luồng mở thẻ thửa rút gọn #maplibreParcelPanel từ lớp thửa MapLibre.
assert.doesNotMatch(cg, /selectParcelGl\(/, 'cadastreGl không được gọi selectParcelGl (thẻ rút gọn)');
assert.match(cg, /openParcelAt\(/, 'cadastreGl phải mở thẻ thửa đầy đủ qua openParcelAt');

// Chuột phải + nhấn giữ → openParcelCardGl.
assert.match(cg, /openParcelCardGl\(lngLat\);\s*\};\s*map\.getCanvas\(\)\.addEventListener\('contextmenu'/, 'chuột phải → thẻ thửa panel trái');
assert.match(cg, /openParcelCardGl\(lngLat\);\s*\}, LONG_PRESS_MS\)/, 'nhấn giữ → thẻ thửa panel trái');
// Chuột trái lên lớp thửa.
assert.match(cg, /map\.on\('click', \(e\) => \{[\s\S]*?FILL_ID[\s\S]*?openParcelCardGl\(/, 'chuột trái lớp thửa → thẻ thửa panel trái');
assert.match(cg, /shiftKey/, 'Shift+click chọn thửa khi chồng lô');
// Tìm thửa trên MapLibre.
assert.match(cg, /initCadastreSearchMl\(\)/, 'MapLibre gắn ô tìm thửa');
assert.match(cad, /export function initCadastreSearchMl\(\)/, 'initCadastreSearchMl tồn tại');
assert.match(cad, /btnCadastreFind'\)\?\.addEventListener\('click', findParcel\)/, 'nút Tìm thửa');
// Menu chuột phải «Xem thông tin thửa đất».
assert.match(ctx, /openParcelAt\(latlng, targetMap, \{ revealPlan: true \}\)/, 'menu chuột phải mở thửa');

// MapLibre luôn dùng thẻ #cadParcelCard (có tab quy hoạch), không popup Leaflet nổi.
assert.match(cad, /const planning = isMlEngine\(\) \|\| !!opts\.revealPlan \|\| isPlanLevel\(getLevel\(\)\);/, 'MapLibre không mở popup nổi');
assert.match(cad, /el\.hidden = false;\s*placeParcelCardInLeftPanelMl\(el\);/, 'thẻ thửa được đưa vào panel trái');
assert.match(cad, /slot\.appendChild\(el\)/, 'thẻ thửa gắn vào #planInfoSlot');
assert.match(cad, /function flyAndOpen\(lat, lng\) \{\s*if \(isMlEngine\(\)\)/, 'tìm thửa trên MapLibre bay tới và mở thẻ');
for (const t of ['qh756', 'qhc25', 'qhc10', 'qhpk', 'qhct']) {
  assert.match(cad, new RegExp("id: '" + t + "'"), 'tab ' + t);
}

// Đóng riêng từng thẻ.
assert.match(cad, /releaseParcelCardSlotMl\(card\)/, 'đóng thẻ thửa giữ thẻ lô nếu còn mở');
assert.match(cad, /if \(e\.target\.closest\('\.cad-card-x'\)\) \{ closeParcel\(\); return; \}/, 'nút × thẻ thửa chỉ đóng thẻ thửa');
assert.match(panel, /cadParcelCard/, 'đóng thẻ lô không ẩn thẻ thửa đang mở');
const lots = read('public/js/maplibre/lots/index.js');
const closeFn = lots.slice(lots.indexOf('const onPanelClose = () => {'), lots.indexOf('const host = ensureLotPanelHost'));
assert.doesNotMatch(closeFn, /cadParcelCard|closeParcel|Parcel/, 'nút đóng thẻ lô không đóng thẻ thửa');

// Xếp chồng: lô trên, thửa dưới.
assert.match(css, /#planInfoSlot > #cadParcelCard \{ order: 3; \}/, 'thẻ thửa xếp dưới thẻ lô / ĐCCB');

// SHELL_V khớp.
const gv = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)[1];
const sw = read('public/sw.js').match(/SHELL_V = '([^']+)'/)[1];
const html = read('public/index.html');
assert.equal(sw, gv, 'sw.js SHELL_V');
assert.ok(html.includes('SHELL_V ' + gv), 'index.html ghi chú SHELL_V');
assert.ok(html.includes('css/style.css?v=' + gv), 'index.html css v');
assert.ok(html.includes('js/app.js?v=' + gv), 'index.html app v');

console.log('test-parcel-left-panel: OK (SHELL_V ' + gv + ')');
