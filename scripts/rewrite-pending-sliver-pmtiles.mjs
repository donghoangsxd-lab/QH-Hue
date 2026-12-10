#!/usr/bin/env node
/**
 * Đọc PMTiles (hoặc GeoJSON gốc nếu có), bỏ lô pending không diện tích / < 10 m²,
 * rồi dựng lại file trong public/data/{qhc10-tiles,qhpk-pilot,qhct-tiles}.
 * Không ghi GCS. Gọi buildOne (đã gắn filter) nên lần build sau cũng lọc.
 *
 *   node scripts/rewrite-pending-sliver-pmtiles.mjs
 *   node scripts/rewrite-pending-sliver-pmtiles.mjs --schemes slug-a,slug-b
 *   node scripts/rewrite-pending-sliver-pmtiles.mjs --dry-run
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parcelsFromCollection } from '../public/js/linkedLots.js';
import { readPmtilesAttrs } from './maplibre-data/lib/read-pmtiles.mjs';
import { filterPendingSlivers, PENDING_SLIVER_MIN_M2 } from './lib/pending-sliver-filter.mjs';
import { buildOne } from './build-qhpk-pmtiles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TILE_ROOTS = [
  { dir: 'public/data/qhc10-tiles', kind: 'qhc', desc: 'Lô sử dụng đất QHC 1/10.000. Zoom 10–12 là màu gộp; hình đầy đủ vẫn ở GeoJSON gốc.' },
  { dir: 'public/data/qhpk-pilot', kind: 'qhpk', desc: 'Lô sử dụng đất QHPK. Zoom 10–12 là màu gộp.' },
  { dir: 'public/data/qhct-tiles', kind: 'qhct', desc: 'Lô sử dụng đất QHCT 1/500. Zoom 10–12 là màu gộp.' }
];

function parseArgs(argv) {
  const out = { schemes: null, dryRun: false, fromTiles: false };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === '--dry-run') out.dryRun = true;
    else if (argv[i] === '--from-tiles') out.fromTiles = true;
    else if (argv[i] === '--schemes') {
      out.schemes = String(argv[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean);
      i += 1;
    }
  }
  return out;
}

function walkGeo(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name);
    const st = fs.statSync(file);
    if (st.isDirectory()) {
      if (/hien-trang/i.test(name)) continue;
      walkGeo(file, out);
      continue;
    }
    if (/hien-trang/i.test(file)) continue;
    if (/su-dung-dat.*\.geojson$|chuc-nang-su-dung-dat.*\.geojson$/i.test(name)) out.push(file);
  }
  return out;
}

function loadGeoParcels(slug) {
  const files = [];
  for (const base of [
    path.join(root, 'data', 'chuyen-nganh', slug, 'sdd'),
    path.join(root, 'public', 'data', 'chuyen-nganh', slug, 'sdd')
  ]) {
    walkGeo(base, files);
    if (files.length) break;
  }
  if (!files.length) return null;
  const parcels = [];
  let bytes = 0;
  for (const file of files) {
    const buf = fs.readFileSync(file);
    bytes += buf.length;
    parcels.push(...parcelsFromCollection(JSON.parse(buf), 'QH'));
  }
  return parcels.length ? { parcels, bytes, source: 'geojson' } : null;
}

function loadBackupParcels(slug, kind) {
  const backups = kind === 'qhc'
    ? ['data/qhc10-src', 'data/qhpk-pilot']
    : kind === 'qhct'
      ? ['data/qhct-src']
      : ['data/qhpk-pilot'];
  for (const base of backups) {
    const file = path.join(root, base, slug, 'su-dung-dat.json');
    if (!fs.existsSync(file)) continue;
    try {
      const raw = fs.readFileSync(file);
      const doc = JSON.parse(raw);
      const parcels = Array.isArray(doc.parcels) ? doc.parcels.filter((p) => p && p.phase !== 'HT') : [];
      if (parcels.length) return { parcels, bytes: raw.length, source: 'backup-json' };
    } catch { /* thử nguồn khác */ }
  }
  return null;
}

