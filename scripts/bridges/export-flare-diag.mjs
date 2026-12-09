#!/usr/bin/env node
/**
 * Xuất SVG + PNG hình học 4 móc Phú Xuân (không nền vệ tinh) để soi «] l [».
 *   node scripts/bridges/export-flare-diag.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PNG } from 'pngjs';
import * as turf from '@turf/turf';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/screenshots/maplibre-bridges');
const ART = path.join(root, 'artifacts', 'bridges');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ART, { recursive: true });

const ID = 'cau_d7d558c311b3ca17'; // Phú Xuân
const body = JSON.parse(fs.readFileSync(path.join(root, 'public/data/bridges/bridges.geojson'), 'utf8'));
const sides = JSON.parse(fs.readFileSync(path.join(root, 'public/data/bridges/bridges-sides.geojson'), 'utf8'));
const flare = JSON.parse(fs.readFileSync(path.join(root, 'public/data/bridges/bridges-flare.geojson'), 'utf8'));

const b = body.features.find((f) => f.properties.bridge_id === ID);
const ss = sides.features.filter((f) => f.properties.bridge_id === ID);
const ff = flare.features.filter((f) => f.properties.bridge_id === ID);
if (!b || ss.length < 2 || ff.length < 4) {
  throw new Error(`Thiếu geometry Phú Xuân body=${!!b} sides=${ss.length} flares=${ff.length}`);
}

const origin = b.geometry.coordinates[0];
const brg = turf.bearing(
  turf.point(b.geometry.coordinates[0]),
  turf.point(b.geometry.coordinates[b.geometry.coordinates.length - 1])
);

function toLocal(pt) {
  const dist = turf.distance(turf.point(origin), turf.point(pt), { units: 'meters' });
  const bearing = turf.bearing(turf.point(origin), turf.point(pt));
  const r = (bearing * Math.PI) / 180;
  const e = dist * Math.sin(r);
  const n = dist * Math.cos(r);
  const rot = (-brg * Math.PI) / 180;
  // align +x along bridge
  const x = e * Math.cos(rot) - n * Math.sin(rot);
  const y = e * Math.sin(rot) + n * Math.cos(rot);
  // Fix rotation to proper along/left:
  const along = e * Math.sin((brg * Math.PI) / 180) + n * Math.cos((brg * Math.PI) / 180);
  const left = -e * Math.cos((brg * Math.PI) / 180) + n * Math.sin((brg * Math.PI) / 180);
  return { x: along, y: left, _unused: { x, y } };
}

const lines = [];
lines.push({ role: 'center', pts: b.geometry.coordinates.map(toLocal) });
for (const s of ss) {
  lines.push({ role: `side-${s.properties.side}`, pts: s.geometry.coordinates.map(toLocal) });
}
for (const f of ff) {
  lines.push({ role: `flare-${f.properties.side}`, pts: f.geometry.coordinates.map(toLocal) });
}

let minX = Infinity;
let minY = Infinity;
let maxX = -Infinity;
let maxY = -Infinity;
for (const L of lines) {
  for (const p of L.pts) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
}
const pad = 20;
minX -= pad;
maxX += pad;
minY -= pad;
maxY += pad;
const spanX = maxX - minX;
const spanY = maxY - minY;

const W = 1000;
const H = Math.max(280, Math.round((W * spanY) / spanX));
const sx = (p) => ((p.x - minX) / spanX) * (W - 1);
const sy = (p) => (1 - (p.y - minY) / spanY) * (H - 1);

// —— SVG ——
const svgParts = [
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
  `<rect width="100%" height="100%" fill="#0b1220"/>`,
  `<text x="16" y="28" fill="#9fb3c8" font-family="Segoe UI,sans-serif" font-size="16">Phú Xuân — 4 móc «] l [» (metric, không nền)</text>`
];
function poly(pts, stroke, width) {
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p).toFixed(1)},${sy(p).toFixed(1)}`).join(' ');
  svgParts.push(`<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`);
}
for (const L of lines) {
  if (L.role === 'center') poly(L.pts, '#4fd1c5', 2);
  else if (L.role.startsWith('side')) poly(L.pts, '#ffffff', 4);
  else poly(L.pts, '#f6e05e', 6);
}
// Annotate flare tips
for (const L of lines.filter((x) => x.role.startsWith('flare'))) {
  const tip = L.pts[L.pts.length - 1];
  svgParts.push(`<circle cx="${sx(tip).toFixed(1)}" cy="${sy(tip).toFixed(1)}" r="5" fill="#f6e05e"/>`);
}
svgParts.push('</svg>');
const svg = `${svgParts.join('\n')}\n`;
fs.writeFileSync(path.join(OUT, 'phu-xuan-flares-diag.svg'), svg);
fs.writeFileSync(path.join(ART, 'phu-xuan-flares-diag.svg'), svg);

// —— PNG ——
const png = new PNG({ width: W, height: H });
for (let i = 0; i < W * H; i += 1) {
  png.data[i * 4] = 11;
  png.data[i * 4 + 1] = 18;
  png.data[i * 4 + 2] = 32;
  png.data[i * 4 + 3] = 255;
}
function setPx(x, y, r, g, b) {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
  const i = (yi * W + xi) << 2;
  png.data[i] = r;
  png.data[i + 1] = g;
  png.data[i + 2] = b;
  png.data[i + 3] = 255;
}
function stroke(pts, r, g, b, thick) {
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const c = pts[i + 1];
    const x0 = sx(a);
    const y0 = sy(a);
    const x1 = sx(c);
    const y1 = sy(c);
    const n = Math.max(Math.hypot(x1 - x0, y1 - y0), 1);
    for (let k = 0; k <= n; k += 1) {
      const t = k / n;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      for (let dx = -thick; dx <= thick; dx += 1) {
        for (let dy = -thick; dy <= thick; dy += 1) setPx(x + dx, y + dy, r, g, b);
      }
    }
  }
}
for (const L of lines) {
  if (L.role === 'center') stroke(L.pts, 79, 209, 197, 1);
  else if (L.role.startsWith('side')) stroke(L.pts, 255, 255, 255, 2);
  else stroke(L.pts, 246, 224, 94, 3);
}

const pngBuf = PNG.sync.write(png);
fs.writeFileSync(path.join(OUT, 'phu-xuan-flares-diag.png'), pngBuf);
fs.writeFileSync(path.join(ART, 'phu-xuan-flares-diag.png'), pngBuf);

// Stats for console
const start = b.geometry.coordinates[0];
const end = b.geometry.coordinates[b.geometry.coordinates.length - 1];
const groups = { START: [], END: [] };
for (const f of ff) {
  const [a, h] = f.geometry.coordinates;
  const label = turf.distance(turf.point(a), turf.point(start), { units: 'meters' })
    < turf.distance(turf.point(a), turf.point(end), { units: 'meters' }) ? 'START' : 'END';
  const brgF = turf.bearing(turf.point(a), turf.point(h));
  const lenF = turf.distance(turf.point(a), turf.point(h), { units: 'meters' });
  groups[label].push({ side: f.properties.side, brg: brgF, len: lenF });
}
console.log(JSON.stringify({
  ok: true,
  ten: b.properties.ten,
  dai_m: b.properties.dai_m,
  span_how: b.properties.span_how,
  d: b.properties.nua_be_rong_m,
  flares: groups,
  out: ['phu-xuan-flares-diag.svg', 'phu-xuan-flares-diag.png']
}, null, 2));
