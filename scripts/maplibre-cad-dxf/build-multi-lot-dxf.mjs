/**
 * Sinh DXF nhiều lô TT16 từ GeoJSON hiện trạng QHC Phú Lộc (~30 lô, nhiều loại đất).
 * Ghi scripts/fixtures/entry/qhpk-nhieu-lo.dxf (+ bản HT-/QH- cho thẩm định).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { wgs84ToVn2000, CRS_PRESETS, parseDxf, buildParcels } from '../../public/js/cadImport.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(root, 'public/data/qhc-phu-loc/hien-trang-su-dung-dat.geojson');
const OUT_DIR = path.join(root, 'scripts/fixtures/entry');
const TARGET = 32;

/** Mã loaidat/maloaidat (QHC Phú Lộc) → tên layer TT16 (landPatternKey nhận được) */
const CODE_TO_TT16 = {
  ONT: 'DAT_O_Langxom',
  ODT: 'DAT_O_Nhomnhao',
  LUC: 'DAT_NN_Nongnghiep',
  LNK: 'DAT_NN_Nongnghiep',
  MNC: 'DAT_Khac_Honuoc',
  BCS: 'DAT_Dichvu',
  NTD: 'DAT_O_Nhomnhao',
  TSN: 'DAT_NN_Thuysan',
  DGT: 'DAT_HTKT_DuongGT',
  TSC: 'DAT_NN_Thuysan',
  TIN: 'DAT_Dichvu',
  DGD: 'DAT_HTXH_Truonghoc_TH',
  SKC: 'DAT_SX_Congnghiep',
  RST: 'DAT_NN_Rungsanxuat',
  CAN: 'DAT_Coquan',
  DVH: 'DAT_HTXH_Vanhoa',
  DYT: 'DAT_HTXH_Yte',
  DTM: 'DAT_Dichvu',
  TON: 'DAT_Ditich_Tongiao',
  DHT: 'DAT_HTKT_Hatangkhac'
};

function ringWgs(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') return geom.coordinates?.[0] || null;
  if (geom.type === 'MultiPolygon') return geom.coordinates?.[0]?.[0] || null;
  return null;
}

function toVnRing(coords) {
  const crs = CRS_PRESETS.HUE_3;
  const out = [];
  for (const c of coords) {
    if (!Array.isArray(c) || c.length < 2) continue;
    const [lng, lat] = c;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const [e, n] = wgs84ToVn2000(lat, lng, crs);
    if (Number.isFinite(e) && Number.isFinite(n)) out.push([e, n]);
  }
  if (out.length >= 3) {
    const a = out[0];
    const b = out[out.length - 1];
    if (a[0] !== b[0] || a[1] !== b[1]) out.push([...a]);
  }
  return out.length >= 4 ? out : null;
}

function hatchEntity(layer, ring) {
  const verts = ring.slice(0, -1); // bỏ điểm khép
  const lines = [
    '0', 'HATCH',
    '8', layer,
    '10', '0.0', '20', '0.0', '30', '0.0',
    '210', '0.0', '220', '0.0', '230', '1.0',
    '2', 'SOLID',
    '70', '1', '71', '0',
    '91', '1',
    '92', '2',
    '72', '0',
    '73', '1',
    '93', String(verts.length)
  ];
  for (const [x, y] of verts) {
    lines.push('10', String(Math.round(x * 1000) / 1000), '20', String(Math.round(y * 1000) / 1000));
  }
  lines.push('97', '0', '75', '0', '76', '1', '98', '0');
  return lines.join('\n');
}

function wrap(body) {
  return ['0', 'SECTION', '2', 'ENTITIES', body, '0', 'ENDSEC', '0', 'EOF'].join('\n');
}

