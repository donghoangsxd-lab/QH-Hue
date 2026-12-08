/**
 * Đọc URL PMTiles / artifact từ manifest MapLibre.
 * Thiếu khóa → null (caller tắt êm, không lỗi console).
 */

function asObject(manifest) {
  if (!manifest) return {};
  if (typeof manifest === 'string') {
    try { return JSON.parse(manifest); } catch { return {}; }
  }
  return manifest;
}

/**
 * @param {object|string} manifest
 * @param {string} layerId — vd. cn_cap_nuoc | roads
 * @param {{ baseUrl?: string, dataBase?: string }} [opts]
 * @returns {{ url: string, key: string, hash?: string, sourceLayers?: string[], promoteId?: string, minzoom?: number, maxzoom?: number } | null}
 */
export function resolveLayerEntry(manifest, layerId, opts = {}) {
  const m = asObject(manifest);
  const layers = m.layers || {};
  const entry = layers[layerId];
  if (!entry || !entry.key) return null;

  const hash = entry.hash || (m.files && m.files[entry.key]) || '';
  const dataBase = (opts.dataBase || opts.baseUrl || '/data/').replace(/\/?$/, '/');
  // Path versioned: /data/maplibre/<name>.<hash>.pmtiles?v=<hash>
  let path = entry.key.startsWith('maplibre/') ? entry.key : `maplibre/${entry.key}`;
  // Cho phép opts.fileBase trỏ thư mục upload local (smoke).
  const fileBase = opts.fileBase || dataBase;
  const href = `${fileBase.replace(/\/?$/, '/')}${path.replace(/^maplibre\//, 'maplibre/')}`;
  const url = hash ? `${href}${href.includes('?') ? '&' : '?'}v=${hash}` : href;

  return {
    url: opts.pmtilesProtocol === false ? url : `pmtiles://${url.replace(/^pmtiles:\/\//, '')}`,
    key: entry.key,
    hash,
    sourceLayers: entry.sourceLayers || [],
    promoteId: entry.promoteId || 'id',
    minzoom: entry.minzoom,
    maxzoom: entry.maxzoom,
    bytes: entry.bytes
  };
}

/** Danh sách layer chuyên ngành có trong manifest. */
export function availableCnLayers(manifest, keys) {
  const m = asObject(manifest);
  const out = [];
  for (const id of keys || []) {
    if (m.layers && m.layers[id] && m.layers[id].key) out.push(id);
  }
  return out;
}

/**
 * Artifact phân tích (service-areas, road-graph, …).
 * @returns {Record<string,string>} artifactUrls cho createAnalysisClient
 */
export function analysisArtifactUrls(manifest, opts = {}) {
  const m = asObject(manifest);
  const files = m.files || {};
  const urls = m.urls || {};
  const dataBase = (opts.dataBase || '/data/').replace(/\/?$/, '/');
  const out = {};
  for (const [key, hash] of Object.entries(files)) {
    if (!String(key).startsWith('maplibre/analysis/')) continue;
    if (urls[key]) {
      out[key] = urls[key];
      continue;
    }
    const rel = key.replace(/^maplibre\//, 'maplibre/');
    out[key] = `${dataBase}${rel}?v=${hash}`;
  }
  return out;
}

/** Kiểm tra HEAD/GET nhẹ — dùng khi muốn xác nhận file local trước khi addSource. */
export async function probeUrl(url, fetchFn = globalThis.fetch) {
  if (!url || typeof fetchFn !== 'function') return false;
  const bare = String(url).replace(/^pmtiles:\/\//, '');
  try {
    const res = await fetchFn(bare, { method: 'HEAD' });
    if (res.ok || res.status === 206 || res.status === 405) return true;
    // Một số static server không HEAD — thử Range GET 1 byte.
    const g = await fetchFn(bare, { method: 'GET', headers: { Range: 'bytes=0-0' } });
    return g.ok || g.status === 206;
  } catch {
    return false;
  }
}
