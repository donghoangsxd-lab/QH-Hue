#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const out = path.resolve('docs/screenshots/sat-cloud/tile-samples');
await mkdir(out, { recursive: true });

function lngLatToTile(lng, lat, z) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  return { x, y };
}

const samples = [];
for (const z of [10, 11, 12, 13]) {
  const { x, y } = lngLatToTile(107.364, 16.582, z);
  for (const [label, q] of [['nohl', ''], ['hlvi', '&hl=vi']]) {
    const url = `https://mt1.google.com/vt/lyrs=s${q}&x=${x}&y=${y}&z=${z}`;
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const b = Buffer.from(await r.arrayBuffer());
    const file = path.join(out, `phongdien-z${z}-${x}-${y}-${label}.jpg`);
    await writeFile(file, b);
    samples.push({ z, x, y, label, bytes: b.length, status: r.status, url });
  }
}
console.log(JSON.stringify(samples, null, 2));
await writeFile(path.join(out, 'index.json'), JSON.stringify(samples, null, 2));
