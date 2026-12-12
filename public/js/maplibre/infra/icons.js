/**
 * Sprite icon điểm MapLibre = đúng file Leaflet ./icons + SVG giọt nước.
 * Rasterize qua canvas, pixelRatio 2 (nét sắc trên sat). Không đoán màu/hình.
 */

import { htktDropSvg, htktSectorLook } from '../../htktMarkers.js';
import { GROUP_LOOK, sectorDropSvg as investSectorDropSvg } from '../../investPinLook.js';

/** Khớp mapEngine.js ICON_FILES — approved / pending. */
export const HT_ICON_FILES = {
  '1-CV': { approved: 'Park.png', pending: 'Park2.png' },
  '2-BDX': { approved: 'Parking.png', pending: 'Parking2.png' },
  '3-MN': { approved: 'Mamnon.png', pending: 'Mamnon2.png' },
  '4-TH': { approved: 'Tieuhoc.png', pending: 'Tieuhoc2.png' },
  '5-THCS': { approved: 'THCS.png', pending: 'THCS2.png' },
  '6-THPT': { approved: 'THPT.png', pending: 'THPT2.png' },
  '7-YT': { approved: 'Yte.png', pending: 'Yte2.png' },
  '8-VH': { approved: 'Vanhoa.png', pending: 'Vanhoa2.png' },
  '9-TM': { approved: 'Cho.png', pending: 'Cho2.png' },
  '12-CSD': { approved: 'Unused.png', pending: 'Unused2.png' },
  '13-BUS': { approved: 'Bus.svg', pending: 'Bus2.svg' },
  '10-PCCC': { approved: 'Pccc.svg', pending: 'Pccc2.svg' },
  '11-NT': { approved: 'Nghiatrang.svg', pending: 'Nghiatrang2.svg' },
  '14-NOXH': { approved: 'Noxh.svg', pending: 'Noxh2.svg' }
};

/** Leaflet createPointMarker: width 22×27, iconSize 26×32. */
const HT_DISPLAY = { w: 22, h: 27 };
/** HTKT / invest / apt / arch giọt nước Leaflet ~26×36 hoặc 22×30. */
const DROP_DISPLAY = { w: 26, h: 36 };
const APT_DISPLAY = { w: 22, h: 30 };
const ARCH_DISPLAY = { w: 22, h: 30 };
const PIXEL_RATIO = 2;

/** apartmentLayer.js DROP + HOUSE + PIN — cùng SVG Leaflet. */
const APT_DROP_PATH = 'M35 2C16.8 2 2 16.8 2 35c0 21 24 41 31 57a2.2 2.2 0 004 0c7-16 31-36 31-57C68 16.8 53.2 2 35 2z';
const APT_HOUSE = 'M35 14L14 32h6v18h30V32h6z';
const APT_PIN = { noxh: ['#144677', '#0d2f52'], thuongmai: ['#0369a1', '#075985'] };

/** chuyenNganh.js ARCH_DROP. */
const ARCH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 70 96" width="70" height="96" aria-hidden="true"><path d="M35 2C16.8 2 2 16.8 2 35c0 21 24 41 31 57a2.2 2.2 0 004 0c7-16 31-36 31-57C68 16.8 53.2 2 35 2z" fill="#c2410c" stroke="#7c2d12" stroke-width="3"/><circle cx="35" cy="34" r="16" fill="#fff"/><path d="M35 22l12 10h-4v12H27V32h-4z" fill="#c2410c"/></svg>`;

/** CN PMTiles key → sector htktMarkers. */
export const CN_TO_SECTOR = {
  cn_giao_thong: 'giao-thong',
  cn_cap_nuoc: 'cap-nuoc',
  cn_cap_dien: 'cap-dien',
  cn_san_nen_thoat_mua: 'san-nen-thoat-mua',
  cn_thoat_nuoc_thai: 'thoat-nuoc-thai',
  cn_chat_thai_ran_nghia_trang: 'chat-thai-ran-nghia-trang',
  cn_thong_tin_lien_lac: 'thong-tin-lien-lac',
  cn_sdd: 'khong-gian'
};

