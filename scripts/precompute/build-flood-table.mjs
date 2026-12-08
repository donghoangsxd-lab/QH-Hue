#!/usr/bin/env node
/**
 * Bảng ngập 0,1 m — cao độ FABDEM GeoTIFF GCS (không Terrarium/SRTM).
 *   node scripts/precompute/build-flood-table.mjs [--sample] [--max=15] [--step=0.1]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sampleFabdemElevations } from './lib/elev-fabdem.mjs';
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
const STEP = Number(arg('step', '0.1')) || 0.1;
const MAX_M = Number(arg('max', '15')) || 15;

function floodBits(elev, step, maxM) {
  const bins = Math.round(maxM / step);
  const bytes = new Uint8Array(Math.ceil(bins / 8));
  if (!(elev > 0)) {
    return { elev, flooded: false, bitsHex: Buffer.from(bytes).toString('hex'), firstFloodM: null };
  }
  let first = null;
  for (let i = 0; i < bins; i++) {
    const level = Math.round((i + 1) * step * 10) / 10;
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
  const t0 = Date.now();

  let points;
  if (sample) {
    const fac = loadFacilitiesFromFile(path.join(FIX, 'sample-facilities.json'));
    const lots = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-lots.json'), 'utf8')).items || [];
    points = fac.map(p => ({ kind: 'facility', ...p }))
      .concat(lots.map(p => ({ kind: 'lot', id: p.id, name: p.name, lat: p.lat, lng: p.lng })));
  } else {
    const fac = await fetchFacilitiesFromGcs(path.join(CACHE, 'infrastructure_hue.json'));
    points = fac.map(p => ({ kind: 'facility', ...p }));
    const lotsPath = arg('lots');
    if (lotsPath && fs.existsSync(lotsPath)) {
      const lots = JSON.parse(fs.readFileSync(lotsPath, 'utf8'));
      const list = lots.items || lots.features?.map(f => ({
        id: f.properties?.id,
        name: f.properties?.name,
        lat: f.geometry?.coordinates?.[1],
        lng: f.geometry?.coordinates?.[0]
      })) || [];
      points = points.concat(list.filter(p => Number.isFinite(p.lat)).map(p => ({ kind: 'lot', ...p })));
    }
  }

  console.log(`FABDEM sample ${points.length} điểm…`);
  const { elevs, meta } = await sampleFabdemElevations(points);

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
      ...meta,
      note: 'FABDEM GeoTIFF GCS — khớp nguồn production floodSim (không Terrarium/SRTM).'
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
    MB: +(fs.statSync(outPath).size / 1e6).toFixed(2),
    demBytes: meta.bytes,
    path: outPath,
    sampleElev: rows.filter(r => r.elevM != null).slice(0, 3).map(r => ({
      id: r.id, elevM: r.elevM, firstFloodM: r.firstFloodM
    }))
  };
  fs.writeFileSync(path.join(OUT, `${base}.report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
