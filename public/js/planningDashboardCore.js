// Logic thuần (không phụ thuộc DOM/Leaflet) cho Dashboard thống kê hạ tầng và quy hoạch TP. Huế.
// Lọc chéo toàn cục, sáu trục A–F và xuất CSV báo cáo.
import { WARD_NAMES, SECTORS } from './facetStore.js';
import { DVHC_WARDS, DVHC_CITY } from './dvhcStats.js';
import { bareName, WARDS_614, URBANS_614, wardLevel614 } from './urbanStatus.js';
import { URBANS_VISION } from './urbanVision.js';
import { isApproved } from './utils.js';
import {
  INVEST_GROUPS, normalizeInvestGroupId, pickInvestScale, investScaleOf
} from './investClassify.js';
import {
  NO_WARD_FILTER, STATUS, planYearOf, yearRangeOf, matchCatalogWard, catalogYearOptions
} from './catalogTableCore.js';

export const DASH_DEFAULT_FILTER = Object.freeze({
  validity: 'active', // 'active' | 'expired' | 'all'
  ward: '',           // '' | NO_WARD_FILTER | tên phường/xã chuẩn
  yearFrom: '',
  yearTo: '',
  level: '',          // '' | 'QHC' | 'QHPK' | 'QHCT'
  loai: ''            // '' | 'Đô thị' | 'Khu chức năng' | 'Nông thôn'
});

export const PLAN_LEVEL_LIST = ['QHC', 'QHPK', 'QHCT'];
export const PLAN_LOAI_LIST = ['Đô thị', 'Khu chức năng', 'Nông thôn'];

const AGE_BUCKET_DEFS = [
  { key: 'lt3', label: '< 3 năm', min: 0, max: 2, overFive: false },
  { key: '3to5', label: '3–5 năm', min: 3, max: 5, overFive: false },
  { key: '5to10', label: '5–10 năm', min: 6, max: 10, overFive: true },
  { key: 'gt10', label: '> 10 năm', min: 11, max: Infinity, overFive: true },
  { key: 'unknown', label: 'Chưa rõ năm', min: null, max: null, overFive: false }
];

const HTKT_SECTOR_LABELS = {
  'giao-thong': 'Giao thông',
  'cap-nuoc': 'Cấp nước',
  'cap-dien': 'Cấp điện',
  'san-nen-thoat-mua': 'San nền – Thoát mưa',
  'thoat-nuoc-thai': 'Thoát nước thải',
  'chat-thai-ran-nghia-trang': 'CTR & Nghĩa trang',
  'thong-tin-lien-lac': 'Thông tin liên lạc'
};

const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const pctOf = (part, total) => (total > 0 ? round1((part / total) * 100) : null);

/** Tỉ lệ phủ % từ diện tích (không kẹp 100). */
export function coverRatioPct(covered, total) {
  if (covered == null || total == null) return null;
  const c = Number(covered);
  const t = Number(total);
  if (!(t > 0) || !Number.isFinite(c)) return null;
  return round1((c / t) * 100);
}

/** Ghi chú khi % phủ > 100 (ranh QHPK chồng vượt mẫu số QHC). */
export function coverOverlapNote(ratioPct) {
  return ratioPct != null && ratioPct > 100 ? '(chồng lấn ranh)' : '';
}

