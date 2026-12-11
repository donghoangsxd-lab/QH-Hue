/**
 * Static public/ + proxy /gcs/* → Worker production (cùng path app).
 * Playwright phải dùng UA Chrome thường (không HeadlessChrome) để tránh 403 bot.
 * node artifacts/preview-gcs-direct.mjs [port]
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const port = Number(process.argv[2] || 8790);
const UP = 'qh-hue.donghoangsxd.workers.dev';
const mime = {
  '.html': 'text/html;charset=utf-8',
  '.js': 'text/javascript;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.pbf': 'application/x-protobuf',
  '.pmtiles': 'application/octet-stream',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml'
};

function proxyUp(req, res, pathOverride) {
  const headers = {
    ...req.headers,
    host: UP,
    // UA trình duyệt thường — Worker chặn HeadlessChrome không Origin
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    origin: `https://${UP}`,
    referer: `https://${UP}/`
  };
  delete headers['accept-encoding'];
  const p = https.request({
    hostname: UP,
    path: pathOverride || req.url,
    method: req.method,
    headers
  }, (pr) => {
    res.writeHead(pr.statusCode || 502, pr.headers);
    pr.pipe(res);
  });
  p.on('error', (e) => {
    res.writeHead(502);
    res.end(String(e));
  });
  req.pipe(p);
}

http.createServer((req, res) => {
  try {
    let u = decodeURIComponent((req.url || '/').split('?')[0]);
    if (u.startsWith('/gcs/') || u === '/gcs') return proxyUp(req, res);
    // Symlink chuyen-nganh local thường trống — lấy GeoJSON từ Worker.
    if (u.startsWith('/data/chuyen-nganh/')) return proxyUp(req, res);
    if (u === '/') u = '/index.html';
    const fp = path.normalize(path.join(root, u.replace(/^\//, '')));
    if (!fp.startsWith(root) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.writeHead(404);
      res.end(`404 ${u}`);
      return;
    }
    const ext = path.extname(fp);
    res.writeHead(200, {
      'Content-Type': mime[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(fp).pipe(res);
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`static+worker-gcs :${port}`);
});
