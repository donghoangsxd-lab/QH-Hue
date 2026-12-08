/** Schema lô MapLibre — docs/maplibre-migration.md §5 */

export const REQUIRED_ATTRS = [
  'id',
  'ma_do_an',
  'cap',
  'thu_tu_uu_tien',
  'trang_thai',
  'loai_dat',
  'bi_thay_the'
];

/** Có khi nguồn GeoJSON/geometry; PMTiles attrs-only thường thiếu → soft warning. */
export const SOFT_ATTRS = ['dien_tich_m2'];

/** promoteId MapLibre = id (đã gồm ma_do_an + '_' + id gốc). */
export const PROMOTE_ID = 'id';

export const CAP = {
  qhct: 'qhct',
  qhpk: 'qhpk',
  qhc: 'qhc',
  qhc25: 'qhc25',
  qh756: 'qh756'
};

/** QHCT > QHPK > QHC10 > QHC25 > QH756 */
export const SCALE_RANK = {
  qhct: 5,
  qhpk: 4,
  qhc: 3,
  qhc25: 2,
  qh756: 1
};

export const TIPPECANOE = {
  qhc_10000: {
    layer: 'lots',
    minzoom: 10,
    maxzoom: 16,
    // simplify thấp zoom; giữ chi tiết cao (tippecanoe --simplify-only-low-zooms)
    extra: ['--simplify-only-low-zooms', '--no-tiny-polygon-reduction-at-maximum-zoom']
  },
  qhpk_2000: {
    layer: 'lots',
    minzoom: 11,
    maxzoom: 18,
    extra: ['--simplify-only-low-zooms', '--no-tiny-polygon-reduction-at-maximum-zoom']
  },
  qhct_500: {
    layer: 'lots',
    minzoom: 14,
    maxzoom: 20,
    extra: ['--simplify-only-low-zooms', '--no-tiny-polygon-reduction-at-maximum-zoom']
  },
  ranh_do_an: {
    layer: 'ranh',
    minzoom: 9,
    maxzoom: 16,
    extra: ['--simplify-only-low-zooms']
  }
};

export const MERGED_NAMES = ['qhc_10000', 'qhpk_2000', 'qhct_500', 'ranh_do_an'];

export const BIG_GEOJSON = [
  { key: 'qh756_sdd', rel: 'public/data/qh756/sdd.json', out: 'qh756_sdd', layer: 'sdd', minzoom: 8, maxzoom: 14 },
  { key: 'qhc2045_dinhhuong', rel: 'public/data/qhc2045/dinhhuong.json', out: 'qhc2045_dinhhuong', layer: 'dinhhuong', minzoom: 8, maxzoom: 14 },
  { key: 'qhc2045_sdd', rel: 'public/data/qhc2045/sdd.json', out: 'qhc2045_sdd', layer: 'sdd', minzoom: 10, maxzoom: 16 },
  { key: 'chuyen_nganh_index', rel: 'public/data/chuyen-nganh/index.json', out: 'chuyen_nganh_index', layer: 'index', minzoom: 8, maxzoom: 14, note: 'index JSON — converter tách geometry nếu có' },
  { key: 'gba_agg', rel: 'public/data/gba/agg.json', out: 'gba_agg', layer: 'agg', minzoom: 10, maxzoom: 16, note: 'agg grid — không phải FeatureCollection thuần' }
];

export const GLYPH_RANGES = [
  [0, 255],
  [256, 511],
  [7680, 7935]
];

export const CACHE_CONTROL = {
  manifest: 'no-cache, max-age=60',
  pmtiles: 'public, max-age=31536000, immutable'
};
