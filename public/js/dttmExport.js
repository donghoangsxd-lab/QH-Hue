// Xuất chỉ tiêu ĐTTM (Mức 1): nút «Xuất ĐTTM» trên panel dưới Trục A.
// Tính từ dữ liệu thật sẵn có của QH-Hue (Sổ tay QH, danh mục đồ án GIS, HTXH đã tải trong trang).
// Không gọi API ngoài. Chỉ tiêu / mẫu số chưa có nguồn thật trên web thì để trống và ghi rõ nguồn thiếu.
import { state } from './state.js';
import { schemeRecords } from './facetStore.js';
import { enrichCatalogWithSchemes } from './soTayMatch.js';
import { planRowsFromSoTay, pairStatsFromPlanRows } from './catalogTableCore.js';

export const DTTM_COLUMNS = ['Ma_chi_so', 'Gia_tri_hien_trang', 'Mau_so_va_ghi_chu', 'Ngay_cap_nhat'];

// Thứ tự đúng như tab Nguon_Web của file Excel v3.1 (theo thứ tự Sheet 1).
export const DTTM_CODES = [
  { code: 'II.QH.03.01', kind: 'mau_so' },
  { code: 'II.QH.03.03', kind: 'tu_dong' },
  { code: 'II.CT.04.04', kind: 'mau_so' },
  { code: 'III.GT.05.04', kind: 'mau_so' },
  { code: 'III.GT.05.05', kind: 'mau_so' },
  { code: 'III.GT.05.06', kind: 'mau_so' },
  { code: 'III.GT.05.09', kind: 'tu_dong' },
  { code: 'III.NL.06.02', kind: 'tu_dong' },
  { code: 'III.TNT.08.01', kind: 'tu_dong' },
  { code: 'III.CTR.10.01', kind: 'tu_dong' },
  { code: 'III.ĐM.12.01', kind: 'tu_dong' },
  { code: 'IV.GD.14.02', kind: 'mau_so' },
  { code: 'IV.VH.17.02', kind: 'mau_so' },
  { code: 'V.NS.20.03', kind: 'mau_so' }
];

const LAND_FUND_NOTE = {
  'III.GT.05.09': 'đất công trình giao thông',
  'III.NL.06.02': 'đất công trình năng lượng & chiếu sáng',
  'III.TNT.08.01': 'đất công trình cấp thoát nước',
  'III.CTR.10.01': 'đất xử lý chất thải rắn',
  'III.ĐM.12.01': 'đất khu công nghệ số'
};

const nfInt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** Ngày theo giờ Việt Nam (UTC+7), dạng dd/mm/yyyy. */
export function dttmDateVN(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric'
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return get('day') + '/' + get('month') + '/' + get('year');
}

const isCurrent = (it) => it && it.planChange !== 'relocate';

function countType(list, types) {
  return (list || []).filter((it) => isCurrent(it) && types.includes(it.type)).length;
}

function busRoutes(list) {
  const routes = new Set();
  let stops = 0;
  let noRoute = 0;
  for (const it of list || []) {
    if (!it || it.type !== '13-BUS') continue;
    stops += 1;
    const m = String(it.note || '').match(/Tuy[eế]n\s*([^;]+)/i);
    if (!m) { noRoute += 1; continue; }
    m[1].split(/[,;]/).map((s) => s.trim()).filter(Boolean).forEach((r) => routes.add(r));
  }
  return { routes: routes.size, stops, noRoute };
}

/**
 * Dựng 14 dòng xuất.
 * input: { soTayItems, catalog, schemes, infraRaw (state.rawDataList), qh756Groups, now }
 */
