#!/usr/bin/env node
/**
 * Chỉ còn phục vụ --sample (copy fixture Lê Lợi) cho test router nhanh.
 * Full Huế: dùng fetch-roads-v2.mjs (GCS roads/v2) — không Overpass.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(__dirname, 'cache');
const fixture = path.join(__dirname, '../fixtures/osm-segment-leloi.json');

if (!process.argv.includes('--sample')) {
  console.error('Overpass đã bỏ. Full Huế: node scripts/precompute/fetch-roads-v2.mjs');
  process.exit(1);
}

fs.mkdirSync(CACHE, { recursive: true });
const dest = path.join(CACHE, 'osm-roads-sample.json');
fs.copyFileSync(fixture, dest);
console.log(`Fixture OSM → ${dest} (${fs.statSync(dest).size} bytes)`);
console.log('Đồ thị full: fetch-roads-v2.mjs + build-road-graph.mjs (không --sample)');
