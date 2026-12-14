// Vùng chồng ranh QHPK 1/2.000: giao từng cặp ranh, chốt đồ án hiệu lực mới hơn, ghi file tĩnh nhỏ.
//   node scripts/build-qhpk-overlaps.mjs --index /path/projects-index.json
// Không có --index thì tải một lần projects/index.json (một GET Class B), không ghi file đó vào repo.
// Ngày QĐ: sổ tay dòng chính, ghép mapTenQH/slug đã gắn, rồi mapid, rồi số QĐ, rồi token tên.
// Không lấy ngày của dòng ĐCCB con. Quy tắc thắng: public/js/qhpkOverlap.js newerParty.
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';
import area from '@turf/area';
import simplify from '@turf/simplify';
import { feature, featureCollection } from '@turf/helpers';
import { intersect } from '@turf/intersect';
import { planLevelOf } from '../public/js/generalPlan.js';
import { formatDecisionCite } from '../public/js/decisionCite.js';
import { newerParty, overlapTip, parseDecisionYmd, pointInGeom } from '../public/js/qhpkOverlap.js';
import { mapIdOf, qdKey, zoneLetter } from '../public/js/soTayMatch.js';
import { isSupersededScheme } from '../public/js/supersededSchemes.js';

const OUT = 'public/data/qhpk-overlaps.json';
const SCHEMES = 'public/data/chuyen-nganh/schemes.json';
const SO_TAY = 'public/data/qh-so-tay.json';
const LINKED = 'public/data/qhc-xa/catalog.json';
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

const TOKEN_STOP = new Set([
  'va', 'tai', 'thuoc', 'khu', 'vuc', 'phuong', 'xa', 'thi', 'tran', 'huyen', 'quan',
  'thanh', 'pho', 'tp', 'hue', 'do', 'thi', 'cac', 'tren', 'dia', 'ban', 'nay',
  'mo', 'rong', 'den', 'dai', 'han', 'tam', 'nhin', 'ty', 'le',
  'qhpk', 'qhpkxd', 'qhctxd', 'qhct', 'qhc', 'xd', 'xay', 'dung', 'dieu', 'chinh'
]);

