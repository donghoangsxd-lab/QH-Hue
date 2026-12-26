import assert from 'node:assert/strict';
import fs from 'node:fs';
import { progressColor, combinedProgress } from '../public/js/loadProgress.js';
import {
  isDataLoadUrl, classifyLoad, loadRatio, shouldShowNotice, waveIsHeavy, HEAVY_BYTES, HEAVY_UNITS,
  phaseOf, noticeLabel, estimateRemainSec, smoothEta
} from '../public/js/dataLoadNotice.js';

const steps = [
  [0, '#dc2626'],
  [19, '#dc2626'],
  [20, '#ea580c'],
  [39, '#ea580c'],
  [40, '#f59e0b'],
  [59, '#f59e0b'],
  [60, '#eab308'],
  [79, '#eab308'],
  [80, '#84cc16'],
  [99, '#84cc16'],
  [100, '#16a34a']
];

for (const [pct, color] of steps) {
  assert.equal(progressColor(pct), color, String(pct));
}
assert.equal(progressColor(-4), '#dc2626');
assert.equal(progressColor(140), '#16a34a');
assert.equal(progressColor('80'), '#84cc16');

assert.equal(combinedProgress(10, []), 10);
assert.equal(combinedProgress(40, [{ pending: 20, done: 10, failed: 0 }]), 42);
assert.equal(combinedProgress(null, [{ pending: 4, done: 1, failed: 1 }]), 25);
assert.equal(combinedProgress(100, []), null);
assert.equal(combinedProgress(null, []), null);
assert.equal(combinedProgress(30, [{ pending: 5, done: 2, failed: 3 }]), 30);
assert.equal(combinedProgress(null, [{ pending: 10, done: 8, dropped: 2 }]), null);
assert.equal(combinedProgress(null, [{ pending: 10, done: 9, dropped: 0 }]), 90);
assert.equal(combinedProgress(null, [{ pending: 5, done: 2, failed: 3 }]), 40);
assert.notEqual(combinedProgress(null, [{ pending: 10, done: 9, failed: 1 }]), 100);
assert.equal(combinedProgress(null, [{ pending: 10, done: 9, failed: 1 }]), 90);

