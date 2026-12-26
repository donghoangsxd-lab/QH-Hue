// Cảnh báo dấu chân công trình giao hành lang bảo vệ nguồn nước hoặc sát bờ sông.
// Hành lang: vùng phía đất rộng theo phạm vi QĐ 1760. Bờ: dấu chân cắt hoặc cách mép bờ ≤ 5 m.
// Chạy: node scripts/build-nguon-nuoc-canh-bao.mjs
// Tác động chi phí: offline, đọc buildings.pmtiles local hoặc tải một lần ~43 MB Class B.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { open as openFile } from 'node:fs/promises';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import * as turf from '@turf/turf';
import { prepareGraveMask, isCemeteryGrave } from '../public/js/graveFilter.js';
import { parseHeightIndex, heightAt } from '../public/js/bldgHeight.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZONE = path.join(ROOT, 'public', 'data', 'nguon-nuoc', 'hanh-lang-vung.geojson');
const BANK = path.join(ROOT, 'public', 'data', 'nguon-nuoc', 'bo-hanh-lang.geojson');
const SHORE = path.join(ROOT, 'public', 'data', 'nguon-nuoc', 'bo-sat-lo.geojson');
const WARDS = path.join(ROOT, 'public', 'data', 'ward-boundary.json');
const CEMETERY = path.join(ROOT, 'public', 'data', 'gba', 'cemetery-mask.geojson');
const HEIGHTS = path.join(ROOT, 'public', 'data', 'gba', 'bldg-hf.bin');
const OUT = path.join(ROOT, 'public', 'data', 'gba', 'nguon-nuoc-canh-bao.json');
const PMTILES_URL = process.env.GBA_PMTILES
  || 'https://storage.googleapis.com/hue-infra-data-us/gba/buildings.pmtiles';
const PMTILES_LOCAL = process.env.GBA_PMTILES_FILE
  || path.join(process.env.GBA_TMP || path.join(os.tmpdir(), 'gba'), 'buildings.pmtiles');

const Z = 16;
const LAYER = 'gba';
const CELL = 0.01;
const BANK_M = 5;
const REASON_CORRIDOR = 1;
const REASON_BANK = 2;
const REASON_SHORE = 4;

const log = (msg) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${msg}`);

class NodeFileSource {
  constructor(filePath) {
    this.filePath = filePath;
    this.fh = null;
  }
  getKey() { return this.filePath; }
  async ensure() {
    if (!this.fh) this.fh = await openFile(this.filePath, 'r');
    return this.fh;
  }
  async close() {
    if (this.fh) {
      await this.fh.close();
      this.fh = null;
    }
  }
  async getBytes(offset, length) {
    const fh = await this.ensure();
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    const slice = buf.subarray(0, bytesRead);
    return { data: slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) };
  }
}

function lngLatOf(z, x, y, px, py, extent) {
  const n = 2 ** z;
  const gx = x + px / extent;
  const gy = y + py / extent;
  const lng = (gx / n) * 360 - 180;
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * gy) / n))) * (180 / Math.PI);
  return [lng, lat];
}

function tilesCovering(bbox) {
  const [west, south, east, north] = bbox;
  const n = 2 ** Z;
  const latY = (lat) => {
    const rad = lat * Math.PI / 180;
    return Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
  };
  const x0 = Math.max(0, Math.floor(((west + 180) / 360) * n));
  const x1 = Math.min(n - 1, Math.floor(((east + 180) / 360) * n));
  const y0 = Math.max(0, latY(north));
  const y1 = Math.min(n - 1, latY(south));
  const out = [];
  if (x1 < x0 || y1 < y0) return out;
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
  return out;
}

function cellKey(lng, lat) {
  return `${Math.floor(lng / CELL)}:${Math.floor(lat / CELL)}`;
}

function ringAreaM2(ring) {
  if (!ring || ring.length < 3) return 0;
  const mlat = 110540;
  const mlng = 111320 * Math.cos(ring[0][1] * Math.PI / 180);
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += (ring[j][0] * mlng) * (ring[i][1] * mlat) - (ring[i][0] * mlng) * (ring[j][1] * mlat);
  }
  return Math.abs(sum) / 2;
}

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i][1];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat) && lng < ((ring[j][0] - ring[i][0]) * (lat - yi)) / (yj - yi) + ring[i][0]) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPoly(lng, lat, coords) {
  if (!coords?.[0] || !pointInRing(lng, lat, coords[0])) return false;
  for (let h = 1; h < coords.length; h++) {
    if (pointInRing(lng, lat, coords[h])) return false;
  }
  return true;
}

function pointInFeature(lng, lat, feature) {
  const g = feature.geometry;
  if (!g) return false;
  if (g.type === 'Polygon') return pointInPoly(lng, lat, g.coordinates);
  if (g.type === 'MultiPolygon') return g.coordinates.some((c) => pointInPoly(lng, lat, c));
  return false;
}

function indexFeatures(features) {
  const grid = new Map();
  for (const f of features) {
    const bbox = turf.bbox(f);
    const x0 = Math.floor(bbox[0] / CELL);
    const x1 = Math.floor(bbox[2] / CELL);
    const y0 = Math.floor(bbox[1] / CELL);
    const y1 = Math.floor(bbox[3] / CELL);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${x}:${y}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(f);
      }
    }
  }
  return grid;
}

function candidates(grid, lng, lat) {
  return grid.get(cellKey(lng, lat)) || [];
}

async function ensurePmtiles() {
  if (fs.existsSync(PMTILES_LOCAL) && fs.statSync(PMTILES_LOCAL).size > 1e6) {
    log(`dùng pmtiles local ${PMTILES_LOCAL}`);
    return PMTILES_LOCAL;
  }
  fs.mkdirSync(path.dirname(PMTILES_LOCAL), { recursive: true });
  log(`tải buildings.pmtiles → ${PMTILES_LOCAL}`);
  const res = await fetch(PMTILES_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status} khi tải pmtiles`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(PMTILES_LOCAL, buf);
  log(`đã tải ${(buf.length / 1e6).toFixed(1)} MB`);
  return PMTILES_LOCAL;
}

