
// Danh mục đồ án quy hoạch trên điện thoại: mỗi hàng thành thẻ xếp chồng, không cắt chữ;
// 3 tên đồ án in hoa toàn bộ trong câu «Theo …» chuyển về chữ thường kiểu câu.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolveLotCiteMeta, sentenceCaseShoutingCiteName } from '../public/js/lotCiteCore.js';

const css = fs.readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
const js = fs.readFileSync(new URL('../public/js/catalogTable.js', import.meta.url), 'utf8');

// Media query: rộng ≤ 900px, hoặc ≤ 1024px với màn cảm ứng (điện thoại xoay ngang ~1024×470)
const MQ = '@media (max-width: 900px), (max-width: 1024px) and (pointer: coarse)';
const at = css.indexOf(MQ);
assert.ok(at > 0, 'có media query mobile cho danh mục');
let depth = 0; let end = at;
for (let i = css.indexOf('{', at); i < css.length; i++) {
  if (css[i] === '{') depth++;
  if (css[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
}
const mob = css.slice(at, end + 1);

// Thẻ: hàng cha và hàng ĐCCB chuyển sang grid; tiêu đề cột ẩn
assert.match(mob, /tr\.catalog-parent-row,\s*#catalogTableHost[^{]*tr\.catalog-dccb-row \{\s*display: grid;/);
assert.match(mob, /catalog-plan-mode > thead \{\s*display: none;/);
// ĐCCB vẫn ẩn tới khi bấm mũi tên
assert.match(mob, /tr\.catalog-dccb-row\[hidden\] \{\s*display: none !important;/);
assert.match(css, /#catalogTableHost tr\.catalog-dccb-row\[hidden\] \{ display: none !important; \}/);
// Không cắt chữ trong thẻ
assert.match(mob, /text-overflow: clip !important;/);
assert.match(mob, /-webkit-line-clamp: unset;/);
assert.doesNotMatch(mob, /tr\.catalog-(parent|dccb)-row > td \{[^}]*text-overflow: ellipsis/);
// Ô trống được đánh dấu và ẩn trên mobile
assert.match(js, /function markCatalogMobileEmpties/);
assert.match(js, /body\.innerHTML = markCatalogMobileEmpties\(parts\.join\(''\)\);/);
assert.match(mob, /td\.catalog-m-empty,?[^{]*\{\s*display: none !important;/);
// Lọc xuống dòng
assert.match(mob, /catalog-toolbar-filters \{\s*flex-wrap: wrap !important;/);
// Desktop giữ bảng: quy tắc cột % vẫn còn ngoài media query
const desktop = css.slice(0, at);
assert.match(desktop, /catalog-plan-mode th:nth-child\(13\)/);

// Tên in hoa toàn bộ → chữ thường kiểu câu, giữ hoa tên riêng
const sc = JSON.parse(fs.readFileSync(new URL('../public/data/chuyen-nganh/schemes.json', import.meta.url), 'utf8'));
const schemes = Array.isArray(sc) ? sc : sc.schemes;
const st = JSON.parse(fs.readFileSync(new URL('../public/data/qh-so-tay.json', import.meta.url), 'utf8'));
const soTay = Array.isArray(st) ? st : st.items;
const nameOf = (slug) => {
  const s = schemes.find((x) => x.slug === slug);
  assert.ok(s, slug);
  return resolveLotCiteMeta({ tenQH: s.name, slug: s.slug, catalogScheme: s.slug, pickLevel: s.level.toLowerCase() }, { schemes, soTay }).planFullName;
};
assert.equal(
  nameOf('qhpk-khu-du-lich-nghi-duong-ket-hop-san-gon-va-cac-dich-vu-p-2f595373'),
  'Quy hoạch phân khu Khu du lịch nghỉ dưỡng kết hợp sân gôn và các dịch vụ phụ trợ tại phường Phong Phú'
);
assert.equal(
  nameOf('qhct-du-an-ha-tang-ky-thuat-ket-hop-phan-lo-dat-o-khu-dan-cu-7314e178'),
  'Quy hoạch chi tiết Dự án hạ tầng kỹ thuật kết hợp phân lô đất ở khu dân cư Thủ Lễ Nam, thị trấn Sịa'
);
assert.equal(
  nameOf('qhct-ti-le-1-500-du-an-dau-tu-xay-dung-ben-so-2-cang-chan-ma-c6864d9b'),
  'Quy hoạch chi tiết Dự án đầu tư xây dựng bến số 2 – cảng Chân Mây (tỷ lệ 1/500)'
);
// Tên không in hoa giữ nguyên, kể cả «(tỷ lệ …)» giữa tên
assert.equal(
  sentenceCaseShoutingCiteName('Quy hoạch chi tiết xây dựng (tỷ lệ 1/2000) Khu vực đồi Vọng Cảnh'),
  'Quy hoạch chi tiết xây dựng (tỷ lệ 1/2000) Khu vực đồi Vọng Cảnh'
);
assert.equal(
  nameOf('qhpk-tt-phia-nam-0f29aa49'),
  'Điều chỉnh Quy hoạch phân khu Khu trung tâm phía Nam thành phố Huế'
);

console.log('test-catalog-mobile-cards: ok');
