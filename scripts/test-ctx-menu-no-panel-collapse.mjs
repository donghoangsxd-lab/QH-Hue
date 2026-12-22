// Kiểm tra tĩnh: menu chuột phải → "Xem thông tin quy hoạch" → chọn cấp
// KHÔNG thu panel trái. Đảm bảo cờ fromContextMenu được xâu chuỗi từ
// mapContext.js → cadastreLayer.js → viewFlow.js → projectLayer.js,
// và shareOpenProject đánh dấu ev.fromLot = true khi opts.fromContextMenu.
// node scripts/test-ctx-menu-no-panel-collapse.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. mapContext.js: gọi openPlanAt với { fromContextMenu: true } từ fly-out submenu
const mapCtx = read('public/js/mapContext.js');
assert.match(mapCtx, /openPlanAt\(latlng,\s*targetMap,\s*id,\s*\{\s*fromContextMenu:\s*true\s*\}\)/, 'armPlanFly must call openPlanAt with { fromContextMenu: true }');
// 2. mapContext.js: gọi openPlanAt trực tiếp từ nút "plan" cũng có { fromContextMenu: true }
assert.match(mapCtx, /openPlanAt\(latlng,\s*targetMap,\s*undefined,\s*\{\s*fromContextMenu:\s*true\s*\}\)/, 'direct plan button must call openPlanAt with { fromContextMenu: true }');
// 3. mapContext.js: dùng planLevelsWithOverlapAt thay planLevelsAt trong armPlanFly
assert.match(mapCtx, /planLevelsWithOverlapAt\(latlng\)/, 'armPlanFly must use planLevelsWithOverlapAt');

// 4. cadastreLayer.js: openPlanAt nhận opts và truyền vào applyInspectLevel và showPlanRow
const cad = read('public/js/cadastreLayer.js');
assert.match(cad, /export async function openPlanAt\(latlng,\s*targetMap,\s*levelId,\s*opts\s*=\s*\{\}\)/, 'openPlanAt must have opts = {} param');
assert.match(cad, /applyInspectLevel\(row\.id,\s*latlng,\s*planRowGeom\(row\),\s*opts\)/, 'openPlanAt must pass opts to applyInspectLevel');

// 5. viewFlow.js: applyInspectLevel truyền opts vào openInspectProjects
const vf = read('public/js/viewFlow.js');
assert.match(vf, /openInspectProjects\(latlng,\s*kind,\s*geom,\s*opts\)/, 'applyInspectLevel must pass opts to openInspectProjects');

// 6. projectLayer.js: openInspectProjects nhận opts, truyền vào openMany / openProjectAt / shareOpenProject
const pl = read('public/js/projectLayer.js');
assert.match(pl, /export function openInspectProjects\(latlng,\s*kind,\s*geom,\s*opts\s*=\s*\{\}\)/, 'openInspectProjects must have opts = {} param');
assert.match(pl, /openMany\(hits,\s*kind,\s*geom,\s*opts\)/, 'openInspectProjects must pass opts to openMany');
assert.match(pl, /openProjectAt\(latlng,\s*kind,\s*opts\)/, 'openInspectProjects must pass opts to openProjectAt');

// 7. projectLayer.js: shareOpenProject đánh dấu fromLot khi opts.fromContextMenu
assert.match(pl, /if \(opts\?\.fromContextMenu\) ev\.fromLot = true;/, 'shareOpenProject must mark ev.fromLot = true when opts.fromContextMenu');

// 8. projectReview.js: bỏ qua sự kiện có fromLot (không gọi openProjectInfo → không thu panel)
const pr = read('public/js/projectReview.js');
assert.match(pr, /PROJECT_INFO_EVENT, \(e\) => \{ if \(e\.fromLot\) return; openProjectInfo\(e\.detail\); \}/, 'projectReview must skip events with fromLot');

console.log('test-ctx-menu-no-panel-collapse ok');
