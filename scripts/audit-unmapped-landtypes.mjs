#!/usr/bin/env node
/**
 * Kiểm kê mã/tên loại đất chưa ánh xạ ký hiệu TT16 (backlog B8).
 * Quét thuộc tính từ data sẵn có trong repo (GeoJSON + DBF trong zip shapefile).
 * Không in geometry / dữ liệu thô; không sửa ánh xạ màu.
 *
 *   node scripts/audit-unmapped-landtypes.mjs
 *   node scripts/audit-unmapped-landtypes.mjs --out-dir docs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
  landPatternKey,
  landRule,
  landLabel,
  landColor,
  TT16_STYLES
} from '../public/js/tt16Symbols.js';
import { resolveLoaiDat } from './maplibre-data/lib/loai-dat.mjs';
import { readPmtilesAttrs } from './maplibre-data/lib/read-pmtiles.mjs';

const require = createRequire(import.meta.url);
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FALLBACK = '#94a3b8';
const args = process.argv.slice(2);
const outDir = (() => {
  const i = args.indexOf('--out-dir');
  return path.resolve(repo, i >= 0 ? (args[i + 1] || 'docs') : 'docs');
})();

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

/**
 * Tên loại đất như trong đồ án (không gộp nhóm tự đặt).
 * Ưu tiên chữ chức năng; mã số loaidat gisHue chỉ dùng khi không còn chữ
 * (hiển thị `[loaidat=N]` — Leaflet parcelsFromCollection ghi «Chưa xác định»).
 */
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

/** Đọc thuộc tính DBF (không geometry). Hỗ trợ CP1258/UTF-8 qua iconv-lite nếu có. */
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
    if (buf[pos] === 0x2a) continue; // deleted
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
    yield f?.properties || {};
  }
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

  for (const file of geos) {
    const slug = slugOf(file);
    covered.add(slug);
    let n = 0;
    for (const props of iterPropsFromGeojson(file)) {
      n += 1;
      yield { slug, props, source: 'geojson' };
    }
    process.stderr.write(`geojson ${slug}: ${n} features\n`);
  }

  for (const file of zips) {
    const slug = slugOf(file);
    if (covered.has(slug)) continue;
    const rows = dbfFromZip(file);
    if (!rows) {
      process.stderr.write(`zip-skip ${slug}: không đọc được DBF\n`);
      continue;
    }
    covered.add(slug);
    for (const props of rows) yield { slug, props, source: 'dbf-zip' };
    process.stderr.write(`dbf-zip ${slug}: ${rows.length} records\n`);
  }

  // Đồ án chỉ còn PMTiles: attrs l/n (không geometry) — bổ sung gần đủ catalog B8.
  const tiles = listPmtiles();
  for (const [slug, file] of [...tiles.entries()].sort((a, b) => a[0].localeCompare(b[0], 'vi'))) {
    if (covered.has(slug)) continue;
    let dec;
    try {
      dec = await readPmtilesAttrs(file, { layerName: 'lots', withGeometry: false });
    } catch (err) {
      process.stderr.write(`pmtiles-skip ${slug}: ${err && err.message ? err.message : err}\n`);
      continue;
    }
    covered.add(slug);
    for (const row of dec.features || []) {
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
    process.stderr.write(`pmtiles ${slug}: ${dec.unique || 0} lots\n`);
  }
}

/**
 * Gợi ý TT16 chỉ khi tên rõ nghĩa. Không đoán cho trống / Đất khác / mã CAD mơ hồ.
 * @returns {{ key: string|null, confidence: 'chắc'|'có thể'|'không rõ', reason: string }}
 */