async function loadPmtilesParcels(file) {
  const dec = await readPmtilesAttrs(file, { layerName: 'lots', withGeometry: true });
  const parcels = [];
  for (const row of dec.features || []) {
    if (!row.geometry) continue;
    const ph = String(row.phase || 'QH');
    if (ph === 'HT') continue;
    const parcel = {
      id: row.rawId,
      layer: row.layer || '',
      name: row.name || '',
      kind: row.kind === 'I' ? 'INFRA' : 'DXF',
      phase: 'QH',
      geometry: row.geometry
    };
    if (/^S[0-2]$/.test(ph)) parcel.tilePhase = ph;
    if (row.tone) parcel.tone = row.tone;
    parcels.push(parcel);
  }
  return {
    parcels,
    bytes: fs.statSync(file).size,
    source: 'pmtiles-geom'
  };
}

function loadNameIndex() {
  const by = new Map();
  const put = (rows) => {
    for (const row of rows || []) {
      if (row && row.slug) by.set(row.slug, row.name || row.slug);
    }
  };
  const tryImport = (rel, exportName) => {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) return;
    const text = fs.readFileSync(file, 'utf8');
    const m = text.match(new RegExp(`export const ${exportName} = (\\[[\\s\\S]*?\\]);`));
    if (!m) return;
    try { put(JSON.parse(m[1])); } catch { /* bỏ */ }
  };
  tryImport('public/js/qhcTileIndex.js', 'QHC_TILE_INDEX');
  tryImport('public/js/qhpkTileIndex.js', 'QHPK_TILE_INDEX');
  tryImport('public/js/qhctTileIndex.js', 'QHCT_TILE_INDEX');
  const schemesFile = path.join(root, 'public/data/chuyen-nganh/schemes.json');
  if (fs.existsSync(schemesFile)) {
    const doc = JSON.parse(fs.readFileSync(schemesFile, 'utf8'));
    for (const row of doc.schemes || []) {
      if (row && row.slug && !by.has(row.slug)) by.set(row.slug, row.name || row.slug);
    }
  }
  return by;
}

/**
 * Quyết định rebuild theo PMTiles hiện có (đầu ra).
 * GeoJSON chỉ dùng khi đủ phủ (≥90% số lô tile) — tránh thay tile đầy bằng geo thiếu.
 */
async function loadParcelsForRewrite(slug, kind, tilePath, { fromTiles = false } = {}) {
  const tile = await loadPmtilesParcels(tilePath);
  const tileFilter = filterPendingSlivers(tile.parcels);
  if (fromTiles) {
    return { loaded: tile, gate: tileFilter.stats, rebuildFrom: tile };
  }
  const geo = loadGeoParcels(slug);
  const backup = geo ? null : loadBackupParcels(slug, kind);
  const alt = geo || backup;
  if (alt && alt.parcels.length >= tile.parcels.length * 0.9) {
    return { loaded: alt, gate: tileFilter.stats, rebuildFrom: alt };
  }
  return { loaded: tile, gate: tileFilter.stats, rebuildFrom: tile };
}

