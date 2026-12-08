/**
 * Static public/ + proxy /gcs/* → storage.googleapis.com/hue-infra-data-us/*
 * (Worker production đang 403 prefix maplibre/; GCS public vẫn 200.)
 * node artifacts/preview-gcs-direct.mjs [port]
 */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const port = Number(process.argv[2] || 8790);
const GCS = 'storage.googleapis.com';
const BUCKET = 'hue-infra-data-us';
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

function proxyGcs(req, res) {
  const objectName = decodeURIComponent((req.url || '').replace(/^\/gcs\/?/, '')).split('?')[0];
  if (!objectName || objectName.includes('..')) {
    res.writeHead(400);
    res.end('bad path');
    return;
  }
  const gcsPath = `/${BUCKET}/${objectName.split('/').map(encodeURIComponent).join('/')}`;
  const headers = { host: GCS };
  if (req.headers.range) headers.range = req.headers.range;
  const p = https.request({ hostname: GCS, path: gcsPath, method: req.method, headers }, (pr) => {
    const out = {
      ...pr.headers,
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag',
      'access-control-allow-headers': 'Range'
    };
    res.writeHead(pr.statusCode || 502, out);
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
    if (u.startsWith('/gcs/') || u === '/gcs') return proxyGcs(req, res);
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
  console.log(`static+gcs-direct :${port}`);
});