export function buildDttmRows(input = {}) {
  const date = dttmDateVN(input.now || new Date());
  const out = {};
  const put = (code, value, note) => { out[code] = { value: value == null ? '' : value, note: note || '' }; };

  // II.QH.03.03 + mẫu số II.QH.03.01: đồ án Sổ tay đã số hóa = ghép được với đồ án GIS có ranh trên bản đồ.
  const soTay = Array.isArray(input.soTayItems) ? input.soTayItems : null;
  const catalog = Array.isArray(input.catalog) ? input.catalog : null;
  if (soTay && catalog && catalog.length) {
    const rows = planRowsFromSoTay(soTay, enrichCatalogWithSchemes(catalog, input.schemes || []), {});
    const sheetRows = rows.filter((r) => r.status !== 'chi_ban_do');
    const pair = pairStatsFromPlanRows(rows);
    const total = sheetRows.length;
    if (total > 0) {
      const ratio = Math.round((pair.paired / total) * 10000) / 10000;
      put('II.QH.03.03', ratio,
        'Đồ án Sổ tay QH đã số hóa (ghép được đồ án GIS có ranh trên web): ' + pair.paired + '/' + total
        + ' đồ án = ' + (Math.round(ratio * 1000) / 10).toString().replace('.', ',') + '%');
      put('II.QH.03.01', '', 'Mẫu số: ' + total + ' đồ án trong Sổ tay QH trên web (không tính đồ án chỉ có trên bản đồ)');
    }
  }
  if (!out['II.QH.03.03']) put('II.QH.03.03', '', 'Chưa tải được Sổ tay QH / danh mục đồ án GIS');
  if (!out['II.QH.03.01']) put('II.QH.03.01', '', 'Chưa tải được Sổ tay QH / danh mục đồ án GIS');

  // 5 chỉ tiêu quỹ đất QĐ 756: hiện trạng quỹ đất chưa có lớp dữ liệu thật trên web → để trống.
  for (const code of Object.keys(LAND_FUND_NOTE)) {
    let note = 'Chưa có số liệu hiện trạng ' + LAND_FUND_NOTE[code] + ' trên web QH-Hue';
    if (code === 'III.GT.05.09' && input.qh756Groups) {
      const g = input.qh756Groups.find((x) => x && x.code === 'DGT');
      if (g && Number.isFinite(Number(g.ha))) {
        note += '; tham khảo lớp QH756 (quy hoạch, không phải hiện trạng): đất công trình giao thông '
          + nfInt.format(Math.round(Number(g.ha))) + ' ha';
      }
    } else {
      note += '; lớp QH756 không tách riêng loại đất này';
    }
    put(code, '', note);
  }

  put('II.CT.04.04', '', 'Web chưa có danh sách KĐT thông minh / KĐT công nghệ để làm mẫu số');

  const raw = Array.isArray(input.infraRaw) && input.infraRaw.length ? input.infraRaw : null;
  if (raw) {
    const bdx = countType(raw, ['2-BDX']);
    put('III.GT.05.04', '', 'Mẫu số: ' + bdx + ' bãi đỗ xe hiện trạng (HTXH trên web, không tính bãi di dời)');
    const br = busRoutes(raw);
    put('III.GT.05.05', '', br.routes
      ? 'Mẫu số: ' + br.routes + ' tuyến xe buýt ghi nhận tại ' + (br.stops - br.noRoute) + '/' + br.stops
        + ' trạm dừng HTXH (cột ghi chú trạm)'
      : 'Chưa xác định được số tuyến GTCC từ dữ liệu trạm dừng');
    put('III.GT.05.06', '', 'Mẫu số: ' + br.stops + ' trạm dừng xe buýt (HTXH); web chưa có số xe buýt');
    const schools = countType(raw, ['4-TH', '5-THCS', '6-THPT']);
    const mn = countType(raw, ['3-MN']);
    put('IV.GD.14.02', '', 'Mẫu số: ' + schools + ' trường phổ thông hiện trạng (TH, THCS, THPT; HTXH); ngoài ra ' + mn + ' trường mầm non');
    const vh = countType(raw, ['8-VH']);
    put('IV.VH.17.02', '', 'Mẫu số tham khảo: ' + vh + ' công trình văn hóa hiện trạng (HTXH); chỉ tiêu tính công trình kiến trúc có giá trị & di tích nên cần đối chiếu');
  } else {
    for (const code of ['III.GT.05.04', 'III.GT.05.05', 'III.GT.05.06', 'IV.GD.14.02', 'IV.VH.17.02']) {
      put(code, '', 'Chưa tải được dữ liệu HTXH');
    }
  }
  put('V.NS.20.03', '', 'Web chưa có số liệu diện tích phủ Bản sao số 3D');

  return DTTM_CODES.map(({ code }) => ({
    Ma_chi_so: code,
    Gia_tri_hien_trang: out[code] ? out[code].value : '',
    Mau_so_va_ghi_chu: out[code] ? out[code].note : '',
    Ngay_cap_nhat: date
  }));
}

