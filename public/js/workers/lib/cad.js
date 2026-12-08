/**
 * Phần thuần CAD/DXF cho Worker — port từ sketchExport.js + hằng layer.
 * Giữ tên layer; không tải file / không DOM. Chuyển WGS84 ↔ VN-2000 qua lib/vn2000.js.
 */

import {
  CRS_PRESETS,
  resolveCrs,
  vn2000ToWgs84,
  wgs84ToVn2000
} from './vn2000.js';
import {
  haversineMeters,
  EARTH_RADIUS_LEAFLET,
  bufferCircle,
  destination
} from './measure.js';

/** Layer DXF phác thảo — khớp sketchExport.LAYERS */
export const DXF_SKETCH_LAYERS = Object.freeze({
  spline: 'PHAC_THAO_DUONG',
  line: 'PHAC_THAO_DUONG',
  polyline: 'PHAC_THAO_DUONG',
  arrow: 'PHAC_THAO_DUONG',
  polygon: 'PHAC_THAO_VUNG',
  circle: 'PHAC_THAO_VUNG',
  text: 'PHAC_THAO_CHU'
});

export const DXF_LAYER_NAMES = Object.freeze([...new Set(Object.values(DXF_SKETCH_LAYERS))]);

const ACI = Object.freeze({ '#f43f5e': 1, '#facc15': 2, '#22d3ee': 4, '#a3e635': 3, '#ffffff': 7 });
const SPLINE_SEGS = 12;
const CIRCLE_SEGMENTS = 72;
const HUE_XY = Object.freeze({ minE: 480000, maxE: 620000, minN: 1750000, maxN: 1900000 });

const num = (v) => Math.round(v * 1000) / 1000;

function asLatLng(p) {
  if (Array.isArray(p)) {
    if (Math.abs(p[0]) <= 90 && Math.abs(p[1]) > 90) return { lat: +p[0], lng: +p[1] };
    return { lat: +p[1], lng: +p[0] };
  }
  return { lat: +p.lat, lng: +p.lng };
}

/**
 * Catmull-Rom → chuỗi {lat,lng} — port densifySpline (sketchExport.js).
 */
export function densifySpline(pts, segs = SPLINE_SEGS) {
  if (!pts || pts.length < 2) return (pts || []).map(asLatLng);
  if (pts.length === 2) {
    const a = asLatLng(pts[0]), b = asLatLng(pts[1]);
    return [{ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }];
  }
  const at = (i) => {
    const p = pts[Math.max(0, Math.min(pts.length - 1, i))];
    return asLatLng(p);
  };
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let s = 0; s < segs; s++) {
      if (i > 0 && s === 0) continue;
      const t = s / segs, t2 = t * t, t3 = t2 * t;
      out.push({
        lat: 0.5 * ((2 * p1.lat) + (-p0.lat + p2.lat) * t + (2 * p0.lat - 5 * p1.lat + 4 * p2.lat - p3.lat) * t2 + (-p0.lat + 3 * p1.lat - 3 * p2.lat + p3.lat) * t3),
        lng: 0.5 * ((2 * p1.lng) + (-p0.lng + p2.lng) * t + (2 * p0.lng - 5 * p1.lng + 4 * p2.lng - p3.lng) * t2 + (-p0.lng + 3 * p1.lng - 3 * p2.lng + p3.lng) * t3)
      });
    }
  }
  out.push(at(pts.length - 1));
  return out;
}

