/**
 * Thống kê ngắn nguồn cầu / mặt nước — không in tọa độ.
 * Chạy từ repo gốc (có data/chuyen-nganh) hoặc truyền ROOT.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash } from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.QH_ROOT
  || path.resolve(__dirname, '../../..', 'QH-Hue');
const alt = path.resolve(__dirname, '../..');
const base = fs.existsSync(path.join(ROOT, 'public/data/chuyen-nganh/index.json'))
  ? ROOT
  : alt;

const idxPath = path.join(base, 'public/data/chuyen-nganh/index.json');
const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
const layers = idx.layers || [];

function isBridge(l) {
  const n = String(l.name || '').toLowerCase();
  const f = String(l.file || '').toLowerCase();
  return /cầu|cau\b|bridge/.test(n)
    || /\/cau[-_]|cau-giao|\/cau\.geojson|cau-giao-thong/.test(f);
}

function isWater(l) {
  const n = String(l.name || '').toLowerCase();
  const f = String(l.file || '').toLowerCase();
  return /mặt nước|mat nuoc|không gian mặt nước|khong gian mat nuoc|sông|song\b|suối/.test(n)
    || /mat-nuoc|khong-gian-mat-nuoc/.test(f);
}

function geomKinds(fc) {
  const m = {};
  for (const f of fc.features || []) {
    const t = f?.geometry?.type || 'null';
    m[t] = (m[t] || 0) + 1;
  }
  return m;
}

function fieldStats(fc, max = 8) {
  const keys = new Map();
  const samples = {};
  for (const f of fc.features || []) {
    const p = f.properties || {};
    for (const [k, v] of Object.entries(p)) {
      keys.set(k, (keys.get(k) || 0) + 1);
      if (!samples[k] && v != null && String(v).trim() !== '') {
        const s = String(v);
        samples[k] = s.length > 60 ? `${s.slice(0, 57)}…` : s;
      }
    }
  }
  const top = [...keys.entries()].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k]) => k);
  const samplePick = {};
  for (const k of top.slice(0, max)) samplePick[k] = samples[k] ?? null;
  return { fields: top, samples: samplePick };
}

function resolveFile(file) {
  if (!file) return null;
  if (file.startsWith('data/')) {
    const p = path.join(base, file);
    return fs.existsSync(p) ? p : null;
  }
  if (file.startsWith('http')) return { remote: file };
  const p = path.join(base, file);
  return fs.existsSync(p) ? p : null;
}

const bridges = layers.filter(isBridge);
const waters = layers.filter(isWater);

const byName = {};
for (const l of bridges) {
  byName[l.name] = (byName[l.name] || 0) + 1;
}

const report = {
  root: base,
  bridgeLayerCount: bridges.length,
  waterLayerCount: waters.length,
  bridgeNames: byName,
  bridgeByGeomMeta: {},
  localBridgeFiles: 0,
  remoteBridgeFiles: 0,
  probed: [],
  waterProbed: []
};

for (const l of bridges) {
  const g = l.geometry || '?';
  report.bridgeByGeomMeta[g] = (report.bridgeByGeomMeta[g] || 0) + 1;
  const r = resolveFile(l.file);
  if (r && typeof r === 'object' && r.remote) report.remoteBridgeFiles += 1;
  else if (r) report.localBridgeFiles += 1;
}

const localBridge = bridges.filter((l) => {
  const r = resolveFile(l.file);
  return typeof r === 'string';
}).slice(0, 12);

for (const l of localBridge) {
  const fp = resolveFile(l.file);
  const raw = fs.readFileSync(fp);
  const fc = JSON.parse(raw);
  const kinds = geomKinds(fc);
  const fsStats = fieldStats(fc);
  const bytes = raw.length;
  report.probed.push({
    name: l.name,
    scheme: l.scheme,
    sector: l.sector,
    phase: l.phase || l.status,
    metaGeom: l.geometry,
    metaCount: l.count,
    fileBytes: bytes,
    featureCount: (fc.features || []).length,
    geomKinds: kinds,
    fields: fsStats.fields,
    samples: fsStats.samples,
    sha12: createHash('sha1').update(raw).digest('hex').slice(0, 12)
  });
}

const localWater = waters.filter((l) => typeof resolveFile(l.file) === 'string').slice(0, 8);
for (const l of localWater) {
  const fp = resolveFile(l.file);
  const raw = fs.readFileSync(fp);
  const fc = JSON.parse(raw);
  report.waterProbed.push({
    name: l.name,
    scheme: l.scheme,
    metaGeom: l.geometry,
    metaCount: l.count,
    fileBytes: raw.length,
    featureCount: (fc.features || []).length,
    geomKinds: geomKinds(fc),
    fields: fieldStats(fc, 6).fields,
    samples: fieldStats(fc, 6).samples
  });
}

// Điểm đầu mối GT có thuộc tính cầu?
const dauMoi = layers.filter((l) => {
  const n = String(l.name || '').toLowerCase();
  return /đầu mối giao thông|cong-trinh-dau-moi-giao-thong|dau-moi-giao-thong/.test(n)
    || /cong-trinh-dau-moi-giao-thong/.test(String(l.file || '').toLowerCase());
}).slice(0, 6);

report.dauMoiProbe = [];
for (const l of dauMoi) {
  const fp = resolveFile(l.file);
  if (typeof fp !== 'string') {
    report.dauMoiProbe.push({ name: l.name, scheme: l.scheme, skip: 'missing/remote' });
    continue;
  }
  const fc = JSON.parse(fs.readFileSync(fp, 'utf8'));
  const kinds = geomKinds(fc);
  let cauLike = 0;
  const nameSamples = [];
  for (const f of fc.features || []) {
    const p = f.properties || {};
    const blob = Object.values(p).join(' ').toLowerCase();
    if (/cầu|cau\b|bridge/.test(blob)) {
      cauLike += 1;
      if (nameSamples.length < 5) {
        nameSamples.push(String(p.ten || p.tendoituong || p.nhanbando || p.name || '').slice(0, 80));
      }
    }
  }
  report.dauMoiProbe.push({
    name: l.name,
    scheme: l.scheme,
    featureCount: (fc.features || []).length,
    geomKinds: kinds,
    cauLikeInProps: cauLike,
    nameSamples
  });
}

console.log(JSON.stringify(report, null, 2));
