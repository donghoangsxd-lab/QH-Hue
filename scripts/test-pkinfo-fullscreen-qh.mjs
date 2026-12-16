
// Thông tin đồ án (panel dưới): đồ án PMTiles lazy chỉ có lô HT trong bộ nhớ đệm → bảng phải tải file gốc để có lô QH.
// Kèm: nút phóng to toàn màn hình, Tăng/giảm = QH − HT ở dạng gọn, cỡ donut như trục D, bảng QCVN vừa bề ngang.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const root = process.cwd();
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const review = read('public/js/projectReview.js');
const css = read('public/css/style.css');

// 1. openProjectInfo nạp lô quy hoạch khi bộ nhớ đệm chỉ có HT
assert.match(review, /import \{ projectLayersOf, cachedLots, parcelsOfScheme, PROJECT_INFO_EVENT, resolveProjectTenQH \} from '\.\/projectFiles\.js'/);
assert.match(review, /if \(tileLots && !parcels\.some\(p => p && p\.phase === 'QH'\)\) \{\s*const full = \(await parcelsOfScheme\(project\)\)/);
// parcelsOfScheme bỏ qua nhánh lazy (force) nên trả cả HT + QH
assert.match(read('public/js/projectFiles.js'), /export async function parcelsOfScheme[\s\S]*?loadEntry\(entry, \{ force: true \}\)/);

// 2. Nút phóng to: review-max phải bỏ max-height như bottom-max
const maxRule = css.match(/body\.project-review\.review-max \.bottom-panel \{([^}]*)\}/);
assert.ok(maxRule && /max-height:\s*none/.test(maxRule[1]) && /top:\s*0/.test(maxRule[1]), 'review-max thiếu max-height: none');

// 3. Dạng gọn: Tăng/giảm = Quy hoạch − Hiện trạng
assert.match(review, /landTableHtml\(true\)/);
assert.match(review, /viewDeltaOf\(r\.qhHa, r\.htHa\)/);
assert.match(review, /viewDeltaOf\(sum\.totalQH, sum\.totalHT\)/);

// 4. Donut cơ cấu dùng cùng công thức cỡ với .bp-part1 (trục D)
const size = (sel) => {
  const at = css.indexOf(sel + ' .pie-chart-wrap {');
  assert.ok(at >= 0, 'không thấy ' + sel);
  const body = css.slice(at, css.indexOf('}', at));
  const m = body.match(/width:\s*([^;]+);/);
  assert.ok(m, 'không thấy width ' + sel);
  return m[1].trim();
};
assert.equal(size('.pv-part1'), size('.bp-part1'));

// 5. Bảng QCVN dạng gọn: không cuộn ngang, ô xuống dòng
assert.match(css, /\.pv-col table\.review-score \{ width: 100%; table-layout: fixed; \}/);
assert.match(css, /\.pv-col table\.review-score :is\(th, td\) \{ white-space: normal;/);

// Dữ liệu thật: QHPK Khu E 2026 (linked GeoJSON) — cột Quy hoạch có số theo nhóm
const NEW = 'qhpk-khu-e-dtm-an-van-duong-2026-bd285cb0';
const { parcelsFromCollection } = await import(pathToFileURL(path.join(root, 'public/js/linkedLots.js')).href);
const core = await import(pathToFileURL(path.join(root, 'public/js/projectReviewCore.js')).href);
const { landPatternKey } = await import(pathToFileURL(path.join(root, 'public/js/tt16Symbols.js')).href);
const cat = JSON.parse(read('public/data/qhc-xa/catalog.json'));
const arr = Array.isArray(cat) ? cat : (cat.projects || cat.schemes || Object.values(cat).find(Array.isArray));
const entry = arr.find((x) => x.slug === NEW);
assert.ok(entry && entry.linkedLots, 'catalog thiếu đồ án Khu E 2026');
const load = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
const ht = parcelsFromCollection(load(entry.linkedLots['hien-trang']), 'HT');
const qh = parcelsFromCollection(load(entry.linkedLots['su-dung-dat']), 'QH');
assert.ok(ht.length > 3000 && qh.length > 400, 'số lô Khu E');
const toLot = (p, i) => {
  const lot = { id: i, phase: p.phase, layer: p.layer || '', name: p.name || '', area: Number(p.area) || 0, infra: false };
  lot.pattern = landPatternKey(lot.layer, lot.name);
  const t = core.savedLandTag('QHPK', lot.pattern, false);
  lot.landKey = t.landKey; lot.subKey = t.subKey;
  return lot;
};
const htLots = ht.map(toLot);
const all = [...ht, ...qh].map(toLot);
const only = core.landUseSummary(htLots, 'QHPK', {});
assert.equal(only.totalQH, 0, 'chỉ HT thì cột QH rỗng (tái hiện lỗi)');
const sum = core.landUseSummary(all, 'QHPK', {});
assert.ok(sum.totalQH > 540 && sum.totalQH < 560, 'tổng QH ' + sum.totalQH);
const row = (k) => sum.rows.find((r) => r.key === k);
assert.ok(row('o').qhHa > 200, 'nhóm nhà ở QH');
assert.ok(row('cxcc').qhHa > 40, 'cây xanh công cộng QH');
assert.ok(Math.abs((row('o').qhHa - row('o').htHa) - 84.7) < 0.15, 'tăng nhóm nhà ở');
console.log('test-pkinfo-fullscreen-qh: OK', 'QH', sum.totalQH, 'HT', sum.totalHT);
