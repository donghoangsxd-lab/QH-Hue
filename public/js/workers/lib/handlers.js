/**
 * Bộ xử lý thuần (Node / Worker / fallback main thread) — một nguồn cho geo.worker.js và geo.js.
 */
import {
  CRS_PRESETS,
  resolveCrs,
  vn2000ToWgs84,
  wgs84ToVn2000,
  vn2000PointsToWgs84,
  wgs84PointsToVn2000
} from './vn2000.js';
import {
  geodesicLength,
  geodesicArea,
  perimeter,
  bufferCircle,
  circleAreaM2,
  snapNearest,
  pathLengthLeaflet,
  haversineMeters
} from './measure.js';
import {
  densifySpline,
  sketchItemsToVn2000,
  vn2000EntitiesToSketch,
  dxfXyToLatLng,
  latLngToDxfXy,
  DXF_SKETCH_LAYERS,
  DXF_LAYER_NAMES,
  looksGeographicXY,
  looksHueMeters,
  sketchCircleRingLngLat
} from './cad.js';

function coordsFromTransfer(msg) {
  if (msg.coords instanceof Float64Array) {
    const out = [];
    for (let i = 0; i + 1 < msg.coords.length; i += 2) {
      out.push([msg.coords[i], msg.coords[i + 1]]);
    }
    return out;
  }
  return msg.coords || msg.points || msg.ring || msg.vertices || [];
}

/** Xử lý một thông điệp { type, ... } → payload kết quả (không gồm id/ok). */
export function handleGeoMessage(msg) {
  const type = msg && msg.type;
  switch (type) {
    case 'ping':
      return { pong: true, presets: Object.keys(CRS_PRESETS) };

    case 'vn2000ToWgs84': {
      const [lat, lng] = vn2000ToWgs84(msg.easting ?? msg.E, msg.northing ?? msg.N, msg.crs);
      return { lat, lng, pair: [lat, lng] };
    }

    case 'wgs84ToVn2000': {
      const [E, N] = wgs84ToVn2000(msg.lat, msg.lng, msg.crs);
      return { E, N, pair: [E, N] };
    }

    case 'vn2000PointsToWgs84':
      return { points: vn2000PointsToWgs84(coordsFromTransfer(msg), msg.crs) };

    case 'wgs84PointsToVn2000':
      return {
        points: wgs84PointsToVn2000(coordsFromTransfer(msg), msg.crs, msg.mode || 'lnglat')
      };

    case 'length':
    case 'geodesicLength':
      return { meters: geodesicLength(coordsFromTransfer(msg), msg.opts || {}) };

    case 'pathLengthLeaflet':
      return { meters: pathLengthLeaflet(coordsFromTransfer(msg)) };

    case 'area':
    case 'geodesicArea': {
      const a = geodesicArea(coordsFromTransfer(msg));
      return { m2: a.m2, ha: a.ha };
    }

    case 'perimeter':
      return { meters: perimeter(coordsFromTransfer(msg)) };

    case 'circle':
    case 'bufferCircle': {
      const ring = bufferCircle(msg.center, msg.radiusM, msg.opts || {});
      return {
        ring,
        m2: circleAreaM2(msg.radiusM),
        ha: circleAreaM2(msg.radiusM) / 10000
      };
    }

    case 'snap':
    case 'snapNearest':
      return {
        snap: snapNearest(msg.cursor, coordsFromTransfer(msg), msg.opts || {})
      };

    case 'haversine':
      return { meters: haversineMeters(msg.a, msg.b, msg.radius) };

    case 'densifySpline':
      return { points: densifySpline(msg.points || msg.pts, msg.segs) };

    case 'sketchToVn2000':
    case 'cadExport':
      return sketchItemsToVn2000(msg.items, msg.crs);

    case 'vn2000ToSketch':
    case 'cadImportTransform':
      return {
        shapes: vn2000EntitiesToSketch(msg.entities, {
          geographic: !!msg.geographic,
          crs: msg.crs
        })
      };

    case 'dxfXyToLatLng':
      return dxfXyToLatLng(msg.x, msg.y, { geographic: !!msg.geographic, crs: msg.crs });

    case 'latLngToDxfXy': {
      const [E, N] = latLngToDxfXy(msg.lat, msg.lng, msg.crs);
      return { E, N, pair: [E, N] };
    }

    case 'detectXyKind': {
      const pts = coordsFromTransfer(msg);
      return {
        geographic: looksGeographicXY(pts) && !looksHueMeters(pts),
        hueMeters: looksHueMeters(pts)
      };
    }

    case 'sketchCircleRing':
      return {
        ring: sketchCircleRingLngLat(msg.center, msg.edge, msg.opts || {})
      };

    case 'resolveCrs':
      return { crs: resolveCrs(msg.crs) };

    case 'meta':
      return {
        layers: DXF_LAYER_NAMES,
        layerMap: DXF_SKETCH_LAYERS,
        presets: CRS_PRESETS
      };

    default:
      throw new Error(`unknown_type:${type}`);
  }
}

export const GEO_TYPES = Object.freeze([
  'ping', 'meta', 'resolveCrs',
  'vn2000ToWgs84', 'wgs84ToVn2000',
  'vn2000PointsToWgs84', 'wgs84PointsToVn2000',
  'length', 'geodesicLength', 'pathLengthLeaflet',
  'area', 'geodesicArea', 'perimeter',
  'circle', 'bufferCircle', 'snap', 'snapNearest', 'haversine',
  'densifySpline', 'sketchToVn2000', 'cadExport',
  'vn2000ToSketch', 'cadImportTransform',
  'dxfXyToLatLng', 'latLngToDxfXy', 'detectXyKind', 'sketchCircleRing'
]);
