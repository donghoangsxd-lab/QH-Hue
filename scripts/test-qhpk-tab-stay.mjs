#!/usr/bin/env node
/**
 * Cấp quy hoạch không bị ép về qhc25 sau khi catalog tải xong.
 * - viewLink áp lv cả khi thiếu ly; nhận mã ngắn pk/25/…
 * - chuyenNganh không setLevel('qhc25') trong Promise.all catalog
 * - #qhLevelSelect autocomplete=off
 * - boot MapLibre ẩn qhpk_2000 sau measurePaint
 * SHELL_V đọc động từ gbaVersion.js
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const gba = read('public/js/gbaVersion.js');
const shellM = gba.match(/SHELL_V\s*=\s*'([^']+)'/);
assert.ok(shellM, 'gbaVersion.js phải có SHELL_V');
const shellV = shellM[1];
assert.equal(shellV, '20261211q', `SHELL_V phải là 20261211q, đang ${shellV}`);
assert.ok(read('public/index.html').includes(`app.js?v=${shellV}`), `index.html khớp SHELL_V=${shellV}`);
assert.ok(
  read('public/sw.js').includes(`SHELL_V = '${shellV}'`) || read('public/sw.js').includes(`SHELL_V='${shellV}'`),
  `sw.js khớp SHELL_V=${shellV}`
);

const viewLink = read('public/js/viewLink.js');
assert.match(viewLink, /function levelFromParam/);
assert.match(viewLink, /if \(!hasLy && !hasLv\) return/);
assert.doesNotMatch(
  viewLink,
  /function applyLayers\(q\) \{\s*if \(!q\.has\('ly'\)\) return/
);

const mapLevel = read('public/js/mapLevel.js');
assert.match(mapLevel, /LV_SHORT/);
assert.match(mapLevel, /if \(lvFromUrl\) setLevel\(lvFromUrl/);

const cn = read('public/js/chuyenNganh.js');
assert.match(cn, /setLevel\(getLevel\(\), \{ keepView: true \}\)/);
assert.doesNotMatch(
  cn,
  /Cấp mặc định sau khi catalog gắn ô lớp[\s\S]{0,120}setLevel\('qhc25'/
);
// Cold-open vẫn ép qhc25 lúc init (không phải sau catalog).
assert.match(cn, /setLevel\('qhc25', \{ keepView: true \}\)/);

// Tìm phường (#350): tô ranh, không nhảy trục/cấp — catalog sync setLevel(getLevel()) không đè.
const quick = read('public/js/quickSearch.js');
assert.match(quick, /async function openWardResult/);
assert.doesNotMatch(quick, /goAxis\('hanhchinh'\)/);
const wardFn = quick.match(/async function openWardResult\([\s\S]*?\n\}/);
assert.ok(wardFn, 'openWardResult phải có thân hàm');
assert.doesNotMatch(wardFn[0], /\bsetLevel\b/);
assert.doesNotMatch(wardFn[0], /\bgoAxis\b/);

const boot = read('public/js/maplibre/boot.js');
assert.match(boot, /setPlanVisible\?\.\('qhpk_2000', false\)/);

const html = read('public/index.html');
assert.match(html, /id="qhLevelSelect"[^>]*autocomplete="off"/);

console.log('test-qhpk-tab-stay ok', shellV);
