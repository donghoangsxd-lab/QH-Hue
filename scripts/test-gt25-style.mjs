#!/usr/bin/env node
/** Unit: parseMapLabel + gt25GisKind + SHELL_V đồng bộ. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const { parseMapLabel } = await import(
  pathToFileURL(path.join(root, 'public/js/maplibre/qhcRoadsGl.js')).href
);
const { gt25GisKind } = await import(
  pathToFileURL(path.join(root, 'public/js/maplibre/gt25GisGl.js')).href
);

assert.equal(parseMapLabel({ kind: 'QL', text: 'QL1A', cls: 'ql' }), 'QL1A');
assert.equal(parseMapLabel('{"kind":"QL","text":"QL1A","cls":"ql"}'), 'QL1A');
assert.equal(parseMapLabel({ FOL: 'Đường vành đai 3' }), 'Đường vành đai 3');
assert.equal(parseMapLabel('{"FOL":"Thể"}'), 'Thể');
assert.equal(parseMapLabel('QL49'), 'QL49');
assert.equal(parseMapLabel(null), '');
assert.equal(parseMapLabel(''), '');

assert.equal(gt25GisKind({
  sector: 'giao-thong', kind: 'quy-hoach', scheme: 'qhc-hue-2045',
  name: 'Cầu giao thông dạng đường', file: '…/cau-giao-thong-dang-duong.geojson'
}), 'bridge');
assert.equal(gt25GisKind({
  sector: 'giao-thong', kind: 'quy-hoach', scheme: 'qhc-hue-2045',
  name: 'Công trình đầu mối giao thông', file: '…/cong-trinh-dau-moi-giao-thong.geojson'
}), 'hub');
assert.equal(gt25GisKind({
  sector: 'giao-thong', kind: 'quy-hoach', scheme: 'qhc-hue-2045',
  name: 'Mạng lưới giao thông đường thủy', file: '…/mang-luoi-giao-thong-duong-thuy.geojson'
}), 'water');
assert.equal(gt25GisKind({
  sector: 'giao-thong', kind: 'quy-hoach', scheme: 'qhc-hue-2045',
  name: 'Mạng lưới giao thông đường bộ', file: '…/mang-luoi-giao-thong-duong-bo.geojson'
}), '');

const gba = fs.readFileSync(path.join(root, 'public/js/gbaVersion.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const m = gba.match(/SHELL_V = '([^']+)'/);
assert.ok(m, 'SHELL_V trong gbaVersion.js');
assert.equal(m[1], '20261211u');
assert.match(sw, new RegExp(`SHELL_V = '${m[1]}'`));
assert.match(html, new RegExp(`v=${m[1]}`));

console.log('test-gt25-style: ok');
