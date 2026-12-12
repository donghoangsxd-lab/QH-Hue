import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const planning = read('public/js/maplibre/planning.js');
assert.match(planning, /QHC_10000_PATTERN_ZOOM\s*=\s*15/);
assert.match(planning, /patternZoomForSlug/);
assert.match(planning, /slug === 'qhc_10000' \? QHC_10000_PATTERN_ZOOM : TT16_PATTERN_ZOOM/);

const qhct = read('public/js/maplibre/manifestPlans.js');
assert.match(qhct, /key: 'qhct_500'[\s\S]*?minzoom: 11/);
assert.doesNotMatch(
  planning.match(/function patternZoomForSlug[\s\S]{0,120}/)?.[0] || '',
  /qhct_500/
);

console.log('test-qhc10-pattern-zoom: ok');