/**
 * Lấy cao độ nền từ ô Terrarium AWS (SRTM/GMTED) — cùng công thức floodSim/terrainLayer.
 * Không gọi GEE ở bước này; production floodSim ưu tiên FABDEM qua GEE (ghi chú parity trong docs).
 */
import { PNG } from 'pngjs';

const AWS = 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium';
const Z = 12; // khớp POINT_ZOOM trong floodSim.js (~36 m/pixel, sát DEM 30 m)

export function lngLatToTile(lng, lat, z = Z) {
  const n = 2 ** z;
  const x = Math.floor((lng + 180) / 360 * n);
  const latRad = lat * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n);
  return { z, x, y };
}

export function elevFromTerrariumRGB(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

const tileCache = new Map();

async function loadTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const url = `${AWS}/${z}/${x}/${y}.png`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Terrarium HTTP ${res.status} ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const png = PNG.sync.read(buf);
  const elev = new Float32Array(256 * 256);
  for (let i = 0, q = 0; i < elev.length; i++, q += 4) {
    elev[i] = elevFromTerrariumRGB(png.data[q], png.data[q + 1], png.data[q + 2]);
  }
  tileCache.set(key, elev);
  return elev;
}

function pixelInTile(lng, lat, z, x, y) {
  const n = 2 ** z;
  const xf = (lng + 180) / 360 * n;
  const latRad = lat * Math.PI / 180;
  const yf = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n;
  const ix = Math.min(255, Math.max(0, Math.floor((xf - x) * 256)));
  const iy = Math.min(255, Math.max(0, Math.floor((yf - y) * 256)));
  return { ix, iy };
}

/** @param {{lat:number,lng:number}[]} points */
export async function sampleElevations(points, { zoom = Z, concurrency = 4 } = {}) {
  const byTile = new Map();
  points.forEach((p, idx) => {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return;
    const t = lngLatToTile(p.lng, p.lat, zoom);
    const key = `${t.z}/${t.x}/${t.y}`;
    if (!byTile.has(key)) byTile.set(key, { ...t, pts: [] });
    const { ix, iy } = pixelInTile(p.lng, p.lat, t.z, t.x, t.y);
    byTile.get(key).pts.push({ idx, ix, iy });
  });

  const out = new Array(points.length).fill(null);
  const jobs = [...byTile.values()];
  let i = 0;
  async function worker() {
    while (i < jobs.length) {
      const job = jobs[i++];
      try {
        const elev = await loadTile(job.z, job.x, job.y);
        for (const q of job.pts) {
          const v = elev[q.iy * 256 + q.ix];
          out[q.idx] = Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
        }
      } catch {
        for (const q of job.pts) out[q.idx] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, () => worker()));
  return out;
}

export function clearElevCache() {
  tileCache.clear();
}

export { Z as DEM_ZOOM };
