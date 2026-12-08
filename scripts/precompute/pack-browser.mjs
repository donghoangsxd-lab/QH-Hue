#!/usr/bin/env node
/**
 * Đóng gói artifact nhẹ cho trình duyệt → ~/qh-maplibre-upload/precompute/
 * (hoặc --out=). Không ghi GCS.
 *
 * - service-areas: tách theo loại + shard nếu gzip > budget (~1.8 MB)
 * - road-graph: chỉ .bin (bỏ JSON khỏi gói upload)
 * - coverage / flood / ward-stats: giữ JSON; ghi kích thước gzip/brotli
 *
 *   node scripts/precompute/pack-browser.mjs
 *   node scripts/precompute/pack-browser.mjs --src=scripts/precompute/out
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SRC = path.join(__dirname, 'out');
const GZIP_SHARD_BUDGET = 1_800_000; // mục tiêu < 2 MB/lượt (gzip)

function arg(name, def = null) {
  const p = process.argv.find(a => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}

function sha1_12(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function gzip9(buf) {
  return zlib.gzipSync(buf, { level: 9 });
}

function brotli11(buf) {
  return zlib.brotliCompressSync(buf, {
    params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 }
  });
}

function sizesOf(buf) {
  const gz = gzip9(buf);
  const br = brotli11(buf);
  return {
    bytes: buf.length,
    gzipBytes: gz.length,
    brotliBytes: br.length,
    mb: +(buf.length / 1e6).toFixed(3),
    gzipMB: +(gz.length / 1e6).toFixed(3),
    brotliMB: +(br.length / 1e6).toFixed(3),
    gz,
    br
  };
}

function roundCoord(n) {
  return Math.round(Number(n) * 1e5) / 1e5;
}

function roundGeom(geom) {
  if (!geom) return null;
  const walk = (c) => {
    if (!Array.isArray(c)) return c;
    if (typeof c[0] === 'number') return [roundCoord(c[0]), roundCoord(c[1])];
    return c.map(walk);
  };
  return { type: geom.type, coordinates: walk(geom.coordinates) };
}

function codeFileSafe(code) {
  return String(code).replace(/[^A-Za-z0-9._-]+/g, '_');
}

function writeVersioned(destDir, logicalName, buf, files, sizes, urls, sums, warnings, report, extra = {}) {
  const ext = path.extname(logicalName);
  const stem = path.basename(logicalName, ext);
  const hash12 = sha1_12(buf);
  const versioned = `${stem}.${hash12}${ext}`;
  fs.writeFileSync(path.join(destDir, versioned), buf);
  // Optional precompressed siblings (CDN có thể dùng hoặc đo đối chiếu)
  const sz = sizesOf(buf);
  fs.writeFileSync(path.join(destDir, `${versioned}.gz`), sz.gz);
  fs.writeFileSync(path.join(destDir, `${versioned}.br`), sz.br);

  const key = `maplibre/precompute/${versioned}`;
  files[key] = hash12;
  sizes[key] = buf.length;
  urls[key] = `/data/maplibre/precompute/${versioned}?v=${hash12}`;
  sums.push(`${sha256(buf)}  ${versioned}`);
  if (buf.length > 5 * 1024 * 1024) warnings.push(`${versioned} ${sz.mb} MB thô > 5 MB`);
  if (sz.gzipBytes > 2 * 1024 * 1024) warnings.push(`${versioned} gzip ${sz.gzipMB} MB > 2 MB`);

  const row = {
    logical: logicalName,
    versioned,
    key,
    bytes: buf.length,
    mb: sz.mb,
    gzipMB: sz.gzipMB,
    brotliMB: sz.brotliMB,
    hash12,
    ...extra
  };
  report.push(row);
  return { versioned, key, hash12, ...sz, ...extra };
}

function splitServiceAreas(monolith, destDir, ctx) {
  const { files, sizes, urls, sums, warnings, report } = ctx;
  const byType = monolith.byType || {};
  const items = monolith.items || [];
  const itemsByType = new Map();
  for (const it of items) {
    const t = it.type || 'unknown';
    if (!itemsByType.has(t)) itemsByType.set(t, []);
    itemsByType.get(t).push(it);
  }

  const index = {
    v: 1,
    builtAt: new Date().toISOString(),
    sourceBuiltAt: monolith.builtAt || null,
    padM: monolith.padM,
    polygonMethod: monolith.polygonMethod,
    facilities: items.length,
    gzipShardBudgetBytes: GZIP_SHARD_BUDGET,
    note: 'Tách theo loại; shard khi gzip ước lượng > budget. Client STEP 7: nạp index → 1 shard theo facilityId (không nạp monolith 87 MB).',
    types: {},
    byId: {}
  };

  const typeReports = [];

  for (const [code, bucket] of Object.entries(byType)) {
    const typeItems = (itemsByType.get(code) || []).map(it => ({
      id: it.id,
      type: it.type,
      name: it.name,
      ward: it.ward,
      lat: it.lat,
      lng: it.lng,
      radiusM: it.radiusM,
      snapM: it.snapM,
      reachedNodes: it.reachedNodes,
      reachedEdges: it.reachedEdges
    }));
    const polys = (bucket.polygons || []).map(p => ({
      id: p.id,
      geometry: roundGeom(p.geometry)
    }));

    // Ước số shard từ gzip cả loại
    const probe = {
      v: 1,
      code,
      padM: monolith.padM,
      polygonMethod: monolith.polygonMethod,
      facilities: typeItems.length,
      items: typeItems,
      byType: {
        [code]: { code, count: typeItems.length, polygons: polys }
      }
    };
    const probeBuf = Buffer.from(JSON.stringify(probe));
    const probeGz = gzip9(probeBuf).length;
    const nShards = Math.max(1, Math.ceil(probeGz / GZIP_SHARD_BUDGET));

    const shardMeta = [];
    const safe = codeFileSafe(code);
    for (let s = 0; s < nShards; s++) {
      const itemsShard = typeItems.filter((_, i) => i % nShards === s);
      const idSet = new Set(itemsShard.map(it => String(it.id)));
      const polysShard = polys.filter(p => idSet.has(String(p.id)));
      const payload = {
        v: 1,
        code,
        shard: s,
        shardCount: nShards,
        padM: monolith.padM,
        polygonMethod: monolith.polygonMethod,
        facilities: itemsShard.length,
        items: itemsShard,
        byType: {
          [code]: {
            code,
            count: itemsShard.length,
            polygons: polysShard
          }
        }
      };
      const buf = Buffer.from(JSON.stringify(payload));
      const logical = nShards === 1
        ? `service-areas.${safe}.json`
        : `service-areas.${safe}.${s}.json`;
      const written = writeVersioned(destDir, logical, buf, files, sizes, urls, sums, warnings, report, {
        kind: 'service-areas-shard',
        code,
        shard: s,
        shardCount: nShards,
        facilities: itemsShard.length,
        polygons: polysShard.length
      });
      shardMeta.push({
        shard: s,
        file: written.versioned,
        key: written.key,
        count: itemsShard.length,
        polygons: polysShard.length,
        bytes: written.bytes,
        gzipBytes: written.gzipBytes,
        brotliBytes: written.brotliBytes
      });
      for (const it of itemsShard) {
        index.byId[String(it.id)] = {
          type: code,
          shard: s,
          file: written.versioned,
          radiusM: it.radiusM,
          lat: it.lat,
          lng: it.lng
        };
      }
    }

    index.types[code] = {
      count: typeItems.length,
      polygons: polys.length,
      shardCount: nShards,
      probeGzipBytes: probeGz,
      shards: shardMeta
    };
    typeReports.push({
      code,
      count: typeItems.length,
      shardCount: nShards,
      probeGzipMB: +(probeGz / 1e6).toFixed(3),
      maxShardGzipMB: +Math.max(...shardMeta.map(s => s.gzipBytes / 1e6)).toFixed(3)
    });
  }

  const indexBuf = Buffer.from(JSON.stringify(index));
  const indexWritten = writeVersioned(
    destDir,
    'service-areas-index.json',
    indexBuf,
    files,
    sizes,
    urls,
    sums,
    warnings,
    report,
    { kind: 'service-areas-index', facilities: items.length, types: Object.keys(index.types).length }
  );

  return { indexWritten, typeReports, index };
}

async function main() {
  const srcDir = path.resolve(arg('src', DEFAULT_SRC));
  const destDir = path.resolve(arg('out', path.join(os.homedir(), 'qh-maplibre-upload', 'precompute')));
  fs.mkdirSync(destDir, { recursive: true });

  // Xóa bản upload cũ của precompute (giữ báo cáo nếu cần — làm sạch để khỏi lẫn hash cũ)
  for (const name of fs.readdirSync(destDir)) {
    if (/\.(json|bin|gz|br|txt)$/.test(name)) {
      fs.unlinkSync(path.join(destDir, name));
    }
  }

  const files = {};
  const sizes = {};
  const urls = {};
  const sums = [];
  const warnings = [];
  const report = [];
  const beforeAfter = [];
  const ctx = { files, sizes, urls, sums, warnings, report };

  const saPath = path.join(srcDir, 'service-areas.json');
  if (!fs.existsSync(saPath)) {
    console.error(`Thiếu ${saPath} — chạy build-service-areas.mjs trước`);
    process.exit(1);
  }
  console.log('Đọc service-areas monolith…');
  const t0 = Date.now();
  const monolithBuf = fs.readFileSync(saPath);
  const monolith = JSON.parse(monolithBuf.toString('utf8'));
  const monoSz = sizesOf(monolithBuf);
  beforeAfter.push({
    artifact: 'service-areas',
    before: { file: 'service-areas.json', ...pickSize(monoSz) },
    afterStrategy: 'split-by-type + shard gzip≤1.8MB + round coords 1e-5'
  });
  const sa = splitServiceAreas(monolith, destDir, ctx);
  console.log(`service-areas tách xong ${(Date.now() - t0) / 1000}s, ${sa.typeReports.length} loại`);

  // road-graph.bin only
  const binPath = path.join(srcDir, 'road-graph.bin');
  const jsonPath = path.join(srcDir, 'road-graph.json');
  if (!fs.existsSync(binPath)) {
    console.error(`Thiếu ${binPath}`);
    process.exit(1);
  }
  const binBuf = fs.readFileSync(binPath);
  const binSz = sizesOf(binBuf);
  const jsonSz = fs.existsSync(jsonPath) ? sizesOf(fs.readFileSync(jsonPath)) : null;
  writeVersioned(destDir, 'road-graph.bin', binBuf, files, sizes, urls, sums, warnings, report, {
    kind: 'road-graph-bin',
    omitJson: true
  });
  beforeAfter.push({
    artifact: 'road-graph',
    before: {
      json: jsonSz ? pickSize(jsonSz) : null,
      bin: pickSize(binSz)
    },
    after: {
      upload: 'road-graph.bin only (bỏ JSON)',
      bin: pickSize(binSz),
      note: binSz.brotliBytes > 8 * 1024 * 1024
        ? 'brotli > 8 MB — cần tách ô (tile) cho Worker'
        : 'brotli ≤ 8 MB — chưa bắt buộc tách ô; đề xuất tile nếu muốn < 2 MB/lượt đẳng thời điểm click'
    }
  });
  if (binSz.brotliBytes > 8 * 1024 * 1024) {
    warnings.push(`road-graph.bin brotli ${binSz.brotliMB} MB > 8 MB — đề xuất tách ô`);
  }

  for (const name of ['coverage-grid.json', 'flood-table.json', 'ward-stats.json']) {
    const p = path.join(srcDir, name);
    if (!fs.existsSync(p)) {
      console.warn(`Bỏ qua thiếu ${name}`);
      continue;
    }
    const buf = fs.readFileSync(p);
    const sz = sizesOf(buf);
    writeVersioned(destDir, name, buf, files, sizes, urls, sums, warnings, report, {
      kind: name.replace('.json', '')
    });
    beforeAfter.push({
      artifact: name.replace('.json', ''),
      before: pickSize(sz),
      after: pickSize(sz),
      pmtilesHint: name === 'coverage-grid.json' && sz.gzipBytes > 1024 * 1024
        ? 'gzip > 1 MB — cân nhắc PMTiles'
        : name === 'coverage-grid.json'
          ? 'gzip ≤ 1 MB — giữ JSON'
          : undefined
    });
    if (name === 'coverage-grid.json' && sz.gzipBytes > 1024 * 1024) {
      warnings.push(`coverage-grid gzip ${sz.gzipMB} MB > 1 MB — cân nhắc PMTiles`);
    }
  }

  const runSummaryPath = path.join(srcDir, 'run-summary.json');
  const runSummary = fs.existsSync(runSummaryPath)
    ? JSON.parse(fs.readFileSync(runSummaryPath, 'utf8'))
    : null;

  const usageEstimate = {
    note: 'Ước MB tải lần đầu (CDN Content-Encoding gzip hoặc file .gz); cache immutable sau đó ≈ 0',
    viewFacilityServiceArea: {
      steps: ['service-areas-index.json', '1 shard service-areas.<loại>[.n].json'],
      typicalGzipMB: 'index ~0.05–0.2 + shard ≤ 1.8',
      worstGzipMB: Math.max(
        0,
        ...report.filter(r => r.kind === 'service-areas-shard').map(r => r.gzipMB || 0)
      ) + (report.find(r => r.kind === 'service-areas-index')?.gzipMB || 0)
    },
    viewIsochroneAtClick: {
      steps: ['road-graph.bin (Dijkstra + edge buffer runtime)'],
      gzipMB: binSz.gzipMB,
      brotliMB: binSz.brotliMB,
      note: 'Không cần service-areas; graph full Huế. Muốn < 2 MB → tách ô graph.'
    },
    viewCoverage: {
      steps: ['coverage-grid.json'],
      gzipMB: report.find(r => r.kind === 'coverage-grid')?.gzipMB ?? null,
      brotliMB: report.find(r => r.kind === 'coverage-grid')?.brotliMB ?? null
    },
    viewFlood: {
      steps: ['flood-table.json'],
      gzipMB: report.find(r => r.kind === 'flood-table')?.gzipMB ?? null
    }
  };

  const clientProposal = {
    doNotEditInThisPR: 'public/js/**',
    currentKeys: {
      serviceAreas: 'maplibre/analysis/service-areas.json',
      roadGraphBin: 'maplibre/analysis/road-graph.bin',
      roadGraphJson: 'maplibre/analysis/road-graph.json'
    },
    proposedKeys: {
      serviceAreasIndex: 'maplibre/precompute/service-areas-index.<hash>.json',
      serviceAreasShard: 'maplibre/precompute/service-areas.<code>[.<shard>].<hash>.json',
      roadGraphBin: 'maplibre/precompute/road-graph.<hash>.bin',
      dropRoadGraphJson: true
    },
    analysisJsChanges: [
      'Thêm ARTIFACT_KEYS.serviceAreasIndex; bỏ phụ thuộc monolith service-areas.json',
      'queryServiceArea({ facilityId }): ensureManifest → load index → resolve byId[file] → load 1 shard (cùng shape byType/items như hiện tại) → findFacility',
      'isochrone({ lat, lng, radiusM }): chỉ load road-graph.bin (đã có); không đụng service-areas',
      'Không còn fallback road-graph.json trên CDN (bin đủ)',
      'Accept-Encoding / hoặc fetch .gz + DecompressionStream nếu host không nén động'
    ],
    pmtilesAlternative: 'Chưa dựng PMTiles (không tippecanoe trên máy). Tách loại+shard giữ shape JSON analysis.js. PMTiles hợp khi cần lọc không gian nhiều feature/lượt — đổi loader sang pmtiles + thuộc tính id/type/radiusM.'
  };

  const manifest = {
    algo: 'sha1',
    hexLen: 12,
    generatedAt: new Date().toISOString(),
    note: 'MapLibre STEP 4 — gói trình duyệt (tách service-areas, bỏ road-graph.json). Chưa ghi GCS.',
    cacheControl: {
      manifest: 'no-cache, max-age=60',
      artifact: 'public, max-age=31536000, immutable'
    },
    count: Object.keys(files).length,
    files,
    sizes,
    urls,
    warnings,
    beforeAfter,
    typeReports: sa.typeReports,
    usageEstimate,
    clientProposal,
    buildTimesMs: runSummary?.timesMs || null,
    totalBuildMs: runSummary?.totalMs || null,
    report
  };

  fs.writeFileSync(path.join(destDir, 'SHA256SUMS.precompute.txt'), sums.join('\n') + '\n');
  fs.writeFileSync(path.join(destDir, 'data-manifest.precompute.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(path.join(destDir, 'pack-browser-report.json'), JSON.stringify({
    packagedAt: manifest.generatedAt,
    warnings,
    beforeAfter,
    typeReports: sa.typeReports,
    usageEstimate,
    clientProposal,
    report
  }, null, 2));

  console.log(JSON.stringify({
    destDir,
    count: manifest.count,
    warnings,
    usageEstimate,
    typeReports: sa.typeReports,
    beforeAfter
  }, null, 2));
}

function pickSize(sz) {
  return {
    bytes: sz.bytes,
    mb: sz.mb,
    gzipMB: sz.gzipMB,
    brotliMB: sz.brotliMB
  };
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
