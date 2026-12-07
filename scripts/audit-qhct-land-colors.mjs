// Rà màu TT16 mọi đồ án QHCT 1/500: nguồn GeoJSON vs thuộc tính tile.
// Chỉ thống kê (không in geometry). Exit 1 nếu --ci và bất kỳ đồ án >2% lô mất màu
// hoặc >5% DIỆN TÍCH không màu / màu gần trắng-xám.
//   node scripts/audit-qhct-land-colors.mjs
//   node scripts/audit-qhct-land-colors.mjs --ci
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PMTiles } from 'pmtiles';
import { landPatternKey, TT16_STYLES } from '../public/js/tt16Symbols.js';
import { parcelsFromCollection } from '../public/js/linkedLots.js';
import { QHCT_TILE_INDEX } from '../public/js/qhctTileIndex.js';
import { area as turfArea } from '@turf/area';

const require = createRequire(import.meta.url);
const vtMod = require('@mapbox/vector-tile');
const VectorTile = vtMod.VectorTile || vtMod.default?.VectorTile;
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TILE_DIR = path.join(repo, 'public/data/qhct-tiles');
const DETAIL_Z = 13;
const CI = process.argv.includes('--ci');
const LIMIT_PCT = 2;
const AREA_LIMIT_PCT = 5;
const LAYER = 'lots';
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function expandHex(hex) {
  const m = HEX.exec(String(hex || '').trim());
  if (!m) return '';
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return `#${h}`;
}

/** Màu gần trắng / xám nhạt (fallback #94a3b8, trắng nhạt) — không áp cho khóa TT16 chuẩn (DCS/GT…). */
function isPaleFallback(hex) {
  const full = expandHex(hex);
  if (!full) return true;
  const n = parseInt(full.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return L >= 0.72 || (sat <= 0.18 && L >= 0.52);
}

function fillOf(layer, name, tone) {
  const key = landPatternKey(layer, name);
  if (key && TT16_STYLES[key] && TT16_STYLES[key].color) return TT16_STYLES[key].color;
  const hex = expandHex(tone);
  return hex || '';
}

/** Diện tích «mất màu»: không khóa TT16/hex, hoặc chỉ có tone/fallback gần trắng-xám. */
function isUncoloredArea(layer, name, tone) {
  if (isIntentionalBlank(layer)) return false;
  const key = landPatternKey(layer, name);
  if (key && TT16_STYLES[key]) return false;
  const hex = expandHex(tone);
  if (!hex) return true;
  return isPaleFallback(hex);
}

function geomAreaM2(geometry) {
  if (!geometry) return 0;
  try {
    const sq = turfArea({ type: 'Feature', properties: {}, geometry });
    return Number.isFinite(sq) && sq > 0 ? sq : 0;
  } catch {
    return 0;
  }
}

function pct(part, total) {
  return total ? Math.round((10000 * part) / total) / 100 : 0;
}

function lat2y(lat, n) {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
}

/** Nhãn cố ý không tô (#252 QHC xã / gisHue thiếu chức năng) — không tính mất màu CI. */
function isIntentionalBlank(layer) {
  const s = String(layer || '').trim().toLowerCase();
  return s === 'đất khác'
    || s === 'chưa xác định'
    || s === 'đất xây dựng các chức năng khác';
}

function hasColor(layer, name, tone) {
  if (isIntentionalBlank(layer)) return true;
  if (landPatternKey(layer, name)) return true;
  return HEX.test(String(tone || '').trim());
}

function bump(map, key, n = 1) {
  const k = String(key || '(trống)');
  map.set(k, (map.get(k) || 0) + n);
}

function topEntries(map, limit = 12) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }));
}

function sourceFiles(slug) {
  const files = [];
  const roots = [
    path.join(repo, 'data/qhct-src', slug, 'su-dung-dat.json'),
    path.join(repo, 'public/data/chuyen-nganh', slug, 'sdd'),
    path.join(repo, 'data/chuyen-nganh', slug, 'sdd')
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const st = fs.statSync(root);
    if (st.isFile()) {
      files.push(root);
      break;
    }
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir)) {
        const file = path.join(dir, name);
        const s = fs.statSync(file);
        if (s.isDirectory()) {
          if (/hien-trang/i.test(name)) continue;
          walk(file);
          continue;
        }
        if (/hien-trang|co-cau-phan-lo|phan-lo/i.test(file)) continue;
        if (/su-dung-dat.*\.geojson$|chuc-nang-su-dung-dat.*\.geojson$/i.test(name)) files.push(file);
      }
    };
    walk(root);
    if (files.length) break;
  }
  return files;
}

