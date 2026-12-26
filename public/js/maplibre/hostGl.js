/** Bản đồ MapLibre đang chạy, dùng chung cho các module khôi phục từ Leaflet. */

export function isMapLibreEngine() {
  return typeof document !== 'undefined'
    && (document.documentElement.dataset.engine === 'maplibre' || window.__qhMapEngine === 'maplibre');
}

export function mapGl() {
  return window.__maplibreProto?.map || null;
}

export function mlLib() {
  return window.maplibregl || window.__maplibreProto?.maplibregl || null;
}

export function mlReady() {
  return isMapLibreEngine() && !!mapGl();
}

export function emptyFc() {
  return { type: 'FeatureCollection', features: [] };
}

export function ensureGeoJson(map, sourceId, layerSpecs) {
  if (!map?.getSource) return false;
  if (!map.getSource(sourceId)) {
    map.addSource(sourceId, { type: 'geojson', data: emptyFc() });
  }
  (layerSpecs || []).forEach((spec) => {
    if (!map.getLayer(spec.id)) {
      try { map.addLayer(spec); } catch { /* style chưa sẵn */ }
    }
  });
  return !!map.getSource(sourceId);
}

export function setSourceData(map, sourceId, fc) {
  const src = map?.getSource?.(sourceId);
  if (src?.setData) src.setData(fc || emptyFc());
}

export function setLayerVis(map, layerIds, on) {
  (layerIds || []).forEach((id) => {
    if (!map?.getLayer?.(id)) return;
    try { map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); } catch { /* */ }
  });
}

export function latLngOf(e) {
  const ll = e?.lngLat || e?.latlng;
  if (!ll) return null;
  const lat = Number(ll.lat);
  const lng = Number(ll.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

export function centroidOfGeom(geom) {
  if (!geom) return null;
  const ring = geom.type === 'Polygon' ? geom.coordinates?.[0]
    : geom.type === 'MultiPolygon' ? geom.coordinates?.[0]?.[0]
      : null;
  if (!ring?.length) return null;
  let x = 0;
  let y = 0;
  let n = 0;
  ring.forEach((c) => {
    if (!Number.isFinite(+c[0]) || !Number.isFinite(+c[1])) return;
    x += +c[0];
    y += +c[1];
    n += 1;
  });
  if (!n) return null;
  return { lng: x / n, lat: y / n };
}

export function fitLngLats(map, pairs, opts = {}) {
  if (!map?.fitBounds || !pairs?.length) return;
  const lngs = pairs.map((p) => +p[0]);
  const lats = pairs.map((p) => +p[1]);
  map.fitBounds(
    [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
    { padding: opts.padding || 40, maxZoom: opts.maxZoom || 18 }
  );
}

let htmlPopup = null;

/** Popup HTML trên MapLibre (thay L.popup khi không có bản đồ Leaflet). */
export function openGlHtmlPopup(lng, lat, html, opts = {}) {
  const m = mapGl();
  const ML = mlLib();
  if (!m || !ML?.Popup) return null;
  try { htmlPopup?.remove?.(); } catch { /* */ }
  htmlPopup = new ML.Popup({
    closeButton: true,
    maxWidth: opts.maxWidth || '260px',
    className: opts.className || 'gba-floor-pop'
  })
    .setLngLat([Number(lng), Number(lat)])
    .setHTML(html)
    .addTo(m);
  return htmlPopup;
}

export function closeGlHtmlPopup() {
  try { htmlPopup?.remove?.(); } catch { /* */ }
  htmlPopup = null;
}

export function glHtmlPopupEl() {
  return htmlPopup?.getElement?.() || null;
}
