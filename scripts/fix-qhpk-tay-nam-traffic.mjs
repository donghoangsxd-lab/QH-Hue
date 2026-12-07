// Cắt giao thông + lô SDD tràn ranh của QHPK TT Văn hóa Tây Nam, rồi dựng lại PMTiles.
// Chỉ đồ án này. Không in hình học. Không đụng QHPK khác.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as turf from '@turf/turf';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
globalThis.turf = turf;
const { clipSchemeLots, clipSchemeTraffic, schemeBoundaryOf, SCHEME_EDGE_M } = await import('../public/js/schemeLotClip.js');
const { isTransportLand } = await import('../public/js/tt16Symbols.js');

const SLUG = '2-dieu-chinh-quy-hoach-phan-khu-trung-tam-van-hoa-tay-nam-86b103c6';
const NAME = 'QHPK TT Văn hóa Tây Nam';
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const dry = process.argv.includes('--dry-run');
const noGcs = process.argv.includes('--no-gcs');

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

function featuresOf(doc) {
  if (!doc) return [];
  if (doc.type === 'FeatureCollection') return doc.features || [];
  if (doc.type === 'Feature') return [doc];
  if (doc.boundary) return [{ type: 'Feature', properties: {}, geometry: doc.boundary }];
  return [];
}

async function fetchJson(rel) {
  const res = await fetch(GCS + rel.replace(/^\//, ''));
  if (!res.ok) throw new Error(`GET ${rel} HTTP ${res.status}`);
  return res.json();
}

async function loadBoundary() {
  const localRanh = path.join(repo, 'data/chuyen-nganh', SLUG, 'sdd/quy-hoach/ranh-gioi-quy-hoach.geojson');
  if (fs.existsSync(localRanh)) {
    const b = schemeBoundaryOf(featuresOf(readJson(localRanh)));
    if (b) return b;
  }
  const doc = await fetchJson(`projects/${SLUG}/ranh-gioi.json`);
  const b = schemeBoundaryOf(featuresOf(doc));
  if (!b) throw new Error('Không khép được ranh Tây Nam');
  return b;
}

function clipGeoFile(file, boundary) {
  const doc = readJson(file);
  const before = (doc.features || []).length;
  const clip = clipSchemeTraffic(doc.features || [], boundary);
  if (!dry) {
    writeJson(file, { type: 'FeatureCollection', features: clip.features });
    const zip = file.replace(/\.geojson$/i, '.zip');
    if (fs.existsSync(zip)) fs.rmSync(zip);
  }
  return {
    file: path.relative(repo, file).replace(/\\/g, '/'),
    before,
    after: clip.features.length,
    bo: clip.counts.bo,
    cat: clip.counts.cat,
    giu: clip.counts.giu
  };
}

function clipSddDoc(doc, boundary) {
  const parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
  const asFeat = parcels.map((p) => {
    const props = { ...p };
    delete props.geometry;
    return { type: 'Feature', properties: props, geometry: p.geometry };
  });
  const clip = clipSchemeLots(asFeat, boundary);
  const next = clip.features.map((f, i) => {
    const prev = f.properties || {};
    const out = {
      kind: prev.kind || 'DXF',
      id: prev.id || `DXF-${String(i + 1).padStart(3, '0')}`,
      phase: prev.phase || 'QH',
      layer: prev.layer || '',
      area: prev.area == null ? null : prev.area,
      geometry: f.geometry
    };
    if (prev.name) out.name = prev.name;
    if (prev.lotCode) out.lotCode = prev.lotCode;
    if (prev.plan) out.plan = prev.plan;
    if (prev.tilePhase) out.tilePhase = prev.tilePhase;
    try {
      const a = turf.area(turf.feature(f.geometry));
      if (Number.isFinite(a) && a > 0) out.area = Math.round(a * 10) / 10;
    } catch { /* giữ area cũ */ }
    return out;
  });
  const gt = next.filter((p) => isTransportLand('', p.layer || '', p.name || ''));
  return {
    doc: { ...doc, parcels: next, saved: new Date().toISOString() },
    counts: clip.counts,
    before: parcels.length,
    after: next.length,
    gt: gt.length
  };
}

async function putGcs(object, body, type) {
  if (noGcs || dry) return { skipped: true };
  const { loadGeeKey } = require('./build-chuyen-nganh.js');
  loadGeeKey(repo);
  const gcs = require('../services/gcsWrite');
  await gcs.putObject(object, body, type, undefined, 180000);
  return { object, bytes: Buffer.byteLength(body) };
}

async function uploadTraffic(traffic) {
  if (noGcs || dry) return [];
  const index = readJson(path.join(repo, 'public/data/chuyen-nganh/index.json'));
  const out = [];
  for (const row of traffic) {
    const local = path.join(repo, row.file);
    if (!fs.existsSync(local)) continue;
    const base = path.basename(local);
    const status = row.file.includes('/hien-trang/') ? 'hien-trang' : 'quy-hoach';
    const object = `chuyen-nganh/v1/${SLUG}/giao-thong/${status}/${base}`;
    const catalog = (index.layers || []).find((l) => l.scheme === SLUG && String(l.file || '').endsWith(`/${base}`));
    if (!catalog || !String(catalog.file).startsWith('http')) {
      // Catalog local: không bắt buộc upload.
      continue;
    }
    out.push(await putGcs(object, fs.readFileSync(local), 'application/geojson'));
  }
  return out;
}

function rebuildTile() {
  const r = spawnSync(process.execPath, [
    path.join(repo, 'scripts/build-qhpk-pmtiles.mjs'),
    '--schemes', SLUG
  ], { cwd: repo, stdio: 'inherit', env: process.env });
  if ((r.status || 0) !== 0) throw new Error('build-qhpk-pmtiles thất bại');
}

async function main() {
  const boundary = await loadBoundary();
  const schemeDir = path.join(repo, 'data/chuyen-nganh', SLUG);
  const trafficFiles = walk(schemeDir)
    .filter((f) => f.replace(/\\/g, '/').includes('/giao-thong/') && f.endsWith('.geojson'));
  if (!trafficFiles.length) throw new Error('Không thấy lớp giao thông local Tây Nam');

  const traffic = trafficFiles.map((f) => clipGeoFile(f, boundary));

  const backupDir = path.join(repo, 'data/qhpk-pilot', SLUG);
  fs.mkdirSync(backupDir, { recursive: true });
  const sddPath = path.join(backupDir, 'su-dung-dat.json');
  let sddDoc;
  if (fs.existsSync(sddPath)) sddDoc = readJson(sddPath);
  else {
    sddDoc = await fetchJson(`projects/${SLUG}/su-dung-dat.json`);
    if (!dry) writeJson(sddPath, sddDoc);
  }
  const sdd = clipSddDoc(sddDoc, boundary);
  if (!dry) writeJson(sddPath, sdd.doc);

  let uploadedSdd = null;
  let uploadedTraffic = [];
  if (!dry) {
    uploadedTraffic = await uploadTraffic(traffic);
    uploadedSdd = await putGcs(
      `projects/${SLUG}/su-dung-dat.json`,
      Buffer.from(JSON.stringify(sdd.doc)),
      'application/json'
    );
    rebuildTile();
  }

  const summary = {
    slug: SLUG,
    name: NAME,
    edgeM: SCHEME_EDGE_M,
    dry,
    traffic,
    sdd: {
      before: sdd.before,
      after: sdd.after,
      bo: sdd.counts.bo,
      cat: sdd.counts.cat,
      giu: sdd.counts.giu,
      gtParcels: sdd.gt
    },
    uploadedTraffic,
    uploadedSdd
  };
  console.log(JSON.stringify(summary));
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
