// Chú giải: «Viền lô theo giai đoạn» ở cuối (sau danh sách ký hiệu, trước «Độ trong suốt»); bỏ đầu mục «Ranh quy hoạch».
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync('public/index.html', 'utf8');
const css = fs.readFileSync('public/css/style.css', 'utf8');
const js = fs.readFileSync('public/js/legendPanel.js', 'utf8');
const start = html.indexOf('id="tabLegend"');
const end = html.indexOf('id="axisBaseFold"');
const legend = html.slice(start, end);
const at = (s) => { const i = legend.indexOf(s); assert.ok(i >= 0, 'thiếu ' + s); return i; };
const phase = at('Viền lô theo giai đoạn');
assert.equal(legend.indexOf('Viền lô theo giai đoạn', phase + 1), -1, 'chỉ một khối viền lô theo giai đoạn');
assert.ok(at('id="legendRanh"') < at('id="legendSearch"'), 'hàng ranh vẫn ở đầu chú giải');
assert.ok(at('id="legendSearch"') < phase, 'viền lô sau ô tìm');
assert.ok(at('id="parcelLegend"') < phase, 'viền lô sau danh sách ký hiệu');
assert.ok(at('id="legendExtra"') < phase, 'viền lô sau các mục phụ');
assert.ok(phase < at('id="lotOpacity"'), 'viền lô trước hàng Độ trong suốt');
const phaseBox = legend.slice(legend.indexOf('id="legendPhase"'), phase + 900);
for (const k of ['tt16-frame-ht', 'tt16-frame-dd', 'tt16-frame-pending', 'tt16-frame-dh', 'Công trình đề xuất chưa được phê duyệt']) {
  assert.ok(phaseBox.includes(k), 'khối viền lô giữ ' + k);
}
assert.ok(!legend.includes('>Ranh quy hoạch</div>'), 'không còn đầu mục Ranh quy hoạch');
for (const cap of ['qhc', 'qhpk', 'qhct']) assert.ok(legend.includes('id="chk_ranh_' + cap + '"'), 'giữ ô ranh ' + cap);
assert.match(js, /legendPhase'\)[\s\S]{0,120}phaseBox\.hidden = hatang \|\| xahoi \|\| dautu \|\| hanhchinh \|\| !phaseBorderOn/, 'khối viền lô giữ điều kiện hiện cũ');
assert.match(css, /#tabLegend\.is-xh \.legend-phase/, 'ẩn theo trục như khung cũ');
console.log('test-legend-order ok');
