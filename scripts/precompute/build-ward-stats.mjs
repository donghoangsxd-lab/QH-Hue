#!/usr/bin/env node
/**
 * Khung ward_stats.json — thống kê phường/xã precompute (thay/ bổ sung GEE kỳ cố định).
 * Bước 4: skeleton + số liệu có sẵn từ constants.WARD_AREA_KM2; dân số/phủ để trống chờ nguồn.
 *
 *   node scripts/precompute/build-ward-stats.mjs [--sample]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { wardProfile, qcvnRadiusTable } from './lib/qcvn-radii.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(__dirname, 'out');
const require = createRequire(import.meta.url);
const constants = require(path.resolve(__dirname, '../../config/constants.js'));
const sample = process.argv.includes('--sample');

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const areas = constants.WARD_AREA_KM2 || {};
  const wards = Object.entries(areas).map(([name, areaKm2]) => ({
    name,
    areaKm2,
    profile: wardProfile(name),
    // Chỗ chờ: dân số HT/QH, độ phủ theo mã QCVN, km đường — điền khi có nguồn tĩnh / kỳ GEE cố định
    popHT: null,
    popQH: null,
    coverageByCode: null,
    roadKm: null,
    geePeriod: null
  }));

  // Mẫu: chỉ vài phường trung tâm
  const list = sample
    ? wards.filter(w => /Thuận Hóa|Vỹ Dạ|An Cựu|Phú Xuân/.test(w.name))
    : wards;

  const payload = {
    v: 1,
    kind: 'ward_stats_skeleton',
    note: [
      'Skeleton bước 4 MapLibre. Không gọi GEE.',
      'GEE còn lại (mục 11 migration): tile theo kỳ cố định + điền pop/coverage vào file này.',
      'Trigger tính lại: đổi điểm TRUE, QCVN, mạng đường, hoặc DEM — chạy script thủ công, không cron.'
    ].join(' '),
    qcvnCodes: qcvnRadiusTable().codesToCheck,
    builtAt: new Date().toISOString(),
    wardCount: list.length,
    wards: list
  };

  const base = sample ? 'ward-stats-sample' : 'ward-stats';
  const outPath = path.join(OUT, `${base}.json`);
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  const report = { bytes: fs.statSync(outPath).size, wards: list.length, path: outPath };
  fs.writeFileSync(path.join(OUT, `${base}.report.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(err => { console.error(err); process.exit(1); });
