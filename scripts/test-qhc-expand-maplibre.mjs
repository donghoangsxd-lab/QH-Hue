// MapLibre: nút mũi tên dòng tĩnh «QHC đô thị TTHuế 2045» (QHC 1/10.000, QHC 1/25.000) phải xổ danh sách lớp.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const axes = read('public/js/maplibre/axesUi.js');
const qhc = read('public/js/qhc2045Layer.js');
const html = read('public/index.html');

assert.match(html, /data-qhc-expand="10"[^>]*aria-controls="qhc10Layers"/);
assert.match(html, /id="qhc10Layers"/);
assert.match(qhc, /export function bindQhcExpandButtons\(\)/);
assert.match(qhc, /if \(qhcExpandBound\) return;/);
// MapLibre boot gắn nút xổ (initQhc2045Layer chỉ chạy ở nhánh Leaflet).
assert.match(axes, /bindQhcExpandButtons/);
const boot = axes.slice(axes.indexOf('export async function bootAxesUi'));
assert.match(boot, /initProjectLayer\(\{\}\)[\s\S]*bindQhcExpandButtons\(\)/);
// Leaflet vẫn gắn trong initQhcRows và đánh dấu đã gắn để không gắn đôi.
assert.match(qhc, /function initQhcRows\(\) \{\s*let applying = false;\s*qhcExpandBound = true;/);
console.log('test-qhc-expand-maplibre: ok');