/** Ngày phê duyệt UTC midnight từ chuỗi dd/mm/yyyy; thiếu hoặc lệch → null. */
export function planApprovalDateMs(ngay) {
  const m = String(ngay || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (y < 1990 || y > 2035 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return ms;
}

/**
 * Đồ án có ngày duyệt cách refDate > 5 năm lịch (đúng ngày).
 * Không có ngày hợp lệ → null (gọi bên ngoài đếm «chưa rõ ngày»).
 */
export function isPlanOverFiveYears(ngay, refDate = new Date()) {
  const approved = planApprovalDateMs(ngay);
  if (approved == null) return null;
  const ref = refDate instanceof Date ? refDate : new Date(refDate);
  const cutoff = Date.UTC(ref.getFullYear() - 5, ref.getMonth(), ref.getDate());
  return approved < cutoff;
}

function parseNumberLoose(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const s = String(raw ?? '').trim();
  if (!s) return null;
  // Hỗ trợ 1.234,5 hoặc 1234.5 hoặc "12,5 ha"
  const m = s.match(/-?\d[\d.,\s]*/);
  if (!m) return null;
  let tok = m[0].replace(/\s+/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(tok)) tok = tok.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(tok)) tok = tok.replace(/,/g, '');
  else tok = tok.replace(',', '.');
  const n = Number(tok);
  return Number.isFinite(n) ? n : null;
}

/** Chuẩn hóa tên cơ quan phê duyệt về nhóm thống kê gọn. */
export function normalizeAuthority(raw) {
  const s = String(raw || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!s) return 'Chưa rõ';
  const low = s.toLowerCase();
  // Thủ tướng Chính phủ: TTCP, TT-CP, TT CP, TTg, T.Tg, Thủ tướng, Thủ tướng Chính phủ → «Thủ tướng CP».
  if (/^(tt[\s.\-]*cp|t[\s.]*tg)$/.test(low)) return 'Thủ tướng CP';
  if (/thủ\s*tướng|chính\s*phủ/.test(low)) return 'Thủ tướng CP';
  if (/bql|ban\s*quản\s*lý/.test(low)) return 'BQL KKT, CN';
  if (/ubnd\s*tptw|thành\s*phố\s*trực\s*thuộc/.test(low)) return 'UBND TP Huế (TPTW)';
  if (/ubnd\s*tỉnh/.test(low)) return 'UBND tỉnh';
  if (/ubnd\s*(tp\b|thành\s*phố)/.test(low)) return 'UBND TP Huế (cũ)';
  if (/ubnd\s*(tx\b|thị\s*xã)/.test(low)) return 'UBND thị xã';
  if (/ubnd\s*quận/.test(low)) return 'UBND quận';
  if (/ubnd\s*huyện/.test(low)) return 'UBND huyện';
  if (/ubnd\s*(phường|xã|p\b)/.test(low)) return 'UBND phường/xã';
  return s;
}

function normalizeLoai(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'Chưa phân loại';
  const low = s.toLowerCase();
  if (low.includes('đô thị') || low.includes('do thi')) return 'Đô thị';
  if (low.includes('chức năng') || low.includes('chuc nang')) return 'Khu chức năng';
  if (low.includes('nông thôn') || low.includes('nong thon')) return 'Nông thôn';
  return s;
}

function yearInRange(y, range) {
  if (!range.from && !range.to) return true;
  if (!Number.isFinite(y)) return false;
  if (range.from && y < range.from) return false;
  if (range.to && y > range.to) return false;
  return true;
}

function rowWardsNormalized(row) {
  const list = Array.isArray(row?.wards) ? row.wards : [];
  const out = [];
  const seen = new Set();
  for (const w of list) {
    const matched = matchCatalogWard(w, WARD_NAMES);
    if (matched && !seen.has(matched)) {
      seen.add(matched);
      out.push(matched);
    }
  }
  if (!out.length && row?.ward) {
    const m = matchCatalogWard(row.ward, WARD_NAMES);
    if (m) out.push(m);
  }
  return out;
}

function rowAreaHa(row) {
  const direct = row?.areaHa ?? row?.dienTichHa;
  if (Number.isFinite(Number(direct)) && Number(direct) > 0 && Number(direct) < 1e6) {
    return Number(direct);
  }
  const parsed = parseNumberLoose(row?.areaText ?? row?.dienTichText);
  return parsed != null && parsed > 0 && parsed < 1e6 ? parsed : null;
}

/**
 * Lọc chéo danh sách đồ án theo bộ lọc toàn cục của Dashboard.
 * Trả về các hàng đồ án gốc đạt lọc (`rows`), danh sách hàng đạt lọc không tính khoảng năm (`baseRows`)
 * và tập ĐCCB/đính chính thuộc kỳ lọc (`matchedChildren`).
 */
export function filterDashboardPlans(planRows, rawFilter = {}) {
  const f = { ...DASH_DEFAULT_FILTER, ...(rawFilter || {}) };
  const range = yearRangeOf(f.yearFrom, f.yearTo);
  const ranged = !!(range.from || range.to);
  const all = Array.isArray(planRows) ? planRows : [];

  const rows = [];
  const matchedChildren = [];

  for (const r of all) {
    if (!r) continue;
    const isActive = r.hieuLuc !== false;
    if (f.validity === 'active' && !isActive) continue;
    if (f.validity === 'expired' && isActive) continue;
    if (f.level && r.level !== f.level) continue;
    if (f.loai) {
      const loai = normalizeLoai(r.loai);
      if (loai !== f.loai) continue;
    }

    const wards = rowWardsNormalized(r);
    if (f.ward === NO_WARD_FILTER) {
      if (wards.length > 0) continue;
    } else if (f.ward) {
      if (!wards.includes(f.ward)) continue;
    }

    const parentYear = Number.isFinite(r.year) ? r.year : planYearOf(r.ngay);
    const kids = Array.isArray(r.children) ? r.children : [];
    const parentInYear = yearInRange(parentYear, range);
    const kidsInYear = ranged
      ? kids.filter((c) => yearInRange(planYearOf(c?.ngay), range))
      : kids;

    if (ranged && !parentInYear && !kidsInYear.length) continue;

    rows.push({
      ...r,
      _wards: wards,
      _year: parentYear,
      _loai: normalizeLoai(r.loai),
      _parentInYear: parentInYear,
      _kidsInYear: kidsInYear
    });

    for (const c of kidsInYear) {
      matchedChildren.push({
        ...c,
        _year: planYearOf(c?.ngay),
        _parentId: r.id,
        _parentLevel: r.level
      });
    }
  }

  return { rows, matchedChildren, filter: f, range, ranged };
}

function summarizeTimeline(rows, matchedChildren, ranged) {
  const byYear = new Map();
  const ensure = (y) => {
    if (!byYear.has(y)) {
      byYear.set(y, { year: y, QHC: 0, QHPK: 0, QHCT: 0, total: 0, dccb: 0, dinhChinh: 0 });
    }
    return byYear.get(y);
  };

  for (const r of rows) {
    if (ranged && !r._parentInYear) continue;
    if (!Number.isFinite(r._year)) continue;
    const slot = ensure(r._year);
    if (Object.prototype.hasOwnProperty.call(slot, r.level)) slot[r.level] += 1;
    slot.total += 1;
  }

  for (const c of matchedChildren) {
    if (!Number.isFinite(c._year)) continue;
    const slot = ensure(c._year);
    if (c.loaiDong === 'dinh_chinh') slot.dinhChinh += 1;
    else slot.dccb += 1;
  }

  return [...byYear.values()].sort((a, b) => a.year - b.year);
}

function summarizeAuthorities(rows) {
  const map = new Map();
  for (const r of rows) {
    const name = normalizeAuthority(r.coQuan);
    const slot = map.get(name) || { name, total: 0, QHC: 0, QHPK: 0, QHCT: 0 };
    slot.total += 1;
    if (Object.prototype.hasOwnProperty.call(slot, r.level)) slot[r.level] += 1;
    map.set(name, slot);
  }
  return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi'));
}

function summarizeByLoai(rows) {
  const map = new Map();
  for (const r of rows) {
    const label = r._loai || 'Chưa phân loại';
    const slot = map.get(label) || { label, count: 0, areaHa: 0 };
    slot.count += 1;
    const ha = rowAreaHa(r);
    if (ha != null) slot.areaHa += ha;
    map.set(label, slot);
  }
  const total = rows.length;
  return [...map.values()]
    .map((x) => ({ ...x, areaHa: round2(x.areaHa), pct: pctOf(x.count, total) ?? 0 }))
    .sort((a, b) => b.count - a.count);
}

function summarizeAges(rows, refYear, refDate = new Date()) {
  const buckets = AGE_BUCKET_DEFS.map((d) => ({
    key: d.key,
    label: d.label,
    overFive: d.overFive,
    count: 0,
    QHC: 0,
    QHPK: 0,
    QHCT: 0
  }));
  let overFiveCount = 0;
  let knownYearCount = 0;
  let knownDateCount = 0;
  let unknownDateCount = 0;
  const overFivePlans = [];

  const ref = refDate instanceof Date ? refDate : new Date(refDate);
  // Đồng bộ năm tham chiếu với ngày (ưu tiên ngày thật nếu gọi kèm refDate).
  const yearRef = Number.isFinite(refYear) ? refYear : ref.getFullYear();

  for (const r of rows) {
    let idx = 4;
    const overFiveFlag = isPlanOverFiveYears(r.ngay, ref);
    if (overFiveFlag == null) {
      unknownDateCount += 1;
    } else {
      knownDateCount += 1;
      if (overFiveFlag) {
        overFiveCount += 1;
        overFivePlans.push({
          id: r.id,
          maDoAn: r.maDoAn || '',
          name: r.name || r.fullName || '',
          level: r.level || '',
          year: Number.isFinite(r._year) ? r._year : planYearOf(r.ngay),
          ngay: r.ngay || ''
        });
      }
    }

    if (Number.isFinite(r._year)) {
      knownYearCount += 1;
      const age = Math.max(0, yearRef - r._year);
      if (age < 3) idx = 0;
      else if (age <= 5) idx = 1;
      else if (age <= 10) idx = 2;
      else idx = 3;
    }
    const b = buckets[idx];
    b.count += 1;
    if (Object.prototype.hasOwnProperty.call(b, r.level)) b[r.level] += 1;
  }

  overFivePlans.sort((a, b) => (a.year || 9999) - (b.year || 9999) || String(a.name).localeCompare(String(b.name), 'vi'));

  const total = rows.length;
  return {
    buckets: buckets.map((b) => ({ ...b, pct: pctOf(b.count, total) ?? 0 })),
    overFiveCount,
    knownYearCount,
    knownDateCount,
    unknownDateCount,
    overFivePct: pctOf(overFiveCount, knownDateCount),
    overFivePlans
  };
}

function summarizeTopDccb(rows, limit = 10) {
  return rows
    .map((r) => {
      const kids = r._kidsInYear || [];
      const soDccb = kids.filter((c) => c.loaiDong !== 'dinh_chinh').length;
      const soDinhChinh = kids.filter((c) => c.loaiDong === 'dinh_chinh').length;
      return {
        id: r.id,
        maDoAn: r.maDoAn || '',
        name: r.name || r.fullName || '',
        level: r.level || '',
        ward: r.ward || '',
        year: r._year,
        soDccb,
        soDinhChinh,
        totalChildren: soDccb + soDinhChinh,
        zoomKey: r.zoomKey || '',
        hieuLuc: r.hieuLuc !== false
      };
    })
    .filter((x) => x.totalChildren > 0)
    .sort((a, b) => b.totalChildren - a.totalChildren || b.soDccb - a.soDccb || a.name.localeCompare(b.name, 'vi'))
    .slice(0, limit);
}

function summarizeWards(rows) {
  const byWard = new Map(
    WARD_NAMES.map((name) => {
      const stat = DVHC_WARDS[name] || {};
      return [
        name,
        {
          name,
          short: name.replace(/^(Phường|Xã)\s+/i, ''),
          total: 0,
          QHC: 0,
          QHPK: 0,
          QHCT: 0,
          mapped: 0,
          areaHa: 0,
          pop: Number(stat.pop) || null,
          km2: Number(stat.km2) || null
        }
      ];
    })
  );

  let unassignedCount = 0;
  const unassignedByLevel = { QHC: 0, QHPK: 0, QHCT: 0 };

  for (const r of rows) {
    const wards = r._wards || [];
    if (!wards.length) {
      unassignedCount += 1;
      if (Object.prototype.hasOwnProperty.call(unassignedByLevel, r.level)) unassignedByLevel[r.level] += 1;
      continue;
    }
    const ha = rowAreaHa(r);
    const shareHa = ha != null ? ha / wards.length : 0;
    for (const w of wards) {
      const slot = byWard.get(w);
      if (!slot) continue;
      slot.total += 1;
      if (Object.prototype.hasOwnProperty.call(slot, r.level)) slot[r.level] += 1;
      if (r.hasBoundary) slot.mapped += 1;
      slot.areaHa += shareHa;
    }
  }

  const list = [...byWard.values()]
    .map((x) => ({ ...x, areaHa: round2(x.areaHa) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi'));

  return { wards: list, unassignedCount, unassignedByLevel };
}

function summarizeReconcileAndDocs(rows) {
  const reconcileKeys = ['du', 'thieu', 'chi_so_tay', 'chi_ban_do'];
  const recCounts = Object.fromEntries(reconcileKeys.map((k) => [k, 0]));
  const docLevels = Object.fromEntries(
    PLAN_LEVEL_LIST.map((lv) => [lv, { level: lv, total: 0, qd: 0, ql: 0, tm: 0, allThree: 0 }])
  );

  let mappedCount = 0;
  let withBoundaryCount = 0;
  let withLayersCount = 0;
  let qd = 0;
  let ql = 0;
  let tm = 0;
  let allThree = 0;

  for (const r of rows) {
    const st = r.status || '';
    if (Object.prototype.hasOwnProperty.call(recCounts, st)) recCounts[st] += 1;
    if (st === 'du' || st === 'thieu' || r.hasBoundary) mappedCount += 1;
    if (r.hasBoundary) withBoundaryCount += 1;
    if ((Number(r.layerCount) || 0) > 0) withLayersCount += 1;

    const hasQd = !!r.docsQd;
    const hasQl = !!r.docsQl;
    const hasTm = !!r.docsTm;
    const full = hasQd && hasQl && hasTm;
    if (hasQd) qd += 1;
    if (hasQl) ql += 1;
    if (hasTm) tm += 1;
    if (full) allThree += 1;

    if (docLevels[r.level]) {
      const m = docLevels[r.level];
      m.total += 1;
      if (hasQd) m.qd += 1;
      if (hasQl) m.ql += 1;
      if (hasTm) m.tm += 1;
      if (full) m.allThree += 1;
    }
  }

  const total = rows.length;
  const reconcile = reconcileKeys.map((key) => ({
    key,
    label: STATUS[key]?.label || key,
    count: recCounts[key],
    pct: pctOf(recCounts[key], total) ?? 0
  }));

  const docsMatrix = PLAN_LEVEL_LIST.map((lv) => {
    const m = docLevels[lv];
    return {
      ...m,
      qdPct: pctOf(m.qd, m.total) ?? 0,
      qlPct: pctOf(m.ql, m.total) ?? 0,
      tmPct: pctOf(m.tm, m.total) ?? 0,
      allThreePct: pctOf(m.allThree, m.total) ?? 0
    };
  });

  return {
    gis: {
      mappedCount,
      totalForRate: total,
      mappedRatePct: pctOf(mappedCount, total),
      withBoundaryCount,
      withLayersCount
    },
    docs: {
      qd,
      ql,
      tm,
      allThree,
      totalForRate: total,
      qdPct: pctOf(qd, total),
      qlPct: pctOf(ql, total),
      tmPct: pctOf(tm, total),
      allThreePct: pctOf(allThree, total)
    },
    reconcile,
    docsMatrix
  };
}

function summarizeQhpkCover(snapshotScopes, liveCover, filteredRows) {
  const scopes = Array.isArray(snapshotScopes) ? snapshotScopes : [];
  const liveByLabel = new Map(
    (Array.isArray(liveCover?.rows) ? liveCover.rows : []).map((r) => [r.label, r])
  );
  const activeQhpk = (filteredRows || []).filter((r) => r.level === 'QHPK');

  return scopes.map((s) => {
    const live = liveByLabel.get(s.label) || null;
    const totalHa = live && live.total > 0 ? round2(live.total / 10000) : s.totalHa;
    const coveredHa = live && live.covered != null ? round2(live.covered / 10000) : null;
    // Ưu tiên covered/total thô (không kẹp); fallback ratio nếu chỉ còn tỉ lệ.
    const ratioPct = live && live.covered != null && live.total > 0
      ? coverRatioPct(live.covered, live.total)
      : (live && live.ratio != null ? round1(live.ratio * 100) : null);
    const overlapNote = coverOverlapNote(ratioPct);

    let soTayFiltered = s.soTayQhpkCount ?? 0;
    if (Array.isArray(filteredRows)) {
      if (!s.units) {
        soTayFiltered = activeQhpk.length;
      } else {
        const want = new Set(s.units.map(bareName));
        soTayFiltered = activeQhpk.filter((r) =>
          (r._wards || []).some((w) => want.has(bareName(w)))
        ).length;
      }
    }

    return {
      id: s.id,
      group: s.group,
      label: s.label,
      depth: s.depth || 0,
      from614: !!s.from614,
      units: s.units || null,
      totalHa,
      coveredHa,
      ratioPct,
      overlapNote,
      exceeds100: !!overlapNote,
      gisProjects: live ? (live.projects ?? null) : null,
      soTayProjects: soTayFiltered,
      hasLiveRatio: ratioPct != null
    };
  });
}

function summarizeLinkedAxes({ qd108, qd3474, qd1372, dvhcCity, urbanizationHt2025 }) {
  const city = dvhcCity || DVHC_CITY;
  const soLieu = Array.isArray(qd108?.soLieu) ? qd108.soLieu : [];
  const findSl = (id) => soLieu.find((x) => x && x.id === id) || null;
  const popSl = findSl('dan-so');
  const urbSl = findSl('ty-le-do-thi-hoa');
  const landSl = findSl('dat-xay-dung');
  const mocVal = (sl, yr) => sl?.moc?.find((m) => m.nam === yr)?.giaTri ?? null;
  const mocObj = (sl, yr) => sl?.moc?.find((m) => m.nam === yr) || null;

  const urbanRoadmap = [
    {
      stage: 'Hiện trạng 2025',
      basis: 'QĐ 614/QĐ-UBND',
      pop: Number(city?.pop) || null,
      urbanPct: urbanizationHt2025?.pct != null ? round1(urbanizationHt2025.pct) : null,
      urbanPop: urbanizationHt2025?.urbanPop ?? null,
      builtHa: null,
      note: '21 phường + 10 đô thị loại V chuyển tiếp'
    },
    {
      stage: 'Mục tiêu 2030',
      basis: 'QĐ 756 & QĐ 108',
      pop: mocVal(popSl, 2030),
      urbanPct: mocVal(urbSl, 2030),
      urbanPop: null,
      builtHa: mocObj(landSl, 2030)?.giaTri ?? null,
      note: '22 phường (12 loại II, 10 loại III); phấn đấu Quảng Điền, A Lưới 2'
    },
    {
      stage: 'Định hướng 2045',
      basis: 'QĐ 108/QĐ-TTg',
      pop: mocVal(popSl, 2045),
      urbanPct: mocVal(urbSl, 2045),
      urbanPop: null,
      builtHa: mocObj(landSl, 2045)?.giaTri ?? null,
      note: 'Đô thị trực thuộc TW phát triển bền vững'
    },
    {
      stage: 'Tầm nhìn 2065',
      basis: 'QĐ 108/QĐ-TTg',
      pop: mocVal(popSl, 2065),
      urbanPct: null,
      urbanPop: null,
      builtHa: null,
      note: 'Dung nạp tối đa theo QĐ 108/QĐ-TTg'
    }
  ];

  const htktCeilings = (Array.isArray(qd108?.tran) ? qd108.tran : []).map((t) => ({
    key: t.nhom,
    label: HTKT_SECTOR_LABELS[t.nhom] || t.nhom,
    status: t.trangThai === 'da-dien' ? 'da-dien' : 'chua-du-du-lieu',
    value: t.trangThai === 'da-dien' ? t.giaTri : null,
    unit: t.donVi || '',
    metricName: t.tenChiTieu || '',
    year: t.nam || null,
    reason: t.lyDo || ''
  }));

  const rows3474 = Array.isArray(qd3474?.rows) ? qd3474.rows : [];
  const targetRows = rows3474.filter(
    (r) => r && /mục tiêu m² sàn tăng thêm/i.test(r.nhom_chi_tieu || '')
  );
  const totalRow = targetRows.find((r) => /tổng toàn thành phố/i.test(r.loai_nha_o || ''));
  const totalFloorM2 = parseNumberLoose(totalRow?.gia_tri);
  const housingTypes = targetRows
    .filter((r) => !/tổng toàn thành phố/i.test(r.loai_nha_o || ''))
    .map((r) => {
      const m2 = parseNumberLoose(r.gia_tri) || 0;
      return {
        label: r.loai_nha_o || '',
        m2,
        pct: pctOf(m2, totalFloorM2 || 0) ?? 0
      };
    })
    .sort((a, b) => b.m2 - a.m2);

  const rows1372 = Array.isArray(qd1372?.rows) ? qd1372.rows : [];
  const status1372 = { a: 0, b: 0, c: 0, other: 0 };
  for (const r of rows1372) {
    const st = String(r?.trang_thai || '').trim().toLowerCase();
    if (st === 'a' || st === 'b' || st === 'c') status1372[st] += 1;
    else status1372.other += 1;
  }

  return {
    urbanRoadmap,
    htktCeilings,
    housing3474: {
      totalFloorM2,
      types: housingTypes,
      source: qd3474?.nguon || ''
    },
    transition1372: {
      total: rows1372.length,
      byStatus: status1372,
      source: qd1372?.nguon || ''
    }
  };
}

function summarizeInvest(investItems) {
  const list = Array.isArray(investItems) ? investItems : [];
  const byGroup = new Map(
    INVEST_GROUPS.map((g) => {
      const spec = investScaleOf(g.id);
      return [
        g.id,
        {
          id: g.id,
          label: g.label,
          total: 0,
          withBoundary: 0,
          withoutBoundary: 0,
          areaHa: 0,
          areaCount: 0,
          scaleLabel: spec?.label || '',
          scaleUnit: spec?.unit || '',
          scaleSum: 0,
          scaleCount: 0
        }
      ];
    })
  );

  let withBoundary = 0;
  let totalAreaHa = 0;
  let areaWithValue = 0;

  for (const item of list) {
    if (!item) continue;
    const gid = normalizeInvestGroupId(item.dtGroup || item.level) || 'khac';
    const slot = byGroup.get(gid) || byGroup.get('khac');
    slot.total += 1;

    const hasB = !!item.hasBoundary;
    if (hasB) {
      withBoundary += 1;
      slot.withBoundary += 1;
    } else {
      slot.withoutBoundary += 1;
    }

    const ha = Number.isFinite(Number(item.areaHa)) && Number(item.areaHa) > 0
      ? Number(item.areaHa)
      : parseNumberLoose(item.areaText);
    if (ha != null && ha > 0 && ha < 1e6) {
      totalAreaHa += ha;
      areaWithValue += 1;
      slot.areaHa += ha;
      slot.areaCount += 1;
    }

    const scale = pickInvestScale({
      groupId: gid,
      sheet: item.sheet || null,
      title: item.title || item.name || '',
      kml: item.feature?.properties?.kml || item.kml || null
    });
    if (scale && scale.value != null && Number.isFinite(scale.value)) {
      slot.scaleSum += scale.value;
      slot.scaleCount += 1;
    }
  }

  const total = list.length;
  const groups = [...byGroup.values()].map((g) => ({
    ...g,
    areaHa: round2(g.areaHa),
    scaleSum: round2(g.scaleSum),
    boundaryPct: pctOf(g.withBoundary, g.total) ?? 0
  }));

  return {
    total,
    withBoundary,
    withoutBoundary: total - withBoundary,
    boundaryPct: pctOf(withBoundary, total),
    totalAreaHa: round2(totalAreaHa),
    areaWithValue,
    groups
  };
}

const XAHOI_TYPE_LABELS = {
  '1-CV': 'Công viên',
  '2-BDX': 'Bãi đỗ xe',
  '3-MN': 'Mầm non',
  '4-TH': 'Tiểu học',
  '5-THCS': 'THCS',
  '6-THPT': 'THPT',
  '7-YT': 'Y tế',
  '8-VH': 'Văn hóa',
  '9-TM': 'Chợ/TTTM',
  '10-PCCC': 'Trụ sở PCCC',
  '13-BUS': 'Trạm xe buýt',
  '11-NT': 'Nghĩa trang, nhà tang lễ',
  '12-CSD': 'Cơ sở chưa sử dụng'
};

const PLAN_CHANGE_KEYS = ['keep', 'new', 'expand', 'shrink', 'relocate', 'none'];
const PLAN_CHANGE_LABELS = {
  keep: 'Giữ nguyên',
  new: 'Quy hoạch mới',
  expand: 'Mở rộng',
  shrink: 'Thu hẹp',
  relocate: 'Di dời',
  none: 'Chưa phân loại'
};

const HTKT_LEVEL_KEYS = ['QHC25', 'QHC10', 'QHPK', 'QHCT', 'khac'];

function wardFilterName(filter) {
  const w = filter?.ward || '';
  if (!w || w === NO_WARD_FILTER) return '';
  return matchCatalogWard(w, WARD_NAMES) || w;
}

function pointWard(item) {
  return matchCatalogWard(item?.ward || item?.phuong || '', WARD_NAMES);
}

function pointMatchesWard(item, wardName) {
  if (!wardName) return true;
  return pointWard(item) === wardName;
}

function xaHoiTypeOf(item) {
  if (!item) return '';
  if (item.type === '6-THPT') return '6-THPT';
  if (item.type !== '4-TH') return item.type || '';
  const prefix = String(item.id || '').split('-')[0].toUpperCase();
  const name = String(item.name || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/Đ/g, 'D');
  return prefix === 'THPT' || name.includes('THPT') || name.includes('TRUNG HOC PHO THONG') ? '6-THPT' : '4-TH';
}

function canonHtktLevel(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'QHC25' || s === 'QHC' || s === '25000') return 'QHC25';
  if (s === 'QHC10' || s === '10000') return 'QHC10';
  if (s === 'QHPK' || s === '2000') return 'QHPK';
  if (s === 'QHCT' || s === '500') return 'QHCT';
  return 'khac';
}

function htktKindOf(layer) {
  const k = String(layer?.kind || layer?.status || '').toLowerCase();
  if (k === 'hien-trang' || k === 'ht') return 'hien-trang';
  if (k === 'quy-hoach' || k === 'qh') return 'quy-hoach';
  return '';
}

/** Trục A: ĐVHC, phân loại QĐ 614, đô thị 614/756. Lọc phường khi có. */
export function summarizeAxisA({
  dvhcWards = DVHC_WARDS,
  dvhcCity = DVHC_CITY,
  urbanizationHt2025 = null,
  filter = DASH_DEFAULT_FILTER
} = {}) {
  const wardName = wardFilterName(filter);
  const wardEntries = Object.entries(dvhcWards || {});
  const classOf = (name) => {
    const row = wardLevel614(name);
    if (!row) return 'xa';
    return row.level === 'II' ? 'II' : 'III';
  };

  const scoped = wardName
    ? wardEntries.filter(([name]) => matchCatalogWard(name, WARD_NAMES) === wardName || bareName(name) === bareName(wardName))
    : wardEntries;

  const classCounts = { II: 0, III: 0, xa: 0 };
  const wards = scoped.map(([name, row]) => {
    const cls = classOf(name);
    classCounts[cls] += 1;
    return {
      name,
      pop: Number(row?.pop) || 0,
      km2: Number(row?.km2) || 0,
      cls,
      clsLabel: cls === 'xa' ? 'Xã' : `Phường loại ${cls}`
    };
  }).sort((a, b) => b.pop - a.pop || a.name.localeCompare(b.name, 'vi'));

  const urbansHt = (URBANS_614 || []).filter((u) => !u.city);
  const urbansQh = (URBANS_VISION || []).filter((u) => !u.city);
  const visionByPlan = new Map(urbansQh.map((u) => [u.id, u]));

  const urbanRows = urbansHt
    .filter((u) => {
      if (!wardName) return true;
      return (u.units || []).some((n) => bareName(n) === bareName(wardName));
    })
    .map((u) => {
      const qh = visionByPlan.get(u.plan) || visionByPlan.get(u.id) || null;
      const firstUnit = (u.units || [])[0] || '';
      return {
        id: u.id,
        name: u.name,
        clsHt: u.cls || '—',
        clsQh: qh?.cls || '—',
        units: (u.units || []).join(', '),
        scope: u.scope || '',
        ward: matchCatalogWard(firstUnit, WARD_NAMES) || firstUnit
      };
    });
  if (wardName && !urbanRows.length && wardLevel614(wardName)) {
    const city = (URBANS_614 || []).find((u) => u.city);
    if (city) {
      urbanRows.push({
        id: city.id,
        name: city.name,
        clsHt: city.cls || '—',
        clsQh: '—',
        units: city.scope || 'Toàn thành phố',
        scope: city.scope || '',
        ward: wardName
      });
    }
  }

  const pop = wardName
    ? (wards[0]?.pop ?? null)
    : (Number(dvhcCity?.pop) || wardEntries.reduce((s, [, r]) => s + (Number(r?.pop) || 0), 0));
  const km2 = wardName
    ? (wards[0]?.km2 ?? null)
    : (Number(dvhcCity?.km2) || round2(wardEntries.reduce((s, [, r]) => s + (Number(r?.km2) || 0), 0)));

  return {
    ready: wardEntries.length > 0,
    wardCount: wardName ? wards.length : wardEntries.length,
    pop,
    km2,
    urbanPct: wardName ? null : (urbanizationHt2025?.pct != null ? round1(urbanizationHt2025.pct) : null),
    urbanPop: wardName ? null : (urbanizationHt2025?.urbanPop ?? null),
    urbansHt: wardName ? urbanRows.length : urbansHt.length,
    urbansQh: wardName
      ? urbansQh.filter((u) => (u.units || []).some((n) => bareName(n) === bareName(wardName))).length
      : urbansQh.length,
    classCounts,
    classSlices: [
      { key: 'II', label: 'Phường loại II', count: classCounts.II },
      { key: 'III', label: 'Phường loại III', count: classCounts.III },
      { key: 'xa', label: 'Xã', count: classCounts.xa }
    ],
    wards,
    urbanRows,
    wards614Count: WARDS_614.length
  };
}

/** Trục C: lớp HTKT theo ngành (catalog hoặc snapshot). Không đọc GeoJSON. */
export function summarizeAxisC({
  htLayers = null,
  snapshot = null,
  htktCeilings = [],
  congSuat = null,
  qhpkHookNote = '',
  filter = DASH_DEFAULT_FILTER
} = {}) {
  const sectorIds = new Set(SECTORS.map((s) => s.id));
  const live = Array.isArray(htLayers) && htLayers.length
    ? htLayers.filter((l) => l && !l.base && sectorIds.has(l.sector))
    : null;

  let sectors;
  let totalLayers = 0;
  let ht = 0;
  let qh = 0;
  let source = 'none';

  if (live?.length) {
    source = 'catalog';
    const by = new Map(SECTORS.map((s) => [s.id, {
      key: s.id,
      label: s.label,
      total: 0,
      ht: 0,
      qh: 0,
      byLevel: { QHC25: 0, QHC10: 0, QHPK: 0, QHCT: 0, khac: 0 }
    }]));
    for (const layer of live) {
      const slot = by.get(layer.sector);
      if (!slot) continue;
      slot.total += 1;
      totalLayers += 1;
      const kind = htktKindOf(layer);
      if (kind === 'hien-trang') { slot.ht += 1; ht += 1; }
      else if (kind === 'quy-hoach') { slot.qh += 1; qh += 1; }
      const lv = canonHtktLevel(layer.level);
      slot.byLevel[lv] += 1;
    }
    sectors = [...by.values()];
  } else if (snapshot?.chuyenNganh?.sectors?.length) {
    source = 'snapshot';
    sectors = SECTORS.map((s) => {
      const hit = snapshot.chuyenNganh.sectors.find((x) => x.key === s.id) || {};
      const total = Number(hit.total) || 0;
      const htN = Number(hit.byStatus?.['hien-trang']) || 0;
      const qhN = Number(hit.byStatus?.['quy-hoach']) || 0;
      totalLayers += total;
      ht += htN;
      qh += qhN;
      return {
        key: s.id,
        label: s.label,
        total,
        ht: htN,
        qh: qhN,
        byLevel: {
          QHC25: 0,
          QHC10: Number(hit.byLevel?.QHC) || 0,
          QHPK: Number(hit.byLevel?.QHPK) || 0,
          QHCT: Number(hit.byLevel?.QHCT) || 0,
          khac: 0
        }
      };
    });
  } else {
    sectors = SECTORS.map((s) => ({
      key: s.id, label: s.label, total: 0, ht: 0, qh: 0,
      byLevel: { QHC25: 0, QHC10: 0, QHPK: 0, QHCT: 0, khac: 0 }
    }));
  }

  const ceilings = Array.isArray(htktCeilings) ? htktCeilings : [];
  const setCeilings = ceilings.filter((t) => t.status === 'da-dien').length;
  const congRows = Array.isArray(congSuat?.rows) ? congSuat.rows : [];
  const congFilled = congRows.filter((r) => r && r.giaTri != null && Number.isFinite(Number(r.giaTri))).length;
  const qhpkLayers = sectors.reduce((sum, s) => sum + (Number(s.byLevel?.QHPK) || 0), 0);

  return {
    ready: source !== 'none',
    source,
    totalLayers: source === 'none' ? null : totalLayers,
    ht: source === 'none' ? null : ht,
    qh: source === 'none' ? null : qh,
    sectorsWithLayers: source === 'none' ? null : sectors.filter((s) => s.total > 0).length,
    sectors,
    ceilings,
    setCeilings,
    ceilingTotal: ceilings.length,
    congSuatFilled: congFilled,
    congSuatTotal: congRows.length,
    qhpkHookNote: qhpkLayers > 0
      ? ''
      : (qhpkHookNote || 'Chưa có lớp HTKT cấp QHPK. Không tự tổng hợp tuyến.'),
    wardNote: wardFilterName(filter)
      ? 'Lớp HTKT gắn theo thành phố / đô thị, không tách từng phường.'
      : ''
  };
}

/** Trục D: điểm HTXH đã duyệt / đề xuất / quy hoạch. Không tính heatmap. */
export function summarizeAxisD({
  htPoints = null,
  planPoints = null,
  filter = DASH_DEFAULT_FILTER
} = {}) {
  if (!Array.isArray(htPoints)) {
    return {
      ready: false,
      approved: null,
      pending: null,
      planCount: null,
      typesWithData: null,
      types: [],
      wards: [],
      htCount: null,
      qhCount: null,
      planChange: PLAN_CHANGE_KEYS.map((k) => ({ key: k, label: PLAN_CHANGE_LABELS[k], count: 0 }))
    };
  }

  const wardName = wardFilterName(filter);
  const typeIds = Object.keys(XAHOI_TYPE_LABELS);
  const htScoped = htPoints.filter((it) => typeIds.includes(xaHoiTypeOf(it)) && pointMatchesWard(it, wardName));
  const approved = htScoped.filter((it) => isApproved(it.status)).length;
  const pending = htScoped.length - approved;

  const planSrc = Array.isArray(planPoints) ? planPoints : [];
  const planScoped = planSrc.filter((it) => typeIds.includes(xaHoiTypeOf(it)) && pointMatchesWard(it, wardName));

  const typeMap = new Map(typeIds.map((id) => [id, {
    id, label: XAHOI_TYPE_LABELS[id], approved: 0, pending: 0, plan: 0, total: 0
  }]));
  for (const it of htScoped) {
    const slot = typeMap.get(xaHoiTypeOf(it));
    if (!slot) continue;
    slot.total += 1;
    if (isApproved(it.status)) slot.approved += 1;
    else slot.pending += 1;
  }
  for (const it of planScoped) {
    const slot = typeMap.get(xaHoiTypeOf(it));
    if (slot) slot.plan += 1;
  }
  const types = [...typeMap.values()].filter((t) => t.total > 0 || t.plan > 0);

  const wardMap = new Map(WARD_NAMES.map((name) => [name, { name, approved: 0, pending: 0, total: 0 }]));
  for (const it of htScoped) {
    const w = pointWard(it);
    const slot = w ? wardMap.get(w) : null;
    if (!slot) continue;
    slot.total += 1;
    if (isApproved(it.status)) slot.approved += 1;
    else slot.pending += 1;
  }
  let wards = [...wardMap.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'vi'));
  if (wardName) wards = wards.filter((w) => w.name === wardName);

  const changeCounts = Object.fromEntries(PLAN_CHANGE_KEYS.map((k) => [k, 0]));
  for (const it of htScoped) {
    const k = PLAN_CHANGE_KEYS.includes(it.planChange) ? it.planChange : 'none';
    changeCounts[k] += 1;
  }

  return {
    ready: true,
    approved,
    pending,
    planCount: planScoped.length,
    typesWithData: types.length,
    types,
    wards,
    htCount: htScoped.length,
    qhCount: planScoped.length,
    planChange: PLAN_CHANGE_KEYS.map((k) => ({ key: k, label: PLAN_CHANGE_LABELS[k], count: changeCounts[k] }))
  };
}

/** Trục E: công trình Pháp QĐ 1152 + quy chế TP. Không tải PDF/ảnh. */
export function summarizeAxisE({
  archItems = null,
  quyChe = null,
  quyChePhamVi = null,
  filter = DASH_DEFAULT_FILTER
} = {}) {
  if (!Array.isArray(archItems)) {
    return {
      ready: false,
      total: null,
      groupA: null,
      groupB: null,
      wardCount: null,
      quyCheCount: null,
      phamViCount: null,
      groups: [],
      wards: [],
      rows: []
    };
  }

  const wardName = wardFilterName(filter);
  const scoped = archItems.filter((it) => pointMatchesWard({ phuong: it.phuong, ward: it.phuong }, wardName));
  const groupA = scoped.filter((it) => it.nhom === 'A').length;
  const groupB = scoped.filter((it) => it.nhom === 'B').length;
  const wardSet = new Set(scoped.map((it) => pointWard({ ward: it.phuong })).filter(Boolean));

  const wardMap = new Map();
  for (const it of scoped) {
    const name = pointWard({ ward: it.phuong }) || it.phuong || 'Chưa gán';
    wardMap.set(name, (wardMap.get(name) || 0) + 1);
  }
  const wards = [...wardMap.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'vi'));

  const quyCheCount = Array.isArray(quyChe?.items) ? quyChe.items.length : (quyChe ? 0 : null);
  const phamViCount = Array.isArray(quyChePhamVi?.items) ? quyChePhamVi.items.length : (quyChePhamVi ? 0 : null);

  return {
    ready: true,
    total: scoped.length,
    groupA,
    groupB,
    wardCount: wardSet.size,
    quyCheCount,
    phamViCount,
    groups: [
      { key: 'A', label: 'A. Cơ quan nhà nước', count: groupA },
      { key: 'B', label: 'B. Tổ chức', count: groupB }
    ],
    wards,
    rows: scoped.map((it) => ({
      id: it.id,
      ten: it.ten || '',
      nhom: it.nhom || '',
      phuong: it.phuong || '',
      chatLuong: it.chatLuong || '',
      xepHang: it.xepHang || '—',
      namXayDung: it.namXayDung || ''
    }))
  };
}

/**
 * Tổng hợp đầy đủ 6 khối chỉ tiêu cho Dashboard.
 */
export function computeDashboardMetrics({
  planRows = [],
  investItems = [],
  snapshot = null,
  qd108 = null,
  qd3474 = null,
  qd1372 = null,
  dvhcCity = DVHC_CITY,
  urbanizationHt2025 = null,
  qhpkCoverLive = null,
  htLayers = null,
  htPoints = null,
  planPoints = null,
  archItems = null,
  quyChe = null,
  quyChePhamVi = null,
  congSuat = null,
  qhpkHookNote = '',
  filter = DASH_DEFAULT_FILTER,
  refYear = new Date().getFullYear(),
  refDate = null
} = {}) {
  const allPlans = Array.isArray(planRows) ? planRows : [];
  const activeRawPlans = allPlans.filter((r) => r && r.hieuLuc !== false).length;
  const expiredRawPlans = allPlans.length - activeRawPlans;
  const ageRefDate = refDate instanceof Date ? refDate : new Date();

  const filtered = filterDashboardPlans(allPlans, filter);
  const { rows, matchedChildren, ranged } = filtered;

  // Khối 1: KPI
  const byLevel = { QHC: 0, QHPK: 0, QHCT: 0 };
  let totalAreaHa = 0;
  let areaWithValue = 0;
  let plansWithAdjust = 0;
  let dccb = 0;
  let dinhChinh = 0;

  for (const r of rows) {
    if (Object.prototype.hasOwnProperty.call(byLevel, r.level)) byLevel[r.level] += 1;
    const ha = rowAreaHa(r);
    if (ha != null) {
      totalAreaHa += ha;
      areaWithValue += 1;
    }
    if ((r._kidsInYear || []).length > 0) plansWithAdjust += 1;
  }
  for (const c of matchedChildren) {
    if (c.loaiDong === 'dinh_chinh') dinhChinh += 1;
    else dccb += 1;
  }

  const qualityPart = summarizeReconcileAndDocs(rows);
  const linked = summarizeLinkedAxes({ qd108, qd3474, qd1372, dvhcCity, urbanizationHt2025 });
  const invest = summarizeInvest(investItems);
  const wardPart = summarizeWards(rows);
  const axisA = summarizeAxisA({ dvhcCity, urbanizationHt2025, filter });
  const axisC = summarizeAxisC({
    htLayers, snapshot, htktCeilings: linked.htktCeilings, congSuat, qhpkHookNote, filter
  });
  const axisD = summarizeAxisD({ htPoints, planPoints, filter });
  const axisE = summarizeAxisE({ archItems, quyChe, quyChePhamVi, filter });

  const qd108Pop2030 = linked.urbanRoadmap[1]?.pop ?? null;
  const qd108Pop2045 = linked.urbanRoadmap[2]?.pop ?? null;

  return {
    meta: {
      filter: filtered.filter,
      refYear,
      totalRawPlans: allPlans.length,
      activeRawPlans,
      expiredRawPlans,
      yearOptions: catalogYearOptions(allPlans),
      loaiOptions: PLAN_LOAI_LIST.slice(),
      wardOptions: WARD_NAMES.slice(),
      snapshotGeneratedAt: snapshot?.generatedAt || null
    },
    kpi: {
      plans: {
        total: rows.length,
        byLevel,
        activeCount: rows.filter((r) => r.hieuLuc !== false).length,
        expiredCount: rows.filter((r) => r.hieuLuc === false).length
      },
      adjustments: {
        total: dccb + dinhChinh,
        dccb,
        dinhChinh,
        plansWithAdjust,
        adjustedRatePct: pctOf(plansWithAdjust, rows.length)
      },
      scale: {
        totalAreaHa: round2(totalAreaHa),
        areaWithValue,
        areaTotal: rows.length,
        cityPop: Number(dvhcCity?.pop) || null,
        cityKm2: Number(dvhcCity?.km2) || null,
        qd108Pop2030,
        qd108Pop2045
      },
      gis: qualityPart.gis,
      docs: qualityPart.docs,
      invest: {
        total: invest.total,
        withBoundary: invest.withBoundary,
        boundaryPct: invest.boundaryPct,
        totalAreaHa: invest.totalAreaHa,
        areaWithValue: invest.areaWithValue
      }
    },
    progress: {
      timeline: summarizeTimeline(rows, matchedChildren, ranged),
      authorities: summarizeAuthorities(rows),
      byLoai: summarizeByLoai(rows),
      age: summarizeAges(rows, refYear, ageRefDate),
      topDccb: summarizeTopDccb(rows, 10)
    },
    spatial: {
      wards: wardPart.wards,
      unassignedCount: wardPart.unassignedCount,
      unassignedByLevel: wardPart.unassignedByLevel,
      qhpkCover: summarizeQhpkCover(snapshot?.qhpkScopes, qhpkCoverLive, rows),
      landUse: snapshot?.landUse || null
    },
    quality: {
      reconcile: qualityPart.reconcile,
      docsMatrix: qualityPart.docsMatrix,
      chuyenNganh: snapshot?.chuyenNganh || null
    },
    linked,
    invest,
    axisA,
    axisC,
    axisD,
    axisE,
    overview: {
      A: { label: 'A. Đô thị', value: axisA.urbanPct, unit: '% đô thị hóa', sub: axisA.pop != null ? `${axisA.wardCount} ĐVHC · ${Number(axisA.pop).toLocaleString('vi-VN')} người` : '—' },
      B: { label: 'B. Quy hoạch', value: rows.length, unit: 'đồ án', sub: `QHC ${byLevel.QHC} · QHPK ${byLevel.QHPK} · QHCT ${byLevel.QHCT}` },
      C: { label: 'C. HTKT', value: axisC.totalLayers, unit: 'lớp', sub: axisC.ready ? `${axisC.sectorsWithLayers} ngành có lớp` : 'Chưa nạp catalog' },
      D: { label: 'D. HTXH', value: axisD.approved, unit: 'điểm đã duyệt', sub: axisD.ready ? `Đề xuất ${axisD.pending} · QH ${axisD.planCount}` : 'Chưa nạp điểm' },
      E: { label: 'E. Kiến trúc', value: axisE.total, unit: 'công trình', sub: axisE.ready ? `Nhóm A ${axisE.groupA} · B ${axisE.groupB}` : 'Chưa nạp danh mục' },
      F: { label: 'F. Đầu tư', value: invest.total, unit: 'dự án', sub: invest.total > 0 ? `Có ranh ${invest.withBoundary}` : 'Chưa nạp danh mục F' }
    }
  };
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Xuất báo cáo tóm tắt Dashboard ra CSV (có UTF-8 BOM để mở Excel không lỗi dấu). */
export function buildDashboardCsv(metrics) {
  if (!metrics) return '';
  const lines = [];
  const push = (...cols) => lines.push(cols.map(csvCell).join(','));

  const f = metrics.meta?.filter || {};
  push('BÁO CÁO THỐNG KÊ HẠ TẦNG VÀ QUY HOẠCH TP. HUẾ');
  push('Hiệu lực', f.validity || 'active', 'Địa bàn', f.ward || 'Toàn thành phố', 'Cấp', f.level || 'Tất cả', 'Loại', f.loai || 'Tất cả', 'Năm', `${f.yearFrom || ''}..${f.yearTo || ''}`);
  push('');

  push('I. CHỈ SỐ TỔNG QUAN (KPI)');
  push('Chỉ tiêu', 'Giá trị', 'Chi tiết');
  const k = metrics.kpi;
  push('Tổng đồ án quy hoạch', k.plans.total, `QHC: ${k.plans.byLevel.QHC} | QHPK: ${k.plans.byLevel.QHPK} | QHCT: ${k.plans.byLevel.QHCT}`);
  push('Điều chỉnh cục bộ & đính chính', k.adjustments.total, `ĐCCB: ${k.adjustments.dccb} | Đính chính: ${k.adjustments.dinhChinh} | Đồ án đã điều chỉnh: ${k.adjustments.plansWithAdjust} (${k.adjustments.adjustedRatePct ?? '—'}%)`);
  push('Tổng diện tích lập QH (ha)', k.scale.totalAreaHa, `${k.scale.areaWithValue}/${k.scale.areaTotal} đồ án có số`);
  push('Tỷ lệ số hóa bản đồ GIS (%)', k.gis.mappedRatePct ?? '—', `${k.gis.mappedCount}/${k.gis.totalForRate} đồ án ghép ranh`);
  push('Hồ sơ pháp lý đủ 3 bộ QĐ/QL/TM (%)', k.docs.allThreePct ?? '—', `QĐ: ${k.docs.qd} | QL: ${k.docs.ql} | TM: ${k.docs.tm} | Đủ 3: ${k.docs.allThree}`);
  push('Dự án đầu tư liên kết (Trục F)', k.invest.total, `Có ranh: ${k.invest.withBoundary} (${k.invest.boundaryPct ?? '—'}%) | Diện tích: ${k.invest.totalAreaHa} ha`);
  push('');

  push('II. TIẾN ĐỘ THEO NĂM');
  push('Năm', 'QHC', 'QHPK', 'QHCT', 'Tổng đồ án gốc', 'ĐCCB', 'Đính chính');
  for (const r of metrics.progress.timeline) {
    push(r.year, r.QHC, r.QHPK, r.QHCT, r.total, r.dccb, r.dinhChinh);
  }
  push('');

  push('III. PHÂN BỐ THEO 40 PHƯỜNG/XÃ');
  push('Phường / xã', 'Tổng', 'QHC', 'QHPK', 'QHCT', 'Đã ghép ranh', 'Diện tích phân bổ (ha)', 'Dân số 2025');
  for (const w of metrics.spatial.wards) {
    push(w.name, w.total, w.QHC, w.QHPK, w.QHCT, w.mapped, w.areaHa, w.pop ?? '');
  }
  push('Chưa gán phường', metrics.spatial.unassignedCount, metrics.spatial.unassignedByLevel.QHC, metrics.spatial.unassignedByLevel.QHPK, metrics.spatial.unassignedByLevel.QHCT, '', '', '');
  push('');

  push('IV. MA TRẬN VĂN BẢN QĐ / QL / TM THEO CẤP');
  push('Cấp', 'Tổng', 'Có QĐ', '% QĐ', 'Có QL', '% QL', 'Có TM', '% TM', 'Đủ 3 bộ', '% Đủ 3');
  for (const m of metrics.quality.docsMatrix) {
    push(m.level, m.total, m.qd, m.qdPct, m.ql, m.qlPct, m.tm, m.tmPct, m.allThree, m.allThreePct);
  }
  push('');

  if (metrics.quality.chuyenNganh?.sectors?.length) {
    push('V. LỚP DỮ LIỆU CHUYÊN NGÀNH GIS (8 NGÀNH)');
    push('Ngành', 'Tổng lớp', 'QHC', 'QHPK', 'QHCT', 'Quy hoạch', 'Hiện trạng', 'Số đồ án');
    for (const s of metrics.quality.chuyenNganh.sectors) {
      push(s.label, s.total, s.byLevel.QHC, s.byLevel.QHPK, s.byLevel.QHCT, s.byStatus['quy-hoach'], s.byStatus['hien-trang'], s.schemeCount);
    }
    push('');
  }

  push('VI. DỰ ÁN ĐẦU TƯ THEO 20 NHÓM (TRỤC F)');
  push('Nhóm', 'Tổng dự án', 'Có ranh', 'Chưa ranh', 'Diện tích (ha)', 'Chỉ tiêu quy mô');
  for (const g of metrics.invest.groups) {
    const scaleText = g.scaleCount > 0 ? `${g.scaleSum} ${g.scaleUnit} (${g.scaleCount} DA)` : '';
    push(g.label, g.total, g.withBoundary, g.withoutBoundary, g.areaHa, scaleText);
  }
  push('');

  const a = metrics.axisA;
  if (a) {
    push('VII. HỆ THỐNG ĐÔ THỊ (TRỤC A)');
    push('Chỉ tiêu', 'Giá trị');
    push('Số ĐVHC', a.wardCount);
    push('Dân số', a.pop ?? '—');
    push('Diện tích (km2)', a.km2 ?? '—');
    push('Tỷ lệ đô thị hóa 2025 (%)', a.urbanPct ?? '—');
    push('Đô thị QĐ 614', a.urbansHt);
    push('Đô thị QĐ 756', a.urbansQh);
    push('Phường loại II', a.classCounts?.II ?? '');
    push('Phường loại III', a.classCounts?.III ?? '');
    push('Xã', a.classCounts?.xa ?? '');
    push('');
    push('Đô thị', 'Loại HT (614)', 'Loại QH (756)', 'Phường / xã');
    for (const u of a.urbanRows || []) push(u.name, u.clsHt, u.clsQh, u.units);
    push('');
  }

  const c = metrics.axisC;
  if (c) {
    push('VIII. HẠ TẦNG KỸ THUẬT (TRỤC C)');
    push('Ngành', 'Tổng lớp', 'Hiện trạng', 'Quy hoạch', 'QHC25', 'QHC10', 'QHPK', 'QHCT');
    for (const s of c.sectors || []) {
      push(s.label, s.total, s.ht, s.qh, s.byLevel?.QHC25 ?? 0, s.byLevel?.QHC10 ?? 0, s.byLevel?.QHPK ?? 0, s.byLevel?.QHCT ?? 0);
    }
    push('Trần QĐ 108 đã chốt', c.setCeilings, `/${c.ceilingTotal}`);
    if (c.qhpkHookNote) push('Ghi chú QHPK', c.qhpkHookNote);
    push('');
  }

  const d = metrics.axisD;
  if (d) {
    push('IX. HẠ TẦNG XÃ HỘI (TRỤC D)');
    push('Đã duyệt', d.approved ?? '—', 'Đề xuất', d.pending ?? '—', 'Quy hoạch', d.planCount ?? '—');
    push('Loại', 'Đã duyệt', 'Đề xuất', 'Quy hoạch', 'Tổng HT');
    for (const t of d.types || []) push(t.label, t.approved, t.pending, t.plan, t.total);
    push('');
  }

  const e = metrics.axisE;
  if (e) {
    push('X. QUẢN LÝ KIẾN TRÚC (TRỤC E)');
    push('Công trình', e.total ?? '—', 'Nhóm A', e.groupA ?? '—', 'Nhóm B', e.groupB ?? '—');
    push('Quy chế', e.quyCheCount ?? '—', 'Vùng phạm vi', e.phamViCount ?? '—');
    push('Công trình', 'Nhóm', 'Phường / xã', 'Xếp hạng');
    for (const r of e.rows || []) push(r.ten, r.nhom, r.phuong, r.xepHang);
  }

  return '\uFEFF' + lines.join('\r\n');
}
