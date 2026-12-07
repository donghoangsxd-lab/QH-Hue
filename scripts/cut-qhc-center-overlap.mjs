// Cắt phần chồng lấn QHC trung tâm: giai đoạn mới hơn đè cũ (S2 > S1 > S0).
// Cùng giai đoạn: không cắt — chỉ liệt kê mẫu. Chạy: node scripts/cut-qhc-center-overlap.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import area from '@turf/area';
import bbox from '@turf/bbox';
import simplify from '@turf/simplify';
import RBush from 'rbush';
import { difference, intersection } from 'polyclip-ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SDD = path.join(root, 'public/data/qhc2045/sdd.json');
const SEA = 31;
const STAGE = ['S0', 'S1', 'S2'];
const MIN_KEEP_M2 = 1;
const MIN_CUT_M2 = 0.5;
const MIN_OVERLAP_M2 = 5;
const MAX_RINGS_POINTS = 8000;
const SAME_LIMIT = 40;

const t0 = Date.now();
const doc = JSON.parse(fs.readFileSync(SDD, 'utf8'));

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

function fromMulti(parts) {
  if (!parts || !parts.length) return null;
  if (parts.length === 1) return { type: 'Polygon', coordinates: parts[0] };
  return { type: 'MultiPolygon', coordinates: parts };
}

function simplifyFeature(feature) {
  try {
    return simplify(feature, { tolerance: 1e-6, highQuality: false, mutate: false });
  } catch {
    return feature;
  }
}

function areaM2Of(multi) {
  if (!multi || !multi.length) return 0;
  try {
    return area({ type: 'Feature', properties: {}, geometry: fromMulti(multi) });
  } catch {
    return 0;
  }
}

function differenceSafe(base, cutter) {
  if (!base || !base.length) return null;
  if (!cutter || !cutter.length) return base;
  try {
    return difference(base, cutter);
  } catch {
    return null;
  }
}

function overlapM2(aMulti, bMulti) {
  let parts;
  try {
    parts = intersection(aMulti, bMulti);
  } catch {
    return null;
  }
  if (!parts || !parts.length) return null;
  const m2 = areaM2Of(parts);
  return m2 > MIN_OVERLAP_M2 ? m2 : null;
}

const rows = [];
let skippedComplex = 0;
(doc.features || []).forEach((f, index) => {
  const g = f?.geometry;
  const p = f?.properties || {};
  if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) {
    rows.push({ index, keepRaw: true, feature: f });
    return;
  }
  const t = Number(p.t);
  const sea = Number(p.c) === SEA;
  // Giữ geometry gốc để ghi file; bản simplify chỉ dùng quét/cắt.
  const rawFeat = { type: 'Feature', properties: {}, geometry: g };
  const simpFeat = simplifyFeature(rawFeat);
  const multi = toMulti(simpFeat.geometry);
  const origMulti = toMulti(g);
  if (!multi || !multi.length || !origMulti) {
    rows.push({ index, keepRaw: true, feature: f });
    return;
  }
  const pts = countPts(multi);
  if (!sea && Number.isInteger(t) && t >= 0 && t <= 2 && pts > MAX_RINGS_POINTS) {
    skippedComplex += 1;
    rows.push({
      index,
      id: `TT-${index}`,
      keepRaw: false,
      skipCut: true,
      t,
      stage: STAGE[t],
      code: p.c,
      sea,
      props: { ...p },
      origMulti,
      multi: origMulti,
      pts,
      minX: 0,
      minY: 0,
      maxX: 0,
      maxY: 0,
      cutHa: 0,
      cutters: [],
      dropped: false
    });
    return;
  }
  let b;
  try {
    b = bbox(simpFeat);
  } catch {
    rows.push({ index, keepRaw: true, feature: f });
    return;
  }
  rows.push({
    index,
    id: `TT-${index}`,
    t: Number.isInteger(t) ? t : null,
    stage: Number.isInteger(t) && t >= 0 && t <= 2 ? STAGE[t] : null,
    code: p.c,
    sea,
    props: { ...p },
    // scanMulti: bản simplify để quét nhanh; origMulti để cắt/ghi
    scanMulti: multi,
    origMulti,
    multi: origMulti,
    pts,
    minX: b[0],
    minY: b[1],
    maxX: b[2],
    maxY: b[3],
    cutHa: 0,
    cutters: [],
    dropped: false,
    skipCut: sea || !(Number.isInteger(t) && t >= 0 && t <= 2)
  });
});

