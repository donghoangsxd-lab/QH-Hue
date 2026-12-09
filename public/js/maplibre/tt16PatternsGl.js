/**
 * Hoa văn TT16 trên MapLibre (trục B): sprite fill-pattern từ cùng hatchTileCanvas Leaflet.
 * Nền trắng + nét màu TT16; không tô nền bằng màu hoa văn; không xoay thêm (C_HH đã transpose trong TILES).
 * addImage pixelRatio 2 — ô lặp liền mạch.
 */

import {
  TT16_STYLES,
  hatchTileCanvas,
  patternDominantAxis,
  TT16_PATTERN_AXIS,
  tt16HatchColor,
  tt16FillColor,
  isTransportLand
} from '../tt16Symbols.js';

export const IMAGE_PREFIX = 'tt16-';
export const EMPTY_PATTERN_ID = 'tt16-none';
/** Khớp sprite icon MapLibre (infra/icons): ảnh 2×, MapLibre hiển thị đúng cỡ CSS. */
export const PATTERN_PIXEL_RATIO = 2;
/** Lớp fill dưới pattern: gần trắng (pure #ffffff fill-color không hiện trên sat WebGL). */
export const WHITE_LAYER_COLOR = '#ffffee';
export const PATTERN_FILL_WHITE = '#ffffff';

const TRANSPORT_SKIP = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);

export function imageIdForKey(key) {
  return `${IMAGE_PREFIX}${key}`;
}

export function patternedLandKeys() {
  return Object.keys(TT16_STYLES).filter(
    (k) => TT16_STYLES[k]?.pattern && !TRANSPORT_SKIP.has(k) && !isTransportLand(k)
  );
}

/**
 * Bảng đối chiếu từng loại đất có hoa văn (nguồn: TT16_STYLES + TILES qua patternDominantAxis).
 * Không đoán hướng ngoài TT16_PATTERN_AXIS / đo nét trong ô.
 */
export function buildTt16PatternAudit() {
  const rows = [];
  for (const key of patternedLandKeys()) {
    const style = TT16_STYLES[key];
    const pattern = style.pattern;
    const fill = tt16FillColor(key) || PATTERN_FILL_WHITE;
    const hatch = tt16HatchColor(key) || style.color || '';
    const axis = patternDominantAxis(pattern);
    const expect = TT16_PATTERN_AXIS[pattern];
    let axisOk = true;
    let axisNote = axis;
    if (expect === 'mixed') {
      axisOk = axis === 'mixed' || axis === 'h' || axis === 'v';
      axisNote = `${axis} (lưới)`;
      // mixed: kỳ vọng có cả ngang+dọc — dominant có thể là h hoặc v nếu một hướng dài hơn
      axisOk = true;
    } else if (expect === 'v') {
      axisOk = axis === 'v';
      axisNote = 'dọc';
    } else if (expect === 'h') {
      axisOk = axis === 'h';
      axisNote = 'ngang';
    } else if (expect === 'd') {
      axisOk = axis === 'd';
      axisNote = 'chéo';
    } else {
      // Chưa có mẫu hướng tường minh trong TT16_PATTERN_AXIS — ghi hướng đo từ TILES (cùng Leaflet).
      axisNote = axis === 'v' ? 'dọc' : axis === 'h' ? 'ngang' : axis === 'd' ? 'chéo' : axis === 'none' ? 'chấm/ô' : axis;
      axisOk = true;
    }
    const fillOk = /^#fff(fff)?$/i.test(String(fill).trim()) || fill === PATTERN_FILL_WHITE;
    const ok = fillOk && axisOk && !!hatch && !!pattern;
    rows.push({
      key,
      label: style.label || key,
      pattern,
      huong: axisNote,
      axis,
      expect: expect || '—',
      mauNet: hatch,
      nen: fill,
      ok
    });
  }
  return rows;
}

function axisLabelVi(axis) {
  if (axis === 'v') return 'dọc';
  if (axis === 'h') return 'ngang';
  if (axis === 'd') return 'chéo';
  if (axis === 'none') return 'chấm/ô';
  return axis || '—';
}

