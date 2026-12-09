#!/usr/bin/env node
/**
 * Điều tra nguồn chức năng thật (B8 follow-up) — chỉ in tóm tắt trường + mẫu giá trị.
 * Không sửa ánh xạ màu / dữ liệu.
 *
 *   node scripts/probe-landtype-source-fields.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { readPmtilesAttrs } from './maplibre-data/lib/read-pmtiles.mjs';
import { LAND_CODES } from '../public/js/qhc2045.js';

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainRepo = path.resolve(repo, '..', 'QH-Hue');

function foldKey(k) {
  return String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function walk(root, pred, out = []) {
  if (!fs.existsSync(root)) return out;
  for (const ent of fs.readdirSync(root, { withFileTypes: true })) {
    const p = path.join(root, ent.name);
    if (ent.isDirectory()) walk(p, pred, out);
    else if (pred(p, ent.name)) out.push(p);
  }
  return out;
}

function findFirst(globs) {
  for (const g of globs) {
    if (fs.existsSync(g) && fs.statSync(g).isFile()) return g;
  }
  return null;
}

function readDbf(buf) {
  if (!buf || buf.length < 32) return { fields: [], rows: [] };
  const n = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  const fields = [];
  for (let off = 32; off + 32 <= headerLen - 1; off += 32) {
    if (buf[off] === 0x0d) break;
    fields.push({
      name: buf.slice(off, off + 11).toString('ascii').replace(/\0.*$/, '').trim(),
      type: String.fromCharCode(buf[off + 11]),
      size: buf[off + 16]
    });
  }
  let decode = (b) => b.toString('utf8');
  try {
    decode = (b) => require('iconv-lite').decode(b, 'win1258');
  } catch { /* */ }
  const rows = [];
  let pos = headerLen;
  for (let i = 0; i < n && pos + recLen <= buf.length; i += 1, pos += recLen) {
    if (buf[pos] === 0x2a) continue;
    const row = {};
    let o = pos + 1;
    for (const f of fields) {
      row[f.name] = decode(buf.slice(o, o + f.size)).replace(/\0/g, '').trim();
      o += f.size;
    }
    rows.push(row);
  }
  return { fields: fields.map((f) => f.name), rows };
}

