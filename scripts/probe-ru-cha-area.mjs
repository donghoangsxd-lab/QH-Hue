// Probe Rú Chá: diện tích theo layer → TT16 → màu/opacity. Không in geometry.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';
import { landPatternKey, landParcelStyle, TT16_STYLES, LOT_FILL_FULL } from '../public/js/tt16Symbols.js';
import { parcelsFromCollection } from '../public/js/linkedLots.js';
import { QHCT_TILE_INDEX } from '../public/js/qhctTileIndex.js';

globalThis.window = globalThis.window || {
  dispatchEvent() {},
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
};

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const slug = 'qhct-trong-rung-ngap-man-ru-cha-c09cda81';
const src = path.join(repo, 'data/chuyen-nganh', slug, 'sdd/quy-hoach/chuc-nang-su-dung-dat-a.geojson');
const ranhPath = path.join(repo, 'data/chuyen-nganh', slug, 'sdd/quy-hoach/ranh-gioi-quy-hoach-a.geojson');

function hexLum(hex) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function nearWhiteGray(hex, alpha) {
  const lum = hexLum(hex);
  if (lum == null) return true;
  if (alpha != null && alpha < 0.15) return true;
  // xám nhạt / trắng: độ sáng cao và bão hòa thấp
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return lum > 0.72;
  const r = parseInt(m[1].slice(0, 2), 16);
  const g = parseInt(m[1].slice(2, 4), 16);
  const b = parseInt(m[1].slice(4, 6), 16);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max === 0 ? 0 : (max - min) / max;
  return lum > 0.55 && sat < 0.18;
}

const doc = JSON.parse(fs.readFileSync(src, 'utf8'));
const parcels = parcelsFromCollection(doc, 'QH');
const rows = [];
let total = 0;
let badArea = 0;
const byLayer = new Map();

for (const p of parcels) {
  let area = 0;
  try { area = turf.area(turf.feature(p.geometry)); } catch { area = 0; }
  if (!(area > 0)) continue;
  const key = landPatternKey(p.layer, p.name || '');
  const style = landParcelStyle(p.layer, { detailed: true, phase: 'QH', name: p.name || '' });
  const fill = typeof style.fillColor === 'string' ? style.fillColor : (style.color || '');
  const alpha = Number.isFinite(style.fillOpacity) ? style.fillOpacity : LOT_FILL_FULL;
  const missing = !key || !TT16_STYLES[key];
  const pale = nearWhiteGray(fill, alpha) || style.fill === false || alpha < 0.15;
  const bad = missing || pale;
  total += area;
  if (bad) badArea += area;
  const sig = `${p.layer} | ${key || '(none)'} | ${fill} a=${alpha.toFixed(2)} | stroke=${style.stroke !== false} w=${style.weight}`;
  if (!byLayer.has(sig)) byLayer.set(sig, { area: 0, n: 0, bad, layer: p.layer, key, fill, alpha });
  const row = byLayer.get(sig);
  row.area += area;
  row.n += 1;
  rows.push({ layer: p.layer, key, fill, alpha, area, bad });
}

const ranked = [...byLayer.values()].sort((a, b) => b.area - a.area);
console.log(JSON.stringify({
  slug,
  lots: parcels.length,
  totalHa: +(total / 10000).toFixed(3),
  badHa: +(badArea / 10000).toFixed(3),
  badAreaPct: total ? +((100 * badArea) / total).toFixed(2) : 0,
  topByArea: ranked.slice(0, 20).map((r) => ({
    layer: r.layer,
    key: r.key || '(none)',
    fill: r.fill,
    alpha: +r.alpha.toFixed(2),
    bad: r.bad,
    n: r.n,
    ha: +(r.area / 10000).toFixed(3),
    pct: +((100 * r.area) / total).toFixed(2)
  }))
}, null, 2));

// Nước ngoài ranh
let ranh = null;
try {
  const rd = JSON.parse(fs.readFileSync(ranhPath, 'utf8'));
  const feats = (rd.features || []).filter((f) => f?.geometry && /Polygon/.test(f.geometry.type));
  if (feats.length === 1) ranh = feats[0];
  else if (feats.length > 1) ranh = turf.featureCollection(feats);
} catch { /* */ }

const waterOutside = [];
if (ranh) {
  const bound = ranh.type === 'FeatureCollection' ? turf.combine(ranh).features[0] : ranh;
  for (const p of parcels) {
    const key = landPatternKey(p.layer, p.name || '');
    if (key !== 'HO' && key !== 'SS' && key !== 'MNB') continue;
    let feat;
    try { feat = turf.feature(p.geometry); } catch { continue; }
    let outside = 0;
    try {
      const clipped = turf.difference(feat, bound);
      if (clipped) outside = turf.area(clipped);
    } catch {
      try {
        if (!turf.booleanWithin(turf.centroid(feat), bound)) outside = turf.area(feat);
      } catch { /* */ }
    }
    if (outside > 1) {
      waterOutside.push({
        layer: p.layer,
        outsideHa: +(outside / 10000).toFixed(4),
        totalHa: +(turf.area(feat) / 10000).toFixed(4)
      });
    }
  }
}
console.log(JSON.stringify({
  waterOutsideCount: waterOutside.length,
  waterOutsideHa: +(waterOutside.reduce((s, r) => s + r.outsideHa, 0)).toFixed(4),
  waterOutside: waterOutside.slice(0, 15)
}, null, 2));

const row = QHCT_TILE_INDEX.find((s) => s.slug === slug);
console.log(JSON.stringify({ bbox: row?.bbox || null }, null, 2));
