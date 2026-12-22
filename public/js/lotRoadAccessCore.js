/**
 * Nhận diện tự động tuyến đường tiếp cận và lộ giới cho lô đất quy hoạch (thuần JS, dùng cả trình duyệt và Node).
 *
 * Ưu tiên lộ giới chính thức cho mỗi cạnh mặt tiền:
 *   Tầng 1: Lớp bản đồ quy hoạch giao thông của đồ án (mang-luoi có logioi / mặt cắt)
 *   Tầng 2: Bảng lộ giới pháp lý trích từ QĐ phê duyệt, hoặc tim đường QHC cùng tên
 * Không còn xuất số ước lượng hình học (~XX m). Có tên nhưng thiếu lộ giới → «chưa xác định lộ giới»;
 * không tên + chỉ đo khoảng trống → không hiện (tránh tuyến ma).
 * Đo tia vuông góc vẫn dùng nội bộ (chặn bãi đỗ / mặt nước), không đưa vào kết quả.
 */

const DEG_TO_RAD = Math.PI / 180;
const M_PER_LAT = 110540;
const M_PER_LNG_EQ = 111320;

export const DEFAULT_OPTS = {
  adjTolM: 2.0,          // dung sai hở nét giữa 2 lô tiếp giáp (1–2 m)
  minChamferM: 4.0,      // loại cạnh vát ngắn (< 4 m)
  mergeAngleDeg: 22,     // gộp các đoạn mở cùng hướng thành 1 cạnh mặt tiền
  parallelCosMin: 0.80,  // |u_road · t_edge| >= 0.80 (~37°) mới xem là chạy song song mặt tiền
  perpCosMin: 0.78,      // |u_road · n_out| >= 0.78 (~39°) xem là đường đâm vuông góc vào lô
  maxRoadDistM: 55,      // khoảng cách tối đa từ mép lô ra tim đường (đủ phủ đại lộ 100 m)
  minRoadWidthM: 4,      // lộ giới ước tính tối thiểu (m)
  maxRoadWidthM: 36,     // lộ giới ước tính tối đa Tầng 3 (m)
  maxMedianThicknessM: 12, // bề dày tối đa dải phân cách cây xanh được bỏ qua khi bắn tia
  parkingBlockDistM: 12  // khoảng cách kiểm tra lô bãi đỗ xe chắn mặt tiền
};

function lotText(props) {
  if (!props) return '';
  return [props.l, props.loai_dat, props.n, props.ten_lo, props.i, props.id]
    .filter((v) => v != null && v !== '')
    .join(' ');
}

export function isRoadSurfaceLot(props) {
  const s = lotText(props);
  return /duonggt|duong[\s_-]*gt|giao[\s_-]*thong|giao\s*thông|long[\s_-]*duong|\bdgt\b/i.test(s);
}

export function isParkingLot(props) {
  const s = lotText(props);
  return /baidoxe|bai[\s_-]*(?:do|dau|giu)[\s_-]*xe|bãi\s*(?:đỗ|đậu|giữ)\s*xe|\bb[đd]x\b|parking/i.test(s);
}

export function isMedianGreenLot(props) {
  const s = lotText(props);
  return /cayxanh|cây\s*xanh|dải\s*phân\s*cách|daiphancach|\bcx(?:cc|cl|ct|cd)?[.\s_-]?\d*/i.test(s);
}

export function isWaterLot(props) {
  const s = lotText(props);
  return /songsuoi|sông\s*suối|mặt\s*nước|matnuoc|kênh\s*mương|hồ\s*điều\s*hòa/i.test(s);
}

export function normalizeRoadName(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s.replace(/\s*\([^)]*\)\s*/g, ' ');
  s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  s = s.replace(/^(duong|pho|tuyen|truc|qh|quy hoach|duong quy hoach|duong qh)\s+/g, '');
  s = s.replace(/^(duong|pho|tuyen|truc|qh)\s+/g, '');
  s = s.replace(/[^a-z0-9]+/g, ' ').trim();
  if (s.length < 2 || /^(khong ten|chua dat ten|duong|tuyen|noi bo|quy hoach|qh|duong qh|duong quy hoach|truc|lo gioi|0+|\d+|\d+(?:\s+\d+)?\s*m)$/.test(s)) return '';
  return s;
}

export function cleanRoadDisplayName(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s || /^(0+|chưa đặt tên|không tên|null|undefined|-+)$/i.test(s)) return '';
  return s;
}

