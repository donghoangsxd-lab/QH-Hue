#!/usr/bin/env node
// Quét tên lớp lô (không in hình học) → docs/plan-land-label-audit.json
// Nguồn: data|public/qhpk-pilot su-dung-dat.json hoặc QH-Hue-gt-clip/data/qhpk-pilot.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lotTypeLabel, isHumanLandName } from '../public/js/lotPopup.js';
import { cadLayerName, cadLayerNameTable } from '../public/js/cadLayerNames.js';
import { landPatternKey, TT16_STYLES } from '../public/js/tt16Symbols.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'docs', 'plan-land-label-audit.json');
const table = cadLayerNameTable();

const pilotRoots = [
  path.join(root, 'data', 'qhpk-pilot'),
  path.join(root, 'public', 'data', 'qhpk-pilot'),
  path.join(root, '..', 'QH-Hue-gt-clip', 'data', 'qhpk-pilot'),
  'C:/Users/User/Desktop/DA HTKT Hue T9/CloneGit-Cursor/QH-Hue-gt-clip/data/qhpk-pilot'
];

function isCadLike(layer) {
  const own = String(layer || '').split('→')[0].replace(/\s+/g, ' ').trim();
  if (!own) return false;
  if (/^QH\s*-/i.test(own) && !isHumanLandName(own)) return true;
  return !isHumanLandName(own);
}

const byScheme = new Map();
let scanned = 0;
for (const base of pilotRoots) {
  if (!fs.existsSync(base)) continue;
  for (const slug of fs.readdirSync(base)) {
    const file = path.join(base, slug, 'su-dung-dat.json');
    if (!fs.existsSync(file) || byScheme.has(slug)) continue;
    scanned += 1;
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const layers = new Map();
    for (const p of doc.parcels || []) {
      const layer = String(p.layer || '').trim();
      if (!layer || !isCadLike(layer)) continue;
      const own = layer.split('→')[0].replace(/\s+/g, ' ').trim();
      const label = lotTypeLabel(p);
      const key = landPatternKey(p.layer, p.name || p.lotCode || '');
      const fromTable = !!cadLayerName(own);
      const row = layers.get(own) || {
        layer: own,
        count: 0,
        label,
        tt16Key: key || '',
        tt16Label: (key && TT16_STYLES[key]?.label) || '',
        fromTable,
        fallbackTt16: !fromTable && !isHumanLandName(label),
        needsConfirm: true
      };
      row.count += 1;
      layers.set(own, row);
    }
    if (layers.size) {
      byScheme.set(slug, {
        scheme: slug,
        layers: [...layers.values()].sort((a, b) => b.count - a.count || a.layer.localeCompare(b.layer, 'vi'))
      });
    }
  }
  if (byScheme.size) break;
}

const schemes = [...byScheme.values()].sort((a, b) => a.scheme.localeCompare(b.scheme, 'vi'));
const proposed = Object.entries(table)
  .map(([code, name]) => ({ code, proposedName: name }))
  .sort((a, b) => a.code.localeCompare(b.code));
const flagged = schemes.flatMap((s) => s.layers
  .filter((l) => l.fallbackTt16 || (!l.fromTable && isCadLike(l.layer)))
  .map((l) => ({ scheme: s.scheme, ...l })));

const report = {
  generatedAt: new Date().toISOString(),
  note: 'Mã lớp CAD không phải tên loại đất. Bảng cad-layer-names.json chỉ gồm mã đọc rõ từ chính mã; còn lại tạm lấy nhãn TT16 của ký hiệu lô — owner xác nhận lúc nhập sau.',
  scannedSchemes: scanned,
  schemesWithCadLikeLayers: schemes.length,
  cadLayerNamesProposed: proposed,
  perScheme: schemes,
  flaggedFallbackTt16: flagged
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log('Wrote', OUT, 'schemes', schemes.length, 'proposed', proposed.length, 'flagged', flagged.length);
