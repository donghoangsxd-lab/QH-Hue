/**
 * Unit thuần Node: bất biến UX chia đôi màn hình (6 yêu cầu + nút Giải thửa).
 *   node scripts/test-split-screen-ux.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const pair = read('public/js/splitPair.js');
const gl = read('public/js/maplibre/splitPairGl.js');
const planGl = read('public/js/maplibre/planMapGl.js');
const axis = read('public/js/maplibre/axisLayers.js');
const panel = read('public/js/maplibre/lots/panel.js');
const lots = read('public/js/maplibre/lots/index.js');
const cadGl = read('public/js/maplibre/cadastreGl.js');
const css = read('public/css/style.css');
const html = read('public/index.html');
const cn = read('public/js/chuyenNganh.js');
const ui = read('docs/ui-spec.md');
const shell = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)?.[1];

// —— SHELL_V ——
assert.equal(shell, '20261223s', 'SHELL_V phải là 20261223s');
assert.match(read('public/sw.js'), /const SHELL_V = '20261223s'/);
assert.equal((html.match(/20261223s/g) || []).length, 3, 'index.html đúng 3 chỗ SHELL_V');

// —— 1. Droplist hiện ngay khi bật (kể cả trục A) ——
assert.match(pair, /classList\.remove\('is-fixed'\)/, 'không khóa is-fixed');
assert.doesNotMatch(pair, /el\.disabled = isAdminUrbanSplit/, 'không disabled droplist theo trục A');
assert.doesNotMatch(pair, /if \(isAdminUrbanSplit\(\)\) return;/, 'setSplitSide không sớm return theo A');
assert.match(pair, /sides\.left === 'ht' && sides\.right === 'qh'/, 'isAdminUrbanSplit = cặp ht|qh');
assert.match(gl, /if \(!isLevelPair\(\)\)/, 'tô classic theo cặp droplist, không theo axis A');
assert.doesNotMatch(gl, /browseState\(\)\.axis === 'hanhchinh'/, 'không ép classic vì đang trục A');
assert.match(cn, /if \(justOn\) \{\s*applyAdminUrbanSplit\(true\)/, 'chỉ reset HT|QH khi vừa bật');
assert.doesNotMatch(cn, /justOn \|\| \(adminMapOn && split\)/, 'không reset mỗi lần đổi view');

// —— 2. Banner ẩn; pill Đồng tâm / Lệch tâm / Giải thửa / × giữa trên ——
assert.match(css, /body\.compare-on \.map-title-body/);
assert.match(css, /body\.compare-on \.map-title-mark/);
assert.match(css, /display:\s*none\s*!important/, 'ẩn banner khi compare-on');
assert.match(css, /body\.compare-on \.map-title-split/);
assert.match(css, /body\.compare-on \.map-title-x/);
assert.match(html, /id="btnTitleDismiss"/);
assert.match(pair, /wireSplitClose|btnTitleDismiss/, '× tắt chia đôi');
assert.match(planGl, /Tắt chia đôi màn hình/, 'aria × khi đang split');

// —— 2b. Nút Giải thửa trên pill ——
assert.match(html, /id="btnSplitCadastre"/, 'có #btnSplitCadastre trong pill');
assert.match(html, /btnSplitCadastre[\s\S]{0,220}#i-parcel|href="#i-parcel"[\s\S]{0,80}Giải thửa/, 'icon parcel + nhãn Giải thửa');
assert.match(html, /map-title-seg map-title-cadastre[\s\S]{0,40}btnSplitCadastre|id="btnSplitCadastre"/);
assert.match(pair, /wireSplitCadastre/, 'wire nút Giải thửa');
assert.match(pair, /chk_cadastre/, 'toggle qua #chk_cadastre');
assert.match(pair, /paintSplitCadastreBtn/, 'đồng bộ active với checkbox');
assert.match(cadGl, /syncCadastreSplitMaps/, 'MapLibre sync thửa lên planMap');
assert.match(cadGl, /cadastreMaps|planMapRef/, 'áp lớp thửa cả hai bản đồ');
assert.match(planGl, /syncCadastreSplitMaps/, 'createPlanMap gọi sync giải thửa');
assert.match(ui, /Giải thửa|#btnSplitCadastre/, 'ui-spec nêu nút Giải thửa');
assert.match(css, /max-width:\s*min\(42vw,\s*280px\)/, 'pill gọn không đè droplist 25%/75%');

// —— 3. Droplist giữa mỗi nửa (~25% / ~75%) ——
assert.match(css, /body\.compare-on \.swipe-label-left[\s\S]{0,120}25vw/);
assert.match(css, /body\.compare-on \.swipe-label-right[\s\S]{0,120}75vw/);
assert.match(css, /body\.compare-on \.swipe-label[\s\S]{0,200}position:\s*fixed/);

// —— 4. Click lô QH756 không reset sang QHC25 ——
assert.match(axis, /splitOn && !opts\.forceAxis/, 'syncAxisLayers nhường splitPairGl khi chia đôi');
assert.match(axis, /applySplitPairGl/, 'không tắt QH756 / bật QHC25 theo cấp panel');
assert.match(panel, /if \(isSplitCompareOn\(\)\) return;/, 'openQuyHoachPane no-op khi chia đôi');
assert.match(panel, /placeFloatingLotPanel/, 'thẻ lô neo điểm click');
assert.match(lots, /if \(!splitOn\) openBriefAboveLot/, 'không mở brief/panel khi chia đôi');

// —— 5. Đồng tâm ↔ lệch tâm không reload ——
assert.match(planGl, /kindOnly:\s*true/, 'setSplitKindGl báo kindOnly');
assert.match(planGl, /Không recreate|không tô lại lớp|chỉ đổi layout/i);
assert.match(gl, /kindOnly\) return/, 'splitPairGl bỏ qua tô lại khi chỉ đổi kind');
assert.doesNotMatch(
  planGl.slice(planGl.indexOf('export async function setSplitKindGl'), planGl.indexOf('export async function setSplitGl')),
  /destroyPlanMap|createPlanMap|alignSplitCityFrames|paintUrbanPairIfNeeded/,
  'setSplitKindGl không destroy/create/fit thành phố/tô lại'
);

// —— 6. Ẩn A–F + panel; dual lot; Esc clear ——
assert.match(css, /body\.compare-on #rightPanel/);
assert.match(css, /body\.compare-on #axisDock/);
assert.match(css, /body\.compare-on #quickLaunchCluster/);
assert.match(planGl, /__maplibreLotsRight|HOST_ID_RIGHT|ensureRightLotInteraction/, 'lô độc lập nửa phải');
assert.match(lots, /globalKey|hostId/, 'initLotInteraction hỗ trợ host riêng');
assert.match(panel, /HOST_ID_RIGHT|maplibreLotsPanelRight/);
assert.match(pair, /clearSplitLotSelections|__maplibreLotsRight/, 'Esc bỏ chọn cả hai nửa');
assert.match(pair, /wireSplitEsc/);

// —— ui-spec ——
assert.match(ui, /hai droplist luôn mở|pill giữa trên|Esc bỏ chọn cả hai/);

console.log('test-split-screen-ux: ok');
