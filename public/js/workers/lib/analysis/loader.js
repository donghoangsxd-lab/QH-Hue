/**
 * Nạp artifact phân tích từ data-manifest.json (no-cache) + URL versioned immutable.
 * Bộ nhớ + Cache Storage; abort; ngân sách byte. Không gọi GEE/Overpass/OSRM.
 */
import { ARTIFACT_KEYS, DEFAULT_BYTE_BUDGET, STATUS, notAvailable } from './keys.js';
import { decodeRoadGraphBin, decodeRoadGraphJson } from './decodeGraph.js';

const CACHE_NAME = 'qh-hue-analysis-artifacts-v1';

function defaultFetch(...args) {
  return fetch(...args);
}

function entryHash(entry) {
  if (entry == null) return null;
  if (typeof entry === 'string') return entry;
  if (typeof entry === 'object') return entry.hash || entry.v || entry.version || null;
  return null;
}

function entryUrl(entry) {
  if (entry && typeof entry === 'object' && entry.url) return String(entry.url);
  return null;
}

export class ArtifactStore {
  /**
   * @param {object} [opts]
   * @param {string} [opts.manifestUrl]
   * @param {number} [opts.byteBudget]
   * @param {typeof fetch} [opts.fetch]
   * @param {object} [opts.artifactUrls] — ghi đè URL tuyệt đối theo ARTIFACT_KEYS value
   * @param {boolean} [opts.useCacheStorage]
   * @param {string} [opts.dataBase] — gốc phục vụ /data/ (mặc định relative)
   */
  constructor(opts = {}) {
    this.manifestUrl = opts.manifestUrl || 'data/data-manifest.json';
    this.byteBudget = opts.byteBudget ?? DEFAULT_BYTE_BUDGET;
    this.fetchFn = opts.fetch || defaultFetch;
    this.artifactUrls = opts.artifactUrls || null;
    this.useCacheStorage = opts.useCacheStorage !== false
      && typeof caches !== 'undefined';
    this.dataBase = opts.dataBase || '';
    this.manifest = null;
    this.mem = new Map(); // key → { bytes, parsed, raw?, at }
    this.bytesUsed = 0;
    this._inflight = new Map();
  }

