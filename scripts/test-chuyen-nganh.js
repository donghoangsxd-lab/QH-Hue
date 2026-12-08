const assert = require('assert');
const fs = require('fs');
const { classifySector, scaleOf, statusOf, slug, landUseName, retargetManifest } = require('./build-chuyen-nganh');

const cases = [
  ['Mạng lưới giao thông đường bộ', 'giao-thong'],
  ['Bó vỉa', 'giao-thong'],
  ['Mặt cắt', 'giao-thong'],
  ['Hiện trạng mặt cắt', 'giao-thong'],
  ['Cầu giao thông dạng đường', 'giao-thong'],
  ['Mạng lưới cấp nước', 'cap-nuoc'],
  ['Công trình đầu mối cấp nước', 'cap-nuoc'],
  ['Mạng lưới phân phối điện', 'cap-dien'],
  ['Công trình năng lượng', 'cap-dien'],
  ['Công trình cấp điện dạng điểm', 'cap-dien'],
  ['Hướng thoát nước', 'san-nen-thoat-mua'],
  ['Quy hoạch chiều cao', 'san-nen-thoat-mua'],
  ['Mạng lưới thoát nước dạng đường', 'san-nen-thoat-mua'],
  ['Điểm độ cao thoát nước', 'san-nen-thoat-mua'],
  ['Công trình thủy lợi dạng đường', 'san-nen-thoat-mua'],
  ['Công trình tiêu thoát nước', 'san-nen-thoat-mua'],
  ['Phân vùng lưu vực dạng vùng', 'san-nen-thoat-mua'],
  ['Hiện trạng phân lưu thoát nước dạng đường', 'san-nen-thoat-mua'],
  ['Mạng lưới thoát nước thải', 'thoat-nuoc-thai'],
  ['Điểm độ cao thoát nước thải', 'thoat-nuoc-thai'],
  ['Công trình xử lý nước thải dạng điểm', 'thoat-nuoc-thai'],
  ['Phân khu chất thải rắn', 'chat-thai-ran-nghia-trang'],
  ['Mạng lưới nghĩa trang', 'chat-thai-ran-nghia-trang'],
  ['Điểm xử lý chất thải rắn', 'chat-thai-ran-nghia-trang'],
  ['Mạng lưới thông tin liên lạc', 'thong-tin-lien-lac'],
  ['Mạng lưới trạm thông tin dạng điểm', 'thong-tin-lien-lac'],
  ['Hiện trạng sử dụng đất', 'sdd'],
  ['Chức năng sử dụng đất', 'sdd'],
  ['Công trình ngầm dạng đường', 'sdd'],
  ['Ranh giới quy hoạch dạng vùng', 'sdd'],
  ['mangLuoiNghiaTrang', 'chat-thai-ran-nghia-trang'],
  ['congTrinhThuyLoiL', 'san-nen-thoat-mua'],
  ['dinhViRanhGioi', 'sdd'],
  ['Đèn chiếu sáng', 'cap-dien'],
  ['Đường sắt cao tốc', 'giao-thong'],
  ['Đường đồng mức thiết kế', 'san-nen-thoat-mua'],
  ['Chỉ giới đường đỏ', 'sdd'],
  ['Hướng thoát nước thải', 'thoat-nuoc-thai'],
  ['Hướng thoát nước mưa', 'san-nen-thoat-mua'],
  ['Cơ cấu phân lô', 'sdd'],
  ['Phân ô quy hoạch', 'sdd'],
  ['Mốc giới', 'sdd'],
  ['Hành lang an toàn', 'sdd'],
  ['Xây dựng ngầm', 'sdd'],
  ['Tim đường', 'giao-thong'],
  ['Cao độ nền', 'san-nen-thoat-mua'],
  ['Chuẩn bị kỹ thuật', 'san-nen-thoat-mua'],
  ['Độ dốc', 'san-nen-thoat-mua'],
  ['Phân lô san nền', 'san-nen-thoat-mua'],
  ['Phân ô san nền', 'san-nen-thoat-mua'],
  ['Đầu nối', 'cap-nuoc'],
  ['Thoát mước thải', 'thoat-nuoc-thai'],
  ['Cây xanh(dạng điểm)', 'sdd'],
  ['Không gian cây xanh', 'sdd'],
  ['Không gian mặt nước', 'sdd'],
  ['Điểm đo quan trắc phân tích đánh giá chất lượng môi trường', 'sdd'],
  ['Hướng dòng chảy của mặt nước', 'san-nen-thoat-mua'],
  ['Mạng lưới thoát nữa thải(dạng đường)', 'thoat-nuoc-thai'],
  ['Hố ga chuyển hướng(dạng điểm)', 'san-nen-thoat-mua'],
  ['Tuyến hào kỹ thuật(dạng đường)', 'thong-tin-lien-lac'],
  ['Phân khu quy hoạch_A', 'sdd'],
  ['Công trình_A', 'sdd'],
  ['Phân vùng đánh giá_A', 'sdd'],
  ['Công trình cấp điện', 'cap-dien'],
  ['Công trình hiện trạng', 'sdd'],
  ['Công trình phòng cháy chữa cháy', 'cap-nuoc'],
  ['Vùng phòng cháy chữa cháy', 'cap-nuoc'],
  ['Công trình đầu mối phòng cháy chữa cháy', 'cap-nuoc'],
  ['Hướng dốc nước thải', 'thoat-nuoc-thai'],
  ['Hiện trạng điểm độ cao', 'san-nen-thoat-mua'],
  ['Mặt nước_A', 'sdd']
];

