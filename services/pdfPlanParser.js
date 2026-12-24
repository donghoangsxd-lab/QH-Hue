// Trích xuất metadata PDF quy hoạch từ lớp chữ / tên file + so khớp mờ danh mục đồ án.
// Thuần JS (không PDF.js / không LLM) — dùng chung server (CJS) và client (mirror ESM).

'use strict';

const DOC_KINDS = new Set(['decision', 'regulation', 'explanation', 'drawing', 'other']);
const MIN_MEANINGFUL = 40;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function cleanLine(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

function fold(s) {
  return cleanLine(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
}

function tokensOf(s) {
  return fold(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function normalizeQd(num, tail) {
  let token = String(tail || '').replace(/\./g, '').toUpperCase();
  token = token.replace(/Đ/g, 'D');
  if (token.startsWith('QD')) token = `QĐ${token.slice(2)}`;
  if (!token.startsWith('QĐ')) token = `QĐ-${token.replace(/^-+/, '')}`;
  if (token === 'QĐ') token = 'QĐ-UBND';
  token = token.replace(/TTG$/i, 'TTg');
  return `${num}/${token}`;
}

function qdDigits(s) {
  const m = String(s || '').match(/(\d{1,6})/);
  return m ? m[1] : '';
}

function detectLocalAdjustment(text, fileName) {
  const flat = fold(`${text || ''} ${fileName || ''}`);
  if (/\bdccb\b/.test(flat)) return true;
  if (/dieu chinh cuc bo/.test(flat)) return true;
  if (/cuc bo quy hoach/.test(flat)) return true;
  if (/dieu chinh\s+cuc\s*bo/.test(flat)) return true;
  return false;
}

function detectDocKind(text, fileName, isLocal) {
  const flat = fold(`${text || ''} ${fileName || ''}`);
  if (/thuyet minh|thuyetminh|\btm\b/.test(flat) && !/quyet dinh|quy dinh quan ly/.test(flat.slice(0, 80))) {
    if (/thuyet minh/.test(flat) || /\(tm\)|_tm_|-tm-/.test(flat)) return 'explanation';
  }
  if (/quy dinh quan ly|quy che quan ly|qdql|\bqlqh\b/.test(flat)) return 'regulation';
  if (/ban ve|mat bang|ban do quy hoach|\.dwg|ban ve quy hoach/.test(flat) && !/quyet dinh/.test(flat)) {
    return 'drawing';
  }
  if (isLocal || /quyet dinh|\bqd\b|\/qd-|so:\s*\d/.test(flat)) return 'decision';
  if (/phe duyet quy hoach|dieu chinh quy hoach/.test(flat)) return 'decision';
  return 'other';
}

function agencyFromHeader(text) {
  const head = String(text || '').slice(0, 1200);
  const flat = fold(head);
  if (/thu tuong chinh phu/.test(flat)) return 'Thủ tướng Chính phủ';
  const hit = head.match(/(?:ỦY\s*BAN\s*NHÂN\s*DÂN|UY\s*BAN\s*NHAN\s*DAN)(?:\s+[^\n]{0,80}|\s*\n\s*[^\n]{0,80})?/i);
  if (!hit) {
    if (/ubnd\s+thanh\s+pho\s+hue|ubnd\s+tp\.?\s*hue/.test(flat)) return 'UBND thành phố Huế';
    if (/ubnd\s+tinh/.test(flat)) return 'UBND tỉnh';
    return '';
  }
  const line = cleanLine(hit[0]).replace(/\s+(CỘNG HÒA|CONG HOA|Độc lập|Doc lap).*$/i, '');
  const key = fold(line);
  if (/thanh pho hue|tp hue|tp\.?\s*hue/.test(key)) return 'UBND thành phố Huế';
  if (/tinh\s+/.test(key)) {
    const name = cleanLine(line.replace(/^.*?(tỉnh|tinh)\s+/i, ''));
    return name ? `UBND tỉnh ${name}` : 'UBND tỉnh';
  }
  if (/huyen|thi xa|thanh pho/.test(key)) {
    return cleanLine(line.replace(/ủy ban nhân dân|uy ban nhan dan/i, 'UBND'));
  }
  return cleanLine(line.replace(/ỦY BAN NHÂN DÂN|UY BAN NHAN DAN/i, 'UBND'));
}

function extractDecisionNo(text, fileName) {
  const flat = cleanLine(text);
  const num = flat.match(/S[ốo]\s*:?\s*(\d{1,6})\s*\/\s*([A-Za-zĐđ][A-Za-z0-9Đđ.\-]{1,28})/i);
  if (num) return normalizeQd(num[1], num[2]);

  const name = String(fileName || '');
  const fromName = name.match(/(?:Q[ĐĐD]\.?|QD\.?)\s*[.\-_ ]?\s*(\d{1,6})(?:\s*\/\s*([A-Za-zĐđ][A-Za-z0-9Đđ.\-]{1,20}))?/i)
    || name.match(/\b(\d{1,6})\s*\/\s*(Q[ĐĐD]-?[A-Za-z0-9.\-]{1,20})/i);
  if (fromName) {
    if (fromName[2]) return normalizeQd(fromName[1], fromName[2]);
    return normalizeQd(fromName[1], 'QĐ-UBND');
  }
  return '';
}

function extractDecisionDate(text, fileName) {
  const flat = cleanLine(text);
  const dmy = flat.match(/ng[àa]y\s+(\d{1,2})\s+th[áa]ng\s+(\d{1,2})\s+n[ăa]m\s+(\d{4})/i)
    || flat.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})\b/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${pad2(day)}/${pad2(month)}/${dmy[3]}`;
    }
  }
  const yearOnly = String(fileName || '').match(/\((\d{4})\)/);
  if (yearOnly) return yearOnly[1];
  const yearLoose = String(fileName || '').match(/(?:^|[^\d])(20\d{2})(?:[^\d]|$)/);
  if (yearLoose && !extractDecisionNo(text, '')) return yearLoose[1];
  return '';
}

function parseArea(text) {
  const flat = cleanLine(text);
  const ctx = flat.match(/(?:quy\s*m[ôo]\s*)?(?:di[ệe]n\s*t[íi]ch|ph[ạa]m\s*vi\s*l[ậa]p\s*quy\s*ho[ạa]ch)[^.\n]{0,80}?([\d.,]+)\s*(ha|m2|m²)/i)
    || flat.match(/\b([\d.,]+)\s*(ha|m2|m²)\b/i);
  if (!ctx) return { areaHa: null, areaText: '' };
  const rawNum = ctx[1].replace(/\./g, '').replace(',', '.');
  const n = Number(rawNum);
  if (!(n > 0) || !Number.isFinite(n)) return { areaHa: null, areaText: '' };
  const unit = fold(ctx[2]);
  let areaHa = n;
  if (unit === 'm2' || unit === 'm²') areaHa = n / 10000;
  const areaText = unit.startsWith('ha')
    ? `${String(ctx[1]).trim()} ha`
    : `${String(ctx[1]).trim()} m² (~${areaHa % 1 ? areaHa.toFixed(4) : areaHa} ha)`;
  return { areaHa, areaText };
}

function parsePopulation(text) {
  const flat = cleanLine(text);
  const ctx = flat.match(/(?:quy\s*m[ôo]\s*)?d[âa]n\s*s[ốo][^.\n]{0,60}?([\d.,]+)\s*(người|nguoi|dân|dan)?/i);
  if (!ctx) return { population: null, populationText: '' };
  const rawNum = ctx[1].replace(/\./g, '').replace(',', '');
  const n = Number(rawNum);
  if (!(n > 0) || !Number.isFinite(n) || n > 50_000_000) return { population: null, populationText: '' };
  const populationText = `${n.toLocaleString('vi-VN')} người`;
  return { population: n, populationText };
}

function suggestTitle(text, fileName, meta) {
  const flat = cleanLine(text);
  const viec = flat.match(/V[ềe]\s*vi[ệe]c\s+(.{12,220}?)(?=\s+(?:ỦY BAN|UY BAN|THỦ TƯỚNG|THU TUONG|Căn cứ|Can cu|QUYẾT ĐỊNH|QUYET DINH|Điều\s*1)\b|$)/i);
  if (viec) return cleanLine(viec[1]).replace(/[.;]$/, '').slice(0, 200);
  const base = String(fileName || '').replace(/\.pdf$/i, '');
  const cleaned = cleanLine(base
    .replace(/^\(\d{4}\)\s*/i, '')
    .replace(/Q[ĐĐD]\.?\s*\d{1,6}(?:\s*\/\s*[A-Za-zĐđ\-]+)?\s*[-–—]?\s*/i, '')
    .replace(/^[-–—\s]+/, ''));
  if (cleaned.length >= 8) return cleaned.slice(0, 200);
  if (meta && meta.decisionNo) return `Quyết định ${meta.decisionNo}`;
  return '';
}

function detectPlanLevel(text, fileName) {
  const flat = fold(`${text || ''} ${fileName || ''}`);
  if (/\bqhct\b|quy hoach chi tiet/.test(flat)) return 'QHCT';
  if (/\bqhc\b|quy hoach chung/.test(flat) && !/qhct|chi tiet|phan khu/.test(flat)) return 'QHC';
  if (/\bqhpk\b|quy hoach phan khu|phan khu/.test(flat)) return 'QHPK';
  return '';
}

/**
 * @param {{ text?: string, fileName?: string }} input
 * @returns {object} extractedMeta
 */
function parsePlanPdfMeta(input) {
  const fileName = String((input && input.fileName) || '');
  const text = String((input && input.text) || '').replace(/\u00a0/g, ' ');
  const meaningful = cleanLine(text).replace(/\s+/g, '').length;
  const isScanPdf = meaningful < MIN_MEANINGFUL;

  const sourceText = isScanPdf ? '' : text;
  const isLocalAdjustment = detectLocalAdjustment(sourceText || text, fileName);
  const decisionNo = extractDecisionNo(sourceText, fileName)
    || (isScanPdf ? extractDecisionNo('', fileName) : '');
  const decisionDate = extractDecisionDate(sourceText, fileName)
    || (isScanPdf ? extractDecisionDate('', fileName) : '');
  let approvingAgency = agencyFromHeader(sourceText);
  if (!approvingAgency && /\/QĐ-TT[gG]$/i.test(decisionNo)) approvingAgency = 'Thủ tướng Chính phủ';
  if (!approvingAgency && isScanPdf && /hue|thua thien/i.test(fold(fileName))) {
    approvingAgency = 'UBND thành phố Huế';
  }

  const area = isScanPdf ? { areaHa: null, areaText: '' } : parseArea(sourceText);
  const pop = isScanPdf ? { population: null, populationText: '' } : parsePopulation(sourceText);
  const docKind = detectDocKind(sourceText, fileName, isLocalAdjustment);
  const planLevel = detectPlanLevel(sourceText, fileName);
  const draft = {
    decisionNo,
    docKind,
    isLocalAdjustment
  };
  const suggestedTitle = suggestTitle(sourceText, fileName, draft);

  return {
    docKind,
    isLocalAdjustment,
    decisionNo,
    decisionDate,
    approvingAgency,
    areaHa: area.areaHa,
    areaText: area.areaText,
    population: pop.population,
    populationText: pop.populationText,
    planLevel,
    suggestedTitle,
    isScanPdf,
    scanNote: isScanPdf
      ? 'PDF dạng ảnh scan — đã đọc từ tên file, có thể chỉnh/bổ sung thêm'
      : '',
    sourceFileName: fileName.split(/[/\\]/).pop() || fileName
  };
}

function scoreDecisionMatch(metaQd, projectQd) {
  const a = fold(metaQd);
  const b = fold(projectQd);
  if (!a || !b) return 0;
  if (a === b) return 40;
  const da = qdDigits(a);
  const db = qdDigits(b);
  if (da && db && da === db) return 32;
  return 0;
}

function scoreNameMatch(meta, project) {
  const hay = tokensOf([
    meta.suggestedTitle,
    meta.sourceFileName,
    meta.decisionNo
  ].filter(Boolean).join(' '));
  const needle = tokensOf([
    project.tenQH || project.name || project.Ten || '',
    project.tenTomTat || project.TenTomTat || project.short || '',
    project.tenDayDu || ''
  ].filter(Boolean).join(' '));
  if (!hay.length || !needle.length) return 0;
  const setH = new Set(hay);
  let hit = 0;
  for (const t of needle) {
    if (setH.has(t)) hit += 1;
  }
  const ratio = hit / Math.max(needle.length, 1);
  return Math.round(ratio * 35);
}

function scoreWardMatch(meta, project) {
  const wards = Array.isArray(project.wards)
    ? project.wards
    : String(project.ward || project.phuong || project.diaBan || '').split(/[,;]/);
  const blob = fold([meta.suggestedTitle, meta.sourceFileName].filter(Boolean).join(' '));
  if (!blob) return 0;
  let best = 0;
  for (const w of wards) {
    const fw = fold(w);
    if (fw.length >= 4 && blob.includes(fw)) best = Math.max(best, 15);
    else {
      const parts = tokensOf(w).filter((t) => t.length >= 4);
      for (const p of parts) {
        if (blob.includes(p)) best = Math.max(best, 10);
      }
    }
  }
  return best;
}

function scoreLevelMatch(meta, project) {
  const want = String(meta.planLevel || '').toUpperCase();
  if (!want) return 0;
  const got = String(project.level || project.cap || project.planLevel || '').toUpperCase();
  if (got && got === want) return 10;
  const name = fold(project.tenQH || project.name || '');
  if (want === 'QHPK' && /qhpk|phan khu/.test(name)) return 8;
  if (want === 'QHCT' && /qhct|chi tiet/.test(name)) return 8;
  if (want === 'QHC' && /\bqhc\b|quy hoach chung/.test(name)) return 8;
  return 0;
}

/**
 * @param {object} meta — kết quả parsePlanPdfMeta
 * @param {Array<object>} catalog — state.projectCatalog hoặc dòng sổ tay
 * @param {number} [limit=3]
 */
function matchProjects(meta, catalog, limit = 3) {
  const list = Array.isArray(catalog) ? catalog : [];
  const scored = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const tenQH = String(p.tenQH || p.name || p.Ten || '').trim();
    if (!tenQH) continue;
    let score = 0;
    score += scoreDecisionMatch(meta && meta.decisionNo, p.quyetDinh || p.decisionNo || (p.decision && p.decision.name) || '');
    score += scoreNameMatch(meta || {}, p);
    score += scoreWardMatch(meta || {}, p);
    score += scoreLevelMatch(meta || {}, p);
    if (score < 8) continue;
    const confidence = Math.min(99, Math.round(score));
    scored.push({
      tenQH,
      tenTomTat: String(p.tenTomTat || p.TenTomTat || p.short || ''),
      level: String(p.level || p.cap || ''),
      quyetDinh: String(p.quyetDinh || p.decisionNo || ''),
      ward: Array.isArray(p.wards) ? p.wards.filter(Boolean).join(', ') : String(p.ward || ''),
      score,
      confidence,
      key: String(p.slug || p.maDoAn || p.id || tenQH)
    });
  }
  scored.sort((a, b) => b.score - a.score || a.tenQH.localeCompare(b.tenQH, 'vi'));
  const top = scored.slice(0, Math.max(1, Number(limit) || 3));
  return top;
}

function docKindLabel(kind, isLocal) {
  const k = String(kind || '');
  if (k === 'decision') return isLocal ? 'QĐ Điều chỉnh cục bộ' : 'QĐ Phê duyệt QH';
  if (k === 'regulation') return 'Quy định quản lý';
  if (k === 'explanation') return 'Thuyết minh';
  if (k === 'drawing') return 'Bản vẽ';
  return 'Khác';
}

/** Map docKind → role gắn hồ sơ đồ án (projectStore). decision → quyết định chính. */
function docKindToAttachRole(kind) {
  const k = String(kind || '');
  if (k === 'decision') return 'phe-duyet';
  if (k === 'regulation') return 'quy-dinh';
  if (k === 'explanation') return 'thuyet-minh';
  return '';
}

function sanitizeExtractedMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const docKind = DOC_KINDS.has(raw.docKind) ? raw.docKind : 'other';
  const areaHa = raw.areaHa == null || raw.areaHa === '' ? null : Number(raw.areaHa);
  const population = raw.population == null || raw.population === '' ? null : Number(raw.population);
  return {
    docKind,
    isLocalAdjustment: !!raw.isLocalAdjustment,
    decisionNo: cleanLine(raw.decisionNo).slice(0, 80),
    decisionDate: cleanLine(raw.decisionDate).slice(0, 20),
    approvingAgency: cleanLine(raw.approvingAgency).slice(0, 160),
    areaHa: Number.isFinite(areaHa) && areaHa > 0 ? areaHa : null,
    areaText: cleanLine(raw.areaText).slice(0, 80),
    population: Number.isFinite(population) && population > 0 ? Math.round(population) : null,
    populationText: cleanLine(raw.populationText).slice(0, 80),
    planLevel: cleanLine(raw.planLevel).slice(0, 12).toUpperCase(),
    suggestedTitle: cleanLine(raw.suggestedTitle).slice(0, 200),
    isScanPdf: !!raw.isScanPdf,
    scanNote: cleanLine(raw.scanNote).slice(0, 200),
    sourceFileName: cleanLine(raw.sourceFileName).slice(0, 180)
  };
}

function sanitizeMatchedProject(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const tenQH = cleanLine(raw.tenQH || raw.name).slice(0, 240);
  if (!tenQH && raw.isNew !== true) return null;
  return {
    tenQH,
    key: cleanLine(raw.key || raw.slug || tenQH).slice(0, 120),
    docKind: DOC_KINDS.has(raw.docKind) ? raw.docKind : 'decision',
    confidence: Math.min(99, Math.max(0, Number(raw.confidence) || 0)),
    isNew: !!raw.isNew,
    isLocalAdjustment: !!raw.isLocalAdjustment
  };
}

module.exports = {
  fold,
  tokensOf,
  parsePlanPdfMeta,
  matchProjects,
  docKindLabel,
  docKindToAttachRole,
  sanitizeExtractedMeta,
  sanitizeMatchedProject,
  DOC_KINDS,
  MIN_MEANINGFUL
};
