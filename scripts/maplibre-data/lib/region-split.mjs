import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.mjs';

/**
 * Tách Bắc / Nam sông Hương.
 * Ưu tiên polyline gần đúng theo hành lang sông (gba/river-corridor); fallback vĩ độ 16.47.
 */
function loadDividerLat() {
  const p = path.join(ROOT, 'public', 'data', 'gba', 'river-corridor.json');
  try {
    const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
    const geom = doc.features?.[0]?.geometry;
    let minY = Infinity;
    let maxY = -Infinity;
    const walk = (c) => {
      if (!Array.isArray(c)) return;
      if (typeof c[0] === 'number') {
        const y = c[1];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        return;
      }
      c.forEach(walk);
    };
    if (geom) walk(geom.coordinates);
    if (Number.isFinite(minY) && Number.isFinite(maxY)) return (minY + maxY) / 2;
  } catch {
    /* fallback */
  }
  return 16.47;
}

const DIV_LAT = loadDividerLat();

export function featureCentroidLat(feature) {
  const g = feature?.geometry;
  if (!g) return null;
  let sx = 0;
  let sy = 0;
  let n = 0;
  const walk = (c) => {
    if (!Array.isArray(c)) return;
    if (typeof c[0] === 'number') {
      sx += c[0];
      sy += c[1];
      n += 1;
      return;
    }
    c.forEach(walk);
  };
  walk(g.coordinates);
  if (!n) return null;
  return sy / n;
}

export function regionOfFeature(feature) {
  const lat = featureCentroidLat(feature);
  if (lat == null) return 'unknown';
  return lat >= DIV_LAT ? 'bac_song_huong' : 'nam_song_huong';
}

export function splitByRegion(features) {
  const bac = [];
  const nam = [];
  const unknown = [];
  for (const f of features) {
    const r = regionOfFeature(f);
    if (r === 'bac_song_huong') bac.push(f);
    else if (r === 'nam_song_huong') nam.push(f);
    else unknown.push(f);
  }
  return { bac, nam, unknown, dividerLat: DIV_LAT };
}

export { DIV_LAT as SONG_HUONG_DIVIDER_LAT };
