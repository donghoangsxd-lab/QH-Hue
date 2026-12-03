#!/usr/bin/env node
/**
 * Tạo snapshot tĩnh public/data/planning-dashboard.json cho Dashboard thống kê quy hoạch.
 * Tính sẵn offline các khối nặng (QH756 16 MB, QHC108 5 MB, 2.862 lớp GIS chuyên ngành, phạm vi 15 đô thị QHC)
 * để trình duyệt mở Dashboard tức thì (< 200 ms) mà không tải hàng chục MB GeoJSON hay gọi máy chủ.
 *
 * Chạy: node scripts/build-planning-dashboard.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';
import { QH756_LAND_NAMES } from '../public/js/qh756LandNames.js';
import { LAND_CODES, ZONE_NAMES } from '../public/js/qhc2045.js';
import { GENERAL_PLANS, CORE_AREAS, CORE_ZONE_ID, GP_KINDS } from '../public/js/generalPlan.js';
import { bareName } from '../public/js/urbanStatus.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const readJson = (rel) => JSON.parse(readFileSync(resolve(ROOT, rel), 'utf8'));
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const SECTOR_META = [
  { key: 'sdd', label: 'Sử dụng đất' },
  { key: 'giao-thong', label: 'Giao thông' },
  { key: 'san-nen-thoat-mua', label: 'San nền – Thoát nước mưa' },
  { key: 'cap-dien', label: 'Cấp điện' },
  { key: 'thoat-nuoc-thai', label: 'Thoát nước thải' },
  { key: 'cap-nuoc', label: 'Cấp nước' },
  { key: 'thong-tin-lien-lac', label: 'Thông tin liên lạc' },
  { key: 'chat-thai-ran-nghia-trang', label: 'CTR & Nghĩa trang' }
];

function buildQh756LandUse() {
  const data = readJson('public/data/qh756/sdd.json');
  const features = Array.isArray(data.features) ? data.features : [];
  const byCode = new Map();
  let totalM2 = 0;

  for (const f of features) {
    const p = f?.properties || {};
    const code = String(p.ma || '').trim().toUpperCase() || 'KHAC';
    const areaM2 = Number(p.area) || 0;
    totalM2 += areaM2;
    const prev = byCode.get(code) || {
      code,
      name: QH756_LAND_NAMES[code] || String(p.ten || '').trim() || `Mã ${code}`,
      m2: 0,
      features: 0
    };
    prev.m2 += areaM2;
    prev.features += 1;
    byCode.set(code, prev);
  }

  const totalHa = totalM2 / 10000;
  const groups = [...byCode.values()]
    .map((g) => {
      const ha = g.m2 / 10000;
      return {
        code: g.code,
        name: g.name,
        ha: round2(ha),
        pct: totalHa > 0 ? round2((ha / totalHa) * 100) : 0,
        features: g.features
      };
    })
    .sort((a, b) => b.ha - a.ha);

  return {
    label: 'Quy hoạch thành phố Huế (QĐ 756)',
    unit: 'ha',
    source: data.source || 'public/data/qh756/sdd.json',
    totalHa: round2(totalHa),
    featureCount: features.length,
    groups
  };
}

function buildQhc108LandUse() {
  const data = readJson('public/data/qhc2045/sdd.json');
  const features = Array.isArray(data.features) ? data.features : [];
  const zones = Array.isArray(data.zones) ? data.zones : ['DD', 'NDD', 'NNK'];
  const byCode = new Map();
  const byZone = new Map();
  let totalHa = 0;
  let waterSeaHa = 0;

  for (const f of features) {
    const p = f?.properties || {};
    const cNum = p.c != null ? Number(p.c) : null;
    const codeKey = cNum != null && Number.isFinite(cNum) ? String(cNum) : 'KHAC';
    const ha = Number(p.a) || 0;
    const zCode = zones[p.z] || 'KHAC';
    totalHa += ha;
    if (cNum === 31) waterSeaHa += ha;

    const meta = cNum != null ? LAND_CODES[cNum] : null;
    const prev = byCode.get(codeKey) || {
      code: codeKey,
      tt16Key: meta?.key || null,
      name: meta?.label || `Mã đất ${codeKey}`,
      isSea: cNum === 31,
      ha: 0,
      features: 0
    };
    prev.ha += ha;
    prev.features += 1;
    byCode.set(codeKey, prev);

    const zPrev = byZone.get(zCode) || {
      code: zCode,
      name: ZONE_NAMES[zCode] || zCode,
      ha: 0,
      features: 0
    };
    zPrev.ha += ha;
    zPrev.features += 1;
    byZone.set(zCode, zPrev);
  }

  const totalLandHa = Math.max(0, totalHa - waterSeaHa);
  const groups = [...byCode.values()]
    .map((g) => ({
      code: g.code,
      tt16Key: g.tt16Key,
      name: g.name,
      isSea: g.isSea,
      ha: round2(g.ha),
      pct: totalHa > 0 ? round2((g.ha / totalHa) * 100) : 0,
      pctLand: !g.isSea && totalLandHa > 0 ? round2((g.ha / totalLandHa) * 100) : null,
      features: g.features
    }))
    .sort((a, b) => b.ha - a.ha);

  const zoneRows = [...byZone.values()]
    .map((z) => ({
      code: z.code,
      name: z.name,
      ha: round2(z.ha),
      pct: totalHa > 0 ? round2((z.ha / totalHa) * 100) : 0,
      features: z.features
    }))
    .sort((a, b) => b.ha - a.ha);

  return {
    label: 'QHC đô thị TT Huế 2045 (QĐ 108)',
    unit: 'ha',
    source: 'public/data/qhc2045/sdd.json',
    totalHa: round2(totalHa),
    totalLandHa: round2(totalLandHa),
    waterSeaHa: round2(waterSeaHa),
    featureCount: features.length,
    byZone: zoneRows,
    groups
  };
}

function buildChuyenNganhMatrix() {
  const index = readJson('public/data/chuyen-nganh/index.json');
  const schemesData = readJson('public/data/chuyen-nganh/schemes.json');
  const layers = Array.isArray(index.layers) ? index.layers : [];
  const schemes = Array.isArray(schemesData.schemes) ? schemesData.schemes : [];

  const byLevel = { QHC: 0, QHPK: 0, QHCT: 0 };
  const byStatus = { 'quy-hoach': 0, 'hien-trang': 0 };
  const schemesByLevel = { QHC: 0, QHPK: 0, QHCT: 0 };
  for (const s of schemes) {
    if (s.level && Object.prototype.hasOwnProperty.call(schemesByLevel, s.level)) {
      schemesByLevel[s.level] += 1;
    }
  }

  const sectorMap = new Map(
    SECTOR_META.map((m) => [
      m.key,
      {
        key: m.key,
        label: m.label,
        total: 0,
        byLevel: { QHC: 0, QHPK: 0, QHCT: 0 },
        byStatus: { 'quy-hoach': 0, 'hien-trang': 0 },
        schemeSet: new Set()
      }
    ])
  );

  for (const l of layers) {
    const secKey = String(l.sector || '').trim();
    const lv = String(l.level || '').trim().toUpperCase();
    const st = String(l.status || '').trim();
    if (Object.prototype.hasOwnProperty.call(byLevel, lv)) byLevel[lv] += 1;
    if (Object.prototype.hasOwnProperty.call(byStatus, st)) byStatus[st] += 1;

    if (!sectorMap.has(secKey)) {
      sectorMap.set(secKey, {
        key: secKey,
        label: secKey || 'Khác',
        total: 0,
        byLevel: { QHC: 0, QHPK: 0, QHCT: 0 },
        byStatus: { 'quy-hoach': 0, 'hien-trang': 0 },
        schemeSet: new Set()
      });
    }
    const row = sectorMap.get(secKey);
    row.total += 1;
    if (Object.prototype.hasOwnProperty.call(row.byLevel, lv)) row.byLevel[lv] += 1;
    if (Object.prototype.hasOwnProperty.call(row.byStatus, st)) row.byStatus[st] += 1;
    if (l.scheme) row.schemeSet.add(l.scheme);
  }

  const sectors = [...sectorMap.values()].map((r) => ({
    key: r.key,
    label: r.label,
    total: r.total,
    byLevel: r.byLevel,
    byStatus: r.byStatus,
    schemeCount: r.schemeSet.size
  }));

  return {
    totalLayers: layers.length,
    totalSchemes: schemes.length,
    byLevel,
    byStatus,
    schemesByLevel,
    sectors
  };
}

function buildQhpkScopes() {
  const gpFc = readJson('public/data/generalPlan.geojson');
  const soTay = readJson('public/data/qh-so-tay.json');
  const scopesById = new Map((gpFc.features || []).map((f) => [f.properties?.id, f]));
  const activeQhpk = (soTay.items || []).filter(
    (it) => it && it.cap === 'QHPK' && it.trangThai !== 'het_hieu_luc'
  );

  const defs = [];
  const add = (group, label, depth, plan, scopeId) => {
    const feat = scopesById.get(scopeId) || null;
    const areaHa = feat
      ? turf.area(feat) / 10000
      : (Number(feat?.properties?.km2) > 0 ? Number(feat.properties.km2) * 100 : null);
    const units = plan.city ? null : (plan.units || []);
    let soTayQhpkCount = 0;
    if (!units) {
      soTayQhpkCount = activeQhpk.length;
    } else {
      const want = new Set(units.map(bareName));
      soTayQhpkCount = activeQhpk.filter((it) =>
        (it.wards || []).some((w) => want.has(bareName(w)))
      ).length;
    }
    defs.push({
      id: scopeId,
      group,
      label,
      depth,
      from614: !!plan.scope614,
      totalHa: areaHa != null ? round2(areaHa) : null,
      units,
      soTayQhpkCount
    });
  };

  const city = GENERAL_PLANS.find((p) => p.city);
  if (city) {
    add(GP_KINDS.city, city.name, 0, city, city.id);
    if (city.zones?.[0]) add(GP_KINDS.city, `${city.zones[0].name} (1/10.000)`, 1, city.zones[0], CORE_ZONE_ID);
    for (const a of CORE_AREAS) add(GP_KINDS.city, a.name, 2, a, a.id);
  }
  for (const kind of ['satellite', 'town']) {
    for (const p of GENERAL_PLANS.filter((x) => x.kind === kind)) {
      add(GP_KINDS[kind], `Đô thị ${p.short}`, 0, p, p.id);
    }
  }

  return defs;
}

function main() {
  const snapshot = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString().slice(0, 10),
    landUse: {
      qh756: buildQh756LandUse(),
      qhc108: buildQhc108LandUse()
    },
    chuyenNganh: buildChuyenNganhMatrix(),
    qhpkScopes: buildQhpkScopes()
  };

  const outPath = resolve(ROOT, 'public/data/planning-dashboard.json');
  const json = JSON.stringify(snapshot, null, 2) + '\n';
  writeFileSync(outPath, json, 'utf8');
  const kb = (Buffer.byteLength(json, 'utf8') / 1024).toFixed(1);
  console.log(`[build-planning-dashboard] Đã ghi ${outPath} (${kb} KB)`);
  console.log(`  QH756: ${snapshot.landUse.qh756.totalHa} ha (${snapshot.landUse.qh756.groups.length} mã)`);
  console.log(`  QHC108: ${snapshot.landUse.qhc108.totalHa} ha (đất liền ${snapshot.landUse.qhc108.totalLandHa} ha, ${snapshot.landUse.qhc108.groups.length} mã)`);
  console.log(`  Chuyên ngành GIS: ${snapshot.chuyenNganh.totalLayers} lớp / ${snapshot.chuyenNganh.totalSchemes} đồ án`);
  console.log(`  Phạm vi QHPK: ${snapshot.qhpkScopes.length} đô thị & khu vực`);
}

main();
