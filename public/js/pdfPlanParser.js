// Mirror ESM của services/pdfPlanParser.js — trích xuất metadata PDF quy hoạch + khớp đồ án (trình duyệt).
// Đọc lớp chữ qua PDF.js (cùng CDN decisionPdf.js). Không gửi file lên máy chủ để OCR.

const PDFJS_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const DOC_KINDS = new Set(['decision', 'regulation', 'explanation', 'drawing', 'other']);
const MIN_MEANINGFUL = 40;

/** Từ chung ít giá trị khi khớp tên đồ án (fold ASCII). */
const MATCH_STOP = new Set([
  'qhpk', 'qhct', 'qhc', 'khu', 'vuc', 'phuong', 'xa', 'thi', 'tran',
  'thanh', 'pho', 'hue', 'do', 'thi', 'quy', 'hoach', 'phan', 'chi', 'tiet',
  'dieu', 'chinh', 'phe', 'duyet', 'moi', 'den', 'nam', 'tp', 'tinh',
  'thua', 'thien', 'cuc', 'bo', 'dccb', 'ban', 'hanh', 'quyet', 'dinh'
]);

function pad2(n) {
  return String(n).padStart(2, '0');
}

function cleanLine(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

export function fold(s) {
  return cleanLine(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
}

/** Fold giữ phân biệt â/ă, ê, ô/ơ, ư — tránh nhầm Hương Vân / Hương Văn. */
export function foldShape(s) {
  return cleanLine(s)
    .toLowerCase()
    .replace(/ă/g, 'a\u0001')
    .replace(/â/g, 'a\u0002')
    .replace(/ê/g, 'e\u0002')
    .replace(/ô/g, 'o\u0002')
    .replace(/ơ/g, 'o\u0001')
    .replace(/ư/g, 'u\u0001')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

export function foldCompact(s) {
  return fold(s).replace(/\s+/g, '');
}

function asciiToken(t) {
  return String(t || '').replace(/[\u0001\u0002]/g, '');
}

/** Giữ chữ cái đơn cạnh «khu» (Khu A/B/C/D/E); bỏ mảnh một chữ do PDF tách «Dương», «Điều». */
function keepMatchTokens(tokens) {
  return tokens.filter((t, i) => {
    const ascii = asciiToken(t);
    if (ascii.length >= 2) return true;
    if (!/^[a-z]$/.test(ascii)) return false;
    const prev = asciiToken(tokens[i - 1]);
    const next = asciiToken(tokens[i + 1]);
    return prev === 'khu' || next === 'khu';
  });
}

export function tokensOf(s) {
  return keepMatchTokens(
    fold(s)
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  );
}

function tokensShape(s) {
  return keepMatchTokens(
    foldShape(s)
      .replace(/[^a-z0-9\u0001\u0002]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
  );
}

const PHRASE_FIXES = [
  [/dân\s*sốhiệntrạng/gi, 'Dân số hiện trạng'],
  [/dân\s*sốquyhoạch/gi, 'Dân số quy hoạch'],
  [/quyếtđịnh/gi, 'Quyết định'],
  [/điệuchỉnhcụcbộ/gi, 'điều chỉnh cục bộ'],
  [/điệuchỉnh\s*cụcbộ/gi, 'điều chỉnh cục bộ'],
  [/cụcbộ/gi, 'cục bộ'],
  [/hiệntrạng/gi, 'hiện trạng'],
  [/quyhoạch/gi, 'quy hoạch'],
  [/phânkhu/gi, 'phân khu'],
  [/chitiết/gi, 'chi tiết'],
  [/diệntích/gi, 'diện tích'],
  [/quymô/gi, 'quy mô'],
  [/đấtđai/gi, 'đất đai'],
  [/ủyban/gi, 'Ủy ban'],
  [/nhândân/gi, 'nhân dân'],
  [/thànhphố/gi, 'thành phố'],
  [/căncứ/gi, 'Căn cứ'],
  [/tờtrình/gi, 'Tờ trình']
];

function normalizePdfTextLine(line) {
  let s = String(line || '');

  // /QĐ- bị tách (giữ xuống dòng giữa các dòng riêng)
  s = s.replace(/\/\s*Q\s*[ĐĐD]\s*[\-\u2013\u2014]\s*/gi, '/QĐ-');
  s = s.replace(/\bQ\s*[ĐĐD]\s*[\-\u2013\u2014]\s*/gi, 'QĐ-');
  s = s.replace(/\/\s*Q\s*[ĐĐD](?=\s*[A-Za-z])/gi, '/QĐ-');
  s = s.replace(/\bQ\s*[ĐĐD]\b/gi, 'QĐ');

  const isSingleLetter = (w) => {
    const t = String(w || '').replace(/[.:;,]/g, '');
    if (!t) return false;
    return /^[A-Za-zÀ-ỹĐđ]$/u.test(t) || /^[A-Za-zÀ-ỹĐđ][\u0300-\u036f]+$/u.test(t);
  };

  const words = s.split(/[ \t]+/).filter(Boolean);
  const out = [];
  let buf = '';
  let bufPunct = '';
  for (const w of words) {
    const punct = (w.match(/[.:;,]+$/g) || [])[0] || '';
    const core = punct ? w.slice(0, -punct.length) : w;
    if (core && isSingleLetter(core)) {
      buf += core;
      bufPunct = punct || bufPunct;
    } else {
      if (buf) {
        out.push(buf + (bufPunct || ''));
        buf = '';
        bufPunct = '';
      }
      out.push(w);
    }
  }
  if (buf) out.push(buf + (bufPunct || ''));

  // PDF.js tách giữa từ: "Khoả ng", "đ ai" — gộp tiền tố 1–4 chữ + mảnh 1–2
  const merged = [];
  for (let i = 0; i < out.length; i += 1) {
    const cur = out[i];
    if (merged.length) {
      const prev = merged[merged.length - 1];
      const prevPunct = (prev.match(/[.:;,]+$/g) || [])[0] || '';
      const prevCore = prevPunct ? prev.slice(0, -prevPunct.length) : prev;
      const curPunct = (cur.match(/[.:;,]+$/g) || [])[0] || '';
      const curCore = curPunct ? cur.slice(0, -curPunct.length) : cur;
      const prevLen = prevCore.length;
      const isCoda = /^(?:ng|nh|ch|[cmnpt])$/i.test(curCore);
      const isShortLower = /^[a-zà-ỹđ]{1,2}$/u.test(curCore);
      if (
        !prevPunct
        && /^[A-Za-zÀ-ỹĐđ]{1,4}$/u.test(prevCore)
        && isShortLower
        && (prevLen === 1 || (prevLen >= 3 && prevLen <= 4 && isCoda))
      ) {
        merged[merged.length - 1] = prevCore + curCore + (curPunct || '');
        continue;
      }
    }
    merged.push(cur);
  }

  s = merged.join(' ');
  s = s
    .replace(/\s+([:;,./])/g, '$1')
    .replace(/([\/])\s+/g, '$1')
    .replace(/-\s+/g, '-');

  for (const [re, rep] of PHRASE_FIXES) s = s.replace(re, rep);
  return s;
}

/**
 * Gộp khoảng trắng lỗi do PDF.js tách glyph tiếng Việt (giữ nguyên xuống dòng).
 * VD: "S ố : 2882 /Q Đ -UBND" → "Số: 2882/QĐ-UBND"
 */
export function normalizePdfTextSpacing(text) {
  let s = String(text || '').replace(/\u00a0/g, ' ');
  // QĐ- cắt cụt giữa hai dòng: "4904/QĐ-\nUBND"
  s = s.replace(/\/\s*Q\s*[ĐĐD]\s*[\-\u2013\u2014]\s*[\r\n]+\s*/gi, '/QĐ-');
  s = s.replace(/\bQ\s*[ĐĐD]\s*[\-\u2013\u2014]\s*[\r\n]+\s*/gi, 'QĐ-');
  return s.split(/\r?\n/).map(normalizePdfTextLine).join('\n');
}

function headerEndIndex(text) {
  const s = String(text || '');
  let end = Math.min(s.length, 2800);
  // Không dùng \b sau chữ Việt — JS \b chỉ ASCII nên «cứ\b» / «ĐỊNH\b» hay trượt
  const markers = [
    /\n\s*Căn\s*cứ(?=\s|[.:]|$)/i,
    /\n\s*Can\s*cu(?=\s|[.:]|$)/i,
    /(?:^|\n)\s*QUYẾT\s*ĐỊNH\s*:/i,
    /(?:^|\n)\s*QUYET\s*DINH\s*:/i
  ];
  for (const re of markers) {
    const m = s.search(re);
    if (m > 40 && m < end) end = m;
  }
  return end;
}

function headerRegion(text) {
  const s = String(text || '');
  return s.slice(0, headerEndIndex(s));
}

/** Tiêu đề + Về việc + Điều 1 — tuyệt đối không lấy khối Căn cứ (tránh QĐ ĐCCB cũ). */
function titleAndDieu1Region(text) {
  const s = String(text || '');
  let chunk = headerRegion(s);
  const viec = s.match(
    /V[ềe]\s*vi[ệe]c\s+[\s\S]{8,500}?(?=\n\s*(?:Căn\s*cứ|Can\s*cu|QUYẾT\s*ĐỊNH|QUYET\s*DINH|Điều\s*1|Dieu\s*1)(?=\s|[.:]|$)|$)/i
  );
  if (viec) chunk = `${chunk}\n${viec[0].split(/\n\s*Căn\s*cứ|\n\s*Can\s*cu/i)[0]}`;
  const dieu1 = s.match(/(?:^|\n)\s*(?:Điều|Dieu)\s*1[.\s:][\s\S]{0,900}?(?=(?:^|\n)\s*(?:Điều|Dieu)\s*2(?=\s|[.:]|$)|$)/i);
  if (dieu1) {
    chunk = `${chunk}\n${dieu1[0].split(/\n\s*Căn\s*cứ|\n\s*Can\s*cu/i)[0]}`;
  }
  // Tên file vẫn xét riêng trong detectLocalAdjustment
  return chunk;
}

function normalizeQd(num, tail) {
  let token = String(tail || '').replace(/\./g, '').replace(/\s+/g, '').toUpperCase();
  token = token.replace(/Đ/g, 'D');
  if (token.startsWith('QD')) token = `QĐ${token.slice(2)}`;
  if (!token.startsWith('QĐ')) token = `QĐ-${token.replace(/^-+/, '')}`;
  if (token === 'QĐ' || token === 'QĐ-') token = 'QĐ-UBND';
  token = token.replace(/TTG$/i, 'TTg');
  return `${num}/${token}`;
}

function qdDigits(s) {
  const m = String(s || '').match(/(\d{1,6})/);
  return m ? m[1] : '';
}

function isPresentationTail(tail) {
  const t = fold(String(tail || '')).replace(/\s+/g, '').replace(/đ/g, 'd');
  if (!t) return false;
  // Tờ trình / Thẩm định SXD — không phải số QĐ
  if (/^(ttr|td|ttrsxd|tdsxd|qd-?ttr|qd-?td)/.test(t)) return true;
  if (/ttr-?sxd|td-?sxd|qd-?ttr|qd-?td/.test(t)) return true;
  return false;
}

function detectLocalAdjustment(text, fileName) {
  const zone = titleAndDieu1Region(text);
  const flat = fold(`${zone}`);
  const fileFlat = fold(fileName || '');
  // Tiêu đề / Điều 1 (không dùng khối Căn cứ); cho phép «(cục bộ)»
  const dccbRe = /dieu\s+chinh\s*\(?\s*cuc\s+bo\s*\)?/;
  if (/\bdccb\b/.test(flat) || /\bdccb\b/.test(fileFlat)) return true;
  if (dccbRe.test(flat) || dccbRe.test(fileFlat)) return true;
  if (/cuc bo quy hoach/.test(flat) || /cuc bo quy hoach/.test(fileFlat)) return true;
  return false;
}

function compactFold(s) {
  return fold(s).replace(/\s+/g, '');
}

function regulationPhrase(s) {
  const compact = compactFold(s);
  return /quydinhquanly|quychequanly|qdql|qlqh/.test(compact);
}

/** «Về việc …» — căn cứ để biết QĐ phê duyệt đồ án hay ban hành quy định. */
function decisionSubject(text) {
  const flat = fold(cleanLine(text));
  const m = flat.match(/ve viec\s+(.{8,280}?)(?=\s+(?:uy ban|thu tuong|can cu|quyet dinh|dieu\s*1)\b|$)/);
  return m ? m[1] : '';
}

/**
 * Quy định quản lý được nhận khi là văn bản riêng, thuyết minh đính kèm,
 * hoặc quyết định ban hành / phê duyệt quy định. QĐ phê duyệt đồ án mà Điều 2
 * chỉ «ban hành kèm theo quy định» vẫn là quyết định.
 */
function isRegulationDocument(text, fileName) {
  const fileFlat = fold(fileName || '');
  const header = fold(headerRegion(text));
  const subject = decisionSubject(text);
  const subjectCompact = subject.replace(/\s+/g, '');
  const lead = fold(String(text || '')).slice(0, 500);
  const leadCompact = lead.replace(/\s+/g, '');

  const issuesRegulation = /(?:banhanh|pheduyet)(?:kemtheo)?(?:quydinhquanly|quychequanly)/.test(subjectCompact)
    || (regulationPhrase(subject) && /banhanh|pheduyet/.test(subjectCompact));
  if (issuesRegulation) return true;

  const approvesPlan = /(?:pheduyet|dieuchinh(?:cucbo)?)(?:doan)?(?:quyhoach|qhpk|qhct|qhc)/.test(subjectCompact);
  if (approvesPlan) return false;

  if (regulationPhrase(fileFlat)) return true;

  const titleLead = (header || lead).slice(0, 320);
  const titleCompact = titleLead.replace(/\s+/g, '');
  if (/quydinhquanly|quychequanly/.test(titleCompact) && !/^.{0,40}quyetdinh/.test(titleCompact)) return true;

  // Thuyết minh đính kèm: tên file hoặc tiêu đề là thuyết minh, phần đầu văn bản là quy định quản lý.
  const explanationShell = /thuyetminh/.test(titleCompact)
    || /thuyetminh|\(tm\)|_tm_|-tm-|\btm\b/.test(fileFlat);
  if (explanationShell && /quydinhquanly|quychequanly/.test(leadCompact)) return true;

  if (regulationPhrase(header) && !/quyetdinh/.test(compactFold(header)) && !approvesPlan) return true;
  return false;
}

function detectDocKind(text, fileName, isLocal) {
  const header = fold(headerRegion(text));
  const fileFlat = fold(fileName || '');
  const flat = fold(`${text || ''} ${fileName || ''}`);
  if (isRegulationDocument(text, fileName)) return 'regulation';
  // Thuyết minh: tiêu đề / tên file (TM-…, (TM), _tm_; không nuốt mọi «tm» trong QĐ).
  if (
    (/thuyet minh|thuyetminh/.test(header) || /thuyet minh|thuyetminh|\(tm\)|_tm_|-tm-|\btm\b/.test(fileFlat))
    && !/quyet dinh/.test(header.slice(0, 120))
    && !/\/qd-|\bqd[-_.]?\d|\d+[-_.]?qd\b/.test(fileFlat)
  ) {
    return 'explanation';
  }
  if (
    /thuyet minh|thuyetminh/.test(flat)
    && !/quyet dinh|quy dinh quan ly/.test(flat.slice(0, 80))
  ) {
    return 'explanation';
  }
  // QĐ phê duyệt thường có Điều 2 «Ban hành kèm theo … Quy định quản lý» — ưu tiên tín hiệu QĐ ở đầu.
  const decisionHead =
    isLocal
    || /quyet dinh/.test(header)
    || /so:\s*\d+\s*\/\s*qd/.test(header)
    || /\/qd-/.test(header)
    || /so:\s*\d+\s*\/\s*qd|\/qd-|\bqd[-_.]?\d|\d+[-_.]?qd\b/.test(fileFlat)
    || /phe duyet quy hoach|dieu chinh quy hoach|dieu chinh cuc bo|\bdccb\b/.test(header);
  if (decisionHead) return 'decision';
  if (
    /quy dinh quan ly|quy che quan ly|qdql|\bqlqh\b/.test(header)
    || /quy dinh quan ly|quy che quan ly|qdql|\bqlqh\b/.test(fileFlat)
    || (/quy dinh quan ly|quy che quan ly|qdql|\bqlqh\b/.test(flat) && !/quyet dinh/.test(flat))
  ) {
    return 'regulation';
  }
  if (/ban ve|mat bang|ban do quy hoach|\.dwg|ban ve quy hoach/.test(flat) && !/quyet dinh/.test(flat)) {
    return 'drawing';
  }
  if (/quyet dinh|\bqd\b|\/qd-|so:\s*\d/.test(flat)) return 'decision';
  if (/phe duyet quy hoach|dieu chinh quy hoach/.test(flat)) return 'decision';
  return 'other';
}

function stripQuocHieu(line) {
  return cleanLine(line)
    .replace(/CỘNG\s*HÒA\s*XÃ\s*HỘI\s*CHỦ\s*NGHĨA\s*VIỆT\s*NAM/gi, '')
    .replace(/CONG\s*HOA\s*XA\s*HOI\s*CHU\s*NGHIA\s*VIET\s*NAM/gi, '')
    .replace(/Độc\s*lập\s*[-–—]\s*Tự\s*do\s*[-–—]\s*Hạnh\s*phúc/gi, '')
    .replace(/Doc\s*lap\s*[-–—]\s*Tu\s*do\s*[-–—]\s*Hanh\s*phuc/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function agencyFromHeader(text) {
  const head = stripQuocHieu(headerRegion(text));
  if (!head) return '';
  const flat = fold(head);
  // Chỉ nhận «Thủ tướng» khi nằm ở tiêu đề (không phải trong Căn cứ)
  if (/thu tuong chinh phu/.test(flat) && /quyet dinh|phe duyet/.test(flat)) {
    return 'Thủ tướng Chính phủ';
  }
  if (/^thu tuong chinh phu\b/.test(flat.slice(0, 80))) return 'Thủ tướng Chính phủ';

  // Chỉ lấy đúng dòng cơ quan (không kéo theo Số:/ngày)
  const hit = head.match(/(?:ỦY\s*BAN\s*NHÂN\s*DÂN|UY\s*BAN\s*NHAN\s*DAN)([^\n]{0,60})/i);
  if (!hit) {
    if (/ubnd\s+thanh\s+pho\s+hue|ubnd\s+tp\.?\s*hue/.test(flat)) return 'UBND thành phố Huế';
    if (/ubnd\s+tinh/.test(flat)) return 'UBND tỉnh';
    return '';
  }
  let line = stripQuocHieu(cleanLine(`${hit[0]}`));
  line = line.replace(/\s+S[ốo]\s*:.*$/i, '').replace(/\s+ng[àa]y\s+.*$/i, '');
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

function extractDecisionNoFromText(region) {
  const raw = String(region || '');
  // Cho phép khoảng trắng/xuống dòng ngay sau QĐ-; đuôi chỉ chữ (UBND, TTg…) — không nuốt «Huế»
  const re = /S[ốo]\s*:?\s*(\d{1,6})\s*\/\s*Q[ĐĐD]\s*-?\s*([A-Za-zĐđ]{2,12})?/gi;
  let m;
  while ((m = re.exec(raw))) {
    const num = m[1];
    let org = m[2] ? cleanLine(m[2]) : '';
    if (!org) {
      const after = raw.slice(m.index + m[0].length, m.index + m[0].length + 48);
      const cont = after.match(/^\s*([A-Za-zĐđ]{2,12})/);
      org = cont ? cont[1] : 'UBND';
    }
    const tail = `QĐ-${org}`;
    if (isPresentationTail(tail)) continue;
    return normalizeQd(num, tail);
  }
  // Fallback: …/QĐ-UBND không có tiền tố Số: (vẫn loại TTr/TĐ)
  const loose = raw.match(/(\d{1,6})\s*\/\s*Q[ĐĐD]\s*-?\s*([A-Za-zĐđ]{2,12})/i);
  if (loose) {
    const tail = `QĐ-${loose[2]}`;
    if (!isPresentationTail(tail)) return normalizeQd(loose[1], tail);
  }
  return '';
}

function extractDecisionNoFromFileName(fileName) {
  const name = String(fileName || '');
  const fromName = name.match(/(?:Q[ĐĐD]\.?|QD\.?)\s*[.\-_ ]?\s*(\d{1,6})(?:\s*\/\s*([A-Za-zĐđ][A-Za-z0-9Đđ.\-]{1,20}))?/i)
    || name.match(/\b(\d{1,6})\s*\/\s*(Q[ĐĐD]-?[A-Za-z0-9.\-]{1,20})/i);
  if (!fromName) return '';
  if (fromName[2] && isPresentationTail(fromName[2])) return '';
  if (fromName[2]) return normalizeQd(fromName[1], fromName[2]);
  return normalizeQd(fromName[1], 'QĐ-UBND');
}

function extractDecisionNo(text, fileName) {
  const head = headerRegion(text);
  const fromHead = extractDecisionNoFromText(head);
  if (fromHead) return fromHead;
  // Không quét toàn văn — tránh Tờ trình trong Căn cứ; chỉ fallback tên file
  return extractDecisionNoFromFileName(fileName);
}

function formatDmy(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1990 && y <= 2100)) return '';
  return `${pad2(d)}/${pad2(m)}/${y}`;
}

function extractDecisionDate(text, fileName) {
  const head = headerRegion(text);
  // Ưu tiên địa danh + ngày ban hành ở đầu QĐ
  const placeDate = head.match(
    /(?:Huế|Hue|Thừa\s*Thiên(?:\s*Huế)?|Thua\s*Thien(?:\s*Hue)?)\s*[,，]?\s*ng[àa]y\s+(\d{1,2})\s+th[áa]ng\s+(\d{1,2})\s+n[ăa]m\s+(\d{4})/i
  );
  if (placeDate) {
    const out = formatDmy(placeDate[1], placeDate[2], placeDate[3]);
    if (out) return out;
  }
  const dmyWords = head.match(/ng[àa]y\s+(\d{1,2})\s+th[áa]ng\s+(\d{1,2})\s+n[ăa]m\s+(\d{4})/i);
  if (dmyWords) {
    const out = formatDmy(dmyWords[1], dmyWords[2], dmyWords[3]);
    if (out) return out;
  }
  // Không bắt dd/mm/yyyy trong toàn văn (Luật 19/06/2015, Thông tư…)
  // Chỉ nhận dạng số trong vùng tiêu đề ngắn, trước Căn cứ
  const slash = head.match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})\b/);
  if (slash && !/luật|luat|thông\s*tư|thong\s*tu|tờ\s*trình|to\s*trinh/i.test(head.slice(Math.max(0, slash.index - 40), slash.index))) {
    const out = formatDmy(slash[1], slash[2], slash[3]);
    if (out) return out;
  }

  return extractDecisionDateFromFileName(fileName);
}

function extractDecisionDateFromFileName(fileName) {
  const name = String(fileName || '');
  const dmy = name.match(/\b(\d{1,2})[./\-](\d{1,2})[./\-](\d{4})\b/);
  if (dmy) {
    const out = formatDmy(dmy[1], dmy[2], dmy[3]);
    if (out) return out;
  }
  const yearOnly = name.match(/\((\d{4})\)/);
  if (yearOnly) return yearOnly[1];
  const yearLoose = name.match(/(?:^|[^\d])(20\d{2})(?:[^\d]|$)/);
  if (yearLoose) return yearLoose[1];
  return '';
}

function parseHaNumber(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  // VN: 1.223,59 → 1223.59; 108.650 → 108650; 388,07 → 388.07
  let normalized;
  if (s.includes('.') && s.includes(',')) {
    normalized = s.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    normalized = s.replace(/\./g, '');
  } else if (s.includes(',')) {
    normalized = s.replace(',', '.');
  } else {
    normalized = s;
  }
  const n = Number(normalized);
  if (!(n > 0) || !Number.isFinite(n)) return null;
  return n;
}

function parseArea(text) {
  const flat = cleanLine(text);
  const preferred = [
    /quy\s*m[ôo]\s*đ[ấa]t\s*đai[^0-9\n]{0,100}?([\d.,]+)\s*(ha)\b/i,
    /di[ệe]n\s*t[íi]ch\s*khu\s*v[ựu]c\s*l[ậa]p\s*quy\s*ho[ạa]ch[^0-9\n]{0,80}?([\d.,]+)\s*(ha)\b/i,
    /quy\s*m[ôo]\s*l[ậa]p\s*(?:[đd]i[ềe]u\s*ch[ỉi]nh\s*)?quy\s*ho[ạa]ch[^0-9\n]{0,80}?([\d.,]+)\s*(ha)\b/i,
    /kho[ảa]ng\s*([\d.,]+)\s*(ha)\b/i,
    /(?:Điều|Dieu)\s*1[\s\S]{0,500}?kho[ảa]ng\s*([\d.,]+)\s*(ha)\b/i,
    /(?:Điều|Dieu)\s*1[\s\S]{0,400}?([\d.,]+)\s*(ha)\b/i,
    /(?:quy\s*m[ôo]\s*)?(?:di[ệe]n\s*t[íi]ch|ph[ạa]m\s*vi\s*l[ậa]p\s*quy\s*ho[ạa]ch)[^0-9\n]{0,100}?([\d.,]+)\s*(ha)\b/i
  ];
  for (const re of preferred) {
    const ctx = flat.match(re);
    if (!ctx) continue;
    const n = parseHaNumber(ctx[1]);
    if (n == null) continue;
    // Bỏ diện tích lô nhỏ kiểu 0,01 ha / 0,1 ha khi không nằm mục quy mô
    if (n < 0.5 && !/quy\s*m[ôo]|khu\s*v[ựu]c\s*l[ậa]p|kho[ảa]ng/i.test(ctx[0])) continue;
    return { areaHa: n, areaText: `${String(ctx[1]).trim()} ha` };
  }
  // m² chỉ nhận khi ngữ cảnh quy mô rõ và ra ≥ 0,5 ha
  const m2 = flat.match(/(?:quy\s*m[ôo]|di[ệe]n\s*t[íi]ch\s*khu\s*v[ựu]c)[^.\n]{0,100}?([\d.,]+)\s*(m2|m²)\b/i);
  if (m2) {
    const n = parseHaNumber(m2[1]);
    if (n != null) {
      const areaHa = n / 10000;
      if (areaHa >= 0.5) {
        return {
          areaHa,
          areaText: `${String(m2[1]).trim()} m² (~${areaHa % 1 ? areaHa.toFixed(4) : areaHa} ha)`
        };
      }
    }
  }
  return { areaHa: null, areaText: '' };
}

function parsePopNumber(raw, unitHint) {
  let s = String(raw || '').trim();
  if (!s) return null;
  // 33.300 hoặc 33300 hoặc 33,300
  if (/\.\d{3}\b/.test(s) || /,\d{3}\b/.test(s)) {
    s = s.replace(/[.,](?=\d{3}\b)/g, '');
  } else {
    s = s.replace(/,/g, '');
  }
  let n = Number(s.replace(/[^\d.]/g, ''));
  if (!(n > 0) || !Number.isFinite(n) || n > 50_000_000) return null;
  const u = fold(unitHint || '');
  if (/nghin\s*nguoi|nghìn\s*người/.test(u) || /\bnghin\b/.test(u)) n *= 1000;
  if (/van\s*nguoi|vạn\s*người/.test(u)) n *= 10000;
  return Math.round(n);
}

function isBadPopulationHit(n, after, before) {
  if (!(n > 0)) return true;
  const aft = fold(after || '');
  const bef = fold(before || '');
  // Năm quy hoạch («đến năm 2045»)
  if (n >= 1990 && n <= 2100 && /(?:^|\s)(?:nam|den nam)\s*$/.test(bef)) return true;
  if (n >= 1990 && n <= 2100 && /\b(?:nam|den nam)\b/.test(bef)
    && !/nguoi|người|nghin|nghin nguoi|van nguoi/.test(aft.slice(0, 24))) {
    return true;
  }
  // Ngưỡng mật độ / chỉ tiêu
  if (/(?:≤|<=|toi da|khong qua|duoi)\s*$/.test(bef) || /tối đa|không quá|dưới\s*$/.test(before || '')) {
    return true;
  }
  // Số trang / số nhỏ không có đơn vị người
  const hasUnit = /^(?:\s|:)*(?:nguoi|người|nghin nguoi|nghìn người|van nguoi|vạn người)\b/.test(aft)
    || /khoảng|khoang/.test(bef);
  if (n < 50 && !hasUnit) return true;
  return false;
}

function pickPopulationNear(labelRe, text) {
  const flat = String(text || '');
  const m = flat.match(labelRe);
  if (!m || m.index == null) return null;
  const from = m.index + m[0].length;
  // Chỉ lấy số SAU nhãn — tránh bắt nhầm dân số câu trước
  const window = flat.slice(from, from + 120);
  const reNum = /([\d.,]+)\s*((?:nghìn|nghin|vạn|van)?\s*(?:người|nguoi))?/gi;
  let num;
  while ((num = reNum.exec(window))) {
    const n = parsePopNumber(num[1], num[2] || '');
    if (n == null) continue;
    const before = `${m[0]} ${window.slice(0, num.index)}`;
    const after = window.slice(num.index + num[1].length);
    if (isBadPopulationHit(n, after, before)) continue;
    return n;
  }
  return null;
}

function parsePopulation(text) {
  const flat = cleanLine(text);
  const compact = foldCompact(flat);

  let populationCurrent = pickPopulationNear(
    /d[âa]n\s*s[ốo]\s*h[iìíịỉĩ][ệe]n\s*tr[ạa]ng/i,
    flat
  );
  let populationPlanned = pickPopulationNear(
    /d[âa]n\s*s[ốo]\s*q(?:uy|u\s*y)\s*h(?:o[ạa]ch|o\s*[ạa]\s*c\s*h)/i,
    flat
  );
  if (populationPlanned == null) {
    // «Dự báo đến năm 2045 khoảng: 20.000»
    populationPlanned = pickPopulationNear(
      /d[ựu]\s*b[áa]o\s*[đd][ếe]n\s*n[ăa]m[^0-9]{0,20}\d{4}[^.\n]{0,48}?kho[ảa]ng\s*[:.\-]?\s*/i,
      flat
    );
  }
  if (populationPlanned == null) {
    populationPlanned = pickPopulationNear(
      /(?:d[âa]n\s*s[ốo]\s*)?(?:q(?:uy|u\s*y)\s*h(?:o[ạa]ch|o\s*[ạa]\s*c\s*h)|[đd][ếe]n\s*n[ăa]m\s*\d{4})[^.\n]{0,48}?kho[ảa]ng\s*[:.\-]?\s*/i,
      flat
    );
  }

  // Compact fallback (glyph-split đã gộp dính) — bỏ qua năm 19xx/20xx
  const takeCompact = (re, beforeHint) => {
    const all = String(compact).matchAll(re);
    for (const c of all) {
      const n = parsePopNumber(c[1], 'người');
      if (n == null) continue;
      if (n >= 1990 && n <= 2100) continue;
      if (isBadPopulationHit(n, 'người', beforeHint)) continue;
      return n;
    }
    return null;
  };
  if (populationCurrent == null) {
    populationCurrent = takeCompact(/dansohientrang[^0-9]{0,64}?(\d{2,7})/g, 'dansohientrang');
  }
  if (populationPlanned == null) {
    populationPlanned = takeCompact(/dansoquyhoach[^0-9]{0,64}?(\d{2,7})/g, 'dansoquyhoach');
  }

  // Một trường «dân số» chung → ưu tiên gán planned nếu có «quy hoạch», else current nếu có «hiện trạng»
  if (populationCurrent == null && populationPlanned == null) {
    const generic = flat.match(/d[âa]n\s*s[ốo]([^.\n]{0,80}?)([\d.,]+)\s*((?:nghìn|nghin|vạn|van)?\s*(?:người|nguoi))?/i);
    if (generic) {
      const n = parsePopNumber(generic[2], generic[3] || '');
      const ctx = fold(generic[1] || '');
      if (n != null && !isBadPopulationHit(n, generic[3] || 'người', 'dan so')) {
        if (/quy hoach|den nam|den\s+\d{4}/.test(ctx)) populationPlanned = n;
        else if (/hien trang/.test(ctx)) populationCurrent = n;
        else populationPlanned = n;
      }
    }
  }

  const population = populationPlanned ?? populationCurrent ?? null;
  const fmt = (n) => (n == null ? '' : `${n.toLocaleString('vi-VN')} người`);
  const populationCurrentText = fmt(populationCurrent);
  const populationPlannedText = fmt(populationPlanned);
  const populationText = populationPlannedText || populationCurrentText || '';

  return {
    populationCurrent,
    populationPlanned,
    population,
    populationCurrentText,
    populationPlannedText,
    populationText
  };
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
export function parsePlanPdfMeta(input) {
  const fileName = String((input && input.fileName) || '');
  const rawText = String((input && input.text) || '').replace(/\u00a0/g, ' ');
  const text = normalizePdfTextSpacing(rawText);
  const meaningful = cleanLine(text).replace(/\s+/g, '').length;
  const hasTextSignal = /S[ốo]\s*:?\s*\d+\s*\/\s*Q[ĐĐD]/i.test(text)
    || /QUYẾT\s*ĐỊNH|QUYET\s*DINH/i.test(text)
    || /d[âa]n\s*s[ốo]/i.test(text);
  const isScanPdf = meaningful < MIN_MEANINGFUL && !hasTextSignal;

  const sourceText = isScanPdf ? '' : text;
  const isLocalAdjustment = detectLocalAdjustment(sourceText || text, fileName);
  const decisionNo = extractDecisionNo(sourceText, fileName)
    || (isScanPdf ? extractDecisionNoFromFileName(fileName) : '');
  const decisionDate = extractDecisionDate(sourceText, fileName)
    || (isScanPdf ? extractDecisionDateFromFileName(fileName) : '');
  let approvingAgency = agencyFromHeader(sourceText);
  if (!approvingAgency && /\/QĐ-TT[gG]$/i.test(decisionNo)) approvingAgency = 'Thủ tướng Chính phủ';
  if (!approvingAgency && isScanPdf && /hue|thua thien/i.test(fold(fileName))) {
    approvingAgency = 'UBND thành phố Huế';
  }

  const area = isScanPdf ? { areaHa: null, areaText: '' } : parseArea(sourceText);
  const pop = isScanPdf
    ? {
      populationCurrent: null,
      populationPlanned: null,
      population: null,
      populationCurrentText: '',
      populationPlannedText: '',
      populationText: ''
    }
    : parsePopulation(sourceText);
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
    populationCurrent: pop.populationCurrent,
    populationPlanned: pop.populationPlanned,
    population: pop.population,
    populationCurrentText: pop.populationCurrentText,
    populationPlannedText: pop.populationPlannedText,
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
  if (a === b) return 48;
  const da = qdDigits(a);
  const db = qdDigits(b);
  if (da && db && da === db) return 40;
  return 0;
}

function scoreNameMatch(meta, project) {
  const hayShape = tokensShape([
    meta.suggestedTitle,
    meta.sourceFileName,
    meta.decisionNo
  ].filter(Boolean).join(' '));
  const needleShape = tokensShape([
    project.tenQH || project.name || project.Ten || '',
    project.tenTomTat || project.TenTomTat || project.short || '',
    project.tenDayDu || ''
  ].filter(Boolean).join(' '));
  if (!hayShape.length || !needleShape.length) return 0;

  const setH = new Set(hayShape);
  let hit = 0;
  let weight = 0;
  for (const t of needleShape) {
    const ascii = t.replace(/[\u0001\u0002]/g, '');
    const stop = MATCH_STOP.has(ascii);
    const w = stop ? 0.25 : (ascii.length >= 5 ? 1.4 : 1);
    weight += w;
    if (setH.has(t)) hit += w;
  }
  if (weight <= 0) return 0;
  return Math.round((hit / weight) * 35);
}

function scoreWardMatch(meta, project) {
  const wards = Array.isArray(project.wards)
    ? project.wards
    : String(project.ward || project.phuong || project.diaBan || '').split(/[,;]/);
  const blob = foldShape([meta.suggestedTitle, meta.sourceFileName].filter(Boolean).join(' '));
  if (!blob) return 0;
  let best = 0;
  for (const w of wards) {
    const fw = foldShape(w);
    if (fw.length >= 4 && blob.includes(fw)) best = Math.max(best, 18);
    else {
      const parts = tokensShape(w).filter((t) => t.replace(/[\u0001\u0002]/g, '').length >= 4);
      for (const p of parts) {
        if (blob.includes(p)) best = Math.max(best, 12);
      }
    }
  }
  return best;
}

function scoreLevelMatch(meta, project) {
  const want = String(meta.planLevel || '').toUpperCase();
  if (!want) return 0;
  const got = String(project.level || project.cap || project.planLevel || '').toUpperCase();
  if (got && got === want) return 8;
  const name = fold(project.tenQH || project.name || '');
  if (want === 'QHPK' && /qhpk|phan khu/.test(name)) return 4;
  if (want === 'QHCT' && /qhct|chi tiet/.test(name)) return 4;
  if (want === 'QHC' && /\bqhc\b|quy hoach chung/.test(name)) return 4;
  return 0;
}

/**
 * @param {object} meta — kết quả parsePlanPdfMeta
 * @param {Array<object>} catalog — state.projectCatalog hoặc dòng sổ tay
 * @param {number} [limit=3]
 */
export function matchProjects(meta, catalog, limit = 3) {
  const list = Array.isArray(catalog) ? catalog : [];
  const scored = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const tenQH = String(p.tenQH || p.name || p.Ten || '').trim();
    if (!tenQH) continue;
    let score = 0;
    const qdScore = scoreDecisionMatch(
      meta && meta.decisionNo,
      p.quyetDinh || p.decisionNo || (p.decision && p.decision.name) || ''
    );
    score += qdScore;
    score += scoreNameMatch(meta || {}, p);
    score += scoreWardMatch(meta || {}, p);
    score += scoreLevelMatch(meta || {}, p);
    // Ngưỡng cao hơn khi không khớp số QĐ — tránh top sai vì từ chung (QHPK, khu vực…)
    const minScore = qdScore >= 40 ? 8 : 14;
    if (score < minScore) continue;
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

export function docKindLabel(kind, isLocal) {
  const k = String(kind || '');
  if (k === 'decision') return isLocal ? 'QĐ Điều chỉnh cục bộ' : 'QĐ Phê duyệt QH';
  if (k === 'regulation') return 'Quy định quản lý';
  if (k === 'explanation') return 'Thuyết minh';
  if (k === 'drawing') return 'Bản vẽ';
  return 'Khác';
}

/** Map docKind → role gắn hồ sơ đồ án (projectStore). decision → quyết định chính. */
export function docKindToAttachRole(kind) {
  const k = String(kind || '');
  if (k === 'decision') return 'phe-duyet';
  if (k === 'regulation') return 'quy-dinh';
  if (k === 'explanation') return 'thuyet-minh';
  return '';
}

function sanitizePopNum(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

export function sanitizeExtractedMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const docKind = DOC_KINDS.has(raw.docKind) ? raw.docKind : 'other';
  const areaHa = raw.areaHa == null || raw.areaHa === '' ? null : Number(raw.areaHa);
  let populationCurrent = sanitizePopNum(raw.populationCurrent);
  let populationPlanned = sanitizePopNum(raw.populationPlanned);
  let population = sanitizePopNum(raw.population);
  if (population == null) population = populationPlanned ?? populationCurrent ?? null;
  if (populationCurrent == null && populationPlanned == null && population != null) {
    populationPlanned = population;
  }
  const populationCurrentText = cleanLine(raw.populationCurrentText).slice(0, 80)
    || (populationCurrent != null ? `${populationCurrent.toLocaleString('vi-VN')} người` : '');
  const populationPlannedText = cleanLine(raw.populationPlannedText).slice(0, 80)
    || (populationPlanned != null ? `${populationPlanned.toLocaleString('vi-VN')} người` : '');
  const populationText = cleanLine(raw.populationText).slice(0, 80)
    || populationPlannedText
    || populationCurrentText;
  return {
    docKind,
    isLocalAdjustment: !!raw.isLocalAdjustment,
    decisionNo: cleanLine(raw.decisionNo).slice(0, 80),
    decisionDate: cleanLine(raw.decisionDate).slice(0, 20),
    approvingAgency: cleanLine(raw.approvingAgency).slice(0, 160),
    areaHa: Number.isFinite(areaHa) && areaHa > 0 ? areaHa : null,
    areaText: cleanLine(raw.areaText).slice(0, 80),
    populationCurrent,
    populationPlanned,
    population,
    populationCurrentText,
    populationPlannedText,
    populationText,
    planLevel: cleanLine(raw.planLevel).slice(0, 12).toUpperCase(),
    suggestedTitle: cleanLine(raw.suggestedTitle).slice(0, 200),
    isScanPdf: !!raw.isScanPdf,
    scanNote: cleanLine(raw.scanNote).slice(0, 200),
    sourceFileName: cleanLine(raw.sourceFileName).slice(0, 180)
  };
}

export function sanitizeMatchedProject(raw) {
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



let pdfjsPromise = null;

function loadPdfJs() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Chỉ chạy trên trình duyệt'));
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = PDFJS_SRC;
    s.onload = () => {
      if (!window.pdfjsLib) {
        reject(new Error('Không nạp được bộ đọc PDF'));
        return;
      }
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;
      resolve(window.pdfjsLib);
    };
    s.onerror = () => reject(new Error('Không nạp được bộ đọc PDF'));
    document.head.appendChild(s);
  });
  return pdfjsPromise;
}

/** Nối item.str PDF.js: khoảng cách nhỏ / glyph tách thì không thêm space thừa. */
function joinPdfTextItems(items) {
  const arr = items || [];
  let out = '';
  for (let i = 0; i < arr.length; i += 1) {
    const it = arr[i];
    const str = it && it.str != null ? String(it.str) : '';
    if (!str && !(it && it.hasEOL)) continue;
    if (out) {
      const tr = (it && it.transform) || [1, 0, 0, 1, 0, 0];
      const prev = arr[i - 1];
      const ptr = (prev && prev.transform) || [1, 0, 0, 1, 0, 0];
      const fs = Math.hypot(ptr[0] || 1, ptr[1] || 0) || 1;
      const prevW = prev && prev.width != null ? Number(prev.width) : 0;
      const gap = (tr[4] || 0) - ((ptr[4] || 0) + prevW);
      const prevStr = prev && prev.str != null ? String(prev.str).replace(/\s+/g, '') : '';
      // Mảnh ngắn sau tiền tố ngắn (Khoả|ng, đ|ai) — không chèn space
      const glueFrag = gap < fs * 0.35
        && str.length <= 3
        && prevStr.length > 0
        && prevStr.length <= 4
        && !/\s$/.test(out)
        && !/^\s/.test(str);
      const needSpace = !(/\s$/.test(out) || /^\s/.test(str))
        && !glueFrag
        && !(gap < fs * 0.18 && str.length <= 2);
      if (needSpace && gap >= 0) out += ' ';
    }
    out += str;
    if (it && it.hasEOL) out += '\n';
  }
  return out;
}

/** Đọc tối đa 8 trang đầu lớp chữ PDF trên trình duyệt. */
export async function readPdfTextLayer(file, maxPages = 8) {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, disableFontFace: true }).promise;
  const pages = Math.min(doc.numPages || 1, Math.max(1, maxPages));
  let text = '';
  for (let i = 1; i <= pages; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += joinPdfTextItems(content.items || []) + '\n';
  }
  try { await doc.destroy(); } catch { /* đã đọc xong */ }
  return normalizePdfTextSpacing(text);
}

/** Phân tích file PDF trên trình duyệt → extractedMeta. */
export async function extractPlanPdfFromFile(file) {
  const fileName = file && file.name ? file.name : '';
  let text = '';
  try {
    text = await readPdfTextLayer(file, 8);
  } catch {
    text = '';
  }
  return parsePlanPdfMeta({ text, fileName });
}

export { DOC_KINDS, MIN_MEANINGFUL };
