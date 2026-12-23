/**
 * Lớp «Ranh quy hoạch» (MapLibre) — một nơi điều khiển mọi nét ranh đồ án QHC / QHPK / QHCT.
 *
 * Nét ranh CHỈ vẽ từ LineString dựng sẵn từ polygon đầy đủ (catalog boundary / khung QHC),
 * nguồn GeoJSON — không bao giờ stroke polygon đã bị cắt theo ô vector/PMTiles
 * (PMTiles ranh_do_an chỉ còn là lớp fill opacity 0 để bắt click, không có line).
 *
 * Trạng thái: groups[cap] (mặc định BẬT nhóm của tab đang mở — khớp tick «Ranh giới quy hoạch»
 * trong cây đồ án + storageSchema «mỗi lần mở hiện đủ ranh»). Chú giải tách theo tab.
 * Ranh từng đồ án: tick cha (paintInfo.isSchemeVisible) ∩ tick lớp ranh-gioi.
 */
import { state } from '../state.js';
import { allSchemeCatalog } from './planCatalog.js';
import { RANH_QH_KEY, projectLayerWanted, ranhSlugIsHidden } from './schemeLotsToggle.js';

export const RANH_CAPS = ['qhc', 'qhpk', 'qhct'];

/** Lớp GeoJSON ranh theo nhóm (id giữ tương thích probe/test cũ). line = nét LineString; fill = bắt click (opacity 0). */
export const RANH_CAP_LAYERS = {
  qhc: {
    line: 'axis-qhc10-catalog-ranh-line',
    fill: 'axis-qhc10-catalog-ranh-fill',
    label: 'axis-qhc10-catalog-ranh-label'
  },
  qhpk: { line: 'axis-qhpk-catalog-ranh-line' },
  qhct: { line: 'axis-qhct-catalog-ranh-line', fill: 'axis-qhct-catalog-ranh-fill' }
};

export const RANH_CAP_LABELS = {
  qhc: 'Ranh QHC 1/10.000',
  qhpk: 'Ranh QHPK 1/2.000',
  qhct: 'Ranh QHCT 1/500'
};

const LEVEL_TO_CAP = { qhc10: 'qhc', qhpk: 'qhpk', qhct: 'qhct' };

const groups = { qhc: false, qhpk: false, qhct: false };
let axisActive = false;
let activeCap = null;
let lastBLevel = null;
let providers = {};
let runtime = {
  getMap: () => (typeof window !== 'undefined' ? window.__maplibreProto?.map || null : null),
  getInfo: () => (typeof window !== 'undefined' ? window.__maplibrePaintInfo || null : null)
};
let wired = false;
let applyQueued = false;

/** Pure export cho test: ranh tree + cha → có ẩn slug không. */
export { projectLayerWanted, ranhSlugIsHidden, RANH_QH_KEY };

/** Cấp trục B → khóa cap (qhc10 → qhc). */
export function ranhCapOfLevel(level) {
  return LEVEL_TO_CAP[level] || null;
}

export function isRanhAxisLevel(level) {
  return !!LEVEL_TO_CAP[level];
}

/** Một nhóm có đang hiện không (trục B + đúng tab của nhóm + nhóm bật). */
export function isRanhCapVisible(cap) {
  return !!(axisActive && cap === activeCap && groups[cap]);
}

export function getRanhState() {
  return {
    axisActive,
    activeCap,
    groups: { ...groups },
    visible: RANH_CAPS.filter(isRanhCapVisible)
  };
}

/** Biểu thức lọc ẩn ranh các đồ án đã bỏ tick ở panel trái. null = không lọc. */
export function ranhHiddenFilter(hiddenSlugs) {
  const list = [...new Set((hiddenSlugs || []).filter(Boolean).map(String))];
  if (!list.length) return null;
  return ['!', ['in', ['get', 'slug'], ['literal', list]]];
}

export function registerRanhRuntime(opts = {}) {
  runtime = { ...runtime, ...opts };
}

/** providers[cap] = () => Promise — dựng nguồn LineString cho nhóm (ensure*CatalogRanh). */
export function registerRanhProviders(map) {
  providers = { ...providers, ...map };
}

/** Ten_QH / name gắn slug — để đọc isLayerHidden(ranh-gioi). */
function tenQHForSlug(slug, rowName) {
  const s = String(slug || '').trim();
  if (!s) return String(rowName || '').trim();
  const cat = (state.projectCatalog || []).find((p) => p && (p.slug === s || p.catalogScheme === s));
  if (cat?.tenQH) return cat.tenQH;
  const rows = typeof window !== 'undefined' ? window.__qhProjectRows : null;
  if (Array.isArray(rows)) {
    const hit = rows.find((p) => p && (p.slug === s || p.name === s));
    if (hit?.name) return hit.name;
  }
  return String(rowName || s).trim();
}

