// Bảng chỉ tiêu xây dựng đô thị tăng trưởng xanh (trang 3 bảng tổng hợp, uiComponents.js › setPart2Page):
// Thông tư 01/2018/TT-BXD, hợp nhất với Thông tư 09/2025/TT-BXD tại VBHN 97/2026/VBHN-TT-BXD — 24 chỉ tiêu, 4 nhóm
// (Phụ lục 1 danh mục, Phụ lục 2 khái niệm / phương pháp tính / kỳ công bố / nguồn số liệu).
// Chỉ tiêu có dữ liệu trong webapp được tính ngay (calc); còn lại là khung chờ số liệu báo cáo (GTX_REPORTED).
// Khu vực đô thị / nội thành = các phường thuộc bộ chỉ tiêu đô thị (profile 'DT', constants.wardProfile).
import { geeApi } from './api.js';
import { popQuery } from './popMethod.js';
import { escapeHtml, fmtNum, ico } from './utils.js';
import { loadRoadTypeLengths } from './wardRoads.js';
import { sarSeasons } from './satLayers.js';

export const GTX_REF = 'Thông tư 01/2018/TT-BXD (hợp nhất tại VBHN 97/2026/VBHN-TT-BXD)';
export const GTX_BASE_YEAR = 2015;
// 0209 ước tính từ vệ tinh: phường/xã có ít nhất chừng này người trong vùng ngập thực tế mùa lũ (Sentinel-1)
const GTX_FLOOD_MIN_POP = 100;

const GROUPS = { '01': 'Kinh tế', '02': 'Môi trường', '03': 'Xã hội', '04': 'Thể chế' };
const PERIOD_YEAR = 'Năm; 5 năm';
const SRC_REPORT = 'Báo cáo';
const SRC_SURVEY = 'Điều tra thống kê';

/**
 * annual = có trong báo cáo hằng năm (18 chỉ tiêu, Điều 5 khoản 5); kind: auto = webapp tự tính, sat = ước tính vệ tinh,
 * part = tính một phần, map = bản đồ hỗ trợ / đang phát triển, report = chờ số liệu báo cáo
 */
