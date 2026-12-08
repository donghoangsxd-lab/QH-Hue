/**
 * Unit (không trình duyệt): manifest, height/color/filter expressions, webgl guard stub.
 *
 *   node scripts/maplibre-3d/unit.mjs
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const base = pathToFileURL(join(root, 'public/js/maplibre/buildings3d/')).href;

const {
  resolveBuildings3dEntry,
  resolveBuildings3dPmtilesUrl,
  heightExpr,
  baseExpr,
  colorByCExpr,
  colorByFloorExpr,
  floorClassExpr,
  bldgFilter,
  buildExtrusionLayerDefs,
  FLOOR_COLORS,
  VOLUME_FILL_RGBA,
  LAYER,
  SOURCE_ID,
  MIN_ZOOM,
  MAX_WEBGL_MAPS,
  buildingCardHtml,
  canAttachBuildings3d,
  disabledApi,
  initBuildings3D
} = await import(`${base}index.js`);

// --- manifest ---
assert.equal(resolveBuildings3dEntry(null), null);
assert.equal(resolveBuildings3dEntry({ files: {} }), null);
assert.equal(resolveBuildings3dEntry({ files: { 'maplibre/other.abc.pmtiles': 'x' } }), null);

const key = 'maplibre/buildings3d.b6d15ee6bd39.pmtiles';
const entry = resolveBuildings3dEntry({ files: { [key]: 'b6d15ee6bd39' } });
assert.equal(entry.key, key);
assert.equal(entry.hash, 'b6d15ee6bd39');
assert.equal(entry.urlPath, `/data/${key}`);

const fromLayers = resolveBuildings3dEntry({
  files: {},
  layers: { buildings3d: { key, hash: 'b6d15ee6bd39' } }
});
assert.equal(fromLayers.key, key);

const pm = resolveBuildings3dPmtilesUrl(
  { files: { [key]: 'b6d15ee6bd39' } },
  { baseHref: 'http://127.0.0.1:9/' }
);
assert.ok(pm.startsWith('pmtiles://'));
assert.ok(pm.includes(key));
assert.ok(pm.includes('v=b6d15ee6bd39'));

const override = resolveBuildings3dPmtilesUrl(null, {
  url: '/data/maplibre/buildings3d.b6d15ee6bd39.pmtiles',
  baseHref: 'http://127.0.0.1:9/'
});
assert.ok(override.startsWith('pmtiles://http://127.0.0.1:9/'));

// --- expressions ---
const h = heightExpr();
assert.equal(h[0], 'coalesce');
assert.deepEqual(h[1], ['to-number', ['get', 'h']]);
assert.ok(JSON.stringify(h).includes('3.3') || JSON.stringify(h).includes('tang'));

const b = baseExpr();
assert.deepEqual(b, ['coalesce', ['to-number', ['get', 'h0']], 0]);

const col = colorByFloorExpr();
assert.equal(col[0], 'match');
assert.ok(FLOOR_COLORS.every((c) => JSON.stringify(col).includes(c)));
// Không tô theo thuộc tính `c` (phân vị cũ).
assert.ok(JSON.stringify(col).includes('"fc"') || JSON.stringify(floorClassExpr()).includes('fc'));
assert.ok(!JSON.stringify(col).includes('["get","c"]') && !JSON.stringify(col).includes("['get','c']"));

const alias = colorByCExpr();
assert.deepEqual(alias, col);

// VOLUME_FILL RGB khớp hex FLOOR_COLORS
assert.equal(VOLUME_FILL_RGBA.length, 4);
for (let i = 0; i < 4; i++) {
  const [r, g, b] = VOLUME_FILL_RGBA[i];
  const hex = FLOOR_COLORS[i];
  const hr = Number.parseInt(hex.slice(1, 3), 16);
  const hg = Number.parseInt(hex.slice(3, 5), 16);
  const hb = Number.parseInt(hex.slice(5, 7), 16);
  assert.equal(r, hr, `VOLUME_FILL[${i}].r`);
  assert.equal(g, hg, `VOLUME_FILL[${i}].g`);
  assert.equal(b, hb, `VOLUME_FILL[${i}].b`);
}

const filt = bldgFilter();
assert.equal(filt[0], 'all');
assert.ok(JSON.stringify(filt).includes('mo'));
assert.ok(JSON.stringify(filt).includes('ov'));

const defs = buildExtrusionLayerDefs({ opacity: 0.9 });
assert.equal(defs.length, 3);
assert.ok(defs.every((d) => d.type === 'fill-extrusion'));
assert.equal(defs[0].id, LAYER.bldg);
assert.equal(defs[0].minzoom, MIN_ZOOM);
assert.equal(defs[1].paint['fill-extrusion-base'][0], 'coalesce');
assert.equal(SOURCE_ID, 'maplibre-buildings3d');
assert.equal(MAX_WEBGL_MAPS, 2);
assert.equal(MIN_ZOOM, 15);

// --- popup html: nhóm màu theo fc/tang, không theo c ---
const htmlFc = buildingCardHtml({ id: 'b1_2_3', tang: 4, h: 14.5, dt: 120, fc: 1, c: 3 }, 'bldg');
assert.ok(htmlFc.includes('b1_2_3'));
assert.ok(htmlFc.includes('14,5') || htmlFc.includes('14.5') || htmlFc.includes('14'));
assert.ok(htmlFc.includes('fdba74'), 'fc=1 → #fdba74, không dùng c=3');

const htmlTang = buildingCardHtml({ id: 'p1', tang: 8, role: 'tower' }, 'parts');
assert.ok(htmlTang.includes('ea580c') || htmlTang.includes('6–10') || htmlTang.includes('6-10'));

// --- webgl guard / disabled ---
assert.equal(canAttachBuildings3d(null).ok, false);
const dead = disabledApi('no-manifest');
assert.equal(dead.enabled, false);
dead.show();
dead.hide();
dead.setOpacity(1);
dead.destroy();

const noMap = initBuildings3D(null, { manifest: { files: { [key]: 'x' } } });
assert.equal(noMap.enabled, false);

const fakeMap = {
  addLayer() { throw new Error('should not add without url'); },
  addSource() { throw new Error('should not add'); },
  getLayer() { return null; },
  getSource() { return null; }
};
const silent = initBuildings3D(fakeMap, { manifest: { files: {} } });
assert.equal(silent.enabled, false);
assert.equal(silent.reason, 'no-manifest');
silent.show();

console.log('maplibre-3d unit: OK');
