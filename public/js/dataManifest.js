// Sinh bởi scripts/build-data-manifest.mjs — không sửa tay.
// SW: network-first (không cache-first vỏ). Client gắn ?v= theo hash từng file.
export const DATA_MANIFEST_ALGO = 'sha1';
export const DATA_MANIFEST = {
  "cad-layer-names.json": "62af0d506665",
  "qhc10-tiles/qhc-quang-phu-9156e437.pmtiles": "afca491e2840",
  "qhc10-tiles/qhc-xa-huong-huu-cb7f4149.pmtiles": "0817f2cfb3e3",
  "qhc10-tiles/qhc-xa-huong-loc-1487608f.pmtiles": "ce3cd04e9140",
  "qhc10-tiles/qhc-xa-huong-phu-5508dd54.pmtiles": "bdfd440d6cda",
  "qhc10-tiles/qhc-xa-huong-son-442d7813.pmtiles": "6a2caee1ee11",
  "qhc10-tiles/qhc-xa-quang-an-70f4db91.pmtiles": "4e70ada39c5d",
  "qhc10-tiles/qhc-xa-thuong-lo-2f562f5b.pmtiles": "db51da5e3686",
  "qhc10-tiles/qhc-xa-thuong-long-3f2c4da4.pmtiles": "cceb63a7100b",
  "qhct-tiles/qhct-diem-dich-vu-thon-tan-thanh-xa-quang-cong-3fa26a86.pmtiles": "7f18c4f1ee93",
  "qhct-tiles/qhct-du-an-quy-hoach-sap-xep-bo-tri-on-dinh-dan-cu-xa-huong-beeff76d.pmtiles": "0aae22af725d",
  "qhct-tiles/qhct-khu-bao-ton-lang-van-hoa-truyen-thong-dan-toc-co-tu-xa-30db64f8.pmtiles": "832b0779a94e",
  "qhct-tiles/qhct-khu-nuoi-tom-sieu-tham-canh-ung-dung-cong-nghe-cao-tai-7db58940.pmtiles": "1efddc639bd3",
  "qhct-tiles/qhct-nha-may-nuoc-phong-thu-phuong-phong-thu-9525e490.pmtiles": "3c37fdeee3fd",
  "qhpk-overlaps.json": "0a59d3fb496c",
  "qhpk-pilot/qhpk-an-tay-6d71f2e1.pmtiles": "6128c8ff79cb",
  "qhpk-pilot/qhpk-dieu-chinh-quy-hoach-phan-khu-khu-vuc-phuong-huong-so-v-e6020b93.pmtiles": "b747b7d19fc6",
  "qhpk-pilot/qhpk-huong-van-3bf10273.pmtiles": "ee9b04f08bd3",
  "qhpk-pilot/qhpk-khu-do-thi-sinh-thai-thanh-tien-8298ff70.pmtiles": "2b5cfc8ae7e9",
  "qhpk-pilot/qhpk-phong-an-dinh-huong-thanh-lap-phuong-cc7a72ac.pmtiles": "d3748d6a0adb",
  "qhpk-pilot/qhpk-phu-mau-phu-thanh-phu-duong-79657619.pmtiles": "91d452cab6d0",
  "whats-new.json": "631a43e7968c",
  "maplibre/qhc_10000.894f684c2302.pmtiles": "894f684c2302",
  "maplibre/qhpk_2000.988651d23494.pmtiles": "988651d23494",
  "maplibre/qhct_500.be95bcd8293a.pmtiles": "be95bcd8293a",
  "maplibre/ranh_do_an.3d9a431a2e61.pmtiles": "3d9a431a2e61"
};

function normKey(hrefOrPath) {
  let s = String(hrefOrPath || '').replace(/\\/g, '/');
  try {
    if (/^https?:/i.test(s) || s.startsWith('/')) {
      const u = new URL(s, 'https://qh-hue.local');
      s = u.pathname || s;
    }
  } catch { /* giữ chuỗi */ }
  const m = s.match(/\/data\/(.+)$/i) || s.match(/(?:^|\/)data\/(.+)$/i);
  if (m) s = m[1];
  else {
    const g = s.match(/\/gcs\/(.+)$/i) || s.match(/(?:^|\/)gcs\/(.+)$/i);
    if (g) s = g[1];
  }
  return s.replace(/^\.\//, '');
}

/** Hash ngắn cho đường dẫn dưới public/data (vd qhpk-pilot/a.pmtiles). */
export function dataAssetVersion(hrefOrPath) {
  const key = normKey(hrefOrPath);
  return DATA_MANIFEST[key] || '0';
}

/** Gắn ?v=<hash> theo manifest. */
export function withDataVersion(href, base) {
  const rootUrl = base || (typeof document !== 'undefined' ? document.baseURI : 'https://local.invalid/');
  const u = new URL(href, rootUrl);
  u.searchParams.set('v', dataAssetVersion(u.pathname || href));
  return u.href;
}
