/**
 * Regression: ranh ĐCCB rõ hơn + bảng hồ sơ ĐCCB trên MapLibre có nền tối.
 *  - Ranh ĐCCB MapLibre (adj-items-ranh): xanh dương đậm #0052ff (trước cyan nhạt #22d3ee),
 *    3,2 px nét đứt [4, 2], có lớp viền nền trắng adj-items-ranh-casing bên dưới; rê chuột vẫn xanh dương.
 *  - Leaflet adjustLayer + chú giải .project-layer-dot.adjust đồng bộ xanh dương.
 *  - Bảng hồ sơ ĐCCB MapLibre dựng đủ .leaflet-popup-content-wrapper > .leaflet-popup-content (nền tối),
 *    nút đóng là <a> và CSS đặt position:absolute góc trên phải; wrapper adj-dock có nền tối.
 *
 *   node scripts/test-dccb-blue-border.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

const gl = read('public/js/maplibre/adjustGl.js');
assert.match(gl, /const RANH = '#0052ff';/, 'ranh ĐCCB xanh dương đậm #0052ff');
assert.doesNotMatch(gl, /'#(22d3ee|a5f3fc)'/, 'không còn cyan nhạt trên ranh ĐCCB MapLibre');
assert.doesNotMatch(gl, /#a5f3fc/, 'rê chuột ranh ĐCCB không còn cyan sáng');

const casingAt = gl.indexOf('id: ITEMS.ranhCasing');
const ranhAt = gl.indexOf('id: ITEMS.ranh,');
assert.ok(casingAt > 0 && ranhAt > casingAt, 'lớp viền nền trắng thêm trước (nằm dưới) nét ranh xanh');
const casing = gl.slice(casingAt, ranhAt);
assert.match(casing, /'line-color': RANH_CASING/, 'casing dùng màu trắng tương phản');
assert.match(gl, /const RANH_CASING = 'rgba\(255,255,255,0\.92\)';/);
assert.match(gl, /const RANH_CASING_W = ([\d.]+);/);
assert.match(gl, /const RANH_W = ([\d.]+);/);
const casingW = Number((gl.match(/const RANH_CASING_W = ([\d.]+);/) || [])[1]);
const w = Number((gl.match(/const RANH_W = ([\d.]+);/) || [])[1]);
assert.ok(casingW >= 5 && casingW <= 6, 'casing trắng mảnh ~5–6 px, đang ' + casingW);
assert.match(gl, /ITEMS\.circle, ITEMS\.ranhCasing, ITEMS\.ranh/, 'thứ tự lớp: casing dưới nét ranh');

const ranh = gl.slice(ranhAt, gl.indexOf('}, ANCHOR.tools);', ranhAt));
assert.match(ranh, /'line-color': \['case', \['boolean', \['feature-state', 'hover'\], false\], RANH_HOVER, RANH\]/);
assert.ok(w >= 3 && w <= 3.5, 'nét xanh dương 3–3,5 px, đang ' + w);
assert.ok(w < casingW, 'nét xanh nằm trong casing trắng');
assert.match(ranh, /'line-dasharray': \[4, 2\]/, 'nét đứt rõ gọn [4, 2]');
assert.match(ranh, /filter: \['==', \['get', 'kind'\], 'boundary'\]/, 'giữ lọc ranh hồ sơ');

const al = read('public/js/adjustLayer.js');
assert.match(al, /const CYAN = '#0052ff';/, 'Leaflet ranh ĐCCB đồng bộ xanh dương');
assert.match(al, /line\.on\('click'/, 'vẫn bấm được vào ranh ĐCCB');

// Bảng hồ sơ ĐCCB MapLibre — trong #planInfoSlot, vẫn giữ wrapper nền tối + nút đóng <a>
const ml = al.slice(al.indexOf("wrap.dataset.mlAdj = '1';"), al.indexOf('box._popup =', al.indexOf("wrap.dataset.mlAdj = '1';")));
assert.match(ml, /cwrap\.className = 'leaflet-popup-content-wrapper';/, 'bảng MapLibre có wrapper mang nền tối');
assert.match(ml, /content\.className = 'leaflet-popup-content';/);
assert.match(ml, /cwrap\.appendChild\(content\);\s*wrap\.appendChild\(cwrap\);/, 'wrapper nằm trong khung popup');
assert.match(ml, /content\.appendChild\(box\);/, 'nội dung bảng nằm trong wrapper');
assert.match(ml, /const close = document\.createElement\('a'\);/, 'nút đóng là <a> như Leaflet');
assert.match(ml, /placeAdjCardInLeftPanelMl\(wrap\)/, 'MapLibre gắn thẻ ĐCCB vào panel trái');
assert.doesNotMatch(ml, /wrap\.appendChild\(box\);/, 'không gắn thẳng nội dung vào .adj-dock (mất nền)');

const css = read('public/css/style.css');
const dock = css.slice(css.indexOf('.adj-dock .leaflet-popup-content-wrapper {'));
const dockBlock = dock.slice(0, dock.indexOf('}'));
assert.match(dockBlock, /background-color: rgba\(30, 41, 59, 0\.96\) !important;/, 'nền tối đục cho bảng ĐCCB');
const closeRule = (css.match(/\.adj-popup \.leaflet-popup-close-button \{[^}]*\}/) || [''])[0];
assert.match(closeRule, /position: absolute;/, 'nút đóng đặt tuyệt đối');
assert.match(closeRule, /right: 8px !important;/, 'nút đóng ở góc trên phải');
assert.match(css, /\.project-layer-dot\.adjust \{[^}]*#0052ff/, 'chú giải ĐCCB đồng bộ xanh dương');

console.log('test-dccb-blue-border: OK', { w, casingW });
