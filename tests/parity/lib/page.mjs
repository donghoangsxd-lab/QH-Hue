/** Helpers trang parity: đóng Giới thiệu, gắn map, phát hiện engine. */

export function engineUrl(baseUrl, engine) {
  const u = new URL(baseUrl.includes('://') ? baseUrl : `https://${baseUrl}`);
  if (!u.pathname || u.pathname === '') u.pathname = '/';
  // Bước 13: mặc định MapLibre. Leaflet phải ép ?engine=leaflet (không còn dựa vào «không có param»).
  if (engine === 'leaflet') u.searchParams.set('engine', 'leaflet');
  else if (engine === 'maplibre') u.searchParams.set('engine', 'maplibre');
  else u.searchParams.delete('engine');
  // Tránh intro auto + PWA prompt khi đo.
  u.searchParams.set('parity', '1');
  return u.toString();
}

export async function closeIntro(page) {
  await page.evaluate(() => {
    try {
      localStorage.setItem('qhhue_intro_off', '1');
      sessionStorage.setItem('qh_mobile_fs_dismiss', '1');
    } catch { /* private */ }
    document.getElementById('introOverlay')?.remove();
    document.body.classList.remove('intro-open');
    document.getElementById('overviewPanel')?.setAttribute('hidden', '');
    document.body.classList.remove('overview-open');
    const btn =
      document.getElementById('btnOverviewClose')
      || document.querySelector('#overviewPanel .ov-close')
      || document.querySelector('[data-overview-close]');
    btn?.click();
    const introBtn = document.getElementById('btnIntro');
    if (introBtn && introBtn.getAttribute('aria-pressed') === 'true') introBtn.click();
  });
  await page.waitForTimeout(200);
}

export async function gotoApp(page, baseUrl, engine, { timeout = 120000 } = {}) {
  const url = engineUrl(baseUrl, engine);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
  await closeIntro(page);
  await page.waitForSelector('#map', { timeout: 60000 }).catch(() => {});
  // MapLibre STEP 1: chờ bootstrap __maplibreProto (hoặc rõ ràng vẫn Leaflet).
  if (engine === 'maplibre') {
    await page.waitForFunction(() => {
      if (window.__maplibreProto?.map) return true;
      if (document.querySelector('#map.leaflet-container') && !document.querySelector('canvas.maplibregl-canvas')) {
        return true; // param bị bỏ qua → Leaflet
      }
      return false;
    }, null, { timeout: 90000 }).catch(() => {});
    await page.waitForTimeout(800);
  }
  await closeIntro(page);
  return url;
}

/**
 * Engine đang chạy trên trang (không tin param URL một mình).
 * MapLibre độc lập: __maplibreProto / #map.maplibre-proto / canvas.maplibregl-canvas
 *   và KHÔNG còn #map.leaflet-container.
 * Basemap MapLibre nhúng trong Leaflet không tính là engine=maplibre.
 */
