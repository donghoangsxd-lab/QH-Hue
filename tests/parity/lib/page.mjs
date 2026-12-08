/** Helpers trang parity: đóng Giới thiệu, gắn map, phát hiện engine. */

export function engineUrl(baseUrl, engine) {
  const u = new URL(baseUrl.includes('://') ? baseUrl : `https://${baseUrl}`);
  if (!u.pathname || u.pathname === '') u.pathname = '/';
  if (engine && engine !== 'leaflet') u.searchParams.set('engine', engine);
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
  await closeIntro(page);
  return url;
}

/**
 * Engine đang chạy trên trang.
 * - leaflet: container Leaflet chính (mặc định production)
 * - maplibre: engine GL độc lập (public/js/maplibre) — chưa có thì null
 * Basemap MapLibre nhúng trong Leaflet không tính là engine=maplibre.
 */
export async function detectActiveEngine(page) {
  return page.evaluate(async () => {
    const param = new URLSearchParams(location.search).get('engine') || 'leaflet';
    const hasLeafletMap = !!(
      document.querySelector('#map.leaflet-container')
      || (window.L && document.getElementById('map')?.classList?.contains('leaflet-container'))
    );
    let maplibreModule = false;
    try {
      await import('./js/maplibre/engine.js');
      maplibreModule = true;
    } catch {
      try {
        await import('./js/maplibre/index.js');
        maplibreModule = true;
      } catch { /* chưa có */ }
    }
    const hasNativeGl =
      !!document.querySelector('#map.maplibregl-map')
      || !!document.querySelector('#map > .maplibregl-canvas-container')
      || !!(window.__QH_ENGINE__ === 'maplibre')
      || !!(document.documentElement.dataset.engine === 'maplibre');

    const active = (param === 'maplibre' && (hasNativeGl || maplibreModule) && !hasLeafletMap)
      ? 'maplibre'
      : hasLeafletMap
        ? 'leaflet'
        : (hasNativeGl ? 'maplibre' : 'unknown');

    return {
      requested: param,
      active,
      maplibreReady: param === 'maplibre' && active === 'maplibre',
      hasLeafletMap,
      hasNativeGl,
      maplibreModule
    };
  });
}

export async function bindLeafletMap(page) {
  return page.evaluate(async () => {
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
  await page.evaluate(({ lat, lng, z }) => {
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
  await page.evaluate((want) => {
    if (document.body.classList.contains('right-collapsed')) {
      document.querySelector(`#axisDock [data-axis-dock="${want}"]`)?.click();
    }
  }, axis);
  await page.waitForFunction(
    () => !document.body.classList.contains('right-collapsed'),
    null,
    { timeout: 10000 }
  ).catch(() => {});
  const onAxis = await page.evaluate(
    (want) => document.querySelector('#layerMagTrack .is-current')?.dataset.mainTab === want,
    axis
  );
  if (!onAxis) {
    await page.locator('#layerMagTrack .is-current').click({ force: true }).catch(() => {});
    await page.locator(`#layerMagMenu:not([hidden]) [data-mag-go="${axis}"]`).click().catch(() => {});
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