  async ensureManifest(signal) {
    if (this.manifest) return this.manifest;
    const res = await this.fetchFn(this.manifestUrl, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
      signal
    });
    if (!res.ok) throw new Error(`manifest HTTP ${res.status}`);
    this.manifest = await res.json();
    return this.manifest;
  }

  /** Resolve URL versioned cho khóa artifact. */
  resolveUrl(key) {
    if (this.artifactUrls && this.artifactUrls[key]) return this.artifactUrls[key];
    const man = this.manifest;
    if (!man) return null;
    const files = man.files || man;
    const entry = files[key];
    if (entry == null && !(man.urls && man.urls[key])) return null;
    if (man.urls && man.urls[key]) return man.urls[key];
    const explicit = entryUrl(entry);
    if (explicit) {
      const h = entryHash(entry);
      if (h && !/[?&]v=/.test(explicit)) {
        const join = explicit.includes('?') ? '&' : '?';
        return `${explicit}${join}v=${encodeURIComponent(h)}`;
      }
      return explicit;
    }
    const h = entryHash(entry);
    if (!h) return null;
    const base = this.dataBase || '';
    const path = `${base}${base && !base.endsWith('/') ? '/' : ''}data/${key}`.replace(/([^:]\/)\/+/g, '$1');
    return `${path}?v=${encodeURIComponent(h)}`;
  }

  hasKey(key) {
    if (this.artifactUrls && this.artifactUrls[key]) return true;
    if (!this.manifest) return false;
    const files = this.manifest.files || this.manifest;
    return !!(files[key] || (this.manifest.urls && this.manifest.urls[key]));
  }

  getCached(key) {
    const hit = this.mem.get(key);
    if (!hit) return null;
    hit.at = Date.now();
    return hit.parsed;
  }

  _evict(needBytes) {
    while (this.bytesUsed + needBytes > this.byteBudget && this.mem.size) {
      let oldestKey = null, oldestAt = Infinity;
      for (const [k, v] of this.mem) {
        if (v.at < oldestAt) { oldestAt = v.at; oldestKey = k; }
      }
      if (!oldestKey) break;
      const gone = this.mem.get(oldestKey);
      this.mem.delete(oldestKey);
      this.bytesUsed -= gone.bytes || 0;
    }
  }

  _put(key, parsed, bytes) {
    if (bytes > this.byteBudget) {
      return { ok: false, status: STATUS.BUDGET, reason: 'artifact_larger_than_budget', bytes, budget: this.byteBudget };
    }
    this._evict(bytes);
    if (this.bytesUsed + bytes > this.byteBudget) {
      return { ok: false, status: STATUS.BUDGET, reason: 'byte_budget', bytes, budget: this.byteBudget };
    }
    this.mem.set(key, { parsed, bytes, at: Date.now() });
    this.bytesUsed += bytes;
    return { ok: true, parsed, bytes };
  }

  async _cacheGet(url) {
    if (!this.useCacheStorage) return null;
    try {
      const cache = await caches.open(CACHE_NAME);
      return await cache.match(url);
    } catch {
      return null;
    }
  }

  async _cachePut(url, res) {
    if (!this.useCacheStorage) return;
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(url, res.clone());
    } catch { /* quota / private mode */ }
  }

  /**
   * @param {string} key — ARTIFACT_KEYS.*
   * @param {object} [opts]
   * @param {AbortSignal} [opts.signal]
   * @param {'json'|'arrayBuffer'|'text'} [opts.as]
   */
  async load(key, opts = {}) {
    const as = opts.as || 'json';
    const signal = opts.signal;
    const cached = this.getCached(key);
    if (cached != null) return { ok: true, status: STATUS.OK, data: cached, from: 'memory' };

    if (this._inflight.has(key)) return this._inflight.get(key);

    const job = (async () => {
      try {
        await this.ensureManifest(signal);
        if (!this.hasKey(key)) return notAvailable(`missing_manifest_key:${key}`);
        const url = this.resolveUrl(key);
        if (!url) return notAvailable(`no_url:${key}`);

        let res = await this._cacheGet(url);
        let from = 'cache-storage';
        if (!res) {
          res = await this.fetchFn(url, {
            cache: 'force-cache',
            signal,
            headers: { Accept: as === 'json' ? 'application/json' : '*/*' }
          });
          from = 'network';
          if (!res.ok) return notAvailable(`http_${res.status}:${key}`);
          await this._cachePut(url, res);
        }

        let bytes = Number(res.headers?.get?.('content-length')) || 0;
        let parsed;
        if (as === 'arrayBuffer') {
          const buf = await res.arrayBuffer();
          bytes = buf.byteLength;
          parsed = buf;
        } else if (as === 'text') {
          const text = await res.text();
          bytes = text.length;
          parsed = text;
        } else {
          const text = await res.text();
          bytes = text.length;
          parsed = JSON.parse(text);
        }

        const put = this._put(key, parsed, bytes);
        if (!put.ok) return put;
        return { ok: true, status: STATUS.OK, data: parsed, bytes, from, url };
      } catch (err) {
        if (err && (err.name === 'AbortError' || signal?.aborted)) {
          return { ok: false, status: STATUS.ABORTED, reason: 'aborted' };
        }
        return { ok: false, status: STATUS.ERROR, reason: String(err && err.message || err) };
      } finally {
        this._inflight.delete(key);
      }
    })();

    this._inflight.set(key, job);
    return job;
  }

  async loadServiceAreas(signal) {
    return this.load(ARTIFACT_KEYS.serviceAreas, { signal, as: 'json' });
  }

  async loadCoverageGrid(signal) {
    return this.load(ARTIFACT_KEYS.coverageGrid, { signal, as: 'json' });
  }

  async loadFloodTable(signal) {
    return this.load(ARTIFACT_KEYS.floodTable, { signal, as: 'json' });
  }

  async loadWardStats(signal) {
    return this.load(ARTIFACT_KEYS.wardStats, { signal, as: 'json' });
  }

  /** Ưu tiên .bin; fallback .json. Trả graph đã normalize. */
  async loadRoadGraph(signal) {
    const memKey = ARTIFACT_KEYS.roadGraphBin;
    const hit = this.getCached(memKey);
    if (hit && hit._adj !== undefined) {
      return { ok: true, status: STATUS.OK, data: hit, from: 'memory' };
    }

    await this.ensureManifest(signal);
    if (this.hasKey(ARTIFACT_KEYS.roadGraphBin) || (this.artifactUrls && this.artifactUrls[ARTIFACT_KEYS.roadGraphBin])) {
      const bin = await this.load(ARTIFACT_KEYS.roadGraphBin, { signal, as: 'arrayBuffer' });
      if (bin.ok) {
        try {
          const graph = decodeRoadGraphBin(bin.data);
          this.mem.set(memKey, { parsed: graph, bytes: bin.bytes || 0, at: Date.now() });
          return { ok: true, status: STATUS.OK, data: graph, from: bin.from, bytes: bin.bytes };
        } catch (err) {
          return { ok: false, status: STATUS.ERROR, reason: String(err.message || err) };
        }
      }
      if (bin.status !== STATUS.NOT_AVAILABLE) return bin;
    }

    if (this.hasKey(ARTIFACT_KEYS.roadGraphJson) || (this.artifactUrls && this.artifactUrls[ARTIFACT_KEYS.roadGraphJson])) {
      const js = await this.load(ARTIFACT_KEYS.roadGraphJson, { signal, as: 'json' });
      if (!js.ok) return js;
      try {
        const graph = decodeRoadGraphJson(js.data);
        this.mem.set(memKey, { parsed: graph, bytes: js.bytes || 0, at: Date.now() });
        return { ok: true, status: STATUS.OK, data: graph, from: js.from, bytes: js.bytes };
      } catch (err) {
        return { ok: false, status: STATUS.ERROR, reason: String(err.message || err) };
      }
    }
    return notAvailable('road_graph_missing');
  }

  clearMemory() {
    this.mem.clear();
    this.bytesUsed = 0;
  }

  dispose() {
    this.clearMemory();
    this.manifest = null;
  }
}

export { ARTIFACT_KEYS, CACHE_NAME };
