/**
 * Hồi quy: click chọn đối tượng Giao thông catalog HTKT trên MapLibre
 * phải parity giữa QHC · QHPK · QHCT (hit pad + lớp hit + popup helpers).
 *
 * Root cause đã sửa: htktGisGl chỉ vẽ GeoJSON, không có queryRenderedFeatures /
 * hit layer / popup — trong khi qhcRoadsGl + gt25GisGl đã có → QHC bấm được,
 * QHPK (và QHCT) catalog qua htktGisGl thì không.
 *
 * node scripts/test-gt-click-qhpk.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HTKT_HIT_PAD_PX,
  htktGisSourceId,
  htktGisLayerIds,
  htktGisPickLayerIds,
  htktHitPadBox,
  htktPlanLevel,
  pickHtktRenderedFeature,
  htktFeatureTitle,
  htktPopupHtml,
  collectHtktPickLayerIds,
  qhcRoadPriorityHitIds,
  gtRoadRole
} from '../public/js/maplibre/htktGisGl.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

assert.equal(HTKT_HIT_PAD_PX, 8, 'hit pad cố định 8px cho nét mỏng');

// —— Hit box quanh điểm click ——
assert.deepEqual(
  htktHitPadBox({ x: 100, y: 200 }, 8),
  [[92, 192], [108, 208]]
);
assert.deepEqual(
  htktHitPadBox({ x: 10, y: 10 }, 0),
  [[10, 10], [10, 10]],
  'pad 0 → điểm'
);

// —— Cấp quy hoạch từ metadata lớp ——
assert.equal(
  htktPlanLevel({ level: 'qhpk', scheme: 'qhpk-tt-phia-nam', id: 'qhpk:gt:tim' }),
  'qhpk'
);
assert.equal(
  htktPlanLevel({ level: 'qhc', scheme: 'qhc-trung-tam', file: '…/qhc/…' }),
  'qhc'
);
assert.equal(
  htktPlanLevel({ level: 'qhct', scheme: 'qhct-abc', name: 'Chi tiết' }),
  'qhct'
);

// —— Parity stack id + pick layers cho cả ba cấp ——
const samples = [
  {
    level: 'qhpk',
    id: 'https://storage.googleapis.com/hue-infra-data-us/chuyen-nganh/v1/qhpk-tt-phia-nam-0f29aa49/giao-thong/quy-hoach/mang-luoi-giao-thong.geojson',
    name: 'Mạng lưới giao thông',
    sector: 'giao-thong',
    file: 'chuyen-nganh/v1/qhpk-tt-phia-nam-0f29aa49/giao-thong/quy-hoach/mang-luoi-giao-thong.geojson'
  },
  {
    level: 'qhc',
    id: 'qhc-trung-tam:giao-thong:tim-duong',
    name: 'Tim đường',
    sector: 'giao-thong',
    file: 'data/chuyen-nganh/qhc/tim-duong.geojson',
    scheme: 'qhc-trung-tam'
  },
  {
    level: 'qhct',
    id: 'qhct-demo:giao-thong:long-duong',
    name: 'Lòng đường',
    sector: 'giao-thong',
    file: 'projects/qhct-demo/giao-thong.json',
    scheme: 'qhct-demo'
  }
];

const liveEntries = [];
for (const layer of samples) {
  assert.equal(htktPlanLevel(layer), layer.level, `level ${layer.level}`);
  assert.equal(gtRoadRole(layer, {}), layer.level === 'qhct' ? 'long-duong' : 'tim-duong');
  const srcId = htktGisSourceId(layer.id);
  const ids = htktGisLayerIds(srcId);
  assert.ok(ids.hit.endsWith('-hit'), `${layer.level}: phải có lớp hit`);
  assert.ok(ids.line.endsWith('-line'), `${layer.level}: phải có lớp line`);
  const pick = htktGisPickLayerIds(srcId);
  assert.ok(pick.includes(ids.hit), `${layer.level}: pick gồm hit`);
  assert.ok(pick.includes(ids.fill) && pick.includes(ids.circle), `${layer.level}: pick đủ fill/circle`);
  liveEntries.push({ id: layer.id, srcId });
}

const allPick = collectHtktPickLayerIds(liveEntries);
assert.equal(allPick.length, samples.length * 5, 'mỗi cấp 5 lớp pick');
assert.equal(new Set(allPick).size, allPick.length, 'id pick không trùng giữa các cấp');

// —— Pick feature có _fid ——
assert.equal(pickHtktRenderedFeature([]), null);
assert.equal(pickHtktRenderedFeature([{ properties: {} }]), null);
const hit = pickHtktRenderedFeature([
  { properties: { name: 'noise' } },
  { properties: { _fid: 'qhpk:gt:tim:1', tenduong: 'Đường A' } }
]);
assert.equal(hit.properties._fid, 'qhpk:gt:tim:1');
assert.equal(htktFeatureTitle(hit.properties, samples[0]), 'Đường A');
const html = htktPopupHtml(samples[0], hit.properties);
assert.match(html, /Đường A/);
assert.match(html, /qhc-pop/);
assert.match(html, /Mạng lưới giao thông/, 'src = tên lớp');

// —— Ưu tiên hit mạng đường QHC canvas ——
const roadHits = qhcRoadPriorityHitIds();
assert.ok(roadHits.includes('qhc-roads-25-hit'));
assert.ok(roadHits.includes('qhc-roads-10-hit'));

// —— Wiring nguồn: click + hit + popup trong htktGisGl ——
const htkt = read('public/js/maplibre/htktGisGl.js');
assert.match(htkt, /map\.on\('click',\s*onMapClick\)/, 'phải gắn click handler');
assert.match(htkt, /queryRenderedFeatures\(box/, 'hit-test bằng bbox pad');
assert.match(htkt, /HTKT_HIT_PAD_PX/, 'export hit pad');
assert.match(htkt, /line-opacity': 0/, 'lớp hit vô hình');
assert.match(htkt, /line-width': 14/, 'hit rộng như qhcRoadsGl');
assert.match(htkt, /htktPopupHtml|openHtktPopup/, 'mở popup khi chọn');
assert.match(htkt, /FOCUS_SRC|htkt-gis-focus/, 'highlight focus');
assert.match(htkt, /qhcRoadsHitAt|qhcRoadPriorityHitIds/, 'nhường click mạng QHC');
assert.match(htkt, /isMapClickLocked/, 'tôn trọng sketch lock');

// lotClick khóa SDĐ khi traffic wash — không nuốt click GT khi wash bật
const lotClick = read('public/js/maplibre/lotClick.js');
assert.match(lotClick, /trafficWashOn\(\)/, 'lotClick tôn trọng traffic wash');

const axes = read('public/js/maplibre/axesUi.js');
assert.match(axes, /initHtktGisGl/, 'axesUi init htktGisGl (có click)');

const cn = read('public/js/chuyenNganh.js');
assert.match(cn, /setHtktGisOnMapLibre/, 'QHPK/QHCT/QHC catalog → htktGisGl');

console.log('test-gt-click-qhpk: OK (QHC/QHPK/QHCT pick parity)');
