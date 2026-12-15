// MapLibre: dòng tĩnh «QHC đô thị TTHuế 2045» — nút xổ, ô tick cha bật/tắt lớp con, bấm tên mở tóm tắt (parity Leaflet).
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
const boot = axes.slice(axes.indexOf('export async function bootAxesUi'));
assert.match(boot, /initProjectLayer\(\{\}\)[\s\S]*bindQhcExpandButtons\(\)/);
assert.match(qhc, /function initQhcRows\(\) \{\s*let applying = false;\s*qhcTickBound = true;[\s\S]*?qhcExpandBound = true;/);

// Ô tick cha + bấm tên gắn trên MapLibre, có cờ chống gắn đôi; Leaflet đánh dấu đã gắn.
assert.match(qhc, /export function bindQhcTickAndName\(\)/);
assert.match(qhc, /if \(qhcTickBound\) return;/);
assert.match(boot, /bindQhcTickAndName\(\)/);
const bind = qhc.slice(qhc.indexOf('export function bindQhcTickAndName'), qhc.indexOf('function initQhcRows'));
assert.match(bind, /\[data-qhc-head\]/);
assert.match(bind, /\[data-qhc-child=/);
assert.match(bind, /syncQhcHead\(scale\)/);
assert.match(bind, /qhc25Row/);
assert.match(bind, /qhc10Row/);
assert.match(bind, /selectStaticQhc\(scale, \{ fly: false, brief: true \}\)/);
assert.match(qhc, /export async function selectStaticQhc/);

// Ô cha QHC 1/10.000 phản ánh lớp con, không lấy theo độ hiện đồ án qhc-trung-tam.
const sync = axes.slice(axes.indexOf('function syncQhc10ListCheckboxes'), axes.indexOf('function paintMergedSchemeList'));
assert.match(sync, /data-qhc-child="10"/);
assert.match(sync, /head\.indeterminate = on > 0 && on < kids\.length/);
assert.doesNotMatch(sync, /isSchemeVisible\('qhc-trung-tam'\)/);
console.log('test-qhc-expand-maplibre: ok');
