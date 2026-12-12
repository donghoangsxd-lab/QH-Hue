#!/usr/bin/env node
/**
 * Quét tên lô thật từ PMTiles gộp (đọc-only Worker /gcs/maplibre).
 * node scripts/audit-lot-names-pmtiles.mjs [--write-report]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PMTiles } from 'pmtiles';
import {
  lotSymbol,
  lotEyebrowLabel,
  lotBannerLandUse,
  landUseWithSymbol
} from '../public/js/lotPopup.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(root, 'package.json'));
const { VectorTile } = require('@mapbox/vector-tile');
const Pbf = require('pbf').default || require('pbf');

const { QHPK_TILE_INDEX } = await import('../public/js/qhpkTileIndex.js');
const { QHCT_TILE_INDEX } = await import('../public/js/qhctTileIndex.js');
const { QHC_TILE_INDEX } = await import('../public/js/qhcTileIndex.js');

const GCS_BASE = 'https://qh-hue.donghoangsxd.workers.dev/gcs/';
const WRITE_REPORT = process.argv.includes('--write-report');
const OUT_DIR = path.join(root, 'docs/screenshots/lot-name-audit');
const OUT_JSON = path.join(OUT_DIR, 'audit-pmtiles.json');

const MERGED = {
  qhpk_2000: 'maplibre/qhpk_2000.988651d23494.pmtiles',
  qhct_500: 'maplibre/qhct_500.7aa5fc4935c6.pmtiles',
  qhc_10000: 'maplibre/qhc_10000.894f684c2302.pmtiles'
};
const ZOOMS = [14, 15];
const PARALLEL = 4;

const LOT_CODE_TAIL_OLD = /(?:^|[\s_])([A-Za-z]{1,8}(?:\.\d+|\.[A-Za-z]-\d+|-\d+|\d[\w.-]*))$/;

function lotSymbolBefore(name) {
  const t = String(name || '').replace(/\s+–\s+[^–]*#\d+$/, '').trim();
  const m = t.match(LOT_CODE_TAIL_OLD);
  return m ? m[1] : '';
}

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

function tilesForBbox([w, s, e, n], z) {
  const x0 = lon2x(w, z);
  const x1 = lon2x(e, z);
  const y0 = lat2y(n, z);
  const y1 = lat2y(s, z);
  const out = [];
  for (let x = x0; x <= x1; x += 1) {
    for (let y = y0; y <= y1; y += 1) out.push({ z, x, y });
  }
  return out;
}

function expectsAudit(name) {
  return /#\d+\s*$/.test(String(name || '').trim());
}

function symbolPolluted(symbol) {
  const c = String(symbol || '').trim();
  if (!c) return false;
  if (c.length > 28) return true;
  if (/đất\s/i.test(c)) return true;
  if (/[–—]/.test(c)) return true;
  if (/#\d+/.test(c)) return true;
  if (/\bQHPK\b|\bQHCT\b/i.test(c)) return true;
  return false;
}

function functionPolluted(text) {
  const s = String(text || '');
  if (s.includes(' – ')) return true;
  if (/#\d+/.test(s)) return true;
  if (/\bQHPK\b|\bQHCT\s*\(1\//i.test(s)) return true;
  return false;
}

function analyze(name, layer, mode) {
  const model = { name, layer, lotCode: name };
  const type = lotBannerLandUse(model);
  let symbol;
  let code;
  if (mode === 'before') {
    symbol = lotSymbolBefore(name);
    code = symbol || name;
  } else {
    symbol = lotSymbol(name, name);
    code = symbol || '';
  }
  const chucNang = landUseWithSymbol(type, code);
  const eyebrow = lotEyebrowLabel(code, 'QHPK');
  if (!expectsAudit(name)) return { bad: [], symbol, chucNang, eyebrow };

  const bad = [];
  if (symbolPolluted(code)) bad.push('title');
  else if (!symbol && functionPolluted(chucNang)) bad.push('title');
  if (functionPolluted(chucNang)) bad.push('chucNang');
  if (functionPolluted(type)) bad.push('banner');
  return { bad, symbol, chucNang, eyebrow };
}

const SCHEMES = [
  ...QHPK_TILE_INDEX.map((r) => ({ ...r, layerKey: 'qhpk_2000' })),
  ...QHCT_TILE_INDEX.map((r) => ({ ...r, layerKey: 'qhct_500' })),
  ...QHC_TILE_INDEX.map((r) => ({ ...r, layerKey: 'qhc_10000' }))
];
const slugSet = new Set(SCHEMES.map((s) => s.slug));

const tilesByLayer = new Map(Object.keys(MERGED).map((k) => [k, new Set()]));
for (const sch of SCHEMES) {
  for (const z of ZOOMS) {
    for (const t of tilesForBbox(sch.bbox, z)) {
      tilesByLayer.get(sch.layerKey).add(`${t.z}/${t.x}/${t.y}`);
    }
  }
}

const archives = new Map();
const getArchive = (lk) => {
  if (!archives.has(lk)) archives.set(lk, new PMTiles(`${GCS_BASE}${MERGED[lk]}`));
  return archives.get(lk);
};

const lotsByLayerSlug = new Map(Object.keys(MERGED).map((k) => [k, new Map()]));

async function mapPool(items, limit, fn) {
  let idx = 0;
  const run = async () => {
    while (idx < items.length) {
      const i = idx++;
      await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: limit }, run));
}

function parseTile(data) {
  const vt = new VectorTile(new Pbf(new Uint8Array(data)));
  const layer = vt.layers.lots || vt.layers[Object.keys(vt.layers)[0]];
  if (!layer) return [];
  const rows = [];
  for (let i = 0; i < layer.length; i += 1) {
    const p = { ...layer.feature(i).properties };
    const slug = String(p.ma_do_an || p.s || '').trim();
    const n = String(p.n || p.ten_lo || p.ky_hieu || '').trim();
    const l = String(p.l || p.loai_dat || p.layer_goc || '').trim();
    if (slug && n) rows.push({ slug, n, l });
  }
  return rows;
}

for (const lk of Object.keys(MERGED)) {
  const keys = [...tilesByLayer.get(lk)];
  console.log(`[scan] ${lk}: ${keys.length} tile`);
  await mapPool(keys, PARALLEL, async (key) => {
    const [z, x, y] = key.split('/').map(Number);
    const t = await getArchive(lk).getZxy(z, x, y).catch(() => null);
    if (!t?.data) return;
    for (const row of parseTile(t.data)) {
      if (!slugSet.has(row.slug)) continue;
      const bucket = lotsByLayerSlug.get(lk);
      let ent = bucket.get(row.slug);
      if (!ent) {
        ent = { names: new Set(), layer: row.l };
        bucket.set(row.slug, ent);
      }
      ent.names.add(row.n);
      if (row.l && !ent.layer) ent.layer = row.l;
    }
  });
}

const perScheme = [];
let uniqueNameRows = 0;
let lotsBadBefore = 0;
let lotsBadAfter = 0;

for (const sch of SCHEMES) {
  const ent = lotsByLayerSlug.get(sch.layerKey)?.get(sch.slug);
  const names = ent ? [...ent.names].sort((a, b) => a.localeCompare(b, 'vi')) : [];
  const layer = ent?.layer || '';
  uniqueNameRows += names.length;

  const examplesBefore = [];
  const examplesAfter = [];
  let badB = 0;
  let badA = 0;

  for (const n of names) {
    const b = analyze(n, layer, 'before');
    const a = analyze(n, layer, 'after');
    if (b.bad.length) {
      badB += 1;
      if (examplesBefore.length < 2) examplesBefore.push({ name: n, issues: b.bad, eyebrow: b.eyebrow, chucNang: b.chucNang });
    }
    if (a.bad.length) {
      badA += 1;
      if (examplesAfter.length < 2) examplesAfter.push({ name: n, issues: a.bad, eyebrow: a.eyebrow, chucNang: a.chucNang });
    }
  }
  lotsBadBefore += badB;
  lotsBadAfter += badA;
  perScheme.push({
    slug: sch.slug,
    name: sch.name,
    layerKey: sch.layerKey,
    uniqueNames: names.length,
    lotsBadBefore: badB,
    lotsBadAfter: badA,
    examplesBefore,
    examplesAfter
  });
}

const summary = {
  generatedAt: new Date().toISOString(),
  gcsBase: GCS_BASE,
  zooms: ZOOMS,
  schemes: SCHEMES.length,
  uniqueNameRows,
  lotsBadBefore,
  lotsBadAfter,
  perScheme
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_JSON, `${JSON.stringify(summary, null, 2)}\n`);

if (WRITE_REPORT) {
  await import('./audit-lot-names-write-report.mjs');
}

console.log('audit-lot-names-pmtiles:', {
  uniqueNameRows,
  lotsBadBefore,
  lotsBadAfter,
  json: OUT_JSON
});

if (lotsBadAfter > 0) process.exit(1);