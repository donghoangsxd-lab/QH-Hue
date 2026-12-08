#!/usr/bin/env node
/**
 * Bảng ngập 0,1 m: mỗi cơ sở / lô mẫu → cao độ nền + bit ngập theo bậc mực nước.
 * Cao độ: Terrarium AWS (SRTM) — floodSim hiện dùng FABDEM qua GEE rồi fallback SRTM.
 *
 *   node scripts/precompute/build-flood-table.mjs [--sample] [--max=15] [--step=0.1]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleElevations, DEM_ZOOM, clearElevCache } from './lib/elev-terrarium.mjs';
import { isApproved } from './lib/qcvn-radii.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const FIX = path.join(__dirname, 'fixtures');

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}
const sample = process.argv.includes('--sample');
const STEP = Number(arg('step', '0.1')) || 0.1;
const MAX_M = Number(arg('max', '15')) || 15;

function loadPoints(facPath, lotsPath) {
  const fac = JSON.parse(fs.readFileSync(facPath, 'utf8'));
  const items = (fac.items || fac).filter(it => isApproved(it.status) && Number.isFinite(it.lat) && Number.isFinite(it.lng))
    .map(it => ({ kind: 'facility', id: it.id, name: it.name, type: it.type, lat: it.lat, lng: it.lng }));
  let lots = [];
  if (lotsPath && fs.existsSync(lotsPath)) {
    const raw = JSON.parse(fs.readFileSync(lotsPath, 'utf8'));
    lots = (raw.items || raw).map(it => ({
      kind: 'lot',
      id: it.id,
      name: it.name || it.id,
      lat: it.lat,
      lng: it.lng
    })).filter(it => Number.isFinite(it.lat) && Number.isFinite(it.lng));
  }
  return items.concat(lots);
}

/** Bitset: bậc i (mực = i*STEP) ngập khi elev > 0 && elev < mực. Đóng gói hex theo hàng. */
function floodBits(elev, step, maxM) {
  const bins = Math.round(maxM / step);
  const bytes = new Uint8Array(Math.ceil(bins / 8));
  if (!(elev > 0)) return { elev, flooded: false, bitsHex: Buffer.from(bytes).toString('hex'), firstFloodM: null };
  let first = null;
  for (let i = 0; i < bins; i++) {
    const level = Math.round((i + 1) * step * 10) / 10; // 0.1, 0.2, …
    if (elev < level) {
      bytes[i >> 3] |= (1 << (i & 7));
      if (first == null) first = level;
    }
  }
  return {
    elev,
    flooded: first != null,
    bitsHex: Buffer.from(bytes).toString('hex'),
    firstFloodM: first
  };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const facPath = arg('facilities') || path.join(FIX, 'sample-facilities.json');
  const lotsPath = arg('lots') || path.join(FIX, 'sample-lots.json');
  const points = loadPoints(facPath, lotsPath);
  const t0 = Date.now();

  console.log(`Lấy cao độ Terrarium z${DEM_ZOOM} cho ${points.length} điểm…`);
  const elevs = await sampleElevations(points);
  clearElevCache();

  const rows = points.map((p, i) => {
    const elev = elevs[i];
    const f = floodBits(elev == null ? NaN : elev, STEP, MAX_M);
    return {
      kind: p.kind,
      id: p.id,
      name: p.name,
      type: p.type || null,
      lat: p.lat,
      lng: p.lng,
      elevM: f.elev,
      firstFloodM: f.firstFloodM,
      bitsHex: f.bitsHex
    };
  });

  const payload = {
    v: 1,
    step: STEP,
    maxM: MAX_M,
    dem: {
      source: 'AWS Terrarium SRTM/GMTED',
      zoom: DEM_ZOOM,
      note: 'floodSim.js ưu tiên FABDEM (GEE getDemTile) rồi fallback SRTM AWS. Bước 4 không gọi GEE → lệch vài mét có thể xảy ra so với FABDEM.'
    },
    count: rows.length,
    withElev: rows.filter(r => r.elevM != null).length,
    builtAt: new Date().toISOString(),
    rows
  };

  const base = sample ? 'flood-table-sample' : 'flood-table';
  const outPath = path.join(OUT, `${base}.json`);
  fs.writeFileSync(outPath, JSON.stringify(payload));
  const report = {
    ms: Date.now() - t0,
    points: rows.length,
    withElev: payload.withElev,
    step: STEP,
    maxM: MAX_M,
    bytes: fs.statSync(outPath).size,
    path: outPath,
    sampleElev: rows.slice(0, 3).map(r => ({ id: r.id, elevM: r.elevM, firstFloodM: r.firstFloodM }))
  };
  fs.writeFileSync(path.join(OUT, `${base}.report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