/** Markdown bảng đối chiếu cho docs/maplibre-tt16-patterns.md */
export function tt16PatternAuditMarkdown(rows = buildTt16PatternAudit()) {
  const lines = [
    '| Loại đất | Hoa văn (TILES) | Hướng | Màu nét | Nền | Đạt? |',
    '|----------|-----------------|-------|---------|-----|------|'
  ];
  for (const r of rows) {
    const huong = r.expect && r.expect !== '—'
      ? `${axisLabelVi(r.axis)} (kỳ vọng ${r.expect === 'v' ? 'dọc' : r.expect === 'h' ? 'ngang' : r.expect === 'd' ? 'chéo' : r.expect})`
      : axisLabelVi(r.axis);
    lines.push(
      `| \`${r.key}\` ${r.label} | \`${r.pattern}\` | ${huong} | \`${r.mauNet}\` | \`${r.nen}\` | ${r.ok ? 'đạt' : 'lệch'} |`
    );
  }
  return lines.join('\n');
}

function withDevicePixelRatio(ratio, fn) {
  const prev = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
  try {
    Object.defineProperty(window, 'devicePixelRatio', {
      configurable: true,
      get: () => ratio
    });
  } catch { /* */ }
  try {
    return fn();
  } finally {
    try {
      Object.defineProperty(window, 'devicePixelRatio', {
        configurable: true,
        get: () => prev
      });
    } catch { /* */ }
  }
}

/**
 * Đăng ký sprite TT16: nền #ffffff đặc + nét hatch (cùng hatchTileCanvas).
 * pixelRatio 2 — nét sắc, ô CSS đúng cỡ Leaflet; không xoay sprite.
 */
export function registerTt16Images(map) {
  const registered = new Set();
  const missing = [];
  const axisWarn = [];

  if (!map.hasImage(EMPTY_PATTERN_ID)) {
    map.addImage(EMPTY_PATTERN_ID, {
      width: 1,
      height: 1,
      data: new Uint8Array([0, 0, 0, 0])
    });
  }

  withDevicePixelRatio(PATTERN_PIXEL_RATIO, () => {
    for (const key of Object.keys(TT16_STYLES)) {
      const style = TT16_STYLES[key];
      if (!style?.pattern) continue;
      if (TRANSPORT_SKIP.has(key) || isTransportLand(key)) continue;

      const expect = TT16_PATTERN_AXIS[style.pattern];
      if (expect && expect !== 'mixed') {
        const got = patternDominantAxis(style.pattern);
        if (expect === 'v' && got !== 'v') axisWarn.push(`${key}:${style.pattern} expect=v got=${got}`);
        if (expect === 'h' && got !== 'h') axisWarn.push(`${key}:${style.pattern} expect=h got=${got}`);
        if (expect === 'd' && got !== 'd') axisWarn.push(`${key}:${style.pattern} expect=d got=${got}`);
      }

      let canvas = null;
      try {
        canvas = hatchTileCanvas(key, false);
      } catch {
        missing.push(key);
        continue;
      }
      if (!canvas || !canvas.width || !canvas.height) {
        missing.push(key);
        continue;
      }

      const id = imageIdForKey(key);
      try {
        if (map.hasImage(id)) map.removeImage(id);
      } catch { /* */ }

      // Nền trắng đặc dưới nét — khoảng giữa nét = #ffffff; nét đúng màu TT16 (không halo / không đổi tông).
      const baked = document.createElement('canvas');
      baked.width = canvas.width;
      baked.height = canvas.height;
      const bctx = baked.getContext('2d', { willReadFrequently: true });
      bctx.fillStyle = PATTERN_FILL_WHITE;
      bctx.fillRect(0, 0, baked.width, baked.height);
      bctx.drawImage(canvas, 0, 0);
      const img = bctx.getImageData(0, 0, baked.width, baked.height);

      try {
        map.addImage(id, img, { pixelRatio: PATTERN_PIXEL_RATIO });
        registered.add(key);
      } catch (err) {
        console.warn('[maplibre] addImage TT16', key, err);
        missing.push(key);
      }
    }
  });

  if (axisWarn.length) {
    console.warn('[maplibre] TT16 pattern axis lệch mẫu', axisWarn.slice(0, 12));
  }

  return { registered, missing, pixelRatio: PATTERN_PIXEL_RATIO, axisWarn };
}
