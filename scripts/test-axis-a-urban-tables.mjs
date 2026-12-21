// Regression test: chuyển 4 bảng chấm điểm/chỉ tiêu đô thị về trục A, giữ nguyên giao diện bảng trục D, thay 3 chart dữ liệu thật cho trục A.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('public/index.html');
const css = read('public/css/style.css');
const ui = read('public/js/uiComponents.js');
const dock = read('public/js/bottomDockAxis.js');
const gtx = read('public/js/greenGrowth.js');
const gp = read('public/js/generalPlanUi.js');
const ov = read('public/js/overview.js');
const app = read('public/js/app.js');

// 1. Trục A trong index.html có đủ khối biểu đồ 3 mặt + 4 bảng chấm điểm đô thị với đúng cấu trúc bảng trục D.
const axisAIdx = html.indexOf('data-axis="hanhchinh"');
const part1DIdx = html.indexOf('id="bpPart1Title"');
const part2DIdx = html.indexOf('id="bpPart2Title"');
assert.ok(axisAIdx > 0, 'Có host tĩnh cho trục A data-axis="hanhchinh"');
assert.ok(part2DIdx > part1DIdx && axisAIdx > part2DIdx, 'Host trục A nằm trong #bottomAxisHosts sau phần trục D');

const axisAHtml = html.slice(axisAIdx, html.indexOf("</section>", axisAIdx));
for (const id of [
  'axisAPart1Title', 'axisAPart1Dots', 'btnFlipAxisAPart1', 'axisAPart1Flip',
  'axisADonutChart', 'axisADonutLegend', 'axisACompareChart', 'axisACompareStats', 'axisAGtxChart', 'axisAGtxStats',
  'axisAPart2Title', 'axisAWardSelector', 'axisAPart2Dots', 'btnFlipAxisAPart2', 'axisAPart2Flip',
  'classView', 'gtxView', 'gpView', 'immView'
]) {
  assert.ok(axisAHtml.includes(`id="${id}"`), `Trục A chứa #${id}`);
}
assert.match(axisAHtml, /bp-chrome-export-pdf/);
assert.match(axisAHtml, /bp-chrome-toggle-max/);
assert.match(axisAHtml, /bp-chrome-collapse/);

// 2. Trục D giữ nguyên Bảng tổng hợp hạ tầng, không còn 4 bảng chấm điểm đô thị.
const axisDHtml = html.slice(part2DIdx, axisAIdx);
assert.match(axisDHtml, /BẢNG TỔNG HỢP HẠ TẦNG/);
assert.match(axisDHtml, /id="wardSelector"/);
assert.match(axisDHtml, /id="btnToggleStatTable"/);
assert.match(axisDHtml, /id="cityChartView"/);
assert.match(axisDHtml, /id="citySummaryView"/);
assert.doesNotMatch(axisDHtml, /id="(classView|gtxView|gpView|immView|part2Dots|btnFlipPart2)"/);

// 3. CSS giữ nguyên tỷ lệ 2 cột hẹp-rộng của trục D cho trục A và hỗ trợ bottom-max.
assert.match(css, /\.bp-axis-host\[data-axis="hanhchinh"\]\s*\{\s*grid-template-columns:\s*max-content\s+minmax\(0,\s*1fr\)/);
assert.match(css, /body\.bottom-max\s+\.bp-axis-host\[data-axis="hanhchinh"\]/);

// 4. JS wiring: uiComponents.js, bottomDockAxis.js, greenGrowth.js, generalPlanUi.js, overview.js, app.js.
assert.match(ui, /const AXIS_A_PAGES\s*=/);
assert.match(ui, /export function setAxisAPage/);
assert.match(ui, /export function renderAxisATables/);
assert.match(ui, /export function syncAxisAWardSelector/);
assert.match(dock, /WARDS_614/);
assert.match(dock, /summarizeGreenGrowth/);
assert.match(dock, /#axisADonutChart/);
assert.match(dock, /#axisACompareChart/);
assert.match(dock, /#axisAGtxChart/);
assert.match(dock, /qh:axis-a-metrics/);
assert.match(gtx, /export function summarizeGreenGrowth/);
assert.match(gp, /const GP_PAGE = 2;/);
assert.match(gp, /#axisAPart2Dots/);
assert.match(ov, /#axisAPart2Dots/);
assert.match(app, /axisAWardSelector/);

// 5. Kiểm tra dữ liệu thật của urbanStatus.js (QĐ 614) & greenGrowth.js (24 chỉ tiêu TT 01/2018).
const { URBANS_614, WARDS_614 } = await import('../public/js/urbanStatus.js');
assert.ok(URBANS_614.length >= 14, 'Có đủ danh mục đô thị QĐ 614');
assert.equal(WARDS_614.length, 21, 'Có đủ 21 phường đạt trình độ phát triển đô thị QĐ 614');
const gtxCodes = [...gtx.matchAll(/code:\s*'(0[1-4]\d{2})'/g)].map((m) => m[1]);
assert.equal(gtxCodes.length, 24, 'Đủ 24 chỉ tiêu tăng trưởng xanh TT 01/2018');
const groups = new Set(gtxCodes.map((c) => c.slice(0, 2)));
assert.equal(groups.size, 4, 'Đủ 4 nhóm chỉ tiêu (01-04)');

console.log('test-axis-a-urban-tables: ok', { urbans614: URBANS_614.length, wards614: WARDS_614.length, gtxIndicators: gtxCodes.length });
