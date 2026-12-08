/**
 * Đọc URL PMTiles nhà 3D từ data-manifest (key `maplibre/buildings3d.<hash>.pmtiles`).
 * Thiếu khóa → null (lớp tự tắt êm).
 */

import { LOGICAL_LAYER, MANIFEST_KEY_RE } from './constants.js';

function filesOf(manifest) {
  if (!manifest) return {};
  if (manifest.files && typeof manifest.files === 'object') return manifest.files;
  // Cho phép truyền thẳng map files{} hoặc DATA_MANIFEST phẳng.
  return manifest;
}

function layersOf(manifest) {
  if (!manifest || typeof manifest !== 'object') return {};
  return manifest.layers && typeof manifest.layers === 'object' ? manifest.layers : {};
}

/**
 * @param {object|null|undefined} manifest
 * @returns {{ key: string, hash: string, urlPath: string } | null}
 */
export function resolveBuildings3dEntry(manifest) {
  const layers = layersOf(manifest);
  const files = filesOf(manifest);

  const fromLayer = layers[LOGICAL_LAYER];
  if (fromLayer?.key && MANIFEST_KEY_RE.test(fromLayer.key)) {
    const hash = String(fromLayer.hash || files[fromLayer.key] || '').replace(/^#/, '');
    return {
      key: fromLayer.key,
      hash,
      urlPath: `/data/${fromLayer.key}`
    };
  }

  const key = Object.keys(files).find((k) => MANIFEST_KEY_RE.test(k));
  if (!key) return null;
  const hash = String(files[key] || '').replace(/^#/, '');
  return { key, hash, urlPath: `/data/${key}` };
}

/**
 * URL `pmtiles://…` sẵn sàng cho MapLibre vector source.
 * @param {object|null|undefined} manifest
 * @param {{ url?: string, baseHref?: string }} [opts]
 * @returns {string|null}
 */
export function resolveBuildings3dPmtilesUrl(manifest, opts = {}) {
  if (opts.url) {
    const raw = String(opts.url);
    if (raw.startsWith('pmtiles://')) return raw;
    const abs = new URL(raw, opts.baseHref || (typeof document !== 'undefined' ? document.baseURI : 'http://127.0.0.1/')).href;
    return `pmtiles://${abs}`;
  }
  const entry = resolveBuildings3dEntry(manifest);
  if (!entry) return null;
  const base = opts.baseHref || (typeof document !== 'undefined' ? document.baseURI : 'http://127.0.0.1/');
  const u = new URL(entry.urlPath.replace(/^\//, ''), base);
  if (entry.hash) u.searchParams.set('v', entry.hash);
  return `pmtiles://${u.href}`;
}