export function parseRoadWidth(props, { roadSectionOf } = {}) {
  if (!props || typeof props !== 'object') return null;
  const toNum = (v) => {
    if (v == null || v === '') return NaN;
    const m = String(v).replace(',', '.').match(/\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : NaN;
  };
  const lg = toNum(props.logioi ?? props.lo_gioi ?? props.loGioi ?? props.widthM);
  if (lg >= 3 && lg <= 150) {
    return { widthM: lg, sectionCode: String(props.kyhieumatcat || props.s || '').trim() };
  }
  const lo = toNum(props.logioimin ?? props.lo_gioi_min);
  const hi = toNum(props.logioimax ?? props.lo_gioi_max);
  if (lo >= 3 && hi >= lo && hi <= 150) {
    return lo === hi
      ? { widthM: lo, sectionCode: String(props.kyhieumatcat || props.s || '').trim() }
      : { widthM: (lo + hi) / 2, widthRange: [lo, hi], sectionCode: String(props.kyhieumatcat || props.s || '').trim() };
  }
  if (hi >= 3 && hi <= 150) return { widthM: hi, sectionCode: String(props.kyhieumatcat || props.s || '').trim() };
  if (lo >= 3 && lo <= 150) return { widthM: lo, sectionCode: String(props.kyhieumatcat || props.s || '').trim() };

  // Thành phần đường dạng "2m+6,5m+2m"
  const tp = props.thanhphanduong || props.matcat || '';
  if (tp && /\+/.test(String(tp))) {
    const parts = String(tp).replace(/,/g, '.').match(/\d+(?:\.\d+)?/g);
    if (parts && parts.length >= 2) {
      const sum = parts.reduce((a, b) => a + parseFloat(b), 0);
      if (sum >= 3 && sum <= 150) {
        return { widthM: Math.round(sum * 100) / 100, sectionCode: String(props.kyhieumatcat || props.s || '').trim() };
      }
    }
  }

  // Ký hiệu mặt cắt QHC (giaothong10.json: p.s → roadSectionOf)
  const secCode = String(props.s || props.kyhieumatcat || '').trim();
  if (secCode && typeof roadSectionOf === 'function') {
    const sec = roadSectionOf(secCode);
    if (sec && sec.b) {
      if (Array.isArray(sec.b)) {
        return { widthM: (sec.b[0] + sec.b[1]) / 2, widthRange: sec.b, sectionCode: secCode };
      }
      if (Number(sec.b) >= 3) {
        return { widthM: Number(sec.b), sectionCode: secCode };
      }
    }
  }
  return null;
}

/** Lấy tất cả outer ring [ [lng, lat], ... ] từ Polygon hoặc MultiPolygon. */
export function outerRingsOf(geom) {
  if (!geom || !geom.coordinates) return [];
  if (geom.type === 'Polygon') {
    const r = geom.coordinates[0];
    return Array.isArray(r) && r.length >= 4 ? [r] : [];
  }
  if (geom.type === 'MultiPolygon') {
    const out = [];
    for (const poly of geom.coordinates) {
      const r = poly && poly[0];
      if (Array.isArray(r) && r.length >= 4) out.push(r);
    }
    return out;
  }
  return [];
}

/** Lấy tất cả polyline [ [lng, lat], ... ] từ LineString hoặc MultiLineString. */
export function lineCoordsOf(geom) {
  if (!geom || !geom.coordinates) return [];
  if (geom.type === 'LineString') return geom.coordinates.length >= 2 ? [geom.coordinates] : [];
  if (geom.type === 'MultiLineString') return geom.coordinates.filter((c) => Array.isArray(c) && c.length >= 2);
  return [];
}

export function geomCentroidLngLat(geom) {
  const rings = outerRingsOf(geom);
  let sx = 0, sy = 0, n = 0;
  for (const r of rings) {
    const len = r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.length - 1 : r.length;
    for (let i = 0; i < len; i++) {
      sx += r[i][0];
      sy += r[i][1];
      n++;
    }
  }
  return n ? [sx / n, sy / n] : null;
}

export function makeProjector(lng0, lat0) {
  const kx = M_PER_LNG_EQ * Math.cos(lat0 * DEG_TO_RAD);
  return {
    lng0,
    lat0,
    toXY: (pt) => [(pt[0] - lng0) * kx, (pt[1] - lat0) * M_PER_LAT]
  };
}

export function bboxOfXY(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

export function pointInRingXY(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const hit = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-12) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function pointToSegDistSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return (px - ax) ** 2 + (py - ay) ** 2;
  let t = ((px - ax) * dx + (py - ay) * dy) / l2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx, cy = ay + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

function distPointToRingXY(px, py, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const d2 = pointToSegDistSq(px, py, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
    if (d2 < best) best = d2;
  }
  return Math.sqrt(best);
}

/**
 * Chiếu tia O + s * D (s >= 0) cắt một ring kín → mảng các khoảng [sEnter, sExit] nằm bên trong ring.
 */
function rayRingIntervals(ox, oy, dx, dy, ring) {
  const hits = [];
  for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i][0], ay = ring[i][1];
    const bx = ring[i + 1][0], by = ring[i + 1][1];
    const ex = bx - ax, ey = by - ay;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-9) continue;
    const qpx = ax - ox, qpy = ay - oy;
    const s = (qpx * ey - qpy * ex) / denom;
    const u = (qpx * dy - qpy * dx) / denom;
    if (s >= 0 && u >= -1e-7 && u <= 1 + 1e-7) {
      hits.push(s);
    }
  }
  if (hits.length < 2) return [];
  hits.sort((a, b) => a - b);
  // Lọc trùng đỉnh
  const uniq = [hits[0]];
  for (let i = 1; i < hits.length; i++) {
    if (hits[i] - uniq[uniq.length - 1] > 1e-4) uniq.push(hits[i]);
  }
  const intervals = [];
  for (let i = 0; i + 1 < uniq.length; i += 2) {
    intervals.push([uniq[i], uniq[i + 1]]);
  }
  return intervals;
}

function prepareSiblingsXY(siblingLots, proj, maxDistM = 130) {
  const out = [];
  for (const sib of (siblingLots || [])) {
    if (!sib || !sib.geometry) continue;
    const props = sib.properties || {};
    if (isRoadSurfaceLot(props)) continue;
    const rings = outerRingsOf(sib.geometry);
    if (!rings.length) continue;
    const xyRings = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of rings) {
      const xy = r.map(proj.toXY);
      if (xy.length >= 3 && (xy[0][0] !== xy[xy.length - 1][0] || xy[0][1] !== xy[xy.length - 1][1])) {
        xy.push(xy[0]);
      }
      const b = bboxOfXY(xy);
      if (b[0] < minX) minX = b[0];
      if (b[1] < minY) minY = b[1];
      if (b[2] > maxX) maxX = b[2];
      if (b[3] > maxY) maxY = b[3];
      xyRings.push(xy);
    }
    if (maxX < -maxDistM || minX > maxDistM || maxY < -maxDistM || minY > maxDistM) continue;
    out.push({
      rings: xyRings,
      bbox: [minX, minY, maxX, maxY],
      props,
      isParking: isParkingLot(props),
      isMedianGreen: isMedianGreenLot(props),
      isWater: isWaterLot(props)
    });
  }
  return out;
}

