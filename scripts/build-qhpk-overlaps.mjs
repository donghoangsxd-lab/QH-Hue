// Vùng chồng ranh QHPK 1/2.000: giao từng cặp ranh, chốt đồ án hiệu lực mới hơn, ghi file tĩnh nhỏ.
//   node scripts/build-qhpk-overlaps.mjs --index /path/projects-index.json
// Không có --index thì tải một lần projects/index.json (một GET Class B), không ghi file đó vào repo.
// Ngày và số QĐ lấy từ schemes.json; thiếu ngày thì lấy sổ tay (qh-so-tay.json) cùng số QĐ.
// Quy tắc thắng: public/js/qhpkOverlap.js newerParty.
import fs from 'fs';
import area from '@turf/area';
import simplify from '@turf/simplify';
import { feature, featureCollection } from '@turf/helpers';
import { intersect } from '@turf/intersect';
import { planLevelOf } from '../public/js/generalPlan.js';
import { formatDecisionCite } from '../public/js/decisionCite.js';
import { newerParty, overlapTip, parseDecisionYmd, pointInGeom } from '../public/js/qhpkOverlap.js';
import { nameScore, mapIdOf } from '../public/js/soTayMatch.js';

const OUT = 'public/data/qhpk-overlaps.json';
const SCHEMES = 'public/data/chuyen-nganh/schemes.json';
const SO_TAY = 'public/data/qh-so-tay.json';
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/projects/index.json';
const SLIVER_M2 = 200;
const RULE = 'Ngày ban hành QĐ muộn hơn thắng. Cùng ngày, hoặc cả hai thiếu ngày: số QĐ lớn hơn thắng. Vẫn hòa: đứng sau trong catalog schemes.json thắng. Một bên có ngày, bên kia không: bên có ngày thắng.';

function argIndex(argv) {
  const i = argv.indexOf('--index');
  return i >= 0 ? argv[i + 1] : '';
}

async function readIndex(argv) {
  const file = argIndex(argv);
  if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const res = await fetch(GCS);
  if (!res.ok) throw new Error(`projects/index.json HTTP ${res.status}`);
  process.stderr.write(`GET projects/index.json ${res.headers.get('content-length') || '?'} B\n`);
  return res.json();
}

function polyOf(raw) {
  const g = raw && raw.type === 'Feature' ? raw.geometry : raw;
  if (!g) return null;
  if (g.type === 'Polygon' || g.type === 'MultiPolygon') return g;
  if (g.type !== 'GeometryCollection') return null;
  const parts = (g.geometries || []).filter((x) => x && (x.type === 'Polygon' || x.type === 'MultiPolygon'));
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  return {
    type: 'MultiPolygon',
    coordinates: parts.flatMap((p) => (p.type === 'Polygon' ? [p.coordinates] : p.coordinates))
  };
}

function bboxOf(geom) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const walk = (c) => {
    if (!c) return;
    if (typeof c[0] === 'number') {
      if (c[0] < minX) minX = c[0];
      if (c[1] < minY) minY = c[1];
      if (c[0] > maxX) maxX = c[0];
      if (c[1] > maxY) maxY = c[1];
      return;
    }
    for (let i = 0; i < c.length; i += 1) walk(c[i]);
  };
  walk(geom.coordinates);
  if (minX === Infinity) return null;
  return [minX, minY, maxX, maxY];
}

