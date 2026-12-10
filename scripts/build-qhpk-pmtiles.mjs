// Dựng PMTiles lô QHPK từ bản sao data/qhpk-pilot/<slug>/su-dung-dat.json (không sửa file gốc trên GCS).
//   node scripts/build-qhpk-pmtiles.mjs
//   node scripts/build-qhpk-pmtiles.mjs --schemes slug-a,slug-b
//   node scripts/build-qhpk-pmtiles.mjs --all
//   node scripts/build-qhpk-pmtiles.mjs --from-tiles
//   node scripts/build-qhpk-pmtiles.mjs --qhc
//   node scripts/build-qhpk-pmtiles.mjs --qhct
// Không đối số: mọi bản sao đang có. --all: mọi đồ án trong danh sách trục B cấp QHPK
// (lớp projects/<slug>/su-dung-dat.json, planLevelOf(tên catalog) = QHPK). Thiếu bản sao thì tải GCS rồi dựng.
// --qhc: mọi đồ án QHC 1/10.000 (kể cả đô thị trung tâm) ra public/data/qhc10-tiles/ và qhcTileIndex.js.
// --qhct: mọi đồ án QHCT 1/500 (planLevelOf = QHCT) ra public/data/qhct-tiles/ và qhctTileIndex.js.
// QHC/QHCT chỉ tile lô quy hoạch (su-dung-dat); không gộp hien-trang (lỗi #230).
// Tên đồ án lấy từ catalog/index (row.name), không lấy doc.tenQH.
// --from-tiles: thêm zoom 10–12 vào file public/data/qhpk-pilot/*.pmtiles đã có, không tải GCS.
// writeTileIndex gộp vào index hiện có. Đồ án lỗi lần này không ghi đè mục đã có (vẫn GeoJSON nếu chưa từng dựng).
// Zoom 13–16: hình đầy đủ (bấm lô, tem). Zoom 10–12: gộp lô kề cùng mã màu, bỏ mảnh nhỏ hơn ~1 px, không tem.
// Thuộc tính: i id lô, s slug đồ án, l layer, n tên, k D/I, ph QH/HT, g 1 nếu thiếu thuộc tính tem.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { createRequire } from 'module';
import GeoJSONVT from 'geojson-vt';
import area from '@turf/area';
import simplify from '@turf/simplify';
import { union } from '@turf/union';
import { featureCollection } from '@turf/helpers';
import { zxyToTileId, PMTiles } from 'pmtiles';
import { landPatternKey, landPatternKeyForScheme } from '../public/js/tt16Symbols.js';
import { planLevelOf } from '../public/js/generalPlan.js';
import { landOf, QHC2045 } from '../public/js/qhc2045.js';
import { parcelsFromCollection } from '../public/js/linkedLots.js';
import {
  masksByLoser, clipParcelsAgainstMask, MIN_KEEP_M2
} from '../public/js/qhpkSupersedeClip.js';
import { filterPendingSlivers } from './lib/pending-sliver-filter.mjs';
import { pathToFileURL } from 'url';

const require = createRequire(import.meta.url);
const vtpbf = require('vt-pbf');
const vtMod = require('@mapbox/vector-tile');
const VectorTile = vtMod.VectorTile || vtMod.default?.VectorTile;
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;

const LAYER = 'lots';
const MIN_Z = 10;
const DETAIL_Z = 13;
const MAX_Z = 16;
const EXTENT = 4096;
const BACKUP_ROOT = 'data/qhpk-pilot';
const OUT_ROOT = 'public/data/qhpk-pilot';
const INDEX_FILE = 'public/data/su-dung-dat-index.json';
const TILE_INDEX_JS = 'public/js/qhpkTileIndex.js';
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const SUMMARY_FILE = '/tmp/qhpk-build-summary.json';
const OVERLAPS_FILE = 'public/data/qhpk-overlaps.json';
let supersedeMasks = null;

function loserMasksOf(slug) {
  if (!supersedeMasks) {
    supersedeMasks = new Map();
    try {
      const doc = JSON.parse(fs.readFileSync(OVERLAPS_FILE, 'utf8'));
      const byLoser = masksByLoser(doc.pairs || []);
      for (const [key, entries] of byLoser) {
        if (entries && entries.length) supersedeMasks.set(key, entries);
      }
    } catch {
      supersedeMasks = new Map();
    }
  }
  return supersedeMasks.get(slug) || null;
}

/** Cắt lô đồ án thua trước khi dựng tile (giữ phần ngoài ranh đồ án mới). */
function applySupersedeClip(slug, parcels) {
  const masks = loserMasksOf(slug);
  if (!masks || !Array.isArray(parcels) || !parcels.length) {
    return { parcels, supersede: null };
  }
  const { parcels: next, stats } = clipParcelsAgainstMask(parcels, null, {
    minKeepM2: MIN_KEEP_M2,
    masks
  });
  return {
    parcels: next,
    supersede: {
      clipped: stats.clipped,
      droppedWhole: stats.droppedWhole,
      restoredHa: +(stats.areaRestoredM2 / 1e4).toFixed(4)
    }
  };
}