function suggestTt16(name) {
  const raw = String(name || '').trim();
  const compact = foldCompact(raw);
  if (!raw || !compact) {
    return { key: null, confidence: 'không rõ', reason: 'Tên trống — cần anh xác nhận nguồn chức năng' };
  }
  if (/^(DATKHAC|KHAC|CHUAXACDINH|DATCHUAXACDINH|TRONG|DATXAYDUNG(CAC)?CHUCNANGKHAC|DATXAYDUNGCHUCNANGKHAC)$/i.test(compact)
    || /^\[loaidat=\d+\]$/i.test(raw)
    || /^\d{1,3}$/.test(raw)
    || /^QH\s*-/i.test(raw)
    || /^(LEVEL\d+|RANHQH|RANHGIOI|NETMANH|HUEGROUP|CUA|NEN|HAT|KT|VIEN|C)$/i.test(compact)) {
    return { key: null, confidence: 'không rõ', reason: 'Cố ý trống / lớp CAD–ranh / mã số gisHue / nhiễu layer — cần anh xác nhận, không đoán' };
  }

  // Đồng nghĩa rõ với nhãn / alias đã có trong TT16 (chắc)
  const sure = [
    [/BUUCHINH|VIENTHONG|BUUCHINHVIENTHONG/, 'HTK', 'Bưu chính / viễn thông ≈ hạ tầng kỹ thuật khác (đã có alias tương tự LABEL_ALIAS)'],
    [/COSOHATANG(?!SANXUAT)/, 'HTK', 'Cơ sở hạ tầng ≈ HTK (alias DATCOSOHATANG)'],
    [/SANXUATKINHDOANH/, '9-TM', 'Sản xuất kinh doanh ≈ thương mại/dịch vụ (alias DATSANXUATKINHDOANH)'],
    [/TRONGTROT|HOAMAU|CAYHANGNAM|CAYLAUNAM|TRONGLUA|DATLUA|NONGNGHIEP/, 'NN', 'Trồng trọt / hoa màu / nông nghiệp → NN'],
    [/LAMNGHIEP|RUNGSANXUAT/, 'RSX', 'Lâm nghiệp / rừng sản xuất → RSX'],
    [/RUNGNGAPMAN|RUNGPHONGHO/, 'RPH', 'Rừng ngập mặn / phòng hộ → RPH'],
    [/RUNGDACDUNG/, 'RDD', 'Rừng đặc dụng → RDD'],
    [/NUOCMAT|MATNUOC|HODIEUHOA/, 'HO', 'Nước mặt / mặt nước → HO'],
    [/PHATTRIENDANCUDOTHI|DANCUDOTHI/, 'O-NO', 'Dân cư đô thị → O-NO (alias đã có)'],
    [/CANGCHANMAY|HAUCANCANG|XAYDUNGCANG/, 'HTK', 'Cảng / hậu cần cảng → HTK (alias đã có)'],
    [/NGHIATRANG|NGHIADIA/, 'NTR', 'Nghĩa trang → NTR'],
    [/BAIDOXE|BAIXE/, '2-BDX', 'Bãi đỗ xe → 2-BDX'],
    [/GIAOTHONG|DUONGBO/, 'GT', 'Giao thông → GT'],
    [/QUOCPHONG/, 'QP', 'Quốc phòng → QP'],
    [/ANNINH/, 'AN', 'An ninh → AN'],
    [/YTE|BENHVIEN/, '7-YT', 'Y tế → 7-YT'],
    [/THETHAO|THEDUC|TDTT/, 'TDTT', 'Thể dục thể thao → TDTT'],
    [/DINHCHUA|TONGIAO|DITICH|TINNGUONG/, 'DT-TG', 'Di tích / tôn giáo → DT-TG'],
    [/VANHOA|QUANGTRUONG|TUONGDAI/, '8-VH', 'Văn hóa / quảng trường → 8-VH'],
    [/NHA(KHO|XUONG)|KHOXUONG|XUONGHIENTRANG/, 'SX-CN', 'Nhà kho / nhà xưởng → SX-CN (cùng họ kho bãi)'],
    [/BAICONTAINER|BAICHUAHANG/, 'SX-CN', 'Bãi container / chứa hàng → SX-CN'],
    [/NHAMAY|XINGHIEP|XDNHAMAY/, 'SX-CN', 'Nhà máy / xí nghiệp → SX-CN'],
    [/KHAIKHOANG|KHOANGSAN/, 'SX-VL', 'Khai khoáng → SX-VL'],
    [/DONVIO(?!-)|DATDONVIO$/, 'C-DVO', 'Đất đơn vị ở → C-DVO (TT16 Mục 02)'],
    [/NHOM(O|NHAO)|HIENTHUUCAITAO/, 'O-NO', 'Nhóm ở hiện hữu / cải tạo → O-NO']
  ];
  for (const [re, key, reason] of sure) {
    if (re.test(compact) && TT16_STYLES[key]) {
      return { key, confidence: 'chắc', reason };
    }
  }

  // Có thể — gần nghĩa nhưng chưa có alias / dễ lệch họ
  const maybe = [
    [/THUYSAN|NUOITRONG/, 'TS', 'Gợi ý nuôi trồng thủy sản → TS'],
    [/CONGNGHIEP|KHUCONGNGHIEP|TIEUTHUCONG/, 'SX-CN', 'Gợi ý sản xuất / công nghiệp → SX-CN'],
    [/DULICH|NGHIDUONG|RESORT|BUNGALOW/, 'DL', 'Gợi ý du lịch / bungalow → DL'],
    [/COQUAN|TRUSO|HANHCHINH|DIEUHANH/, 'CQ', 'Gợi ý cơ quan / điều hành → CQ'],
    [/CAYXANH|CONGVIEN/, '1-CV', 'Gợi ý cây xanh công cộng → 1-CV (có thể CX-CD/CX-HC tùy loại)'],
    [/DATO(?!NONG)|NHAO|CHUNGCU|BIETTHU|LIENKE/, 'O-NO', 'Gợi ý đất ở đô thị → O-NO'],
    [/DANCUNONGTHON|ONONGTHON|LANGXOM/, 'O-LX', 'Gợi ý dân cư nông thôn → O-LX'],
    [/CHUASUDUNG|BOHOANG|DUTRU|DATTRONG/, 'DCS', 'Gợi ý chưa sử dụng / dự trữ → DCS'],
    [/HATANG|HTKT|DAUMOI|CAUCANG|BENCAPTAU/, 'HTK', 'Gợi ý hạ tầng / cầu cảng / bến tàu → HTK'],
    [/THUONGMAI|DICHVU|CHO\b|TTTM|KIOT|KINHDOANH/, '9-TM', 'Gợi ý thương mại / ki-ốt / kinh doanh → 9-TM'],
    [/CONGCONG/, 'CC-DV', 'Gợi ý công cộng–dịch vụ → CC-DV'],
    [/GIAODUC|TRUONGHOC|MAMNON|TIEUHOC/, '4-TH', 'Gợi ý giáo dục (chưa rõ cấp) → 4-TH tạm'],
    [/DUONGDAO|NOIBO/, 'GT', 'Gợi ý đường dạo / nội bộ → GT'],
    [/CAULACBO/, '8-VH', 'Gợi ý câu lạc bộ → 8-VH (có thể TDTT tùy công năng)'],
    [/RUNGTUNHIEN|DATRUNG|RUNGDE|BAOTON/, 'RPH', 'Gợi ý rừng / bảo tồn — có thể RPH hoặc RDD'],
    [/NANGLUONG|DIENLUC|TRAMBIENAP/, 'HTK', 'Gợi ý đất năng lượng / điện lực → HTK'],
    [/KHACHSAN/, 'DL', 'Gợi ý khách sạn → DL'],
    [/CONGNGHECAO/, 'SX-CN', 'Gợi ý khu công nghệ cao → SX-CN (hoặc DT-NC nếu thiên nghiên cứu)'],
    [/CONGTRINHDE|DATDE[^A-Z]|KEDA/, 'HTK', 'Gợi ý đê / kè → HTK'],
    [/LAMVIEN|VUONTHUCVAT|VUONUOM/, 'CX-CD', 'Gợi ý lâm viên / vườn thực vật / vườn ươm → CX-CD'],
    [/NUOITHA|DONGVATHOANGDA/, 'TS', 'Gợi ý nuôi thả động vật — gần TS / có thể RDD nếu bảo tồn']
  ];
  for (const [re, key, reason] of maybe) {
    if (re.test(compact) && TT16_STYLES[key]) {
      return { key, confidence: 'có thể', reason };
    }
  }

  return { key: null, confidence: 'không rõ', reason: 'Không khớp cụm từ rõ — cần anh xác nhận' };
}

