// Cắt phần chồng lấn QHC trung tâm: giai đoạn mới hơn đè cũ (S2 > S1 > S0).
// Cùng giai đoạn: không cắt — chỉ liệt kê mẫu.
// Quy tắc giữ/bỏ: còn lại < 10% gốc hoặc < 50 m² → bỏ nếu được lô mới phủ/sát;
// multipolygon: bỏ mảnh vụn < 50 m² hoặc dải hẹp (bề rộng tương đương < 2 m).
// Chạy: node scripts/cut-qhc-center-overlap.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import area from '@turf/area';
import bbox from '@turf/bbox';
import buffer from '@turf/buffer';
import length from '@turf/length';
import simplify from '@turf/simplify';
import RBush from 'rbush';
import { difference, intersection, union } from 'polyclip-ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SDD = path.join(root, 'public/data/qhc2045/sdd.json');
const SEA = 31;
const STAGE = ['S0', 'S1', 'S2'];
const MIN_KEEP_M2 = 50;
const MIN_KEEP_RATIO = 0.1;
const MIN_CUT_M2 = 0.5;
const MIN_OVERLAP_M2 = 5;
const MAX_RINGS_POINTS = 8000;
const SAME_LIMIT = 40;
const SLIVER_WIDTH_M = 2;
const NEAR_BUFFER_M = 5;
const GAP_KEEP_M2 = 50;
const SLIVER_MAX_M2 = 500;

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

function featOf(multi) {
  return { type: 'Feature', properties: {}, geometry: fromMulti(multi) };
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
    return area(featOf(multi));
  } catch {
    return 0;
  }
}

function periMOf(polyCoords) {
  try {
    // Chu vi vòng ngoài (m): turf.length trên LineString ring, đơn vị kilometers → m.
    const ring = polyCoords[0];
    if (!ring || ring.length < 2) return 0;
    const line = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: ring }
    };
    return length(line, { units: 'kilometers' }) * 1000;
  } catch {
    return 0;
  }
}

function polyAreaM2(polyCoords) {
  try {
    return area({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: polyCoords }
    });
  } catch {
    return 0;
  }
}

/**
 * Dải vụn: chỉ khi diện tích < 500 m² VÀ bề rộng tương đương 2A/P < 2 m.
 * Mảnh ≥ 500 m² không coi là vụn (trừ quy tắc bỏ cả lô còn < 10% gốc).
 */
function isSliverPoly(polyCoords) {
  const a = polyAreaM2(polyCoords);
  if (!(a > 0) || a >= SLIVER_MAX_M2) return false;
  const p = periMOf(polyCoords);
  if (!(p > 0)) return a < MIN_KEEP_M2;
  return (2 * a) / p < SLIVER_WIDTH_M;
}