function prepareRoadsXY(roadFeatures, proj, maxDistM = 150, { roadSectionOf } = {}) {
  const segs = [];
  for (const feat of (roadFeatures || [])) {
    if (!feat || !feat.geometry) continue;
    const props = feat.properties || {};
    const lines = lineCoordsOf(feat.geometry);
    if (!lines.length) continue;
    const rawName = props.tenduong || props.tendoituong || props.nhanbando || props.name || props.n || '';
    const roadName = cleanRoadDisplayName(rawName);
    const widthInfo = parseRoadWidth(props, { roadSectionOf });
    for (const line of lines) {
      const xy = line.map(proj.toXY);
      const b = bboxOfXY(xy);
      if (b[2] < -maxDistM || b[0] > maxDistM || b[3] < -maxDistM || b[1] > maxDistM) continue;
      for (let i = 0; i < xy.length - 1; i++) {
        const ax = xy[i][0], ay = xy[i][1];
        const bx = xy[i + 1][0], by = xy[i + 1][1];
        const dx = bx - ax, dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len < 0.5) continue;
        segs.push({
          ax, ay, bx, by,
          ux: dx / len, uy: dy / len,
          len,
          isStartEnd: i === 0,
          isFinishEnd: i === xy.length - 2,
          roadName,
          normName: normalizeRoadName(roadName),
          widthInfo,
          props
        });
      }
    }
  }
  return segs;
}

/**
 * Tách các cạnh đa giác lô, loại cạnh tiếp giáp lô khác trong cùng đồ án (dung sai ~1–2 m)
 * và cạnh vát ngắn (< 4 m), gộp các đoạn mở cùng hướng thành cạnh mặt tiền.
 */
export function extractFrontageEdges(lotGeom, siblingLots = [], opts = {}) {
  const cfg = { ...DEFAULT_OPTS, ...opts };
  const center = geomCentroidLngLat(lotGeom);
  if (!center) return { frontages: [], proj: null, siblingsXY: [] };
  const proj = makeProjector(center[0], center[1]);
  const rings = outerRingsOf(lotGeom);
  if (!rings.length) return { frontages: [], proj, siblingsXY: [] };

  // Tính bán kính lô để đặt phạm vi lọc sibling
  const lotRingsXY = rings.map((r) => {
    const xy = r.map(proj.toXY);
    if (xy.length >= 3 && (xy[0][0] !== xy[xy.length - 1][0] || xy[0][1] !== xy[xy.length - 1][1])) {
      xy.push(xy[0]);
    }
    return xy;
  });
  let lotRadius = 20;
  for (const r of lotRingsXY) {
    for (const [x, y] of r) {
      const d = Math.hypot(x, y);
      if (d > lotRadius) lotRadius = d;
    }
  }
  const siblingsXY = prepareSiblingsXY(siblingLots, proj, lotRadius + cfg.maxRoadWidthM + 35);
  const mergeCos = Math.cos(cfg.mergeAngleDeg * DEG_TO_RAD);
  const frontages = [];

  for (const ring of lotRingsXY) {
    const rawEdges = [];
    for (let i = 0; i < ring.length - 1; i++) {
      const ax = ring[i][0], ay = ring[i][1];
      const bx = ring[i + 1][0], by = ring[i + 1][1];
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy);
      if (len < 0.25) continue;
      const tx = dx / len, ty = dy / len;
      let nx = ty, ny = -tx;
      const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
      // Bảo đảm pháp tuyến hướng ra ngoài đa giác lô
      if (pointInRingXY(mx + nx * 0.25, my + ny * 0.25, ring)) {
        nx = -nx;
        ny = -ny;
      }

      // Kiểm tra tiếp giáp lô quy hoạch khác (dung sai adjTolM ~ 2 m)
      const nSamples = Math.min(13, Math.max(3, Math.ceil(len / 5) + 1));
      let adjHits = 0;
      let adjParkingHits = 0;
      for (let s = 0; s < nSamples; s++) {
        const frac = nSamples === 1 ? 0.5 : 0.1 + (0.8 * s) / (nSamples - 1);
        const qx = ax + dx * frac;
        const qy = ay + dy * frac;
        const px = qx + nx * Math.min(1.5, cfg.adjTolM * 0.75);
        const py = qy + ny * Math.min(1.5, cfg.adjTolM * 0.75);
        let hitSib = false;
        let hitPark = false;
        for (const sib of siblingsXY) {
          if (qx < sib.bbox[0] - cfg.adjTolM - 2 || qx > sib.bbox[2] + cfg.adjTolM + 2 ||
              qy < sib.bbox[1] - cfg.adjTolM - 2 || qy > sib.bbox[3] + cfg.adjTolM + 2) continue;
          for (const sr of sib.rings) {
            if (pointInRingXY(px, py, sr) || distPointToRingXY(qx, qy, sr) <= cfg.adjTolM) {
              // Xác nhận sibling nằm phía ngoài cạnh (hoặc dính sát mép cạnh)
              if (pointInRingXY(px, py, sr) || distPointToRingXY(px, py, sr) <= cfg.adjTolM + 0.5) {
                hitSib = true;
                if (sib.isParking) hitPark = true;
                break;
              }
            }
          }
          if (hitSib) break;
        }
        if (hitSib) {
          adjHits++;
          if (hitPark) adjParkingHits++;
        }
      }

      const isAdjacent = (adjHits / nSamples) >= 0.6;
      rawEdges.push({
        ax, ay, bx, by, len, tx, ty, nx, ny,
        isAdjacent,
        adjParking: adjParkingHits > 0
      });
    }

    if (!rawEdges.length) continue;

    // Gộp các đoạn mở liên tiếp cùng hướng (kể cả wrap-around đầu/cuối ring)
    const groups = [];
    for (const e of rawEdges) {
      if (e.isAdjacent) {
        groups.push(null); // ngắt nhóm
        continue;
      }
      const prev = groups.length ? groups[groups.length - 1] : null;
      if (prev && (prev.tx * e.tx + prev.ty * e.ty) >= mergeCos && (prev.nx * e.nx + prev.ny * e.ny) >= mergeCos) {
        const w1 = prev.len, w2 = e.len, tot = w1 + w2;
        const tx = prev.tx * w1 + e.tx * w2;
        const ty = prev.ty * w1 + e.ty * w2;
        const tLen = Math.hypot(tx, ty) || 1;
        const nx = prev.nx * w1 + e.nx * w2;
        const ny = prev.ny * w1 + e.ny * w2;
        const nLen = Math.hypot(nx, ny) || 1;
        prev.segments.push(e);
        prev.len = tot;
        prev.bx = e.bx;
        prev.by = e.by;
        prev.tx = tx / tLen;
        prev.ty = ty / tLen;
        prev.nx = nx / nLen;
        prev.ny = ny / nLen;
      } else {
        groups.push({
          segments: [e],
          ax: e.ax, ay: e.ay, bx: e.bx, by: e.by,
          len: e.len,
          tx: e.tx, ty: e.ty,
          nx: e.nx, ny: e.ny
        });
      }
    }

    // Wrap-around: gộp nhóm cuối và nhóm đầu nếu cùng hướng và đều mở
    if (groups.length >= 2 && groups[0] && groups[groups.length - 1]) {
      const first = groups[0];
      const last = groups[groups.length - 1];
      if ((first.tx * last.tx + first.ty * last.ty) >= mergeCos &&
          (first.nx * last.nx + first.ny * last.ny) >= mergeCos) {
        const w1 = last.len, w2 = first.len, tot = w1 + w2;
        const tx = last.tx * w1 + first.tx * w2;
        const ty = last.ty * w1 + first.ty * w2;
        const tLen = Math.hypot(tx, ty) || 1;
        const nx = last.nx * w1 + first.nx * w2;
        const ny = last.ny * w1 + first.ny * w2;
        const nLen = Math.hypot(nx, ny) || 1;
        last.segments.push(...first.segments);
        last.len = tot;
        last.bx = first.bx;
        last.by = first.by;
        last.tx = tx / tLen;
        last.ty = ty / tLen;
        last.nx = nx / nLen;
        last.ny = ny / nLen;
        groups[0] = null;
      }
    }

    for (const g of groups) {
      if (!g) continue;
      // Loại cạnh vát ngắn (< 4 m)
      if (g.len < cfg.minChamferM) continue;
      // Tâm cạnh mặt tiền
      let mx = 0, my = 0;
      for (const s of g.segments) {
        mx += ((s.ax + s.bx) * 0.5) * s.len;
        my += ((s.ay + s.by) * 0.5) * s.len;
      }
      g.mx = mx / g.len;
      g.my = my / g.len;
      frontages.push(g);
    }
  }

  return { frontages, proj, siblingsXY, lotRadius };
}

