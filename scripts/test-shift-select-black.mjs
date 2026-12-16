/**
 * Regression: bam lo (mo thong tin do an da luu, session.view) khong duoc phu lo HT/QH
 * "cho xac nhan" to den #111111 len ban do khi Shift chon nhieu lo.
 * Vien lo dang chon: vang #FFD400.
 *
 *   node scripts/test-shift-select-black.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const pr = read('public/js/projectReview.js');
const m = pr.match(/const tileOverlayLot = \(lot\) => !!\(([\s\S]*?)\);/);
assert.ok(m, 'co tileOverlayLot');
const body = m[1];
assert.match(body, /!session\?\.view && lot\.ask/, 'xem thong tin do an: khong tu phu lo ask to den');
assert.match(body, /!session\?\.view && isUnresolvedDecision\(lot\)/, 'xem thong tin do an: khong tu phu lo cho xac nhan');
assert.match(body, /focusMatch\(lot\)/, 'van ve lo khi nguoi dung focus dong');
assert.match(pr, /session = \{[\s\S]*?view: true/, 'openProjectInfo tao session.view');

const lots = read('public/js/maplibre/lots/index.js');
assert.doesNotMatch(lots, /#0ea5e9/, 'vien chon khong con xanh cyan');
assert.equal((lots.match(/#FFD400/g) || []).length, 2, 'vien chon vang #FFD400 (khoi tao + setPaintProperty)');

// Khong an lop: lop HT SDDung va lop vien quy hoach van duoc them/ve.
const ht = read('public/js/maplibre/htLotsGl.js');
assert.match(ht, /id: HT_LINE/);
assert.doesNotMatch(ht, /visibility: 'none'/);

console.log('test-shift-select-black: OK');
