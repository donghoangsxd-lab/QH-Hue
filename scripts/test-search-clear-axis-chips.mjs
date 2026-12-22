/**
 * Cấu trúc UI: nút × + chip trục khác nằm sau thanh tìm; gợi ý ESC dưới thanh tìm;
 * CSS chip A/C/D/E khớp ô vuông + gap toolbar bên phải bản đồ.
 * Pure Node — không Playwright / WebGL.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const html = read('public/index.html');
const css = read('public/css/style.css');

const clusterMatch = html.match(
  /id="quickLaunchCluster"[\s\S]*?id="quickLaunch"[\s\S]*?id="quickLaunchTrailing"[\s\S]*?<\/div>\s*<\/div>\s*<p class="esc-hint"/
);
assert.ok(clusterMatch, 'quickLaunchCluster phải bọc quickLaunch + trailing rồi escHint');

const trailing = html.slice(
  html.indexOf('id="quickLaunchTrailing"'),
  html.indexOf('id="escHint"')
);
assert.match(trailing, /id="btnClearProject"/, 'nút × phải nằm trong trailing sau thanh tìm');
assert.match(trailing, /id="axisForeignStrip"/, 'dãy chip trục phải nằm trong trailing sau thanh tìm');
assert.ok(
  trailing.indexOf('btnClearProject') < trailing.indexOf('axisForeignStrip'),
  'nút × đứng trước dãy chip trục trong cùng hàng sau thanh tìm'
);

const afterLaunch = html.slice(html.indexOf('id="quickLaunch"'));
assert.match(
  afterLaunch,
  /id="escHint"[^>]*>\s*Bấm ESC để bỏ chọn\s*</,
  'dòng gợi ý «Bấm ESC để bỏ chọn» ngay dưới thanh tìm (trong cluster)'
);
assert.doesNotMatch(html, /id="escHint"[^>]*>\s*Bấm ESC để thoát\s*</);

assert.match(css, /\.quick-launch-trailing\s*\{[^}]*gap:\s*6px/);
assert.match(css, /\.map-toolbar\s*\{[^}]*gap:\s*6px/);

const chipBlock = css.match(/\.axis-foreign-chip\s*\{[^}]+\}/);
assert.ok(chipBlock, 'có khối .axis-foreign-chip');
assert.match(chipBlock[0], /width:\s*var\(--tb-btn\)/);
assert.match(chipBlock[0], /height:\s*var\(--tb-btn\)/);
assert.match(chipBlock[0], /min-width:\s*var\(--tb-btn\)/);
assert.match(chipBlock[0], /border-radius:\s*var\(--r-lg\)/);
assert.match(chipBlock[0], /box-shadow:\s*0 3px 10px/);

const tbBtn = css.match(/\.map-toolbar\s+\.ui-btn-format\s*\{[^}]+\}/);
assert.ok(tbBtn, 'có khối .map-toolbar .ui-btn-format');
assert.match(tbBtn[0], /width:\s*var\(--tb-btn\)/);
assert.match(tbBtn[0], /height:\s*var\(--tb-btn\)/);
assert.match(tbBtn[0], /border-radius:\s*var\(--r-lg\)/);
assert.match(tbBtn[0], /box-shadow:\s*0 3px 10px/);

assert.match(css, /\.axis-foreign-strip\s*\{[^}]*gap:\s*6px/);
assert.match(css, /#btnClearProject\s*\{[\s\S]*?width:\s*var\(--tb-btn\)/);
assert.match(css, /#btnClearProject\s*\{[\s\S]*?height:\s*var\(--tb-btn\)/);

console.log('ok search-clear-axis-chips');
