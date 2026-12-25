/**
 * CB-137: chống tái phát MapLibre trục A — màu loại III cam; click handler;
 * tô phần đô thị (u.part); ranh loại I Huế giữ mọi vành polygon.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root), 'utf8');

const axis = read('public/js/maplibre/axisLayers.js');
const axesUi = read('public/js/maplibre/axesUi.js');
const gp = read('public/js/generalPlanUi.js');
const pick = read('public/js/adminMapPick.js');
const lots = read('public/js/maplibre/lots/index.js');
const urbanLayer = read('public/js/urbanAreaLayer.js');
const urbanStatus = read('public/js/urbanStatus.js');

// --- Màu phân loại: khớp Leaflet urbanAreaLayer ---
assert.match(urbanLayer, /LEVEL_FILL\s*=\s*\{\s*II:\s*'#ef4444',\s*III:\s*'#fb923c'\s*\}/);
assert.match(urbanLayer, /RURAL_FILL\s*=\s*'#4ade80'/);
assert.match(axis, /LEVEL_FILL\s*=\s*\{\s*II:\s*'#ef4444',\s*III:\s*'#fb923c'\s*\}/);
assert.match(axis, /RURAL_FILL\s*=\s*'#4ade80'/);
assert.match(axis, /function buildUrbanAreaFills/);
assert.match(axis, /function punchRuralUnderParts/);
assert.match(axis, /punchRuralUnderParts\(/);
assert.match(axis, /axis-urban-areas-fill|LYR\.urbanFill/);
assert.match(axis, /u\.part/);
assert.match(axis, /export \{[\s\S]*LEVEL_FILL/);
assert.match(axis, /punchRuralUnderParts/);

const LEVEL_FILL = { II: '#ef4444', III: '#fb923c' };

// URBANS_614: các đô thị part loại III phải có trong nguồn + buildUrbanAreaFills logic
assert.match(urbanStatus, /id:\s*'sia'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);
assert.match(urbanStatus, /id:\s*'a-luoi'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);
assert.match(urbanStatus, /id:\s*'khe-tre'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);
assert.match(urbanStatus, /id:\s*'phu-loc'[\s\S]*?cls:\s*'III'[\s\S]*?part:\s*true/);

const fc = JSON.parse(fs.readFileSync(new URL('public/data/urban614.geojson', root), 'utf8'));
const partIds = ['sia', 'a-luoi', 'khe-tre', 'phu-loc', 'loc-son', 'lang-co', 'phu-da'];
for (const id of partIds) {
  const f = fc.features.find((x) => x.properties?.id === id);
  assert.ok(f, `urban614 có ${id}`);
  assert.notEqual(f.geometry?.type, 'Point', `${id} có polygon tô`);
}
assert.equal(LEVEL_FILL.III, '#fb923c');

// buildUrbanAreaFills phải dùng LEVEL_FILL[u.cls] khi u.part
assert.match(axis, /const fill = u\.part \? LEVEL_FILL\[u\.cls\]/);
assert.match(axis, /fillColor:\s*fill/);

// Ranh loại I Huế: tolerance 0; MultiLineString mọi vành (outer+hole+mảnh)
assert.match(axis, /tolerance:\s*0/);
assert.match(axis, /urbanOutlineLines\(/);
assert.match(axis, /for \(const ring of g\.coordinates/);
assert.match(axis, /MultiPolygon/);
assert.match(axis, /URBAN_CLS_RANK|CLS_RANK/);
assert.match(axis, /export function paintUrbanScope/);
assert.match(axis, /export function clearUrbanScope/);

const hue = fc.features.find((f) => f.properties?.id === 'hue');
assert.ok(hue, 'urban614 có feature hue');
assert.ok(hue.geometry?.type === 'Polygon' || hue.geometry?.type === 'MultiPolygon');
const ring0 = hue.geometry.type === 'Polygon'
  ? hue.geometry.coordinates[0]
  : hue.geometry.coordinates[0][0];
assert.ok(ring0.length > 100, `ranh Huế đủ đỉnh (${ring0.length})`);

// --- Click handler MapLibre ---
assert.match(axesUi, /function wireAdminUrbanClick/);
assert.match(axesUi, /consumeAdminHybridClick/);
assert.match(axesUi, /qh:urban-pick/);
assert.match(axesUi, /wireAdminUrbanClick\(\)/);
assert.match(axesUi, /adminUrbanClickBound|mlAdminUrbanClickBound/);
assert.match(axesUi, /paintUrbanScope/);
assert.match(axesUi, /initViewFlow/);
assert.match(axesUi, /axis-urban-outline-line/);
assert.match(axesUi, /axis-urban-areas-fill/);
// Badge loại I trước fill loại II — tránh Thành phố Huế chọn nhầm trung tâm.
assert.match(axesUi, /preferUrbanIdAt/);
assert.match(axesUi, /axis-urban-circle[\s\S]*axis-urban-label|BADGE_LAYERS/);
assert.match(axesUi, /urbanPickHandled/);
assert.match(urbanLayer, /bubblingMouseEvents:\s*false/);
assert.match(urbanLayer, /L\.DomEvent\.stopPropagation/);
assert.match(lots, /dothi-browse/);
assert.match(lots, /dvhc-browse/);

// Coverage focus MapLibre + tách lớp ĐVHC / đô thị + opacity part = zoomFill
const urbanFocus = read('public/js/urbanFocus.js');
assert.match(urbanFocus, /urbanFocusGl/);
assert.match(urbanFocus, /paintUrbanFocusGl|isMapLibreEngine/);
assert.ok(fs.existsSync(new URL('public/js/maplibre/urbanFocusGl.js', root)));
const focusGl = read('public/js/maplibre/urbanFocusGl.js');
assert.match(focusGl, /export function paintUrbanFocusGl/);
assert.match(focusGl, /export function clearUrbanFocusGl/);
assert.match(focusGl, /setUrbanFocusDimmed/);
assert.match(focusGl, /raiseFocusLayers|moveLayer/);
// addLayer beforeId phải là string — getLayer() trả object.
assert.match(focusGl, /\? 'axis-urban-circle'/);
assert.doesNotMatch(focusGl, /const before = map\.getLayer\('axis-urban-circle'\)\s*\|\|/);
assert.match(axis, /export function setUrbanFocusDimmed/);
assert.match(axis, /zoomFillLf/);
assert.match(axis, /urbanDecorOn/);
assert.match(axis, /ranhOutlineFeatures\(f,\s*14,\s*'full'\)/);
assert.doesNotMatch(axis, /op \+ 0\.35/);
assert.match(axis, /fill-opacity',\s*op\)/);

// --- paintGeom / chọn list trên ML ---
assert.match(gp, /function isMapLibreEngine/);
assert.match(gp, /paintUrbanScope/);
assert.match(gp, /function openUrbanInfoCard/);
assert.match(pick, /openAdminInfoCard\(\{\s*kind:\s*'urban'/);

// --- Đợt 2: opacity theo zoom (copy Leaflet zoomFill) + Xem file ---
assert.match(urbanLayer, /zoomFill\s*=\s*\(z\)\s*=>\s*\(z\s*<=\s*10\s*\?\s*0\.55/);
assert.match(axis, /zoomFill\s*=\s*\(z\)\s*=>\s*\(z\s*<=\s*10\s*\?\s*0\.55/);
assert.match(axis, /export function syncUrbanFillOpacity/);
assert.match(axis, /export function setUrbanFillOpacityMul/);
assert.match(axis, /op \* 0\.5|ruralOp/);
assert.match(urbanLayer, /setUrbanFillOpacityMul/);
assert.match(axesUi, /initLayerDecisions/);
assert.match(axesUi, /setUrbanFillOpacityMul/);
const layerDec = read('public/js/layerDecisions.js');
assert.match(layerDec, /do-thi-hien-trang/);
assert.match(layerDec, /do-thi-quy-hoach/);
assert.match(layerDec, /decisionsWired/);
const html = read('public/index.html');
assert.match(html, /data-layer-decision="do-thi-hien-trang"[\s\S]*?data-label="Xem file"/);
assert.match(html, /data-layer-decision="do-thi-quy-hoach"[\s\S]*?data-label="Xem file"/);

// --- Đợt 3: hover tip + badge nhỏ z≤10 (ML offset) ---
const hover = read('public/js/maplibre/urbanHoverGl.js');
assert.match(hover, /export function wireUrbanHoverGl/);
assert.match(hover, /maplibregl\.Popup|new M\.Popup/);
assert.match(hover, /requestAnimationFrame/);
assert.match(hover, /queryRenderedFeatures/);
assert.match(hover, /WARD_HOVER_MAX_ZOOM_ML\s*=\s*11/);
assert.match(hover, /pointerOnUrban|urban:\s*true/);
assert.match(hover, /axis-urban-outline-line/);
assert.match(hover, /URBAN_BADGE_LAYERS|axis-urban-circle[\s\S]*axis-urban-label/);
assert.match(hover, /Badge trước|badgeLayers/);
assert.match(urbanLayer, /export function urbanHoverTipHtml/);
assert.match(urbanLayer, /export function wardHoverTipHtml/);
assert.match(axesUi, /wireUrbanHoverGl|urbanHoverGl/);
assert.match(axis, /BADGE_SMALL_ZOOM_ML\s*=\s*9/);
assert.match(axis, /badgeIconSizeAt/);
assert.match(axis, /badgeLabelOpacityAt/);
assert.match(axis, /ua-zoom-low/);
assert.match(axis, /22 \/ 28|22 \/ 34/);
assert.doesNotMatch(axis, /badgeIconSizeExpr\s*=\s*\(\)\s*=>\s*\(\[\s*'case'/);
const css = read('public/css/style.css');
assert.match(css, /ua-tip-popup/);
// SHELL_V đọc động — không hardcode (bump mỗi PR shell).
const shellM = read('public/js/gbaVersion.js').match(/SHELL_V\s*=\s*'([^']+)'/);
assert.ok(shellM, 'gbaVersion.js phải có SHELL_V');
const shellV = shellM[1];
assert.ok(read('public/sw.js').includes(`SHELL_V = '${shellV}'`) || read('public/sw.js').includes(`SHELL_V='${shellV}'`), `sw.js khớp SHELL_V=${shellV}`);
assert.ok(read('public/index.html').includes(`app.js?v=${shellV}`), `index.html khớp SHELL_V=${shellV}`);

console.log('test-maplibre-axis-a-urban: ok', {
  hueVerts: ring0.length,
  partSample: partIds
});
