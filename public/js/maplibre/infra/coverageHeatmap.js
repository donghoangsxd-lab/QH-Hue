/**
 * Bản đồ nhiệt mức độ đáp ứng hạ tầng trục D trên MapLibre — «Số nhóm hạ tầng tiếp cận được tại mỗi vị trí» (0–8).
 *
 * Cùng logic Leaflet/GEE getHeatmapTile: với mỗi nhóm trong 8 nhóm INFRA_CODES, tô vòng tròn bán kính phục vụ
 * (effectiveRadius) quanh công trình đã duyệt → mỗi nhóm thành mặt nạ 0/1; cộng 8 mặt nạ → số nhóm 1..8.
 * Màu theo palette GEE min 1 max 8: #5dade2 #2ecc71 #f1c40f #f39c12 #e67e22 #d35400 #e74c3c #900c3f.
 *
 * Không gọi GEE lúc chạy: lưới ô tính ngay trên trình duyệt từ danh sách điểm HTXH đã nạp (cùng danh sách
 * Leaflet gửi lên getHeatmapTile), vẽ thành ảnh (canvas) đặt bằng nguồn image của MapLibre.
 * Tệp lưới dựng sẵn trên GCS (maplibre/precompute/coverage-grid) KHÔNG dùng: dựng từ infrastructure_hue.json
 * (gồm cả công trình quy hoạch) nên không khớp heatmap hiện trạng của Leaflet.
 */

import { effectiveRadius, state } from '../../state.js';
import { isApproved } from '../../utils.js';

export const HEAT_CODES = ['1-CV', '2-BDX', '3-MN', '4-TH', '5-THCS', '7-YT', '8-VH', '9-TM'];
export const HEAT_PALETTE = ['#5dade2', '#2ecc71', '#f1c40f', '#f39c12', '#e67e22', '#d35400', '#e74c3c', '#900c3f'];
export const HEAT_CELL_M = 50;
export const COVERAGE_SRC = 'infra-ht-coverage';
export const COVERAGE_LAYER = 'infra-ht-coverage-raster';
const CITY_NAME = 'Thành phố Huế';
const M_PER_DEG = 111320;

export function heatPoints(list) {
  return (list || []).filter((p) => p
    && HEAT_CODES.includes(p.type)
    && isApproved(p.status)
    && Number.isFinite(Number(p.lat))
    && Number.isFinite(Number(p.lng))
    && !(Number(p.lat) === 0 && Number(p.lng) === 0));
}

