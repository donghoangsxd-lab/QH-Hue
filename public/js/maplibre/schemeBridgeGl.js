/**
 * Cầu chọn đồ án Leaflet (projectLayer) → lọc/zoom/lô MapLibre.
 * Click ranh (PMTiles ranh_do_an hoặc catalog QHCT) chọn đồ án khi không trúng lô.
 */
import { getLevel } from '../mapLevel.js';
import { schemeByName, schemeBySlug } from '../qhpkTiles.js';
import { state } from '../state.js';
import { planKeyOf, canonicalTenQH } from '../planKey.js';
import { isLayerHidden } from '../projectFiles.js';
import { schemesForLevel } from './planCatalog.js';
import { planningQueryLayers } from './planning.js';
import { isMapClickLocked } from './sketchSession.js';
import { adjustHitAt, adjustLotFeatureAt } from './adjustGl.js';
import { ranhOutlineFeatures } from './tileEdgeLine.js';
import { schemeLotsWanted, SDD_QH_KEY } from './schemeLotsToggle.js';

const RANH_LAYER_IDS = [
  'axis-qhct-catalog-ranh-fill',
  'axis-qhct-catalog-ranh-line',
  'axis-qhc10-catalog-ranh-fill',
  'axis-qhc10-catalog-ranh-line',
  'plan-ranh_do_an-ranh-fill',
  'axis-qhpk-catalog-ranh-line'
];

let mapRef = null;
let wired = false;
let lastSelectedSlug = null;
let onLevelSync = null;

function isMapLibre() {
  return window.__qhMapEngine === 'maplibre'
    || document.documentElement.dataset.engine === 'maplibre';
}

function paintInfo() {
  return window.__maplibreProto?.paintInfo || null;
}

function mapGl() {
  return mapRef || window.__maplibreProto?.map || null;
}

function levelToCat(level) {
  if (level === 'qhc10') return 'qhc';
  if (level === 'qhpk') return 'qhpk';
  if (level === 'qhct') return 'qhct';
  return null;
}

function sourceSlugForLevel(level) {
  if (level === 'qhc10') return 'qhc_10000';
  if (level === 'qhpk') return 'qhpk_2000';
  if (level === 'qhct') return 'qhct_500';
  return null;
}

function foldLabel(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/^\s*\d+[.)]\s*/, '')
    .replace(/\s*·.*$/, '')
    .replace(/\bkhu\s+vuc\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveSlug(raw) {
  const id = String(raw || '').trim();
  if (!id) return null;
  if (schemeBySlug(id)) return id;
  const byName = schemeByName(id);
  if (byName?.slug) return byName.slug;
  const cat = levelToCat(getLevel());
  const pools = cat
    ? schemesForLevel(cat)
    : schemesForLevel('qhpk').concat(schemesForLevel('qhct'), schemesForLevel('qhc'));
  const exact = pools.find((s) => s.slug === id || s.name === id);
  if (exact?.slug) return exact.slug;
  // Nhãn list rút gọn («QHPK Thủy Thanh») ↔ tên tile («QHPK khu vực Thủy Thanh»).
  const fold = foldLabel(id);
  if (fold) {
    const soft = pools.find((s) => {
      const n = foldLabel(s.name);
      return n === fold || n.includes(fold) || fold.includes(n);
    });
    if (soft?.slug) return soft.slug;
  }
  return id;
}

/** bbox rẻ: index tile trước, không có thì bbox catalog (đồ án không có tile). */
function bboxForSlug(slug, name) {
  const row = schemesForLevel('qhct')
    .concat(schemesForLevel('qhpk'), schemesForLevel('qhc'))
    .find((s) => s.slug === slug);
  if (Array.isArray(row?.bbox) && row.bbox.length >= 4) return row.bbox;
  const cat = (state.projectCatalog || []).find((p) => p && (p.slug === slug || (name && p.tenQH === name)));
  if (Array.isArray(cat?.bbox) && cat.bbox.length >= 4) return cat.bbox;
  return null;
}

function zoomToSlug(slug, name) {
  const map = mapGl();
  if (!map || !slug) return false;
  const b = bboxForSlug(slug, name);
  if (!Array.isArray(b) || b.length < 4) return false;
  const [w, s, e, n] = b.map(Number);
  if (![w, s, e, n].every(Number.isFinite)) return;
  try {
    map.fitBounds([[w, s], [e, n]], {
      padding: 48,
      maxZoom: 17,
      duration: 450,
      essential: true
    });
    return true;
  } catch { /* */ }
  return false;
}

// ===== Highlight ranh đồ án vừa bấm tên (LineString từ polygon catalog đầy đủ, không mảnh tile) =====
const HL_SRC = 'scheme-ranh-highlight';
const HL_GLOW = 'scheme-ranh-highlight-glow';
const HL_LINE = 'scheme-ranh-highlight-line';
let hlToken = 0;

function catalogEntryFor(slug, name) {
  const list = state.projectCatalog || [];
  return list.find((p) => p && p.slug && p.slug === slug)
    || list.find((p) => p && name && p.tenQH === name)
    || null;
}

function highlightLinesFor(slug, name) {
  const entry = catalogEntryFor(slug, name);
  const geom = entry?.boundary;
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) return [];
  return ranhOutlineFeatures({ type: 'Feature', properties: { slug, source: 'catalog' }, geometry: geom }, 14, 'full');
}

