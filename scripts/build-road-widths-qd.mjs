#!/usr/bin/env node
/**
 * Tổng hợp bảng lộ giới pháp lý (tầng 2) từ QĐ 108/QĐ-TTg (QHC 2045 giaothong10.json + roadSections.js)
 * và các lớp quy hoạch mạng lưới giao thông phê duyệt trong public/data/chuyen-nganh/index.json.
 * Chạy: node scripts/build-road-widths-qd.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { roadSectionOf } from '../public/js/roadSections.js';
import { normalizeRoadName, parseRoadWidth } from '../public/js/lotRoadAccessCore.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const table = new Map();

const gt10 = JSON.parse(fs.readFileSync(path.join(root, 'public/data/qhc2045/giaothong10.json'), 'utf8'));
for (const f of (gt10.features || [])) {
  const p = f.properties || {};
  const nm = String(p.n || '').trim();
  const key = normalizeRoadName(nm);
  if (!key || !p.s) continue;
  const sec = roadSectionOf(p.s);
  if (!sec || !sec.b) continue;
  const entry = Array.isArray(sec.b)
    ? { name: nm, widthM: (sec.b[0] + sec.b[1]) / 2, widthRange: sec.b, section: p.s, decision: 'QĐ 108/QĐ-TTg' }
    : { name: nm, widthM: sec.b, section: p.s, decision: 'QĐ 108/QĐ-TTg' };
  if (!table.has(key)) table.set(key, entry);
}

const cn = JSON.parse(fs.readFileSync(path.join(root, 'public/data/chuyen-nganh/index.json'), 'utf8'));
const roadLayers = (cn.layers || []).filter((l) =>
  l.sector === 'giao-thong' &&
  l.status === 'quy-hoach' &&
  l.geomType === 'LineString' &&
  /mang-luoi-giao-thong/i.test(l.file || '') &&
  !/duong-sat|duong-thuy/i.test(l.file || '') &&
  /^https:\/\//.test(l.file || '')
);

let idx = 0;
async function worker() {
  while (idx < roadLayers.length) {
    const l = roadLayers[idx++];
    try {
      const r = await fetch(l.file);
      if (!r.ok) continue;
      const gj = await r.json();
      for (const f of (gj.features || [])) {
        const p = f.properties || {};
        const nm = String(p.tenduong || p.tendoituong || p.nhanbando || '').trim();
        const key = normalizeRoadName(nm);
        if (!key) continue;
        const w = parseRoadWidth(p);
        if (!w) continue;
        if (!table.has(key)) {
          table.set(key, {
            name: nm,
            widthM: w.widthM,
            ...(w.widthRange ? { widthRange: w.widthRange } : {}),
            ...(w.sectionCode ? { section: w.sectionCode } : {}),
            scheme: l.scheme,
            decision: 'QĐ phê duyệt ' + l.level
          });
        }
      }
    } catch { /* skip network errors */ }
  }
}
await Promise.all(Array.from({ length: 8 }, worker));

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: 'QĐ 108/QĐ-TTg (QHC 2045) & lớp mạng lưới giao thông phê duyệt trong chuyen-nganh',
  count: table.size,
  roads: Object.fromEntries([...table.entries()].sort((a, b) => a[0].localeCompare(b[0])))
};
const outPath = path.join(root, 'public/data/road-widths-qd.json');
fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log('Total clean named roads in road-widths-qd.json:', table.size);
