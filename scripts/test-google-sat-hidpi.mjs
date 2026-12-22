#!/usr/bin/env node
/** Google sat/labels HiDPI: scale=2, maxzoom 21, SHELL_V đồng bộ. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  GOOGLE_RASTER_TILE_SIZE,
  GOOGLE_SAT_MAX_ZOOM,
  GOOGLE_SAT_TILE_URLS,
  googleSatTileZoom
} from '../public/js/maplibre/googleRasterTiles.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

assert.equal(GOOGLE_RASTER_TILE_SIZE, 256);
assert.equal(GOOGLE_SAT_MAX_ZOOM, 21);
assert.ok(GOOGLE_SAT_TILE_URLS.length === 4);
assert.ok(GOOGLE_SAT_TILE_URLS.every((u) => u.includes('&scale=2')));
assert.equal(googleSatTileZoom(22), 21, 'googleSatTileZoom(22) clamp → 21');

const gl = read('public/js/maplibre/basemapGl.js');
const labelTiles = gl.match(/https:\/\/mt\d\.google\.com\/vt\/lyrs=h[^']*/g) || [];
assert.equal(labelTiles.length, 4, 'LABEL_TILES: 4 URL');
assert.ok(labelTiles.every((u) => u.includes('&scale=2')), 'LABEL_TILES có scale=2');

assert.match(gl, /ensureSatSource[\s\S]*?maxzoom:\s*GOOGLE_SAT_MAX_ZOOM/, 'basemap-sat maxzoom');
assert.match(gl, /ensureLabelsSource[\s\S]*?maxzoom:\s*GOOGLE_SAT_MAX_ZOOM/, 'basemap-labels maxzoom');

const style = read('public/js/maplibre/style.js');
assert.match(style, /GOOGLE_SAT_MAX_ZOOM/);
assert.match(
  style,
  /'basemap-sat':\s*\{[\s\S]*?maxzoom:\s*GOOGLE_SAT_MAX_ZOOM/,
  'style.js basemap-sat maxzoom'
);

const lf = read('public/js/basemap.js');
assert.match(lf, /lyrs=s[^']*&scale=2/);
assert.match(lf, /lyrs=h[^']*&scale=2/);
assert.match(lf, /google:[\s\S]*?maxNativeZoom:\s*21/);
assert.match(lf, /LABELS\s*=\s*\{[\s\S]*?maxNativeZoom:\s*21/);
assert.match(lf, /MAP_MAX_ZOOM\s*=\s*22/);

const shellRe = /^2026\d{4}[a-z]+$/;
const v = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)[1];
assert.match(v, shellRe, 'SHELL_V dạng 2026…');
assert.ok(read('public/sw.js').includes(`SHELL_V = '${v}'`), 'sw.js khớp SHELL_V');
const htmlHits = read('public/index.html').match(new RegExp(v, 'g')) || [];
assert.equal(htmlHits.length, 3, 'index.html 3 chỗ SHELL_V');

console.log('ok test-google-sat-hidpi');
