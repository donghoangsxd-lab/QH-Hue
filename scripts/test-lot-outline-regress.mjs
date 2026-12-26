#!/usr/bin/env node
/**
 * Viền lô QHPK/QHCT (planning.js): lớp line có mặt cho mọi plan lô, nằm trên fill/hatch,
 * không maxzoom, và feature viền mang thuộc tính mà baseFilter (allowlist đồ án / bi_thay_the) đọc.
 * node scripts/test-lot-outline-regress.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'public/js/maplibre/planning.js'), 'utf8').replace(/\r\n/g, '\n');

// 1. Layer line: source GeoJSON outline, không maxzoom, không filter riêng khi tạo (filter do applyFilter).
const m = /id: ids\.line,\n\s+type: 'line',\n\s+source: oid,([\s\S]*?)\n    \}, before\);/.exec(src);
assert.ok(m, 'không thấy khối addLayer ids.line');
assert.ok(!/maxzoom/.test(m[1].replace(/\/\/.*$/gm, '')), 'line layer không được có maxzoom');
assert.ok(/minzoom: lineMinZ/.test(m[1]), 'line layer minzoom = lineMinZ (chia đôi hạ về 0)');

// 2. baseFilter đọc ma_do_an / s / bi_thay_the → feature viền phải mang các thuộc tính đó.
const bf = /function baseFilter\(\) \{([\s\S]*?)\n\}/.exec(src);
assert.ok(bf, 'không thấy baseFilter');
const filterProps = new Set([...bf[1].matchAll(/\['get', '([a-z_]+)'\]/g)].map((x) => x[1]));
assert.ok(filterProps.has('ma_do_an') && filterProps.has('bi_thay_the'), 'baseFilter đổi: cập nhật test');
const sp = /function syncPlanOutlines\(plan\) \{([\s\S]*?)\n  \}\n/.exec(src);
assert.ok(sp, 'không thấy syncPlanOutlines');
assert.ok(/lineProps\.ma_do_an\s*=/.test(sp[1]), 'viền phải mang ma_do_an (filter allowlist đồ án)');
assert.ok(/lineProps\.bi_thay_the\s*=/.test(sp[1]), 'viền phải mang bi_thay_the');
assert.ok(/outlineFeaturesFromPolygon\(f, clipZ, lineProps\)/.test(sp[1]));
assert.ok(/tileFragmentDedupKey\(f\)/.test(sp[1]), 'dedup mảnh tile theo bbox + số đỉnh, không chỉ đỉnh đầu');
// Fallback ring mảnh phải bỏ cạnh clip (không stroke ring thô của mảnh tile).
assert.ok(/ringLinesDropClipEdges\(f\.geometry, lineProps, clipZ\)/.test(sp[1]));
assert.ok(!/ringLineFeaturesFromGeom\(f\.geometry/.test(sp[1]));
assert.ok(!/\{ ink \}\)/.test(sp[1]), 'không truyền {ink} trơ trụi');

// 3. Thứ tự: line nâng trên fill/pattern, kể cả pattern gắn muộn.
assert.ok(/function raisePlanLines\(\)/.test(src) && /map\.moveLayer\(line, ANCHOR\.admin\)/.test(src));
assert.ok(/function raisePlanLinesIfNeeded\(\)/.test(src), 'thiếu raisePlanLinesIfNeeded');
const rs = /const runSync = \(\) => \{([\s\S]*?)\n  \};/.exec(src);
assert.ok(rs, 'không thấy runSync');
const iRaise = rs[1].indexOf('raisePlanLinesIfNeeded()');
const iSync = rs[1].indexOf('syncPlanOutlines(plan)');
const iPat = rs[1].indexOf('ensurePatternLayers(');
assert.ok(iPat >= 0 && iRaise > iPat && iSync > iRaise, 'runSync: ensurePatternLayers → raise → syncPlanOutlines');

// 4. Mô phỏng filter: allowlist đồ án loại viền thiếu ma_do_an, giữ viền có ma_do_an.
const allowed = ['qhpk-tt-phia-nam-0f29aa49'];
const pass = (props) => allowed.includes(String(props.ma_do_an ?? props.s ?? ''));
assert.equal(pass({ ink: '#009900' }), false, 'viền cũ chỉ có ink bị filter loại (bug)');
assert.equal(pass({ ink: '#009900', ma_do_an: 'qhpk-tt-phia-nam-0f29aa49' }), true);

console.log('test-lot-outline-regress: OK');
