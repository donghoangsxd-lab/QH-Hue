/**
 * Chuẩn hóa màu / hoa văn lô ĐCCB trên MapLibre — cùng resolveLotPaint với lớp QHPK/TT16 gốc.
 * Tránh tô đen: không dùng tone CAD #000 khi đã có khóa TT16; chỉ gắn fill-pattern khi sprite đã đăng ký.
 */
import { TT16_STYLES, landPatternKey, landPatternKeyForScheme } from '../tt16Symbols.js';
import { resolveLotKey, resolveLotPaint, lotFillOpacity, lotWhitePatternOpacity } from './symbology.js';
import { imageIdForKey } from './tt16Images.js';

const FALLBACK = '#94a3b8';

/** Tone CAD / DXF gần đen — không dùng làm nền lô khi đã có (hoặc sẽ có) màu TT16. */
export function isUnusableLandFill(hex) {
  const raw = String(hex || '').trim();
  if (!raw) return true;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw);
  if (!m) return false;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return r < 24 && g < 24 && b < 24;
}

/** Props tile-like từ lô hồ sơ ĐCCB (loaiDat / kyHieu / color / layer / name). */
export function adjustLotProps(lot = {}, slug = '') {
  const layerName = String(
    lot.loaiDat || lot.loai_dat || lot.layer || lot.srcLayer || ''
  ).trim();
  const lotName = String(
    lot.kyHieu || lot.lotCode || lot.name || lot.label || ''
  ).trim();
  const tone = String(lot.color || lot.tone || lot.c || '').trim();
  const scheme = String(slug || lot.slug || lot.maDoAn || lot.ma_do_an || '').trim();
  return {
    l: layerName,
    loai_dat: layerName,
    loaiDat: layerName,
    n: lotName,
    ten_lo: lotName,
    ky_hieu: String(lot.kyHieu || lot.lotCode || '').trim(),
    s: scheme,
    ma_do_an: scheme,
    c: tone,
    layer_goc: String(lot.srcLayer || lot.layer || '').trim(),
    ph: 'QH'
  };
}

/**
 * Khóa TT16 của lô ĐCCB: resolveLotKey (có quy tắc đồ án) → pattern đã lưu → landPatternKey.
 */
export function resolveAdjustLotKey(lot = {}, slug = '') {
  const props = adjustLotProps(lot, slug);
  const fromPaint = resolveLotKey(props);
  if (fromPaint && TT16_STYLES[fromPaint]) return fromPaint;
  const saved = TT16_STYLES[lot.pattern] ? lot.pattern : '';
  if (saved) return saved;
  const guess = landPatternKeyForScheme(props.s, props.l, props.n)
    || landPatternKey(props.l, props.n)
    || '';
  return TT16_STYLES[guess] ? guess : '';
}

/**
 * Paint lô ĐCCB cho GeoJSON MapLibre.
 * @param {object} lot
 * @param {{ detailed?: boolean, images?: Set<string>|null, slug?: string, hasImage?: (id: string) => boolean }} opts
 */
export function resolveAdjustLotPaint(lot = {}, opts = {}) {
  const detailed = !!opts.detailed;
  const slug = opts.slug || '';
  const props = adjustLotProps(lot, slug);
  const images = opts.images || null;
  const paint = resolveLotPaint(props, { images: images || undefined });
  const key = (paint.key && TT16_STYLES[paint.key])
    ? paint.key
    : resolveAdjustLotKey(lot, slug);

  let fill = paint.solidColor || (key && TT16_STYLES[key]?.color) || props.c || FALLBACK;
  if (isUnusableLandFill(fill)) {
    fill = (key && TT16_STYLES[key]?.color) || FALLBACK;
  }

  const transport = !!paint.transport;
  const wantPattern = !!(
    detailed
    && key
    && !transport
    && TT16_STYLES[key]?.pattern
  );
  let patternOk = wantPattern;
  if (wantPattern && images && typeof images.has === 'function') {
    patternOk = images.has(key);
  }
  if (wantPattern && typeof opts.hasImage === 'function') {
    try { patternOk = !!opts.hasImage(imageIdForKey(key)); } catch { patternOk = false; }
  }

  // Có hoa văn thật: nền trắng + độ mờ như lớp QHPK; thiếu sprite → tô đặc màu ký hiệu (không pattern → không đen).
  if (patternOk) {
    const white = paint.whiteFill || '#ffffff';
    return {
      key,
      fill: isUnusableLandFill(white) ? '#ffffff' : white,
      fillOpacity: lotWhitePatternOpacity(),
      stroke: paint.strokeColor || TT16_STYLES[key]?.color || fill,
      strokeWidth: 1.2,
      pattern: key,
      patternId: imageIdForKey(key),
      transport: false
    };
  }

  return {
    key,
    fill,
    fillOpacity: lotFillOpacity(),
    stroke: paint.strokeColor || (key && TT16_STYLES[key]?.color) || fill,
    strokeWidth: transport ? 0 : 1.2,
    pattern: '',
    patternId: '',
    transport
  };
}

/** Nguồn PMTiles đồ án gốc theo cấp — ĐCCB chỉ phủ sau khi nguồn này đã nạp. */
export function basePlanSourceIdForLevel(level) {
  const lv = String(level || '').toUpperCase();
  if (lv === 'QHC') return 'plan-qhc_10000';
  if (lv === 'QHCT') return 'plan-qhct_500';
  if (lv === 'QHPK') return 'plan-qhpk_2000';
  return '';
}

/**
 * Đủ điều kiện phủ ĐCCB lên đồ án gốc trên MapLibre.
 * Leaflet / thiếu map → true (không chặn). Chưa mount / chưa load source → false.
 *
 * stayReady: nguồn đã từng sẵn sàng và vẫn đang mount — giữ ĐCCB hiện khi
 * areTilesLoaded / isSourceLoaded tạm false (zoom, lớp nền khác, PMTiles còn tải).
 * Không stayReady thì vẫn chờ sourceLoaded + tilesLoaded lần đầu (tránh ĐCCB hiện trước ~10s).
 */
export function isAdjustBasePlanReady({
  engine,
  parentShown = true,
  sourceId = '',
  sourceMounted = false,
  sourceLoaded = false,
  tilesLoaded = true,
  stayReady = false
} = {}) {
  if (engine !== 'maplibre') return true;
  if (!parentShown) return false;
  if (!sourceId) return true;
  if (!sourceMounted) return false;
  if (stayReady) return true;
  if (!sourceLoaded) return false;
  return tilesLoaded !== false;
}

/**
 * Cập nhật latch nguồn gốc đã sẵn sàng (pure — dùng cho unit check).
 * Bỏ khóa khi source unmount; ghi khi vừa ready lần đầu.
 */
export function nextBasePlanReadyLatch(latch, { sourceId = '', sourceMounted = false, ready = false } = {}) {
  const next = latch instanceof Set ? new Set(latch) : new Set();
  const sid = String(sourceId || '').trim();
  if (!sid) return next;
  if (!sourceMounted) next.delete(sid);
  else if (ready) next.add(sid);
  return next;
}
