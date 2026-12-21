// Chấm sáng di chuyển trên tuyến tiếp cận hạ tầng (MapLibre): phải có như Leaflet flowAnimation.js và được dọn khi đóng.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const gl = fs.readFileSync(path.join(root, 'public/js/maplibre/inspectAccessGl.js'), 'utf8');
const lf = fs.readFileSync(path.join(root, 'public/js/flowAnimation.js'), 'utf8');

// Tham chiếu Leaflet vẫn còn hiệu ứng
assert.ok(lf.includes('export function startFlowAnimation'), 'Leaflet có startFlowAnimation');

// Lớp chấm sáng GL
for (const id of ['ia-flow-dots-src', 'ia-flow-ends-src', 'ia-flow-dot-glow', 'ia-flow-dot', 'ia-flow-end']) {
  assert.ok(gl.includes(id), 'thiếu ' + id);
}
const ensure = gl.slice(gl.indexOf('function ensureGlArtifacts'), gl.indexOf('function raiseFlowLayers'));
assert.ok(ensure.includes('SRC_FLOW_DOTS') && ensure.includes('raiseFlowLayers(map)'), 'lớp chấm sáng được tạo trong ensureGlArtifacts');

// Cùng thông số Leaflet: 1 chấm/tuyến, 130 m/s, 30 khung/giây
assert.ok(/const FLOW_DOTS_PER_PATH = 1\b/.test(gl) && /const DOTS_PER_PATH = 1\b/.test(lf), 'một chấm trên mỗi tuyến');
assert.ok(/const FLOW_SPEED_MPS\s+= 130\b/.test(gl) && /const SPEED_MPS = 130\b/.test(lf), 'tốc độ 130 m/s');
assert.ok(gl.includes('const FLOW_FRAME_MS      = 1000 / 30'), 'giới hạn 30 khung/giây');

// Vòng lặp và dọn dẹp
assert.ok(gl.includes('frame = requestAnimationFrame(tick)'), 'chấm chạy theo requestAnimationFrame');
const stop = gl.slice(gl.indexOf('stop() {'), gl.indexOf('function writeGlSource'));
assert.ok(stop.includes('cancelAnimationFrame(frame)'), 'dừng hủy requestAnimationFrame');
assert.ok(stop.includes("map.off('styledata'"), 'gỡ listener styledata');
const clear = gl.slice(gl.indexOf('export function clearInspectGl'));
assert.ok(clear.includes('stopFlowGl()'), 'đóng / tra vị trí khác thì dừng chấm sáng');
const clearSrc = gl.slice(gl.indexOf('function clearGlSources'), gl.indexOf('// ---- Panel DOM'));
assert.ok(clearSrc.includes('SRC_FLOW_DOTS') && clearSrc.includes('SRC_FLOW_ENDS'), 'xóa dữ liệu chấm sáng khi dọn');

// Khởi động khi có tuyến, khởi động lại sau khi cắt tuyến tại ranh lô
const starts = gl.match(/startFlowGl\(map, rows\.filter\(r => r\.path\)/g) || [];
assert.equal(starts.length, 2, 'bật chấm sáng sau khi vẽ tuyến và sau khi cắt tuyến tại ranh lô');

// Hình học: chấm nằm trên tuyến, [lat,lng] -> GeoJSON [lng,lat]
assert.ok(gl.includes('coordinates: [ln, la]'), 'đổi [lat,lng] sang [lng,lat]');

console.log('access moving dots (MapLibre): ok');