const HTKT_SECTORS = [
  'giao-thong', 'cap-nuoc', 'cap-dien', 'san-nen-thoat-mua',
  'thoat-nuoc-thai', 'chat-thai-ran-nghia-trang', 'thong-tin-lien-lac',
  'tong-hop-duong-ong', 'khong-gian'
];

let registerPromise = null;

export function htIconId(type, approved = true) {
  const t = HT_ICON_FILES[type] ? type : '1-CV';
  return `ht-icon-${t}-${approved ? 'ok' : 'pend'}`;
}

export function htktSectorIconId(sector) {
  const s = HTKT_SECTORS.includes(sector) ? sector : 'khong-gian';
  return `htkt-drop-${s}`;
}

export function apartmentIconId(kind = 'noxh', plan = false) {
  const k = kind === 'thuongmai' ? 'thuongmai' : 'noxh';
  return `apt-drop-${k}-${plan ? 'plan' : 'ht'}`;
}

export function investGroupIconId(groupId) {
  const id = GROUP_LOOK[groupId] ? groupId : 'khac';
  return `invest-drop-${id}`;
}

export function archIconId() {
  return 'arch-drop';
}

/** Badge đô thị trục A — khớp .ua-badge / .ua-badge-I|II|III (style.css). */
export function urbanBadgeIconId(cls = 'III') {
  const c = cls === 'I' || cls === 'II' ? cls : 'III';
  return `urban-badge-${c}`;
}

/**
 * SVG vòng trắng viền đỏ + số La Mã đỏ đậm (Times).
 * Kích thước CSS: I 40, II 34, III 28; pad ngoài cho vòng sáng.
 */
export function urbanBadgeSvg(cls = 'III') {
  const spec = cls === 'I'
    ? { d: 40, font: 16, border: 4 }
    : cls === 'II'
      ? { d: 34, font: 13, border: 3 }
      : { d: 28, font: 11, border: 3 };
  const pad = 6;
  const vb = spec.d + pad * 2;
  const c = vb / 2;
  const r = spec.d / 2;
  const label = cls === 'I' || cls === 'II' ? cls : 'III';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb} ${vb}" width="${vb}" height="${vb}" aria-hidden="true">
  <circle cx="${c}" cy="${c}" r="${r + 3}" fill="rgba(220,38,38,0.55)"/>
  <circle cx="${c}" cy="${c}" r="${r + 1}" fill="#ffffff"/>
  <circle cx="${c}" cy="${c}" r="${r - spec.border / 2}" fill="#ffffff" stroke="#dc2626" stroke-width="${spec.border}"/>
  <text x="${c}" y="${c}" text-anchor="middle" dominant-baseline="central"
    font-family="Times New Roman, Times, serif" font-weight="800" font-size="${spec.font}" fill="#b91c1c">${label}</text>
</svg>`;
}

/** Kích thước CSS (có pad glow) để rasterize — icon-size 1 = đúng pixel màn hình. */
export function urbanBadgeDisplay(cls = 'III') {
  const d = cls === 'I' ? 40 : cls === 'II' ? 34 : 28;
  const vb = d + 12;
  return { w: vb, h: vb };
}

function aptDropSvg(kind, plan) {
  const [pin, edge] = APT_PIN[kind === 'thuongmai' ? 'thuongmai' : 'noxh'];
  const dash = plan ? ' stroke-dasharray="14 8"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 70 96" aria-hidden="true">
    <path d="${APT_DROP_PATH}" fill="${plan ? '#ffffff' : pin}" stroke="${plan ? pin : edge}" stroke-width="${plan ? 4.5 : 1.5}"${dash}/>
    <circle cx="35" cy="35" r="26" fill="${plan ? 'none' : '#fff'}" ${plan ? `stroke="${pin}" stroke-width="2.5" stroke-dasharray="7 5"` : ''}/>
    <path d="${APT_HOUSE}" fill="#fab005" stroke="#c77c02" stroke-width="1.5" stroke-linejoin="round"/>
    <rect x="24" y="35" width="7" height="6" fill="#fff"/>
    <rect x="39" y="35" width="7" height="6" fill="#fff"/>
    <rect x="31.5" y="42" width="7" height="8" fill="#7a4a00"/>
  </svg>`;
}

function loadHtmlImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`icon load fail: ${url}`));
    img.src = url;
  });
}

