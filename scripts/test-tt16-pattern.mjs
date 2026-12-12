import assert from 'node:assert/strict';
import {
  landPatternKey,
  landPatternKeyForScheme,
  isRuChaMangrovePlanting,
  RU_CHA_SLUG,
  TT16_STYLES
} from '../public/js/tt16Symbols.js';

const labelOf = (layer, name = '') => TT16_STYLES[landPatternKey(layer, name)]?.label || null;

// QHPK Hương Vinh CXCD.01: gisHue «Đất HTXH-Đất công viên chủ đề» ≠ cây xanh sử dụng công cộng.
assert.equal(landPatternKey('Đất HTXH-Đất công viên chủ đề'), 'CX-CD');
assert.equal(labelOf('Đất HTXH-Đất công viên chủ đề'), 'Cây xanh chuyên dụng');
assert.equal(landPatternKey('Đất HTXH-Đất công viên chủ đề', 'CXCD.01'), 'CX-CD');
assert.equal(landPatternKey('Cây xanh sử dụng công cộng', 'CXCD.01'), 'CX-CD');

// Công viên đô thị / công cộng vẫn là 1-CV.
assert.equal(landPatternKey('Đất HTXH-Đất công viên đô thị'), '1-CV');
assert.equal(landPatternKey('Cây xanh sử dụng công cộng'), '1-CV');
assert.equal(landPatternKey('DAT_HTXH_CayxanhCC'), '1-CV');

// Chuyên dụng theo tên TT16 / ký hiệu lô.
assert.equal(landPatternKey('Cây xanh chuyên dụng'), 'CX-CD');
assert.equal(landPatternKey('DAT_Cayxanhchuyendung'), 'CX-CD');
assert.equal(landPatternKey('42', 'CXCD.01'), 'CX-CD');
assert.equal(landPatternKey('', 'CXCC.02'), '1-CV');

// QHCT Chân Mây: lớp công cộng (CC-DV) nhưng ký hiệu CX / CXBT → cây xanh 1-CV.
assert.equal(landPatternKey('Đất có mục đích công cộng', 'CX.12'), '1-CV');
assert.equal(landPatternKey('DAT_DD_DVCCDOTHI', 'CXBT.01'), '1-CV');

// Tile QHC trung tâm ghi khóa TT16 sẵn (C-DVO…): không rơi về xám.
assert.equal(landPatternKey('C-DVO'), 'C-DVO');
assert.equal(TT16_STYLES[landPatternKey('C-DVO')].color, '#ff7f00');
assert.equal(landPatternKey('C-HH'), 'C-HH');
assert.equal(landPatternKey('C-DCNT'), 'C-DCNT');
assert.equal(landPatternKey('C-HTDT'), 'C-HTDT');
assert.equal(landPatternKey('Đất hạ tầng kỹ thuật khác cấp đô thị'), 'C-HTDT');
assert.equal(landPatternKey('Đất dự trữ phát triển'), 'DCS');

// QHCT 1/500: nhãn gisHue ngoài TT16 (Rú Chá, nghĩa trang, kho bãi…)
assert.equal(landPatternKey('Đất trồng thuần cây giá(cây chá)'), 'CX-HC');
assert.equal(landPatternKey('Đất trồng thuần cây ngập mặn khác'), 'CX-HC');
assert.equal(landPatternKey('Đất trồng thuần cây giá(cây chá)', 'CXHC-19'), 'CX-HC');
assert.equal(landPatternKey('Đất trồng thuần cây ngập mặn khác', 'CXNM-01'), 'CX-HC');
assert.equal(TT16_STYLES['CX-HC'].color, '#009900');
// Rú Chá (scheme): trồng ngập mặn → cây xanh công viên 1-CV (#66cc00, CayxanhCC); đồ án khác giữ CX-HC.
assert.equal(isRuChaMangrovePlanting('Đất trồng thuần cây giá(cây chá)', 'CXHC-19'), true);
assert.equal(landPatternKeyForScheme(RU_CHA_SLUG, 'Đất trồng thuần cây giá(cây chá)', 'CXHC-19'), '1-CV');
assert.equal(landPatternKeyForScheme(RU_CHA_SLUG, 'Đất trồng thuần cây ngập mặn khác', 'CXNM-01'), '1-CV');
assert.equal(landPatternKeyForScheme('qhpk-vy-da-1b5f0ef9', 'Đất trồng thuần cây giá(cây chá)', 'CXHC-19'), 'CX-HC');
assert.equal(TT16_STYLES['1-CV'].color, '#66cc00');
assert.equal(TT16_STYLES['1-CV'].pattern, 'CayxanhCC');
assert.equal(landPatternKey('Rừng ngập mặn'), 'RPH');
assert.equal(landPatternKey('Đất mặt nước trong rừng ngập mặn'), 'HO');
assert.equal(landPatternKey('Đất đường giao thông trong rừng ngập mặn'), 'GT');
assert.equal(landPatternKey('Đất kho tàng bến bãi'), 'SX-CN');
assert.equal(landPatternKey('Đất sân bãi'), 'SX-CN');
assert.equal(landPatternKey('Đất quy hoạch'), 'DCS');
assert.equal(landPatternKey('Nhà tang lễ'), 'NTR');
assert.equal(landPatternKey('Nhà hỏa táng'), 'NTR');
assert.equal(landPatternKey('Đất khu quản lý'), 'CQ');
assert.equal(landPatternKey('đất công trình sự nghiệp'), 'CQ');
assert.equal(landPatternKey('Công trình xây dựng ngầm'), 'HTK');
assert.equal(landPatternKey('Quảng trường và tượng đài'), '8-VH');

