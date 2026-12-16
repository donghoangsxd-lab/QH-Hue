// Phong to bang tong hop truc D: cot trai chia 4 phan cao bang nhau; chu giai khoi 1 cuon duoc, khong bi cat.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const all = fs.readFileSync(path.join(root, 'public/css/style.css'), 'utf8');
const mk = all.indexOf('D LEFT QUARTERS');
assert.ok(mk >= 0, 'thieu khoi D LEFT QUARTERS');
const css = all.slice(mk);
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const rule = (sel) => {
  const i = css.indexOf(sel + ' {');
  assert.ok(i >= 0, 'thieu rule: ' + sel);
  return css.slice(i, css.indexOf('}', i));
};

assert.match(rule('body.bottom-max .bp-part1'), /container-type:\s*size/);
// Mat 2, mat 3 va khoi van tai = dung 1/4 chieu cao cot
assert.match(rule('body.bottom-max .flip-card .flip-face'), /flex:\s*0 0 25cqh/);
assert.match(rule('body.bottom-max .bp-transit'), /flex:\s*0 0 25cqh/);
// Mat 1 + tieu de khoi 1 lap day phan con lai = 1/4
assert.match(rule('body.bottom-max .flip-card .flip-face[data-page="0"]'), /flex:\s*1 1 0/);
assert.match(rule('body.bottom-max .flip-card'), /flex:\s*1 1 0/);
// Chu giai: cuon trong phan 1, khong cat dau
const legend = rule('body.bottom-max #pieLegendDetails');
assert.match(legend, /overflow-y:\s*auto/);
assert.doesNotMatch(legend, /overflow(-y)?:\s*hidden/);
assert.match(legend, /justify-content:\s*(safe center|flex-start)/);
assert.match(rule('body.bottom-max #pieLegendDetails > .pie-legend-row'), /flex:\s*0 0 auto/);
assert.match(rule('body.bottom-max .infra-count-grid'), /overflow-y:\s*auto/);
assert.ok(pkg.scripts.test.includes('scripts/test-d-left-quarters.mjs'), 'test chua co trong npm test');
console.log('test-d-left-quarters: ok');