function pickLots(fc) {
  const byCode = new Map();
  for (const f of fc.features || []) {
    const code = String(f.properties?.maloaidat || f.properties?.loaidat || '').toUpperCase().trim();
    if (!code || !CODE_TO_TT16[code]) continue;
    const ring = toVnRing(ringWgs(f.geometry));
    if (!ring) continue;
    // Bỏ lô quá lớn (rừng) — giữ lô đô thị dễ nhìn
    let area = 0;
    try {
      // shoelace m² xấp xỉ
      for (let i = 0; i < ring.length - 1; i++) {
        area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      }
      area = Math.abs(area) / 2;
    } catch { area = 0; }
    if (area < 80 || area > 250000) continue;
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push({ code, ring, area });
  }
  const codes = [...byCode.keys()].sort((a, b) => byCode.get(b).length - byCode.get(a).length);
  const picked = [];
  // Lấy tối đa 4 mỗi loại rồi fill
  for (const c of codes) {
    for (const lot of byCode.get(c).slice(0, 4)) {
      picked.push(lot);
      if (picked.length >= TARGET) break;
    }
    if (picked.length >= TARGET) break;
  }
  while (picked.length < TARGET) {
    let added = false;
    for (const c of codes) {
      const pool = byCode.get(c);
      const next = pool[picked.filter((p) => p.code === c).length];
      if (next) { picked.push(next); added = true; }
      if (picked.length >= TARGET) break;
    }
    if (!added) break;
  }
  return picked.slice(0, TARGET);
}

const fc = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const lots = pickLots(fc);
if (lots.length < 12) {
  console.error('Quá ít lô phù hợp:', lots.length);
  process.exit(1);
}

const counts = {};
for (const l of lots) counts[l.code] = (counts[l.code] || 0) + 1;

const htParts = lots.map((l) => hatchEntity(`HT_${CODE_TO_TT16[l.code]}`, l.ring));
const qhParts = lots.map((l) => hatchEntity(`QHDD_${CODE_TO_TT16[l.code]}`, l.ring));

// Ranh bao mọi lô (ĐCCB)
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const l of lots) {
  for (const [x, y] of l.ring) {
    if (x < minX) minX = x; if (y < minY) minY = y;
    if (x > maxX) maxX = x; if (y > maxY) maxY = y;
  }
}
const pad = 80;
const ranh = [
  '0', 'LWPOLYLINE', '8', 'RANH_DCCB', '90', '4', '70', '1',
  '10', String(minX - pad), '20', String(minY - pad),
  '10', String(maxX + pad), '20', String(minY - pad),
  '10', String(maxX + pad), '20', String(maxY + pad),
  '10', String(minX - pad), '20', String(maxY + pad)
].join('\n');

const proposePath = path.join(OUT_DIR, 'qhpk-nhieu-lo.dxf');
const htPath = path.join(OUT_DIR, 'HT-qhpk-nhieu-lo.dxf');
const qhPath = path.join(OUT_DIR, 'QH-qhpk-nhieu-lo.dxf');
const dccbPath = path.join(OUT_DIR, 'DCCB-qhpk-nhieu-lo.dxf');
const metaPath = path.join(OUT_DIR, 'qhpk-nhieu-lo.meta.json');
fs.writeFileSync(proposePath, wrap(htParts.join('\n')));
fs.writeFileSync(htPath, wrap(htParts.join('\n')));
fs.writeFileSync(qhPath, wrap(qhParts.join('\n')));
fs.writeFileSync(dccbPath, wrap([ranh, ...qhParts].join('\n')));

const built = buildParcels(
  parseDxf(fs.readFileSync(htPath, 'utf8')).entities.filter((e) => e.kind === 'HATCH'),
  { crs: CRS_PRESETS.HUE_3 }
);
const lats = built.parcels.map((p) => p.lat);
const lngs = built.parcels.map((p) => p.lng);
const c0 = built.parcels[0];
const near = built.parcels.filter((p) => Math.hypot(p.lat - c0.lat, p.lng - c0.lng) < 0.015).slice(0, 12);
const nLats = near.map((p) => p.lat);
const nLngs = near.map((p) => p.lng);
const meta = {
  count: built.parcels.length,
  codes: counts,
  center: {
    lat: lats.reduce((s, v) => s + v, 0) / lats.length,
    lng: lngs.reduce((s, v) => s + v, 0) / lngs.length
  },
  bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
  // Cụm hẹp quanh lô đầu — zoom ≥ 16 để fill-pattern TT16 hiện trên map
  cluster: {
    center: { lat: c0.lat, lng: c0.lng },
    bbox: [
      Math.min(...nLngs) - 0.002,
      Math.min(...nLats) - 0.002,
      Math.max(...nLngs) + 0.002,
      Math.max(...nLats) + 0.002
    ],
    zoom: 16.3,
    count: near.length
  },
  sample: built.parcels.slice(0, 3).map((p) => ({ layer: p.layer, lat: p.lat, lng: p.lng, area: p.area }))
};
fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));

console.log('codes', counts);
console.log('meta', meta);
console.log('wrote', proposePath, htPath, qhPath, dccbPath);
