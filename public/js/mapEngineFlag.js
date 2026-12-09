/** Cờ engine bản đồ (bước 13): mặc định MapLibre; URL luôn thắng localStorage. */

export const MAP_ENGINE_STORAGE_KEY = 'qhhue_map_engine';
export const DEFAULT_MAP_ENGINE = 'maplibre';

/**
 * @param {{ search?: string, storageGet?: (key: string) => string | null }} [opts]
 * @returns {'maplibre' | 'leaflet'}
 */
export function resolvePreferredEngine(opts = {}) {
  const rawSearch = opts.search != null
    ? String(opts.search)
    : (typeof location !== 'undefined' ? location.search : '');
  const q = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  const url = String(new URLSearchParams(q).get('engine') || '').toLowerCase();
  if (url === 'leaflet' || url === 'maplibre') return url;

  const read = opts.storageGet || ((key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  });
  try {
    const stored = String(read(MAP_ENGINE_STORAGE_KEY) || '').toLowerCase();
    if (stored === 'leaflet' || stored === 'maplibre') return stored;
  } catch { /* chế độ riêng tư */ }

  return DEFAULT_MAP_ENGINE;
}

/** Thanh/dev overlay MapLibre chỉ khi ?debug=1. */
export function maplibreDebugEnabled(search) {
  const rawSearch = search != null
    ? String(search)
    : (typeof location !== 'undefined' ? location.search : '');
  const q = rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch;
  return new URLSearchParams(q).get('debug') === '1';
}
