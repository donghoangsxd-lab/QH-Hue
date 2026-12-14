// Đồ án đã bị hồ sơ mới thay thế: giữ nguyên dữ liệu (GCS projects/, tile, lớp gộp MapLibre có bi_thay_the=1)
// nhưng ẩn khỏi danh mục / allowlist / ranh, chỉ hiện bản mới. Thêm dòng khi nhập hồ sơ điều chỉnh toàn bộ.
export const SUPERSEDED_SCHEMES = {
  // QHPK Khu E (QĐ 1150/QĐ-UBND 30/5/2018) → Điều chỉnh QHPK Khu E (QĐ 3204/QĐ-UBND 28/9/2026, gisHue mapid 25996).
  'qhpk-e-do-thi-moi-an-van-duong-fcef7c2e': { by: 'qhpk-khu-e-dtm-an-van-duong-2026-bd285cb0', decision: '3204/QĐ-UBND', decisionDate: '2026-09-28' },
  // Bản legacy (cad_parcels) cùng đồ án cũ.
  'qhpk-khu-e-dtm-an-van-duong-5a5a9f9b': { by: 'qhpk-khu-e-dtm-an-van-duong-2026-bd285cb0', decision: '3204/QĐ-UBND', decisionDate: '2026-09-28' }
};

export function isSupersededScheme(slug) {
  return Object.prototype.hasOwnProperty.call(SUPERSEDED_SCHEMES, String(slug || ''));
}

/** Bỏ đồ án bị thay thế khỏi danh sách hàng { slug } (index tile, catalog). */
export function dropSupersededSchemes(list) {
  return (Array.isArray(list) ? list : []).filter((row) => !(row && isSupersededScheme(row.slug)));
}
