// Báo cáo chồng lấn ô đất QHC trung tâm giữa các giai đoạn S0/S1/S2.
// Chỉ báo cáo — không xóa/cắt geometry.
// Chạy: node scripts/report-qhc-center-overlap.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import area from '@turf/area';
import bbox from '@turf/bbox';
import simplify from '@turf/simplify';
import RBush from 'rbush';
import { intersection } from 'polyclip-ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SDD = path.join(root, 'public/data/qhc2045/sdd.json');
const SEA = 31;
const STAGE = ['S0', 'S1', 'S2'];
const MAX_EXAMPLES = 12;
const MIN_OVERLAP_M2 = 5;
// Bỏ qua cặp nếu một ô quá phức tạp (tránh treo polyclip); vẫn đếm ứng viên bbox.
const MAX_RINGS_POINTS = 8000;

const t0 = Date.now();
const doc = JSON.parse(fs.readFileSync(SDD, 'utf8'));
const zones = Array.isArray(doc.zones) ? doc.zones : [];

function countPts(multi) {
  let n = 0;
  for (const poly of multi) {
    for (const ring of poly) n += ring.length;
  }
  return n;
}

function toMulti(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') return [geom.coordinates];
  if (geom.type === 'MultiPolygon') return geom.coordinates;
  return null;
}

function simplifyFeature(feature) {
  try {
    return simplify(feature, { tolerance: 1e-6, highQuality: false, mutate: false });
  } catch {
    return feature;
  }
}

const feats = [];
let skippedComplex = 0;
(doc.features || []).forEach((f, index) => {
  const g = f?.geometry;
  const p = f?.properties || {};
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) return;
  if (Number(p.c) === SEA) return;
  const t = Number(p.t);
  if (!Number.isInteger(t) || t < 0 || t > 2) return;
  const raw = { type: 'Feature', properties: { id: `TT-${index}`, t }, geometry: g };
  const feature = simplifyFeature(raw);
  const multi = toMulti(feature.geometry);
  if (!multi || !multi.length) return;
  const pts = countPts(multi);
  if (pts > MAX_RINGS_POINTS) {
    skippedComplex += 1;
    return;
  }
  let b;
  try { b = bbox(feature); } catch { return; }
  feats.push({
    id: `TT-${index}`,
    idx: feats.length,
    t,
    stage: STAGE[t],
    code: p.c,
    zone: zones[p.z] || '',
    aHa: Number(p.a) || null,
    multi,
    origMulti: toMulti(g),
    pts,
    feature,
    minX: b[0], minY: b[1], maxX: b[2], maxY: b[3]
  });
});

const byStage = [[], [], []];
feats.forEach((row) => byStage[row.t].push(row));
console.error(`loaded ${feats.length} feats (skipComplex=${skippedComplex}) S0=${byStage[0].length} S1=${byStage[1].length} S2=${byStage[2].length} in ${Date.now() - t0}ms`);

function overlapM2(a, b) {
  // Quét nhanh trên bản simplify; xác minh lại trên geometry gốc để loại nhiễu simplify.
  let parts;
  try {
    parts = intersection(a.multi, b.multi);
  } catch {
    return null;
  }
  if (!parts || !parts.length) return null;
  try {
    const geom = parts.length === 1
      ? { type: 'Polygon', coordinates: parts[0] }
      : { type: 'MultiPolygon', coordinates: parts };
    const m2 = area({ type: 'Feature', properties: {}, geometry: geom });
    if (!(m2 > MIN_OVERLAP_M2)) return null;
  } catch {
    return null;
  }
  if (a.origMulti && b.origMulti) {
    let origParts;
    try {
      origParts = intersection(a.origMulti, b.origMulti);
    } catch {
      return null;
    }
    if (!origParts || !origParts.length) return null;
    try {
      const geom = origParts.length === 1
        ? { type: 'Polygon', coordinates: origParts[0] }
        : { type: 'MultiPolygon', coordinates: origParts };
      const m2 = area({ type: 'Feature', properties: {}, geometry: geom });
      return m2 > MIN_OVERLAP_M2 ? m2 : null;
    } catch {
      return null;
    }
  }
  return null;
}

