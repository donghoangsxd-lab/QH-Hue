// Resolve màu / pattern đúng như Leaflet qhpkTileLayer.styleOf — không đoán từ khóa.

import {
  TT16_STYLES,
  landPatternKey,
  landPatternKeyForScheme,
  landParcelStyle,
  tt16SymbolStyle,
  tt16HatchColor,
  tt16FillColor,
  isTransportLand,
  LOT_FILL_FULL,
  LOT_SLIDER_DEFAULT,
  getLotOpacity,
  patternDominantAxis,
  loaiDatAliasesForTt16Key,
  isQhc10000Cap,
  toQhcMuc02Key,
  FREE_TEXT_NN_LAYERS,
  FREE_TEXT_LEADING_LAYERS,
  isSchemeTitleLayer
} from '../tt16Symbols.js';
import { imageIdForKey } from './tt16Images.js';

const FALLBACK = '#94a3b8';
const paintCache = new Map();

/**
 * Độ mờ tô đặc lô (solid / white-khi-không-pattern).
 * Slider 0 trên MapLibre = chế độ «chỉ nét» hoa văn (nền trắng trong suốt) —
 * lô tô đặc vẫn giữ LOT_FILL_FULL × LOT_SLIDER_DEFAULT như Leaflet (tránh khung ranh trống).
 * Kéo slider > 0 → tô đặc theo slider (parity thanh Độ trong suốt).
 */
export function lotFillOpacity() {
  const slider = typeof getLotOpacity === 'function' ? getLotOpacity() : LOT_SLIDER_DEFAULT;
  const s = Number.isFinite(slider) ? slider : LOT_SLIDER_DEFAULT;
  return LOT_FILL_FULL * (s <= 0 ? LOT_SLIDER_DEFAULT : s);
}

/**
 * Opacity lớp nền trắng dưới pattern: theo slider 0→1 (mặc định 0 = trong suốt).
 * Nét pattern (fill-opacity lớp pat) không theo slider này.
 */
export function lotWhitePatternOpacity() {
  const slider = typeof getLotOpacity === 'function' ? getLotOpacity() : 0;
  const s = Number.isFinite(slider) ? slider : 0;
  return Math.min(1, Math.max(0, s));
}

/**
 * Khóa loai_dat / l giao thông — Leaflet roadLotStyle (tô xám, không hatch/viền).
 * Gồm tên lớp GIS gốc trên tile (DAT_*_DuongGT…) — không dùng /GT/ trần (dính TruongTHPT).
 */
export function transportLandKeys() {
  const keys = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);
  for (const k of [...keys]) {
    const layer = TT16_STYLES[k]?.layer;
    if (layer) {
      keys.add(layer);
      keys.add(layer.toUpperCase());
    }
  }
  return [...keys];
}

/** Expr match loai_dat/l ∈ TRANSPORT (trước khi sync feature-state.tr). */
let _transportLandExpr = null;
export function transportLandExpr() {
  if (_transportLandExpr) return _transportLandExpr;
  const keys = transportLandKeys();
  const match = ['match', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']];
  for (const k of keys) match.push(k, true);
  match.push(false);
  _transportLandExpr = match;
  return _transportLandExpr;
}

/** Khóa TT16 có hoa văn, trừ giao thông (Leaflet: không hatch GT). */
const TRANSPORT_PATTERN_SKIP = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);

export function patternedLandKeys() {
  return Object.keys(TT16_STYLES).filter(
    (k) => TT16_STYLES[k]?.pattern && !TRANSPORT_PATTERN_SKIP.has(k)
  );
}

/**
 * Màu tô theo `loai_dat`/`l` ngay từ tile (không chờ setFeatureState).
 * feature-state.fill vẫn ghi đè khi đã sync (pattern/ink).
 */
