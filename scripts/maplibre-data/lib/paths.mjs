import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PIPELINE_DIR = path.resolve(SCRIPT_DIR, '..');
export const ROOT = path.resolve(PIPELINE_DIR, '..', '..');

export const DATA = path.join(ROOT, 'public', 'data');
export const OUT_DEFAULT = path.join(ROOT, '.cache', 'maplibre-data');

export const WARN_BYTES = 450 * 1024 * 1024;

export const TILE_ROOTS = {
  qhc: path.join(DATA, 'qhc10-tiles'),
  qhpk: path.join(DATA, 'qhpk-pilot'),
  qhct: path.join(DATA, 'qhct-tiles')
};

export const GEOJSON_CANDIDATES = (slug) => [
  path.join(ROOT, 'data', 'qhpk-pilot', slug, 'su-dung-dat.json'),
  path.join(ROOT, 'data', 'qhc10-src', slug, 'su-dung-dat.json'),
  path.join(ROOT, 'data', 'qhct-src', slug, 'su-dung-dat.json'),
  path.join(ROOT, 'public', 'data', 'projects', slug, 'su-dung-dat.json'),
  path.join(ROOT, '.cache', 'gishue', slug, 'su-dung-dat.json'),
  path.join(ROOT, 'data', 'chuyen-nganh', slug, 'sdd', 'quy-hoach', 'chuc-nang-su-dung-dat.geojson'),
  path.join(DATA, 'chuyen-nganh', slug, 'sdd', 'quy-hoach', 'chuc-nang-su-dung-dat.geojson')
];

/** Thư mục chứa su-dung-dat.json (GCS projects/<slug>/) → cùng chỗ với ranh-gioi.json. */
export const GCS_CACHE_DIR = path.join(ROOT, '.cache', 'gishue');
export const GCS_BUCKET_URL = 'https://storage.googleapis.com/hue-infra-data-us';

export const RANH_CANDIDATES = (slug) => [
  path.join(ROOT, 'data', 'qhpk-pilot', slug, 'ranh-gioi.json'),
  path.join(ROOT, 'data', 'qhc10-src', slug, 'ranh-gioi.json'),
  path.join(ROOT, 'data', 'qhct-src', slug, 'ranh-gioi.json'),
  path.join(ROOT, 'public', 'data', 'projects', slug, 'ranh-gioi.json'),
  path.join(GCS_CACHE_DIR, slug, 'ranh-gioi.json')
];

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function relPosix(abs, base = ROOT) {
  return path.relative(base, abs).split(path.sep).join('/');
}

export function fileSize(abs) {
  try {
    return fs.statSync(abs).size;
  } catch {
    return 0;
  }
}

export function parseArgs(argv = process.argv) {
  const out = { _: [] };
  for (let i = 2; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}
