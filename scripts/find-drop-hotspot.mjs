#!/usr/bin/env node
/**
 * Tìm bbox tập trung lô pending vụn bị drop trên lớp gộp (hoặc PMTiles cache).
 * Xuất JSON: cell z17/z18 densest + bounds + gợi ý zoom.
 *
 *   node scripts/find-drop-hotspot.mjs --file=.cache/maplibre-merged/qhc_10000.HASH.pmtiles
 *   node scripts/find-drop-hotspot.mjs --file=... --out=artifacts/drop-hotspot.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { readMergedLotFeatures } from './lib/read-merged-lots.mjs';
import { filterPendingSlivers, isPendingLand, parcelAreaM2 } from './lib/pending-sliver-filter.mjs';

const require = createRequire(import.meta.url);
const turf = require('@turf/turf');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function argVal(name, fallback = null) {
  const hit = process.argv.find((a) => a.startsWith(`${name}=`));
  return hit ? hit.slice(name.length + 1) : fallback;
}

function centroidOf(geom) {
  try {
    const c = turf.centroid({ type: 'Feature', properties: {}, geometry: geom });
    return c.geometry.coordinates;
  } catch {
    return null;
  }
}

function cellKey(lng, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return `${z}/${x}/${y}`;
}

function cellBounds(z, x, y) {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const nlat = (y) => {
    const t = Math.PI - (2 * Math.PI * y) / n;
    return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(t) - Math.exp(-t)));
  };
  return [west, nlat(y + 1), east, nlat(y)];
}

async function main() {
  const file = path.resolve(ROOT, argVal('--file', ''));
  if (!file || !fs.existsSync(file)) {
    console.error('Cần --file=path/to/merged.pmtiles');
    process.exit(1);
  }
  const outPath = path.resolve(ROOT, argVal('--out', 'artifacts/drop-hotspot.json'));
  const pack = await readMergedLotFeatures(file);
  const parcels = pack.features.map((f) => {
    const p = f.properties || {};
    return {
      id: p.id || '',
      layer: p.layer_goc || p.loai_dat || '',
      name: p.ten_lo || '',
      area: p.dien_tich_m2,
      dien_tich_m2: p.dien_tich_m2,
      loai_dat_known: p.loai_dat_known,
      geometry: f.geometry,
      ma_do_an: p.ma_do_an || '',
      _src: f
    };
  });

  const dropped = [];
  let mappedDropped = 0;
  for (const p of parcels) {
    const known = p.loai_dat_known === true || p.loai_dat_known === 1
      || p.loai_dat_known === '1' || p.loai_dat_known === 'true';
    if (known || !isPendingLand(p.layer, p.name)) continue;
    const a = parcelAreaM2(p);
    if (!(a > 0) || a < 10) {
      if (!isPendingLand(p.layer, p.name) || known) mappedDropped += 1;
      dropped.push(p);
    }
  }

  // Xác minh: filterPendingSlivers không bỏ mapped
  const { stats } = filterPendingSlivers(parcels);
  const cells17 = new Map();
  const cells18 = new Map();
  for (const p of dropped) {
    if (!p.geometry) continue;
    const c = centroidOf(p.geometry);
    if (!c) continue;
    const [lng, lat] = c;
    const k17 = cellKey(lng, lat, 17);
    const k18 = cellKey(lng, lat, 18);
    if (!cells17.has(k17)) cells17.set(k17, { key: k17, n: 0, lngs: [], lats: [], schemes: new Set() });
    if (!cells18.has(k18)) cells18.set(k18, { key: k18, n: 0, lngs: [], lats: [], schemes: new Set() });
    const a = cells17.get(k17);
    const b = cells18.get(k18);
    a.n += 1; a.lngs.push(lng); a.lats.push(lat); if (p.ma_do_an) a.schemes.add(p.ma_do_an);
    b.n += 1; b.lngs.push(lng); b.lats.push(lat); if (p.ma_do_an) b.schemes.add(p.ma_do_an);
  }

  const rank = (m) => [...m.values()].sort((a, b) => b.n - a.n);
  const top17 = rank(cells17).slice(0, 8).map((c) => {
    const [z, x, y] = c.key.split('/').map(Number);
    const bounds = cellBounds(z, x, y);
    return {
      key: c.key,
      n: c.n,
      bounds,
      center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
      schemes: [...c.schemes].slice(0, 6)
    };
  });
  const top18 = rank(cells18).slice(0, 8).map((c) => {
    const [z, x, y] = c.key.split('/').map(Number);
    const bounds = cellBounds(z, x, y);
    return {
      key: c.key,
      n: c.n,
      bounds,
      center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2],
      schemes: [...c.schemes].slice(0, 6)
    };
  });

  const best = top18[0] || top17[0] || null;
  // Pad bbox ~1.5 cells for shot framing
  let shotBounds = null;
  if (best) {
    const [w, s, e, n] = best.bounds;
    const dx = (e - w) * 0.75;
    const dy = (n - s) * 0.75;
    shotBounds = [w - dx, s - dy, e + dx, n + dy];
  }

  const report = {
    file,
    unique: pack.unique,
    dropped: dropped.length,
    filterStats: stats,
    mappedDroppedBug: mappedDropped,
    top17,
    top18,
    shot: best ? {
      zoom: 17.5,
      bounds: shotBounds,
      center: best.center,
      cell: best.key,
      n: best.n,
      schemes: best.schemes
    } : null
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    ok: true,
    out: outPath,
    dropped: dropped.length,
    filterDropped: stats.dropped,
    mappedOrOther: stats.mappedOrOther,
    mappedDroppedBug: mappedDropped,
    shot: report.shot
  }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