const cellText = (v) => (v == null ? '' : String(v));
const csvCell = (v) => {
  const s = cellText(v);
  return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function dttmToCsv(rows) {
  const lines = [DTTM_COLUMNS.join(',')];
  for (const r of rows) lines.push(DTTM_COLUMNS.map((c) => csvCell(r[c])).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function dttmToTsv(rows) {
  const clean = (v) => cellText(v).replace(/[\t\r\n]+/g, ' ');
  const lines = [DTTM_COLUMNS.join('\t')];
  for (const r of rows) lines.push(DTTM_COLUMNS.map((c) => clean(r[c])).join('\t'));
  return lines.join('\n');
}

async function fetchJson(url) {
  try {
    const res = await fetch(url);
    if (!res || !res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function collectDttmInput() {
  const input = {};
  const soTay = await fetchJson('./data/qh-so-tay.json');
  input.soTayItems = soTay && Array.isArray(soTay.items) ? soTay.items : null;
  let catalog = Array.isArray(state.projectCatalog) ? state.projectCatalog : [];
  if (!catalog.length) {
    try {
      const mod = await import('./projectFiles.js');
      await mod.loadCatalog();
      catalog = Array.isArray(state.projectCatalog) ? state.projectCatalog : [];
    } catch { /* để trống nếu không tải được */ }
  }
  input.catalog = catalog;
  try { input.schemes = schemeRecords() || []; } catch { input.schemes = []; }
  if (!input.schemes.length) {
    const sch = await fetchJson('./data/chuyen-nganh/schemes.json');
    input.schemes = sch && Array.isArray(sch.schemes) ? sch.schemes : [];
  }
  const dash = await fetchJson('./data/planning-dashboard.json');
  input.qh756Groups = dash?.landUse?.qh756?.groups || null;
  let raw = Array.isArray(state.rawDataList) ? state.rawDataList : [];
  if (!raw.length) {
    // HTXH chưa nạp vào trang: đọc lại từ API cùng origin của chính web (/api/gee), không gọi API ngoài.
    try {
      const { infraListUrl } = await import('./api.js');
      const data = await fetchJson(infraListUrl());
      if (data && Array.isArray(data.rawDataList)) raw = data.rawDataList;
    } catch { /* để trống nếu không tải được */ }
  }
  input.infraRaw = raw;
  return input;
}

function downloadCsv(filename, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function closeMenus() {
  document.querySelectorAll('.dttm-export-menu').forEach((m) => m.remove());
}

async function openMenu(btn) {
  closeMenus();
  const menu = document.createElement('div');
  menu.className = 'dttm-export-menu';
  menu.setAttribute('role', 'menu');
  menu.style.cssText = 'position:fixed;z-index:10050;min-width:240px;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.35);padding:6px;font-size:12px;';
  menu.innerHTML = '<div style="padding:4px 8px;opacity:.75">Đang tính chỉ tiêu…</div>';
  document.body.appendChild(menu);
  const rect = btn.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(window.innerWidth - 260, rect.right - 250)) + 'px';
  let rows;
  try {
    rows = buildDttmRows(await collectDttmInput());
  } catch (err) {
    menu.innerHTML = '<div style="padding:4px 8px;color:#fca5a5">Không tính được chỉ tiêu.</div>';
    menu.style.top = Math.max(8, rect.top - 40) + 'px';
    return;
  }
  const filled = rows.filter((r) => r.Gia_tri_hien_trang !== '').length;
  const btnCss = 'display:block;width:100%;text-align:left;background:transparent;color:inherit;border:0;padding:6px 8px;border-radius:6px;cursor:pointer;font:inherit;';
  menu.innerHTML = '<div style="padding:4px 8px;opacity:.75">Chỉ tiêu ĐTTM · ' + filled + '/6 chỉ tiêu tự động có số · ngày ' + rows[0].Ngay_cap_nhat + '</div>'
    + '<button type="button" role="menuitem" data-dttm="csv" style="' + btnCss + '">Tải CSV (UTF-8) để dán vào tab Nguon_Web</button>'
    + '<button type="button" role="menuitem" data-dttm="copy" style="' + btnCss + '">Copy bảng (dán thẳng vào ô A1 tab Nguon_Web)</button>'
    + '<div data-dttm-msg style="padding:2px 8px;color:#86efac"></div>';
  const mh = menu.getBoundingClientRect().height;
  menu.style.top = Math.max(8, rect.top - 8 - mh) + 'px';
  menu.querySelectorAll('button[role="menuitem"]').forEach((b) => {
    b.addEventListener('mouseenter', () => { b.style.background = '#1e293b'; });
    b.addEventListener('mouseleave', () => { b.style.background = 'transparent'; });
  });
  menu.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button[data-dttm]');
    if (!b) return;
    ev.stopPropagation();
    const msg = menu.querySelector('[data-dttm-msg]');
    if (b.dataset.dttm === 'csv') {
      const stamp = rows[0].Ngay_cap_nhat.split('/').reverse().join('');
      downloadCsv('chi-tieu-DTTM-Nguon_Web-' + stamp + '.csv', dttmToCsv(rows));
      if (msg) msg.textContent = 'Đã tải CSV.';
    } else {
      const ok = await copyText(dttmToTsv(rows));
      if (msg) msg.textContent = ok ? 'Đã copy bảng 4 cột.' : 'Không copy được, hãy tải CSV.';
    }
  });
}

/** Gắn nút «Xuất ĐTTM» vào thanh công cụ panel dưới của Trục A (chỉ Trục A). */
export function mountDttmExportButton(host) {
  if (!host || host.dataset.axis !== 'hanhchinh') return null;
  const head = host.querySelector('.bp-part2 .bp-part-head');
  if (!head) return null;
  let btn = head.querySelector('.bp-dttm-export');
  if (btn) return btn;
  btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'bp-btn bp-dttm-export';
  btn.title = 'Xuất chỉ tiêu ĐTTM (bảng Nguon_Web cho Excel v3.1)';
  btn.setAttribute('aria-label', 'Xuất chỉ tiêu ĐTTM');
  btn.textContent = 'Xuất ĐTTM';
  btn.style.cssText = 'white-space:nowrap;font-size:11px;padding:2px 8px;';
  const toolbar = head.querySelector('.bp-overview-toolbar');
  if (toolbar) toolbar.insertBefore(btn, toolbar.firstChild);
  else head.appendChild(btn);
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (document.querySelector('.dttm-export-menu')) { closeMenus(); return; }
    openMenu(btn);
  });
  if (!document.body.dataset.dttmMenuWired) {
    document.body.dataset.dttmMenuWired = '1';
    document.addEventListener('click', (ev) => {
      if (!ev.target.closest('.dttm-export-menu')) closeMenus();
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') closeMenus(); });
  }
  return btn;
}
