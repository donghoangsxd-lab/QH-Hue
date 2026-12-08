// STEP 1 prototype: 8 đồ án chồng quanh trung tâm Huế (Kinh Thành – TT – Vỹ Dạ – Nam Giao).
// Dùng PMTiles per-plan sẵn có; không đọc/ghi GCS.

export const PROTO_CENTER = { lng: 107.5865, lat: 16.4625 };
export const PROTO_ZOOM_SOLID = 14;
export const PROTO_ZOOM_PATTERN = 17;

/** scaleBase: fill-sort-key khi tile chưa có thu_tu_uu_tien (gap STEP 2). QHCT > QHPK > QHC. */
export const PROTO_PLANS = [
  {
    slug: 'qhpk-kinh-thanh-hue-ed57054e',
    name: 'QHPK Kinh thành Huế',
    root: 'qhpk-pilot',
    level: 'qhpk',
    scaleBase: 200,
    bbox: [107.55606, 16.45963, 107.591, 16.49443]
  },
  {
    slug: 'qhpk-kim-long-b479902d',
    name: 'QHPK Kim Long',
    root: 'qhpk-pilot',
    level: 'qhpk',
    scaleBase: 200,
    bbox: [107.55038, 16.4544, 107.57077, 16.47657]
  },
  {
    slug: 'qhpk-tt-phia-nam-0f29aa49',
    name: 'QHPK TT phía Nam',
    root: 'qhpk-pilot',
    level: 'qhpk',
    scaleBase: 200,
    bbox: [107.57562, 16.44986, 107.60017, 16.47353]
  },
  {
    slug: 'qhpk-tt-phia-tay-8e910b7b',
    name: 'QHPK TT phía Tây',
    root: 'qhpk-pilot',
    level: 'qhpk',
    scaleBase: 200,
    bbox: [107.5559, 16.44452, 107.58671, 16.4604]
  },
  {
    slug: 'qhpk-tt-phia-dong-26123071',
    name: 'QHPK TT phía Đông',
    root: 'qhpk-pilot',
    level: 'qhpk',
    scaleBase: 200,
    bbox: [107.59361, 16.44659, 107.61776, 16.47187]
  },
  {
    slug: 'qhpk-vy-da-1b5f0ef9',
    name: 'QHPK Vỹ Dạ',
    root: 'qhpk-pilot',
    level: 'qhpk',
    scaleBase: 200,
    bbox: [107.59195, 16.47065, 107.60686, 16.48916]
  },
  {
    slug: 'qhpk-phu-hau-phu-hiep-phu-cat-a90b5eea',
    name: 'QHPK Phú Hậu – Phú Hiệp – Phú Cát',
    root: 'qhpk-pilot',
    level: 'qhpk',
    scaleBase: 200,
    bbox: [107.57826, 16.47157, 107.59295, 16.49925]
  },
  {
    slug: 'qhct-dan-nam-giao-va-vung-phu-can-a07164ce',
    name: 'QHCT Đàn Nam Giao',
    root: 'qhct-tiles',
    level: 'qhct',
    scaleBase: 300,
    bbox: [107.57547, 16.42794, 107.59386, 16.44891]
  }
];

export const PROTO_GAPS = [
  'Tile hiện tại chưa có thuộc tính thu_tu_uu_tien / bi_thay_the / promoteId toàn cục (schema STEP 2) — sort-key tạm theo scaleBase cấp QH + rank k (I/D).',
  'Chưa port filter supersede / hiddenAt chồng đồ án (Leaflet qhpkOverlapIndex).',
  'Nhiều thuộc tính l là tên tự do / hậu tố → CODE — khớp một phần trong style GL, chưa đủ landPatternKey đầy đủ.',
  'Glyph Roboto PBF self-host trong public/fonts; sau STEP 3 chuyển GCS (cần owner duyệt Class A).',
  'Prototype không nối đủ panel A–F / Leaflet layers — chỉ lớp quy hoạch khu mẫu + click/popup/in A3.'
];
