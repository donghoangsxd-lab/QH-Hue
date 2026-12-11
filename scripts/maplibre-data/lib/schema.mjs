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
    minzoom: 11,
    maxzoom: 20,
    extra: ['--simplify-only-low-zooms', '--no-tiny-polygon-reduction-at-maximum-zoom', '--drop-densest-as-needed']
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

/** Chuyên ngành → PMTiles theo ngành (build-chuyen-nganh.mjs). Zoom thấp nhất theo tỷ lệ đồ án. */
const CN_MIN_BY_SCALE = { 25000: 8, 10000: 10, 5000: 11, 2000: 12, 1000: 13, 500: 14 };
const CN_MIN_BY_LEVEL = { QHC: 10, QHPK: 12, QHCT: 14 };
export const CN_TIPPECANOE = {
  minzoomAll: 8,
  maxzoom: 16,
  minzoom: (scale, level) => CN_MIN_BY_SCALE[Number(scale)] ?? CN_MIN_BY_LEVEL[level] ?? 12,
  // Không rơi feature ở zoom tối đa; thấp hơn thì bỏ điểm/đoạn dày nhất khi tile > 1 MB.
  extra: ['--simplification=4', '--simplify-only-low-zooms', '--no-tiny-polygon-reduction-at-maximum-zoom', '--no-feature-limit', '--maximum-tile-bytes=1000000', '--drop-densest-as-needed']
};
/** Trường GIS nội bộ (gServer) và hồ sơ đồ án lặp trên từng feature — app không đọc (đã grep public/js). */
export const CN_DROP_PROPS = new Set([
  'xdaidien', 'ydaidien', 's_xdaidien', 's_ydaidien', 'malienket', 'nhanbando', 'manhandang', 'ngaythunhan', 'ngaycapnhat', 'mahoso', 'objectid',
  'autocad_la', 'autocad_li', 'mathongtinqh', 'mahosoqh', 'soquyetdinhpheduyetnhiemvu', 'ngayquyetdinhpheduyetnhiemvu', 'soquyetdinhpheduyetquyhoach',
  'ngayquyetdinhpheduyetquyhoach', 'doanlienquan', 'donvilapquyhoach', 'coquanquyetdinh', 'cancuphaply', 'diadiemkhuquyhoach', 'dientichkhuquyhoach',
  'dansokhuquyhoach', 'nhucaudungnuoc', 'nhucauthoatnuocthai', 'nhucaudungdien', 'soluongthuebao', 'loaiquyhoach', 'tendoan'
]);

/**
 * Đường OSM (roads/v2): nhóm vẽ roadDrawGroup (wardRoads.js) → khóa serviceArea.js GROUP_KEYS và kiểu mapEngine.js ROAD_STYLES.
 * minzoom: trục chính hiện sớm, kiệt chỉ ở zoom lớn. ord = thứ tự vẽ (nhỏ → lớn, trục chính trên cùng).
 */
export const ROAD_GROUPS = {
  0: { key: 'kiet', label: 'Đường nội bộ', color: '#a5c8ff', w: 0.6, wr: 1.2, ord: 0, minzoom: 14 },
  1: { key: 'main', label: 'Đường trục chính', color: '#fbbf24', w: 1.6, wr: 3.2, ord: 4, minzoom: 8 },
  2: { key: 'named', label: 'Đường khu vực', color: '#22d3ee', w: 1.1, wr: 2.2, ord: 2, minzoom: 11 },
  3: { key: 'bike', label: 'Đường xe đạp', color: '#4ade80', w: 1, wr: 2, ord: 3, minzoom: 13 },
  unknown: { key: 'unknown', label: 'Đường chưa phân nhóm', color: '#fde047', w: 0.9, wr: 1.8, ord: 1, minzoom: 13 }
};
export const ROADS_TIPPECANOE = { layer: 'roads', minzoom: 8, maxzoom: 16, extra: ['--no-feature-limit', '--maximum-tile-bytes=1000000', '--drop-densest-as-needed', '--simplification=2', '--simplify-only-low-zooms'] };

/** Tên logic các file PMTiles vòng 3 (build-buildings.py, build-chuyen-nganh.mjs, build-roads.mjs). */
export const LAYER_NAMES = [
  'buildings3d', 'roads',
  'cn_giao_thong', 'cn_cap_nuoc', 'cn_cap_dien', 'cn_san_nen_thoat_mua', 'cn_thoat_nuoc_thai',
  'cn_chat_thai_ran_nghia_trang', 'cn_thong_tin_lien_lac', 'cn_sdd'
];
/** PMTiles đã có sẵn trên GCS, chỉ ghi vào manifest để MapLibre biết URL (không build lại). */
export const EXTERNAL_PMTILES = [
  { name: 'thuadat-2016', url: 'https://storage.googleapis.com/hue-infra-data-us/cadastre/thuadat-2016.pmtiles', layer: 'thuadat', minzoom: 15, maxzoom: 16, note: 'Thửa đất 2016, cache bởi cadastreLayer.js — không build lại' },
  { name: 'gba-buildings', url: 'https://storage.googleapis.com/hue-infra-data-us/gba/buildings.pmtiles', layer: 'gba', minzoom: 13, maxzoom: 16, note: 'Dấu chân GBA bản Leaflet; thay bằng buildings3d.<hash>.pmtiles khi chuyển MapLibre' }
];
