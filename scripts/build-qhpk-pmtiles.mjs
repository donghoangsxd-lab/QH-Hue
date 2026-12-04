// Dựng PMTiles lô QHPK từ bản sao data/qhpk-pilot/<slug>/su-dung-dat.json (không sửa file gốc trên GCS).
//   node scripts/build-qhpk-pmtiles.mjs
//   node scripts/build-qhpk-pmtiles.mjs --schemes slug-a,slug-b
//   node scripts/build-qhpk-pmtiles.mjs --all
// Không đối số: mọi bản sao đang có. --all: mọi slug qhpk- lớp su-dung-dat trong index; thiếu bản sao thì tải GCS rồi dựng.
// Đồ án lỗi bị bỏ khỏi public/js/qhpkTileIndex.js (vẫn GeoJSON). Zoom 13–16, không zoom thành phố.
// Thuộc tính: i id lô, s slug đồ án, l layer, n tên, k D/I, ph QH/HT, g 1 nếu thiếu thuộc tính tem.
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
const BACKUP_ROOT = 'data/qhpk-pilot';
const OUT_ROOT = 'public/data/qhpk-pilot';
const INDEX_FILE = 'public/data/su-dung-dat-index.json';
const TILE_INDEX_JS = 'public/js/qhpkTileIndex.js';
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const SUMMARY_FILE = '/tmp/qhpk-build-summary.json';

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

function stampGap(p) {
  if (!p || p.phase === 'HT' || p.kind === 'INFRA') return false;
  const blob = `${p.layer || ''} ${p.name || ''}`;
  if (/duonggt|giao_thong|giao thong/i.test(blob)) return false;
  const plan = p.plan && typeof p.plan === 'object' ? p.plan : {};
  const code = String(p.lotCode || '').trim();
  const floors = String(plan.floors || '').trim();
  const cov = String(plan.coverage || '').trim();
  const far = String(plan.far || '').trim();
  return !code && !floors && !cov && !far;
}

function toFeature(p, slug) {
  const g = p && p.geometry;
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return null;
  const name = p.kind === 'INFRA' ? (p.name || p.lotCode || '') : (p.name || '');
  return {
    type: 'Feature',
    properties: {
      i: String(p.id || ''),
      s: slug,
      l: String(p.layer || ''),
      n: String(name),
      k: p.kind === 'INFRA' ? 'I' : 'D',
      ph: p.phase === 'HT' ? 'HT' : 'QH',
      g: stampGap(p) ? '1' : '0'
    },
    geometry: g
  };
}

function fail(kind, message) {
  const err = new Error(message);
  err.kind = kind;
  return err;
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

function parseArgs(argv) {
  const out = { all: false, schemes: null };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--all') out.all = true;
    else if (argv[i] === '--schemes') {
      out.schemes = String(argv[i + 1] || '').split(',').map(s => s.trim()).filter(Boolean);
      i += 1;
    }
  }
  return out;
}

function localSlugs() {
  if (!fs.existsSync(BACKUP_ROOT)) return [];
  return fs.readdirSync(BACKUP_ROOT)
    .filter(name => fs.existsSync(path.join(BACKUP_ROOT, name, 'su-dung-dat.json')))
    .sort();
}

function indexRows() {
  const doc = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
  const layers = Array.isArray(doc.layers) ? doc.layers : [];
  const by = new Map();
  layers.forEach((row) => {
    const slug = String(row && row.scheme || '');
    if (slug.startsWith('qhpk-') && row.layer === 'su-dung-dat') by.set(slug, row);
  });
  return by;
}

function chooseSlugs(args, rows) {
  if (args.schemes) return args.schemes;
  if (args.all) return [...rows.keys()].sort();
  return localSlugs();
}

