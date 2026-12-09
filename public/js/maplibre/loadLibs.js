// Pin MapLibre GL + pmtiles (CDN ESM). Nạp khi boot MapLibre (mặc định bước 13; ?engine=maplibre vẫn chạy).

export const MAPLIBRE_VERSION = '5.24.0';
export const PMTILES_VERSION = '4.5.0';

const ML_CSS = `https://cdn.jsdelivr.net/npm/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css`;
const ML_JS = `https://cdn.jsdelivr.net/npm/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js`;
const PMTILES_ESM = `https://cdn.jsdelivr.net/npm/pmtiles@${PMTILES_VERSION}/+esm`;

function loadCss(href) {
  if ([...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.href === href || l.getAttribute('href') === href)) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => reject(new Error('maplibre css'));
    document.head.appendChild(link);
  });
}

function loadScript(src) {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => (window.maplibregl ? resolve(window.maplibregl) : reject(new Error('maplibre gl')));
    s.onerror = () => reject(new Error('maplibre script'));
    document.head.appendChild(s);
  });
}

let libsPromise = null;

export function loadMapLibreLibs() {
  if (libsPromise) return libsPromise;
  libsPromise = (async () => {
    await loadCss(ML_CSS);
    const maplibregl = await loadScript(ML_JS);
    const pm = await import(PMTILES_ESM);
    return { maplibregl, Protocol: pm.Protocol, PMTiles: pm.PMTiles };
  })();
  return libsPromise;
}
