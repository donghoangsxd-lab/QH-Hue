// Thống kê lô QHC 1/10.000 tô xám (#94a3b8) vì thiếu tên/mã loại đất hoặc không khớp bảng màu.
// Không in hình học. Chỉ đếm thuộc tính layer/name và tỷ lệ theo xã / đồ án.
// Chạy: node scripts/report-qhc10-gray.mjs
//        node scripts/report-qhc10-gray.mjs --json > /tmp/qhc10-gray.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parcelsFromCollection } from '../public/js/linkedLots.js';
import { landPatternKey, TT16_STYLES, landColor } from '../public/js/tt16Symbols.js';
import { landOf } from '../public/js/qhc2045.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const asJson = process.argv.includes('--json');
const UNDETERMINED = 'Chưa xác định';

function isGray(layer, name = '', tone = '') {
  const key = landPatternKey(layer, name);
  if (key && TT16_STYLES[key]) return false;
  if (tone && /^#|^rgb/i.test(String(tone).trim())) return false;
  return !landColor(layer);
}

function walkGeo(dir, out) {
  if (!fs.existsSync(dir)) return;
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
}

function bump(map, key, n = 1) {
  map.set(key, (map.get(key) || 0) + n);
}

function topEntries(map, n = 20) {
  return [...map.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, n)
    .map(([label, count]) => ({ label, count }));
}

function geoJobs() {
  const jobs = [];
  const roots = [
    path.join(root, 'data', 'chuyen-nganh'),
    path.join(root, 'public', 'data', 'chuyen-nganh')
  ];
  const seen = new Set();
  for (const base of roots) {
    if (!fs.existsSync(base)) continue;
    for (const slug of fs.readdirSync(base).sort()) {
      if (!slug.startsWith('qhc-') || seen.has(slug)) continue;
      const files = [];
      walkGeo(path.join(base, slug, 'sdd'), files);
      if (!files.length) continue;
      seen.add(slug);
      jobs.push({ slug, files });
    }
  }
  return jobs;
}

function centerStats() {
  const file = path.join(root, 'public', 'data', 'qhc2045', 'sdd.json');
  if (!fs.existsSync(file)) return null;
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const zones = Array.isArray(doc.zones) ? doc.zones : [];
  let total = 0;
  let gray = 0;
  let undetermined = 0;
  const causes = new Map();
  for (const f of doc.features || []) {
    const g = f && f.geometry;
    const prop = (f && f.properties) || {};
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon')) continue;
    if (Number(prop.c) === 31) continue;
    const land = landOf(zones[prop.z] || '', prop.c);
    const layer = land.key || land.label || UNDETERMINED;
    const name = land.label || '';
    const tone = land.key ? '' : (land.tone || '');
    total += 1;
    if (!isGray(layer, name, tone)) continue;
    gray += 1;
    const cause = land.label || layer || UNDETERMINED;
    if (!land.key && (!land.label || /khác|chưa xác định/i.test(land.label))) undetermined += 1;
    bump(causes, cause);
  }
  return {
    slug: 'qhc-trung-tam',
    name: 'QHC đô thị trung tâm',
    total,
    gray,
    undetermined,
    pct: total ? Number(((100 * gray) / total).toFixed(2)) : 0,
    causes: topEntries(causes, 15)
  };
}

function schemeStats(job) {
  let total = 0;
  let gray = 0;
  let undetermined = 0;
  const causes = new Map();
  for (const file of job.files) {
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    for (const p of parcelsFromCollection(doc, 'QH')) {
      total += 1;
      const layer = String(p.layer || '');
      const name = String(p.name || '');
      if (!isGray(layer, name, p.tone || '')) continue;
      gray += 1;
      const blank = !layer || layer === UNDETERMINED || layer === 'Khác' || /^đất khác$/i.test(layer);
      if (blank) undetermined += 1;
      bump(causes, blank ? UNDETERMINED : layer);
    }
  }
  return {
    slug: job.slug,
    total,
    gray,
    undetermined,
    pct: total ? Number(((100 * gray) / total).toFixed(2)) : 0,
    causes: topEntries(causes, 15)
  };
}

const rows = [];
const center = centerStats();
if (center) rows.push(center);
for (const job of geoJobs()) rows.push(schemeStats(job));

const total = rows.reduce((n, r) => n + r.total, 0);
const gray = rows.reduce((n, r) => n + r.gray, 0);
const undetermined = rows.reduce((n, r) => n + r.undetermined, 0);
const globalCauses = new Map();
for (const r of rows) {
  for (const c of r.causes) bump(globalCauses, c.label, c.count);
}

const report = {
  total,
  gray,
  undetermined,
  pct: total ? Number(((100 * gray) / total).toFixed(2)) : 0,
  byScheme: rows.filter((r) => r.total).sort((a, b) => b.pct - a.pct || b.gray - a.gray),
  globalCauses: topEntries(globalCauses, 30)
};

if (asJson) {
  process.stdout.write(`${JSON.stringify(report)}\n`);
} else {
  console.log(`QHC10 xám: ${gray}/${total} (${report.pct}%) · Chưa xác định: ${undetermined}`);
  for (const r of report.byScheme.slice(0, 25)) {
    const tip = (r.causes[0] && r.causes[0].label) || '—';
    console.log(`  ${r.pct.toFixed(1).padStart(5)}%  ${String(r.gray).padStart(5)}/${String(r.total).padStart(5)}  ${r.slug}  · top: ${tip}`);
  }
  console.log('Nguyên nhân (toàn cục):');
  for (const c of report.globalCauses.slice(0, 15)) {
    console.log(`  ${String(c.count).padStart(5)}  ${c.label}`);
  }
}
