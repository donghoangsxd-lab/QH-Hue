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
assert.match(fsJs, /webkitRequestFullscreen/, 'webkitRequestFullscreen fallback');
assert.match(fsJs, /resize\?\.\(/, 'map.resize sau fullscreen');
assert.match(app, /initFullscreenToggle/, 'app gọi initFullscreenToggle');
assert.doesNotMatch(mobile, /requestFullscreen|webkitRequestFullscreen/, 'mobileShell không xin fullscreen');
assert.equal(manifest.display, 'fullscreen', 'manifest display fullscreen');
assert.deepEqual(
  manifest.display_override,
  ['fullscreen', 'standalone'],
  'manifest display_override'
);
assert.match(css, /height:\s*100dvh/, 'html/body hoặc fullscreen dùng 100dvh');
assert.match(css, /:fullscreen|:fullscreen[\s\S]*100dvh|html:fullscreen/, 'CSS :fullscreen cạnh-to-cạnh');
assert.match(css, /env\(safe-area-inset-/, 'safe-area-inset');
assert.match(uiSpec, /#btnFullscreen/, 'ui-spec #btnFullscreen');
assert.match(uiSpec, /#btnHideKeyboard/, 'ui-spec #btnHideKeyboard');
assert.match(uiSpec, /#weatherLine/, 'ui-spec weather ẩn phone');

// —— 4. Ô tìm gọn + căn giữa; khung khởi động TP Huế giữa hai rail ——
assert.match(css, /--quick-card-w:\s*min\(280px/, '--quick-card-w desktop 280px (~2/3 của 420)');
assert.match(css, /--quick-card-w:\s*min\(260px,\s*calc\(100vw - 170px\)\)/, '--quick-card-w phone/landscape 260px');
assert.match(css, /--quick-h:\s*29px/, '--quick-h ~80%');
assert.match(css, /\.quick-launch-cluster\s*\{[^}]*left:\s*50%/, 'ô tìm căn giữa left 50%');
assert.match(css, /\.quick-launch-cluster\s*\{[^}]*transform:\s*translateX\(-50%\)/, 'ô tìm translateX(-50%)');
assert.match(css, /\.quick-launch-cluster\s*\{[^}]*width:\s*var\(--quick-card-w\)/, 'cluster dùng --quick-card-w');
assert.match(css, /\.quick-launch-input\s*\{[^}]*font-size:\s*10\.5px/, 'font ô tìm ~80%');
assert.match(css, /\.ql-action-btn\s*\{[^}]*width:\s*21px/, 'nút × / ẩn phím nhỏ hơn ~20%');
// Mobile media query phải GIỮ căn giữa — không neo left theo phone-axis-w.
assert.match(
  css,
  /@media\s*\(\s*max-width:\s*840px[\s\S]{0,400}?\.quick-launch-cluster[\s\S]{0,200}?left:\s*50%/,
  'media phone: ô tìm left 50%'
);
assert.match(
  css,
  /@media\s*\(\s*max-width:\s*840px[\s\S]{0,400}?\.quick-launch-cluster[\s\S]{0,240}?translateX\(-50%\)/,
  'media phone: ô tìm translateX(-50%)'
);
assert.doesNotMatch(
  css,
  /@media\s*\(\s*max-width:\s*840px[\s\S]{0,500}?\.quick-launch-cluster[\s\S]{0,200}?left:\s*calc\(\s*max\(8px,\s*var\(--safe-left/,
  'media phone: không neo ô tìm sát dải trục'
);
const axes = read('public/js/maplibre/axesUi.js');
assert.match(axes, /axisDock/, 'glSidePad đo #axisDock khi panel thu');
assert.match(axes, /glTopChromePad|quickLaunchCluster/, 'padding trên chừa ô tìm');
assert.match(axes, /COLLAPSED_LEFT_MAX/, 'trần pad trái khi panel thu');
assert.match(axes, /CITY_BOUNDS_ASPECT|CITY_FRAME_FILL/, 'hộp fit khớp tỷ lệ CITY_BOUNDS');
assert.match(axes, /isCompactCityViewport/, 'padding gọn trên phone/ngang thấp');
assert.match(axes, /if\s*\(!left\)\s*left\s*=\s*280/, 'fallback left=280 chỉ trong nhánh panel mở');
assert.match(axes, /collapsed[\s\S]{0,200}280|280[\s\S]{0,80}collapsed|!collapsed[\s\S]{0,120}280/, '280 chỉ khi !collapsed');
assert.doesNotMatch(
  axes,
  /if\s*\(collapsed\)\s*\{[^}]*left\s*=\s*280/,
  'panel thu không gán left=280'
);
const engine = read('public/js/mapEngine.js');
assert.match(engine, /axisDock/, 'Leaflet sideObstruction đo axisDock');
assert.match(engine, /cityFrameTopChrome|quickLaunchCluster/, 'Leaflet padding trên chừa ô tìm');
assert.match(engine, /COLLAPSED_LEFT_MAX|CITY_BOUNDS_ASPECT/, 'Leaflet parity khung compact');
assert.match(uiSpec, /--quick-card-w|min 280px/, 'ui-spec ô tìm 280px');
assert.match(uiSpec, /điện thoại dọc\/ngang đều căn giữa|left: 50%/, 'ui-spec phone căn giữa ô tìm');
assert.match(app, /initMobileShell\(\)[\s\S]{0,500}centerOnCity/, 'MapLibre: fit lại sau initMobileShell');

console.log('test-mobile-ux: OK');
