// PMTiles «QH phân lô» từ cơ cấu phân lô trong .cache/gishue — không trộn vào tile QH SĐĐ.
//   node scripts/build-qhct-phanlo-pmtiles.mjs
// Zoom 16–18, layer lots: i id, s slug, c mã lô, a diện tích m².
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import GeoJSONVT from 'geojson-vt';
import * as turf from '@turf/turf';
import { zxyToTileId } from 'pmtiles';

const require = createRequire(import.meta.url);
const vtpbf = require('vt-pbf');
const { parseWkt, detectCrs } = require('./gserver-to-shp.js');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(repo, '..', 'QH-Hue', '.cache', 'gishue');
const ALT_CACHE = path.join(repo, '.cache', 'gishue');
const OUT = path.join(repo, 'public', 'data', 'qhct-phanlo-tiles');
const BACKUP = path.join(repo, 'data', 'qhct-phanlo-src');
const INDEX_JS = path.join(repo, 'public', 'js', 'qhctPhanLoTileIndex.js');
const SCHEMES = path.join(repo, 'public', 'data', 'chuyen-nganh', 'schemes.json');
const LAYER = 'lots';
const MIN_Z = 16;
const MAX_Z = 18;
const EXTENT = 4096;

globalThis.turf = turf;
const { vn2000ToWgs84 } = await import('../public/js/cadImport.js');

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

function strip(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function attr(props, key) {
  if (!props) return '';
  const want = strip(key).replace(/_/g, '');
  for (const [k, v] of Object.entries(props)) {
    if (strip(k).replace(/_/g, '') === want) return v == null ? '' : String(v);
  }
  return '';
}

function isCocauFile(name) {
  // cocau / cocauphanlo / phanlosannen (đồng bộ artifacts/list-cocau.mjs)
  return /cocau|cocauphanlo|phanlosannen/i.test(name);
}

function pickCocau(files) {
  const hits = files.filter(isCocauFile);
  if (!hits.length) return null;
  return hits.find((f) => /cocau|cocauphanlo/i.test(f)) || hits[0];
}

function round6(n) {
  return Math.round(n * 1e6) / 1e6;
}

function boxOf(parsed) {
  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  const hit = (p) => {
    if (!p || p.length < 2) return;
    minx = Math.min(minx, p[0]);
    miny = Math.min(miny, p[1]);
    maxx = Math.max(maxx, p[0]);
    maxy = Math.max(maxy, p[1]);
  };
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'POINT') hit(node.xy);
    else if (node.type === 'MULTIPOINT') (node.points || []).forEach(hit);
    else if (node.parts) node.parts.forEach((part) => part.forEach(hit));
    else if (node.polygons) node.polygons.forEach((rings) => rings.forEach((ring) => ring.forEach(hit)));
    else if (node.members) node.members.forEach(walk);
  };
  walk(parsed);
  if (!Number.isFinite(minx)) return null;
  return [minx, miny, maxx, maxy];
}

function mapParsed(parsed, fn) {
  if (!parsed) return null;
  if (parsed.type === 'POINT') return { ...parsed, xy: fn(parsed.xy) };
  if (parsed.type === 'MULTIPOINT') return { ...parsed, points: parsed.points.map(fn) };
  if (parsed.parts) return { ...parsed, parts: parsed.parts.map((part) => part.map(fn)) };
  if (parsed.polygons) {
    return { ...parsed, polygons: parsed.polygons.map((rings) => rings.map((ring) => ring.map(fn))) };
  }
  if (parsed.members) return { ...parsed, members: parsed.members.map((m) => mapParsed(m, fn)) };
  return parsed;
}

function toGeometry(parsed) {
  if (!parsed) return null;
  if (parsed.polygons) {
    const polys = parsed.polygons.map((rings) => rings.map((ring) => ring.map((p) => [p[0], p[1]])));
    if (polys.length === 1) return { type: 'Polygon', coordinates: polys[0] };
    return { type: 'MultiPolygon', coordinates: polys };
  }
  return null;
}

