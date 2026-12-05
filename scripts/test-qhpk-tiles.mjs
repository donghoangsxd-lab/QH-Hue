// PMTiles QHPK: cờ lazy mặc định, index, tile, móc vẽ. Không đọc file lô.
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { PMTiles } from 'pmtiles';
import {
  qhpkTilesOn, qhpkTilesLazy, isQhpkTileFile, QHPK_TILE_SCHEMES, QHPK_TILE_SCHEME,
  QHPK_TILE_MIN_Z, QHPK_TILE_DETAIL_Z, qhpkTileLotsDefault, setQhpkTileLots, clearQhpkTileLotsOff
} from '../public/js/qhpkTiles.js';

const require = createRequire(import.meta.url);
const vtMod = require('@mapbox/vector-tile');
const VectorTile = vtMod.VectorTile || vtMod.default?.VectorTile;
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;
const LAYER = 'lots';

assert.equal(qhpkTilesOn(''), true);
assert.equal(qhpkTilesOn('?lotTiles=1'), true);
assert.equal(qhpkTilesOn('?lotTiles=lazy'), true);
assert.equal(qhpkTilesLazy(''), true);
assert.equal(qhpkTilesLazy('?lotTiles=lazy'), true);
assert.equal(qhpkTilesLazy('?lotTiles=1'), false);
assert.equal(QHPK_TILE_MIN_Z, 10);
assert.equal(QHPK_TILE_DETAIL_Z, 13);
assert.equal(qhpkTilesOn('?lotTiles=0'), false);
assert.equal(qhpkTilesLazy('?lotTiles=0'), false);
const sampleName = QHPK_TILE_SCHEMES[0].name;
assert.equal(qhpkTileLotsDefault(sampleName, ''), true);
assert.equal(qhpkTileLotsDefault(sampleName, '?lotTiles=lazy'), true);
assert.equal(qhpkTileLotsDefault(sampleName, '?lotTiles=0'), false);
assert.equal(qhpkTileLotsDefault(sampleName, '?lotTiles=1'), false);
setQhpkTileLots(sampleName, false);
assert.equal(qhpkTileLotsDefault(sampleName, ''), false);
setQhpkTileLots(sampleName, true);
assert.equal(qhpkTileLotsDefault(sampleName, ''), true);
clearQhpkTileLotsOff();
assert.ok(QHPK_TILE_SCHEMES.length > 5);
assert.equal(QHPK_TILE_SCHEME, QHPK_TILE_SCHEMES[0].name);
const names = new Set();
QHPK_TILE_SCHEMES.forEach(s => {
  assert.equal(isQhpkTileFile(s.name), true);
  assert.ok(!names.has(s.name));
  names.add(s.name);
  assert.ok(Array.isArray(s.bbox) && s.bbox.length === 4);
});
assert.equal(isQhpkTileFile('QHPK không có trong index'), false);

const files = fs.readdirSync('public/data/qhpk-pilot').filter(f => f.endsWith('.pmtiles'));
assert.equal(files.length, QHPK_TILE_SCHEMES.length);
let bytes = 0;
for (const scheme of QHPK_TILE_SCHEMES) {
  const file = path.join('public/data/qhpk-pilot', `${scheme.slug}.pmtiles`);
  const stat = fs.statSync(file);
  assert.ok(stat.size < 25 * 1024 * 1024);
  assert.ok(stat.size > 32);
  const buf = fs.readFileSync(file);
  assert.equal(buf.subarray(0, 7).toString('ascii'), 'PMTiles');
  assert.equal(buf[100], QHPK_TILE_MIN_Z);
  assert.equal(buf[101], 16);
  bytes += stat.size;
}

