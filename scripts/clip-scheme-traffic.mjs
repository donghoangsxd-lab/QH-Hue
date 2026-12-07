// Cắt lớp giao thông theo ranh đồ án (điểm / đường / vùng). Cùng dung sai SCHEME_EDGE_M.
// node scripts/clip-scheme-traffic.mjs --traffic <geojson> --boundary <geojson|ranh-gioi.json> [--out <geojson>]
import fs from 'node:fs';
import path from 'node:path';
import * as turf from '@turf/turf';

globalThis.turf = turf;
const { clipSchemeTraffic, schemeBoundaryOf, clipSentence, SCHEME_EDGE_M } = await import('../public/js/schemeLotClip.js');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : '';
}

function readFeatures(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (data.type === 'FeatureCollection') return data.features || [];
  if (data.type === 'Feature') return [data];
  if (data.boundary) return [{ type: 'Feature', properties: {}, geometry: data.boundary }];
  throw new Error(`Không đọc được GeoJSON: ${file}`);
}

const trafficFile = arg('--traffic');
const boundaryFile = arg('--boundary');
const outFile = arg('--out');
if (!trafficFile || !boundaryFile) {
  console.error('Cần --traffic và --boundary.');
  process.exit(1);
}

const boundary = schemeBoundaryOf(readFeatures(boundaryFile));
if (!boundary) {
  console.error('Ranh đồ án chưa khép thành vùng. Không cắt.');
  process.exit(1);
}
const clip = clipSchemeTraffic(readFeatures(trafficFile), boundary);
console.log(`${path.basename(trafficFile)}: ${clipSentence(clip.counts)} (edge ${SCHEME_EDGE_M} m)`);
if (!outFile) {
  console.log('Chưa ghi file. Thêm --out để ghi lớp đã cắt.');
  process.exit(0);
}
fs.writeFileSync(outFile, JSON.stringify({ type: 'FeatureCollection', features: clip.features }));
console.log(`Đã ghi ${outFile}: giữ ${clip.counts.giu}, cắt ${clip.counts.cat}, bỏ ${clip.counts.bo}.`);