/**
 * Rasterize URL hoặc SVG string → ImageData + metadata cho map.addImage.
 * Bakes drop-shadow gần Leaflet filter: drop-shadow(0 2px 3px rgba(0,0,0,.5)).
 */
async function rasterizeToImageData(src, {
  w,
  h,
  pixelRatio = PIXEL_RATIO,
  shadow = true
} = {}) {
  let url = src;
  let revoke = null;
  if (typeof src === 'string' && src.trimStart().startsWith('<svg')) {
    const blob = new Blob([src], { type: 'image/svg+xml;charset=utf-8' });
    url = URL.createObjectURL(blob);
    revoke = url;
  }
  try {
    const img = await loadHtmlImage(url);
    const pad = shadow ? Math.ceil(4 * pixelRatio) : 0;
    const cw = Math.round(w * pixelRatio);
    const ch = Math.round(h * pixelRatio);
    const canvas = document.createElement('canvas');
    canvas.width = cw + pad * 2;
    canvas.height = ch + pad * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 3 * pixelRatio;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 2 * pixelRatio;
    }
    ctx.drawImage(img, pad, pad, cw, ch);
    return {
      data: ctx.getImageData(0, 0, canvas.width, canvas.height),
      pixelRatio,
      width: canvas.width,
      height: canvas.height
    };
  } finally {
    if (revoke) URL.revokeObjectURL(revoke);
  }
}

function addImageSafe(map, id, packed) {
  if (!map || !packed?.data) return false;
  try {
    if (map.hasImage(id)) map.removeImage(id);
    map.addImage(id, packed.data, { pixelRatio: packed.pixelRatio || PIXEL_RATIO });
    return true;
  } catch (err) {
    console.warn('[maplibre-icons] addImage', id, err);
    return false;
  }
}

async function registerOne(map, id, src, size) {
  try {
    const packed = await rasterizeToImageData(src, {
      w: size.w,
      h: size.h,
      pixelRatio: size.pixelRatio || PIXEL_RATIO,
      shadow: size.shadow !== false
    });
    return addImageSafe(map, id, packed);
  } catch (err) {
    console.warn('[maplibre-icons]', id, err);
    return false;
  }
}

/**
 * Đăng ký toàn bộ sprite điểm. Idempotent; gọi một lần sau map load.
 * @returns {Promise<{ ok: string[], fail: string[] }>}
 */
export function registerInfraIcons(map) {
  if (!map) return Promise.resolve({ ok: [], fail: ['no-map'] });
  if (registerPromise) return registerPromise;
  registerPromise = (async () => {
    const ok = [];
    const fail = [];

    for (const [type, files] of Object.entries(HT_ICON_FILES)) {
      for (const [kind, file] of [['ok', files.approved], ['pend', files.pending]]) {
        const id = `ht-icon-${type}-${kind}`;
        const src = `./icons/${file}`;
        if (await registerOne(map, id, src, HT_DISPLAY)) ok.push(id);
        else fail.push(id);
      }
    }

    for (const sector of HTKT_SECTORS) {
      const id = htktSectorIconId(sector);
      const look = htktSectorLook(sector);
      const svg = htktDropSvg(look);
      if (await registerOne(map, id, svg, DROP_DISPLAY)) ok.push(id);
      else fail.push(id);
    }

    for (const kind of ['noxh', 'thuongmai']) {
      for (const plan of [false, true]) {
        const id = apartmentIconId(kind, plan);
        const svg = aptDropSvg(kind, plan);
        if (await registerOne(map, id, svg, APT_DISPLAY)) ok.push(id);
        else fail.push(id);
      }
    }

    for (const groupId of Object.keys(GROUP_LOOK)) {
      const id = investGroupIconId(groupId);
      const look = GROUP_LOOK[groupId];
      const svg = investSectorDropSvg(look);
      if (await registerOne(map, id, svg, DROP_DISPLAY)) ok.push(id);
      else fail.push(id);
    }
    {
      const id = investGroupIconId('khac');
      if (!ok.includes(id) && !fail.includes(id)) {
        const look = GROUP_LOOK.khac || { icon: 'layers', color: '#64748b', edge: '#334155' };
        const svg = investSectorDropSvg(look);
        if (await registerOne(map, id, svg, DROP_DISPLAY)) ok.push(id);
        else fail.push(id);
      }
    }

    {
      const id = archIconId();
      if (await registerOne(map, id, ARCH_SVG, ARCH_DISPLAY)) ok.push(id);
      else fail.push(id);
    }

    // Trục A: badge I/II/III — pixelRatio theo device (sắc trên HiDPI), sdf=false.
    {
      const pr = (typeof window !== 'undefined' && window.devicePixelRatio)
        ? Math.max(1, Math.min(3, Math.round(window.devicePixelRatio)))
        : PIXEL_RATIO;
      for (const cls of ['I', 'II', 'III']) {
        const id = urbanBadgeIconId(cls);
        const size = { ...urbanBadgeDisplay(cls), pixelRatio: pr, shadow: false };
        if (await registerOne(map, id, urbanBadgeSvg(cls), size)) ok.push(id);
        else fail.push(id);
      }
    }

    if (typeof window !== 'undefined') {
      window.__maplibreInfraIcons = { ok: ok.length, fail: fail.length, failIds: fail.slice(0, 12) };
    }
    return { ok, fail };
  })().catch((err) => {
    registerPromise = null;
    throw err;
  });
  return registerPromise;
}

