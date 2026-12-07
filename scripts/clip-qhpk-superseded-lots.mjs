#!/usr/bin/env node
/**
 * Tiền xử lý: cắt lô đồ án QHPK/QHCT(1/2000) thua vùng chồng theo qhpk-overlaps.json.
 * Ghi bản sao data/qhpk-pilot/<slug>/su-dung-dat.json (không sửa GCS).
 *   node scripts/clip-qhpk-superseded-lots.mjs
 *   node scripts/clip-qhpk-superseded-lots.mjs --schemes slug-a,slug-b
 *   node scripts/clip-qhpk-superseded-lots.mjs --dry
 * Báo cáo: docs/qhpk-supersede-clip.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  masksByLoser, clipParcelsAgainstMask, MIN_KEEP_M2
} from '../public/js/qhpkSupersedeClip.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OVERLAPS = path.join(ROOT, 'public/data/qhpk-overlaps.json');
const OUT_REPORT = path.join(ROOT, 'docs/qhpk-supersede-clip.json');
const BACKUP = path.join(ROOT, 'data/qhpk-pilot');
const GCS = 'https://storage.googleapis.com/hue-infra-data-us/projects';

function parseArgs(argv) {
  const dry = argv.includes('--dry');
  const i = argv.indexOf('--schemes');
  const schemes = i >= 0
    ? String(argv[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean)
    : null;
  return { dry, schemes };
}

function findSource(slug) {
  const local = path.join(BACKUP, slug, 'su-dung-dat.json');
  if (fs.existsSync(local)) return { path: local, via: 'local' };
  const altRoots = [
    path.join(ROOT, '..', 'QH-Hue-gt-clip', 'data', 'qhpk-pilot', slug, 'su-dung-dat.json'),
    path.join(ROOT, '..', 'QH-Hue', 'data', 'qhpk-pilot', slug, 'su-dung-dat.json')
  ];
  for (const p of altRoots) {
    if (fs.existsSync(p)) return { path: p, via: 'sibling' };
  }
  return null;
}

async function ensureSource(slug) {
  const hit = findSource(slug);
  if (hit) {
    const destDir = path.join(BACKUP, slug);
    const dest = path.join(destDir, 'su-dung-dat.json');
    if (path.resolve(hit.path) !== path.resolve(dest)) {
      fs.mkdirSync(destDir, { recursive: true });
      fs.copyFileSync(hit.path, dest);
    }
    return dest;
  }
  const destDir = path.join(BACKUP, slug);
  const dest = path.join(destDir, 'su-dung-dat.json');
  fs.mkdirSync(destDir, { recursive: true });
  const url = `${GCS}/${slug}/su-dung-dat.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GCS ${slug} HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  process.stderr.write(`GET ${slug} ${buf.length} B\n`);
  return dest;
}

function loadDoc(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

async function clipOne(slug, entries, dry) {
  const file = await ensureSource(slug);
  const doc = loadDoc(file);
  const parcels = Array.isArray(doc.parcels) ? doc.parcels : [];
  if (!entries || !entries.length) {
    return {
      slug,
      skipped: 'no_mask',
      before: parcels.length,
      clipped: 0,
      droppedWhole: 0,
      restoredHa: 0
    };
  }
  const { parcels: next, stats } = clipParcelsAgainstMask(parcels, null, {
    minKeepM2: MIN_KEEP_M2,
    masks: entries
  });
  const row = {
    slug,
    name: slug,
    winners: entries.map((e) => e.winner && e.winner.slug).filter(Boolean),
    before: stats.before,
    after: next.length,
    kept: stats.kept,
    clipped: stats.clipped,
    droppedWhole: stats.droppedWhole,
    droppedWithin: stats.droppedWithin,
    droppedCovered: stats.droppedCovered,
    droppedSliver: stats.droppedSliver,
    // Lô trước đây bị client ẩn cả polygon khi midpoint trong vùng chồng:
    // nay giữ phần ngoài = clipped; phần trong vẫn drop.
    wouldHaveVanished: stats.clipped,
    restoredHa: +(stats.areaRestoredM2 / 1e4).toFixed(4),
    areaBeforeHa: +(stats.areaBeforeM2 / 1e4).toFixed(4),
    areaAfterHa: +(stats.areaAfterM2 / 1e4).toFixed(4),
    minKeepM2: MIN_KEEP_M2
  };
  // Gắn tên đồ án thua từ overlaps nếu có
  try {
    const ov = JSON.parse(fs.readFileSync(OVERLAPS, 'utf8'));
    const hit = (ov.pairs || []).find((p) => p.loser && p.loser.slug === slug);
    if (hit) row.name = hit.loser.name || hit.loser.label || slug;
  } catch { /* */ }

  if (!dry && (stats.clipped > 0 || stats.droppedWhole > 0)) {
    const outDoc = { ...doc, parcels: next, supersedeClip: {
      at: new Date().toISOString(),
      minKeepM2: MIN_KEEP_M2,
      winners: row.winners,
      stats: {
        clipped: stats.clipped,
        droppedWhole: stats.droppedWhole,
        restoredHa: row.restoredHa
      }
    } };
    fs.writeFileSync(file, `${JSON.stringify(outDoc)}\n`);
  }
  return row;
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const doc = JSON.parse(fs.readFileSync(OVERLAPS, 'utf8'));
  const byLoser = masksByLoser(doc.pairs || []);
  let slugs = [...byLoser.keys()].sort();
  if (args.schemes) {
    const want = new Set(args.schemes);
    slugs = slugs.filter((s) => want.has(s));
  }
  const rows = [];
  for (const slug of slugs) {
    try {
      const row = await clipOne(slug, byLoser.get(slug), args.dry);
      rows.push(row);
      process.stdout.write(
        `${slug} clip=${row.clipped || 0} drop=${row.droppedWhole || 0} restoreHa=${row.restoredHa || 0}\n`
      );
    } catch (err) {
      rows.push({ slug, error: String(err && err.message || err) });
      process.stderr.write(`ERR ${slug}: ${err && err.message || err}\n`);
    }
  }
  const report = {
    saved: new Date().toISOString(),
    dry: !!args.dry,
    minKeepM2: MIN_KEEP_M2,
    rule: 'Lô đồ án thua: nằm trọn trong geom giao (ranh mới ∩ ranh cũ) thì bỏ; giao một phần thì difference, giữ phần ngoài + thuộc tính gốc. Mảnh < 50 m² bỏ. Áp trong build PMTiles.',
    schemes: rows.length,
    clippedSchemes: rows.filter((r) => (r.clipped || 0) > 0).length,
    totalClippedLots: rows.reduce((s, r) => s + (r.clipped || 0), 0),
    totalDroppedWhole: rows.reduce((s, r) => s + (r.droppedWhole || 0), 0),
    totalRestoredHa: +rows.reduce((s, r) => s + (r.restoredHa || 0), 0).toFixed(4),
    rows: rows.sort((a, b) => (b.restoredHa || 0) - (a.restoredHa || 0) || String(a.slug).localeCompare(b.slug))
  };
  if (!args.dry) {
    fs.writeFileSync(OUT_REPORT, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(`wrote ${path.relative(ROOT, OUT_REPORT)}\n`);
  } else {
    process.stdout.write(`${JSON.stringify({ dry: true, ...report, rows: report.rows.slice(0, 5) }, null, 2)}\n`);
  }
  return report;
}

const isDirect = process.argv[1]
  && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isDirect) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

export { main, clipOne, findSource };
