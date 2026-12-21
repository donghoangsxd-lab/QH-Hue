#!/usr/bin/env node
/**
 * Script quét tự động nhận diện tuyến đường tiếp cận & lộ giới trên dữ liệu lô quy hoạch thật (PMTiles + chuyen-nganh + QĐ).
 * Chạy: node scripts/scan-lot-road-access.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMergedLotFeatures } from './lib/read-merged-lots.mjs';
import { roadSectionOf } from '../public/js/roadSections.js';
import {
  detectLotRoadAccess,
  formatRoadWidth,
  geomCentroidLngLat,
  isRoadSurfaceLot,
  isWaterLot
} from '../public/js/lotRoadAccessCore.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SCHEMES = [
  'qhpk-tt-phia-nam-0f29aa49',
  'qhpk-kinh-thanh-hue-ed57054e',
  'qhpk-tt-phia-dong-26123071',
  'qhpk-tt-phia-tay-8e910b7b',
  'qhpk-a-6cfacf24'
];

const cn = JSON.parse(fs.readFileSync(path.join(root, 'public/data/chuyen-nganh/index.json'), 'utf8'));
const qdTable = JSON.parse(fs.readFileSync(path.join(root, 'public/data/road-widths-qd.json'), 'utf8'));
const gt10 = JSON.parse(fs.readFileSync(path.join(root, 'public/data/qhc2045/giaothong10.json'), 'utf8'));
const decisionWidths = qdTable.roads || {};
const tier2Roads = (gt10.features || []).filter((f) => f?.properties?.L !== 's');

function bboxOf(geom) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (node) => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === 'number') {
      if (node[0] < w) w = node[0];
      if (node[0] > e) e = node[0];
      if (node[1] < s) s = node[1];
      if (node[1] > n) n = node[1];
      return;
    }
    for (const c of node) walk(c);
  };
  walk(geom?.coordinates);
  return [w, s, e, n];
}

async function loadTier1RoadsForScheme(slug) {
  const layer = (cn.layers || []).find((l) =>
    l.scheme === slug &&
    l.sector === 'giao-thong' &&
    l.status === 'quy-hoach' &&
    l.geomType === 'LineString' &&
    /mang-luoi-giao-thong/i.test(l.file || '') &&
    !/duong-sat|duong-thuy/i.test(l.file || '')
  );
  if (!layer || !layer.file) return [];
  if (/^https?:\/\//.test(layer.file)) {
    try {
      const r = await fetch(layer.file);
      if (!r.ok) return [];
      const gj = await r.json();
      return gj.features || [];
    } catch {
      return [];
    }
  }
  const local = path.join(root, 'public', layer.file);
  if (!fs.existsSync(local)) return [];
  return JSON.parse(fs.readFileSync(local, 'utf8')).features || [];
}

const totals = {
  lots: 0,
  lotsDetected: 0,
  lotsTier1: 0,
  lotsTier2: 0,
  lotsTier3: 0,
  lotsNone: 0,
  frontages: 0,
  fTier1: 0,
  fTier2: 0,
  fTier3: 0
};

const perScheme = [];
const dongDaSamples = [];
const cornerSamples = [];

for (const slug of SCHEMES) {
  const pmFile = path.join(root, 'public/data/qhpk-pilot', slug + '.pmtiles');
  if (!fs.existsSync(pmFile)) continue;
  const raw = await readMergedLotFeatures(pmFile);
  const allLots = (raw.features || raw).filter((f) => f?.geometry && !isRoadSurfaceLot(f.properties) && !isWaterLot(f.properties));
  const bboxes = allLots.map((f) => bboxOf(f.geometry));
  const tier1Roads = await loadTier1RoadsForScheme(slug);

  const st = { slug, lots: allLots.length, tier1Roads: tier1Roads.length, detected: 0, t1: 0, t2: 0, t3: 0, none: 0, frontages: 0, f1: 0, f2: 0, f3: 0 };
  const PAD = 0.0014; // ~150 m

  for (let i = 0; i < allLots.length; i++) {
    const lot = allLots[i];
    const [w, s, e, n] = bboxes[i];
    const siblings = [];
    for (let j = 0; j < allLots.length; j++) {
      if (j === i) continue;
      const b = bboxes[j];
      if (b[2] < w - PAD || b[0] > e + PAD || b[3] < s - PAD || b[1] > n + PAD) continue;
      siblings.push(allLots[j]);
    }

    const res = detectLotRoadAccess({
      lotGeom: lot.geometry,
      lotProps: lot.properties,
      siblingLots: siblings,
      tier1Roads,
      tier2Roads,
      decisionWidths,
      roadSectionOf
    });

    totals.lots++;
    if (res.frontages.length) {
      st.detected++;
      totals.lotsDetected++;
      const bestTier = Math.min(...res.frontages.map((x) => x.tier));
      if (bestTier === 1) { st.t1++; totals.lotsTier1++; }
      else if (bestTier === 2) { st.t2++; totals.lotsTier2++; }
      else { st.t3++; totals.lotsTier3++; }

      for (const fr of res.frontages) {
        st.frontages++;
        totals.frontages++;
        if (fr.tier === 1) { st.f1++; totals.fTier1++; }
        else if (fr.tier === 2) { st.f2++; totals.fTier2++; }
        else { st.f3++; totals.fTier3++; }
      }

      // Lô mẫu góc Đống Đa – Ngô Gia Tự
      if (slug === 'qhpk-tt-phia-nam-0f29aa49') {
        const names = res.frontages.map((x) => x.roadName).join(' | ');
        if (/đống đa/i.test(names) && /ngô gia tự/i.test(names)) {
          dongDaSamples.unshift({ id: lot.properties.i || lot.properties.id, name: lot.properties.n || lot.properties.l, frontages: res.frontages });
        } else if (/đống đa|ngô gia tự/i.test(names) && res.frontages.length >= 2 && dongDaSamples.length < 6) {
          dongDaSamples.push({ id: lot.properties.i || lot.properties.id, name: lot.properties.n || lot.properties.l, frontages: res.frontages });
        }
      }

      if (res.frontages.length >= 2 && cornerSamples.length < 6 && res.frontages.some((x) => x.roadName)) {
        cornerSamples.push({ slug, id: lot.properties.i || lot.properties.id, name: lot.properties.n || lot.properties.l, frontages: res.frontages });
      }
    } else {
      st.none++;
      totals.lotsNone++;
    }
  }
  perScheme.push(st);
}

const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : '0%');
console.log('=== TỔNG HỢP QUÉT LÔ QUY HOẠCH THẬT ===');
console.log(`Tổng số lô quét: ${totals.lots} | Nhận diện được: ${totals.lotsDetected} (${pct(totals.lotsDetected, totals.lots)}) | Không phát hiện: ${totals.lotsNone} (${pct(totals.lotsNone, totals.lots)})`);
console.log(`Theo tầng ưu tiên cao nhất của lô: Tầng 1 = ${totals.lotsTier1} (${pct(totals.lotsTier1, totals.lots)}), Tầng 2 = ${totals.lotsTier2} (${pct(totals.lotsTier2, totals.lots)}), Tầng 3 = ${totals.lotsTier3} (${pct(totals.lotsTier3, totals.lots)})`);
console.log(`Tổng cạnh mặt tiền nhận diện: ${totals.frontages} (Tầng 1 = ${totals.fTier1} [${pct(totals.fTier1, totals.frontages)}], Tầng 2 = ${totals.fTier2} [${pct(totals.fTier2, totals.frontages)}], Tầng 3 = ${totals.fTier3} [${pct(totals.fTier3, totals.frontages)}])`);

console.log('\n=== CHI TIẾT TỪNG ĐỒ ÁN ===');
for (const s of perScheme) {
  console.log(`- ${s.slug}: ${s.lots} lô (GT T1: ${s.tier1Roads} đoạn) -> nhận diện ${s.detected} (${pct(s.detected, s.lots)}) [T1:${s.t1}, T2:${s.t2}, T3:${s.t3}, none:${s.none}]`);
}

console.log('\n=== LÔ MẪU KHU VỰC ĐỐNG ĐA – NGÔ GIA TỰ ===');
for (const item of dongDaSamples.slice(0, 6)) {
  const desc = item.frontages.map((f) => `${f.roadName || 'Đường tiếp cận'}: ${formatRoadWidth(f)} (T${f.tier})`).join(' ; ');
  console.log(`- [${item.id}] ${item.name} -> ${desc}`);
}

console.log('\n=== LÔ GÓC MẪU KHÁC ===');
for (const item of cornerSamples.slice(0, 5)) {
  const desc = item.frontages.map((f) => `${f.roadName || 'Đường tiếp cận'}: ${formatRoadWidth(f)} (T${f.tier})`).join(' ; ');
  console.log(`- [${item.slug} / ${item.id}] ${item.name} -> ${desc}`);
}