const QHC_OUT = 'public/data/qhc10-tiles';
const QHC_INDEX_JS = 'public/js/qhcTileIndex.js';
const QHC_BACKUP = 'data/qhc10-src';
const QHC_SUMMARY = '/tmp/qhc-build-summary.json';
const QHCT_OUT = 'public/data/qhct-tiles';
const QHCT_INDEX_JS = 'public/js/qhctTileIndex.js';
const QHCT_BACKUP = 'data/qhct-src';
const QHCT_SUMMARY = path.join('artifacts', 'qhct-build-summary.json');
const SCHEMES_FILE = 'public/data/chuyen-nganh/schemes.json';
const CENTER_SLUG = 'qhc-trung-tam';
const CENTER_SDD = 'public/data/qhc2045/sdd.json';
const SEA_CODE = 31;
const LOCAL_PACK = {
  'qhc-chan-may-lang-co-a44cfad0': 'public/data/qhc-chan-may',
  'qhc-tt-phu-loc-19e96a86': 'public/data/qhc-phu-loc',
  'qhc-do-thi-moi-vinh-hung-8899f27b': 'public/data/qhc-vinh-hung'
};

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
      ph: p.tilePhase || (p.phase === 'HT' ? 'HT' : 'QH'),
      g: stampGap(p) ? '1' : '0',
      ...(p.tone ? { c: String(p.tone) } : {})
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
  const out = { all: false, schemes: null, fromTiles: false, qhc: false, qhct: false };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--all') out.all = true;
    else if (argv[i] === '--qhc') out.qhc = true;
    else if (argv[i] === '--qhct') out.qhct = true;
    else if (argv[i] === '--from-tiles') out.fromTiles = true;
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
    const file = String(row && row.path || '');
    if (!slug || row.layer !== 'su-dung-dat') return;
    if (!file.startsWith('projects/') || !file.endsWith('/su-dung-dat.json')) return;
    if (planLevelOf(row.name) !== 'QHPK') return;
    if (!by.has(slug)) by.set(slug, row);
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

function readTileIndex() {
  if (!fs.existsSync(TILE_INDEX_JS)) return [];
  const text = fs.readFileSync(TILE_INDEX_JS, 'utf8');
  const m = text.match(/export const QHPK_TILE_INDEX = (\[[\s\S]*?\n\]);/);
  if (!m) return [];
  try {
    const rows = JSON.parse(m[1]);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function writeTileIndex(ok) {
  const by = new Map();
  readTileIndex().forEach((row) => {
    if (row && row.slug) by.set(row.slug, { slug: row.slug, name: row.name, bbox: row.bbox });
  });
  ok.forEach((r) => {
    const bbox = (r.bbox || []).map((n) => Math.round(n * 1e5) / 1e5);
    by.set(r.slug, { slug: r.slug, name: r.name, bbox });
  });
  const lines = [...by.values()]
    .sort((a, b) => String(a.slug).localeCompare(String(b.slug)))
    .map((row) => `  ${JSON.stringify({ slug: row.slug, name: row.name, bbox: row.bbox })}`);
  const js = `// Sinh bởi scripts/build-qhpk-pmtiles.mjs. Đồ án không có ở đây vẫn vẽ GeoJSON.\nexport const QHPK_TILE_INDEX = [\n${lines.join(',\n')}\n];\n`;
  fs.writeFileSync(TILE_INDEX_JS, js);
}

function degPerPx(z) {
  return 360 / (256 * 2 ** z);
}

function mPerPx(lat, z) {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;
}

function explodeGeom(geom, props) {
  if (!geom) return [];
  if (geom.type === 'Polygon') return [{ type: 'Feature', properties: props, geometry: geom }];
  if (geom.type === 'MultiPolygon') {
    return geom.coordinates.map((coordinates) => ({
      type: 'Feature',
      properties: props,
      geometry: { type: 'Polygon', coordinates }
    }));
  }
  return [];
}

function quantizeFeature(feature, step) {
  const q = (n) => Math.round(n / step) * step;
  const ring = (r) => {
    const out = [];
    for (const c of r) {
      if (!Array.isArray(c) || c.length < 2) continue;
      const x = q(c[0]);
      const y = q(c[1]);
      const prev = out[out.length - 1];
      if (prev && prev[0] === x && prev[1] === y) continue;
      out.push([x, y]);
    }
    if (out.length >= 3) {
      const a = out[0];
      const b = out[out.length - 1];
      if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1]]);
    }
    return out.length >= 4 ? out : null;
  };
  const g = feature.geometry;
  if (!g) return [];
  const polys = g.type === 'Polygon' ? [g.coordinates] : (g.type === 'MultiPolygon' ? g.coordinates : []);
  const kept = [];
  polys.forEach((poly) => {
    const rings = poly.map(ring).filter(Boolean);
    if (rings.length) kept.push(rings);
  });
  if (!kept.length) return [];
  if (kept.length === 1) {
    return [{ type: 'Feature', properties: feature.properties, geometry: { type: 'Polygon', coordinates: kept[0] } }];
  }
  return [{ type: 'Feature', properties: feature.properties, geometry: { type: 'MultiPolygon', coordinates: kept } }];
}

function unionAll(parts) {
  if (parts.length <= 1) return parts;
  if (parts.length > 24) {
    const next = [];
    for (let i = 0; i < parts.length; i += 24) next.push(...unionAll(parts.slice(i, i + 24)));
    if (next.length === parts.length) return next;
    return unionAll(next);
  }
  try {
    const merged = union(featureCollection(parts));
    return merged ? explodeGeom(merged.geometry, parts[0].properties) : parts;
  } catch {
    const mid = Math.floor(parts.length / 2);
    return unionAll(parts.slice(0, mid)).concat(unionAll(parts.slice(mid)));
  }
}