/**
 * Lấy tọa độ điểm trên polyline mặt tiền tại khoảng cách distFromStart (0..frontage.len).
 */
function sampleFrontagePoint(frontage, distFromStart) {
  let acc = 0;
  for (const s of frontage.segments) {
    if (acc + s.len >= distFromStart || s === frontage.segments[frontage.segments.length - 1]) {
      const f = s.len > 1e-6 ? Math.max(0, Math.min(1, (distFromStart - acc) / s.len)) : 0.5;
      return {
        x: s.ax + (s.bx - s.ax) * f,
        y: s.ay + (s.by - s.ay) * f,
        nx: s.nx,
        ny: s.ny
      };
    }
    acc += s.len;
  }
  return { x: frontage.mx, y: frontage.my, nx: frontage.nx, ny: frontage.ny };
}

/**
 * Tìm đoạn tim đường song song tốt nhất ở phía ngoài cạnh mặt tiền,
 * đồng thời phát hiện ca đường đâm thẳng vuông góc vào cạnh mặt tiền.
 */
function matchRoadToFrontage(frontage, roadSegs, cfg, maxBlockDist = Infinity) {
  let bestParallel = null;
  let perpStab = false;

  // Khung tọa độ cục bộ của cạnh mặt tiền: gốc tại (mx, my), trục u = tangent, trục v = outward normal
  const { mx, my, tx, ty, nx, ny, len } = frontage;
  const halfLen = len * 0.5;

  for (const seg of roadSegs) {
    const u1 = (seg.ax - mx) * tx + (seg.ay - my) * ty;
    const v1 = (seg.ax - mx) * nx + (seg.ay - my) * ny;
    const u2 = (seg.bx - mx) * tx + (seg.by - my) * ty;
    const v2 = (seg.bx - mx) * nx + (seg.by - my) * ny;

    const minU = Math.min(u1, u2), maxU = Math.max(u1, u2);
    const minV = Math.min(v1, v2), maxV = Math.max(v1, v2);
    if (maxV < -2.5 || minV > cfg.maxRoadDistM + 5) continue;
    if (maxU < -halfLen - 10 || minU > halfLen + 10) continue;

    const parCos = Math.abs(seg.ux * tx + seg.uy * ty);
    const perpCos = Math.abs(seg.ux * nx + seg.uy * ny);

    if (parCos >= cfg.parallelCosMin) {
      // Kiểm tra phần chồng dọc theo mặt tiền
      const ovLo = Math.max(minU, -halfLen - 6);
      const ovHi = Math.min(maxU, halfLen + 6);
      const overlap = ovHi - ovLo;
      if (overlap < Math.min(3, len * 0.25)) continue;

      // Khoảng cách vuông góc tại điểm giữa vùng chồng
      const midU = (ovLo + ovHi) * 0.5;
      const du = u2 - u1;
      const frac = Math.abs(du) > 1e-6 ? Math.max(0, Math.min(1, (midU - u1) / du)) : 0.5;
      const dOut = v1 + (v2 - v1) * frac;
      const segMaxD = (seg.widthInfo && seg.widthInfo.widthM >= 50) ? cfg.maxRoadDistM : Math.min(cfg.maxRoadDistM, 30);
      const blockCap = Number.isFinite(maxBlockDist) ? Math.min(segMaxD, maxBlockDist + 3.0) : segMaxD;
      if (dOut < -2.0 || dOut > blockCap) continue;

      // Ưu tiên gần mặt tiền; nếu cùng khoảng cách (~6 m), ưu tiên đoạn có đủ lộ giới + tên
      const effDist = Math.abs(dOut) - (seg.widthInfo ? 3.5 : 0) - (seg.roadName ? 1.5 : 0);
      if (!bestParallel || effDist < bestParallel.effDist) {
        bestParallel = {
          seg,
          dOut,
          effDist,
          overlap
        };
      }
    } else if (perpCos >= cfg.perpCosMin) {
      // Kiểm tra đường đâm thẳng vuông góc vào mặt tiền (một đầu hướng vào cạnh trong phạm vi gần)
      const nearEndInSpan =
        (v1 >= -2 && v1 <= 16 && Math.abs(u1) <= halfLen * 0.9 && v2 > v1 + 3) ||
        (v2 >= -2 && v2 <= 16 && Math.abs(u2) <= halfLen * 0.9 && v1 > v2 + 3);
      if (nearEndInSpan) perpStab = true;
    }
  }

  return { bestParallel, perpStab };
}