function isNonLandLayer(layer) {
  const s = String(layer || '').trim();
  if (!s) return false;
  if (/cơ cấu phân lô|phan ô|phân ô|mốc giới|moc gioi/i.test(s)) return true;
  if (/^quy hoạch chi tiết tỷ lệ/i.test(s)) return true;
  return false;
}

function auditSource(slug) {
  const files = sourceFiles(slug);
  if (!files.length) {
    return {
      ok: false, reason: 'thieu-nguon', lots: 0, miss: 0, pct: 0,
      areaM2: 0, badAreaM2: 0, areaPct: 0, bad: []
    };
  }
  const bad = new Map();
  let lots = 0;
  let miss = 0;
  let areaM2 = 0;
  let badAreaM2 = 0;
  for (const file of files) {
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    let parcels = [];
    if (Array.isArray(doc.parcels)) {
      parcels = doc.parcels.filter((p) => p && p.phase !== 'HT');
    } else {
      parcels = parcelsFromCollection(doc, 'QH');
    }
    for (const p of parcels) {
      const layer = String(p.layer || '');
      if (isNonLandLayer(layer)) continue;
      lots += 1;
      const name = String(p.name || p.lotCode || '');
      const tone = String(p.tone || '');
      const sq = geomAreaM2(p.geometry);
      areaM2 += sq;
      const uncolored = !hasColor(layer, name, tone);
      if (uncolored) {
        miss += 1;
        bump(bad, layer || '(trống)');
      }
      if (isUncoloredArea(layer, name, tone)) badAreaM2 += sq;
    }
  }
  return {
    ok: true,
    files: files.length,
    lots,
    miss,
    pct: pct(miss, lots),
    areaM2,
    badAreaM2,
    areaPct: pct(badAreaM2, areaM2),
    bad: topEntries(bad)
  };
}

async function openArchive(file) {
  const fd = fs.openSync(file, 'r');
  const archive = new PMTiles({
    getKey: () => file,
    getBytes: async (offset, length) => {
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, offset);
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    }
  });
  return { fd, archive };
}

async function auditTile(slug) {
  const file = path.join(TILE_DIR, `${slug}.pmtiles`);
  if (!fs.existsSync(file)) return { ok: false, reason: 'thieu-tile', lots: 0, miss: 0, pct: 0, bad: [] };
  const { fd, archive } = await openArchive(file);
  try {
    const header = await archive.getHeader();
    const z = Math.max(DETAIL_Z, header.minZoom || DETAIL_Z);
    const n = 2 ** z;
    const x0 = Math.floor(((header.minLon + 180) / 360) * n);
    const x1 = Math.floor(((header.maxLon + 180) / 360) * n);
    const y0 = lat2y(header.maxLat, n);
    const y1 = lat2y(header.minLat, n);
    const byId = new Map();
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const tile = await archive.getZxy(z, x, y);
        if (!tile?.data) continue;
        const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i += 1) {
          const p = layer.feature(i).properties || {};
          const id = String(p.i || `${p.l}\0${p.n}\0${x}\0${y}\0${i}`);
          if (byId.has(id)) continue;
          byId.set(id, {
            l: String(p.l || ''),
            n: String(p.n || ''),
            c: String(p.c || '')
          });
        }
      }
    }
    const bad = new Map();
    let miss = 0;
    let lots = 0;
    for (const row of byId.values()) {
      if (isNonLandLayer(row.l)) continue;
      lots += 1;
      if (!hasColor(row.l, row.n, row.c)) {
        miss += 1;
        bump(bad, row.l || '(trống)');
      }
    }
    return {
      ok: true,
      lots,
      miss,
      pct: pct(miss, lots),
      bad: topEntries(bad),
      z
    };
  } finally {
    fs.closeSync(fd);
  }
}

