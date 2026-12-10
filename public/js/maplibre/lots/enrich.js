/**
 * Bổ sung chỉ tiêu lô MapLibre từ nguồn Leaflet đang dùng (lazy, lúc chọn lô).
 * Tile qhpk_2000 có mat_do_xd/tang_cao/he_so_sd khi nguồn DXF có plan;
 * lô INFRA (vd YT.A-01 → YT-108) lấy TangCao/MatDoXD/HeSoSDD từ điểm Sheet (facility).
 */

import { state } from '../../state.js';
import { schemeBySlug } from '../../qhpkTiles.js';
import { ensureCachedLot } from '../../projectFiles.js';
import { QHC2045 } from '../../qhc2045.js';
import { planMetricsFromProps, rawLotIdFromProps } from './area.js';
import { lotPickLevel } from './pick.js';

export { rawLotIdFromProps };

function pickPlan(...sources) {
  const out = {};
  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;
    const from = planMetricsFromProps(src);
    if (!from) continue;
    if (from.coverage != null) out.coverage = from.coverage;
    if (from.floors != null) out.floors = from.floors;
    if (from.far != null) out.far = from.far;
  }
  return Object.keys(out).length ? out : null;
}

function infraListsReady() {
  return !!(
    (Array.isArray(state.rawDataList) && state.rawDataList.length)
    || (Array.isArray(state.planDataList) && state.planDataList.length)
  );
}

/** Chờ loadInfraForGl (axesUi) — click lô có thể tới trước khi Sheet sẵn. */
function waitInfraLists(ms = 12000) {
  if (infraListsReady()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t);
      document.removeEventListener('infra:ready', done);
      resolve();
    };
    const t = setTimeout(done, ms);
    document.addEventListener('infra:ready', done);
  });
}

/** Điểm HT/QH đã nạp (gcsService gắn .plan từ cột Sheet). */
export function findFacilityByLotId(rawId) {
  const sid = String(rawId || '').trim();
  if (!sid) return null;
  const lists = [state.planDataList, state.rawDataList];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    const hit = list.find((p) => p && String(p.id) === sid);
    if (hit) return hit;
  }
  return null;
}

/** tenQH catalog (cùng khóa Leaflet / sổ tay / dân số); không dùng tên rút PROTO_PLANS. */
export function catalogTenQHForSlug(slug, fallbackName = '') {
  const id = String(slug || '').trim();
  const tip = String(fallbackName || '').trim();
  const cat = state.projectCatalog || [];
  if (id) {
    const bySlug = cat.find((p) => p && String(p.slug || '') === id);
    if (bySlug?.tenQH) return bySlug.tenQH;
  }
  if (tip) {
    const byName = cat.find((p) => p && p.tenQH === tip);
    if (byName?.tenQH) return byName.tenQH;
  }
  const row = id ? schemeBySlug(id) : null;
  if (row?.name) {
    const hit = cat.find((p) => p && p.tenQH === row.name);
    return hit?.tenQH || row.name;
  }
  return tip || '';
}

/**
 * Tên đồ án để mở #projectBrief khi chọn lô (parity Leaflet: brief phía trên thẻ lô).
 * QH756: Leaflet không mở brief khi bấm lô tỉnh → trả ''.
 * QHC 1/25.000: brief tĩnh QHC2045.
 */
export function projectNameForFeat(feat, plans = []) {
  const props = feat?.properties || {};
  const level = lotPickLevel(feat, plans);
  if (level === 'qh756') return '';
  if (level === 'qhc25') return QHC2045.short || 'QHC đô thị TT Huế 2045';
  const slug = String(props.ma_do_an || props.s || '').trim();
  const tip = String(props.ten_do_an || props.tenDoAn || props.tenQH || '').trim();
  if (slug) {
    const fromPlans = (plans || []).find((p) => p.slug === slug);
    return catalogTenQHForSlug(slug, tip || fromPlans?.name || '');
  }
  return tip;
}

/**
 * Chỉ tiêu: tile → facility Sheet → parcel cache (su-dung-dat).
 * Không tải file nếu tile/facility đã đủ.
 */
export async function enrichLotMetrics(feat, plans = []) {
  const props = feat?.properties || {};
  const fromTile = planMetricsFromProps(props);
  if (fromTile?.coverage != null && fromTile?.floors != null && fromTile?.far != null) {
    return { plan: fromTile, facility: null, source: 'tile' };
  }

  const rawId = rawLotIdFromProps(props);
  if (!infraListsReady()) await waitInfraLists();

  const facility = findFacilityByLotId(rawId);
  const fromFacility = pickPlan(facility?.plan, facility);
  let plan = pickPlan(fromTile, fromFacility);
  if (plan?.coverage != null && plan?.floors != null && plan?.far != null) {
    return { plan, facility, source: facility ? 'facility' : 'tile' };
  }

  const tenQH = projectNameForFeat(feat, plans);
  if (!tenQH || !rawId) {
    return { plan: plan || fromTile, facility, source: plan ? 'partial' : 'none' };
  }

  let cached = null;
  try {
    cached = await ensureCachedLot(tenQH, rawId);
  } catch {
    cached = null;
  }
  plan = pickPlan(plan, cached?.plan, cached);
  return {
    plan: plan || fromTile || null,
    facility: facility || null,
    cached,
    source: cached?.plan ? 'parcel' : (facility ? 'facility' : (fromTile ? 'tile' : 'none'))
  };
}