async function main() {
  const args = parseArgs(process.argv);
  const want = args.schemes ? new Set(args.schemes) : null;
  const names = loadNameIndex();
  const rows = [];
  let beforeBytes = 0;
  let afterBytes = 0;

  for (const rootInfo of TILE_ROOTS) {
    const dir = path.join(root, rootInfo.dir);
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((n) => n.endsWith('.pmtiles')).sort();
    for (const name of files) {
      const slug = name.replace(/\.pmtiles$/i, '');
      if (want && !want.has(slug)) continue;
      const tilePath = path.join(dir, name);
      const beforeSize = fs.statSync(tilePath).size;
      beforeBytes += beforeSize;
      let loaded;
      let gate;
      let rebuildFrom;
      try {
        const pick = await loadParcelsForRewrite(slug, rootInfo.kind, tilePath, {
          fromTiles: args.fromTiles
        });
        loaded = pick.loaded;
        gate = pick.gate;
        rebuildFrom = pick.rebuildFrom;
      } catch (err) {
        rows.push({
          slug,
          kind: rootInfo.kind,
          error: err.message || String(err),
          beforeBytes: beforeSize
        });
        afterBytes += beforeSize;
        continue;
      }
      // Thống kê drop theo nguồn sẽ đưa vào buildOne (cùng filter trong build).
      const { stats } = filterPendingSlivers(rebuildFrom.parcels);
      const row = {
        slug,
        kind: rootInfo.kind,
        source: rebuildFrom.source,
        gateDropped: gate.dropped,
        beforeLots: gate.total,
        pending: stats.pending,
        droppedNoArea: stats.droppedNoArea,
        droppedLtMin: stats.droppedLtMin,
        dropped: stats.dropped,
        keptPending: stats.keptPending,
        mappedOrOther: stats.mappedOrOther,
        beforeBytes: beforeSize,
        afterBytes: beforeSize,
        rebuilt: false
      };
      // Cổng: chỉ rebuild khi PMTiles hiện tại còn pending sliver.
      if (!(gate.dropped > 0)) {
        afterBytes += beforeSize;
        rows.push(row);
        process.stdout.write(`${slug} skip tileDrop=0 pending=${gate.pending} src=${rebuildFrom.source}\n`);
        continue;
      }
      if (args.dryRun) {
        afterBytes += beforeSize;
        rows.push(row);
        process.stdout.write(
          `${slug} dry-run tileDrop=${gate.dropped} srcDrop=${stats.dropped} (noArea=${stats.droppedNoArea} lt${PENDING_SLIVER_MIN_M2}=${stats.droppedLtMin}) src=${rebuildFrom.source}\n`
        );
        continue;
      }
      const catalogName = names.get(slug) || slug;
      const summary = await buildOne(slug, catalogName, {
        parcels: rebuildFrom.parcels,
        inBytes: rebuildFrom.bytes,
        outPath: tilePath,
        description: rootInfo.desc,
        qhc: rootInfo.kind === 'qhc',
        qhct: rootInfo.kind === 'qhct'
      });
      const afterSize = fs.statSync(tilePath).size;
      afterBytes += afterSize;
      row.afterBytes = afterSize;
      row.afterLots = summary.features;
      row.rebuilt = true;
      row.pendingSliver = summary.pendingSliver || null;
      rows.push(row);
      process.stdout.write(
        `${slug} rebuild tileDrop=${gate.dropped} ${beforeSize}->${afterSize} B feats=${summary.features} src=${rebuildFrom.source}\n`
      );
    }
  }

  const summary = {
    minM2: PENDING_SLIVER_MIN_M2,
    schemes: rows.length,
    rebuilt: rows.filter((r) => r.rebuilt).length,
    droppedLots: rows.reduce((n, r) => n + (r.dropped || 0), 0),
    droppedNoArea: rows.reduce((n, r) => n + (r.droppedNoArea || 0), 0),
    droppedLtMin: rows.reduce((n, r) => n + (r.droppedLtMin || 0), 0),
    pendingBefore: rows.reduce((n, r) => n + (r.pending || 0), 0),
    beforeBytes,
    afterBytes,
    dryRun: args.dryRun
  };
  const outDir = path.join(root, 'artifacts');
  fs.mkdirSync(outDir, { recursive: true });
  const reportPath = path.join(outDir, 'pending-sliver-filter-report.json');
  fs.writeFileSync(reportPath, `${JSON.stringify({ summary, rows }, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(summary)}\n`);
  process.stdout.write(`wrote ${path.relative(root, reportPath)}\n`);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
