#!/usr/bin/env node
/** CB-125: googleSatTileZoom / GOOGLE_RASTER_TILE_SIZE. */
import assert from 'node:assert/strict';
import { GOOGLE_RASTER_TILE_SIZE, googleSatTileZoom } from '../public/js/maplibre/googleRasterTiles.js';

assert.equal(GOOGLE_RASTER_TILE_SIZE, 256, 'giữ 256 để khớp Leaflet cùng khung');
assert.equal(googleSatTileZoom(12.01), 13);
assert.equal(googleSatTileZoom(13.18), 14);
assert.equal(googleSatTileZoom(15), 16);
assert.equal(googleSatTileZoom(12.01, { zMax: 12 }), 12, 'clamp zMax');
assert.equal(googleSatTileZoom(-1, { zMin: 0 }), 0);
console.log('ok test-google-raster-tiles');
