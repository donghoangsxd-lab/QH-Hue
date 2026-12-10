#!/usr/bin/env node
/**
 * Kiểm tra lọc lô pending < 10 m² / không diện tích; và (nếu có PMTiles)
 * không còn lô pending dưới ngưỡng trong đầu ra.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  filterPendingSlivers,
  isPendingLand,
  parcelAreaM2,
  PENDING_SLIVER_MIN_M2
} from './lib/pending-sliver-filter.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function square(lng, lat, m) {
  const dLng = m / 111320;
  const dLat = m / 110540;
  return {
    type: 'Polygon',
    coordinates: [[
      [lng, lat],
      [lng + dLng, lat],
      [lng + dLng, lat + dLat],
      [lng, lat + dLat],
      [lng, lat]
    ]]
  };
}

const mapped = {
  id: 'M1',
  layer: 'Đất ở',
  name: 'O-1',
  area: 5,
  geometry: square(107.58, 16.46, 2)
};
const pendingTiny = {
  id: 'P1',
  layer: 'Chưa xác định',
  name: '',
  area: 4,
  geometry: square(107.58, 16.46, 2)
};
const pendingOk = {
  id: 'P2',
  layer: 'Chưa xác định',
  name: '',
  area: 25,
  geometry: square(107.58, 16.46, 5)
};
const pendingNoArea = {
  id: 'P3',
  layer: 'Chưa xác định',
  name: '',
  area: 0,
  geometry: null
};
const datKhacTiny = {
  id: 'K1',
  layer: 'Đất khác',
  name: '',
  area: 3,
  geometry: square(107.58, 16.46, 1)
};

assert.equal(isPendingLand('Chưa xác định', ''), true);
assert.equal(isPendingLand('Đất ở', 'O-1'), false);
assert.equal(isPendingLand('Đất khác', ''), false);
assert.ok(parcelAreaM2(pendingOk) >= 10);
assert.ok(parcelAreaM2(pendingTiny) < PENDING_SLIVER_MIN_M2);
assert.equal(parcelAreaM2(pendingNoArea), 0);

const { parcels, stats } = filterPendingSlivers([
  mapped, pendingTiny, pendingOk, pendingNoArea, datKhacTiny
]);
assert.equal(stats.droppedNoArea, 1);
assert.equal(stats.droppedLtMin, 1);
assert.equal(stats.dropped, 2);
assert.equal(stats.keptPending, 1);
assert.equal(parcels.length, 3);
assert.ok(parcels.some((p) => p.id === 'M1'), 'giữ lô đã có loại đất dù nhỏ');
assert.ok(parcels.some((p) => p.id === 'K1'), 'giữ Đất khác nguồn thật dù nhỏ');
assert.ok(parcels.some((p) => p.id === 'P2'));
assert.ok(!parcels.some((p) => p.id === 'P1'));
assert.ok(!parcels.some((p) => p.id === 'P3'));

const src = fs.readFileSync(path.join(root, 'scripts/build-qhpk-pmtiles.mjs'), 'utf8');
assert.match(src, /filterPendingSlivers/, 'build PMTiles phải gọi lọc pending sliver');

const tileDirs = [
  path.join(root, 'public/data/qhc10-tiles'),
  path.join(root, 'public/data/qhpk-pilot'),
  path.join(root, 'public/data/qhct-tiles')
];
const skipTiles = process.env.PENDING_SLIVER_SKIP_TILES === '1';
const hasTiles = !skipTiles && tileDirs.some((d) => fs.existsSync(d)
  && fs.readdirSync(d).some((n) => n.endsWith('.pmtiles')));

if (hasTiles) {
  const { readPmtilesAttrs } = await import('./maplibre-data/lib/read-pmtiles.mjs');
  let scanned = 0;
  let pendingLt = 0;
  for (const dir of tileDirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.pmtiles'))) {
      const file = path.join(dir, name);
      const dec = await readPmtilesAttrs(file, { layerName: 'lots', withGeometry: true });
      const parcelsTile = (dec.features || []).map((row) => ({
        id: row.rawId,
        layer: row.layer || '',
        name: row.name || '',
        geometry: row.geometry
      }));
      const hit = filterPendingSlivers(parcelsTile);
      scanned += hit.stats.total;
      pendingLt += hit.stats.dropped;
    }
  }
  assert.equal(
    pendingLt,
    0,
    `Còn ${pendingLt} lô pending không diện tích hoặc < ${PENDING_SLIVER_MIN_M2} m² trong PMTiles (đã quét ${scanned} lô)`
  );
  console.log(JSON.stringify({ ok: true, scannedLots: scanned, pendingSliversLeft: pendingLt }));
} else {
  console.log(JSON.stringify({ ok: true, skippedTiles: true }));
}