function scanCross(left, right, label) {
  const tree = new RBush();
  tree.load(right);
  const hits = [];
  let checked = 0;
  const t1 = Date.now();
  left.forEach((a, i) => {
    tree.search(a).forEach((b) => {
      checked += 1;
      const m2 = overlapM2(a, b);
      if (m2 == null) return;
      hits.push({
        a: a.id,
        b: b.id,
        stages: `${a.stage}×${b.stage}`,
        m2: Math.round(m2),
        ha: +(m2 / 10000).toFixed(4),
        codeA: a.code,
        codeB: b.code
      });
    });
    if ((i + 1) % 200 === 0) {
      console.error(`${label}: ${i + 1}/${left.length} checked=${checked} hits=${hits.length} ${Date.now() - t1}ms`);
    }
  });
  console.error(`${label}: done checked=${checked} hits=${hits.length} ${Date.now() - t1}ms`);
  return { hits, checked };
}

// Ưu tiên chồng giữa giai đoạn (yêu cầu chính). Cùng giai đoạn: quét nhanh hơn, chỉ báo vài ví dụ.
function scanSameSample(rows, label, limit = 40) {
  const tree = new RBush();
  tree.load(rows);
  const hits = [];
  const seen = new Set();
  const t1 = Date.now();
  for (let i = 0; i < rows.length && hits.length < limit; i += 1) {
    const a = rows[i];
    const cands = tree.search(a);
    for (let j = 0; j < cands.length && hits.length < limit; j += 1) {
      const b = cands[j];
      if (a.idx >= b.idx) continue;
      const key = `${a.idx}|${b.idx}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const m2 = overlapM2(a, b);
      if (m2 == null) continue;
      hits.push({
        a: a.id, b: b.id, stage: a.stage,
        m2: Math.round(m2), ha: +(m2 / 10000).toFixed(4)
      });
    }
  }
  console.error(`${label}: sample hits=${hits.length} ${Date.now() - t1}ms`);
  return hits;
}

const pairs = [
  scanCross(byStage[0], byStage[1], 'S0×S1'),
  scanCross(byStage[0], byStage[2], 'S0×S2'),
  scanCross(byStage[1], byStage[2], 'S1×S2')
];
const hits = pairs.flatMap((p) => p.hits);
const checked = pairs.reduce((s, p) => s + p.checked, 0);
const sameHits = [
  ...scanSameSample(byStage[0], 'S0×S0'),
  ...scanSameSample(byStage[1], 'S1×S1'),
  ...scanSameSample(byStage[2], 'S2×S2')
];

hits.sort((x, y) => y.m2 - x.m2);
sameHits.sort((x, y) => y.m2 - x.m2);

const byStagePair = {};
hits.forEach((h) => { byStagePair[h.stages] = (byStagePair[h.stages] || 0) + 1; });
const totalHa = hits.reduce((s, h) => s + h.ha, 0);

const report = {
  ok: true,
  source: 'public/data/qhc2045/sdd.json',
  note: 'Chỉ báo cáo — không xóa/cắt ô. S0=giữ nguyên PA, S1=QH 2030, S2=QH 2045. Cùng giai đoạn chỉ lấy mẫu tối đa 40 cặp/giai đoạn.',
  elapsedMs: Date.now() - t0,
  counts: {
    features: feats.length,
    skippedComplex,
    S0: byStage[0].length,
    S1: byStage[1].length,
    S2: byStage[2].length,
    pairsCheckedApprox: checked,
    overlapPairsCrossStage: hits.length,
    overlapPairsSameStageSample: sameHits.length,
    overlapAreaHaCrossStage: +totalHa.toFixed(3)
  },
  byStagePair,
  examplesCrossStage: hits.slice(0, MAX_EXAMPLES),
  examplesSameStage: sameHits.slice(0, MAX_EXAMPLES)
};

const outDir = path.join(root, 'artifacts');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'qhc-center-overlap-report.json');
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log('wrote', outFile);