const cuttable = rows.filter((r) => !r.keepRaw && !r.skipCut && !r.sea && r.t != null);
const byStage = [[], [], []];
cuttable.forEach((r) => byStage[r.t].push(r));
const byId = new Map(rows.filter((r) => r.id).map((r) => [r.id, r]));

console.error(
  `loaded cuttable=${cuttable.length} skipComplex=${skippedComplex} S0=${byStage[0].length} S1=${byStage[1].length} S2=${byStage[2].length} in ${Date.now() - t0}ms`
);

function treeOf(list) {
  const tree = new RBush();
  tree.load(list);
  return tree;
}

function scanCross(left, right, label) {
  const tree = treeOf(right);
  const hits = [];
  let checked = 0;
  left.forEach((a, i) => {
    tree.search(a).forEach((b) => {
      checked += 1;
      const m2 = overlapM2(a.scanMulti, b.scanMulti);
      if (m2 == null) return;
      hits.push({ oldId: a.id, newId: b.id, m2, stages: `${a.stage}x${b.stage}` });
    });
    if ((i + 1) % 400 === 0 || i + 1 === left.length) {
      console.error(`${label}: ${i + 1}/${left.length} checked=${checked} hits=${hits.length} ${Date.now() - t0}ms`);
    }
  });
  return hits;
}

const pairs = [
  ...scanCross(byStage[0], byStage[1], 'S0xS1'),
  ...scanCross(byStage[0], byStage[2], 'S0xS2'),
  ...scanCross(byStage[1], byStage[2], 'S1xS2')
];
console.error(`pairs total=${pairs.length} ${Date.now() - t0}ms`);

const cuttersByOld = new Map();
pairs.forEach((p) => {
  if (!cuttersByOld.has(p.oldId)) cuttersByOld.set(p.oldId, []);
  cuttersByOld.get(p.oldId).push(p);
});

const cutStats = {
  cutFeatures: 0,
  cutAreaM2: 0,
  dropped: [],
  sameStage: [],
  cutFails: [],
  pairCount: pairs.length,
  skippedComplex
};

let n = 0;
for (const [oldId, list] of cuttersByOld) {
  n += 1;
  const row = byId.get(oldId);
  if (!row || row.skipCut) continue;
  // Cắt trên geometry gốc (không simplify) để giữ hình thật.
  let cur = row.multi || row.origMulti;
  const before = areaM2Of(cur);
  const used = [];
  for (const p of list) {
    const neu = byId.get(p.newId);
    if (!neu) continue;
    let rest = differenceSafe(cur, neu.origMulti || neu.multi);
    let gained = rest == null ? 0 : Math.max(0, areaM2Of(cur) - areaM2Of(rest));
    // Phần dư do simplify: cắt trong không gian scan rồi ghi lại.
    if (rest == null || gained < MIN_CUT_M2) {
      const baseScan = (() => {
        try {
          return toMulti(simplifyFeature({
            type: 'Feature',
            properties: {},
            geometry: fromMulti(cur)
          }).geometry);
        } catch {
          return neu.scanMulti ? cur : cur;
        }
      })();
      const rest2 = differenceSafe(baseScan || cur, neu.scanMulti || neu.origMulti || neu.multi);
      if (rest2 == null) {
        if (rest == null) {
          cutStats.cutFails.push({ id: oldId, newId: p.newId, reason: 'difference' });
          continue;
        }
      } else {
        rest = rest2;
        gained = Math.max(0, areaM2Of(cur) - areaM2Of(rest));
      }
    }
    cur = rest;
    used.push(p.newId);
    if (!cur.length) break;
  }
  const after = areaM2Of(cur);
  const removed = Math.max(0, before - after);
  if (!used.length) continue;
  // Luôn giữ kết quả nếu đã difference thành công (kể cả sliver).
  if (removed < 1e-6 && after >= MIN_KEEP_M2) continue;

  row.cutHa = removed / 10000;
  row.cutters = used;
  cutStats.cutAreaM2 += removed;
  cutStats.cutFeatures += 1;

  if (!cur.length || after < MIN_KEEP_M2) {
    row.dropped = true;
    row.multi = null;
    cutStats.dropped.push({
      id: row.id,
      stage: row.stage,
      code: row.code,
      beforeM2: Math.round(before),
      afterM2: Math.round(after),
      cutBy: used.slice(0, 12)
    });
  } else {
    row.multi = cur;
    row.props.a = +(after / 10000).toFixed(3);
  }
  if (n % 100 === 0) {
    console.error(`cutting ${n}/${cuttersByOld.size} cut=${cutStats.cutFeatures} drop=${cutStats.dropped.length}`);
  }
}
console.error(
  `cut done features=${cutStats.cutFeatures} drop=${cutStats.dropped.length} ha=${(cutStats.cutAreaM2 / 10000).toFixed(3)} ${Date.now() - t0}ms`
);

