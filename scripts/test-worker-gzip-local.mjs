/**
 * Integration local: giả lập origin GCS (gzip + PMTiles Range) rồi gọi proxyGcs.
 * Dùng http.request thô (không Node fetch) để tránh auto-decompress — giống encodeResponseBody:manual trên Workers.
 * Không cần Playwright; wrangler dev dùng cùng proxyGcs.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { proxyGcs } from '../worker/index.js';

const plain = Buffer.from('PMTILES-FIXTURE-BYTES-0123456789');
const gzPayload = Buffer.from('road-graph-fixture-plain');
const gzBody = zlib.gzipSync(gzPayload, { level: 9 });

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  const ae = String(req.headers['accept-encoding'] || '');
  const range = String(req.headers.range || '');

  if (url.pathname.endsWith('/road-graph.fixture.bin')) {
    assert.equal(range, '', 'full object không gửi Range');
    assert.match(ae, /gzip/i, 'full object phải forward Accept-Encoding');
    res.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-encoding': 'gzip',
      'content-length': gzBody.length,
      etag: '"local-gz"',
      'accept-ranges': 'bytes',
      'cache-control': 'public, max-age=31536000, immutable'
    });
    res.end(gzBody);
    return;
  }

  if (url.pathname.endsWith('/buildings.fixture.pmtiles')) {
    assert.equal(ae, '', 'Range PMTiles không forward Accept-Encoding');
    const m = /^bytes=(\d+)-(\d+)$/i.exec(range);
    assert.ok(m, 'cần Range đóng');
    const start = Number(m[1]);
    const end = Number(m[2]);
    const slice = plain.subarray(start, end + 1);
    res.writeHead(206, {
      'content-type': 'application/octet-stream',
      'content-length': slice.length,
      'content-range': `bytes ${start}-${end}/${plain.length}`,
      'accept-ranges': 'bytes',
      etag: '"local-pmt"'
    });
    res.end(slice);
    return;
  }

  res.writeHead(404);
  res.end('missing');
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;

/** Fetch không giải nén — giữ Content-Encoding + byte gzip như workerd encodeResponseBody:manual. */
function rawFetch(url, init = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(String(url));
    const method = init.method || 'GET';
    const hdrs = {};
    if (init.headers && typeof init.headers.forEach === 'function') {
      init.headers.forEach((v, k) => { hdrs[k] = v; });
    } else if (init.headers) {
      for (const [k, v] of Object.entries(init.headers)) hdrs[k] = v;
    }
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method,
      headers: hdrs
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const outHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (v == null) continue;
          outHeaders.set(k, Array.isArray(v) ? v.join(', ') : String(v));
        }
        resolve(new Response(buf, { status: res.statusCode || 500, headers: outHeaders }));
      });
    });
    req.on('error', reject);
    req.end();
  });
}

const prevFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const target = String(url).replace(/^https:\/\/storage\.googleapis\.com\/hue-infra-data-us/, origin);
  return rawFetch(target, init);
};

try {
  const ip = { 'cf-connecting-ip': '198.51.100.7' };
  const now = 1_700_000_100_000;

  const gz = await proxyGcs(
    new Request('https://qh-hue.example/gcs/maplibre/precompute/road-graph.fixture.bin', {
      headers: {
        ...ip,
        origin: 'https://qh-hue.example',
        'user-agent': 'Mozilla/5.0 Chrome/120.0.0.0',
        'accept-encoding': 'gzip, deflate'
      }
    }),
    null,
    'maplibre/precompute/road-graph.fixture.bin',
    now
  );
  assert.equal(gz.status, 200);
  assert.equal(gz.headers.get('content-encoding'), 'gzip');
  assert.equal(gz.headers.get('vary'), 'Accept-Encoding');
  assert.equal(gz.headers.get('etag'), '"local-gz"');
  assert.equal(Number(gz.headers.get('content-length')), gzBody.length);
  const gotGz = Buffer.from(await gz.arrayBuffer());
  assert.deepEqual(gotGz, gzBody);
  assert.deepEqual(zlib.gunzipSync(gotGz), gzPayload);

  const ranged = await proxyGcs(
    new Request('https://qh-hue.example/gcs/gba/buildings.fixture.pmtiles', {
      headers: { ...ip, range: 'bytes=0-15', 'accept-encoding': 'gzip, br' }
    }),
    null,
    'gba/buildings.fixture.pmtiles',
    now
  );
  assert.equal(ranged.status, 206);
  assert.equal(ranged.headers.get('content-encoding'), null);
  assert.equal(ranged.headers.get('vary'), null);
  assert.equal(ranged.headers.get('content-range'), `bytes 0-15/${plain.length}`);
  const gotRange = Buffer.from(await ranged.arrayBuffer());
  assert.deepEqual(gotRange, plain.subarray(0, 16));

  console.log('test-worker-gzip-local ok');
} finally {
  globalThis.fetch = prevFetch;
  await new Promise((resolve) => server.close(resolve));
}
