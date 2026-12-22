#!/usr/bin/env node
/** CB-125: googleSatTileZoom / GOOGLE_RASTER_TILE_SIZE / HiDPI scale=2. */
import assert from 'node:assert/strict';
import {
  GOOGLE_RASTER_TILE_SIZE,
  GOOGLE_SAT_MAX_ZOOM,
  GOOGLE_SAT_TILE_URLS,
  googleSatTileZoom
} from '../public/js/maplibre/googleRasterTiles.js';

assert.equal(GOOGLE_RASTER_TILE_SIZE, 256, 'giữ 256 để khớp Leaflet cùng khung');
assert.equal(GOOGLE_SAT_MAX_ZOOM, 21, 'z22&scale=2 → 404');
assert.ok(
  GOOGLE_SAT_TILE_URLS.every((u) => /lyrs=s&x=/.test(u) && /&scale=2/.test(u) && !/hl=/.test(u)),
  'URL sat khớp Leaflet, scale=2, không hl'
);
assert.equal(googleSatTileZoom(12.01), 13);
assert.equal(googleSatTileZoom(13.18), 14);
assert.equal(googleSatTileZoom(15), 16);
assert.equal(googleSatTileZoom(12.01, { zMax: 12 }), 12, 'clamp zMax');
assert.equal(googleSatTileZoom(-1, { zMin: 0 }), 0);
assert.equal(googleSatTileZoom(22), GOOGLE_SAT_MAX_ZOOM, 'mặc định không xin z22');
console.log('ok test-google-raster-tiles');
