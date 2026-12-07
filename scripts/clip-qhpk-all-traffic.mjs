// Cắt giao thông + lô SDD đất giao thông theo ranh cho mọi QHPK có boundary trong projects/index.
// Giữ nguyên lớp đầu mối và mặt cắt. Không in hình học. Báo JSON thống kê.
// Cờ: --dry-run | --no-gcs | --no-tiles | --only slug1,slug2 | --limit N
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

const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const REPORT = path.join(repo, 'docs/qhpk-giao-thong-clip.json');
const dry = process.argv.includes('--dry-run');
const noGcs = process.argv.includes('--no-gcs');
const noTiles = process.argv.includes('--no-tiles');
const onlyArg = (() => {
  const i = process.argv.indexOf('--only');
  return i >= 0 ? String(process.argv[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean) : null;
})();
const limitArg = (() => {
  const i = process.argv.indexOf('--limit');
  return i >= 0 ? Number(process.argv[i + 1]) : Infinity;
})();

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

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function skipTrafficLayer(name, file) {
  const blob = `${name || ''} ${file || ''}`.toLowerCase();
  return /đầu mối|dau moi|mặt cắt|mat cat|mat-cat|cong-trinh-dau-moi/.test(blob);
}

function isGtParcel(p) {
  return isTransportLand('', p.layer || '', p.name || '');
}

async function fetchJson(rel) {
  const res = await fetch(GCS + rel.replace(/^\//, ''));
  if (!res.ok) throw new Error(`GET ${rel} HTTP ${res.status}`);
  return res.json();
}

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function lengthM(features) {
  let m = 0;
  for (const f of features) {
    const g = f && f.geometry;
    if (!g) continue;
    try {
      if (g.type === 'LineString' || g.type === 'MultiLineString') {
        m += turf.length(turf.feature(g), { units: 'kilometers' }) * 1000;
      }
    } catch { /* skip */ }
  }
  return m;
}

function areaM2(features) {
  let a = 0;
  for (const f of features) {
    const g = f && f.geometry;
    if (!g) continue;
    if (g.type !== 'Polygon' && g.type !== 'MultiPolygon') continue;
    try { a += turf.area(turf.feature(g)); } catch { /* skip */ }
  }
  return a;
}

function overflowPct(features, boundary) {
  const mask = turf.buffer(turf.feature(boundary), SCHEME_EDGE_M, { units: 'meters', steps: 8 }).geometry;
  let polyT = 0; let polyO = 0; let lineT = 0; let lineO = 0;
  for (const f of features) {
    const g = f && f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const feat = turf.feature(g);
      const total = turf.area(feat);
      if (!(total > 1)) continue;
      polyT += total;
      let diff = null;
      try { diff = turf.difference(turf.featureCollection([feat, turf.feature(mask)])); } catch { diff = null; }
      if (diff) polyO += turf.area(diff);
    } else if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
      const poly = turf.feature(mask);
      for (const coords of lines) {
        if (!coords || coords.length < 2) continue;
        for (let i = 1; i < coords.length; i++) {
          const a = coords[i - 1];
          const b = coords[i];
          const L = turf.length(turf.lineString([a, b]), { units: 'kilometers' }) * 1000;
          lineT += L;
          const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          let inside = false;
          try { inside = turf.booleanPointInPolygon(turf.point(mid), poly); } catch { inside = false; }
          if (!inside) lineO += L;
        }
      }
    }
  }
  return {
    polyPct: polyT > 1 ? (100 * polyO) / polyT : 0,
    linePct: lineT > 1 ? (100 * lineO) / lineT : 0,
    polyHa: polyT / 10000,
    lineKm: lineT / 1000
  };
}

async function putGcs(object, body, type) {
  if (noGcs || dry) return { skipped: true, object };
  const { loadGeeKey } = require('./build-chuyen-nganh.js');
  loadGeeKey(repo);
  const gcs = require('../services/gcsWrite');
  await gcs.putObject(object, body, type, undefined, 180000);
  return { object, bytes: Buffer.byteLength(body) };
}

function rebuildTiles(slugs) {
  if (noTiles || dry || !slugs.length) return { skipped: true };
  const r = spawnSync(process.execPath, [
    path.join(repo, 'scripts/build-qhpk-pmtiles.mjs'),
    '--schemes', slugs.join(',')
  ], { cwd: repo, stdio: 'inherit', env: process.env });
  if ((r.status || 0) !== 0) throw new Error('build-qhpk-pmtiles thất bại');
  return { ok: true, n: slugs.length };
}

function clipSddGtOnly(doc, boundary) {
  const parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
  const gtIdx = [];
  const gtFeats = [];
  for (let i = 0; i < parcels.length; i++) {
    if (!isGtParcel(parcels[i])) continue;
    if (!parcels[i].geometry) continue;
    gtIdx.push(i);
    const props = { ...parcels[i] };
    delete props.geometry;
    gtFeats.push({ type: 'Feature', properties: props, geometry: parcels[i].geometry });
  }
  if (!gtFeats.length) {
    return {
      doc,
      before: parcels.length,
      after: parcels.length,
      gtBefore: 0,
      gtAfter: 0,
      counts: { giu: 0, bo: 0, cat: 0 },
      changed: false,
      areaBefore: 0,
      areaAfter: 0
    };
  }
  const areaBefore = areaM2(gtFeats);
  const clip = clipSchemeLots(gtFeats, boundary);
  const next = parcels.slice();
  // Xóa các lô GT cũ, chèn lại bản đã cắt (giữ thứ tự tương đối).
  for (let k = gtIdx.length - 1; k >= 0; k--) next.splice(gtIdx[k], 1);
  const insertAt = gtIdx[0] || 0;
  const rebuilt = clip.features.map((f, i) => {
    const prev = f.properties || {};
    const out = {
      kind: prev.kind || 'DXF',
      id: prev.id || `GT-${String(i + 1).padStart(3, '0')}`,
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
    } catch { /* giữ */ }
    return out;
  });
  next.splice(insertAt, 0, ...rebuilt);
  const areaAfter = areaM2(rebuilt.map((p) => ({ type: 'Feature', geometry: p.geometry })));
  return {
    doc: { ...doc, parcels: next, saved: new Date().toISOString() },
    before: parcels.length,
    after: next.length,
    gtBefore: gtFeats.length,
    gtAfter: rebuilt.length,
    counts: clip.counts,
    changed: clip.counts.bo > 0 || clip.counts.cat > 0,
    areaBefore,
    areaAfter
  };
}

async function ensureTrafficLocal(slug, layers) {
  const out = [];
  for (const layer of layers) {
    if (skipTrafficLayer(layer.name, layer.file)) {
      out.push({ layer, skipped: true, reason: 'dau-moi-or-mat-cat' });
      continue;
    }
    const fileUrl = String(layer.file || '');
    let base = path.basename(fileUrl.split('?')[0]);
    if (!base || base === '/' || base === '.') base = 'layer.geojson';
    if (!/\.geojson$/i.test(base)) base = `${base}.geojson`;
    const status = /hien-trang/i.test(fileUrl) || /hien.?trạng|hien trang/i.test(layer.name || '')
      ? 'hien-trang'
      : 'quy-hoach';
    const local = path.join(repo, 'data/chuyen-nganh', slug, 'giao-thong', status, base);
    if (!fs.existsSync(local)) {
      let src = null;
      if (!fileUrl.startsWith('http')) {
        const candidates = [
          path.join(repo, fileUrl),
          path.join(repo, fileUrl.replace(/^\//, '')),
          // Bản đầy đủ có thể nằm ở repo chính (worktree sibling).
          path.join(repo, '..', 'QH-Hue', fileUrl.replace(/^\//, ''))
        ];
        src = candidates.find((c) => fs.existsSync(c)) || null;
        if (!src) {
          out.push({ layer, skipped: true, reason: 'missing-local-non-http' });
          continue;
        }
        fs.mkdirSync(path.dirname(local), { recursive: true });
        fs.copyFileSync(src, local);
      } else {
        const buf = await fetchBytes(fileUrl);
        fs.mkdirSync(path.dirname(local), { recursive: true });
        fs.writeFileSync(local, buf);
      }
    }
    out.push({ layer, local, status, base: path.basename(local) });
  }
  return out;
}

async function processScheme(scheme, boundary, catalogLayers, projectIndexReady) {
  const slug = scheme.slug;
  const name = scheme.name || slug;
  const trafficLayers = catalogLayers.filter((l) => l.scheme === slug && l.sector === 'giao-thong');
  const prepared = await ensureTrafficLocal(slug, trafficLayers);

  const trafficStats = [];
  let allTrafficBefore = [];
  let allTrafficAfter = [];
  let polyCutHa = 0;
  let lineCutKm = 0;
  let anyTrafficChange = false;
  const uploads = [];

  for (const item of prepared) {
    if (item.skipped) {
      trafficStats.push({ name: item.layer.name, skipped: item.reason });
      continue;
    }
    const doc = dry && !fs.existsSync(item.local)
      ? { type: 'FeatureCollection', features: [] }
      : readJson(item.local);
    const beforeFeats = (doc.features || []).slice();
    allTrafficBefore.push(...beforeFeats);
    const areaB = areaM2(beforeFeats);
    const lenB = lengthM(beforeFeats);
    const clip = clipSchemeTraffic(beforeFeats, boundary);
    const areaA = areaM2(clip.features);
    const lenA = lengthM(clip.features);
    polyCutHa += Math.max(0, areaB - areaA) / 10000;
    lineCutKm += Math.max(0, lenB - lenA) / 1000;
    if (clip.counts.bo || clip.counts.cat) anyTrafficChange = true;
    if (!dry) {
      writeJson(item.local, { type: 'FeatureCollection', features: clip.features });
      const zip = item.local.replace(/\.geojson$/i, '.zip');
      if (fs.existsSync(zip)) fs.rmSync(zip);
    }
    allTrafficAfter.push(...clip.features);
    trafficStats.push({
      name: item.layer.name,
      before: beforeFeats.length,
      after: clip.features.length,
      bo: clip.counts.bo,
      cat: clip.counts.cat,
      giu: clip.counts.giu,
      cutHa: Math.round(Math.max(0, areaB - areaA) / 10) / 1000,
      cutKm: Math.round(Math.max(0, lenB - lenA)) / 1000
    });
    if (String(item.layer.file || '').startsWith('http')) {
      const object = `chuyen-nganh/v1/${slug}/giao-thong/${item.status}/${item.base}`;
      if (!dry) {
        uploads.push(await putGcs(object, fs.readFileSync(item.local), 'application/geojson'));
      }
    }
    // Cập nhật featureCount catalog
    item.layer.featureCount = clip.features.length;
  }

  const beforeOv = overflowPct(allTrafficBefore, boundary);
  const afterOv = overflowPct(allTrafficAfter, boundary);

  // SDD: chỉ lô đất giao thông
  const backupDir = path.join(repo, 'data/qhpk-pilot', slug);
  fs.mkdirSync(backupDir, { recursive: true });
  const sddPath = path.join(backupDir, 'su-dung-dat.json');
  let sddDoc;
  if (fs.existsSync(sddPath)) sddDoc = readJson(sddPath);
  else {
    try {
      sddDoc = await fetchJson(`projects/${slug}/su-dung-dat.json`);
      if (!dry) writeJson(sddPath, sddDoc);
    } catch (err) {
      sddDoc = { parcels: [] };
    }
  }
  const sdd = clipSddGtOnly(sddDoc, boundary);
  if (!dry && sdd.changed) {
    writeJson(sddPath, sdd.doc);
    uploads.push(await putGcs(
      `projects/${slug}/su-dung-dat.json`,
      Buffer.from(JSON.stringify(sdd.doc)),
      'application/json'
    ));
  } else if (!dry && !fs.existsSync(sddPath) && sddDoc.parcels) {
    writeJson(sddPath, sdd.doc);
  }

  const needTile = !noTiles && (anyTrafficChange || sdd.changed);
  return {
    slug,
    name,
    edgeM: SCHEME_EDGE_M,
    trafficLayers: trafficStats,
    before: { polyPct: +beforeOv.polyPct.toFixed(2), linePct: +beforeOv.linePct.toFixed(2), polyHa: +beforeOv.polyHa.toFixed(2), lineKm: +beforeOv.lineKm.toFixed(2) },
    after: { polyPct: +afterOv.polyPct.toFixed(2), linePct: +afterOv.linePct.toFixed(2), polyHa: +afterOv.polyHa.toFixed(2), lineKm: +afterOv.lineKm.toFixed(2) },
    cutHa: +polyCutHa.toFixed(3),
    cutKm: +lineCutKm.toFixed(3),
    sdd: {
      parcelsBefore: sdd.before,
      parcelsAfter: sdd.after,
      gtBefore: sdd.gtBefore,
      gtAfter: sdd.gtAfter,
      bo: sdd.counts.bo,
      cat: sdd.counts.cat,
      cutHa: +Math.max(0, (sdd.areaBefore - sdd.areaAfter) / 10000).toFixed(3),
      changed: sdd.changed
    },
    needTile,
    uploads: uploads.length,
    projectIndexReady
  };
}

async function main() {
  const schemesDoc = readJson(path.join(repo, 'public/data/chuyen-nganh/schemes.json'));
  const catalog = readJson(path.join(repo, 'public/data/chuyen-nganh/index.json'));
  const qhpk = (schemesDoc.schemes || schemesDoc).filter((s) => String(s.level) === 'QHPK');
  let projects;
  try {
    projects = await fetchJson('projects/index.json');
  } catch (err) {
    const cached = path.join(process.env.TEMP || '/tmp', 'qhpk-audit/index.json');
    if (!fs.existsSync(cached)) throw err;
    projects = readJson(cached);
  }
  const bySlug = new Map((projects.projects || []).map((p) => [p.slug, p]));

  const withB = [];
  const withoutB = [];
  for (const s of qhpk) {
    if (onlyArg && !onlyArg.includes(s.slug)) continue;
    const p = bySlug.get(s.slug);
    if (p && p.boundary) withB.push({ scheme: s, project: p });
    else withoutB.push({ slug: s.slug, name: s.name });
  }

  const rows = [];
  const tileSlugs = [];
  let n = 0;
  for (const { scheme, project } of withB) {
    if (n >= limitArg) break;
    n += 1;
    const boundary = schemeBoundaryOf([{ type: 'Feature', properties: {}, geometry: project.boundary }])
      || project.boundary;
    if (!boundary) {
      withoutB.push({ slug: scheme.slug, name: scheme.name, reason: 'boundary-unclosed' });
      continue;
    }
    process.stderr.write(`[${n}/${Math.min(withB.length, limitArg)}] ${scheme.name}\n`);
    const row = await processScheme(scheme, boundary, catalog.layers || [], true);
    rows.push(row);
    if (row.needTile) tileSlugs.push(scheme.slug);
  }

  if (!dry) {
    // Giữ JSON 2-space để diff catalog chỉ đổi featureCount.
    fs.writeFileSync(
      path.join(repo, 'public/data/chuyen-nganh/index.json'),
      `${JSON.stringify(catalog, null, 2)}\n`
    );
  }
  const tileResult = rebuildTiles(tileSlugs);

  const report = {
    saved: new Date().toISOString(),
    edgeM: SCHEME_EDGE_M,
    dry,
    clipped: rows.length,
    noBoundary: withoutB,
    tileSlugs,
    tileResult,
    rows: rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      cutHa: r.cutHa,
      cutKm: r.cutKm,
      before: r.before,
      after: r.after,
      sdd: r.sdd,
      needTile: r.needTile,
      uploads: r.uploads
    }))
  };
  if (!dry) writeJson(REPORT, report);
  console.log(JSON.stringify({
    clipped: report.clipped,
    noBoundary: withoutB.length,
    tiles: tileSlugs.length,
    worstBefore: rows.slice().sort((a, b) => Math.max(b.before.polyPct, b.before.linePct) - Math.max(a.before.polyPct, a.before.linePct)).slice(0, 8).map((r) => ({
      name: r.name,
      before: r.before,
      after: r.after,
      cutHa: r.cutHa,
      cutKm: r.cutKm
    }))
  }));
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
