#!/usr/bin/env node
/** Static public/ + proxy /api /gcs → production (dev khi wrangler local lỗi). */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const PORT = Number(process.env.PORT || 8787);
const UP = 'https://qh-hue.donghoangsxd.workers.dev';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.geojson': 'application/geo+json',
  '.pmtiles': 'application/octet-stream'
};

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'text/plain', 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    if (u.pathname.startsWith('/api/') || u.pathname.startsWith('/gcs/')) {
      const target = UP + u.pathname + u.search;
      const headers = { ...req.headers, host: new URL(UP).host };
      delete headers['accept-encoding'];
      const upstream = await fetch(target, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : req,
        duplex: 'half'
      });
      const outHeaders = Object.fromEntries(upstream.headers);
      // fetch đã giải nén body — bỏ encoding để trình duyệt không giải lần 2.
      delete outHeaders['content-encoding'];
      delete outHeaders['content-length'];
      delete outHeaders['transfer-encoding'];
      const buf = Buffer.from(await upstream.arrayBuffer());
      outHeaders['content-length'] = String(buf.length);
      res.writeHead(upstream.status, outHeaders);
      res.end(buf);
      return;
    }
    let rel = decodeURIComponent(u.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root)) return send(res, 403, 'forbidden');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'not found');
    const ext = path.extname(file).toLowerCase();
    send(res, 200, fs.readFileSync(file), MIME[ext] || 'application/octet-stream');
  } catch (err) {
    send(res, 500, String(err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`dev-static-proxy http://127.0.0.1:${PORT}`);
});