function isDroppablePiece(polyCoords) {
  const a = polyAreaM2(polyCoords);
  return a < MIN_KEEP_M2 || isSliverPoly(polyCoords);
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

function unionMany(list) {
  if (!list.length) return null;
  let acc = list[0];
  for (let i = 1; i < list.length; i += 1) {
    try {
      const next = union(acc, list[i]);
      if (next && next.length) acc = next;
    } catch { /* giữ acc */ }
  }
  return acc;
}

/** Diện tích của multi không được phủ (kể cả buffer sát) bởi cutterMulti. */
function uncoveredM2(pieceMulti, coverMulti) {
  if (!pieceMulti || !pieceMulti.length) return 0;
  if (!coverMulti || !coverMulti.length) return areaM2Of(pieceMulti);
  let cover = coverMulti;
  try {
    const buf = buffer(featOf(coverMulti), NEAR_BUFFER_M, { units: 'meters' });
    const bm = toMulti(buf && buf.geometry);
    if (bm && bm.length) cover = bm;
  } catch { /* dùng cover gốc */ }
  const rest = differenceSafe(pieceMulti, cover);
  if (rest == null) return 0; // coi như phủ được nếu diff lỗi
  return areaM2Of(rest);
}

/**
 * Tách multipolygon: bỏ mảnh vụn/dải hẹp nếu phần hở (không sát lô mới) ≤ 50 m².
 * Trả về { kept, droppedPieces, keptForced }.
 */
function pruneFragments(multi, coverMulti) {
  if (!multi || !multi.length) return { kept: null, droppedPieces: 0, keptForced: [] };
  if (multi.length === 1) {
    // Một mảnh: chỉ đánh giá nguyên khối ở bước ngoài.
    return { kept: multi, droppedPieces: 0, keptForced: [] };
  }
  const kept = [];
  const keptForced = [];
  let droppedPieces = 0;
  for (const poly of multi) {
    const a = polyAreaM2(poly);
    if (!isDroppablePiece(poly)) {
      kept.push(poly);
      continue;
    }
    const gap = uncoveredM2([poly], coverMulti);
    if (gap > GAP_KEEP_M2) {
      kept.push(poly);
      keptForced.push({
        areaM2: Math.round(a),
        gapM2: Math.round(gap),
        reason: isSliverPoly(poly) ? 'sliver-gap' : 'small-gap'
      });
    } else {
      droppedPieces += 1;
    }
  }
  return {
    kept: kept.length ? kept : null,
    droppedPieces,
    keptForced
  };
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
  partialCut: 0,
  cutAreaM2: 0,
  dropped: [],
  droppedFragments: 0,
  keptForcedFragments: [],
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

  let cur = row.multi || row.origMulti;
  const before = areaM2Of(cur);
  const used = [];
  const cutterMultis = [];

  for (const p of list) {
    const neu = byId.get(p.newId);
    if (!neu) continue;
    cutterMultis.push(neu.origMulti || neu.multi);
    let rest = differenceSafe(cur, neu.origMulti || neu.multi);
    let gained = rest == null ? 0 : Math.max(0, areaM2Of(cur) - areaM2Of(rest));
    if (rest == null || gained < MIN_CUT_M2) {
      const baseScan = (() => {
        try {
          return toMulti(simplifyFeature(featOf(cur)).geometry);
        } catch {
          return cur;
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
      }
    }
    cur = rest;
    used.push(p.newId);
    if (!cur || !cur.length) break;
  }

  if (!used.length) continue;

  const coverMulti = unionMany(cutterMultis.filter(Boolean));
  let after = areaM2Of(cur);
  let removed = Math.max(0, before - after);
  if (removed < 1e-6 && after >= MIN_KEEP_M2) continue;

  // Lọc mảnh vụn multipolygon
  let fragDropped = 0;
  if (cur && cur.length > 1) {
    const pruned = pruneFragments(cur, coverMulti);
    fragDropped = pruned.droppedPieces;
    cutStats.droppedFragments += fragDropped;
    if (pruned.keptForced.length) {
      cutStats.keptForcedFragments.push({
        id: row.id,
        pieces: pruned.keptForced
      });
    }
    cur = pruned.kept;
    after = areaM2Of(cur);
    removed = Math.max(0, before - after);
  }

  row.cutHa = removed / 10000;
  row.cutters = used;
  cutStats.cutAreaM2 += removed;
  cutStats.cutFeatures += 1;

  const ratio = before > 0 ? after / before : 0;
  const remainAllDroppable = !!(cur && cur.length && cur.every((poly) => isDroppablePiece(poly)));
  // Bỏ hẳn lô cũ: còn < 10% gốc, hoặc < 50 m², hoặc mọi mảnh đều vụn/dải hẹp.
  const tinyRemain = !cur || !cur.length || after < MIN_KEEP_M2 || ratio < MIN_KEEP_RATIO || remainAllDroppable;

  if (tinyRemain) {
    // after < 50 → gap không thể > 50, bỏ thẳng. Còn lại: chỉ bỏ nếu hở ≤ 50 m² (sát lô mới).
    const gap = (!cur || !cur.length || after < MIN_KEEP_M2)
      ? 0
      : uncoveredM2(cur, coverMulti);
    if (gap > GAP_KEEP_M2 && cur && cur.length) {
      row.multi = cur;
      row.props.a = +(after / 10000).toFixed(3);
      cutStats.partialCut += 1;
      cutStats.keptForcedFragments.push({
        id: row.id,
        pieces: [{
          areaM2: Math.round(after),
          gapM2: Math.round(gap),
          ratio: +ratio.toFixed(4),
          reason: ratio < MIN_KEEP_RATIO ? 'ratio-gap' : (remainAllDroppable ? 'sliver-gap' : 'remain-gap')
        }]
      });
    } else {
      row.dropped = true;
      row.multi = null;
      cutStats.dropped.push({
        id: row.id,
        stage: row.stage,
        code: row.code,
        beforeM2: Math.round(before),
        afterM2: Math.round(after),
        ratio: +ratio.toFixed(4),
        cutBy: used.slice(0, 12),
        replacedBy: used[0] || null,
        reason: !cur || !cur.length
          ? 'empty'
          : (ratio < MIN_KEEP_RATIO ? 'ratio<10%' : (after < MIN_KEEP_M2 ? 'area<50' : 'sliver'))
      });
      if (fragDropped === 0 && after > 0) {
        cutStats.droppedFragments += cur && cur.length > 1 ? cur.length : 1;
      }
    }
  } else {
    row.multi = cur;
    row.props.a = +(after / 10000).toFixed(3);
    cutStats.partialCut += 1;
  }

  if (n % 100 === 0) {
    console.error(
      `cutting ${n}/${cuttersByOld.size} cut=${cutStats.cutFeatures} drop=${cutStats.dropped.length} frag=${cutStats.droppedFragments}`
    );
  }
}
console.error(
  `cut done features=${cutStats.cutFeatures} partial=${cutStats.partialCut} drop=${cutStats.dropped.length} frag=${cutStats.droppedFragments} ha=${(cutStats.cutAreaM2 / 10000).toFixed(3)} ${Date.now() - t0}ms`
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

const dropExamples = cutStats.dropped.slice(0, 5).map((d) => ({
  old: d.id,
  new: d.replacedBy,
  cutBy: d.cutBy,
  beforeM2: d.beforeM2,
  afterM2: d.afterM2,
  ratio: d.ratio
}));

const report = {
  ok: true,
  source: 'public/data/qhc2045/sdd.json',
  note: 'Cat S2>S1>S0. Bo lo cu neu con <10% goc hoac <50 m2. Manh vun: <500 m2 va be rong 2A/P <2 m; khong bo manh >=500 m2. Khong tao ho >50 m2. Cung giai doan chi liet ke.',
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
  partialCut: cutStats.partialCut,
  cutAreaHa: +(cutStats.cutAreaM2 / 10000).toFixed(3),
  droppedCount: cutStats.dropped.length,
  dropped: cutStats.dropped,
  droppedExamples: dropExamples,
  droppedFragments: cutStats.droppedFragments,
  keptForcedFragments: cutStats.keptForcedFragments.slice(0, 40),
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
  partialCut: report.partialCut,
  cutAreaHa: report.cutAreaHa,
  droppedCount: report.droppedCount,
  droppedFragments: report.droppedFragments,
  droppedExamples: dropExamples,
  sameStagePairsSample: report.sameStagePairsSample,
  afterFeatures: report.after.features,
  elapsedMs: report.elapsedMs,
  reportFile
};
fs.writeFileSync(path.join(outDir, 'qhc-center-cut-summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
console.error('wrote', SDD, 'and', reportFile);
