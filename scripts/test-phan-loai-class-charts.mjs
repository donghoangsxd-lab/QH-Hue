/**
 * Regression test – panel PHÂN LOẠI QUY HOẠCH (4 biểu đồ trục B).
 *
 * Kiểm tra tĩnh (Node, không cần browser/Canvas/Playwright) rằng tất cả 4 thay đổi
 * của commit c1eeae6e (sửa ngày 20/12/2026, bị mất bởi commit 8293ba4c ngày 22/12/2026)
 * đều có mặt sau lần phục hồi này:
 *
 *   Chart 1 – Rà soát tuổi đồ án: thẻ .catalog-age-summary bị ẩn (display:none !important)
 *             và không còn trong HTML (không có id="catalogAgeSummary" trong index.html).
 *   Chart 2 – Trạng thái đối soát: là biểu đồ cột (hàm syncStatusTickFit + AUTH_GROUPS không
 *             tồn tại trong mã cũ; authChart = null và paintAuthorityChart phải không còn).
 *   Chart 3 – Thẩm quyền phê duyệt: đã bỏ donut, dùng bảng 4 nhóm (AUTH_GROUPS, paintAuthorityTable).
 *   Chart 4 – Hồ sơ QĐ / QL / TM: không còn dòng "Đủ cả 3 loại / Thiếu cả 3 loại" ở cuối.
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function pass(msg) { console.log('  PASS', msg); }
function fail(msg) { console.error('  FAIL', msg); process.exitCode = 1; }

// ── 1. index.html: catalogAgeSummary phải đã bị xóa ──────────────────────────
const html = readFileSync(path.join(root, 'public/index.html'), 'utf8');

if (!html.includes('id="catalogAgeSummary"')) {
  pass('Chart 1: index.html không còn #catalogAgeSummary');
} else {
  fail('Chart 1 regression: index.html vẫn còn <div id="catalogAgeSummary"> → dòng < 3 năm bị cắt');
}

// ── 2. index.html: canvas catalogAuthChart phải đã bị xóa ───────────────────
if (!html.includes('id="catalogAuthChart"')) {
  pass('Chart 3: index.html không còn canvas#catalogAuthChart (đã chuyển sang bảng)');
} else {
  fail('Chart 3 regression: index.html vẫn còn <canvas id="catalogAuthChart"> → donut Thẩm quyền chưa được thay bằng bảng');
}

// ── 3. catalogTable.js: hàm cũ authChart phải không còn, hàm mới phải có ────
const js = readFileSync(path.join(root, 'public/js/catalogTable.js'), 'utf8');

if (!js.includes('let authChart = null')) {
  pass('Chart 3: catalogTable.js không còn biến authChart (donut cũ)');
} else {
  fail('Chart 3 regression: catalogTable.js vẫn còn `let authChart = null` → Thẩm quyền dùng donut cũ');
}

if (!js.includes('function paintAuthorityChart(')) {
  pass('Chart 3: catalogTable.js không còn paintAuthorityChart (donut cũ)');
} else {
  fail('Chart 3 regression: catalogTable.js vẫn còn paintAuthorityChart → Thẩm quyền dùng donut cũ');
}

if (js.includes('const AUTH_GROUPS = [')) {
  pass('Chart 3: catalogTable.js có AUTH_GROUPS (4 nhóm thẩm quyền mới)');
} else {
  fail('Chart 3 regression: catalogTable.js thiếu AUTH_GROUPS → Thẩm quyền chưa được chia 4 nhóm');
}

if (js.includes('function paintAuthorityTable(')) {
  pass('Chart 3: catalogTable.js có paintAuthorityTable');
} else {
  fail('Chart 3 regression: catalogTable.js thiếu paintAuthorityTable');
}

// ── 4. catalogTable.js: Trạng thái đối soát là cột (syncStatusTickFit) ───────
if (js.includes('function syncStatusTickFit(')) {
  pass('Chart 2: catalogTable.js có syncStatusTickFit (biểu đồ cột trạng thái)');
} else {
  fail('Chart 2 regression: catalogTable.js thiếu syncStatusTickFit → Trạng thái đối soát vẫn là donut');
}

// ── 5. catalogTable.js: paintDocsDetail không còn "Đủ cả 3 loại" ──────────
if (!js.includes('Đủ cả 3 loại')) {
  pass('Chart 4: catalogTable.js không còn dòng "Đủ cả 3 loại" ở cuối bảng Hồ sơ');
} else {
  fail('Chart 4 regression: catalogTable.js vẫn còn "Đủ cả 3 loại" → footer thừa chưa được xóa');
}

// ── 6. style.css: .catalog-age-summary phải có display:none !important ───────
const css = readFileSync(path.join(root, 'public/css/style.css'), 'utf8');

if (css.includes('.catalog-age-summary { display: none !important; }')) {
  pass('Chart 1: style.css ẩn .catalog-age-summary với !important');
} else {
  fail('Chart 1 regression: style.css thiếu .catalog-age-summary { display: none !important; } → ghi chú vàng vẫn hiện và chiếm chỗ trong khung Rà soát tuổi');
}

// ── 7. style.css: .catalog-auth-table phải có CSS ────────────────────────────
if (css.includes('.catalog-auth-table {')) {
  pass('Chart 3: style.css có .catalog-auth-table CSS');
} else {
  fail('Chart 3 regression: style.css thiếu .catalog-auth-table CSS → bảng Thẩm quyền không có kiểu dáng');
}

// ── 8. SHELL_V nhất quán và > origin/main (20261222h) ───────────────────────
const gbaV = readFileSync(path.join(root, 'public/js/gbaVersion.js'), 'utf8');
const swV = readFileSync(path.join(root, 'public/sw.js'), 'utf8');

const matchGba = gbaV.match(/SHELL_V = '([\w]+)'/);
const matchSw = swV.match(/const SHELL_V = '([\w]+)'/);
const matchHtmlStyle = html.match(/style\.css\?v=([\w]+)/);
const matchHtmlApp = html.match(/app\.js\?v=([\w]+)/);
const matchHtmlComment = html.match(/SHELL_V ([\w]+) \(/);

const versions = [matchGba?.[1], matchSw?.[1], matchHtmlStyle?.[1], matchHtmlApp?.[1], matchHtmlComment?.[1]];
const allSame = versions.every((v) => v && v === versions[0]);
if (allSame) {
  pass(`SHELL_V nhất quán ở cả 5 chỗ: ${versions[0]}`);
} else {
  fail(`SHELL_V không nhất quán: gbaVersion=${versions[0]}, sw=${versions[1]}, style.css?v=${versions[2]}, app.js?v=${versions[3]}, comment=${versions[4]}`);
}

const v = versions[0] || '';
if (v > '20261222h') {
  pass(`SHELL_V ${v} > origin/main 20261222h`);
} else {
  fail(`SHELL_V ${v} không lớn hơn origin/main 20261222h`);
}

console.log('\ntest-phan-loai-class-charts done.');
