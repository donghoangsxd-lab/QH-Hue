/**
 * Cập nhật qh-so-tay.json từ plan-names-final.csv:
 * - Thêm trường tenTomTat (tên tóm tắt)
 * - Thêm trường slug (khóa ổn định)
 * - Cập nhật trường ten (tên đầy đủ)
 * - Gán tên cho đồ án chỉ có trên bản đồ (Ma trống, có slug)
 * - Sửa lỗi slug HTh.C.006/TH.C.035 chia sẻ cùng slug
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CSV_PATH = 'C:/Users/User/plan-names-final.csv';
const JSON_PATH = path.join(ROOT, 'public/data/qh-so-tay.json');

// --- Đọc CSV ---
function parseCsv(raw) {
  const lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const header = lines[0].split(',');
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    // Parse CSV với quoted fields
    const fields = [];
    let field = '';
    let inQuote = false;
    for (let j = 0; j < line.length; j++) {
      const ch = line[j];
      if (ch === '"') {
        inQuote = !inQuote;
      } else if (ch === ',' && !inQuote) {
        fields.push(field);
        field = '';
      } else {
        field += ch;
      }
    }
    fields.push(field);
    const obj = {};
    for (let k = 0; k < header.length; k++) {
      obj[header[k].trim()] = (fields[k] || '').trim();
    }
    rows.push(obj);
  }
  return rows;
}

// --- Parse các slug từ chuỗi (phân tách bởi ;) ---
function parseSlugs(raw) {
  return String(raw || '').split(/\s*;\s*/).map(s => s.trim()).filter(Boolean);
}

// --- Main ---
const csvRaw = fs.readFileSync(CSV_PATH, 'utf8');
const csvRows = parseCsv(csvRaw);
console.log(`CSV: ${csvRows.length} dòng`);

const jsonRaw = fs.readFileSync(JSON_PATH, 'utf8');
const jsonData = JSON.parse(jsonRaw);
const soTayItems = Array.isArray(jsonData.items) ? jsonData.items : jsonData;
console.log(`JSON: ${soTayItems.length} mục sổ tay`);

// Build map ma → csvRow
const csvByMa = new Map();
const csvMapOnly = []; // dòng Ma trống = chỉ có trên bản đồ
for (const row of csvRows) {
  const ma = (row.Ma || row.RowId || '').trim();
  if (ma) {
    csvByMa.set(ma, row);
  } else if (row.slug) {
    csvMapOnly.push(row);
  }
}
console.log(`CSV rows with Ma: ${csvByMa.size}, map-only: ${csvMapOnly.length}`);

// --- Sửa slug TH.C.035: bỏ slug chung với HTh.C.006, giữ slug riêng ---
// HTh.C.006 → slug: qhct-khu-do-thi-moi-dong-nam-thuy-an-b2359b2d
// TH.C.035  → slugs: qhct-khu-do-thi-moi-dong-nam-thuy-an-b2359b2d ; qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f
// Sau sửa: TH.C.035 chỉ dùng qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f
const SHARED_SLUG_B2359B2D = 'qhct-khu-do-thi-moi-dong-nam-thuy-an-b2359b2d';
const TH_C_035_UNIQUE_SLUG = 'qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f';
const HTH_C_006_MA = 'HTh.C.006';
const TH_C_035_MA = 'TH.C.035';

// Xử lý TH.C.035 trong CSV
if (csvByMa.has(TH_C_035_MA)) {
  const row = csvByMa.get(TH_C_035_MA);
  const slugs = parseSlugs(row.slug);
  // Chỉ giữ slug riêng (loại slug chung với HTh.C.006)
  const fixedSlugs = slugs.filter(s => s !== SHARED_SLUG_B2359B2D);
  if (fixedSlugs.length === 0 && slugs.length > 0) {
    // Nếu không còn slug nào, dùng slug unique
    fixedSlugs.push(TH_C_035_UNIQUE_SLUG);
  }
  row.slug = fixedSlugs.join(' ; ');
  console.log(`Sửa TH.C.035 slug → ${row.slug}`);
}

