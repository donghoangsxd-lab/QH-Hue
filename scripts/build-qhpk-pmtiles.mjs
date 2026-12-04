// Dựng PMTiles lô QHPK khu A An Vân Dương từ bản sao gốc (không sửa file đó).
//   node scripts/build-qhpk-pmtiles.mjs
// Zoom 13–16 (1/2.000 xem quanh z16–z18, z>16 phóng từ tile 16). Thuộc tính ngắn: i id, l layer, n tên, k D/I, ph QH/HT.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { createRequire } from 'module';
import GeoJSONVT from 'geojson-vt';
import { zxyToTileId, PMTiles } from 'pmtiles';

const require = createRequire(import.meta.url);
const vtpbf = require('vt-pbf');
const vtMod = require('@mapbox/vector-tile');
const VectorTile = vtMod.VectorTile || vtMod.default?.VectorTile;
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;

const LAYER = 'lots';
const MIN_Z = 13;
const MAX_Z = 16;
const EXTENT = 4096;
const IN_FILE = 'data/qhpk-pilot/qhpk-a-6cfacf24/su-dung-dat.json';
const OUT_FILE = 'public/data/qhpk-pilot/qhpk-a-an-van-duong.pmtiles';

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

function varint(out, n) {
  let v = n;
  while (v >= 128) {
    out.push((v % 128) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
}

function serializeDir(entries) {
  const b = [];
  varint(b, entries.length);
  let last = 0;
  entries.forEach((e) => { varint(b, e.tileId - last); last = e.tileId; });
  entries.forEach((e) => varint(b, e.runLength));
  entries.forEach((e) => varint(b, e.length));
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    if (i > 0 && e.offset === prev.offset + prev.length) varint(b, 0);
    else varint(b, e.offset + 1);
  });
  return zlib.gzipSync(Buffer.from(b));
}

function writeU64(buf, v, off) {
  buf.writeBigUInt64LE(BigInt(v), off);
}

function header(h) {
  const b = Buffer.alloc(127);
  b.write('PMTiles', 0, 'ascii');
  b[7] = 3;
  writeU64(b, h.rootOffset, 8);
  writeU64(b, h.rootLength, 16);
  writeU64(b, h.metaOffset, 24);
  writeU64(b, h.metaLength, 32);
  writeU64(b, h.leafOffset, 40);
  writeU64(b, h.leafLength, 48);
  writeU64(b, h.dataOffset, 56);
  writeU64(b, h.dataLength, 64);
  writeU64(b, h.tiles, 72);
  writeU64(b, h.tiles, 80);
  writeU64(b, h.tiles, 88);
  b[96] = 1;
  b[97] = 2;
  b[98] = 2;
  b[99] = 1;
  b[100] = MIN_Z;
  b[101] = MAX_Z;
  b.writeInt32LE(Math.round(h.bbox.minx * 1e7), 102);
  b.writeInt32LE(Math.round(h.bbox.miny * 1e7), 106);
  b.writeInt32LE(Math.round(h.bbox.maxx * 1e7), 110);
  b.writeInt32LE(Math.round(h.bbox.maxy * 1e7), 114);
  b[118] = MIN_Z;
  b.writeInt32LE(Math.round(((h.bbox.minx + h.bbox.maxx) / 2) * 1e7), 119);
  b.writeInt32LE(Math.round(((h.bbox.miny + h.bbox.maxy) / 2) * 1e7), 123);
  return b;
}

function encodeTile(features) {
  return zlib.gzipSync(vtpbf.fromGeojsonVt({ [LAYER]: { features } }, { version: 2, extent: EXTENT }));
}

function walkBbox(coords, box) {
  if (!Array.isArray(coords)) return;
  if (typeof coords[0] === 'number') {
    const x = coords[0];
    const y = coords[1];
    if (x < box.minx) box.minx = x;
    if (x > box.maxx) box.maxx = x;
    if (y < box.miny) box.miny = y;
    if (y > box.maxy) box.maxy = y;
    return;
  }
  coords.forEach((c) => walkBbox(c, box));
}

function toFeature(p) {
  const g = p && p.geometry;
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return null;
  const name = p.kind === 'INFRA' ? (p.name || p.lotCode || '') : (p.name || '');
  return {
    type: 'Feature',
    properties: {
      i: String(p.id || ''),
      l: String(p.layer || ''),
      n: String(name),
      k: p.kind === 'INFRA' ? 'I' : 'D',
      ph: p.phase === 'HT' ? 'HT' : 'QH'
    },
    geometry: g
  };
}

