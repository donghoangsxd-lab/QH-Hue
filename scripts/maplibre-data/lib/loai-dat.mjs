import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.mjs';
import {
  landPatternKey,
  normalizeLoaiDatForCap,
  isQhc10000Cap,
  isSchemeTitleLayer,
  TT16_STYLES
} from '../../../public/js/tt16Symbols.js';
import { LAND_CODES } from '../../../public/js/qhc2045.js';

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

function isExplicitUnknownLabel(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  return /^(chưa\s*xác\s*định|chua\s*xac\s*dinh|unknown|đất\s*khác|dat\s*khac|khác|khac)$/i.test(s)
    || /^đất\s+xây\s+dựng\s+(các\s+)?chức\s+năng\s+khác$/i.test(s)
    || /^qh-qhc\b/i.test(s);
}

/**
 * Chuẩn hóa loai_dat → mã TT16 đúng cấp quy hoạch.
 * QHC 1/10.000 → luôn Mục 02 (C-*); QHPK/QHCT giữ Mục 04 / Mục 05.
 * Ưu tiên: khóa TT16 sẵn có → landPatternKey → CAD (qua landPatternKey) → mã số LAND_CODES (QHC).
 */
export function resolveLoaiDat({ layer = '', name = '', ma = '', loaiDat = '', cap = '' } = {}) {
  const cad = loadCadNames();
  const layerS = String(layer || '').trim();
  const nameS = String(name || '').trim();
  const maS = String(ma || loaiDat || '').trim();
  const forQhc = isQhc10000Cap(cap);

  const finish = (code, source, label, known) => {
    const mapped = normalizeLoaiDatForCap(code, cap);
    return {
      code: mapped || code || 'UNKNOWN',
      source,
      label: label || '',
      known: Boolean(known && mapped && (TT16_STYLES[mapped] || mapped === 'BBC' || mapped === 'SX-VL' || mapped === 'NTR'))
    };
  };

  if (isExplicitUnknownLabel(layerS) || isExplicitUnknownLabel(nameS) || isExplicitUnknownLabel(maS)) {
    return {
      code: maS || layerS || 'UNKNOWN',
      source: 'explicit-unknown',
      label: nameS || layerS,
      known: false
    };
  }

  // Khóa DL nướng sẵn không thắng tên lớp gốc: «nông nghiệp… du lịch», TMDV/hỗn hợp có «du lịch»,
  // hoặc lớp = tên đồ án không có loại đất.
  const bakedTourism = maS === 'DL' || maS === 'C-DL';
  if (bakedTourism && layerS && !TT16_STYLES[layerS]) {
    const via = landPatternKey(layerS, nameS);
    const viaCap = via ? (normalizeLoaiDatForCap(via, cap) || via) : '';
    if (viaCap && viaCap !== 'DL' && viaCap !== 'C-DL') {
      return finish(via, 'layer-over-baked-dl', '', true);
    }
    if (!via && isSchemeTitleLayer(layerS)) {
      return {
        code: 'UNKNOWN',
        source: 'scheme-title',
        label: nameS || layerS,
        known: false
      };
    }
  }

  if (maS && TT16_STYLES[maS]) {
    return finish(maS, 'tt16-key', TT16_STYLES[maS].label || '', true);
  }
  if (layerS && TT16_STYLES[layerS]) {
    return finish(layerS, 'tt16-key', TT16_STYLES[layerS].label || '', true);
  }

  // landPatternKey trước cad-layer-names: CAD thường giữ tên lớp DAT_* chứ không phải khóa TT16.
  const tt16 = landPatternKey(layerS, nameS) || (maS ? landPatternKey(maS, nameS) : '');
  if (tt16) {
    return finish(tt16, 'tt16Symbols.landPatternKey', '', true);
  }

  if (maS && cad[maS]) {
    const via = landPatternKey(maS, nameS);
    return finish(via || maS, 'cad-layer-names', cad[maS], Boolean(via));
  }
  if (layerS && cad[layerS]) {
    const via = landPatternKey(layerS, nameS);
    return finish(via || layerS, 'cad-layer-names', cad[layerS], Boolean(via));
  }

  // QHC 1/10.000: mã số chức năng (LAND_CODES / gServer) → Mục 02.
  if (forQhc && /^\d{1,3}$/.test(maS)) {
    const hit = LAND_CODES[Number(maS)];
    if (hit?.key) return finish(hit.key, 'qhc-land-codes', hit.label || '', true);
  }
  if (forQhc && /^\d{1,3}$/.test(layerS)) {
    const hit = LAND_CODES[Number(layerS)];
    if (hit?.key) return finish(hit.key, 'qhc-land-codes', hit.label || '', true);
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
