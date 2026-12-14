#!/usr/bin/env node
/**
 * Thay một đồ án QHPK trong lớp gộp MapLibre qhpk_2000 bằng hồ sơ gisHue mới (không xóa dữ liệu cũ):
 *  - lô đồ án cũ giữ nguyên hình, gắn bi_thay_the=1 (filter MapLibre ẩn, không bấm được);
 *  - lô đồ án mới đọc GeoJSON SDD quy hoạch (data/chuyen-nganh/<slug>/sdd/quy-hoach/...), id = slug + '_' + DXF-nnn
 *    (cùng id với linkedLots.parcelsFromCollection → Leaflet/MapLibre trùng mã lô);
 *  - dựng lại PMTiles (geojson-vt, không tippecanoe) → <out>/qhpk_2000.<sha1-12>.pmtiles. KHÔNG upload GCS.
 *  - --pilot: dựng thêm public/data/qhpk-pilot/<slug>.pmtiles (Leaflet) bằng buildOne.
 *
 * node scripts/replace-qhpk-plan-merged.mjs --in <qhpk_2000.<hash>.pmtiles> --old <slug> --new <slug> \
 *   --geojson <sdd.geojson> --name "<tên catalog>" --decision "3204/QĐ-UBND" --date 2026-09-28 --out <dir> [--pilot]
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readMergedLotFeatures } from './lib/read-merged-lots.mjs';
import { filterPendingSlivers } from './lib/pending-sliver-filter.mjs';
import { buildMergedPmtiles } from './lib/build-merged-pmtiles-core.mjs';
import { normalizeFeature } from './maplibre-data/lib/normalize-feature.mjs';
import { parcelsFromCollection } from '../public/js/linkedLots.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QHPK = { minZoom: 11, maxZoom: 18, detailZoom: 14 };
const POLY = new Set(['Polygon', 'MultiPolygon']);

function args(argv) {
  const a = { pilot: false };
  for (let i = 2; i < argv.length; i += 1) {
    const t = argv[i];
    if (t === '--pilot') a.pilot = true;
    else if (t.startsWith('--')) a[t.slice(2)] = argv[++i];
  }
  for (const k of ['in', 'old', 'new', 'geojson', 'name', 'decision', 'date', 'out']) {
    if (!a[k]) throw new Error('Thiếu --' + k);
  }
  return a;
}

function txt(v) {
  const s = v == null ? '' : String(v).trim();
  return s;
}

/** Lô QH của đồ án mới (cùng thứ tự/id với parcelsFromCollection) + chỉ tiêu tầng cao / mật độ / HSSDĐ. */
export function parcelsOfGis(fc) {
  const parcels = parcelsFromCollection(fc, 'QH');
  const polys = (fc.features || []).filter((f) => f && f.geometry && POLY.has(f.geometry.type));
  if (polys.length !== parcels.length) throw new Error('Lệch số polygon / lô');
  parcels.forEach((p, i) => {
    const pr = polys[i].properties || {};
    p.plan = {
      floors: txt(pr.tangcaoxaydung ?? pr.tangcao),
      coverage: txt(pr.matdoxaydung),
      far: txt(pr.hesosudungdat)
    };
  });
  return parcels;
}

function sha1(file) {
  return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
}

async function main() {
  const a = args(process.argv);
  const fc = JSON.parse(fs.readFileSync(a.geojson, 'utf8'));
  const all = parcelsOfGis(fc);
  const { parcels, stats } = filterPendingSlivers(all);
  const plan = { slug: a.new, cap: 'qhpk', decision: a.decision, decisionDate: a.date };
  const fresh = parcels.map((p) => {
    const f = normalizeFeature({
      rawId: p.id,
      layer: p.layer,
      name: p.lotCode || p.layer,
      loaiDatRaw: '',
      area_m2: p.area,
      coverage: p.plan.coverage,
      floors: p.plan.floors,
      far: p.plan.far,
      phase: 'QH',
      geometry: p.geometry
    }, plan);
    f.properties.bi_thay_the = 0;
    for (const k of Object.keys(f.properties)) if (f.properties[k] == null) delete f.properties[k];
    return f;
  });
  console.log('new lots', all.length, '→ keep', fresh.length, 'drop', stats.dropped);

  const pack = await readMergedLotFeatures(a.in, { layerName: 'lots' });
  let flagged = 0;
  let replaced = 0;
  const kept = [];
  for (const f of pack.features) {
    const p = f.properties || {};
    if (p.ma_do_an === a.new) { replaced += 1; continue; }
    if (p.ma_do_an === a.old) { p.bi_thay_the = 1; flagged += 1; }
    kept.push({ type: 'Feature', properties: p, geometry: f.geometry });
  }
  if (!flagged) throw new Error('Không thấy lô đồ án cũ ' + a.old);
  console.log('merged in', pack.unique, 'old flagged', flagged, 'prev new removed', replaced);
  const features = kept.concat(fresh);
  fs.mkdirSync(a.out, { recursive: true });
  const tmp = path.join(a.out, 'qhpk_2000.tmp.pmtiles');
  const built = buildMergedPmtiles(features, {
    layerName: 'lots',
    ...QHPK,
    name: 'qhpk_2000',
    description: 'MapLibre qhpk_2000 — ' + a.new + ' thay ' + a.old + ' (bi_thay_the) ' + new Date().toISOString().slice(0, 10),
    outPath: tmp
  });
  const hash = sha1(tmp);
  const out = path.join(a.out, 'qhpk_2000.' + hash + '.pmtiles');
  if (fs.existsSync(out)) fs.rmSync(out, { force: true });
  fs.renameSync(tmp, out);
  const loai = {};
  fresh.forEach((f) => {
    const k = f.properties.layer_goc + ' → ' + f.properties.loai_dat + (f.properties.loai_dat_known ? '' : ' (chưa khớp)');
    loai[k] = (loai[k] || 0) + 1;
  });
  const report = { out, hash, bytes: built.bytes, tiles: built.tiles, features: built.features, flagged, fresh: fresh.length, dropped: stats.dropped, loai };
  if (a.pilot) {
    process.chdir(ROOT);
    const { buildOne } = await import('./build-qhpk-pmtiles.mjs');
    const pilot = await buildOne(a.new, a.name, { parcels: all, inBytes: fs.statSync(a.geojson).size });
    report.pilot = { outBytes: pilot.outBytes, features: pilot.features, bbox: pilot.bbox, tiles: pilot.tiles };
  }
  fs.writeFileSync(path.join(a.out, 'REPLACE-REPORT.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