let _loaiDatColorExpr = null;
export function loaiDatColorExpr() {
  if (_loaiDatColorExpr) return _loaiDatColorExpr;
  const match = ['match', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']];
  for (const [key, style] of Object.entries(TT16_STYLES)) {
    if (style?.color) match.push(key, style.color);
  }
  match.push(FALLBACK);
  _loaiDatColorExpr = ['coalesce', ['feature-state', 'fill'], match];
  return _loaiDatColorExpr;
}

/**
 * true khi loai_dat/l là khóa có pattern TT16 (nền trắng từ z16, không chờ feature-state).
 * Không đoán: chỉ khóa có trong TT16_STYLES.pattern.
 */
let _hasPatternLandExpr = null;
export function hasPatternLandExpr() {
  if (_hasPatternLandExpr) return _hasPatternLandExpr;
  const keys = patternedLandKeys();
  if (!keys.length) {
    _hasPatternLandExpr = false;
    return _hasPatternLandExpr;
  }
  // Tile QHCT ghi DAT_Cayxanhhanche; khóa TT16 là CX-HC — khớp không phân biệt hoa thường.
  const lowered = new Set();
  for (const k of keys) {
    for (const a of loaiDatAliasesForTt16Key(k)) lowered.add(String(a).toLowerCase());
  }
  const match = ['match', ['downcase', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']]];
  for (const v of lowered) match.push(v, true);
  match.push(false);
  _hasPatternLandExpr = match;
  return _hasPatternLandExpr;
}

// Ký hiệu lô theo từng đồ án thắng lớp GIS ghi sai / khóa TT16 đã nướng sẵn trong tile gộp:
// - QHCT 1/2000 Hương Long: lô SN = đất công trình sự nghiệp → mượn màu + hatch đất cơ quan, trụ sở (CQ).
//   Lớp gốc ghi «Đất sân bãi» nên tile ra SX-CN (công nghiệp).
// - QHCT 1/2000 khu đô thị Chân Mây: lô CX / CXBT → cây xanh 1-CV. Tile gộp qhpk_2000 nướng loai_dat = CC-DV
//   (dựng trước #377) nên resolveLotKey trả CC-DV ngay mà không xét ký hiệu lô.
export const DONG_SLUG_OCT = 'qhpk-tt-phia-dong-26123071';
const SCHEME_LOT_CODE_RULES = [
  { slug: 'qhct-xay-dung-khu-vuc-huong-long-af939c14', codes: new Set(['SN']), key: 'CQ', label: 'Đất công trình sự nghiệp' },
  { slug: 'qhct-khu-do-thi-chan-may-cfa632bd', codes: new Set(['CX', 'CXBT']), key: '1-CV', label: '' },
  // - QHPK TT phía Đông: lô ở ký hiệu OCT (lớp gốc «N - QH - dat lang xom chinh trang», tile nướng O-LX)
  //   → Đất nhóm nhà ở O-NO như QHPK TT phía Nam (Dong 15/12/2026). Khớp cả lô cùng lớp không có ký hiệu.
  { slug: DONG_SLUG_OCT, codes: new Set(['OCT']), layerRe: /dat[\s_-]*lang[\s_-]*xom[\s_-]*chinh[\s_-]*trang/i, from: 'O-LX', key: 'O-NO', label: '' },
  // - QHPK Khu A - ĐTM An Vân Dương: lô ký hiệu CTR (lớp gốc «Đất ở hỗn hợp») là Nhóm nhà ở O-NO (Dong 15/12/2026).
  //   Chỉ đồ án này: QHPK E cũ CTR là «Đất làng xóm» nên không đổi CTR chung.
  { slug: 'qhpk-a-6cfacf24', codes: new Set(['CTR']), from: 'O-HH', key: 'O-NO', label: 'Nhóm nhà ở', codeInName: true },
  // QHCT 1/2000 Đàn Nam Giao: lô DT-* lớp «Vùng du lịch_di tích_thắng cảnh» là đất di tích, không phải đất du lịch.
  { slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce', codes: new Set(['DT']), from: 'DL', key: 'DT-TG', label: 'Đất di tích', codeInName: true, needLayer: /du lịch_di tích_thắng cảnh/i }
];
const SCHEME_CODE_RE = /(?:^|[^A-Z])([A-Z]{1,6})(?=[\s._-]*[0-9])/g;

/** Quy tắc ký hiệu lô riêng của đồ án khớp props tile, hoặc null. */
export function schemeLotCodeRule(props = {}) {
  const { slug } = lotProps(props);
  const lotName = String(lotProps(props).lotName || props.ten_lo || props.ky_hieu || '');
  const rule = SCHEME_LOT_CODE_RULES.find((r) => r.slug === slug);
  if (!rule) return null;
  // Quy tắc theo lớp gốc của đồ án (QHPK TT phía Đông): lớp «dat lang xom chinh trang» kể cả lô không ký hiệu.
  if (rule.layerRe) {
    const layerGoc = String(props.layer_goc || props.layerGoc || '');
    if (rule.layerRe.test(layerGoc) || rule.layerRe.test(lotName)) return rule;
  }
  if (!lotName) return null;
  if (rule.needLayer) {
    const layerHit = [props.layer_goc, props.layerGoc, props.l, props.loai_dat, lotName]
      .some((v) => rule.needLayer.test(String(v || '')));
    if (!layerHit) return null;
  }
  for (const m of lotName.toUpperCase().matchAll(SCHEME_CODE_RE)) if (rule.codes.has(m[1])) return rule;
  return null;
}

/**
 * Lọc lớp hatch pat-* có xét quy tắc riêng đồ án (lớp hatch lọc theo loai_dat nướng trong tile,
 * không đọc feature-state): lô bị đổi sang patKey được thêm vào lớp patKey, bỏ khỏi lớp loại gốc.
 */
export function schemePatternFilter(patKey, baseFilter) {
  const rules = SCHEME_LOT_CODE_RULES.filter((r) => r.from && (r.layerRe || r.codeInName));
  const slugOf = ['coalesce', ['get', 'ma_do_an'], ['get', 's'], ''];
  const nameOf = ['downcase', ['to-string', ['coalesce', ['get', 'ten_lo'], ['get', 'n'], '']]];
  const hit = (r) => {
    if (r.codeInName) {
      // Quy tắc theo ký hiệu lô trong tên (QHPK Khu A: «Đất ở hỗn hợp CTR18 – QHPK A #14»).
      const codeHit = ['any', ...[...r.codes].map((c) => ['in', c.toLowerCase(), nameOf])];
      if (!r.needLayer) return ['all', ['==', slugOf, r.slug], codeHit];
      const layerOf = ['downcase', ['to-string', ['coalesce', ['get', 'layer_goc'], ['get', 'l'], ['get', 'loai_dat'], '']]];
      return ['all', ['==', slugOf, r.slug], codeHit, ['in', 'di tích_thắng cảnh', layerOf]];
    }
    return ['all', ['==', slugOf, r.slug], ['any',
      ['in', 'lang xom chinh trang', ['downcase', ['to-string', ['coalesce', ['get', 'layer_goc'], '']]]],
      ['in', 'lang xom chinh trang', nameOf]]];
  };
  let f = baseFilter;
  if (rules.length) {
    const add = rules.filter((r) => r.key === patKey).map(hit);
    if (add.length) f = ['any', f, ...add];
    const drop = rules.filter((r) => r.from === patKey).map(hit);
    if (drop.length) f = ['all', f, ...drop.map((h) => ['!', h])];
  }
  return applyTourismRemapPatternFilter(patKey, f);
}

// Tile gộp nướng loai_dat=DL khi tên lớp có «du lịch», dù chữ đứng đầu là nông nghiệp / TMDV / hỗn hợp.
const BAKED_TOURISM_KEYS = new Set(['DL', 'C-DL']);
const TOURISM_REMAP_LAYERS = {
  NN: FREE_TEXT_NN_LAYERS,
  'C-NN': FREE_TEXT_NN_LAYERS,
  '9-TM': FREE_TEXT_LEADING_LAYERS['9-TM'] || [],
  'C-DVCC': FREE_TEXT_LEADING_LAYERS['9-TM'] || [],
  'O-HH': FREE_TEXT_LEADING_LAYERS['O-HH'] || [],
  'C-HH': FREE_TEXT_LEADING_LAYERS['O-HH'] || []
};
const TOURISM_REMAP_ALL_LAYERS = [...new Set([
  ...FREE_TEXT_NN_LAYERS,
  ...(FREE_TEXT_LEADING_LAYERS['9-TM'] || []),
  ...(FREE_TEXT_LEADING_LAYERS['O-HH'] || [])
])];

function tourismRemapLayerHit(layers) {
  const names = [...new Set((layers || []).map((v) => String(v).toLowerCase()).filter(Boolean))];
  if (!names.length) return null;
  const goc = ['downcase', ['to-string', ['coalesce', ['get', 'layer_goc'], '']]];
  const baked = ['downcase', ['to-string', ['coalesce', ['get', 'loai_dat'], ['get', 'l'], '']]];
  const nameHit = names.length === 1
    ? ['==', goc, names[0]]
    : ['any', ...names.map((n) => ['==', goc, n])];
  return ['all', ['any', ['==', baked, 'dl'], ['==', baked, 'c-dl']], nameHit];
}

function applyTourismRemapPatternFilter(patKey, baseFilter) {
  const addLayers = TOURISM_REMAP_LAYERS[patKey];
  const addHit = addLayers ? tourismRemapLayerHit(addLayers) : null;
  let f = addHit ? ['any', baseFilter, addHit] : baseFilter;
  if (patKey === 'DL' || patKey === 'C-DL') {
    const dropHit = tourismRemapLayerHit(TOURISM_REMAP_ALL_LAYERS);
    if (dropHit) f = ['all', f, ['!', dropHit]];
  }
  return f;
}

/** Lô tile gộp nướng DL nhưng layer_goc / tên lô không phải đất du lịch. */
export const TOURISM_BAKE_UNMAPPED = '__UNMAPPED__';

/** Khóa TT16 từ layer_goc khi tile gộp nướng nhầm DL vì chữ «du lịch» phía sau. */
export function remapBakedTourismKey(props = {}) {
  const { layerName, slug } = lotProps(props);
  if (!BAKED_TOURISM_KEYS.has(String(layerName || '').trim())) return '';
  const goc = String(props.layer_goc || props.layerGoc || '').trim();
  if (!goc) return '';
  const lotName = String(lotProps(props).lotName || props.ten_lo || props.ky_hieu || '');
  const key = landPatternKeyForScheme(slug, goc, lotName) || landPatternKey(goc, lotName) || '';
  if (key && !BAKED_TOURISM_KEYS.has(key)) return key;
  if (!key && isSchemeTitleLayer(goc)) return TOURISM_BAKE_UNMAPPED;
  return '';
}

/**
 * Cùng logic khóa với qhpkTileLayer.styleOf (known).
 * @returns {string} khóa TT16 hoặc ''
 */
/** Chuẩn hóa props tile STEP 1 (l/n/s) và schema gộp STEP 2 (loai_dat/ma_do_an). */
export function lotProps(props = {}) {
  const layerName = String(props.l || props.loai_dat || props.loaiDat || '');
  const lotName = String(props.n || props.ten || props.name || '');
  const slug = String(props.s || props.ma_do_an || props.maDoAn || '');
  return { layerName, lotName, slug, phase: props.ph === 'HT' || props.trang_thai === 'hien_trang' ? 'HT' : 'QH' };
}

function applyQhcMuc02IfNeeded(props, key) {
  const { slug } = lotProps(props);
  const cap = String(props.cap || '');
  if (cap === 'qhc' || isQhc10000Cap(slug) || isQhc10000Cap(cap)) return toQhcMuc02Key(key);
  return key || '';
}

export function resolveLotKey(props = {}) {
  const rule = schemeLotCodeRule(props);
  if (rule) return applyQhcMuc02IfNeeded(props, rule.key);
  const remapped = remapBakedTourismKey(props);
  if (remapped === TOURISM_BAKE_UNMAPPED) return '';
  if (remapped) return applyQhcMuc02IfNeeded(props, remapped);
  const { layerName, lotName, slug } = lotProps(props);
  if (layerName && TT16_STYLES[layerName]) return applyQhcMuc02IfNeeded(props, layerName);
  const key = landPatternKeyForScheme(slug, layerName, lotName)
    || landPatternKey(layerName, lotName)
    || '';
  return applyQhcMuc02IfNeeded(props, key);
}

/**
 * Paint lô: solidColor (z thấp), hasPattern (z≥16 nền trắng + hatch), ink/stroke.
 * Giao thông: roadLotStyle — không hatch, không viền (giống Leaflet).
 */
export function resolveLotPaint(props = {}, { images } = {}) {
  const { layerName, lotName, slug, phase } = lotProps(props);
  const tone = props.c != null && String(props.c).trim() ? String(props.c).trim() : '';
  const hexTone = tone && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(tone) ? tone : '';
  const rule = schemeLotCodeRule(props);
  const layerGoc = String(props.layer_goc || props.layerGoc || '');
  const cacheKey = `${slug}\0${layerName}\0${lotName}\0${layerGoc}\0${hexTone}\0${phase}`;
  if (paintCache.has(cacheKey)) {
    const cached = paintCache.get(cacheKey);
    const imageOk = !!(
      cached.key
      && !cached.transport
      && images
      && images.has(cached.key)
      && TT16_STYLES[cached.key]?.pattern
    );
    return {
      ...cached,
      hasPattern: imageOk,
      patternId: imageOk ? imageIdForKey(cached.key) : ''
    };
  }

  const remapped = remapBakedTourismKey(props);
  let known = (rule && rule.key)
    || (remapped === TOURISM_BAKE_UNMAPPED ? '' : remapped)
    || (remapped === TOURISM_BAKE_UNMAPPED ? '' : (layerName && TT16_STYLES[layerName] ? layerName : ''))
    || (remapped === TOURISM_BAKE_UNMAPPED ? '' : landPatternKeyForScheme(slug, layerName, lotName));

  if (known === '1-CV' && landPatternKey(layerName, lotName) === 'CX-HC') {
    known = '1-CV';
  }
  known = applyQhcMuc02IfNeeded(props, known);

  let style;
  if (rule && TT16_STYLES[applyQhcMuc02IfNeeded(props, rule.key)]) {
    style = landParcelStyle(applyQhcMuc02IfNeeded(props, rule.key), { detailed: false, phase, name: lotName });
  } else if (known && TT16_STYLES[known]) {
    // Đã chuẩn hóa Mục 02 (C-*) khi cap=qhc — tô theo khóa đích, không theo O-NO còn sót trên tile.
    style = landParcelStyle(known, { detailed: false, phase, name: lotName });
  } else if (hexTone) {
    style = tt16SymbolStyle(null, hexTone, layerName, { scenario: phase, detailed: false, name: lotName });
  } else {
    const paintLayer = remapped === TOURISM_BAKE_UNMAPPED && layerGoc ? layerGoc : layerName;
    style = landParcelStyle(paintLayer, { detailed: false, phase, name: lotName });
  }

  const key = known && TT16_STYLES[known]
    ? known
    : (remapped === TOURISM_BAKE_UNMAPPED
      ? ''
      : applyQhcMuc02IfNeeded(props, landPatternKey(layerName, lotName) || ''));
  const transport = isTransportLand(key, layerName, lotName);
  const mapped = !!(key && TT16_STYLES[key]) || !!hexTone || transport;
  const solidColor = style?.fillColor || style?.color || hexTone || FALLBACK;
  const ink = transport
    ? solidColor
    : (key ? (tt16HatchColor(key) || TT16_STYLES[key]?.color || solidColor) : (style?.color || solidColor));
  // Viền lô = style.color Leaflet (strokeCtx), không lấy hatch/lighten gần trắng.
  const strokeColor = transport
    ? solidColor
    : (style?.color || ink || solidColor || FALLBACK);
  const strokeOn = style?.stroke !== false && !transport;
  const patternName = key && TT16_STYLES[key]?.pattern ? TT16_STYLES[key].pattern : '';

  const base = {
    key: key || '',
    solidColor,
    whiteFill: (!transport && key && TT16_STYLES[key]?.pattern)
      ? (tt16FillColor(key) || '#ffffff')
      : solidColor,
    hatchColor: ink,
    ink,
    strokeColor,
    strokeOn,
    transport,
    patternName,
    axis: patternName ? patternDominantAxis(patternName) : 'none',
    fallback: !mapped,
    unmappedCode: !mapped ? (layerName || lotName || '(empty)') : null
  };
  paintCache.set(cacheKey, base);
  if (paintCache.size > 2500) {
    const drop = paintCache.size - 2000;
    let i = 0;
    for (const k of paintCache.keys()) {
      paintCache.delete(k);
      if (++i >= drop) break;
    }
  }

  const imageOk = !!(
    base.key
    && !transport
    && images
    && images.has(base.key)
    && TT16_STYLES[base.key]?.pattern
  );
  return {
    ...base,
    hasPattern: imageOk,
    patternId: imageOk ? imageIdForKey(base.key) : ''
  };
}

/** Cache trạng thái đã gán — tránh setFeatureState lặp mỗi idle (rò heap khi pan). */
const featureStateCache = new WeakMap(); // map → Map(stamp → sig)

function stateSig(paint) {
  return [
    paint.solidColor || '',
    paint.key || '',
    paint.hasPattern ? 1 : 0,
    paint.ink || '',
    paint.strokeOn ? 1 : 0,
    paint.transport ? 1 : 0
  ].join('\0');
}

/**
 * Gán feature-state cho vector lots (fill/sk/hp/ink/st).
 * Chỉ gọi setFeatureState khi giá trị đổi. Trả về Set khóa pattern đã gặp.
 */
export function syncFeatureSymbology(map, { plans, images, counted }) {
  const stats = { total: 0, fallback: 0, patterned: 0, keys: new Map(), unmapped: new Map() };
  const seen = counted || new Set();
  const patternKeys = new Set();
  let cache = featureStateCache.get(map);
  if (!cache) {
    cache = new Map();
    featureStateCache.set(map, cache);
  }

  // querySourceFeatures theo nguồn đã load — chỉ xử lý feature chưa cache (trần 5k/lần/nguồn)
  // để pan soak trên dữ liệu gộp không iterate + resolveLotPaint hàng chục nghìn lô mỗi idle.
  for (const plan of plans) {
    if (plan.kind === 'boundary' || plan.level === 'ranh') continue;
    const sid = `plan-${plan.slug}`;
    if (!map.getSource(sid)) continue;
    const sourceLayer = plan.sourceLayer || 'lots';
    let feats = [];
    try {
      const all = map.querySourceFeatures(sid, { sourceLayer }) || [];
      for (const f of all) {
        const id = f.id ?? f.properties?.id ?? f.properties?.i;
        if (id == null || id === '') continue;
        const stamp = `${sid}:${id}`;
        if (cache.has(stamp)) {
          const parts = String(cache.get(stamp) || '').split('\0');
          if (parts[2] === '1' && parts[1]) patternKeys.add(parts[1]);
          continue;
        }
        feats.push(f);
        if (feats.length >= 5000) break;
      }
    } catch {
      continue;
    }
    for (const f of feats) {
      const id = f.id ?? f.properties?.id ?? f.properties?.i;
      if (id == null || id === '') continue;
      const fid = f.id != null ? f.id : id;
      const stamp = `${sid}:${fid}`;
      const paint = resolveLotPaint(f.properties || {}, { images });
      if (paint.hasPattern && paint.key) patternKeys.add(paint.key);

      const sig = stateSig(paint);
      try {
        map.setFeatureState(
          { source: sid, sourceLayer, id: fid },
          {
            fill: paint.solidColor,
            sk: paint.key || '',
            hp: paint.hasPattern ? 1 : 0,
            ink: paint.ink || paint.solidColor,
            st: paint.strokeOn ? 1 : 0,
            tr: paint.transport ? 1 : 0
          }
        );
        cache.set(stamp, sig);
      } catch {
        continue;
      }

      if (seen.has(stamp)) continue;
      if (seen.size > 20000) seen.clear();
      if (cache.size > 25000) cache.clear();
      seen.add(stamp);
      stats.total += 1;
      if (paint.fallback) {
        stats.fallback += 1;
        const label = paint.unmappedCode || '?';
        stats.unmapped.set(label, (stats.unmapped.get(label) || 0) + 1);
      }
      if (paint.hasPattern) stats.patterned += 1;
      if (paint.key) stats.keys.set(paint.key, (stats.keys.get(paint.key) || 0) + 1);
    }
  }

  return { counted: seen, stats, patternKeys };
}

/** Gỡ cache symbology khi map.remove(). */
export function clearSymbologyCache(map) {
  featureStateCache.delete(map);
}

/** Thống kê viewport + danh sách key→axis cho báo cáo hướng hoa văn. */
export function viewportSymbologyStats(map, layerIds, images) {
  const feats = map.queryRenderedFeatures({ layers: layerIds.filter((id) => map.getLayer(id)) });
  const seen = new Set();
  const unmapped = new Map();
  const keyAxis = new Map();
  let total = 0;
  let fallback = 0;
  let patterned = 0;
  for (const f of feats) {
    const sid = f.source;
    const id = f.id ?? f.properties?.i;
    const stamp = `${sid}:${id}`;
    if (seen.has(stamp)) continue;
    seen.add(stamp);
    const paint = resolveLotPaint(f.properties || {}, { images });
    total += 1;
    if (paint.fallback) {
      fallback += 1;
      const label = paint.unmappedCode || '?';
      unmapped.set(label, (unmapped.get(label) || 0) + 1);
    }
    if (paint.hasPattern) patterned += 1;
    if (paint.key) {
      keyAxis.set(paint.key, {
        key: paint.key,
        pattern: paint.patternName || '',
        axis: paint.axis || 'none',
        transport: !!paint.transport
      });
    }
  }
  return {
    ...symbologyStatsReport({ total, fallback, patterned, unmapped, keys: new Map() }),
    keyAxis: [...keyAxis.values()].sort((a, b) => a.key.localeCompare(b.key))
  };
}

export function symbologyStatsReport(stats) {
  const pct = stats.total ? Math.round((1000 * stats.fallback) / stats.total) / 10 : 0;
  const unmapped = [...(stats.unmapped || new Map()).entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 50)
    .map(([code, n]) => ({ code, n }));
  return {
    total: stats.total,
    fallback: stats.fallback,
    fallbackPct: pct,
    patterned: stats.patterned || 0,
    unmapped
  };
}
