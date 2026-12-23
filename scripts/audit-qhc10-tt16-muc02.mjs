#!/usr/bin/env node
/**
 * Kiểm kê đồ án QHC 1/10.000: tỷ lệ loai_dat Mục 02 (C-*) sau resolveLoaiDat(cap=qhc).
 * Fail nếu còn mã Mục 04 trên bất kỳ đồ án nào (kể cả đồ án mới thêm vào index).
 *
 *   node scripts/audit-qhc10-tt16-muc02.mjs
 *   node scripts/audit-qhc10-tt16-muc02.mjs --pmtiles=artifacts/maplibre-merged-out/qhc_10000.<hash>.pmtiles
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPmtilesAttrs } from './maplibre-data/lib/read-pmtiles.mjs';
import { readMergedLotFeatures } from './lib/read-merged-lots.mjs';
import { resolveLoaiDat } from './maplibre-data/lib/loai-dat.mjs';
import {
  QHC_FORBIDDEN_MUC04,
  QHC_LEGEND_KEYS,
  TT16_STYLES,
  isQhc10000Cap
} from '../public/js/tt16Symbols.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TILE_DIR = path.join(ROOT, 'public', 'data', 'qhc10-tiles');

function parseArgs(argv) {
  const a = { pmtiles: null, json: false };
  for (const t of argv) {
    if (t.startsWith('--pmtiles=')) a.pmtiles = t.slice(10);
    else if (t === '--json') a.json = true;
  }
  return a;
}

function hasPattern(code) {
  return Boolean(TT16_STYLES[code]?.pattern) || code === 'BBC';
}

function isValidQhcCode(code) {
  if (!code) return false;
  if (code.startsWith('C-') && TT16_STYLES[code]) return true;
  if (code === 'BBC' || code === 'SX-VL' || code === 'NTR') return true;
  return false;
}

async function auditSchemeFromTiles(slug, file) {
  const decoded = await readPmtilesAttrs(file, { layerName: 'lots' });
  return summarize(slug, decoded.features.map((row) => ({
    layer: row.layer,
    name: row.name,
    loaiDatRaw: row.layer
  })));
}

function summarize(slug, rows) {
  const codes = new Map();
  let n = 0;
  let valid = 0;
  let muc04 = 0;
  let unknown = 0;
  let withPat = 0;
  for (const row of rows) {
    n += 1;
    const loai = resolveLoaiDat({
      layer: row.layer || row.layer_goc || '',
      name: row.name || row.ten_lo || '',
      ma: row.loai_dat || row.loaiDatRaw || '',
      loaiDat: row.loai_dat || row.loaiDatRaw || '',
      cap: 'qhc'
    });
    const code = loai.code;
    codes.set(code, (codes.get(code) || 0) + 1);
    if (QHC_FORBIDDEN_MUC04.has(code)) muc04 += 1;
    else if (isValidQhcCode(code)) {
      valid += 1;
      if (hasPattern(code)) withPat += 1;
    } else unknown += 1;
  }
  const top = [...codes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  return {
    slug,
    n,
    valid,
    muc04,
    unknown,
    withPat,
    pctValid: n ? Math.round((1000 * valid) / n) / 10 : 0,
    pctPat: n ? Math.round((1000 * withPat) / n) / 10 : 0,
    top
  };
}

async function auditMerged(file) {
  const pack = await readMergedLotFeatures(file, { layerName: 'lots' });
  const bySlug = new Map();
  for (const f of pack.features) {
    const p = f.properties || {};
    const slug = String(p.ma_do_an || '?');
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push({
      layer: p.layer_goc || '',
      name: p.ten_lo || '',
      loai_dat: p.loai_dat || ''
    });
  }
  const rows = [];
  for (const [slug, list] of bySlug) {
    if (!isQhc10000Cap(slug) && slug !== '?') continue;
    let n = 0;
    let valid = 0;
    let muc04 = 0;
    let unknown = 0;
    let withPat = 0;
    const codes = new Map();
    for (const row of list) {
      n += 1;
      const baked = String(row.loai_dat || '');
      let code = baked;
      if (QHC_FORBIDDEN_MUC04.has(baked) || !isValidQhcCode(baked)) {
        const loai = resolveLoaiDat({
          layer: row.layer,
          name: row.name,
          ma: baked,
          loaiDat: baked,
          cap: 'qhc'
        });
        code = loai.code;
      }
      codes.set(code, (codes.get(code) || 0) + 1);
      if (QHC_FORBIDDEN_MUC04.has(code) || QHC_FORBIDDEN_MUC04.has(baked)) muc04 += 1;
      else if (isValidQhcCode(code)) {
        valid += 1;
        if (hasPattern(code)) withPat += 1;
      } else unknown += 1;
    }
    rows.push({
      slug,
      n,
      valid,
      muc04,
      unknown,
      withPat,
      pctValid: n ? Math.round((1000 * valid) / n) / 10 : 0,
      pctPat: n ? Math.round((1000 * withPat) / n) / 10 : 0,
      top: [...codes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
    });
  }
  return rows.sort((a, b) => a.slug.localeCompare(b.slug));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let rows;
  if (args.pmtiles) {
    const file = path.resolve(args.pmtiles);
    if (!fs.existsSync(file)) throw new Error(`Không thấy ${file}`);
    rows = await auditMerged(file);
  } else {
    const files = fs.readdirSync(TILE_DIR).filter((f) => f.endsWith('.pmtiles')).sort();
    if (files.length < 19) {
      console.error(`Chỉ thấy ${files.length} PMTiles trong qhc10-tiles (cần ≥19)`);
    }
    rows = [];
    for (const f of files) {
      const slug = f.replace(/\.pmtiles$/i, '');
      rows.push(await auditSchemeFromTiles(slug, path.join(TILE_DIR, f)));
    }
  }

  const leak = rows.filter((r) => r.muc04 > 0);
  const report = {
    generatedAt: new Date().toISOString(),
    schemes: rows.length,
    legendKeys: QHC_LEGEND_KEYS.length,
    rows,
    leakSchemes: leak.map((r) => r.slug),
    ok: leak.length === 0
  };

  if (args.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    console.log('slug\tn\tpctValid(C-*)\tpctPat\tmuc04\tunknown\ttop');
    for (const r of rows) {
      const top = r.top.map(([k, v]) => `${k}:${v}`).join(', ');
      console.log(`${r.slug}\t${r.n}\t${r.pctValid}%\t${r.pctPat}%\t${r.muc04}\t${r.unknown}\t${top}`);
    }
    console.log(leak.length ? `FAIL: ${leak.length} đồ án còn mã Mục 04` : `OK: ${rows.length} đồ án — 0 mã Mục 04`);
  }

  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
