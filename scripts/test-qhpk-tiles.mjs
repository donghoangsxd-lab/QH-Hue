// PMTiles QHPK: cờ lazy mặc định, index, tile, móc vẽ. Không đọc file lô.
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { PMTiles } from 'pmtiles';
import {
  qhpkTilesOn, qhpkTilesLazy, isQhpkTileFile, QHPK_TILE_SCHEMES, QHPK_TILE_SCHEME,
  QHPK_TILE_MIN_Z, QHPK_TILE_DETAIL_Z, qhpkTileLotsDefault, setQhpkTileLots, clearQhpkTileLotsOff,
  qhcTilesOn, qhcTilesLazy, isQhcTileFile, QHC_TILE_SCHEMES, qhcTileLotsDefault, appendMissingQhcSchemes
} from '../public/js/qhpkTiles.js';
import {
  isClipEdge, realRuns, tileBuffer, featsOfRecord, TILE_EXTENT
} from '../public/js/qhpkTileOutline.js';

const require = createRequire(import.meta.url);
const vtMod = require('@mapbox/vector-tile');
const VectorTile = vtMod.VectorTile || vtMod.default?.VectorTile;
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;
const LAYER = 'lots';

assert.equal(qhpkTilesOn(''), true);
assert.equal(qhpkTilesOn('?lotTiles=1'), true);
assert.equal(qhpkTilesOn('?lotTiles=lazy'), true);
assert.equal(qhpkTilesLazy(''), true);
assert.equal(qhpkTilesLazy('?lotTiles=lazy'), true);
assert.equal(qhpkTilesLazy('?lotTiles=1'), false);
assert.equal(QHPK_TILE_MIN_Z, 10);
assert.equal(QHPK_TILE_DETAIL_Z, 13);
assert.equal(qhpkTilesOn('?lotTiles=0'), false);
assert.equal(qhpkTilesLazy('?lotTiles=0'), false);
const sampleName = QHPK_TILE_SCHEMES[0].name;
assert.equal(qhcTilesOn(''), true);
assert.equal(qhcTilesLazy(''), true);
assert.equal(qhcTilesOn('?lotTiles=0'), false);
assert.ok(QHC_TILE_SCHEMES.length >= 11);
assert.ok(QHC_TILE_SCHEMES.some(s => s.center && s.slug === 'qhc-trung-tam' && s.root === 'qhc10-tiles'));
const qhcName = QHC_TILE_SCHEMES.find(s => !s.center).name;
assert.equal(isQhcTileFile(qhcName), true);
assert.equal(isQhpkTileFile(qhcName), false);
assert.equal(qhcTileLotsDefault(qhcName, ''), true);
assert.equal(qhcTileLotsDefault(qhcName, '?lotTiles=0'), false);
assert.match(fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8'), /--qhc/);
assert.match(fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8'), /keepQhParcel/);
assert.match(fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8'), /su-dung-dat\.project\.json/);
assert.doesNotMatch(
  fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8'),
  /roles = \['su-dung-dat', 'hien-trang'\]/
);
{
  const pf = fs.readFileSync('public/js/projectFiles.js', 'utf8');
  assert.match(pf, /ensureQhcHtLots/);
  assert.match(pf, /QHC_STATIC_PACK/);
  assert.match(pf, /tilePaintsQh/);
  assert.match(pf, /loadHtParcels/);
  assert.match(fs.readFileSync('public/js/projectLayer.js', 'utf8'), /ensureQhcHtLots/);
  assert.match(fs.readFileSync('.cursor/skills/geojson-to-pmtiles/SKILL.md', 'utf8'), /ensureQhcHtLots/);
  // Tile QH đang bật vẫn giữ GeoJSON HT (không lọc hết file QHC).
  assert.match(fs.readFileSync('public/js/mapEngine.js', 'utf8'), /keepGeo/);
  assert.match(fs.readFileSync('public/js/mapEngine.js', 'utf8'), /p\.phase === 'HT'/);
  // QH phủ kín (#mapPlan, không chia đôi): vẽ HT+QH lên planMap; vẫn giữ pick compare cho chia đôi.
  const engineSrc = fs.readFileSync('public/js/mapEngine.js', 'utf8');
  assert.match(engineSrc, /compare \? byPhase\(list, phase\) : list/);
  assert.match(engineSrc, /compare && !isSplitOn\(\)/);
  assert.match(fs.readFileSync('public/js/projectFiles.js', 'utf8'), /qhc-xa-huong-huu-cb7f4149/);
}
const withNhat = appendMissingQhcSchemes([
  { tenQH: 'QHC xã Thượng Nhật', slug: 'qhc-xa-thuong-nhat-550f030f' }
]);
assert.equal(withNhat.find(p => p.slug === 'qhc-xa-thuong-nhat-550f030f').pointsOnly, undefined);
assert.equal(withNhat.some(p => p.slug === 'qhc-trung-tam'), false);
assert.ok(withNhat.some(p => p.slug === 'qhc-chan-may-lang-co-a44cfad0' && p.bbox));
assert.equal(appendMissingQhcSchemes(withNhat).filter(p => p.slug === 'qhc-chan-may-lang-co-a44cfad0').length, 1);
assert.equal(appendMissingQhcSchemes([]).some(p => p.tenQH === 'QHC xã Thượng Nhật'), true);
const ranhDoc = JSON.parse(fs.readFileSync('public/data/qhc10-ranh.json', 'utf8'));
for (const slug of [
  'qhc-chan-may-lang-co-a44cfad0',
  'qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3'
]) {
  const row = ranhDoc.schemes.find(s => s.slug === slug);
  assert.ok(row && (row.boundary.type === 'Polygon' || row.boundary.type === 'MultiPolygon'), slug);
}

// QHC tile: mọi scheme trong index phải có file, có lô QH/S*, không còn ph=HT (#240 / đợt 8 QHC xã).
const lat2yQhc = (lat, n) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
};
async function qhcPhaseProbe(slug) {
  const file = path.join('public/data/qhc10-tiles', `${slug}.pmtiles`);
  assert.ok(fs.existsSync(file), `thieu tile ${slug}`);
  const st = fs.statSync(file);
  assert.ok(st.size > 32 && st.size < 25 * 1024 * 1024, slug);
  const buf = fs.readFileSync(file);
  assert.equal(buf.subarray(0, 7).toString('ascii'), 'PMTiles');
  const fd = fs.openSync(file, 'r');
  try {
    const archive = new PMTiles({
      getKey: () => file,
      getBytes: async (offset, length) => {
        const chunk = Buffer.alloc(length);
        fs.readSync(fd, chunk, 0, length, offset);
        return { data: chunk.buffer.slice(chunk.byteOffset, chunk.byteOffset + length) };
      }
    });
    const header = await archive.getHeader();
    let ht = 0;
    let qh = 0;
    const z = Math.max(QHPK_TILE_DETAIL_Z, header.minZoom);
    const n = 2 ** z;
    const x0 = Math.floor(((header.minLon + 180) / 360) * n);
    const x1 = Math.floor(((header.maxLon + 180) / 360) * n);
    const y0 = lat2yQhc(header.maxLat, n);
    const y1 = lat2yQhc(header.minLat, n);
    let tried = 0;
    for (let x = x0; x <= x1 && tried < 48; x += 1) {
      for (let y = y0; y <= y1 && tried < 48; y += 1) {
        tried += 1;
        const tile = await archive.getZxy(z, x, y);
        if (!tile?.data) continue;
        const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i += 1) {
          const ph = String(layer.feature(i).properties?.ph || '');
          if (ph === 'HT') ht += 1;
          else if (ph === 'QH' || /^S[012]$/.test(ph)) qh += 1;
        }
      }
    }
    return { slug, ht, qh };
  } finally {
    fs.closeSync(fd);
  }
}
const qhcBatch = [
  'qhc-xa-thuong-nhat-550f030f',
  'qhc-xa-quang-an-70f4db91',
  'qhc-xa-vinh-xuan-d8903193',
  'qhc-xa-thuong-lo-2f562f5b',
  'qhc-xa-huong-son-442d7813',
  'qhc-xa-huong-phu-5508dd54',
  'qhc-xa-thuong-quang-6d7401ee',
  'qhc-do-an-quy-hoach-chung-xay-dung-xa-huong-xuan-ce7747f1',
  'qhc-xa-huong-huu-cb7f4149',
  'qhc-chan-may-lang-co-a44cfad0'
];
for (const slug of qhcBatch) {
  assert.ok(QHC_TILE_SCHEMES.some((s) => s.slug === slug), `index thieu ${slug}`);
  const probe = await qhcPhaseProbe(slug);
  assert.equal(probe.ht, 0, `${slug} con ph=HT`);
  assert.ok(probe.qh > 0, `${slug} khong co lo QH/S*`);
}
assert.equal(qhpkTileLotsDefault(sampleName, ''), true);
assert.equal(qhpkTileLotsDefault(sampleName, '?lotTiles=lazy'), true);
assert.equal(qhpkTileLotsDefault(sampleName, '?lotTiles=0'), false);
assert.equal(qhpkTileLotsDefault(sampleName, '?lotTiles=1'), false);
setQhpkTileLots(sampleName, false);
assert.equal(qhpkTileLotsDefault(sampleName, ''), false);
setQhpkTileLots(sampleName, true);
assert.equal(qhpkTileLotsDefault(sampleName, ''), true);
clearQhpkTileLotsOff();
assert.ok(QHPK_TILE_SCHEMES.length > 5);
assert.equal(QHPK_TILE_SCHEME, QHPK_TILE_SCHEMES[0].name);
const names = new Set();
QHPK_TILE_SCHEMES.forEach(s => {
  assert.equal(isQhpkTileFile(s.name), true);
  assert.ok(!names.has(s.name));
  names.add(s.name);
  assert.ok(Array.isArray(s.bbox) && s.bbox.length === 4);
});
assert.equal(isQhpkTileFile('QHPK không có trong index'), false);
// Nhãn list rút gọn ↔ tên tile (MapLibre bridge / panel).
assert.equal(isQhpkTileFile('QHPK Thủy Thanh'), true);

// Một số đồ án chỉ có trong PMTiles gộp MapLibre (qhpk_2000), chưa có file lẻ qhpk-pilot.
const MERGED_ONLY_SLUGS = new Set(['qhpk-khu-vuc-thuy-thanh-54461ad5']);
const files = fs.readdirSync('public/data/qhpk-pilot').filter(f => f.endsWith('.pmtiles'));
const pilotSchemes = QHPK_TILE_SCHEMES.filter(s => !MERGED_ONLY_SLUGS.has(s.slug));
// File lẻ của đồ án bị thay thế (supersededSchemes.js) vẫn giữ trên đĩa nhưng không còn trong QHPK_TILE_SCHEMES.
const { isSupersededScheme } = await import('../public/js/supersededSchemes.js');
const supersededFiles = files.filter(f => isSupersededScheme(f.replace(/\.pmtiles$/, ''))).length;
assert.equal(files.length - supersededFiles, pilotSchemes.length);
for (const slug of MERGED_ONLY_SLUGS) {
  assert.ok(QHPK_TILE_SCHEMES.some(s => s.slug === slug), `thieu index ${slug}`);
  assert.equal(fs.existsSync(path.join('public/data/qhpk-pilot', `${slug}.pmtiles`)), false);
}
let bytes = 0;
for (const scheme of pilotSchemes) {
  const file = path.join('public/data/qhpk-pilot', `${scheme.slug}.pmtiles`);
  const stat = fs.statSync(file);
  assert.ok(stat.size < 25 * 1024 * 1024);
  assert.ok(stat.size > 32);
  const buf = fs.readFileSync(file);
  assert.equal(buf.subarray(0, 7).toString('ascii'), 'PMTiles');
  assert.equal(buf[100], QHPK_TILE_MIN_Z);
  assert.equal(buf[101], 16);
  bytes += stat.size;
}

const sample = path.join('public/data/qhpk-pilot', `${QHPK_TILE_SCHEMES[0].slug}.pmtiles`);
const fd = fs.openSync(sample, 'r');
const archive = new PMTiles({
  getKey: () => sample,
  getBytes: async (offset, length) => {
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, offset);
    return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
  }
});
const header = await archive.getHeader();
assert.equal(header.minZoom, QHPK_TILE_MIN_Z);
assert.equal(header.maxZoom, 16);
let lowFeat = 0;
let tagged = 0;
const lat2yAt = (lat, n) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
};
for (let z = header.minZoom; z < QHPK_TILE_DETAIL_Z && !lowFeat; z += 1) {
  const n = 2 ** z;
  const x0 = Math.floor(((header.minLon + 180) / 360) * n);
  const x1 = Math.floor(((header.maxLon + 180) / 360) * n);
  const y0 = lat2yAt(header.maxLat, n);
  const y1 = lat2yAt(header.minLat, n);
  for (let x = x0; x <= x1 && !lowFeat; x += 1) {
    for (let y = y0; y <= y1 && !lowFeat; y += 1) {
      const tile = await archive.getZxy(z, x, y);
      if (!tile?.data) continue;
      const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
      if (!layer || !layer.length) continue;
      const props = layer.feature(0).properties;
      assert.ok(props.l);
      assert.equal(String(props.s), QHPK_TILE_SCHEMES[0].slug);
      assert.equal(String(props.i || ''), '');
      lowFeat += 1;
    }
  }
}
assert.equal(lowFeat, 1);
for (let z = QHPK_TILE_DETAIL_Z; z <= header.maxZoom && !tagged; z += 1) {
  const n = 2 ** z;
  const x0 = Math.floor(((header.minLon + 180) / 360) * n);
  const x1 = Math.floor(((header.maxLon + 180) / 360) * n);
  const y0 = lat2yAt(header.maxLat, n);
  const y1 = lat2yAt(header.minLat, n);
  for (let x = x0; x <= x1 && !tagged; x += 1) {
    for (let y = y0; y <= y1 && !tagged; y += 1) {
      const tile = await archive.getZxy(z, x, y);
      if (!tile?.data) continue;
      const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
      if (!layer || !layer.length) continue;
      const props = layer.feature(0).properties;
      assert.ok(props.i);
      assert.equal(String(props.s), QHPK_TILE_SCHEMES[0].slug);
      tagged += 1;
    }
  }
}
fs.closeSync(fd);
assert.equal(tagged, 1);

