// Mỗi mapid QHCT chỉ giữ một slug (catalog + tile + pack). Chạy từ root repo.
import fs from 'node:fs';
import path from 'node:path';

const repo = process.cwd();
const schemesPath = path.join(repo, 'public/data/chuyen-nganh/schemes.json');
const landPath = path.join(repo, 'public/data/su-dung-dat-index.json');
const indexPath = path.join(repo, 'public/data/chuyen-nganh/index.json');
const tileDir = path.join(repo, 'public/data/qhct-tiles');
const srcDir = path.join(repo, 'data/qhct-src');
const tileIndexJs = path.join(repo, 'public/js/qhctTileIndex.js');

const prefer = new Map([
  [20600, 'qhct-khu-do-thi-moi-dong-nam-thuy-an-b942153f'],
  [20639, 'qhct-quy-hoach-chi-tiet-xay-dung-khu-do-thi-phu-my-an-3782bf5c'],
  [20641, 'qhct-khu-tai-dinh-cu-tdc2-thuoc-khu-a-do-thi-moi-an-van-duon-eae6b3af'],
  [20643, 'qhct-khu-tai-dinh-cu-thuy-duong-gd3-5db82381'],
  [20645, 'qhct-khu-do-thi-moi-an-cuu-ed8ebfb2'],
  [20701, 'qhct-khu-du-lich-sinh-thai-bai-chuoi-8eac5e9e'],
  [20720, 'qhct-khu-dan-cu-dich-vu-khu-cong-nghiep-phong-dien-70c66d19'],
  [20723, 'qhct-khu-do-thi-thi-tran-phong-dien-bd3c0d5a'],
  [20724, 'qhct-diem-thuong-mai-dich-vu-khu-vuc-nuoc-nong-thanh-tan-0c456afa'],
  [20727, 'qhct-khu-nha-o-xa-hoi-xa-phong-hien-52254bb4'],
  [22858, 'qhct-khu-dan-cu-ha-cang-thi-tran-phong-dien-8383a718'],
  [22891, 'qhct-dieu-chinh-cuc-bo-khu-van-hoa-the-thao-huyen-phong-dien-e3bedef1'],
  [22893, 'qhct-dieu-chinh-cuc-bo-khu-nha-o-xa-hoi-xa-phong-hien-43940a53'],
  [22894, 'qhct-khu-vuc-cong-chao-phia-bac-tinh-thua-thien-hue-8a7a1597'],
  [22916, 'qhct-quang-truong-ven-song-tai-pho-co-bao-vinh-phuong-huong-9491fa19'],
  [22918, 'qhct-du-an-trung-tam-thuong-mai-dich-vu-tai-phuong-tu-ha-0770384a']
]);

const aliasOfPrefer = new Map([
  ['qhct-khu-do-thi-moi-dong-nam-thuy-an-b2359b2d', 20600],
  ['qhct-khu-do-thi-phu-my-an-3e4a832c', 20639],
  ['qhct-khu-tai-dinh-cu-tdc2-khu-a-an-van-duong-b6cab766', 20641],
  ['qhct-khu-tai-dinh-cu-thuy-duong-gd3-ff9ee965', 20643],
  ['qhct-quang-truong-ven-song-pho-co-bao-vinh-0b1f45ea', 22916]
]);

const schemes = JSON.parse(fs.readFileSync(schemesPath, 'utf8'));
const dropSlugs = new Set();
const byMap = new Map();
const kept = [];

for (const s of schemes.schemes || []) {
  const id = Number(s.mapid) || aliasOfPrefer.get(s.slug) || 0;
  if (!id || !prefer.has(id)) {
    kept.push(s);
    continue;
  }
  const want = prefer.get(id);
  if (s.slug !== want) {
    dropSlugs.add(s.slug);
    continue;
  }
  if (byMap.has(id)) {
    dropSlugs.add(s.slug);
    continue;
  }
  byMap.set(id, { ...s, mapid: id, slug: want });
  kept.push(byMap.get(id));
}

for (const [id, slug] of prefer) {
  if (byMap.has(id)) continue;
  const hit = (schemes.schemes || []).find((row) => row.slug === slug);
  if (hit) {
    byMap.set(id, { ...hit, mapid: id });
    kept.push(byMap.get(id));
  }
}

schemes.schemes = kept;
fs.writeFileSync(schemesPath, `${JSON.stringify(schemes, null, 2)}\n`);

const land = JSON.parse(fs.readFileSync(landPath, 'utf8'));
land.layers = (land.layers || []).filter((row) => !dropSlugs.has(row.scheme));
land.count = land.layers.length;
fs.writeFileSync(landPath, `${JSON.stringify(land, null, 2)}\n`);

const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
index.layers = (index.layers || []).filter((row) => !dropSlugs.has(row.scheme));
fs.writeFileSync(indexPath, `${JSON.stringify(index, null, 2)}\n`);

const keepSlugs = new Set((schemes.schemes || []).map((s) => s.slug));
for (const slug of dropSlugs) keepSlugs.delete(slug);

if (fs.existsSync(tileDir)) {
  for (const file of fs.readdirSync(tileDir)) {
    if (!/\.pmtiles$/i.test(file)) continue;
    const slug = file.replace(/\.pmtiles$/i, '');
    if (keepSlugs.has(slug)) continue;
    if (aliasOfPrefer.has(slug) || dropSlugs.has(slug)) {
      fs.unlinkSync(path.join(tileDir, file));
      console.log('rm tile', slug);
    }
  }
}

for (const slug of dropSlugs) {
  const pack = path.join(srcDir, slug);
  if (fs.existsSync(pack)) {
    fs.rmSync(pack, { recursive: true, force: true });
    console.log('rm pack', slug);
  }
}

if (fs.existsSync(tileIndexJs)) {
  const text = fs.readFileSync(tileIndexJs, 'utf8');
  const m = text.match(/export const QHCT_TILE_INDEX = (\[[\s\S]*?\n\]);/);
  if (m) {
    const rows = JSON.parse(m[1]).filter((row) => keepSlugs.has(row.slug));
    const lines = rows.sort((a, b) => a.slug.localeCompare(b.slug)).map((row) => `  ${JSON.stringify(row)}`);
    fs.writeFileSync(
      tileIndexJs,
      `// Sinh bởi scripts/build-qhpk-pmtiles.mjs --qhct. Đồ án không có ở đây vẫn vẽ GeoJSON.\nexport const QHCT_TILE_INDEX = [\n${lines.join(',\n')}\n];\n`
    );
  }
}

console.log(JSON.stringify({
  preferOk: [...byMap.keys()].sort((a, b) => a - b),
  dropped: [...dropSlugs],
  qhctSchemes: (schemes.schemes || []).filter((s) => s.level === 'QHCT' || /^qhct/i.test(s.slug || '')).length
}, null, 2));
