// Hồi quy P2: vùng phục vụ (nút ● vùng phủ, giả lập bán kính chung, viewLink bf) trục D trên MapLibre khớp Leaflet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const ml = read('public/js/maplibre/serviceAreaBuffers.js');
const lf = read('public/js/mapEngine.js');
const vl = read('public/js/viewLink.js');
const infra = read('public/js/maplibre/infra/index.js');
const st = read('public/js/state.js');
const html = read('public/index.html');

// 1. Được gắn vào MapLibre.
assert.match(infra, /import \{ initServiceAreaBuffers \} from '\.\.\/serviceAreaBuffers\.js'/);
assert.match(infra, /initServiceAreaBuffers\(map\)/);

// 2. Đủ 14 nhóm nút ● của panel trục D, khóa theo BUFFER_KEYS.
const keys = [...html.matchAll(/class="btn-dot-buffer" data-buffer="(b\d+)"/g)].map((m) => m[1]);
assert.equal(keys.length, 13); // b14 (NOXH) không có nút ● trên panel
for (const k of keys) assert.ok(st.includes('"' + k + '"'), 'BUFFER_KEYS thiếu ' + k);
assert.match(ml, /document\.addEventListener\('click', onClick\)/);
assert.match(ml, /closest\?\.\('\.btn-dot-buffer'\)/);
assert.match(ml, /btn\.setAttribute\('aria-pressed', String\(active\)\)/);

// 3. Điều kiện lọc vòng giống Leaflet syncBuffer.
for (const frag of [
  'if (type === "12-CSD" && !approved) return;',
  'const radius = effectiveRadius(p);',
  'if (!(radius > 0)) return;',
  '!ntPointVisible(p)'
]) assert.ok(lf.includes(frag), 'Leaflet đổi: ' + frag);
assert.ok(ml.includes("if (type === '12-CSD' && !approved) continue;"));
assert.ok(ml.includes('const radius = effectiveRadius(p);'));
assert.ok(ml.includes('if (!(radius > 0)) continue;'));
assert.ok(ml.includes('!ntPointVisible(p)'));
assert.ok(lf.includes('const BUFFER_VIEW_PAD = 0.25;') && ml.includes('const BUFFER_VIEW_PAD = 0.25;'));

// 4. Kiểu vòng: dùng chung getBufferStyle (duyệt: màu nhóm, 6,6, 0.12; chưa duyệt: #f87171, 4,4, 0.10).
assert.match(st, /color: '#f87171', weight: 2\.2, dashArray: '4, 4', fillColor: '#f87171', fillOpacity: 0\.10/);
assert.match(st, /return \{ color, weight: 2\.2, dashArray: '6, 6', fillColor: color, fillOpacity: 0\.12 \}/);
assert.match(ml, /getBufferStyle\(type, a\)/);
assert.match(ml, /'line-dasharray': \['literal', dash\]/);
assert.match(ml, /Number\(s\.trim\(\)\) \/ st\.weight/);
// Nền chồng không đậm thêm: hợp các vòng cùng nhóm × trạng thái.
assert.match(ml, /unionFeatures\(fills\[g\]\)/);
// Không che click điểm / lô: lớp vùng phủ chèn dưới lớp điểm HTXH.
assert.match(ml, /const before = firstPointLayer\(\)/);
assert.match(ml, /infra-ht-\(circle\|pending\|icon\)/);

// 5. Theo khung nhìn HT / QH (htScenario) + lọc phường đang chọn.
assert.match(ml, /import \{ htPointsForView \} from '\.\/htScenario\.js'/);
assert.match(ml, /htPointsForView\(\) \|\| \[\]/);
assert.match(ml, /wardNameAt\(Number\(p\.lat\), Number\(p\.lng\)\) === ward/);
assert.match(ml, /onViewChange\(\(\) => scheduleRefresh\(\)\)/);
assert.match(ml, /document\.addEventListener\('infra:ready', onData\)/);

// 6. Giả lập bán kính chung (inputIsoRadius) 50–5000 m như Leaflet app.js.
assert.match(ml, /getElementById\('inputIsoRadius'\)/);
assert.match(ml, /state\.globalBufferRadiusOverride = next/);
assert.match(ml, /const RADIUS_MIN = 50;/);
assert.match(ml, /const RADIUS_MAX = 5000;/);

// 7. viewLink bf: lưu khi chia sẻ, khôi phục khi mở link trên MapLibre; Leaflet giữ nguyên.
assert.match(vl, /window\.__qhMlBuffers/);
assert.match(vl, /m\.applyLinkBuffers\(want\)/);
assert.match(vl, /\? mlBuf\.activeKeys\(\)/);
assert.match(vl, /map\.hasLayer\(layers\[key\]\)/);
assert.match(ml, /applyLinkBuffers,/);
assert.match(ml, /activeKeys: \(\) => KEYS\.filter/);

// 8. Rời trục D: dọn vùng phủ + nút ●.
assert.match(ml, /left = lastAxis === 'xahoi' && ax !== 'xahoi'/);
assert.match(ml, /for \(const key of KEYS\) if \(on\.has\(key\)\) setBuffer\(key, false\)/);
const cn = read('public/js/chuyenNganh.js');
assert.match(cn, /\.btn-dot-buffer\[aria-pressed="true"\]/);

// 9. Không đụng heatmap.
assert.doesNotMatch(ml, /heatmap/i);

console.log('test-ml-service-area-buffers: ok');
