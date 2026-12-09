#!/usr/bin/env node
/**
 * Ước lượng lớp ảnh QHC 1/25.000 (gisHue XYZ PNG) — chỉ lấy mẫu, không tải hết.
 *
 * node scripts/qhc25-raster/probe.mjs
 *   [--sample 160] [--delay-ms 250] [--max-req 300]
 *   [--z-min 9] [--z-max 17] [--seed 42]
 *   [--layer bando_dh_ptkh_kvtdt_1_25n]   # mặc định: lớp ĐH không gian; --layer all = mọi lớp qhc25
 *   [--via edge|fetch]                   # mặc định edge (Node fetch tới /tile thường ECONNRESET)
 *   [--west 107.034] [--south 15.995] [--east 108.195] [--north 16.743]
 *   [--out scripts/qhc25-raster/last-probe-summary.json]
 *
 * Giới hạn: ≤ max-req tới gissonganh.hue.gov.vn, giãn cách ≥ delay-ms.
 * Không ghi GCS, không lưu file ảnh ô (chỉ đo status/bytes/ms).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(__dirname, '../..');
const HOST = 'https://gissonganh.hue.gov.vn';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// Khớp CITY_BOUNDS trong public/js/mapEngine.js
const DEFAULT_BBOX = { west: 107.034, south: 15.995, east: 108.195, north: 16.743 };
const EMPTY_BYTES = 800;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const out = {
    sample: 160,
    delayMs: 250,
    maxReq: 300,
    zMin: 9,
    zMax: 17,
    seed: 42,
    layer: 'bando_dh_ptkh_kvtdt_1_25n',
    via: 'edge',
    bbox: { ...DEFAULT_BBOX },
    outPath: path.join(repo, 'scripts/qhc25-raster/last-probe-summary.json')
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === '--sample') out.sample = Number(next());
    else if (a === '--delay-ms') out.delayMs = Number(next());
    else if (a === '--max-req') out.maxReq = Number(next());
    else if (a === '--z-min') out.zMin = Number(next());
    else if (a === '--z-max') out.zMax = Number(next());
    else if (a === '--seed') out.seed = Number(next());
    else if (a === '--layer') out.layer = String(next());
    else if (a === '--via') out.via = String(next());
    else if (a === '--west') out.bbox.west = Number(next());
    else if (a === '--south') out.bbox.south = Number(next());
    else if (a === '--east') out.bbox.east = Number(next());
    else if (a === '--north') out.bbox.north = Number(next());
    else if (a === '--out') out.outPath = path.resolve(repo, next());
    else if (a === '--help' || a === '-h') {
      console.log('Xem đầu file scripts/qhc25-raster/probe.mjs');
      process.exit(0);
    } else throw new Error(`Tham số lạ: ${a}`);
  }
  if (!(out.sample > 0 && out.sample <= out.maxReq)) {
    throw new Error('--sample phải trong (0, max-req]');
  }
  if (out.delayMs < 200) throw new Error('--delay-ms tối thiểu 200');
  if (out.maxReq > 300) throw new Error('--max-req tối đa 300 (quy tắc ước lượng)');
  if (out.zMin > out.zMax) throw new Error('z-min > z-max');
  if (out.via !== 'edge' && out.via !== 'fetch') throw new Error('--via edge|fetch');
  return out;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function lonToTileX(lon, z) {
  const n = 2 ** z;
  return Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n)));
}

function latToTileY(lat, z) {
  const n = 2 ** z;
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n);
  return Math.min(n - 1, Math.max(0, y));
}

function tileRange(bbox, z) {
  const x0 = lonToTileX(bbox.west, z);
  const x1 = lonToTileX(bbox.east, z);
  const y0 = latToTileY(bbox.north, z);
  const y1 = latToTileY(bbox.south, z);
  return {
    z,
    xMin: Math.min(x0, x1),
    xMax: Math.max(x0, x1),
    yMin: Math.min(y0, y1),
    yMax: Math.max(y0, y1),
    count: (Math.abs(x1 - x0) + 1) * (Math.abs(y1 - y0) + 1)
  };
}

function loadQhc25Layers(catalogPath) {
  const cat = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const layers = (cat.layers || []).filter((row) => row.level === 'qhc25');
  if (!layers.length) throw new Error('catalog không có lớp level=qhc25');
  return { cat, layers };
}

function pickLayers(layers, layerArg) {
  if (layerArg === 'all') return layers;
  const one = layers.find((row) => row.id === layerArg);
  if (!one) {
    throw new Error(`Không thấy lớp ${layerArg}. Có: ${layers.map((r) => r.id).join(', ')}`);
  }
  return [one];
}

function tileUrl(layer, z, x, y) {
  const pathTpl = String(layer.path || '')
    .replace(/\$\{z\}/g, String(z))
    .replace(/\$\{x\}/g, String(x))
    .replace(/\$\{y\}/g, String(y));
  return `${HOST}${pathTpl}`;
}

function buildSample(layers, ranges, sampleN, rand) {
  const weights = ranges.map((r) => Math.sqrt(Math.max(1, r.count)));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const quota = ranges.map((_, i) => ({ z: ranges[i].z, n: 0, w: weights[i] / sumW }));
  let left = sampleN;
  for (let i = 0; i < quota.length; i++) {
    const n = i === quota.length - 1 ? left : Math.max(1, Math.round(sampleN * quota[i].w));
    const take = Math.min(left, n);
    quota[i].n = take;
    left -= take;
  }
  while (left > 0) {
    for (let i = quota.length - 1; i >= 0 && left > 0; i--) {
      quota[i].n += 1;
      left -= 1;
    }
  }

  const seen = new Set();
  const picks = [];
  for (const q of quota) {
    const range = ranges.find((r) => r.z === q.z);
    let guard = 0;
    while (picks.filter((p) => p.z === q.z).length < q.n && guard < q.n * 40) {
      guard += 1;
      const layer = layers[Math.floor(rand() * layers.length)];
      const x = range.xMin + Math.floor(rand() * (range.xMax - range.xMin + 1));
      const y = range.yMin + Math.floor(rand() * (range.yMax - range.yMin + 1));
      const key = `${layer.id}/${q.z}/${x}/${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      picks.push({ layerId: layer.id, layer, z: q.z, x, y, url: tileUrl(layer, q.z, x, y) });
    }
  }
  return picks;
}

function mean(nums) {
  if (!nums.length) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function pct(n, d) {
  if (!d) return 0;
  return Math.round((1000 * n) / d) / 10;
}

function edgePath() {
  return [
    process.env.EDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ].filter(Boolean).find((p) => fs.existsSync(p)) || '';
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
    s.on('error', reject);
  });
}

function openCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let next = 0;
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (!msg.id || !pending.has(msg.id)) return;
      const item = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) item.reject(new Error(msg.error.message));
      else item.resolve(msg.result);
    });
    ws.addEventListener('open', () => {
      resolve({
        close: () => ws.close(),
        send(method, params = {}, timeout = 60000) {
          return new Promise((res, rej) => {
            const id = ++next;
            const timer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`CDP quá hạn: ${method}`));
            }, timeout);
            pending.set(id, {
              resolve: (v) => {
                clearTimeout(timer);
                res(v);
              },
              reject: (e) => {
                clearTimeout(timer);
                rej(e);
              }
            });
            ws.send(JSON.stringify({ id, method, params }));
          });
        }
      });
    });
    ws.addEventListener('error', () => reject(new Error('Không nối được Edge CDP')));
  });
}

async function startEdge() {
  const bin = edgePath();
  if (!bin) throw new Error('Không có Microsoft Edge (cài Edge hoặc đặt EDGE_PATH)');
  const port = await freePort();
  const dir = path.join(repo, '.cache', 'gishue', `edge-qhc25-probe-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const child = spawn(
    bin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--user-data-dir=${dir}`,
      `--remote-debugging-port=${port}`,
      '--remote-allow-origins=*'
    ],
    { stdio: 'ignore' }
  );
  const stop = () => {
    try {
      process.kill(child.pid);
    } catch {
      /* */
    }
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* */
    }
  };
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/json/version`)).ok) break;
    } catch {
      /* */
    }
    if (i === 49) {
      stop();
      throw new Error('Edge không mở');
    }
    await sleep(200);
  }
  const created = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  const target = await created.json();
  const cdp = await openCdp(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: `${HOST}/` });
  for (let i = 0; i < 40; i++) {
    const got = await cdp.send('Runtime.evaluate', {
      expression: 'location.origin',
      returnByValue: true
    });
    if (got.result && got.result.value === HOST) break;
    if (i === 39) {
      cdp.close();
      stop();
      throw new Error('Edge không vào được gisHue');
    }
    await sleep(250);
  }
  return {
    stop() {
      cdp.close();
      stop();
    },
    async eval(expression, timeout = 30000) {
      const got = await cdp.send(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        timeout
      );
      if (got.exceptionDetails) {
        const d = got.exceptionDetails.exception && got.exceptionDetails.exception.description;
        throw new Error(d || got.exceptionDetails.text || 'eval lỗi');
      }
      return got.result.value;
    }
  };
}

async function probeFetch(url, delayMs, timeoutMs = 12000) {
  const t0 = Date.now();
  let status = 0;
  let bytes = 0;
  let contentType = '';
  let err = null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': UA,
        Accept: 'image/png,image/*;q=0.8,*/*;q=0.5',
        Referer: `${HOST}/geditor.aspx?mapid=21817`
      },
      redirect: 'follow',
      signal: ac.signal
    });
    status = res.status;
    contentType = String(res.headers.get('content-type') || '');
    bytes = Buffer.from(await res.arrayBuffer()).byteLength;
  } catch (e) {
    err = e.name === 'AbortError' ? `timeout ${timeoutMs}ms` : e.message || String(e);
  } finally {
    clearTimeout(timer);
  }
  const ms = Date.now() - t0;
  await sleep(delayMs);
  return { status, bytes, contentType, ms, err };
}

async function probeEdge(edge, url, delayMs) {
  const t0 = Date.now();
  let status = 0;
  let bytes = 0;
  let contentType = '';
  let err = null;
  try {
    const got = await edge.eval(
      `(async () => {
        const t0 = performance.now();
        const r = await fetch(${JSON.stringify(url)}, { cache: 'no-store' });
        const buf = await r.arrayBuffer();
        return {
          status: r.status,
          bytes: buf.byteLength,
          contentType: r.headers.get('content-type') || '',
          ms: Math.round(performance.now() - t0)
        };
      })()`,
      25000
    );
    status = got.status;
    bytes = got.bytes;
    contentType = got.contentType;
    await sleep(delayMs);
    return { status, bytes, contentType, ms: got.ms || Date.now() - t0, err: null };
  } catch (e) {
    err = e.message || String(e);
    await sleep(delayMs);
    return { status, bytes, contentType, ms: Date.now() - t0, err };
  }
}

function classify(row) {
  if (row.err) return 'error';
  if (row.status !== 200) return 'error';
  if (!String(row.contentType).includes('image') && row.bytes === 0) return 'error';
  if (row.bytes < EMPTY_BYTES) return 'empty';
  return 'ok';
}

function estimate(ranges, byZoomStats, layerCount, leafletZ, maplibreZ) {
  const avgOk = mean(byZoomStats.flatMap((z) => z.okBytes));
  const emptyRate = byZoomStats.length
    ? mean(byZoomStats.map((z) => (z.n ? z.empty / z.n : 0)))
    : 0;
  const fillRate = Math.max(0, 1 - emptyRate);

  function forZooms(zMin, zMax) {
    let tiles = 0;
    let bytesEst = 0;
    const perZ = [];
    for (const r of ranges) {
      if (r.z < zMin || r.z > zMax) continue;
      const st = byZoomStats.find((x) => x.z === r.z);
      const avg = st && st.okBytes.length ? mean(st.okBytes) : avgOk;
      const fr = st && st.n ? 1 - st.empty / st.n : fillRate;
      const useful = Math.round(r.count * Math.max(0, fr));
      const est = useful * (avg || 0);
      tiles += r.count;
      bytesEst += est;
      perZ.push({
        z: r.z,
        tiles: r.count,
        fillRate: Math.round(fr * 1000) / 1000,
        avgOkBytes: Math.round(avg || 0),
        estBytes: Math.round(est)
      });
    }
    const pmtilesBytes = Math.round(bytesEst * 1.02);
    return { tiles, bytesEst: Math.round(bytesEst), pmtilesBytes, perZ };
  }

  const oneLeaflet = forZooms(leafletZ.min, leafletZ.max);
  const oneMaplibre = forZooms(maplibreZ.min, maplibreZ.max);
  const scale = (one) => ({
    ...one,
    allLayersTiles: one.tiles * layerCount,
    allLayersBytesEst: one.bytesEst * layerCount,
    allLayersPmtilesBytes: one.pmtilesBytes * layerCount
  });
  return {
    avgOkBytes: Math.round(avgOk),
    emptyRate: Math.round(emptyRate * 1000) / 1000,
    oneLayerLeaflet: scale(oneLeaflet),
    oneLayerMaplibre: scale(oneMaplibre),
    layerCount
  };
}

function gcsCostNotes(bytes) {
  const gb = bytes / 1024 ** 3;
  const storageUsd = gb * 0.02;
  const classAUsd = 0.05 / 10000;
  return {
    gb: Math.round(gb * 1000) / 1000,
    storageUsdPerMonth: Math.round(storageUsd * 10000) / 10000,
    uploadClassAUsdOnce: Math.round(classAUsd * 1e6) / 1e6,
    note:
      'Giả định Standard asia-southeast1; Cloudflare cache phía trước → Class B/egress GCS chủ yếu miss. Không gồm CPU Worker.'
  };
}

function downloadTimeSec(tiles, rps) {
  return Math.ceil(tiles / rps);
}

function fmtMb(b) {
  return `${(b / 1024 ** 2).toFixed(1)} MiB`;
}

function fmtH(s) {
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m} phút`;
}

