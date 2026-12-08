#!/usr/bin/env node
/**
 * Đường OSM roads/v2 (định dạng gói của wardRoads.packNetworkParts) → roads.<hash>.pmtiles (layer `roads`, đường).
 *
 *   node scripts/maplibre-data/fetch-layer-sources.mjs --only roads
 *   node scripts/maplibre-data/build-roads.mjs --out /workspace/qh-build-out/layers
 *
 * net_<phường>_<i>.json = { ways: [[osmId, cầu?1:0, [nút…], [lat, lon, …], nhómVẽ?], …] } (nhóm vắng = bản lưu cũ → 'unknown').
 * custom.json = tuyến Admin vẽ thêm { id, g, name, flat, len }.
 * Thuộc tính: id (chuỗi r<osmId> | c_<id>, promoteId), g (0..3 | 9 = chưa phân nhóm), nhom (kiet|main|named|bike|unknown),
 *   cau (1 nếu cầu), w / wr (độ rộng nền / tới được của app), ord (thứ tự vẽ), ten (chỉ tuyến custom), nguon ('custom').
 * Một way nằm ở nhiều phường (khung bao chồng) → chỉ giữ 1 lần theo id. main-overview.json bị BỎ (bản rút gọn của nhóm 1, chỉ máy chủ dùng).
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ensureDir, parseArgs, relPosix } from './lib/paths.mjs';
import { runTippecanoe } from './lib/tippecanoe-run.mjs';
import { ROAD_GROUPS, ROADS_TIPPECANOE } from './lib/schema.mjs';
import { SRC_DIR } from './fetch-layer-sources.mjs';

const args = parseArgs();
const outDir = path.resolve(String(args.out || path.join(ROOT, '.cache', 'maplibre-data', 'layers')));
const tmpDir = path.join(outDir, '.tmp');
const src = path.join(SRC_DIR, 'roads-v2');
ensureDir(tmpDir);

const feature = (id, gkey, coords, extra) => {
  const g = ROAD_GROUPS[gkey] || ROAD_GROUPS.unknown;
  return {
    type: 'Feature',
    tippecanoe: { layer: ROADS_TIPPECANOE.layer, minzoom: g.minzoom },
    properties: { id, g: ROAD_GROUPS[gkey] ? Number(gkey) : 9, nhom: g.key, w: g.w, wr: g.wr, ord: g.ord, ...extra },
    geometry: { type: 'LineString', coordinates: coords }
  };
};
const flatToCoords = (flat) => { const c = []; for (let i = 0; i + 1 < flat.length; i += 2) c.push([flat[i + 1], flat[i]]); return c; };

const seen = new Set();
const stat = { files: 0, ways: 0, dup: 0, byGroup: {}, bridges: 0, custom: 0 };
const nd = path.join(tmpDir, 'roads.ndjson');
const fo = fs.openSync(nd, 'w');
for (const f of fs.readdirSync(src).filter((n) => /^net_.*\.json$/.test(n)).sort()) {
  const doc = JSON.parse(fs.readFileSync(path.join(src, f), 'utf8'));
  stat.files += 1;
  for (const w of doc.ways || []) {
    const [id, bridge, , flat, grp] = w;
    if (seen.has(id)) { stat.dup += 1; continue; }
    seen.add(id);
    const coords = flatToCoords(flat);
    if (coords.length < 2) continue;
    const gk = grp == null ? 'unknown' : String(grp);
    const ft = feature(`r${id}`, gk, coords, bridge ? { cau: 1 } : {});
    stat.byGroup[ft.properties.nhom] = (stat.byGroup[ft.properties.nhom] || 0) + 1;
    stat.bridges += bridge ? 1 : 0; stat.ways += 1;
    fs.writeSync(fo, `${JSON.stringify(ft)}\n`);
  }
}
const customFile = path.join(src, 'custom.json');
if (fs.existsSync(customFile)) {
  for (const r of JSON.parse(fs.readFileSync(customFile, 'utf8')).roads || []) {
    const coords = flatToCoords(r.flat || []);
    if (coords.length < 2) continue;
    const ft = feature(`c_${r.id}`, String(r.g ?? 'unknown'), coords, { nguon: 'custom', ...(r.name ? { ten: r.name } : {}) });
    stat.byGroup[`${ft.properties.nhom}(custom)`] = (stat.byGroup[`${ft.properties.nhom}(custom)`] || 0) + 1;
    stat.custom += 1; stat.ways += 1;
    fs.writeSync(fo, `${JSON.stringify(ft)}\n`);
  }
}
fs.closeSync(fo);

const r = runTippecanoe({
  name: 'roads', inputs: [nd], outDir, tmpDir,
  args: [`--minimum-zoom=${ROADS_TIPPECANOE.minzoom}`, `--maximum-zoom=${ROADS_TIPPECANOE.maxzoom}`, ...ROADS_TIPPECANOE.extra,
    '--description=Đường OSM TP. Huế (roads/v2): nhóm vẽ g/nhom; promoteId=id']
});
fs.writeFileSync(path.join(outDir, 'roads.tippecanoe.log'), r.log);
fs.unlinkSync(nd);
const rep = { ...stat, file: path.basename(r.file), bytes: r.bytes, mb: +(r.bytes / 1048576).toFixed(2), zooms: [ROADS_TIPPECANOE.minzoom, ROADS_TIPPECANOE.maxzoom], skipped: ['main-overview.json (bản rút gọn nhóm 1, trùng net_*)'] };
fs.writeFileSync(path.join(outDir, 'roads-build.json'), `${JSON.stringify(rep, null, 2)}\n`);
console.log(JSON.stringify({ out: relPosix(path.join(outDir, 'roads-build.json')), ...rep }, null, 2));
