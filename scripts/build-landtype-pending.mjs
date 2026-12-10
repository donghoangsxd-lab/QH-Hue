#!/usr/bin/env node
/**
 * Sinh public/data/landtype-pending.json — danh sách theo dõi lô chưa có chức năng hợp lệ
 * (sau LABEL_ALIAS B8). Không gọi gisHue; mapid/linkGis lấy từ catalog trong repo.
 *
 *   node scripts/build-landtype-pending.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { landPatternKey, TT16_STYLES } from '../public/js/tt16Symbols.js';
import { readPmtilesAttrs } from './maplibre-data/lib/read-pmtiles.mjs';
import {
  filterPendingSlivers,
  isPendingLand,
  parcelAreaM2,
  PENDING_SLIVER_MIN_M2
} from './lib/pending-sliver-filter.mjs';

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(repo, 'public', 'data', 'landtype-pending.json');
const GIS_HOST = 'https://gissonganh.hue.gov.vn';
const POLY = new Set(['Polygon', 'MultiPolygon']);

function foldKey(key) {
  return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function prop(props, keys) {
  if (!props || typeof props !== 'object') return '';
  const map = new Map(Object.keys(props).map((k) => [foldKey(k), k]));
  for (const key of keys) {
    const hit = map.get(key);
    if (hit == null) continue;
    const text = String(props[hit] ?? '').trim();
    if (text) return text;
  }
  return '';
}

function foldCompact(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'D')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '');
}

function isTrueDatKhac(text) {
  return foldCompact(text) === 'DATKHAC';
}

function layerFromProps(properties) {
  const chu = prop(properties, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']);
  const loai = prop(properties, ['loaidat']);
  const cad = prop(properties, ['autocad_la', 'autocad_layer', 'layer']);
  const note = prop(properties, ['ghichu']);
  const numeric = /^\d+(\.\d+)?$/;
  let layer = '';
  if (chu && !numeric.test(chu)) layer = chu;
  else if (loai && !numeric.test(loai)) layer = loai;
  else if (cad && !numeric.test(cad)) layer = cad;
  else if (note && !numeric.test(note) && /đất|dat |nhóm|cay xanh|cây xanh|giao thông/i.test(note)) layer = note;
  else if (loai && numeric.test(loai)) layer = `[loaidat=${loai}]`;
  else layer = '(trống)';
  return layer.slice(0, 120);
}

function lotNameFromProps(properties) {
  return prop(properties, ['kyhieulodat', 'solo', 'nhanbando']).slice(0, 40);
}

function walkFiles(root, pred, out = []) {
  if (!fs.existsSync(root)) return out;
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, ent.name);
    if (ent.isDirectory()) walkFiles(p, pred, out);
    else if (pred(p, ent.name)) out.push(p);
  }
  return out;
}

function slugOf(file) {
  const parts = file.split(/[/\\]/);
  const i = parts.findIndex((x) => x === 'chuyen-nganh');
  return i >= 0 && parts[i + 1] ? parts[i + 1] : path.basename(path.dirname(path.dirname(file)));
}

function readDbfRecords(buf) {
  if (!buf || buf.length < 32) return [];
  const n = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  const fields = [];
  for (let off = 32; off + 32 <= headerLen - 1; off += 32) {
    if (buf[off] === 0x0d) break;
    const name = buf.slice(off, off + 11).toString('ascii').replace(/\0.*$/, '').trim();
    const type = String.fromCharCode(buf[off + 11]);
    const size = buf[off + 16];
    fields.push({ name, type, size });
  }
  let decode = (b) => b.toString('utf8');
  try {
    const iconv = require('iconv-lite');
    decode = (b) => iconv.decode(b, 'win1258');
  } catch {
    /* giữ utf8 */
  }
  const rows = [];
  let pos = headerLen;
  for (let i = 0; i < n && pos + recLen <= buf.length; i += 1, pos += recLen) {
    if (buf[pos] === 0x2a) continue;
    const row = {};
    let o = pos + 1;
    for (const f of fields) {
      const raw = buf.slice(o, o + f.size);
      o += f.size;
      row[f.name] = decode(raw).replace(/\0/g, '').trim();
    }
    rows.push(row);
  }
  return rows;
}

