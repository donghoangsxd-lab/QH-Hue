#!/usr/bin/env node
/**
 * cad-vn2000: xuất DXF qua sketchItemsToVn2000 — lon0 = 107°, không 108°.
 *   node scripts/maplibre-tools/test-cad-vn2000.mjs
 */
import assert from 'node:assert/strict';
import { createGeoClient } from '../../public/js/workers/geo.js';
import {
  buildDxfFromVn2000,
  buildKml,
  toSketchItems
} from '../../public/js/maplibre/tools/exportCad.js';
import { CRS_PRESETS } from '../../public/js/workers/lib/vn2000.js';

const geo = createGeoClient({ forceInline: true });

const items = toSketchItems([
  {
    tool: 'polyline',
    color: '#22d3ee',
    pts: [
      { lat: 16.463, lng: 107.59 },
      { lat: 16.464, lng: 107.591 }
    ]
  },
  {
    tool: 'house',
    color: '#fbbf24',
    pts: [
      { lat: 16.463, lng: 107.59 },
      { lat: 16.463, lng: 107.591 },
      { lat: 16.464, lng: 107.591 },
      { lat: 16.464, lng: 107.59 }
    ]
  }
]);

const packed = await geo.cadExport(items, 'HUE_3');
assert.equal(packed.crs.lon0, 107);
assert.notEqual(packed.crs.lon0, 108);
assert.ok(packed.entities.length >= 2);

const dxf = buildDxfFromVn2000(packed);
assert.match(dxf, /AC1009/);
assert.match(dxf, /PHAC_THAO_/);
assert.match(dxf, /POLYLINE/);
// USERI1 = lon0 * 100 → 10700
assert.match(dxf, /10700/);

const hue745 = await geo.cadExport(items, 'HUE_107_45');
assert.equal(hue745.crs.lon0, 107.75);

assert.throws(() => {
  // resolveCrs throw nếu 108
  geo.sync.sketchItemsToVn2000(items, { lon0: 108, k0: 0.9999 });
}, /108|meridian|kinh/i);

const kml = buildKml(items);
assert.match(kml, /<kml /);
assert.match(kml, /107\.59/);

assert.equal(CRS_PRESETS.HUE_3.lon0, 107);

geo.dispose();
console.log('ok test-cad-vn2000');
