// Pilot PMTiles QHPK khu A: cờ, bản sao gốc, file tile, móc vẽ.
import assert from 'node:assert/strict';
import fs from 'fs';
import { createRequire } from 'module';
import { PMTiles } from 'pmtiles';
import { qhpkTilesOn, QHPK_TILE_SCHEME, QHPK_TILE_SLUG } from '../public/js/qhpkTiles.js';

const require = createRequire(import.meta.url);
const vtMod = require('@mapbox/vector-tile');
const VectorTile = vtMod.VectorTile || vtMod.default?.VectorTile;
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;

const BACKUP = 'data/qhpk-pilot/qhpk-a-6cfacf24/su-dung-dat.json';
const TILES = 'public/data/qhpk-pilot/qhpk-a-an-van-duong.pmtiles';
const LAYER = 'lots';

assert.equal(qhpkTilesOn(''), true);
assert.equal(qhpkTilesOn('?lotTiles=1'), true);
assert.equal(qhpkTilesOn('?foo=1'), true);
assert.equal(qhpkTilesOn('?lotTiles=0'), false);
assert.equal(qhpkTilesOn('lotTiles=off'), false);
assert.equal(QHPK_TILE_SCHEME, 'QHPK Khu A - ĐTM An Vân Dương');
assert.equal(QHPK_TILE_SLUG, 'qhpk-a-6cfacf24');

const raw = fs.readFileSync(BACKUP);
assert.equal(raw.length, 709050);
const doc = JSON.parse(raw);
assert.equal(doc.slug, QHPK_TILE_SLUG);
assert.equal(doc.tenQH, QHPK_TILE_SCHEME);
assert.equal(doc.role, 'su-dung-dat');
assert.equal(Array.isArray(doc.parcels) && doc.parcels.length, 212);

const stat = fs.statSync(TILES);
assert.ok(stat.size < 25 * 1024 * 1024, 'pmtiles vượt 25 MiB, không đưa vào asset Worker');
assert.ok(stat.size < raw.length, 'tile phải nhẹ hơn file gốc');

const fd = fs.openSync(TILES, 'r');
const archive = new PMTiles({
  getKey: () => TILES,
  getBytes: async (offset, length) => {
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, offset);
    return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
  }
});
const header = await archive.getHeader();
assert.equal(header.minZoom, 13);
assert.equal(header.maxZoom, 16);
assert.equal(header.tileType, 1);
const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};
const ids = new Set();
const z = header.maxZoom;
for (let x = lon2x(header.minLon, z); x <= lon2x(header.maxLon, z); x += 1) {
  for (let y = lat2y(header.maxLat, z); y <= lat2y(header.minLat, z); y += 1) {
    const tile = await archive.getZxy(z, x, y);
    if (!tile?.data) continue;
    const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
    assert.ok(layer, 'thiếu lớp lots');
    for (let i = 0; i < layer.length; i += 1) {
      const props = layer.feature(i).properties;
      assert.ok(props.i);
      assert.ok('l' in props);
      ids.add(String(props.i));
    }
  }
}
fs.closeSync(fd);
assert.equal(ids.size, 212);

const engine = fs.readFileSync('public/js/mapEngine.js', 'utf8');
const layerJs = fs.readFileSync('public/js/qhpkTileLayer.js', 'utf8');
const app = fs.readFileSync('public/js/app.js', 'utf8');
assert.match(engine, /noteQhpkTileMap/);
assert.match(engine, /function mapShowsSchemeTiles/);
assert.match(engine, /export function openProjectLotAt/);
assert.match(engine, /p\.file !== QHPK_TILE_SCHEME/);
assert.match(layerJs, /ensureCachedLot/);
assert.match(layerJs, /openProjectLotAt/);
assert.match(layerJs, /landParcelStyle/);
assert.match(layerJs, /qhpk-a-an-van-duong\.pmtiles/);
assert.match(app, /initQhpkTileLayer\(\)/);
assert.match(fs.readFileSync('public/js/gbaVersion.js', 'utf8'), /SHELL_V = '20261204d'/);

console.log(JSON.stringify({ ok: true, backup: raw.length, pmtiles: stat.size, ids: ids.size, tiles: header.numTileEntries }));