async function ensureBackup(slug, row) {
  const dir = path.join(BACKUP_ROOT, slug);
  const file = path.join(dir, 'su-dung-dat.json');
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return false;
  const rel = String((row && row.path) || `projects/${slug}/su-dung-dat.json`).replace(/^\//, '');
  const res = await fetch(GCS + rel);
  if (!res.ok) throw fail('download', `HTTP ${res.status} ${slug}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw fail('download', `Rỗng ${slug}`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, buf);
  return true;
}

function writeTileIndex(ok) {
  const lines = ok.map((r) => {
    const bbox = (r.bbox || []).map((n) => Math.round(n * 1e5) / 1e5);
    return `  ${JSON.stringify({ slug: r.slug, name: r.name, bbox })}`;
  });
  const js = `// Sinh bởi scripts/build-qhpk-pmtiles.mjs. Đồ án không có ở đây vẫn vẽ GeoJSON.\nexport const QHPK_TILE_INDEX = [\n${lines.join(',\n')}\n];\n`;
  fs.writeFileSync(TILE_INDEX_JS, js);
}

async function buildOne(slug, catalogName) {
  const t0 = Date.now();
  const inPath = path.join(BACKUP_ROOT, slug, 'su-dung-dat.json');
  const outPath = path.join(OUT_ROOT, `${slug}.pmtiles`);
  if (!fs.existsSync(inPath)) throw fail('download', `Chưa có bản sao ${slug}`);
  const raw = fs.readFileSync(inPath);
  let doc;
  try { doc = JSON.parse(raw); } catch { throw fail('parse', `JSON lỗi ${slug}`); }
  const parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
  const features = [];
  const ids = new Set();
  const box = { minx: 180, miny: 90, maxx: -180, maxy: -90 };
  let droppedGeom = 0;
  let droppedId = 0;
  let missingAttr = 0;
  let dups = 0;
  let gaps = 0;
  parcels.forEach((p) => {
    const f = toFeature(p, slug);
    if (!f) { droppedGeom += 1; return; }
    if (!f.properties.i) { droppedId += 1; return; }
    if (ids.has(f.properties.i)) dups += 1;
    ids.add(f.properties.i);
    if (!f.properties.l && !f.properties.n) missingAttr += 1;
    if (f.properties.g === '1') gaps += 1;
    features.push(f);
    walkBbox(f.geometry.coordinates, box);
  });
  if (!features.length) throw fail('empty', `Không có lô vẽ được ${slug}`);
  const bbox = [box.minx, box.miny, box.maxx, box.maxy];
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
  const label = String(catalogName || doc.tenQH || slug);
  const meta = zlib.gzipSync(Buffer.from(JSON.stringify({
    name: label,
    description: 'Lô sử dụng đất QHPK. Hình đầy đủ vẫn ở su-dung-dat.json.',
    vector_layers: [{
      id: LAYER,
      minzoom: MIN_Z,
      maxzoom: MAX_Z,
      fields: { i: 'String', s: 'String', l: 'String', n: 'String', k: 'String', ph: 'String', g: 'String' }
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
    slug,
    inBytes: raw.length,
    outBytes: fs.statSync(outPath).size,
    features: features.length,
    verts: features.reduce((s, f) => s + countVerts(f.geometry), 0),
    ids: ids.size,
    tiles: tileIds.length,
    uniqueZ16: check.unique,
    missing: check.missing,
    ms: Date.now() - t0
  };
  if (check.missing || check.unique !== ids.size) throw fail('tiles', `Thiếu id trong tile ${slug}`);
  if (summary.outBytes > 25 * 1024 * 1024) throw fail('size', `${slug} vượt 25 MiB`);
  summary.name = label;
  summary.bbox = bbox;
  summary.droppedGeom = droppedGeom;
  summary.droppedId = droppedId;
  summary.missingAttr = missingAttr;
  summary.dups = dups;
  summary.gaps = gaps;
  summary.parcels = parcels.length;
  return summary;
}

function countVerts(g) {
  let n = 0;
  const walk = (x) => {
    if (!Array.isArray(x)) return;
    if (typeof x[0] === 'number') { n += 1; return; }
    x.forEach(walk);
  };
  if (g && g.coordinates) walk(g.coordinates);
  return n;
}

async function main() {
  const args = parseArgs(process.argv);
  const catalog = indexRows();
  const slugs = chooseSlugs(args, catalog);
  if (!slugs.length) throw new Error('Không có đồ án QHPK để dựng');
  const ok = [];
  const fail = { download: 0, parse: 0, empty: 0, tiles: 0, size: 0, other: 0 };
  const dropped = { geom: 0, id: 0, attr: 0, dups: 0 };
  let fetched = 0;
  const grid = new Map();
  for (let i = 0; i < slugs.length; i += 1) {
    const slug = slugs[i];
    const row = catalog.get(slug);
    try {
      if (args.all || args.schemes) {
        if (await ensureBackup(slug, row)) fetched += 1;
      }
      const summary = await buildOne(slug, row && row.name);
      ok.push(summary);
      dropped.geom += summary.droppedGeom;
      dropped.id += summary.droppedId;
      dropped.attr += summary.missingAttr;
      dropped.dups += summary.dups;
      const b = summary.bbox;
      if (b) {
        const key = `${Math.round(((b[0] + b[2]) / 2) / 0.008)},${Math.round(((b[1] + b[3]) / 2) / 0.008)}`;
        const cell = grid.get(key) || { n: 0, lng: 0, lat: 0 };
        cell.n += summary.features;
        cell.lng += ((b[0] + b[2]) / 2) * summary.features;
        cell.lat += ((b[1] + b[3]) / 2) * summary.features;
        grid.set(key, cell);
      }
    } catch (err) {
      const kind = fail[err.kind] != null ? err.kind : 'other';
      fail[kind] += 1;
      const outPath = path.join(OUT_ROOT, `${slug}.pmtiles`);
      if (fs.existsSync(outPath)) fs.rmSync(outPath);
    }
    if ((i + 1) % 5 === 0 || i + 1 === slugs.length) {
      process.stdout.write(`built ${ok.length} fail ${Object.values(fail).reduce((s, n) => s + n, 0)} / ${i + 1}\n`);
    }
  }
  ok.sort((a, b) => a.slug.localeCompare(b.slug));
  writeTileIndex(ok);
  let dense = null;
  for (const cell of grid.values()) {
    if (!dense || cell.n > dense.n) dense = cell;
  }
  const backupBytes = ok.reduce((s, r) => s + r.inBytes, 0);
  const tileBytes = ok.reduce((s, r) => s + r.outBytes, 0);
  const summary = {
    schemes: slugs.length,
    built: ok.length,
    fetched,
    fail,
    dropped,
    gaps: ok.reduce((s, r) => s + r.gaps, 0),
    parcels: ok.reduce((s, r) => s + r.parcels, 0),
    features: ok.reduce((s, r) => s + r.features, 0),
    verts: ok.reduce((s, r) => s + r.verts, 0),
    backupBytes,
    tileBytes,
    totalBytes: backupBytes + tileBytes,
    ms: ok.reduce((s, r) => s + r.ms, 0),
    dense: dense ? {
      lots: dense.n,
      lng: Math.round((dense.lng / dense.n) * 1e5) / 1e5,
      lat: Math.round((dense.lat / dense.n) * 1e5) / 1e5
    } : null
  };
  fs.writeFileSync(SUMMARY_FILE, JSON.stringify({ summary, ok: ok.map(r => ({
    slug: r.slug, parcels: r.parcels, features: r.features, verts: r.verts,
    inBytes: r.inBytes, outBytes: r.outBytes, ms: r.ms,
    droppedGeom: r.droppedGeom, droppedId: r.droppedId, missingAttr: r.missingAttr, dups: r.dups, gaps: r.gaps
  })) }));
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