function dissolveAt(features, z, lat) {
  const step = degPerPx(z) * 0.5;
  const minArea = mPerPx(lat, z) ** 2;
  const groups = new Map();
  features.forEach((f) => {
    const p = f.properties || {};
    const l = String(p.l || '');
    const n = String(p.n || '');
    // Giữ S0/S1/S2 (đô thị trung tâm); không gộp thành QH kẻo mất giai đoạn và lệch tô màu.
    const ph = /^S[012]$/.test(String(p.ph || '')) ? String(p.ph) : (p.ph === 'HT' ? 'HT' : 'QH');
    const k = p.k === 'I' ? 'I' : 'D';
    const tone = p.c != null && String(p.c).trim() ? String(p.c).trim() : '';
    // Khóa màu: TT16 → hex c (ô không ký hiệu) → tên layer. Luôn giữ c trong props.
    const slug = String(p.s || '');
    const color = landPatternKeyForScheme(slug, l, n) || (tone && /^#|^rgb/i.test(tone) ? tone : '') || l || n || 'none';
    const key = `${color}|${ph}|${k}`;
    const props = {
      i: '', s: slug, l, n, k, ph, g: '0',
      ...(tone ? { c: tone } : {})
    };
    quantizeFeature({ type: 'Feature', properties: props, geometry: f.geometry }, step).forEach((part) => {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(part);
    });
  });
  const out = [];
  groups.forEach((list) => {
    unionAll(list).forEach((part) => {
      let geom = part.geometry;
      try {
        const simple = simplify(part, { tolerance: degPerPx(z), highQuality: false, mutate: false });
        if (simple && simple.geometry) geom = simple.geometry;
      } catch { /* giữ hình đã gộp */ }
      explodeGeom(geom, part.properties).forEach((piece) => {
        let sq = 0;
        try { sq = area(piece); } catch { sq = 0; }
        if (sq >= minArea) out.push(piece);
      });
    });
  });
  return out;
}

function tileZoom(features, box, z) {
  const done = new Map();
  if (!features.length) return done;
  const index = new GeoJSONVT(
    { type: 'FeatureCollection', features },
    { maxZoom: z, indexMaxZoom: z, tolerance: 1, extent: EXTENT, buffer: 128 }
  );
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
  return done;
}

function buildLowTiles(features, box) {
  const lat = (box.miny + box.maxy) / 2;
  let current = dissolveAt(features, DETAIL_Z - 1, lat);
  const done = new Map();
  for (let z = DETAIL_Z - 1; z >= MIN_Z; z -= 1) {
    if (z < DETAIL_Z - 1) current = dissolveAt(current, z, lat);
    tileZoom(current, box, z).forEach((buf, id) => done.set(id, buf));
  }
  return done;
}

function writePmtiles(outPath, box, label, tiles, description) {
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
    description: description || 'Lô sử dụng đất QHPK. Zoom 10–12 là màu gộp; hình đầy đủ vẫn ở su-dung-dat.json.',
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
  tileIds.forEach((id) => fs.writeSync(fd, tiles.get(id)));
  fs.closeSync(fd);
  return tileIds.length;
}

function openArchive(file) {
  const fd = fs.openSync(file, 'r');
  const source = {
    getKey: () => file,
    getBytes: async (offset, length) => {
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, offset);
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    }
  };
  return { fd, archive: new PMTiles(source) };
}

function scanRange(h, z) {
  const x0 = lon2x(h.minLon, z);
  const x1 = lon2x(h.maxLon, z);
  const y0 = lat2y(h.maxLat, z);
  const y1 = lat2y(h.minLat, z);
  return { x0, x1, y0, y1 };
}

async function augmentOne(slug) {
  const t0 = Date.now();
  const outPath = path.join(OUT_ROOT, `${slug}.pmtiles`);
  const before = fs.statSync(outPath).size;
  const { fd, archive } = openArchive(outPath);
  try {
    const h = await archive.getHeader();
    const meta = await archive.getMetadata();
    const tiles = new Map();
    const features = [];
    for (let z = h.minZoom; z <= h.maxZoom; z += 1) {
      if (z < DETAIL_Z) continue;
      const span = scanRange(h, z);
      for (let x = span.x0; x <= span.x1; x += 1) {
        for (let y = span.y0; y <= span.y1; y += 1) {
          const t = await archive.getZxy(z, x, y);
          if (!t || !t.data) continue;
          tiles.set(zxyToTileId(z, x, y), zlib.gzipSync(Buffer.from(t.data)));
          if (z !== DETAIL_Z) continue;
          const layer = new VectorTile(new Pbf(new Uint8Array(t.data))).layers[LAYER];
          for (let i = 0; layer && i < layer.length; i += 1) {
            const f = layer.feature(i);
            const gj = f.toGeoJSON(x, y, z);
            if (!gj.geometry || (gj.geometry.type !== 'Polygon' && gj.geometry.type !== 'MultiPolygon')) continue;
            const p = f.properties || {};
            features.push({
              type: 'Feature',
              properties: {
                i: String(p.i || ''),
                s: String(p.s || slug),
                l: String(p.l || ''),
                n: String(p.n || ''),
                k: p.k === 'I' ? 'I' : 'D',
                ph: p.ph === 'HT' ? 'HT' : 'QH',
                g: '0'
              },
              geometry: gj.geometry
            });
          }
        }
      }
    }
    const box = { minx: h.minLon, miny: h.minLat, maxx: h.maxLon, maxy: h.maxLat };
    const low = buildLowTiles(features, box);
    const detailCount = tiles.size;
    low.forEach((buf, id) => tiles.set(id, buf));
    const tmp = `${outPath}.tmp`;
    const label = String((meta && meta.name) || slug);
    writePmtiles(tmp, box, label, tiles);
    const outBytes = fs.statSync(tmp).size;
    if (outBytes > 25 * 1024 * 1024) {
      fs.rmSync(tmp, { force: true });
      throw fail('size', `${slug} vượt 25 MiB`);
    }
    fs.renameSync(tmp, outPath);
    return {
      slug,
      name: label,
      inBytes: before,
      outBytes,
      features: features.length,
      tiles: tiles.size,
      lowTiles: tiles.size - detailCount,
      ms: Date.now() - t0
    };
  } finally {
    fs.closeSync(fd);
  }
}

