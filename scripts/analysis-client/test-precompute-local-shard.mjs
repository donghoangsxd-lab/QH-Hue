#!/usr/bin/env node
/**
 * Đo thực tế 1 lượt vùng phục vụ trên artifact local pack-browser:
 * chỉ tải index + 1 shard (ghi số byte). Không gọi storage.googleapis.com.
 *
 *   node scripts/analysis-client/test-precompute-local-shard.mjs
 *   node scripts/analysis-client/test-precompute-local-shard.mjs --dir=C:/Users/User/qh-maplibre-upload/precompute
 *   node scripts/analysis-client/test-precompute-local-shard.mjs --id=CV-2863
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import {
  createAnalysisClient,
  STATUS
} from '../../public/js/workers/analysis.js';

function arg(name, def = null) {
  const p = process.argv.find((a) => a.startsWith(`--${name}=`));
  return p ? p.slice(name.length + 3) : def;
}

const DEFAULT_DIR = path.join(os.homedir(), 'qh-maplibre-upload', 'precompute');
const dir = path.resolve(arg('dir', DEFAULT_DIR));
const facilityId = arg('id', 'CV-2863');

if (!fs.existsSync(dir)) {
  console.error(`Thiếu thư mục artifact: ${dir}`);
  process.exit(1);
}
const manifestPath = path.join(dir, 'data-manifest.precompute.json');
if (!fs.existsSync(manifestPath)) {
  console.error(`Thiếu ${manifestPath}`);
  process.exit(1);
}

const rawManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

function contentType(filePath) {
  if (filePath.endsWith('.bin')) return 'application/octet-stream';
  if (filePath.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

/** Server tĩnh phục vụ đúng thư mục artifact — không proxy GCS. */
function startStaticServer(root) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
        // Cho phép /data/maplibre/precompute/<file> hoặc /<file>
        rel = rel.replace(/^data\/maplibre\/precompute\//, '');
        rel = rel.replace(/^maplibre\/precompute\//, '');
        if (rel === '' || rel.endsWith('/')) {
          res.writeHead(404); res.end('no'); return;
        }
        if (rel.includes('..') || path.isAbsolute(rel)) {
          res.writeHead(400); res.end('bad'); return;
        }
        const abs = path.join(root, rel);
        if (!abs.startsWith(root) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
          res.writeHead(404); res.end('missing'); return;
        }
        const buf = fs.readFileSync(abs);
        res.writeHead(200, {
          'Content-Type': contentType(abs),
          'Content-Length': buf.length,
          'Cache-Control': 'public, max-age=31536000, immutable'
        });
        res.end(buf);
      } catch (err) {
        res.writeHead(500); res.end(String(err.message || err));
      }
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, base: `http://127.0.0.1:${port}` });
    });
    server.on('error', reject);
  });
}

const { server, base } = await startStaticServer(dir);

// Rewrite URLs trong manifest → localhost (không đụng GCS)
const files = { ...(rawManifest.files || {}) };
const urls = {};
for (const key of Object.keys(files)) {
  const name = key.replace(/^maplibre\/precompute\//, '');
  const hash = typeof files[key] === 'string' ? files[key] : files[key]?.hash;
  urls[key] = `${base}/${name}?v=${hash || 'x'}`;
}
const localManifest = {
  algo: rawManifest.algo || 'sha1',
  hexLen: rawManifest.hexLen || 12,
  generatedAt: rawManifest.generatedAt,
  note: 'local static rewrite for test-precompute-local-shard',
  files,
  sizes: rawManifest.sizes || {},
  urls
};

const hits = [];
const fetchFn = async (url, init = {}) => {
  const u = String(url);
  assert.ok(!u.includes('storage.googleapis.com'), `cấm GCS: ${u}`);
  if (u.includes('manifest')) {
    const body = Buffer.from(JSON.stringify(localManifest));
    hits.push({ kind: 'manifest', url: u, bytes: body.length });
    return new Response(body, {
      status: 200,
      headers: { 'content-type': 'application/json', 'content-length': String(body.length) }
    });
  }
  const res = await fetch(u, init);
  const buf = Buffer.from(await res.arrayBuffer());
  const name = u.replace(/^https?:\/\/[^/]+\//, '').split('?')[0];
  hits.push({ kind: 'artifact', url: u, name, bytes: buf.length, status: res.status });
  return new Response(buf, {
    status: res.status,
    headers: {
      'content-type': res.headers.get('content-type') || contentType(name),
      'content-length': String(buf.length)
    }
  });
};

try {
  const a = createAnalysisClient({
    forceInline: true,
    useCacheStorage: false,
    manifestUrl: 'fixture://local-manifest',
    fetch: fetchFn,
    artifactUrls: urls
  });

  const meta = await a.ensureManifest();
  assert.equal(meta.ok, true);
  assert.ok(meta.serviceAreasIndexKey, 'manifest phải có serviceAreasIndex');
  console.log('indexKey:', meta.serviceAreasIndexKey);
  console.log('roadGraphBinKey:', meta.roadGraphBinKey);

  hits.length = 0;
  const r = await a.serviceArea({ facilityId });
  assert.equal(r.ok, true, r.reason || 'serviceArea failed');
  assert.equal(r.status, STATUS.OK);
  assert.equal(r.artifactMode, 'shard');
  assert.equal(String(r.facility.id), facilityId);

  const artifactHits = hits.filter((h) => h.kind === 'artifact');
  const names = artifactHits.map((h) => h.name);
  console.log('Fetched files:', names.join(', '));
  console.log('Bytes per file:', artifactHits.map((h) => `${h.name}=${h.bytes}`).join(', '));

  assert.equal(artifactHits.length, 2, `expect index + 1 shard, got ${artifactHits.length}: ${names.join(', ')}`);
  assert.ok(names.some((n) => n.startsWith('service-areas-index.')), 'thiếu index');
  assert.ok(names.some((n) => n.startsWith('service-areas.') && !n.startsWith('service-areas-index.')), 'thiếu shard');
  assert.ok(!names.some((n) => n.includes('road-graph')), 'vùng phục vụ facility không được tải road-graph');
  assert.ok(!names.some((n) => n === 'service-areas.json'), 'không tải monolith');

  const indexBytes = artifactHits.find((h) => h.name.startsWith('service-areas-index.')).bytes;
  const shardBytes = artifactHits.find((h) => h.name.startsWith('service-areas.') && !h.name.startsWith('service-areas-index.')).bytes;
  const totalBytes = indexBytes + shardBytes;

  // Lần 2 cùng id → 0 byte mạng (memory)
  hits.length = 0;
  const r2 = await a.serviceArea({ facilityId });
  assert.equal(r2.ok, true);
  const secondNet = hits.filter((h) => h.kind === 'artifact');
  assert.equal(secondNet.length, 0, 'lần 2 phải cache bộ nhớ');

  const report = {
    dir,
    facilityId,
    artifactMode: r.artifactMode,
    indexKey: r.indexKey,
    shardKey: r.shardKey,
    indexBytes,
    shardBytes,
    totalBytes,
    secondPassNetworkFiles: secondNet.length,
    note: '1 lượt vùng phục vụ = index + 1 shard; không GCS'
  };
  console.log(JSON.stringify(report, null, 2));

  const outDir = path.join(process.cwd(), 'scripts', 'analysis-client', 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'client-shard-load-report.json');
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(`Wrote ${outFile}`);
  console.log(`PASS local shard load: ${totalBytes} bytes (index ${indexBytes} + shard ${shardBytes})`);
  a.dispose();
} finally {
  server.close();
}