function bumpMap(map, key, n = 1) {
  map.set(key, (map.get(key) || 0) + n);
}

async function main() {
  const byCode = new Map();
  let scannedLots = 0;
  let mappedLots = 0;
  let unmappedLots = 0;
  const schemes = new Set();
  const sources = { geojson: 0, 'dbf-zip': 0, 'pmtiles-attrs': 0 };

  for await (const { slug, props, source } of iterSourceProps()) {
    schemes.add(slug);
    sources[source] = (sources[source] || 0) + 1;
    scannedLots += 1;

    const layer = layerFromProps(props);
    const name = lotNameFromProps(props);
    const key = landPatternKey(layer, name);
    if (key && TT16_STYLES[key]) {
      mappedLots += 1;
      continue;
    }

    unmappedLots += 1;
    // Nhóm theo tên gốc đồ án — không lấy mã số qh756 từ resolveLoaiDat khi đã có chữ chức năng.
    const code = layer || '(trống)';
    const rawLoai = prop(props, ['loaidat']);
    const pipeline = resolveLoaiDat({ layer, name, loaiDat: rawLoai });
    const row = byCode.get(code) || {
      ten_goc: code,
      lots: 0,
      schemes: new Map(),
      sampleNames: new Map(),
      rawLoaidat: new Map(),
      pipelineCodes: new Map(),
      landRuleLabel: landLabel(layer),
      landRuleColor: landColor(layer) || FALLBACK,
      fallsToDatKhacGray: !(landRule(layer) && landColor(layer))
    };
    row.lots += 1;
    bumpMap(row.schemes, slug);
    if (name) bumpMap(row.sampleNames, name);
    if (rawLoai) bumpMap(row.rawLoaidat, rawLoai);
    bumpMap(row.pipelineCodes, pipeline.code || '');
    byCode.set(code, row);
  }

  const rows = [...byCode.values()]
    .map((r) => {
      const sug = suggestTt16(r.ten_goc);
      const schemesSorted = [...r.schemes.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
        .map(([slug, n]) => ({ slug, lots: n }));
      const samples = [...r.sampleNames.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
        .slice(0, 5)
        .map(([ten, n]) => ({ ten, n }));
      const loaidatTop = [...r.rawLoaidat.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'vi'))
        .slice(0, 5)
        .map(([ma, n]) => ({ ma, n }));
      return {
        ten_goc: r.ten_goc,
        lots: r.lots,
        schemeCount: schemesSorted.length,
        schemes: schemesSorted,
        sampleLotNames: samples,
        loaidat_gisHue: loaidatTop,
        leafletGroup: r.landRuleLabel,
        leafletColor: r.landRuleColor,
        fallsToDatKhacGray: r.fallsToDatKhacGray,
        de_xuat_tt16: sug.key,
        confidence: sug.confidence,
        ly_do: sug.reason,
        tt16_label: sug.key && TT16_STYLES[sug.key] ? TT16_STYLES[sug.key].label : null
      };
    })
    .sort((a, b) => b.lots - a.lots || a.ten_goc.localeCompare(b.ten_goc, 'vi'));

  const sureCount = rows.filter((r) => r.confidence === 'chắc' && r.de_xuat_tt16).length;
  const maybeCount = rows.filter((r) => r.confidence === 'có thể' && r.de_xuat_tt16).length;
  const unclearCount = rows.filter((r) => r.confidence === 'không rõ' || !r.de_xuat_tt16).length;
  const grayCount = rows.filter((r) => r.fallsToDatKhacGray).length;

  const report = {
    generatedAt: new Date().toISOString(),
    backlog: 'B8',
    note: 'Kiểm kê mã/tên loại đất chưa có khóa TT16 (landPatternKey rỗng). Không sửa ánh xạ màu. Đề xuất chỉ mang tính gợi ý; mục «không rõ» để anh xác nhận.',
    fallbackColor: FALLBACK,
    sources: {
      schemesScanned: schemes.size,
      lotsScanned: scannedLots,
      lotsMappedTt16: mappedLots,
      lotsUnmapped: unmappedLots,
      featureHitsBySource: sources
    },
    summary: {
      unmappedCodes: rows.length,
      codesSure: sureCount,
      codesMaybe: maybeCount,
      codesUnclear: unclearCount,
      codesFallToDatKhacGray: grayCount
    },
    top15: rows.slice(0, 15).map((r) => ({
      ten_goc: r.ten_goc,
      lots: r.lots,
      schemeCount: r.schemeCount,
      de_xuat_tt16: r.de_xuat_tt16,
      confidence: r.confidence
    })),
    codes: rows
  };

  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, 'landtype-unmapped-audit.json');
  const mdPath = path.join(outDir, 'landtype-unmapped-audit.md');
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`);

  const md = [];
  md.push('# Kiểm kê loại đất chưa ánh xạ TT16 (B8)');
  md.push('');
  md.push(`Ngày: ${report.generatedAt.slice(0, 10)}`);
  md.push('');
  md.push('Quét thuộc tính từ (1) `data/chuyen-nganh/*/sdd/**/chuc-nang-su-dung-dat.{geojson,zip}` (DBF khi thiếu GeoJSON), (2) attrs `l`/`n` trên `public/data/{qhc10-tiles,qhpk-pilot,qhct-tiles}/*.pmtiles` cho đồ án chưa có GeoJSON. Lô **chưa có** `landPatternKey` → đang rơi màu «Đất khác» `#94a3b8` (hoặc nhóm `LAND_RULES` nếu khớp regex nhóm). **Không** đổi code ánh xạ trong PR này.');
  md.push('');
  md.push('## Tóm tắt');
  md.push('');
  md.push(`| Chỉ số | Giá trị |`);
  md.push(`| --- | ---: |`);
  md.push(`| Đồ án quét | ${schemes.size} |`);
  md.push(`| Lô quét | ${scannedLots} |`);
  md.push(`| Lô đã có khóa TT16 | ${mappedLots} |`);
  md.push(`| Lô chưa ánh xạ TT16 | ${unmappedLots} |`);
  md.push(`| Số mã/tên gốc chưa ánh xạ | **${rows.length}** |`);
  md.push(`| Đề xuất «chắc» | **${sureCount}** |`);
  md.push(`| Đề xuất «có thể» | ${maybeCount} |`);
  md.push(`| «không rõ» / cần xác nhận | ${unclearCount} |`);
  md.push(`| Rơi đúng xám Đất khác #94a3b8 | ${grayCount} |`);
  md.push('');
  md.push('## Bảng (sắp theo số lô giảm dần)');
  md.push('');
  md.push('| # | Tên loại đất (đồ án) | Số lô | Số đồ án | Đồ án (top) | Đề xuất TT16 | Chắc chắn | Lý do |');
  md.push('| ---: | --- | ---: | ---: | --- | --- | --- | --- |');
  rows.forEach((r, i) => {
    const topSchemes = r.schemes.slice(0, 4).map((s) => `${s.slug} (${s.lots})`).join(', ');
    const more = r.schemes.length > 4 ? `… +${r.schemes.length - 4}` : '';
    const key = r.de_xuat_tt16 ? `\`${r.de_xuat_tt16}\`${r.tt16_label ? ` (${r.tt16_label})` : ''}` : '— cần anh xác nhận';
    const ten = r.ten_goc.replace(/\|/g, '\\|');
    const reason = String(r.ly_do || '').replace(/\|/g, '\\|');
    md.push(`| ${i + 1} | ${ten} | ${r.lots} | ${r.schemeCount} | ${topSchemes}${more} | ${key} | ${r.confidence} | ${reason} |`);
  });
  md.push('');
  md.push('## Top 15 theo số lô');
  md.push('');
  md.push('| Tên | Lô | Đề xuất | Chắc chắn |');
  md.push('| --- | ---: | --- | --- |');
  for (const r of report.top15) {
    md.push(`| ${r.ten_goc.replace(/\|/g, '\\|')} | ${r.lots} | ${r.de_xuat_tt16 || '—'} | ${r.confidence} |`);
  }
  md.push('');
  md.push('## Ghi chú');
  md.push('');
  md.push('- Ưu tiên GeoJSON/DBF; PMTiles chỉ bổ sung đồ án thiếu nguồn chữ. Backlog B8 ước ~95 mã trên pipeline normalize đầy đủ.');
  md.push('- `docs/plan-land-label-audit.json` là audit lớp CAD pilot (tên lớp DXF), bổ sung chứ không thay bảng này.');
  md.push('- File máy: `docs/landtype-unmapped-audit.json`.');
  md.push('');

  fs.writeFileSync(mdPath, `${md.join('\n')}\n`);

  process.stdout.write(`${JSON.stringify({
    json: path.relative(repo, jsonPath).replace(/\\/g, '/'),
    md: path.relative(repo, mdPath).replace(/\\/g, '/'),
    unmappedCodes: rows.length,
    lotsUnmapped: unmappedLots,
    codesSure: sureCount,
    top15: report.top15
  }, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
