/**
 * Nút hàng công cụ thẻ lô: chép thông tin QH, mật độ (hook), định vị (chia sẻ / chỉ đường).
 */

import { ico, showLotCiteCopiedTip } from '../../utils.js';
import {
  buildLotCiteText, projectCiteDisplayName, lotCiteLevelOk, resolveLotCiteMeta
} from '../../lotCiteCore.js';
import { roadAccessCiteSection } from '../../lotRoadAccessCore.js';
import { resolveLotRoadAccess } from '../../lotRoadAccess.js';
import { lotBannerLandUse, landToken, projectFullName } from '../../lotPopup.js';
import { schemeLotCodeRule } from '../symbology.js';
import { lotModelFromFeat } from './card.js';

function foldKey(s) {
  return String(s || '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

let _citeMetaCache = null;
async function loadCiteMetaCatalog() {
  if (_citeMetaCache) return _citeMetaCache;
  const [sc, st, xa] = await Promise.allSettled([
    fetch('data/chuyen-nganh/schemes.json').then((r) => r.ok ? r.json() : []),
    fetch('data/qh-so-tay.json').then((r) => r.ok ? r.json() : []),
    fetch('data/qhc-xa/catalog.json').then((r) => r.ok ? r.json() : { projects: [] })
  ]);
  const schemes = Array.isArray(sc.value) ? sc.value : (sc.value?.schemes || []);
  const soTay = Array.isArray(st.value) ? st.value : (st.value?.items || []);
  const wardsBySlug = new Map();
  for (const p of (xa.value?.projects || [])) {
    if (p?.slug) wardsBySlug.set(String(p.slug), Array.isArray(p.wards) ? p.wards : []);
  }
  _citeMetaCache = { schemes, soTay, wardsBySlug };
  return _citeMetaCache;
}

async function resolveCiteAgency(slug, name, pickLevel = '') {
  const empty = {
    planFullName: '',
    agency: '', coQuan: '', authority: '', decision: '', decisionDate: '', dvhc: ''
  };
  try {
    const { schemes, soTay, wardsBySlug } = await loadCiteMetaCatalog();
    return resolveLotCiteMeta({
      tenQH: name,
      slug,
      catalogScheme: slug,
      pickLevel,
      catalogWards: wardsBySlug?.get(slug) || []
    }, { schemes, soTay });
  } catch {
    return empty;
  }
}

async function copyPlain(text) {
  try {
    await navigator.clipboard.writeText(String(text || ''));
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text || '');
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function toast(msg, kind = 'info') {
  if (typeof window.showToast === 'function') {
    window.showToast(msg, kind === 'ok' ? 'success' : kind === 'err' ? 'error' : 'info');
    return;
  }
  const el = document.createElement('div');
  el.className = `maplibre-lots-toast maplibre-lots-toast-${kind}`;
  el.textContent = msg;
  el.style.cssText = [
    'position:fixed', 'z-index:9999', 'left:50%', 'bottom:24px', 'transform:translateX(-50%)',
    'padding:8px 14px', 'border-radius:8px', 'font:13px/1.4 system-ui,sans-serif',
    'background:#0f172a', 'color:#e2e8f0', 'border:1px solid #334155', 'pointer-events:none'
  ].join(';');
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function makeBtn(host, cls, icon, label, attrs = {}) {
  const a = document.createElement('a');
  a.href = '#';
  a.className = cls;
  a.setAttribute('role', 'button');
  a.title = label;
  a.setAttribute('aria-label', label);
  a.innerHTML = ico(icon);
  Object.entries(attrs).forEach(([k, v]) => a.setAttribute(k, v));
  a.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  host.appendChild(a);
  return a;
}

function lotCenterLngLat(feat) {
  try {
    const g = feat?.geometry;
    if (!g) return null;
    const coords = g.type === 'Point'
      ? g.coordinates
      : (g.type === 'Polygon'
        ? g.coordinates?.[0]
        : g.type === 'MultiPolygon'
          ? g.coordinates?.[0]?.[0]
          : null);
    if (!Array.isArray(coords) || !coords.length) return null;
    if (typeof coords[0] === 'number') {
      return { lng: Number(coords[0]), lat: Number(coords[1]) };
    }
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const c of coords) {
      if (!Array.isArray(c) || c.length < 2) continue;
      sx += Number(c[0]);
      sy += Number(c[1]);
      n += 1;
    }
    if (!n) return null;
    return { lng: sx / n, lat: sy / n };
  } catch {
    return null;
  }
}

/**
 * Gắn nút chép / mật độ / chia sẻ / chỉ đường lên host thẻ (class pp-located).
 * onBuildup: callback tùy chọn (STEP 7 nối dấu chân); mặc định toast hướng dẫn.
 */
export function attachLotTools(host, {
  feat,
  plans = [],
  map,
  onBuildup,
  onLocate
} = {}) {
  if (!host || !feat) return () => {};
  const model = lotModelFromFeat(feat, plans);
  const center = lotCenterLngLat(feat);
  const citeOk = lotCiteLevelOk(model.pickLevel);
  const buildupOk = model.pickLevel !== 'qh756';

  host.classList.add('pp-located', 'land-lot-popup', 'dock-card', 'pp-collapsible');
  if (citeOk) host.classList.add('pp-has-cite');
  if (buildupOk) host.classList.add('pp-has-buildup');

  const cleaners = [];

  // Parity Leaflet addPopupCollapseToggle: nút mắt gạch ẩn bảng (giữ viền lô).
  {
    const btn = makeBtn(host, 'pp-collapse-btn', 'eye-off', 'Ẩn bảng thông tin (giữ viền lô trên bản đồ)');
    const onCollapse = (e) => {
      e.preventDefault();
      e.stopPropagation();
      host.classList.add('pp-collapsed');
    };
    const onExpand = (e) => {
      if (!host.classList.contains('pp-collapsed')) return;
      if (e.target.closest?.('a, button, [data-lp-tab]')) return;
      e.preventDefault();
      e.stopPropagation();
      host.classList.remove('pp-collapsed');
    };
    btn.addEventListener('click', onCollapse);
    host.addEventListener('click', onExpand);
    cleaners.push(() => {
      btn.removeEventListener('click', onCollapse);
      host.removeEventListener('click', onExpand);
    });
  }

  if (citeOk) {
    const btn = makeBtn(host, 'pp-cite-btn', 'copy', 'Chép thông tin quy hoạch', { 'data-lot-cite': '' });
    const onCite = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rawName = model.file || model.meta?.tenQH || '';
      const pName = projectCiteDisplayName(rawName, model.pickLevel)
        || projectFullName(rawName) || rawName;
      const meta = await resolveCiteAgency(
        model.meta?.slug || '',
        rawName,
        model.pickLevel || ''
      );
      // Đường tiếp cận & lộ giới (đã tính cho bảng thông tin; chờ nếu chưa xong) → khối «- Chỉ giới đường đỏ:».
      let roadAccessText = '';
      if (model.pickLevel !== 'qhc25' && model.pickLevel !== 'qh756') {
        try {
          roadAccessText = roadAccessCiteSection(await resolveLotRoadAccess(map, feat));
        } catch {
          roadAccessText = '';
        }
      }
      const text = buildLotCiteText({
        roadAccessText,
        pickLevel: model.pickLevel,
        projectFullName: meta.planFullName || pName,
        agency: meta.agency,
        coQuan: meta.coQuan,
        authority: meta.authority,
        decision: meta.decision,
        decisionDate: meta.decisionDate,
        dvhc: meta.dvhc,
        lotCode: model.name || model.lotCode,
        landUse: (schemeLotCodeRule(model.props || {}) || {}).label
          || ((schemeLotCodeRule(model.props || {}) && model.style && model.style.label) || lotBannerLandUse(model)),
        zoneName: model.visionZone || model.name || model.layer,
        zoneDesc: model.visionDesc || '',
        coverage: model.plan?.coverage,
        floors: model.plan?.floors,
        far: model.plan?.far
      });
      const ok = await copyPlain(text);
      btn.classList.toggle('is-ok', ok);
      if (ok) showLotCiteCopiedTip(btn);
      else toast('Không chép được văn bản', 'err');
    };
    btn.addEventListener('click', onCite);
    cleaners.push(() => btn.removeEventListener('click', onCite));
  }

  if (buildupOk) {
    const btn = makeBtn(host, 'pp-buildup-btn', 'coverage', 'Xem mật độ xây dựng thực tế', {
      'data-lot-buildup-run': ''
    });
    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof onBuildup === 'function') {
        onBuildup({ feat, model, host });
        btn.classList.add('is-on');
        return;
      }
      toast('Mật độ xây dựng thực tế: nối STEP 7 (dấu chân / precompute)', 'info');
    };
    btn.addEventListener('click', onClick);
    cleaners.push(() => btn.removeEventListener('click', onClick));
  }

  if (center && Number.isFinite(center.lat) && Number.isFinite(center.lng)) {
    const share = makeBtn(host, 'pp-share-btn', 'send', 'Chia sẻ vị trí');
    const route = makeBtn(host, 'pp-route-btn', 'road', 'Chỉ đường');
    const token = landToken(model.phase, model.file, model.name || model.lotCode || featureId(feat));

    const onRoute = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const dest = `${center.lat.toFixed(6)},${center.lng.toFixed(6)}`;
      window.open(`https://www.google.com/maps/dir/?api=1&destination=${dest}`, '_blank', 'noopener');
    };
    const onShare = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const url = buildShareUrl(center, token, model.file);
      if (typeof onLocate === 'function') onLocate({ center, url, model });
      if (navigator.share) {
        try {
          await navigator.share({ title: 'Quy hoạch Huế', text: model.name || 'Vị trí lô đất', url });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
      const ok = await copyPlain(url);
      toast(ok ? 'Đã chép liên kết tới lô đất' : 'Không chép được liên kết', ok ? 'ok' : 'err');
    };
    route.addEventListener('click', onRoute);
    share.addEventListener('click', onShare);
    cleaners.push(() => {
      route.removeEventListener('click', onRoute);
      share.removeEventListener('click', onShare);
    });

    if (map && typeof map.flyTo === 'function') {
      /* định vị sẵn sàng — flyTo dùng qua API find/search */
    }
  }

  return () => {
    cleaners.forEach((fn) => { try { fn(); } catch { /* */ } });
    host.querySelectorAll('.pp-cite-btn, .pp-buildup-btn, .pp-share-btn, .pp-route-btn, .pp-collapse-btn')
      .forEach((el) => el.remove());
    host.classList.remove('pp-located', 'pp-has-cite', 'pp-has-buildup', 'pp-collapsible', 'pp-collapsed');
  };
}

