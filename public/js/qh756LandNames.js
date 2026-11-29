// Tên loại đất QH756 theo mục A Phụ lục II Thông tư 08/2024/TT-BTNMT
// (Điều 4 khoản 7 điểm a: mã loại đất). Cùng chỉ tiêu với Biểu 01/TKKK ở Phụ lục I.
// NNL, CKS không có trong phụ lục — không gán tên đoán.
const UNLISTED_NOTE = 'Không có trong Phụ lục II TT 08/2024';
const UNLISTED = new Set(['NNL', 'CKS']);

export const QH756_LAND_NAMES = {
  RDD: 'Đất rừng đặc dụng',
  RPH: 'Đất rừng phòng hộ',
  RSX: 'Đất rừng sản xuất',
  LUA: 'Đất trồng lúa',
  LUC: 'Đất chuyên trồng lúa',
  CLN: 'Đất trồng cây lâu năm',
  NKH: 'Đất nông nghiệp khác',
  CNT: 'Đất chăn nuôi tập trung',
  ONT: 'Đất ở tại nông thôn',
  ODT: 'Đất ở tại đô thị',
  CQP: 'Đất quốc phòng',
  CAN: 'Đất an ninh',
  SKN: 'Đất cụm công nghiệp',
  SKC: 'Đất cơ sở sản xuất phi nông nghiệp',
  SKS: 'Đất sử dụng cho hoạt động khoáng sản',
  TMD: 'Đất thương mại, dịch vụ',
  DGT: 'Đất công trình giao thông',
  DTL: 'Đất công trình thủy lợi',
  DDD: 'Đất có di tích lịch sử - văn hóa, danh lam thắng cảnh, di sản thiên nhiên',
  NTD: 'Đất nghĩa trang, nhà tang lễ, cơ sở hỏa táng; đất cơ sở lưu trữ tro cốt',
  MNC: 'Đất có mặt nước chuyên dùng dạng ao, hồ, đầm, phá',
  SON: 'Đất có mặt nước dạng sông, ngòi, kênh, rạch, suối'
};

/** Tên theo phụ lục, hoặc ghi chú nếu mã không có. Mã lạ trả chuỗi rỗng. */
export function qh756LandName(ma) {
  const key = String(ma || '').toUpperCase();
  if (Object.prototype.hasOwnProperty.call(QH756_LAND_NAMES, key)) return QH756_LAND_NAMES[key];
  if (UNLISTED.has(key)) return UNLISTED_NOTE;
  return '';
}
