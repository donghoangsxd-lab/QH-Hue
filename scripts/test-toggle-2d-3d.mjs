/**
 * Regression: nút 2D/3D trên cột công cụ phải (MapLibre) + bỏ nút «Xem 3D» trong panel tiếp cận hạ tầng.
 *   node scripts/test-toggle-2d-3d.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('public/index.html');
const css = read('public/css/style.css');
const engine = read('public/js/mapEngine.js');
const wire = read('public/js/maplibre/toolbarWire.js');
const mod = read('public/js/maplibre/toggle2d3d.js');

// 1. Nút nằm trong cột công cụ phải, cùng khuôn ui-btn-format, ngay sau nhóm Khung nhìn.
const toolbar = html.slice(html.indexOf('class="map-toolbar"'), html.indexOf('id="whatsNewPanel"'));
assert.match(toolbar, /<button type="button" class="ui-btn-format tb-2d3d" id="btnToggle2d3d"[^>]*aria-pressed="false"><span class="tb-2d3d-label">3D<\/span><\/button>/, 'thiếu nút 2D/3D trong cột phải');
const ids = [...toolbar.matchAll(/id="(btn[^"]+)"/g)].map((m) => m[1]);
assert.ok(ids.indexOf('btnToggle2d3d') > ids.indexOf('btnViewMenu'), 'nút 2D/3D đứng sau nhóm Khung nhìn');
assert.ok(ids.indexOf('btnToggle2d3d') < ids.indexOf('btnSketch'), 'nút 2D/3D đứng trước Phác thảo');
assert.ok(!ids.includes('btnFaq'), 'Hỏi đáp không còn trên rail');
assert.match(html, /id="btnToggle2d3d" title="Bật chế độ xem 3D"/, 'tooltip mặc định');
assert.match(css, /\.map-toolbar #btnToggle2d3d \.tb-2d3d-label/, 'nhãn nút 2D/3D có style');

// 2. Gắn khi boot thanh công cụ MapLibre.
assert.match(wire, /import\('\.\/toggle2d3d\.js'\)/, 'toolbarWire nạp toggle2d3d');
assert.match(wire, /initToggle2d3d\(\)/, 'toolbarWire gọi initToggle2d3d');

// 3. Hành vi bật 3D: giữ tâm, zoom >= 15, pitch 60 / 600 ms, hiện nhà 3D, lưu gbaWasChecked.
assert.match(mod, /pitch: PITCH_3D, duration: 600/, 'easeTo pitch 60 trong 600 ms');
assert.match(mod, /const PITCH_3D = 60/);
assert.match(mod, /if \(\(map\.getZoom\?\.\(\) \|\| 0\) < 15\) ease\.zoom = 15;/, 'chỉ nâng zoom lên 15 khi đang < 15');
assert.doesNotMatch(mod, /ease\.center|center:/, 'không dời tâm bản đồ');
assert.match(mod, /s\.gbaWasChecked = !!document\.getElementById\('chk_gba'\)\?\.checked;/, 'lưu gbaWasChecked');
assert.match(mod, /b3dApi\(\)\?\.show\?\.\(\)/, 'bật nhà 3D');
assert.match(mod, /s\.pitchMode = true;/, 'đặt pitchMode để wireBoot giữ extrusion');

// 4. Về 2D: pitch 0, bearing 0, 500 ms; ẩn nhà 3D nếu chk_gba không bật trước đó.
assert.match(mod, /map\.easeTo\(\{ pitch: 0, bearing: 0, duration: 500 \}\)/, 'về 2D pitch 0 bearing 0');
assert.match(mod, /if \(keep\) b3dApi\(\)\?\.show\?\.\(\);\s*else b3dApi\(\)\?\.hide\?\.\(\);/, 'trả nhà 3D theo chk_gba');

// 5. Nhãn / trạng thái nút.
assert.match(mod, /label\.textContent = on \? '2D' : '3D';/, '3D → nhãn 2D, 2D → nhãn 3D');
assert.match(mod, /btn\.classList\.toggle\('active', on\)/, 'active khi đang 3D');
assert.match(mod, /'Quay lại chế độ 2D \(Esc\)' : 'Bật chế độ xem 3D'/, 'tooltip theo trạng thái');

// 6. Esc và đồng bộ pitchend.
assert.match(mod, /e\.key !== 'Escape' \|\| e\.defaultPrevented/, 'Esc');
assert.match(mod, /if \(escBusy\(\)\) return;/, 'Esc không cướp khi đang vẽ / đo / mở hộp thoại');
assert.match(mod, /tools-active/, 'Esc bỏ qua khi phiên phác thảo đang mở');
assert.match(mod, /map\.on\('pitchend'/, 'đồng bộ khi la bàn / kéo nghiêng');

// 7. Bỏ hẳn nút «Xem 3D» trong panel tiếp cận hạ tầng (dùng chung MapLibre + Leaflet).
assert.doesNotMatch(engine, /point3dButton|pp-3d|Xem 3D/, 'panel tiếp cận hạ tầng vẫn còn nút Xem 3D');
assert.doesNotMatch(css, /\.pp-3d/, 'còn CSS nút pp-3d');
assert.doesNotMatch(html, /pp-3d/, 'còn nút pp-3d trong index.html');
const inspect = engine.slice(engine.indexOf('export function buildInspectResult'), engine.indexOf('export function buildInspectResult') + 3000);
assert.match(inspect, /MẬT ĐỘ HẠ TẦNG TẠI VỊ TRÍ[\s\S]*?<\/div>\s*<div class="pp-row"><span>Tọa độ<\/span>/, 'tiêu đề panel nối thẳng tới dòng Tọa độ, không khoảng thừa');

console.log('test-toggle-2d-3d: ok');
