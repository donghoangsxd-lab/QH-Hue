#!/usr/bin/env node
/**
 * Xuất ranh đồ án → NDJSON (layer ranh) từ qhc10-ranh + bbox tile index.
 * Không đọc GeoJSON nặng chuyên ngành trừ file ranh nhỏ đã biết.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DATA, ROOT, parseArgs, ensureDir } from './lib/paths.mjs';
import { discoverPlans, findRanhGioi } from './lib/sources.mjs';
import { thuTuUuTien } from './lib/priority.mjs';

function bboxPolygon(bbox) {
  if (!Array.isArray(bbox) || bbox.length < 4) return null;
  const [minx, miny, maxx, maxy] = bbox;
  return {
    type: 'Polygon',
    coordinates: [[
      [minx, miny], [maxx, miny], [maxx, maxy], [minx, maxy], [minx, miny]
    ]]
  };
}

function main() {
  const args = parseArgs();
  const out = path.resolve(String(args.out || ''));
  if (!out) {
    console.error('Usage: node export-ranh.mjs --out file.ndjson');
    process.exit(2);
  }
  ensureDir(path.dirname(out));

  const { plans } = discoverPlans();
  const bySlug = new Map(plans.map((p) => [p.slug, p]));
  const features = [];

  // 1) Ranh thật từ GCS projects/<slug>/ranh-gioi.json (ưu tiên)
  const realRanh = new Set();
  for (const plan of plans) {
    const r = findRanhGioi(plan.slug);
    if (!r) continue;
    realRanh.add(plan.slug);
    features.push({
      type: 'Feature',
      properties: {
        id: `${plan.slug}_ranh`,
        ma_do_an: plan.slug,
        cap: plan.cap || 'qhc',
        thu_tu_uu_tien: thuTuUuTien(plan),
        trang_thai: 'quy_hoach',
        loai_dat: 'RANH',
        dien_tich_m2: null,
        bi_thay_the: false,
        name: plan.name || r.name || plan.slug,
        nguon_ranh: r.source || 'ranh-gioi.json'
      },
      geometry: r.boundary
    });
  }

  // 2) qhc10-ranh.json cho đồ án chưa có ranh-gioi.json
  const ranhPath = path.join(DATA, 'qhc10-ranh.json');
  if (fs.existsSync(ranhPath)) {
    const doc = JSON.parse(fs.readFileSync(ranhPath, 'utf8'));
    const schemes = Array.isArray(doc.schemes) ? doc.schemes : Object.values(doc.schemes || {});
    for (const s of schemes) {
      if (!s?.slug || !s.boundary || realRanh.has(s.slug)) continue;
      const plan = bySlug.get(s.slug) || { slug: s.slug, cap: 'qhc', decision: '', decisionDate: '', catalogOrder: 0 };
      features.push({
        type: 'Feature',
        properties: {
          id: `${s.slug}_ranh`,
          ma_do_an: s.slug,
          cap: plan.cap || 'qhc',
          thu_tu_uu_tien: thuTuUuTien(plan),
          trang_thai: 'quy_hoach',
          loai_dat: 'RANH',
          dien_tich_m2: null,
          bi_thay_the: false,
          name: s.name || s.slug
        },
        geometry: s.boundary
      });
    }
  }

  // Bbox từ tile index khi thiếu boundary thật
  const have = new Set(features.map((f) => f.properties.ma_do_an));
  const stats = { real: realRanh.size, qhc10: features.length - realRanh.size, bbox: 0 };
  for (const plan of plans) {
    if (have.has(plan.slug) || !plan.bbox) continue;
    const g = bboxPolygon(plan.bbox);
    if (!g) continue;
    features.push({
      type: 'Feature',
      properties: {
        id: `${plan.slug}_ranh_bbox`,
        ma_do_an: plan.slug,
        cap: plan.cap,
        thu_tu_uu_tien: thuTuUuTien(plan),
        trang_thai: 'quy_hoach',
        loai_dat: 'RANH_BBOX',
        dien_tich_m2: null,
        bi_thay_the: false,
        name: plan.name,
        approximate: true
      },
      geometry: g
    });
  }

  stats.bbox = features.filter((f) => f.properties.loai_dat === 'RANH_BBOX').length;
  stats.qhc10 = features.filter((f) => f.properties.loai_dat === 'RANH' && !f.properties.nguon_ranh).length;
  process.stderr.write(`ranh: ${JSON.stringify(stats)}\n`);
  const fd = fs.openSync(out, 'w');
  for (const f of features) fs.writeSync(fd, `${JSON.stringify(f)}\n`);
  fs.closeSync(fd);
  process.stdout.write(`${JSON.stringify({ ok: true, features: features.length, out })}\n`);
}

main();