const sample = path.join('public/data/qhpk-pilot', `${QHPK_TILE_SCHEMES[0].slug}.pmtiles`);
const fd = fs.openSync(sample, 'r');
const archive = new PMTiles({
  getKey: () => sample,
  getBytes: async (offset, length) => {
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, offset);
    return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
  }
});
const header = await archive.getHeader();
assert.equal(header.minZoom, QHPK_TILE_MIN_Z);
assert.equal(header.maxZoom, 16);
let lowFeat = 0;
let tagged = 0;
const lat2yAt = (lat, n) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
};
for (let z = header.minZoom; z < QHPK_TILE_DETAIL_Z && !lowFeat; z += 1) {
  const n = 2 ** z;
  const x0 = Math.floor(((header.minLon + 180) / 360) * n);
  const x1 = Math.floor(((header.maxLon + 180) / 360) * n);
  const y0 = lat2yAt(header.maxLat, n);
  const y1 = lat2yAt(header.minLat, n);
  for (let x = x0; x <= x1 && !lowFeat; x += 1) {
    for (let y = y0; y <= y1 && !lowFeat; y += 1) {
      const tile = await archive.getZxy(z, x, y);
      if (!tile?.data) continue;
      const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
      if (!layer || !layer.length) continue;
      const props = layer.feature(0).properties;
      assert.ok(props.l);
      assert.equal(String(props.s), QHPK_TILE_SCHEMES[0].slug);
      assert.equal(String(props.i || ''), '');
      lowFeat += 1;
    }
  }
}
assert.equal(lowFeat, 1);
for (let z = QHPK_TILE_DETAIL_Z; z <= header.maxZoom && !tagged; z += 1) {
  const n = 2 ** z;
  const x0 = Math.floor(((header.minLon + 180) / 360) * n);
  const x1 = Math.floor(((header.maxLon + 180) / 360) * n);
  const y0 = lat2yAt(header.maxLat, n);
  const y1 = lat2yAt(header.minLat, n);
  for (let x = x0; x <= x1 && !tagged; x += 1) {
    for (let y = y0; y <= y1 && !tagged; y += 1) {
      const tile = await archive.getZxy(z, x, y);
      if (!tile?.data) continue;
      const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
      if (!layer || !layer.length) continue;
      const props = layer.feature(0).properties;
      assert.ok(props.i);
      assert.equal(String(props.s), QHPK_TILE_SCHEMES[0].slug);
      tagged += 1;
    }
  }
}
fs.closeSync(fd);
assert.equal(tagged, 1);

const engine = fs.readFileSync('public/js/mapEngine.js', 'utf8');
const layerJs = fs.readFileSync('public/js/qhpkTileLayer.js', 'utf8');
const filesJs = fs.readFileSync('public/js/projectFiles.js', 'utf8');
const printJs = fs.readFileSync('public/js/printLayout.js', 'utf8');
const build = fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8');
assert.match(engine, /tileSchemesForMap/);
assert.match(engine, /refreshQhpkTiles/);
assert.match(engine, /QHPK_TILE_MIN_Z/);
assert.match(layerJs, /ensureCachedLot/);
assert.match(layerJs, /QHPK_TILE_DETAIL_Z/);
assert.match(layerJs, /setView\(low\.latlng, QHPK_TILE_DETAIL_Z/);
assert.match(layerJs, /latLngBounds/);
assert.match(layerJs, /FRAME_BUDGET_MS/);
assert.match(build, /buffer: 128/);
assert.match(layerJs, /pointerEvents = 'none'/);
assert.match(layerJs, /attachQhpkPrintLots/);
assert.match(layerJs, /#fff/);
assert.match(filesJs, /qhpkTilesLazy/);
assert.match(filesJs, /qhpkTileLotsDefault/);
assert.match(filesJs, /isQhpkTileFile\(p\.tenQH\)\) return false/);
const layerPl = fs.readFileSync('public/js/projectLayer.js', 'utf8');
assert.match(layerPl, /OUTLINE_OVER_TILES_Z = 442/);
assert.match(layerPl, /OUTLINE_QHPK = \{ weight: 2\.2, opacity: 0\.95, color: '#ef4444', dashArray: '8 4 1 4'/);
assert.match(layerPl, /const QHPK_LINE_PX = 8/);
assert.match(fs.readFileSync('docs/ui-spec.md', 'utf8'), /nét chấm-gạch đỏ `#ef4444` dày 2,2 px/);
assert.match(layerPl, /setQhpkTileLots/);
assert.match(layerPl, /clearQhpkTileLotsOff/);
assert.match(filesJs, /parcelsOfScheme/);
assert.match(printJs, /attachQhpkPrintLots/);
assert.match(build, /--all/);
assert.match(build, /--schemes/);
assert.match(build, /--from-tiles/);
assert.match(build, /DETAIL_Z = 13/);
assert.match(build, /planLevelOf/);
assert.match(build, /function readTileIndex/);
assert.doesNotMatch(build, /catalogName \|\| doc\.tenQH/);
const versionJs = fs.readFileSync('public/js/gbaVersion.js', 'utf8');
const shellV = /SHELL_V = '([^']+)'/.exec(versionJs)[1];
assert.equal(shellV, '20261205f');
const sw = fs.readFileSync('public/sw.js', 'utf8');
assert.match(sw, new RegExp(`const CACHE = 'qh-hue-${shellV}'`));
assert.match(sw, /150 \* 1024 \* 1024/);
assert.match(sw, /accounts\.google\.com/);
assert.match(sw, /script\.google\.com/);
assert.doesNotMatch(sw, /getBoundaryVector/);
assert.match(sw, /pathname\.startsWith\('\/api\/'\)/);
assert.match(fs.readFileSync('.gitignore', 'utf8'), /data\/qhpk-pilot/);

console.log(JSON.stringify({ ok: true, schemes: QHPK_TILE_SCHEMES.length, pmtiles: bytes }));