async function buildOne(slug, catalogName, pack) {
  const t0 = Date.now();
  const outPath = (pack && pack.outPath) || path.join(OUT_ROOT, `${slug}.pmtiles`);
  let parcels;
  let inBytes = 0;
  let supersede = null;
  if (pack && Array.isArray(pack.parcels)) {
    parcels = pack.parcels;
    inBytes = Number(pack.inBytes) || 0;
  } else {
    const inPath = path.join(BACKUP_ROOT, slug, 'su-dung-dat.json');
    if (!fs.existsSync(inPath)) throw fail('download', `Chưa có bản sao ${slug}`);
    const raw = fs.readFileSync(inPath);
    let doc;
    try { doc = JSON.parse(raw); } catch { throw fail('parse', `JSON lỗi ${slug}`); }
    parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
    inBytes = raw.length;
  }
  {
    const clipped = applySupersedeClip(slug, parcels);
    parcels = clipped.parcels;
    supersede = clipped.supersede;
  }
  // Bỏ lô pending (chưa xác định loại đất) không diện tích hoặc < 10 m² — giữ lô đã có loại đất.
  let pendingSliver = null;
  {
    const filtered = filterPendingSlivers(parcels);
    parcels = filtered.parcels;
    pendingSliver = filtered.stats;
  }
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
  const phases = phaseCounts(features);
  if (pack && (pack.qhc || pack.qhct) && phases.HT > 0) {
    throw fail('parse', `${slug}: tile còn ${phases.HT} lô HT — chỉ được QH/S0–S2`);
  }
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
  for (let z = DETAIL_Z; z <= MAX_Z; z += 1) {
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
  const low = buildLowTiles(features, box);
  low.forEach((buf, id) => done.set(id, buf));
  if (!catalogName) throw fail('name', `Thiếu tên catalog ${slug}`);
  const label = String(catalogName);
  const tileCount = writePmtiles(outPath, box, label, done, pack && pack.description);
  const check = await uniqueAt(outPath, ids);
  const summary = {
    slug,
    inBytes,
    outBytes: fs.statSync(outPath).size,
    features: features.length,
    verts: features.reduce((s, f) => s + countVerts(f.geometry), 0),
    ids: ids.size,
    tiles: tileCount,
    lowTiles: low.size,
    uniqueZ16: check.unique,
    missing: check.missing,
    ms: Date.now() - t0
  };
  if (check.missing || check.unique !== ids.size) throw fail('tiles', `Thiếu id trong tile ${slug}`);
  if (summary.outBytes > 25 * 1024 * 1024) throw fail('size', `${slug} vượt 25 MiB`);
  summary.name = label;
  summary.bbox = bbox;
  if (pack && pack.center) summary.center = true;
  summary.droppedGeom = droppedGeom;
  summary.droppedId = droppedId;
  summary.missingAttr = missingAttr;
  summary.dups = dups;
  summary.gaps = gaps;
  summary.parcels = parcels.length;
  if (pendingSliver) {
    summary.pendingSliver = {
      pending: pendingSliver.pending,
      droppedNoArea: pendingSliver.droppedNoArea,
      droppedLtMin: pendingSliver.droppedLtMin,
      dropped: pendingSliver.dropped,
      keptPending: pendingSliver.keptPending
    };
  }
  if (supersede) summary.supersede = supersede;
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

async function retileExisting(args) {
  const files = fs.readdirSync(OUT_ROOT).filter((name) => name.endsWith('.pmtiles'));
  let slugs = files.map((name) => name.slice(0, -'.pmtiles'.length));
  if (args.schemes) slugs = args.schemes;
  slugs.sort();
  if (!slugs.length) throw new Error('Không có PMTiles QHPK để thêm zoom thấp');
  const ok = [];
  const fail = { size: 0, other: 0 };
  for (let i = 0; i < slugs.length; i += 1) {
    const slug = slugs[i];
    try {
      ok.push(await augmentOne(slug));
    } catch (err) {
      const kind = fail[err.kind] != null ? err.kind : 'other';
      fail[kind] += 1;
    }
    if ((i + 1) % 5 === 0 || i + 1 === slugs.length) {
      process.stdout.write(`low ${ok.length} fail ${fail.size + fail.other} / ${i + 1}\n`);
    }
  }
  const tileBytes = ok.reduce((s, r) => s + r.outBytes, 0);
  const summary = {
    schemes: slugs.length,
    built: ok.length,
    fetched: 0,
    fail,
    lowTiles: ok.reduce((s, r) => s + r.lowTiles, 0),
    tileBytes,
    ms: ok.reduce((s, r) => s + r.ms, 0)
  };
  fs.writeFileSync(SUMMARY_FILE, JSON.stringify({ summary, ok: ok.map((r) => ({
    slug: r.slug, features: r.features, lowTiles: r.lowTiles, inBytes: r.inBytes, outBytes: r.outBytes, ms: r.ms
  })) }));
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

function readNamedIndex(file, constName) {
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8');
  const m = text.match(new RegExp(`export const ${constName} = (\\[[\\s\\S]*?\\n\\]);`));
  if (!m) return [];
  try {
    const rows = JSON.parse(m[1]);
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function writeQhcIndex(ok, failed) {
  const by = new Map();
  readNamedIndex(QHC_INDEX_JS, 'QHC_TILE_INDEX').forEach((row) => {
    if (row && row.slug) by.set(row.slug, row);
  });
  (failed || []).forEach((slug) => by.delete(slug));
  ok.forEach((r) => {
    const bbox = (r.bbox || []).map((n) => Math.round(n * 1e5) / 1e5);
    const row = { slug: r.slug, name: r.name, bbox, root: 'qhc10-tiles' };
    if (r.center) row.center = true;
    by.set(r.slug, row);
  });
  const lines = [...by.values()]
    .sort((a, b) => String(a.slug).localeCompare(String(b.slug)))
    .map((row) => `  ${JSON.stringify(row)}`);
  const js = `// Sinh bởi scripts/build-qhpk-pmtiles.mjs --qhc. Đồ án không có ở đây vẫn vẽ GeoJSON.\nexport const QHC_TILE_INDEX = [\n${lines.join(',\n')}\n];\n`;
  fs.writeFileSync(QHC_INDEX_JS, js);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file));
}

function parcelBytes(parcels) {
  let n = 0;
  parcels.forEach((p) => {
    try { n += JSON.stringify(p.geometry || {}).length; } catch { /* bỏ */ }
  });
  return n;
}

function centerParcels() {
  const doc = readJson(CENTER_SDD);
  const zones = Array.isArray(doc.zones) ? doc.zones : [];
  const parcels = [];
  (doc.features || []).forEach((f, index) => {
    const g = f && f.geometry;
    const prop = f && f.properties || {};
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return;
    if (Number(prop.c) === SEA_CODE) return;
    const zone = zones[prop.z] || '';
    const land = landOf(zone, prop.c);
    const stage = Number(prop.t);
    const phase = stage === 0 ? 'HT' : 'QH';
    // c = màu hex khi không có khóa TT16 (dự trữ / CNC…); dissolveAt và styleOf đọc lại ở z10–12.
    const tone = land.key ? '' : (land.tone || '');
    parcels.push({
      id: `TT-${index}`,
      phase,
      tilePhase: `S${Number.isInteger(stage) && stage >= 0 && stage <= 2 ? stage : 1}`,
      layer: land.key || land.label || 'Khác',
      name: land.label || '',
      tone,
      kind: 'DXF',
      geometry: g
    });
  });
  return parcels;
}

async function fetchGcs(rel, dest) {
  const res = await fetch(GCS + rel);
  if (!res.ok) throw fail('download', `HTTP ${res.status} ${rel}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw fail('download', `Rỗng ${rel}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return buf;
}

function parcelsOfDoc(doc) {
  if (doc && Array.isArray(doc.parcels)) return doc.parcels;
  return [];
}

// Tile QHC chỉ lấy lô quy hoạch (su-dung-dat). Hiện trạng (hien-trang) vẫn ở GeoJSON
// khi bật lớp trong thẻ đồ án — khớp composeNow + isLayerHidden('hien-trang').
// Lỗi #230 (2026-12-05): gộp cả hien-trang → bản đồ trộn nền thửa HT (viền xanh lá).
function keepQhParcel(p) {
  if (!p) return false;
  if (p.tilePhase) return true;
  return p.phase !== 'HT';
}

function dropHtParcels(parcels) {
  const kept = [];
  let droppedHt = 0;
  (parcels || []).forEach((p) => {
    if (keepQhParcel(p)) kept.push(p);
    else droppedHt += 1;
  });
  return { parcels: kept, droppedHt };
}

function countHtFile(file) {
  if (!fs.existsSync(file)) return 0;
  try {
    const rows = parcelsOfDoc(JSON.parse(fs.readFileSync(file, 'utf8')));
    const ht = rows.filter((p) => p && p.phase === 'HT').length;
    return ht || rows.length;
  } catch {
    return 0;
  }
}

async function gcsParcels(slug, backupRoot = QHC_BACKUP) {
  const dir = path.join(backupRoot, slug);
  const dest = path.join(dir, 'su-dung-dat.json');
  let buf = null;
  if (fs.existsSync(dest) && fs.statSync(dest).size > 0) buf = fs.readFileSync(dest);
  else buf = await fetchGcs(`projects/${slug}/su-dung-dat.json`, dest);
  let doc;
  try { doc = JSON.parse(buf); } catch { throw fail('parse', `JSON lỗi ${slug}/su-dung-dat`); }
  const { parcels, droppedHt } = dropHtParcels(parcelsOfDoc(doc));
  const skippedFile = countHtFile(path.join(dir, 'hien-trang.json'));
  if (!parcels.length) throw fail('empty', `Không có lô ${slug}`);
  return { parcels, bytes: buf.length, got: 1, droppedHt: droppedHt + skippedFile };
}

function localQhctParcels(slug) {
  // GeoJSON chuyên ngành giữ kyhieulodat (CXHC/CXNM…). Pack qhct-src thường mất mã lô
  // (name = layer) nên dissolve/màu lệch — chỉ dùng khi không có GeoJSON.
  const geo = geoParcels(slug);
  if (geo) return geo;
  const file = path.join(QHCT_BACKUP, slug, 'su-dung-dat.json');
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  const doc = JSON.parse(buf);
  const rows = parcelsOfDoc(doc).map((p) => {
    if (!p.phase) p.phase = 'QH';
    return p;
  });
  const { parcels, droppedHt } = dropHtParcels(rows);
  return parcels.length ? { parcels, bytes: buf.length, droppedHt } : null;
}

function localPackParcels(slug) {
  const dir = LOCAL_PACK[slug];
  if (!dir) return null;
  const file = path.join(dir, 'su-dung-dat.project.json');
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  const doc = JSON.parse(buf);
  const rows = parcelsOfDoc(doc).map((p) => {
    if (!p.phase) p.phase = 'QH';
    return p;
  });
  const { parcels, droppedHt } = dropHtParcels(rows);
  const skippedFile = countHtFile(path.join(dir, 'hien-trang.project.json'));
  return parcels.length ? { parcels, bytes: buf.length, droppedHt: droppedHt + skippedFile } : null;
}

function walkGeo(dir, out) {
  if (!fs.existsSync(dir)) return;
  fs.readdirSync(dir).forEach((name) => {
    const file = path.join(dir, name);
    const st = fs.statSync(file);
    if (st.isDirectory()) {
      if (/hien-trang/i.test(name)) return;
      walkGeo(file, out);
      return;
    }
    if (/hien-trang/i.test(file)) return;
    // Chỉ chức năng SĐĐ. Cơ cấu phân lô / phân ô → scripts/build-qhct-phanlo-pmtiles.mjs (lớp nền riêng).
    if (/su-dung-dat.*\.geojson$|chuc-nang-su-dung-dat.*\.geojson$/i.test(name)) out.push(file);
  });
}

/** Lớp ranh / phân lô / mốc — không tô màu TT16; bỏ khỏi tile QHCT SĐĐ. */
function isNonLandLayer(layer) {
  const s = String(layer || '').trim();
  if (!s) return false;
  if (/cơ cấu phân lô|phan ô|phân ô|mốc giới|moc gioi/i.test(s)) return true;
  if (/^quy hoạch chi tiết tỷ lệ/i.test(s)) return true;
  return false;
}

function countHtGeo(slug) {
  let n = 0;
  const roots = [
    path.join('public/data/chuyen-nganh', slug, 'sdd'),
    path.join('data/chuyen-nganh', slug, 'sdd')
  ];
  const walkHt = (dir) => {
    if (!fs.existsSync(dir)) return;
    fs.readdirSync(dir).forEach((name) => {
      const file = path.join(dir, name);
      const st = fs.statSync(file);
      if (st.isDirectory()) {
        walkHt(file);
        return;
      }
      if (!/hien-trang/i.test(file)) return;
      if (!/su-dung-dat\.geojson$|chuc-nang-su-dung-dat\.geojson$/i.test(name)) return;
      try {
        n += (JSON.parse(fs.readFileSync(file, 'utf8')).features || []).length;
      } catch { /* bỏ */ }
    });
  };
  roots.forEach(walkHt);
  return n;
}

function geoParcels(slug) {
  const files = [];
  const roots = [
    path.join('public/data/chuyen-nganh', slug, 'sdd'),
    path.join('data/chuyen-nganh', slug, 'sdd')
  ];
  for (const root of roots) {
    walkGeo(root, files);
    if (files.length) break;
  }
  if (!files.length) return null;
  const parcels = [];
  let bytes = 0;
  files.forEach((file) => {
    const buf = fs.readFileSync(file);
    bytes += buf.length;
    parcels.push(...parcelsFromCollection(JSON.parse(buf), 'QH'));
  });
  const filtered = dropHtParcels(parcels);
  const droppedHt = filtered.droppedHt + countHtGeo(slug);
  return filtered.parcels.length ? { parcels: filtered.parcels, bytes, droppedHt } : null;
}

function qhcCatalog() {
  const schemes = readJson(SCHEMES_FILE).schemes || [];
  const bySlug = new Map();
  schemes.forEach((row) => {
    if (!row || !row.slug || row.level !== 'QHC') return;
    if (Number(row.scale) === 25000 || row.catalogScheme === 'qhc-hue-2045') return;
    if (row.catalogScheme === 'qhc-trung-tam') return;
    bySlug.set(row.slug, row.name || row.slug);
  });
  const jobs = [];
  const seen = new Set();
  indexRowsRaw().forEach((row) => {
    const slug = String(row.scheme || '');
    const file = String(row.path || '');
    if (!slug || seen.has(slug) || row.layer !== 'su-dung-dat') return;
    if (planLevelOf(row.name) !== 'QHC') return;
    if (!file.startsWith('projects/') || !file.endsWith('/su-dung-dat.json')) return;
    seen.add(slug);
    jobs.push({ slug, name: row.name, kind: 'gcs' });
  });
  bySlug.forEach((name, slug) => {
    if (seen.has(slug)) return;
    if (!geoParcels(slug)) return;
    seen.add(slug);
    jobs.push({ slug, name, kind: 'geo' });
  });
  jobs.push({ slug: CENTER_SLUG, name: QHC2045.short, kind: 'center' });
  jobs.sort((a, b) => a.slug.localeCompare(b.slug));
  return jobs;
}

function indexRowsRaw() {
  const doc = readJson(INDEX_FILE);
  return Array.isArray(doc.layers) ? doc.layers : [];
}

function skippedHtBeside(slug) {
  const dir = LOCAL_PACK[slug];
  if (!dir) return countHtGeo(slug);
  return countHtFile(path.join(dir, 'hien-trang.project.json')) || countHtGeo(slug);
}

async function parcelsForJob(job) {
  if (job.kind === 'center') {
    // Trung tâm: giai đoạn S0/S1/S2 (tilePhase), không phải file hien-trang.
    const parcels = centerParcels();
    return { parcels, bytes: fs.statSync(CENTER_SDD).size, droppedHt: 0 };
  }
  if (job.kind === 'geo') {
    const hit = geoParcels(job.slug);
    if (!hit) throw fail('empty', `Không có GeoJSON ${job.slug}`);
    return hit;
  }
  try {
    const hit = await gcsParcels(job.slug);
    if (!(hit.droppedHt > 0)) hit.droppedHt = (hit.droppedHt || 0) + skippedHtBeside(job.slug);
    return hit;
  } catch (err) {
    const local = localPackParcels(job.slug);
    if (local) return local;
    const geo = geoParcels(job.slug);
    if (geo) return geo;
    throw err;
  }
}

function phaseCounts(features) {
  const counts = { QH: 0, HT: 0, other: 0 };
  (features || []).forEach((f) => {
    const ph = String(f?.properties?.ph || '');
    if (ph === 'HT') counts.HT += 1;
    else if (ph === 'QH' || /^S[0-2]$/.test(ph)) counts.QH += 1;
    else counts.other += 1;
  });
  return counts;
}

async function buildQhc(args) {
  let jobs = qhcCatalog();
  if (args.schemes) {
    const want = new Set(args.schemes);
    jobs = jobs.filter((job) => want.has(job.slug));
  }
  if (!jobs.length) throw new Error('Không có đồ án QHC để dựng');
  const ok = [];
  const failed = [];
  const fail = { download: 0, parse: 0, empty: 0, tiles: 0, size: 0, name: 0, other: 0 };
  const desc = 'Lô sử dụng đất QHC 1/10.000. Zoom 10–12 là màu gộp; hình đầy đủ vẫn ở GeoJSON gốc.';
  for (let i = 0; i < jobs.length; i += 1) {
    const job = jobs[i];
    const outPath = path.join(QHC_OUT, `${job.slug}.pmtiles`);
    try {
      const loaded = await parcelsForJob(job);
      const summary = await buildOne(job.slug, job.name, {
        parcels: loaded.parcels,
        inBytes: loaded.bytes,
        outPath,
        description: desc,
        center: job.kind === 'center',
        qhc: true
      });
      summary.droppedHt = Number(loaded.droppedHt) || 0;
      summary.phases = { QH: summary.features, HT: 0 };
      ok.push(summary);
      process.stdout.write(
        `qhc ${job.slug} QH=${summary.features} dropHT=${summary.droppedHt} ${summary.outBytes} B\n`
      );
    } catch (err) {
      const kind = fail[err.kind] != null ? err.kind : 'other';
      fail[kind] += 1;
      failed.push(job.slug);
      if (fs.existsSync(outPath)) fs.rmSync(outPath);
      process.stdout.write(`qhc fail ${job.slug} ${err.kind || 'other'} ${err.message}\n`);
    }
  }
  writeQhcIndex(ok, failed);
  const tileBytes = ok.reduce((s, r) => s + r.outBytes, 0);
  const summary = {
    schemes: jobs.length,
    built: ok.length,
    fail,
    failed,
    tileBytes,
    droppedHt: ok.reduce((s, r) => s + (r.droppedHt || 0), 0),
    names: ok.map((r) => ({
      slug: r.slug,
      name: r.name,
      bytes: r.outBytes,
      features: r.features,
      droppedHt: r.droppedHt || 0,
      center: !!r.center
    }))
  };
  fs.writeFileSync(QHC_SUMMARY, JSON.stringify(summary));
  process.stdout.write(`${JSON.stringify({
    schemes: summary.schemes,
    built: summary.built,
    fail,
    tileBytes,
    droppedHt: summary.droppedHt,
    failed
  })}\n`);
}

function writeQhctIndex(ok, failed, { replaceAll = true } = {}) {
  // replaceAll=true (build đủ catalog): index = ok, xóa tile ngoài catalog.
  // replaceAll=false (--schemes một phần): gộp vào index cũ, không xóa tile khác.
  const by = new Map();
  if (!replaceAll && fs.existsSync(QHCT_INDEX_JS)) {
    try {
      const text = fs.readFileSync(QHCT_INDEX_JS, 'utf8');
      const m = text.match(/export const QHCT_TILE_INDEX = (\[[\s\S]*?\n\]);/);
      const prev = m ? JSON.parse(m[1]) : [];
      prev.forEach((row) => {
        if (row && row.slug) by.set(row.slug, row);
      });
    } catch { /* index cũ hỏng → chỉ ghi ok */ }
  }
  ok.forEach((r) => {
    const bbox = (r.bbox || []).map((n) => Math.round(n * 1e5) / 1e5);
    by.set(r.slug, { slug: r.slug, name: r.name, bbox, root: 'qhct-tiles' });
  });
  (failed || []).forEach((slug) => by.delete(slug));
  if (replaceAll && fs.existsSync(QHCT_OUT)) {
    const keep = new Set([...by.keys()]);
    fs.readdirSync(QHCT_OUT).forEach((file) => {
      if (!/\.pmtiles$/i.test(file)) return;
      const slug = file.replace(/\.pmtiles$/i, '');
      if (keep.has(slug)) return;
      try { fs.unlinkSync(path.join(QHCT_OUT, file)); } catch { /* ignore */ }
    });
  }
  const lines = [...by.values()]
    .sort((a, b) => String(a.slug).localeCompare(String(b.slug)))
    .map((row) => `  ${JSON.stringify(row)}`);
  const js = `// Sinh bởi scripts/build-qhpk-pmtiles.mjs --qhct. Đồ án không có ở đây vẫn vẽ GeoJSON.\nexport const QHCT_TILE_INDEX = [\n${lines.join(',\n')}\n];\n`;
  fs.writeFileSync(QHCT_INDEX_JS, js);
}

function qhctCatalog() {
  const bySlug = new Map();
  const preferSlug = new Map(); // mapid → slug đang có trong schemes.json
  try {
    const schemes = readJson(SCHEMES_FILE);
    (schemes.schemes || []).forEach((s) => {
      if (!s || s.level !== 'QHCT' || !s.slug) return;
      if (planLevelOf(s.name || '') !== 'QHCT' && !/^qhct\b/i.test(s.name || '')) return;
      bySlug.set(s.slug, { slug: s.slug, name: s.name, mapid: s.mapid });
      if (s.mapid) preferSlug.set(Number(s.mapid), s.slug);
    });
  } catch { /* schemes thiếu */ }
  indexRowsRaw().forEach((row) => {
    const slug = String(row && row.scheme || '');
    const name = String(row && row.name || '');
    if (!slug || row.layer !== 'su-dung-dat') return;
    if (planLevelOf(name) !== 'QHCT') return;
    const id = Number(row.mapid) || 0;
    if (id && preferSlug.has(id) && preferSlug.get(id) !== slug) return;
    if (!bySlug.has(slug)) bySlug.set(slug, { slug, name, mapid: row.mapid });
  });
  // Pack data/qhct-src chỉ dùng làm nguồn lô cho slug đã có trong schemes/index — không tự thêm slug mồ côi.
  // Một mapid → một job (ưu tiên slug trong schemes.json)
  const byMap = new Map();
  const out = [];
  for (const job of bySlug.values()) {
    const id = Number(job.mapid) || 0;
    if (!id) {
      out.push(job);
      continue;
    }
    if (preferSlug.has(id) && preferSlug.get(id) !== job.slug) continue;
    if (byMap.has(id)) continue;
    byMap.set(id, job);
    out.push(job);
  }
  return out.sort((a, b) => a.slug.localeCompare(b.slug));
}

function dropNonLandParcels(parcels) {
  const kept = [];
  let dropped = 0;
  (parcels || []).forEach((p) => {
    if (isNonLandLayer(p && p.layer)) dropped += 1;
    else kept.push(p);
  });
  return { parcels: kept, droppedNonLand: dropped };
}

async function parcelsForQhct(job) {
  let loaded = localQhctParcels(job.slug);
  if (!loaded) {
    loaded = await gcsParcels(job.slug, QHCT_BACKUP);
  }
  const cleaned = dropNonLandParcels(loaded.parcels);
  return {
    ...loaded,
    parcels: cleaned.parcels,
    droppedNonLand: cleaned.droppedNonLand
  };
}

async function buildQhct(args) {
  let jobs = qhctCatalog();
  if (args.schemes) {
    const want = new Set(args.schemes);
    jobs = jobs.filter((job) => want.has(job.slug));
  }
  if (!jobs.length) throw new Error('Không có đồ án QHCT để dựng');
  fs.mkdirSync(QHCT_OUT, { recursive: true });
  fs.mkdirSync(path.dirname(QHCT_SUMMARY), { recursive: true });
  const ok = [];
  const failed = [];
  const fail = { download: 0, parse: 0, empty: 0, tiles: 0, size: 0, name: 0, other: 0 };
  const desc = 'Lô sử dụng đất QHCT 1/500. Zoom 10–12 màu gộp; z13–16 hình đầy đủ.';
  for (let i = 0; i < jobs.length; i += 1) {
    const job = jobs[i];
    const outPath = path.join(QHCT_OUT, `${job.slug}.pmtiles`);
    try {
      const loaded = await parcelsForQhct(job);
      const summary = await buildOne(job.slug, job.name, {
        parcels: loaded.parcels,
        inBytes: loaded.bytes,
        outPath,
        description: desc,
        qhct: true
      });
      summary.droppedHt = Number(loaded.droppedHt) || 0;
      ok.push(summary);
      process.stdout.write(
        `qhct ${job.slug} QH=${summary.features} dropHT=${summary.droppedHt} ${summary.outBytes} B\n`
      );
    } catch (err) {
      const kind = fail[err.kind] != null ? err.kind : 'other';
      fail[kind] += 1;
      failed.push(job.slug);
      if (fs.existsSync(outPath)) fs.rmSync(outPath);
      process.stdout.write(`qhct fail ${job.slug} ${err.kind || 'other'} ${err.message}\n`);
    }
  }
  writeQhctIndex(ok, failed, { replaceAll: !args.schemes });
  const tileBytes = ok.reduce((s, r) => s + r.outBytes, 0);
  const summary = {
    schemes: jobs.length,
    built: ok.length,
    fail,
    failed,
    tileBytes,
    droppedHt: ok.reduce((s, r) => s + (r.droppedHt || 0), 0),
    names: ok.map((r) => ({
      slug: r.slug,
      name: r.name,
      bytes: r.outBytes,
      features: r.features,
      droppedHt: r.droppedHt || 0
    }))
  };
  fs.writeFileSync(QHCT_SUMMARY, JSON.stringify(summary));
  process.stdout.write(`${JSON.stringify({
    schemes: summary.schemes,
    built: summary.built,
    fail,
    tileBytes,
    droppedHt: summary.droppedHt,
    failed
  })}\n`);
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.qhc) {
    await buildQhc(args);
    return;
  }
  if (args.qhct) {
    await buildQhct(args);
    return;
  }
  if (args.fromTiles) {
    await retileExisting(args);
    return;
  }
  const catalog = indexRows();
  const slugs = chooseSlugs(args, catalog);
  if (!slugs.length) throw new Error('Không có đồ án QHPK để dựng');
  const ok = [];
  const fail = { download: 0, parse: 0, empty: 0, tiles: 0, size: 0, name: 0, other: 0 };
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

export { buildOne, filterPendingSlivers };

const isMain = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  main().catch((err) => {
    console.error(err && err.message ? err.message : err);
    process.exit(1);
  });
}