export function clearSchemeRanhHighlight() {
  hlToken += 1;
  const map = mapGl();
  try {
    const src = map?.getSource?.(HL_SRC);
    if (src?.setData) src.setData({ type: 'FeatureCollection', features: [] });
  } catch { /* */ }
}

/** Làm sáng ranh đồ án (kể cả khi lớp Ranh đang ẩn ở tab trục B). Không chặn luồng chính. */
export function highlightSchemeRanh(slug, name) {
  const map = mapGl();
  if (!map || !slug) return;
  const token = ++hlToken;
  const draw = () => {
    if (token !== hlToken) return;
    const feats = highlightLinesFor(slug, name);
    if (!feats.length) return;
    const fc = { type: 'FeatureCollection', features: feats };
    try {
      if (!map.getSource(HL_SRC)) map.addSource(HL_SRC, { type: 'geojson', data: fc });
      else map.getSource(HL_SRC).setData(fc);
      if (!map.getLayer(HL_GLOW)) {
        map.addLayer({
          id: HL_GLOW, type: 'line', source: HL_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#FFD400', 'line-width': 9, 'line-opacity': 0.45 }
        });
      }
      if (!map.getLayer(HL_LINE)) {
        map.addLayer({
          id: HL_LINE, type: 'line', source: HL_SRC,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: { 'line-color': '#FFD400', 'line-width': 3, 'line-opacity': 1 }
        });
      }
      map.moveLayer(HL_GLOW);
      map.moveLayer(HL_LINE);
    } catch { /* style đang đổi */ }
  };
  if (catalogEntryFor(slug, name)?.boundary) { draw(); return; }
  import('../projectFiles.js').then((f) => f.loadCatalog?.()).then(draw).catch(() => {});
}

/**
 * Bật/tắt lô theo slug trên nguồn gộp đang mở.
 * QHCT: mặc định Leaflet chỉ hiện lô khi tick — MapLibre lọc exclusive khi chọn.
 */
