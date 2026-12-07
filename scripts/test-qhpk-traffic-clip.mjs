// CI: giao thông QHPK không tràn ranh quá dung sai 5 m.
// - Unit clipSchemeTraffic
// - Báo cáo docs/qhpk-giao-thong-clip.json: mọi đồ án đã cắt ≤ 1,5% ngoài mask
// - Đo lại local (nếu có) và vài đồ án GCS nặng (Kim Long, KCN Phú Bài, Hương Chữ, Hương Văn, Tây Nam)
// - Phía Nam: không bịa đất GT nếu nguồn không có
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

globalThis.turf = turf;
const { clipSchemeTraffic, schemeBoundaryOf, SCHEME_EDGE_M } = await import('../public/js/schemeLotClip.js');
const { isTransportLand } = await import('../public/js/tt16Symbols.js');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TAY = '2-dieu-chinh-quy-hoach-phan-khu-trung-tam-van-hoa-tay-nam-86b103c6';
const NAM = 'qhpk-tt-phia-nam-0f29aa49';
const LIVE = [
  TAY,
  'qhpk-kim-long-b479902d',
  'qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-khu-cong-nghiep-6ab36a63',
  'qhpk-huong-chu-f46c7752',
  'qhpk-huong-van-3bf10273'
];
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const EDGE = SCHEME_EDGE_M;
const MAX_OUT_PCT = 1.5;
const REPORT = path.join(repo, 'docs/qhpk-giao-thong-clip.json');

function ring(x0, y0, x1, y1) {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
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

function skipTrafficFile(file) {
  return /dau-moi|mat-cat|mat_cat|đầu.?mối|mặt.?cắt/i.test(file);
}

function areaOutside(feature, mask) {
  const f = turf.feature(feature.geometry);
  const total = turf.area(f);
  if (!(total > 1)) return { total: 0, outside: 0 };
  let diff;
  try {
    diff = turf.difference(turf.featureCollection([f, turf.feature(mask)]));
  } catch {
    return { total, outside: 0 };
  }
  return { total, outside: diff ? turf.area(diff) : 0 };
}

function lineOutside(feature, mask) {
  const g = feature.geometry;
  const lines = g.type === 'LineString' ? [g.coordinates]
    : g.type === 'MultiLineString' ? g.coordinates : [];
  const poly = turf.feature(mask);
  let total = 0;
  let outside = 0;
  for (const coords of lines) {
    if (!coords || coords.length < 2) continue;
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1];
      const b = coords[i];
      const L = turf.length(turf.lineString([a, b]), { units: 'kilometers' }) * 1000;
      total += L;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let inside = false;
      try { inside = turf.booleanPointInPolygon(turf.point(mid), poly); } catch { inside = false; }
      if (!inside) outside += L;
    }
  }
  return { total, outside };
}

function overflowPct(features, boundary) {
  const mask = turf.buffer(turf.feature(boundary), EDGE, { units: 'meters', steps: 8 }).geometry;
  let polyT = 0; let polyO = 0; let lineT = 0; let lineO = 0;
  for (const f of features) {
    const g = f && f.geometry;
    if (!g) continue;
    if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const a = areaOutside(f, mask);
      polyT += a.total; polyO += a.outside;
    } else if (g.type === 'LineString' || g.type === 'MultiLineString') {
      const a = lineOutside(f, mask);
      lineT += a.total; lineO += a.outside;
    }
  }
  return {
    polyPct: polyT > 1 ? (100 * polyO) / polyT : 0,
    linePct: lineT > 1 ? (100 * lineO) / lineT : 0,
    polyT,
    lineT
  };
}

