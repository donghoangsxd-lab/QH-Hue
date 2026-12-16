/**
 * Kiểm tra chuẩn hóa tên đồ án:
 * 1. Mọi đồ án trong qh-so-tay.json có slug → TenTomTat nhất quán trong planKey registry
 * 2. planKey registry nạp đúng từ soTay items
 * 3. qhc10SchemeListLabel trả nhãn hợp lệ (không rỗng, không "Quy hoạch chung")
 * 4. Không còn slug chung giữa HTh.C.006 và TH.C.035
 * 5. PL.A.026 có slug thôn 8, 9 Hương Xuân (không phải PL.C.012)
 * 6. Phú Mỹ An slug riêng (map-only entry)
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { resolve, dirname } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

// --- Load soTay items ---
const soTayRaw = readFileSync(resolve(ROOT, 'public/data/qh-so-tay.json'), 'utf8');
const soTayData = JSON.parse(soTayRaw);
const soTayItems = Array.isArray(soTayData.items) ? soTayData.items : soTayData;

// --- Kiểm thử planKey.js ---
const { loadPlanNames, getPlanNames, getPlanTenDayDu, getPlanTenTomTat, planNamesSize } = await import('../public/js/planKey.js');

loadPlanNames(soTayItems);

let pass = 0;
let fail = 0;

function assert(condition, message) {
  if (condition) {
    pass++;
  } else {
    fail++;
    console.error(`  FAIL: ${message}`);
  }
}

console.log(`\n=== test-plan-names.mjs ===\n`);

// --- 1. Registry nạp đúng ---
const registrySize = planNamesSize();
assert(registrySize > 100, `Registry phải có > 100 slug, có ${registrySize}`);
console.log(`  Registry: ${registrySize} slug nạp từ soTay`);

// --- 2. HTh.C.006 và TH.C.035 không dùng chung slug ---
const hth006 = soTayItems.find(it => it.ma === 'HTh.C.006');
const th035 = soTayItems.find(it => it.ma === 'TH.C.035');
assert(hth006, 'Phải tìm thấy HTh.C.006');
assert(th035, 'Phải tìm thấy TH.C.035');
const sharedSlug = 'qhct-khu-do-thi-moi-dong-nam-thuy-an-b2359b2d';
assert(hth006?.slug === sharedSlug, `HTh.C.006 phải có slug ${sharedSlug}, có ${hth006?.slug}`);
assert(th035?.slug !== sharedSlug, `TH.C.035 không được dùng slug ${sharedSlug}, có ${th035?.slug}`);
assert(th035?.slug === 'qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f',
  `TH.C.035 phải có slug riêng b942153f, có ${th035?.slug}`);
console.log(`  HTh.C.006 slug: ${hth006?.slug}`);
console.log(`  TH.C.035 slug: ${th035?.slug}`);

// --- 3. PL.A.026 có slug thôn 8, 9 Hương Xuân ---
const pla26 = soTayItems.find(it => it.ma === 'PL.A.026');
const thon8SlugPart = 'thon-8-thon-9-xa-huong-xu';
assert(pla26?.slug?.includes(thon8SlugPart), `PL.A.026 phải có slug chứa '${thon8SlugPart}', có ${pla26?.slug}`);
// PL.C.012 không được có slug đó
const plc012 = soTayItems.find(it => it.ma === 'PL.C.012');
assert(!plc012?.slug?.includes(thon8SlugPart), `PL.C.012 không được có slug thôn 8,9, có ${plc012?.slug}`);
console.log(`  PL.A.026 slug: ${pla26?.slug}`);
console.log(`  PL.C.012 slug: '${plc012?.slug || ''}'`);

// --- 4. Phú Mỹ An map-only entry ---
const phuMyAn = soTayItems.find(it => it.slug?.includes('phu-my-an'));
assert(phuMyAn, 'Phải có entry Phú Mỹ An (map-only)');
assert(phuMyAn?.mapOnly === true, 'Phú Mỹ An phải có mapOnly:true');
assert(phuMyAn?.tenTomTat?.includes('Phú Mỹ An'), `Phú Mỹ An tenTomTat phải chứa tên, có '${phuMyAn?.tenTomTat}'`);
console.log(`  Phú Mỹ An: ${phuMyAn?.slug} → ${phuMyAn?.tenTomTat}`);

// --- 5. Thủy An (không phải Thúy An) ---
const thuyanItem = soTayItems.find(it => it.ma === 'HTh.C.006');
assert(!thuyanItem?.tenTomTat?.includes('Thúy An'), `HTh.C.006 tenTomTat không được là "Thúy An", có '${thuyanItem?.tenTomTat}'`);
assert(thuyanItem?.tenTomTat?.includes('Thủy An') || thuyanItem?.ten?.includes('Thủy An'),
  `HTh.C.006 phải có "Thủy An", ten='${thuyanItem?.ten}', tenTomTat='${thuyanItem?.tenTomTat}'`);
console.log(`  Thủy An: ten='${thuyanItem?.ten}', tenTomTat='${thuyanItem?.tenTomTat}'`);

// --- 6. getPlanTenTomTat hoạt động với slug có sẵn ---
if (hth006?.slug) {
  const tt = getPlanTenTomTat(hth006.slug);
  assert(tt && tt.length > 0, `getPlanTenTomTat('${hth006.slug}') phải trả chuỗi không rỗng, có '${tt}'`);
  console.log(`  getPlanTenTomTat(hth006): '${tt}'`);
}
if (th035?.slug) {
  const tt = getPlanTenTomTat(th035.slug);
  assert(tt && tt.length > 0, `getPlanTenTomTat('${th035.slug}') phải trả chuỗi không rỗng, có '${tt}'`);
  console.log(`  getPlanTenTomTat(th035): '${tt}'`);
}

// --- 7. getPlanTenDayDu khác getPlanTenTomTat cho ít nhất một đồ án có cả hai ---
const itemsWithBoth = soTayItems.filter(it => it.slug && it.ten && it.tenTomTat && it.ten !== it.tenTomTat);
const countDiff = itemsWithBoth.length;
assert(countDiff > 50, `Phải có > 50 đồ án với tenDayDu ≠ tenTomTat, có ${countDiff}`);
console.log(`  Đồ án có tenDayDu ≠ tenTomTat: ${countDiff}`);

// --- 8. qhc10SchemeListLabel trả nhãn hợp lệ (không rỗng, không "Quy hoạch chung") ---
const { qhc10SchemeListLabel } = await import('../public/js/qhc10ListLabels.js');
const chanMaySlug = 'qhc-chan-may-lang-co-a44cfad0';
const chanMayLabel = qhc10SchemeListLabel('QHC Chân Mây - Lăng Cô', chanMaySlug);
assert(chanMayLabel && chanMayLabel.length > 0, `qhc10SchemeListLabel Chân Mây phải không rỗng`);
assert(!/quy hoạch chung/iu.test(chanMayLabel),
  `qhc10SchemeListLabel Chân Mây không được chứa "quy hoạch chung", có '${chanMayLabel}'`);
assert(!/đồ án quy hoạch/iu.test(chanMayLabel),
  `qhc10SchemeListLabel Chân Mây không được chứa "đồ án quy hoạch", có '${chanMayLabel}'`);
console.log(`  qhc10SchemeListLabel(chanMay): '${chanMayLabel}'`);

// --- 9. Không có slug trùng lặp LIÊN ITEM trong toàn bộ sổ tay ---
// (cùng slug xuất hiện trong hai item khác nhau)
const slugToItems = new Map(); // slug → Set<ma>
for (const item of soTayItems) {
  const ma = item.ma || '(map-only)';
  // Lấy tập hợp slug duy nhất của item này (tránh đếm trùng slug+slugAll trong cùng item)
  const slugSet = new Set([
    ...[item.slug].filter(Boolean),
    ...(item.slugAll || '').split(/\s*;\s*/).filter(Boolean)
  ]);
  for (const s of slugSet) {
    if (!slugToItems.has(s)) slugToItems.set(s, new Set());
    slugToItems.get(s).add(ma);
  }
}
// Chỉ cảnh báo nếu cùng slug xuất hiện ở hai item khác nhau (ma ≠ nhau)
const crossItemDupes = [...slugToItems.entries()].filter(([, maSet]) => maSet.size > 1);
if (crossItemDupes.length > 0) {
  console.log(`  FAIL: slug trùng lặp giữa các item:`);
  for (const [slug, maSet] of crossItemDupes) {
    console.log(`    ${slug} → ${[...maSet].join(', ')}`);
  }
}
assert(crossItemDupes.length === 0,
  `Không được có slug trùng giữa hai item khác nhau, có ${crossItemDupes.length}`);

// --- 10. Tất cả đồ án có slug đều có tenTomTat trong registry ---
const withSlug = soTayItems.filter(it => it.slug);
const missingInRegistry = withSlug.filter(it => !getPlanNames(it.slug));
assert(missingInRegistry.length === 0,
  `Mọi đồ án có slug phải có trong registry, thiếu ${missingInRegistry.length}: ${missingInRegistry.slice(0, 3).map(it => it.slug).join(', ')}`);
console.log(`  Đồ án có slug được nạp registry: ${withSlug.length - missingInRegistry.length}/${withSlug.length}`);

// --- Kết quả ---
console.log(`\n=== Kết quả: ${pass} pass, ${fail} fail ===`);
if (fail > 0) process.exit(1);
