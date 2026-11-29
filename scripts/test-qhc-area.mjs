import assert from 'node:assert/strict';
import fs from 'node:fs';
import { zoneAreaHa, zoneAreaHtml, framePointKind, framePointSvg } from '../public/js/qhc2045.js';

assert.equal(framePointKind('Bến thuyền'), 'boat');
assert.equal(framePointKind('Bãi đỗ xe'), 'parking');
assert.equal(framePointKind('Trạm cấp nước'), '');
assert.match(framePointSvg('boat'), /<circle /);
assert.match(framePointSvg('boat'), /M12 5\.2v10\.2/);
assert.match(framePointSvg('parking'), />P</);
assert.match(framePointSvg('parking', true), /stroke-dasharray/);
assert.equal(framePointSvg('other'), '');

assert.equal(zoneAreaHa({ a: 12.5 }, 1), 12.5);
assert.equal(zoneAreaHa({ a: 0 }, 25000), 2.5);
assert.equal(zoneAreaHa({}, 10000), 1);
assert.equal(zoneAreaHa({}, 0), null);
assert.equal(zoneAreaHa(null, NaN), null);

const html = zoneAreaHtml({}, 12345670);
assert.match(html, /^<div class="qhc-pop-area">Diện tích: <b>1\.234,57 ha<\/b><\/div>$/);
assert.match(zoneAreaHtml({ a: 8.2 }, 0), /8,2 ha/);
assert.equal(zoneAreaHtml({}, 0), '');

const layer = fs.readFileSync(new URL('../public/js/qhc2045Layer.js', import.meta.url), 'utf8');
// Thẻ vùng 1/25.000: hecta qua zoneAreaHa (a hoặc turf.area); 1/10.000: fmtNum(p.a) trong metricCellsHtml
assert.match(layer, /zoneAreaHa\(f\.properties, areaM2\)/);
assert.match(layer, /label:\s*'Diện tích',\s*value:\s*`\$\{fmtNum\(p\.a\)\} ha`/);
const lot = layer.slice(layer.indexOf('function qhcLotCardHtml'), layer.indexOf('const qhcFeatIds'));
const lotMetrics = lot.slice(lot.indexOf('metricCellsHtml(['), lot.indexOf('])}') + 3);
assert.match(lotMetrics, /label:\s*'Diện tích'/);
assert.match(lotMetrics, /label:\s*'Tiểu vùng'/);
assert.equal([...lotMetrics.matchAll(/label:\s*'/g)].length, 2);
assert.doesNotMatch(lotMetrics, /label:\s*'Khu'|label:\s*'Giai đoạn'/);
assert.doesNotMatch(lot, /qhc-pop-src/);
assert.match(lot, /landUseBannerHtml\(land\.label/);
const vision = layer.slice(layer.indexOf('function qhcVisionCardHtml'), layer.indexOf('function qhcLayerDossier'));
const visionMetrics = vision.slice(vision.indexOf('metricCellsHtml(['), vision.indexOf('])}') + 3);
assert.match(visionMetrics, /label:\s*'Diện tích'/);
assert.match(visionMetrics, /label:\s*'Phường, xã'/);
assert.equal([...visionMetrics.matchAll(/label:\s*'/g)].length, 2);
assert.doesNotMatch(visionMetrics, /Vùng chức năng|Loại không gian|Tên vùng/);
assert.doesNotMatch(vision, /qhc-pop-src/);
assert.match(vision, /landUseBannerHtml\(zone/);
console.log('ok');
