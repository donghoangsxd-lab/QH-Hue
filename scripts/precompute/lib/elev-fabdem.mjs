/**
 * Cao độ nền FABDEM từ GCS GeoTIFF (cùng nguồn production floodSim ưu tiên).
 * URL công khai: dem/FABDEM-Hue.tif — chỉ GET, cache local gitignore.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_URL = 'https://storage.googleapis.com/hue-infra-data-us/dem/FABDEM-Hue.tif';
const DEFAULT_CACHE = path.join(__dirname, '../cache/FABDEM-Hue.tif');

export async function ensureFabdemTif(cachePath = DEFAULT_CACHE, url = DEFAULT_URL) {
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 1e6) {
    return cachePath;
  }
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  console.log(`GET FABDEM ${url}…`);
  const t0 = Date.now();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`FABDEM HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(cachePath, buf);
  console.log(`FABDEM ${(buf.length / 1e6).toFixed(1)} MB → ${cachePath} (${Date.now() - t0} ms)`);
  return cachePath;
}

/**
 * Sample elev (m) tại các điểm. Cần package `geotiff` (npm i geotiff — không sửa package.json app).
 * @returns {Promise<(number|null)[]>}
 */
export async function sampleFabdemElevations(points, { cachePath = DEFAULT_CACHE, url = DEFAULT_URL } = {}) {
  let fromArrayBuffer;
  try {
    ({ fromArrayBuffer } = await import('geotiff'));
  } catch {
    throw new Error('Thiếu package geotiff. Chạy: npm install geotiff --no-save');
  }
  const tifPath = await ensureFabdemTif(cachePath, url);
  const buf = fs.readFileSync(tifPath);
  const tiff = await fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const image = await tiff.getImage();
  const width = image.getWidth();
  const height = image.getHeight();
  const bbox = image.getBoundingBox(); // [minX, minY, maxX, maxY] = [west, south, east, north]
  const [west, south, east, north] = bbox;
  const rasters = await image.readRasters({ interleave: true });
  const data = rasters; // Float32 / Int16 interleaved single band
  const nodata = image.getGDALNoData();
  const noVal = nodata != null && nodata !== '' ? Number(nodata) : null;

  const out = new Array(points.length).fill(null);
  for (let i = 0; i < points.length; i++) {
    const { lat, lng } = points[i];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lng < west || lng > east || lat < south || lat > north) continue;
    const px = Math.min(width - 1, Math.max(0, Math.floor((lng - west) / (east - west) * width)));
    const py = Math.min(height - 1, Math.max(0, Math.floor((north - lat) / (north - south) * height)));
    const v = data[py * width + px];
    if (!Number.isFinite(v) || (noVal != null && v === noVal)) continue;
    out[i] = Math.round(Number(v) * 10) / 10;
  }
  return {
    elevs: out,
    meta: {
      source: 'FABDEM-Hue.tif (GCS)',
      url,
      width,
      height,
      bbox: { west, south, east, north },
      bytes: buf.length
    }
  };
}

export { DEFAULT_URL as FABDEM_URL, DEFAULT_CACHE as FABDEM_CACHE };
