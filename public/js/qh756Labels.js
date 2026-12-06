// Nhãn mã loại đất trên lớp QH756. Điểm đặt nhãn tính sẵn (polylabel) trong data/qh756/labels.json.
// Ngưỡng zoom: dưới mức này khung thành phố không có chữ. Cỡ chữ cố định trên màn hình, kiểu bản in.

export const QH756_LABEL_MIN_ZOOM = 15;
export const QH756_LABEL_FONT_PX = 12;
/** Đệm mỗi phía quanh bề rộng chữ đo được, kể halo, để hai mã không dính thành một chuỗi. */
export const QH756_LABEL_PAD_PX = 4;
/** Đất giao thông vẽ cam. Chỉ ghi mã khi phần nhìn thấy đủ rộng, không đặt chữ lên mặt đường. */
export const QH756_ROAD_CODES = new Set(['DGT']);
export const QH756_ROAD_MIN_DEPTH_M = 80;

const CELL_DEG = 0.02;

/** Mét trên một pixel Web Mercator tại vĩ độ và mức phóng. */
export function metersPerPixel(lat, zoom) {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / (2 ** zoom);
}

/**
 * File nhãn: { z, codes, pts }.
 * pts[i] = [chỉ số mã, lat×1e6, lng×1e6, độ sâu nội tiếp theo đề-xi-mét].
 */
export function decodeQh756Labels(doc) {
  const codes = Array.isArray(doc?.codes) ? doc.codes : [];
  const pts = Array.isArray(doc?.pts) ? doc.pts : [];
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const row = pts[i];
    const ma = String(codes[row[0]] || '').toUpperCase();
    if (!ma) continue;
    const lat = row[1] / 1e6;
    const lng = row[2] / 1e6;
    const depthM = row[3] / 10;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !(depthM > 0)) continue;
    out.push({ ma, lat, lng, depthM });
  }
  return out;
}

/** Lưới thô để chỉ xét nhãn trong khung nhìn. */
export function indexQh756Labels(labels, cellDeg = CELL_DEG) {
  const cells = new Map();
  for (let i = 0; i < labels.length; i++) {
    const lb = labels[i];
    const key = `${Math.floor(lb.lat / cellDeg)}:${Math.floor(lb.lng / cellDeg)}`;
    let bucket = cells.get(key);
    if (!bucket) {
      bucket = [];
      cells.set(key, bucket);
    }
    bucket.push(lb);
  }
  return { cellDeg, cells };
}

export function labelsInView(index, view) {
  if (!index) return [];
  const { cellDeg, cells } = index;
  const y0 = Math.floor(view.south / cellDeg);
  const y1 = Math.floor(view.north / cellDeg);
  const x0 = Math.floor(view.west / cellDeg);
  const x1 = Math.floor(view.east / cellDeg);
  const out = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const bucket = cells.get(`${y}:${x}`);
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) out.push(bucket[i]);
      }
    }
  }
  return out;
}

function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * Nhãn được vẽ: trong khung, vòng nội tiếp đủ chứa chữ, không đè nhãn đã giữ.
 * Lô sâu hơn (lô lớn) được giữ trước. zoom < minZoom → mảng rỗng.
 * project(lat, lng) → {x, y} pixel CSS. measure(mã) → bề rộng chữ.
 */
export function placeQh756Labels(labels, opts) {
  const zoom = Number(opts.zoom);
  const minZoom = opts.minZoom ?? QH756_LABEL_MIN_ZOOM;
  if (!(zoom >= minZoom) || !labels?.length) return [];
  const view = opts.view;
  const project = opts.project;
  const measure = opts.measure;
  const fontPx = opts.fontPx ?? QH756_LABEL_FONT_PX;
  const pad = opts.pad ?? QH756_LABEL_PAD_PX;
  const cand = [];
  for (let i = 0; i < labels.length; i++) {
    const lb = labels[i];
    if (lb.lat < view.south || lb.lat > view.north || lb.lng < view.west || lb.lng > view.east) continue;
    cand.push(lb);
  }
  cand.sort((a, b) => b.depthM - a.depthM);
  const placed = [];
  for (let i = 0; i < cand.length; i++) {
    const lb = cand[i];
    if (QH756_ROAD_CODES.has(lb.ma) && !(lb.depthM >= QH756_ROAD_MIN_DEPTH_M)) continue;
    const p = project(lb.lat, lb.lng);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const textW = measure(lb.ma);
    if (!(textW > 0)) continue;
    const dia = (lb.depthM * 2) / metersPerPixel(lb.lat, zoom);
    if (dia < textW || dia < fontPx) continue;
    const w = textW + pad * 2;
    const h = fontPx + pad * 2;
    const box = { left: p.x - w / 2, top: p.y - h / 2, right: p.x + w / 2, bottom: p.y + h / 2 };
    let clash = false;
    for (let j = 0; j < placed.length; j++) {
      if (overlaps(box, placed[j])) { clash = true; break; }
    }
    if (clash) continue;
    placed.push({ ma: lb.ma, x: p.x, y: p.y, w, h: fontPx, ...box });
  }
  return placed;
}
