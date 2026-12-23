/**
 * Unit thuần Node: chia đôi màn hình — pill gọn, ẩn thời tiết, droplist sát mép,
 * đô thị QH màu/ký hiệu, mount QH756/QHC25/QHPK…, nới minzoom, ranh thửa đen.
 *   node scripts/test-split-urban-map.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const css = read('public/css/style.css');
const gl = read('public/js/maplibre/splitPairGl.js');
const axis = read('public/js/maplibre/axisLayers.js');
const icons = read('public/js/maplibre/infra/icons.js');
const planning = read('public/js/maplibre/planning.js');
const cadGl = read('public/js/maplibre/cadastreGl.js');
const cadLeaf = read('public/js/cadastreLayer.js');
const pair = read('public/js/splitPair.js');
const html = read('public/index.html');

// —— 1. Pill thanh công cụ giữa: fit-content, không --top-card-w / min-width phình ——
{
  const block = css.slice(
    css.indexOf('body.compare-on .map-title {'),
    css.indexOf('body.compare-on .map-title-mark')
  );
  assert.match(block, /width:\s*fit-content/, 'pill compare-on width:fit-content');
  assert.doesNotMatch(block, /min-width:\s*[1-9]/, 'pill không min-width lớn');
  assert.doesNotMatch(block, /--top-card-w/, 'pill không dùng --top-card-w');
  // Rule rộng --top-card-w không còn gắn body.compare-on
  const wide = css.match(/body\.right-collapsed \.map-title,\s*body\.bottom-collapsed \.map-title[\s\S]{0,200}?width:\s*var\(--top-card-w\)/);
  assert.ok(wide, 'rule --top-card-w vẫn cho collapsed');
  assert.doesNotMatch(
    css.slice(css.indexOf('body.right-collapsed .map-title,'), css.indexOf('/* compare-on giữ pill') + 80),
    /body\.compare-on \.map-title/,
    'compare-on không còn trong rule --top-card-w'
  );
}

// —— 2. Ẩn thời tiết khi chia đôi ——
assert.match(
  css,
  /body\.compare-on\s+\.weather-line[\s\S]{0,120}display:\s*none\s*!important/,
  'ẩn .weather-line khi compare-on'
);
assert.match(html, /id="weatherLine"/, 'có #weatherLine');

// —— 3. Droplist tiêu đề pane sát mép trên ——
{
  const swipe = css.slice(
    css.indexOf('/* Droplist sát mép trên') >= 0
      ? css.indexOf('/* Droplist sát mép trên')
      : css.indexOf('body.compare-on .swipe-label {'),
    css.indexOf('body.compare-on .swipe-label-left')
  );
  assert.match(swipe, /top:\s*10px/, 'swipe-label top:10px');
  assert.doesNotMatch(swipe, /calc\(12px\s*\+\s*48px\)/, 'không đẩy droplist xuống 60px');
}

// —— 4. Đô thị QH: màu theo mode + badge trên từng map ——
assert.match(
  axis,
  /styleAdminLayers\(map,\s*'urban',\s*mode === 'qh' \? 'fillColorQh' : 'fillColorHt'\)/,
  'paintUrbanOnMap ép fillColorQh khi mode qh'
);
assert.match(icons, /registerPromises\s*=\s*new WeakMap/, 'sprite theo từng map instance');
assert.match(icons, /registerPromises\.get\(map\)/, 'không dùng promise toàn cục một map');
assert.match(axis, /ensureUrbanBadgeLayers\(map\)/, 'badge đô thị gắn đúng map');
assert.match(gl, /paintUrbanOnMap\(map,\s*side === 'qh' \? 'qh' : 'ht'\)/, 'mountSide tô HT|QH đúng mode');

// —— 5. Mọi option droplist mount được (QH756 / QHC25 không chỉ copy) ——
assert.match(gl, /SPLIT_SIDE_IDS\s*=\s*\[[^\]]*qh756[^\]]*qhc25/, 'export SPLIT_SIDE_IDS đủ preset');
for (const id of ['ht', 'qh', 'qh756', 'qhc25', 'qhc10', 'qhpk', 'qhct']) {
  assert.match(gl, new RegExp(`side === '${id}'`), `mountSide nhánh ${id}`);
}
assert.match(gl, /ensureQh756Sdd\(true,\s*map\)/, 'QH756 mount trực tiếp lên pane map');
assert.match(gl, /ensureQhc25Vision\(true,\s*map\)/, 'QHC25 mount trực tiếp lên pane map');
assert.match(axis, /export async function ensureQh756Sdd\(on,\s*mapRef/, 'ensureQh756Sdd nhận mapRef');
assert.match(axis, /export async function ensureQhc25Vision\(on,\s*mapRef/, 'ensureQhc25Vision nhận mapRef');
assert.match(pair, /qh756:|'qh756'/, 'droplist có QH756');
assert.match(pair, /qhc25:|'qhc25'/, 'droplist có QHC25');

// —— 6. Nới minzoom khi chia đôi (lô PMTiles hiện ở zoom thấp) ——
assert.match(planning, /export function setSplitPlanLowZoom/, 'setSplitPlanLowZoom');
assert.match(planning, /setLayerZoomRange\(id,\s*0,/, 'layer zoom range từ 0');
assert.match(planning, /const splitZ = isSplitLowZoom\(map\)/, 'ensurePlanMounted tôn trọng split low zoom');
assert.match(planning, /srcMinZ = splitZ\s*\n?\s*\? 0/, 'source minzoom 0 khi split');
assert.match(gl, /setSplitPlanLowZoom\(map,\s*true\)/, 'splitPairGl bật low zoom cho cấp PMTiles');
assert.match(
  planning,
  /!isSplitLowZoom\(map\) && \(map\.getZoom\(\) \|\| 0\) < minLineZ/,
  'bỏ JS zoom-gate outline khi split low zoom'
);

// —— 7. Ranh thửa đen trên nền thửa ——
assert.match(cadGl, /PARCEL_STROKE\s*=\s*'#000000'/, 'MapLibre ranh thửa #000000');
assert.match(cadGl, /'line-color':\s*PARCEL_STROKE/, 'outline dùng PARCEL_STROKE');
assert.match(cadGl, /fill-outline-color':\s*'rgba\(0,0,0,0\)'/, 'tắt fill-outline màu đất');
assert.match(cadLeaf, /const STROKE = '#000000'/, 'Leaflet nền thửa stroke đen');
assert.match(cadLeaf, /const STROKE_PLAN = '#fde68a'/, 'Leaflet viền-on-sat giữ vàng nhạt');

console.log('test-split-urban-map: OK');
