// CB-161: panel dưới trục C/E/F xoay trang theo mẫu trục D; sửa lồng thẻ làm panel A/B/C/E/F trống đen khi mở lại;
// ẩn bản quyền MapLibre; nút mở lại sát mép dưới; màu QHCT trục B thống nhất tím #a78bfa.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('public/index.html');
const css = read('public/css/style.css');
const dock = read('public/js/bottomDockAxis.js');
const catalog = read('public/js/catalogTable.js');
const dash = read('public/js/planningDashboard.js');

// 1) #bottomAxisHosts phải nằm ngoài #terrainProfileHost (host lát cắt bị hidden → panel A/B/C/E/F trống đen).
{
  const s = html.indexOf('id="terrainProfileHost"');
  const e = html.indexOf('id="bottomAxisHosts"');
  assert.ok(s > 0 && e > s, 'terrainProfileHost trước bottomAxisHosts');
  const seg = html.slice(s, e);
  const open = (seg.match(/<div\b/g) || []).length;
  const close = (seg.match(/<\/div>/g) || []).length;
  assert.equal(open, close, 'terrainProfileHost phải được đóng trước bottomAxisHosts (mở ' + open + ', đóng ' + close + ')');
}

// 2) Mở lại panel dưới: có watcher vẽ lại overview/catalog + resize biểu đồ; boot giữ thu.
assert.match(dock, /function watchBottomReopen\(\)/);
assert.match(dock, /watchBottomReopen\(\);/);
assert.match(dock, /const reopened = wasCollapsed && !now/);
assert.match(dock, /if \(document\.body\.classList\.contains\('bottom-collapsed'\)\) return;/);
assert.match(html, /<body[^>]*\bbottom-collapsed\b/);
assert.match(read('public/js/app.js'), /btnExpandBottomPanel'\)?\??\.addEventListener\('click', \(\) => setBottomPanelCollapsed\(false\)\)/);

// 3) Ẩn attribution MapLibre; nút mở lại sát mép dưới (desktop, tab bo phía trên).
assert.match(read('public/js/maplibre/boot.js'), /attributionControl:\s*false/);
assert.match(css, /\.maplibregl-ctrl-attrib[\s\S]{0,80}display:\s*none\s*!important/);
assert.match(css, /#btnExpandBottomPanel \{[\s\S]{0,160}bottom:\s*0;/);
assert.doesNotMatch(css, /#btnExpandBottomPanel \{[\s\S]{0,160}bottom:\s*30px;/);
assert.match(css, /#btnExpandBottomPanel \{[\s\S]{0,220}border-radius:\s*8px 8px 0 0;/);

// 4) C / E: xoay trang; F: catalog + overview 1/5+4/5 (không CEF flip).
assert.match(dock, /const CEF_AXES = new Set\(\['hatang', 'kientruc'\]\)/);
assert.match(dock, /bp-cef-flip/);
assert.match(css, /\.bp-axis-host \.bp-cef-flip/);
// C
assert.match(dock, /data-axis-donut2/);
assert.match(dock, /label: 'Đường'/);
assert.match(dock, /label: 'Điểm'/);
assert.match(dock, /label: 'Vùng'/);
assert.match(dock, /l\.kind === 'hien-trang'/);
assert.match(dock, /Đồ án có HTKT/);
assert.match(dock, /Lớp QHPK/);
// E
assert.match(dock, /quy-che-loai-ct\.json/);
assert.match(dock, /quy-che-pham-vi\.json/);
assert.match(dock, /it\.xepHang/);
assert.match(dock, /Phạm vi áp dụng/);
// F
assert.match(dock, /openAxisFCatalogShared/);
assert.match(dock, /SỐ DỰ ÁN THEO PHƯỜNG/);
assert.match(dock, /findCatalogWardsInText/);
assert.match(dock, /f-ward/);
assert.match(css, /bp-axis-host\[data-axis="dautu"\].*20%/s);
assert.match(read('public/js/catalogTableCore.js'), /catalogInvestWardStats/);
assert.match(read('public/js/catalogTableCore.js'), /≥200 ha/);
assert.match(read('public/js/catalogTable.js'), /paintInvestCharts/);
assert.doesNotMatch(dock, /ensureInvestCatalogLoaded|ensureDauTuAxis/);
// Không mock
assert.doesNotMatch(dock, /minh họa/i);

// 5) Trục B: cột năm QHCT dùng B_LEVEL_COLORS (#a78bfa) như donut + chú thích.
assert.ok(/createPlanTimelineChart\(yC, timeline/.test(catalog), 'giu nguyen loi goi dung lai Dashboard');
assert.ok(catalog.includes("topYearChart.data.datasets[i].backgroundColor = B_LEVEL_COLORS[lv]"), 'cot nam to theo B_LEVEL_COLORS');
assert.match(catalog, /const B_LEVEL_COLORS = \{ QHC: '#38bdf8', QHPK: '#f59e0b', QHCT: '#a78bfa' \}/);

// Dữ liệu nguồn thật tồn tại
const kt = JSON.parse(read('public/data/kien-truc/cong-trinh.json'));
assert.ok(kt.items.length > 0 && kt.items.every((x) => 'xepHang' in x));
const loai = JSON.parse(read('public/data/kien-truc/quy-che-loai-ct.json'));
assert.equal(loai.items.length, 32);
assert.equal(loai.nhom.length, 6);
const pv = JSON.parse(read('public/data/kien-truc/quy-che-pham-vi.json'));
assert.equal(pv.items.length, 24);
const inv = JSON.parse(read('public/data/invest-sheet.json'));
assert.ok(inv.rows.some((r) => String(r['MỨC ĐỘ ƯU TIÊN'] || '').includes('*')));

const shellV = /export const SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1];
assert.ok(html.includes(shellV), 'index.html SHELL_V');
assert.ok(read('public/sw.js').includes("SHELL_V = '" + shellV + "'"), 'sw.js SHELL_V');

console.log('test-bottom-panel-cef: ok', { shellV });
