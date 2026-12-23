/**
 * Hồi quy: bật/tắt lớp con trong cây đồ án trên MapLibre.
 * 1) Bỏ tick «Quy hoạch sử dụng đất» → lọc lô theo ma_do_an (không để lô PMTiles còn hiện).
 * 2) Tick Giao thông / HTKT catalog GCS → vẽ GeoJSON qua htktGisGl (không chỉ giữ cờ).
 * 3) Tim đường: source id không trùng URL GCS; bó vỉa ≠ hè xanh; cold open ranh mặc định tắt.
 * node scripts/test-plan-layer-toggle-gl.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  schemeLotsWanted,
  schemeRowWanted,
  SDD_QH_KEY,
  RANH_QH_KEY,
  projectLayerWanted,
  ranhSlugIsHidden
} from '../public/js/maplibre/schemeLotsToggle.js';
import {
  assetHrefForHtkt,
  htktGisSourceId,
  htktGisEligible,
  gtRoadRole,
  gtRoadZRank,
  featurePaint,
  htktGisGeomKinds
} from '../public/js/maplibre/htktGisGl.js';
import { withAssetVersion, SHELL_V, GBA_V } from '../public/js/gbaVersion.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

// —— Pure: quyết định hiện lô SDĐ ——
assert.equal(SDD_QH_KEY, 'su-dung-dat');
assert.equal(RANH_QH_KEY, 'ranh-gioi');
assert.equal(schemeLotsWanted(true, false), true, 'tick cha + SDĐ bật → hiện lô');
assert.equal(schemeLotsWanted(true, true), false, 'tick cha + SDĐ tắt → ẩn lô');
assert.equal(schemeLotsWanted(false, false), false, 'bỏ tick cha → ẩn lô');
assert.equal(schemeLotsWanted(false, true), false);

// —— Pure: checkbox cây đồ án ↔ hiddenProjectLayers ——
assert.equal(projectLayerWanted(new Set(), 'A', 'su-dung-dat'), true);
assert.equal(projectLayerWanted(new Set(['A|su-dung-dat']), 'A', 'su-dung-dat'), false);
assert.equal(projectLayerWanted(new Set(['A|ranh-gioi']), 'A', 'ranh-gioi'), false);
assert.equal(projectLayerWanted(new Set(['A|ranh-gioi']), 'A', 'su-dung-dat'), true);

// —— Pure: tick hàng QHPK/QHC/QHCT độc lập ranh-gioi (cold open ranh OFF + SDĐ ON) ——
assert.equal(
  schemeRowWanted(true, { sddHidden: false, ranhHidden: true }),
  true,
  'QHPK: SDĐ ON + ranh OFF → tick hàng checked'
);
assert.equal(
  schemeRowWanted(true, { sddHidden: false, ranhHidden: false }),
  true,
  'QHPK: SDĐ ON + ranh ON → tick hàng checked'
);
assert.equal(
  schemeRowWanted(true, { sddHidden: true, ranhHidden: true }),
  false,
  'SDĐ tắt → tick hàng unchecked'
);
assert.equal(schemeRowWanted(false, { sddHidden: false, ranhHidden: false }), false);

// —— Pure: slug ranh ẩn khi bỏ tick cha hoặc bỏ tick ranh-gioi ——
assert.equal(ranhSlugIsHidden(true, true), false);
assert.equal(ranhSlugIsHidden(true, false), true, 'bỏ tick Ranh giới quy hoạch → ẩn');
assert.equal(ranhSlugIsHidden(false, true), true, 'bỏ tick cha → ẩn');
assert.equal(ranhSlugIsHidden(false, false), true);

// —— Pure: HTKT GIS helpers ——
assert.equal(htktGisSourceId('qhpk:gt:bo-via'), 'htkt-gis-qhpk-gt-bo-via');
assert.equal(assetHrefForHtkt('projects/a/qh-giao-thong.json'), '/gcs/projects/a/qh-giao-thong.json');
assert.equal(assetHrefForHtkt('data/chuyen-nganh/x/gt.geojson'), '/data/chuyen-nganh/x/gt.geojson');
assert.equal(
  htktGisEligible({ id: 'l1', file: 'data/x.geojson', sector: 'giao-thong' }),
  true
);
assert.equal(
  htktGisEligible({ id: 'l2', file: 'data/x.geojson', sector: 'sdd' }),
  false,
  'không vẽ SDĐ qua kênh HTKT'
);
assert.equal(htktGisEligible({ id: 'l3' }), false);

// Vai trò TT16: bó vỉa = lòng (Màu 7), không phải hè xanh (Màu 5).
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Bó vỉa', file: '' }, {}), 'long-duong');
assert.equal(
  gtRoadRole({ sector: 'giao-thong', name: 'Mạng lưới giao thông', file: '' }, {}),
  'tim-duong'
);
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Mặt đường bộ', file: '' }, {}), 'long-duong');
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Hè đường', file: '' }, {}), 'he-duong');
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Mặt cắt', file: '' }, {}), 'mat-cat');
assert.equal(
  gtRoadRole(
    { sector: 'giao-thong', name: 'Chi tiết đường', file: '' },
    { thanhphanduong: 'Bó vỉa' }
  ),
  'long-duong',
  'thuộc tính bó vỉa → Màu 7'
);
assert.equal(
  gtRoadRole(
    { sector: 'giao-thong', name: 'Chi tiết đường', file: '' },
    { thanhphanduong: 'Vỉa hè' }
  ),
  'he-duong',
  'thuộc tính vỉa hè → Màu 5'
);
assert.equal(featurePaint({ sector: 'giao-thong', name: 'Bó vỉa' }, {}).color, '#1a1a1a');
assert.equal(featurePaint({ sector: 'giao-thong', name: 'Mạng lưới giao thông' }, {}).color, '#ff0000');
assert.equal(featurePaint({ sector: 'giao-thong', name: 'Hè đường' }, {}).color, '#0000ff');
assert.ok(
  featurePaint({ sector: 'giao-thong', name: 'Hè đường' }, {}).weight < 1.5,
  'hè đường nét mỏng hơn trước'
);
assert.deepEqual(htktGisGeomKinds({ geomType: 'LineString' }), ['line']);
assert.deepEqual(htktGisGeomKinds({ geomType: 'Polygon' }), ['fill', 'line']);

// —— Pure: z-order tim đường trên cùng ——
assert.ok(gtRoadZRank('tim-duong') > gtRoadZRank('he-duong'), 'tim đường trên hè');
assert.ok(gtRoadZRank('tim-duong') > gtRoadZRank('long-duong'), 'tim đường trên lòng');
assert.ok(gtRoadZRank('he-duong') > gtRoadZRank('long-duong'), 'hè trên lòng');

// —— Root cause Tim đường: URL GCS dài không được cắt trùng source ——
const gcsBase = 'https://storage.googleapis.com/hue-infra-data-us/chuyen-nganh/v1/qhpk-tt-phia-nam-0f29aa49/giao-thong/quy-hoach/';
const srcTim = htktGisSourceId(gcsBase + 'mang-luoi-giao-thong.geojson');
const srcBo = htktGisSourceId(gcsBase + 'bo-via.geojson');
const srcMat = htktGisSourceId(gcsBase + 'mat-duong-bo.geojson');
assert.notEqual(srcTim, srcBo, 'Tim đường ≠ Bó vỉa source');
assert.notEqual(srcTim, srcMat, 'Tim đường ≠ Mặt đường source');
assert.notEqual(srcBo, srcMat, 'Bó vỉa ≠ Mặt đường source');
assert.match(srcTim, /mang-luoi-giao-thong/, 'giữ tên file Tim đường trong id');
assert.match(srcBo, /bo-via/, 'giữ tên file Bó vỉa trong id');

// —— Wiring nguồn ——
const bridge = read('public/js/maplibre/schemeBridgeGl.js');
assert.match(bridge, /schemeLotsWanted/, 'schemeBridge phải dùng schemeLotsWanted');
assert.match(bridge, /syncSchemeLotsVisibility/, 'phải export syncSchemeLotsVisibility');
assert.match(bridge, /syncAllSchemeLotsFromState/, 'cold open đồng bộ lọc lô');
assert.match(bridge, /sddHiddenFor|isLayerHidden/, 'tick cha phải đọc ẩn su-dung-dat');
assert.match(bridge, /syncSchemeLotsVisibility\(slug, true/, 'click ranh tôn trọng SDĐ');

const pf = read('public/js/projectFiles.js');
assert.match(pf, /function qhpkTilesDrawn/, 'projectFiles có qhpkTilesDrawn');
assert.doesNotMatch(
  pf,
  /isLayerHidden\([^)]*['"]ranh-gioi['"]\)/,
  'qhpkTilesDrawn/schemeInteriorOn không gắn ranh-gioi (tick hàng độc lập ranh OFF)'
);
assert.match(pf, /getLevel\(\) === 'qhpk'[\s\S]*?qhpkTileLotsDefault/, 'QHPK lazy → qhpkTilesDrawn');
assert.match(pf, /getLevel\(\) === 'qhc10'[\s\S]*?qhcTileLotsDefault/, 'QHC 1/10.000 parity cùng qhpkTilesDrawn');

const pl = read('public/js/projectLayer.js');
assert.match(pl, /function syncMlSchemeLots/, 'projectLayer phải có syncMlSchemeLots');
assert.match(pl, /g\.key === 'su-dung-dat'\) syncMlSchemeLots/, 'bật/tắt SDĐ gọi sync MapLibre');
assert.match(pl, /syncSchemeLotsVisibility/, 'đồng bộ qua bridge');
assert.match(pl, /function applyDefaultSddOn/, 'cold open: SDĐ mặc định bật');
assert.match(pl, /function applyDefaultRanhOff/, 'cold open: ranh mặc định tắt');
assert.match(pl, /function syncMlRanhLayer/, 'tick ranh-gioi sync MapLibre');
assert.match(pl, /g\.key === 'ranh-gioi'\) syncMlRanhLayer/, 'bật/tắt ranh gọi syncMlRanhLayer');
assert.match(pl, /maplibre\/ranhLayer\.js/, 'dynamic import ranhLayer');
assert.match(pl, /ranhUserOn/, 'giữ tick ranh người dùng qua rebuild');
assert.match(
  pl,
  /Ô tick của QHC \/ QHPK \/ QHCT = đang xem lô, không phải «ranh đang bật»/,
  'schemeRowOn: tick hàng = lô, không phải ranh'
);
assert.match(pl, /if \(p\.level === 'QHPK' && !wardScopeName\(\)\) return schemeInteriorOn/, 'QHPK row → schemeInteriorOn');
assert.match(pl, /qhcTilesLazy\(\) && isQhcTileFile[\s\S]*?schemeInteriorOn/, 'QHC tile lazy row → schemeInteriorOn');
assert.match(
  pl,
  /if \(p\.level === 'QHPK' \|\| p\.level === 'QHCT'\) \{\s*return schemeDetailOpen/,
  'QHCT row → schemeDetailOpen (không gắn ranh-gioi)'
);
// Bật/tắt tick hàng không ép ranh-gioi ON khi đang OFF toàn cục.
assert.match(pl, /setQhpkTileLots\(p\.name, true\)/, 'tick QHPK ON → setQhpkTileLots');
assert.match(pl, /setQhpkTileLots\(p\.name, false\)/, 'tick QHPK OFF → setQhpkTileLots');
assert.doesNotMatch(
  pl,
  /setQhpkTileLots\(p\.name, true\)[\s\S]{0,400}ranh-gioi[\s\S]{0,80}delete/,
  'tick QHPK ON không xóa khóa ranh-gioi (không ép ranh bật lại)'
);

const cn = read('public/js/chuyenNganh.js');
assert.match(cn, /setHtktGisOnMapLibre/, 'chuyenNganh phải gọi htktGisGl');
assert.match(cn, /maplibre\/htktGisGl\.js/, 'import động htktGisGl');
assert.match(cn, /browseState\(\)\?\.axis === 'hatang'/, 'trục C không vẽ GeoJSON chồng CN');
assert.match(cn, /bo\[-_ \]\?via[\s\S]{0,80}long-duong/, 'Leaflet gtRoadRole: bó vỉa → lòng');
assert.doesNotMatch(
  cn,
  /if \(!handled && on\) \{\s*\/\/ Ngành khác trên ML: giữ cờ/,
  'không còn nhánh bỏ trống ngành khác trên MapLibre'
);

const axes = read('public/js/maplibre/axesUi.js');
assert.match(axes, /initHtktGisGl/, 'axesUi phải init htktGisGl');

const htkt = read('public/js/maplibre/htktGisGl.js');
assert.match(htkt, /export async function setHtktGisLayer/);
assert.match(htkt, /raiseHtktStacksByRole/, 'xếp lại z-order sau mỗi lớp GT');
assert.match(htkt, /gtRoadZRank/, 'rank tim đường');
assert.match(htkt, /sanitized\.slice\(-48\)|slice\(-48\)/, 'source id giữ đuôi URL GCS');
assert.match(htkt, /ANCHOR\.labels/, 'lớp HTKT dưới slot labels');
assert.match(htkt, /\/gcs\//, 'URL GCS qua Worker');
assert.match(htkt, /weight: 1\.15/, 'hè đường mỏng');
assert.match(htkt, /map\.on\('click'/, 'click chọn đối tượng HTKT (QHPK/QHC/QHCT)');
assert.match(htkt, /HTKT_HIT_PAD_PX|-hit/, 'hit pad / lớp hit cho nét mỏng');

const ranh = read('public/js/maplibre/ranhLayer.js');
assert.match(ranh, /projectLayerWanted|ranhSlugIsHidden/, 'lọc ranh theo tick ranh-gioi');
assert.match(ranh, /for \(const cap of RANH_CAPS\) groups\[cap\] = false/, 'cold open: tắt nhóm ranh');
assert.doesNotMatch(ranh, /groups\[cap\] = cap === nextCap/, 'không còn auto-bật nhóm tab');

// —— SHELL_V đồng bộ 5 chỗ ——
const v = /export const SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1];
assert.equal(v, '20261223z23', 'SHELL_V phải là 20261223z23');
const sw = /const SHELL_V = '([^']+)'/.exec(read('public/sw.js'))[1];
assert.equal(sw, v, 'sw.js SHELL_V phải khớp');
const html = read('public/index.html');
assert.ok(html.includes('css/style.css?v=' + v), 'style.css?v');
assert.ok(html.includes('js/app.js?v=' + v), 'app.js?v');
assert.ok(html.includes('SHELL_V ' + v), 'chú thích SHELL_V trong index.html');

// —— /gcs/chuyen-nganh phải bust theo SHELL_V (không GBA_V cố định) ——
const gcsRoad = withAssetVersion(
  '/gcs/chuyen-nganh/v1/qhpk-tt-phia-nam-0f29aa49/giao-thong/quy-hoach/mang-luoi-giao-thong.geojson'
);
assert.match(gcsRoad, new RegExp('[?&]v=' + SHELL_V), '/gcs/chuyen-nganh ?v=SHELL_V');
assert.doesNotMatch(gcsRoad, new RegExp('[?&]v=' + GBA_V + '(?:&|$)'), 'không gắn GBA_V cho /gcs/');
const again = withAssetVersion(gcsRoad);
assert.equal(
  new URL(again).searchParams.get('v'),
  SHELL_V,
  'withAssetVersion không nhân đôi/đổi ?v= đã có'
);
const lotRoad = read('public/js/lotRoadAccess.js');
assert.match(lotRoad, /withAssetVersion\(`\/gcs\/\$\{gcs\}`\)/, 'lotRoadAccess GCS qua withAssetVersion');
assert.match(lotRoad, /withAssetVersion\(`\/gcs\/\$\{s\}`\)/, 'lotRoadAccess projects/ qua withAssetVersion');
assert.match(read('public/js/chuyenNganh.js'), /withAssetVersion\(assetHref\(file\)\)/, 'chuyenNganh loadFile');
assert.match(read('public/js/maplibre/htktGisGl.js'), /withAssetVersion\(assetHrefForHtkt\(file\)\)/, 'htktGisGl loadFile');
assert.match(read('public/js/maplibre/gt25GisGl.js'), /withAssetVersion\(assetHref\(file\)\)/, 'gt25GisGl loadLayer');

console.log('test-plan-layer-toggle-gl: OK (SHELL_V ' + v + ')');