function dbfFromZip(zipPath) {
  const listed = spawnSync('tar', ['-tf', zipPath], { encoding: 'utf8' });
  if (listed.status !== 0) return null;
  const dbfName = String(listed.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find((s) => /\.dbf$/i.test(s));
  if (!dbfName) return null;
  const extracted = spawnSync('tar', ['-xOf', zipPath, dbfName], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  if (extracted.status !== 0 || !extracted.stdout) return null;
  return readDbfRecords(Buffer.from(extracted.stdout));
}

function* iterPropsFromGeojson(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const features = doc?.type === 'FeatureCollection' ? doc.features
    : doc?.type === 'Feature' ? [doc]
      : Array.isArray(doc) ? doc
        : [];
  for (const f of features || []) {
    const g = f && f.geometry;
    if (g && !POLY.has(g.type)) continue;
    const props = f?.properties || {};
    const layer = layerFromProps(props);
    const name = lotNameFromProps(props);
    // Khớp lọc tile: bỏ pending không diện tích / < 10 m²
    if (isPendingLand(layer, name)) {
      const parcel = {
        layer,
        name,
        area: props.dientich != null ? props.dientich : props.DienTich,
        geometry: g || null
      };
      if (!(parcelAreaM2(parcel) >= PENDING_SLIVER_MIN_M2)) continue;
    }
    yield props;
  }
}

function keepDbfPending(props) {
  const layer = layerFromProps(props);
  const name = lotNameFromProps(props);
  if (!isPendingLand(layer, name)) return true;
  const parcel = { layer, name, area: props.dientich || props.DienTich || props.DIENTICH };
  return parcelAreaM2(parcel) >= PENDING_SLIVER_MIN_M2;
}

function listPmtiles() {
  const dirs = [
    path.join(repo, 'public', 'data', 'qhc10-tiles'),
    path.join(repo, 'public', 'data', 'qhpk-pilot'),
    path.join(repo, 'public', 'data', 'qhct-tiles')
  ];
  const bySlug = new Map();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) {
      if (!name.endsWith('.pmtiles')) continue;
      const slug = name.replace(/\.pmtiles$/i, '');
      if (!bySlug.has(slug)) bySlug.set(slug, path.join(dir, name));
    }
  }
  return bySlug;
}

async function* iterSourceProps() {
  const root = path.join(repo, 'data', 'chuyen-nganh');
  const geos = walkFiles(root, (p, name) => name === 'chuc-nang-su-dung-dat.geojson');
  const zips = walkFiles(root, (p, name) => name === 'chuc-nang-su-dung-dat.zip');
  const covered = new Set();

  // Ưu tiên PMTiles (đã lọc sliver) khi có — khớp dữ liệu hiển thị trên bản đồ.
  const tiles = listPmtiles();
  for (const [slug, file] of [...tiles.entries()].sort((a, b) => a[0].localeCompare(b[0], 'vi'))) {
    let dec;
    try {
      dec = await readPmtilesAttrs(file, { layerName: 'lots', withGeometry: true });
    } catch {
      continue;
    }
    covered.add(slug);
    const parcels = (dec.features || []).map((row) => ({
      layer: row.layer || '',
      name: row.name || '',
      geometry: row.geometry || null
    }));
    const kept = filterPendingSlivers(parcels).parcels;
    for (const row of kept) {
      yield {
        slug,
        props: {
          chucnangsudungdat: row.layer || '',
          kyhieulodat: row.name || '',
          loaidat: ''
        },
        source: 'pmtiles-attrs'
      };
    }
  }

  for (const file of geos) {
    const slug = slugOf(file);
    if (covered.has(slug)) continue;
    covered.add(slug);
    for (const props of iterPropsFromGeojson(file)) {
      yield { slug, props, source: 'geojson' };
    }
  }

  for (const file of zips) {
    const slug = slugOf(file);
    if (covered.has(slug)) continue;
    const rows = dbfFromZip(file);
    if (!rows) continue;
    covered.add(slug);
    for (const props of rows) {
      if (!keepDbfPending(props)) continue;
      yield { slug, props, source: 'dbf-zip' };
    }
  }
}

