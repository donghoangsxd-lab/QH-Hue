// Hồi quy 16/12: khóa ổn định đồ án (slug) — bấm dòng «74. Điều chỉnh QHPK khu trung tâm phía Nam thành phố Huế»
// báo «Đồ án chưa có lô sử dụng đất» và không hiện ĐCCB. ĐCCB đã duyệt hiện khi đồ án cha đang hiện (không cần chế độ info).
// Popup ĐCCB: «Trả lại bản đồ quy hoạch» / «Thể hiện theo điều chỉnh» (parity Leaflet).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { rebuildPlanKeysFromCatalog, registerSoTayPlanRows, planKeyOf, canonicalTenQH } from '../public/js/planKey.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// Danh mục rút từ projects/index live 16/12 (slug + tenQH + mapid).
const catalog = [
  { tenQH: 'QHPK TT phía Nam', slug: 'qhpk-tt-phia-nam-0f29aa49', tenRutGon: 'TT phía Nam' },
  { tenQH: 'QHPK Khu A - ĐTM An Vân Dương', slug: 'qhpk-a-6cfacf24', tenRutGon: 'Khu A – ĐTM An Vân Dương' },
  { tenQH: 'QHPK Thủy Biều', slug: 'qhpk-thuy-bieu-3c2fbc98', tenRutGon: 'Thủy Biều' },
  { tenQH: 'QHPK Thủy Xuân', slug: 'qhpk-thuy-xuan-38831d2c', tenRutGon: 'Thủy Xuân' },
  { tenQH: 'QHPK TT phía Đông', slug: 'qhpk-tt-phia-dong-26123071', tenRutGon: 'TT phía Đông' },
  { tenQH: 'QHPK TT phía Tây', slug: 'qhpk-tt-phia-tay-8e910b7b', tenRutGon: 'TT phía Tây' },
  { tenQH: 'QHPK TT Văn hóa Tây Nam', slug: '2-dieu-chinh-quy-hoach-phan-khu-trung-tam-van-hoa-tay-nam-86b103c6', mapid: 19550 },
  { tenQH: 'QHPK Hương An', slug: 'qhpk-huong-an-a1028a1f', mapid: 22870 },
  { tenQH: 'QHPK Hương Xuân', slug: 'qhpk-huong-xuan-c682ec7d', mapid: 22866 },
  { tenQH: 'QHPK An Tây', slug: 'qhpk-an-tay-6d71f2e1' },
  { tenQH: 'QHCT Khu tái định cư Thùy Dương GĐ3', slug: 'qhct-khu-tai-dinh-cu-thuy-duong-gd3-ff9ee965', mapid: 20643 },
  { tenQH: 'QHCT Khu đô thị Phú Mỹ An', slug: 'qhct-khu-do-thi-phu-my-an-3e4a832c' },
  { tenQH: 'QHPK Khu E - ĐTM An Vân Dương (2026)', slug: 'qhpk-khu-e-dtm-an-van-duong-2026-bd285cb0' }
];
// schemes.json: slug khác catalog nhưng cùng mapid GIS.
const schemes = [
  { slug: 'qhct-khu-tai-dinh-cu-thuy-duong-gd3-5db82381', name: 'QHCT Khu tái định cư Thùy Dương GĐ3', mapid: 20643 },
  { slug: 'qhpk-tt-phia-nam-0f29aa49', name: 'QHPK TT phía Nam', mapid: 22872 }
];
// Bản ghi bị gộp twin (sanitizeProjectCatalog.dropped).
const dropped = [{
  keep: 'QHCT Khu đô thị Phú Mỹ An', keepSlug: 'qhct-khu-do-thi-phu-my-an-3e4a832c',
  drop: 'QHCT Quy hoạch, chi tiết xây dựng - Khu đô thị Phú Mỹ An', dropSlug: 'qhct-quy-hoach-chi-tiet-xay-dung-khu-do-thi-phu-my-an-3782bf5c'
}];
// Hàng sổ tay đã ghép (planRowsFromSoTay): zoomKey = tenQH catalog.
const planRows = [
  { id: 'TH.B.015', maDoAn: 'TH.B.015', name: 'Điều chỉnh QHPK khu trung tâm phía Nam thành phố Huế', zoomKey: 'QHPK TT phía Nam', slug: 'qhpk-tt-phia-nam-0f29aa49' },
  { id: 'TH.B.019', maDoAn: 'TH.B.019', name: 'Điều chỉnh QHPK Khu A - Đô thị mới An vân Dương', zoomKey: 'QHPK Khu A - ĐTM An Vân Dương', slug: 'qhpk-a-6cfacf24' },
  { id: 'TH.B.006', maDoAn: 'TH.B.006', name: 'Điều chỉnh QHPK khu vực Thủy Biều', zoomKey: 'QHPK Thủy Biều', slug: 'qhpk-thuy-bieu-3c2fbc98' },
  { id: 'TH.B.016', maDoAn: 'TH.B.016', name: 'Điều chỉnh QHPK khu vực Thủy Xuân', zoomKey: 'QHPK Thủy Xuân', slug: 'qhpk-thuy-xuan-38831d2c' },
  { id: 'TH.B.014', maDoAn: 'TH.B.014', name: 'QHPK khu trung tâm phía Đông', zoomKey: 'QHPK TT phía Đông', slug: 'qhpk-tt-phia-dong-26123071' },
  { id: 'TH.B.017', maDoAn: 'TH.B.017', name: 'Điều chỉnh QHPK khu trung tâm phía Tây thành phố Huế', zoomKey: 'QHPK TT phía Tây', slug: 'qhpk-tt-phia-tay-8e910b7b' },
  { id: 'TH.B.003', maDoAn: 'TH.B.003', name: 'Điều chỉnh QHPK Khu trung tâm Văn hóa phía Tây Nam TP Huế', zoomKey: 'QHPK TT Văn hóa Tây Nam', slug: '2-dieu-chinh-quy-hoach-phan-khu-trung-tam-van-hoa-tay-nam-86b103c6' },
  { id: 'HTh.C.011', maDoAn: 'HTh.C.011', name: 'QHCT Khu TĐC Thủy Dương GĐ3', zoomKey: 'QHCT Khu tái định cư Thùy Dương GĐ3', slug: '' },
  { id: 'PX.B.006', maDoAn: 'PX.B.006', name: 'QHPK phường Hương An', zoomKey: 'QHPK Hương An', slug: 'qhpk-huong-an-a1028a1f' },
  { id: 'HTr.B.003', maDoAn: 'HTr.B.003', name: 'QHPK phường Hương Xuân', zoomKey: 'QHPK Hương Xuân', slug: 'qhpk-huong-xuan-c682ec7d' },
  { id: 'TH.B.007', maDoAn: 'TH.B.007', name: 'QHPK phường An Tây', zoomKey: 'QHPK An Tây', slug: 'qhpk-an-tay-6d71f2e1' }
];
const twins = new Map([['QHPK Trung tâm phía Nam', 'QHPK TT phía Nam']]);

