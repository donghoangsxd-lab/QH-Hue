/**
 * Client main-thread cho analysis.worker.js — Promise API, fallback inline.
 * STEP 7 UI (sau) gọi createAnalysisClient() rồi serviceArea / coverage / floodBins…
 * Không đụng Leaflet / public/js/maplibre/; không gọi GEE/Overpass/OSRM.
 */
import {
  createStore,
  handleAnalysisMessage,
  ANALYSIS_TYPES,
  ARTIFACT_KEYS,
  STATUS,
  lineGradientFeature,
  lineGradientCollection
} from './lib/analysis/handlers.js';

let seq = 0;

function canUseWorker() {
  return typeof Worker !== 'undefined'
    && typeof URL !== 'undefined'
    && typeof import.meta !== 'undefined'
    && import.meta.url;
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.forceInline] — Node / test
 * @param {string|URL} [opts.workerUrl]
 * @param {string} [opts.manifestUrl]
 * @param {number} [opts.byteBudget]
 * @param {typeof fetch} [opts.fetch]
 * @param {object} [opts.artifactUrls]
 * @param {boolean} [opts.useCacheStorage]
 * @param {string} [opts.dataBase]
 */
export function createAnalysisClient(opts = {}) {
  const forceInline = !!opts.forceInline || !canUseWorker();
  const storeOpts = {
    manifestUrl: opts.manifestUrl,
    manifestFallbackUrl: opts.manifestFallbackUrl,
    byteBudget: opts.byteBudget,
    fetch: opts.fetch,
    artifactUrls: opts.artifactUrls,
    useCacheStorage: opts.useCacheStorage,
    dataBase: opts.dataBase
  };

  let worker = null;
  const pending = new Map();
  let store = createStore(storeOpts);

  if (!forceInline) {
    try {
      const url = opts.workerUrl || new URL('./analysis.worker.js', import.meta.url);
      worker = new Worker(url, { type: 'module' });
      worker.onmessage = (ev) => {
        const data = ev.data || {};
        const wait = pending.get(data.id);
        if (!wait) return;
        pending.delete(data.id);
        // not-available / aborted / budget là kết quả nghiệp vụ — resolve, không reject
        if (data.ok || data.status === STATUS.NOT_AVAILABLE
          || data.status === STATUS.ABORTED || data.status === STATUS.BUDGET) {
          wait.resolve(data);
        } else {
          wait.reject(Object.assign(new Error(data.error || data.reason || 'analysis_worker_error'), { result: data }));
        }
      };
      worker.onerror = (err) => {
        for (const [, wait] of pending) wait.reject(err);
        pending.clear();
        worker = null;
      };
      // Đồng bộ cấu hình store sang Worker
      const cfgId = ++seq;
      pending.set(cfgId, {
        resolve: () => {},
        reject: () => {}
      });
      worker.postMessage({ id: cfgId, type: 'configure', opts: {
        manifestUrl: storeOpts.manifestUrl,
        manifestFallbackUrl: storeOpts.manifestFallbackUrl,
        byteBudget: storeOpts.byteBudget,
        artifactUrls: storeOpts.artifactUrls,
        useCacheStorage: storeOpts.useCacheStorage,
        dataBase: storeOpts.dataBase
        // fetch không chuyển được qua Worker — Worker dùng fetch toàn cục
      } });
      pending.delete(cfgId);
    } catch {
      worker = null;
    }
  }

  function call(type, payload = {}) {
    if (!worker) {
      return handleAnalysisMessage(store, { type, ...payload }).then((result) => {
        if (result && result.ok === false) return result;
        return { ok: true, ...result };
      });
    }
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, type, ...payload });
      } catch (err) {
        pending.delete(id);
        reject(err);
      }
    });
  }

  function dispose() {
    if (worker) {
      worker.terminate();
      worker = null;
    }
    for (const [, wait] of pending) wait.reject(new Error('analysis_client_disposed'));
    pending.clear();
    store.dispose();
  }

  /** AbortSignal → promise reject khi abort (inline path truyền signal vào query). */
  function withSignal(type, payload, signal) {
    if (signal?.aborted) {
      return Promise.resolve({ ok: false, status: STATUS.ABORTED, reason: 'aborted' });
    }
    return call(type, { ...payload, signal });
  }

  return {
    get mode() { return worker ? 'worker' : 'inline'; },
    dispose,
    call,
    ARTIFACT_KEYS,
    STATUS,
    ANALYSIS_TYPES,

    ping: () => call('ping'),
    meta: () => call('meta'),
    ensureManifest: (signal) => withSignal('ensureManifest', {}, signal),

    /**
     * Vùng phục vụ: { facilityId } từ artifact, hoặc { lat, lng, radiusM } qua router + edge buffer.
     * Thiếu artifact → { ok:false, status:'not-available' } — không gọi Overpass.
     */
    serviceArea: (query = {}) => withSignal('serviceArea', query, query.signal),

    /** Đẳng thời bán kính mạng = serviceArea (walk). */
    isochrone: (query = {}) => withSignal('isochrone', query, query.signal),

    /** Độ phủ lưới 200 m trong polygon. */
    coverage: (query = {}) => withSignal('coverage', query, query.signal),

    /** Bậc ngập 0,1 m FABDEM table — thay getFloodBins&dem=fabdem. */
    floodBins: (query = {}) => withSignal('floodBins', query, query.signal),

    /** Thống kê phường từ ward-stats. */
    wardStats: (query = {}) => withSignal('wardStats', query, query.signal),

    /** Định tuyến trên đồ thị precompute. */
    route: (query = {}) => withSignal('route', query, query.signal),

    /** LineString + cumulative distance cho lineMetrics: true. */
    lineMetrics: (query = {}) => call('lineMetrics', query),

    // Sync helpers (không Worker)
    sync: {
      lineGradientFeature,
      lineGradientCollection
    }
  };
}

export {
  ANALYSIS_TYPES,
  ARTIFACT_KEYS,
  STATUS,
  createStore,
  handleAnalysisMessage,
  lineGradientFeature,
  lineGradientCollection
};
