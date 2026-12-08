// URL PMTiles quy hoạch từ data-manifest (§7). Có mục maplibre/* gộp → dùng;
// chưa có → fallback subset STEP 1 (PROTO_PLANS). Không sửa code khi upload đủ dữ liệu.

import { DATA_MANIFEST, withDataVersion } from '../dataManifest.js';
import { PROTO_PLANS } from './plans.js';

export const MERGED_LAYER_DEFS = [
  {
    key: 'qhc_10000',
    level: 'qhc',
    sourceLayer: 'lots',
    minzoom: 10,
    maxzoom: 16,
    scaleBase: 100,
    promoteId: 'id'
  },
  {
    key: 'qhpk_2000',
    level: 'qhpk',
    sourceLayer: 'lots',
    minzoom: 11,
    maxzoom: 18,
    scaleBase: 200,
    promoteId: 'id'
  },
  {
    key: 'qhct_500',
    level: 'qhct',
    sourceLayer: 'lots',
    minzoom: 14,
    maxzoom: 20,
    scaleBase: 300,
    promoteId: 'id'
  },
  {
    key: 'ranh_do_an',
    level: 'ranh',
    sourceLayer: 'ranh',
    minzoom: 9,
    maxzoom: 16,
    scaleBase: 50,
    promoteId: 'id',
    kind: 'boundary'
  }
];

const MERGED_PREFIX = 'maplibre/';

/** Tìm khóa manifest dạng maplibre/<key>.<hash>.pmtiles hoặc maplibre/<key>.pmtiles. */
export function findMergedManifestKey(layerKey) {
  const files = DATA_MANIFEST || {};
  const exact = `${MERGED_PREFIX}${layerKey}.pmtiles`;
  if (files[exact]) return exact;
  const re = new RegExp(`^${MERGED_PREFIX}${layerKey}\\.[a-f0-9]+\\.pmtiles$`, 'i');
  const hit = Object.keys(files).find((k) => re.test(k));
  return hit || null;
}

export function mergedPmtilesUrl(layerKey) {
  const rel = findMergedManifestKey(layerKey);
  if (!rel) return null;
  const abs = new URL(`data/${rel}`, document.baseURI).href;
  return `pmtiles://${withDataVersion(abs)}`;
}

/**
 * @returns {{ mode: 'merged'|'proto', layers: object[], plans: object[], gaps: string[] }}
 */
export function resolvePlanningSources() {
  const layers = [];
  const gaps = [];
  for (const def of MERGED_LAYER_DEFS) {
    const url = mergedPmtilesUrl(def.key);
    if (url) {
      layers.push({ ...def, url, mode: 'merged' });
    }
  }
  if (layers.length >= 3) {
    return {
      mode: 'merged',
      layers,
      plans: layers.filter((l) => l.kind !== 'boundary').map((l) => ({
        slug: l.key,
        name: l.key,
        root: 'maplibre',
        level: l.level,
        scaleBase: l.scaleBase,
        merged: true,
        sourceLayer: l.sourceLayer,
        promoteId: l.promoteId,
        minzoom: l.minzoom,
        maxzoom: l.maxzoom,
        url: l.url
      })),
      gaps: [
        'Nguồn gộp maplibre/* từ data-manifest — promoteId=id, thu_tu_uu_tien + filter bi_thay_the khi tile có attr.'
      ]
    };
  }
  gaps.push(
    'Manifest chưa có maplibre/qhc_10000|qhpk_2000|qhct_500 — fallback subset PMTiles bản mẫu bước 1.'
  );
  return {
    mode: 'proto',
    layers: [],
    plans: PROTO_PLANS.map((p) => ({ ...p, merged: false, promoteId: 'i', sourceLayer: 'lots' })),
    gaps
  };
}
