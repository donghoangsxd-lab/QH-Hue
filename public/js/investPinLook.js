// Glyph ghim trục F khóa theo nhóm tab (cùng hàng Chú giải). Không quét chữ lĩnh vực khi đã có nhóm.

export const GROUP_LOOK = {
  sangon: { icon: 'golf', color: '#16a34a', edge: '#14532d', label: 'Sân gôn' },
  dulich: { icon: 'tour', color: '#f97316', edge: '#c2410c', label: 'Khu du lịch' },
  thuongmai: { icon: 'cart', color: '#ec4899', edge: '#9d174d', label: 'Dịch vụ thương mại' },
  khu_cn: { icon: 'factory', color: '#a855f7', edge: '#6b21a8', label: 'Khu công nghiệp' },
  cum_cn: { icon: 'factory', color: '#9333ea', edge: '#6b21a8', label: 'Cụm công nghiệp' },
  cnc: { icon: 'cpu', color: '#06b6d4', edge: '#0e7490', label: 'Công nghệ cao' },
  nangluong: { icon: 'bolt', color: '#f59e0b', edge: '#b45309', label: 'Công trình năng lượng' },
  khu_dt: { icon: 'home', color: '#0ea5e9', edge: '#0369a1', label: 'Khu đô thị' },
  kdc_nt: { icon: 'home', color: '#38bdf8', edge: '#0369a1', label: 'Khu dân cư nông thôn' },
  noxh: { icon: 'home', color: '#144677', edge: '#0d2f52', label: 'Nhà ở xã hội' },
  chungcu_tm: { icon: 'home', color: '#0369a1', edge: '#075985', label: 'Chung cư thương mại' },
  nongnghiep: { icon: 'leaf', color: '#22c55e', edge: '#166534', label: 'Nông nghiệp' },
  yte: { icon: 'cross', color: '#ef4444', edge: '#7f1d1d', label: 'Y tế' },
  vanhoa: { icon: 'culture', color: '#e11d48', edge: '#9f1239', label: 'Văn hóa' },
  giaoduc: { icon: 'book', color: '#3b82f6', edge: '#1e40af', label: 'Giáo dục' },
  giaothong: { icon: 'road', color: '#64748b', edge: '#334155', label: 'Công trình giao thông' },
  congvien: { icon: 'leaf', color: '#16a34a', edge: '#166534', label: 'Công viên' },
  htkt_khac: { icon: 'map', color: '#475569', edge: '#1e293b', label: 'Công trình hạ tầng khác' },
  khac: { icon: 'layers', color: '#64748b', edge: '#334155', label: 'Dự án khác' },
  dangnghien: { icon: 'pin', color: '#f59e0b', edge: '#b45309', label: 'Đang nghiên cứu' }
};

const SECTORS = [
  [/y tế|bệnh viện|trạm y tế|phòng khám/i, 'cross', '#ef4444', '#7f1d1d'],
  [/giáo dục|đào tạo|trường học/i, 'book', '#3b82f6', '#1e40af'],
  [/nông nghiệp|trồng trọt|nông lâm/i, 'leaf', '#22c55e', '#166534'],
  [/năng lượng|điện|mặt trời/i, 'bolt', '#f59e0b', '#b45309'],
  [/công nghiệp/i, 'factory', '#a855f7', '#6b21a8'],
  [/công nghệ|thông tin/i, 'cpu', '#06b6d4', '#0e7490'],
  [/bãi đỗ|đỗ xe|parking|\bbdx\b/i, 'parking', '#0284c7', '#0c4a6e'],
  [/sân gôn|san gon|\bgolf\b/i, 'golf', '#16a34a', '#14532d'],
  [/thương mại|dịch vụ|chợ|siêu thị|mua sắm/i, 'cart', '#ec4899', '#9d174d'],
  [/du lịch|nghỉ dưỡng|khách sạn|resort/i, 'tour', '#f97316', '#c2410c'],
  [/văn h[oó]a|thể thao|công viên văn hóa/i, 'culture', '#e11d48', '#9f1239'],
  [/cảng|bến xe|giao thông|hạ tầng/i, 'road', '#64748b', '#334155'],
  [/bất động sản|đô thị|dân cư|nhà ở|chung cư/i, 'home', '#0ea5e9', '#0369a1']
];

export function lookOf(icon, color, edge, label) {
  return { icon, color, edge, label: label || 'Dự án' };
}

/** Khóa glyph của hàng chú giải. Ghim của nhóm đó dùng đúng khóa này. */
export function groupPinIcon(groupId) {
  return GROUP_LOOK[groupId]?.icon || '';
}

export function sectorOf(text, groupId, title = '') {
  const label = String(text || '').replace(/\s+/g, ' ').trim().replace(/^lĩnh vực\s+/i, '');
  const g = GROUP_LOOK[groupId];
  if (g) return lookOf(g.icon, g.color, g.edge, g.label);
  const hay = `${label} ${String(title || '').replace(/\s+/g, ' ')}`.trim();
  for (const [re, icon, color, edge] of SECTORS) {
    if (re.test(hay)) return lookOf(icon, color, edge, label || 'Dự án');
  }
  return lookOf('layers', '#64748b', '#334155', label || 'Dự án');
}
