// Pilot PMTiles QHPK A–E: cờ, bản sao, tile, móc vẽ.
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { PMTiles } from 'pmtiles';
import {
  qhpkTilesOn, qhpkTilesLazy, isQhpkTileFile, QHPK_TILE_SCHEMES, QHPK_TILE_SCHEME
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
assert.equal(qhpkTilesLazy('?lotTiles=lazy'), true);
assert.equal(qhpkTilesLazy('?lotTiles=1'), false);
assert.equal(qhpkTilesOn('?lotTiles=0'), false);
assert.equal(QHPK_TILE_SCHEMES.length, 5);
assert.equal(QHPK_TILE_SCHEME, QHPK_TILE_SCHEMES[0].name);
QHPK_TILE_SCHEMES.forEach(s => assert.equal(isQhpkTileFile(s.name), true));
assert.equal(isQhpkTileFile('QHPK Kinh thành Huế'), false);

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

async function uniqueIds(file) {
  const fd = fs.openSync(file, 'r');
  const archive = new PMTiles({
    getKey: () => file,
    getBytes: async (offset, length) => {
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, offset);
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    }
  });
  const header = await archive.getHeader();
  assert.equal(header.minZoom, 13);
  assert.equal(header.maxZoom, 16);
  const ids = new Set();
  const z = header.maxZoom;
  for (let x = lon2x(header.minLon, z); x <= lon2x(header.maxLon, z); x += 1) {
    for (let y = lat2y(header.maxLat, z); y <= lat2y(header.minLat, z); y += 1) {
      const tile = await archive.getZxy(z, x, y);
      if (!tile?.data) continue;
      const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
      assert.ok(layer, 'thiếu lớp lots');
      for (let i = 0; i < layer.length; i += 1) ids.add(String(layer.feature(i).properties.i));
    }
  }
  fs.closeSync(fd);
  return { ids: ids.size, tiles: header.numTileEntries };
}

const rows = [];
for (const scheme of QHPK_TILE_SCHEMES) {
  const backup = path.join('data/qhpk-pilot', scheme.slug, 'su-dung-dat.json');
  const tiles = path.join('public/data/qhpk-pilot', `${scheme.slug}.pmtiles`);
  const raw = fs.readFileSync(backup);
  const doc = JSON.parse(raw);
  const n = Array.isArray(doc.parcels) ? doc.parcels.length : 0;
  assert.equal(doc.slug, scheme.slug);
  assert.ok(n > 0);
  const stat = fs.statSync(tiles);
  assert.ok(stat.size < 25 * 1024 * 1024);
  assert.ok(stat.size < raw.length);
  const check = await uniqueIds(tiles);
  assert.equal(check.ids, n);
  rows.push({ slug: scheme.slug, parcels: n, pmtiles: stat.size, tiles: check.tiles });
}

const engine = fs.readFileSync('public/js/mapEngine.js', 'utf8');
const layerJs = fs.readFileSync('public/js/qhpkTileLayer.js', 'utf8');
const files = fs.readFileSync('public/js/projectFiles.js', 'utf8');
assert.match(engine, /tileSchemesForMap/);
assert.match(engine, /isQhpkTileFile/);
assert.match(layerJs, /ensureCachedLot/);
assert.match(layerJs, /scheme\.slug/);
assert.match(files, /qhpkTilesLazy/);
assert.match(fs.readFileSync('public/js/gbaVersion.js', 'utf8'), /SHELL_V = '20261204e'/);
assert.match(fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8'), /--all/);
assert.match(fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8'), /--schemes/);

console.log(JSON.stringify({ ok: true, schemes: rows.length, parcels: rows.reduce((s, r) => s + r.parcels, 0), pmtiles: rows.reduce((s, r) => s + r.pmtiles, 0) }));
