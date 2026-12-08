#!/usr/bin/env node
/**
 * Một lần tải đường OSM cho bbox Huế (Overpass), cache local.
 * Không ghi GCS. Tôn trọng rate-limit: 1 request; nếu cache đã có thì bỏ qua.
 *
 *   node scripts/precompute/fetch-osm.mjs [--force] [--sample]
 *   node scripts/precompute/fetch-osm.mjs --bbox=16.45,107.55,16.50,107.62
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(__dirname, 'cache');
const HUE = { minLat: 15.9, maxLat: 16.9, minLng: 106.9, maxLng: 108.3 };
// Mẫu trung tâm (Thuận Hóa / khu vực fixture Lê Lợi) — Overpass nhẹ
const SAMPLE = { minLat: 16.455, maxLat: 16.475, minLng: 107.575, maxLng: 107.605 };

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

const SKIP = 'motorway|motorway_link|construction|proposed|planned|abandoned|disused|razed|raceway|bus_guideway|platform|corridor|elevator|escape|via_ferrata';

function parseArgs(argv) {
  const out = { force: false, sample: false, bbox: null };
  for (const a of argv) {
    if (a === '--force') out.force = true;
    else if (a === '--sample') out.sample = true;
    else if (a.startsWith('--bbox=')) {
      const [s, w, n, e] = a.slice(7).split(',').map(Number);
      out.bbox = { minLat: s, minLng: w, maxLat: n, maxLng: e };
    }
  }
  return out;
}

function queryFor(b) {
  const { minLat: s, minLng: w, maxLat: n, maxLng: e } = b;
  return `[out:json][timeout:180];way["highway"]["highway"!~"^(${SKIP})$"](${s},${w},${n},${e});out body geom;`;
}

async function postOverpass(q) {
  let lastErr;
  for (const url of OVERPASS) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 200000);
      const res = await fetch(url, {
        method: 'POST',
        body: `data=${encodeURIComponent(q)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: ctrl.signal
      });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const n = (data.elements || []).filter(e => e.type === 'way').length;
      // Một số mirror trả elements rỗng khi quá tải — coi như lỗi để thử máy kế
      if (n === 0) throw new Error('0 ways (mirror có thể quá tải)');
      return data;
    } catch (err) {
      lastErr = err;
      console.warn(`Overpass ${url} lỗi: ${err.message}; thử máy khác…`);
      await new Promise(r => setTimeout(r, 5000));
    }
  }
  throw lastErr || new Error('Overpass thất bại');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  fs.mkdirSync(CACHE, { recursive: true });
  const bbox = args.bbox || (args.sample ? SAMPLE : HUE);
  const tag = args.sample || args.bbox ? 'sample' : 'hue';
  const dest = path.join(CACHE, `osm-roads-${tag}.json`);
  const fixture = path.join(__dirname, '../fixtures/osm-segment-leloi.json');

  // Mẫu: ưu tiên fixture repo (0 request) trừ khi --force mạng
  if (tag === 'sample' && fs.existsSync(fixture) && !args.force) {
    fs.copyFileSync(fixture, dest);
    console.log(`Dùng fixture OSM: ${fixture} → ${dest}`);
    return dest;
  }

  if (!args.force && fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
    const st = fs.statSync(dest);
    console.log(`Cache có sẵn: ${dest} (${(st.size / 1024).toFixed(0)} KB) — dùng --force để tải lại`);
    return dest;
  }

  console.log(`Overpass 1 request bbox ${bbox.minLat},${bbox.minLng},${bbox.maxLat},${bbox.maxLng}…`);
  const t0 = Date.now();
  const data = await postOverpass(queryFor(bbox));
  const ways = (data.elements || []).filter(e => e.type === 'way');
  const slim = {
    osm3s: data.osm3s || null,
    bbox,
    fetchedAt: new Date().toISOString(),
    elements: ways
  };
  fs.writeFileSync(dest, JSON.stringify(slim));
  const ms = Date.now() - t0;
  console.log(`OK ${ways.length} ways → ${dest} (${(fs.statSync(dest).size / 1024).toFixed(0)} KB, ${ms} ms)`);
  console.log('Ghi chú Geofabrik: nếu Overpass timeout toàn Huế, tải vietnam-latest.osm.pbf một lần, cắt bbox bằng osmium, rồi xóa PBF; không commit PBF.');
  return dest;
}

main().catch(err => { console.error(err); process.exit(1); });
