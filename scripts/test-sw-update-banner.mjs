// Cập nhật bằng banner, không cần hard refresh: SW mới chờ waiting; cache dữ liệu giữ qua các lần bump SHELL_V.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const sw = read('public/sw.js');
const html = read('public/index.html');
const version = read('public/js/gbaVersion.js');

// 1. SW mới không tự skipWaiting khi install; chỉ khi trang gửi qh-skip-waiting (bấm «Tải lại»).
assert.doesNotMatch(sw, /addEventListener\('install',\s*\(\)\s*=>\s*\{\s*self\.skipWaiting\(\)/);
assert.match(sw, /event\.data\.type === 'qh-skip-waiting'\)\s*self\.skipWaiting\(\)/);

// 2. activate chỉ giữ SHELL_CACHE hiện tại + DATA_CACHE cố định → bump SHELL_V chỉ bỏ cache vỏ cũ.
assert.match(sw, /const DATA_CACHE = 'qh-hue-data-' \+ DATA_SCHEMA/);
assert.match(sw, /return key === SHELL_CACHE \|\| key === DATA_CACHE;/);

// 3. Trang: khóa dọn một lần PURGE_ONCE tách khỏi SHELL_V; banner + updatefound + kiểm tra định kỳ.
const shellV = /export const SHELL_V = '([^']+)'/.exec(version)[1];
assert.ok(/var PURGE_ONCE = '([^']+)'/.exec(html), 'index.html phải có PURGE_ONCE');
assert.doesNotMatch(html, /var purge = '/);
assert.match(html, /Có phiên bản mới – Tải lại/);
assert.match(html, /Có dữ liệu bản đồ mới – Tải lại/);
assert.match(html, /updatefound/);
assert.match(html, /reg\.waiting/);
assert.match(html, /qh-skip-waiting/);
assert.match(html, /setInterval\(checkUpdate/);
assert.match(html, /qhShellOffer/);
assert.equal(/const SHELL_V = '([^']+)'/.exec(sw)[1], shellV);
assert.equal(/js\/app\.js\?v=([^"'&]+)/.exec(html)[1], shellV);

// 4. Chạy thử sw.js trong sandbox: dữ liệu PMTiles (?v= hoặc tên có hash, kể cả Range) nằm trong DATA_CACHE
//    và còn nguyên sau khi SW phiên bản SHELL_V mới activate.
function makeEnv(src, stores) {
  const listeners = {};
  const net = [];
  const abs = (req) => (typeof req === 'string' ? new URL(req, 'https://qh.test/').href : req.url);
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return {
        async match(req) { const v = m.get(abs(req)); return v ? v.clone() : undefined; },
        async put(req, res) { m.set(abs(req), res.clone()); },
        async delete(req) { return m.delete(abs(req)); },
        async keys() { return [...m.keys()].map((u) => new Request(u)); }
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
  const fetch = async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    const range = typeof req === 'string' ? null : req.headers.get('range');
    net.push(url + (range ? ' ' + range : ''));
    const body = Buffer.alloc(20000, 7);
    if (range) {
      const mm = /bytes=(\d+)-(\d*)/.exec(range);
      const s = Number(mm[1]);
      const e = mm[2] ? Number(mm[2]) : body.length - 1;
      return new Response(body.subarray(s, e + 1), { status: 206, headers: { 'content-type': 'application/octet-stream', 'content-range': 'bytes ' + s + '-' + e + '/' + body.length, 'content-length': String(e - s + 1) } });
    }
    return new Response(body, { status: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(body.length) } });
  };
  const self = {
    location: new URL('https://qh.test/sw.js'),
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    skipWaiting() {},
    clients: { async claim() {}, async matchAll() { return []; } }
  };
  vm.runInNewContext(src, { self, caches, fetch, Request, Response, Headers, URL, Map, Promise, Date, Number, String, Array, JSON, console, setTimeout });
  async function lifecycle(type) {
    const ps = [];
    for (const fn of listeners[type] || []) fn({ waitUntil: (p) => ps.push(p) });
    await Promise.all(ps);
  }
  async function get(url, range) {
    const headers = new Headers();
    if (range) headers.set('range', range);
    const request = new Request(url, { headers });
    let out;
    let handled = false;
    for (const fn of listeners.fetch || []) fn({ request, respondWith: (p) => { handled = true; out = p; } });
    return handled ? out : fetch(request);
  }
  return { stores, net, lifecycle, get };
}

const FILES = [
  ['https://qh.test/gcs/maplibre/qhpk.abc123def456.pmtiles', 'bytes=0-99'],
  ['https://qh.test/data/qhct-tiles/x.pmtiles?v=h1', 'bytes=100-199'],
  ['https://qh.test/gcs/gba/buildings-vt-d75e395a.pmtiles', 'bytes=0-16383']
];

const stores = new Map();
const envA = makeEnv(sw, stores);
await envA.lifecycle('install');
await envA.lifecycle('activate');
for (const [u, r] of FILES) assert.equal((await envA.get(u, r)).status, 206, u);
const dataName = [...stores.keys()].find((k) => k.startsWith('qh-hue-data-'));
assert.ok(dataName, 'có DATA_CACHE');
const before = stores.get(dataName).size; 
assert.ok(before >= FILES.length, 'PMTiles (kể cả tên có hash) được ghi DATA_CACHE, có ' + before);
let n = envA.net.length;
for (const [u, r] of FILES) assert.equal((await envA.get(u, r)).headers.get('x-qh-cache'), 'sw', 'lần 2 lấy từ cache: ' + u);
assert.equal(envA.net.length, n, 'lần 2 không ra mạng');

// SHELL_V mới: SW mới activate, cache vỏ cũ bị xóa, DATA_CACHE còn nguyên.
const curV = /const SHELL_V = '([^']+)'/.exec(sw)[1];
stores.set('qh-hue-' + curV, new Map());
const swNext = sw.replace("const SHELL_V = '" + curV + "'", "const SHELL_V = '" + curV + "next'");
assert.notEqual(swNext, sw);
const envB = makeEnv(swNext, stores);
await envB.lifecycle('install');
await envB.lifecycle('activate');
assert.ok(stores.has(dataName), 'DATA_CACHE còn sau khi bump SHELL_V');
assert.equal(stores.get(dataName).size, before, 'không mất entry dữ liệu khi bump SHELL_V');
assert.ok(!stores.has('qh-hue-' + curV), 'cache vỏ cũ bị xóa');
n = envB.net.length;
for (const [u, r] of FILES) assert.equal((await envB.get(u, r)).headers.get('x-qh-cache'), 'sw', 'sau bump vẫn lấy từ cache: ' + u);
assert.equal(envB.net.length, n, 'sau bump SHELL_V dữ liệu bản đồ không tải lại');

// Đổi hash dữ liệu (?v= mới) → bản cũ cùng đường dẫn bị bỏ.
await envB.get('https://qh.test/data/qhct-tiles/x.pmtiles?v=h2', 'bytes=100-199');
const keys = [...stores.get(dataName).keys()];
assert.ok(!keys.some((k) => k.includes('x.pmtiles?v=h1')), 'hash đổi thì bỏ bản cũ');
assert.ok(keys.some((k) => k.includes('x.pmtiles?v=h2')));

console.log('test-sw-update-banner: OK');
