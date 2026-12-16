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
for (const k of ['status', 'level', 'year', 'docs']) assert.ok(html.includes('data-b-chart="' + k + '"'), 'thieu bieu do ' + k);
for (const id of ['catalogStatusLegend', 'catalogLevelLegend', 'catalogYearLegend', 'catalogDocsBars']) {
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
assert.ok(!css.includes(' body.catalog-table-on #catalog') && !css.includes('{ body.catalog-table-on #catalog'), 'khong ap cot trai khi dock thu nho');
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
  const W = ['3.8%', '6.4%', '26.5%', '5.4%', '8.2%', '9.4%', '8.2%', '8.8%', '5.8%', '4.8%', '5.2%', '4.8%', '2.7%'];
  assert.ok(Math.abs(W.reduce((a, b) => a + parseFloat(b), 0) - 100) < 0.01, 'tong be rong cot = 100%');
  const jsCat = fs.readFileSync(path.join(root, 'public/js/catalogTable.js'), 'utf8');
  const cg = jsCat.slice(jsCat.indexOf('colgroup.innerHTML'), jsCat.indexOf(';', jsCat.indexOf('colgroup.innerHTML')));
  W.forEach((w, i) => {
    assert.ok(cssAll.includes('catalog-plan-mode td:nth-child(' + (i + 1) + ') { width: ' + w + ';'), 'CSS cot ' + (i + 1) + ' = ' + w);
    assert.ok(cg.includes('width:' + w), 'colgroup cot ' + (i + 1) + ' = ' + w);
  });
}
console.log('test-b-catalog-layout: ok');