export function setSchemeLotsGl(slugOrName, on, opts = {}) {
  const info = paintInfo();
  if (!info?.setSchemeVisible) return { ok: false, reason: 'no-paint' };
  const slug = resolveSlug(slugOrName);
  if (!slug) return { ok: false, reason: 'no-slug' };
  const level = opts.level || getLevel();
  const src = sourceSlugForLevel(level);
  if (src) info.setPlanVisible?.(src, true);

  const cat = levelToCat(level);
  const peers = cat ? schemesForLevel(cat) : [];
  if (opts.exclusive && on) {
    // Một lần áp lọc cho cả cấp (trước đây gọi setSchemeVisible từng đồ án → lọc + sync lại ~80 lần, treo ~10 s).
    if (typeof info.setSchemesVisible === 'function') {
      info.setSchemesVisible(peers.map((s) => s.slug).filter((x) => x !== slug), false);
      info.setSchemesVisible([slug], true);
    } else {
      for (const s of peers) info.setSchemeVisible(s.slug, s.slug === slug);
    }
  } else if (peers.length) {
    // Seed mọi đồ án cấp này vào map trước khi tắt/bật một slug
    // (tránh allowed=[] khi chỉ ghi một key = false).
    // Ghi cả cấp trong tối đa 2 lần áp lọc (trước đây gọi setSchemeVisible từng đồ án
    // → lọc + đồng bộ symbology lại ~80 lần, treo trình duyệt ~10 s khi bấm tên đồ án).
    const wantOn = [];
    const wantOff = [];
    for (const s of peers) {
      const want = s.slug === slug ? !!on : info.isSchemeVisible(s.slug) !== false;
      (want ? wantOn : wantOff).push(s.slug);
    }
    if (typeof info.setSchemesVisible === 'function') {
      if (wantOn.length) info.setSchemesVisible(wantOn, true);
      if (wantOff.length) info.setSchemesVisible(wantOff, false);
    } else {
      for (const x of wantOn) info.setSchemeVisible(x, true);
      for (const x of wantOff) info.setSchemeVisible(x, false);
    }
  } else {
    info.setSchemeVisible(slug, !!on);
  }

  if (on && opts.zoom !== false) zoomToSlug(slug, slugOrName);
  if (on) lastSelectedSlug = slug;
  else if (lastSelectedSlug === slug) lastSelectedSlug = null;

  // Đồng bộ checkbox danh sách Leaflet nếu có.
  try {
    const box = document.getElementById('projectList');
    const ml = box?.querySelector(`[data-ml-scheme="${slug}"]`);
    if (ml && ml.checked !== !!on) ml.checked = !!on;
  } catch { /* */ }

  return { ok: true, slug, on: !!on };
}

export function selectedSchemeSlug() {
  return lastSelectedSlug;
}

/** Ten_QH / slug → có đang ẩn lớp «Quy hoạch sử dụng đất» không. */
function sddHiddenFor(slugOrName) {
  const key = String(slugOrName || '').trim();
  if (!key) return false;
  if (isLayerHidden(key, SDD_QH_KEY)) return true;
  const cat = (state.projectCatalog || []).find((p) => p && (p.slug === key || p.tenQH === key));
  if (cat?.tenQH && cat.tenQH !== key && isLayerHidden(cat.tenQH, SDD_QH_KEY)) return true;
  const rows = typeof window !== 'undefined' ? window.__qhProjectRows : null;
  if (Array.isArray(rows)) {
    const row = rows.find((p) => p && (p.slug === key || p.name === key));
    if (row?.name && isLayerHidden(row.name, SDD_QH_KEY)) return true;
  }
  return false;
}

/**
 * Đồng bộ lô SDĐ QH trên MapLibre theo tick cha đồ án + lớp su-dung-dat.
 * Ranh / HTKT không phụ thuộc kết quả này.
 */
export function syncSchemeLotsVisibility(slugOrName, projectOn, opts = {}) {
  const lotsOn = schemeLotsWanted(projectOn, sddHiddenFor(slugOrName));
  return setSchemeLotsGl(slugOrName, lotsOn, {
    exclusive: opts.exclusive,
    zoom: opts.zoom === true && lotsOn,
    level: opts.level
  });
}

/**
 * Cold open / đổi cấp: áp hiddenProjectLayers (su-dung-dat) lên schemeVisibility
 * để checkbox cây đồ án khớp lọc lô PMTiles.
 */