const root = new URL('..', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root), 'utf8');
const html = read('public/index.html');
const css = read('public/css/style.css');
const sw = read('public/sw.js');
const headers = read('public/_headers');
const version = read('public/js/gbaVersion.js');
const shell = /export const SHELL_V = '([^']+)'/.exec(version)[1];
assert.equal(html.includes('Lần tải đầu có thể mất 30–60 giây.'), false);
assert.doesNotMatch(html, /id="mapTitleNotice"/);
assert.doesNotMatch(html, /show-boot-notice/);
assert.doesNotMatch(css, /html\.show-boot-notice/);
assert.match(html, /id="baseLoadNote"/);
assert.match(html, /id="envLoadNote"/);
assert.match(html, /Một số lớp nạp lần đầu có thể mất 30–60 giây; số % bên phải là tiến độ tải\./);
assert.match(css, /\.layer-pane-note/);
assert.match(html, new RegExp(`css/style.css\\?v=${shell}`));
assert.match(html, new RegExp(`js/app.js\\?v=${shell}`));
assert.doesNotMatch(html, /id="titleProgress"/);
assert.doesNotMatch(html, /id="progressBar"/);
assert.doesNotMatch(css, /\.map-title-progress/);
assert.match(read('docs/ui-spec.md'), /không thanh vàng `#titleProgress`/);
assert.match(sw, /const SHELL_CACHE = 'qh-hue-' \+ SHELL_V/);
assert.match(sw, /const DATA_SCHEMA = 'v1'/);
assert.match(sw, /const DATA_CACHE = 'qh-hue-data-' \+ DATA_SCHEMA/);
assert.match(sw, /function keepCacheName/);
assert.match(sw, /key === SHELL_CACHE \|\| key === DATA_CACHE/);
assert.match(sw, /cacheNameFor/);
assert.match(sw, /skipWaiting/);
assert.match(sw, /function shell/);
assert.equal(`qh-hue-${shell}`, `qh-hue-${/const SHELL_V = '([^']+)'/.exec(sw)[1]}`);
assert.match(headers, /\/js\/\*[\s\S]*?Cache-Control: no-store/);
assert.match(headers, /\/css\/\*[\s\S]*?Cache-Control: no-store/);
assert.match(headers, /\/data\/qhc10-tiles\/\*[\s\S]*?max-age=31536000, immutable/);
assert.match(headers, /\/data\/qhct-tiles\/\*[\s\S]*?max-age=31536000, immutable/);
assert.match(headers, /\/data\/qhpk-pilot\/\*[\s\S]*?max-age=31536000, immutable/);
assert.match(sw, /WHOLE_MAX = 6 \* 1024 \* 1024/);
assert.match(sw, /sliceRange/);
assert.equal(fs.existsSync(new URL('vercel.json', root)), false);
assert.match(read('public/js/qhc2045Layer.js'), /withAssetVersion\(QHC2045\.urls\[kind\]\)/);
assert.match(read('public/js/gbaLayer.js'), /withAssetVersion\('data\/gba\/bldg-overrides\.geojson'\)/);
assert.match(read('public/js/app.js'), /setBootProgress\(pct\)/);
assert.match(read('public/js/app.js'), /setBootProgress\(100\)/);
const progress = read('public/js/loadProgress.js');
assert.match(progress, /tileabort/);
assert.match(progress, /NOTICE_MAX_MS = 90000/);
assert.match(progress, /TILE_STUCK_MS = 20000/);
assert.match(progress, /dropped/);
assert.match(progress, /export function startTaskProgress/);
assert.match(progress, /:scope > \.layer-alert/);
assert.match(progress, /Đang tải/);
assert.doesNotMatch(read('public/js/utils.js'), /task-progress-stack/);
assert.doesNotMatch(css, /task-progress-stack/);
assert.equal(isDataLoadUrl('https://qh-hue.local/data/chuyen-nganh/index.json'), true);
assert.equal(isDataLoadUrl('data/qhpk-pilot/a.pmtiles'), true);
assert.equal(isDataLoadUrl('https://qh-hue.local/data/gba/buildings.pmtiles'), false);
assert.equal(isDataLoadUrl('https://qh-hue.local/cadastre/thuadat-2016.pmtiles'), false);
assert.equal(isDataLoadUrl('/api/gee?action=getProjectIndex'), true);
assert.equal(isDataLoadUrl('/api/gee?action=getProjectLots'), true);
assert.equal(isDataLoadUrl('/api/gee?action=getHeatmapTile'), false);
assert.equal(isDataLoadUrl('/api/gee'), true);
assert.equal(isDataLoadUrl('/api/gee?fresh=1'), true);
assert.equal(isDataLoadUrl('/api/gee?action=getProjectIndex', 'POST'), false);
assert.equal(isDataLoadUrl('https://cdn.example/leaflet.js'), false);
assert.equal(classifyLoad({ cacheHeader: 'sw', transferSize: 0 }), 'cache');
assert.equal(classifyLoad({ cacheHeader: 'hit', workerStart: 5, transferSize: 10 }), 'cache');
assert.equal(classifyLoad({ workerStart: 12, transferSize: 0 }), 'network');
assert.equal(classifyLoad({ transferSize: 0, decodedBodySize: 100 }), 'cache');
assert.equal(classifyLoad({ deliveryType: 'cache', transferSize: 20 }), 'cache');
assert.equal(classifyLoad({ transferSize: 500 }), 'network');
assert.equal(classifyLoad({}), 'unknown');
assert.equal(loadRatio([]), 0);
assert.equal(loadRatio([{ done: true }, { done: false, weight: 100, loaded: 50 }]), 75);
assert.equal(loadRatio([{ done: false, weight: 200, loaded: 50 }]), 25);
assert.equal(shouldShowNotice({ heavy: true, anyNetwork: true, elapsedMs: 10, anyOpen: true }), true);
assert.equal(shouldShowNotice({ heavy: true, anyNetwork: false, elapsedMs: 1001, anyOpen: true }), true);
assert.equal(shouldShowNotice({ heavy: true, anyNetwork: true, elapsedMs: 5000, anyOpen: false }), false);
assert.equal(shouldShowNotice({ heavy: true, anyNetwork: false, elapsedMs: 200, anyOpen: true }), false);
assert.equal(shouldShowNotice({ heavy: false, anyNetwork: true, elapsedMs: 5000, anyOpen: true }), false);
assert.equal(waveIsHeavy({ boot: true, count: 1, bytes: 10 }), true);
assert.equal(waveIsHeavy({ boot: false, phases: ['plan'], count: 1, bytes: 10 }), true);
assert.equal(waveIsHeavy({ boot: false, phases: ['qhpk'], count: 1, bytes: 10 }), true);
assert.equal(waveIsHeavy({ boot: false, count: 2, bytes: 100 }), false);
assert.equal(waveIsHeavy({ boot: false, count: HEAVY_UNITS, bytes: 0 }), true);
assert.equal(waveIsHeavy({ boot: false, count: 1, bytes: HEAVY_BYTES }), true);
assert.equal(phaseOf('/data/chuyen-nganh/index.json'), 'plan');
assert.equal(phaseOf('/data/qhpk-pilot/a.pmtiles'), 'qhpk');
assert.equal(phaseOf('/data/qhc10-tiles/a.pmtiles'), 'qhc');
assert.equal(noticeLabel(['qhc']), 'Đang tải lô QHC 1/10.000…');
assert.equal(noticeLabel(['plan', 'qhc']), 'Đang tải dữ liệu quy hoạch và lô QHC 1/10.000…');
assert.equal(phaseOf('/data/qhpk-pilot/a.pmtiles', { bootFinished: true }), 'qhpk');
assert.equal(phaseOf('/data/chuyen-nganh/index.json', { bootFinished: true }), '');
assert.equal(phaseOf('/data/gba/buildings.pmtiles'), '');
assert.equal(noticeLabel(['plan']), 'Đang tải dữ liệu quy hoạch…');
assert.equal(noticeLabel(['qhpk']), 'Đang tải lô QHPK 1/2.000…');
assert.equal(noticeLabel(['plan', 'qhpk']), 'Đang tải dữ liệu quy hoạch và lô QHPK…');
assert.equal(noticeLabel(['qhpk'], 8), 'Đang tải lô QHPK 1/2.000 · còn khoảng 8 giây');
assert.equal(noticeLabel(['plan'], 0), 'Đang tải dữ liệu quy hoạch…');
assert.equal(estimateRemainSec({ elapsedMs: 2000, loaded: 50, total: 100 }), 2);
assert.equal(estimateRemainSec({ elapsedMs: 200, loaded: 50, total: 100 }), null);
assert.equal(estimateRemainSec({ elapsedMs: 2000, loaded: 2, total: 100 }), null);
assert.equal(smoothEta(null, 8), null);
assert.equal(smoothEta(8, 9), 9);
assert.equal(smoothEta(8, 20), null);
assert.match(html, /id="dataLoadNotice"/);
assert.match(html, /Đang tải dữ liệu quy hoạch…/);
assert.doesNotMatch(html, /5–10 giây/);
assert.match(css, /\.data-load-notice \{[\s\S]*?left:\s*50%/);
assert.match(css, /\.data-load-notice \{[\s\S]*?bottom:\s*calc\(var\(--bottom-gap\)/);
assert.match(css, /\.data-load-notice\.is-docked,\s*\.data-load-notice\.is-solo \{[\s\S]*?left:\s*50%/);
assert.match(css, /\.data-load-bar > i \{[\s\S]*?background:\s*var\(--load-accent\)/);
assert.match(css, /\.data-load-bar > i \{[^}]*transition:\s*none/);
assert.match(html, /id="dataLoadPct"/);
assert.match(css, /\.data-load-notice \{[\s\S]*?background:\s*var\(--bg-dark\)/);
assert.match(css, /\.data-load-notice\[hidden\]/);
assert.match(css, /\.data-load-notice\.is-fading/);
assert.match(sw, /X-QH-Cache/);
assert.match(read('docs/ui-spec.md'), /#dataLoadNotice/);
assert.match(read('docs/ui-spec.md'), /mép dưới chính giữa/);
assert.match(read('docs/ui-spec.md'), /Đang tải dữ liệu quy hoạch…/);
assert.match(read('docs/ui-spec.md'), /Đang tải lô QHPK 1\/2\.000…/);
assert.match(read('docs/ui-spec.md'), /Không có dòng vàng/);
assert.match(read('public/js/app.js'), /syncDataLoadFrame/);
assert.match(read('public/js/dataLoadNotice.js'), /neo đáy giữa/);
assert.doesNotMatch(css, /\.map-title:has\(\+ \.data-load-notice\.is-docked\)/);
assert.match(read('public/js/mapEngine.js'), /geeTileLayer\(url, geeTileOpts/);
assert.match(read('public/js/geeTiles.js'), /fully masked/);
assert.doesNotMatch(read('public/js/mapEngine.js'), /Đã tải bản đồ độ phủ/);

const rowPairs = [...progress.matchAll(/'([^']+)':\s*'([^']+)'/g)]
  .filter(([, , sel]) => sel.startsWith('#chk_') || sel === '#basemapSelect');
assert.ok(rowPairs.length >= 20, `ROW quá ít: ${rowPairs.length}`);
for (const [, name, sel] of rowPairs) {
  const id = sel.slice(1);
  assert.match(html, new RegExp(`id="${id}"`), `ROW '${name}' → ${sel} thiếu trong index.html`);
}
assert.match(progress, /'Đường sắt, đường thủy': '#chk_roads'/);
assert.match(progress, /'Địa hình': '#chk_terrain'/);
assert.match(progress, /'Cây xanh': '#chk_tree'/);
assert.match(progress, /'Mô phỏng ngập': '#chk_flood'/);
assert.match(progress, /'Thoát nước': '#chk_drainage'/);
assert.match(progress, /'Lưu vực': '#chk_basin'/);
assert.match(progress, /'Rủi ro': '#chk_risk'/);
assert.match(progress, /'Công trình vi phạm': '#chk_violate'/);
assert.match(progress, /'Hành lang nguồn nước': '#chk_nguon_nuoc'/);
assert.match(progress, /'Bản đồ phân lô': '\[data-phanlo-layer\]'/);

assert.match(read('public/js/floodSim.js'), /watchTiles\(/);
assert.match(read('public/js/floodSim.js'), /trackWork\('Mô phỏng ngập'/);
assert.match(read('public/js/terrainLayer.js'), /watchTiles\(/);
assert.match(read('public/js/terrainLayer.js'), /trackWork\('Địa hình'/);
assert.doesNotMatch(read('public/js/terrainLayer.js'), /trackTerrainTiles/);
assert.match(read('public/js/drainageLayer.js'), /trackWork\('Thoát nước'/);
assert.match(read('public/js/drainageLayer.js'), /if \(!arrowIndex \|\| !waterIndex \|\| !visible\) return;/);
assert.match(read('public/js/basinLayer.js'), /trackWork\('Lưu vực'/);
assert.match(read('public/js/basinLayer.js'), /if \(!visible\) \{[\s\S]*?syncViews\(\);/);
assert.match(read('public/js/riskLayer.js'), /trackWork\('Rủi ro'/);
assert.match(read('public/js/riskLayer.js'), /RISK_CONCURRENCY = 4/);
assert.match(read('public/js/violateLayer.js'), /trackWork\('Công trình vi phạm'/);
assert.match(read('public/js/cadastreLayer.js'), /trackWork\('Thửa đất địa chính'/);
assert.match(read('public/js/treeLayer.js'), /startLoadMeter\('Cây xanh'\)/);
assert.match(read('public/js/treeLayer.js'), /AbortError/);

console.log('test-load-progress ok');
