// Nhãn mã loại đất QH756: polylabel nằm trong lô, canvas chỉ vẽ từ zoom 15, bỏ lô quá nhỏ và nhãn đè nhau.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { countLabelMismatches, pointInGeometry, poleOfInaccessibilityLngLat } from './build-qh756-labels.mjs';
import {
  QH756_LABEL_MIN_ZOOM,
  QH756_ROAD_MIN_DEPTH_M,
  decodeQh756Labels,
  metersPerPixel,
  placeQh756Labels
} from '../public/js/qh756Labels.js';
const layerSrc = fs.readFileSync(new URL('../public/js/qh756SddLayer.js', import.meta.url), 'utf8');
assert.match(layerSrc, /data\/qh756\/labels\.json/);
assert.match(layerSrc, /getContext\('2d'\)/);
assert.match(layerSrc, /pointerEvents = 'none'/);
assert.match(layerSrc, /QH756_LABEL_MIN_ZOOM/);
assert.match(layerSrc, /gen !== syncGen/);
assert.doesNotMatch(layerSrc, /L\.marker/);
assert.equal(QH756_LABEL_MIN_ZOOM, 15);

function ring(pairs) {
  const out = pairs.map(([lng, lat]) => [lng, lat]);
  const a = out[0];
  const b = out[out.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) out.push([a[0], a[1]]);
  return out;
}

const square = {
  type: 'Polygon',
  coordinates: [ring([
    [107.50, 16.50],
    [107.51, 16.50],
    [107.51, 16.51],
    [107.50, 16.51]
  ])]
};
const mid = poleOfInaccessibilityLngLat(square);
assert.ok(mid && pointInGeometry(mid.lng, mid.lat, square), 'tâm polylabel hình chữ nhật phải nằm trong');
assert.ok(mid.depthM > 500 && mid.depthM < 560, `độ sâu hình chữ nhật ~533 m, nhận ${mid.depthM}`);

// Chữ U: trọng tâm rơi vào khuyết (ngoài polygon). Polylabel phải nằm trong thân.
const notch = {
  type: 'Polygon',
  coordinates: [ring([
    [107.50, 16.50],
    [107.506, 16.50],
    [107.506, 16.506],
    [107.504, 16.506],
    [107.504, 16.502],
    [107.502, 16.502],
    [107.502, 16.506],
    [107.50, 16.506]
  ])]
};
let area = 0;
let cx = 0;
let cy = 0;
const shell = notch.coordinates[0];
for (let i = 0, j = shell.length - 1; i < shell.length; j = i++) {
  const f = shell[i][0] * shell[j][1] - shell[j][0] * shell[i][1];
  area += f;
  cx += (shell[i][0] + shell[j][0]) * f;
  cy += (shell[i][1] + shell[j][1]) * f;
}
cx /= area * 3;
cy /= area * 3;
assert.equal(pointInGeometry(cx, cy, notch), false, 'trọng tâm chữ U phải rơi ngoài khuyết');
const u = poleOfInaccessibilityLngLat(notch);
assert.ok(u && pointInGeometry(u.lng, u.lat, notch), 'polylabel chữ U phải nằm trong thân');
assert.ok(u.depthM > 40, 'độ sâu chữ U phải dương và đủ sâu');

const holed = {
  type: 'Polygon',
  coordinates: [
    ring([[107.5, 16.5], [107.508, 16.5], [107.508, 16.508], [107.5, 16.508]]),
    ring([[107.503, 16.503], [107.503, 16.505], [107.505, 16.505], [107.505, 16.503]])
  ]
};
const holePt = poleOfInaccessibilityLngLat(holed);
assert.ok(holePt && pointInGeometry(holePt.lng, holePt.lat, holed), 'polylabel không được rơi vào lỗ');

const mpp = metersPerPixel(16.5, 16);
const wide = 24;
const deep = (wide * mpp) / 2 + 5;
const shallow = (wide * mpp) / 2 - 8;
const project = (lat, lng) => ({ x: (lng - 107.5) * 200000, y: (16.5 - lat) * 200000 });
const measure = () => wide;
const view = { south: 16.4, north: 16.6, west: 107.4, east: 107.6 };
const labels = [
  { ma: 'ONT', lat: 16.50, lng: 107.50, depthM: deep },
  { ma: 'LUA', lat: 16.50, lng: 107.50005, depthM: deep + 40 },
  { ma: 'TMD', lat: 16.52, lng: 107.52, depthM: deep },
  { ma: 'SKN', lat: 16.51, lng: 107.51, depthM: shallow }
];
assert.equal(placeQh756Labels(labels, { zoom: 14, view, project, measure }).length, 0);
const at16 = placeQh756Labels(labels, { zoom: 16, view, project, measure });
const codes = at16.map((p) => p.ma).sort();
assert.deepEqual(codes, ['LUA', 'TMD'], 'lô nhỏ bị bỏ; hai nhãn sát nhau chỉ giữ lô sâu hơn');
assert.ok(at16.every((p) => p.ma === p.ma.toUpperCase()));
const px = 200000;
const leftOf = placeQh756Labels([
  { ma: 'ODT', lat: 16.5, lng: 107.5, depthM: deep + 20 },
  { ma: 'NTD', lat: 16.5, lng: 107.5 - 18 / px, depthM: deep }
], { zoom: 16, view, project, measure });
assert.deepEqual(leftOf.map((p) => p.ma), ['ODT'], 'nhãn bên trái không được đè lên nhãn đã vẽ');
const roads = placeQh756Labels([
  { ma: 'DGT', lat: 16.55, lng: 107.55, depthM: QH756_ROAD_MIN_DEPTH_M - 10 },
  { ma: 'DGT', lat: 16.56, lng: 107.56, depthM: QH756_ROAD_MIN_DEPTH_M + 30 }
], { zoom: 18, view, project, measure });
assert.deepEqual(roads.map((p) => p.ma), ['DGT']);
assert.equal(roads.length, 1);

const doc = JSON.parse(fs.readFileSync(new URL('../public/data/qh756/labels.json', import.meta.url), 'utf8'));
assert.equal(doc.z, QH756_LABEL_MIN_ZOOM);
assert.ok(doc.codes.length >= 15);
const decoded = decodeQh756Labels(doc);
assert.ok(decoded.length >= 6000, `số nhãn ${decoded.length}`);
assert.ok(fs.statSync(new URL('../public/data/qh756/labels.json', import.meta.url)).size < 1_500_000);
const fc = JSON.parse(fs.readFileSync(new URL('../public/data/qh756/sdd.json', import.meta.url), 'utf8'));
const feats = fc.features || [];
assert.ok(decoded.length <= feats.length);
const mismatches = countLabelMismatches(decoded, feats);
assert.equal(mismatches, 0);
const thinRoads = decoded.filter((lb) => lb.ma === 'DGT' && lb.depthM < QH756_ROAD_MIN_DEPTH_M);
assert.equal(thinRoads.length, 0);

console.log(JSON.stringify({ ok: true, labels: decoded.length, mismatches, minZoom: QH756_LABEL_MIN_ZOOM }));