export function syncAllSchemeLotsFromState(opts = {}) {
  const info = paintInfo();
  if (!info?.setSchemeVisible) return { ok: false, reason: 'no-paint' };
  const level = opts.level || getLevel();
  const cat = levelToCat(level);
  if (!cat) return { ok: false, reason: 'no-cat' };
  const peers = schemesForLevel(cat);
  if (!peers.length) return { ok: true, n: 0 };
  const wantOn = [];
  const wantOff = [];
  for (const s of peers) {
    if (!s?.slug) continue;
    const parentOn = info.isSchemeVisible?.(s.slug) !== false
      && !(state.hiddenProjects instanceof Set && state.hiddenProjects.has(s.name));
    const lotsOn = schemeLotsWanted(parentOn, sddHiddenFor(s.slug) || sddHiddenFor(s.name));
    (lotsOn ? wantOn : wantOff).push(s.slug);
  }
  if (!wantOff.length) {
    if (typeof info.clearSchemeVisibility === 'function') info.clearSchemeVisibility();
    return { ok: true, n: wantOn.length, cleared: true };
  }
  if (typeof info.setSchemesVisible === 'function') {
    if (wantOn.length) info.setSchemesVisible(wantOn, true);
    info.setSchemesVisible(wantOff, false);
  } else {
    for (const x of wantOn) info.setSchemeVisible(x, true);
    for (const x of wantOff) info.setSchemeVisible(x, false);
  }
  return { ok: true, n: wantOn.length + wantOff.length, off: wantOff.length };
}

function syncFromProjectCheckbox(input) {
  if (!isMapLibre() || !input) return;
  if (!Number.isFinite(Number(input.getAttribute('data-project')))) return;
  // Ưu tiên slug gắn trên checkbox (khớp ma_do_an / QHPK_TILE_INDEX).
  const slugAttr = String(input.getAttribute('data-scheme-slug') || '').trim();
  const row = input.closest('.project-row');
  const label = row?.querySelector('[data-focus]')?.textContent || '';
  const name = String(label).replace(/^\s*\d+\.\s*/, '').replace(/\s*·.*$/, '').trim();
  const key = slugAttr || name;
  if (!key) return;
  const level = getLevel();
  const exclusive = level === 'qhct';
  // Tick cha bật nhưng đã bỏ «Quy hoạch sử dụng đất» → giữ ẩn lô (vẫn hiện ranh / HTKT).
  syncSchemeLotsVisibility(key, input.checked, { exclusive, zoom: input.checked, level });
}

function onRanhClick(e) {
  if (!isMapLibre()) return;
  // Đang phác thảo / đo: không chọn đồ án theo ranh (tránh zoom ra cả ranh giới).
  if (isMapClickLocked()) return;
  const map = mapGl();
  if (!map) return;
  if (e?.originalEvent?.defaultPrevented) return;
  // Nét ranh điều chỉnh hoặc lô điều chỉnh nằm trên: không chọn đồ án theo ranh.
  if (adjustHitAt(map, e.point)) return;
  if (adjustLotFeatureAt(map, e.point)) return;

  // Ưu tiên lô nếu có trong point (handler lots đã return sớm khi không có lô).
  const lotIds = (typeof planningQueryLayers === 'function' ? planningQueryLayers() : [])
    .filter((id) => map.getLayer(id));
  if (lotIds.length) {
    try {
      if (map.queryRenderedFeatures(e.point, { layers: lotIds }).length) return;
    } catch { /* */ }
  }

  const ranhIds = RANH_LAYER_IDS.filter((id) => {
    try {
      return !!map.getLayer(id) && map.getLayoutProperty(id, 'visibility') !== 'none';
    } catch {
      return false;
    }
  });
  if (!ranhIds.length) return;

  let feats = [];
  try {
    feats = map.queryRenderedFeatures(e.point, { layers: ranhIds }) || [];
  } catch {
    return;
  }
  const top = feats[0];
  if (!top) return;
  const props = top.properties || {};
  const slug = resolveSlug(props.ma_do_an || props.slug || props.id || props.name);
  if (!slug) return;

  const level = getLevel();
  const exclusive = level === 'qhct' || level === 'qhpk' || level === 'qhc10';
  // Chọn ranh: phóng tới đồ án; lô chỉ hiện khi lớp su-dung-dat còn bật.
  const res = syncSchemeLotsVisibility(slug, true, { exclusive, zoom: true, level });
  if (!res.ok) return;

  // Đánh dấu dòng danh sách + mở #projectBrief (#planBriefSlot) như Leaflet openProject.
  let row = null;
  try {
    row = schemesForLevel(levelToCat(level) || 'qhpk')
      .find((s) => s.slug === slug);
    const box = document.getElementById('projectList');
    if (box && row) {
      box.querySelectorAll('.project-row.is-picked').forEach((r) => r.classList.remove('is-picked'));
      const focus = [...box.querySelectorAll('[data-focus]')].find((el) => {
        const t = String(el.textContent || '').replace(/^\s*\d+\.\s*/, '').replace(/\s*·.*$/, '').trim();
        return t === row.name || t.includes(row.name.slice(0, 24));
      });
      focus?.closest('.project-row')?.classList.add('is-picked');
      const chk = focus?.closest('.project-row')?.querySelector('[data-project]');
      if (chk && !chk.checked) {
        chk.checked = true;
      }
    }
    document.dispatchEvent(new CustomEvent('qh:maplibre-scheme-selected', {
      detail: { slug, name: row?.name || slug, level }
    }));
  } catch { /* */ }

  openBriefForScheme(row?.name || slug);

  try {
    e.originalEvent?.stopImmediatePropagation?.();
    e.originalEvent?.stopPropagation?.();
    e.preventDefault?.();
  } catch { /* */ }
}

