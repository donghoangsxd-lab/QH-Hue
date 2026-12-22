// Kiểm tra tĩnh: khi click chuột phải vào vị trí có ≥2 đồ án chồng lấn cùng cấp,
// menu chuột phải hiển thị sub-submenu với tên tenTomTat từ planKey.
// (1) cadastreLayer xuất planLevelsWithOverlapAt và dùng getPlanTenTomTat
// (2) mapContext.js dùng planLevelsWithOverlapAt, dựng data-has-sub + data-plans với tenTomTat
// (3) sub-submenu gọi openPlanAt với { fromContextMenu: true }
// node scripts/test-ctx-menu-overlap-submenu.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. cadastreLayer.js xuất planLevelsWithOverlapAt
const cad = read('public/js/cadastreLayer.js');
assert.match(cad, /export async function planLevelsWithOverlapAt/, 'cadastreLayer must export planLevelsWithOverlapAt');

// 2. cadastreLayer.js import getPlanTenTomTat từ planKey.js
assert.match(cad, /import.*getPlanTenTomTat.*from.*planKey\.js/, 'cadastreLayer must import getPlanTenTomTat from planKey.js');

// 3. planLevelsWithOverlapAt dùng getPlanTenTomTat để lấy tên hiển thị
assert.match(cad, /getPlanTenTomTat\(name\)/, 'planLevelsWithOverlapAt must use getPlanTenTomTat for display name');

// 4. planLevelsWithOverlapAt trả về plans.length >= 2 khi chồng lấn
assert.match(cad, /plans\.length >= 2/, 'planLevelsWithOverlapAt must only attach plans when length >= 2');

// 5. mapContext.js import planLevelsWithOverlapAt từ cadastreLayer
const mapCtx = read('public/js/mapContext.js');
assert.match(mapCtx, /planLevelsWithOverlapAt.*from.*cadastreLayer\.js/, 'mapContext must import planLevelsWithOverlapAt from cadastreLayer.js');

// 6. armPlanFly dùng planLevelsWithOverlapAt (không dùng planLevelsAt trong nhánh chính)
assert.match(mapCtx, /planLevelsWithOverlapAt\(latlng\)\.then/, 'armPlanFly must call planLevelsWithOverlapAt');

// 7. armPlanFly dựng data-has-sub và data-plans cho mục có nhiều đồ án
assert.match(mapCtx, /data-has-sub/, 'armPlanFly must set data-has-sub for overlap items');
assert.match(mapCtx, /data-plans/, 'armPlanFly must set data-plans for overlap items');

// 8. sub-submenu render tenTomTat
assert.match(mapCtx, /tenTomTat/, 'armPlanFly sub-submenu must use tenTomTat for plan names');

// 9. sub-submenu gọi openPlanAt với { fromContextMenu: true }
assert.match(mapCtx, /openPlanAt\(latlng,\s*targetMap,\s*levelId,\s*\{\s*fromContextMenu:\s*true\s*\}\)/, 'sub-submenu must call openPlanAt with { fromContextMenu: true }');

// 10. mũi tên ▶ chỉ thị mục có submenu
assert.match(mapCtx, /▶/, 'armPlanFly must show ▶ arrow for overlap items');

console.log('test-ctx-menu-overlap-submenu ok');