function boxesHit(a, b) {
  return a && b && a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

function roundGeom(geom) {
  const r = (n) => Math.round(n * 1e5) / 1e5;
  const mapC = (c) => (typeof c[0] === 'number' ? [r(c[0]), r(c[1])] : c.map(mapC));
  return { type: geom.type, coordinates: mapC(geom.coordinates) };
}

function coordCount(geom) {
  let n = 0;
  const walk = (c) => {
    if (!c) return;
    if (typeof c[0] === 'number') { n += 1; return; }
    c.forEach(walk);
  };
  walk(geom.coordinates);
  return n;
}

function tidy(geom) {
  let cur = geom;
  let tol = 0.00002;
  for (let i = 0; i < 4; i += 1) {
    try {
      const s = simplify(feature(cur), { tolerance: tol, highQuality: false, mutate: false });
      const g = polyOf(s.geometry);
      if (g && area(feature(g)) > SLIVER_M2) cur = g;
    } catch { /* giữ hình trước */ }
    if (coordCount(cur) <= 400) break;
    tol *= 2;
  }
  return roundGeom(cur);
}

function fold(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}

function tokens(value) {
  return new Set(fold(value).split(/[^a-z0-9]+/).filter((t) => t.length > 2));
}

function overlapScore(a, b) {
  const A = tokens(a);
  const B = tokens(b);
  let n = 0;
  A.forEach((t) => { if (B.has(t)) n += 1; });
  return n;
}

function loadSoTay() {
  const doc = JSON.parse(fs.readFileSync(SO_TAY, 'utf8'));
  const items = Array.isArray(doc.items) ? doc.items : [];
  const by = new Map();
  items.forEach((it) => {
    const num = String(it.quyetDinh || '').match(/(\d{1,6})/);
    if (!num) return;
    const key = num[1];
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(it);
  });
  return { by, items };
}

function labelFromItem(scheme, it) {
  return {
    label: it && it.ten ? it.ten : (scheme.name || scheme.tenQH),
    soTayDate: it && it.ngay ? it.ngay : '',
    soTayDecision: it && it.quyetDinh ? String(it.quyetDinh).replace(/\s+/g, '') : '',
    ma: it && it.ma ? it.ma : ''
  };
}

function bestNameItem(scheme, items) {
  const blob = `${scheme.name || ''} ${scheme.tenQH || ''}`;
  let best = null;
  let bestScore = 0;
  let second = 0;
  items.forEach((it) => {
    const score = Math.max(nameScore(blob, it.ten), nameScore(scheme.tenQH || '', it.ten));
    if (score > bestScore) {
      second = bestScore;
      best = it;
      bestScore = score;
    } else if (score > second) second = score;
  });
  const ok = bestScore >= 0.98 || (bestScore >= 0.75 && bestScore - second >= 0.08);
  return ok ? best : null;
}

function labelFor(scheme, soTay, items) {
  const num = String(scheme.decision || '').match(/(\d{1,6})/);
  const byNum = num ? (soTay.get(num[1]) || []) : [];
  let hit = null;
  let hitScore = 0;
  byNum.forEach((it) => {
    const score = overlapScore(`${scheme.name} ${scheme.tenQH}`, it.ten);
    if (score > hitScore) { hit = it; hitScore = score; }
  });
  const mid = Number(scheme.mapid);
  if (!hit && Number.isFinite(mid) && mid > 0) {
    const rows = items.filter((it) => (mapIdOf(it.linkGis) || mapIdOf(it.ghiChu)) === mid);
    if (rows.length === 1) hit = rows[0];
  }
  if (!hit) hit = bestNameItem(scheme, items);
  return labelFromItem(scheme, hit);
}

function partyOf(row, order, soTay, items) {
  const named = labelFor(row, soTay, items);
  let decision = row.decision || '';
  let decisionDate = row.decisionDate || '';
  let dateSource = parseDecisionYmd(decisionDate) ? 'schemes' : '';
  if (!decision && named.soTayDecision) {
    decision = named.soTayDecision;
    dateSource = 'so-tay';
  }
  if (!parseDecisionYmd(decisionDate) && named.soTayDate) {
    decisionDate = named.soTayDate;
    if (!dateSource) dateSource = 'so-tay';
  }
  const ymd = parseDecisionYmd(decisionDate);
  if (ymd) {
    const y = Math.floor(ymd / 10000);
    const m = Math.floor((ymd % 10000) / 100);
    const d = ymd % 100;
    decisionDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const cite = formatDecisionCite(decision, decisionDate);
  return {
    slug: row.slug,
    name: row.tenQH,
    label: named.label,
    decision,
    decisionDate,
    dateSource,
    cite,
    ma: named.ma,
    order
  };
}

function clipParty(p) {
  return {
    slug: p.slug,
    name: p.name,
    label: p.label,
    decision: p.decision,
    decisionDate: p.decisionDate,
    cite: p.cite,
    ma: p.ma,
    dateSource: p.dateSource
  };
}

async function main() {
  const index = await readIndex(process.argv);
  const projects = Array.isArray(index.projects) ? index.projects : [];
  const schemes = JSON.parse(fs.readFileSync(SCHEMES, 'utf8')).schemes || [];
  const bySlug = new Map();
  schemes.forEach((row, i) => {
    if (row && row.slug) bySlug.set(row.slug, { row, order: i });
  });
  const soTayPack = loadSoTay();
  const soTay = soTayPack.by;
  const soTayItems = soTayPack.items;
  const list = [];
  projects.forEach((p) => {
    if (!p || !p.slug || !p.tenQH) return;
    if (planLevelOf(p.tenQH) !== 'QHPK') return;
    const geom = polyOf(p.boundary);
    if (!geom) return;
    const meta = bySlug.get(p.slug);
    const scheme = meta ? meta.row : {};
    const order = meta ? meta.order : 100000;
    const row = {
      slug: p.slug,
      tenQH: p.tenQH,
      name: scheme.name || p.tenQH,
      decision: scheme.decision || '',
      decisionDate: scheme.decisionDate || '',
      mapid: Number(scheme.mapid) || 0,
      geom,
      box: bboxOf(geom)
    };
    list.push({ ...row, party: partyOf(row, order, soTay, soTayItems), order });
  });
  const pairs = [];
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      const a = list[i];
      const b = list[j];
      if (!boxesHit(a.box, b.box)) continue;
      let hit = null;
      try { hit = intersect(featureCollection([feature(a.geom), feature(b.geom)])); }
      catch { hit = null; }
      const geom = hit && polyOf(hit.geometry || hit);
      if (!geom) continue;
      const m2 = area(feature(geom));
      if (!(m2 > SLIVER_M2)) continue;
      const win = newerParty(a.party, b.party);
      const winner = win === 'a' ? a : b;
      const loser = win === 'a' ? b : a;
      const missingDate = !parseDecisionYmd(a.party.decisionDate) || !parseDecisionYmd(b.party.decisionDate);
      const tip = overlapTip(loser.party.label, winner.party.label, {
        areaM2: m2,
        citeA: loser.party.cite,
        citeB: winner.party.cite,
        yearA: a.party.decisionDate,
        yearB: b.party.decisionDate,
        winner: 'b'
      });
      pairs.push({
        areaM2: Math.round(m2),
        missingDate,
        winner: clipParty(winner.party),
        loser: clipParty(loser.party),
        tip,
        bbox: bboxOf(geom).map((n) => Math.round(n * 1e5) / 1e5),
        geom: tidy(geom)
      });
    }
  }
  pairs.sort((x, y) => y.areaM2 - x.areaM2 || x.loser.slug.localeCompare(y.loser.slug));
  const tx = list.find((s) => s.slug === 'qhpk-thuy-xuan-38831d2c');
  const tay = list.find((s) => s.slug === 'qhpk-tt-phia-tay-8e910b7b');
  if (tx && tay) {
    const sampleExclusive = (geom, other) => {
      const b = bboxOf(geom);
      for (let i = 0; i < 28; i += 1) {
        for (let j = 0; j < 28; j += 1) {
          const lng = b[0] + ((i + 0.5) / 28) * (b[2] - b[0]);
          const lat = b[1] + ((j + 0.5) / 28) * (b[3] - b[1]);
          if (pointInGeom(lng, lat, geom) && !pointInGeom(lng, lat, other)) {
            return [Math.round(lng * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5];
          }
        }
      }
      return null;
    };
    fs.writeFileSync('/tmp/qhpk-overlap-samples.json', JSON.stringify({
      thuyXuan: sampleExclusive(tx.geom, tay.geom),
      phiaTay: sampleExclusive(tay.geom, tx.geom)
    }));
  }
  const doc = { v: 1, rule: RULE, pairs };
  fs.writeFileSync(OUT, `${JSON.stringify(doc)}\n`);
  const bytes = fs.statSync(OUT).size;
  process.stdout.write(`schemes ${list.length} pairs ${pairs.length} bytes ${bytes}\n`);
  pairs.forEach((p) => {
    const flag = p.missingDate ? ' THIEU-NGAY' : '';
    process.stdout.write(
      `${(p.areaM2 / 10000).toFixed(2)}ha  thang ${p.winner.name}  cu ${p.loser.name}${flag}\n`
      + `  W ${p.winner.decision || '—'} ${p.winner.decisionDate || '—'} ${p.winner.dateSource || ''}\n`
      + `  L ${p.loser.decision || '—'} ${p.loser.decisionDate || '—'} ${p.loser.dateSource || ''}\n`
    );
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
