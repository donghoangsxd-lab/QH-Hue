import fs from 'fs';

function resolveAp(text) {
  return text.replace(/<<<<<<< HEAD\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>> origin\/main/g, (_, a, b) => {
    if (a.includes('20261210ap')) return a;
    if (b.includes('20261210ax') || b.includes('20261210av')) {
      return b.replace(/20261210a[xv]/g, '20261210ap');
    }
    return a;
  });
}

for (const f of ['public/index.html', 'public/sw.js', 'public/js/gbaVersion.js']) {
  let t = fs.readFileSync(f, 'utf8');
  // Restore gbaVersion fully if broken
  if (f.endsWith('gbaVersion.js')) {
    t = `// GBA_V: bust cache JSON dân số / nhà khi pipeline ghi đè cùng tên.
// Lô QHPK/QHC/QHCT và JSON dữ liệu dùng hash trong dataManifest.js — không dùng GBA_V/SHELL_V.
export const GBA_V = '20261026';
/** Bust cache vỏ HTML/JS/CSS (index, app, sw). Đổi khi sửa UI/logic client. */
export const SHELL_V = '20261210ap';

/** Gắn ?v=GBA_V cho asset tĩnh (vision, QH756, GBA JSON…) — không dùng cho lô PMTiles. */
export function withAssetVersion(href, base) {
  const root = base || (typeof document !== 'undefined' ? document.baseURI : 'https://local.invalid/');
  const u = new URL(href, root);
  u.searchParams.set('v', GBA_V);
  return u.href;
}
`;
  } else {
    t = resolveAp(t);
  }
  fs.writeFileSync(f, t);
  console.log(f, 'left', (t.match(/<<<<<<</g) || []).length);
}

let wn = fs.readFileSync('public/data/whats-new.json', 'utf8');
wn = wn.replace(/<<<<<<< HEAD\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>> origin\/main/, () => (
  `      "title": "MapLibre: Lớp nền và hết mép tile",
      "text": "MapLibre: tab Lớp nền bật/tắt ranh 40 phường xã, Aa tên, mạng lưới đường và nền phố sáng; hết đường trắng mép tile trên bốn tab quy hoạch và QH 756; ranh không gian QHC25 nét mảnh như Leaflet; QHCT pilot; QH 756 click thẻ lô; «Bản đồ phân lô» trong danh sách lớp khi mở đồ án QHCT; Leaflet ?engine=leaflet.",
      "updated": "2026-12-10T22:10:00+07:00",`
));
fs.writeFileSync('public/data/whats-new.json', wn);
console.log('whats-new', (wn.match(/<<<<<<</g) || []).length);

let mod = fs.readFileSync('.cursor/rules/modules.mdc', 'utf8');
mod = mod.replace(/<<<<<<< HEAD\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>> origin\/main/g, (_, a, b) => {
  // Keep both: prefer longer side that mentions phân lô if present
  if (/phân lô|phanLo|qhctPhanLo/i.test(b) && !/phân lô|phanLo|qhctPhanLo/i.test(a)) return b;
  if (/shot-phuvang|tile-edge|contextMenuGl/i.test(a)) return a;
  return b.length >= a.length ? b : a;
});
fs.writeFileSync('.cursor/rules/modules.mdc', mod);
console.log('modules', (mod.match(/<<<<<<</g) || []).length);

// Manifest: take HEAD then rebuild
fs.copyFileSync('public/data/data-manifest.json', 'public/data/data-manifest.json.bak');
let man = fs.readFileSync('public/data/data-manifest.json', 'utf8');
man = man.replace(/<<<<<<< HEAD\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>> origin\/main/g, (_, a) => a);
fs.writeFileSync('public/data/data-manifest.json', man);

let dm = fs.readFileSync('public/js/dataManifest.js', 'utf8');
dm = dm.replace(/<<<<<<< HEAD\r?\n([\s\S]*?)\r?\n=======\r?\n([\s\S]*?)\r?\n>>>>>>> origin\/main/g, (_, a) => a);
fs.writeFileSync('public/js/dataManifest.js', dm);
console.log('manifest left', (man.match(/<<<<<<</g) || []).length, (dm.match(/<<<<<<</g) || []).length);
