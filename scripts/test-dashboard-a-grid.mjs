// Dashboard trục A: lưới hàng 1 (1/3×3) + hàng 2 (2/3 dân số cột dọc, 1/3 nhà ở).
// Pure Node, không Playwright. Chạy: node scripts/test-dashboard-a-grid.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

const html = read('public/index.html');
const css = read('public/css/style.css');
const dashJs = read('public/js/planningDashboard.js');

const axisA = html.slice(html.indexOf('data-pd-pane="axisA"'), html.indexOf('data-pd-pane="axisC"'));

// 1. Thứ tự card: phân loại → bảng đô thị → lộ trình → dân số → nhà ở
const order = [
  'pdChartUrbanClass',
  'pdUrbanTable',
  'pdUrbanRoadmap',
  'pdChartUrbanPop',
  'pdHousingBars'
].map((id) => axisA.indexOf(`id="${id}"`));
assert.ok(order.every((i) => i > 0), 'Tab A đủ 5 khối chính');
assert.ok(
  order[0] < order[1] && order[1] < order[2] && order[2] < order[3] && order[3] < order[4],
  'Tab A đúng thứ tự card hàng 1 rồi hàng 2'
);
assert.match(axisA, /class="pd-card pd-a-urban"/);
assert.match(axisA, /class="pd-card pd-a-pop"/);
assert.match(axisA, /class="pd-card pd-a-housing"/);
assert.doesNotMatch(axisA, /pd-span-axis/);
assert.doesNotMatch(axisA, /pd-ward-scroll/);
assert.doesNotMatch(axisA, /pd-chart-wards-40/);

// 2. CSS: dân số span 2 cột; bỏ rule full-width article thứ 4
assert.match(css, /\.pd-pane\[data-pd-pane="axisA"\] \.pd-a-pop \{[^}]*grid-column:\s*span 2/);
assert.doesNotMatch(css, /\.pd-pane\[data-pd-pane="axisA"\] \.pd-bento-3x2 > article:nth-child\(4\)/);

// 3. Chart dân số: cột dọc (không indexAxis y), nhãn 45°
const urbanPopBlock = dashJs.slice(
  dashJs.indexOf("destroyChart('urbanPop')"),
  dashJs.indexOf("const tbody = $('pdUrbanTable')")
);
assert.ok(urbanPopBlock.length > 80, 'Khối render urbanPop tồn tại');
assert.doesNotMatch(urbanPopBlock, /indexAxis:\s*'y'/);
assert.match(urbanPopBlock, /maxRotation:\s*45/);
assert.match(urbanPopBlock, /minRotation:\s*45/);
assert.match(urbanPopBlock, /autoSkip:\s*false/);
assert.match(dashJs, /pd-housing-row/);
assert.match(dashJs, /pd-transition-line/);

// 4. SHELL_V nhất quán 5 chỗ và ≥ 20261223q
const shellM = read('public/js/gbaVersion.js').match(/export const SHELL_V = '(2026\d{4}[a-z]+)'/);
assert.ok(shellM, 'gbaVersion.js SHELL_V dạng 2026\\d{4}[a-z]+');
const shellV = shellM[1];
assert.ok(shellV >= '20261223q', `SHELL_V ${shellV} phải ≥ 20261223q`);
assert.match(read('public/sw.js'), new RegExp(`const SHELL_V = '${shellV}'`));
assert.equal((html.match(new RegExp(shellV, 'g')) || []).length, 3, `index.html phải có đúng 3 chỗ SHELL_V ${shellV}`);

console.log('test-dashboard-a-grid ok');
