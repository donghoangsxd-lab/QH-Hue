/**
 * Regression P7 MapLibre: chia đôi màn hình — Lệch tâm + chọn cấp quy hoạch từng nửa (#splitSideLeft/Right).
 *   node scripts/test-ml-p7-split-screen.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('public/index.html');
const wire = read('public/js/maplibre/toolbarWire.js');
const planGl = read('public/js/maplibre/planMapGl.js');
const boot = read('public/js/maplibre/boot.js');
const pair = read('public/js/splitPair.js');
const gl = read('public/js/maplibre/splitPairGl.js');
const planning = read('public/js/maplibre/planning.js');

// 1. UI dùng chung với Leaflet: droplist lớp từng nửa + nút Đồng tâm / Lệch tâm.
assert.match(html, /id="splitSideLeft"/);
assert.match(html, /id="splitSideRight"/);
assert.match(html, /id="compareChooser"[\s\S]*data-split-kind="same"[\s\S]*data-split-kind="offset"/);
assert.match(html, /class="map-title-seg" data-split-kind="offset"/);

// 2. Lệch tâm: không còn toast «đang bổ sung», chọn kiểu nào áp kiểu đó (parity Leaflet initCompareChooser).
assert.doesNotMatch(wire, /Lệch tâm trên MapLibre đang bổ sung/, 'toolbarWire vẫn chặn Lệch tâm bằng toast');
assert.match(wire, /const kind = item\.dataset\.splitKind === 'offset' \? 'offset' : 'same';\s*await setSplitKindGl\(kind\);/);
assert.match(wire, /paintKind\(getSplitKindGl\(\)\)/, 'menu tick đúng kiểu đang dùng');
assert.match(planGl, /export async function setSplitKindGl\(kind\)/);
assert.match(planGl, /body\.toggle\('split-offset', offset\)/);
assert.match(planGl, /kindOnly:\s*true/, 'đổi kind không reload lớp');
// Seg Đồng tâm / Lệch tâm trên tiêu đề đi qua setSplitKind → setSplitKindGl trên MapLibre.
assert.match(read('public/js/planMap.js'), /if \(proto\?\.setSplitKindGl\) \{\s*void proto\.setSplitKindGl\(k\);/);

// 3. splitPair nhận bản đồ phải của MapLibre (planMapGl) để sideOf / mapsForLevel đúng nửa.
assert.match(pair, /function rightMap\(\)/);
assert.match(pair, /p\?\.getPlanMapGl\?\.\(\) \|\| p\?\.planMap/);
assert.match(pair, /if \(m === rightMap\(\)\) return sides\.right;/);
assert.match(pair, /if \(sides\.right === id && right\) out\.push\(right\);/);

// 4. Boot MapLibre khởi tạo droplist cặp (app.js return sớm không gọi initSplitPair), sau khi gán lại __maplibreProto.
const protoAssign = boot.indexOf('window.__maplibreProto = protoState;');
const initIdx = boot.indexOf('initSplitPairGl(map, paintInfo)');
assert.ok(protoAssign > 0 && initIdx > protoAssign, 'initSplitPairGl phải gọi sau khi boot gán __maplibreProto');

// 5. Mỗi nửa hiện đúng lớp của cấp đã chọn.
for (const side of ['ht', 'qh', 'qh756', 'qhc25', 'qhc10', 'qhpk', 'qhct']) {
  assert.ok(gl.includes("side === '" + side + "'") || gl.includes("'" + side + "'"), 'thiếu xử lý cấp ' + side);
}
assert.match(gl, /paintUrbanSplitPair\(mainMap, plan\)/, 'cặp mặc định HT|QH hệ thống đô thị');
assert.match(gl, /onSplitPair\(\(\) => schedule/);
assert.match(gl, /copyLayersToPlan\(/, 'chép lớp cấp quy hoạch sang nửa phải');
assert.match(gl, /let chain = Promise\.resolve\(\)/, 'áp lớp tuần tự, tránh lần tô cũ đè lần mới');
assert.match(gl, /await restoreMain\(\)/, 'tắt chia đôi trả lớp bản đồ chính theo trục');

// 6. Lọc nguồn lô quy hoạch riêng từng bản đồ, không đổi planVisibility chung.
assert.match(planning, /export function setMapPlanAllow\(map, slugs\)/);
assert.match(planning, /function isPlanOnFor\(map, slug\)/);
assert.ok((planning.match(/isPlanOnFor\(map, plan\.slug\)/g) || []).length >= 7, 'đồng bộ visibility phải lọc theo nửa');

// 7. Không dùng dữ liệu giả.
assert.doesNotMatch(gl, /mock|fake/i);

console.log('test-ml-p7-split-screen: ok');