export async function detectActiveEngine(page) {
  return page.evaluate(() => {
    const raw = String(new URLSearchParams(location.search).get('engine') || '').toLowerCase();
    const param = (raw === 'leaflet' || raw === 'maplibre') ? raw : 'maplibre';
    const mapEl = document.getElementById('map');
    const hasLeafletContainer = !!(
      mapEl?.classList?.contains('leaflet-container')
      || document.querySelector('#map.leaflet-container')
    );
    const hasMaplibreCanvas = !!document.querySelector(
      '#map canvas.maplibregl-canvas, #map .maplibregl-canvas, canvas.maplibregl-canvas'
    );
    const hasMaplibreProtoMarker = !!(
      window.__maplibreProto?.map
      || mapEl?.classList?.contains('maplibre-proto')
      || mapEl?.classList?.contains('maplibregl-map')
      || document.getElementById('maplibreProtoBar')
      || window.__QH_ENGINE__ === 'maplibre'
      || window.__qhMapEngine === 'maplibre'
      || document.documentElement.dataset.engine === 'maplibre'
    );
    // Basemap plugin: canvas maplibre nằm trong pane Leaflet — vẫn có leaflet-container.
    const nativeMaplibre = hasMaplibreProtoMarker || (hasMaplibreCanvas && !hasLeafletContainer);
    const active = nativeMaplibre
      ? 'maplibre'
      : hasLeafletContainer
        ? 'leaflet'
        : (hasMaplibreCanvas ? 'maplibre' : 'unknown');

    return {
      requested: param,
      active,
      engineActive: active === param,
      maplibreReady: active === 'maplibre',
      hasLeafletMap: hasLeafletContainer,
      hasNativeGl: nativeMaplibre,
      hasMaplibreCanvas,
      hasMaplibreProto: !!window.__maplibreProto?.map,
      markers: {
        __maplibreProto: !!window.__maplibreProto,
        maplibreProtoClass: !!mapEl?.classList?.contains('maplibre-proto'),
        maplibreProtoBar: !!document.getElementById('maplibreProtoBar'),
        leafletContainer: hasLeafletContainer
      }
    };
  });
}

export async function bindLeafletMap(page) {
  return page.evaluate(async () => {
    // MapLibre STEP 5: facade gắn sẵn trong shell.js
    if (window.__maplibreProto?.map && window.__qhParityMap?.getCenter) {
      return typeof window.__qhParityMap.setView === 'function';
    }
    if (window.__maplibreProto?.map) {
      const m = window.__maplibreProto.map;
      const facade = {
        getCenter() {
          const c = m.getCenter();
          return { lat: c.lat, lng: c.lng };
        },
        getZoom() { return m.getZoom(); },
        setView(latlng, z) {
          const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
          const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
          m.jumpTo({ center: [lng, lat], zoom: z ?? m.getZoom() });
          return facade;
        },
        getContainer() { return m.getContainer(); },
        latLngToContainerPoint(latlng) {
          const lat = Array.isArray(latlng) ? latlng[0] : latlng.lat;
          const lng = Array.isArray(latlng) ? latlng[1] : latlng.lng;
          const p = m.project([lng, lat]);
          return { x: p.x, y: p.y };
        }
      };
      window.__qhParityMap = facade;
      window.__qhParityBindMap = () => facade;
      return true;
    }
    try {
      const { map } = await import('./js/mapEngine.js');
      let planMap = null;
      let getViewMode = () => 'HT';
      try {
        const pm = await import('./js/planMap.js');
        planMap = pm.planMap;
        if (typeof pm.getViewMode === 'function') getViewMode = pm.getViewMode;
      } catch { /* */ }
      window.__qhParityMap = (getViewMode() === 'QH' && planMap) ? planMap : map;
      window.__qhParityBindMap = () => {
        window.__qhParityMap = (getViewMode() === 'QH' && planMap) ? planMap : map;
        return window.__qhParityMap;
      };
      return !!(window.__qhParityMap && typeof window.__qhParityMap.setView === 'function');
    } catch {
      return false;
    }
  });
}

export async function setView(page, { lat, lng, z }) {
  await page.evaluate(async ({ lat, lng, z }) => {
    if (window.__maplibreProto?.map) {
      const map = window.__maplibreProto.map;
      map.jumpTo({ center: [lng, lat], zoom: z });
      await new Promise((r) => {
        if (map.loaded() && !map.isMoving()) {
          map.once('idle', r);
          // idle có thể đã qua
          setTimeout(r, 400);
        } else {
          map.once('idle', r);
          setTimeout(r, 2500);
        }
      });
      return;
    }
    const m = (typeof window.__qhParityBindMap === 'function'
      ? window.__qhParityBindMap()
      : window.__qhParityMap);
    if (!m) return;
    m.setView([lat, lng], z, { animate: false });
    m.fire?.('moveend');
    m.fire?.('zoomend');
  }, { lat, lng, z });
  await page.waitForTimeout(400);
}

