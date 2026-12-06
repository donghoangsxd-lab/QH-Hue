import assert from 'node:assert/strict';
import {
  classifyInvestGroup, isInvestGroupId, normalizeInvestGroupId,
  INVEST_GROUPS, investScaleOf, parseInvestScaleText, pickInvestScale, formatInvestScale
} from '../public/js/investClassify.js';
import { GROUP_LOOK, groupPinIcon, sectorOf } from '../public/js/investPinLook.js';

assert.equal(INVEST_GROUPS.length, 20);
assert.equal(INVEST_GROUPS[0].id, 'sangon');
assert.equal(INVEST_GROUPS[1].id, 'dulich');
assert.equal(INVEST_GROUPS[2].id, 'thuongmai');
assert.equal(INVEST_GROUPS[3].id, 'khu_cn');
assert.equal(INVEST_GROUPS[4].id, 'cum_cn');
assert.equal(INVEST_GROUPS[5].id, 'cnc');
assert.equal(INVEST_GROUPS[6].id, 'nangluong');
assert.equal(INVEST_GROUPS[6].label, 'Công trình năng lượng');
assert.equal(INVEST_GROUPS[7].id, 'khu_dt');
assert.equal(INVEST_GROUPS[12].id, 'yte');
assert.equal(INVEST_GROUPS[13].id, 'vanhoa');
assert.equal(INVEST_GROUPS[14].id, 'giaoduc');
assert.equal(INVEST_GROUPS[15].id, 'giaothong');
assert.equal(INVEST_GROUPS[15].label, 'Công trình giao thông');
assert.equal(INVEST_GROUPS[17].id, 'htkt_khac');
assert.equal(INVEST_GROUPS[17].label, 'Công trình hạ tầng khác');
assert.equal(INVEST_GROUPS[18].id, 'khac');
assert.equal(INVEST_GROUPS[19].id, 'dangnghien');
assert.equal(INVEST_GROUPS[19].label, 'Đang nghiên cứu');
assert.ok(isInvestGroupId('nangluong'));
assert.ok(isInvestGroupId('dangnghien'));
assert.ok(isInvestGroupId('dvtm'));
assert.equal(normalizeInvestGroupId('nangluong'), 'nangluong');
assert.equal(normalizeInvestGroupId('chungcu'), 'chungcu_tm');
assert.equal(normalizeInvestGroupId('dvtm'), 'thuongmai');
assert.equal(normalizeInvestGroupId('benxe'), 'giaothong');
assert.equal(normalizeInvestGroupId('baido'), 'giaothong');
assert.equal(normalizeInvestGroupId('dulich_tm'), '');
assert.equal(normalizeInvestGroupId('cnc_dien'), '');
assert.equal(normalizeInvestGroupId('vanhoaxahoi'), '');
assert.equal(normalizeInvestGroupId('congnghiep'), 'khu_cn');
assert.equal(normalizeInvestGroupId('khudothi'), 'khu_dt');
assert.equal(isInvestGroupId('dien'), false);

const row = (lv, ten) => ({ 'LĨNH VỰC': lv, 'TÊN DỰ ÁN': ten });

// Phân loại lĩnh vực không bao giờ trả về bucket vòng đời.
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ', 'X')), 'thuongmai');
assert.notEqual(classifyInvestGroup(row('', 'Chưa rõ')), 'dangnghien');

assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ và Du lịch', 'Sân gôn Ngũ Hồ')), 'sangon');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ và Du lịch', 'Dự án sân Golf Thác Phướn')), 'sangon');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ và Du lịch', 'Dự án Khách sạn cao cấp tại Lê Lợi')), 'dulich');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ và Du lịch', 'Khu du lịch nghỉ dưỡng Hồ Châu Sơn')), 'dulich');
assert.equal(classifyInvestGroup(row('Du lịch', 'Resort mẫu')), 'dulich');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ', 'Cửa hàng xăng dầu phường Hương An')), 'thuongmai');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ', 'Khách sạn cạnh sân gôn Kim Long')), 'sangon');

assert.equal(classifyInvestGroup(row('Dịch vụ', 'Bãi đỗ xe')), 'giaothong');
assert.equal(classifyInvestGroup(row('Dịch vụ đô thị', 'Công viên nghĩa trang sinh thái')), 'congvien');
assert.equal(classifyInvestGroup(row('', 'Bến xe phía Nam')), 'giaothong');
assert.equal(classifyInvestGroup(row('Cảng biển', 'Bến số 7, 8')), 'giaothong');
assert.equal(classifyInvestGroup(row('Hạ tầng kỹ thuật', 'Dự án Trung tâm dịch vụ ô tô Hương Trà')), 'thuongmai');
assert.equal(classifyInvestGroup(row('Hạ tầng kỹ thuật', 'Dịch vụ tổng hợp, kho bãi Kim Trà')), 'thuongmai');

assert.equal(classifyInvestGroup(row('Hạ tầng kỹ thuật', 'HTKT mẫu')), 'htkt_khac');
assert.equal(classifyInvestGroup(row('Công nghệ thông tin', 'Trung tâm CNTT')), 'cnc');
assert.equal(classifyInvestGroup(row('Công nghệ cao', 'Khu công nghệ số')), 'cnc');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ và Du lịch; BĐS', 'Hỗn hợp')), 'khac');

