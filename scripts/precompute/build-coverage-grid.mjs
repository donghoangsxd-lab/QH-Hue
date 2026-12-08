#!/usr/bin/env node
/**
 * Lưới độ phủ vuông thay heatmap vòng tròn GEE.
 *   node scripts/precompute/build-coverage-grid.mjs [--sample] [--cell=200]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { radiusForItem, wardProfile } from './lib/qcvn-radii.mjs';
import { loadFacilitiesFromFile, fetchFacilitiesFromGcs } from './lib/facilities.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const FIX = path.join(__dirname, 'fixtures');
const CACHE = path.join(__dirname, 'cache');

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}
const sample = process.argv.includes('--sample');
const cellM = Number(arg('cell', '200')) || 200;

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const facPath = arg('facilities');
  const facilities = facPath
    ? loadFacilitiesFromFile(facPath)
    : sample
      ? loadFacilitiesFromFile(path.join(FIX, 'sample-facilities.json'))
      : await fetchFacilitiesFromGcs(path.join(CACHE, 'infrastructure_hue.json'));
  const t0 = Date.now();

  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  const pts = facilities.map(it => {
    const r = radiusForItem(it, wardProfile(it.ward));
    minLat = Math.min(minLat, it.lat); maxLat = Math.max(maxLat, it.lat);
    minLng = Math.min(minLng, it.lng); maxLng = Math.max(maxLng, it.lng);
    return { ...it, radiusM: r };
  }).filter(p => p.radiusM > 0);

  if (!pts.length) {
    console.error('Không có điểm có bán kính > 0');
    process.exit(1);
  }

  const maxR = Math.max(...pts.map(p => p.radiusM));
  const dLat = (maxR + cellM) / 111320;
  const midLat = (minLat + maxLat) / 2;
  const dLng = (maxR + cellM) / (111320 * Math.cos(midLat * Math.PI / 180));
  minLat -= dLat; maxLat += dLat; minLng -= dLng; maxLng += dLng;

  const cellLat = cellM / 111320;
  const cellLng = cellM / (111320 * Math.cos(midLat * Math.PI / 180));
  const cols = Math.ceil((maxLng - minLng) / cellLng);
  const rows = Math.ceil((maxLat - minLat) / cellLat);
  const codes = [...new Set(pts.map(p => p.type || '?'))];
  const codeIndex = Object.fromEntries(codes.map((c, i) => [c, i]));
  const covered = new Uint8Array(rows * cols * codes.length);
  const kLat = 111320;
  const kLng = 111320 * Math.cos(midLat * Math.PI / 180);

  for (const p of pts) {
    const ci = codeIndex[p.type || '?'];
    const r2 = p.radiusM * p.radiusM;
    const c0 = Math.floor((p.lng - minLng) / cellLng);
    const r0 = Math.floor((p.lat - minLat) / cellLat);
    const rc = Math.ceil(p.radiusM / cellM) + 1;
    for (let dr = -rc; dr <= rc; dr++) {
      for (let dc = -rc; dc <= rc; dc++) {
        const rr = r0 + dr, cc = c0 + dc;
        if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
        const lat = minLat + (rr + 0.5) * cellLat;
        const lng = minLng + (cc + 0.5) * cellLng;
        const dy = (lat - p.lat) * kLat;
        const dx = (lng - p.lng) * kLng;
        if (dx * dx + dy * dy <= r2) covered[(rr * cols + cc) * codes.length + ci] = 1;
      }
    }
  }

  const cells = [];
  for (let i = 0; i < rows * cols; i++) {
    const types = [];
    for (let c = 0; c < codes.length; c++) {
      if (covered[i * codes.length + c]) types.push(codes[c]);
    }
    if (!types.length) continue;
    const row = Math.floor(i / cols), col = i % cols;
    cells.push({
      i, row, col,
      lat: Math.round((minLat + (row + 0.5) * cellLat) * 1e5) / 1e5,
      lng: Math.round((minLng + (col + 0.5) * cellLng) * 1e5) / 1e5,
      types
    });
  }

  const byType = {};
  for (const c of codes) byType[c] = cells.filter(x => x.types.includes(c)).length;

  const payload = {
    v: 1,
    kind: 'square',
    cellM,
    bbox: { minLat, maxLat, minLng, maxLng },
    rows,
    cols,
    codes,
    coveredCells: cells.length,
    byType,
    note: 'Lưới vuông thay heatmap vòng tròn GEE. Phủ chim bay theo QCVN; vùng mạng xem service-areas (buffer cạnh).',
    cells,
    builtAt: new Date().toISOString()
  };

  const base = sample ? 'coverage-grid-sample' : 'coverage-grid';
  const outPath = path.join(OUT, `${base}.json`);
  fs.writeFileSync(outPath, JSON.stringify(payload));
  const report = {
    ms: Date.now() - t0,
    cellM,
    rows,
    cols,
    coveredCells: cells.length,
    bytes: fs.statSync(outPath).size,
    MB: +(fs.statSync(outPath).size / 1e6).toFixed(2),
    byType,
    path: outPath
  };
  fs.writeFileSync(path.join(OUT, `${base}.report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
