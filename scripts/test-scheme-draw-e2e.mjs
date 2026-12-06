/**
 * E2E luồng đề xuất DXF: đọc fixture → ghép tem → payload publishSchemeDraw →
 * landDedupe trên cây file giống ảnh Cloud Run (/app). Không gọi GCS/production.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readDrawingText, tagFeatures, asCollection } from '../public/js/drawingReaders.js';
import { parseLandStampDxf, projectStamps, matchStamps } from '../public/js/landStamp.js';
import { vn2000ToWgs84 } from '../public/js/cadImport.js';
import { PUBLISH_KIND } from '../public/js/entrySteps.js';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = path.join(root, 'scripts', 'fixtures', 'entry', 'dat-va-tuyen.dxf');

assert.ok(fs.existsSync(fixture), 'thieu fixture DXF scripts/fixtures/entry/dat-va-tuyen.dxf');
const dxf = fs.readFileSync(fixture, 'utf8');

const land = readDrawingText(dxf, 'dxf', 'land', { id: 'HUE_3' });
assert.equal(land.error, undefined, land.error || 'loi land');
assert.ok(land.features.length >= 1, 'DXF land can co polygon');

const bound = readDrawingText(dxf, 'dxf', 'boundary', { id: 'HUE_3' });
assert.ok(bound.features.some(f => f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'),
  'DXF ranh can co vung');

const stamps = parseLandStampDxf(dxf);
assert.ok(stamps.length >= 1, 'DXF can parse duoc tem KH');
// projectStamps / vn2000ToWgs84: [lat, lng]
const projected = projectStamps(stamps, (x, y) => vn2000ToWgs84(x, y));
assert.ok(projected.length >= 1, 'tem chieu WGS84');

function ringsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates || [];
  return [];
}
function approxAreaM2(rings) {
  let sum = 0;
  (rings || []).forEach((poly) => {
    const ring = poly && poly[0];
    if (!ring || ring.length < 3) return;
    let a = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    }
    sum += Math.abs(a) * 0.5 * 111320 * 111320 * Math.cos(((ring[0][1] || 16.4) * Math.PI) / 180);
  });
  return sum;
}

const lots = land.features.map((f, i) => {
  const rings = ringsOf(f.geometry);
  return {
    key: String(i),
    area: approxAreaM2(rings),
    rings,
    layer: String(f.properties?.layer || f.properties?.loai || f.properties?.KYHIEU || 'ODT'),
    name: String(f.properties?.nhan || f.properties?.KYHIEU || f.properties?.lotCode || '')
  };
});
const match = matchStamps(projected, lots, { assign: {}, skip: [] });
assert.ok(match, 'matchStamps');
assert.ok((match.assigned?.length || 0) + (match.pending?.length || 0) >= 1, 'co tem gan hoac cho gan');

(match.assigned || []).forEach((a) => {
  const idx = Number(a.key ?? a.keys?.[0]);
  const f = land.features[idx];
  if (!f || !a.stamp) return;
  const p = f.properties || (f.properties = {});
  if (a.stamp.code) {
    p.lotCode = a.stamp.code;
    p.kyHieu = a.stamp.code;
    p.KYHIEU = a.stamp.code;
  }
});

const meta = { axis: 'quyhoach', sector: 'sdd', phase: 'quy-hoach', role: 'qh-dat-hoso' };
const tagged = tagFeatures(land.features, meta);
assert.equal(tagged.length, land.features.length);
const collection = asCollection(tagged);
assert.equal(collection.type, 'FeatureCollection');
assert.ok(collection.features.length >= 1, 'GeoJSON tai ve (downloadHoSo) can co feature');

const rows = tagged.map(f => {
  const p = f.properties || {};
  return {
    name: String(p.nhan || p.TEN || p.ten || p.layer || '').slice(0, 120),
    geometry: f.geometry,
    props: { ...p, loai: String(p.loai || p.layer || p.KYHIEU || '').slice(0, 80) }
  };
});
assert.equal(PUBLISH_KIND['dat-qh'], 'su-dung-dat');
assert.equal(PUBLISH_KIND.ranh, 'ranh-gioi');

const docker = fs.readFileSync(path.join(root, 'cloudrun', 'Dockerfile'), 'utf8');
const copyRe = /^COPY\s+(\S+)\s+\.\/(\S+)\s*$/gm;
const copies = [];
let m;
while ((m = copyRe.exec(docker))) copies.push({ src: m[1], dest: m[2] });
assert.ok(copies.some(c => c.src === 'public/data/su-dung-dat-index.json'),
  'Dockerfile phai COPY su-dung-dat-index.json');

const dataCopies = copies.filter(c =>
  c.src.startsWith('public/data/') || c.src.startsWith('scripts/data/'));
assert.ok(dataCopies.length >= 5, `it nhat 5 file data trong image, co ${dataCopies.length}`);
dataCopies.forEach((c) => {
  const abs = path.join(root, c.src);
  assert.ok(fs.existsSync(abs), `thieu nguon COPY ${c.src}`);
});

const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'qh-hue-app-'));
try {
  const app = path.join(stage, 'app');
  fs.mkdirSync(path.join(app, 'services'), { recursive: true });
  fs.copyFileSync(path.join(root, 'services', 'landDedupe.js'), path.join(app, 'services', 'landDedupe.js'));
  dataCopies.forEach((c) => {
    const dest = path.join(app, c.dest);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(root, c.src), dest);
  });

  const probe = `
const path = require('path');
const fs = require('fs');
const dedupe = require('./services/landDedupe');
const index = dedupe.loadLandIndex();
if (!Array.isArray(index.layers)) throw new Error('index.layers');
const again = dedupe.loadLandIndex();
if (again !== index) throw new Error('cache miss');
const rows = ${JSON.stringify(rows)};
const lands = dedupe.landsFromFeatures(rows, 'QH');
if (!lands.length) throw new Error('landsFromFeatures empty');
const boundRows = ${JSON.stringify(bound.features.map(f => ({ geometry: f.geometry, props: f.properties || {} })))};
const boundary = dedupe.boundaryFromFeatures(boundRows);
if (!boundary) throw new Error('boundaryFromFeatures');
const missing = path.join(__dirname, 'public', 'data', 'su-dung-dat-index.json');
if (!fs.existsSync(missing)) throw new Error('ENOENT simulated /app');
console.log(JSON.stringify({ layers: index.layers.length, lands: lands.length, kind: 'su-dung-dat' }));
`;
  fs.writeFileSync(path.join(app, 'probe-publish.js'), probe);
  const run = spawnSync(process.execPath, ['probe-publish.js'], { cwd: app, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout || 'probe fail');
  const out = JSON.parse(String(run.stdout || '').trim().split('\n').pop());
  assert.ok(out.lands >= 1);
  assert.ok(out.layers >= 1);

  // Server local: endpoint gia lap publishSchemeDraw chi doc index (dung loi ENOENT).
  const payload = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.method !== 'POST' || !req.url.includes('action=publishSchemeDraw')) {
        res.statusCode = 404;
        res.end('{"error":true}');
        return;
      }
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          const dedupe = require(path.join(app, 'services', 'landDedupe.js'));
          const index = dedupe.loadLandIndex();
          const kind = String(body.kind || '');
          if (kind === 'su-dung-dat' || kind === 'hien-trang') {
            const phase = kind === 'su-dung-dat' ? 'QH' : 'HT';
            const lands = dedupe.landsFromFeatures(body.features || [], phase);
            if (!lands.length) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: true, message: 'Bản vẽ sử dụng đất cần vùng (polygon)' }));
              return;
            }
            res.statusCode = 200;
            res.end(JSON.stringify({
              success: true,
              skipped: dedupe.schemeHasLand(index, { tenQH: body.tenQH }, phase === 'QH' ? 'quy-hoach' : 'hien-trang'),
              lands: lands.length
            }));
            return;
          }
          if (kind === 'ranh-gioi') {
            const boundary = dedupe.boundaryFromFeatures(body.features || []);
            if (!boundary) {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: true, message: 'Ranh giới cần vùng (polygon)' }));
              return;
            }
            res.statusCode = 200;
            res.end(JSON.stringify({ success: true, skipped: false, boundary: true }));
            return;
          }
          res.statusCode = 400;
          res.end(JSON.stringify({ error: true, message: 'kind' }));
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: true, message: err.message || String(err) }));
        }
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const body = JSON.stringify({
        tenQH: 'QHC thu e2e chua co trong index',
        kind: 'su-dung-dat',
        features: rows
      });
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/api/gee?action=publishSchemeDraw',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => {
          server.close();
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') });
        });
      });
      req.on('error', (err) => { server.close(); reject(err); });
      req.write(body);
      req.end();
    });
  });
  assert.equal(payload.status, 200, payload.body);
  const json = JSON.parse(payload.body);
  assert.equal(json.success, true);
  assert.ok(json.lands >= 1);
  assert.equal(json.skipped, false, 'do an thu khong trung index');
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}

console.log('test-scheme-draw-e2e ok', {
  fixture: path.relative(root, fixture),
  land: land.features.length,
  stamps: stamps.length,
  assigned: match.assigned?.length || 0,
  pending: match.pending?.length || 0,
  geojson: collection.features.length,
  dockerDataFiles: dataCopies.length
});