function loadWardIndex() {
  const raw = JSON.parse(fs.readFileSync(WARDS, 'utf8'));
  const feats = (raw.features || []).map((f) => ({
    type: 'Feature',
    properties: { name: f.properties?.tenXa || f.properties?.name || '' },
    geometry: f.geometry
  })).filter((f) => f.properties.name && f.geometry);
  return indexFeatures(feats);
}

function wardAt(wardGrid, lng, lat) {
  for (const f of candidates(wardGrid, lng, lat)) {
    if (pointInFeature(lng, lat, f)) return f.properties.name;
  }
  return 'Chưa rõ phường, xã';
}

function footprintFeature(ring) {
  const closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring
    : ring.concat([ring[0]]);
  if (closed.length < 4) return null;
  try {
    return turf.polygon([closed]);
  } catch {
    return null;
  }
}

function hitsZone(foot, grid, lng, lat) {
  for (const zone of candidates(grid, lng, lat)) {
    try {
      if (turf.booleanIntersects(foot, zone)) return zone;
    } catch {
      if (pointInFeature(lng, lat, zone)) return zone;
    }
  }
  return null;
}

function nearLine(foot, grid, lng, lat, maxM) {
  let reach = foot;
  try {
    reach = turf.buffer(foot, maxM, { units: 'meters', steps: 2 }) || foot;
  } catch {
    reach = foot;
  }
  for (const line of candidates(grid, lng, lat)) {
    try {
      if (turf.booleanIntersects(reach, line)) return { line, dist: 0 };
    } catch {
      /* bỏ hình lỗi */
    }
  }
  return null;
}

function collectTiles(features) {
  const tileSet = new Map();
  for (const f of features) {
    const buffered = turf.buffer(f, 0.04, { units: 'kilometers', steps: 2 }) || f;
    const bbox = turf.bbox(buffered);
    for (const xy of tilesCovering(bbox)) tileSet.set(`${xy[0]}/${xy[1]}`, xy);
  }
  return tileSet;
}

