// 6 nut truc ben trai (desktop/tablet) tach thanh 6 nut roi, xep deu, mep duoi thang mep duoi nut thu 8 cot phai.
// node scripts/test-axis-buttons-split.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const html = read('public/index.html');
const css = read('public/css/style.css');

// 1. 6 nut la 6 phan tu button rieng trong #axisDock.
const dock = html.slice(html.indexOf('id="axisDock"'));
const dockHtml = dock.slice(0, dock.indexOf('</div>'));
const btns = dockHtml.match(/<button\b[^>]*data-axis-dock="[^"]+"/g) || [];
assert.equal(btns.length, 6, 'phai co dung 6 nut truc');
assert.equal(new Set(btns.map(b => b.match(/data-axis-dock="([^"]+)"/)[1])).size, 6, '6 nut truc phai khac nhau');

// 2. Khoi CSS tach nut: bo nen chung, moi nut co nen/vien/bo goc nhu cot phai, xep deu, can mep duoi.
const i = css.indexOf('/* axis-dock-split');
assert.ok(i > 0, 'thieu khoi axis-dock-split');
const body = css.slice(i).replace(/\s+/g, ' ');
assert.match(body, /@media \(pointer: fine\), \(min-width: 841px\) and \(min-height: 561px\)/, 'chi ap dung desktop/tablet, khong doi dien thoai');
assert.match(body, /\.axis-dock \{[^}]*background: transparent;/, 'phai bo nen chung cua dai 6 nut');
assert.match(body, /\.axis-dock \{[^}]*justify-content: space-between;/, 'phai xep deu 6 nut');
assert.match(body, /\.axis-dock \{[^}]*bottom: calc\(100vh - 12px - 8 \* var\(--tb-btn\) - 42px\);/, 'phai co quy tac can mep duoi voi nut thu 8 cot phai');
assert.match(body, /\.axis-dock button \{[^}]*background: var\(--bg-dark\);[^}]*border-radius: var\(--r-lg\);/, 'moi nut phai co nen va bo goc nhu nut cot phai');
assert.match(body, /\.axis-dock button\.active \{/, 'giu trang thai active');

// 3. Khoi dien thoai van giu dai chung dan het chieu cao.
const rail = css.slice(css.indexOf('/* phone-axis-rail */'), css.indexOf('/* phone-axis-rail-end */'));
assert.match(rail, /bottom:\s*max\(8px,\s*var\(--safe-bottom\)\)/);
console.log('test-axis-buttons-split ok');
