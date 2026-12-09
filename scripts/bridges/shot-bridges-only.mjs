import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const pub = path.join(root, "public");
const OUT = path.join(root, "docs/screenshots/maplibre-bridges");
const ART = path.join(root, "artifacts", "bridges");
const body = JSON.parse(fs.readFileSync(path.join(pub, "data/bridges/bridges.geojson"), "utf8"));
const px = body.features.find((f) => f.properties.ten === "Cầu Phú Xuân");
const c = px.geometry.coordinates;
const views = [
  { name: "phu-xuan-end-start-z17", lng: c[0][0], lat: c[0][1], z: 18.3 },
  { name: "phu-xuan-end-end-z17", lng: c[1][0], lat: c[1][1], z: 18.3 },
  { name: "phu-xuan-maplibre-crop", lng: (c[0][0]+c[1][0])/2, lat: (c[0][1]+c[1][1])/2, z: 16.4 }
];

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/gcs/")) {
      res.writeHead(200, { "content-type": "application/json" }); res.end("{}"); return;
    }
    let rel = decodeURIComponent(url.pathname); if (rel.endsWith("/")) rel += "index.html";
    const file = path.normalize(path.join(pub, rel));
    if (!file.startsWith(pub) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("nf"); return; }
    const ext = path.extname(file).toLowerCase();
    const type = { ".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",".geojson":"application/geo+json",".png":"image/png",".svg":"image/svg+xml",".woff2":"font/woff2",".pmtiles":"application/octet-stream" }[ext] || "application/octet-stream";
    res.writeHead(200, { "content-type": type }); fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", () => resolve(server)); });
}
function save(buf, name) {
  fs.writeFileSync(path.join(OUT, name), buf);
  fs.writeFileSync(path.join(ART, name), buf);
}
function crop(buf, name, frac=0.5) {
  const png = PNG.sync.read(buf);
  const w = Math.floor(png.width*frac), h=Math.floor(png.height*frac);
  const x0=Math.floor((png.width-w)/2), y0=Math.floor((png.height-h)/2);
  const out=new PNG({width:w,height:h});
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const si=((y0+y)*png.width+(x0+x))<<2, di=(y*w+x)<<2;
    out.data[di]=png.data[si]; out.data[di+1]=png.data[si+1]; out.data[di+2]=png.data[si+2]; out.data[di+3]=png.data[si+3];
  }
  save(PNG.sync.write(out), name.endsWith(".png")?name:name+".png");
}

const server = await startServer();
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = await import("playwright-core");
const browser = await chromium.launch({ executablePath: "C:\\\\Program Files\\\\Google\\\\Chrome\\\\Application\\\\chrome.exe", headless: true });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
await page.goto(`${base}/?engine=maplibre&ll=16.4657,107.5852,16`, { waitUntil: "domcontentloaded", timeout: 120000 });
await page.evaluate(async () => {
  document.getElementById("overviewPanel")?.setAttribute("hidden", "");
  document.getElementById("introOverlay")?.remove();
  try { localStorage.setItem("qhhue_intro_off", "1"); } catch {}
  if (navigator.serviceWorker) {
    const regs = await navigator.serviceWorker.getRegistrations();
    for (const r of regs) await r.unregister();
  }
});
for (let i=0;i<60;i++) { if (await page.evaluate(() => !!(window.__maplibreProto?.map && window.__maplibreBridges))) break; await page.waitForTimeout(400); }
await page.waitForTimeout(1000);
const info = await page.evaluate(async () => {
  const b = window.__maplibreBridges; if (b?.ready) await b.ready;
  const sync = window.__maplibreProto?.syncAxisLayers || window.__maplibreAxes?.syncAxisLayers;
  if (typeof sync === "function") await sync("hatang");
  // An moi lop CN/duong; chi giu cau
  try { window.__maplibreInfra?.setAllVisible?.(false); } catch {}
  const map = window.__maplibreProto.map;
  const hide = [];
  for (const layer of map.getStyle().layers || []) {
    const id = layer.id || "";
    if (/bridge/i.test(id)) continue;
    if (layer.type === "line" || layer.type === "fill" || layer.type === "symbol") {
      try { map.setLayoutProperty(id, "visibility", "none"); hide.push(id); } catch {}
    }
  }
  b?.setVisible?.(true);
  await new Promise((r) => setTimeout(r, 500));
  const vis = ["bridges-sides-casing","bridges-flare-casing","bridges-sides-line","bridges-flare-line"].map((id) => map.getLayer(id) ? map.getLayoutProperty(id, "visibility") : null);
  return { hide: hide.length, vis, nBody: (await (await fetch("data/bridges/bridges.geojson")).json()).features?.length };
});
console.log(JSON.stringify(info));
for (const v of views) {
  const diag = await page.evaluate(async (vv) => {
    const m = window.__maplibreProto.map;
    try { m.stop(); } catch {}
    m.jumpTo({ center: [vv.lng, vv.lat], zoom: vv.z, bearing: 0, pitch: 0 });
    await new Promise((r) => setTimeout(r, 400));
    m.jumpTo({ center: [vv.lng, vv.lat], zoom: vv.z, bearing: 0, pitch: 0 });
    await new Promise((r) => setTimeout(r, 1400));
    return { z: m.getZoom(), c: m.getCenter() };
  }, v);
  console.log(JSON.stringify({ view: v.name, ...diag }));
  const buf = await page.screenshot({ type: "png" });
  if (v.name.includes("crop")) { save(buf, "phu-xuan-maplibre.png"); crop(buf, "phu-xuan-maplibre-crop.png", 0.8); }
  else crop(buf, v.name + ".png", 0.5);
}
await browser.close(); server.close();
console.log("done");