cases.forEach(([name, sector]) => {
  assert.strictEqual(classifySector(name), sector, name);
});
assert.strictEqual(classifySector('Lớp lạ chưa có luật'), undefined);
assert.strictEqual(scaleOf('Quy hoạch giao thông (1-25.000)'), 25000);
assert.strictEqual(scaleOf('Hiện trạng (1:10.000)'), 10000);
assert.strictEqual(statusOf('Hiện trạng (1-25.000)'), 'hien-trang');
assert.strictEqual(statusOf('Quy hoạch cấp nước (1-10.000)'), 'quy-hoach');
assert.strictEqual(statusOf('B.9.Sử dụng đất quy hoạch'), 'quy-hoach');
assert.strictEqual(statusOf('C.3.Hiện trạng sử dụng đất'), 'hien-trang');
assert.strictEqual(statusOf('B.1.Vị trí ranh giới'), 'quy-hoach');
assert.strictEqual(statusOf('Ranh giới hiện trạng dạng vùng'), 'hien-trang');
assert.strictEqual(statusOf('Khong nhom'), null);
assert.strictEqual(slug('Mạng lưới thoát nước thải'), 'mang-luoi-thoat-nuoc-thai');
assert.strictEqual(landUseName('Hiện trạng sử dụng đất'), true);
assert.strictEqual(landUseName('Chức năng sử dụng đất'), true);
assert.strictEqual(landUseName('Ranh giới quy hoạch'), false);

const index = JSON.parse(fs.readFileSync('public/data/su-dung-dat-index.json', 'utf8'));
assert.strictEqual(index.count, index.layers.length);
assert.ok(index.layers.some(l => l.mapid === 20800 && l.role === 'quy-hoach' && l.scheme === 'qhc-xa-huong-huu-cb7f4149'));
assert.ok(index.layers.some(l => l.mapid === 20799 && l.role === 'hien-trang' && l.scheme === 'qhc-xa-huong-loc-1487608f'));
assert.ok(index.layers.some(l => l.scheme === 'qhc-hue-2045' && l.path === 'data/qhc2045/dinhhuong.json' && l.mapid === 21817));
assert.ok(index.layers.some(l => l.scheme === 'qhc-trung-tam' && l.path === 'data/qhc2045/sdd.json' && l.mapid === 21817));
assert.ok(index.layers.some(l => l.scheme === 'qhc-khe-tre-4a4803cd' && l.layer === 'su-dung-dat' && l.mapid === 20778));
assert.ok(!index.layers.some(l => l.scheme === 'qhc-khu-cong-nghiep-phong-dien-f997bd2c'));

const manifest = JSON.parse(fs.readFileSync('public/data/chuyen-nganh/index.json', 'utf8'));
const raw21817 = manifest.layers.filter(l => landUseName(l.name) && /qhc-do-thi-thua-thien-hue-1-25-000|qhc-do-thi-trung-tam-thua-thien-hue-1-10-000/.test(String(l.file || '')));
assert.strictEqual(raw21817.length, 0);
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-hue-2045' && l.ref === 'data/qhc2045/dinhhuong.json'));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-trung-tam' && l.ref === 'data/qhc2045/sdd.json'));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-khe-tre-4a4803cd' && l.ref === 'projects/qhc-khe-tre-4a4803cd/su-dung-dat.json'));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-chan-may-lang-co-a44cfad0' && l.status === 'quy-hoach' && l.name === 'Chức năng sử dụng đất' && l.ref === 'projects/qhc-chan-may-lang-co-a44cfad0/su-dung-dat.json'));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-chan-may-lang-co-a44cfad0' && l.status === 'hien-trang' && l.name === 'Hiện trạng sử dụng đất' && l.ref === 'projects/qhc-chan-may-lang-co-a44cfad0/hien-trang.json'));
assert.ok(index.layers.some(l => l.scheme === 'qhc-chan-may-lang-co-a44cfad0' && l.role === 'hien-trang' && l.path === 'projects/qhc-chan-may-lang-co-a44cfad0/hien-trang.json' && l.lands === 1892));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3' && l.name === 'Chức năng sử dụng đất' && l.ref === 'projects/qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3/su-dung-dat.json' && l.featureCount === 8441));
assert.ok(index.layers.some(l => l.scheme === 'qhc-do-thi-phong-dien-den-nam-2030-tam-nhin-den-nam-2045-5727c5b3' && l.mapid === 20710 && l.lands === 8441));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-khu-cong-nghiep-phong-dien-f997bd2c' && l.name === 'Chức năng sử dụng đất' && !l.ref));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-hue-2045' && l.sector === 'giao-thong' && String(l.file).includes('qhc-do-thi-thua-thien-hue-1-25-000')));
const again = retargetManifest(manifest, index);
assert.strictEqual(again.layers.filter(l => landUseName(l.name) && /thua-thien-hue-1-25-000|trung-tam-thua-thien-hue-1-10-000/.test(String(l.file || ''))).length, 0);
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-tt-phu-loc-19e96a86' && l.status === 'hien-trang' && landUseName(l.name)));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-xa-thuong-long-3f2c4da4' && l.name === 'Chức năng sử dụng đất' && l.featureCount === 1027 && !l.ref));
assert.ok(manifest.layers.some(l => l.scheme === 'qhc-xa-thuong-long-3f2c4da4' && l.status === 'hien-trang' && l.name === 'Hiện trạng sử dụng đất' && l.featureCount === 793 && !l.ref));
console.log('ok', cases.length);
