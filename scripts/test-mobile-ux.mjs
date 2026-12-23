/**
 * UX điện thoại: ẩn weather, nút ẩn bàn phím + blur, toàn màn hình + manifest.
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
const qs = read('public/js/quickSearch.js');
const fsJs = read('public/js/fullscreenToggle.js');
const app = read('public/js/app.js');
const mobile = read('public/js/mobileShell.js');
const uiSpec = read('docs/ui-spec.md');
const manifest = JSON.parse(read('public/manifest.webmanifest'));

// —— 1. Weather ẩn trên phone (dọc + ngang), desktop vẫn có markup ——
assert.match(html, /id="weatherLine"/, 'có #weatherLine');
assert.match(html, /class="weather-line"/, 'có .weather-line');
assert.match(
  css,
  /@media\s*\(\s*max-width:\s*768px\s*\)\s*\{[^}]*\.weather-line[^}]*display:\s*none\s*!important/s,
  'ẩn .weather-line khi max-width 768px (dọc)'
);
assert.match(
  css,
  /pointer:\s*coarse[^\{]*max-height:\s*560px[\s\S]{0,200}\.weather-line[\s\S]{0,80}display:\s*none\s*!important/,
  'ẩn .weather-line khi pointer coarse + max-height 560px (ngang)'
);
assert.match(
  css,
  /hover:\s*none[\s\S]{0,80}pointer:\s*coarse[\s\S]{0,80}max-width:\s*1024px[\s\S]{0,200}\.weather-line[\s\S]{0,80}display:\s*none\s*!important/,
  'ẩn .weather-line khi hover:none + coarse + max-width 1024px'
);
assert.match(
  css,
  /html\.is-phone\s+\.weather-line[\s\S]{0,80}display:\s*none\s*!important/,
  'ẩn .weather-line khi html.is-phone'
);
assert.match(css, /\.weather-line\s*\{[\s\S]{0,200}position:\s*absolute/, 'desktop vẫn có kiểu .weather-line');

// —— 2. Ẩn bàn phím + enterkeyhint + blur ——
assert.match(html, /id="btnHideKeyboard"/, 'có #btnHideKeyboard');
assert.match(html, /id="btnQuickClear"/, 'có #btnQuickClear cạnh nút ẩn phím');
assert.match(html, /aria-label="Ẩn bàn phím"/, 'aria-label Ẩn bàn phím');
assert.match(html, /title="Ẩn bàn phím"/, 'title Ẩn bàn phím');
assert.match(html, /id="i-keyboard-hide"/, 'icon i-keyboard-hide');
assert.match(
  html,
  /id="quickLaunchInput"[^>]*enterkeyhint="search"/,
  'quickLaunchInput enterkeyhint=search'
);
assert.match(css, /#btnHideKeyboard/, 'CSS #btnHideKeyboard');
assert.match(css, /\.ql-action-btn/, 'CSS .ql-action-btn');
assert.match(qs, /btnHideKeyboard/, 'quickSearch gắn btnHideKeyboard');
assert.match(qs, /preventDefault/, 'preventDefault khi ẩn phím');
assert.match(qs, /\.blur\s*\(/, 'blur ô tìm');
assert.match(qs, /function blurSearch/, 'blurSearch');
assert.match(qs, /wireMapBlurOnce/, 'blur khi chạm bản đồ');
assert.match(qs, /Enter[\s\S]{0,120}blurSearch|blurSearch[\s\S]{0,80}Enter/, 'Enter gọi blur');
assert.match(qs, /openResult[\s\S]{0,80}blurSearch|blurSearch[\s\S]{0,40}openResult/, 'chọn kết quả blur');

// —— 3. Fullscreen toggle + manifest + viewport ——
assert.match(html, /id="btnFullscreen"/, 'có #btnFullscreen');
assert.match(html, /title="Toàn màn hình"/, 'title Toàn màn hình');
assert.match(html, /viewport-fit=cover/, 'viewport-fit=cover');
assert.match(html, /mobile-web-app-capable" content="yes"/, 'mobile-web-app-capable');
assert.match(html, /apple-mobile-web-app-capable" content="yes"/, 'apple-mobile-web-app-capable');
assert.match(fsJs, /requestFullscreen/, 'requestFullscreen');
assert.match(fsJs, /exitFullscreen|webkitExitFullscreen/, 'exitFullscreen');
assert.match(fsJs, /fullscreenchange/, 'fullscreenchange');
assert.match(fsJs, /webkitfullscreenchange/, 'webkitfullscreenchange');
assert.match(fsJs, /navigationUI:\s*'hide'/, 'navigationUI hide');
assert.match(fsJs, /resize\?\.\(/, 'map.resize sau fullscreen');
assert.match(app, /initFullscreenToggle/, 'app gọi initFullscreenToggle');
assert.doesNotMatch(mobile, /requestFullscreen|webkitRequestFullscreen/, 'mobileShell không xin fullscreen');
assert.equal(manifest.display, 'fullscreen', 'manifest display fullscreen');
assert.deepEqual(
  manifest.display_override,
  ['fullscreen', 'standalone'],
  'manifest display_override'
);
assert.match(uiSpec, /#btnFullscreen/, 'ui-spec #btnFullscreen');
assert.match(uiSpec, /#btnHideKeyboard/, 'ui-spec #btnHideKeyboard');
assert.match(uiSpec, /#weatherLine/, 'ui-spec weather ẩn phone');

console.log('test-mobile-ux: OK');
