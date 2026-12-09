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

/** Giọt nước 70×96 — cùng khung Noxh / HTXH; dùng Leaflet divIcon và MapLibre addImage. */
export const DROP_PATH = 'M35 2C16.8 2 2 16.8 2 35c0 21 24 41 31 57a2.2 2.2 0 004 0c7-16 31-36 31-57C68 16.8 53.2 2 35 2z';

/** Glyph viewBox 24×24; vẽ trong vòng trắng rồi scale 1.5 tại tâm giọt. */
export const DROP_GLYPH = {
  cross: '<path fill="#ef4444" stroke="#7f1d1d" stroke-width="0.9" stroke-linejoin="round" d="M9.6 4.2h4.8v5.4h5.4v4.8h-5.4v5.4H9.6v-5.4H4.2V9.6h5.4z"/>',
  book: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M5 5h11v13H6.2A1.2 1.2 0 0 0 5 19.2z"/><path d="M5 19.2A1.2 1.2 0 0 0 6.2 20.5H16M8.5 8h6"/></g>',
  leaf: '<g fill="none" stroke="C" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M12 20.5V10"/><path d="M12 11c-5-1.2-7.5-5-6.5-9.2 5.2.6 8 4.2 6.5 9.2z" fill="C" fill-opacity=".35"/><path d="M12 13c5-1.2 7.5-5 6.5-9.2C13.3 4.4 10.5 8 12 13z" fill="C" fill-opacity=".35"/></g>',
  bolt: '<path fill="C" stroke="E" stroke-width="1" stroke-linejoin="round" d="M13 2.5 5 13.5h6.2L10.2 21.5 19 10.2h-6.2z"/>',
  factory: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M4 19.5V10l4.5 2.8V10L14 13.5V8h2l1.4 2.4H20v9.1z"/><path d="M16 8V5"/></g>',
  cpu: '<g fill="none" stroke="C" stroke-width="1.8" stroke-linejoin="round"><rect x="7.5" y="7.5" width="9" height="9" rx="1.2"/><path d="M9.5 4.5v3M12 4.5v3M14.5 4.5v3M9.5 16.5v3M12 16.5v3M14.5 16.5v3M4.5 9.5h3M4.5 12h3M4.5 14.5h3M16.5 9.5h3M16.5 12h3M16.5 14.5h3"/></g>',
  tour: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><rect x="4" y="9" width="16" height="10" rx="1.2"/><path d="M9 9V7.2A1.2 1.2 0 0 1 10.2 6h3.6A1.2 1.2 0 0 1 15 7.2V9M4 13.5h16"/></g>',
  cart: '<g fill="none" stroke="C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="19.2" r="1.7"/><circle cx="17" cy="19.2" r="1.7"/><path d="M3.5 4.5h2.2l1.1 2.2h12.2l-1.6 7.2H7.6z"/><path d="M7.6 9.2h10.2"/></g>',
  shop: '<g fill="none" stroke="C" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="19.2" r="1.7"/><circle cx="17" cy="19.2" r="1.7"/><path d="M3.5 4.5h2.2l1.1 2.2h12.2l-1.6 7.2H7.6z"/><path d="M7.6 9.2h10.2"/></g>',
  culture: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 19.5h16"/><path d="M5.5 19.5V11L12 5.5l6.5 5.5v8"/><path d="M9.2 19.5v-5h5.6v5"/><path d="M12 5.8V8"/></g>',
  flag: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M4 19.5h16"/><path d="M5.5 19.5V11L12 5.5l6.5 5.5v8"/><path d="M9.2 19.5v-5h5.6v5"/><path d="M12 5.8V8"/></g>',
  parking: '<text x="12" y="17.4" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="15" font-weight="700" fill="C">P</text>',
  golf: '<g stroke-linejoin="round"><ellipse cx="12" cy="16.2" rx="9.2" ry="4.6" fill="C" fill-opacity=".9" stroke="E" stroke-width="1"/><rect x="7" y="3.8" width="1.7" height="12.2" rx="0.4" fill="#1a1a1a"/><path d="M8.7 3.8 15.4 6.2 8.7 8.6z" fill="C" stroke="E" stroke-width="0.7"/><ellipse cx="13.8" cy="15.4" rx="1.5" ry="1" fill="#1a1a1a"/><circle cx="17.6" cy="15.6" r="1.55" fill="#fff" stroke="#1a1a1a" stroke-width="0.85"/></g>',
  road: '<g fill="none" stroke="C" stroke-width="2" stroke-linecap="round"><path d="M9 3.5 5.5 20.5M15 3.5l3.5 17"/><path d="M12 5v2.5M12 11v2.5M12 17v2"/></g>',
  home: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M5 12 12 5.5 19 12"/><path d="M7 10.8V19h10v-8.2"/><path d="M10.2 19v-4.2h3.6V19"/></g>',
  terrain: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="m3.5 19 6.2-10.5 3.6 5.6 2.2-3L20.5 19z"/></g>',
  map: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M9.5 4.5 4 6.2v13.3l5.5-1.8 5.5 1.8 5.5-1.8V4.5l-5.5 1.8z"/><path d="M9.5 4.5v13.2M15 6.3v13.2"/></g>',
  layers: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="m12 4-8.5 4.5L12 13l8.5-4.5z"/><path d="m3.5 13 8.5 4.5 8.5-4.5"/><path d="m3.5 16.8 8.5 4.2 8.5-4.2"/></g>',
  pin: '<g fill="none" stroke="C" stroke-width="2" stroke-linejoin="round"><path d="M12 20.5s-6-5.2-6-9.5a6 6 0 0 1 12 0c0 4.3-6 9.5-6 9.5z"/><circle cx="12" cy="11" r="2.2"/></g>'
};

/** Giọt nước SVG: thân màu ngành, vòng trắng + glyph ×1.5 (cùng mô típ Noxh / HTXH). */
export function sectorDropSvg(sector, className = 'invest-drop') {
  const fill = sector?.color || '#64748b';
  const edge = sector?.edge || '#334155';
  const raw = DROP_GLYPH[sector?.icon] || DROP_GLYPH.layers;
  const glyph = raw.replaceAll('C', fill).replaceAll('E', edge);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 70 96" class="${className}" aria-hidden="true">
    <path d="${DROP_PATH}" fill="${fill}" stroke="${edge}" stroke-width="1.5"/>
    <circle cx="35" cy="35" r="26" fill="#fff"/>
    <g transform="translate(35 35) scale(1.5) translate(-12 -12)">${glyph}</g>
  </svg>`;
}