// PL.A.026 đã có slug thôn 8, 9 Hương Xuân (CSV đã đúng)
// PL.C.012 không có slug (CSV đã đúng)
// TH.C.098 không có slug
// Phú Mỹ An slug riêng (map-only)

let matched = 0;
let unmatched = 0;
let updated = 0;

// --- Cập nhật các mục sổ tay ---
for (const item of soTayItems) {
  const ma = String(item.ma || '').trim();
  const csvRow = csvByMa.get(ma);
  if (!csvRow) {
    unmatched++;
    continue;
  }
  matched++;

  const slugs = parseSlugs(csvRow.slug);
  const primarySlug = slugs[0] || '';

  let changed = false;

  // Cập nhật ten (tên đầy đủ)
  const newTen = (csvRow.Ten || '').trim();
  if (newTen && newTen !== item.ten) {
    item.ten = newTen;
    changed = true;
  }

  // Thêm tenTomTat
  const newTenTomTat = (csvRow.TenTomTat || '').trim();
  if (newTenTomTat !== (item.tenTomTat || '')) {
    item.tenTomTat = newTenTomTat;
    changed = true;
  }

  // Thêm slug (primary)
  if (primarySlug !== (item.slug || '')) {
    item.slug = primarySlug;
    changed = true;
  }

  // Thêm slugs (tất cả nếu có nhiều)
  if (slugs.length > 1) {
    const allSlugs = slugs.join(' ; ');
    if (allSlugs !== (item.slugAll || '')) {
      item.slugAll = allSlugs;
      changed = true;
    }
  } else if (item.slugAll) {
    delete item.slugAll;
    changed = true;
  }

  if (changed) updated++;
}

console.log(`Khớp: ${matched}, không khớp: ${unmatched}, đã cập nhật: ${updated}`);

// --- Thêm mục map-only (Ma trống) ---
let mapOnlyAdded = 0;
for (const row of csvMapOnly) {
  const slugs = parseSlugs(row.slug);
  const primarySlug = slugs[0] || '';
  if (!primarySlug) continue;

  // Kiểm tra đã có trong sổ tay chưa (theo slug)
  const exists = soTayItems.some(it => it.slug === primarySlug);
  if (!exists) {
    soTayItems.push({
      ma: '',
      ten: (row.Ten || '').trim(),
      tenTomTat: (row.TenTomTat || '').trim(),
      slug: primarySlug,
      slugAll: slugs.length > 1 ? slugs.join(' ; ') : undefined,
      cap: 'QHCT',
      loai: '',
      dvhc: '',
      maDvhc: '',
      diaDiem: '',
      dienTichHa: null,
      dienTichText: '',
      danSo: '',
      quyetDinh: '',
      ngay: '',
      coQuan: '',
      linkGis: '',
      soDccb: 0,
      soDinhChinh: 0,
      children: [],
      sttNguon: '',
      sheetNguon: 'map-only',
      ghiChu: '',
      mapOnly: true
    });
    mapOnlyAdded++;
    console.log(`  Thêm map-only: ${primarySlug} - ${row.Ten}`);
  }
}
console.log(`Thêm ${mapOnlyAdded} mục map-only`);

// --- Ghi lại JSON ---
const output = Array.isArray(jsonData.items)
  ? { ...jsonData, items: soTayItems }
  : soTayItems;

// Dùng node để ghi file (không dùng Set-Content/Out-File)
const outStr = JSON.stringify(output, null, 2) + '\n';
fs.writeFileSync(JSON_PATH, outStr, { encoding: 'utf8' });
console.log(`\nĐã ghi ${JSON_PATH} (${soTayItems.length} mục, ${Buffer.byteLength(outStr, 'utf8')} bytes)`);

// --- Thống kê ---
const withSlug = soTayItems.filter(it => it.slug).length;
const withTenTomTat = soTayItems.filter(it => it.tenTomTat).length;
console.log(`\nThống kê:`);
console.log(`  Có slug: ${withSlug} / ${soTayItems.length}`);
console.log(`  Có tenTomTat: ${withTenTomTat} / ${soTayItems.length}`);