async function uniqueAt(file, ids) {
  const fd = fs.openSync(file, 'r');
  const source = {
    getKey: () => file,
    getBytes: async (offset, length) => {
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, offset);
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    }
  };
  const archive = new PMTiles(source);
  const h = await archive.getHeader();
  const seen = new Set();
  let tiles = 0;
  for (let z = h.minZoom; z <= h.maxZoom; z += 1) {
    const x0 = lon2x(h.minLon, z);
    const x1 = lon2x(h.maxLon, z);
    const y0 = lat2y(h.maxLat, z);
    const y1 = lat2y(h.minLat, z);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const t = await archive.getZxy(z, x, y);
        if (!t || !t.data) continue;
        tiles += 1;
        if (z !== MAX_Z) continue;
        const layer = new VectorTile(new Pbf(new Uint8Array(t.data))).layers[LAYER];
        for (let i = 0; layer && i < layer.length; i += 1) {
          const id = layer.feature(i).properties.i;
          if (id) seen.add(String(id));
        }
      }
    }
  }
  fs.closeSync(fd);
  const missing = [...ids].filter((id) => !seen.has(id));
  return { tiles, unique: seen.size, missing: missing.length, minZoom: h.minZoom, maxZoom: h.maxZoom };
}

async function main() {
  const root = process.cwd();
  const inPath = path.join(root, IN_FILE);
  const outPath = path.join(root, OUT_FILE);
  const raw = fs.readFileSync(inPath);
  const doc = JSON.parse(raw);
  const parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
  const features = [];
  const ids = new Set();
  const box = { minx: 180, miny: 90, maxx: -180, maxy: -90 };
  parcels.forEach((p) => {
    const f = toFeature(p);
    if (!f || !f.properties.i) return;
    features.push(f);
    ids.add(f.properties.i);
    walkBbox(f.geometry.coordinates, box);
  });
  const pad = 0.002;
  box.minx -= pad;
  box.miny -= pad;
  box.maxx += pad;
  box.maxy += pad;
  const index = new GeoJSONVT(
    { type: 'FeatureCollection', features },
    { maxZoom: MAX_Z, indexMaxZoom: MAX_Z, tolerance: 0, extent: EXTENT, buffer: 64 }
  );
  const done = new Map();
  for (let z = MIN_Z; z <= MAX_Z; z += 1) {
    const x0 = lon2x(box.minx, z);
    const x1 = lon2x(box.maxx, z);
    const y0 = lat2y(box.maxy, z);
    const y1 = lat2y(box.miny, z);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const tile = index.getTile(z, x, y);
        if (!tile || !tile.features.length) continue;
        done.set(zxyToTileId(z, x, y), encodeTile(tile.features));
      }
    }
  }
  const tileIds = [...done.keys()].sort((a, b) => a - b);
  const entries = [];
  let offset = 0;
  tileIds.forEach((id) => {
    const len = done.get(id).length;
    entries.push({ tileId: id, offset, length: len, runLength: 1 });
    offset += len;
  });
  const rootDir = serializeDir(entries);
  const meta = zlib.gzipSync(Buffer.from(JSON.stringify({
    name: 'QHPK Khu A - ĐTM An Vân Dương',
    description: 'Lô sử dụng đất QHPK khu A An Vân Dương. Hình đầy đủ vẫn ở su-dung-dat.json.',
    vector_layers: [{
      id: LAYER,
      minzoom: MIN_Z,
      maxzoom: MAX_Z,
      fields: { i: 'String', l: 'String', n: 'String', k: 'String', ph: 'String' }
    }]
  })));
  const rootOffset = 127;
  const metaOffset = rootOffset + rootDir.length;
  const leafOffset = metaOffset + meta.length;
  const dataOffset = leafOffset;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const fd = fs.openSync(outPath, 'w');
  fs.writeSync(fd, header({
    rootOffset,
    rootLength: rootDir.length,
    metaOffset,
    metaLength: meta.length,
    leafOffset,
    leafLength: 0,
    dataOffset,
    dataLength: offset,
    tiles: tileIds.length,
    bbox: box
  }));
  fs.writeSync(fd, rootDir);
  fs.writeSync(fd, meta);
  tileIds.forEach((id) => fs.writeSync(fd, done.get(id)));
  fs.closeSync(fd);
  const check = await uniqueAt(outPath, ids);
  const summary = {
    inBytes: raw.length,
    outBytes: fs.statSync(outPath).size,
    features: features.length,
    ids: ids.size,
    tiles: tileIds.length,
    zoom: [MIN_Z, MAX_Z],
    uniqueZ16: check.unique,
    missing: check.missing
  };
  console.log(JSON.stringify(summary));
  if (check.missing || check.unique !== ids.size) process.exit(1);
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
