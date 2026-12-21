// Ảnh vệ tinh lịch sử trong ô «Ảnh nền» (#basemapSelect): 2020/2015 Esri Wayback, 2010/2005/2000 Landsat GLS qua protocol glsexp.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('public/index.html');
const gl = await import(new URL('../public/js/maplibre/basemapGl.js', import.meta.url));

// 1. 5 option, đúng nhãn, nằm ngay sau «Esri vệ tinh» và trước «Bản đồ đường phố»; mặc định vẫn Google.
const sel = /<select id="basemapSelect"[\s\S]*?<\/select>/.exec(html);
assert.ok(sel, 'có #basemapSelect');
const opts = [...sel[0].matchAll(/<option value="([^"]+)"([^>]*)>([^<]*)<\/option>/g)].map((m) => ({ v: m[1], sel: /selected/.test(m[2]), t: m[3] }));
assert.deepEqual(opts.map((o) => o.v), ['google', 'esri', 'sat2020', 'sat2015', 'sat2010', 'sat2005', 'sat2000', 'positron']);
assert.deepEqual(opts.filter((o) => o.sel).map((o) => o.v), ['google'], 'mặc định Google vệ tinh');
const labels = {
  sat2020: 'Vệ tinh 2020 (ảnh 14/07/2020)',
  sat2015: 'Vệ tinh 2015 (ảnh 12/05/2014)',
  sat2010: 'Vệ tinh 2010 (Landsat 30 m)',
  sat2005: 'Vệ tinh 2005 (Landsat 30 m)',
  sat2000: 'Vệ tinh 2000 (Landsat 30 m, ảnh 2001)'
};
for (const [v, t] of Object.entries(labels)) {
  assert.equal(opts.find((o) => o.v === v).t, t, 'nhãn ' + v);
  assert.equal(gl.HIST_BASEMAPS[v].label, t, 'nhãn code ' + v);
}
assert.doesNotMatch(sel[0], /value="wayback"/);

// 2. Wayback: thứ tự {z}/{y}/{x}, đúng id.
assert.equal(gl.HIST_BASEMAPS.sat2020.tiles[0], 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/15423/{z}/{y}/{x}');
assert.equal(gl.HIST_BASEMAPS.sat2015.tiles[0], 'https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/31026/{z}/{y}/{x}');
assert.equal(gl.HIST_BASEMAPS.sat2020.maxzoom, 17);
assert.equal(gl.HIST_BASEMAPS.sat2015.maxzoom, 17);
assert.match(gl.WAYBACK_ATTR, /^Esri, Vantor, Earthstar Geographics/);

// 3. tile → bbox EPSG:3857, ô z13 ở Huế (x=6544, y=3716).
const b = gl.tileBBox3857(13, 6544, 3716);
const want = [11975542.0955, 1854056.5581, 11980434.0653, 1858948.5279];
b.forEach((v, i) => assert.ok(Math.abs(v - want[i]) < 1e-3, 'bbox[' + i + ']=' + v));
const z0 = gl.tileBBox3857(0, 0, 0);
assert.ok(Math.abs(z0[0] + 20037508.342789244) < 1e-6 && Math.abs(z0[3] - 20037508.342789244) < 1e-6, 'ô z0 phủ cả thế giới');

// 4. lock id từng năm có trong code và trong URL exportImage.
const src = read('public/js/maplibre/basemapGl.js');
for (const [v, id] of [['sat2010', 2244], ['sat2005', 15058], ['sat2000', 24289]]) {
  assert.equal(gl.HIST_BASEMAPS[v].glsId, id);
  assert.equal(gl.HIST_BASEMAPS[v].tiles[0], 'glsexp://' + id + '/{z}/{x}/{y}');
  assert.equal(gl.HIST_BASEMAPS[v].maxzoom, 14);
  assert.match(src, new RegExp('\\b' + id + '\\b'));
  const u = gl.glsExportUrl(id, 13, 6544, 3716);
  assert.ok(u.startsWith('https://landsat.arcgis.com/arcgis/rest/services/LandsatGLS/MS/ImageServer/exportImage?bbox=11975542.095,1854056.558,11980434.065,1858948.528&bboxSR=3857&imageSR=3857&size=256,256&format=jpg'), u);
  assert.ok(u.includes('renderingRule=' + encodeURIComponent('{"rasterFunction":"Natural Color with DRA"}')));
  assert.ok(u.includes('mosaicRule=' + encodeURIComponent('{"mosaicMethod":"esriMosaicLockRaster","lockRasterIds":[' + id + ']}')));
  assert.ok(u.endsWith('&f=image'));
}
assert.equal(gl.GLS_ATTR, 'Esri, USGS, NASA');

// 5. protocol: đăng ký một lần; lỗi/không phải ảnh → PNG trong suốt.
let calls = 0;
globalThis.maplibregl = { addProtocol: (name, fn) => { calls++; assert.equal(name, 'glsexp'); assert.equal(typeof fn, 'function'); } };
assert.equal(gl.ensureGlsProtocol(), true);
gl.ensureGlsProtocol();
assert.equal(calls, 1, 'addProtocol đúng một lần');
const bad = await gl.glsProtocolLoad({ url: 'glsexp://bad' });
assert.equal(new Uint8Array(bad.data)[1], 0x50, 'trả PNG khi URL sai');
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: false, status: 500, headers: { get: () => 'text/html' } });
const err = await gl.glsProtocolLoad({ url: 'glsexp://2244/13/6544/3716' });
assert.equal(new Uint8Array(err.data)[1], 0x50, 'trả PNG khi lỗi');
let seen = '';
globalThis.fetch = async (u) => { seen = u; return { ok: true, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff]).buffer }; };
const ok = await gl.glsProtocolLoad({ url: 'glsexp://15058/13/6544/3716' });
assert.equal(ok.data.byteLength, 3);
assert.ok(seen.includes('lockRasterIds%22%3A%5B15058%5D'), seen);
globalThis.fetch = realFetch;

// 6. Chọn nền lịch sử không bị ép về Google; lớp raster QHC trả lại đúng nền lịch sử.
assert.match(src, /isHistBasemap\(id\)\) return id;/);
assert.match(read('public/js/maplibre/qhcRasterOverlay.js'), /isHistBasemap\(mode\)/);

// 7. SHELL_V đồng bộ.
const v = /SHELL_V = '([^']+)'/.exec(read('public/js/gbaVersion.js'))[1];
assert.ok(read('public/sw.js').includes("SHELL_V = '" + v + "'"));
assert.equal((html.match(new RegExp(v, 'g')) || []).length, 3);

console.log('test-sat-history-basemap: OK');
