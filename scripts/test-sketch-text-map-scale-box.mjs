#!/usr/bin/env node
/**
 * Pure Node (<1s): scale chữ theo bản đồ + khung box/callout + serialize mũi nhọn + handler chuột phải.
 *   node scripts/test-sketch-text-map-scale-box.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  textMapScaleFactor,
  textDisplayPx,
  makeTextItem,
  normalizeBoxStyle,
  serializeTextExtras,
  classifyTextRightClickTarget,
  applyTextFrameDrag,
  applyTextBoxStyle,
  applyTextMapScale,
  applyItemStyle,
  BOX_STYLES,
  cloneItems
} from '../public/js/maplibre/tools/sketchModel.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// --- 2^(zoom - baseZoom) ---
assert.equal(textMapScaleFactor(14, 14), 1);
assert.equal(textMapScaleFactor(15, 14), 2);
assert.equal(textMapScaleFactor(13, 14), 0.5);
assert.equal(textMapScaleFactor(16, 14), 4);

const locked = makeTextItem({
  id: 't-lock',
  lng: 107.59,
  lat: 16.463,
  text: 'Khóa tỷ lệ',
  sizePx: 16,
  scaleWithMap: true,
  baseZoom: 14
});
assert.equal(textDisplayPx(locked, 14), 16);
assert.equal(textDisplayPx(locked, 15), 32);
assert.equal(textDisplayPx(locked, 13), 8);

const unlocked = makeTextItem({
  id: 't-fix',
  lng: 107.59,
  lat: 16.463,
  text: 'Cố định px',
  sizePx: 22,
  scaleWithMap: false,
  baseZoom: 14
});
assert.equal(textDisplayPx(unlocked, 18), 22);
assert.equal(textDisplayPx(unlocked, 10), 22);

// heightM (Leaflet) đồng bộ với công thức zoom khi cùng base
const viaHeight = makeTextItem({
  id: 't-hm',
  lng: 107.59,
  lat: 16.463,
  text: 'heightM',
  sizePx: 16,
  mapLock: true,
  baseZoom: 14
});
applyTextMapScale(viaHeight, true, { zoom: 14, lat: 16.463 });
assert.ok(viaHeight.heightM > 0);
const px15 = textDisplayPx(viaHeight, 15);
assert.ok(Math.abs(px15 - 32) <= 1, `heightM scale ~2x at +1 zoom, got ${px15}`);

// --- boxStyle none / box / callout ---
assert.deepEqual([...BOX_STYLES], ['none', 'box', 'callout']);
assert.equal(normalizeBoxStyle(undefined), 'none');
assert.equal(normalizeBoxStyle('BOX'), 'box');
assert.equal(normalizeBoxStyle('callout'), 'callout');
assert.equal(normalizeBoxStyle('weird'), 'none');

const callout = makeTextItem({
  id: 't-call',
  lng: 107.59,
  lat: 16.463,
  text: 'Callout',
  sizePx: 16,
  boxStyle: 'callout'
});
assert.equal(callout.boxStyle, 'callout');
assert.ok(callout.pointerLngLat);
assert.equal(typeof callout.pointerLngLat.lng, 'number');
assert.equal(typeof callout.pointerLngLat.lat, 'number');

const plain = makeTextItem({
  id: 't-none',
  lng: 107.59,
  lat: 16.463,
  text: 'Cũ',
  boxStyle: 'none'
});
assert.equal(plain.boxStyle, 'none');
assert.equal(plain.pointerLngLat, null);

// --- serialize / deserialize mũi nhọn ---
const extras = serializeTextExtras(callout);
assert.equal(extras.boxStyle, 'callout');
assert.deepEqual(extras.pointerLngLat, callout.pointerLngLat);
assert.equal(extras.scaleWithMap, false);

const roundTrip = makeTextItem({
  id: 't-rt',
  lng: callout.pts[0].lng,
  lat: callout.pts[0].lat,
  text: callout.text,
  sizePx: callout.sizePx,
  ...serializeTextExtras({
    ...callout,
    scaleWithMap: true,
    mapLock: true,
    baseZoom: 12,
    heightM: 4.5
  })
});
assert.equal(roundTrip.boxStyle, 'callout');
assert.deepEqual(roundTrip.pointerLngLat, callout.pointerLngLat);
assert.equal(roundTrip.scaleWithMap, true);
assert.equal(roundTrip.mapLock, true);
assert.equal(roundTrip.baseZoom, 12);
assert.equal(roundTrip.heightM, 4.5);

const snap = cloneItems([roundTrip]);
assert.equal(snap[0].pointerLngLat.lng, roundTrip.pointerLngLat.lng);
assert.equal(snap[0].boxStyle, 'callout');

// --- handler chuột phải: tip vs box ---
function fakeEl(hit, id = 't1') {
  return {
    dataset: { sketchTextHit: hit, sketchId: id },
    closest(sel) {
      if (sel === '[data-sketch-text-hit]') return this;
      if (sel === '[data-sketch-id]') return this;
      return null;
    }
  };
}
assert.equal(classifyTextRightClickTarget(fakeEl('tip')), 'tip');
assert.equal(classifyTextRightClickTarget(fakeEl('box')), 'box');
assert.equal(classifyTextRightClickTarget(fakeEl('body')), null);
assert.equal(classifyTextRightClickTarget(null), null);
assert.equal(classifyTextRightClickTarget({ closest: () => null }), null);

const tipItem = makeTextItem({
  id: 'drag-tip',
  lng: 107.59,
  lat: 16.463,
  text: 'Tip',
  boxStyle: 'callout',
  pointerLngLat: { lng: 107.591, lat: 16.462 }
});
const tipBefore = { ...tipItem.pointerLngLat };
const boxBefore = { ...tipItem.pts[0] };
applyTextFrameDrag(tipItem, 'tip', { lng: 107.595, lat: 16.46 });
assert.deepEqual(tipItem.pts[0], boxBefore);
assert.equal(tipItem.pointerLngLat.lng, 107.595);
assert.equal(tipItem.pointerLngLat.lat, 16.46);
assert.notDeepEqual(tipItem.pointerLngLat, tipBefore);

const boxItem = makeTextItem({
  id: 'drag-box',
  lng: 107.59,
  lat: 16.463,
  text: 'Box',
  boxStyle: 'callout',
  pointerLngLat: { lng: 107.591, lat: 16.462 }
});
const tipKeep = { ...boxItem.pointerLngLat };
applyTextFrameDrag(boxItem, 'box', { lng: 107.6, lat: 16.47 });
assert.equal(boxItem.pts[0].lng, 107.6);
assert.equal(boxItem.pts[0].lat, 16.47);
assert.deepEqual(boxItem.pointerLngLat, tipKeep);

// --- sửa/thêm/bỏ khung trên text đã tạo ---
const editable = makeTextItem({
  id: 't-edit-frame',
  lng: 107.59,
  lat: 16.463,
  text: 'Chưa khung',
  boxStyle: 'none'
});
assert.equal(editable.boxStyle, 'none');
assert.equal(editable.pointerLngLat, null);

applyTextBoxStyle(editable, 'box');
assert.equal(editable.boxStyle, 'box');
assert.equal(editable.pointerLngLat, null);

applyTextBoxStyle(editable, 'callout');
assert.equal(editable.boxStyle, 'callout');
assert.ok(editable.pointerLngLat, 'callout phải có tọa độ mũi nhọn');
assert.equal(typeof editable.pointerLngLat.lng, 'number');
assert.equal(typeof editable.pointerLngLat.lat, 'number');
const tipSaved = { ...editable.pointerLngLat };

applyTextBoxStyle(editable, 'box');
assert.equal(editable.boxStyle, 'box');
assert.equal(editable.pointerLngLat, null, 'rời callout → gỡ mũi nhọn');

applyTextBoxStyle(editable, 'callout', { pointerLngLat: tipSaved });
assert.deepEqual(editable.pointerLngLat, tipSaved);

applyTextBoxStyle(editable, 'none');
assert.equal(editable.boxStyle, 'none');
assert.equal(editable.pointerLngLat, null);

// applyItemStyle đồng bộ đổi khung (Sửa chữ / palette)
const viaStyle = makeTextItem({
  id: 't-via-style',
  lng: 107.58,
  lat: 16.46,
  text: 'Via',
  boxStyle: 'none'
});
applyItemStyle(viaStyle, { boxStyle: 'callout' });
assert.equal(viaStyle.boxStyle, 'callout');
assert.ok(viaStyle.pointerLngLat);
applyItemStyle(viaStyle, { boxStyle: 'none' });
assert.equal(viaStyle.boxStyle, 'none');
assert.equal(viaStyle.pointerLngLat, null);

const extrasEdit = serializeTextExtras(makeTextItem({
  id: 't-ser',
  lng: 107.59,
  lat: 16.463,
  text: 'Ser',
  boxStyle: 'box'
}));
assert.equal(extrasEdit.boxStyle, 'box');
assert.equal(extrasEdit.pointerLngLat, null);

// --- wiring nguồn MapLibre ---
const modelSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/tools/sketchModel.js'), 'utf8');
assert.match(modelSrc, /textMapScaleFactor|2\s*\*\*\s*\(|Math\.pow\(2/);
assert.match(modelSrc, /scaleWithMap|mapLock/);
assert.match(modelSrc, /boxStyle|callout/);
assert.match(modelSrc, /classifyTextRightClickTarget|applyTextFrameDrag|applyTextBoxStyle/);

const overlaySrc = fs.readFileSync(path.join(root, 'public/js/maplibre/tools/textOverlay.js'), 'utf8');
assert.match(overlaySrc, /beginRightClickDrag|textDisplayPx|sketch-text-tip-handle/);
assert.match(overlaySrc, /sketch-text-edit-box-style|onCommitEdit/);

const indexSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/tools/index.js'), 'utf8');
assert.match(indexSrc, /beginRightClickDrag|classifyTextRightClickTarget|scaleWithMap/);
assert.match(indexSrc, /applyTextBoxStyle|Thêm khung hộp|Bỏ khung|Callout/);

const wireSrc = fs.readFileSync(path.join(root, 'public/js/maplibre/toolbarWire.js'), 'utf8');
assert.match(wireSrc, /sketchTextMapLock|sketchTextBoxStyle/);

const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
assert.match(html, /id="sketchTextMapLock"/);
assert.match(html, /id="sketchTextBoxStyle"/);
assert.match(html, /Khóa cỡ chữ theo tỷ lệ bản đồ/);
const gbaShell = fs.readFileSync(path.join(root, 'public/js/gbaVersion.js'), 'utf8')
  .match(/export const SHELL_V = '(2026\d{4}[a-z]+)'/);
const swShell = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8')
  .match(/const SHELL_V = '(2026\d{4}[a-z]+)'/);
assert.ok(gbaShell, 'gbaVersion.js SHELL_V đúng định dạng 2026\\d{4}[a-z]+');
assert.ok(swShell, 'sw.js SHELL_V đúng định dạng 2026\\d{4}[a-z]+');
assert.equal(gbaShell[1], swShell[1], 'gbaVersion.js và sw.js SHELL_V phải khớp');
assert.match(html, new RegExp(`SHELL_V ${gbaShell[1]}|v=${gbaShell[1]}`));

// Leaflet đã có sẵn mapLock — ghi nhận trong test để PR mô tả
const leafletSrc = fs.readFileSync(path.join(root, 'public/js/sketchLayer.js'), 'utf8');
assert.match(leafletSrc, /mapLock|heightM|refreshMapLockedTexts/);

console.log('ok test-sketch-text-map-scale-box (scale + box/callout + edit frame + rmb handlers)');