function dbfFromZip(zipPath) {
  const listed = spawnSync('tar', ['-tf', zipPath], { encoding: 'utf8' });
  if (listed.status !== 0) return null;
  const dbfName = String(listed.stdout || '').split(/\r?\n/).map((s) => s.trim()).find((s) => /\.dbf$/i.test(s));
  if (!dbfName) return null;
  const extracted = spawnSync('tar', ['-xOf', zipPath, dbfName], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  if (extracted.status !== 0 || !extracted.stdout) return null;
  return readDbf(Buffer.from(extracted.stdout));
}

function summarizeProps(rows, { filter = null, limitFields = 40 } = {}) {
  const keyHits = new Map(); // field -> Map(value -> count)
  let n = 0;
  for (const props of rows) {
    if (filter && !filter(props)) continue;
    n += 1;
    for (const [k, v] of Object.entries(props || {})) {
      const text = String(v ?? '').trim();
      if (!text) continue;
      if (!keyHits.has(k)) keyHits.set(k, new Map());
      const m = keyHits.get(k);
      m.set(text, (m.get(text) || 0) + 1);
    }
  }
  const fields = [...keyHits.entries()]
    .map(([field, vals]) => {
      const filled = [...vals.values()].reduce((a, b) => a + b, 0);
      const samples = [...vals.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
        .slice(0, 5)
        .map(([value, count]) => ({ value: value.length > 80 ? `${value.slice(0, 77)}...` : value, count }));
      return { field, filled, distinct: vals.size, samples };
    })
    .sort((a, b) => b.filled - a.filled || a.field.localeCompare(b.field))
    .slice(0, limitFields);
  return { matchedLots: n, fields };
}

function propsFromGeojson(file) {
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return (doc.features || []).map((f) => f.properties || {});
}

function prop(props, keys) {
  const map = new Map(Object.keys(props || {}).map((k) => [foldKey(k), k]));
  for (const key of keys) {
    const hit = map.get(foldKey(key));
    if (hit == null) continue;
    const text = String(props[hit] ?? '').trim();
    if (text) return text;
  }
  return '';
}

function isLandishField(name) {
  return /chucnang|loaidat|loai_dat|kyhieu|autocad|landuse|ghichu|tenloai|malop|layer|nhan|tendoituong|text|ma_dat|maloai/i.test(name);
}

async function probePmtiles(slug) {
  const candidates = [
    path.join(repo, 'public/data/qhc10-tiles', `${slug}.pmtiles`),
    path.join(repo, 'public/data/qhpk-pilot', `${slug}.pmtiles`),
    path.join(repo, 'public/data/qhct-tiles', `${slug}.pmtiles`),
    path.join(mainRepo, 'public/data/qhc10-tiles', `${slug}.pmtiles`),
    path.join(mainRepo, 'public/data/qhpk-pilot', `${slug}.pmtiles`),
    path.join(mainRepo, 'public/data/qhct-tiles', `${slug}.pmtiles`)
  ];
  const file = findFirst(candidates);
  if (!file) return { slug, source: null };
  const dec = await readPmtilesAttrs(file, { layerName: 'lots' });
  const rows = (dec.features || []).map((r) => ({
    l: r.layer || '',
    n: r.name || '',
    k: r.kind || '',
    ph: r.phase || '',
    c: r.tone || '',
    s: r.slugHint || '',
    g: r.gap || ''
  }));
  return {
    slug,
    source: path.relative(repo, file).replace(/\\/g, '/'),
    propKeys: dec.propKeys,
    unique: dec.unique,
    summaryAll: summarizeProps(rows),
    summaryQhLayer: summarizeProps(rows, { filter: (p) => /^QH-/i.test(p.l || '') }),
    summaryChuaXd: summarizeProps(rows, {
      filter: (p) => /chưa xác định|đất khác|^\(trống\)$|^$/i.test(String(p.l || '').trim())
    })
  };
}

function probeGeoOrZip(slug) {
  const roots = [
    path.join(repo, 'data/chuyen-nganh', slug),
    path.join(mainRepo, 'data/chuyen-nganh', slug),
    path.join(mainRepo, '.cache/qhct-deploy/hold/data', slug),
    path.join(mainRepo, '.cache/qhct-batch3/hold/data', slug)
  ];
  let geo = null;
  let zip = null;
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const geos = walk(root, (p, name) => /chuc-nang-su-dung-dat/i.test(name) && name.endsWith('.geojson'));
    const zips = walk(root, (p, name) => /chuc-nang-su-dung-dat/i.test(name) && name.endsWith('.zip'));
    if (!geo && geos[0]) geo = geos[0];
    if (!zip && zips[0]) zip = zips[0];
  }
  if (geo) {
    const rows = propsFromGeojson(geo);
    return {
      slug,
      kind: 'geojson',
      source: path.relative(repo, geo).replace(/\\/g, '/'),
      n: rows.length,
      summaryAll: summarizeProps(rows),
      summaryDatKhac: summarizeProps(rows, {
        filter: (p) => /^(đất khác|khác)$/i.test(prop(p, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']))
      }),
      summaryEmptyChu: summarizeProps(rows, {
        filter: (p) => {
          const chu = prop(p, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']);
          const loai = prop(p, ['loaidat']);
          return !chu || /^\d+(\.\d+)?$/.test(chu);
        }
      }),
      summaryLoaiNum: (codes) => {
        const set = new Set(codes.map(String));
        return summarizeProps(rows, {
          filter: (p) => set.has(prop(p, ['loaidat']))
        });
      },
      rows
    };
  }
  if (zip) {
    const dbf = dbfFromZip(zip);
    if (!dbf) return { slug, kind: 'zip', source: zip, error: 'no-dbf' };
    return {
      slug,
      kind: 'dbf-zip',
      source: path.relative(repo, zip).replace(/\\/g, '/'),
      n: dbf.rows.length,
      dbfFields: dbf.fields,
      summaryAll: summarizeProps(dbf.rows),
      summaryDatKhac: summarizeProps(dbf.rows, {
        filter: (p) => /^(đất khác|khác)$/i.test(prop(p, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']))
      }),
      summaryEmptyChu: summarizeProps(dbf.rows, {
        filter: (p) => {
          const chu = prop(p, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']);
          return !chu || /^\d+(\.\d+)?$/.test(chu);
        }
      }),
      summaryLoaiNum: (codes) => {
        const set = new Set(codes.map(String));
        return summarizeProps(dbf.rows, { filter: (p) => set.has(prop(p, ['loaidat'])) });
      },
      rows: dbf.rows
    };
  }
  return { slug, kind: null, source: null };
}

function landishOnly(summary) {
  if (!summary) return null;
  return {
    matchedLots: summary.matchedLots,
    fields: (summary.fields || []).filter((f) => isLandishField(f.field) || f.filled === summary.matchedLots)
  };
}

function verdictQh(probeTile, probeSrc) {
  // PMTiles chỉ còn l/n/... — nếu l = tên đồ án và không có geojson với chucnang chữ → không sửa được bằng trường khác trên tile
  const tileKeys = probeTile?.propKeys || [];
  const hasOnlyShortAttrs = tileKeys.every((k) => ['g', 'i', 'k', 'l', 'n', 'ph', 's', 'c'].includes(k));
  if (probeSrc?.kind && probeSrc.summaryAll) {
    const landFields = (probeSrc.summaryAll.fields || []).filter((f) => isLandishField(f.field));
    const useful = landFields.filter((f) => {
      // có giá trị chữ không phải tên QH-* / số thuần
      return f.samples.some((s) => s.value && !/^QH-/i.test(s.value) && !/^\d+(\.\d+)?$/.test(s.value)
        && !/^(đất khác|khác|chưa xác định)$/i.test(s.value));
    });
    if (useful.length) {
      return {
        fixable: true,
        how: `Đọc trường nguồn ${useful.map((u) => `\`${u.field}\``).join(', ')} thay vì lấy tên lớp CAD/đồ án`,
        fields: useful.map((u) => u.field)
      };
    }
    return {
      fixable: false,
      how: 'Có file nguồn nhưng trường chức năng trống / chỉ mã số / chỉ «Đất khác» — cần số hóa lại hoặc anh xác nhận',
      fields: landFields.map((f) => f.field)
    };
  }
  if (hasOnlyShortAttrs && (probeTile?.summaryQhLayer?.matchedLots || 0) > 0) {
    return {
      fixable: false,
      how: 'PMTiles chỉ còn attrs ngắn (l/n/k/…); `l` = tên đồ án. Không còn GeoJSON/DBF gốc trên máy → cần lấy lại nguồn gisHue/CAD hoặc anh xác nhận',
      fields: tileKeys
    };
  }
  return { fixable: false, how: 'Không tìm thấy nguồn ngoài PMTiles', fields: tileKeys };
}

async function main() {
  const qhSlugs = [
    'qhc-quang-phu-9156e437',
    'qhpk-phu-mau-phu-thanh-phu-duong-79657619',
    'qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac',
    'qhpk-huong-chu-f46c7752',
    'qhpk-huong-van-3bf10273',
    'qhpk-huong-van-89c88354',
    'qhpk-huong-toan-55617930',
    'qhpk-d-do-thi-moi-an-van-duong-44e6f969',
    'qhpk-thuy-xuan-38831d2c',
    'qhpk-huong-xuan-c682ec7d',
    'qhpk-thuy-bieu-3c2fbc98',
    'qhpk-thuan-an-f9e5ffc1',
    'qhpk-dieu-chinh-quy-hoach-phan-khu-xay-dung-khu-cong-nghiep-6ab36a63'
  ];

  const emptySlugs = [
    'qhc-xa-quang-an-70f4db91',
    'qhc-xa-huong-son-442d7813',
    'qhc-xa-huong-phu-5508dd54',
    'qhc-xa-thuong-lo-2f562f5b',
    'qhc-xa-thuong-long-3f2c4da4',
    'qhc-xa-huong-huu-cb7f4149'
  ];

  const loaiSlugs = [
    'qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4',
    'qhct-1-500-diem-dan-cu-nong-thon-khu-vuc-dong-quang-loi-540cbdc1',
    'qhct-diem-thuong-mai-dich-vu-khu-vuc-nuoc-nong-thanh-tan-0c456afa',
    'qhct-dieu-chinh-cuc-bo-khu-van-hoa-the-thao-huyen-phong-dien-e3bedef1'
  ];

  const report = {
    generatedAt: new Date().toISOString(),
    qhCadLayers: [],
    emptyOrDatKhac: [],
    loaidatNumeric: {
      note: 'So LAND_CODES (public/js/qhc2045.js — chú giải gServer QHC 1/25.000 map 21817). Không phải bảng QH756. Mã ngoài bảng = không có trong repo.',
      codes: {},
      probes: []
    }
  };

  for (const ma of [13, 26, 29, 37, 49, 30, 4, 56]) {
    const hit = LAND_CODES[ma];
    report.loaidatNumeric.codes[ma] = hit
      ? { in_qhc2045_LAND_CODES: true, label: hit.label, tt16: hit.key, tone: hit.tone || null }
      : { in_qhc2045_LAND_CODES: false, label: null, tt16: null, note: 'Không có trong LAND_CODES / QH756_LAND_NAMES / gishue-import' };
  }

  for (const slug of qhSlugs) {
    process.stderr.write(`probe QH ${slug}\n`);
    const tile = await probePmtiles(slug);
    const src = probeGeoOrZip(slug);
    const v = verdictQh(tile, src);
    report.qhCadLayers.push({
      slug,
      qhLotsOnTile: tile.summaryQhLayer?.matchedLots || 0,
      tilePropKeys: tile.propKeys || [],
      tileSource: tile.source,
      fileSource: src.source,
      fileKind: src.kind,
      landishFieldsOnFile: landishOnly(src.summaryAll),
      landishFieldsOnQhLotsTile: landishOnly(tile.summaryQhLayer),
      verdict: v
    });
  }

  for (const slug of emptySlugs) {
    process.stderr.write(`probe empty ${slug}\n`);
    const tile = await probePmtiles(slug);
    const src = probeGeoOrZip(slug);
    const datKhac = src.summaryDatKhac || null;
    const emptyChu = src.summaryEmptyChu || null;
    const landish = landishOnly(src.summaryAll);
    let verdict;
    if (datKhac?.matchedLots) {
      // Đất khác: kiểm tra trường khác trên cùng subset
      const otherUseful = (datKhac.fields || []).filter((f) => isLandishField(f.field)
        && !/chucnang|tendoituong/i.test(f.field)
        && f.samples.some((s) => s.value && !/^\d+(\.\d+)?$/.test(s.value) && !/^(đất khác|khác)$/i.test(s.value)));
      verdict = otherUseful.length
        ? { fixable: true, how: `Trên lô «Đất khác» vẫn còn ${otherUseful.map((u) => u.field).join(', ')}`, fields: otherUseful.map((u) => u.field) }
        : { fixable: false, how: 'Nguồn ghi đúng «Đất khác»/mã số — không có trường chữ chức năng khác; cần số hóa lại hoặc anh xác nhận', fields: (datKhac.fields || []).map((f) => f.field) };
    } else if (emptyChu?.matchedLots) {
      const otherUseful = (emptyChu.fields || []).filter((f) => isLandishField(f.field)
        && !/chucnang|tendoituong/i.test(f.field)
        && f.samples.some((s) => s.value && !/^\d+(\.\d+)?$/.test(s.value)));
      verdict = otherUseful.length
        ? { fixable: true, how: `Lô thiếu chucnang chữ nhưng còn ${otherUseful.map((u) => u.field).join(', ')}`, fields: otherUseful.map((u) => u.field) }
        : { fixable: false, how: 'Chucnang trống / chỉ số — nguồn thật sự thiếu chức năng chữ', fields: (emptyChu.fields || []).map((f) => f.field) };
    } else if ((tile.summaryChuaXd?.matchedLots || 0) > 0 && !src.kind) {
      verdict = { fixable: false, how: 'Tile đã ghi «Chưa xác định»; không có GeoJSON/DBF gốc trên máy', fields: tile.propKeys || [] };
    } else {
      verdict = { fixable: false, how: 'Không thấy subset trống/Đất khác trên file nguồn (có thể đã map hoặc thiếu file)', fields: [] };
    }
    report.emptyOrDatKhac.push({
      slug,
      chuaXdOrDatKhacOnTile: tile.summaryChuaXd?.matchedLots || 0,
      fileSource: src.source,
      fileKind: src.kind,
      datKhacLots: datKhac?.matchedLots || 0,
      emptyChuLots: emptyChu?.matchedLots || 0,
      landishFields: landish,
      datKhacFieldSummary: landishOnly(datKhac),
      emptyChuFieldSummary: landishOnly(emptyChu),
      verdict
    });
  }

  for (const slug of loaiSlugs) {
    process.stderr.write(`probe loai ${slug}\n`);
    const src = probeGeoOrZip(slug);
    const codes = ['49', '26', '37', '29', '13'];
    const byCode = {};
    for (const c of codes) {
      if (!src.summaryLoaiNum) continue;
      const sum = src.summaryLoaiNum([c]);
      if (!sum.matchedLots) continue;
      byCode[c] = landishOnly(sum);
    }
    report.loaidatNumeric.probes.push({
      slug,
      fileSource: src.source,
      fileKind: src.kind,
      n: src.n || 0,
      landishFields: landishOnly(src.summaryAll),
      byLoaidat: byCode
    });
  }

  const out = path.join(repo, 'docs', 'landtype-source-probe.json');
  fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({
    out: path.relative(repo, out).replace(/\\/g, '/'),
    qhFixable: report.qhCadLayers.filter((r) => r.verdict.fixable).length,
    qhLots: report.qhCadLayers.reduce((a, r) => a + (r.qhLotsOnTile || 0), 0),
    emptyFixable: report.emptyOrDatKhac.filter((r) => r.verdict.fixable).length,
    landCodesHit: Object.entries(report.loaidatNumeric.codes).filter(([, v]) => v.in_qhc2045_LAND_CODES).map(([k]) => k)
  }, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
