/**
 * Regression: ranh ĐCCB mảnh, nét đứt dày, không nền trắng + bảng hồ sơ ĐCCB trên MapLibre có nền tối.
 *  - Ranh ĐCCB MapLibre (adj-items-ranh): xanh dương đậm #0052ff, 1,8 px nét đứt [2, 1],
 *    không lớp viền nền trắng adj-items-ranh-casing; rê chuột vẫn xanh dương.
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

assert.doesNotMatch(gl, /id: ITEMS\.ranhCasing/, 'không vẽ lớp viền nền trắng dưới nét ranh');
assert.doesNotMatch(gl, /ITEMS\.ranhCasing, ITEMS\.ranh/, 'không xếp casing dưới nét ranh');
assert.match(gl, /RANH_CASING_OLD = 'adj-items-ranh-casing'/, 'gỡ casing cũ nếu còn trên map');
assert.match(gl, /const RANH_W = ([\d.]+);/);
const w = Number((gl.match(/const RANH_W = ([\d.]+);/) || [])[1]);
assert.ok(w >= 1.6 && w <= 2, 'nét xanh dương mảnh 1,6–2 px, đang ' + w);

const ranhAt = gl.indexOf('id: ITEMS.ranh,');
const ranh = gl.slice(ranhAt, gl.indexOf('}, ANCHOR.tools);', ranhAt));
assert.match(ranh, /'line-color': \['case', \['boolean', \['feature-state', 'hover'\], false\], RANH_HOVER, RANH\]/);
assert.match(gl, /const RANH_DASH = \[2, 1\];/, 'nét đứt dày [2, 1]');
assert.match(ranh, /'line-dasharray': RANH_DASH/, 'ranh dùng nét đứt dày');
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
assert.match(dockBlock, /background-color: var\(--bg-panel\) !important;/, 'nền tối đục cho bảng ĐCCB');
const closeRule = (css.match(/\.adj-popup \.leaflet-popup-close-button \{[^}]*\}/) || [''])[0];
assert.match(closeRule, /position: absolute;/, 'nút đóng đặt tuyệt đối');
assert.match(closeRule, /right: 4px !important;/, 'nút đóng ở góc trên phải');
assert.match(css, /\.project-layer-dot\.adjust \{[^}]*#0052ff/, 'chú giải ĐCCB đồng bộ xanh dương');
assert.doesNotMatch(css, /\.adj-glow \{[^}]*#ffffff/, 'rê chuột Leaflet không còn quầng trắng dưới nét');

const alLine = read('public/js/adjustLayer.js');
assert.match(alLine, /weight: 1\.6, opacity: 1, dashArray: '4 2\.5'/, 'Leaflet ranh mảnh, nét đứt dày');

console.log('test-dccb-blue-border: OK', { w });