function featuresFrom(rows) {
  const features = [];
  (rows || []).forEach((row) => {
    const raw = row.geom || row.s_geo;
    if (!raw) return;
    let parsed;
    try { parsed = parseWkt(String(raw)); } catch { return; }
    if (!parsed) return;
    const box = boxOf(parsed);
    if (!box) return;
    const detected = detectCrs(box);
    if (detected === 'VN2000') {
      parsed = mapParsed(parsed, (p) => {
        const [lon, lat] = vn2000ToWgs84(p[0], p[1]);
        return [round6(lon), round6(lat)];
      });
    } else if (detected === 'WGS84_SWAP') {
      parsed = mapParsed(parsed, (p) => [round6(p[1]), round6(p[0])]);
    } else {
      parsed = mapParsed(parsed, (p) => [round6(p[0]), round6(p[1])]);
    }
    const geometry = toGeometry(parsed);
    if (!geometry || !/Polygon/.test(geometry.type)) return;
    const props = { ...row };
    delete props.geom;
    delete props.s_geo;
    delete props.resultnumber;
    features.push({ type: 'Feature', properties: props, geometry });
  });
  return features;
}

function featureArea(f) {
  try { return turf.area(f); } catch { return 0; }
}

function parcelsOf(features) {
  const out = [];
  let n = 0;
  features.forEach((f) => {
    const area = featureArea(f);
    if (!(area > 0)) return;
    n += 1;
    const code = attr(f.properties, 'kyhieulodat')
      || attr(f.properties, 'solo')
      || attr(f.properties, 'tendoituong')
      || '';
    out.push({
      id: `PL-${n < 1000 ? String(n).padStart(3, '0') : String(n)}`,
      lotCode: String(code).trim().slice(0, 40),
      area: Math.round(area * 10) / 10,
      geometry: f.geometry
    });
  });
  return out;
}

function walkBbox(coords, box) {
  if (!Array.isArray(coords)) return;
  if (typeof coords[0] === 'number') {
    box.minx = Math.min(box.minx, coords[0]);
    box.miny = Math.min(box.miny, coords[1]);
    box.maxx = Math.max(box.maxx, coords[0]);
    box.maxy = Math.max(box.maxy, coords[1]);
    return;
  }
  coords.forEach((c) => walkBbox(c, box));
}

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

