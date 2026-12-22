// Dashboard trục D: lưới 3×2 vừa khung + thanh nút cùng hàng bộ lọc (port từ c1eeae6e).
// Pure Node, không Playwright/WebGL. Chạy: node scripts/test-dashboard-d-grid.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

const html = read('public/index.html');
const css = read('public/css/style.css');
const dashJs = read('public/js/planningDashboard.js');
const coreJs = read('public/js/planningDashboardCore.js');

// 1. Thanh nút Đặt lại / CSV / In / đóng cùng hàng với droplist phường và nút mở trục.
const pdFilters = html.slice(html.indexOf('id="pdFilters"'), html.indexOf('id="pdBChips"'));
assert.ok(
  pdFilters.includes('id="pdBtnCsv"') &&
    pdFilters.includes('id="pdFilterWard"') &&
    pdFilters.includes('id="pdBtnOpenAxis"') &&
    pdFilters.includes('class="pd-head-actions"'),
  'droplist phường và nút xuất phải cùng hàng pd-filters'
);
assert.ok(
  !html.slice(html.indexOf('class="pd-head-top"'), html.indexOf('id="pdFilters"')).includes('id="pdBtnCsv"'),
  'nút CSV không còn ở hàng tab pd-head-top'
);

// 2. Tab D: ô 1.2 bảng loại trước phase; cột phường (pd-d-wards) sau biến động, span 2 cột.
const axisD = html.slice(html.indexOf('data-pd-pane="axisD"'), html.indexOf('data-pd-pane="axisE"'));
assert.ok(
  axisD.indexOf('id="pdXaHoiTypeTable"') < axisD.indexOf('id="pdChartXaHoiPhase"') &&
    axisD.indexOf('id="pdChartXaHoiPhase"') < axisD.indexOf('id="pdChartXaHoiWard"'),
  'tab D: bảng loại ô 1.2, cột phường ở hàng dưới'
);
assert.match(axisD, /class="pd-card pd-d-wards"/);
assert.match(axisD, /class="pd-ward-x"/);
assert.doesNotMatch(axisD, /pd-span-axis/);
assert.doesNotMatch(axisD, /pd-ward-scroll/);

// 3. CSS lưới 3×2 trục D + wards span cột 2–4; thanh lọc nowrap trên desktop.
assert.match(css, /\.pd-pane\[data-pd-pane="axisD"\] \.pd-bento-3x2 \{/);
assert.match(css, /pd-d-wards \{ grid-column: 2 \/ 4; \}/);
assert.match(css, /\.pd-filters \{[\s\S]*?flex-wrap: nowrap;/);
assert.match(css, /\.pd-head-actions \{[^}]*margin-left: auto/);

// 4. Biểu đồ phường nghiêng 45° + nhãn Chợ/TTTM.
assert.match(dashJs, /minRotation:\s*45/);
assert.match(dashJs, /fitXaHoiWardChartWidth/);
assert.match(coreJs, /'9-TM': 'Chợ\/TTTM'/);

// 5. SHELL_V đúng định dạng 2026YYYYMM[a-z]+ và đồng bộ 5 chỗ (gbaVersion / sw / index×3).
const SHELL_RE = /2026\d{4}[a-z]+/;
const gbaShell = read('public/js/gbaVersion.js').match(/export const SHELL_V = '(2026\d{4}[a-z]+)'/);
const swShell = read('public/sw.js').match(/const SHELL_V = '(2026\d{4}[a-z]+)'/);
assert.ok(gbaShell, 'gbaVersion.js SHELL_V đúng định dạng 2026\\d{4}[a-z]+');
assert.ok(swShell, 'sw.js SHELL_V đúng định dạng 2026\\d{4}[a-z]+');
assert.equal(gbaShell[1], swShell[1], 'gbaVersion.js và sw.js SHELL_V phải khớp');
assert.ok(SHELL_RE.test(gbaShell[1]), 'SHELL_V khớp 2026\\d{4}[a-z]+');
const shellHits = (html.match(new RegExp(gbaShell[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
assert.equal(shellHits, 3, `index.html phải có đúng 3 chỗ SHELL_V ${gbaShell[1]}`);

console.log('test-dashboard-d-grid ok');
