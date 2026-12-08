#!/usr/bin/env node
/**
 * Tải mạng đường Huế từ GCS roads/v2 (công khai, chỉ GET) — không Overpass.
 *   index.json + net_<ward>_<part>.json + custom.json → cache/roads-v2/
 *
 *   node scripts/precompute/fetch-roads-v2.mjs [--force]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(__dirname, 'cache', 'roads-v2');
const BASE = 'https://storage.googleapis.com/hue-infra-data-us/roads/v2/';

function slug(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

async function getJson(name) {
  const url = `${BASE}${name}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name} HTTP ${res.status}`);
  return res.json();
}

async function downloadTo(name, dest) {
  const url = `${BASE}${name}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name} HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  return buf.length;
}

async function main() {
  const force = process.argv.includes('--force');
  fs.mkdirSync(CACHE, { recursive: true });
  const indexPath = path.join(CACHE, 'index.json');
  const marker = path.join(CACHE, '_complete.json');

  if (!force && fs.existsSync(marker)) {
    const m = JSON.parse(fs.readFileSync(marker, 'utf8'));
    console.log(`Cache roads/v2 sẵn: ${m.files} file, ${(m.bytes / 1e6).toFixed(1)} MB — dùng --force để tải lại`);
    return CACHE;
  }

  const t0 = Date.now();
  console.log('GET roads/v2/index.json…');
  const index = await getJson('index.json');
  fs.writeFileSync(indexPath, JSON.stringify(index));

  const wards = Object.entries(index.wards || {});
  let bytes = fs.statSync(indexPath).size;
  let files = 1;
  const seen = new Set();

  for (const [name, w] of wards) {
    const parts = Number(w.parts) || 1;
    for (let i = 0; i < parts; i++) {
      const key = `net_${slug(name)}_${i}.json`;
      if (seen.has(key)) continue;
      seen.add(key);
      const dest = path.join(CACHE, key);
      process.stdout.write(`\r${files} ${key}          `);
      if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 100) {
        bytes += fs.statSync(dest).size;
        files++;
        continue;
      }
      const n = await downloadTo(key, dest);
      bytes += n;
      files++;
    }
  }

  // custom.json (kiệt / tuyến Admin)
  try {
    const n = await downloadTo('custom.json', path.join(CACHE, 'custom.json'));
    bytes += n; files++;
    console.log(`\ncustom.json ${(n / 1024).toFixed(1)} KB`);
  } catch (err) {
    console.warn(`\ncustom.json: ${err.message}`);
  }

  // main-overview không cần cho đồ thị đầy đủ (đã có net_*)
  const meta = {
    v: index.v,
    saved: index.saved,
    wards: wards.length,
    files,
    bytes,
    ms: Date.now() - t0,
    base: BASE,
    fetchedAt: new Date().toISOString()
  };
  fs.writeFileSync(marker, JSON.stringify(meta, null, 2));
  console.log(`\nOK roads/v2 → ${CACHE}: ${files} file, ${(bytes / 1e6).toFixed(1)} MB, ${meta.ms} ms`);
  return CACHE;
}

main().catch(err => { console.error(err); process.exit(1); });
