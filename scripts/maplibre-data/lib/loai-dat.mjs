import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.mjs';
import { landPatternKey } from '../../../public/js/tt16Symbols.js';

let cadNames = null;
let auditUnknown = null;

function loadCadNames() {
  if (cadNames) return cadNames;
  const p = path.join(ROOT, 'public', 'data', 'cad-layer-names.json');
  cadNames = JSON.parse(fs.readFileSync(p, 'utf8'));
  return cadNames;
}

function loadAuditFallbackLayers() {
  if (auditUnknown) return auditUnknown;
  const p = path.join(ROOT, 'docs', 'plan-land-label-audit.json');
  const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
  const set = new Set();
  for (const row of doc.flaggedFallbackTt16 || []) {
    if (row && row.layer) set.add(String(row.layer));
  }
  auditUnknown = set;
  return auditUnknown;
}

/**
 * Chuẩn hóa loai_dat → mã TT16 (hoặc mã tỉnh QH756).
 * Ưu tiên: landPatternKey(layer, name) → mã CAD trong cad-layer-names → mã số sẵn có.
 */
export function resolveLoaiDat({ layer = '', name = '', ma = '', loaiDat = '' } = {}) {
  const cad = loadCadNames();
  const layerS = String(layer || '').trim();
  const nameS = String(name || '').trim();
  const maS = String(ma || loaiDat || '').trim();

  if (maS && cad[maS]) {
    return { code: maS, source: 'cad-layer-names', label: cad[maS], known: true };
  }
  if (layerS && cad[layerS]) {
    return { code: layerS, source: 'cad-layer-names', label: cad[layerS], known: true };
  }

  const tt16 = landPatternKey(layerS, nameS);
  if (tt16) {
    return { code: tt16, source: 'tt16Symbols.landPatternKey', label: '', known: true };
  }

  // QH756 dùng mã tỉnh số (ma)
  if (/^\d{1,3}$/.test(maS)) {
    return { code: maS, source: 'qh756-ma', label: nameS, known: true };
  }

  const flagged = loadAuditFallbackLayers().has(layerS);
  return {
    code: maS || layerS || 'UNKNOWN',
    source: flagged ? 'audit-flagged' : 'unresolved',
    label: nameS,
    known: false
  };
}

export function isCadLayerCode(code) {
  const cad = loadCadNames();
  return Boolean(cad[String(code || '')]);
}
