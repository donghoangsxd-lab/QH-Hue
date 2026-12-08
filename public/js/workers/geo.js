/**
 * Client main-thread cho geo.worker.js — Promise API, Transferable, fallback inline.
 * STEP 9 UI (sau) gọi createGeoClient() rồi length/area/vn2000…; không đụng Leaflet.
 */
import { handleGeoMessage } from './lib/handlers.js';
import {
  CRS_PRESETS,
  vn2000ToWgs84 as vn2000ToWgs84Sync,
  wgs84ToVn2000 as wgs84ToVn2000Sync
} from './lib/vn2000.js';
import {
  geodesicLength as geodesicLengthSync,
  geodesicArea as geodesicAreaSync,
  perimeter as perimeterSync,
  bufferCircle as bufferCircleSync,
  snapNearest as snapNearestSync
} from './lib/measure.js';
import {
  densifySpline as densifySplineSync,
  sketchItemsToVn2000 as sketchItemsToVn2000Sync,
  vn2000EntitiesToSketch as vn2000EntitiesToSketchSync,
  DXF_SKETCH_LAYERS,
  DXF_LAYER_NAMES
} from './lib/cad.js';

let seq = 0;

function canUseWorker() {
  return typeof Worker !== 'undefined'
    && typeof URL !== 'undefined'
    && typeof import.meta !== 'undefined'
    && import.meta.url;
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.forceInline] — không tạo Worker (Node / test)
 * @param {string|URL} [opts.workerUrl] — ghi đè URL worker
 */
export function createGeoClient(opts = {}) {
  const forceInline = !!opts.forceInline || !canUseWorker();
  let worker = null;
  const pending = new Map();

  if (!forceInline) {
    try {
      const url = opts.workerUrl
        || new URL('./geo.worker.js', import.meta.url);
      worker = new Worker(url, { type: 'module' });
      worker.onmessage = (ev) => {
        const data = ev.data || {};
        const wait = pending.get(data.id);
        if (!wait) return;
        pending.delete(data.id);
        if (data.ok) wait.resolve(data);
        else wait.reject(new Error(data.error || 'geo_worker_error'));
      };
      worker.onerror = (err) => {
        for (const [, wait] of pending) wait.reject(err);
        pending.clear();
        worker = null;
      };
    } catch (err) {
      worker = null;
    }
  }

  function call(type, payload = {}, transferList) {
    if (!worker) {
      try {
        const result = handleGeoMessage({ type, ...payload });
        return Promise.resolve({ ok: true, ...result });
      } catch (err) {
        return Promise.reject(err);
      }
    }
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        const msg = { id, type, ...payload };
        if (transferList && transferList.length) worker.postMessage(msg, transferList);
        else worker.postMessage(msg);
      } catch (err) {
        pending.delete(id);
        reject(err);
      }
    });
  }

  /** Đóng Worker (nếu có). */
  function dispose() {
    if (worker) {
      worker.terminate();
      worker = null;
    }
    for (const [, wait] of pending) wait.reject(new Error('geo_client_disposed'));
    pending.clear();
  }

  function packLngLat(points) {
    const coords = new Float64Array(points.length * 2);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (Array.isArray(p)) {
        coords[i * 2] = +p[0];
        coords[i * 2 + 1] = +p[1];
      } else {
        coords[i * 2] = +p.lng;
        coords[i * 2 + 1] = +p.lat;
      }
    }
    return coords;
  }

  return {
    get mode() { return worker ? 'worker' : 'inline'; },
    dispose,
    call,
    CRS_PRESETS,
    DXF_SKETCH_LAYERS,
    DXF_LAYER_NAMES,

    ping: () => call('ping'),
    meta: () => call('meta'),

    vn2000ToWgs84: (easting, northing, crs) =>
      call('vn2000ToWgs84', { easting, northing, crs }),
    wgs84ToVn2000: (lat, lng, crs) =>
      call('wgs84ToVn2000', { lat, lng, crs }),

    /** points: [[E,N],...] hoặc Float64Array [E,N,...] */
    vn2000PointsToWgs84: (points, crs) => {
      if (points instanceof Float64Array) {
        return call('vn2000PointsToWgs84', { coords: points, crs }, [points.buffer]);
      }
      return call('vn2000PointsToWgs84', { coords: points, crs });
    },

    /** points GeoJSON [lng,lat] hoặc {lat,lng} */
    wgs84PointsToVn2000: (points, crs, mode = 'lnglat') => {
      if (points instanceof Float64Array) {
        return call('wgs84PointsToVn2000', { coords: points, crs, mode }, [points.buffer]);
      }
      return call('wgs84PointsToVn2000', { coords: points, crs, mode });
    },

    length: (points) => {
      if (Array.isArray(points) && points.length > 64) {
        const coords = packLngLat(points);
        return call('length', { coords }, [coords.buffer]);
      }
      return call('length', { coords: points });
    },

    area: (ring) => call('area', { coords: ring }),
    perimeter: (ring) => call('perimeter', { coords: ring }),
    pathLengthLeaflet: (points) => call('pathLengthLeaflet', { coords: points }),

    circle: (center, radiusM, opts) =>
      call('circle', { center, radiusM, opts }),

    snap: (cursor, vertices, opts) =>
      call('snap', { cursor, coords: vertices, opts }),

    densifySpline: (pts, segs) => call('densifySpline', { points: pts, segs }),
    cadExport: (items, crs) => call('cadExport', { items, crs }),
    cadImportTransform: (entities, opts = {}) =>
      call('cadImportTransform', { entities, ...opts }),

    // Sync helpers (cùng thuật toán, không qua Worker) — tiện test / hot path nhỏ
    sync: {
      vn2000ToWgs84: vn2000ToWgs84Sync,
      wgs84ToVn2000: wgs84ToVn2000Sync,
      geodesicLength: geodesicLengthSync,
      geodesicArea: geodesicAreaSync,
      perimeter: perimeterSync,
      bufferCircle: bufferCircleSync,
      snapNearest: snapNearestSync,
      densifySpline: densifySplineSync,
      sketchItemsToVn2000: sketchItemsToVn2000Sync,
      vn2000EntitiesToSketch: vn2000EntitiesToSketchSync
    }
  };
}

export {
  CRS_PRESETS,
  DXF_SKETCH_LAYERS,
  DXF_LAYER_NAMES,
  handleGeoMessage
};