assert.equal(classifyInvestGroup(row('Năng lượng', 'Nhà máy điện mặt trời')), 'nangluong');
assert.equal(classifyInvestGroup(row('Năng lượng', 'Nhà máy điện mặt trời trên lòng hồ thủy điện Hương Điền')), 'nangluong');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ và Du lịch', 'Khu du lịch sinh thái, nghỉ dưỡng tại khu vực hồ thủy điện Thượng Lộ')), 'dulich');
assert.equal(classifyInvestGroup(row('Du lịch', 'Khu du lịch - Bến thuyền - Thể thao dưới nước Lăng Cô')), 'dulich');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'Nhà máy nước Lộc Thủy')), 'htkt_khac');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'Dự án kho cảng LNG')), 'nangluong');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'Cụm CN An Hòa')), 'cum_cn');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'KCN Quảng Vinh')), 'khu_cn');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'Nhà máy mẫu')), 'khu_cn');
assert.equal(classifyInvestGroup(row('Nông nghiệp', 'Trồng sen')), 'nongnghiep');
assert.equal(classifyInvestGroup(row('Giáo dục - đào tạo', 'Trường học')), 'giaoduc');
assert.equal(classifyInvestGroup(row('Văn hoá, thể thao', 'Bảo tàng')), 'vanhoa');
assert.equal(classifyInvestGroup(row('Y tế', 'Phòng khám')), 'yte');

assert.equal(classifyInvestGroup(row('Bất động sản', 'Khu đô thị Phú Mỹ')), 'khu_dt');
assert.equal(classifyInvestGroup(row('Đô thị', 'Khu đô thị Chân Mây')), 'khu_dt');
assert.equal(classifyInvestGroup(row('Bất động sản', 'Khu dân cư nông thôn mới Lã Lã')), 'kdc_nt');
assert.equal(classifyInvestGroup(row('Bất động sản', 'Khu dân cư Đan Điền')), 'kdc_nt');
assert.equal(classifyInvestGroup(row('Thương mại, Dịch vụ và Du lịch', 'Khu đất TM')), 'thuongmai');

assert.equal(classifyInvestGroup(row('Bất động sản', 'Chung cư mẫu NOXH')), 'noxh');
assert.equal(classifyInvestGroup(row('Bất động sản', 'Chung cư thương mại Lê Lợi')), 'chungcu_tm');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'X'), 'X', 'nangluong'), 'nangluong');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'Nhà máy điện'), 'Nhà máy điện', 'cnc_dien'), 'nangluong');
assert.equal(classifyInvestGroup(row('Công nghiệp', 'Y'), 'Y', 'chungcu'), 'chungcu_tm');

// Nhà ở nổi trội hơn lĩnh vực giáo dục; trường học thuần vẫn Giáo dục.
assert.equal(classifyInvestGroup(row('Giáo dục - đào tạo', 'Khu nhà ở sinh viên (nhà ở cho thuê)')), 'noxh');
assert.equal(classifyInvestGroup(row('Giáo dục - đào tạo', 'Ký túc xá sinh viên phía Nam')), 'noxh');
assert.equal(classifyInvestGroup(row('Giáo dục và Đào tạo', 'Khu trường học chất lượng cao Thủy Dương')), 'giaoduc');
assert.equal(
  classifyInvestGroup(row('Giáo dục - đào tạo', 'Các dự án đầu tư cơ sở đào tạo và phát triển nguồn nhân lực chất lượng cao')),
  'giaoduc'
);

assert.equal(investScaleOf('nangluong')?.unit, 'MW');
assert.equal(investScaleOf('chungcu_tm')?.label, 'Căn hộ');
assert.equal(investScaleOf('giaothong')?.unit, 'chỗ');
assert.equal(investScaleOf('baido')?.unit, 'chỗ');
assert.equal(investScaleOf('khac'), null);
assert.equal(parseInvestScaleText('Nhà máy điện mặt trời 50MW Phong Điền', 'nangluong'), 50);
assert.equal(parseInvestScaleText('Chung cư 320 căn Lê Lợi', 'chungcu_tm'), 320);
assert.equal(parseInvestScaleText('Khu đô thị 12.000 người', 'khu_dt'), 12000);
assert.equal(parseInvestScaleText('Bãi đỗ 500 chỗ', 'giaothong'), 500);
assert.equal(parseInvestScaleText('Bãi đỗ 500 chỗ', 'baido'), 500);
assert.equal(parseInvestScaleText('Sân gôn 18 lỗ', 'sangon'), 18);
assert.equal(pickInvestScale({ groupId: 'nangluong', sheet: { _quyMo: '75' }, title: 'X 50MW' })?.value, 75);
assert.equal(pickInvestScale({ groupId: 'nangluong', sheet: null, title: 'NMĐ 50MW' })?.source, 'name');
assert.equal(formatInvestScale(pickInvestScale({ groupId: 'nangluong', title: 'A 50MW' })), '50 MW');
assert.equal(formatInvestScale(pickInvestScale({ groupId: 'nangluong', title: 'Không số' })), '—');

const noise = 'năng lượng thương mại du lịch giao thông đô thị y tế điện';
for (const g of INVEST_GROUPS) {
  const pin = sectorOf(noise, g.id, noise);
  assert.equal(groupPinIcon(g.id), GROUP_LOOK[g.id].icon, g.id);
  assert.equal(pin.icon, groupPinIcon(g.id), g.id);
  assert.equal(pin.color, GROUP_LOOK[g.id].color, g.id);
}
assert.equal(sectorOf('thương mại dịch vụ', 'dulich', 'Khu du lịch X').icon, 'tour');
assert.equal(sectorOf('du lịch khách sạn', 'thuongmai', 'TTTM').icon, 'cart');
assert.equal(sectorOf('nhà máy điện mặt trời', 'khu_dt', 'Khu đô thị').icon, 'home');

console.log('test-invest-classify: ok');
