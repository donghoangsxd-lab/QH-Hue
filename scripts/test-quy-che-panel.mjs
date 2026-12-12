/**
 * Kiểm tra tính toàn vẹn dữ liệu Quy chế kiến trúc:
 * - Số vùng (24), số loại công trình (32), số chỉ tiêu (44)
 * - Mã vùng PV01..PV24 không trùng lặp
 * - Mã loại L01..L32 không trùng lặp
 * - mucLuc có đầy đủ (>= 10 mục)
 * - Mỗi chỉ tiêu có maLoai khớp với items hoặc hợp lệ
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

let pass = 0;
let fail = 0;

function ok(label, cond) {
  if (cond) { console.log('  ✓', label); pass++; }
  else { console.error('  ✗', label); fail++; }
}

// --- pham-vi ---
const pvPath = path.join(root, 'public/data/kien-truc/quy-che-pham-vi.json');
const pv = JSON.parse(readFileSync(pvPath, 'utf-8'));

console.log('quy-che-pham-vi.json');
ok('có items array', Array.isArray(pv.items));
ok('24 vùng', pv.items?.length === 24);
ok('mucLuc có ít nhất 10 mục', Array.isArray(pv.mucLuc) && pv.mucLuc.length >= 10);

const pvIds = pv.items?.map(it => it.id) || [];
ok('mã PVxx không trùng', new Set(pvIds).size === pvIds.length);
ok('mã bắt đầu PV01', pvIds[0] === 'PV01');
ok('mã kết thúc PV24', pvIds[pvIds.length - 1] === 'PV24');
ok('mỗi vùng có dieuKhoan', pv.items?.every(it => it.dieuKhoan));
ok('mỗi vùng có tomTat', pv.items?.every(it => it.tomTat));
ok('mucLuc: Điều 1 ở trang hợp lệ', pv.mucLuc?.find(m => m.id === 'd1')?.trang > 0);

// --- loai-cong-trinh ---
const lcPath = path.join(root, 'public/data/kien-truc/quy-che-loai-ct.json');
const lc = JSON.parse(readFileSync(lcPath, 'utf-8'));

console.log('\nquy-che-loai-ct.json');
ok('có items array', Array.isArray(lc.items));
ok('32 loại công trình', lc.items?.length === 32);
ok('có chiTieu array', Array.isArray(lc.chiTieu));
ok('44 chỉ tiêu', lc.chiTieu?.length === 44);
ok('có nhom array', Array.isArray(lc.nhom));

const lcIds = lc.items?.map(it => it.id) || [];
ok('mã Lxx không trùng', new Set(lcIds).size === lcIds.length);
ok('mã bắt đầu L01', lcIds[0] === 'L01');
ok('mã kết thúc L32', lcIds[lcIds.length - 1] === 'L32');
ok('mỗi loại có dieuKhoan', lc.items?.every(it => it.dieuKhoan));
ok('mỗi loại có trangPDF số hợp lệ', lc.items?.every(it => {
  const n = parseInt(String(it.trangPDF).match(/\d+/)?.[0] || '0', 10);
  return n > 0;
}));

const validMaLoai = new Set([...lcIds, ...pvIds]);
const badChiTieu = lc.chiTieu?.filter(ct => !validMaLoai.has(ct.maLoai)) || [];
ok('mọi chỉ tiêu có maLoai hợp lệ', badChiTieu.length === 0);
if (badChiTieu.length) console.error('    Lỗi maLoai:', badChiTieu.map(c => c.id).join(', '));

// --- thumbnails ---
import { existsSync } from 'fs';
const thumbDir = path.join(root, 'public/data/kien-truc/thumbs');
const thumbsWithThumb = pv.items?.filter(it => it.thumb) || [];
ok('có ít nhất 1 vùng có thumbnail', thumbsWithThumb.length > 0);
const missingThumbs = thumbsWithThumb.filter(it => !existsSync(path.join(thumbDir, it.thumb)));
ok('tất cả thumbnail tham chiếu tồn tại', missingThumbs.length === 0);
if (missingThumbs.length) console.error('    Thiếu file:', missingThumbs.map(it => it.thumb).join(', '));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
