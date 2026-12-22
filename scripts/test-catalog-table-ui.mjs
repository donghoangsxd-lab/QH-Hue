// Giao diện bảng danh mục trục B: STT + nút xổ, màu QĐ/diện tích, cột «Thêm», tách «+ ĐCCB» / «Bổ sung hồ sơ QH».
import fs from 'fs';
import assert from 'assert';

const js = fs.readFileSync(new URL('../public/js/catalogTable.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/css/style.css', import.meta.url), 'utf8');
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

// 1. STT: số nằm trong span riêng, nút xổ xếp dưới; cột rộng hơn 3%.
assert.match(js, /<td class="st-num"><span class="catalog-stt-n">\$\{stt\}<\/span>/);
assert.match(css, /td\.st-num \.catalog-stt-n \{ display: block/);
assert.match(css, /nth-child\(1\) \{ width: 42px/);
assert.match(js, /<col style=\\?"width:59px\\?"/);

// 2. Quyết định: xanh khi có PDF (docsQd), vàng cam khi chưa; tooltip.
assert.match(js, /catalog-qd-btn \$\{r\.docsQd \? 'catalog-doc-yes' : 'catalog-doc-no'\}/);
assert.match(js, /có file PDF, bấm để mở/);
assert.match(js, /\$\{qd\} — chưa có file PDF/);
assert.match(css, /--catalog-ok: #4ade80/);
assert.match(css, /--catalog-missing: #f5a524/);

// 3. Diện tích: xanh khi có ranh liên kết, vàng cam khi chưa; ô «—» không đổi màu.
assert.match(js, /areaCellHtml\(r\.areaText, !!\(r\.hasBoundary && r\.zoomKey\)\)/);
assert.match(js, /areaCellHtml\(child\.dienTichText, !!\(parent\.hasBoundary && parent\.zoomKey\)\)/);
assert.match(js, /if \(!s\) return '<td class="catalog-area">—<\/td>'/);
assert.match(js, /Đã có ranh trên bản đồ/);
assert.match(js, /Chưa có ranh trên bản đồ/);

// 4. Cột cuối tên «Thêm».
assert.match(js, /catalog-add-th" title="\+ ĐCCB hoặc Bổ sung hồ sơ QH">Thêm<\/th>/);
assert.match(html, />Thêm<\/th>/);
assert.doesNotMatch(html, /<th>\+<\/th>/);

// 5. Hai nút tách: «+ ĐCCB» → form ĐCCB; «Bổ sung hồ sơ QH» → Đề xuất › Bổ sung.
assert.match(js, /class="catalog-add-local"/);
assert.match(js, /\+ ĐCCB/);
assert.match(js, /class="catalog-add-data catalog-add-hoso"/);
assert.match(js, /Bổ sung hồ sơ QH/);
assert.match(js, /function onAddDccbClick\(/);
assert.match(js, /openCatalogLocal\(/);
assert.match(js, /void openSupplementForRow\(btn\)/);
assert.match(js, /focusHoSoSupplement\(tenQH, \{ qmode: 'add' \}\)/);
assert.match(js, /detail: \{ tab: 'tabAdd', open: true \}/);
const ef = fs.readFileSync(new URL('../public/js/entryFlows.js', import.meta.url), 'utf8');
assert.match(ef, /sel\.value = opts\.scheme/);

for (const p of ['../public/js/gbaVersion.js', '../public/sw.js']) {
  // Chấp nhận bản 20261215l trở lên (các PR sau bump chữ cái; chấp nhận hậu tố nhiều chữ như 20261222zd).
  assert.match(fs.readFileSync(new URL(p, import.meta.url), 'utf8'), /SHELL_V = '(20261215[l-z][a-z]*|2026121[6-9][a-z]+|202612[2-3]\d[a-z]+)'/);
}
console.log('OK test-catalog-table-ui');
