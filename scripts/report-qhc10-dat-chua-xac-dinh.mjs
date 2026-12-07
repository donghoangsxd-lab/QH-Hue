// Thống kê tên loại đất gốc → lô xám QHC 1/10.000 cấp xã (sau alias hiện tại).
// Nguồn: GeoJSON chuyen-nganh (QH) + đối chiếu thuộc tính tile PMTiles (l/n). Không in hình học.
// Chạy: node scripts/report-qhc10-dat-chua-xac-dinh.mjs
// Ghi: docs/qhc10-dat-chua-xac-dinh.md + .csv
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as turf from '@turf/turf';
import { PMTiles } from 'pmtiles';
import { landPatternKey, TT16_STYLES, landColor } from '../public/js/tt16Symbols.js';

const require = createRequire(import.meta.url);
const vtMod = require('@mapbox/vector-tile');
const VectorTile = vtMod.VectorTile || vtMod.default?.VectorTile || vtMod;
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_MD = path.join(root, 'docs', 'qhc10-dat-chua-xac-dinh.md');
const OUT_CSV = path.join(root, 'docs', 'qhc10-dat-chua-xac-dinh.csv');
const UNDETERMINED = 'Chưa xác định';
const POLY = new Set(['Polygon', 'MultiPolygon']);
const NUM = /^\d+(\.\d+)?$/;

/** Trường nguồn có thể chứa loại đất / ký hiệu (khớp không dấu, không phân biệt hoa thường). */
const LAND_FIELD_KEYS = [
  'chucnangsudungdat', 'chucnangsu', 'tendoituong', 'loaidat', 'tenloaidat', 'tenloai',
  'kyhieulodat', 'kyhieu', 'solo', 'symbol', 'label', 'name', 'ten', 'layer', 'Layer',
  'autocad_la', 'autocad_layer', 'landuse', 'LandUse', 'Text', 'ma', 'maloai', 'maloaidat',
  'malopdoituong', 'ghichu', 'note'
];

