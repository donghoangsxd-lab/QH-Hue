/**
 * Bản đồ phân lô QHCT trên MapLibre — vector PMTiles từng đồ án (z16+, mã lô z17+).
 * Nguồn: data/qhct-phanlo-tiles/<slug>.pmtiles (layer lots; props c/a/s).
 */
import { dataAssetVersion } from '../dataManifest.js';
import { PHANLO_LABEL, qhctPhanLoBySlug } from '../qhctPhanLoCore.js';
import { getMapLibreProto } from './boot.js';
import { isSketchSessionActive } from './sketchSession.js';

const SOURCE_LAYER = 'lots';
const MIN_ZOOM = 16;
const LABEL_ZOOM = 17;
const MAX_ZOOM = 22;

let boundMap = null;
let clickBound = false;
let popup = null;
const mounted = new Map();

function sourceId(slug) {
  return `qhct-phanlo-${slug}`;
}

function fillId(slug) {
  return `qhct-phanlo-fill-${slug}`;
}

function lineId(slug) {
  return `qhct-phanlo-line-${slug}`;
}

function labelId(slug) {
  return `qhct-phanlo-label-${slug}`;
}

function pmtilesUrl(slug) {
  const u = new URL(`data/qhct-phanlo-tiles/${slug}.pmtiles`, document.baseURI);
  u.searchParams.set('v', dataAssetVersion(u.pathname));
  return `pmtiles://${u.href}`;
}

function resolveMap(map) {
  if (map && typeof map.getSource === 'function') return map;
  return getMapLibreProto()?.map || boundMap || null;
}

function clearPopup() {
  if (popup) {
    try { popup.remove(); } catch { /* đã gỡ */ }
    popup = null;
  }
}

function popupHtml(props, name) {
  const code = String(props?.c || '').trim() || '—';
  const area = String(props?.a || '').trim();
  const areaLine = area
    ? `<div>Diện tích: <strong>${Number(area).toLocaleString('vi-VN')} m²</strong></div>`
    : '';
  const title = name ? `<div class="muted">${name}</div>` : '';
  return `<div class="phanlo-popup"><div><strong>Mã lô:</strong> ${code}</div>${areaLine}${title}</div>`;
}

function ensurePopup(map) {
  if (popup || !window.maplibregl) return;
  popup = new window.maplibregl.Popup({
    closeButton: true,
    closeOnClick: true,
    maxWidth: '280px',
    className: 'land-lot-popup phanlo-popup-wrap',
    offset: 8
  });
  popup.on('close', () => { /* giữ instance */ });
}

function bindClick(map) {
  if (!map || clickBound) return;
  clickBound = true;
  map.on('click', (e) => {
    if (isSketchSessionActive()) return;
    if (!mounted.size || map.getZoom() < MIN_ZOOM) return;
    const layers = [...mounted.keys()].map((slug) => lineId(slug)).filter((id) => map.getLayer(id));
    if (!layers.length) return;
    const hits = map.queryRenderedFeatures(e.point, { layers });
    const ft = hits && hits[0];
    if (!ft) return;
    const slug = String(ft.properties?.s || '').trim();
    const meta = qhctPhanLoBySlug(slug);
    ensurePopup(map);
    popup
      .setLngLat(e.lngLat)
      .setHTML(popupHtml(ft.properties, meta?.name || ''))
      .addTo(map);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') clearPopup();
  });
}

function mountSlug(map, slug) {
  const sid = sourceId(slug);
  if (map.getSource(sid)) {
    [fillId(slug), lineId(slug), labelId(slug)].forEach((id) => {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible');
    });
    mounted.set(slug, true);
    return;
  }
  map.addSource(sid, {
    type: 'vector',
    url: pmtilesUrl(slug),
    minzoom: MIN_ZOOM,
    maxzoom: 18
  });
  map.addLayer({
    id: fillId(slug),
    type: 'fill',
    source: sid,
    'source-layer': SOURCE_LAYER,
    minzoom: MIN_ZOOM,
    maxzoom: MAX_ZOOM,
    paint: {
      'fill-color': '#f8fafc',
      'fill-opacity': 0.08
    }
  });
  map.addLayer({
    id: lineId(slug),
    type: 'line',
    source: sid,
    'source-layer': SOURCE_LAYER,
    minzoom: MIN_ZOOM,
    maxzoom: MAX_ZOOM,
    paint: {
      'line-color': '#0f172a',
      'line-width': [
        'interpolate', ['linear'], ['zoom'],
        16, 0.55,
        17, 0.85,
        18, 1.1
      ],
      'line-opacity': 0.95
    }
  });
  map.addLayer({
    id: labelId(slug),
    type: 'symbol',
    source: sid,
    'source-layer': SOURCE_LAYER,
    minzoom: LABEL_ZOOM,
    maxzoom: MAX_ZOOM,
    layout: {
      'text-field': ['to-string', ['coalesce', ['get', 'c'], '']],
      'text-size': 10,
      'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
      'text-allow-overlap': false,
      'text-ignore-placement': false,
      'symbol-placement': 'point'
    },
    paint: {
      'text-color': '#0f172a',
      'text-halo-color': 'rgba(255,255,255,0.85)',
      'text-halo-width': 1.6
    },
    filter: ['all',
      ['>', ['length', ['to-string', ['coalesce', ['get', 'c'], '']]], 0],
      ['<=', ['length', ['to-string', ['coalesce', ['get', 'c'], '']]], 18]
    ]
  });
  mounted.set(slug, true);
}

function unmountSlug(map, slug) {
  [labelId(slug), lineId(slug), fillId(slug)].forEach((id) => {
    if (map.getLayer(id)) map.removeLayer(id);
  });
  const sid = sourceId(slug);
  if (map.getSource(sid)) map.removeSource(sid);
  mounted.delete(slug);
}

/** Đồng bộ lớp GL với tập slug đang bật (gọi từ qhctPhanLoLayer.setQhctPhanLoSlugs). */
export function syncQhctPhanLoGl(slugs, mapArg) {
  const map = resolveMap(mapArg);
  if (!map) return;
  boundMap = map;
  const want = new Set([...(slugs || [])].map((s) => String(s || '').trim()).filter(Boolean));
  [...mounted.keys()].forEach((slug) => {
    if (!want.has(slug)) unmountSlug(map, slug);
  });
  want.forEach((slug) => {
    try { mountSlug(map, slug); }
    catch (err) { console.warn(`[phanlo-gl] ${slug}`, err); }
  });
  if (!want.size) clearPopup();
  else bindClick(map);
}

export function initQhctPhanLoGl(map) {
  boundMap = resolveMap(map);
  if (!boundMap) return;
  bindClick(boundMap);
}

export function qhctPhanLoGlLabel() {
  return PHANLO_LABEL;
}