const INDICATORS = [
  { code: '0101', name: 'Tỷ lệ chi sử dụng điện so với tổng chi tiêu của hộ', unit: '%', period: '2 năm', src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Tiền và giá trị hiện vật hộ chi cho dịch vụ điện / tổng chi tiêu của hộ × 100' },
  { code: '0102', name: 'Tỷ lệ thất thoát nước sạch', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: '(Lượng nước tại thiết bị đầu − lượng nước tại thiết bị cuối) / tổng lượng nước cấp tại nhà máy × 100' },
  { code: '0103', name: 'Tỷ lệ thu ngân sách nhà nước từ sử dụng tài nguyên tự nhiên', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Thu ngân sách từ thuế tài nguyên và các khoản thu từ đất / tổng thu ngân sách trên địa bàn × 100' },
  { code: '0104', name: 'Tỷ lệ đầu tư dự án mới thực hiện xây dựng đô thị tăng trưởng xanh', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Vốn các dự án đầu tư mới thuộc 8 hoạt động ưu tiên tăng trưởng xanh / tổng vốn dự án đầu tư mới × 100' },
  { code: '0105', name: 'Tỷ lệ công trình xây dựng nghiệm thu được cấp chứng chỉ công trình xanh', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Số công trình đã nghiệm thu được cấp chứng chỉ công trình xanh / tổng số công trình được nghiệm thu × 100 (đối tượng khoản 3, 4 Điều 52 NĐ 06/2021/NĐ-CP)' },
  { code: '0201', name: 'Diện tích đất cây xanh công cộng bình quân đầu người khu vực nội thành, nội thị', unit: 'm²/người', period: '5 năm', src: SRC_SURVEY, annual: false, kind: 'auto', wardLevel: true,
    method: 'Tổng diện tích đất cây xanh sử dụng công cộng ngoài đơn vị ở (công viên, vườn hoa phục vụ một hay nhiều đơn vị ở, toàn đô thị, cấp vùng; kể cả mặt nước trong công viên nhưng quy đổi không quá 50%) / tổng dân số nội thành' },
  { code: '0202', name: 'Diện tích mặt nước tự nhiên đô thị suy giảm', unit: 'm²', period: PERIOD_YEAR, src: SRC_SURVEY, annual: true, kind: 'sat', wardLevel: true,
    method: 'Diện tích mặt nước tự nhiên (ao, hồ, kênh mương, sông, suối, rạch) năm trước năm đánh giá − năm đánh giá',
    hint: 'Ước tính JRC Global Surface Water v1.4: pixel nước theo mùa hoặc thường xuyên, lưới 30 m. Bộ dữ liệu mở đến năm 2021. Không thay kiểm kê mặt nước.' },
  { code: '0203', name: 'Tỷ lệ đường đô thị sử dụng thiết bị, công nghệ tiết kiệm năng lượng hoặc năng lượng tái tạo để chiếu sáng', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Chiều dài đường (từ đường khu vực trở lên) chiếu sáng tiết kiệm năng lượng / tổng chiều dài đường đô thị được chiếu sáng trong ranh giới các phường × 100' },
  { code: '0204', name: 'Tỷ lệ vận tải hành khách công cộng', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'map', minClass: 'II',
    method: 'Lượt khách đi phương tiện công cộng / (dân số toàn đô thị × hệ số đi lại bình quân) × 100 — chỉ áp dụng đô thị loại II trở lên',
    hint: 'Bản đồ hỗ trợ: vùng phủ 500 m trạm dừng xe buýt (mặt "Hệ thống giao thông")' },
  { code: '0205', name: 'Tỷ lệ phương tiện giao thông cá nhân hạn chế phát thải', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Số ô tô hybrid, CNG, ô tô điện, xe máy điện, xe đạp điện, xe đạp… / tổng số phương tiện cá nhân × 100' },
  { code: '0206', name: 'Tỷ lệ đường giao thông dành riêng cho xe đạp', unit: '%', period: '5 năm', src: SRC_REPORT, annual: false, kind: 'auto', minClass: 'II', wardLevel: true,
    method: 'Tổng chiều dài đường xe đạp / tổng chiều dài đường đô thị × 100 — chỉ áp dụng đô thị loại II trở lên. Webapp: đường xe đạp OSM + tuyến Admin vẽ / (trục chính + khu vực + nội bộ)' },
  { code: '0207', name: 'Tỷ lệ chất thải rắn được thu gom, vận chuyển và xử lý đạt tiêu chuẩn, quy chuẩn kỹ thuật', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Chất thải rắn sinh hoạt được thu gom, vận chuyển, xử lý đạt chuẩn / tổng lượng chất thải rắn sinh hoạt × 100' },
  { code: '0208', name: 'Tỷ lệ nước thải được thu gom và xử lý đạt tiêu chuẩn, quy chuẩn kỹ thuật', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Lượng nước thải được thu gom và xử lý đạt chuẩn / (80% tổng công suất cấp nước sạch đô thị) × 100' },
  { code: '0209', name: 'Số đơn vị hành chính cấp phường, xã chịu thiệt hại trực tiếp do biến đổi khí hậu', unit: 'phường, xã', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'sat', wardLevel: true,
    method: 'Số phường, xã chịu thiệt hại trực tiếp do ngập lụt, triều cường, lũ quét, sạt lở đất, xâm nhập mặn trong năm (nguồn chính thức: báo cáo thiệt hại)' },
  { code: '0210', name: 'Số khu vực bị ô nhiễm môi trường nặng cần xử lý', unit: 'khu vực', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Số khu vực có môi trường ô nhiễm nặng ảnh hưởng đời sống dân cư, cần xử lý cấp thiết' },
  { code: '0301', name: 'Tỷ lệ tăng dân số toàn đô thị so với tỷ lệ tăng diện tích đất phi nông nghiệp đô thị', unit: 'lần', period: '5 năm', src: SRC_SURVEY, annual: false, kind: 'sat', wardLevel: true,
    method: '(Dân số cuối / đầu giai đoạn) / (diện tích đất phi nông nghiệp cuối / đầu giai đoạn)',
    hint: 'Ước tính: dân số WorldPop 100 m các năm 2015 và 2020; đất phi nông nghiệp thay bằng nhãn đất xây dựng Dynamic World tháng 1–8 các năm 2016 và 2021. Không thay kiểm kê đất đai.' },
  { code: '0302', name: 'Tỷ lệ hộ có nhà ở kiên cố', unit: '%', period: '5 năm', src: SRC_REPORT, annual: false, kind: 'report',
    method: 'Số hộ có nhà ở kiên cố (cột, mái, tường bằng vật liệu bền chắc) / tổng số hộ × 100' },
  { code: '0303', name: 'Tỷ lệ dân số đô thị được cung cấp nước sạch', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Dân số được cấp nước sạch qua hệ thống cấp nước tập trung / tổng dân số đô thị × 100' },
  { code: '0304', name: 'Số lượng không gian công cộng', unit: 'không gian', period: '5 năm', src: SRC_SURVEY, annual: false, kind: 'part', wardLevel: true,
    method: 'Không gian sinh hoạt cộng đồng, công viên, vườn hoa, quảng trường, khu vực đi bộ (không gian mở có điểm vui chơi, giải trí)' },
  { code: '0401', name: 'Quy hoạch chung đô thị được lồng ghép các mục tiêu tăng trưởng xanh và biến đổi khí hậu', unit: 'có/không', period: '5 năm', src: SRC_REPORT, annual: false, kind: 'report',
    method: 'Quy hoạch chung đô thị đã phê duyệt có lồng ghép mục tiêu, chỉ tiêu, giải pháp tăng trưởng xanh và ứng phó biến đổi khí hậu' },
  { code: '0402', name: 'Chiến lược, kế hoạch hành động, chính sách cụ thể hướng tới tăng trưởng xanh và ứng phó biến đổi khí hậu', unit: 'văn bản', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Số quyết định của UBND cấp tỉnh phê duyệt, ban hành chiến lược, kế hoạch hành động, chính sách hướng tới tăng trưởng xanh, ứng phó biến đổi khí hậu' },
  { code: '0403', name: 'Tỷ lệ các dịch vụ công trực tuyến', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Số dịch vụ công trực tuyến mức độ 3 và 4 / tổng số dịch vụ công tại đô thị × 100' },
  { code: '0404', name: 'Tỷ lệ cán bộ quản lý đô thị các cấp đã được đào tạo, bồi dưỡng về tăng trưởng xanh', unit: '%', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Số lượt cán bộ quản lý đô thị được đào tạo về tăng trưởng xanh / tổng số cán bộ quản lý đô thị × 100' },
  { code: '0405', name: 'Các chương trình nâng cao nhận thức cộng đồng về tăng trưởng xanh và biến đổi khí hậu', unit: 'chương trình', period: PERIOD_YEAR, src: SRC_REPORT, annual: true, kind: 'report',
    method: 'Số chương trình, kế hoạch, dự án, hoạt động tuyên truyền, giáo dục, nâng cao năng lực cộng đồng (báo cáo giai đoạn: lũy kế từ đầu giai đoạn)' }
];

// Số liệu báo cáo cấp thành phố: { '0102': { value: 18.5, year: 2025, base: 22.1, source: 'Công ty CP Cấp nước Thừa Thiên Huế' } }
const GTX_REPORTED = {};

const KIND_BADGE = {
  auto: ['gtx-auto', 'Tự tính', 'Webapp tính từ dữ liệu hạ tầng / mạng lưới đường hiện có'],
  sat: ['gtx-sat', 'Ước tính vệ tinh', 'Bằng chứng từ ảnh vệ tinh, không thay báo cáo chính thức'],
  part: ['gtx-part', 'Một phần', 'Mới tính được một phần đối tượng của chỉ tiêu'],
  map: ['gtx-map', 'Bản đồ hỗ trợ', 'Chưa có số liệu; bản đồ hỗ trợ hoặc đang phát triển'],
  report: ['gtx-report', 'Chờ báo cáo', 'Số liệu do các sở, ngành báo cáo (Sở Xây dựng tổng hợp)']
};

const NUM1 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const NUM2 = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

// ---------- Dữ liệu nạp chậm: chiều dài đường theo phường, vùng ngập Sentinel-1 theo năm ----------
let roadsPromise = null;
let roads = null;
const sarPromises = new Map();
const sarResults = new Map();
let annualOnly = false;
let evalYear = null;

function loadRoads(force = false) {
  if (force) roadsPromise = null;
  if (!roadsPromise) {
    roadsPromise = loadRoadTypeLengths()
      .then(r => { roads = r; return r; })
      .catch(err => { roadsPromise = null; throw err; });
  }
  return roadsPromise;
}

const sarKey = (year) => `${year}|${popQuery()}`;

function loadSar(year) {
  const key = sarKey(year);
  if (!sarPromises.has(key)) {
    sarPromises.set(key, fetch(geeApi(`action=getSarFloodStats&year=${year}&pop=${encodeURIComponent(popQuery())}`))
      .then(async r => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d || !Array.isArray(d.wards)) throw new Error((d && d.message) || `HTTP ${r.status}`);
        sarResults.set(key, d);
        return d;
      })
      .catch(err => { sarPromises.delete(key); throw err; }));
  }
  return sarPromises.get(key);
}

const currentYear = () => evalYear || sarSeasons().def;
const GSW_MAX_YEAR = 2021;

let waterResults = new Map();
const waterPromises = new Map();
let landPop = null;
let landPopPromise = null;

function loadWater(year) {
  const y = Math.min(Math.max(year, 1985), GSW_MAX_YEAR);
  if (!waterPromises.has(y)) {
    waterPromises.set(y, fetch(geeApi(`action=getWaterChange&year=${y}`))
      .then(async r => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d || d.error || !Array.isArray(d.wards)) {
          const msg = d && d.rawDataList ? 'Máy chủ chưa hỗ trợ ước tính này' : ((d && d.message) || `HTTP ${r.status}`);
          throw new Error(msg);
        }
        waterResults.set(y, d);
        return d;
      })
      .catch(err => {
        const fail = { error: err.message || String(err) };
        waterResults.set(y, fail);
        return fail;
      }));
  }
  return waterPromises.get(y);
}

function loadLandPop() {
  if (!landPopPromise) {
    landPopPromise = fetch(geeApi('action=getLandPopRatio'))
      .then(async r => {
        const d = await r.json().catch(() => null);
        if (!r.ok || !d || d.error || !Array.isArray(d.wards)) {
          const msg = d && d.rawDataList ? 'Máy chủ chưa hỗ trợ ước tính này' : ((d && d.message) || `HTTP ${r.status}`);
          throw new Error(msg);
        }
        landPop = d;
        return d;
      })
      .catch(err => {
        landPop = { error: err.message || String(err) };
        return landPop;
      });
  }
  return landPopPromise;
}

function sumUrban(ctx, pick) {
  const list = scopeOf(ctx);
  return list.reduce((s, w) => s + (pick(w) || 0), 0);
}

// ---------- Tính chỉ tiêu: trả { html, title } hoặc null (chưa có số liệu) ----------
const isUrban = (w) => w.profile === 'DT';
const parkBuckets = (w) => [w.urbanResults?.CV_DT, w.unitResults?.CV_DV].filter(Boolean);
const scopeOf = (ctx) => (ctx.ward ? [ctx.ward] : ctx.wards.filter(isUrban));
const scopeText = (ctx, list) => (ctx.ward ? ctx.ward.Ten_Phuong : `${list.length} phường nội thành`);
const pending = (text) => ({ html: `<span class="gtx-wait">${ico('clock')}${text}</span>` });

const CALC = {
  '0201'(ctx) {
    if (ctx.ward && !isUrban(ctx.ward)) return { html: '<span class="gtx-na">Ngoài khu vực nội thành</span>' };
    const list = scopeOf(ctx);
    let area = 0, pop = 0, parks = 0, unknown = 0;
    list.forEach(w => {
      pop += Number(w.Dan_So_Vector) || 0;
      parkBuckets(w).forEach(b => {
        area += Number(b.currentArea) || 0;
        (b.subItems || []).forEach(s => { parks++; if (!(Number(s.size) > 0)) unknown++; });
      });
    });
    if (!(pop > 0)) return null;
    const detail = `${scopeText(ctx, list)}: ${fmtNum(Math.round(area))} m² công viên, vườn hoa đã duyệt (${parks} công trình`
      + `${unknown ? `, ${unknown} chưa rõ diện tích` : ''}) / ${fmtNum(pop)} người.`;
    if (!(area > 0)) {
      return parks
        ? { html: `<span class="gtx-na">Chưa rõ diện tích (${parks} công viên)</span>`, title: `${detail} Cần nhập QuyMo_HT cho các công viên để tính.` }
        : null;
    }
    return {
      html: `<b>${unknown ? '≥ ' : ''}${NUM2.format(area / pop)}</b>`,
      title: `${detail}${unknown ? ' Giá trị là cận dưới do còn công viên chưa rõ diện tích.' : ''} Chưa tách mặt nước trong công viên để áp giới hạn quy đổi 50%.`
    };
  },
  '0206'(ctx) {
    if (!roads) return pending('Đang tải mạng lưới đường');
    const list = scopeOf(ctx);
    let bike = 0, total = 0, n = 0;
    list.forEach(w => {
      const r = roads[w.Ten_Phuong];
      if (!r) return;
      bike += Number(r.bike) || 0;
      total += (Number(r.main) || 0) + (Number(r.kiet) || 0);
      n++;
    });
    if (!(total > 0)) return null;
    return {
      html: `<b>${NUM2.format(bike / total * 100)}</b>`,
      title: `${scopeText(ctx, list)}${ctx.ward ? '' : ` (${n} có mạng lưới đường)`}: đường xe đạp ${NUM1.format(bike)} km / `
        + `tổng đường đô thị ${NUM1.format(total)} km (OpenStreetMap + tuyến Admin vẽ bổ sung)`
    };
  },
  '0202'(ctx) {
    if (ctx.ward && !isUrban(ctx.ward)) return { html: '<span class="gtx-na">Ngoài khu vực nội thành</span>' };
    const y = Math.min(currentYear(), GSW_MAX_YEAR);
    const d = waterResults.get(y);
    if (!d) return pending(`Đang ước tính mặt nước ${y - 1}–${y}`);
    if (d.error) return { html: `<span class="gtx-na">${escapeHtml(d.error)}</span>`, title: d.error };
    const rowOf = (name) => d.wards.find(w => w.name === name);
    const asked = currentYear();
    const yearNote = asked > d.maxYear ? ` Năm đánh giá ${asked} vượt dữ liệu mở (đến ${d.maxYear}), dùng ${d.prev}→${d.year}.` : '';
    if (ctx.ward) {
      const w = rowOf(ctx.ward.Ten_Phuong);
      if (!w) return { html: '<span class="gtx-na">Không có pixel</span>' };
      return {
        html: `<b>${fmtNum(w.declineM2)}</b>`,
        title: `${d.source}, ${d.prev}→${d.year}: ${fmtNum(w.prevM2)} → ${fmtNum(w.currM2)} m². Suy giảm = năm trước − năm sau.${yearNote} ${d.note}`
      };
    }
    const decline = sumUrban(ctx, w => rowOf(w.Ten_Phuong)?.declineM2);
    const prev = sumUrban(ctx, w => rowOf(w.Ten_Phuong)?.prevM2);
    const curr = sumUrban(ctx, w => rowOf(w.Ten_Phuong)?.currM2);
    return {
      html: `<b>${fmtNum(decline)}</b>`,
      title: `${scopeText(ctx, scopeOf(ctx))}. ${d.source}, ${d.prev}→${d.year}: ${fmtNum(prev)} → ${fmtNum(curr)} m².${yearNote} ${d.note}`
    };
  },
  '0209'(ctx) {
    const year = currentYear();
    const d = sarResults.get(sarKey(year));
    if (!d) return pending(`Đang tải vùng ngập ${year}`);
    const hit = d.wards.filter(w => w.pop >= GTX_FLOOD_MIN_POP);
    const basis = `Vùng ngập thực tế mùa lũ 15/9–15/12/${year} (Sentinel-1); tính khi có ≥ ${GTX_FLOOD_MIN_POP} người trong vùng ngập.`;
    if (ctx.ward) {
      const w = d.wards.find(x => x.name === ctx.ward.Ten_Phuong);
      const pop = w ? w.pop : 0;
      return {
        html: pop >= GTX_FLOOD_MIN_POP ? `<b class="c-red">Có</b> <span class="wt-light">≈ ${fmtNum(Math.round(pop / 10) * 10)} người</span>` : '<b class="c-green">Không</b>',
        title: basis
      };
    }
    return {
      html: `<b>${hit.length}</b> <span class="wt-light">/ ${ctx.wards.length} (${year})</span>`,
      title: `${basis}\n${hit.slice(0, 12).map(w => `${w.name}: ≈ ${fmtNum(Math.round(w.pop / 10) * 10)} người`).join('\n')}${hit.length > 12 ? '\n…' : ''}`
    };
  },
  '0301'(ctx) {
    if (ctx.ward && !isUrban(ctx.ward)) return { html: '<span class="gtx-na">Ngoài khu vực nội thành</span>' };
    if (!landPop) return pending('Đang ước tính dân số và đất xây dựng');
    if (landPop.error) return { html: `<span class="gtx-na">${escapeHtml(landPop.error)}</span>`, title: landPop.error };
    const rowOf = (name) => landPop.wards.find(w => w.name === name);
    const pack = (rows) => rows.reduce((s, w) => ({
      pop0: s.pop0 + (w.pop0 || 0), pop1: s.pop1 + (w.pop1 || 0),
      built0: s.built0 + (w.built0 || 0), built1: s.built1 + (w.built1 || 0)
    }), { pop0: 0, pop1: 0, built0: 0, built1: 0 });
    const rows = ctx.ward ? [rowOf(ctx.ward.Ten_Phuong)].filter(Boolean) : scopeOf(ctx).map(w => rowOf(w.Ten_Phuong)).filter(Boolean);
    if (!rows.length) return { html: '<span class="gtx-na">Không có pixel</span>' };
    const t = pack(rows);
    if (!(t.pop0 > 0) || !(t.built0 > 0) || !(t.pop1 > 0) || !(t.built1 > 0)) {
      return { html: '<span class="gtx-na">Thiếu số đầu kỳ</span>', title: landPop.note };
    }
    const ratio = (t.pop1 / t.pop0) / (t.built1 / t.built0);
    const [p0, p1] = landPop.pop.years;
    const [b0, b1] = landPop.land.years;
    return {
      html: `<b>${NUM2.format(ratio)}</b>`,
      title: `${ctx.ward ? ctx.ward.Ten_Phuong : scopeText(ctx, scopeOf(ctx))}. Dân số ${landPop.pop.source} ${p0}→${p1}: ${fmtNum(t.pop0)} → ${fmtNum(t.pop1)} người. `
        + `Đất xây dựng ${landPop.land.source} ${b0}→${b1}: ${fmtNum(t.built0)} → ${fmtNum(t.built1)} m². ${landPop.note}`
    };
  },
  '0304'(ctx) {
    const list = scopeOf(ctx);
    const n = list.reduce((s, w) => s + parkBuckets(w).reduce((t, b) => t + (b.subItems || []).length, 0), 0);
    return {
      html: `<b>${fmtNum(n)}</b>`,
      title: `${scopeText(ctx, list)}: ${n} công viên, vườn hoa đã duyệt. Chưa có lớp dữ liệu quảng trường, phố đi bộ, không gian sinh hoạt cộng đồng.`
    };
  }
};

/** Giá trị chỉ tiêu của địa bàn: { html, title, has } — has = có số liệu thật (không phải đang tải / chưa có) */
function valueOf(ind, ctx) {
  if (ctx.ward && !ind.wardLevel) return { html: '<span class="gtx-na">Chỉ tính cấp TP</span>', has: false };
  const rep = !ctx.ward && GTX_REPORTED[ind.code];
  if (rep && rep.value != null) {
    return { html: `<b>${escapeHtml(String(rep.value))}</b>`, title: `${rep.source || 'Báo cáo'}${rep.year ? `, năm ${rep.year}` : ''}`, has: true };
  }
  const r = CALC[ind.code] ? CALC[ind.code](ctx) : null;
  if (r) return { ...r, has: !/gtx-(wait|na)/.test(r.html) };
  return { html: '<span class="gtx-na">Chưa có số liệu</span>', title: ind.hint, has: false };
}

function valueCell(ind, ctx) {
  const v = valueOf(ind, ctx);
  return `<td class="gtx-val"${v.title ? ` title="${escapeHtml(v.title)}"` : ''}>${v.html}</td>`;
}

function rowHtml(ind, idx, ctx) {
  const [cls, label, desc] = KIND_BADGE[ind.kind];
  const base = ctx.ward ? null : GTX_REPORTED[ind.code]?.base;
  const scope = ind.minClass ? ` Áp dụng đô thị loại ${ind.minClass} trở lên (Huế: đô thị loại I).` : '';
  return `<tr>
    <td>${idx}</td>
    <td class="gtx-code">${ind.code}</td>
    <td class="gtx-name" title="${escapeHtml(`${ind.method}.${scope}`)}">${escapeHtml(ind.name)}</td>
    <td>${escapeHtml(ind.unit)}</td>
    ${valueCell(ind, ctx)}
    <td>${base != null ? escapeHtml(String(base)) : '–'}</td>
    <td>${ind.period}</td>
    <td>${ind.annual ? ico('check') : ''}</td>
    <td>${ind.src}</td>
    <td><span class="gtx-badge ${cls}" title="${escapeHtml(ind.hint ? `${desc}. ${ind.hint}` : desc)}">${label}</span></td>
  </tr>`;
}

const hasValue = (ind, ctx) => valueOf(ind, ctx).has;

// ---------- Bảng điểm dạng ô: mỗi nhóm một khối cột, tối đa TILE_ROWS ô mỗi cột (style.css › .gtx-tiles) ----------
const TILE_ROWS = 4;
// Tên rút gọn trên ô (tối đa 2 dòng); tên đủ và phương pháp tính ở chú thích
const GTX_SHORT = {
  '0101': 'Chi tiền điện so với tổng chi tiêu của hộ', '0102': 'Thất thoát nước sạch',
  '0103': 'Thu ngân sách từ tài nguyên tự nhiên', '0104': 'Đầu tư dự án mới tăng trưởng xanh',
  '0105': 'Công trình được cấp chứng chỉ xanh', '0201': 'Cây xanh công cộng bình quân đầu người',
  '0202': 'Mặt nước tự nhiên suy giảm', '0203': 'Đường chiếu sáng tiết kiệm năng lượng',
  '0204': 'Vận tải hành khách công cộng', '0205': 'Phương tiện cá nhân hạn chế phát thải',
  '0206': 'Đường dành riêng cho xe đạp', '0207': 'Chất thải rắn xử lý đạt chuẩn',
  '0208': 'Nước thải thu gom, xử lý đạt chuẩn', '0209': 'Phường, xã thiệt hại do biến đổi khí hậu',
  '0210': 'Khu vực ô nhiễm môi trường nặng', '0301': 'Tăng dân số so với tăng đất phi nông nghiệp',
  '0302': 'Hộ có nhà ở kiên cố', '0303': 'Dân số được cấp nước sạch', '0304': 'Không gian công cộng',
  '0401': 'Quy hoạch chung lồng ghép tăng trưởng xanh', '0402': 'Chính sách tăng trưởng xanh, biến đổi khí hậu',
  '0403': 'Dịch vụ công trực tuyến', '0404': 'Cán bộ được đào tạo tăng trưởng xanh',
  '0405': 'Chương trình nâng cao nhận thức cộng đồng'
};
let view = 'auto';
// Màn s không đủ cao cho 4 hàng ô: mặc định dạng bảng
const useTiles = () => (view === 'auto' ? document.documentElement.dataset.screen !== 's' : view === 'tiles');

function tileHtml(ind, ctx) {
  const [cls, label, desc] = KIND_BADGE[ind.kind];
  const v = valueOf(ind, ctx);
  const scope = ind.minClass ? ` Áp dụng đô thị loại ${ind.minClass} trở lên (Huế: đô thị loại I).` : '';
  const meta = `Kỳ công bố: ${ind.period}. Nguồn: ${ind.src}.${ind.annual ? ' Có trong báo cáo hằng năm.' : ''}`;
  const tip = `${ind.code} ${ind.name} (${ind.unit}).\n${ind.method}.${scope}\n${meta}\n${label}: ${ind.hint ? `${desc}. ${ind.hint}` : desc}${v.title ? `\n${v.title}` : ''}`;
  return `<div class="gtx-tile ${cls}${v.has ? ' has-val' : ''}" title="${escapeHtml(tip)}">
      <span class="gtx-tile-top"><b class="gtx-code">${ind.code}</b><span class="gtx-badge ${cls}">${label}</span></span>
      <span class="gtx-tile-name">${escapeHtml(GTX_SHORT[ind.code] || ind.name)}</span>
      <span class="gtx-tile-val">${v.html}${v.has ? ` <em>${escapeHtml(ind.unit)}</em>` : ''}</span>
    </div>`;
}

function tilesHtml(list, ctx) {
  const groups = Object.keys(GROUPS).map(g => ({ g, items: list.filter(i => i.code.startsWith(g)) })).filter(x => x.items.length);
  return `<div class="gtx-tiles">${groups.map(({ g, items }) => `<section class="gtx-tgroup">
      <h4>${g}. ${GROUPS[g]} <span>${items.filter(i => hasValue(i, ctx)).length}/${items.length}</span></h4>
      <div class="gtx-tgrid" style="--cols:${Math.ceil(items.length / TILE_ROWS)}">${items.map(i => tileHtml(i, ctx)).join('')}</div>
    </section>`).join('')}</div>`;
}

// Thanh trạng thái: số chỉ tiêu theo cách lấy số liệu (Tự tính, vệ tinh, một phần, bản đồ hỗ trợ, chờ báo cáo)
function kindsHtml(list) {
  const counts = Object.keys(KIND_BADGE).map(k => [k, list.filter(i => i.kind === k).length]).filter(([, n]) => n);
  return `<span class="gtx-kinds">
      <span class="gtx-kbar">${counts.map(([k, n]) => `<i class="${KIND_BADGE[k][0]}" style="flex:${n}" title="${escapeHtml(`${KIND_BADGE[k][1]}: ${n} chỉ tiêu`)}"></i>`).join('')}</span>
      ${counts.map(([k, n]) => `<span class="${KIND_BADGE[k][0]}" title="${escapeHtml(KIND_BADGE[k][2])}">${KIND_BADGE[k][1]} <b>${n}</b></span>`).join('')}
    </span>`;
}

function tableHtml(ctx) {
  const list = annualOnly ? INDICATORS.filter(i => i.annual) : INDICATORS;
  const filled = list.filter(i => hasValue(i, ctx)).length;
  const place = ctx.ward ? ctx.ward.Ten_Phuong : 'TP Huế';
  const years = sarSeasons().years;
  const tiles = useTiles();
  const bar = `<div class="gtx-bar">
      <span class="gtx-summary" title="${escapeHtml(`${GTX_REF}. Nội thành, khu vực đô thị = các phường thuộc bộ chỉ tiêu đô thị. Năm cơ sở ${GTX_BASE_YEAR} (Điều 2 khoản 4).`)}">
        Có số liệu <b>${filled}/${list.length}</b> chỉ tiêu · ${escapeHtml(place)} · năm cơ sở ${GTX_BASE_YEAR}</span>
      ${kindsHtml(list)}
      <label class="gtx-pick" title="Năm đánh giá cho ước tính vệ tinh: 0209 theo mùa lũ đã chọn; 0202 lấy năm đó nếu còn trong JRC GSW (đến 2021), không thì dùng 2020–2021. Chỉ tiêu 0301 giữ kỳ 5 năm cố định.">Năm đánh giá
        <select data-gtx="year">${years.map(y => `<option value="${y}"${y === currentYear() ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
      <button type="button" class="bp-btn gtx-filter${annualOnly ? ' active' : ''}" data-gtx="annual" aria-pressed="${annualOnly}"
        title="Báo cáo hằng năm dùng 18 chỉ tiêu, không gồm 0201, 0206, 0301, 0302, 0304, 0401 (Điều 5 khoản 5)">18 chỉ tiêu BC hằng năm</button>
      <button type="button" class="bp-btn gtx-filter${tiles ? '' : ' active'}" data-gtx="view" aria-pressed="${!tiles}"
        title="Bảng đầy đủ: kỳ công bố, nguồn số liệu, năm cơ sở của từng chỉ tiêu">${ico('table')}Bảng đầy đủ</button>
    </div>`;
  if (tiles) return bar + tilesHtml(list, ctx);
  let idx = 0, group = '';
  const rows = list.map(ind => {
    const g = ind.code.slice(0, 2);
    const head = g !== group ? `<tr class="gtx-group"><td colspan="10">${g}. ${GROUPS[g]}</td></tr>` : '';
    group = g;
    return head + rowHtml(ind, ++idx, ctx);
  }).join('');
  return `${bar}
    <div class="table-container">
      <table class="data-table gtx-table">
        <thead><tr>
          <th>STT</th><th>Mã</th><th>Chỉ tiêu</th><th>Đơn vị</th>
          <th title="Giá trị hiện tại của địa bàn đang chọn">${escapeHtml(place)}</th>
          <th title="Năm cơ sở để so sánh (Điều 2 khoản 4)">Năm ${GTX_BASE_YEAR}</th>
          <th>Kỳ công bố</th><th title="Có trong báo cáo hằng năm (18 chỉ tiêu)">BC năm</th>
          <th>Nguồn số liệu</th><th>Trạng thái</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

/** Vẽ bảng vào el cho TP (wardName rỗng) hoặc 1 phường; tự vẽ lại khi số liệu nạp chậm về */
export function renderGreenGrowth(el, { wardName, wards }) {
  if (!el) return;
  const key = wardName || '';
  el.dataset.ward = key;
  const draw = () => {
    if (!el.isConnected || el.dataset.ward !== key) return;
    const ward = key ? wards.find(w => w.Ten_Phuong === key) : null;
    el.innerHTML = tableHtml({ ward, wards });
  };
  draw();
  const redraw = () => {
    draw();
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('qh:axis-a-metrics'));
  };
  if (!roads) loadRoads().then(redraw).catch(err => console.warn('Tăng trưởng xanh – mạng lưới đường lỗi:', err));
  const year = currentYear();
  if (!sarResults.has(sarKey(year))) loadSar(year).then(redraw).catch(err => console.warn('Tăng trưởng xanh – vùng ngập lỗi:', err));
  const waterYear = Math.min(year, GSW_MAX_YEAR);
  if (!waterResults.has(waterYear)) loadWater(waterYear).then(redraw).catch(err => console.warn('Tăng trưởng xanh – mặt nước lỗi:', err));
  if (!landPop) loadLandPop().then(redraw).catch(err => console.warn('Tăng trưởng xanh – dân số/đất xây dựng lỗi:', err));
}

/** Thống kê tiến độ 24 chỉ tiêu tăng trưởng xanh theo 4 nhóm (dữ liệu thật cho biểu đồ trục A). */
export function summarizeGreenGrowth({ wardName = '', wards = [] } = {}) {
  const ward = wardName ? wards.find(w => w.Ten_Phuong === wardName) : null;
  const ctx = { ward, wards };
  const byGroup = Object.keys(GROUPS).map((g) => {
    const items = INDICATORS.filter((i) => i.code.startsWith(g));
    const ready = items.filter((i) => hasValue(i, ctx)).length;
    return { code: g, name: GROUPS[g], total: items.length, ready, pending: items.length - ready };
  });
  const total = INDICATORS.length;
  const ready = byGroup.reduce((s, g) => s + g.ready, 0);
  return { total, ready, pending: total - ready, byGroup };
}

/** Sự kiện trong bảng (lọc 18 chỉ tiêu, đổi năm đánh giá); rerender = vẽ lại bảng của địa bàn đang chọn */
export function initGreenGrowthEvents(el, rerender) {
  el?.addEventListener('click', (e) => {
    if (e.target.closest('[data-gtx="annual"]')) annualOnly = !annualOnly;
    else if (e.target.closest('[data-gtx="view"]')) view = useTiles() ? 'table' : 'tiles';
    else return;
    rerender();
  });
  el?.addEventListener('change', (e) => {
    if (!e.target.matches('select[data-gtx="year"]')) return;
    evalYear = Number(e.target.value) || null;
    rerender();
  });
}

/** Mạng lưới đường đổi (Admin lưu tuyến bổ sung): đọc lại chiều dài cho 0206 */
export function reloadGreenGrowthRoads() {
  roads = null;
  return loadRoads(true);
}