function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (((yi > lat) !== (yj > lat)) && (lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

export function pointInGeometry(lng, lat, geom) {
  if (!geom) return false;
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  for (const poly of polys) {
    if (!poly?.length || !pointInRing(lng, lat, poly[0])) continue;
    let inHole = false;
    for (let k = 1; k < poly.length; k++) if (pointInRing(lng, lat, poly[k])) { inHole = true; break; }
    if (!inHole) return true;
  }
  return false;
}

function geometryBBox(geom) {
  const b = { minLng: Infinity, minLat: Infinity, maxLng: -Infinity, maxLat: -Infinity };
  const polys = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
  for (const poly of polys) for (const ring of poly) for (const c of ring) {
    b.minLng = Math.min(b.minLng, c[0]); b.maxLng = Math.max(b.maxLng, c[0]);
    b.minLat = Math.min(b.minLat, c[1]); b.maxLat = Math.max(b.maxLat, c[1]);
  }
  return Number.isFinite(b.minLng) ? b : null;
}

/** Phường đang chọn (như Leaflet getWardFilteredList): chỉ tính điểm trong phường. */
export function selectedWardGeometry() {
  try {
    const name = state.selectedWard;
    if (!name || name === CITY_NAME) return null;
    const w = (state.wardLabelsList || []).find((x) => x.name === name);
    return w?.geometry || null;
  } catch { return null; }
}

/**
 * Tính lưới số nhóm 0..8.
 */
export function computeCoverageGrid(list, { cellM = HEAT_CELL_M, wardGeometry = null } = {}) {
  let pts = heatPoints(list);
  if (wardGeometry) pts = pts.filter((p) => pointInGeometry(Number(p.lng), Number(p.lat), wardGeometry));
  if (!pts.length) return null;
  const items = pts.map((p) => ({
    type: p.type,
    lat: Number(p.lat),
    lng: Number(p.lng),
    r: Number(effectiveRadius(p)) || 0
  })).filter((p) => p.r > 0);
  if (!items.length) return null;

  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity, maxR = 0;
  for (const p of items) {
    minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    minLng = Math.min(minLng, p.lng); maxLng = Math.max(maxLng, p.lng);
    maxR = Math.max(maxR, p.r);
  }
  const midLat = (minLat + maxLat) / 2;
  const kLat = M_PER_DEG;
  const kLng = M_PER_DEG * Math.cos((midLat * Math.PI) / 180);
  const pad = maxR + cellM;
  minLat -= pad / kLat; maxLat += pad / kLat;
  minLng -= pad / kLng; maxLng += pad / kLng;
  const dLat = cellM / kLat;
  const dLng = cellM / kLng;
  const rows = Math.ceil((maxLat - minLat) / dLat);
  const cols = Math.ceil((maxLng - minLng) / dLng);
  maxLat = minLat + rows * dLat;
  maxLng = minLng + cols * dLng;

  const counts = new Uint8Array(rows * cols);
  const mark = new Uint8Array(rows * cols);
  for (const code of HEAT_CODES) {
    mark.fill(0);
    for (const p of items) {
      if (p.type !== code) continue;
      const r2 = p.r * p.r;
      const r0 = Math.floor((p.lat - minLat) / dLat);
      const c0 = Math.floor((p.lng - minLng) / dLng);
      const span = Math.ceil(p.r / cellM) + 1;
      for (let dr = -span; dr <= span; dr++) {
        const rr = r0 + dr;
        if (rr < 0 || rr >= rows) continue;
        const dy = (minLat + (rr + 0.5) * dLat - p.lat) * kLat;
        const dy2 = dy * dy;
        if (dy2 > r2) continue;
        for (let dc = -span; dc <= span; dc++) {
          const cc = c0 + dc;
          if (cc < 0 || cc >= cols) continue;
          const dx = (minLng + (cc + 0.5) * dLng - p.lng) * kLng;
          if (dx * dx + dy2 <= r2) mark[rr * cols + cc] = 1;
        }
      }
    }
    for (let i = 0; i < counts.length; i++) counts[i] += mark[i];
  }
  return { counts, rows, cols, minLat, minLng, maxLat, maxLng, cellM };
}

/** Tra số nhóm tại một toạ độ (0 nếu ngoài lưới). */
export function coverageAt(grid, lng, lat) {
  if (!grid) return 0;
  if (lat < grid.minLat || lat > grid.maxLat || lng < grid.minLng || lng > grid.maxLng) return 0;
  const r = Math.floor(((lat - grid.minLat) / (grid.maxLat - grid.minLat)) * grid.rows);
  const c = Math.floor(((lng - grid.minLng) / (grid.maxLng - grid.minLng)) * grid.cols);
  if (r < 0 || c < 0 || r >= grid.rows || c >= grid.cols) return 0;
  return grid.counts[r * grid.cols + c];
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Ảnh PNG của lưới: hàng trên = vĩ độ lớn nhất; ô 0 nhóm trong suốt. */
export function coverageGridToDataUrl(grid) {
  if (!grid || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(grid.cols, grid.rows);
  const pal = HEAT_PALETTE.map(hexRgb);
  for (let r = 0; r < grid.rows; r++) {
    const srcRow = grid.rows - 1 - r;
    for (let c = 0; c < grid.cols; c++) {
      const v = grid.counts[srcRow * grid.cols + c];
      const o = (r * grid.cols + c) * 4;
      if (!v) { img.data[o + 3] = 0; continue; }
      const rgb = pal[Math.min(8, v) - 1];
      img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

export function gridCoordinates(grid) {
  return [
    [grid.minLng, grid.maxLat],
    [grid.maxLng, grid.maxLat],
    [grid.maxLng, grid.minLat],
    [grid.minLng, grid.minLat]
  ];
}

/** Thống kê theo phường: % ô có ≥ 1 nhóm và phân bố số nhóm (đối chiếu bảng Độ phủ). */
export function wardCoverageFromGrid(grid, wardGeom) {
  const out = { cells: 0, covered: 0, hist: new Array(9).fill(0), mean: 0, pct: 0 };
  if (!grid || !wardGeom) return out;
  const dLat = (grid.maxLat - grid.minLat) / grid.rows;
  const dLng = (grid.maxLng - grid.minLng) / grid.cols;
  const bb = geometryBBox(wardGeom);
  if (!bb) return out;
  const r0 = Math.max(0, Math.floor((bb.minLat - grid.minLat) / dLat));
  const r1 = Math.min(grid.rows - 1, Math.ceil((bb.maxLat - grid.minLat) / dLat));
  const c0 = Math.max(0, Math.floor((bb.minLng - grid.minLng) / dLng));
  const c1 = Math.min(grid.cols - 1, Math.ceil((bb.maxLng - grid.minLng) / dLng));
  let sum = 0;
  for (let r = r0; r <= r1; r++) {
    const lat = grid.minLat + (r + 0.5) * dLat;
    for (let c = c0; c <= c1; c++) {
      const lng = grid.minLng + (c + 0.5) * dLng;
      if (!pointInGeometry(lng, lat, wardGeom)) continue;
      const v = grid.counts[r * grid.cols + c];
      out.cells++;
      out.hist[v]++;
      if (v > 0) out.covered++;
      sum += v;
    }
  }
  out.pct = out.cells ? (100 * out.covered) / out.cells : 0;
  out.mean = out.cells ? sum / out.cells : 0;
  return out;
}

/**
 * Gắn lớp ảnh độ phủ vào bản đồ. Lớp heatmap mật độ điểm cũ (infra-ht-heatmap) giữ ẩn.
 */
export function createCoverageHeatmap(map, { beforeId, opacity = 0.3 } = {}) {
  let list = [];
  let grid = null;
  let key = '';
  let visible = false;
  let currentOpacity = opacity;
  let timer = 0;

  function signature() {
    const pts = heatPoints(list);
    let h = pts.length;
    for (const p of pts) {
      h = (h * 31 + Math.round(Number(p.lat) * 1e5) + Math.round(Number(p.lng) * 1e5) + Math.round(Number(effectiveRadius(p)) || 0)) % 2147483647;
    }
    return [h, state.globalBufferRadiusOverride ?? '', state.selectedWard || '', state.dataVersion ?? ''].join('|');
  }

  function ensureLayers(url, coords) {
    const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
    const src = map.getSource(COVERAGE_SRC);
    if (src && typeof src.updateImage === 'function') {
      src.updateImage({ url, coordinates: coords });
    } else {
      if (src) {
        try { if (map.getLayer(COVERAGE_LAYER)) map.removeLayer(COVERAGE_LAYER); map.removeSource(COVERAGE_SRC); } catch { /* */ }
      }
      map.addSource(COVERAGE_SRC, { type: 'image', url, coordinates: coords });
    }
    if (!map.getLayer(COVERAGE_LAYER)) {
      map.addLayer({
        id: COVERAGE_LAYER,
        type: 'raster',
        source: COVERAGE_SRC,
        paint: {
          'raster-opacity': currentOpacity,
          'raster-resampling': 'nearest',
          'raster-fade-duration': 0
        },
        layout: { visibility: visible ? 'visible' : 'none' }
      }, before);
    } else {
      map.setLayoutProperty(COVERAGE_LAYER, 'visibility', visible ? 'visible' : 'none');
    }
  }

  function rebuild() {
    if (!visible) return;
    const sig = signature();
    if (grid && sig === key && map.getLayer(COVERAGE_LAYER)) return;
    grid = computeCoverageGrid(list, { wardGeometry: selectedWardGeometry() });
    key = sig;
    if (!grid) {
      if (map.getLayer(COVERAGE_LAYER)) map.setLayoutProperty(COVERAGE_LAYER, 'visibility', 'none');
      return;
    }
    const url = coverageGridToDataUrl(grid);
    if (url) ensureLayers(url, gridCoordinates(grid));
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 60);
  }

  const onChange = () => { key = ''; schedule(); };
  document.getElementById('inputIsoRadius')?.addEventListener('change', onChange);
  document.getElementById('wardSelector')?.addEventListener('change', onChange);
  document.addEventListener('infra:ready', onChange);

  return {
    setPoints(next) {
      if (Array.isArray(next)) { list = next; key = ''; schedule(); }
    },
    setVisible(on) {
      visible = !!on;
      if (visible) rebuild();
      if (map.getLayer(COVERAGE_LAYER)) map.setLayoutProperty(COVERAGE_LAYER, 'visibility', visible && grid ? 'visible' : 'none');
      return visible;
    },
    setOpacity(v) {
      const n = Math.max(0, Math.min(1, Number(v)));
      if (!Number.isFinite(n)) return;
      currentOpacity = n;
      if (map.getLayer(COVERAGE_LAYER)) map.setPaintProperty(COVERAGE_LAYER, 'raster-opacity', n);
    },
    isVisible() { return visible; },
    getGrid() { return grid; },
    refresh() { key = ''; rebuild(); }
  };
}
