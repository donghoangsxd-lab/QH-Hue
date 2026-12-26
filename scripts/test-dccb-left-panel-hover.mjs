/**
 * ĐCCB MapLibre: (1) thẻ thông tin gắn vào #planInfoSlot panel trái (pattern #cadParcelCard);
 * (2) hover nét ranh highlight + tooltip «Phạm vi điều chỉnh cục bộ theo Quyết định số …».
 * Node thuần, không Playwright/WebGL.
 *
 *   node scripts/test-dccb-left-panel-hover.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeQdNumber,
  extractAdjustQdNumber,
  adjustBoundaryTipText
} from '../public/js/maplibre/adjustTip.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

// —— Tooltip / chuẩn hóa số QĐ ——
assert.equal(normalizeQdNumber('Số 221/QĐ-UBND'), '221/QĐ-UBND');
assert.equal(normalizeQdNumber('số số 1101/QĐ-UBND'), '1101/QĐ-UBND');
assert.equal(normalizeQdNumber('Quyết định số 88/QĐ-UBND'), '88/QĐ-UBND');
assert.equal(normalizeQdNumber('221/QĐ-UBND'), '221/QĐ-UBND');
assert.equal(extractAdjustQdNumber({ quyetDinh: 'Số 456/QĐ-UBND' }), '456/QĐ-UBND');
assert.equal(
  extractAdjustQdNumber({ pdfName: '221/QD-UBND 21.01.2025.pdf' }),
  '221/QĐ-UBND'
);
assert.equal(
  adjustBoundaryTipText({ quyetDinh: 'Số 221/QĐ-UBND' }),
  'Phạm vi điều chỉnh cục bộ theo Quyết định số 221/QĐ-UBND'
);
assert.doesNotMatch(
  adjustBoundaryTipText({ quyetDinh: 'Số 221/QĐ-UBND' }),
  /số số/i,
  'không lặp chữ «số số»'
);
assert.equal(adjustBoundaryTipText({}), 'Phạm vi điều chỉnh cục bộ');
assert.match(
  adjustBoundaryTipText({ title: 'Phê duyệt theo 99/QĐ-UBND' }),
  /^Phạm vi điều chỉnh cục bộ theo Quyết định số 99\/QĐ-UBND$/
);

const al = read('public/js/adjustLayer.js');
const gl = read('public/js/maplibre/adjustGl.js');
const tip = read('public/js/maplibre/adjustTip.js');
const css = read('public/css/style.css');
const panel = read('public/js/maplibre/lots/panel.js');
const cad = read('public/js/cadastreLayer.js');

// —— 1) Panel thông tin ĐCCB trong #planInfoSlot ——
assert.match(al, /function placeAdjCardInLeftPanelMl\(wrap\)/, 'có placeAdjCardInLeftPanelMl');
assert.match(al, /wrap\.id = 'adjDccbCard'/, 'thẻ ĐCCB id #adjDccbCard');
assert.match(al, /getElementById\('planInfoSlot'\)/, 'gắn vào #planInfoSlot');
assert.match(al, /slot\.appendChild\(wrap\)/, 'appendChild vào slot');
assert.match(al, /classList\.remove\('panel-collapsed', 'right-collapsed'\)/, 'tự mở panel trái khi thu');
assert.match(al, /qh:axis-tab/, 'mở trục Quy hoạch khi cần');
assert.match(al, /placeAdjCardInLeftPanelMl\(wrap\)/, 'openPopup MapLibre gọi placeAdjCardInLeftPanelMl');
assert.match(al, /function releaseAdjCardSlotMl/, 'đóng thẻ ĐCCB riêng');
assert.match(al, /leaflet-popup-close-button/, 'có nút đóng');
assert.match(al, /data-adj-act="toggle"/, 'công tắc thể hiện / trả lại QH');
assert.match(al, /sw\('wipe'/, 'công tắc che quy hoạch cũ');
assert.match(al, /Số Quyết định|quyetDinh/, 'hiển thị số Quyết định khi có metadata');
assert.match(css, /#planInfoSlot > #adjDccbCard \{ order: 2; \}/, 'thẻ ĐCCB xếp trong slot');
assert.match(css, /#planInfoSlot > #adjDccbCard\.leaflet-popup\.dock-card/, 'CSS thẻ ĐCCB trong panel trái');
assert.match(css, /#planInfoSlot > #adjDccbCard\.leaflet-popup\.dock-card \{[\s\S]*?flex:\s*1 1 auto/, 'thẻ ĐCCB kéo cao hết slot tới chú giải');
assert.doesNotMatch(css, /#adjDccbCard\.leaflet-popup\.dock-card \{[\s\S]{0,220}max-height:\s*min\(70%/, 'không chặn thẻ ĐCCB ở 70%');
assert.match(css, /overflow: auto/, 'cuộn nội dung thẻ ĐCCB');
assert.match(panel, /hasAdj = !!slot\.querySelector\('#adjDccbCard'\)/, 'đóng thẻ lô không xóa slot khi ĐCCB còn mở');
assert.match(cad, /adjOpen = !!slot\.querySelector\('#adjDccbCard'\)/, 'đóng thẻ thửa giữ ĐCCB');

// —— 2) Hover highlight + tip MapLibre ——
assert.match(gl, /from '\.\/adjustTip\.js'/, 'adjustGl dùng adjustTip');
assert.match(gl, /adjustBoundaryTipText/, 'tip ranh dùng adjustBoundaryTipText');
assert.match(gl, /function boundaryAt\(map, point\)/, 'hover nét ranh ĐCCB');
const boundaryFn = gl.slice(gl.indexOf('function boundaryAt'), gl.indexOf('function clearHover'));
assert.match(boundaryFn, /ITEMS\.ranh/, 'boundaryAt chỉ hỏi lớp nét ranh');
assert.doesNotMatch(boundaryFn, /pointInGeom/, 'hover không lấy cả lòng vùng điều chỉnh');
assert.match(gl, /adjustLotFeatureAt/, 'bấm lô trong vùng vẫn chọn lô');
assert.match(gl, /setFeatureState\(\{ source: ITEMS\.src, id: boundId \}, \{ hover: true \}\)/, 'highlight feature-state hover');
assert.match(gl, /id: `adj-b-\$\{it\.id\}`/, 'ranh có properties.id để promoteId');
assert.match(gl, /const RANH_HOVER = '#60a5fa'/, 'màu hover sáng hơn mặc định');
assert.match(gl, /const RANH_HOVER_W = 4\.6/, 'nét hover dày rõ hơn mặc định 3.2');
assert.match(gl, /tip: adjustBoundaryTipText\(qdProps\)/, 'properties.tip theo mẫu Quyết định số');
assert.match(al, /adjustBoundaryTipText/, 'Leaflet tooltip đồng bộ mẫu tip');
assert.match(tip, /normalizeQdNumber/, 'helper chuẩn hóa số QĐ');

// —— SHELL_V đồng bộ 5 chỗ ——
const gv = read('public/js/gbaVersion.js').match(/SHELL_V = '([^']+)'/)[1];
const sw = read('public/sw.js').match(/SHELL_V = '([^']+)'/)[1];
const html = read('public/index.html');
assert.equal(sw, gv, 'sw.js SHELL_V');
assert.ok(html.includes('SHELL_V ' + gv), 'index.html ghi chú SHELL_V');
assert.ok(html.includes('css/style.css?v=' + gv), 'index.html css v');
assert.ok(html.includes('js/app.js?v=' + gv), 'index.html app v');
assert.ok(gv > '20261222t' || /^2026122[3-9]/.test(gv) || gv >= '20261222u', 'SHELL_V mới hơn origin/main (20261222t)');

console.log('test-dccb-left-panel-hover: OK (SHELL_V ' + gv + ')');