/**
 * Kiểm tra xem cạnh mặt tiền có bị lô bãi đỗ xe chắn ngay phía trước không,
 * đồng thời bắn nhiều tia vuông góc từ phần giữa cạnh để đo ước tính lộ giới (Tầng 3).
 */
function measureFrontageRays(frontage, siblingsXY, cfg) {
  const trim = Math.min(6, frontage.len * 0.2);
  const usable = Math.max(0.5, frontage.len - 2 * trim);
  const nRays = Math.min(9, Math.max(5, Math.floor(usable / 5) + 2));

  const hits = [];
  const allBlockDists = [];
  let parkingBlockedRays = 0;
  let waterBlockedRays = 0;

  for (let i = 0; i < nRays; i++) {
    const dAlong = nRays === 1 ? frontage.len * 0.5 : trim + (usable * i) / (nRays - 1);
    const pt = sampleFrontagePoint(frontage, dAlong);
    const ox = pt.x + pt.nx * 0.2;
    const oy = pt.y + pt.ny * 0.2;
    const dx = pt.nx, dy = pt.ny;

    // Thu thập mọi đoạn tia đi qua các sibling
    const events = [];
    for (const sib of siblingsXY) {
      // Quick reject bằng bbox dọc tia
      const endX = ox + dx * cfg.maxRoadWidthM;
      const endY = oy + dy * cfg.maxRoadWidthM;
      const rMinX = Math.min(ox, endX), rMaxX = Math.max(ox, endX);
      const rMinY = Math.min(oy, endY), rMaxY = Math.max(oy, endY);
      if (rMaxX < sib.bbox[0] || rMinX > sib.bbox[2] || rMaxY < sib.bbox[1] || rMinY > sib.bbox[3]) continue;

      for (const ring of sib.rings) {
        const ivs = rayRingIntervals(ox, oy, dx, dy, ring);
        for (const [s0, s1] of ivs) {
          if (s0 <= cfg.maxRoadWidthM && s1 >= 0.5) {
            events.push({ s0, s1, thickness: s1 - s0, sib });
          }
        }
      }
    }

    events.sort((a, b) => a.s0 - b.s0);

    for (const ev of events) {
      if (ev.s0 < 0.8 && ev.thickness < 1.5) continue;
      // Bỏ qua dải phân cách cây xanh hẹp giữa đường
      if (ev.sib.isMedianGreen && ev.thickness <= cfg.maxMedianThicknessM && ev.s0 >= 2.5) {
        continue;
      }
      // Lô nằm ngay sau bãi đỗ xe
      if (ev.sib.isParking && ev.s0 <= cfg.parkingBlockDistM) {
        parkingBlockedRays++;
        break;
      }
      // Đối diện sông suối / mặt nước: không đo như lòng đường
      if (ev.sib.isWater) {
        waterBlockedRays++;
        break;
      }
      const dist = ev.s0 + 0.2;
      allBlockDists.push(dist);
      if (dist >= cfg.minRoadWidthM && dist <= cfg.maxRoadWidthM) {
        hits.push(dist);
      }
      break;
    }
  }

  allBlockDists.sort((a, b) => a - b);
  const firstBlockDist = allBlockDists.length ? allBlockDists[Math.floor(allBlockDists.length / 2)] : Infinity;
  const behindParking = parkingBlockedRays >= Math.ceil(nRays * 0.5);
  const facesWater = waterBlockedRays >= Math.ceil(nRays * 0.6);

  if (behindParking || facesWater || hits.length < 2 || hits.length < Math.ceil(nRays * 0.35)) {
    return { widthM: null, behindParking, facesWater, firstBlockDist, sampleCount: hits.length, nRays };
  }

  hits.sort((a, b) => a - b);
  const mid = Math.floor(hits.length / 2);
  const median = hits.length % 2 === 1 ? hits[mid] : (hits[mid - 1] + hits[mid]) * 0.5;
  const p25 = hits[Math.floor(hits.length * 0.25)];
  const p75 = hits[Math.min(hits.length - 1, Math.floor(hits.length * 0.75))];

  // Nếu độ phân tán quá lớn → không đáng tin
  if ((p75 - p25) > Math.max(8, median * 0.4)) {
    return { widthM: null, behindParking: false, facesWater: false, firstBlockDist, sampleCount: hits.length, nRays };
  }

  const rounded = Math.round(median * 2) / 2;
  return { widthM: rounded, behindParking: false, facesWater: false, firstBlockDist, sampleCount: hits.length, nRays };
}

