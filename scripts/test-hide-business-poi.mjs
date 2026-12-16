// Nhãn nền vệ tinh Google (lyrs=h): ẩn POI kinh doanh (quán ăn, cửa hàng) bằng apistyle s.t:33|p.v:off.
// Dong 16/12 22:12: chấp nhận mất nhãn di tích (cùng nhóm 33). Giữ tên đường, hành chính, sông, trường, bệnh viện.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const STYLE = 'apistyle=s.t%3A33%7Cp.v%3Aoff';

const gl = read('public/js/maplibre/basemapGl.js');
const glLabels = gl.match(/https:\/\/mt\d\.google\.com\/vt\/lyrs=h[^']*/g) || [];
assert.equal(glLabels.length, 4, 'MapLibre: 4 URL nhãn Google');
for (const u of glLabels) assert.ok(u.includes(STYLE), 'MapLibre nhãn thiếu apistyle ẩn POI kinh doanh: ' + u);

const lf = read('public/js/basemap.js');
const lfLabels = lf.match(/https:\/\/mt\{s\}\.google\.com\/vt\/lyrs=h[^']*/g) || [];
assert.equal(lfLabels.length, 1, 'Leaflet: 1 URL nhãn Google');
assert.ok(lfLabels[0].includes(STYLE), 'Leaflet nhãn thiếu apistyle ẩn POI kinh doanh');

// Ảnh vệ tinh (lyrs=s) không đổi
assert.doesNotMatch(read('public/js/maplibre/googleRasterTiles.js'), /apistyle/);

// SHELL_V đồng bộ
const v = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)[1];
assert.ok(read('public/sw.js').includes("SHELL_V = '" + v + "'"));
assert.equal((read('public/index.html').match(new RegExp(v, 'g')) || []).length, 3);
console.log('test-hide-business-poi: OK');