/** Lý do / đề xuất — không đoán khi trống / QH-* / loaidat số / HG bảo tồn. */
function classifyPending(name) {
  const raw = String(name || '').trim();
  const compact = foldCompact(raw);
  if (!raw || raw === '(trống)' || !compact) {
    return { reason: 'Tên trống / thiếu chức năng trên nguồn hiện có', suggest: null };
  }
  if (isTrueDatKhac(raw)) {
    return { reason: 'Đồ án ghi Đất khác (không đưa vào pending)', suggest: null, skip: true };
  }
  if (/^CHUAXACDINH|DATCHUAXACDINH$/i.test(compact)) {
    return { reason: 'Nguồn ghi «Chưa xác định»', suggest: null };
  }
  if (/^\[loaidat=\d+\]$/i.test(raw) || /^\d{1,3}$/.test(raw)) {
    return { reason: 'Chỉ còn mã số loaidat gisHue — cần chú giải theo mapid', suggest: null };
  }
  if (/^QH\s*-/i.test(raw)) {
    return { reason: 'Tên lớp = tên đồ án (QH-*) — cần tra lại chức năng từ gisHue', suggest: null };
  }
  if (/HG.*BAOTON|BAOTONTHIENNHIEN/i.test(compact)) {
    return { reason: 'HG bảo tồn — owner chưa duyệt alias TT16', suggest: null };
  }
  if (/DATXAYDUNG(CAC)?CHUCNANGKHAC|DATXAYDUNGCHUCNANGKHAC|DATXAYDUNGCONGTRINH|DATCONGTRINH/i.test(compact)
    || /^(KHAC|LEVEL\d+|RANHQH|RANHGIOI|NETMANH|HUEGROUP|CUA|NEN|HAT|KT|VIEN|C)$/i.test(compact)) {
    return { reason: 'Tên mơ hồ / nhiễu CAD — chờ xác nhận hoặc tra gisHue', suggest: null };
  }
  return { reason: 'Chưa có khóa TT16 — chờ xác nhận hoặc tra gisHue theo mapid', suggest: null };
}

function loadMapidIndex() {
  const bySlug = new Map();
  const put = (slug, mapid, source) => {
    if (!slug) return;
    const n = Number(mapid);
    if (!Number.isFinite(n) || n <= 0) return;
    const prev = bySlug.get(slug);
    if (!prev) bySlug.set(slug, { mapid: n, source });
  };

  const schemesPath = path.join(repo, 'public', 'data', 'chuyen-nganh', 'schemes.json');
  if (fs.existsSync(schemesPath)) {
    const doc = JSON.parse(fs.readFileSync(schemesPath, 'utf8'));
    for (const row of doc.schemes || []) {
      put(row.slug, row.mapid, 'chuyen-nganh/schemes.json');
      if (row.catalogScheme) put(row.catalogScheme, row.mapid, 'chuyen-nganh/schemes.json');
    }
  }

  const sddPath = path.join(repo, 'public', 'data', 'su-dung-dat-index.json');
  if (fs.existsSync(sddPath)) {
    const doc = JSON.parse(fs.readFileSync(sddPath, 'utf8'));
    for (const row of doc.layers || []) {
      put(row.scheme, row.mapid, 'su-dung-dat-index.json');
    }
    for (const row of doc.aliases || []) {
      put(row.slug, row.mapid, 'su-dung-dat-index.json');
      put(row.scheme, row.mapid, 'su-dung-dat-index.json');
    }
  }

  const qhcXa = path.join(repo, 'public', 'data', 'qhc-xa', 'catalog.json');
  if (fs.existsSync(qhcXa)) {
    const doc = JSON.parse(fs.readFileSync(qhcXa, 'utf8'));
    for (const row of doc.schemes || doc.items || []) {
      put(row.slug, row.mapid, 'qhc-xa/catalog.json');
    }
  }

  return bySlug;
}

function linkGisOf(mapid) {
  if (mapid == null) return null;
  return `${GIS_HOST}/geditor.aspx?mapid=${mapid}`;
}