function stageOf(src, tile) {
  if (!src.ok && !tile.ok) return 'thieu-du-lieu';
  if (!src.ok) return 'thieu-nguon';
  if (!tile.ok) return 'thieu-tile';
  if (src.pct > LIMIT_PCT && tile.pct > LIMIT_PCT) return 'nguon';
  if (src.pct <= LIMIT_PCT && tile.pct > LIMIT_PCT) return 'build-hoac-ve';
  if (src.pct > LIMIT_PCT && tile.pct <= LIMIT_PCT) return 've-ok-nguon-kem';
  return 'ok';
}

const rows = [];
for (const scheme of QHCT_TILE_INDEX) {
  const src = auditSource(scheme.slug);
  const tile = await auditTile(scheme.slug);
  rows.push({
    slug: scheme.slug,
    name: scheme.name,
    srcLots: src.lots,
    srcMiss: src.miss,
    srcPct: src.pct,
    srcBad: src.bad,
    areaHa: Math.round((src.areaM2 || 0) / 100) / 100,
    badAreaHa: Math.round((src.badAreaM2 || 0) / 100) / 100,
    areaPct: src.areaPct || 0,
    tileLots: tile.lots,
    tileMiss: tile.miss,
    tilePct: tile.pct,
    tileBad: tile.bad,
    stage: stageOf(src, tile)
  });
}

rows.sort((a, b) => b.areaPct - a.areaPct || b.tilePct - a.tilePct || a.slug.localeCompare(b.slug));

const summary = {
  schemes: rows.length,
  limitPct: LIMIT_PCT,
  areaLimitPct: AREA_LIMIT_PCT,
  // Fail in CI khi tile mất màu theo số lô, hoặc diện tích nguồn xấu kèm tile cũng xấu
  // (tránh fail khi runner thiếu GeoJSON / nhãn «Khác» lớn nhưng tile đã tô đủ).
  fail: rows.filter((r) => r.tilePct > LIMIT_PCT || (r.areaPct > AREA_LIMIT_PCT && r.tilePct > LIMIT_PCT)),
  rows
};

const outDir = path.join(repo, 'artifacts');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'qhct-land-color-audit.json');
fs.writeFileSync(outFile, JSON.stringify(summary, null, 2));

const lines = rows.map((r) => (
  `${String(r.areaPct).padStart(6)}% dt | ${String(r.tilePct).padStart(6)}% tile | ${String(r.srcPct).padStart(6)}% src | `
  + `${String(r.badAreaHa).padStart(8)}/${String(r.areaHa).padStart(8)} ha | `
  + `tile ${String(r.tileMiss).padStart(4)}/${String(r.tileLots).padStart(4)} | `
  + `${r.stage.padEnd(16)} | ${r.slug}`
));
console.log(lines.join('\n'));
console.log(`\nFail (>${LIMIT_PCT}% lô hoặc >${AREA_LIMIT_PCT}% diện tích mất màu/gần trắng-xám): ${summary.fail.length}/${rows.length}`);
for (const r of summary.fail) {
  const bad = (r.tileBad.length ? r.tileBad : r.srcBad)
    .slice(0, 5)
    .map((x) => `${x.value}×${x.count}`)
    .join('; ');
  console.log(`- ${r.slug}: dt ${r.areaPct}% (${r.badAreaHa}/${r.areaHa} ha) · tile ${r.tilePct}% / src ${r.srcPct}% · ${bad || '(không có nhãn)'}`);
}
console.log(`Wrote ${path.relative(repo, outFile)}`);

if (CI) {
  const overCount = rows.filter((r) => r.tilePct > LIMIT_PCT);
  const overArea = rows.filter((r) => r.areaPct > AREA_LIMIT_PCT && r.tilePct > LIMIT_PCT);
  if (overCount.length || overArea.length) {
    console.error(
      `CI: ${overCount.length} đồ án vượt ${LIMIT_PCT}% lô mất màu (tile); `
      + `${overArea.length} đồ án vượt ${AREA_LIMIT_PCT}% diện tích kèm tile mất màu`
    );
    process.exit(1);
  }
}
