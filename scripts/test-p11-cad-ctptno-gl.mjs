/**
 * Regression P11: đồ án nhập CAD/KML không có PMTiles + lớp CTPTNO (#chk_ctptno) trên MapLibre.
 *  - projectImportGl.js: chọn đồ án catalog không có trong tile index (khóa ổn định slug), vẽ ranh + nhãn + lô GeoJSON
 *    + bản vẽ ngành, click ranh mở thông tin đồ án, click lô mở thẻ lô, dựng lại dữ liệu khi ẩn/xóa/đổi cấp.
 *  - wireBoot gắn initProjectImportGl.
 *  - chuongTrinhMap.js: nhánh MapLibre vẽ GL_SRC/GL_LINE/GL_FILL, popup khi click, ẩn khi bỏ tick hoặc rời tab ctkh.
 *
 *   node scripts/test-p11-cad-ctptno-gl.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

const pi = read('public/js/maplibre/projectImportGl.js');
assert.match(pi, /export function coveredByTiles/, 'xác định đồ án đã có PMTiles theo slug');
assert.match(pi, /planKeyOf\(/, 'dùng khóa ổn định planKeyOf khi so với tile index');
assert.match(pi, /export function importedNonTileProjects/);
assert.match(pi, /export function importedOutlineList/);
assert.match(pi, /export function importedLotList/);
assert.match(pi, /projectLotsDrawn\(/, 'lô theo đúng quy tắc projectLotsDrawn của Leaflet');
assert.match(pi, /parcelsOfScheme\(/, 'lô GeoJSON thật từ file đồ án');
assert.match(pi, /PI_LYR\.label/, 'có lớp nhãn đồ án');
assert.match(pi, /openProjectByName/, 'click ranh mở thông tin đồ án');
assert.match(pi, /selectFeature/, 'click lô mở thẻ lô');
assert.match(pi, /isNetOn\(/, 'bản vẽ ngành theo shownProjectNets');
assert.match(pi, /LEVEL_EVENT/, 'dựng lại khi đổi cấp / rời trục');
assert.doesNotMatch(pi, /fake|mock|dummy/i, 'không dùng dữ liệu giả');

const wire = read('public/js/maplibre/wireBoot.js');
assert.match(wire, /initProjectImportGl\(map\)/, 'wireBoot khởi tạo projectImportGl');

const ct = read('public/js/chuongTrinhMap.js');
assert.match(ct, /const GL_SRC = 'ctptno-src';/);
assert.match(ct, /id: GL_LINE, type: 'line'/, 'CTPTNO vẽ viền trên MapLibre như Leaflet (fill: false)');
assert.match(ct, /setHTML\(popupHtml\(row\)\)/, 'click CTPTNO mở popup thông tin như Leaflet');
assert.match(ct, /if \(isGl\(\)\) clearGl\(\);/, 'bỏ tick thì dọn lớp GL');
assert.match(ct, /plan-ctkh/, 'rời tab Chương trình & Đề án thì ẩn lớp');
assert.match(ct, /invest-boundary\.geojson/, 'giữ nguồn ranh trục F của Leaflet');
assert.match(ct, /noxh-plan\.json/, 'giữ nguồn NOXH của Leaflet');
assert.match(ct, /L\.geoJSON\(fc/, 'đường Leaflet cũ vẫn giữ');

// Đối chiếu dữ liệu thật: đồ án QHCT không có tile phải được nhận diện là ứng viên.
const tiles = new Set();
for (const f of ['public/js/qhpkTileIndex.js', 'public/js/qhcTileIndex.js', 'public/js/qhctTileIndex.js']) {
  for (const m of read(f).matchAll(/"slug":"([^"]+)"/g)) tiles.add(m[1]);
}
assert.ok(tiles.size > 100, 'đọc được tile index');
assert.ok(!tiles.has('qhct-don-sam-fef2d27c'), 'QHCT Độn Sầm không có PMTiles → phải do projectImportGl vẽ');

console.log('test-p11-cad-ctptno-gl: OK');