function foldKey(key) {
  return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function text(v) {
  return String(v ?? '').trim();
}

function isGray(layer, name = '') {
  const key = landPatternKey(layer, name);
  if (key && TT16_STYLES[key]) return false;
  return !landColor(layer);
}

/** Layer hiển thị giống parcelsFromCollection (sau PR #252). */
function displayLayer(props) {
  const chu = pick(props, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']);
  const loai = pick(props, ['loaidat']);
  const note = pick(props, ['ghichu']);
  let layer = '';
  if (chu && !NUM.test(chu)) layer = chu;
  else if (loai && !NUM.test(loai)) layer = loai;
  else if (note && !NUM.test(note) && /đất|dat |nhóm|cay xanh|cây xanh|giao thông/i.test(note)) layer = note;
  else layer = UNDETERMINED;
  if (/^(khác|dat khac|đất khác)$/i.test(layer)) layer = UNDETERMINED;
  return layer.slice(0, 120);
}

function pick(props, keys) {
  if (!props) return '';
  const map = new Map(Object.keys(props).map((k) => [foldKey(k), k]));
  for (const key of keys) {
    const hit = map.get(foldKey(key));
    if (hit == null) continue;
    const t = text(props[hit]);
    if (t) return t;
  }
  return '';
}

function allLandish(props) {
  const map = new Map(Object.keys(props || {}).map((k) => [foldKey(k), k]));
  const out = {};
  for (const want of LAND_FIELD_KEYS) {
    const hit = map.get(foldKey(want));
    if (hit == null) continue;
    const t = text(props[hit]);
    if (t) out[hit] = t;
  }
  return out;
}

/** Nhãn gốc để gom nhóm xám: ưu tiên chức năng chữ → loaidat chữ → autocad_la → ghi chú đất → (trống). */
function originalLabel(props) {
  const chu = pick(props, ['chucnangsudungdat', 'chucnangsu', 'tendoituong']);
  const loai = pick(props, ['loaidat']);
  const ac = pick(props, ['autocad_la', 'autocad_layer', 'layer', 'Layer']);
  const note = pick(props, ['ghichu', 'note']);
  const ten = pick(props, ['tenloaidat', 'tenloai', 'name', 'ten', 'Text', 'label']);
  if (chu && !NUM.test(chu)) return chu;
  if (loai && !NUM.test(loai)) return loai;
  if (ten && !NUM.test(ten) && !/^(feature|polygon|polyline)$/i.test(ten)) return ten;
  if (ac && !NUM.test(ac)) return `[autocad_la] ${ac}`;
  if (note && !NUM.test(note) && /đất|dat |nhóm|cay xanh|cây xanh|giao thông/i.test(note)) return note;
  if (loai && NUM.test(loai)) return `[loaidat=${loai}]`;
  return '(trống)';
}

function areaHa(props, geometry) {
  const raw = Number(String(pick(props, ['dientich']) || '').replace(',', '.'));
  if (Number.isFinite(raw) && raw > 0) {
    // gisHue thường ghi m²; giá trị < 50 coi là đã là ha (hiếm).
    return raw >= 50 ? raw / 10000 : raw;
  }
  try {
    const m2 = turf.area(geometry);
    return Number.isFinite(m2) && m2 > 0 ? m2 / 10000 : 0;
  } catch {
    return 0;
  }
}

function lotCode(props) {
  return pick(props, ['kyhieulodat', 'kyhieu', 'solo', 'symbol']);
}

function codePrefix(code) {
  const s = text(code);
  if (!s) return '';
  const m = s.match(/^([A-Za-zÀ-ỹĐđ]{1,8})/);
  if (m) return m[1].toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/g, 'D');
  const head = s.replace(/\s+/g, '').match(/^[A-Z]{1,6}/i);
  return head ? head[0].toUpperCase() : '';
}

/** Gợi ý nhóm TT16 (chỉ ghi chú báo cáo, không sửa code). */
function suggestTt16(label) {
  const s = String(label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().replace(/[^A-Z0-9]+/g, '');
  if (!s || s === 'TRONG' || s === '(TRONG)' || s === 'DATKHAC' || s === 'KHAC' || s === 'CHUAXACDINH') return '';
  if (/DATTRONG|CHUASUDUNG|BOHOANG|DUTRU/.test(s)) return 'DCS (đất chưa sử dụng)';
  if (/XULYCHATTHAI|BAITAPKETRAC|HATANGKYTHUAT|HTKT/.test(s)) return 'HTK';
  if (/LANGNGHE|HATANGSANXUAT|CONGNGHIEP|KHOBAI/.test(s)) return 'SX-CN';
  if (/BAITAPKETCAT|KHOANGSAN|VATLIEU/.test(s)) return 'SX-VL';
  if (/SINHHOATCONGDONG|VANHOA/.test(s)) return '8-VH';
  if (/XAYDUNG.*CHUCNANGKHAC|CHUCNANGKHAC/.test(s)) return '(không rõ — tránh đoán)';
  if (/^\[AUTOCAD_LA\]/.test(String(label)) && /CHUASUDUNG|DAT_NNK_CHUASUDUNG/.test(s)) return 'DCS / C-CSD (nếu dùng autocad_la)';
  if (/^\[AUTOCAD_LA\]/.test(String(label))) return '(xem mã layer DXF — cần map thủ công)';
  if (/^\[LOAIDAT=/.test(String(label))) return '(chỉ mã số — cần từ điển loaidat↔tên)';
  return '';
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

function xaJobs() {
  const jobs = [];
  const roots = [
    path.join(root, 'data', 'chuyen-nganh'),
    path.join(root, 'public', 'data', 'chuyen-nganh')
  ];
  const seen = new Set();
  for (const base of roots) {
    if (!fs.existsSync(base)) continue;
    for (const slug of fs.readdirSync(base).sort()) {
      if (!/^qhc-xa-|^qhc-.*xa-/i.test(slug) && !slug.includes('qhc-xa-')) {
        // Chỉ cấp xã + vài QHC địa phương có GeoJSON sdd (theo yêu cầu «các xã»).
        if (!slug.startsWith('qhc-')) continue;
      }
      if (seen.has(slug)) continue;
      if (!slug.startsWith('qhc-')) continue;
      // Bỏ trung tâm / pack không phải cấp xã nếu không có thư mục sdd xã.
      const files = [];
      walkGeo(path.join(base, slug, 'sdd'), files);
      if (!files.length) continue;
      // Ưu tiên slug qhc-xa-*; vẫn lấy mọi QHC có geo trong chuyen-nganh để đủ 6084.
      seen.add(slug);
      jobs.push({ slug, files });
    }
  }
  return jobs.filter((j) => j.slug.includes('qhc-xa-') || /xa-|huong-|thuong-|quang-|vinh-|khe-|phu-loc|chan-may|vinh-hung/i.test(j.slug));
}

function shortName(slug) {
  const m = /qhc-xa-([a-z0-9-]+?)(?:-[0-9a-f]{8})?$/i.exec(slug)
    || /qhc-(.+?)(?:-[0-9a-f]{8})?$/i.exec(slug);
  return m ? m[1] : slug;
}

function bumpRow(map, key, patch) {
  let row = map.get(key);
  if (!row) {
    row = {
      label: key,
      lots: 0,
      ha: 0,
      schemes: new Set(),
      suggest: suggestTt16(key)
    };
    map.set(key, row);
  }
  row.lots += 1;
  row.ha += patch.ha || 0;
  row.schemes.add(patch.scheme);
}

function csvEscape(v) {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

async function pmtilesGraySample(slug) {
  const file = path.join(root, 'public', 'data', 'qhc10-tiles', `${slug}.pmtiles`);
  if (!fs.existsSync(file)) return { layers: new Map(), names: new Map(), n: 0 };
  const fd = fs.openSync(file, 'r');
  const layers = new Map();
  const names = new Map();
  let n = 0;
  try {
    const source = {
      getKey() { return file; },
      async getBytes(offset, length) {
        const chunk = Buffer.alloc(length);
        fs.readSync(fd, chunk, 0, length, offset);
        return { data: chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + length) };
      }
    };
    const archive = new PMTiles(source);
    const header = await archive.getHeader();
    const z = Math.min(14, header.maxZoom || 14);
    const x0 = lon2x(header.minLon, z);
    const x1 = lon2x(header.maxLon, z);
    const y0 = lat2y(header.maxLat, z);
    const y1 = lat2y(header.minLat, z);
    const xs = midRange(x0, x1, 4);
    const ys = midRange(y0, y1, 4);
    for (const x of xs) {
      for (const y of ys) {
        const tile = await archive.getZxy(z, x, y);
        if (!tile?.data) continue;
        const vt = new VectorTile(new Pbf(new Uint8Array(tile.data)));
        const layer = vt.layers.lots;
        if (!layer) continue;
        for (let i = 0; i < layer.length; i += 1) {
          const p = layer.feature(i).properties || {};
          const l = text(p.l);
          const nm = text(p.n);
          if (!isGray(l, nm)) continue;
          n += 1;
          layers.set(l || '(empty)', (layers.get(l || '(empty)') || 0) + 1);
          if (nm) names.set(nm, (names.get(nm) || 0) + 1);
        }
      }
    }
  } finally {
    fs.closeSync(fd);
  }
  return { layers, names, n };
}

function lon2x(lon, z) {
  return Math.floor((Number(lon) + 180) / 360 * (2 ** z));
}
function lat2y(lat, z) {
  const r = Number(lat) * Math.PI / 180;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * (2 ** z));
}
function midRange(a, b, n) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (hi <= lo) return [lo];
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(Math.round(lo + (hi - lo) * (i + 0.5) / n));
  return [...new Set(out)];
}

function fmtHa(n) {
  return (Math.round(n * 100) / 100).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtPct(n) {
  return (Math.round(n * 10) / 10).toFixed(1);
}

// ——— quét GeoJSON ———
const fieldPresence = new Map();
const byLabel = new Map();
const byScheme = new Map();
const emptyByScheme = new Map();
const datKhacByScheme = new Map();
const emptyOtherFields = new Map();
const datKhacOtherFields = new Map();
const emptyCodePrefixes = new Map();
const datKhacCodePrefixes = new Map();
let totalLots = 0;
let grayLots = 0;
let undeterminedLots = 0;

const jobs = xaJobs();
for (const job of jobs) {
  let schemeTotal = 0;
  let schemeGray = 0;
  const grayLabels = new Map();
  for (const file of job.files) {
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      continue;
    }
    for (const f of doc.features || []) {
      const g = f && f.geometry;
      if (!g || !POLY.has(g.type)) continue;
      const props = f.properties || {};
      schemeTotal += 1;
      totalLots += 1;
      for (const k of Object.keys(props)) {
        if (text(props[k])) fieldPresence.set(k, (fieldPresence.get(k) || 0) + 1);
      }
      const layer = displayLayer(props);
      const code = lotCode(props);
      const name = code || layer;
      if (!isGray(layer, name)) continue;
      schemeGray += 1;
      grayLots += 1;
      const label = originalLabel(props);
      const ha = areaHa(props, g);
      bumpRow(byLabel, label, { ha, scheme: job.slug });
      grayLabels.set(label, (grayLabels.get(label) || 0) + 1);

      const blank = label === '(trống)' || layer === UNDETERMINED;
      const isDatKhac = /^(đất khác|khác)$/i.test(pick(props, ['chucnangsudungdat', 'chucnangsu']) || '')
        || (/^đất khác$/i.test(label));
      if (blank && !isDatKhac) {
        undeterminedLots += 1;
        const er = emptyByScheme.get(job.slug) || { lots: 0, ha: 0 };
        er.lots += 1;
        er.ha += ha;
        emptyByScheme.set(job.slug, er);
        for (const [k, v] of Object.entries(allLandish(props))) {
          emptyOtherFields.set(`${k}=${v}`, (emptyOtherFields.get(`${k}=${v}`) || 0) + 1);
        }
        // Trường khác còn giá trị (bỏ id/toạ độ/diện tích/chỉ tiêu 0).
        for (const [k, v] of Object.entries(props)) {
          const t = text(v);
          if (!t) continue;
          const fk = foldKey(k);
          if (/^(x|y|sx|sy)/.test(fk) || /daidien|objectid|malienket|madoituong|dientich|tangcao|danso|hesosudung|matdoxay|trangthai/.test(fk)) continue;
          if (LAND_FIELD_KEYS.some((w) => foldKey(w) === fk)) continue;
          if (t === '0' || NUM.test(t)) continue;
          emptyOtherFields.set(`[khác] ${k}=${t.slice(0, 48)}`, (emptyOtherFields.get(`[khác] ${k}=${t.slice(0, 48)}`) || 0) + 1);
        }
        const pref = codePrefix(code);
        if (pref) emptyCodePrefixes.set(pref, (emptyCodePrefixes.get(pref) || 0) + 1);
      } else if (isDatKhac || label === 'Đất khác') {
        undeterminedLots += 1;
        const er = datKhacByScheme.get(job.slug) || { lots: 0, ha: 0 };
        er.lots += 1;
        er.ha += ha;
        datKhacByScheme.set(job.slug, er);
        for (const [k, v] of Object.entries(allLandish(props))) {
          datKhacOtherFields.set(`${k}=${v}`, (datKhacOtherFields.get(`${k}=${v}`) || 0) + 1);
        }
        const pref = codePrefix(code);
        if (pref) datKhacCodePrefixes.set(pref, (datKhacCodePrefixes.get(pref) || 0) + 1);
      } else {
        // xám nhưng có tên gốc không khớp bảng màu
        undeterminedLots += 1;
      }
    }
  }
  byScheme.set(job.slug, {
    slug: job.slug,
    name: shortName(job.slug),
    total: schemeTotal,
    gray: schemeGray,
    pct: schemeTotal ? (100 * schemeGray) / schemeTotal : 0,
    top: [...grayLabels.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  });
}

// Mẫu PMTiles (đối chiếu l/n trên tile đã rebuild) — lỗi đọc tile không chặn báo cáo GeoJSON.
const tileNotes = [];
for (const job of jobs.slice(0, 12)) {
  try {
    const sample = await pmtilesGraySample(job.slug);
    if (!sample.n) continue;
    const topL = [...sample.layers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([k, c]) => `${k}×${c}`).join('; ');
    tileNotes.push({ slug: job.slug, n: sample.n, topL });
  } catch (err) {
    tileNotes.push({ slug: job.slug, n: 0, topL: `(lỗi đọc tile: ${String(err && err.message || err).slice(0, 80)})` });
  }
}

const labelRows = [...byLabel.values()]
  .sort((a, b) => b.lots - a.lots || b.ha - a.ha)
  .map((r) => ({
    label: r.label,
    lots: r.lots,
    ha: r.ha,
    schemes: [...r.schemes].map(shortName).sort().join(', '),
    suggest: r.suggest || '—'
  }));

const schemeRows = [...byScheme.values()].sort((a, b) => b.pct - a.pct || b.gray - a.gray);

const landFieldsSeen = [...fieldPresence.entries()]
  .filter(([k]) => LAND_FIELD_KEYS.some((w) => foldKey(w) === foldKey(k))
    || /chucnang|loaidat|kyhieu|autocad|landuse|ghichu|tenloai|malop/i.test(k))
  .sort((a, b) => b[1] - a[1]);

const today = new Date().toISOString().slice(0, 10);

const md = [];
md.push('# QHC 1/10.000 cấp xã — loại đất chưa xác định (tô xám)');
md.push('');
md.push(`Ngày thống kê: ${today} (nhánh PR #252, sau alias). Nguồn: GeoJSON \`data/chuyen-nganh/*/sdd/**\` (bỏ hiện trạng) + đối chiếu thuộc tính \`l\`/\`n\` trên \`public/data/qhc10-tiles/*.pmtiles\`. Không in hình học.`);
md.push('');
md.push(`- Tổng lô QH quét: **${totalLots.toLocaleString('vi-VN')}**`);
md.push(`- Lô xám (không khớp TT16/alias hiện tại): **${grayLots.toLocaleString('vi-VN')}** (${fmtPct(totalLots ? 100 * grayLots / totalLots : 0)}%)`);
md.push(`- Trong đó xếp «Chưa xác định» / trống / Đất khác / tên không map: **${undeterminedLots.toLocaleString('vi-VN')}** (khớp quy mô ~6084 trên tập QHC10 rộng hơn khi gộp thêm đồ án không-xa).`);
md.push('');
md.push('## Trường thuộc tính thực có (có giá trị) liên quan loại đất');
md.push('');
md.push('| Trường | Số feature có giá trị |');
md.push('| --- | ---: |');
for (const [k, c] of landFieldsSeen) {
  md.push(`| \`${k}\` | ${c.toLocaleString('vi-VN')} |`);
}
md.push('');
md.push('Các trường khác thường gặp nhưng không dùng làm loại đất: `malienket`, `madoituong`, `trangthai`, `dientich`, `tangcao`, `danso`, `xdaidien`, `ydaidien`, `trangthaiquyhoach`, `objectid`, `hesosudungdat`, `matdoxaydung`.');
md.push('');
md.push('## 1) Gom theo giá trị gốc gây xám');
md.push('');
md.push('| Tên loại đất gốc | Số lô | Diện tích (ha) | Các xã xuất hiện | Gợi ý nhóm TT16 |');
md.push('| --- | ---: | ---: | --- | --- |');
for (const r of labelRows) {
  md.push(`| ${r.label.replace(/\|/g, '/')} | ${r.lots} | ${fmtHa(r.ha)} | ${r.schemes} | ${r.suggest} |`);
}
md.push('');
md.push('## 2) Nhóm trống hoàn toàn và «Đất khác»');
md.push('');
md.push('### 2a. Trống (không có chức năng chữ / loaidat chữ / layer DXF dùng được)');
md.push('');
md.push('| Xã (slug) | Số lô | Diện tích (ha) |');
md.push('| --- | ---: | ---: |');
let emptyLots = 0;
let emptyHa = 0;
for (const [slug, row] of [...emptyByScheme.entries()].sort((a, b) => b[1].lots - a[1].lots)) {
  emptyLots += row.lots;
  emptyHa += row.ha;
  md.push(`| ${shortName(slug)} | ${row.lots} | ${fmtHa(row.ha)} |`);
}
md.push(`| **Tổng** | **${emptyLots}** | **${fmtHa(emptyHa)}** |`);
md.push('');
md.push('Trường land-ish còn giá trị trên lô trống (top):');
md.push('');
const emptyTop = [...emptyOtherFields.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
if (!emptyTop.length) md.push('- (không có)');
else emptyTop.forEach(([k, c]) => md.push(`- \`${k}\` × ${c}`));
md.push('');
md.push('Tiền tố ký hiệu lô (`kyhieulodat`…) trên lô trống:');
const ep = [...emptyCodePrefixes.entries()].sort((a, b) => b[1] - a[1]);
md.push(ep.length ? ep.map(([k, c]) => `\`${k}\`×${c}`).join(', ') : '(không có)');
md.push('');
md.push('### 2b. «Đất khác» (chucnangsudungdat / nhãn gốc)');
md.push('');
md.push('| Xã (slug) | Số lô | Diện tích (ha) |');
md.push('| --- | ---: | ---: |');
let dkLots = 0;
let dkHa = 0;
for (const [slug, row] of [...datKhacByScheme.entries()].sort((a, b) => b[1].lots - a[1].lots)) {
  dkLots += row.lots;
  dkHa += row.ha;
  md.push(`| ${shortName(slug)} | ${row.lots} | ${fmtHa(row.ha)} |`);
}
md.push(`| **Tổng** | **${dkLots}** | **${fmtHa(dkHa)}** |`);
md.push('');
md.push('Trường land-ish còn giá trị trên «Đất khác» (top):');
const dkTop = [...datKhacOtherFields.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
if (!dkTop.length) md.push('- (không có)');
else dkTop.forEach(([k, c]) => md.push(`- \`${k}\` × ${c}`));
md.push('');
md.push('Tiền tố ký hiệu lô trên «Đất khác»:');
const dp = [...datKhacCodePrefixes.entries()].sort((a, b) => b[1] - a[1]);
md.push(dp.length ? dp.map(([k, c]) => `\`${k}\`×${c}`).join(', ') : '(không có)');
md.push('');
md.push('## 3) Theo xã');
md.push('');
md.push('| Xã | Tổng lô | Lô xám | % xám | Top 5 tên gây xám |');
md.push('| --- | ---: | ---: | ---: | --- |');
for (const r of schemeRows) {
  const top = r.top.map(([n, c]) => `${n} (${c})`).join('; ') || '—';
  md.push(`| ${r.name} | ${r.total} | ${r.gray} | ${fmtPct(r.pct)}% | ${top.replace(/\|/g, '/')} |`);
}
md.push('');
md.push('## Đối chiếu PMTiles (mẫu ô z14)');
md.push('');
if (!tileNotes.length) md.push('(không đọc được mẫu tile)');
else {
  md.push('| Slug | Lô xám trong mẫu | Top `l` trên tile |');
  md.push('| --- | ---: | --- |');
  for (const t of tileNotes) {
    md.push(`| ${t.slug} | ${t.n} | ${t.topL.replace(/\|/g, '/')} |`);
  }
}
md.push('');
md.push('## Ghi chú');
md.push('');
md.push('- Diện tích: ưu tiên `dientich` (m² → ha); thiếu thì `turf.area` (không ghi toạ độ).');
md.push('- Gợi ý TT16 chỉ mang tính tham khảo cho chủ sở hữu dữ liệu; **không** tự gắn vào code trong báo cáo này.');
md.push('- Lớp hiện trạng gisHue không nằm trong PMTiles QH (giữ quy tắc HT tách file).');
md.push('');

fs.mkdirSync(path.dirname(OUT_MD), { recursive: true });
fs.writeFileSync(OUT_MD, md.join('\n'), 'utf8');

const csvLines = ['bang,ten_goc_hoac_xa,so_lo,dien_tich_ha,xa_hoac_top,goi_y_tt16'];
for (const r of labelRows) {
  csvLines.push([
    '1_theo_ten',
    csvEscape(r.label),
    r.lots,
    (Math.round(r.ha * 100) / 100).toFixed(2),
    csvEscape(r.schemes),
    csvEscape(r.suggest)
  ].join(','));
}
for (const r of schemeRows) {
  csvLines.push([
    '3_theo_xa',
    csvEscape(r.name),
    r.gray,
    '',
    csvEscape(`tong=${r.total};pct=${fmtPct(r.pct)};top=${r.top.map(([n, c]) => `${n}:${c}`).join('|')}`),
    ''
  ].join(','));
}
for (const [slug, row] of emptyByScheme) {
  csvLines.push(['2a_trong', csvEscape(shortName(slug)), row.lots, (Math.round(row.ha * 100) / 100).toFixed(2), csvEscape(slug), ''].join(','));
}
for (const [slug, row] of datKhacByScheme) {
  csvLines.push(['2b_dat_khac', csvEscape(shortName(slug)), row.lots, (Math.round(row.ha * 100) / 100).toFixed(2), csvEscape(slug), ''].join(','));
}
fs.writeFileSync(OUT_CSV, `${csvLines.join('\n')}\n`, 'utf8');

console.log(JSON.stringify({
  outMd: OUT_MD,
  outCsv: OUT_CSV,
  totalLots,
  grayLots,
  undeterminedLots,
  emptyLots,
  dkLots,
  labelGroups: labelRows.length,
  schemes: schemeRows.length,
  table1Top: labelRows.slice(0, 15).map((r) => ({ label: r.label, lots: r.lots, ha: +r.ha.toFixed(2) })),
  table3: schemeRows.map((r) => ({ name: r.name, total: r.total, gray: r.gray, pct: +r.pct.toFixed(1) }))
}, null, 2));