function onAxisChange(e) {
  if (!isMapLibre()) return;
  const input = e.target?.closest?.('[data-project]');
  if (!input || input.type !== 'checkbox') return;
  syncFromProjectCheckbox(input);
}

function onAxisClick(e) {
  if (!isMapLibre()) return;
  // Bấm tên đồ án (data-focus) — Leaflet openProject; bổ sung zoom/lô GL + brief.
  const focus = e.target?.closest?.('[data-focus]');
  if (!focus || e.target?.closest?.('input')) return;
  const row = focus.closest('.project-row');
  const box = row?.querySelector('[data-project]');
  if (!box) return;
  const label = String(focus.textContent || '').replace(/^\s*\d+\.\s*/, '').replace(/\s*·.*$/, '').trim();
  // Zoom + highlight ranh NGAY khi bấm (bbox có sẵn trong index tile / catalog), không chờ việc nặng.
  const slugAttr = String(box.getAttribute('data-scheme-slug') || '').trim();
  // Khóa ổn định của dòng: slug gắn trên checkbox; thiếu thì slug của đồ án projects[data-project].
  const rowSlug = slugAttr || rowSlugByIndex(box);
  const slug = rowSlug ? (planKeyOf(rowSlug) || resolveSlug(rowSlug)) : resolveSlug(label);
  if (slug) {
    zoomToSlug(slug, label);
    highlightSchemeRanh(slug, label);
  }
  // Cho Leaflet xử lý trước; sau đó đảm bảo lô GL và bảng đồ án trong #planBriefSlot.
  // setTimeout (không phải microtask) để khung hình zoom kịp vẽ trước khi mở bảng thông tin.
  setTimeout(() => {
    if (!box.checked) {
      box.checked = true;
      box.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      syncFromProjectCheckbox(box);
    }
    // Nhãn danh sách là tên sổ tay («QHPK phường Hương Xuân»), khác tenQH / tên tile → mở brief theo slug của dòng.
    // Không có slug: truyền chỉ số dòng để lấy slug đồ án, cuối cùng mới tới nhãn.
    const idxKey = rowSlug ? '' : rowSlugByIndex(box);
    if (slug || idxKey || label) openBriefForScheme(slug || idxKey || label);
  }, 0);
}

/** Mở #projectBrief trong #planBriefSlot (parity Leaflet PROJECT_INFO_EVENT). */
/** Slug đồ án của dòng danh sách theo data-project (chỉ số trong projects của projectLayer). */
function rowSlugByIndex(box) {
  const idx = Number(box?.getAttribute?.('data-project'));
  if (!Number.isFinite(idx)) return '';
  const list = window.__qhProjectRows;
  const p = Array.isArray(list) ? list[idx] : null;
  return String(p?.slug || '').trim();
}

