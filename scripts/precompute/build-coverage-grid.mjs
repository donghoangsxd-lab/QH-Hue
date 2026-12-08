#!/usr/bin/env node
/**
 * Lưới độ phủ vuông thay heatmap vòng tròn GEE runtime.
 * Ô có ≥1 cơ sở TRUE trong bán kính QCVN (đường chim bay trên lưới; mạng = service-areas).
 *
 *   node scripts/precompute/build-coverage-grid.mjs [--sample] [--cell=200]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { radiusForItem, isApproved, wardProfile } from './lib/qcvn-radii.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const FIX = path.join(__dirname, 'fixtures');

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}
const sample = process.argv.includes('--sample');
const cellM = Number(arg('cell', '200')) || 200;

function loadFacilities(p) {
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  const list = raw.items || raw;
  return list.filter(it => isApproved(it.status) && Number.isFinite(it.lat) && Number.isFinite(it.lng));
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const facPath = arg('facilities') || path.join(FIX, 'sample-facilities.json');
  const facilities = loadFacilities(facPath);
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

  // Pad theo bán kính max
  const maxR = Math.max(...pts.map(p => p.radiusM));
  const dLat = (maxR + cellM) / 111320;
  const midLat = (minLat + maxLat) / 2;
  const dLng = (maxR + cellM) / (111320 * Math.cos(midLat * Math.PI / 180));
  minLat -= dLat; maxLat += dLat; minLng -= dLng; maxLng += dLng;

  const cellLat = cellM / 111320;
  const cellLng = cellM / (111320 * Math.cos(midLat * Math.PI / 180));
  const cols = Math.ceil((maxLng - minLng) / cellLng);
  const rows = Math.ceil((maxLat - minLat) / cellLat);

  // covered[row*cols+col] = bitmask loại (tối đa 16 mã → dùng object theo code)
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

  // Nén: danh sách ô có phủ (i, mask bitfield nếu ≤32 loại)
  const cells = [];
  for (let i = 0; i < rows * cols; i++) {
    let any = 0;
    const types = [];
    for (let c = 0; c < codes.length; c++) {
      if (covered[i * codes.length + c]) { any = 1; types.push(codes[c]); }
    }
    if (any) {
      const row = Math.floor(i / cols), col = i % cols;
      cells.push({
        i,
        row,
        col,
        lat: Math.round((minLat + (row + 0.5) * cellLat) * 1e5) / 1e5,
        lng: Math.round((minLng + (col + 0.5) * cellLng) * 1e5) / 1e5,
        types
      });
    }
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
    note: 'Lưới vuông thay heatmap vòng tròn GEE. Phủ theo bán kính QCVN đường chim bay; vùng mạng xem service-areas. H3 có thể thêm sau nếu owner duyệt dependency.',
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
    byType,
    path: outPath
  };
  fs.writeFileSync(path.join(OUT, `${base}.report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
