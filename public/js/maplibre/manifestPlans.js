// URL PMTiles quy hoạch: ưu tiên data-manifest mục maplibre/* → /gcs/maplibre/…;
// chưa có → KNOWN_GCS (đã upload) → fallback subset STEP 1 (PROTO_PLANS).

import { DATA_MANIFEST, withDataVersion } from '../dataManifest.js';
import { PROTO_PLANS } from './plans.js';
import { qhpkPilotBridgePlans } from './planCatalog.js';

export const MERGED_LAYER_DEFS = [
  {
    key: 'qhc_10000',
    level: 'qhc',
    sourceLayer: 'lots',
    // 8: khung tỉnh (~z9) vẫn tô SDĐ như Leaflet khi tick mọi đồ án.
    // maxzoom 18 (≥ TT16_PATTERN_ZOOM+): hatch z≥16; PMTiles header vẫn 16 (overzoom client).
    // Trước maxzoom 16 + pat minzoom 16 → lớp hatch không bao giờ hiện (maxzoom exclusive).
    minzoom: 8,
    // Exclusive: 19 → còn hiện đúng z nguyên 18 (overzoom từ header 16). Trước =18 → z18 tắt lớp.
    maxzoom: 19,
    // Header PMTiles tippecanoe ~16; lớp 19 để hatch/overzoom — khớp sourceMaxZoom.
    sourceMaxZoom: 16,
    scaleBase: 100,
    promoteId: 'id'
  },
  {
    key: 'qhpk_2000',
    level: 'qhpk',
    sourceLayer: 'lots',
    minzoom: 11,
    // Lớp 22 (exclusive): còn hiện z20. Nguồn 18 = header PMTiles (overzoom z19+); tránh kẹp 16 mất lô z18.
    maxzoom: 22,
    sourceMaxZoom: 18,
    scaleBase: 200,
    promoteId: 'id'
  },
  {
    key: 'qhct_500',
    level: 'qhct',
    sourceLayer: 'lots',
    // CB-136: từ ~z11 (khung TP) thấy màu lô TT16; trước minzoom 14 chỉ còn ranh.
    minzoom: 11,
    // Lớp 22: còn hiện ở z20. sourceMaxZoom 19 — tránh ô z20 trống (geojson-vt)
    // làm mất fill; MapLibre overzoom tile z19 ở z20.
    maxzoom: 22,
    sourceMaxZoom: 19,
    scaleBase: 300,
    promoteId: 'id'
  },
  {
    key: 'ranh_do_an',
    level: 'ranh',
    sourceLayer: 'ranh',
    // 0: hiện ở khung tỉnh (fitCity ~z8–10); tippecanoe vẫn min 9 nhưng overzoom client OK.
    minzoom: 0,
    maxzoom: 16,
    sourceMaxZoom: 16,
    scaleBase: 50,
    promoteId: 'id',
    kind: 'boundary'
  }
];

/** Hash đã có trên GCS (worker /gcs/maplibre/). Cập nhật khi build mới. */
export const KNOWN_GCS_MERGED = {
  qhc_10000: 'maplibre/qhc_10000.894f684c2302.pmtiles',
  qhpk_2000: 'maplibre/qhpk_2000.988651d23494.pmtiles',
  qhct_500: 'maplibre/qhct_500.7aa5fc4935c6.pmtiles',
  ranh_do_an: 'maplibre/ranh_do_an.3d9a431a2e61.pmtiles'
};

const MERGED_PREFIX = 'maplibre/';

/** Tìm khóa manifest dạng maplibre/<key>.<hash>.pmtiles hoặc maplibre/<key>.pmtiles. */
export function findMergedManifestKey(layerKey) {
  // KNOWN_GCS_MERGED là nguồn sự thật khi rebuild lớp gộp (hash mới trước khi có mặt trên GCS local).
  if (KNOWN_GCS_MERGED[layerKey]) return KNOWN_GCS_MERGED[layerKey];
  const files = DATA_MANIFEST || {};
  const exact = `${MERGED_PREFIX}${layerKey}.pmtiles`;
  if (files[exact]) return exact;
  const re = new RegExp(`^${MERGED_PREFIX}${layerKey}\\.[a-f0-9]+\\.pmtiles$`, 'i');
  const hit = Object.keys(files).find((k) => re.test(k));
  return hit || null;
}

/** Đường tương đối /gcs/… — chạy được trên Worker và preview (proxy /gcs). */
export function gcsHrefForKey(relPosix) {
  const rel = String(relPosix || '').replace(/^\/+/, '');
  return new URL(`/gcs/${rel}`, document.baseURI).href;
}

export function mergedPmtilesUrl(layerKey) {
  const rel = findMergedManifestKey(layerKey);
  if (!rel) return null;
  // File versioned trên GCS: hash trong tên; vẫn gắn ?v= nếu có trong DATA_MANIFEST.
  const abs = gcsHrefForKey(rel);
  const versioned = DATA_MANIFEST?.[rel] ? withDataVersion(abs) : abs;
  return `pmtiles://${versioned}`;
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
      layers.push({ ...def, url, mode: 'merged', rel: findMergedManifestKey(def.key) });
    }
  }
  if (layers.length >= 3) {
    const bridges = qhpkPilotBridgePlans();
    return {
      mode: 'merged',
      layers,
      plans: layers.filter((l) => l.kind !== 'boundary').map((l) => ({
        slug: l.key,
        name: l.key === 'qhc_10000' ? 'QHC 1/10.000'
          : l.key === 'qhpk_2000' ? 'QH phân khu 1/2.000'
            : l.key === 'qhct_500' ? 'QH chi tiết 1/500'
              : l.key,
        root: 'maplibre',
        level: l.level,
        scaleBase: l.scaleBase,
        merged: true,
        sourceLayer: l.sourceLayer,
        promoteId: l.promoteId,
        minzoom: l.minzoom,
        maxzoom: l.maxzoom,
        sourceMaxZoom: l.sourceMaxZoom,
        url: l.url
      })).concat(bridges),
      gaps: [
        'Nguồn gộp /gcs/maplibre/* — promoteId=id; filter bi_thay_the; lọc đồ án theo ma_do_an.',
        bridges.length
          ? `QHCT pilot QHPK: ${bridges.length} bridge qhpk-pilot z10–13 + qhct_500 z11–20 (handoff z≥14).`
          : 'QHCT pilot QHPK: chưa có bridge qhpk-pilot trong manifest.'
      ]
    };
  }
  gaps.push(
    'Manifest/GCS chưa đủ qhc_10000|qhpk_2000|qhct_500 — fallback subset PMTiles bản mẫu bước 1.'
  );
  return {
    mode: 'proto',
    layers: [],
    plans: PROTO_PLANS.map((p) => ({ ...p, merged: false, promoteId: 'i', sourceLayer: 'lots' })),
    gaps
  };
}