function deaccent(value) {
  return String(value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Bỏ dấu, bỏ tiền tố QHPK/QHPKXD/QHCTXD/Điều chỉnh và hậu tố «định hướng thành lập phường». Giữ «nam/bắc». */
export function planTokens(value) {
  let s = deaccent(value);
  s = s
    .replace(/\bqhctxd\b/g, ' ')
    .replace(/\bqhpkxd\b/g, ' ')
    .replace(/\bqhc\s*xd\b/g, ' ')
    .replace(/\b(quy hoach phan khu|quy hoach chi tiet|quy hoach chung|dieu chinh|xay dung)\b/g, ' ')
    .replace(/\bdinh huong thanh lap phuong\b/g, ' ')
    .replace(/\bden nam\b/g, ' ')
    .replace(/\b(1\s*\/\s*2\.?000|1\s*\/\s*500|1\s*\/\s*10\.?000|1\s*\/\s*25\.?000)\b/g, ' ')
    .replace(/\b(19|20)\d{2}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ');
  return s.split(' ').filter((t) => t && !TOKEN_STOP.has(t) && (t.length > 1 || /^[a-z]$/.test(t)));
}

function zoneOk(planName, itemTen) {
  const zone = zoneLetter(planName);
  if (!zone) return true;
  return zoneLetter(itemTen) === zone;
}

export function tokenJaccard(a, b) {
  const A = new Set(planTokens(a));
  const B = new Set(planTokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter += 1;
  return inter / (A.size + B.size - inter);
}

function pushMap(map, key, item) {
  const id = String(key || '').trim();
  if (!id) return;
  if (!map.has(id)) map.set(id, []);
  const list = map.get(id);
  if (!list.includes(item)) list.push(item);
}

/** Chỉ dòng sổ tay cha. Không đưa QĐ của dòng ĐCCB con vào chỉ mục. */
export function indexSoTayParents(items) {
  const parents = (Array.isArray(items) ? items : []).filter((it) => it && it.ma && it.loaiDong !== 'dccb');
  const byMapTen = new Map();
  const byMapId = new Map();
  const byQd = new Map();
  parents.forEach((it) => {
    pushMap(byMapTen, it.mapTenQH, it);
    (Array.isArray(it.mapTenQHs) ? it.mapTenQHs : []).forEach((name) => pushMap(byMapTen, name, it));
    pushMap(byMapTen, it.slug, it);
    const mid = mapIdOf(it.linkGis) || mapIdOf(it.ghiChu);
    if (mid) pushMap(byMapId, String(mid), it);
    const qd = qdKey(it.quyetDinh);
    if (qd) pushMap(byQd, qd, it);
  });
  return { parents, byMapTen, byMapId, byQd };
}

function betterName(ten, score, it, bestScore, best) {
  if (!best || score > bestScore) return true;
  if (score < bestScore) return false;
  const next = parseDecisionYmd(it.ngay) || 0;
  const prev = parseDecisionYmd(best.ngay) || 0;
  return next > prev;
}

function bestByName(ten, rows) {
  let best = null;
  let bestScore = -1;
  rows.forEach((it) => {
    if (!zoneOk(ten, it.ten)) return;
    const score = tokenJaccard(ten, it.ten);
    if (betterName(ten, score, it, bestScore, best)) { best = it; bestScore = score; }
  });
  return best;
}

/**
 * Ghép một đồ án bản đồ với dòng sổ tay cha.
 * Ưu tiên mapTenQH / slug đã gắn, rồi mapid, rồi số QĐ, rồi token tên.
 */
export function pickSoTayForPlan(project, bag) {
  const ten = String(project.tenQH || project.name || '').trim();
  const slug = String(project.slug || '').trim();
  const linked = [];
  [ten, slug].forEach((key) => {
    (bag.byMapTen.get(key) || []).forEach((it) => {
      if (!linked.includes(it)) linked.push(it);
    });
  });
  if (linked.length === 1) return { item: linked[0], how: 'mapTenQH' };
  if (linked.length > 1) return { item: bestByName(ten, linked), how: 'mapTenQH' };
  const mid = String(Number(project.mapid) || mapIdOf(project.linkGis) || '');
  const byMid = mid && mid !== '0' ? (bag.byMapId.get(mid) || []) : [];
  if (byMid.length === 1) return { item: byMid[0], how: 'mapid' };
  if (byMid.length > 1) return { item: bestByName(ten, byMid), how: 'mapid' };
  const qd = qdKey(project.decision || project.quyetDinh || '');
  const byQd = qd ? (bag.byQd.get(qd) || []) : [];
  if (byQd.length === 1) return { item: byQd[0], how: 'qd' };
  if (byQd.length > 1) {
    const ranked = byQd.map((it) => ({ it, s: tokenJaccard(ten, it.ten) })).sort((a, b) => b.s - a.s);
    const gap = ranked[0].s - (ranked[1] ? ranked[1].s : 0);
    if (ranked[0].s >= 0.35 && gap >= 0.08) return { item: ranked[0].it, how: 'qd' };
  }
  let best = null;
  let bestScore = 0;
  let second = 0;
  bag.parents.forEach((it) => {
    if (!zoneOk(ten, it.ten) && !zoneOk(project.name || '', it.ten)) return;
    const score = Math.max(tokenJaccard(ten, it.ten), tokenJaccard(project.name || '', it.ten));
    if (score > bestScore) {
      second = bestScore;
      best = it;
      bestScore = score;
    } else if (score === bestScore && best && (parseDecisionYmd(it.ngay) || 0) > (parseDecisionYmd(best.ngay) || 0)) {
      best = it;
    } else if (score > second && score < bestScore) second = score;
  });
  if (best && (bestScore >= 0.72 || (bestScore >= 0.55 && bestScore - second >= 0.08))) {
    return { item: best, how: 'ten' };
  }
  return { item: null, how: '' };
}

function labelFromItem(scheme, it) {
  return {
    label: it && it.ten ? it.ten : (scheme.name || scheme.tenQH),
    soTayDate: it && it.ngay ? it.ngay : '',
    soTayDecision: it && it.quyetDinh ? String(it.quyetDinh).replace(/\s+/g, '') : '',
    ma: it && it.ma ? it.ma : ''
  };
}

function partyOf(row, order, bag) {
  const picked = pickSoTayForPlan(row, bag);
  const named = labelFromItem(row, picked.item);
  const linked = picked.how === 'mapTenQH' || picked.how === 'mapid' || picked.how === 'qd';
  let decision = '';
  let decisionDate = '';
  let dateSource = '';
  if (linked && parseDecisionYmd(named.soTayDate)) {
    decision = named.soTayDecision || row.decision || '';
    decisionDate = named.soTayDate;
    dateSource = `so-tay:${picked.how}`;
  } else if (parseDecisionYmd(row.decisionDate)) {
    decision = row.decision || named.soTayDecision || '';
    decisionDate = row.decisionDate;
    dateSource = 'schemes';
  } else if (parseDecisionYmd(named.soTayDate)) {
    decision = named.soTayDecision || '';
    decisionDate = named.soTayDate;
    dateSource = picked.how ? `so-tay:${picked.how}` : 'so-tay';
  } else {
    decision = row.decision || named.soTayDecision || '';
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
  const fromIndex = Array.isArray(index.projects) ? index.projects : [];
  // Đồ án linked (gisHue tĩnh, không có trong projects/index.json): thêm vào nếu chưa có slug.
  const have = new Set(fromIndex.map((p) => p && p.slug));
  const linked = (JSON.parse(fs.readFileSync(LINKED, 'utf8')).projects || []).filter((p) => p && p.slug && !have.has(p.slug));
  // Đồ án bị hồ sơ mới thay thế (supersededSchemes.js) không tham gia chồng ranh.
  const projects = fromIndex.concat(linked).filter((p) => !(p && isSupersededScheme(p.slug)));
  const schemes = JSON.parse(fs.readFileSync(SCHEMES, 'utf8')).schemes || [];
  const bySlug = new Map();
  schemes.forEach((row, i) => {
    if (row && row.slug) bySlug.set(row.slug, { row, order: i });
  });
  const bag = indexSoTayParents(JSON.parse(fs.readFileSync(SO_TAY, 'utf8')).items);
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
    const party = partyOf(row, order, bag);
    if (!parseDecisionYmd(party.decisionDate)) {
      console.warn(`CẢNH BÁO: không ghép được QĐ cho «${row.tenQH}» (${row.slug})`);
    }
    list.push({ ...row, party, order });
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

const isDirect = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
