// Điều chỉnh cục bộ QHPK trên MapLibre: parity Leaflet adjustLayer (ranh nét đứt, che quy hoạch cũ, ảnh scan, click ranh / chọn lô trong vùng).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { wipeGrid, scanCorners, bboxOf, pointInGeom, lngLatToWorld, tileToLngLat } from '../public/js/maplibre/adjustWipeMath.js';

// Lưới ô ảnh nền: góc ảnh khớp mép ô Mercator, không vượt maxPx
const box = [107.594528, 16.462534, 107.6017915, 16.4674614];
const g = wipeGrid(box, { maxPx: 2048, zMax: 19 });
assert.ok(g, 'có lưới');
assert.ok(g.width <= 2048 && g.height <= 2048, 'không quá 2048 px');
assert.equal(g.width, (g.x1 - g.x0 + 1) * 256);
const [tl, tr, br, bl] = g.corners;
assert.ok(tl[0] <= box[0] && tl[1] >= box[3] && br[0] >= box[2] && br[1] <= box[1], 'lưới phủ kín bbox ranh');
assert.equal(tl[1], tr[1]); assert.equal(tl[0], bl[0]); assert.equal(br[0], tr[0]);
const [wx, wy] = lngLatToWorld(tl[0], tl[1], g.z);
assert.ok(Math.abs(wx - g.x0 * 256) < 1e-6 && Math.abs(wy - g.y0 * 256) < 1e-6, 'tileToLngLat ngược lngLatToWorld');
assert.deepEqual(tileToLngLat(0, 0, 0).map(v => Math.round(v)), [-180, 85]);
// Ranh lớn: tự hạ zoom
const big = wipeGrid([107.5, 16.4, 107.6, 16.5], { maxPx: 2048, zMax: 19 });
assert.ok(big && big.z < g.z && big.width <= 2048);
assert.equal(wipeGrid(null), null);

// Ảnh scan: 3 góc Leaflet [lat,lng] → 4 góc MapLibre [lng,lat] (TL, TR, BR, BL)
const sc = scanCorners({ tl: [16.4674614, 107.594528], tr: [16.4674614, 107.6017915], bl: [16.462534, 107.594528] });
assert.deepEqual(sc[0], [107.594528, 16.4674614]);
assert.deepEqual(sc[1], [107.6017915, 16.4674614]);
assert.deepEqual(sc[3], [107.594528, 16.462534]);
assert.ok(Math.abs(sc[2][0] - 107.6017915) < 1e-9 && Math.abs(sc[2][1] - 16.462534) < 1e-9);
assert.equal(scanCorners({ tl: [1, 2] }), null);

const poly = { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]] };
assert.deepEqual(bboxOf(poly), [0, 0, 10, 10]);
assert.equal(pointInGeom([1, 1], poly), true);
assert.equal(pointInGeom([5, 5], poly), false, 'lỗ');
assert.equal(pointInGeom([11, 5], poly), false);

// Nối dây: adjustLayer truyền nền che + mọi scan; adjustGl ranh nét đứt 2 px, ranh không tô nền, chỉ nét ranh chặn click lô
const al = fs.readFileSync(new URL('../public/js/adjustLayer.js', import.meta.url), 'utf8');
const gl = fs.readFileSync(new URL('../public/js/maplibre/adjustGl.js', import.meta.url), 'utf8');
assert.match(al, /wipes = paint\.filter\(\(it\) => active\.has\(it\.id\) && !wipeOff\.has\(it\.id\)\)/);
assert.match(al, /scans = items\.filter\(\(it\) => it\.scan && scanOn\.has\(it\.id\)/);
assert.match(al, /setAdjustScanOpacityGl\(id, 1 - value \/ 100\)/);
assert.doesNotMatch(al, /setGeorefImage/, 'không dùng chung image georef của công cụ');
assert.match(gl, /const RANH_DASH = \[2, 1\];/);
assert.match(gl, /'line-dasharray': RANH_DASH/);
assert.match(gl, /fillFilter: \['all', POLY, NOT_BOUNDARY\]/);
assert.match(gl, /destination-in/);
assert.match(gl, /GOOGLE_SAT_TILE_URLS/);

// Thanh «Trong suốt»: input+change → setTransparency / setPaintProperty; host không 0×0
assert.match(gl, /el\.addEventListener\('input', applyOpacity\)/);
assert.match(gl, /el\.addEventListener\('change', applyOpacity\)/);
assert.match(gl, /stopPropagation[\s\S]*capture:\s*true/);
assert.match(gl, /setPaintProperty\(SCAN_PREFIX \+ id, 'raster-opacity', opacity\)/);
assert.match(al, /el\.addEventListener\('input', applyOpacity\)/);
assert.match(al, /el\.addEventListener\('change', applyOpacity\)/);
assert.match(al, /setTransparency\(r\.dataset\.adjOp/);

// Ảnh scan JPG trên ranh ĐCCB (MapLibre groupIds + Leaflet SCAN_Z > LINE_Z)
const groupBlock = gl.slice(gl.indexOf('function groupIds'), gl.indexOf('function orderGroup'));
assert.match(groupBlock, /ITEMS\.ranh/);
assert.match(groupBlock, /SCAN_PREFIX/);
assert.ok(
  groupBlock.indexOf('ITEMS.ranh') < groupBlock.indexOf('SCAN_PREFIX'),
  'groupIds: ranh trước scan (scan nằm trên)'
);
assert.match(gl, /ANCHOR\.tools/, 'addLayer scan neo dưới slot-tools');
assert.match(al, /const LINE_Z = 449/);
assert.match(al, /const SCAN_Z = 450/);
assert.ok(
  al.indexOf('const LINE_Z = 449') < al.indexOf('const SCAN_Z = 450'),
  'Leaflet: SCAN_Z sau LINE_Z trong file và giá trị cao hơn'
);

const css = fs.readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
assert.match(css, /\.adj-scanchip-icon \{[\s\S]*?width:\s*auto\s*!important/);
assert.doesNotMatch(css, /\.adj-scanchip-icon \{[^}]*width:\s*0\s*!important/);
assert.match(css, /\.adj-pop-sec \{[\s\S]*?background:\s*var\(--bg-card\)/);
assert.match(css, /#adjDccbCard\.leaflet-popup\.dock-card \{[\s\S]*?background:\s*var\(--bg-panel\)/);

for (const f of ['lotClick.js', 'lots/index.js', 'schemeBridgeGl.js']) {
  const t = fs.readFileSync(new URL('../public/js/maplibre/' + f, import.meta.url), 'utf8');
  assert.match(t, /if \(adjustHitAt\(map, e\.point\)\) return;/, f + ' chặn click trúng nét ranh điều chỉnh');
}
assert.match(gl, /export function adjustLotFeatureAt/, 'lô điều chỉnh chọn được như lô thường');
assert.doesNotMatch(
  gl.slice(gl.indexOf('export function adjustHitAt'), gl.indexOf('function adjustLotCardProps')),
  /kind === 'lot'/,
  'adjustHitAt không nuốt click lô trong vùng'
);
const lotsIdx = fs.readFileSync(new URL('../public/js/maplibre/lots/index.js', import.meta.url), 'utf8');
assert.match(lotsIdx, /adjustLotFeatureAt\(map, point\)/, 'click lô trong vùng ĐCCB chọn lô điều chỉnh đang hiện');
console.log('test-adjust-gl-parity: ok');
