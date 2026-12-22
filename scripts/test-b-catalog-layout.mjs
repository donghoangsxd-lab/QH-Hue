// Danh muc do an truc B: cot trai 20% xep 4 bieu do cao bang nhau (1/4 moi bieu do), bang 80%; chu giai khong bi cat.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const all = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').split(String.fromCharCode(13)).join('');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'public/js/catalogTable.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const mk = all.indexOf('B CATALOG LEFT');
assert.ok(mk >= 0, 'thieu khoi B CATALOG LEFT');
const css = all.slice(mk);
const rule = (sel) => {
  const i = css.indexOf(sel + ' {');
  assert.ok(i >= 0, 'thieu rule: ' + sel);
  return css.slice(i, css.indexOf('}', i));
};

// Chia 20% / 80%
const host = rule('body.bottom-max.catalog-table-on #catalogTableHost.catalog-table-host:has(> #catalogCharts:not([hidden]))');
assert.match(host, /display:\s*grid/);
assert.match(host, /grid-template-columns:\s*20%\s+minmax\(0,\s*1fr\)/);
assert.match(css, /> #catalogCharts \{[^}]*grid-column:\s*1;/);
assert.match(css, /> #catalogTableScroll \{[^}]*grid-column:\s*2;/);

// 4 hang bang nhau
const charts = css.slice(css.indexOf('> #catalogCharts {'));
assert.match(charts.slice(0, charts.indexOf('}')), /grid-template-rows:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)/);
assert.match(rule('body.bottom-max.catalog-table-on #catalogCharts .catalog-chart-top,' + '\n' + '  body.bottom-max.catalog-table-on #catalogCharts .catalog-chart-pies'), /display:\s*contents/);

// 4 bieu do co mat trong HTML
for (const k of ['status', 'level', 'authority', 'docs']) assert.ok(html.includes('data-b-chart="' + k + '"'), 'thieu bieu do ' + k);
for (const id of ['catalogStatusLegend', 'catalogLevelLegend', 'catalogAuthLegend', 'catalogDocsBars']) {
  assert.ok(html.includes('id="' + id + '"'), 'thieu ' + id);
  assert.ok(js.includes("'" + id + "'"), 'JS chua ve ' + id);
}
assert.match(js, /countPlanDocs\(chartRows, \{ activeOnly: false \}\)/, 'ho so lay tu du lieu that cua bang');

// Chu giai: cuon trong phan 1/4, khong cat
const legend = rule('body.bottom-max.catalog-table-on #catalogCharts .catalog-chart-legend');
assert.match(legend, /overflow-y:\s*auto/);
assert.doesNotMatch(legend, /overflow(-y)?:\s*hidden/);
assert.match(legend, /justify-content:\s*(safe center|flex-start)/);
assert.match(rule('body.bottom-max.catalog-table-on #catalogCharts .catalog-leg-row'), /flex:\s*0 0 auto/);
const docs = rule('body.bottom-max.catalog-table-on #catalogCharts .catalog-docs-bars');
assert.match(docs, /overflow-y:\s*auto/);
assert.match(rule('body.bottom-max.catalog-table-on #catalogCharts .catalog-doc-row'), /flex:\s*0 0 auto/);

// Dien thoai: giu the, an chu giai / bieu do ho so moi, khong ap cot trai
assert.match(css, /@media \(min-width:\s*901px\)/);
assert.ok(all.slice(mk, all.indexOf('@media (min-width: 901px)', mk)).includes('.catalog-chart-legend, .catalog-chart-docs, .catalog-chart-docs .catalog-docs-bars { display: none; }'), 'an chu giai moi ngoai che do phong to');

assert.ok(pkg.scripts.test.includes('scripts/test-b-catalog-layout.mjs'), 'test chua co trong npm test');
assert.ok(css.includes('body.bottom-max.catalog-table-on #catalogTableHost'), 'cot trai khi phong to');
assert.ok(css.includes('body.catalog-table-on:not(.bottom-max) #catalogTableHost > #catalogCharts { display: none !important; }'), 'dock thu nho an cot trai cu, chi mo cot trai khi co dai bieu do tren');
// Padding o 2px (desktop) + be rong cot moi cho bang danh muc do an truc B.
{
  const cssAll = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').split(String.fromCharCode(13)).join('');
  const pm = cssAll.indexOf('B CATALOG PAD');
  assert.ok(pm >= 0, 'thieu khoi B CATALOG PAD');
  const pad = cssAll.slice(pm);
  assert.ok(pad.includes('@media (min-width: 901px)'), 'padding 2px chi ap dung desktop');
  const pi = pad.indexOf('catalog-plan-mode td {');
  assert.ok(pi > 0 && /padding: 2px;/.test(pad.slice(pi, pad.indexOf('}', pi))), 'padding td 2px');
  assert.ok(pad.slice(0, pi).includes('catalog-plan-mode th,'), 'padding th 2px');
  const W = ['42px', '59px', 'auto', '75px', '92px', '134px', '64px', '148px', '72px', '60px', '82px', '68px', '32px'];
  assert.ok(W[2] === 'auto', 'Ten quy hoach lay phan con lai');
  const jsCat = fs.readFileSync(path.join(root, 'public/js/catalogTable.js'), 'utf8');
  const cg = jsCat.slice(jsCat.indexOf('colgroup.innerHTML'), jsCat.indexOf(';', jsCat.indexOf('colgroup.innerHTML')));
  W.forEach((w, i) => {
    assert.ok(cssAll.includes('catalog-plan-mode td:nth-child(' + (i + 1) + ') { width: ' + w + ';'), 'CSS cot ' + (i + 1) + ' = ' + w);
    assert.ok(cg.includes('width:' + w), 'colgroup cot ' + (i + 1) + ' = ' + w);
  });
}
console.log('test-b-catalog-layout: ok');
// Dai tren: phuong/xa | nam phe duyet canh nhau; phong to cao dung 25vh; dock 1/4 dung cung dai; dien thoai an.
{
  const cssAll = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').split(String.fromCharCode(13)).join('');
  const sm = cssAll.indexOf('B CATALOG TOP STRIP');
  assert.ok(sm >= 0, 'thieu khoi B CATALOG TOP STRIP');
  const strip = cssAll.slice(sm);
  assert.ok(html.includes('id="catalogTopStrip"'), 'co dai tren');
  const a = html.indexOf('id="catalogTopStrip"');
  const b = html.indexOf('id="catalogTableScroll"');
  assert.ok(a > 0 && a < b, 'dai tren nam tren bang');
  const sh = html.slice(a, b);
  assert.ok(sh.includes('id="catalogTopWardChart"') && sh.includes('id="catalogTopYearChart"'), 'hai bieu do phuong/xa va nam');
  assert.ok(sh.indexOf('catalogTopYearChart') < sh.indexOf('catalogTopWardChart'), 'trang 1 theo nam truoc, trang 2 phuong/xa sau');
  assert.ok(!/btnCatalogFlip|data-catalog-bar/.test(sh), 'dai tren khong co nut lat');
  assert.equal((html.match(/id="catalogTopStrip"/g) || []).length, 1, 'mot dai duy nhat dung chung phong to va dock');
  assert.match(strip, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/, 'hai bieu do canh nhau');
  assert.match(strip, /grid-template-rows:\s*auto auto 25vh minmax\(0,\s*1fr\)/, 'hang dai tren = 1/4 man hinh');
  assert.match(strip, /> #catalogTopStrip \{[^}]*height:\s*25vh;[^}]*box-sizing:\s*border-box;/, 'phong to: dai cao dung 25vh');
  assert.match(strip, /body\.catalog-table-on:not\(\.bottom-max\) #catalogTableHost > #catalogCharts \{ display:\s*none !important; \}/, 'dock: bo dai bieu do cu');
  assert.match(strip, /body\.catalog-table-on #catalogTopStrip:not\(\[hidden\]\) \{\s*display:\s*grid;/, 'dock desktop hien dai tren');
  assert.match(strip, /^\.catalog-top-strip \{ display:\s*none; \}/m, 'dien thoai: an dai moi');
  assert.match(strip, /@media \(min-width:\s*901px\)/, 'dai moi chi desktop');
  assert.match(strip, /#catalogCharts \.catalog-chart-bars \{ display:\s*none !important; \}/, 'cot trai bo bieu do nam');
  assert.ok(html.includes('data-b-chart="authority"') && html.includes('id="catalogAuthLegend"'), 'cot trai co Tham quyen phe duyet');
  assert.ok(!html.includes('id="catalogAuthChart"'), 'tham quyen khong con donut');
  assert.match(js, /function catalogAuthorityGroup/, 'tham quyen gom 4 nhom');
  assert.match(js, /UBND tỉnh\/TPTW/, 'nhom tinh/TPTW');
  assert.match(js, /UBND quận\/huyện\/thị xã\/TP cũ/, 'nhom quan huyen');
  assert.match(js, /UBND phường\/xã/, 'nhom phuong xa');
  assert.match(js, /<th>Cơ quan<\/th><th>Số<\/th><th>%<\/th><th>QHC<\/th><th>QHPK<\/th><th>QHCT<\/th>/, 'bang tham quyen co tieu de cot');
  assert.match(js, /statusChart = new Chart\(sCanvas\.getContext\('2d'\), \{\s*type: 'bar'/, 'trang thai doi soat la cot');
  assert.match(fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8'), /B CATALOG CLASS CHARTS[\s\S]*data-b-chart='status'\] \.catalog-chart-wrap \{\s*flex:\s*0 0 50%/, 'cot trang thai doi soat du rong de ve cot');
  assert.ok(!js.includes('Đủ cả 3 loại'), 'bo ghi chu duoi bang ho so');
  assert.match(js, /paintTopStrip\(yearStats, wardStats, tickColor(, chartRows)?\)/, 'dai tren ve tu du lieu that cua bang');
  // Chip
  const core = fs.readFileSync(path.join(root, 'public/js/catalogTableCore.js'), 'utf8');
  assert.match(core, /export function planItemActive/, 'hieu luc tinh chung');
  assert.match(js, /catalog-status-dot/, 'cham trang thai doi soat');
  assert.match(js, /catalog-hl-chip is-expired/, 'chip het hieu luc');
  assert.ok(!js.includes('catalog-doc-sep'), 'cot van ban khong con --/--/--');
  assert.match(js, /catalog-chip ' \+ \(on \? 'is-has' : 'is-miss'\)/, 'chip van ban');
}
console.log('test-b-catalog-strip: ok');

// Dock 1/4 desktop: chi hien dai bieu do tren, an vung bang; phong to va dien thoai khong doi.
{
  const cssAll = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').split(String.fromCharCode(13)).join('');
  const dm = cssAll.indexOf('B CATALOG DOCK STRIP ONLY');
  assert.ok(dm >= 0, 'thieu khoi B CATALOG DOCK STRIP ONLY');
  const dock = cssAll.slice(dm);
  assert.match(dock, /@media \(min-width: 901px\)/, 'chi desktop');
  assert.match(dock, /body\.catalog-table-on:not\(\.bottom-max\) #catalogTableHost:has\(> #catalogTopStrip:not\(\[hidden\]\)\) > #catalogTableScroll,[\s\S]*?display: none !important;/, 'dock an bang');
  assert.match(dock, /:not\(\.bottom-max\)[\s\S]*?> #catalogTopStrip \{ flex: 1 1 0; min-height: 0; \}/, 'dai lap day dock');
  assert.ok(!dock.includes('bottom-max.catalog-table-on #catalogTableHost:has(> #catalogTopStrip') , 'khong doi phong to');
  assert.ok(!/> \.catalog-toolbar[^\n]*display: none/.test(dock), 'header van hien cho tab');
}
console.log('test-b-catalog-dock-strip: ok');

// Lat trang: dock 1/5 trai pie cap quy hoach + 4/5 phai mot bieu do (phuong/xa <-> nam); phong to: cot trai 1/5, bang 3/4 chieu cao x 4/5.
{
  const cssAll = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').split(String.fromCharCode(13)).join('');
  const fm = cssAll.indexOf('B CATALOG FLIP');
  assert.ok(fm >= 0, 'thieu khoi B CATALOG FLIP');
  const flip = cssAll.slice(fm);
  assert.ok(fm > cssAll.indexOf('B CATALOG DOCK STRIP ONLY'), 'khoi lat trang ghi de sau cac khoi cu');
  assert.match(flip, /@media \(min-width: 901px\)/, 'chi desktop');
  for (const id of ['btnCatalogTopPrev', 'btnCatalogTopNext', 'catalogTopDots']) assert.ok(html.includes('id="' + id + '"'), 'thieu ' + id);
  assert.equal((html.match(/data-top-dot=/g) || []).length, 2, 'hai cham trang');
  assert.match(html, /id="catalogTopStrip" data-top-page="year"/, 'mac dinh trang 1 = theo nam & song DCCB');
  assert.match(flip, /\[data-top-page="ward"\] \.catalog-top-card\[data-b-top="year"\]/, 'moi lan mot bieu do');
  assert.match(js, /function setTopPage/, 'JS lat trang');
  // Dock
  assert.match(flip, /:not\(\.bottom-max\) #catalogTableHost\.catalog-table-host:has\(> #catalogTopStrip:not\(\[hidden\]\)\) \{\s*display: grid;\s*grid-template-columns: 20% minmax\(0, 1fr\);/, 'dock chia 1/5 | 4/5');
  assert.match(flip, /\[data-b-chart\]:not\(\[data-b-chart="level"\]\) \{ display: none !important; \}/, 'dock trai an bieu do cot trai cu');
  // Phong to
  assert.match(flip, /bottom-max\.catalog-table-on #catalogTableHost\.catalog-table-host:has\(> #catalogCharts:not\(\[hidden\]\)\) \{\s*grid-template-columns: 20% minmax\(0, 1fr\);\s*grid-template-rows: auto auto minmax\(0, 1fr\) 75vh;/, 'phong to: bang 3/4 chieu cao');
  assert.match(flip, /> #catalogCharts \{ grid-column: 1; grid-row: 3 \/ 5; \}/, 'cot trai suot chieu cao');
  assert.match(flip, /> #catalogTopStrip \{\s*grid-column: 2; grid-row: 3;/, 'dai lat trang o 4/5 phai phia tren');
  assert.match(flip, /> #catalogTableScroll \{ grid-column: 2; grid-row: 4; \}/, 'bang duoi phai');
  assert.match(cssAll, /^\.catalog-top-flip, \.catalog-top-dots \{ display: none; \}/m, 'dien thoai khong hien nut lat');
}
console.log('test-b-catalog-flip: ok');

// Cot desktop: tieu de + tam giac cung dong; Phuong/xa xuong dong; doi ten «Ngay».
{
  const cssAll = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').split(String.fromCharCode(13)).join('');
  const cm = cssAll.indexOf('B CATALOG COLS 2');
  assert.ok(cm >= 0, 'thieu khoi B CATALOG COLS 2');
  const col2 = cssAll.slice(cm);
  assert.match(col2, /@media \(min-width: 901px\)/, 'chi desktop');
  assert.match(col2, /thead th\.catalog-sort-th \{ white-space: nowrap; \}/, 'tam giac cung dong tieu de');
  assert.match(col2, /tbody td\.catalog-ward \{ white-space: normal;[^}]*overflow: visible;/, 'phuong/xa xuong dong, khong cat');
  assert.ok(js.includes("sortHeaderHtml('Ngày', 'ngay')"), 'doi ten cot Ngay');
  assert.ok(!js.includes("sortHeaderHtml('Ngày ban hành', 'ngay')"), 'khong con Ngay ban hanh o header');
}
console.log('test-b-catalog-cols2: ok');

// Cot 1/5 trai (dock va phong to desktop): donut cap quy hoach + dong tung cap + «Rà soát tuổi đồ án» (Dashboard) lap day cot.
{
  const cssAll = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').split(String.fromCharCode(13)).join('');
  const lm = cssAll.indexOf('B CATALOG LEFT FILL');
  assert.ok(lm >= 0, 'thieu khoi B CATALOG LEFT FILL');
  const left = cssAll.slice(cssAll.indexOf('B CATALOG LEFT DONUT'));
  assert.match(left, /@media \(min-width: 901px\)/, 'chi desktop');
  assert.ok(html.includes('id="catalogAgeBars"'), 'khoi tuoi do an trong cot trai');
  assert.ok(!html.includes('id="catalogAgeSummary"'), 'bo ghi chu vang tuoi do an');
  assert.ok(js.includes('planAgeBarsHtml(metrics.progress.age)'), 'dung lai khoi tuoi cua Dashboard');
  assert.ok(js.includes('createPlanTimelineChart(yC, timeline)'), 'bieu do nam dung lai Dashboard');
  assert.ok(!js.includes('Quá 5 năm (cần rà soát)'), 'khong con cau tom tat qua 5 nam tren cot trai');
  assert.match(left, /\.catalog-chart-age\[data-b-chart="age"\]/, 'dock hien khoi tuoi');
  assert.match(cssAll.slice(cssAll.indexOf('B CATALOG LEFT DOCK SIDE')), /grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1\.1fr\)/, 'dock: donut va tuoi canh nhau');
  // Nut lat trang va cham trang phai nam trong dai bieu do (khong lam dong the </div> thua day bang ra ngoai khung).
  const s0 = html.indexOf('id="catalogTopStrip"');
  const t0 = html.indexOf('id="catalogTableScroll"');
  const seg = html.slice(s0, t0);
  for (const id of ['btnCatalogTopPrev', 'btnCatalogTopNext', 'catalogTopDots']) assert.ok(seg.includes('id="' + id + '"'), id + ' phai nam trong #catalogTopStrip');
  const opens = (seg.match(/<div\b/g) || []).length, closes = (seg.match(/<\/div>/g) || []).length;
  assert.equal(opens, closes, 'the div trong dai bieu do can bang');
}
console.log('test-b-catalog-left-fill: ok');