function openBriefForScheme(nameOrSlug) {
  const wanted = String(nameOrSlug || '').trim();
  if (!wanted) return;
  Promise.all([
    import('../projectLayer.js'),
    import('../projectFiles.js')
  ]).then(([mod, files]) => {
    const row = schemesForLevel('qhpk')
      .concat(schemesForLevel('qhct'), schemesForLevel('qhc'))
      .find((s) => s.slug === wanted || s.name === wanted);
    const cat = row?.slug ? (state.projectCatalog || []).find((p) => p && p.slug === row.slug && !p.sheetOnly) : null;
    // Khóa ổn định → tenQH catalog; không giải được thì giữ cách cũ nhưng không ghi đè focus bằng nhãn.
    const keyed = canonicalTenQH(wanted) || (row?.slug ? canonicalTenQH(row.slug) : '');
    const name = keyed || cat?.tenQH || row?.name || wanted;
    let ok = false;
    if (typeof mod.openProjectByName === 'function') {
      ok = !!mod.openProjectByName(name);
    }
    // zoomTo Leaflet return sớm khi map=null; catalog chưa sẵn → vẫn bắn PROJECT_INFO_EVENT.
    if (!ok && files.PROJECT_INFO_EVENT) {
      document.dispatchEvent(new CustomEvent(files.PROJECT_INFO_EVENT, { detail: name }));
    }
    // openProject đã đặt focusedProject = p.name của đúng đồ án; chỉ khi không mở được mà giải được khóa
    // mới đặt focus theo tenQH catalog. Không bao giờ ghi đè focus bằng nhãn sổ tay.
    if (!ok && keyed && state.focusedProject !== keyed) state.focusedProject = keyed;
  }).catch(() => { /* brief tùy chọn */ });
}

/**
 * @param {object} map MapLibre map
 */
export function initSchemeBridgeGl(map) {
  mapRef = map || mapGl();
  if (wired) return { ok: true, already: true };
  wired = true;

  document.getElementById('axisQuyHoach')?.addEventListener('change', onAxisChange);
  document.getElementById('axisQuyHoach')?.addEventListener('click', onAxisClick);

  const m = mapRef;
  if (m?.on) m.on('click', onRanhClick);
  document.addEventListener('qh:project-unfocus', clearSchemeRanhHighlight);
  document.addEventListener('qh:project-view-exit', clearSchemeRanhHighlight);
  onLevelSync = () => {
    try { syncAllSchemeLotsFromState({ level: getLevel() }); } catch { /* */ }
  };
  document.addEventListener('qh:level', onLevelSync);

  window.__maplibreSchemeBridge = {
    setSchemeLotsGl,
    syncSchemeLotsVisibility,
    syncAllSchemeLotsFromState,
    selectedSchemeSlug,
    version: 3
  };
  // Cold open: đồng bộ lọc lô với hiddenProjectLayers ngay khi bridge sẵn sàng.
  try {
    const run = () => { try { syncAllSchemeLotsFromState(); } catch { /* */ } };
    if (typeof queueMicrotask === 'function') queueMicrotask(run);
    else setTimeout(run, 0);
  } catch { /* */ }
  return { ok: true };
}

export function destroySchemeBridgeGl() {
  document.getElementById('axisQuyHoach')?.removeEventListener('change', onAxisChange);
  document.getElementById('axisQuyHoach')?.removeEventListener('click', onAxisClick);
  try { mapRef?.off?.('click', onRanhClick); } catch { /* */ }
  if (onLevelSync) {
    try { document.removeEventListener('qh:level', onLevelSync); } catch { /* */ }
    onLevelSync = null;
  }
  mapRef = null;
  wired = false;
  lastSelectedSlug = null;
  try { delete window.__maplibreSchemeBridge; } catch { /* */ }
}
