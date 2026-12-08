// Cắt đất mặt nước (sông, suối, đầm, hồ, kênh, mặt nước chuyên dùng) theo ranh
// mọi QHPK có boundary + QHCT Rú Chá. Dùng clipSddParcelsBy (chung với giao thông).
// Sai số SCHEME_EDGE_M = 5 m. Chỉ cắt phần tràn; không xóa lô nằm trong ranh.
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
const { clipSddParcelsBy, schemeBoundaryOf, SCHEME_EDGE_M } = await import('../public/js/schemeLotClip.js');
const {
  isWaterLand,
  isRuChaMangrovePlanting,
  RU_CHA_SLUG,
  landPatternKey
} = await import('../public/js/tt16Symbols.js');

const GCS = 'https://storage.googleapis.com/hue-infra-data-us/';
const REPORT = path.join(repo, 'docs/qhpk-mat-nuoc-clip.json');
const HL = 'qhpk-khu-do-thi-phia-bac-phuong-huong-long-phuong-an-hoa-phu-e3db3e41';
const dry = process.argv.includes('--dry-run');
// Mặc định không upload GCS (--upload-gcs mới bật). Lượt này agent khác đang ghi catalog/PMTiles.
const noGcs = !process.argv.includes('--upload-gcs');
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

async function fetchJson(rel) {
  const res = await fetch(GCS + rel.replace(/^\//, ''));
  if (!res.ok) throw new Error(`GET ${rel} HTTP ${res.status}`);
  return res.json();
}

function isWaterParcel(p) {
  return isWaterLand('', p.layer || '', p.name || p.lotCode || '');
}

function areaM2(features) {
  let a = 0;
  for (const f of features) {
    const g = f && f.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
    try { a += turf.area(turf.feature(g)); } catch { /* skip */ }
  }
  return a;
}

function overflowWater(parcels, boundary) {
  const mask = turf.buffer(turf.feature(boundary), SCHEME_EDGE_M, { units: 'meters', steps: 8 }).geometry;
  let polyT = 0;
  let polyO = 0;
  let overflowN = 0;
  for (const p of parcels || []) {
    if (!isWaterParcel(p)) continue;
    const g = p.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
    const feat = turf.feature(g);
    const total = turf.area(feat);
    if (!(total > 1)) continue;
    polyT += total;
    let diff = null;
    try { diff = turf.difference(turf.featureCollection([feat, turf.feature(mask)])); } catch { diff = null; }
    const out = diff ? turf.area(diff) : 0;
    polyO += out;
    if (out > 2) overflowN += 1;
  }
  return {
    polyPct: polyT > 1 ? (100 * polyO) / polyT : 0,
    overflowN,
    polyHa: polyT / 10000,
    outHa: polyO / 10000
  };
}

function retargetRuChaMangrove(doc) {
  let n = 0;
  const parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
  for (const p of parcels) {
    if (!isRuChaMangrovePlanting(p.layer || '', p.name || p.lotCode || '')) continue;
    // layer = khóa TT16 thô → landPatternKey trả 1-CV ngay, không bị mã CXHC nâng lại CX-HC.
    p.layer = '1-CV';
    n += 1;
  }
  return n;
}

function backupRoot(slug, level) {
  if (level === 'QHCT' || slug === RU_CHA_SLUG) return path.join(repo, 'data/qhct-src', slug);
  return path.join(repo, 'data/qhpk-pilot', slug);
}

async function loadSdd(slug, level) {
  const dir = backupRoot(slug, level);
  const sddPath = path.join(dir, 'su-dung-dat.json');
  if (fs.existsSync(sddPath) && fs.statSync(sddPath).size > 0) {
    return { doc: readJson(sddPath), sddPath, from: 'local' };
  }
  // Đọc sibling tại chỗ — không copy (tránh đầy đĩa). Chỉ ghi sddPath khi có thay đổi.
  const siblings = [
    path.join(repo, '..', 'QH-Hue-gt-clip', 'data/qhpk-pilot', slug, 'su-dung-dat.json'),
    path.join(repo, '..', 'qh-hl-lots', 'data/qhpk-pilot', slug, 'su-dung-dat.json'),
    path.join(repo, '..', 'QH-Hue-qhct500-color', 'data/qhct-src', slug, 'su-dung-dat.json'),
    path.join(repo, '..', 'QH-Hue', 'data/qhpk-pilot', slug, 'su-dung-dat.json')
  ];
  for (const src of siblings) {
    if (!fs.existsSync(src)) continue;
    return { doc: readJson(src), sddPath, from: 'sibling', src };
  }
  const doc = await fetchJson(`projects/${slug}/su-dung-dat.json`);
  return { doc, sddPath, from: 'gcs' };
}

function rebuildTiles(qhpkSlugs, qhctSlugs) {
  if (noTiles || dry) return { skipped: true };
  const out = {};
  if (qhpkSlugs.length) {
    const r = spawnSync(process.execPath, [
      path.join(repo, 'scripts/build-qhpk-pmtiles.mjs'),
      '--schemes', qhpkSlugs.join(',')
    ], { cwd: repo, stdio: 'inherit', env: process.env });
    if ((r.status || 0) !== 0) throw new Error('build-qhpk-pmtiles thất bại');
    out.qhpk = qhpkSlugs.length;
  }
  if (qhctSlugs.length) {
    const r = spawnSync(process.execPath, [
      path.join(repo, 'scripts/build-qhpk-pmtiles.mjs'),
      '--qhct',
      '--schemes', qhctSlugs.join(',')
    ], { cwd: repo, stdio: 'inherit', env: process.env });
    if ((r.status || 0) !== 0) throw new Error('build-qhpk-pmtiles --qhct thất bại');
    out.qhct = qhctSlugs.length;
  }
  return out;
}

async function putGcs() {
  if (noGcs || dry) return { skipped: true };
  return { skipped: true };
}

async function processScheme(scheme, boundary) {
  const slug = scheme.slug;
  const name = scheme.name || slug;
  const level = String(scheme.level || 'QHPK');
  const { doc, sddPath } = await loadSdd(slug, level);

  const beforeWater = overflowWater(doc.parcels || [], boundary);
  // clipSddParcelsBy chỉ đụng lô nước → lô khác giữ nguyên tham chiếu/hình (không turf lại cả đồ án).
  const beforeNonWaterN = (doc.parcels || []).filter((p) => !isWaterParcel(p)).length;
  const beforeParcelN = (doc.parcels || []).length;

  const water = clipSddParcelsBy(doc, boundary, isWaterParcel);
  let nextDoc = water.changed ? water.doc : doc;
  let mangroveN = 0;
  if (slug === RU_CHA_SLUG) {
    mangroveN = retargetRuChaMangrove(nextDoc);
    if (mangroveN) nextDoc = { ...nextDoc, saved: new Date().toISOString() };
  }

  const afterWater = overflowWater(nextDoc.parcels || [], boundary);
  const afterNonWaterN = (nextDoc.parcels || []).filter((p) => !isWaterParcel(p)).length;
  const afterParcelN = (nextDoc.parcels || []).length;

  const nonWaterOk = afterNonWaterN === beforeNonWaterN;
  // Trong mask 5 m: sau cắt (intersect mép) có thể mất dải fringe trong buffer — không được tăng diện tích trong.
  const waterInsideBefore = beforeWater.polyHa - beforeWater.outHa;
  const waterInsideAfter = afterWater.polyHa - afterWater.outHa;
  const cutHaNow = Math.max(0, (water.areaBefore - water.areaAfter) / 10000);
  // Fringe 5 m khi cat theo mép (không theo mask): dung sai rộng hơn một chút theo quy mô cắt.
  const fringeTolHa = Math.max(1.5, cutHaNow * 0.08 + (water.counts.cat + water.counts.bo) * 0.4);
  const waterInsideOk = (water.counts.cat + water.counts.bo === 0)
    || (waterInsideAfter <= waterInsideBefore + 0.05
      && (waterInsideBefore - waterInsideAfter) <= fringeTolHa
      && afterWater.polyPct <= 1.5);

  if (!dry && (water.changed || mangroveN)) {
    writeJson(sddPath, nextDoc);
  }

  const cutHa = cutHaNow;
  const needTile = water.changed || mangroveN > 0;

  return {
    slug,
    name,
    level,
    edgeM: SCHEME_EDGE_M,
    waterBefore: water.targetBefore,
    waterAfter: water.targetAfter,
    clippedN: water.counts.cat,
    droppedN: water.counts.bo,
    cutHa: +cutHa.toFixed(3),
    before: {
      overflowN: beforeWater.overflowN,
      polyPct: +beforeWater.polyPct.toFixed(2),
      outHa: +beforeWater.outHa.toFixed(3),
      parcels: beforeParcelN,
      nonWaterLots: beforeNonWaterN,
      waterInsideHa: +waterInsideBefore.toFixed(3)
    },
    after: {
      overflowN: afterWater.overflowN,
      polyPct: +afterWater.polyPct.toFixed(2),
      outHa: +afterWater.outHa.toFixed(3),
      parcels: afterParcelN,
      nonWaterLots: afterNonWaterN,
      waterInsideHa: +waterInsideAfter.toFixed(3)
    },
    safety: { nonWaterOk, waterInsideOk },
    mangroveToPark: mangroveN,
    needTile,
    sddPath
  };
}

async function main() {
  const schemesDoc = readJson(path.join(repo, 'public/data/chuyen-nganh/schemes.json'));
  const all = schemesDoc.schemes || schemesDoc;
  const qhpk = all.filter((s) => String(s.level) === 'QHPK');
  const ruCha = all.find((s) => s.slug === RU_CHA_SLUG)
    || { slug: RU_CHA_SLUG, name: 'QHCT Trồng rừng ngập mặn Rú Chá', level: 'QHCT' };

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
  if (!onlyArg || onlyArg.includes(RU_CHA_SLUG)) {
    const p = bySlug.get(RU_CHA_SLUG);
    if (p && p.boundary) withB.push({ scheme: ruCha, project: p });
    else withoutB.push({ slug: RU_CHA_SLUG, name: ruCha.name, reason: 'no-boundary' });
  }

  const rows = [];
  const tileQhpk = [];
  const tileQhct = [];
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
    const row = await processScheme(scheme, boundary);
    rows.push(row);
    if (row.needTile) {
      if (String(scheme.level) === 'QHCT' || scheme.slug === RU_CHA_SLUG) tileQhct.push(scheme.slug);
      else tileQhpk.push(scheme.slug);
    }
  }

  // Huong Long: báo riêng số lô trong ranh (chứng minh không mất lô).
  const hl = rows.find((r) => r.slug === HL);
  const tileResult = rebuildTiles(tileQhpk, tileQhct);
  await putGcs();

  const report = {
    saved: new Date().toISOString(),
    edgeM: SCHEME_EDGE_M,
    dry,
    noGcs,
    clipped: rows.length,
    noBoundary: withoutB,
    tileQhpk,
    tileQhct,
    tileResult,
    huongLong: hl ? {
      slug: hl.slug,
      nonWaterLotsBefore: hl.before.nonWaterLots,
      nonWaterLotsAfter: hl.after.nonWaterLots,
      parcelsBefore: hl.before.parcels,
      parcelsAfter: hl.after.parcels,
      safety: hl.safety
    } : null,
    rows: rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      level: r.level,
      clippedN: r.clippedN,
      droppedN: r.droppedN,
      cutHa: r.cutHa,
      waterBefore: r.waterBefore,
      waterAfter: r.waterAfter,
      before: r.before,
      after: r.after,
      safety: r.safety,
      mangroveToPark: r.mangroveToPark,
      needTile: r.needTile
    }))
  };
  if (!dry) writeJson(REPORT, report);

  // Ước GCS Class A nếu upload sau: mỗi đồ án đổi = 1 PUT projects/<slug>/su-dung-dat.json
  // (+ tùy chọn PUT pmtiles). Lượt này không upload.
  const changed = rows.filter((r) => r.clippedN || r.droppedN || r.mangroveToPark);
  const estSddBytes = changed.length * 1.2e6;
  console.log(JSON.stringify({
    clipped: report.clipped,
    changed: changed.length,
    noBoundary: withoutB.length,
    tilesQhpk: tileQhpk.length,
    tilesQhct: tileQhct.length,
    cutHaTotal: +rows.reduce((s, r) => s + r.cutHa, 0).toFixed(3),
    mangrovesRuCha: rows.find((r) => r.slug === RU_CHA_SLUG)?.mangroveToPark || 0,
    huongLong: report.huongLong,
    estGcsUploadLater: {
      classA_puts: changed.length + tileQhpk.length + tileQhct.length,
      sddBytesApprox: Math.round(estSddBytes),
      note: 'Chưa upload; agent khác đang ghi catalog/PMTiles QHCT'
    },
    worstBefore: rows.slice()
      .sort((a, b) => b.before.outHa - a.before.outHa)
      .slice(0, 8)
      .map((r) => ({
        name: r.name,
        beforeOutHa: r.before.outHa,
        afterOutHa: r.after.outHa,
        cutHa: r.cutHa,
        clippedN: r.clippedN
      }))
  }));

  // Smoke: mapping chung vẫn CX-HC
  if (landPatternKey('Đất trồng thuần cây giá(cây chá)') !== 'CX-HC') {
    throw new Error('mapping chung CX-HC bị đổi — dừng');
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