export function looksGeographicXY(pts) {
  if (!pts.length) return false;
  const geo = pts.filter(([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90);
  return geo.length >= pts.length * 0.9;
}

export function looksHueMeters(pts) {
  return pts.some(([x, y]) =>
    x >= HUE_XY.minE && x <= HUE_XY.maxE && y >= HUE_XY.minN && y <= HUE_XY.maxN);
}

/** Một cặp XY DXF → {lat,lng}; geographic=true thì coi X=lng, Y=lat. */
export function dxfXyToLatLng(x, y, { geographic = false, crs = CRS_PRESETS.HUE_3 } = {}) {
  if (geographic) return { lat: y, lng: x };
  const [lat, lng] = vn2000ToWgs84(x, y, resolveCrs(crs));
  return { lat, lng };
}

export function latLngToDxfXy(lat, lng, crs = CRS_PRESETS.HUE_3) {
  return wgs84ToVn2000(lat, lng, resolveCrs(crs));
}

function radiusM(it) {
  const a = asLatLng(it.pts[0]);
  const b = asLatLng(it.pts[1]);
  return haversineMeters(a, b, EARTH_RADIUS_LEAFLET);
}

function exportPts(it) {
  return it.tool === 'spline' ? densifySpline(it.pts) : (it.pts || []).map(asLatLng);
}

/**
 * Chuyển items phác thảo → thực thể tọa độ VN-2000 (không ghép DXF text).
 * Thay phần hình học của sketchExport.dxfEntities / exportDxf.
 */
export function sketchItemsToVn2000(items, crsOrId = CRS_PRESETS.HUE_3) {
  const crs = resolveCrs(crsOrId);
  const entities = [];
  for (const it of items || []) {
    const layer = DXF_SKETCH_LAYERS[it.tool] || '0';
    const aci = ACI[it.color] || 7;
    const base = { tool: it.tool, layer, aci, dash: !!it.dash };
    if (it.tool === 'text') {
      const ll = asLatLng(it.pts[0]);
      const [x, y] = wgs84ToVn2000(ll.lat, ll.lng, crs);
      entities.push({
        ...base,
        type: 'TEXT',
        x: num(x),
        y: num(y),
        heightM: it.heightM || 16,
        text: String(it.text || '')
      });
    } else if (it.tool === 'circle') {
      const c = asLatLng(it.pts[0]);
      const [x, y] = wgs84ToVn2000(c.lat, c.lng, crs);
      entities.push({
        ...base,
        type: 'CIRCLE',
        x: num(x),
        y: num(y),
        r: num(radiusM(it))
      });
    } else if (it.tool === 'polygon') {
      const xy = (it.pts || []).map(p => {
        const ll = asLatLng(p);
        const [x, y] = wgs84ToVn2000(ll.lat, ll.lng, crs);
        return [num(x), num(y)];
      });
      entities.push({ ...base, type: 'POLYLINE', closed: true, pts: xy });
    } else {
      const xy = exportPts(it).map(ll => {
        const [x, y] = wgs84ToVn2000(ll.lat, ll.lng, crs);
        return [num(x), num(y)];
      });
      const ent = { ...base, type: 'POLYLINE', closed: false, pts: xy };
      if (it.tool === 'arrow' && it.head && it.head.length >= 3) {
        ent.head = it.head.map(p => {
          const ll = asLatLng(p);
          const [x, y] = wgs84ToVn2000(ll.lat, ll.lng, crs);
          return [num(x), num(y)];
        });
      }
      entities.push(ent);
    }
  }
  return {
    crs: { id: crs.id || null, lon0: crs.lon0, k0: crs.k0 },
    layers: [...DXF_LAYER_NAMES],
    entities
  };
}

/**
 * Thực thể XY (mét hoặc geographic) → shapes {tool, pts:[{lat,lng}]} — phần thuần của sketchShapesFromDxf.
 * Không parse DXF text; nhận mảng đã tách.
 */
export function vn2000EntitiesToSketch(entities, {
  geographic = false,
  crs = CRS_PRESETS.HUE_3
} = {}) {
  const out = [];
  for (const ent of entities || []) {
    const color = ent.color || null;
    if (ent.type === 'CIRCLE' || ent.tool === 'circle') {
      const c = dxfXyToLatLng(ent.x, ent.y, { geographic, crs });
      // Đặt điểm mép theo geodesic + R Leaflet để radiusM round-trip khớp ≤1 mm
      // (cộng r trên mặt phẳng VN-2000 lệch vài cm so với bán kính DXF).
      let edge;
      if (geographic) {
        edge = { lat: ent.y, lng: ent.x + ent.r };
      } else {
        const [elng, elat] = destination(c.lng, c.lat, ent.r, 90, EARTH_RADIUS_LEAFLET);
        edge = { lat: elat, lng: elng };
      }
      out.push({ tool: 'circle', pts: [c, edge], color, dash: !!ent.dash });
    } else if (ent.type === 'TEXT' || ent.tool === 'text') {
      out.push({
        tool: 'text',
        pts: [dxfXyToLatLng(ent.x, ent.y, { geographic, crs })],
        text: ent.text || '',
        color
      });
    } else {
      const pts = (ent.pts || []).map(([x, y]) => dxfXyToLatLng(x, y, { geographic, crs }));
      const tool = ent.closed || ent.tool === 'polygon' ? 'polygon' : (ent.tool === 'arrow' ? 'arrow' : 'polyline');
      const shape = { tool, pts, color, dash: !!ent.dash };
      if (ent.head) shape.head = ent.head.map(([x, y]) => dxfXyToLatLng(x, y, { geographic, crs }));
      out.push(shape);
    }
  }
  return out;
}

/** Ring WGS84 [lng,lat] cho circle sketch (72 bước) — khớp sketchExport.circleRing dùng turf.circle. */
export function sketchCircleRingLngLat(center, edge, { steps = CIRCLE_SEGMENTS } = {}) {
  const c = asLatLng(center);
  const e = asLatLng(edge);
  const r = haversineMeters(c, e, EARTH_RADIUS_LEAFLET);
  return bufferCircle({ lat: c.lat, lng: c.lng }, r, { steps });
}

export { HUE_XY, CIRCLE_SEGMENTS, SPLINE_SEGS };
