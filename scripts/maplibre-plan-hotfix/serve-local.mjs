#!/usr/bin/env node
/** Static public/ + proxy /gcs/maplibre → production (đọc Class B). */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.PORT || 8791);
const UP = 'https://qh-hue.donghoangsxd.workers.dev';

const mime = (p) => {
  if (p.endsWith('.html')) return 'text/html; charset=utf-8';
  if (p.endsWith('.js')) return 'text/javascript; charset=utf-8';
  if (p.endsWith('.css')) return 'text/css; charset=utf-8';
  if (p.endsWith('.json')) return 'application/json';
  if (p.endsWith('.svg')) return 'image/svg+xml';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.woff2')) return 'font/woff2';
  if (p.endsWith('.pmtiles')) return 'application/octet-stream';
  return 'application/octet-stream';
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  if (url.pathname.startsWith('/api')) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end('{"ok":true,"stub":true}');
    return;
  }
  if (url.pathname.startsWith('/gcs/')) {
    const headers = {};
    if (req.headers.range) headers.range = req.headers.range;
    fetch(`${UP}${url.pathname}${url.search}`, { headers })
      .then(async (r) => {
        const buf = Buffer.from(await r.arrayBuffer());
        const out = { 'content-type': r.headers.get('content-type') || 'application/octet-stream' };
        const cr = r.headers.get('content-range');
        if (cr) out['content-range'] = cr;
        const cl = r.headers.get('content-length');
        if (cl) out['content-length'] = cl;
        const ar = r.headers.get('accept-ranges');
        if (ar) out['accept-ranges'] = ar;
        res.writeHead(r.status, out);
        res.end(buf);
      })
      .catch(() => { res.writeHead(502); res.end('proxy'); });
    return;
  }
  let rel = url.pathname === '/' ? 'public/index.html' : path.join('public', url.pathname.replace(/^\//, ''));
  rel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(root, rel);
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': mime(file) });
    res.end(buf);
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`serve-local http://127.0.0.1:${port}`);
});