function writePmtiles(outPath, box, label, tiles) {
  const tileIds = [...tiles.keys()].sort((a, b) => a - b);
  const entries = [];
  let offset = 0;
  tileIds.forEach((id) => {
    const len = tiles.get(id).length;
    entries.push({ tileId: id, offset, length: len, runLength: 1 });
    offset += len;
  });
  const rootDir = serializeDir(entries);
  const meta = zlib.gzipSync(Buffer.from(JSON.stringify({
    name: label,
    description: 'QH phân lô (cơ cấu phân lô). Zoom 16–18, chỉ viền/mã lô.',
    vector_layers: [{
      id: LAYER,
      minzoom: MIN_Z,
      maxzoom: MAX_Z,
      fields: { i: 'String', s: 'String', c: 'String', a: 'String' }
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
  tileIds.forEach((id) => fs.writeSync(fd, tiles.get(id)));
  fs.closeSync(fd);
}

function cacheRoot() {
  if (fs.existsSync(CACHE)) return CACHE;
  if (fs.existsSync(ALT_CACHE)) return ALT_CACHE;
  throw new Error('Không thấy .cache/gishue');
}

function catalogJobs() {
  const schemes = JSON.parse(fs.readFileSync(SCHEMES, 'utf8')).schemes || [];
  const root = cacheRoot();
  const jobs = [];
  schemes.forEach((s) => {
    if (!s || s.level !== 'QHCT' || !s.slug) return;
    const id = Number(s.mapid);
    if (!id) return;
    const dir = path.join(root, String(id));
    if (!fs.existsSync(dir)) return;
    const file = pickCocau(fs.readdirSync(dir).filter((f) => f.endsWith('.json')));
    if (!file) return;
    jobs.push({
      mapid: id,
      slug: s.slug,
      name: s.name,
      file: path.join(dir, file),
      fileName: file
    });
  });
  return jobs.sort((a, b) => a.slug.localeCompare(b.slug));
}

function buildOne(job) {
  const doc = JSON.parse(fs.readFileSync(job.file, 'utf8'));
  const features = featuresFrom(doc.rows || []);
  const parcels = parcelsOf(features);
  if (!parcels.length) throw new Error('empty');
  const gj = parcels.map((p) => ({
    type: 'Feature',
    properties: {
      i: p.id,
      s: job.slug,
      c: p.lotCode || '',
      a: String(p.area || '')
    },
    geometry: p.geometry
  }));
  const box = { minx: 180, miny: 90, maxx: -180, maxy: -90 };
  gj.forEach((f) => walkBbox(f.geometry.coordinates, box));
  const pad = 0.0005;
  box.minx -= pad;
  box.miny -= pad;
  box.maxx += pad;
  box.maxy += pad;
  const index = new GeoJSONVT(
    { type: 'FeatureCollection', features: gj },
    { maxZoom: MAX_Z, indexMaxZoom: MAX_Z, tolerance: 0, extent: EXTENT, buffer: 64 }
  );
  const tiles = new Map();
  for (let z = MIN_Z; z <= MAX_Z; z += 1) {
    const x0 = lon2x(box.minx, z);
    const x1 = lon2x(box.maxx, z);
    const y0 = lat2y(box.maxy, z);
    const y1 = lat2y(box.miny, z);
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const tile = index.getTile(z, x, y);
        if (!tile || !tile.features || !tile.features.length) continue;
        tiles.set(zxyToTileId(z, x, y), encodeTile(tile.features));
      }
    }
  }
  if (!tiles.size) throw new Error('no tiles');
  const packDir = path.join(BACKUP, job.slug);
  fs.mkdirSync(packDir, { recursive: true });
  fs.writeFileSync(path.join(packDir, 'phan-lo.json'), JSON.stringify({
    v: 1,
    role: 'qh-phan-lo',
    tenQH: job.name,
    slug: job.slug,
    mapid: job.mapid,
    source: job.fileName,
    parcels
  }));
  const outPath = path.join(OUT, `${job.slug}.pmtiles`);
  writePmtiles(outPath, box, job.name, tiles);
  const bytes = fs.statSync(outPath).size;
  if (bytes > 25 * 1024 * 1024) {
    fs.rmSync(outPath, { force: true });
    throw new Error('>25MiB');
  }
  return {
    slug: job.slug,
    name: job.name,
    mapid: job.mapid,
    parcels: parcels.length,
    bytes,
    bbox: [box.minx, box.miny, box.maxx, box.maxy].map((n) => Math.round(n * 1e5) / 1e5),
    source: job.fileName
  };
}

function writeIndex(rows) {
  const lines = rows
    .sort((a, b) => a.slug.localeCompare(b.slug))
    .map((r) => `  ${JSON.stringify({ slug: r.slug, name: r.name, bbox: r.bbox, root: 'qhct-phanlo-tiles' })}`);
  fs.writeFileSync(
    INDEX_JS,
    `// Sinh bởi scripts/build-qhct-phanlo-pmtiles.mjs. Lớp QH phân lô (cơ cấu phân lô), z16+.\nexport const QHCT_PHANLO_TILE_INDEX = [\n${lines.join(',\n')}\n];\n`
  );
}

const jobs = catalogJobs();
if (!jobs.length) throw new Error('Không có đồ án QHCT có cơ cấu phân lô trong cache');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(BACKUP, { recursive: true });
const ok = [];
const failed = [];
for (const job of jobs) {
  try {
    const row = buildOne(job);
    ok.push(row);
    console.log(JSON.stringify({
      ok: true,
      mapid: row.mapid,
      slug: row.slug,
      parcels: row.parcels,
      bytes: row.bytes,
      source: row.source
    }));
  } catch (err) {
    failed.push({ slug: job.slug, mapid: job.mapid, err: String(err.message || err) });
    console.log(JSON.stringify({ ok: false, mapid: job.mapid, slug: job.slug, err: String(err.message || err) }));
  }
}
// Xóa tile không còn trong catalog lần này
const keep = new Set(ok.map((r) => r.slug));
fs.readdirSync(OUT).forEach((file) => {
  if (!/\.pmtiles$/i.test(file)) return;
  const slug = file.replace(/\.pmtiles$/i, '');
  if (keep.has(slug)) return;
  fs.unlinkSync(path.join(OUT, file));
});
writeIndex(ok);
const totalBytes = ok.reduce((s, r) => s + r.bytes, 0);
console.log(JSON.stringify({
  built: ok.length,
  failed: failed.length,
  totalBytes,
  totalMB: Math.round(totalBytes / 1024 / 1024 * 100) / 100,
  rows: ok.map((r) => ({ mapid: r.mapid, slug: r.slug, parcels: r.parcels, kB: Math.round(r.bytes / 1024) }))
}, null, 2));
if (failed.length) process.exit(1);
