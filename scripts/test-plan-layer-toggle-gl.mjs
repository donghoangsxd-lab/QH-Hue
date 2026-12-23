/**
 * Hồi quy: bật/tắt lớp con trong cây đồ án trên MapLibre.
 * 1) Bỏ tick «Quy hoạch sử dụng đất» → lọc lô theo ma_do_an (không để lô PMTiles còn hiện).
 * 2) Tick Giao thông / HTKT catalog GCS → vẽ GeoJSON qua htktGisGl (không chỉ giữ cờ).
 * node scripts/test-plan-layer-toggle-gl.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { schemeLotsWanted, SDD_QH_KEY } from '../public/js/maplibre/schemeLotsToggle.js';
import {
  assetHrefForHtkt,
  htktGisSourceId,
  htktGisEligible,
  gtRoadRole,
  featurePaint,
  htktGisGeomKinds
} from '../public/js/maplibre/htktGisGl.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

// —— Pure: quyết định hiện lô SDĐ ——
assert.equal(SDD_QH_KEY, 'su-dung-dat');
assert.equal(schemeLotsWanted(true, false), true, 'tick cha + SDĐ bật → hiện lô');
assert.equal(schemeLotsWanted(true, true), false, 'tick cha + SDĐ tắt → ẩn lô');
assert.equal(schemeLotsWanted(false, false), false, 'bỏ tick cha → ẩn lô');
assert.equal(schemeLotsWanted(false, true), false);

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
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Bó vỉa', file: '' }, {}), 'he-duong');
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Mạng lưới giao thông', file: '' }, {}), 'tim-duong');
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Mặt đường bộ', file: '' }, {}), 'long-duong');
assert.equal(gtRoadRole({ sector: 'giao-thong', name: 'Mặt cắt', file: '' }, {}), 'mat-cat');
assert.equal(featurePaint({ sector: 'giao-thong', name: 'Bó vỉa' }, {}).color, '#0000ff');
assert.deepEqual(htktGisGeomKinds({ geomType: 'LineString' }), ['line']);
assert.deepEqual(htktGisGeomKinds({ geomType: 'Polygon' }), ['fill', 'line']);

// —— Wiring nguồn ——
const bridge = read('public/js/maplibre/schemeBridgeGl.js');
assert.match(bridge, /schemeLotsWanted/, 'schemeBridge phải dùng schemeLotsWanted');
assert.match(bridge, /syncSchemeLotsVisibility/, 'phải export syncSchemeLotsVisibility');
assert.match(bridge, /sddHiddenFor|isLayerHidden/, 'tick cha phải đọc ẩn su-dung-dat');
assert.match(bridge, /syncSchemeLotsVisibility\(slug, true/, 'click ranh tôn trọng SDĐ');

const pl = read('public/js/projectLayer.js');
assert.match(pl, /function syncMlSchemeLots/, 'projectLayer phải có syncMlSchemeLots');
assert.match(pl, /g\.key === 'su-dung-dat'\) syncMlSchemeLots/, 'bật/tắt SDĐ gọi sync MapLibre');
assert.match(pl, /syncSchemeLotsVisibility/, 'đồng bộ qua bridge');

const cn = read('public/js/chuyenNganh.js');
assert.match(cn, /setHtktGisOnMapLibre/, 'chuyenNganh phải gọi htktGisGl');
assert.match(cn, /maplibre\/htktGisGl\.js/, 'import động htktGisGl');
assert.match(cn, /browseState\(\)\?\.axis === 'hatang'/, 'trục C không vẽ GeoJSON chồng CN');
assert.doesNotMatch(
  cn,
  /if \(!handled && on\) \{\s*\/\/ Ngành khác trên ML: giữ cờ/,
  'không còn nhánh bỏ trống ngành khác trên MapLibre'
);

const axes = read('public/js/maplibre/axesUi.js');
assert.match(axes, /initHtktGisGl/, 'axesUi phải init htktGisGl');

const htkt = read('public/js/maplibre/htktGisGl.js');
assert.match(htkt, /export async function setHtktGisLayer/);
assert.match(htkt, /ANCHOR\.labels/, 'lớp HTKT dưới slot labels');
assert.match(htkt, /\/gcs\//, 'URL GCS qua Worker');

// —— SHELL_V đồng bộ 5 chỗ ——
const v = /export const SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1];
assert.equal(v, '20261223z4', 'SHELL_V phải là 20261223z4');
const sw = /const SHELL_V = '([^']+)'/.exec(read('public/sw.js'))[1];
assert.equal(sw, v, 'sw.js SHELL_V phải khớp');
const html = read('public/index.html');
assert.ok(html.includes('css/style.css?v=' + v), 'style.css?v');
assert.ok(html.includes('js/app.js?v=' + v), 'app.js?v');
assert.ok(html.includes('SHELL_V ' + v), 'chú thích SHELL_V trong index.html');

console.log('test-plan-layer-toggle-gl: OK (SHELL_V ' + v + ')');
