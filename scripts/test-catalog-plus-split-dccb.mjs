// Pure Node (<1s): cột Thêm tách 2 nút «+ ĐCCB» và «Bổ sung hồ sơ QH», mỗi nút nối đúng handler.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const js = read('public/js/catalogTable.js');
const html = read('public/index.html');
const css = read('public/css/style.css');
const gba = read('public/js/gbaVersion.js');
const sw = read('public/sw.js');

assert.match(js, /class="catalog-add-local"/);
assert.match(js, /\+ ĐCCB/);
assert.match(js, /class="catalog-add-data catalog-add-hoso"/);
assert.match(js, /Bổ sung hồ sơ QH/);
assert.match(js, /function onAddDccbClick\(/);
assert.match(js, /function onAddDataClick\(/);
assert.match(js, /void openSupplementForRow\(btn\)/);
assert.match(js, /openCatalogLocal\(/);
assert.match(js, /focusHoSoSupplement\(tenQH, \{ qmode: 'add' \}\)/);
assert.match(js, /initCatalogLocal\(\{ save: saveLocalDecision, isAdmin \}\)/);
assert.match(js, /from '\.\/catalogLocal\.js'/);
assert.match(js, /closest\('\.catalog-add-local'\)/);
assert.match(js, /closest\('\.catalog-add-data'\)/);

// Hai nút tách trong cùng ô — không gộp một nút + menu.
assert.match(js, /catalog-add-split/);
assert.doesNotMatch(js, /catalog-add-menu/);
assert.doesNotMatch(js, /catalog-add-dccb/);

assert.match(html, /id="catalogLocalPanel"/);
assert.match(html, /id="catalogLocalForm"/);
assert.match(html, /id="btnCatalogLocalOk"/);
assert.match(css, /\.catalog-add-split/);
assert.match(css, /\.catalog-add-local/);
assert.match(css, /\.catalog-local-panel/);

assert.match(gba, /SHELL_V = '20261222zd'/);
assert.match(sw, /SHELL_V = '20261222zd'/);
assert.equal((html.match(/20261222zd/g) || []).length >= 3, true);

assert.ok(fs.existsSync(path.join(root, 'public/js/catalogLocal.js')));
assert.ok(fs.existsSync(path.join(root, 'public/js/decisionPdf.js')));
assert.ok(fs.existsSync(path.join(root, 'public/js/decisionPdfCore.js')));

console.log('OK test-catalog-plus-split-dccb');