/** Match-expression icon-image theo properties.cls (I/II/III). */
export function urbanBadgeImageExpr() {
  return [
    'match', ['get', 'cls'],
    'I', urbanBadgeIconId('I'),
    'II', urbanBadgeIconId('II'),
    urbanBadgeIconId('III')
  ];
}

/** HTKT type code → sector id — đối xứng HTKT_POINT_TYPES trong pointEntrySchema.js */
const HTKT_TYPE_TO_SECTOR = {
  '15-GT': 'giao-thong',
  '16-CN': 'cap-nuoc',
  '17-CD': 'cap-dien',
  '18-SM': 'san-nen-thoat-mua',
  '19-XL': 'thoat-nuoc-thai',
  '20-CTR': 'chat-thai-ran-nghia-trang',
  '21-TT': 'thong-tin-lien-lac'
};
export const HTKT_ALL_TYPE_CODES = Object.keys(HTKT_TYPE_TO_SECTOR);

/** Match-expression icon-image theo properties.type + approved (điểm HTXH + HTKT). */
export function htIconImageExpr() {
  const expr = ['match', ['get', 'type']];
  for (const type of Object.keys(HT_ICON_FILES)) {
    expr.push(type, [
      'case',
      ['any',
        ['==', ['get', 'approved'], false],
        ['==', ['get', 'TrangThai'], false],
        ['==', ['downcase', ['to-string', ['get', 'TrangThai']]], 'false']
      ],
      htIconId(type, false),
      htIconId(type, true)
    ]);
  }
  // Điểm HTKT (15-GT…21-TT) → icon giọt nước theo sector; không có biến thể pending riêng.
  for (const [type, sector] of Object.entries(HTKT_TYPE_TO_SECTOR)) {
    expr.push(type, htktSectorIconId(sector));
  }
  expr.push(htIconId('1-CV', true));
  return expr;
}

/** icon-image theo properties.kind / status quy hoạch (chung cư). */
export function apartmentIconImageExpr() {
  return [
    'case',
    ['any',
      ['==', ['get', 'status'], 'quy_hoach'],
      ['==', ['get', 'plan'], true]
    ],
    [
      'match', ['get', 'kind'],
      'thuongmai', apartmentIconId('thuongmai', true),
      apartmentIconId('noxh', true)
    ],
    [
      'match', ['get', 'kind'],
      'thuongmai', apartmentIconId('thuongmai', false),
      apartmentIconId('noxh', false)
    ]
  ];
}

/** icon-image theo dtGroup / groupId đầu tư. */
export function investIconImageExpr() {
  const expr = ['match', ['coalesce', ['get', 'dtGroup'], ['get', 'groupId'], '']];
  for (const id of Object.keys(GROUP_LOOK)) {
    expr.push(id, investGroupIconId(id));
  }
  expr.push(investGroupIconId('khac'));
  return expr;
}

export function cnSectorIconId(cnKey) {
  return htktSectorIconId(CN_TO_SECTOR[cnKey] || 'khong-gian');
}