async function main() {
  const mapids = loadMapidIndex();
  /** slug → Map(ten_goc → { lots, reason, suggest }) */
  const byScheme = new Map();
  let scanned = 0;
  let mapped = 0;
  let pendingLots = 0;
  let trueDatKhac = 0;

  for await (const { slug, props } of iterSourceProps()) {
    scanned += 1;
    const layer = layerFromProps(props);
    const name = lotNameFromProps(props);
    const key = landPatternKey(layer, name);
    if (key && TT16_STYLES[key]) {
      mapped += 1;
      continue;
    }
    if (isTrueDatKhac(layer)) {
      trueDatKhac += 1;
      continue;
    }
    const meta = classifyPending(layer);
    if (meta.skip) {
      trueDatKhac += 1;
      continue;
    }
    pendingLots += 1;
    const code = layer || '(trống)';
    let scheme = byScheme.get(slug);
    if (!scheme) {
      const hit = mapids.get(slug) || null;
      scheme = {
        slug,
        mapid: hit ? hit.mapid : null,
        linkGis: hit ? linkGisOf(hit.mapid) : null,
        mapidSource: hit ? hit.source : null,
        names: new Map()
      };
      byScheme.set(slug, scheme);
    }
    const row = scheme.names.get(code) || {
      ten_goc: code,
      lots: 0,
      reason: meta.reason,
      suggest: meta.suggest
    };
    row.lots += 1;
    scheme.names.set(code, row);
  }

  const schemes = [...byScheme.values()]
    .map((s) => {
      const names = [...s.names.values()]
        .sort((a, b) => b.lots - a.lots || a.ten_goc.localeCompare(b.ten_goc, 'vi'));
      const lots = names.reduce((n, r) => n + r.lots, 0);
      return {
        slug: s.slug,
        mapid: s.mapid,
        linkGis: s.linkGis,
        mapidSource: s.mapidSource,
        lots,
        names
      };
    })
    .sort((a, b) => b.lots - a.lots || a.slug.localeCompare(b.slug, 'vi'));

  const withMapid = schemes.filter((s) => s.mapid != null);
  const lotsWithMapid = withMapid.reduce((n, s) => n + s.lots, 0);

  const report = {
    generatedAt: new Date().toISOString(),
    note: `Lô chưa có chức năng hợp lệ sau LABEL_ALIAS B8. Không tải lại đồ án; không gọi gisHue khi sinh file. Đã bỏ pending không diện tích hoặc < ${PENDING_SLIVER_MIN_M2} m² (khớp filter tile). Thống kê UI gom vào «Chưa xác định loại đất (cần xử lý)»; «Đất khác» nguồn thật không nằm đây.`,
    gishue: {
      host: GIS_HOST,
      importScript: 'scripts/gishue-import.mjs',
      landTypeFields: [
        'chucnangsudungdat (chữ chức năng — ưu tiên)',
        'loaidat (chữ hoặc mã số; mã số không map mù)',
        'kyhieulodat (ký hiệu lô)',
        'tendoituong / ghichu (bổ sung khi có)',
        'autocad_la / layer (lớp CAD)'
      ],
      how: 'gishue-import tải lớp polygon sử dụng đất (landUseName) qua gservices/rest/geodatas; propsOf giữ nguyên mọi cột hàng (trừ geom). parcelsFromCollection / audit đọc chucnangsudungdat trước, rồi loaidat chữ, rồi ghi chú. Bước sau: mở linkGis từng mapid hoặc --cache-sdd / import lại để lấy chức năng thật.'
    },
    summary: {
      scannedLots: scanned,
      mappedLots: mapped,
      trueDatKhacLots: trueDatKhac,
      pendingLots,
      pendingSchemes: schemes.length,
      schemesWithMapid: withMapid.length,
      schemesWithoutMapid: schemes.length - withMapid.length,
      pendingLotsWithMapid: lotsWithMapid,
      pendingLotsWithoutMapid: pendingLots - lotsWithMapid
    },
    schemes
  };

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    wrote: path.relative(repo, OUT),
    ...report.summary
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