async function main() {
  for (const file of [ZONE, BANK, SHORE, WARDS, HEIGHTS]) {
    if (!fs.existsSync(file)) throw new Error(`Thiếu ${file}`);
  }
  const zones = JSON.parse(fs.readFileSync(ZONE, 'utf8')).features || [];
  const banks = JSON.parse(fs.readFileSync(BANK, 'utf8')).features || [];
  const shores = JSON.parse(fs.readFileSync(SHORE, 'utf8')).features || [];
  const zoneGrid = indexFeatures(zones);
  const bankGrid = indexFeatures(banks);
  const shoreGrid = indexFeatures(shores);
  const wardGrid = loadWardIndex();
  const graveMask = prepareGraveMask(
    fs.existsSync(CEMETERY) ? JSON.parse(fs.readFileSync(CEMETERY, 'utf8')) : null
  );
  const heightBuf = fs.readFileSync(HEIGHTS);
  const heightsIdx = parseHeightIndex(heightBuf.buffer.slice(heightBuf.byteOffset, heightBuf.byteOffset + heightBuf.byteLength));

  const file = await ensurePmtiles();
  const archive = new PMTiles(new NodeFileSource(file));
  const header = await archive.getHeader();
  log(`pmtiles z${header.minZoom}–${header.maxZoom}`);
  const tileSet = collectTiles([...zones, ...banks, ...shores]);
  log(`ô z16 cần quét: ${tileSet.size}`);

  const hits = new Map();
  let tileN = 0;
  let featN = 0;
  let hiddenGrave = 0;
  for (const [x, y] of tileSet.values()) {
    tileN += 1;
    if (tileN % 200 === 0) log(`… ô ${tileN}/${tileSet.size}, dấu chân ${featN}, giữ ${hits.size}`);
    let data;
    try {
      const got = await archive.getZxy(Z, x, y);
      data = got?.data;
    } catch {
      continue;
    }
    if (!data) continue;
    const layer = new VectorTile(new Pbf(new Uint8Array(data))).layers[LAYER];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      featN += 1;
      const feat = layer.feature(i);
      const ringsPx = feat.loadGeometry().map((r) => r.map((pt) => [pt.x, pt.y]));
      const ringPx = ringsPx[0] || [];
      if (ringPx.length < 3) continue;
      const extent = layer.extent || 4096;
      const ring = ringPx.map(([px, py]) => lngLatOf(Z, x, y, px, py, extent));
      let sx = 0;
      let sy = 0;
      for (const [lng, lat] of ring) { sx += lng; sy += lat; }
      const lng = sx / ring.length;
      const lat = sy / ring.length;
      const area = ringAreaM2(ring);
      const h = heightAt(lng, lat, heightsIdx);
      if (isCemeteryGrave(graveMask, area, h, lng, lat)) {
        hiddenGrave += 1;
        continue;
      }
      const foot = footprintFeature(ring);
      if (!foot) continue;

      let reason = 0;
      let river = '';
      let side = '';
      let width = '';
      const zone = hitsZone(foot, zoneGrid, lng, lat);
      if (zone) {
        reason |= REASON_CORRIDOR;
        river = zone.properties.tensong || '';
        side = zone.properties.bo || '';
        width = zone.properties.phamvi || '';
      }
      const bank = nearLine(foot, bankGrid, lng, lat, BANK_M);
      if (bank) {
        reason |= REASON_BANK;
        if (!river) {
          river = bank.line.properties.tensong || '';
          side = bank.line.properties.bo || '';
          width = bank.line.properties.phamvi || '';
        }
      }
      const shore = nearLine(foot, shoreGrid, lng, lat, BANK_M);
      if (shore) {
        reason |= REASON_SHORE;
        if (!river) {
          river = shore.line.properties.tensong || '';
          side = shore.line.properties.bo || '';
        }
      }
      if (!reason) continue;
      const key = `${lng.toFixed(6)}:${lat.toFixed(6)}`;
      hits.set(key, {
        lng: Number(lng.toFixed(6)),
        lat: Number(lat.toFixed(6)),
        area: Math.round(area),
        reason,
        river,
        side,
        width,
        ward: wardAt(wardGrid, lng, lat)
      });
    }
  }

  const wardNames = [];
  const wardIndex = new Map();
  const wardOf = (name) => {
    if (!wardIndex.has(name)) {
      wardIndex.set(name, wardNames.length);
      wardNames.push(name);
    }
    return wardIndex.get(name);
  };
  let corridor = 0;
  let bank = 0;
  let shore = 0;
  const wards = new Map();
  const pts = [];
  for (const hit of hits.values()) {
    if (hit.reason & REASON_CORRIDOR) corridor += 1;
    if (hit.reason & REASON_BANK) bank += 1;
    if (hit.reason & REASON_SHORE) shore += 1;
    const wi = wardOf(hit.ward);
    const row = wards.get(hit.ward) || { name: hit.ward, corridor: 0, bank: 0, shore: 0 };
    if (hit.reason & REASON_CORRIDOR) row.corridor += 1;
    if (hit.reason & REASON_BANK) row.bank += 1;
    if (hit.reason & REASON_SHORE) row.shore += 1;
    wards.set(hit.ward, row);
    pts.push([hit.lng, hit.lat, hit.area, hit.reason, wi, hit.river, hit.side, hit.width]);
  }
  const wardRows = [...wards.values()].sort((a, b) => (b.corridor + b.bank) - (a.corridor + a.bank));
  const doc = {
    v: 1,
    source: 'gisHue mapid 21824 + QĐ 1760/QĐ-UBND ngày 20/6/2025',
    note: 'Điểm là tâm dấu chân GBA. Cờ 1: giao vùng hành lang phía đất. Cờ 2: cắt hoặc cách mép bờ hành lang ≤ 5 m. Cờ 4: cắt hoặc cách tuyến bờ sạt lở, ô nhiễm ≤ 5 m.',
    buildingsScanned: featN,
    totals: { flagged: pts.length, corridor, bank, shore },
    wards: wardNames.map((name) => wards.get(name) || { name, corridor: 0, bank: 0, shore: 0 }),
    wardRank: wardRows.map((w) => w.name),
    pts
  };
  // wards array above used insertion order of names; rebuild aligned to wardNames
  doc.wards = wardNames.map((name) => wards.get(name));
  fs.writeFileSync(OUT, `${JSON.stringify(doc)}\n`);
  log(`dấu chân đã xem ${featN}, ẩn mộ/sườn ${hiddenGrave}`);
  log(`cảnh báo ${pts.length}: hành lang ${corridor}, bờ ${bank}, sạt lở ${shore}`);
  log(`ghi ${OUT} (${Math.round(fs.statSync(OUT).size / 1024)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