async function main() {
  const opt = parseArgs(process.argv);
  const catalogPath = path.join(repo, 'public/data/qhc-raster/catalog.json');
  const { cat, layers: allQhc25 } = loadQhc25Layers(catalogPath);
  const layers = pickLayers(allQhc25, opt.layer);

  const ranges = [];
  for (let z = opt.zMin; z <= opt.zMax; z++) ranges.push(tileRange(opt.bbox, z));

  const sampleN = Math.min(opt.sample, opt.maxReq);
  const rand = mulberry32(opt.seed);
  const picks = buildSample(layers, ranges, sampleN, rand).slice(0, opt.maxReq);

  console.log(
    JSON.stringify(
      {
        phase: 'plan',
        host: HOST,
        mapid: cat.mapid,
        via: opt.via,
        bbox: opt.bbox,
        z: [opt.zMin, opt.zMax],
        layers: layers.map((l) => l.id),
        qhc25LayerCount: allQhc25.length,
        tileCounts: ranges.map((r) => ({
          z: r.z,
          count: r.count,
          x: [r.xMin, r.xMax],
          y: [r.yMin, r.yMax]
        })),
        sample: picks.length,
        delayMs: opt.delayMs,
        maxReq: opt.maxReq
      },
      null,
      2
    )
  );

  let edge = null;
  if (opt.via === 'edge') edge = await startEdge();

  const results = [];
  try {
    for (let i = 0; i < picks.length; i++) {
      const p = picks[i];
      process.stderr.write(`\rprobe ${i + 1}/${picks.length} z${p.z} ${p.layerId}   `);
      const hit =
        opt.via === 'edge'
          ? await probeEdge(edge, p.url, opt.delayMs)
          : await probeFetch(p.url, opt.delayMs);
      const kind = classify(hit);
      results.push({
        layerId: p.layerId,
        z: p.z,
        x: p.x,
        y: p.y,
        status: hit.status,
        bytes: hit.bytes,
        ms: hit.ms,
        kind,
        err: hit.err || undefined
      });
    }
  } finally {
    if (edge) edge.stop();
  }
  process.stderr.write('\n');

  const byZoomStats = ranges.map((r) => {
    const rows = results.filter((x) => x.z === r.z);
    const ok = rows.filter((x) => x.kind === 'ok');
    const empty = rows.filter((x) => x.kind === 'empty');
    const error = rows.filter((x) => x.kind === 'error');
    return {
      z: r.z,
      n: rows.length,
      ok: ok.length,
      empty: empty.length,
      error: error.length,
      okBytes: ok.map((x) => x.bytes),
      avgOkBytes: Math.round(mean(ok.map((x) => x.bytes))),
      avgMs: Math.round(mean(rows.map((x) => x.ms))),
      emptyPct: pct(empty.length, rows.length),
      errorPct: pct(error.length, rows.length)
    };
  });

  const okAll = results.filter((x) => x.kind === 'ok');
  const emptyAll = results.filter((x) => x.kind === 'empty');
  const errAll = results.filter((x) => x.kind === 'error');
  const est = estimate(
    ranges,
    byZoomStats,
    allQhc25.length,
    { min: opt.zMin, max: opt.zMax },
    { min: Math.max(opt.zMin, 10), max: Math.min(opt.zMax, 17) }
  );

  const timing = {
    politeRps: { min: 3, max: 5 },
    oneLayerLeafletSec: {
      at3: downloadTimeSec(est.oneLayerLeaflet.tiles, 3),
      at5: downloadTimeSec(est.oneLayerLeaflet.tiles, 5)
    },
    oneLayerMaplibreSec: {
      at3: downloadTimeSec(est.oneLayerMaplibre.tiles, 3),
      at5: downloadTimeSec(est.oneLayerMaplibre.tiles, 5)
    },
    allLayersLeafletSec: {
      at3: downloadTimeSec(est.oneLayerLeaflet.allLayersTiles, 3),
      at5: downloadTimeSec(est.oneLayerLeaflet.allLayersTiles, 5)
    },
    allLayersMaplibreSec: {
      at3: downloadTimeSec(est.oneLayerMaplibre.allLayersTiles, 3),
      at5: downloadTimeSec(est.oneLayerMaplibre.allLayersTiles, 5)
    }
  };

  const summary = {
    generatedAt: new Date().toISOString(),
    source: {
      host: HOST,
      mapid: cat.mapid,
      format: 'png',
      crsTiles: 'EPSG:3857',
      pathPattern: '/gservices/rest/maps/<id>/tile/{z}/{x}/{y}.png',
      leafletZoom: { min: 9, max: 17, maxNativeZoom: 17 },
      maplibreSuggestZoom: { min: 10, max: 17 },
      bbox: opt.bbox,
      bboxNote: 'CITY_BOUNDS mapEngine.js [[15.995,107.034],[16.743,108.195]]',
      via: opt.via
    },
    probe: {
      seed: opt.seed,
      delayMs: opt.delayMs,
      requestCount: results.length,
      layerIds: [...new Set(results.map((r) => r.layerId))],
      ok: okAll.length,
      empty: emptyAll.length,
      error: errAll.length,
      emptyPct: pct(emptyAll.length, results.length),
      errorPct: pct(errAll.length, results.length),
      avgOkBytes: Math.round(mean(okAll.map((x) => x.bytes))),
      medianOkBytes: (() => {
        const a = okAll.map((x) => x.bytes).sort((x, y) => x - y);
        if (!a.length) return 0;
        const m = Math.floor(a.length / 2);
        return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
      })(),
      avgMs: Math.round(mean(results.map((x) => x.ms))),
      byZoom: byZoomStats.map(({ okBytes, ...rest }) => rest)
    },
    tileCounts: ranges.map((r) => ({ z: r.z, count: r.count })),
    estimate: {
      ...est,
      timing,
      gcsOneLayerLeaflet: gcsCostNotes(est.oneLayerLeaflet.pmtilesBytes),
      gcsOneLayerMaplibre: gcsCostNotes(est.oneLayerMaplibre.pmtilesBytes),
      gcsAllLayersLeaflet: gcsCostNotes(est.oneLayerLeaflet.allLayersPmtilesBytes),
      gcsAllLayersMaplibre: gcsCostNotes(est.oneLayerMaplibre.allLayersPmtilesBytes)
    },
    risks: [
      'Ô ảnh có thể đổi khi gisHue cập nhật mapid 21817 — PMTiles cần phiên bản/ngày.',
      'Quyền/giấy phép dữ liệu Sở: cần chủ dự án xác nhận trước khi đóng gói công khai trên GCS.',
      'Tải toàn bộ (hàng chục–trăm nghìn GET) có thể làm nặng server gisHue — chỉ chạy từ IP VN, lịch sự 3–5 req/s, ngoài giờ cao điểm.',
      'CORS gisHue lỗi → MapLibre không proxy trực tiếp; PMTiles/GCS là hướng né CORS.',
      'Node fetch tới /tile thường ECONNRESET; script mặc định đo qua Edge CDP (cùng kiểu gishue-raster-tiles.mjs).',
      'Nhiều ô trống ngoài phạm vi đồ án — ước lượng đã nhân fillRate từ mẫu.'
    ]
  };

  fs.mkdirSync(path.dirname(opt.outPath), { recursive: true });
  fs.writeFileSync(opt.outPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');

  console.log('\n=== TÓM TẮT ƯỚC LƯỢNG ===');
  console.log(
    `Mẫu: ${results.length} GET (${opt.via}) | ok ${okAll.length} | trống ${emptyAll.length} (${summary.probe.emptyPct}%) | lỗi ${errAll.length} (${summary.probe.errorPct}%)`
  );
  console.log(
    `TB ô có nội dung: ${summary.probe.avgOkBytes} B | TB phản hồi: ${summary.probe.avgMs} ms`
  );
  console.log('Số ô / zoom (bbox Huế):');
  for (const r of ranges) console.log(`  z${r.z}: ${r.count}`);
  console.log(
    `1 lớp z${opt.zMin}–${opt.zMax}: ~${fmtMb(est.oneLayerLeaflet.pmtilesBytes)} PMTiles (${est.oneLayerLeaflet.tiles} ô thô)`
  );
  console.log(
    `1 lớp z10–17: ~${fmtMb(est.oneLayerMaplibre.pmtilesBytes)} | ${allQhc25.length} lớp: ~${fmtMb(est.oneLayerMaplibre.allLayersPmtilesBytes)}`
  );
  console.log(
    `Tải 1 lớp z9–17 @3–5 req/s: ${fmtH(timing.oneLayerLeafletSec.at3)} – ${fmtH(timing.oneLayerLeafletSec.at5)}`
  );
  console.log(
    `Tải ${allQhc25.length} lớp z9–17 @3–5 req/s: ${fmtH(timing.allLayersLeafletSec.at3)} – ${fmtH(timing.allLayersLeafletSec.at5)}`
  );
  console.log(
    `GCS lưu 1 lớp (MapLibre z10–17): ~$${summary.estimate.gcsOneLayerMaplibre.storageUsdPerMonth}/tháng (${summary.estimate.gcsOneLayerMaplibre.gb} GB)`
  );
  console.log(
    `GCS lưu ${allQhc25.length} lớp: ~$${summary.estimate.gcsAllLayersMaplibre.storageUsdPerMonth}/tháng (${summary.estimate.gcsAllLayersMaplibre.gb} GB)`
  );
  console.log(`Đã ghi: ${path.relative(repo, opt.outPath)}`);
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