function hiddenSlugs() {
  const info = runtime.getInfo?.();
  const out = [];
  for (const row of allSchemeCatalog()) {
    if (!row?.slug) continue;
    let parentOn = true;
    if (info?.isSchemeVisible) {
      try { parentOn = info.isSchemeVisible(row.slug) !== false; } catch { parentOn = true; }
    }
    const tenQH = tenQHForSlug(row.slug, row.name);
    // Đọc state trực tiếp (không import projectFiles — tránh kéo Leaflet vào pure Node test).
    const ranhOn = tenQH
      ? projectLayerWanted(state.hiddenProjectLayers, tenQH, RANH_QH_KEY)
      : true;
    if (ranhSlugIsHidden(parentOn, ranhOn)) out.push(row.slug);
  }
  return out;
}

function layerIdsOf(cap) {
  const d = RANH_CAP_LAYERS[cap] || {};
  return [d.line, d.fill, d.label].filter(Boolean);
}

function syncLegend() {
  if (typeof document === 'undefined') return;
  const box = document.getElementById('legendRanh');
  if (!box) return;
  box.hidden = !axisActive;
  for (const cap of RANH_CAPS) {
    const chk = document.getElementById('chk_ranh_' + cap);
    if (!chk) continue;
    chk.checked = isRanhCapVisible(cap);
    // Chú giải theo tab: chỉ hiện hàng của nhóm thuộc tab đang mở.
    const row = document.getElementById('legendRanhRow_' + cap) || chk.closest('label');
    if (row) row.hidden = !(axisActive && cap === activeCap);
  }
}

/**
 * Đồng bộ visibility + lọc đồ án ẩn lên mọi lớp ranh, rồi cập nhật ô chú giải.
 * Gọi lại bao nhiêu lần cũng được (idempotent).
 */
export function applyRanhVisibility() {
  const map = runtime.getMap?.();
  if (map?.getLayer) {
    const filter = ranhHiddenFilter(hiddenSlugs());
    for (const cap of RANH_CAPS) {
      const vis = isRanhCapVisible(cap) ? 'visible' : 'none';
      for (const id of layerIdsOf(cap)) {
        if (!map.getLayer(id)) continue;
        try {
          map.setLayoutProperty(id, 'visibility', vis);
          map.setFilter(id, filter);
        } catch { /* style đang đổi */ }
      }
    }
  }
  syncLegend();
}

/** Gộp nhiều lần gọi trong cùng tick (tick đồ án hàng loạt ở panel trái). */
export function queueRanhApply() {
  if (applyQueued) return;
  applyQueued = true;
  const run = () => {
    applyQueued = false;
    try { applyRanhVisibility(); } catch { /* */ }
  };
  if (typeof queueMicrotask === 'function') queueMicrotask(run);
  else Promise.resolve().then(run);
}

async function ensureData(caps) {
  await Promise.all(caps.map(async (cap) => {
    try { await providers[cap]?.(); } catch (err) { console.warn('[ranh-layer]', cap, err); }
  }));
  applyRanhVisibility();
}

/** Bật/tắt một nhóm. Lần đầu bật sẽ dựng dữ liệu LineString cho nhóm đó. */
export function setRanhGroup(cap, on) {
  if (!RANH_CAPS.includes(cap)) return Promise.resolve();
  // Chỉ nhóm của tab đang mở mới bật/tắt được từ chú giải.
  if (on && cap !== activeCap) return Promise.resolve();
  groups[cap] = !!on;
  applyRanhVisibility();
  return on ? ensureData([cap]) : Promise.resolve();
}


/**
 * Gọi khi đổi cấp ở droplist. Mở tab trục B (qhc10/qhpk/qhct) → mặc định BẬT ranh
 * đúng nhóm của tab (khớp tick «Ranh giới quy hoạch» + cold open).
 * Ra khỏi trục B → ẩn lớp (ô chú giải cũng ẩn).
 */
export function onRanhAxisLevel(level) {
  const isB = isRanhAxisLevel(level);
  const nextCap = isB ? ranhCapOfLevel(level) : null;
  if (isB && level !== lastBLevel) {
    for (const cap of RANH_CAPS) groups[cap] = cap === nextCap;
  }
  lastBLevel = isB ? level : null;
  axisActive = isB;
  activeCap = nextCap;
  applyRanhVisibility();
  if (isB && nextCap && groups[nextCap]) return ensureData([nextCap]);
  return Promise.resolve();
}

/** Nối ô chú giải «Ranh quy hoạch» (idempotent). */
export function wireRanhLegend() {
  if (wired || typeof document === 'undefined') return;
  const box = document.getElementById('legendRanh');
  if (!box) return;
  wired = true;
  box.addEventListener('change', (e) => {
    const t = e.target;
    if (!t || t.tagName !== 'INPUT') return;

    const m = /^chk_ranh_(qhc|qhpk|qhct)$/.exec(t.id || '');
    if (m) setRanhGroup(m[1], !!t.checked);
  });
  syncLegend();
}

if (typeof window !== 'undefined') {
  window.__maplibreRanh = {
    state: getRanhState,
    setGroup: setRanhGroup,

    apply: applyRanhVisibility
  };
}
