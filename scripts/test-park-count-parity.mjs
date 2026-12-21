// Hồi quy: pie / điểm HTXH MapLibre theo khung nhìn HT / QH như Leaflet.
// Lỗi: panel trái trục D (QH) đếm 2.732 công viên nhưng pie MapLibre chỉ 72 (chỉ rawDataList hiện trạng).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { state, bumpDataVersion, getPlanScenarioList, layerType } from '../public/js/state.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Kịch bản QH = hiện trạng bỏ di dời + quy hoạch mới (cùng công thức danh sách panel trái xahoiList).
state.rawDataList = [
  { id: 'CV-1', type: '1-CV', lat: 16.46, lng: 107.58, planChange: 'keep' },
  { id: 'CV-2', type: '1-CV', lat: 16.47, lng: 107.59, planChange: 'relocate' },
  { id: 'MN-1', type: '3-MN', lat: 16.45, lng: 107.57, planChange: 'keep' }
];
state.planDataList = [
  { id: 'CV-9', type: '1-CV', lat: 16.44, lng: 107.56, sizeQH: 5000 },
  { id: 'CV-10', type: '1-CV', lat: 16.43, lng: 107.55, sizeQH: 800 }
];
bumpDataVersion();
const qh = getPlanScenarioList();
assert.deepEqual(qh.filter((p) => layerType(p) === '1-CV').map((p) => p.id).sort(), ['CV-1', 'CV-10', 'CV-9']);
assert.equal(state.rawDataList.filter((p) => layerType(p) === '1-CV').length, 2);

// 2. Bộ chọn danh sách theo khung nhìn.
const scen = read('public/js/maplibre/htScenario.js');
assert.match(scen, /!isSplitOn\(\) && getViewMode\(\) === 'QH'/);
assert.match(scen, /return getPlanScenarioList\(\)/);
assert.match(scen, /return state\.rawDataList \|\| \[\]/);

// 3. Mọi chỗ MapLibre nạp điểm HTXH dùng bộ chọn, không còn ghi cứng rawDataList.
const axes = read('public/js/maplibre/axesUi.js');
assert.doesNotMatch(axes, /setHtPoints\(raw\)/);
assert.doesNotMatch(axes, /setHtPoints\(state\.rawDataList\)/);
assert.match(axes, /api\.setHtPoints\(htPointsForView\(\)\)/);
assert.match(axes, /onViewChange\(\(\) => \{[\s\S]*?htPointsForView\(\)[\s\S]*?setHtPoints\(list\)/);
const axisLayers = read('public/js/maplibre/axisLayers.js');
assert.doesNotMatch(axisLayers, /setHtPoints\?\.\(state\.rawDataList\)/);
assert.match(axisLayers, /setHtPoints\?\.\(htktPts\)/);
const pie = read('public/js/maplibre/htPieCluster.js');
assert.doesNotMatch(pie, /normalizePoints\(state\.rawDataList/);
assert.equal((pie.match(/normalizePoints\(htPointsForView\(\)\)/g) || []).length, 2);

// 4. Panel trái vẫn đếm theo cùng khung nhìn.
const xl = read('public/js/xahoiList.js');
assert.match(xl, /const src = qh \? getPlanScenarioList\(\) : \(state\.rawDataList/);

console.log('test-park-count-parity: ok');

