#!/usr/bin/env node
/**
 * Client road-graph .gz: DecompressionStream, fallback .bin, manifest .bin cũ.
 * Không đọc/in nội dung .bin production — chỉ fixture nhỏ + mẫu gzip tự tạo.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { ArtifactStore, urlLooksGzip, hasGunzipStream, gunzipArrayBuffer } from '../../public/js/workers/lib/analysis/loader.js';
import { ARTIFACT_KEYS } from '../../public/js/workers/lib/analysis/keys.js';
import { decodeRoadGraphBin } from '../../public/js/workers/lib/analysis/decodeGraph.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(__dirname, 'fixtures');
const plainSample = Buffer.from('qh-road-graph-gz-sample-v1');
const gzSample = zlib.gzipSync(plainSample, { level: 9 });
const fixtureBin = fs.readFileSync(path.join(FIX, 'road-graph.bin'));
const fixtureGz = zlib.gzipSync(fixtureBin, { level: 9 });

assert.equal(urlLooksGzip('/gcs/maplibre/precompute/road-graph.abc123def456.bin.gz'), true);
assert.equal(urlLooksGzip('/gcs/maplibre/precompute/road-graph.abc123def456.bin.gz?v=1'), true);
assert.equal(urlLooksGzip('/gcs/maplibre/precompute/road-graph.abc123def456.bin'), false);
assert.ok(hasGunzipStream(), 'Node hiện tại cần DecompressionStream cho nhánh gzip');

{
  const out = Buffer.from(await gunzipArrayBuffer(gzSample));
  assert.deepEqual(out, plainSample);
  console.log('OK gunzipArrayBuffer sample');
}

function mockFetch(files) {
  return async (url, init = {}) => {
    if (init.signal?.aborted) {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    }
    const u = String(url);
    if (u.includes('data-manifest') || u === 'fixture://manifest') {
      const body = files.manifest;
      return new Response(body, {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-length': String(body.length) }
      });
    }
    for (const [name, body] of Object.entries(files)) {
      if (name === 'manifest') continue;
      if (u.includes(name) || u.endsWith(name) || u.includes(encodeURIComponent(name))) {
        const type = name.endsWith('.gz')
          ? 'application/gzip'
          : name.endsWith('.bin')
            ? 'application/octet-stream'
            : 'application/json';
        return new Response(body, {
          status: 200,
          headers: { 'content-type': type, 'content-length': String(body.length) }
        });
      }
    }
    return new Response('missing', { status: 404 });
  };
}

const gzKey = 'maplibre/precompute/road-graph.aaaaaaaaaaaa.bin.gz';
const binKey = 'maplibre/precompute/road-graph.aaaaaaaaaaaa.bin';
const binAnalysis = ARTIFACT_KEYS.roadGraphBin;

// --- Manifest chỉ .bin (hành vi cũ) ---
{
  const binUrl = `fixture://${binKey}`;
  const manifest = {
    files: {
      [binKey]: { hash: 'aaaaaaaaaaaa' },
      [ARTIFACT_KEYS.wardStats]: { hash: 'bbbbbbbbbbbb' }
    },
    urls: {
      [binKey]: binUrl
    }
  };
  const fetched = [];
  const store = new ArtifactStore({
    manifestUrl: 'fixture://manifest',
    useCacheStorage: false,
    fetch: async (url, init) => {
      fetched.push(String(url));
      return mockFetch({
        manifest: Buffer.from(JSON.stringify(manifest)),
        [binKey]: fixtureBin
      })(url, init);
    },
    artifactUrls: { [binKey]: binUrl }
  });
  assert.equal(store.resolveRoadGraphGzKey(), null);
  // resolve after manifest
  await store.ensureManifest();
  assert.equal(store.resolveRoadGraphBinKey(), binKey);
  assert.equal(store.resolveRoadGraphGzKey(), null);
  const g = await store.loadRoadGraph();
  assert.equal(g.ok, true);
  assert.equal(g.graphKey, binKey);
  assert.ok(g.data && g.data._adj !== undefined);
  assert.ok(fetched.some((u) => u.includes('.bin') && !u.includes('.bin.gz')));
  store.dispose();
  console.log('OK manifest .bin only');
}

// --- Manifest .bin.gz + DecompressionStream ---
{
  const gzUrl = `fixture://${gzKey}`;
  const binUrl = `fixture://${binKey}`;
  const manifest = {
    files: {
      [gzKey]: { hash: 'aaaaaaaaaaaa' },
      [binKey]: { hash: 'aaaaaaaaaaaa' }
    },
    urls: { [gzKey]: gzUrl, [binKey]: binUrl }
  };
  let hitGz = false;
  let hitBin = false;
  const store = new ArtifactStore({
    manifestUrl: 'fixture://manifest',
    useCacheStorage: false,
    fetch: async (url, init) => {
      const u = String(url);
      if (u.includes('.bin.gz')) hitGz = true;
      else if (u.includes('.bin')) hitBin = true;
      return mockFetch({
        manifest: Buffer.from(JSON.stringify(manifest)),
        [gzKey]: fixtureGz,
        [binKey]: fixtureBin
      })(url, init);
    },
    artifactUrls: { [gzKey]: gzUrl, [binKey]: binUrl }
  });
  await store.ensureManifest();
  assert.equal(store.resolveRoadGraphGzKey(), gzKey);
  const g = await store.loadRoadGraph();
  assert.equal(g.ok, true, g.reason);
  assert.equal(g.graphKey, gzKey);
  assert.equal(hitGz, true);
  assert.equal(hitBin, false);
  const direct = decodeRoadGraphBin(fixtureBin);
  assert.equal(g.data.meta.nodeCount, direct.meta.nodeCount);
  assert.equal(g.data.meta.edgeCount, direct.meta.edgeCount);
  store.dispose();
  console.log('OK manifest .bin.gz + gunzip');
}

// --- Fallback khi không có DecompressionStream ---
{
  const prev = globalThis.DecompressionStream;
  delete globalThis.DecompressionStream;
  try {
    assert.equal(hasGunzipStream(), false);
    const gzUrl = `fixture://${gzKey}`;
    const binUrl = `fixture://${binKey}`;
    const manifest = {
      files: {
        [gzKey]: { hash: 'aaaaaaaaaaaa' },
        [binKey]: { hash: 'aaaaaaaaaaaa' }
      },
      urls: { [gzKey]: gzUrl, [binKey]: binUrl }
    };
    let hitGz = false;
    let hitBin = false;
    const store = new ArtifactStore({
      manifestUrl: 'fixture://manifest',
      useCacheStorage: false,
      fetch: async (url, init) => {
        const u = String(url);
        if (u.includes('.bin.gz')) hitGz = true;
        else if (u.includes(binKey) || (u.includes('.bin') && !u.includes('.gz'))) hitBin = true;
        return mockFetch({
          manifest: Buffer.from(JSON.stringify(manifest)),
          [gzKey]: fixtureGz,
          [binKey]: fixtureBin
        })(url, init);
      },
      artifactUrls: { [gzKey]: gzUrl, [binKey]: binUrl }
    });
    await store.ensureManifest();
    const g = await store.loadRoadGraph();
    assert.equal(g.ok, true, g.reason);
    assert.equal(g.graphKey, binKey);
    assert.equal(hitGz, false);
    assert.equal(hitBin, true);
    store.dispose();
    console.log('OK fallback .bin khi thiếu DecompressionStream');
  } finally {
    if (prev) globalThis.DecompressionStream = prev;
  }
}

// --- analysis/road-graph.bin cũ vẫn resolve ---
{
  const url = `fixture://${binAnalysis}`;
  const manifest = {
    files: { [binAnalysis]: { hash: 'cccccccccccc' } },
    urls: { [binAnalysis]: url }
  };
  const store = new ArtifactStore({
    manifestUrl: 'fixture://manifest',
    useCacheStorage: false,
    fetch: mockFetch({
      manifest: Buffer.from(JSON.stringify(manifest)),
      [binAnalysis]: fixtureBin
    }),
    artifactUrls: { [binAnalysis]: url }
  });
  await store.ensureManifest();
  assert.equal(store.resolveRoadGraphBinKey(), binAnalysis);
  assert.equal(store.resolveRoadGraphGzKey(), null);
  const g = await store.loadRoadGraph();
  assert.equal(g.ok, true);
  assert.equal(g.graphKey, binAnalysis);
  store.dispose();
  console.log('OK analysis/road-graph.bin legacy');
}

console.log('test-road-graph-gz ok');
