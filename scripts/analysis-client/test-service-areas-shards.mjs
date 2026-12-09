#!/usr/bin/env node
/**
 * Unit test loader index + 1 shard (fixture vài KB, không GCS).
 *
 *   node scripts/analysis-client/test-service-areas-shards.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAnalysisClient,
  ARTIFACT_KEYS,
  STATUS
} from '../../public/js/workers/analysis.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(__dirname, 'fixtures');
const PRE = path.join(FIX, 'precompute');

const preManifest = JSON.parse(fs.readFileSync(path.join(PRE, 'data-manifest.json'), 'utf8'));
const oldManifest = JSON.parse(fs.readFileSync(path.join(FIX, 'data-manifest.json'), 'utf8'));

function loadFilesFromDir(dir, names) {
  const out = {};
  for (const name of names) {
    out[name] = fs.readFileSync(path.join(dir, name));
  }
  return out;
}

const preFiles = loadFilesFromDir(PRE, fs.readdirSync(PRE).filter((n) => n.endsWith('.json')));
const oldFiles = {
  'service-areas.json': fs.readFileSync(path.join(FIX, 'service-areas.json')),
  'data-manifest.json': Buffer.from(JSON.stringify(oldManifest))
};

function makeFetch(manifestDoc, fileMap, { blockHosts = [] } = {}) {
  return async (url, init = {}) => {
    if (init.signal?.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
    const u = String(url);
    for (const host of blockHosts) {
      assert.ok(!u.includes(host), `không được gọi ${host}: ${u}`);
    }
    if (u.includes('data-manifest') || u.includes('manifest.json') || u === 'fixture://manifest') {
      const body = Buffer.from(JSON.stringify(manifestDoc));
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-length': String(body.length) }
      });
    }
    let name = null;
    const m = u.match(/fixture:\/\/(?:precompute\/)?([^?]+)/);
    if (m) name = m[1];
    else {
      for (const k of Object.keys(fileMap)) {
        if (u.includes(k)) { name = k; break; }
      }
    }
    if (!name || !fileMap[name]) {
      return new Response('missing', { status: 404 });
    }
    const body = fileMap[name];
    return new Response(body, {
      status: 200,
      headers: { 'content-type': 'application/json', 'content-length': String(body.length) }
    });
  };
}

function countingFetch(inner) {
  const hits = [];
  const wrapped = async (url, init) => {
    const res = await inner(url, init);
    const clone = res.clone();
    const buf = Buffer.from(await clone.arrayBuffer());
    hits.push({ url: String(url), bytes: buf.length, status: res.status });
    return new Response(buf, {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') || 'application/json',
        'content-length': String(buf.length)
      }
    });
  };
  wrapped.hits = hits;
  return wrapped;
}

// ---------- 1. Index + đúng 1 shard theo facilityId ----------
{
  const fetchFn = countingFetch(makeFetch(preManifest, preFiles, {
    blockHosts: ['storage.googleapis.com']
  }));
  const artifactUrls = { ...preManifest.urls };
  const a = createAnalysisClient({
    forceInline: true,
    useCacheStorage: false,
    manifestUrl: 'fixture://manifest',
    fetch: fetchFn,
    artifactUrls
  });

  const r = await a.serviceArea({ facilityId: 'MN-SHARD-1' });
  assert.equal(r.ok, true);
  assert.equal(r.status, STATUS.OK);
  assert.equal(r.artifactMode, 'shard');
  assert.equal(r.facility.id, 'MN-SHARD-1');
  assert.equal(r.geometry.type, 'Polygon');
  assert.ok(r.shardKey?.includes('service-areas.3-MN.'));
  assert.ok(r.indexKey?.includes('service-areas-index.'));

  const dataHits = fetchFn.hits.filter((h) => !h.url.includes('manifest'));
  assert.equal(dataHits.length, 2, `expect index+1 shard, got ${dataHits.map((h) => h.url).join(' | ')}`);
  assert.ok(dataHits.some((h) => h.url.includes('service-areas-index.')));
  assert.ok(dataHits.some((h) => h.url.includes('service-areas.3-MN.')));
  assert.ok(!dataHits.some((h) => h.url.includes('service-areas.1-CV.')));
  const bytes = dataHits.reduce((s, h) => s + h.bytes, 0);
  assert.ok(bytes < 8_000, `fixture too large: ${bytes}`);
  console.log(`OK shard facilityId: ${dataHits.length} file(s), ${bytes} bytes (index+1 shard)`);

  // Lần 2: cache bộ nhớ — không tải lại shard
  const before = fetchFn.hits.length;
  const r2 = await a.serviceArea({ facilityId: 'MN-SHARD-1' });
  assert.equal(r2.ok, true);
  assert.equal(fetchFn.hits.length, before, 'không tải lại index/shard khi đã cache');
  console.log('OK memory cache không refetch shard');

  // Facility loại khác → đúng 1 shard khác (index đã cache)
  const r3 = await a.serviceArea({ facilityId: 'CV-SHARD-2' });
  assert.equal(r3.ok, true);
  assert.equal(r3.artifactMode, 'shard');
  const afterCv = fetchFn.hits.slice(before);
  const cvData = afterCv.filter((h) => !h.url.includes('manifest'));
  assert.equal(cvData.length, 1, 'chỉ tải 1 shard CV (index đã memory)');
  assert.ok(cvData[0].url.includes('service-areas.1-CV.'));
  console.log(`OK facility loại khác: +${cvData.length} shard, ${cvData[0].bytes} bytes`);
  a.dispose();
}

// ---------- 2. Fallback monolith khi thiếu khóa precompute ----------
{
  const fetchFn = countingFetch(makeFetch(oldManifest, {
    ...oldFiles,
    'data-manifest.json': Buffer.from(JSON.stringify(oldManifest))
  }, { blockHosts: ['storage.googleapis.com'] }));
  const a = createAnalysisClient({
    forceInline: true,
    useCacheStorage: false,
    manifestUrl: 'fixture://manifest',
    fetch: fetchFn,
    artifactUrls: {
      [ARTIFACT_KEYS.serviceAreas]: oldManifest.urls[ARTIFACT_KEYS.serviceAreas]
    }
  });
  const r = await a.serviceArea({ facilityId: 'MN-SAMPLE-1' });
  assert.equal(r.ok, true);
  assert.equal(r.artifactMode, 'monolith');
  assert.equal(r.facility.id, 'MN-SAMPLE-1');
  const dataHits = fetchFn.hits.filter((h) => !h.url.includes('manifest'));
  assert.equal(dataHits.length, 1);
  assert.ok(dataHits[0].url.includes('service-areas.json'));
  console.log('OK fallback monolith khi chưa có serviceAreasIndex');
  a.dispose();
}

// ---------- 3. ARTIFACT_KEYS có serviceAreasIndex ----------
{
  assert.equal(ARTIFACT_KEYS.serviceAreasIndex, 'maplibre/precompute/service-areas-index.json');
  assert.ok(ARTIFACT_KEYS.roadGraphBinPrecompute);
  console.log('OK ARTIFACT_KEYS.serviceAreasIndex');
}

console.log('ALL PASS test-service-areas-shards.mjs');
