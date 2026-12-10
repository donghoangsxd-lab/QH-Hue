/**
 * Dựng PMTiles vector (geojson-vt + vt-pbf) — không cần tippecanoe.
 * Dùng cho lớp gộp MapLibre khi rebuild cục bộ trên Windows.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import GeoJSONVT from 'geojson-vt';
import { zxyToTileId } from 'pmtiles';

const require = createRequire(import.meta.url);
const vtpbf = require('vt-pbf');

const EXTENT = 4096;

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
  b[100] = h.minZoom;
  b[101] = h.maxZoom;
  b.writeInt32LE(Math.round(h.bbox.minx * 1e7), 102);
  b.writeInt32LE(Math.round(h.bbox.miny * 1e7), 106);
  b.writeInt32LE(Math.round(h.bbox.maxx * 1e7), 110);
  b.writeInt32LE(Math.round(h.bbox.maxy * 1e7), 114);
  b.writeInt32LE(0, 118);
  b.writeInt32LE(0, 122);
  b[126] = 0;
  return b;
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

function encodeTile(layerName, features) {
  return zlib.gzipSync(vtpbf.fromGeojsonVt({ [layerName]: { features } }, { version: 2, extent: EXTENT }));
}

function flatProps(props) {
  const out = {};
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null) continue;
    if (typeof v === 'boolean') out[k] = v ? 1 : 0;
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else out[k] = String(v);
  }
  return out;
}

/**
 * @param {object[]} features GeoJSON features (đã lọc)
 * @param {{ layerName: string, minZoom: number, maxZoom: number, name: string, description?: string, outPath: string }} opts
 */
export function buildMergedPmtiles(features, opts) {
  const layerName = opts.layerName || 'lots';
  const minZoom = opts.minZoom ?? 10;
  const maxZoom = opts.maxZoom ?? 16;
  const detailZ = Math.min(Math.max(minZoom, opts.detailZoom ?? 13), maxZoom);
  const box = { minx: 180, miny: 90, maxx: -180, maxy: -90 };
  const feats = [];
  for (const f of features || []) {
    const g = f && f.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
    const row = {
      type: 'Feature',
      properties: flatProps(f.properties),
      geometry: g
    };
    feats.push(row);
    walkBbox(g.coordinates, box);
  }
  if (!feats.length) throw new Error('Không còn feature để dựng PMTiles');

  const pad = 0.002;
  box.minx -= pad;
  box.miny -= pad;
  box.maxx += pad;
  box.maxy += pad;

  const tiles = new Map();
  const indexHi = new GeoJSONVT(
    { type: 'FeatureCollection', features: feats },
    { maxZoom, indexMaxZoom: maxZoom, tolerance: 0, extent: EXTENT, buffer: 64 }
  );
  for (let z = detailZ; z <= maxZoom; z += 1) {
    const x0 = lon2x(box.minx, z);
    const x1 = lon2x(box.maxx, z);
    const y0 = lat2y(box.maxy, z);
    const y1 = lat2y(box.miny, z);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const tile = indexHi.getTile(z, x, y);
        if (!tile || !tile.features.length) continue;
        tiles.set(zxyToTileId(z, x, y), encodeTile(layerName, tile.features));
      }
    }
  }

  if (detailZ > minZoom) {
    const indexLo = new GeoJSONVT(
      { type: 'FeatureCollection', features: feats },
      { maxZoom: detailZ - 1, indexMaxZoom: detailZ - 1, tolerance: 1, extent: EXTENT, buffer: 128 }
    );
    for (let z = minZoom; z < detailZ; z += 1) {
      const x0 = lon2x(box.minx, z);
      const x1 = lon2x(box.maxx, z);
      const y0 = lat2y(box.maxy, z);
      const y1 = lat2y(box.miny, z);
      for (let x = x0; x <= x1; x += 1) {
        for (let y = y0; y <= y1; y += 1) {
          const tile = indexLo.getTile(z, x, y);
          if (!tile || !tile.features.length) continue;
          tiles.set(zxyToTileId(z, x, y), encodeTile(layerName, tile.features));
        }
      }
    }
  }

  // Root phải < ~16KiB (client đọc cụm đầu). Dùng leaf directories khi nhiều tile.
  const tileIds = [...tiles.keys()].sort((a, b) => a - b);
  const packed = [];
  let dataLength = 0;
  tileIds.forEach((id) => {
    const buf = tiles.get(id);
    packed.push({ tileId: id, offset: dataLength, length: buf.length, runLength: 1, buf });
    dataLength += buf.length;
  });

  const LEAF = 1800;
  const leafBufs = [];
  const rootEntries = [];
  let leafOffsetCursor = 0;
  for (let i = 0; i < packed.length; i += LEAF) {
    const chunk = packed.slice(i, i + LEAF).map(({ tileId, offset, length, runLength }) => ({
      tileId, offset, length, runLength
    }));
    const leafGz = serializeDir(chunk);
    rootEntries.push({
      tileId: chunk[0].tileId,
      offset: leafOffsetCursor,
      length: leafGz.length,
      runLength: 0
    });
    leafBufs.push(leafGz);
    leafOffsetCursor += leafGz.length;
  }
  const rootDir = serializeDir(rootEntries);
  const leafSection = Buffer.concat(leafBufs);

  const fieldKeys = new Set();
  feats.slice(0, 200).forEach((f) => Object.keys(f.properties || {}).forEach((k) => fieldKeys.add(k)));
  const fields = {};
  [...fieldKeys].sort().forEach((k) => { fields[k] = 'String'; });
  const meta = zlib.gzipSync(Buffer.from(JSON.stringify({
    name: opts.name || path.basename(opts.outPath),
    description: opts.description || 'MapLibre merged lots (local rebuild, pending-sliver filtered)',
    vector_layers: [{
      id: layerName,
      minzoom: minZoom,
      maxzoom: maxZoom,
      fields
    }]
  })));

  const rootOffset = 127;
  const metaOffset = rootOffset + rootDir.length;
  const leafOffset = metaOffset + meta.length;
  const dataOffset = leafOffset + leafSection.length;
  if (rootDir.length > 14000) {
    throw new Error(`Root directory vẫn quá lớn (${rootDir.length} B) — giảm LEAF hoặc tách vùng`);
  }

  fs.mkdirSync(path.dirname(opts.outPath), { recursive: true });
  const fd = fs.openSync(opts.outPath, 'w');
  fs.writeSync(fd, header({
    rootOffset,
    rootLength: rootDir.length,
    metaOffset,
    metaLength: meta.length,
    leafOffset,
    leafLength: leafSection.length,
    dataOffset,
    dataLength,
    tiles: tileIds.length,
    minZoom,
    maxZoom,
    bbox: box
  }));
  fs.writeSync(fd, rootDir);
  fs.writeSync(fd, meta);
  fs.writeSync(fd, leafSection);
  packed.forEach((t) => fs.writeSync(fd, t.buf));
  fs.closeSync(fd);
  return {
    outPath: opts.outPath,
    features: feats.length,
    tiles: tileIds.length,
    leaves: leafBufs.length,
    rootBytes: rootDir.length,
    bytes: fs.statSync(opts.outPath).size,
    bbox: [box.minx, box.miny, box.maxx, box.maxy]
  };
}
