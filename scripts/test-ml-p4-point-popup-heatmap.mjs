#!/usr/bin/env node
/**
 * Hồi quy P4 trục D MapLibre: popup chi tiết điểm hạ tầng + bản đồ nhiệt số nhóm 0–8 (không GEE).
 * node scripts/test-ml-p4-point-popup-heatmap.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const popup = read('public/js/maplibre/infra/pointPopup.js');
const compat = read('public/js/maplibre/infraPointPopup.js');
const infra = read('public/js/maplibre/infra/index.js');
const heat = read('public/js/maplibre/infra/coverageHeatmap.js');
const axes = read('public/js/maplibre/axesUi.js');
const axisLayers = read('public/js/maplibre/axisLayers.js');
const engine = read('public/js/mapEngine.js');

// 1. Popup điểm: module mới, tương thích đường dẫn cũ, click HTXH truyền bản đồ MapLibre.
assert.ok(fs.existsSync(path.join(root, 'public/js/maplibre/infra/pointPopup.js')));
for (const fn of ['closeInfraPointPopup', 'wrapInfraPopup', 'openInfraPointPopup', 'openInfraPointDetail']) {
  assert.match(popup, new RegExp('export (async )?function ' + fn + '\\b'), 'pointPopup thiếu ' + fn);
}
assert.match(compat, /from '\.\/infra\/pointPopup\.js'/);
assert.match(engine, /from '\.\/maplibre\/infraPointPopup\.js'/);
assert.match(infra, /import \{ openInfraPointDetail \} from '\.\/pointPopup\.js'/);
assert.match(infra, /openInfraPointDetail\(id, map\)/);
assert.doesNotMatch(infra, /me\.onPointClick\(hit\)/, 'click điểm HTXH vẫn gọi onPointClick không truyền bản đồ MapLibre');
assert.match(popup, /me\.onPointClick\(hit, glMap \|\| mapGl\(\)\)/);
// Nội dung popup dùng chung onPointClick: thống kê + nút vùng phục vụ / bán kính (pp-radius-btn).
assert.match(engine, /useMaplibreAnchoredInfraPopup\(targetMap\)/);
assert.match(engine, /popup = wrapInfraPopup\(openInfraPointPopup\(html, p\.lng, p\.lat\)\)/);
assert.match(engine, /'pp-radius-btn'/);

// 2. Heatmap: không còn dùng lớp mật độ điểm; không gọi GEE.
assert.match(infra, /register\('heatmap', \[COVERAGE_LAYER\]\)/);
assert.match(infra, /coverageHeat\.setVisible\(!!on\)/);
assert.match(infra, /setHeatOpacity: \(v\) => coverageHeat\?\.setOpacity\(v\)/);
assert.match(axes, /__maplibreInfra\?\.setHeatOpacity\?\.\(opacity\)/);
assert.doesNotMatch(axes, /map\.setLayoutProperty\(id, 'visibility', on \? 'visible' : 'none'\)/);
assert.doesNotMatch(axisLayers, /map\.setLayoutProperty\(heatId, 'visibility', on \? 'visible' : 'none'\)/);
assert.ok(!heat.includes('fetch('), 'heatmap khong duoc goi mang/GEE');

const mod = await import('../public/js/maplibre/infra/coverageHeatmap.js');
assert.deepEqual(mod.HEAT_CODES, ['1-CV', '2-BDX', '3-MN', '4-TH', '5-THCS', '7-YT', '8-VH', '9-TM']);
assert.deepEqual(mod.HEAT_PALETTE, ['#5dade2', '#2ecc71', '#f1c40f', '#f39c12', '#e67e22', '#d35400', '#e74c3c', '#900c3f']);
// Cùng 8 nhóm Leaflet gửi lên getHeatmapTile.
const lfCodes = engine.match(/const INFRA_CODES = \[([^\]]+)\]/)[1].match(/"([^"]+)"/g).map((s) => s.replace(/"/g, ''));
assert.deepEqual(mod.HEAT_CODES, lfCodes);

// 3. Logic đếm nhóm: 2 công trình cùng nhóm chồng nhau chỉ tính 1; khác nhóm cộng dồn; chưa duyệt bỏ qua.
const A = { id: 'a', type: '1-CV', lat: 16.46, lng: 107.58, radius: 500, status: true };
const B = { id: 'b', type: '1-CV', lat: 16.4605, lng: 107.5805, radius: 500, status: true };
const C = { id: 'c', type: '7-YT', lat: 16.46, lng: 107.58, radius: 300, status: 'TRUE' };
const D = { id: 'd', type: '8-VH', lat: 16.46, lng: 107.58, radius: 900, status: false };
const E = { id: 'e', type: '13-BUS', lat: 16.46, lng: 107.58, radius: 500, status: true };
const g1 = mod.computeCoverageGrid([A, B, C, D, E], { cellM: 50 });
assert.equal(mod.coverageAt(g1, 107.58, 16.46), 2, 'tâm: CV + YT = 2 nhóm');
assert.equal(mod.coverageAt(g1, 107.58, 16.4638), 1, 'cách ~420 m: chỉ CV');
assert.equal(mod.coverageAt(g1, 107.58, 16.4665), 0, 'ngoài 500 m: 0 nhóm');
assert.equal(mod.heatPoints([A, B, C, D, E]).length, 3);

// 8 nhóm chồng tại một điểm → 8.
const eight = mod.HEAT_CODES.map((t, i) => ({ id: 'x' + i, type: t, lat: 16.47, lng: 107.59, radius: 400, status: true }));
const g8 = mod.computeCoverageGrid(eight, { cellM: 50 });
assert.equal(mod.coverageAt(g8, 107.59, 16.47), 8);

// 4. Đối chiếu dữ liệu thật nếu có sẵn cục bộ (không tải mạng trong test).
const apiPath = process.env.P4_API_GEE_JSON;
if (apiPath && fs.existsSync(apiPath)) {
  const data = JSON.parse(fs.readFileSync(apiPath, 'utf8'));
  const wards = JSON.parse(read('public/data/ward-boundary.json'));
  const grid = mod.computeCoverageGrid(data.rawDataList || [], { cellM: 100 });
  const th = wards.features.find((f) => /Thuận Hóa/.test(f.properties.tenXa || ''));
  const st = mod.wardCoverageFromGrid(grid, th.geometry);
  console.log('Thuận Hóa: ô=' + st.cells + ' phủ≥1 nhóm=' + st.pct.toFixed(1) + '% TB nhóm=' + st.mean.toFixed(2));
  assert.ok(st.pct >= 95, 'Thuận Hóa phải phủ gần 100%, được ' + st.pct.toFixed(1));
}

console.log('test-ml-p4-point-popup-heatmap: OK');