export async function openAxis(page, axis = 'quyhoach') {
  // Click thật: droplist mag (desktop — #axisDock thường ẩn); không gọi showAxis nội bộ.
  await page.waitForFunction(
    () => !document.body.classList.contains('right-collapsed'),
    null,
    { timeout: 10000 }
  ).catch(() => {});
  for (let i = 0; i < 3; i++) {
    const onAxis = await page.evaluate(
      (want) => document.getElementById('layerMain')?.dataset?.active === want
        || document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
      axis
    );
    if (onAxis) return;
    await page.locator('#layerMagTrack .is-current, #layerTitleBtn, #layerMagBtn').first()
      .click({ force: true }).catch(() => {});
    await page.waitForTimeout(120);
    await page.locator(`#layerMagMenu [data-mag-go="${axis}"]`).first().click({ force: true }).catch(() => {});
    await page.waitForTimeout(220);
  }
}

/**
 * Đọc màu pixel đã composite tại lat/lng.
 * WebGL (MapLibre) không đọc được qua drawImage khi preserveDrawingBuffer=false —
 * dùng screenshot clip CSS (Playwright) + giải PNG.
 */
export async function samplePixelColor(page, { lat, lng }) {
  const loc = await page.evaluate(({ lat, lng }) => {
    if (window.__maplibreProto?.map) {
      const map = window.__maplibreProto.map;
      const pt = map.project([lng, lat]);
      const canvas = map.getCanvas();
      const rect = canvas.getBoundingClientRect();
      return {
        engine: 'maplibre',
        x: rect.left + pt.x,
        y: rect.top + pt.y,
        ok: Number.isFinite(pt.x) && Number.isFinite(pt.y)
      };
    }
    const m = window.__qhParityMap || window.__qhParityBindMap?.();
    if (m && typeof m.latLngToContainerPoint === 'function') {
      const pt = m.latLngToContainerPoint([lat, lng]);
      const mapEl = document.getElementById('map');
      const rect = mapEl.getBoundingClientRect();
      return {
        engine: 'leaflet',
        x: rect.left + pt.x,
        y: rect.top + pt.y,
        ok: true
      };
    }
    return { engine: 'unknown', ok: false };
  }, { lat, lng });

  if (!loc?.ok) {
    return { engine: loc?.engine || 'unknown', hex: null, error: 'no-map-project' };
  }

  const { centerPixelHex } = await import('./png-pixel.mjs');
  const size = 7;
  const clip = {
    x: Math.max(0, Math.floor(loc.x - Math.floor(size / 2))),
    y: Math.max(0, Math.floor(loc.y - Math.floor(size / 2))),
    width: size,
    height: size
  };
  try {
    const buf = await page.screenshot({ type: 'png', clip });
    const pix = centerPixelHex(buf);
    return { engine: loc.engine, ...pix, clip };
  } catch (err) {
    return { engine: loc.engine, hex: null, error: String(err && err.message || err), clip };
  }
}

export const FIXED_SPOTS = [
  { id: 'hue-center', name: 'Huế trung tâm', lat: 16.4637, lng: 107.5905 },
  { id: 'kim-long', name: 'Kim Long', lat: 16.4653, lng: 107.5612 },
  { id: 'phu-bai', name: 'Phú Bài', lat: 16.3908, lng: 107.6942 }
];

export const SOAK_WAYPOINTS = [
  { name: 'hue', lat: 16.4637, lng: 107.5905, z: 13 },
  { name: 'phu-loc', lat: 16.2680, lng: 107.8760, z: 14 },
  { name: 'chan-may', lat: 16.3300, lng: 108.0150, z: 13 },
  { name: 'phu-loc-2', lat: 16.2750, lng: 107.8680, z: 13 },
  { name: 'hue-2', lat: 16.4550, lng: 107.5800, z: 14 }
];

/** Màu fallback tô đặc khi feature-state thiếu (MapLibre STEP 1). */
export const TT16_FALLBACK_HEX = '#94a3b8';
