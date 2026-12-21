// Vùng phục vụ (nút ● vùng phủ theo nhóm HTXH, trục D) trên MapLibre — khớp Leaflet mapEngine:
//   toggleBuffer / createRenderer.syncBuffer / refreshBuffers / bufferFillRenderer.
// - Mỗi công trình: 1 vòng tô (nền) + 1 vòng viền nét đứt; chỉ nhóm đang bật, chỉ vòng chạm khung nhìn (nới 25%).
// - Kiểu đúng getBufferStyle: duyệt = màu nhóm, nét đứt 6,6, nền 0.12; chưa duyệt = #f87171, nét đứt 4,4, nền 0.10.
// - Vòng cùng nhóm × trạng thái chồng nhau không đậm thêm (Leaflet: nền đặc trên pane riêng, độ mờ đặt cho cả pane)
//   → MapLibre: hợp (union) các vòng thành một vùng rồi tô với đúng độ mờ.
// - Danh sách theo khung nhìn HT / QH (htScenario.js), lọc phường đang chọn như renderGroupedPoints.
// - Không bắt sự kiện chuột (interactive: false bên Leaflet): lớp nằm dưới điểm / lô nên click vẫn trúng điểm, lô.
import {
  state, BUFFER_KEYS, getBufferStyle, effectiveRadius, layerType
} from '../state.js';
import { isApproved } from '../utils.js';
import { wardNameAt } from '../mapEngine.js';
import { onViewChange } from '../planMap.js';
import { bufferCircle } from '../workers/lib/measure.js';
import { htPointsForView } from './htScenario.js';
import { ntPointVisible } from './htPieCluster.js';

export const BUFFER_SRC = 'infra-ht-buffer';
export const BUFFER_FILL_PREFIX = 'infra-ht-buffer-fill-';
export const BUFFER_LINE_PREFIX = 'infra-ht-buffer-line-';
const BUFFER_VIEW_PAD = 0.25;
const M_PER_DEG_LAT = 111320;
const CITY_NAME = 'Thành phố Huế';
const CIRCLE_STEPS = 64;
const RADIUS_MIN = 50;
const RADIUS_MAX = 5000;
const TYPE_BY_KEY = Object.fromEntries(Object.entries(BUFFER_KEYS).map(([type, key]) => [key, type]));
const KEYS = Object.values(BUFFER_KEYS);
const EMPTY_FC = { type: 'FeatureCollection', features: [] };

const isMl = () => typeof window !== 'undefined' && window.__qhMapEngine === 'maplibre';

function hasValidCoord(p) {
  return p && p.lat != null && p.lng != null && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
}

function pointKey(p) {
  return (p.scenario || 'HT') + '|' + p.id + '|' + p.lat + '|' + p.lng + '|' + (isApproved(p.status) ? 1 : 0) + '|' + (p.planChange || '');
}

/** Danh sách điểm như Leaflet leftRenderer: khung nhìn HT/QH, lọc phường đang chọn, tọa độ hợp lệ. */
export function bufferSourceList() {
  let list = (htPointsForView() || []).filter(hasValidCoord);
  const ward = state.selectedWard;
  if (ward && ward !== CITY_NAME && (state.wardLabelsList || []).some((w) => w.geometry)) {
    list = list.filter((p) => wardNameAt(Number(p.lat), Number(p.lng)) === ward);
  }
  return list;
}

/** Các vòng cần vẽ cho một nhóm trong khung nhìn (nới 25%) — cùng điều kiện syncBuffer Leaflet. */
export function bufferCirclesFor(key, list, bounds) {
  const type = TYPE_BY_KEY[key];
  const out = [];
  const seen = new Set();
  if (!type) return out;
  for (const p of list || []) {
    if (layerType(p) !== type || !ntPointVisible(p)) continue;
    const approved = isApproved(p.status);
    if (type === '12-CSD' && !approved) continue;
    const radius = effectiveRadius(p);
    if (!(radius > 0)) continue;
    const lat = Number(p.lat);
    const lng = Number(p.lng);
    if (bounds) {
      const dLat = radius / M_PER_DEG_LAT;
      const dLng = dLat / Math.max(0.1, Math.cos(lat * Math.PI / 180));
      if (lat + dLat < bounds.south || lat - dLat > bounds.north || lng + dLng < bounds.west || lng - dLng > bounds.east) continue;
    }
    const k = pointKey(p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ key: k, lat, lng, radius, approved, type });
  }
  return out;
}

function circleFeature(c, role) {
  return {
    type: 'Feature',
    properties: { role, key: c.key, bufKey: BUFFER_KEYS[c.type], approved: c.approved, radius: c.radius },
    geometry: { type: 'Polygon', coordinates: [bufferCircle([c.lng, c.lat], c.radius, { steps: CIRCLE_STEPS })] }
  };
}

