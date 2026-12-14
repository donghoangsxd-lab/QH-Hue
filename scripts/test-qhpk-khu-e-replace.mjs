// QHPK Khu E: hồ sơ điều chỉnh 2026 (gisHue mapid 25996, QĐ 3204/QĐ-UBND 28/9/2026) thay bản cũ,
// bản cũ giữ dữ liệu nhưng bị ẩn (supersededSchemes + bi_thay_the trong lớp gộp qhpk_2000).
import assert from 'node:assert/strict';
import fs from 'node:fs';

const NEW = 'qhpk-khu-e-dtm-an-van-duong-2026-bd285cb0';
const OLD = 'qhpk-e-do-thi-moi-an-van-duong-fcef7c2e';
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

const schemes = read('public/data/chuyen-nganh/schemes.json').schemes;
const row = schemes.find((s) => s.mapid === 25996);
assert.ok(row, 'schemes.json thiếu mapid 25996');
assert.equal(row.slug, NEW);
assert.equal(row.level, 'QHPK');
assert.equal(row.decision, '3204/QĐ-UBND');
assert.equal(row.decisionDate, '2026-09-28');
assert.equal(row.authority, 'UBND thành phố Huế');

const { isSupersededScheme, SUPERSEDED_SCHEMES } = await import('../public/js/supersededSchemes.js');
assert.ok(isSupersededScheme(OLD), 'đồ án cũ phải bị đánh dấu thay thế');
assert.equal(SUPERSEDED_SCHEMES[OLD].by, NEW);
assert.ok(!isSupersededScheme(NEW));

const { QHPK_TILE_INDEX } = await import('../public/js/qhpkTileIndex.js');
assert.ok(QHPK_TILE_INDEX.some((r) => r.slug === NEW), 'qhpkTileIndex thiếu đồ án mới');
const { schemesForLevel, allSchemeCatalog } = await import('../public/js/maplibre/planCatalog.js');
const qhpk = schemesForLevel('qhpk').map((r) => r.slug);
assert.ok(qhpk.includes(NEW), 'danh mục MapLibre QHPK thiếu đồ án mới');
assert.ok(!qhpk.includes(OLD), 'danh mục MapLibre QHPK vẫn còn đồ án cũ');
assert.ok(!allSchemeCatalog().some((r) => r.slug === OLD));
const { QHPK_TILE_SCHEMES } = await import('../public/js/qhpkTiles.js');
assert.ok(!QHPK_TILE_SCHEMES.some((r) => r.slug === OLD), 'Leaflet tile vẫn vẽ đồ án cũ');

const { KNOWN_GCS_MERGED } = await import('../public/js/maplibre/manifestPlans.js');
const { DATA_MANIFEST } = await import('../public/js/dataManifest.js');
const merged = KNOWN_GCS_MERGED.qhpk_2000;
assert.match(merged, /^maplibre\/qhpk_2000\.[a-f0-9]{12}\.pmtiles$/);
assert.notEqual(merged, 'maplibre/qhpk_2000.988651d23494.pmtiles', 'manifest vẫn trỏ lớp gộp cũ');
assert.ok(Object.prototype.hasOwnProperty.call(DATA_MANIFEST, merged), 'dataManifest thiếu lớp gộp mới');
assert.ok(fs.readFileSync('scripts/build-data-manifest.mjs', 'utf8').includes(merged), 'build-data-manifest giữ hash cũ');
const pilot = 'qhpk-pilot/' + NEW + '.pmtiles';
assert.ok(DATA_MANIFEST[pilot], 'dataManifest thiếu tile Leaflet');
assert.equal(fs.readFileSync('public/data/' + pilot).subarray(0, 7).toString('ascii'), 'PMTiles');

const cat = read('public/data/qhc-xa/catalog.json').projects.find((p) => p.slug === NEW);
assert.ok(cat && cat.linked && cat.boundary, 'catalog linked thiếu đồ án mới / ranh');
assert.equal(cat.mapid, 25996);
for (const f of Object.values(cat.linkedLots)) {
  assert.ok(fs.existsSync(f), 'thiếu file lô ' + f);
}
assert.ok(cat.tenQH.startsWith('QHPK '), 'tên catalog phải nhận cấp QHPK');

const { parcelsFromCollection } = await import('../public/js/linkedLots.js');
const lots = parcelsFromCollection({ type: 'FeatureCollection', features: [{
  type: 'Feature',
  properties: { phanloai: 'Nhóm nhà ở thấp tầng', chucnangsudungdatmuc2: '1', kyhieulodat: 'OTT.1.01', dientich: '1000' },
  geometry: { type: 'Polygon', coordinates: [[[107.62, 16.47], [107.621, 16.47], [107.621, 16.471], [107.62, 16.47]]] }
}] }, 'QH');
assert.equal(lots[0].layer, 'Nhóm nhà ở thấp tầng', 'phải đọc tên loại đất từ phanloai');
assert.equal(lots[0].lotCode, 'OTT.1.01');

const soTay = read('public/data/qh-so-tay.json').items.find((r) => r.ma === 'TH.B.018');
assert.match(soTay.linkGis, /mapid=25996/);

console.log('test-qhpk-khu-e-replace: OK');