/** Mặt cắt chi tiết từ nguồn (thanhphanduong, vd "2m+6,5m+2m") → "2,0m + 6,5m + 2,0m"; không có → ''. */
export function crossSectionText(props) {
  const raw = String(props?.thanhphanduong || '').trim();
  if (!raw || !raw.includes('+')) return '';
  const toks = raw.split('+').map((t) => t.trim()).filter(Boolean);
  if (toks.length < 2) return '';
  const out = [];
  for (const t of toks) {
    const m = t.replace(/\s+/g, '').match(/^(\d+(?:[.,]\d+)?)m?$/i);
    if (!m) return '';
    const v = parseFloat(m[1].replace(',', '.'));
    if (!(v > 0)) return '';
    out.push(v.toFixed(1).replace('.', ',') + 'm');
  }
  return out.join(' + ');
}

const COMPASS_8 = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];

/** Hướng 8 phương của pháp tuyến hướng ra ngoài (x đông, y bắc) tính từ tâm lô. */
export function compassDirection8(nx, ny) {
  let deg = (Math.atan2(nx, ny) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  return COMPASS_8[Math.round(deg / 45) % 8];
}

/**
 * Nhận diện tuyến đường tiếp cận và lộ giới cho một lô đất quy hoạch.
 *
 * @param {object} input
 * @param {object} input.lotGeom — GeoJSON Polygon / MultiPolygon
 * @param {object} [input.lotProps]
 * @param {object[]} [input.siblingLots] — các lô quy hoạch khác trong cùng đồ án (không gồm lô hiện tại)
 * @param {object[]} [input.tier1Roads] — GeoJSON LineString/MultiLineString lớp bản đồ QH giao thông của đồ án
 * @param {object[]} [input.tier2Roads] — GeoJSON LineString/MultiLineString tim đường nền sẵn có (QHC / roads v2)
 * @param {Record<string, { name?: string, widthM?: number, widthRange?: [number, number], decision?: string, section?: string }>} [input.decisionWidths]
 * @param {(code: string) => any} [input.roadSectionOf]
 * @param {object} [input.opts]
 */
export function detectLotRoadAccess({
  lotGeom,
  lotProps = {},
  siblingLots = [],
  tier1Roads = [],
  tier2Roads = [],
  decisionWidths = {},
  roadSectionOf = null,
  opts = {}
} = {}) {
  const cfg = { ...DEFAULT_OPTS, ...opts };
  const empty = { frontages: [], stats: { candidateEdges: 0, tier1: 0, tier2: 0, tier3: 0, skipped: 0 } };
  if (!lotGeom || isRoadSurfaceLot(lotProps) || isWaterLot(lotProps)) return empty;

  const { frontages: edges, proj, siblingsXY, lotRadius } = extractFrontageEdges(lotGeom, siblingLots, cfg);
  if (!edges.length || !proj) return empty;

  const roadRadius = (lotRadius || 30) + cfg.maxRoadDistM + 30;
  const t1Segs = prepareRoadsXY(tier1Roads, proj, roadRadius, { roadSectionOf });
  const t2Segs = prepareRoadsXY(tier2Roads, proj, roadRadius, { roadSectionOf });

  const resolved = [];
  let skipped = 0;

  for (const edge of edges) {
    const rayRes = measureFrontageRays(edge, siblingsXY, cfg);

    // Kiểm tra bãi đỗ xe chắn ngay phía trước cạnh mặt tiền (không có tim đường nằm giữa)
    const m1 = matchRoadToFrontage(edge, t1Segs, cfg, rayRes.firstBlockDist);
    const m2 = matchRoadToFrontage(edge, t2Segs, cfg, rayRes.firstBlockDist);
    const nearestParallelDist = Math.min(
      m1.bestParallel ? Math.max(0, m1.bestParallel.dOut) : Infinity,
      m2.bestParallel ? Math.max(0, m2.bestParallel.dOut) : Infinity
    );

    if (rayRes.behindParking && nearestParallelDist > cfg.parkingBlockDistM) {
      skipped++;
      continue;
    }

    // Ca đặc biệt: đường đâm thẳng vuông góc vào lô mà không có đường song song
    if (!m1.bestParallel && !m2.bestParallel && (m1.perpStab || m2.perpStab)) {
      skipped++;
      continue;
    }

    // Tầng 1: Lớp bản đồ QH giao thông của đồ án có đủ lộ giới
    if (m1.bestParallel && m1.bestParallel.seg.widthInfo) {
      const seg = m1.bestParallel.seg;
      resolved.push({
        tier: 1,
        crossSection: crossSectionText(seg.props),
        source: 'tier1',
        roadName: seg.roadName || '',
        widthM: seg.widthInfo.widthM,
        widthRange: seg.widthInfo.widthRange || null,
        sectionCode: seg.widthInfo.sectionCode || '',
        estimated: false,
        undetermined: false,
        frontageLenM: Math.round(edge.len * 10) / 10,
        _nx: edge.nx,
        _ny: edge.ny,
        direction: compassDirection8(edge.nx, edge.ny)
      });
      continue;
    }

    // Tên đường thu được từ Tầng 1 (chưa có lộ giới) hoặc Tầng 2 (tim đường nền)
    const roadName = (m1.bestParallel && m1.bestParallel.seg.roadName)
      || (m2.bestParallel && m2.bestParallel.seg.roadName)
      || '';
    const normKey = normalizeRoadName(roadName);

    // Tầng 2a: Bảng lộ giới pháp lý trích từ QĐ phê duyệt theo tên đường
    const qdHit = normKey && decisionWidths ? decisionWidths[normKey] : null;
    if (qdHit && (Number(qdHit.widthM) >= 3 || Array.isArray(qdHit.widthRange))) {
      resolved.push({
        tier: 2,
        source: 'tier2',
        crossSection: crossSectionText(m1.bestParallel?.seg?.props) || '',
        roadName: roadName || qdHit.name || '',
        widthM: Number(qdHit.widthM) || (Array.isArray(qdHit.widthRange) ? (qdHit.widthRange[0] + qdHit.widthRange[1]) / 2 : null),
        widthRange: Array.isArray(qdHit.widthRange) ? qdHit.widthRange : null,
        sectionCode: qdHit.section || '',
        decision: qdHit.decision || '',
        estimated: false,
        undetermined: false,
        frontageLenM: Math.round(edge.len * 10) / 10,
        _nx: edge.nx,
        _ny: edge.ny,
        direction: compassDirection8(edge.nx, edge.ny)
      });
      continue;
    }

    // Tầng 2b: Lộ giới trên tim đường QHC — chỉ khi cùng tên với tuyến đã khớp (không mượn
    // widthRange mặt cắt mẫu 9-9/… của đoạn không tên / đoạn khác gần ngã tư).
    const t2Seg = m2.bestParallel?.seg || null;
    const t2Norm = t2Seg ? normalizeRoadName(t2Seg.roadName) : '';
    const t2SameName = !!(normKey && t2Norm && t2Norm === normKey);
    const t2NameOnly = !normKey && !!(t2Norm);
    if (t2Seg && t2Seg.widthInfo && (t2SameName || t2NameOnly)) {
      resolved.push({
        tier: 2,
        crossSection: crossSectionText(t2Seg.props) || crossSectionText(m1.bestParallel?.seg?.props),
        source: 'tier2',
        roadName: roadName || t2Seg.roadName || '',
        widthM: t2Seg.widthInfo.widthM,
        widthRange: t2Seg.widthInfo.widthRange || null,
        sectionCode: t2Seg.widthInfo.sectionCode || '',
        decision: 'QĐ 108/QĐ-TTg',
        estimated: false,
        undetermined: false,
        frontageLenM: Math.round(edge.len * 10) / 10,
        _nx: edge.nx,
        _ny: edge.ny,
        direction: compassDirection8(edge.nx, edge.ny)
      });
      continue;
    }

    // Có tên đường thật nhưng chưa có lộ giới chính thức (đồ án thiếu logioi / chưa có mục QĐ):
    // ghi nhận tuyến, KHÔNG tự đo hình học thành «~XX m».
    if (normKey) {
      resolved.push({
        tier: m1.bestParallel ? 1 : 2,
        source: m1.bestParallel ? 'tier1' : 'tier2',
        crossSection: '',
        roadName,
        widthM: null,
        widthRange: null,
        sectionCode: '',
        estimated: false,
        undetermined: true,
        frontageLenM: Math.round(edge.len * 10) / 10,
        _nx: edge.nx,
        _ny: edge.ny,
        direction: compassDirection8(edge.nx, edge.ny)
      });
      continue;
    }

    // Không tên + không lộ giới chính thức: không hiện (bỏ qua ước lượng Tầng 3 / tuyến ma).
    skipped++;
  }

  // Gộp trùng tên tuyến (vd đường cong tách thành 2 cạnh mặt tiền)
  const deduped = [];
  const byName = new Map();
  for (const item of resolved) {
    const key = normalizeRoadName(item.roadName);
    if (key) {
      const prev = byName.get(key);
      if (prev) {
        prev.frontageLenM = Math.round((prev.frontageLenM + item.frontageLenM) * 10) / 10;
        // Ưu tiên bản có lộ giới chính thức hơn bản «chưa xác định».
        const itemBetter = (!item.undetermined && prev.undetermined)
          || (item.tier < prev.tier && !item.undetermined)
          || (item.tier < prev.tier && item.undetermined === prev.undetermined);
        if (itemBetter) {
          Object.assign(prev, {
            tier: item.tier,
            source: item.source,
            widthM: item.widthM,
            widthRange: item.widthRange,
            sectionCode: item.sectionCode,
            decision: item.decision,
            estimated: item.estimated,
            undetermined: !!item.undetermined,
            crossSection: item.crossSection || prev.crossSection || ''
          });
        } else if (!prev.crossSection && item.crossSection) {
          prev.crossSection = item.crossSection;
        }
        continue;
      }
      byName.set(key, item);
    }
    if (!key) {
      // Tuyến không tên chỉ giữ khi đã có lộ giới chính thức (không giữ ước lượng).
      if (item.undetermined || item.estimated || item.widthM == null) continue;
      const sameDir = deduped.find((d) => !normalizeRoadName(d.roadName) && (d._nx * item._nx + d._ny * item._ny) >= 0.88);
      if (sameDir) {
        sameDir.frontageLenM = Math.round((sameDir.frontageLenM + item.frontageLenM) * 10) / 10;
        if (item.tier < sameDir.tier) {
          Object.assign(sameDir, { tier: item.tier, source: item.source, widthM: item.widthM, widthRange: item.widthRange, sectionCode: item.sectionCode, decision: item.decision, estimated: false, undetermined: false, crossSection: item.crossSection || '' });
        }
        continue;
      }
    }
    deduped.push(item);
  }
  for (const d of deduped) { delete d._nx; delete d._ny; }

  deduped.sort((a, b) => a.tier - b.tier || (b.roadName ? 1 : 0) - (a.roadName ? 1 : 0) || b.frontageLenM - a.frontageLenM);

  const stats = {
    candidateEdges: edges.length,
    tier1: deduped.filter((x) => x.tier === 1 && !x.undetermined).length,
    tier2: deduped.filter((x) => x.tier === 2 && !x.undetermined).length,
    tier3: 0,
    undetermined: deduped.filter((x) => x.undetermined).length,
    skipped
  };

  return { frontages: deduped, stats };
}

function fmtNumVi(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return Number.isInteger(v) ? String(v) : v.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
}

export function formatRoadWidth(item) {
  if (!item) return '';
  if (item.undetermined) return 'chưa xác định lộ giới';
  if (Array.isArray(item.widthRange) && item.widthRange.length === 2) {
    const [a, b] = item.widthRange;
    return a === b ? `${fmtNumVi(a)} m` : `${fmtNumVi(a)}–${fmtNumVi(b)} m`;
  }
  if (item.widthM == null || !Number.isFinite(Number(item.widthM))) return '';
  // Không còn hiện số ước lượng hình học (~XX m).
  if (item.estimated || item.tier === 3) return 'chưa xác định lộ giới';
  return `${fmtNumVi(item.widthM)} m`;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const TIER_BADGE = {
  1: { label: 'BĐ QHGT', title: 'Lấy trực tiếp từ lớp bản đồ quy hoạch giao thông của đồ án' },
  2: { label: 'QĐ duyệt', title: 'Đối chiếu bảng lộ giới từ quyết định phê duyệt quy hoạch' },
  3: { label: 'Chưa rõ', title: 'Có tên đường nhưng đồ án / QĐ chưa có lộ giới chính thức cho đoạn tiếp giáp' }
};

/** HTML hiển thị đường tiếp cận & lộ giới trong bảng thông tin lô đất (KHÔNG đưa vào copy text). */
export function roadAccessHtml(result) {
  const list = Array.isArray(result?.frontages) ? result.frontages : [];
  if (!list.length) return '';
  const rows = list.slice(0, 4).map((item) => {
    const name = item.roadName || 'Đường tiếp cận';
    const wText = formatRoadWidth(item);
    const undetermined = !!(item.undetermined || item.estimated || item.tier === 3 || wText === 'chưa xác định lộ giới');
    const badge = undetermined ? TIER_BADGE[3] : (TIER_BADGE[item.tier] || TIER_BADGE[3]);
    return `<div class="lp-road-row">
      <span class="lp-road-name" title="${esc(name)}">${esc(name)}</span>
      <span class="lp-road-right">
        <span class="lp-road-w${undetermined ? ' is-est' : ''}">${esc(wText)}</span>
        <span class="lp-road-src lp-road-t${undetermined ? 3 : item.tier}" title="${esc(badge.title)}">${esc(badge.label)}</span>
      </span>
    </div>`;
  }).join('');
  return `<div class="lp-road-access" data-road-access="1">
    <div class="lp-road-head">Đường tiếp cận &amp; lộ giới</div>
    <div class="lp-road-list">${rows}</div>
  </div>`;
}

function citeNum(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return v.toFixed(1).replace('.', ',');
}

/** Tên đường trong nội dung chép: giữ tên nguồn (không lặp «Đường Đường»); không tên → «Đường quy hoạch phía <hướng>». */
export function citeRoadName(item) {
  let name = String(item?.roadName || '').replace(/\s+/g, ' ').trim();
  name = name.replace(/^(đường\s+)+(?=đường\s)/i, '');
  const generic = !name || /^(đường|đường quy hoạch|đường qh|quy hoạch|qh|đường tiếp cận|tuyến|không tên|chưa đặt tên)$/i.test(name)
    || /^đường\s+\d+(?:[.,]\d+)?\s*m$/i.test(name);
  if (!generic) return name;
  const dir = item?.direction || '';
  return dir ? 'Đường quy hoạch phía ' + dir : 'Đường quy hoạch';
}

/** Lộ giới trong nội dung chép: «26,0m», «19,5–26,0m», hoặc «chưa xác định lộ giới» — không tự sinh «~XX m». */
export function citeRoadWidth(item) {
  if (!item) return '';
  if (item.undetermined || item.estimated || item.tier === 3) return 'chưa xác định lộ giới';
  if (Array.isArray(item.widthRange) && item.widthRange.length === 2 && item.widthRange[0] !== item.widthRange[1]) {
    return citeNum(item.widthRange[0]) + '–' + citeNum(item.widthRange[1]) + 'm';
  }
  if (item.widthM == null || !Number.isFinite(Number(item.widthM))) {
    return item.roadName ? 'chưa xác định lộ giới' : '';
  }
  return citeNum(item.widthM) + 'm';
}

/**
 * Khối «- Chỉ giới đường đỏ:» cho nội dung nút chép thông tin lô.
 * Tuyến thành phần dùng dấu «+ »; không chèn dòng trống sau tiêu đề.
 * Trả '' khi không có tuyến nào (đã lọc tuyến ma / ước lượng không tên).
 */
export function roadAccessCiteSection(result) {
  const list = (Array.isArray(result?.frontages) ? result.frontages : []).filter((f) => citeRoadWidth(f));
  if (!list.length) return '';
  const lines = list.map((item, i) => {
    const w = citeRoadWidth(item);
    const undetermined = w === 'chưa xác định lộ giới';
    const cs = undetermined || item.tier === 3 ? '' : String(item.crossSection || '').trim();
    const end = i === list.length - 1 ? '.' : ';';
    return '+ ' + citeRoadName(item) + ': ' + w + (cs ? ' (' + cs + ')' : '') + end;
  });
  return '- Chỉ giới đường đỏ:\n' + lines.join('\n');
}
