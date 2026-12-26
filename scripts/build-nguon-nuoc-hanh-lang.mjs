// Lớp tĩnh hành lang bảo vệ nguồn nước từ cache gisHue mapid 21824.
// Nét «Hành lang» là mép bờ; phạm vi mét đo vào phía đất, phía đối diện bờ kia.
// Chạy: node scripts/build-nguon-nuoc-hanh-lang.mjs
// Không simplify. Không ghi catalog đồ án.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

const require = createRequire(import.meta.url);
const { parseWkt } = require('./gserver-to-shp.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'gishue', '21824');
const OUT = path.join(ROOT, 'public', 'data', 'nguon-nuoc');

const KEEP = [
  'madoituong', 'malienket', 'tensong', 'kihieudoansong', 'bo',
  'phamvi', 'chucnang', 'ghichu', 'chieudai', 'mahcxa'
];

function readRows(name) {
  const file = path.join(CACHE, name);
  if (!fs.existsSync(file)) throw new Error(`Thiếu cache ${file}. Chạy dry-run mapid 21824 trước.`);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  return doc.rows || [];
}

function propsOf(row) {
  const props = {};
  for (const key of KEEP) {
    if (row[key] == null || row[key] === '') continue;
    props[key] = row[key];
  }
  const width = Number(String(row.phamvi || '').replace(',', '.'));
  if (Number.isFinite(width) && width > 0) props.rongM = width;
  return props;
}

function geomOf(row) {
  const raw = row.geom || row.s_geo;
  if (!raw) return null;
  try {
    const parsed = parseWkt(String(raw));
    if (!parsed) return null;
    if (parsed.type === 'POINT' && parsed.xy) return { type: 'Point', coordinates: parsed.xy };
    if (parsed.type === 'LINESTRING' && parsed.parts?.[0]?.length >= 2) {
      return { type: 'LineString', coordinates: parsed.parts[0] };
    }
    if (parsed.type === 'MULTILINESTRING' && parsed.parts?.length) {
      return { type: 'MultiLineString', coordinates: parsed.parts.filter((part) => part.length >= 2) };
    }
    return null;
  } catch {
    return null;
  }
}

function lineFeatures(rows) {
  const out = [];
  let bad = 0;
  for (const row of rows) {
    const geometry = geomOf(row);
    if (!geometry) {
      bad += 1;
      continue;
    }
    const parts = geometry.type === 'LineString'
      ? [geometry]
      : geometry.type === 'MultiLineString'
        ? geometry.coordinates.map((coordinates) => ({ type: 'LineString', coordinates }))
        : [];
    if (!parts.length) {
      bad += 1;
      continue;
    }
    for (const part of parts) {
      if (!part.coordinates || part.coordinates.length < 2) {
        bad += 1;
        continue;
      }
      const feat = { type: 'Feature', properties: propsOf(row), geometry: part };
      if (turf.length(feat, { units: 'meters' }) < 1) {
        bad += 1;
        continue;
      }
      out.push(feat);
    }
  }
  return { features: out, bad };
}

function pointFeatures(rows) {
  const out = [];
  let bad = 0;
  for (const row of rows) {
    const geometry = geomOf(row);
    if (!geometry || geometry.type !== 'Point') {
      bad += 1;
      continue;
    }
    out.push({ type: 'Feature', properties: propsOf(row), geometry });
  }
  return { features: out, bad };
}

function midOf(feat) {
  const coords = feat.geometry.coordinates;
  return coords[Math.floor(coords.length / 2)];
}

function nearestOpposite(feat, banks) {
  const river = feat.properties.tensong;
  const side = feat.properties.bo;
  const mid = midOf(feat);
  let best = null;
  let bestD = Infinity;
  for (const other of banks) {
    if (other.properties.tensong !== river || other.properties.bo === side) continue;
    const d = turf.pointToLineDistance(turf.point(mid), other, { units: 'meters' });
    if (d < bestD) {
      bestD = d;
      best = other;
    }
  }
  if (!best || bestD > 2000) return null;
  return { line: best, dist: bestD };
}

function offsetLine(feat, meters) {
  try {
    const shifted = turf.lineOffset(feat, meters, { units: 'meters' });
    if (shifted?.geometry?.type === 'LineString' && shifted.geometry.coordinates.length >= 2) return shifted;
  } catch {
    return null;
  }
  return null;
}

function stripPolygon(bank, offset) {
  const a = bank.geometry.coordinates;
  const b = offset.geometry.coordinates.slice().reverse();
  const ring = a.concat(b);
  if (ring.length < 4) return null;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first.slice());
  try {
    const poly = turf.polygon([ring]);
    const clean = turf.unkinkPolygon(poly);
    const piece = clean.features?.[0] || poly;
    if (!piece?.geometry) return null;
    if (turf.area(piece) < 1) return null;
    return piece;
  } catch {
    return null;
  }
}

function corridorPolygons(banks) {
  const out = [];
  let skipped = 0;
  let noSide = 0;
  for (const bank of banks) {
    const width = Number(bank.properties.rongM);
    if (!(width > 0)) {
      skipped += 1;
      continue;
    }
    const opposite = nearestOpposite(bank, banks);
    const left = offsetLine(bank, width);
    const right = offsetLine(bank, -width);
    let chosen = null;
    if (opposite && left && right) {
      const midOpp = opposite.line;
      const dL = turf.pointToLineDistance(turf.point(midOf(left)), midOpp, { units: 'meters' });
      const dR = turf.pointToLineDistance(turf.point(midOf(right)), midOpp, { units: 'meters' });
      chosen = dL >= dR ? left : right;
    } else if (left || right) {
      // Không có bờ đối diện gần: giữ cả hai phía, ghi chú để không coi là mép nước một phía.
      noSide += 1;
      const buf = turf.buffer(bank, width, { units: 'meters', steps: 4 });
      if (buf) {
        buf.properties = { ...bank.properties, phia: 'hai-phia' };
        out.push(buf);
      } else skipped += 1;
      continue;
    }
    const poly = chosen ? stripPolygon(bank, chosen) : null;
    if (!poly) {
      skipped += 1;
      continue;
    }
    poly.properties = { ...bank.properties, phia: 'dat' };
    out.push(poly);
  }
  return { features: out, skipped, noSide };
}

function writeFc(name, features) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, `${JSON.stringify({ type: 'FeatureCollection', features })}\n`);
  const kb = Math.round(fs.statSync(file).size / 1024);
  console.log(`${name}: ${features.length} doi tuong, ${kb} KB`);
}

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const banks = lineFeatures(readRows('HanhLangBaoVeNguonNuoc.json'));
  const shores = lineFeatures(readRows('TuyenBoBoiXoiSatLoSuyThoaiONhiem.json'));
  const marks = pointFeatures(readRows('DiemMocHanhLangBaoVeNguonNuoc.json'));
  const zones = corridorPolygons(banks.features);
  writeFc('bo-hanh-lang.geojson', banks.features);
  writeFc('bo-sat-lo.geojson', shores.features);
  writeFc('moc.geojson', marks.features);
  writeFc('hanh-lang-vung.geojson', zones.features);
  console.log(`bo loi ${banks.bad}, sat lo loi ${shores.bad}, moc loi ${marks.bad}`);
  console.log(`vung bo qua ${zones.skipped}, vung hai phia ${zones.noSide}`);
}

main();