/** Hợp các vòng cùng nhóm × trạng thái để nền chồng không đậm thêm. */
function unionFeatures(feats) {
  if (feats.length <= 1) return feats;
  const t = typeof window !== 'undefined' ? window.turf : null;
  if (!t?.union) return feats;
  let acc = feats[0];
  for (let i = 1; i < feats.length; i++) {
    try {
      acc = t.union(acc, feats[i]) || acc;
    } catch {
      return feats;
    }
  }
  return acc ? [acc] : feats;
}

export function initServiceAreaBuffers(map) {
  if (!map) throw new Error('initServiceAreaBuffers: cần map');
  const on = new Set();
  let destroyed = false;
  let timer = 0;

  const fillId = (key, a) => BUFFER_FILL_PREFIX + key + (a ? '-a' : '-p');
  const lineId = (key, a) => BUFFER_LINE_PREFIX + key + (a ? '-a' : '-p');

  function firstPointLayer() {
    const ids = (map.getStyle()?.layers || []).map((l) => l.id);
    return ids.find((id) => /^infra-ht-(circle|pending|icon)/.test(id) && map.getLayer(id));
  }

  function ensureLayers() {
    if (!map.getSource(BUFFER_SRC)) map.addSource(BUFFER_SRC, { type: 'geojson', data: EMPTY_FC });
    const before = firstPointLayer();
    for (const key of KEYS) {
      for (const a of [true, false]) {
        const type = TYPE_BY_KEY[key];
        const st = getBufferStyle(type, a);
        const grp = ['==', ['get', 'bufKey'], key];
        const appr = ['==', ['get', 'approved'], a];
        if (!map.getLayer(fillId(key, a))) {
          map.addLayer({
            id: fillId(key, a),
            type: 'fill',
            source: BUFFER_SRC,
            filter: ['all', ['==', ['get', 'role'], 'fill'], grp, appr],
            paint: { 'fill-color': st.fillColor, 'fill-opacity': st.fillOpacity, 'fill-antialias': false }
          }, before);
        }
        if (!map.getLayer(lineId(key, a))) {
          const dash = String(st.dashArray || '6, 6').split(',').map((s) => Number(s.trim()) / st.weight);
          map.addLayer({
            id: lineId(key, a),
            type: 'line',
            source: BUFFER_SRC,
            filter: ['all', ['==', ['get', 'role'], 'line'], grp, appr],
            layout: { 'line-join': 'round' },
            paint: { 'line-color': st.color, 'line-width': st.weight, 'line-dasharray': ['literal', dash] }
          }, before);
        }
        // Điểm HTXH có thể được thêm sau: luôn giữ vùng phủ nằm dưới điểm.
        if (before) for (const id of [fillId(key, a), lineId(key, a)]) { try { map.moveLayer(id, before); } catch { /* */ } }
      }
    }
  }

  function viewBounds() {
    const b = map.getBounds();
    const s = b.getSouth(), n = b.getNorth(), w = b.getWest(), e = b.getEast();
    const dLat = (n - s) * BUFFER_VIEW_PAD;
    const dLng = (e - w) * BUFFER_VIEW_PAD;
    return { south: s - dLat, north: n + dLat, west: w - dLng, east: e + dLng };
  }

  function paintButtons(key, active) {
    document.querySelectorAll('.btn-dot-buffer[data-buffer="' + key + '"]').forEach((btn) => {
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function applyVisibility() {
    for (const key of KEYS) {
      for (const a of [true, false]) {
        for (const id of [fillId(key, a), lineId(key, a)]) {
          if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on.has(key) ? 'visible' : 'none');
        }
      }
    }
  }

  function refresh() {
    if (destroyed) return;
    try { ensureLayers(); } catch (err) { console.warn('[serviceAreaBuffers] layers', err); return; }
    applyVisibility();
    const features = [];
    if (on.size) {
      const list = bufferSourceList();
      const bounds = viewBounds();
      for (const key of on) {
        const circles = bufferCirclesFor(key, list, bounds);
        const fills = { a: [], p: [] };
        for (const c of circles) {
          features.push(circleFeature(c, 'line'));
          fills[c.approved ? 'a' : 'p'].push(circleFeature(c, 'fill'));
        }
        for (const g of ['a', 'p']) {
          for (const f of unionFeatures(fills[g])) {
            f.properties = { ...(f.properties || {}), role: 'fill', bufKey: key, approved: g === 'a' };
            features.push(f);
          }
        }
      }
    }
    try { map.getSource(BUFFER_SRC)?.setData({ type: 'FeatureCollection', features }); } catch { /* */ }
  }

  function scheduleRefresh() {
    if (destroyed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; refresh(); }, 60);
  }

  function setBuffer(key, active) {
    if (!KEYS.includes(key)) return false;
    if (active) on.add(key); else on.delete(key);
    paintButtons(key, !!active);
    refresh();
    return true;
  }

  function toggleBuffer(key) {
    return setBuffer(key, !on.has(key));
  }

  // Ủy quyền trên document: nút ● panel trục D + nút ● vẽ lại trong Chú giải; rời trục D thì
  // chuyenNganh bấm lại các nút đang bật để tắt (cùng đường đi như Leaflet).
  const onClick = (e) => {
    if (!isMl()) return;
    const btn = e.target.closest?.('.btn-dot-buffer');
    if (!btn) return;
    const key = btn.getAttribute('data-buffer');
    if (key) toggleBuffer(key);
  };
  document.addEventListener('click', onClick);

  // Giả lập bán kính chung (inputIsoRadius) — Leaflet app.js applyRadius, debounce 250 ms.
  const radiusInput = document.getElementById('inputIsoRadius');
  let radiusTimer = 0;
  const applyRadius = (commit) => {
    const raw = radiusInput.value.trim();
    let next = null;
    if (raw !== '') {
      const n = Number(raw);
      if (!Number.isFinite(n)) return;
      next = Math.round(Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, n)));
      if (commit && String(next) !== raw) radiusInput.value = String(next);
    }
    if (next === state.globalBufferRadiusOverride) return;
    state.globalBufferRadiusOverride = next;
    clearTimeout(radiusTimer);
    radiusTimer = setTimeout(() => refresh(), 250);
  };
  const onRadiusInput = () => applyRadius(false);
  const onRadiusChange = () => applyRadius(true);
  radiusInput?.addEventListener('input', onRadiusInput);
  radiusInput?.addEventListener('change', onRadiusChange);

  const onWard = () => scheduleRefresh();
  document.getElementById('wardSelector')?.addEventListener('change', onWard);
  const onCheck = (e) => {
    const id = e.target?.id || '';
    if (id === 'chk_nt_grave' || id === 'chk_nt_funeral') scheduleRefresh();
  };
  document.addEventListener('change', onCheck);
  const onData = () => scheduleRefresh();
  document.addEventListener('infra:ready', onData);
  map.on('moveend', scheduleRefresh);
  map.on('style.load', scheduleRefresh);
  try { onViewChange(() => scheduleRefresh()); } catch { /* */ }
  // Rời trục D: dọn vùng phủ + nút ● (Leaflet: chuyenNganh bấm lại nút ● đang bật; nút ● ở Chú giải
  // cũng aria-pressed nên có thể bị bấm lần hai → tự tắt hẳn khi trục đổi khỏi xahoi).
  const layerMain = document.getElementById('layerMain');
  let lastAxis = layerMain?.dataset?.active || '';
  const axisObs = layerMain && typeof MutationObserver !== 'undefined'
    ? new MutationObserver(() => {
      const ax = layerMain.dataset?.active || '';
      if (ax === lastAxis) return;
      const left = lastAxis === 'xahoi' && ax !== 'xahoi';
      lastAxis = ax;
      if (!left) return;
      queueMicrotask(() => {
        if ((layerMain.dataset?.active || '') === 'xahoi') return;
        for (const key of KEYS) if (on.has(key)) setBuffer(key, false);
        document.querySelectorAll('.btn-dot-buffer[data-buffer]').forEach((btn) => {
          btn.classList.remove('active');
          btn.setAttribute('aria-pressed', 'false');
        });
      });
    })
    : null;
  axisObs?.observe(layerMain, { attributes: true, attributeFilter: ['data-active'] });

  // Link chia sẻ ?bf=...: áp khi dữ liệu / bản đồ sẵn sàng.
  function applyLinkBuffers(want) {
    const set = new Set(want || []);
    for (const key of KEYS) {
      const should = set.has(key);
      if (on.has(key) !== should) setBuffer(key, should);
    }
  }

  const api = {
    toggleBuffer,
    setBuffer,
    isOn: (key) => on.has(key),
    activeKeys: () => KEYS.filter((k) => on.has(k)),
    refresh,
    scheduleRefresh,
    applyLinkBuffers,
    count: () => {
      try { return (map.getSource(BUFFER_SRC)?._data?.features || []).length; } catch { return -1; }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      document.removeEventListener('click', onClick);
      document.removeEventListener('change', onCheck);
      document.removeEventListener('infra:ready', onData);
      radiusInput?.removeEventListener('input', onRadiusInput);
      radiusInput?.removeEventListener('change', onRadiusChange);
      document.getElementById('wardSelector')?.removeEventListener('change', onWard);
      try { map.off('moveend', scheduleRefresh); } catch { /* */ }
      try { map.off('style.load', scheduleRefresh); } catch { /* */ }
      axisObs?.disconnect();
    }
  };
  window.__qhMlBuffers = api;

  const run = () => {
    refresh();
    // Link chia sẻ ?bf= được viewLink áp qua applyLinkBuffers khi module đã sẵn sàng.
  };
  if (map.isStyleLoaded?.() || map.loaded?.()) run();
  else map.once('load', run);
  return api;
}