async function fetchJson(rel) {
  const res = await fetch(GCS + rel.replace(/^\//, ''));
  if (!res.ok) throw new Error(`GET ${rel} HTTP ${res.status}`);
  return res.json();
}

async function fetchUrlJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} HTTP ${res.status}`);
  return res.json();
}

function localBoundary(slug) {
  const candidates = [
    path.join(repo, 'data/chuyen-nganh', slug, 'sdd/quy-hoach/ranh-gioi-quy-hoach.geojson'),
    path.join(repo, 'data/chuyen-nganh', slug, 'sdd/quy-hoach/ranh-gioi-quy-hoach-a.geojson')
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    const b = schemeBoundaryOf(featuresOf(readJson(file)));
    if (b) return b;
  }
  return null;
}

function localTrafficFeatures(slug) {
  const dir = path.join(repo, 'data/chuyen-nganh', slug, 'giao-thong');
  if (!fs.existsSync(dir)) return [];
  const feats = [];
  for (const file of walk(dir)) {
    if (!file.endsWith('.geojson')) continue;
    if (skipTrafficFile(file)) continue;
    feats.push(...featuresOf(readJson(file)));
  }
  return feats;
}

// —— Unit: clipSchemeTraffic ——
{
  const boundary = { type: 'Polygon', coordinates: [ring(107.58, 16.46, 107.59, 16.47)] };
  const m = 1 / 111320;
  const insideLine = {
    type: 'Feature',
    properties: { nhan: 'trong' },
    geometry: { type: 'LineString', coordinates: [[107.582, 16.465], [107.585, 16.465]] }
  };
  const farLine = {
    type: 'Feature',
    properties: { nhan: 'ngoai' },
    geometry: { type: 'LineString', coordinates: [[107.592, 16.465], [107.594, 16.465]] }
  };
  const cutLine = {
    type: 'Feature',
    properties: { nhan: 'vat' },
    geometry: {
      type: 'LineString',
      coordinates: [[107.585, 16.465], [107.59 + 40 * m, 16.465]]
    }
  };
  const farPt = {
    type: 'Feature',
    properties: { nhan: 'cham' },
    geometry: { type: 'Point', coordinates: [107.595, 16.465] }
  };
  const clip = clipSchemeTraffic([insideLine, farLine, cutLine, farPt], boundary);
  assert.equal(clip.counts.giu >= 1, true);
  assert.equal(clip.counts.bo >= 2, true);
  assert.equal(clip.counts.cat >= 1, true);
  assert.ok(!clip.features.some((f) => f.properties.nhan === 'ngoai'));
  assert.ok(!clip.features.some((f) => f.properties.nhan === 'cham'));
  const vat = clip.features.find((f) => f.properties.nhan === 'vat');
  assert.ok(vat);
  const coords = vat.geometry.type === 'LineString'
    ? vat.geometry.coordinates
    : (vat.geometry.coordinates[0] || []);
  const mid = coords[Math.floor(coords.length / 2)] || coords[0];
  assert.ok(turf.booleanPointInPolygon(turf.point(mid), turf.feature(boundary)));
}

// —— Báo cáo cắt toàn bộ QHPK có ranh ——
assert.ok(fs.existsSync(REPORT), 'thiếu docs/qhpk-giao-thong-clip.json');
const report = readJson(REPORT);
assert.ok(Array.isArray(report.rows) && report.rows.length >= 30, 'báo cáo cắt quá ít đồ án');
for (const row of report.rows) {
  assert.ok(row.after.polyPct <= MAX_OUT_PCT, `${row.name} poly sau cắt ${row.after.polyPct}%`);
  assert.ok(row.after.linePct <= MAX_OUT_PCT, `${row.name} line sau cắt ${row.after.linePct}%`);
  if (row.sdd && row.sdd.gtBefore > 0) {
    assert.ok(row.sdd.gtAfter >= 1, `${row.name} mất hết lô đất giao thông trong ranh`);
  }
}

// —— Đo lại local mọi slug còn geojson giao thông ——
{
  const schemes = (readJson(path.join(repo, 'public/data/chuyen-nganh/schemes.json')).schemes || [])
    .filter((s) => String(s.level) === 'QHPK');
  let projects = null;
  try { projects = await fetchJson('projects/index.json'); }
  catch { projects = null; }
  const bySlug = new Map(((projects && projects.projects) || []).map((p) => [p.slug, p]));
  for (const s of schemes) {
    const feats = localTrafficFeatures(s.slug);
    if (!feats.length) continue;
    let boundary = localBoundary(s.slug);
    if (!boundary) {
      const p = bySlug.get(s.slug);
      if (p && p.boundary) boundary = schemeBoundaryOf([{ type: 'Feature', geometry: p.boundary }]) || p.boundary;
    }
    if (!boundary) continue;
    const ov = overflowPct(feats, boundary);
    assert.ok(ov.polyPct <= MAX_OUT_PCT, `local ${s.name || s.slug} poly ${ov.polyPct.toFixed(2)}%`);
    assert.ok(ov.linePct <= MAX_OUT_PCT, `local ${s.name || s.slug} line ${ov.linePct.toFixed(2)}%`);
  }
}

// —— Live GCS vài đồ án nặng (Class B có trần) ——
{
  const catalog = readJson(path.join(repo, 'public/data/chuyen-nganh/index.json'));
  let projects;
  try { projects = await fetchJson('projects/index.json'); }
  catch (err) {
    console.log('test-qhpk-traffic-clip: bỏ live GCS (không tải được projects/index)');
    projects = null;
  }
  if (projects) {
    const bySlug = new Map((projects.projects || []).map((p) => [p.slug, p]));
    for (const slug of LIVE) {
      const p = bySlug.get(slug);
      if (!p || !p.boundary) continue;
      const boundary = schemeBoundaryOf([{ type: 'Feature', geometry: p.boundary }]) || p.boundary;
      let feats = localTrafficFeatures(slug);
      if (!feats.length) {
        const layers = (catalog.layers || []).filter((l) => l.scheme === slug && l.sector === 'giao-thong'
          && String(l.file || '').startsWith('http') && !skipTrafficFile(String(l.file) + ' ' + String(l.name)));
        for (const layer of layers.slice(0, 4)) {
          try {
            const doc = await fetchUrlJson(layer.file);
            feats.push(...featuresOf(doc));
          } catch { /* bỏ lớp lỗi mạng */ }
        }
      }
      if (!feats.length) continue;
      const ov = overflowPct(feats, boundary);
      assert.ok(ov.polyPct <= MAX_OUT_PCT, `live ${slug} poly ${ov.polyPct.toFixed(2)}%`);
      assert.ok(ov.linePct <= MAX_OUT_PCT, `live ${slug} line ${ov.linePct.toFixed(2)}%`);
    }
  }
}

// —— Tây Nam: vẫn còn lô đất giao thông ——
{
  const sddLocal = path.join(repo, 'data/qhpk-pilot', TAY, 'su-dung-dat.json');
  let sdd;
  if (fs.existsSync(sddLocal)) sdd = readJson(sddLocal);
  else {
    try { sdd = await fetchJson(`projects/${TAY}/su-dung-dat.json`); }
    catch { sdd = { parcels: [] }; }
  }
  const gt = (sdd.parcels || []).filter((p) => isTransportLand('', p.layer || '', p.name || ''));
  assert.ok(gt.length >= 1, 'Tây Nam mất lô đất giao thông sau cắt');
}

// —— Phía Nam: nguồn SDD gần như không có đất GT; không bịa ——
{
  const cache = path.join(repo, '.cache/gishue/22872');
  let sourceGt = 0;
  if (fs.existsSync(cache)) {
    const sddCache = walk(cache).find((f) => /chucnangsudungdat/i.test(path.basename(f)));
    if (sddCache) {
      const doc = readJson(sddCache);
      const rows = Array.isArray(doc) ? doc : (doc.rows || []);
      sourceGt = rows.filter((r) => {
        const chu = String(r.chucnangsudungdat || r.chucnangsu || '');
        const loai = String(r.loaidat || '');
        return isTransportLand('', chu, '') || isTransportLand('', loai, '')
          || /đất giao thông/i.test(chu) || /đất giao thông/i.test(loai);
      }).length;
    }
  }
  let sdd;
  const sddLocal = path.join(repo, 'data/qhpk-pilot', NAM, 'su-dung-dat.json');
  if (fs.existsSync(sddLocal)) sdd = readJson(sddLocal);
  else {
    try { sdd = await fetchJson(`projects/${NAM}/su-dung-dat.json`); }
    catch { sdd = { parcels: [] }; }
  }
  const gt = (sdd.parcels || []).filter((p) => isTransportLand('', p.layer || '', p.name || ''));
  if (sourceGt >= 5) {
    assert.ok(gt.length >= 1, `QHPK TT phía Nam: nguồn có ${sourceGt} GT nhưng projects không có lô đất giao thông`);
  }
  const index = readJson(path.join(repo, 'public/data/chuyen-nganh/index.json'));
  const road = (index.layers || []).some((row) => row.scheme === NAM && row.sector === 'giao-thong'
    && /mặt đường|mat duong/i.test(String(row.name || '')) && row.geomType === 'Polygon');
  assert.ok(road, 'QHPK TT phía Nam thiếu lớp Mặt đường bộ polygon trong catalog');
}

console.log('test-qhpk-traffic-clip: ok');
