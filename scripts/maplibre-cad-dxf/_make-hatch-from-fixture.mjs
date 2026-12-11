/**
 * Fixture dat-va-tuyen.dxf chỉ có LWPOLYLINE + INSERT (không HATCH).
 * Thẩm định / ĐCCB cần HATCH — dựng bản tạm cùng tọa độ + layer TT16 để chạy UI.
 * Không ghi đè fixture gốc.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = path.join(root, 'scripts/fixtures/entry/dat-va-tuyen.dxf');
const OUT_DIR = path.join(root, 'docs/screenshots/cad-dxf-maplibre/_tmp');

const verts = [
  [562268.751, 1820899.819],
  [562468.751, 1820899.819],
  [562468.751, 1821099.819],
  [562268.751, 1821099.819]
];

function hatchBlock(layer) {
  const lines = [
    '0', 'HATCH',
    '8', layer,
    '10', '0.0',
    '20', '0.0',
    '30', '0.0',
    '210', '0.0',
    '220', '0.0',
    '230', '1.0',
    '2', 'SOLID',
    '70', '1',
    '71', '0',
    '91', '1',
    '92', '2',
    '72', '0',
    '73', '1',
    '93', String(verts.length)
  ];
  for (const [x, y] of verts) {
    lines.push('10', String(x), '20', String(y));
  }
  lines.push('97', '0', '75', '0', '76', '1', '98', '0');
  return lines.join('\n');
}

function ranhPoly() {
  const pad = 40;
  const ring = [
    [verts[0][0] - pad, verts[0][1] - pad],
    [verts[1][0] + pad, verts[1][1] - pad],
    [verts[2][0] + pad, verts[2][1] + pad],
    [verts[3][0] - pad, verts[3][1] + pad]
  ];
  const lines = [
    '0', 'LWPOLYLINE',
    '8', 'RANH_DCCB',
    '90', '4',
    '70', '1'
  ];
  for (const [x, y] of ring) lines.push('10', String(x), '20', String(y));
  return lines.join('\n');
}

function wrap(entities) {
  return ['0', 'SECTION', '2', 'ENTITIES', entities, '0', 'ENDSEC', '0', 'EOF'].join('\n');
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const raw = fs.readFileSync(SRC);
fs.writeFileSync(path.join(OUT_DIR, 'QH - dat-va-tuyen.dxf'), raw);
fs.writeFileSync(path.join(OUT_DIR, 'HT - dat-va-tuyen.dxf'), raw);
fs.writeFileSync(path.join(OUT_DIR, 'KH - dat-va-tuyen.dxf'), raw);
fs.writeFileSync(path.join(OUT_DIR, 'RG - dat-va-tuyen.dxf'), raw);

fs.writeFileSync(
  path.join(OUT_DIR, 'QH-dat-va-tuyen.dxf'),
  wrap(hatchBlock('QHDD_DAT_ODT'))
);
fs.writeFileSync(
  path.join(OUT_DIR, 'HT-dat-va-tuyen.dxf'),
  wrap(hatchBlock('HT_DAT_ODT'))
);
fs.writeFileSync(
  path.join(OUT_DIR, 'DCCB-dat-va-tuyen.dxf'),
  wrap([ranhPoly(), hatchBlock('QHDD_DAT_ODT')].join('\n'))
);

console.log('tmp DXF →', OUT_DIR);
