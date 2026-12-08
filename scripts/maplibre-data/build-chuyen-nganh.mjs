#!/usr/bin/env node
/**
 * Chuyên ngành → PMTiles theo NGÀNH (sector) như app nhóm (chuyenNganh.js): 8 file cn_<sector>.<hash>.pmtiles.
 *
 *   node scripts/maplibre-data/fetch-layer-sources.mjs --only chuyen-nganh     # tải nguồn GCS (đọc)
 *   node --max-old-space-size=8192 scripts/maplibre-data/build-chuyen-nganh.mjs --out /workspace/qh-build-out/layers
 *   ... --dry-run                       # chỉ lập kế hoạch + báo cáo, không tile
 *   ... --sector giao-thong,cap-dien    # chỉ vài ngành
 *   ... --split-status                  # mỗi ngành tách hien-trang / quy-hoach (khi file > 450 MB)
 *
 * Nguồn mỗi lớp (index.json `file`): URL GCS → .cache/layer-src/chuyen-nganh/… hoặc bản trong repo;
 * đường local data/chuyen-nganh/… → ROOT/<file>. Lớp trỏ data/qhc2045/*, projects/*, data/qhc-chan-may/*
 * (16 lớp "ref") KHÔNG gộp — đã nằm trong qhc2045_*.pmtiles / qhc|qhpk|qhct merged.
 * Mỗi feature: id (promoteId, chuỗi <crc32 đường dẫn>_<stt>), scheme, cn_lop (tên file lớp), cn_tt (ht|qh),
 * cn_cap (QHC|QHPK|QHCT), cn_tyle + thuộc tính gốc (trùng tên id/scheme → hậu tố _goc) bỏ trường GIS nội bộ / hồ sơ lặp (DROP_PROPS).
 * source-layer: poly | line | point. Zoom thấp nhất theo tỷ lệ đồ án (MINZOOM_BY_SCALE).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA, ROOT, ensureDir, parseArgs, relPosix } from './lib/paths.mjs';
import { runTippecanoe } from './lib/tippecanoe-run.mjs';
import { SRC_DIR } from './fetch-layer-sources.mjs';
import { CN_TIPPECANOE, CN_DROP_PROPS } from './lib/schema.mjs';
import { WARN_BYTES } from './lib/paths.mjs';

const GCS_BASE = 'https://storage.googleapis.com/hue-infra-data-us/chuyen-nganh/v1/';

function resolveSource(file) {
  if (file.startsWith(GCS_BASE)) {
    const rel = file.slice(GCS_BASE.length);
    for (const p of [path.join(SRC_DIR, 'chuyen-nganh', rel), path.join(DATA, 'chuyen-nganh', rel), path.join(ROOT, 'data', 'chuyen-nganh', rel)]) if (fs.existsSync(p)) return { abs: p };
    return { missing: 'gcs-not-found' };
  }
  if (/^data\/chuyen-nganh\//.test(file)) {
    for (const p of [path.join(ROOT, file), path.join(DATA, file.replace(/^data\//, ''))]) if (fs.existsSync(p)) return { abs: p };
    return { missing: 'local-not-in-repo-nor-gcs' };
  }
  return { ref: true };
}

const crc = (s) => zlib.crc32 ? zlib.crc32(Buffer.from(s)) >>> 0 : [...s].reduce((h, c) => ((h * 31) + c.charCodeAt(0)) >>> 0, 7);
const kindOf = (t) => (/Polygon/.test(t) ? 'poly' : /LineString/.test(t) ? 'line' : /Point/.test(t) ? 'point' : null);

const RESERVED = new Set(['id', 'scheme', 'cn_lop', 'cn_tt', 'cn_cap', 'cn_tyle']);
function cleanProps(src) {
  const out = {};
  for (const [k, v] of Object.entries(src || {})) {
    if (CN_DROP_PROPS.has(k.toLowerCase()) || v == null || v === '') continue;
    out[RESERVED.has(k) ? `${k}_goc` : k] = typeof v === 'object' ? JSON.stringify(v) : v;
  }
  return out;
}

async function main() {
  const args = parseArgs();
  const dry = Boolean(args['dry-run'] || args.dry);
  const outDir = path.resolve(String(args.out || path.join(ROOT, '.cache', 'maplibre-data', 'layers')));
  const tmpDir = path.join(outDir, '.tmp');
  const only = args.sector ? new Set(String(args.sector).split(',')) : null;
  const splitStatus = Boolean(args['split-status']);
  const reg = JSON.parse(fs.readFileSync(path.join(DATA, 'chuyen-nganh', 'index.json'), 'utf8'));
  ensureDir(tmpDir);

  const groups = new Map(); // groupName -> { sector, status?, stream, path, stats }
  const report = { skippedRef: [], skippedMissing: [], dupFiles: 0, layersUsed: 0, groups: {} };
  const seen = new Set();
  const attrCount = {};

  const groupFor = (sector, status) => {
    const name = splitStatus ? `cn_${sector.replace(/-/g, '_')}_${status === 'hien-trang' ? 'ht' : 'qh'}` : `cn_${sector.replace(/-/g, '_')}`;
    if (!groups.has(name)) {
      const p = path.join(tmpDir, `${name}.ndjson`);
      groups.set(name, { name, sector, path: p, fd: dry ? null : fs.openSync(p, 'w'), in: { poly: 0, line: 0, point: 0 }, layers: 0, srcBytes: 0, minzoom: 99 });
    }
    return groups.get(name);
  };

  for (const l of reg.layers) {
    if (only && !only.has(l.sector)) continue;
    const src = resolveSource(String(l.file));
    if (src.ref) { report.skippedRef.push({ scheme: l.scheme, name: l.name, file: l.file }); continue; }
    if (src.missing) { report.skippedMissing.push({ scheme: l.scheme, sector: l.sector, status: l.status, name: l.name, file: l.file, featureCount: l.featureCount ?? null, why: src.missing }); continue; }
    if (seen.has(src.abs)) { report.dupFiles += 1; continue; }
    seen.add(src.abs);
    const g = groupFor(l.sector, l.status);
    const fc = JSON.parse(fs.readFileSync(src.abs, 'utf8'));
    const feats = Array.isArray(fc.features) ? fc.features : [];
    const lop = path.basename(String(l.file)).replace(/\.geojson$|\.json$/, '');
    const fileKey = crc(`${l.scheme}/${l.sector}/${l.status}/${lop}`).toString(36);
    const zmin = CN_TIPPECANOE.minzoom(l.scale, l.level);
    g.layers += 1; g.srcBytes += fs.statSync(src.abs).size; g.minzoom = Math.min(g.minzoom, zmin);
    report.layersUsed += 1;
    let i = 0;
    for (const f of feats) {
      const kind = f && f.geometry ? kindOf(f.geometry.type) : null;
      if (!kind) continue;
      const props = cleanProps(f.properties);
      for (const k of Object.keys(props)) attrCount[k] = (attrCount[k] || 0) + 1;
      const out = {
        type: 'Feature',
        tippecanoe: { layer: kind, minzoom: zmin },
        properties: { ...props, id: `${fileKey}_${i}`, scheme: l.scheme, cn_lop: lop, cn_tt: l.status === 'hien-trang' ? 'ht' : 'qh', cn_cap: l.level, ...(l.scale ? { cn_tyle: l.scale } : {}) },
        geometry: f.geometry
      };
      i += 1; g.in[kind] += 1;
      if (!dry) fs.writeSync(g.fd, `${JSON.stringify(out)}\n`);
    }
  }

  const built = [];
  for (const g of groups.values()) {
    if (g.fd != null) fs.closeSync(g.fd);
    const total = g.in.poly + g.in.line + g.in.point;
    const entry = { name: g.name, sector: g.sector, layers: g.layers, featuresIn: g.in, total, srcMB: +(g.srcBytes / 1048576).toFixed(1), zooms: [CN_TIPPECANOE.minzoomAll, CN_TIPPECANOE.maxzoom] };
    if (!dry && total) {
      const t0 = Date.now();
      const r = runTippecanoe({
        name: g.name, inputs: [g.path], outDir, tmpDir,
        args: [`--minimum-zoom=${CN_TIPPECANOE.minzoomAll}`, `--maximum-zoom=${CN_TIPPECANOE.maxzoom}`, ...CN_TIPPECANOE.extra,
          `--description=Chuyên ngành ${g.sector} (cn_*), promoteId=id; source-layer poly|line|point`]
      });
      Object.assign(entry, { file: path.basename(r.file), bytes: r.bytes, mb: +(r.bytes / 1048576).toFixed(1), hash: r.hash, seconds: Math.round((Date.now() - t0) / 1000), warnOver450MB: r.bytes > WARN_BYTES });
      fs.writeFileSync(path.join(outDir, `${g.name}.tippecanoe.log`), r.log);
      fs.unlinkSync(g.path);
    }
    built.push(entry);
  }
  report.groups = built;
  report.attrTop = Object.entries(attrCount).sort((a, b) => b[1] - a[1]).slice(0, 60);
  const outJson = path.join(outDir, dry ? 'cn-plan.json' : 'cn-build.json');
  fs.writeFileSync(outJson, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ out: relPosix(outJson), layersUsed: report.layersUsed, skippedRef: report.skippedRef.length, skippedMissing: report.skippedMissing.length, dupFiles: report.dupFiles, groups: built }, null, 2)}\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
