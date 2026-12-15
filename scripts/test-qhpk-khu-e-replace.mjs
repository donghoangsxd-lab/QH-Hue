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

// Danh sách đồ án quy hoạch (bảng danh mục / dashboard trục B): sổ tay TH.B.018 ghép đồ án mới, bấm tên phóng tới ranh mới; bản cũ không còn dòng.
const { planRowsFromSoTay } = await import('../public/js/catalogTableCore.js');
const { enrichCatalogWithSchemes } = await import('../public/js/soTayMatch.js');
const { mergeLinkedProjects } = await import('../public/js/linkedLots.js');
const oldEntry = { tenQH: 'QHPK E - Đô thị mới An Vân Dương -', slug: OLD, dir: true, lands: 175, boundary: cat.boundary, bbox: cat.bbox, wards: cat.wards };
const linked = read('public/data/qhc-xa/catalog.json').projects;
const catalog = enrichCatalogWithSchemes(mergeLinkedProjects([oldEntry], linked).filter((p) => !isSupersededScheme(p.slug)), schemes);
const allItems = read('public/data/qh-so-tay.json').items;
for (const items of [allItems, allItems.map((i) => (i.ma === 'TH.B.018' ? { ...i, linkGis: '' } : i))]) {
  const rows = planRowsFromSoTay(items, catalog, {});
  const r = rows.find((x) => x.id === 'TH.B.018');
  assert.ok(r && r.matched, 'TH.B.018 phải ghép catalog');
  assert.equal(r.slug, NEW);
  assert.equal(r.zoomKey, cat.tenQH, 'bấm tên phải phóng tới ranh đồ án mới');
  assert.ok(r.hasBoundary);
  assert.equal(r.quyetDinh, '3204/QĐ-UBND');
  assert.equal(r.ngay, '28/09/2026');
  assert.equal(r.htLayers, 1);
  assert.ok(!rows.some((x) => x.slug === OLD), 'bản cũ không được hiện như đồ án hiện hành');
}
// --- Việc 1: «Công nghệ số tập trung» mượn màu/hoa văn đất công nghiệp (Dong duyệt 14/12/2026), giữ tên
{
  const sym = await import('../public/js/tt16Symbols.js');
  assert.equal(sym.landPatternKey('Công nghệ số tập trung'), 'SX-CN');
  assert.equal(sym.landAliasName('Công nghệ số tập trung'), 'Công nghệ số tập trung');
  assert.equal(sym.landPatternKey('Đất khu công nghệ cao'), 'SX-CN', 'alias cũ không đổi');
}
// --- Việc 3: qhpk-overlaps.json có Khu E mới, không còn Khu E cũ / bản legacy
{
  const pairs = read('public/data/qhpk-overlaps.json').pairs;
  const OLD_LEGACY = 'qhpk-khu-e-dtm-an-van-duong-5a5a9f9b';
  assert.ok(!pairs.some((p) => [p.winner.slug, p.loser.slug].some((x) => x === OLD || x === OLD_LEGACY)), 'còn Khu E cũ trong overlaps');
  const mine = pairs.filter((p) => p.winner.slug === NEW || p.loser.slug === NEW);
  assert.ok(mine.length >= 3, 'Khu E mới phải có vùng chồng ranh');
  assert.ok(mine.every((p) => p.winner.slug === NEW), 'Khu E mới (28/9/2026) thắng các đồ án cũ hơn');
}
// --- QHCT TĐC Thủy Vân GĐ2 là đồ án con của QHPK Khu E (Dong xác nhận 15/12/2026): cha = Khu E mới ở mọi nơi
{
  const QS = 'qhct-tdc-thuy-van-giai-doan-2-khu-e-33b92316';
  const rows = [
    ...read('public/data/chuyen-nganh/schemes.json').schemes,
    ...read('scripts/qhct-500-schemes.json'),
    ...read('scripts/qhc-nam-dong-schemes.json')
  ].filter((r) => r.slug === QS);
  assert.equal(rows.length, 3);
  rows.forEach((r) => {
    assert.equal(r.parent, NEW, 'cha của QHCT TĐC Thủy Vân GĐ2 phải là Khu E 2026');
    assert.deepEqual(r.overrides, [NEW]);
  });
  const rel = read('public/data/chuyen-nganh/index.json').relations.find((r) => r.scheme === QS);
  assert.deepEqual(rel && rel.overrides, [NEW], 'chuyen-nganh/index.json relations');
  const parents = read('public/data/htkt/synth.json').qhpkHook.parents;
  assert.ok(parents.includes(NEW) && !parents.includes(OLD), 'htkt/synth.json qhpkHook.parents');
}
console.log('test-qhpk-khu-e-replace: OK');