STAGE.forEach((stage, ti) => {
  const list = byStage[ti].filter((r) => !r.dropped && r.multi);
  const tree = treeOf(list);
  const seen = new Set();
  let hits = 0;
  for (let i = 0; i < list.length && hits < SAME_LIMIT; i += 1) {
    const a = list[i];
    for (const b of tree.search(a)) {
      if (hits >= SAME_LIMIT || a.index >= b.index) continue;
      const key = `${a.index}|${b.index}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const m2 = overlapM2(a.scanMulti || a.multi, b.scanMulti || b.multi);
      if (m2 == null) continue;
      cutStats.sameStage.push({
        a: a.id,
        b: b.id,
        stage,
        m2: Math.round(m2),
        ha: +(m2 / 10000).toFixed(4),
        codeA: a.code,
        codeB: b.code
      });
      hits += 1;
    }
  }
  console.error(`${stage}x${stage}: sample hits=${hits}`);
});
cutStats.sameStage.sort((x, y) => y.m2 - x.m2);

const outFeatures = [];
rows.forEach((r) => {
  if (r.keepRaw) {
    outFeatures.push(r.feature);
    return;
  }
  if (r.dropped || !r.multi) return;
  outFeatures.push({
    type: 'Feature',
    properties: r.props,
    geometry: fromMulti(r.multi)
  });
});

fs.writeFileSync(SDD, JSON.stringify({
  type: doc.type || 'FeatureCollection',
  zones: doc.zones,
  stages: doc.stages,
  notes: doc.notes,
  features: outFeatures
}));

const report = {
  ok: true,
  source: 'public/data/qhc2045/sdd.json',
  note: 'Cat chong khac giai doan: S2>S1>S0. Cung giai doan khong cat (mau). Bo o con lai < 1 m2.',
  elapsedMs: Date.now() - t0,
  before: {
    features: (doc.features || []).length,
    S0: byStage[0].length,
    S1: byStage[1].length,
    S2: byStage[2].length,
    skippedComplex
  },
  after: {
    features: outFeatures.length,
    S0: byStage[0].filter((r) => !r.dropped).length,
    S1: byStage[1].filter((r) => !r.dropped).length,
    S2: byStage[2].filter((r) => !r.dropped).length
  },
  pairCount: cutStats.pairCount,
  cutFeatures: cutStats.cutFeatures,
  cutAreaHa: +(cutStats.cutAreaM2 / 10000).toFixed(3),
  droppedCount: cutStats.dropped.length,
  dropped: cutStats.dropped,
  cutFails: cutStats.cutFails,
  sameStagePairsSample: cutStats.sameStage.length,
  sameStageAreaHaSample: +cutStats.sameStage.reduce((s, h) => s + h.ha, 0).toFixed(3),
  sameStageExamples: cutStats.sameStage.slice(0, 40)
};

const outDir = path.join(root, 'artifacts');
fs.mkdirSync(outDir, { recursive: true });
const reportFile = path.join(outDir, 'qhc-center-cut-report.json');
fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
const summary = {
  ok: report.ok,
  pairCount: report.pairCount,
  cutFeatures: report.cutFeatures,
  cutAreaHa: report.cutAreaHa,
  droppedCount: report.droppedCount,
  sameStagePairsSample: report.sameStagePairsSample,
  afterFeatures: report.after.features,
  elapsedMs: report.elapsedMs,
  reportFile
};
fs.writeFileSync(path.join(outDir, 'qhc-center-cut-summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
console.error('wrote', SDD, 'and', reportFile);
