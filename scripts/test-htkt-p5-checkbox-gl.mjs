/**
 * Regression: trục C (HTKT) trên MapLibre — checkbox ↔ lớp điểm công trình.
 * - Điểm HTKT / điểm CN: icon-allow-overlap = true (không mất điểm gần nhau, click bắt được).
 * - Không còn fallback nearestSheetInfraAtPixel (snap 24px sai điểm).
 * - Điểm sheet dùng layerType (THPT lưu 4-TH → 6-THPT cho chk_c10).
 * - htPieCluster không ẩn icon điểm sheet trên trục C sau zoom/pan.
 * - Checkbox đồ án [data-cn-scheme] không bị coi là nút đổi cấp; tắt đồ án thì hạ #chk_gt25.
 * - chk_c11 → 13-BUS trong axesUi CHK_TO_TYPES.
 * node scripts/test-htkt-p5-checkbox-gl.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

const layers = read('public/js/maplibre/infra/layers.js');
const infra = read('public/js/maplibre/infra/index.js');
const pie = read('public/js/maplibre/htPieCluster.js');
const cn = read('public/js/chuyenNganh.js');
const axes = read('public/js/maplibre/axesUi.js');

// 1. icon-allow-overlap luôn true trong layout symbol điểm.
const layoutFn = layers.slice(layers.indexOf('function pointSymbolLayout('));
const layoutBody = layoutFn.slice(0, layoutFn.indexOf('\n}\n'));
assert.match(layoutBody, /'icon-allow-overlap': true,/, 'pointSymbolLayout phải đặt icon-allow-overlap: true');
assert.doesNotMatch(layoutBody, /'icon-allow-overlap': \[\s*'step'/, 'icon-allow-overlap không được phụ thuộc zoom');

// 2. Không còn fallback snap 24px.
for (const name of ['nearestSheetInfraAtPixel', 'HTKT_CHK_TYPES', 'activeHtTypesSet']) {
  assert.ok(!infra.includes(name), 'infra/index.js không được còn ' + name);
}

// 3. Điểm sheet phân loại bằng layerType (THPT).
assert.match(infra, /import \{ layerType \} from '\.\.\/\.\.\/state\.js';/);
assert.match(infra, /const type = layerType\(p\) \|\| p\.type/);

// 4. Trục C giữ icon điểm sheet khi pie cluster refresh (zoom/pan).
assert.match(pie, /function axisIsHaTang\(\)/);
assert.match(pie, /const showIcons = \(axisIsXaHoi\(\) \|\| axisIsHaTang\(\)\) && active\.size > 0;/);
assert.doesNotMatch(pie, /const showIcons = axisIsXaHoi\(\) && active\.size > 0;/);

// 5. Checkbox đồ án cn_scheme.
assert.match(cn, /e\.target\.closest\('\[data-cn-level\]:not\(\[data-cn-scheme\]\)'\)/);
assert.doesNotMatch(cn, /const levelBtn = e\.target\.closest\('\[data-cn-level\]'\);/);
const schemeHandler = cn.slice(cn.indexOf("const schemeEl = e.target.closest('[data-cn-scheme]');"));
const schemeBody = schemeHandler.slice(0, schemeHandler.indexOf("document.addEventListener('qh:axis-tab'"));
assert.match(schemeBody, /rows\.forEach\(l => setLayerOn\(l, e\.target\.checked\)\);/);
assert.match(schemeBody, /if \(!e\.target\.checked\) \{[\s\S]*getElementById\('chk_gt25'\)[\s\S]*kids\.every\(\(l\) => !isLayerOn\(l\.id\)\)[\s\S]*head\.checked = false;/);

// 6. chk_c11 → 13-BUS và checkbox trục áp filter điểm.
assert.match(axes, /chk_c11: \['13-BUS'\]/);
assert.match(axes, /chk_c10: \['6-THPT'\]/);
assert.match(axes, /chk\.addEventListener\('change', \(\) => \{\s*syncLayerCount\(\);\s*applyHtPointFilter\(\);/);

// 7. SHELL_V đồng bộ 5 chỗ.
const v = /export const SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1];
const sw = /const SHELL_V = '([^']+)'/.exec(read('public/sw.js'))[1];
assert.equal(sw, v, 'sw.js SHELL_V phải khớp gbaVersion.js');
const html = read('public/index.html');
assert.ok(html.includes('css/style.css?v=' + v), 'style.css?v phải khớp SHELL_V');
assert.ok(html.includes('js/app.js?v=' + v), 'app.js?v phải khớp SHELL_V');
assert.ok(html.includes('SHELL_V ' + v), 'chú thích SHELL_V trong index.html phải khớp');

console.log('test-htkt-p5-checkbox-gl: OK (SHELL_V ' + v + ')');
