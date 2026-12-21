#!/usr/bin/env node
/**
 * Viền lô QHC 1/10.000: line-width interpolate phải có mốc zoom tăng nghiêm ngặt cho mọi plan,
 * nếu không MapLibre từ chối gắn lớp plan-<slug>-line (mất ranh lô QHC 1/10.000, patZ=15).
 * node scripts/test-qhc10-outline-line.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'public/js/maplibre/planning.js'), 'utf8').replace(/\r\n/g, '\n');

// Lớp line dùng helper, không còn mảng nội tuyến có mốc 15.5 cố định.
assert.match(src, /'line-width': outlineLineWidthExpr\(minz, patZ\)/);

const { outlineLineWidthExpr, QHC_10000_PATTERN_ZOOM } = await import(
  pathToFileURL(path.join(root, 'public/js/maplibre/planning.js')).href
);
const { TT16_PATTERN_ZOOM } = await import(pathToFileURL(path.join(root, 'public/js/tt16Symbols.js')).href);

function ascending(expr) {
  const stops = expr.slice(3).filter((_, i) => i % 2 === 0);
  for (let i = 1; i < stops.length; i++) if (!(stops[i] > stops[i - 1])) return false;
  return true;
}

// qhc_10000: minzoom 8, patZ 15
const q10 = outlineLineWidthExpr(8, QHC_10000_PATTERN_ZOOM);
assert.ok(ascending(q10), 'qhc_10000 line-width phải tăng nghiêm ngặt: ' + JSON.stringify(q10));
assert.deepEqual(q10, ['interpolate', ['linear'], ['zoom'], 8, 0.5, 14.99, 0.6, 15, 1.5, 17, 1.85, 18, 2]);

// QHPK/QHCT (patZ 16): giữ nguyên biểu thức cũ
for (const minz of [11, 13, 14]) {
  assert.deepEqual(
    outlineLineWidthExpr(minz, TT16_PATTERN_ZOOM),
    ['interpolate', ['linear'], ['zoom'], Math.min(minz, 13), 0.5, 15.5, 0.5, 15.99, 0.6, 16, 1.5, 17, 1.85, 18, 2]
  );
}
// Mọi minzoom hợp lệ
for (let minz = 0; minz <= 16; minz++) {
  for (const patZ of [15, 16]) assert.ok(ascending(outlineLineWidthExpr(minz, patZ)), `minz ${minz} patZ ${patZ}`);
}
console.log('test-qhc10-outline-line: ok');