function featureId(feat) {
  return feat?.id ?? feat?.properties?.i ?? feat?.properties?.id ?? '';
}

function buildShareUrl(center, token, project) {
  try {
    const u = new URL(window.location.href);
    // Không gắn cứng ?engine=maplibre — mặc định đã là MapLibre; giữ ?engine=leaflet nếu URL đang có.
    u.searchParams.set('ll', `${center.lat.toFixed(6)},${center.lng.toFixed(6)},17`);
    if (token) u.searchParams.set('lot', token);
    if (project) u.searchParams.set('project', project);
    return u.toString();
  } catch {
    return window.location.href;
  }
}

/**
 * Tìm lô theo chuỗi (ký hiệu / lớp / đồ án) trong feature đã render; flyTo nếu có.
 * @returns {{ count: number, first: object|null }}
 */
export function searchRenderedLots(map, {
  query,
  layerIds = [],
  plans = []
} = {}) {
  const q = String(query || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  if (!map || !q) return { count: 0, first: null };
  const layers = (layerIds || []).filter((id) => map.getLayer(id));
  if (!layers.length) return { count: 0, first: null };
  let feats = [];
  try {
    feats = map.queryRenderedFeatures({ layers });
  } catch {
    return { count: 0, first: null };
  }
  const fold = (s) => String(s || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const hits = [];
  const seen = new Set();
  for (const f of feats) {
    const p = f.properties || {};
    const id = String(f.id ?? p.i ?? p.id ?? '');
    if (id && seen.has(id)) continue;
    const hay = fold([
      p.n, p.ten_lo, p.l, p.loai_dat, p.layer_goc, p.s, p.ma_do_an, p.ten_do_an, p.id
    ].filter(Boolean).join(' '));
    if (!hay.includes(q)) continue;
    if (id) seen.add(id);
    hits.push(f);
  }
  const first = hits[0] || null;
  if (first) {
    const c = lotCenterLngLat(first);
    if (c && map.flyTo) {
      map.flyTo({ center: [c.lng, c.lat], zoom: Math.max(map.getZoom(), 16), essential: true });
    }
  }
  return { count: hits.length, first, plans };
}

export { lotCenterLngLat, copyPlain };