rebuildPlanKeysFromCatalog(catalog, twins, schemes, dropped, null);
registerSoTayPlanRows(planRows, schemes);

const slugOf = (ten) => catalog.find((p) => p.tenQH === ten).slug;
let unresolved = 0;
const check = (alias, ten, why) => {
  if (planKeyOf(alias) !== slugOf(ten) || canonicalTenQH(alias) !== ten) {
    unresolved++;
    console.error('UNRESOLVED', why, alias, '→', planKeyOf(alias), canonicalTenQH(alias));
  }
};
for (const p of catalog) { check(p.slug, p.tenQH, 'slug'); check(p.tenQH, p.tenQH, 'tenQH'); }
for (const r of planRows) { check(r.name, r.zoomKey, 'tên sổ tay'); check(r.maDoAn, r.zoomKey, 'mã sổ tay'); }
check('qhct-khu-tai-dinh-cu-thuy-duong-gd3-5db82381', 'QHCT Khu tái định cư Thùy Dương GĐ3', 'slug schemes cùng mapid');
check('qhct-quy-hoach-chi-tiet-xay-dung-khu-do-thi-phu-my-an-3782bf5c', 'QHCT Khu đô thị Phú Mỹ An', 'slug bản bị gộp');
check('QHPK Trung tâm phía Nam', 'QHPK TT phía Nam', 'tên bản legacy đã gộp');
check('qhpk-e-do-thi-moi-an-van-duong-fcef7c2e', 'QHPK Khu E - ĐTM An Vân Dương (2026)', 'slug đồ án bị thay thế');
// ĐCCB: slug hồ sơ = slug đồ án cha
for (const [slug, ten, n] of [['qhpk-tt-phia-nam-0f29aa49', 'QHPK TT phía Nam', 8], ['qhpk-a-6cfacf24', 'QHPK Khu A - ĐTM An Vân Dương', 5], ['qhpk-thuy-bieu-3c2fbc98', 'QHPK Thủy Biều', 1]]) {
  check(slug, ten, 'ĐCCB ' + n);
}
assert.equal(unresolved, 0, 'còn ' + unresolved + ' khóa chưa giải');
assert.equal(planKeyOf('Không có đồ án này'), '', 'không đoán khóa');

