#!/usr/bin/env node
/**
 * Danh mục đồ án: nút «Phóng to toàn màn hình» (body.bottom-max) phải bỏ trần max-height 25vh của dock (#232).
 * node scripts/test-catalog-fullscreen.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8').replace(/\r\n/g, '\n');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const cat = fs.readFileSync(path.join(root, 'public/js/catalogTable.js'), 'utf8');

assert.ok(/id="btnCatalogMax"/.test(html), 'có nút btnCatalogMax');
assert.ok(/\$\('btnCatalogMax'\)\?\.addEventListener\('click', \(\) => \{\s*toggleBottomPanelMaximized\(\)/.test(cat), 'btnCatalogMax gọi toggleBottomPanelMaximized');

const base = /\n\.bottom-panel \{([^}]*)\}/.exec(css);
assert.ok(base && /max-height:\s*var\(--bottom-h\)/.test(base[1]), '.bottom-panel giữ max-height dock 25vh');

const max = /\nbody\.bottom-max \.bottom-panel \{([^}]*)\}/.exec(css);
assert.ok(max, 'có rule body.bottom-max .bottom-panel');
assert.ok(/top:\s*0/.test(max[1]), 'bottom-max: top 0');
assert.ok(/max-height:\s*none/.test(max[1]), 'bottom-max phải đặt max-height: none để panel phủ hết chiều cao');

console.log('test-catalog-fullscreen: ok');