// QHC xã (#252): tên gisHue rõ nghĩa — alias / cụm từ; lô trống không đoán màu.
assert.equal(landPatternKey('Đất trống'), 'DCS');
assert.equal(landPatternKey('Đất xử lý chất thải rắn'), 'HTK');
assert.equal(landPatternKey('Hạ tầng sản xuất'), 'SX-CN');
assert.equal(landPatternKey('Đất sinh hoạt cộng đồng'), '8-VH');
assert.equal(landPatternKey('Đất làng nghề'), 'SX-CN');
assert.equal(landPatternKey('Chưa xác định'), '');
assert.equal(landPatternKey('Đất khác'), '');
assert.equal(landPatternKey('Đất xây dựng các chức năng khác'), '');
// HG bảo tồn — owner chưa duyệt alias
assert.equal(landPatternKey('HG - khu bao ton thien nhien'), '');

// B8: 29 alias owner duyệt
assert.equal(landPatternKey('Đất khai khoáng'), 'SX-VL');
assert.equal(landPatternKey('Đất đơn vị ở'), 'C-DVO');
assert.equal(landPatternKey('Đất XD nhà máy, xí nghiệp'), 'SX-CN');
assert.equal(landPatternKey('Đất nhà kho, nhà xưởng'), 'SX-CN');
assert.equal(landPatternKey('Đất năng lượng'), 'HTK');
assert.equal(landPatternKey('Đường dạo nội bộ'), 'GT');
assert.equal(landPatternKey('Đất điều hành'), 'CQ');
assert.equal(landPatternKey('Bungalow 01 tầng'), 'DL');
assert.equal(landPatternKey('Đất lâm viên cảnh quan'), 'CX-CD');
assert.equal(landPatternKey('Đất Ki-ốt'), '9-TM');
assert.equal(landPatternKey('vuonuom'), 'CX-CD');
assert.equal(landPatternKey('Đất rừng dẻ bảo tồn'), 'RPH');
assert.equal(landPatternKey('Đất rừng tự nhiên'), 'RPH');

// QHPK: lớp GIS giao thông / mặt nước thắng ký hiệu lô lệch (Vỹ Dạ YT, Phú Hậu TM, mặt nước CX…).
assert.equal(landPatternKey('Đất giao thông', 'YT-3'), 'GT');
assert.equal(landPatternKey('Đất giao thông', 'O-TM13'), 'GT');
assert.equal(landPatternKey('Đất giao thông cấp đô thị', 'CXDT-29'), 'GT');
assert.equal(landPatternKey('Đất giao thông cấp đô thị', 'TM-04'), 'GT');
assert.equal(landPatternKey('Đất giao thông', 'BDX5'), '2-BDX');
assert.equal(landPatternKey('Đất mặt nước', 'CX1-27'), 'HO');
assert.equal(landPatternKey('Đất mặt nước', 'OH-TM3.11'), 'HO');
assert.equal(landPatternKey('Sông suối', 'TM-01'), 'SS');
assert.equal(landPatternKey('Mặt nước', 'MN-17'), 'HO');
// Vẫn cho CXCD tinh chỉnh lớp cây xanh công cộng (không khóa GT/nước).
assert.equal(landPatternKey('Cây xanh sử dụng công cộng', 'CXCD.01'), 'CX-CD');

console.log('test-tt16-pattern: ok');