// Mã nguồn: các điểm nối đi qua khóa ổn định
const pf = read('public/js/projectFiles.js');
assert.match(pf, /rebuildPlanKeysFromCatalog\(/, 'catalog tải xong phải dựng sổ đăng ký khóa');
assert.match(pf, /const keyed = canonicalTenQH\(want\);/, 'resolveProjectTenQH phải tra khóa ổn định trước');
const sb = read('public/js/maplibre/schemeBridgeGl.js');
assert.match(sb, /rowSlugByIndex\(box\)/, 'bấm tên phải lấy slug của chính dòng khi checkbox thiếu slug');
assert.doesNotMatch(sb, /if \(ok \|\| row \|\| name\) \{/, 'không ghi đè focus bằng nhãn chưa giải');
const rv = read('public/js/projectReview.js');
assert.match(rv, /project = resolveProjectTenQH\(String\(project\)\.trim\(\)\) \|\| project;/, 'toast «chưa có lô» phải giải khóa trước khi kiểm tra tile');
const al = read('public/js/adjustLayer.js');
assert.match(al, /return parentShown\(it\) && !isLayerHidden\(it\.tenQH, ADJUST_LAYER_KEY\);/, 'ĐCCB đã duyệt hiện khi đồ án cha đang hiện');
assert.doesNotMatch(al, /!isLayerHidden\(it\.tenQH, ADJUST_LAYER_KEY\) && focusedProjectName\(\) === it\.tenQH/, 'ĐCCB không còn phụ thuộc chế độ info');
assert.match(al, /isSchemeArchived\(it\.tenQH\)/, 'đồ án hết hiệu lực thì ĐCCB cũng ẩn');
assert.match(al, /planKeyOf\(it\?\.slug\)/, 'ĐCCB ghép đồ án cha theo slug');
assert.match(al, /scanOn\.has\(it\.id\) && visible\(it\)/, 'ảnh scan vẫn chỉ hiện khi bật');
assert.match(al, /on \? 'Trả lại bản đồ quy hoạch' : 'Thể hiện theo điều chỉnh'/, 'popup giữ nút xem quy hoạch trước điều chỉnh');
assert.match(al, /reverted\.add\(id\);/, 'Trả lại bản đồ quy hoạch bỏ lô mới + nền che');

assert.match(al, /return projectShown\(parentRowName\(it\) \|\| it\.tenQH\);/, 'ẩn/hiện ĐCCB theo tên dòng danh sách cùng khóa');
assert.match(al, /active\.delete\(id\);\s*reverted\.add\(id\);/, 'Trả lại bản đồ quy hoạch: bỏ active, ghi nhớ reverted');
assert.match(al, /reverted\.delete\(id\);[\s\S]*active\.add\(id\);/, 'Thể hiện theo điều chỉnh: bỏ reverted, bật lại lô mới');
assert.match(al, /const lots = on && detail[\s\S]*?\? detail\.lots\.map\([\s\S]*?: \[\]/, 'MapLibre chỉ vẽ lô mới khi hồ sơ đang thể hiện điều chỉnh');
assert.match(al, /const wipes = paint\.filter\(\(it\) => active\.has\(it\.id\) && !wipeOff\.has\(it\.id\)\)/, 'lớp che quy hoạch cũ chỉ khi đang thể hiện điều chỉnh');
const gl = read('public/js/maplibre/adjustGl.js');
assert.match(gl, /export function adjustHitAt[\s\S]*?ITEMS\.ranh/, 'MapLibre chỉ chặn click khi trúng nét ranh điều chỉnh');
assert.match(gl, /export function adjustLotFeatureAt/, 'lô trong vùng điều chỉnh chọn như lô thường');
const brief = read('public/js/projectBrief.js');
assert.match(brief, /const keyed = resolveProjectTenQH\(name\);/, 'brief tra catalog qua khóa ổn định');
console.log('test-plan-key-pairing: ok');
