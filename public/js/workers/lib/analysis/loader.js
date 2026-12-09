/**
 * Nạp artifact phân tích từ data-manifest.json (no-cache) + URL versioned immutable.
 * Bộ nhớ + Cache Storage; abort; ngân sách byte. Không gọi GEE/Overpass/OSRM.
 *
 * service-areas: ưu tiên index + 1 shard theo facilityId; thiếu khóa precompute → monolith.
 * road-graph: ưu tiên .bin.gz (client gunzip) → .bin; JSON chỉ khi không có .bin (gói cũ).
 */
import {
  ARTIFACT_KEYS,
  DEFAULT_BYTE_BUDGET,
  PRECOMPUTE_PREFIX,
  ROAD_GRAPH_BIN_RE,
  ROAD_GRAPH_GZ_RE,
  STATUS,
  notAvailable,
  serviceAreaShardKey
} from './keys.js';
import { decodeRoadGraphBin, decodeRoadGraphJson } from './decodeGraph.js';

const CACHE_NAME = 'qh-hue-analysis-artifacts-v1';

function defaultFetch(...args) {
  return fetch(...args);
}

/** URL/path kết thúc .gz (bỏ query). */
export function urlLooksGzip(url) {
  const s = String(url || '');
  try {
    return /\.gz$/i.test(new URL(s, 'https://qh.invalid').pathname);
  } catch {
    return /\.gz(\?|#|$)/i.test(s);
  }
}

export function hasGunzipStream() {
  return typeof DecompressionStream === 'function';
}

/** Fetch đã có body gzip (object .gz thường) → ArrayBuffer đã giải nén. */
export async function gunzipArrayBuffer(buf) {
  if (!hasGunzipStream()) {
    const err = new Error('no_decompression_stream');
    err.code = 'no_decompression_stream';
    throw err;
  }
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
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
   * @param {object} [opts.artifactUrls] — ghi đè URL tuyệt đối theo ARTIFACT_KEYS value / khóa versioned
   * @param {boolean} [opts.useCacheStorage]
   * @param {string} [opts.dataBase] — gốc phục vụ /data/ (mặc định relative)
   */
  constructor(opts = {}) {
    // GCS MapLibre (precompute) trước; fallback bản tĩnh repo nếu lỗi mạng/403.
    this.manifestUrl = opts.manifestUrl || '/gcs/maplibre/data-manifest.json';
    this.manifestFallbackUrl = opts.manifestFallbackUrl || 'data/data-manifest.json';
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
    const urls = [this.manifestUrl];
    if (this.manifestFallbackUrl && this.manifestFallbackUrl !== this.manifestUrl) {
      urls.push(this.manifestFallbackUrl);
    }
    let lastErr = null;
    for (const url of urls) {
      try {
        const res = await this.fetchFn(url, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache' },
          signal
        });
        if (!res.ok) {
          lastErr = new Error(`manifest HTTP ${res.status} @ ${url}`);
          continue;
        }
        this.manifest = await res.json();
        this.manifestUrl = url;
        return this.manifest;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('manifest unavailable');
  }

  /** Mọi khóa trong files ∪ urls ∪ artifactUrls. */
  _allManifestKeys() {
    const out = new Set();
    if (this.artifactUrls) {
      for (const k of Object.keys(this.artifactUrls)) out.add(k);
    }
    if (!this.manifest) return out;
    const files = this.manifest.files || this.manifest;
    if (files && typeof files === 'object') {
      for (const k of Object.keys(files)) out.add(k);
    }
    if (this.manifest.urls && typeof this.manifest.urls === 'object') {
      for (const k of Object.keys(this.manifest.urls)) out.add(k);
    }
    return out;
  }

  /** Tìm khóa khớp predicate (hash-in-name pack-browser). */
  findManifestKey(predicate) {
    for (const k of this._allManifestKeys()) {
      if (predicate(k)) return k;
    }
    return null;
  }

  /**
   * Khóa index service-areas: alias ổn định hoặc `…/service-areas-index.<hash12>.json`.
   * @returns {string|null}
   */
  resolveServiceAreasIndexKey() {
    const alias = ARTIFACT_KEYS.serviceAreasIndex;
    if (this.hasKey(alias)) return alias;
    return this.findManifestKey((k) =>
      /^maplibre\/precompute\/service-areas-index(\.[0-9a-f]{12})?\.json$/i.test(k)
    );
  }

  /**
   * Khóa road-graph.bin.gz (object thường trên GCS, không Content-Encoding).
   * @returns {string|null}
   */
  resolveRoadGraphGzKey() {
    const alias = ARTIFACT_KEYS.roadGraphBinGzPrecompute;
    if (this.hasKey(alias)) return alias;
    return this.findManifestKey((k) => ROAD_GRAPH_GZ_RE.test(k));
  }

  /**
   * Khóa road-graph.bin: precompute versioned → analysis cũ (không khớp .bin.gz).
   * @returns {string|null}
   */
  resolveRoadGraphBinKey() {
    const preAlias = ARTIFACT_KEYS.roadGraphBinPrecompute;
    if (this.hasKey(preAlias)) return preAlias;
    const preVersioned = this.findManifestKey((k) => ROAD_GRAPH_BIN_RE.test(k));
    if (preVersioned) return preVersioned;
    if (this.hasKey(ARTIFACT_KEYS.roadGraphBin)) return ARTIFACT_KEYS.roadGraphBin;
    return null;
  }

  hasPrecomputeServiceAreas() {
    return !!this.resolveServiceAreasIndexKey();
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
    if (!key) return false;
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
   * @param {string} key — ARTIFACT_KEYS.* hoặc khóa versioned
   * @param {object} [opts]
   * @param {AbortSignal} [opts.signal]
   * @param {'json'|'arrayBuffer'|'text'} [opts.as]
   */
  async load(key, opts = {}) {
    const as = opts.as || 'json';
    const signal = opts.signal;
    const cached = this.getCached(key);
    if (cached != null) return { ok: true, status: STATUS.OK, data: cached, from: 'memory', bytes: this.mem.get(key)?.bytes || 0 };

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
          let buf = await res.arrayBuffer();
          // Object .gz thường (không Content-Encoding): client tự giải nén.
          if (urlLooksGzip(url) || /\.gz$/i.test(String(key))) {
            buf = await gunzipArrayBuffer(buf);
          }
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

  async loadServiceAreasIndex(signal) {
    await this.ensureManifest(signal);
    const key = this.resolveServiceAreasIndexKey();
    if (!key) return notAvailable('service_areas_index_missing');
    const loaded = await this.load(key, { signal, as: 'json' });
    if (loaded.ok) loaded.indexKey = key;
    return loaded;
  }

  /**
   * Nạp đúng một shard theo tên file trong index.byId (cache bộ nhớ theo khóa shard).
   * @param {string} fileName — ví dụ service-areas.1-CV.0.<hash>.json
   */
  async loadServiceAreaShard(fileName, signal) {
    const key = serviceAreaShardKey(fileName);
    if (!key) return notAvailable('service_area_shard_name_empty');
    await this.ensureManifest(signal);
    if (!this.hasKey(key)) {
      // artifactUrls có thể gắn theo basename
      const base = String(fileName).replace(/^.*\//, '');
      if (this.artifactUrls && this.artifactUrls[base]) {
        this.artifactUrls[key] = this.artifactUrls[base];
      } else if (!this.hasKey(key)) {
        return notAvailable(`missing_manifest_key:${key}`);
      }
    }
    const loaded = await this.load(key, { signal, as: 'json' });
    if (loaded.ok) loaded.shardKey = key;
    return loaded;
  }

  /**
   * facilityId → index.byId → một shard (không nạp monolith).
   * Thiếu index → fallback monolith analysis/service-areas.json.
   * @returns {{ ok, data, mode: 'shard'|'monolith', indexKey?, shardKey?, bytes?, from? }}
   */
  async loadServiceAreasForFacility(facilityId, signal) {
    await this.ensureManifest(signal);
    const indexKey = this.resolveServiceAreasIndexKey();
    if (indexKey) {
      const indexLoad = await this.load(indexKey, { signal, as: 'json' });
      if (!indexLoad.ok) return indexLoad;
      const id = String(facilityId);
      const meta = indexLoad.data?.byId?.[id];
      if (!meta?.file) {
        return notAvailable(`facility_not_in_index:${id}`);
      }
      const shardLoad = await this.loadServiceAreaShard(meta.file, signal);
      if (!shardLoad.ok) return shardLoad;
      return {
        ok: true,
        status: STATUS.OK,
        data: shardLoad.data,
        mode: 'shard',
        indexKey,
        shardKey: shardLoad.shardKey || serviceAreaShardKey(meta.file),
        facilityMeta: meta,
        bytes: (indexLoad.from === 'memory' ? 0 : (indexLoad.bytes || 0))
          + (shardLoad.from === 'memory' ? 0 : (shardLoad.bytes || 0)),
        bytesIndex: indexLoad.bytes || 0,
        bytesShard: shardLoad.bytes || 0,
        fromIndex: indexLoad.from,
        fromShard: shardLoad.from,
        from: shardLoad.from
      };
    }
    // Fallback gói cũ (production chưa upload precompute)
    return this.loadServiceAreasMonolith(signal);
  }

  async loadServiceAreasMonolith(signal) {
    const loaded = await this.load(ARTIFACT_KEYS.serviceAreas, { signal, as: 'json' });
    if (loaded.ok) {
      loaded.mode = 'monolith';
    }
    return loaded;
  }

  /** @deprecated Dùng loadServiceAreasForFacility khi có facilityId. Monolith / index thô. */
  async loadServiceAreas(signal) {
    await this.ensureManifest(signal);
    if (this.hasPrecomputeServiceAreas()) {
      return this.loadServiceAreasIndex(signal);
    }
    return this.loadServiceAreasMonolith(signal);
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

  /**
   * Ưu tiên road-graph.bin.gz (client gunzip) → .bin (precompute rồi analysis).
   * Thiếu DecompressionStream mà chỉ có .gz → tải lại .bin nếu có.
   * JSON chỉ khi không có .bin/.gz (gói cũ).
   */
  async loadRoadGraph(signal) {
    const memKey = ARTIFACT_KEYS.roadGraphBin;
    const hit = this.getCached(memKey);
    if (hit && hit._adj !== undefined) {
      return { ok: true, status: STATUS.OK, data: hit, from: 'memory' };
    }

    await this.ensureManifest(signal);
    const gzKey = this.resolveRoadGraphGzKey();
    const binKey = this.resolveRoadGraphBinKey();

    const tryBinKey = async (key) => {
      const bin = await this.load(key, { signal, as: 'arrayBuffer' });
      if (!bin.ok) return bin;
      try {
        const graph = decodeRoadGraphBin(bin.data);
        const prev = this.mem.get(key);
        if (prev) {
          this.bytesUsed -= prev.bytes || 0;
          this.mem.delete(key);
        }
        this.mem.set(memKey, { parsed: graph, bytes: bin.bytes || 0, at: Date.now() });
        this.bytesUsed += bin.bytes || 0;
        return {
          ok: true,
          status: STATUS.OK,
          data: graph,
          from: bin.from,
          bytes: bin.bytes,
          graphKey: key
        };
      } catch (err) {
        return { ok: false, status: STATUS.ERROR, reason: String(err.message || err) };
      }
    };

    if (gzKey && hasGunzipStream()) {
      const gz = await tryBinKey(gzKey);
      if (gz.ok) return gz;
      if (gz.status !== STATUS.NOT_AVAILABLE && gz.reason !== 'no_decompression_stream') {
        // Lỗi giải nén/HTTP: thử .bin nếu còn
        if (!binKey) return gz;
      }
    } else if (gzKey && !hasGunzipStream() && !binKey) {
      return notAvailable('road_graph_gz_needs_decompression_stream');
    }

    if (binKey) {
      const bin = await tryBinKey(binKey);
      if (bin.ok) return bin;
      if (bin.status !== STATUS.NOT_AVAILABLE) return bin;
    }

    // Fallback JSON chỉ khi chưa có khóa .bin/.gz (manifest cũ)
    if (this.hasKey(ARTIFACT_KEYS.roadGraphJson)) {
      const js = await this.load(ARTIFACT_KEYS.roadGraphJson, { signal, as: 'json' });
      if (!js.ok) return js;
      try {
        const graph = decodeRoadGraphJson(js.data);
        this.mem.set(memKey, { parsed: graph, bytes: js.bytes || 0, at: Date.now() });
        return { ok: true, status: STATUS.OK, data: graph, from: js.from, bytes: js.bytes, graphKey: ARTIFACT_KEYS.roadGraphJson };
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

export { ARTIFACT_KEYS, CACHE_NAME, PRECOMPUTE_PREFIX, serviceAreaShardKey };