const engine = fs.readFileSync('public/js/mapEngine.js', 'utf8');
const layerJs = fs.readFileSync('public/js/qhpkTileLayer.js', 'utf8');
const filesJs = fs.readFileSync('public/js/projectFiles.js', 'utf8');
const printJs = fs.readFileSync('public/js/printLayout.js', 'utf8');
const build = fs.readFileSync('scripts/build-qhpk-pmtiles.mjs', 'utf8');
assert.match(engine, /tileSchemesForMap/);
assert.match(engine, /refreshQhpkTiles/);
assert.match(engine, /QHPK_TILE_MIN_Z/);
assert.match(layerJs, /ensureCachedLot/);
assert.match(layerJs, /cachedLot/);
assert.match(layerJs, /realRuns/);
assert.match(layerJs, /_tileZoom/);
assert.match(layerJs, /_qhHideOtherLevels/);
assert.match(layerJs, /_updateOpacity/);
assert.match(layerJs, /paintSharedList/);
assert.match(layerJs, /hiddenAt\(row\.slug/);
assert.doesNotMatch(layerJs, /drawImage\(off/);
assert.doesNotMatch(layerJs, /punchSlug\s*=/);
assert.match(layerJs, /_qhpkFeats/);
assert.match(layerJs, /schedulePointer/);
assert.doesNotMatch(layerJs, /tileSync/);
assert.match(fs.readFileSync('public/js/cadastreLayer.js', 'utf8'), /highlightRenderer\(m\)/);
assert.match(fs.readFileSync('public/js/planLandStats.js', 'utf8'), /byFull/);
assert.match(fs.readFileSync('docs/ui-spec.md', 'utf8'), /tô phần giao của nhóm với vùng đo/);
assert.match(layerJs, /QHPK_TILE_DETAIL_Z/);
assert.match(layerJs, /setView\(low\.latlng, QHPK_TILE_DETAIL_Z/);
assert.match(layerJs, /latLngBounds/);
assert.match(layerJs, /FRAME_BUDGET_MS/);
assert.match(build, /buffer: 128/);
assert.match(layerJs, /pointerEvents = 'none'/);
assert.match(layerJs, /attachQhpkPrintLots/);
assert.match(layerJs, /#fff/);
assert.match(filesJs, /qhpkTilesLazy/);
assert.match(filesJs, /qhpkTileLotsDefault/);
assert.match(filesJs, /isQhpkTileFile\(p\.tenQH\)\) return false/);
const layerPl = fs.readFileSync('public/js/projectLayer.js', 'utf8');
assert.match(layerPl, /OUTLINE_OVER_TILES_Z = 442/);
assert.match(layerPl, /OUTLINE_QHPK = \{ weight: 3, opacity: 0\.95, color: '#ef4444', dashArray: '8 4 1 4'/);
assert.match(layerPl, /const QHPK_LINE_PX = 8/);
assert.match(fs.readFileSync('docs/ui-spec.md', 'utf8'), /nét chấm-gạch đỏ `#ef4444` dày 3 px/);
assert.match(layerPl, /setQhpkTileLots/);
assert.match(layerPl, /clearQhpkTileLotsOff/);
assert.match(filesJs, /parcelsOfScheme/);
assert.match(printJs, /attachQhpkPrintLots/);
assert.match(build, /--all/);
assert.match(build, /--schemes/);
assert.match(build, /--from-tiles/);
assert.match(build, /DETAIL_Z = 13/);
assert.match(build, /planLevelOf/);
assert.match(build, /function readTileIndex/);
assert.doesNotMatch(build, /catalogName \|\| doc\.tenQH/);
const versionJs = fs.readFileSync('public/js/gbaVersion.js', 'utf8');
const shellV = /SHELL_V = '([^']+)'/.exec(versionJs)[1];
assert.ok(shellV, "SHELL_V");assert.match(layerJs, /qhpkTileStats/);
assert.match(layerJs, /SLOT_TIMEOUT_MS/);
assert.match(layerJs, /_qhOnTileUnload/);
assert.match(fs.readFileSync('public/js/mapEngine.js', 'utf8'), /schemeBoxHits/);
assert.match(layerJs, /cancelSchemeRedraw/);
assert.doesNotMatch(layerJs, /scheduleSchemeRedraw/);
assert.match(layerJs, /không _removeAllTiles/);
assert.match(layerJs, /TILE_CACHE_ALL = 240/);
assert.match(layerJs, /ARCHIVE_LRU/);
assert.match(layerJs, /resetTileFetchStats/);

const sw = fs.readFileSync('public/sw.js', 'utf8');
assert.match(sw, /function servePmtiles/);
assert.doesNotMatch(sw, /wholeArchive/);
assert.match(layerJs, /lotFrameWeight\(mapZ/);
assert.match(layerJs, /qhpk-tile-fill/);
assert.match(layerJs, /qhpk-tile-hatch/);
assert.match(layerJs, /fill\.style\.zIndex = '1'/);
assert.match(layerJs, /hatch\.style\.zIndex = '2'/);
assert.match(fs.readFileSync('public/js/tt16Symbols.js', 'utf8'), /tt16HatchColor/);
assert.match(fs.readFileSync('public/js/tt16Symbols.js', 'utf8'), /hatchColorAudit/);
assert.doesNotMatch(fs.readFileSync('public/js/tt16Symbols.js', 'utf8'), /255 - \(255 - c\) \* 0\.12/);
assert.match(layerJs, /liveQhpkLayer/);
assert.match(layerJs, /\.qhpk-tile-fill[\s\S]*getLotOpacity|onLotOpacity[\s\S]*qhpk-tile-fill/);
assert.match(fs.readFileSync('public/js/tt16Symbols.js', 'utf8'), /hatchPatternFor/);
assert.match(fs.readFileSync('public/js/tt16Symbols.js', 'utf8'), /splitHatchStyle/);
assert.match(fs.readFileSync('public/js/tt16Symbols.js', 'utf8'), /HATCH_MIN_CSS_PX/);
assert.match(fs.readFileSync('docs/ui-spec.md', 'utf8'), /chỉ áp dụng lớp màu nền/);
assert.doesNotMatch(fs.readFileSync('docs/ui-spec.md', 'utf8'), /hoa văn nhân cùng tỉ lệ/);
assert.doesNotMatch(layerJs, /maxNativeZoom:\s*QHPK_TILE_MAX_Z/);
assert.match(layerJs, /sourceOf\(coords\)/);
assert.match(layerJs, /Math\.min\(3,\s*window\.devicePixelRatio/);
assert.match(layerJs, /TILE_SLOTS = 6/);
assert.match(layerJs, /onLotOpacity/);
assert.doesNotMatch(layerJs, /LOT_OPACITY_EVENT, restyle/);
const symbols = fs.readFileSync('public/js/tt16Symbols.js', 'utf8');
assert.match(symbols, /LOT_STROKE_THIN_PX = 0\.5/);
assert.match(symbols, /function lotFrameWeight\(zoom, fullWeight\)[\s\S]*tt16Detailed\(zoom\)/);
const shellHtml = fs.readFileSync('public/index.html', 'utf8');
assert.match(shellHtml, /qhShellOffer/);
assert.doesNotMatch(shellHtml, /!== data\.v\) location\.reload/);
assert.match(sw, /const SHELL_CACHE = 'qh-hue-' \+ SHELL_V/);
assert.match(sw, /const DATA_CACHE = 'qh-hue-data-' \+ DATA_SCHEMA/);
assert.match(sw, /150 \* 1024 \* 1024/);
assert.match(layerJs, /dataAssetVersion/);
assert.doesNotMatch(layerJs, /searchParams\.set\('v', GBA_V\)/);
assert.doesNotMatch(layerJs, /searchParams\.set\('v', SHELL_V\)/);
assert.match(sw, /purgeOtherVersions/);
assert.match(sw, /isDataManifest/);
assert.match(sw, /accounts\.google\.com/);
assert.match(sw, /script\.google\.com/);
assert.doesNotMatch(sw, /getBoundaryVector/);
assert.match(sw, /pathname\.startsWith\('\/api\/'\)/);
assert.match(fs.readFileSync('.gitignore', 'utf8'), /data\/qhpk-pilot/);

const extent = TILE_EXTENT;
const buffer = tileBuffer(16);
assert.equal(buffer, 64);
const cut = [[-buffer, 100], [2000, 100], [2000, 3000], [-buffer, 3000]];
assert.equal(isClipEdge(cut[3], cut[0], extent, buffer), true);
assert.equal(isClipEdge(cut[0], cut[1], extent, buffer), false);
const runs = realRuns(cut, extent, buffer);
assert.equal(runs.length, 1);
assert.equal(runs[0].closed, false);
for (let i = 1; i < runs[0].pts.length; i += 1) {
  assert.equal(isClipEdge(runs[0].pts[i - 1], runs[0].pts[i], extent, buffer), false);
}
const whole = [[10, 10], [20, 10], [20, 30], [10, 30]];
const closed = realRuns(whole, extent, buffer);
assert.equal(closed.length, 1);
assert.equal(closed[0].closed, true);

const shown = {
  '1:2:16': { el: { _qhpkFeats: [{ props: { i: 'a' } }] } }
};
assert.equal(featsOfRecord(shown, '1:2:16')[0].props.i, 'a');
delete shown['1:2:16'];
shown['8:9:16'] = { el: {} };
assert.equal(featsOfRecord(shown, '8:9:16'), null);
assert.equal(featsOfRecord(shown, '1:2:16'), null);
shown['8:9:16'].el._qhpkFeats = [{ props: { i: 'b' } }];
assert.equal(featsOfRecord(shown, '8:9:16')[0].props.i, 'b');

const kinh = QHPK_TILE_SCHEMES.find(s => s.slug.startsWith('qhpk-kinh-thanh'));
assert.ok(kinh);
const kinhPath = path.join('public/data/qhpk-pilot', `${kinh.slug}.pmtiles`);
const kinhFd = fs.openSync(kinhPath, 'r');
const kinhArchive = new PMTiles({
  getKey: () => kinhPath,
  getBytes: async (offset, length) => {
    const buf = Buffer.alloc(length);
    fs.readSync(kinhFd, buf, 0, length, offset);
    return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
  }
});
const kinhHead = await kinhArchive.getHeader();
const z16 = 16;
const n16 = 2 ** z16;
const kx0 = Math.floor(((kinhHead.minLon + 180) / 360) * n16);
const kx1 = Math.floor(((kinhHead.maxLon + 180) / 360) * n16);
const ky0 = lat2yAt(kinhHead.maxLat, n16);
const ky1 = lat2yAt(kinhHead.minLat, n16);
const byId = new Map();
let clipInside = 0;
let clipOutside = 0;
for (let x = kx0; x <= kx1; x += 1) {
  for (let y = ky0; y <= ky1; y += 1) {
    const tile = await kinhArchive.getZxy(z16, x, y);
    if (!tile?.data) continue;
    const layer = new VectorTile(new Pbf(new Uint8Array(tile.data))).layers[LAYER];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i += 1) {
      const f = layer.feature(i);
      const id = String(f.properties.i || '');
      if (!id) continue;
      const rings = f.loadGeometry().map(r => r.map(pt => [pt.x, pt.y]));
      let bag = byId.get(id);
      if (!bag) { bag = []; byId.set(id, bag); }
      bag.push(rings);
      rings.forEach((ring) => {
        const count = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
          ? ring.length - 1 : ring.length;
        for (let k = 0; k < count; k += 1) {
          const a = ring[k];
          const b = ring[(k + 1) % count];
          if (!isClipEdge(a, b, extent, buffer)) continue;
          const inside = [a, b].every(p => p[0] >= 0 && p[0] <= extent && p[1] >= 0 && p[1] <= extent);
          if (inside) clipInside += 1;
          else clipOutside += 1;
        }
      });
    }
  }
}
fs.closeSync(kinhFd);
const split = [...byId.values()].find(parts => parts.length >= 2);
assert.ok(split, 'có lô trải hơn một ô');
assert.equal(clipInside, 0);
assert.ok(clipOutside > 0);
split.forEach((rings) => {
  rings.forEach((ring) => {
    realRuns(ring, extent, buffer).forEach((run) => {
      for (let i = 1; i < run.pts.length; i += 1) {
        assert.equal(isClipEdge(run.pts[i - 1], run.pts[i], extent, buffer), false);
      }
    });
  });
});

console.log(JSON.stringify({ ok: true, schemes: QHPK_TILE_SCHEMES.length, pmtiles: bytes, clipOutside }));
