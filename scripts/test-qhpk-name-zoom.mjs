
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isQhpkTileFile, registerQhpkTileAlias, qhpkTileLotsDefault } from '../public/js/qhpkTiles.js';

// Tên panel lấy từ schemes.json khác tên tile: nhận ra theo slug đã đăng ký.
const cases = [
  ['QHPK Khu B - ĐTM An Vân Dương', 'qhpk-dieu-chinh-quy-hoach-phan-khu-khu-b-thuoc-khu-do-thi-mo-943a92bb'],
  ['QHPK Hương Sơ - An Hòa', 'qhpk-dieu-chinh-quy-hoach-phan-khu-khu-vuc-phuong-huong-so-v-e6020b93'],
  ['QHPK Khu đô thị phía Bắc An Hòa - Hương Sơ - Hương Vinh', 'qhpk-khu-do-thi-phia-bac-phuong-an-hoa-huong-so-huong-vinh-3e6ba744'],
  ['QHPK Khu phi thue quan SG-CM', 'qhpk-khu-phi-thue-quan-sg-cm-489d181a']
];
for (const [name, slug] of cases) {
  registerQhpkTileAlias(name, slug);
  assert.equal(isQhpkTileFile(name), true, name + ' phải nhận là đồ án có tile');
  assert.equal(qhpkTileLotsDefault(name, ''), true, name + ' phải bật sẵn khi mở tab QHPK');
}
assert.equal(isQhpkTileFile('QHPK không tồn tại xyz'), false);

const layer = fs.readFileSync(new URL('../public/js/projectLayer.js', import.meta.url), 'utf8');
assert.match(layer, /registerQhpkTileAlias\(labeled\.tenQH, p\.slug\)/);

// Bấm tên đồ án: zoom + highlight ranh ngay, lọc đồ án theo lô gộp (không lặp từng đồ án).
const bridge = fs.readFileSync(new URL('../public/js/maplibre/schemeBridgeGl.js', import.meta.url), 'utf8');
const click = bridge.slice(bridge.indexOf('function onAxisClick'));
assert.ok(click.indexOf('zoomToSlug(slug, label)') > 0 && click.indexOf('zoomToSlug(slug, label)') < click.indexOf('setTimeout('), 'zoom phải chạy trước phần việc sau');
assert.match(click, /highlightSchemeRanh\(slug, label\)/);
assert.match(bridge, /ranhOutlineFeatures\([^\n]*'full'\)/);
const lots = bridge.slice(bridge.indexOf('export function setSchemeLotsGl'), bridge.indexOf('export function selectedSchemeSlug'));
assert.doesNotMatch(lots, /for \(const s of peers\) \{\s*if \(s\.slug === slug\) info\.setSchemeVisible/);
assert.match(lots, /info\.setSchemesVisible\(wantOn, true\)/);
console.log('test-qhpk-name-zoom: ok');
