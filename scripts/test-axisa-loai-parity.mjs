// Trục A > Đơn vị hành chính: bản đồ phân loại phường/xã (màu tô + tem) phải khớp cột «Loại» của bảng.
// Bảng: chuyenNganh.js paintAdminList dùng wardMarks(label).ht (HT) / .plan (QH).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const { wardMarks, dvhcMapLevel } = await import(pathToFileURL(path.join(root, 'public/js/doThiQd756.js')).href);

const wards = JSON.parse(read('public/data/ward-boundary.json')).features
  .map((f) => f.properties?.tenXa || f.properties?.name)
  .filter(Boolean);
assert.equal(wards.length, 40, 'phải có 40 phường/xã');

// Cột «Loại» của bảng → loại bản đồ (chỉ phường; xã giữ nền xanh không tem — quy ước chú giải DVHC).
const tableLevel = (name, mode) => {
  if (!name.startsWith('Phường ')) return null;
  const m = wardMarks(name);
  const raw = mode === 'QH' ? m.plan : m.ht;
  return raw === 'II' ? 'II' : (raw === 'III' || raw === 'PĐ III') ? 'III' : null;
};

const changed = [];
for (const name of wards) {
  for (const mode of ['HT', 'QH']) {
    assert.equal(dvhcMapLevel(name, mode), tableLevel(name, mode), name + ' ' + mode + ': bản đồ khác bảng');
  }
  const ht = tableLevel(name, 'HT');
  const qh = tableLevel(name, 'QH');
  if (ht !== qh) changed.push(name + ': ' + ht + '->' + qh);
}
// Ví dụ anh nêu + phường còn lại đổi loại HT→QH 2030.
for (const n of ['Phường Thanh Thủy', 'Phường Phú Bài', 'Phường Hương Thủy', 'Phường Thuận An']) {
  assert.equal(dvhcMapLevel(n, 'HT'), 'III', n + ' HT');
  assert.equal(dvhcMapLevel(n, 'QH'), 'II', n + ' QH');
}
assert.equal(changed.length, 4, 'phường đổi loại HT→QH: ' + changed.join(', '));

// MapLibre: tô nền ĐVHC dùng thuộc tính riêng theo mode cột HT/QH, tem không bị reset theo adminUrbanSide.
const axis = read('public/js/maplibre/axisLayers.js');
assert.match(axis, /fillColorDvhcQh: levelFill\(lvlDvhcQh\)/);
assert.match(axis, /fillColorDvhcHt: levelFill\(lvlDvhcHt\)/);
assert.match(axis, /dvhcFillMode === 'QH' \? 'fillColorDvhcQh' : 'fillColorDvhcHt'/);
assert.match(axis, /export function setDvhcFillMode/);
assert.doesNotMatch(axis, /setDvhcBadgeMode\(adminUrbanSide\)/);
const gl = read('public/js/maplibre/dvhcClassGl.js');
assert.match(gl, /dvhcMapLevel\(w\.name, mode\)/);
const lf = read('public/js/dvhcClassLayer.js');
assert.match(lf, /ax\.setDvhcFillMode\?\.\(m\)/);
assert.match(lf, /return dvhcMapLevel\(name, mode\);/);

// Bảng vẫn lấy wardMarks — nguồn chuẩn không đổi.
assert.match(read('public/js/chuyenNganh.js'), /htMode \? lvCell\(marks\.ht, marks\.htTitle\) : lvCell\(marks\.plan, marks\.planTitle\)/);

console.log('axisa loai parity ok — đổi HT→QH:', changed.join(', '));
