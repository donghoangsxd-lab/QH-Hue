// Ký hiệu ranh lô theo TT 16/2025/TT-BXD, Phụ lục I: Mục 04 – QHPK 1/2.000, 1/5.000 (trang 19–22), bộ dùng cho mọi đồ án
// hiện có; Mục 02 – QHC đô thị 1/10.000 (PL1), khóa "C-"; Mục 05 – QHCT 1/500 (PL1), khóa "T-", mặc định ô Mục 04.
// Hỗn hợp / di tích / an ninh / cây xanh hạn chế (cùng ACI Mục 02): QHPK và QHCT dùng ô C_*.
// Màu = mã ACI cột "Màu". Chín nhóm hạ tầng trích nét vector từ Phụ lục; các loại đất còn lại của Mục 04 vẽ theo cùng ô ký hiệu.
// Viền theo khung ô ký hiệu: hiện trạng (HT_) mảnh; quy hoạch đợt đầu (QHDD_) dải liền; dài hạn (QHDH_) dải nét đứt.
import { SAND_COLOR, VISION_LEGEND_GROUPS } from './qhc2045.js';
import { isLightBasemap } from './basemap.js';
import { mixWhite, trafficWashOn, washTone, washFillOpacity, TRAFFIC_LAND_WASH, TRAFFIC_WASH_EVENT } from './trafficWash.js';

export { mixWhite, trafficWashOn, washTone, washFillOpacity, TRAFFIC_LAND_WASH, TRAFFIC_WASH_EVENT };

// color: RGB chuẩn AutoCAD của mã ACI; pattern: khóa ô lặp trong TILES
export const TT16_STYLES = {
  "1-CV": { label: 'Cây xanh sử dụng công cộng', layer: 'DAT_HTXH_CayxanhCC', aci: 72, color: '#66cc00', pattern: 'CayxanhCC' },
  // TT16 cho bãi đỗ xe ACI 252 (xám), gần trùng nghĩa trang ACI 251 nên mượn màu khai thác khoáng sản ACI 175
  "2-BDX": { label: 'Đất bãi đỗ xe', layer: 'DAT_HTKT_Baidoxe', aci: 175, color: '#4d4d99', pattern: 'Baidoxe' },
  // Thông tư 16 gom ba cấp vào một ký hiệu, màu ACI 15. THCS giữ #994c4c; mầm non và tiểu học sáng hơn, cùng họ gạch đỏ. solidOpacity giúp ba màu này còn tách được khi thu nhỏ (tô đặc).
  "3-MN": { label: 'Trường mầm non', layer: 'DAT_HTXH_Truonghoc', color: '#ff8f70', pattern: 'Truonghoc', solidOpacity: 0.62 },
  "4-TH": { label: 'Trường tiểu học', layer: 'DAT_HTXH_Truonghoc', color: '#e25b48', pattern: 'Truonghoc', solidOpacity: 0.62 },
  "5-THCS": { label: 'Trường THCS', layer: 'DAT_HTXH_Truonghoc', aci: 15, color: '#994c4c', pattern: 'Truonghoc', solidOpacity: 0.62 },
  "6-THPT": { label: 'Trường THPT', layer: 'DAT_HTXH_TruongTHPT', aci: 24, color: '#992600', pattern: 'THPT' },
  "7-YT": { label: 'Y tế', layer: 'DAT_HTXH_Yte', aci: 220, color: '#ff00bf', pattern: 'Yte' },
  "8-VH": { label: 'Văn hóa', layer: 'DAT_HTXH_Vanhoa', aci: 243, color: '#cc667f', pattern: 'Vanhoa' },
  "TDTT": { label: 'Thể dục thể thao', layer: 'DAT_HTXH_Theducthethao', aci: 94, color: '#009900', pattern: 'TDTT' },
  "9-TM": { label: 'Khu dịch vụ (chợ, TTTM)', layer: 'DAT_Dichvu', aci: 12, color: '#cc0000', pattern: 'Dichvu' },
  // Cơ sở nhà đất chưa sử dụng: không có trong TT16 (khác loại đất "Chưa sử dụng" DCS), mượn hoa văn, màu riêng để không lẫn
  "12-CSD": { label: 'Cơ sở nhà đất chưa sử dụng', layer: 'CSD (ngoài TT16)', color: '#f08c00', pattern: 'Chuasudung', fillOpacity: 0.45 }
};
// Loại đất Mục 04 còn lại (và đầu mục tương ứng của quy hoạch chung). codes: tên phân lớp, bỏ tiền tố giai đoạn
Object.assign(TT16_STYLES, {
  "O-NO": { label: 'Nhóm nhà ở', layer: 'DAT_O_Nhomnhao', aci: 42, color: '#cc9900', pattern: 'Nhomnhao' },
  // Hỗn hợp / di tích / an ninh / cây xanh hạn chế: cùng ACI với Mục 02 → dùng ô C_* (QHC 1/10.000)
  "O-HH": { label: 'Hỗn hợp nhóm nhà ở và dịch vụ', layer: 'DAT_O_Honhop_Nhomo', aci: 22, color: '#cc3200', pattern: 'C_HH' },
  "O-LX": { label: 'Làng xóm, dân cư nông thôn', layer: 'DAT_O_Langxom', aci: 57, color: '#7f7f40', pattern: 'Langxom' },
  "CX-HC": { label: 'Cây xanh sử dụng hạn chế', layer: 'DAT_Cayxanhhanche', aci: 94, color: '#009900', pattern: 'C_CXHC' },
  "CX-CD": { label: 'Cây xanh chuyên dụng', layer: 'DAT_Cayxanhchuyendung', aci: 126, color: '#007f5f', pattern: 'Cayxanhchuyendung' },
  "SX-CN": { label: 'Sản xuất công nghiệp, kho bãi', layer: 'DAT_SX_Congnghiep', aci: 192, color: '#6600cc', pattern: 'Congnghiep' },
  "SX-VL": { label: 'Khai thác khoáng sản, VLXD', layer: 'DAT_SX_Vatlieu', aci: 175, color: '#4d4d99', pattern: 'Vatlieu' },
  // ACI 1 như Mục 02 (C-DVCC). Lưới đỏ đặc dễ đục nền: hạ nền / tô đặc / nét hatch (hatchOpacity).
  "CC-DV": { label: 'Công cộng - dịch vụ', layer: 'DAT_DD_DVCCdothi', aci: 1, color: '#ff0000', pattern: 'DVCC', solidOpacity: 0.35, fillOpacity: 0.28, hatchOpacity: 0.5 },
  "DT-NC": { label: 'Đào tạo, nghiên cứu', layer: 'DAT_DaotaoNC', aci: 144, color: '#007399', pattern: 'DaotaoNC' },
  "CQ": { label: 'Cơ quan, trụ sở', layer: 'DAT_Coquan', aci: 34, color: '#994c00', pattern: 'Coquan' },
  "DL": { label: 'Khu dịch vụ du lịch', layer: 'DAT_Dulich', aci: 210, color: '#ff00ff', pattern: 'Dulich' },
  "DT-TG": { label: 'Di tích, tôn giáo', layer: 'DAT_Ditich_tongiao', aci: 16, color: '#7f0000', pattern: 'C_DTTG' },
  "AN": { label: 'An ninh', layer: 'DAT_Anninh', aci: 64, color: '#739900', pattern: 'C_AN' },
  "QP": { label: 'Quốc phòng', layer: 'DAT_Quocphong', aci: 79, color: '#394c26', pattern: 'Quocphong' },
  "GT": { label: 'Đường giao thông', layer: 'DAT_HTKT_DuongGT', aci: 251, color: '#5b5b5b', pattern: 'DuongGT' },
  "NTR": { label: 'Nghĩa trang', layer: 'DAT_HTKT_Nghiatrang', aci: 251, color: '#5b5b5b', pattern: 'Nghiatrang' },
  "HTK": { label: 'Hạ tầng kỹ thuật khác', layer: 'DAT_HTKT_Hatangkhac', aci: 199, color: '#39264c', pattern: 'Hatangkhac' },
  "NN": { label: 'Sản xuất nông nghiệp', layer: 'DAT_NN_Nongnghiep', aci: 3, color: '#00ff00', pattern: 'Nongnghiep' },
  "RDD": { label: 'Rừng đặc dụng', layer: 'DAT_NN_Rungdacdung', aci: 148, color: '#00394c', pattern: 'Rungdacdung' },
  "RPH": { label: 'Rừng phòng hộ', layer: 'DAT_NN_Rungphongho', aci: 129, color: '#264c43', pattern: 'Rungphongho' },
  "RSX": { label: 'Rừng sản xuất', layer: 'DAT_NN_Rungsanxuat', aci: 107, color: '#3f7f4f', pattern: 'Rungsanxuat' },
  "TS": { label: 'Nuôi trồng thủy sản', layer: 'DAT_NN_Thuysan', aci: 150, color: '#007fff', pattern: 'Thuysan' },
  "HO": { label: 'Hồ, ao, đầm', layer: 'DAT_KHAC_Honuoc', aci: 154, color: '#004c99', pattern: 'Honuoc' },
  "SS": { label: 'Sông, suối, kênh, rạch', layer: 'DAT_KHAC_Songsuoi', aci: 152, color: '#0066cc', pattern: 'Songsuoi' },
  "MNB": { label: 'Mặt nước ven biển', layer: 'DAT_KHAC_Matnuocbien', aci: 152, color: '#0066cc', pattern: 'Matnuocbien' },
  "DCS": { label: 'Đất chưa sử dụng', layer: 'DAT_KHAC_Chuasudung', aci: 9, color: '#c0c0c0', pattern: 'Chuasudung', fillOpacity: 0.45 },
  // TT16 Mục 02/04/05 không có ô hoa văn. Tô đặc cùng màu chú giải sơ đồ 1/25.000.
  "BBC": { label: 'Bãi bồi, bãi cát', layer: 'DAT_KHAC_Baiboi', color: SAND_COLOR, fillOpacity: 0.55 }
});
// QHC 1/10.000 (Mục 02 PL1): ô lặp C_* trích từ Phụ lục, màu theo mã ACI của Mục 02. Văn hóa – TDTT là chấm rải
// ngẫu nhiên, không có chu kỳ trong ô Phụ lục: dùng lại ô TDTT của Mục 04 (cùng ACI 94).
// Chưa gắn vào PATTERN_CODES: tên phân lớp DAT_DD_* / DAT_NDD_* / DAT_NNK_* của đồ án hiện có vẫn tô theo bộ QHPK.
Object.assign(TT16_STYLES, {
  "C-DVO": { label: 'Đơn vị ở', layer: 'DAT_DD_Donvio', aci: 30, color: '#ff7f00', pattern: 'C_DVO' },
  "C-HH": { label: 'Hỗn hợp (đơn vị ở và dịch vụ công cộng đô thị)', layer: 'DAT_DD_Honhop', aci: 22, color: '#cc3200', pattern: 'C_HH' },
  "C-DVCC": { label: 'Dịch vụ - công cộng đô thị', layer: 'DAT_DD_DVCCdothi', aci: 1, color: '#ff0000', pattern: 'C_DVCC', solidOpacity: 0.35, fillOpacity: 0.28, hatchOpacity: 0.5 },
  "C-CQDT": { label: 'Cơ quan, trụ sở đô thị', layer: 'DAT_DD_Coquandothi', aci: 34, color: '#994c00', pattern: 'C_CQDT' },
  "C-CXDT": { label: 'Cây xanh sử dụng công cộng đô thị', layer: 'DAT_DD_CayxanhCCdothi', aci: 72, color: '#66cc00', pattern: 'C_CXDT' },
  "C-GTDT": { label: 'Giao thông đô thị', layer: 'DAT_DD_Giaothongdothi', aci: 8, color: '#808080', pattern: 'C_GTDT' },
  "C-HTDT": { label: 'Hạ tầng kỹ thuật khác cấp đô thị', layer: 'DAT_DD_HTkhacdothi', aci: 195, color: '#734c99', pattern: 'C_HTDT' },
  "C-CN": { label: 'Sản xuất công nghiệp, kho tàng', layer: 'DAT_NDD_Congnghiep', aci: 192, color: '#6600cc', pattern: 'C_CN' },
  "C-DT": { label: 'Trung tâm đào tạo, nghiên cứu', layer: 'DAT_NDD_Daotao', aci: 144, color: '#007399', pattern: 'C_DT' },
  "C-CQ": { label: 'Cơ quan, trụ sở ngoài đô thị', layer: 'DAT_NDD_Coquan', aci: 46, color: '#7f5f00', pattern: 'C_CQ' },
  "C-DL": { label: 'Dịch vụ, du lịch', layer: 'DAT_NDD_Dulich', aci: 210, color: '#ff00ff', pattern: 'C_DL' },
  "C-YT": { label: 'Trung tâm y tế', layer: 'DAT_NDD_Yte', aci: 220, color: '#ff00bf', pattern: 'C_YT' },
  "C-VHTT": { label: 'Trung tâm văn hóa, thể dục thể thao', layer: 'DAT_NDD_Vanhoathethao', aci: 94, color: '#009900', pattern: 'TDTT' },
  "C-CXHC": { label: 'Cây xanh sử dụng hạn chế', layer: 'DAT_NDD_CayxanhSDHC', aci: 94, color: '#009900', pattern: 'C_CXHC' },
  "C-CXCD": { label: 'Cây xanh chuyên dụng', layer: 'DAT_NDD_CayxanhCD', aci: 126, color: '#007f5f', pattern: 'C_CXCD' },
  "C-DTTG": { label: 'Di tích, tôn giáo', layer: 'DAT_NDD_Ditich', aci: 16, color: '#7f0000', pattern: 'C_DTTG' },
  "C-DCNT": { label: 'Điểm dân cư nông thôn', layer: 'DAT_NDD_DancuNT', aci: 57, color: '#7f7f40', pattern: 'C_DCNT' },
  "C-AN": { label: 'An ninh', layer: 'DAT_NDD_Anninh', aci: 64, color: '#739900', pattern: 'C_AN' },
  "C-QP": { label: 'Quốc phòng', layer: 'DAT_NDD_Quocphong', aci: 79, color: '#394c26', pattern: 'C_QP' },
  "C-GTDN": { label: 'Giao thông đối ngoại', layer: 'DAT_NDD_GiaothongDN', aci: 251, color: '#5b5b5b', pattern: 'C_GTDN' },
  "C-HTNG": { label: 'Hạ tầng kỹ thuật khác ngoài đô thị', layer: 'DAT_NDD_HTkhacdoingoai', aci: 199, color: '#39264c', pattern: 'C_HTNG' },
  "C-NN": { label: 'Sản xuất nông nghiệp', layer: 'DAT_NNK_Nongnghiep', aci: 3, color: '#00ff00', pattern: 'C_NN' },
  "C-RDD": { label: 'Rừng đặc dụng', layer: 'DAT_NNK_Rungdacdung', aci: 148, color: '#00394c', pattern: 'C_RDD' },
  "C-RPH": { label: 'Rừng phòng hộ', layer: 'DAT_NNK_Rungphongho', aci: 129, color: '#264c43', pattern: 'C_RPH' },
  "C-RSX": { label: 'Rừng sản xuất', layer: 'DAT_NNK_Rungsanxuat', aci: 107, color: '#3f7f4f', pattern: 'C_RSX' },
  "C-TS": { label: 'Nuôi trồng thủy sản', layer: 'DAT_NNK_Thuysan', aci: 150, color: '#007fff', pattern: 'C_TS' },
  "C-CSD": { label: 'Chưa sử dụng', layer: 'DAT_NNK_Chuasudung', aci: 9, color: '#c0c0c0', pattern: 'C_CSD', fillOpacity: 0.45 },
  "C-HO": { label: 'Hồ, ao, đầm', layer: 'DAT_NNK_Honuoc', aci: 154, color: '#004c99', pattern: 'C_HO' },
  "C-SS": { label: 'Sông, suối, kênh, rạch', layer: 'DAT_NNK_Songsuoi', aci: 152, color: '#0066cc', pattern: 'C_SS' },
  "C-MNB": { label: 'Mặt nước ven biển', layer: 'DAT_NNK_Matnuocbien', aci: 152, color: '#0066cc', pattern: 'C_MNB' }
});
// QHCT 1/500 (Mục 05 PL1): mặc định ô Mục 04; di tích / an ninh / cây xanh hạn chế dùng ô Mục 02 (cùng ACI).
// Hậu tố cấp _QG / _CV / _CT / _CH / _DVO cùng hoa văn; landPatternKey bỏ hậu tố đó trước khi đối chiếu PATTERN_CODES.
Object.assign(TT16_STYLES, {
  "T-LK": { label: 'Nhà ở liền kề', layer: 'DAT_NO_Nhaolienke', aci: 32, color: '#cc6600', pattern: 'Nhomnhao' },
  "T-BT": { label: 'Nhà ở biệt thự', layer: 'DAT_NO_Nhaobietthu', aci: 56, color: '#7f7f00', pattern: 'Nhaobietthu' },
  "T-CC": { label: 'Nhà ở chung cư', layer: 'DAT_NO_Nhaochungcu', aci: 40, color: '#ffbf00', pattern: 'Honhop' },
  "T-CCHH": { label: 'Nhà chung cư hỗn hợp', layer: 'DAT_NO_NhaochungcuHH', aci: 44, color: '#997300', pattern: 'Honhop' },
  "T-NT": { label: 'Nhà ở nông thôn', layer: 'DAT_NO_Nhaonongthon', aci: 57, color: '#7f7f40', pattern: 'Langxom' },
  "T-VH": { label: 'Văn hóa', layer: 'DAT_CTHTXH_Vanhoa', aci: 243, color: '#cc667f', pattern: 'Vanhoa' },
  "T-YT": { label: 'Y tế', layer: 'DAT_CTHTXH_Yte', aci: 220, color: '#ff00bf', pattern: 'Yte' },
  "T-TH": { label: 'Trường THCS, tiểu học, mầm non', layer: 'DAT_CTHTXH_Truonghoc', aci: 15, color: '#994c4c', pattern: 'Truonghoc' },
  "T-THPT": { label: 'Trường THPT', layer: 'DAT_CTHTXH_TruongTHPT', aci: 24, color: '#992600', pattern: 'THPT' },
  "T-TDTT": { label: 'Thể dục thể thao', layer: 'DAT_CTHTXH_Theducthethao', aci: 94, color: '#009900', pattern: 'TDTT' },
  "T-CXCC": { label: 'Cây xanh công cộng', layer: 'DAT_CTHTXH_CayxanhCC', aci: 72, color: '#66cc00', pattern: 'CayxanhCC' },
  "T-TM": { label: 'Thương mại dịch vụ', layer: 'DAT_CTHTXD_ThuongmaiDV', aci: 12, color: '#cc0000', pattern: 'Anninh' },
  "T-CN": { label: 'Công nghiệp, TTCN, kho tàng', layer: 'DAT_CTSX_Congnghiep', aci: 192, color: '#6600cc', pattern: 'Congnghiep' },
  "T-DT": { label: 'Đào tạo, nghiên cứu', layer: 'DAT_CT_Daotaonghiencuu', aci: 144, color: '#007399', pattern: 'DaotaoNC' },
  "T-CQ": { label: 'Cơ quan, trụ sở', layer: 'DAT_CT_Coquan', aci: 34, color: '#994c00', pattern: 'Coquan' },
  "T-DV": { label: 'Dịch vụ', layer: 'DAT_CT_Dichvu', aci: 12, color: '#cc0000', pattern: 'Dichvu' },
  "T-DL": { label: 'Du lịch', layer: 'DAT_CT_Dulich', aci: 210, color: '#ff00ff', pattern: 'Dulich' },
  "T-DTTG": { label: 'Di tích, tôn giáo', layer: 'DAT_CT_Ditichtongiao', aci: 16, color: '#7f0000', pattern: 'C_DTTG' },
  "T-CXHC": { label: 'Cây xanh sử dụng hạn chế', layer: 'DAT_CT_Cayxanhhanche', aci: 94, color: '#009900', pattern: 'C_CXHC' },
  "T-CXCD": { label: 'Cây xanh chuyên dụng', layer: 'DAT_CT_Cayxanhchuyendung', aci: 126, color: '#007f5f', pattern: 'Cayxanhchuyendung' },
  "T-AN": { label: 'An ninh', layer: 'DAT_CT_Anninh', aci: 64, color: '#739900', pattern: 'C_AN' },
  "T-QP": { label: 'Quốc phòng', layer: 'DAT_CT_Quocphong', aci: 79, color: '#394c26', pattern: 'Quocphong' },
  "T-GT": { label: 'Đường giao thông', layer: 'DAT_CTHTKT_DuongGT', aci: 251, color: '#5b5b5b', pattern: 'DuongGT' },
  // ACI 252 đúng Mục 05. Bộ QHPK (2-BDX) mượn ACI 175 vì 252 sát nghĩa trang ACI 251
  "T-BDX": { label: 'Bãi đỗ xe', layer: 'DAT_CTHTKT_Baidoxe', aci: 252, color: '#848484', pattern: 'Baidoxe' },
  "T-NTR": { label: 'Nghĩa trang', layer: 'DAT_CTHTKT_Nghiatrang', aci: 251, color: '#5b5b5b', pattern: 'Nghiatrang' },
  "T-HTK": { label: 'Hạ tầng kỹ thuật khác', layer: 'DAT_CTHTKT_Hatangkhac', aci: 199, color: '#39264c', pattern: 'Hatangkhac' },
  "T-NN": { label: 'Nông nghiệp', layer: 'DAT_NLK_Nongnghiep', aci: 3, color: '#00ff00', pattern: 'Nongnghiep' },
  "T-RDD": { label: 'Rừng đặc dụng', layer: 'DAT_NLK_Rungdacdung', aci: 148, color: '#00394c', pattern: 'Rungdacdung' },
  "T-RPH": { label: 'Rừng phòng hộ', layer: 'DAT_NLK_Rungphongho', aci: 129, color: '#264c43', pattern: 'Rungphongho' },
  "T-RSX": { label: 'Rừng sản xuất', layer: 'DAT_NLK_Rungsanxuat', aci: 107, color: '#3f7f4f', pattern: 'Rungsanxuat' },
  "T-TS": { label: 'Nuôi trồng thủy sản', layer: 'DAT_NLK_Thuysan', aci: 150, color: '#007fff', pattern: 'Thuysan' },
  "T-CSD": { label: 'Chưa sử dụng', layer: 'DAT_NLK_Chuasudung', aci: 9, color: '#c0c0c0', pattern: 'Chuasudung', fillOpacity: 0.45 },
  "T-HO": { label: 'Hồ, ao, đầm', layer: 'DAT_NLK_Honuoc', aci: 154, color: '#004c99', pattern: 'Honuoc' },
  "T-SS": { label: 'Sông, suối, kênh, rạch', layer: 'DAT_NLK_Songsuoi', aci: 152, color: '#0066cc', pattern: 'Songsuoi' },
  "T-MNB": { label: 'Mặt nước ven biển', layer: 'DAT_NLK_Matnuocbien', aci: 152, color: '#0066cc', pattern: 'Matnuocbien' }
});

const PATTERN_CODES = [
  ['O-NO', ['DAT_O_NHOMNHAO', 'DAT_DD_DONVIO']],
  ['O-HH', ['DAT_O_HONHOP_NHOMO', 'DAT_O_HONHOP', 'DAT_DD_HONHOP']],
  ['O-LX', ['DAT_O_LANGXOM', 'DAT_NDD_DANCUNT']],
  ['CX-HC', ['DAT_CAYXANHHANCHE', 'DAT_NDD_CAYXANHSDHC']],
  ['CX-CD', ['DAT_CAYXANHCHUYENDUNG', 'DAT_NDD_CAYXANHCD']],
  ['SX-CN', ['DAT_SX_CONGNGHIEP', 'DAT_NDD_CONGNGHIEP']],
  ['SX-VL', ['DAT_SX_VATLIEU']],
  ['CC-DV', ['DAT_DD_DVCCDOTHI', 'DAT_DD_DVCC', 'DAT_DVCC', 'DAT_CCDV', 'DAT_CONGCONG', 'DAT_HTCC']],
  ['DT-NC', ['DAT_DAOTAONC', 'DAT_NDD_DAOTAO']],
  ['CQ', ['DAT_COQUAN', 'DAT_DD_COQUANDOTHI', 'DAT_NDD_COQUAN']],
  ['DL', ['DAT_DULICH', 'DAT_NDD_DULICH']],
  ['DT-TG', ['DAT_DITICH_TONGIAO', 'DAT_DITICHTONGIAO', 'DAT_NDD_DITICH']],
  ['AN', ['DAT_ANNINH', 'DAT_NDD_ANNINH']],
  ['QP', ['DAT_QUOCPHONG', 'DAT_NDD_QUOCPHONG']],
  ['GT', ['DAT_HTKT_DUONGGT', 'DAT_DD_GIAOTHONGDOTHI', 'DAT_NDD_GIAOTHONGDN', 'DAT_NDD_GIAOTHONG', 'DAT_NDD_GIAOTHONGDOINGOAI']],
  ['NTR', ['DAT_HTKT_NGHIATRANG']],
  ['HTK', ['DAT_HTKT_HATANGKHAC', 'DAT_HTKT_HTKTKHAC', 'DAT_HTKT_KHAC', 'DAT_DD_HTKHACDOTHI', 'DAT_NDD_HTKHACDOINGOAI', 'DAT_NDD_HTKTKHAC', 'DAT_NDD_HTKHAC', 'DAT_NDD_HATANGKHAC']],
  ['NN', ['DAT_NN_NONGNGHIEP', 'DAT_NNK_NONGNGHIEP']],
  ['RDD', ['DAT_NN_RUNGDACDUNG', 'DAT_NNK_RUNGDACDUNG']],
  ['RPH', ['DAT_NN_RUNGPHONGHO', 'DAT_NNK_RUNGPHONGHO']],
  ['RSX', ['DAT_NN_RUNGSANXUAT', 'DAT_NNK_RUNGSANXUAT']],
  ['TS', ['DAT_NN_THUYSAN', 'DAT_NNK_THUYSAN']],
  ['HO', ['DAT_KHAC_HONUOC', 'DAT_NNK_HONUOC']],
  ['SS', ['DAT_KHAC_SONGSUOI', 'DAT_NNK_SONGSUOI']],
  ['MNB', ['DAT_KHAC_MATNUOCBIEN', 'DAT_NNK_MATNUOCBIEN']],
  ['1-CV', ['DAT_HTXH_CAYXANHCC', 'DAT_DD_CAYXANHCCDOTHI']],
  ['2-BDX', ['DAT_HTKT_BAIDOXE']],
  ['3-MN', ['DAT_HTXH_TRUONGHOC_MN', 'DAT_DD_TRUONGHOC_MN', 'DAT_HTXH_TRUONGHOC', 'DAT_DD_TRUONGHOC']],
  ['4-TH', ['DAT_HTXH_TRUONGHOC_TH', 'DAT_DD_TRUONGHOC_TH']],
  ['5-THCS', ['DAT_HTXH_TRUONGHOC_THCS', 'DAT_DD_TRUONGHOC_THCS']],
  ['6-THPT', ['DAT_HTXH_TRUONGTHPT', 'DAT_DD_TRUONGTHPT']],
  ['7-YT', ['DAT_HTXH_YTE', 'DAT_NDD_YTE']],
  ['8-VH', ['DAT_HTXH_VANHOA']],
  ['TDTT', ['DAT_HTXH_THEDUCTHETHAO', 'DAT_NDD_VANHOATHETHAO']],
  ['9-TM', ['DAT_DICHVU']],
  ['DCS', ['DAT_KHAC_CHUASUDUNG', 'DAT_NNK_CHUASUDUNG']],
  ['BBC', ['DAT_KHAC_BAIBOI', 'DAT_KHAC_BAICAT', 'DAT_NNK_BAIBOI', 'DAT_NN_BAIBOI', 'DAT_NLK_BAIBOI']],
  ['T-LK', ['DAT_NO_NHAOLIENKE']],
  ['T-BT', ['DAT_NO_NHAOBIETTHU']],
  ['T-CC', ['DAT_NO_NHAOCHUNGCU']],
  ['T-CCHH', ['DAT_NO_NHAOCHUNGCUHH']],
  ['T-NT', ['DAT_NO_NHAONONGTHON']],
  ['T-VH', ['DAT_CTHTXH_VANHOA']],
  ['T-YT', ['DAT_CTHTXH_YTE']],
  ['T-TH', ['DAT_CTHTXH_TRUONGHOC']],
  ['T-THPT', ['DAT_CTHTXH_TRUONGTHPT']],
  ['T-TDTT', ['DAT_CTHTXH_THEDUCTHETHAO']],
  ['T-CXCC', ['DAT_CTHTXH_CAYXANHCC']],
  ['T-TM', ['DAT_CTHTXD_THUONGMAIDV']],
  ['T-CN', ['DAT_CTSX_CONGNGHIEP']],
  ['T-DT', ['DAT_CT_DAOTAONGHIENCUU']],
  ['T-CQ', ['DAT_CT_COQUAN']],
  ['T-DV', ['DAT_CT_DICHVU']],
  ['T-DL', ['DAT_CT_DULICH']],
  ['T-DTTG', ['DAT_CT_DITICHTONGIAO']],
  ['T-CXHC', ['DAT_CT_CAYXANHHANCHE']],
  ['T-CXCD', ['DAT_CT_CAYXANHCHUYENDUNG']],
  ['T-AN', ['DAT_CT_ANNINH']],
  ['T-QP', ['DAT_CT_QUOCPHONG']],
  ['T-GT', ['DAT_CTHTKT_DUONGGT']],
  ['T-BDX', ['DAT_CTHTKT_BAIDOXE']],
  ['T-NTR', ['DAT_CTHTKT_NGHIATRANG']],
  ['T-HTK', ['DAT_CTHTKT_HATANGKHAC']],
  ['T-NN', ['DAT_NLK_NONGNGHIEP']],
  ['T-RDD', ['DAT_NLK_RUNGDACDUNG']],
  ['T-RPH', ['DAT_NLK_RUNGPHONGHO']],
  ['T-RSX', ['DAT_NLK_RUNGSANXUAT']],
  ['T-TS', ['DAT_NLK_THUYSAN']],
  ['T-CSD', ['DAT_NLK_CHUASUDUNG']],
  ['T-HO', ['DAT_NLK_HONUOC']],
  ['T-SS', ['DAT_NLK_SONGSUOI']],
  ['T-MNB', ['DAT_NLK_MATNUOCBIEN']]
];
const patternByCode = new Map();
PATTERN_CODES.forEach(([key, codes]) => codes.forEach(code => patternByCode.set(code, key)));
const LAYER_STAGE = new Set(['HT', 'QHDD', 'QHDH', 'QH']);
const LAYER_LEVEL = new Set(['QG', 'CV', 'CT', 'CH', 'DVO', 'MN', 'TH', 'THCS', 'CHO', 'TM', 'TTTM', 'KHAC', 'PCCC', 'TANGLE']);

/**
 * Bảng token → khóa TT16 cho biểu thức MapLibre `match` (upcase `l`).
 * Gồm khóa TT16, tên layer chuẩn, và PATTERN_CODES — không đoán ngoài định nghĩa hiện có.
 */
export function tt16MatchTokens() {
  const out = new Map();
  const add = (token, key) => {
    const t = String(token || '').trim().toUpperCase();
    if (!t || !TT16_STYLES[key] || out.has(t)) return;
    out.set(t, key);
  };
  for (const key of Object.keys(TT16_STYLES)) {
    add(key, key);
    add(TT16_STYLES[key].layer, key);
  }
  for (const [key, codes] of PATTERN_CODES) {
    for (const code of codes) add(code, key);
  }
  return [...out.entries()];
}

// Nhóm và thứ tự chú giải Quy hoạch, theo Mục 04 TT16 (bảng cân đối QHPK). Ba cấp trường tách màu, cùng hoa văn.
const LEGEND_GROUPS = [
  ['Đất ở', ["O-NO", "O-HH", "O-LX"]],
  ['Hạ tầng xã hội', ["7-YT", "8-VH", "TDTT", "3-MN", "4-TH", "5-THCS", "6-THPT"]],
  ['Công cộng, cây xanh', ["CC-DV", "1-CV", "CX-HC", "CX-CD"]],
  ['Sản xuất', ["SX-CN", "SX-VL"]],
  ['Cơ quan, dịch vụ, di tích', ["DT-NC", "CQ", "9-TM", "DL", "DT-TG"]],
  ['An ninh, quốc phòng', ["AN", "QP"]],
  ['Hạ tầng kỹ thuật', ["GT", "2-BDX", "NTR", "HTK"]],
  ['Nông, lâm nghiệp, thủy sản', ["NN", "RSX", "RPH", "RDD", "BBC", "TS"]],
  ['Mặt nước, đất khác', ["DCS", "HO", "SS", "MNB", "12-CSD"]]
];
const LEGEND_KEYS = LEGEND_GROUPS.flatMap(([, keys]) => keys);

// Nhóm và thứ tự chú giải QHC 1/10.000 theo Mục 02 PL1
const QHC_LEGEND_GROUPS = [
  ['Khu đất dân dụng', ["C-DVO", "C-HH", "C-DVCC", "C-CQDT", "C-CXDT", "C-GTDT", "C-HTDT"]],
  ['Khu đất ngoài dân dụng', ["C-CN", "C-DT", "C-CQ", "C-DL", "C-YT", "C-VHTT", "C-CXHC", "C-CXCD", "C-DTTG", "C-DCNT", "C-AN", "C-QP", "C-GTDN", "C-HTNG"]],
  ['Nông nghiệp và chức năng khác', ["C-NN", "C-RDD", "C-RPH", "C-RSX", "BBC", "C-TS", "C-CSD", "C-HO", "C-SS", "C-MNB"]]
];
export const QHC_LEGEND_KEYS = QHC_LEGEND_GROUPS.flatMap(([, keys]) => keys);

/**
 * Mục 04 (QHPK) / hạ tầng chi tiết → Mục 02 (QHC 1/10.000, khóa C-*).
 * Dùng theo cấp quy hoạch (cap=qhc / slug qhc-*), không theo từng đồ án.
 * BBC / SX-VL / NTR: TT16 Mục 02 không có ô riêng — giữ mã dùng chung (chú giải QHC vẫn liệt kê BBC).
 */
export const MUC04_TO_QHC = {
  'O-NO': 'C-DVO',
  'O-HH': 'C-HH',
  'O-LX': 'C-DCNT',
  'CX-HC': 'C-CXHC',
  'CX-CD': 'C-CXCD',
  'SX-CN': 'C-CN',
  'CC-DV': 'C-DVCC',
  'DT-NC': 'C-DT',
  CQ: 'C-CQDT',
  DL: 'C-DL',
  'DT-TG': 'C-DTTG',
  AN: 'C-AN',
  QP: 'C-QP',
  GT: 'C-GTDT',
  HTK: 'C-HTDT',
  NN: 'C-NN',
  RDD: 'C-RDD',
  RPH: 'C-RPH',
  RSX: 'C-RSX',
  TS: 'C-TS',
  HO: 'C-HO',
  SS: 'C-SS',
  MNB: 'C-MNB',
  DCS: 'C-CSD',
  '12-CSD': 'C-CSD',
  '1-CV': 'C-CXDT',
  '2-BDX': 'C-HTDT',
  '3-MN': 'C-DT',
  '4-TH': 'C-DT',
  '5-THCS': 'C-DT',
  '6-THPT': 'C-DT',
  '7-YT': 'C-YT',
  '8-VH': 'C-VHTT',
  TDTT: 'C-VHTT',
  '9-TM': 'C-DVCC'
};

/** Khóa Mục 04 (và mã hạ tầng chi tiết) bị coi là lệch hệ khi xuất hiện trên tile qhc_10000. */
export const QHC_FORBIDDEN_MUC04 = new Set(Object.keys(MUC04_TO_QHC));

/** true khi slug/cap thuộc cấp QHC 1/10.000 (không gồm QHCT / QHPK / QHC25). */
export function isQhc10000Cap(capOrSlug) {
  const s = String(capOrSlug || '').trim().toLowerCase();
  if (!s) return false;
  if (s === 'qhc' || s === 'qhc10' || s === 'qhc_10000' || s === 'qhc10000') return true;
  if (s.startsWith('qhct-') || s === 'qhct' || s.startsWith('qhpk-') || s === 'qhpk') return false;
  if (s.startsWith('qhc-')) return true;
  return false;
}

/** Chuẩn hóa khóa TT16 sang Mục 02 khi đang ở cấp QHC 1/10.000; giữ nguyên nếu đã C-* / BBC / mã Mục 02 hợp lệ. */
export function toQhcMuc02Key(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  if (k.startsWith('C-') || k === 'BBC' || k === 'SX-VL' || k === 'NTR') return k;
  return MUC04_TO_QHC[k] || k;
}

/** Áp Mục 02 khi cap/slug là QHC 1/10.000; QHPK/QHCT giữ nguyên. */
export function normalizeLoaiDatForCap(key, capOrSlug) {
  if (!isQhc10000Cap(capOrSlug)) return String(key || '').trim();
  return toQhcMuc02Key(key);
}

// Bộ ký hiệu theo cấp đồ án (tab Chú giải); khóa trùng data-legend-set trong index.html.
// Bộ chưa có nhóm hiện dòng pending; bổ sung ký hiệu: thêm [tên nhóm, [khóa TT16_STYLES]] vào groups
const legendSet = (groups, pending) => ({ groups, count: groups.reduce((n, [, keys]) => n + keys.length, 0), pending });
export const LEGEND_SETS = {
  QHC25: legendSet(VISION_LEGEND_GROUPS),
  QHC: legendSet(QHC_LEGEND_GROUPS),
  QHPK: legendSet(LEGEND_GROUPS),
  QHCT: legendSet([
    ['Đất ở', ["T-LK", "T-BT", "T-CC", "T-CCHH", "T-NT"]],
    ['Hạ tầng xã hội', ["T-VH", "T-YT", "T-TH", "T-THPT", "T-TDTT", "T-CXCC", "T-TM"]],
    ['Sản xuất, cơ quan, dịch vụ', ["T-CN", "T-DT", "T-CQ", "T-DV", "T-DL", "T-DTTG", "T-CXHC", "T-CXCD"]],
    ['An ninh, quốc phòng', ["T-AN", "T-QP"]],
    ['Hạ tầng kỹ thuật', ["T-GT", "T-BDX", "T-NTR", "T-HTK"]],
    ['Nông nghiệp và đất khác', ["T-NN", "T-RDD", "T-RPH", "T-RSX", "BBC", "T-TS", "T-CSD", "T-HO", "T-SS", "T-MNB"]]
  ])
};

// Thanh #lotOpacity (0–1). Lô quy hoạch: chỉ lớp màu nền = LOT_FILL_FULL × slider (100% = 0,80).
// Hoa văn (hatch) tách pass riêng: opacity cố định theo hatchOpacity ký hiệu (mặc định 1), không nhân slider.
// Viền không nhân. QH 756 dùng thẳng slider (100% = 1).
// Mở cấp quy hoạch thường = 0,5; mở QH 756 = 1. Không đọc bản lưu cũ (bản đó là 100% = mẫu ký hiệu).
export const LOT_OPACITY_EVENT = 'qh:lot-opacity';
export const LOT_FILL_FULL = 0.8;
/** Độ dày nét hatch tối thiểu trên màn hình (CSS px), không áp khi xuất PDF (printHatchScale ≠ 1). */
export const HATCH_MIN_CSS_PX = 1;
export const LOT_SLIDER_DEFAULT = 0.5;
export const QH756_SLIDER_DEFAULT = 1;
let lotOpacity = LOT_SLIDER_DEFAULT;

export const getLotOpacity = () => lotOpacity;

export function lotFillAlpha() {
  return LOT_FILL_FULL * lotOpacity;
}

export function setLotOpacity(v) {
  const next = Math.min(1, Math.max(0, Number(v)));
  if (!Number.isFinite(next) || next === lotOpacity) return;
  lotOpacity = next;
  window.dispatchEvent(new CustomEvent(LOT_OPACITY_EVENT, { detail: next }));
}

// Từ zoom này tô hoa văn; thu nhỏ hơn tô đặc cùng màu ký hiệu.
// In PDF: setPrintTt16Detail(true) ép hoa văn dù zoom khung xem trước còn thấp (khổ lớn, khung gần full màn hình).
export const TT16_PATTERN_ZOOM = 16;
export const PRINT_TT16_DETAIL_EVENT = 'qh:print-tt16-detail';
let printForceDetail = false;
/** Nhân kích thước ô hatch khi xuất PDF (< 1 = denser, vừa mắt trên A0/4A0). */
let printHatchScale = 1;

export function setPrintTt16Detail(on) {
  const next = !!on;
  if (next === printForceDetail) return;
  printForceDetail = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRINT_TT16_DETAIL_EVENT, { detail: next }));
  }
}

/**
 * Co/giãn ô hatch khi xuất PDF theo khổ giấy (mm/px).
 * Gọi với 1 để trả về mật độ màn hình. Xóa cache ô mẫu và báo lớp vẽ lại.
 */
export function setPrintHatchScale(s) {
  const next = Math.max(0.12, Math.min(2, Number(s) || 1));
  if (Math.abs(next - printHatchScale) < 1e-3) return printHatchScale;
  printHatchScale = next;
  tileCache.clear();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRINT_TT16_DETAIL_EVENT, { detail: printForceDetail }));
  }
  return printHatchScale;
}

export function getPrintHatchScale() {
  return printHatchScale;
}

/** true khi phải tô hoa văn TT16 (đủ zoom hoặc đang xuất PDF) */
export function tt16Detailed(zoom) {
  return printForceDetail || Number(zoom) >= TT16_PATTERN_ZOOM;
}

// Viền lô PMTiles dùng cùng ngưỡng với hoa văn (TT16_PATTERN_ZOOM / tt16Detailed).
// Dưới ngưỡng chỉ nét mảnh để cả thành phố không thành lưới; từ ngưỡng đó giữ bề dày giai đoạn.
export const LOT_STROKE_THIN_PX = 0.5;
export function lotFrameWeight(zoom, fullWeight) {
  const full = Number(fullWeight) || 0;
  if (!(full > 0)) return 0;
  if (tt16Detailed(zoom)) return full;
  return LOT_STROKE_THIN_PX;
}

// Tỷ lệ ký hiệu: 1pt trong Phụ lục = PT_PX px màn hình; nét hoa văn 0.72pt, chấm r 0.36pt
const PT_PX = 1.6;
const LINE_PT = 0.72;
const DOT_R_PT = 0.36;
// Khung ô ký hiệu Phụ lục: dải QHDD/QHDH dày 2.76pt; QHDH nét 10.68pt, hở 5.4pt.
// Trên bản đồ không lấy 2.76pt (≈ 4.4px) vì nét đó che lô hẹp. Hiện trạng 1px; quy hoạch (QHDD/QHDH) 2px
// cùng màu tô — dày hơn HT để phân biệt (có thể thành lưới khi nhiều lô hẹp).
// Năm nhóm tối (an ninh, quốc phòng, ba loại rừng) trên nền vệ tinh dùng một nét 0.7px sáng hơn cùng hue, không quầng.
const FRAME_PT = 2.76;
const DASH_PT = [10.68, 5.4];
const FRAME_PX = 2;
const HT_FRAME_PX = 1;
const THIN_LIGHT_PX = 0.7;
const THIN_LIGHT_KEYS = new Set([
  'AN', 'C-AN', 'T-AN',
  'QP', 'C-QP', 'T-QP',
  'RSX', 'C-RSX', 'T-RSX',
  'RPH', 'C-RPH', 'T-RPH',
  'RDD', 'C-RDD', 'T-RDD'
]);
const dashFor = (px) => DASH_PT.map(v => +((v / FRAME_PT) * px).toFixed(1)).join(',');

const r2 = (n) => Math.round(n * 100) / 100;

function pushSeg(out, x0, y0, x1, y1) {
  out.push(r2(x0), r2(y0), r2(x1), r2(y1));
}

// Cắt đoạn vào ô [0,w]×[0,h] để hoa văn lặp liền mạch ở mép ô
function clipSeg(out, w, h, x0, y0, x1, y1) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const p = [-dx, dx, -dy, dy];
  const q = [x0, w - x0, y0, h - y0];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-8) { if (q[i] < -1e-6) return; }
    else {
      const t = q[i] / p[i];
      if (p[i] < 0) { if (t > t1) return; if (t > t0) t0 = t; }
      else { if (t < t0) return; if (t < t1) t1 = t; }
    }
  }
  if (t1 - t0 < 1e-3) return;
  pushSeg(out, x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy);
}

// Nét ở mép 0 thuộc ô này (mép w / h là mép 0 của ô kế) để khoảng cách đều qua chỗ nối ô
function vLines(w, h, step) {
  const s = [];
  for (let x = 0; x < w - 0.05; x += step) pushSeg(s, x, 0, x, h);
  return s;
}

function hLines(w, h, step) {
  const s = [];
  for (let y = 0; y < h - 0.05; y += step) pushSeg(s, 0, y, w, y);
  return s;
}

// dir > 0: nét \; dir < 0: nét /. Cạnh ô là bội của step thì lặp khít
function diagonals(w, h, step, dir) {
  const s = [];
  if (dir > 0) {
    for (let b = -w; b <= h + step; b += step) clipSeg(s, w, h, 0, b, w, b + w);
  } else {
    for (let b = 0; b <= w + h + step; b += step) clipSeg(s, w, h, 0, b, w, b - w);
  }
  return s;
}

function crosshatch(w, h, step) {
  return diagonals(w, h, step, 1).concat(diagonals(w, h, step, -1));
}

// Kẻ dọc, giữa hai kẽ là nét chéo ngắn (hỗn hợp nhà ở và dịch vụ)
function vSlashes(w, h, step) {
  const s = vLines(w, h, step);
  const pitch = step * 0.9;
  const n = Math.round(w / step);
  for (let i = 0; i < n; i++) {
    const x0 = i * step;
    for (let y = -pitch; y < h + pitch; y += pitch) {
      const phase = (i % 2) * pitch * 0.45;
      clipSeg(s, w, h, x0 + step * 0.18, y + phase + pitch * 0.62, x0 + step * 0.82, y + phase);
    }
  }
  return s;
}

function dotGrid(w, h, step, stagger) {
  const d = [];
  let row = 0;
  for (let y = step / 2; y < h - 0.05; y += step) {
    const ox = stagger && (row % 2) ? step / 2 : 0;
    for (let x = step / 2 + ox; x < w - 0.05; x += step) d.push(r2(x), r2(y));
    if (stagger && row % 2) { d.push(0, r2(y)); d.push(r2(w), r2(y)); }
    row++;
  }
  return d;
}

function plusGrid(w, h, step, arm, stagger) {
  const s = [];
  let row = 0;
  for (let y = step / 2; y < h - 0.05; y += step) {
    const ox = stagger && (row % 2) ? step / 2 : 0;
    const xs = [];
    for (let x = step / 2 + ox; x < w - 0.05; x += step) xs.push(x);
    if (stagger && row % 2) xs.push(0, w);
    xs.forEach(x => {
      clipSeg(s, w, h, x - arm, y, x + arm, y);
      clipSeg(s, w, h, x, y - arm, x, y + arm);
    });
    row++;
  }
  return s;
}

// Tam giác rỗng xếp so le (đất du lịch)
function triangles(w, h, step) {
  const s = [];
  const hw = step * 0.3, hh = step * 0.26;
  let row = 0;
  for (let y = step * 0.55; y < h; y += step * 0.85) {
    const ox = row % 2 ? step / 2 : 0;
    for (let x = ox; x <= w + step; x += step) {
      clipSeg(s, w, h, x - hw, y + hh, x, y - hh);
      clipSeg(s, w, h, x, y - hh, x + hw, y + hh);
      clipSeg(s, w, h, x + hw, y + hh, x - hw, y + hh);
    }
    row++;
  }
  return s;
}

// Lát xương cá: ván 2u × u viền kín, xoay 45° (đất đào tạo, nghiên cứu). Trước khi xoay, ván ngang H_k = [k, k+2]×[k, k+1]
// và ván đứng V_k = [k+1, k+2]×[k-2, k] lát kín theo hai véc tơ (1, 1) và (2, -2) → ô lặp w = 2√2·u, h = √2·u
function herringbone(u) {
  const w = r2(2 * Math.SQRT2 * u), h = r2(Math.SQRT2 * u);
  const s = [];
  const rot = (x, y) => [((x - y) / Math.SQRT2) * u, ((x + y) / Math.SQRT2) * u];
  const plank = (x0, y0, x1, y1) => {
    const p = [rot(x0, y0), rot(x1, y0), rot(x1, y1), rot(x0, y1)];
    for (let i = 0; i < 4; i++) clipSeg(s, w, h, ...p[i], ...p[(i + 1) % 4]);
  };
  for (let m = -3; m <= 3; m++) {
    for (let k = -4; k <= 4; k++) {
      const ox = k + 2 * m, oy = k - 2 * m;
      plank(ox, oy, ox + 2, oy + 1);
      plank(ox + 1, oy - 2, ox + 2, oy);
    }
  }
  return { w, h, segs: s };
}

// Lưới tam giác đều cạnh a, nét 0° / 60° / 120° (đất quốc phòng): ô w = a, h = a√3
function triNet(a) {
  const w = a, h = r2(a * Math.sqrt(3));
  const s = [];
  pushSeg(s, 0, 0, w, 0);
  pushSeg(s, 0, h / 2, w, h / 2);
  for (let k = -1; k <= 1; k++) {
    clipSeg(s, w, h, k * a, 0, k * a + a, h);
    clipSeg(s, w, h, k * a + a, 0, k * a, h);
  }
  return { w, h, segs: s };
}

// Đan chéo ±45° bằng nét đôi cách nhau gap (hạ tầng kỹ thuật khác); size là bội của step
function doubleCross(size, step, gap) {
  const s = [];
  for (let b = -size; b <= size * 2; b += step) {
    [0, gap].forEach(o => {
      clipSeg(s, size, size, 0, b + o, size, b + o + size);
      clipSeg(s, size, size, 0, b + o, size, b + o - size);
    });
  }
  return s;
}

function squares(w, h, step) {
  const s = [];
  const m = step * 0.2;
  for (let y = 0; y < h - 0.01; y += step) {
    for (let x = 0; x < w - 0.01; x += step) {
      pushSeg(s, x + m, y + m, x + step - m, y + m);
      pushSeg(s, x + step - m, y + m, x + step - m, y + step - m);
      pushSeg(s, x + step - m, y + step - m, x + m, y + step - m);
      pushSeg(s, x + m, y + step - m, x + m, y + m);
    }
  }
  return s;
}

function hWaves(w, h, rowStep, amp, cycles) {
  const s = [];
  const n = cycles * 6;
  for (let y = rowStep / 2; y < h - 0.05; y += rowStep) {
    let px = 0, py = y;
    for (let i = 1; i <= n; i++) {
      const x = (w * i) / n;
      const ny = y + amp * Math.sin((i / n) * cycles * Math.PI * 2);
      pushSeg(s, px, py, x, ny);
      px = x; py = ny;
    }
  }
  return s;
}

function vDashes(w, h, dash, gap, colStep) {
  const s = [];
  const period = dash + gap;
  for (let x = colStep / 2; x < w - 0.05; x += colStep) {
    for (let y = 0; y < h; y += period) clipSeg(s, w, h, x, y, x, y + dash);
  }
  return s;
}

function hDashes(w, h, dash, gap, rowStep, stagger) {
  const s = [];
  const period = dash + gap;
  let row = 0;
  for (let y = rowStep / 2; y < h - 0.05; y += rowStep) {
    const ox = stagger && (row % 2) ? period / 2 : 0;
    for (let x = -period + ox; x < w; x += period) clipSeg(s, w, h, x, y, x + dash, y);
    row++;
  }
  return s;
}

function hGaps(w, h, rowStep) {
  const s = [];
  const gap = w * 0.22;
  let row = 0;
  for (let y = rowStep / 2; y < h - 0.05; y += rowStep) {
    const g0 = (row % 3) * (w / 3);
    if (g0 > 0.2) pushSeg(s, 0, y, g0, y);
    if (g0 + gap < w - 0.2) pushSeg(s, g0 + gap, y, w, y);
    row++;
  }
  return s;
}

function honeycomb(r) {
  const dx = 1.5 * r;
  const dy = Math.sqrt(3) * r;
  const w = r2(dx * 2);
  const h = r2(dy);
  const s = [];
  for (let col = -1; col <= 3; col++) {
    for (let row = -1; row <= 2; row++) {
      const cx = col * dx;
      const cy = row * dy + (((col % 2) + 2) % 2) * (dy / 2);
      for (let i = 0; i < 6; i++) {
        const a0 = (Math.PI / 3) * i;
        const a1 = (Math.PI / 3) * (i + 1);
        clipSeg(s, w, h,
          cx + r * Math.cos(a0), cy + r * Math.sin(a0),
          cx + r * Math.cos(a1), cy + r * Math.sin(a1));
      }
    }
  }
  return { w, h, segs: s };
}

// Hoa văn trích từ Phụ lục thưa hơn hẳn các loại đất khác khi đặt cạnh nhau: thu nhỏ khoảng cách (giữ độ dày nét, cỡ chấm)
const DENSE_SCALE = 0.7;
// Mật độ +50% so với Phụ lục (ô lặp × 1/√1.5 → số ký hiệu / diện tích × 1.5): nông nghiệp, đào tạo–NC, y tế, di tích–tôn giáo
const NN_DENSE_SCALE = 1 / Math.sqrt(1.5);
// QHPK 1/2.000: hatch các loại này dày, che nền vệ tinh. Nhân tỷ lệ ô lên 2 (độ dày nét giữ nguyên, khoảng cách nét gấp đôi).
// Chỉ khóa Mục 04 còn dùng ô Mục 04; O-HH / AN / DT-TG / CX-HC đã trỏ ô Mục 02 (không nhân).
const LOOSE_HATCH_KEYS = new Set(['O-NO', 'CC-DV', 'QP', 'HTK']);

// Ô lặp: w × h (pt); segs [x0,y0,x1,y1,…]; dots [x,y,…]; round: đầu nét tròn (hoa văn chấm); dotR: bán kính chấm (pt);
// scale: tỷ lệ hatch so với Phụ lục (mặc định 1)
/** Xoay ô 90° (đổi trục x↔y) khi trích PDF bị ngang so với mẫu TT16. */
function transposeTile(t) {
  const segs = t.segs || [];
  const out = [];
  for (let i = 0; i + 3 < segs.length; i += 4) {
    out.push(segs[i + 1], segs[i], segs[i + 3], segs[i + 2]);
  }
  const dots = t.dots || [];
  const dout = [];
  for (let i = 0; i + 1 < dots.length; i += 2) dout.push(dots[i + 1], dots[i]);
  return {
    ...t,
    w: t.h,
    h: t.w,
    segs: out,
    dots: dout.length ? dout : dots
  };
}

const TILES = {
  Yte: { w: 5.91, h: 5.88, scale: DENSE_SCALE * NN_DENSE_SCALE,
    segs: [0,4.86,3.38,4.86,5.06,4.86,5.91,4.86,5.06,4.86,5.06,0.54] },
  Vanhoa: { w: 11.43, h: 11.43,
    segs: [6.68,11.43,0,4.75,11.43,4.78,6.65,0,9.56,11.43,0,1.87,11.43,1.93,9.51,0,0,11.15,0.38,10.77,1.82,9.33,3.14,7.89,4.58,6.45,6.02,5.01,7.46,3.69,8.9,2.25,10.34,0.81,11.08,0,11.05,11.43,11.43,11.02,0.38,7.89,1.82,6.45,3.14,5.01,4.58,3.69,6.02,2.25,7.46,0.81,8.9,10.77,10.34,9.33,0.38,5.01,1.82,3.69,3.14,2.25,4.58,0.81,6.02,10.77,7.46,9.33,8.9,7.89,10.34,6.45,0,2.63,0.38,2.25,1.82,0.81,2.56,0,2.53,11.43,3.14,10.77,4.58,9.33,6.02,7.89,7.46,6.45,8.9,5.01,10.34,3.69,11.43,2.5,0.38,10.77,0,10.39,11.43,10.52,10.34,9.33,8.9,7.89,7.46,6.45,6.02,5.01,4.58,3.69,3.14,2.25,1.82,0.81,3.8,11.43,3.14,10.77,1.82,9.33,0.38,7.89,10.34,6.45,8.9,5.01,7.46,3.69,6.02,2.25,4.58,0.81,3.77,0] },
  TDTT: { w: 18, h: 18, round: true,
    segs: [1.34,1.6,1.58,1.36,2.06,5.68,2.3,5.32,5.18,1.96,5.42,1.72,2.78,9.76,3.02,9.4,5.9,6.04,6.14,5.68,9.02,2.32,9.26,1.96,0.38,17.44,0.62,17.08,3.5,13.72,3.74,13.48,6.62,10,6.86,9.76,9.74,6.4,9.98,6.04,12.86,2.68,13.1,2.32,4.22,17.8,4.46,17.44,7.34,14.08,7.58,13.72,10.46,10.36,10.7,10.12,13.58,6.64,13.82,6.4,16.7,3.04,16.94,2.68,8.22,18,8.42,17.8,11.18,14.44,11.42,14.08,14.3,10.72,14.54,10.36,17.42,7,17.66,6.76,15.02,14.8,15.26,14.44,1.34,1.6,1.58,1.72,5.18,1.96,5.42,1.96,9.02,2.32,9.26,2.32,12.86,2.68,13.1,2.68,16.7,3.04,16.94,3.04,2.06,5.68,2.3,5.68,5.9,6.04,6.14,6.04,9.74,6.4,9.98,6.4,13.58,6.64,13.94,6.76,17.42,7,17.78,7,2.78,9.76,3.14,9.76,6.62,10,6.98,10.12,10.46,10.36,10.82,10.36,14.3,10.72,14.66,10.72,0,13.47,0.02,13.48,3.5,13.72,3.86,13.72,7.34,14.08,7.7,14.08,11.18,14.44,11.54,14.44,15.02,14.8,15.38,14.8,0.38,17.44,0.74,17.44,4.22,17.8,4.58,17.8,0.74,17.44,0.62,17.08,0.02,13.48,0,13.42,4.58,17.8,4.46,17.44,3.86,13.72,3.74,13.48,3.14,9.76,3.02,9.4,2.3,5.68,2.3,5.32,1.58,1.72,1.58,1.36,8.37,18,8.3,17.8,7.7,14.08,7.58,13.72,6.98,10.12,6.86,9.76,6.14,6.04,6.14,5.68,5.42,1.96,5.42,1.72,11.54,14.44,11.42,14.08,10.82,10.36,10.7,10.12,9.98,6.4,9.98,6.04,9.26,2.32,9.26,1.96,15.38,14.8,15.26,14.44,14.66,10.72,14.54,10.36,13.94,6.76,13.82,6.4,13.1,2.68,13.1,2.32,17.78,7,17.66,6.76,16.94,3.04,16.94,2.68,2.18,3.28,2.66,2.8,2.9,9.4,3.38,8.92,7.94,4.12,8.3,3.76,3.62,15.52,4.1,15.04,8.66,10.24,9.02,9.88,13.7,5.08,14.06,4.6,9.38,16.36,9.74,15.88,14.42,11.2,14.78,10.72,15.02,17.2,15.5,16.84,4.1,15.52,4.1,15.04,3.38,9.4,3.38,8.92,2.66,3.28,2.66,2.8,9.86,16.48,9.74,15.88,9.14,10.36,9.02,9.88,8.42,4.24,8.3,3.76,15.5,17.32,15.5,16.84,14.78,11.2,14.78,10.72,14.18,5.08,14.06,4.6,2.18,3.28,2.66,3.28,7.94,4.12,8.42,4.24,13.7,5.08,14.18,5.08,2.9,9.4,3.38,9.4,8.66,10.24,9.14,10.36,14.42,11.2,14.9,11.2,3.62,15.52,4.1,15.52,9.38,16.36,9.86,16.48,15.02,17.2,15.5,17.32,1.22,2.68,1.58,2.56,5.78,0.88,6.14,0.76,0,6.49,0.26,6.4,4.46,4.84,4.82,4.72,8.9,3.04,9.38,2.92,13.46,1.36,13.82,1.24,3.14,8.68,3.5,8.56,7.7,7,8.06,6.88,12.14,5.2,12.5,5.08,16.7,3.52,17.06,3.4,1.82,12.64,2.18,12.4,6.38,10.84,6.74,10.72,10.82,9.16,11.18,9.04,15.38,7.36,15.74,7.24,0.5,16.48,0.86,16.36,5.06,14.8,5.42,14.56,9.5,13,9.86,12.88,14.06,11.32,14.42,11.2,8.18,16.96,8.66,16.72,12.74,15.16,13.1,15.04,17.3,13.48,17.66,13.36,15.98,17.32,16.34,17.2,13.46,1.36,13.7,1.6,16.7,3.52,16.94,3.76,5.78,0.88,6.02,1.12,8.9,3.04,9.26,3.28,12.14,5.2,12.38,5.44,15.38,7.36,15.62,7.6,1.22,2.68,1.46,2.8,4.46,4.84,4.7,4.96,7.7,7,7.94,7.12,10.82,9.16,11.06,9.28,14.06,11.32,14.3,11.44,17.3,13.48,17.54,13.6,0,6.59,0.26,6.76,3.14,8.68,3.38,8.92,6.38,10.84,6.62,11.08,9.5,13,9.86,13.24,12.74,15.16,12.98,15.4,15.98,17.32,16.22,17.56,1.82,12.64,2.06,12.76,5.06,14.8,5.3,14.92,8.18,16.96,8.54,17.08,0.5,16.48,0.74,16.72,0.26,6.76,0.26,6.4,1.46,2.8,1.58,2.56,0.74,16.72,0.86,16.36,2.06,12.76,2.18,12.52,3.38,8.92,3.5,8.56,4.7,4.96,4.82,4.72,6.02,1.12,6.14,0.76,5.3,14.92,5.42,14.56,6.62,11.08,6.74,10.72,7.94,7.12,8.06,6.88,9.26,3.28,9.38,2.92,8.54,17.08,8.66,16.72,9.86,13.24,9.86,12.88,11.06,9.28,11.18,9.04,12.38,5.44,12.5,5.08,13.7,1.6,13.82,1.24,12.98,15.4,13.1,15.04,14.3,11.44,14.42,11.2,15.62,7.6,15.74,7.24,16.94,3.76,17.06,3.4,16.22,17.56,16.34,17.2,17.54,13.6,17.66,13.36],
    dots: [1.46,1.3,1.34,3.1,4.22,0.94,1.34,4.9,4.22,2.74,17.3,16.9,17.42,15.1,14.54,17.26,17.42,13.42,14.66,15.46,11.78,17.62,17.54,11.62,14.66,13.66,11.9,15.82,17.54,9.82,14.78,11.98,12.02,14.14,9.14,16.3,17.66,8.02,14.9,10.18,12.02,12.34,9.14,14.5,6.38,16.66,17.66,6.22,14.9,8.38,12.14,10.54,9.26,12.7,6.5,14.86,3.62,17.02,17.78,4.42,15.02,6.58,12.14,8.74,9.26,10.9,6.5,13.06,3.74,15.22,0.86,17.38,17.78,2.62,15.02,4.78,12.26,6.94,9.38,9.1,6.62,11.26,3.74,13.42,0.98,15.58,17.9,0.82,15.14,2.98,12.26,5.14,9.5,7.3,6.62,9.46,3.86,11.62,0.98,13.78,15.14,1.18,12.38,3.34,9.5,5.62,6.74,7.66,3.86,9.82,1.1,12.1,12.38,1.54,9.62,3.82,6.74,5.86,3.98,8.02,1.1,10.3,9.62,2.02,6.86,4.18,4.1,6.34,1.22,8.5,9.74,0.22,6.98,2.38,4.1,4.54,1.22,6.7,6.98,0.58,17.78,16.42,16.46,16.66,13.1,17.02,11.06,17.38,9.74,17.5,6.38,17.96,17.9,14.5,14.54,14.98,12.5,15.22,11.18,15.46,7.7,15.82,5.66,16.06,4.34,16.3,0.98,16.78,15.86,12.82,13.82,13.06,12.5,13.3,9.14,13.78,7.1,14.02,5.78,14.14,2.42,14.62,0.38,14.86,17.3,10.78,15.26,11.02,13.94,11.14,10.58,11.62,8.54,11.86,7.22,12.1,3.74,12.46,1.82,12.82,0.38,12.94,16.7,8.86,15.38,9.1,12.02,9.46,9.98,9.82,8.54,9.94,5.18,10.42,3.14,10.66,1.82,10.78,16.82,6.94,13.34,7.42,11.3,7.66,9.98,7.78,6.62,8.26,4.58,8.5,3.26,8.74,14.78,5.26,12.74,5.5,11.42,5.74,8.06,6.22,6.02,6.46,4.7,6.58,1.22,7.06,16.22,3.1,14.18,3.46,12.86,3.58,9.5,4.06,7.46,4.3,6.02,4.54,2.66,4.9,0.62,5.26,17.66,1.06,15.62,1.3,14.18,1.54,10.82,1.9,8.78,2.14,7.46,2.38,4.1,2.86,2.06,3.1,0.74,3.22,10.22,0.1,8.9,0.22,5.54,0.7,3.5,0.94,2.18,1.18,4.94,17.02,3.86,16.3,7.82,17.14,6.62,16.42,1.94,13.42,10.7,17.26,9.5,16.54,4.82,13.54,1.34,11.26,0.26,10.54,13.58,17.38,12.38,16.66,7.7,13.66,4.22,11.38,3.02,10.66,16.34,17.5,15.26,16.78,10.58,13.78,7.1,11.5,5.9,10.78,1.22,7.78,13.46,13.9,9.86,11.62,8.78,10.9,4.1,7.9,0.62,5.74,16.34,14.02,12.74,11.74,11.66,11.02,6.98,8.02,3.5,5.86,2.3,5.14,15.62,11.86,14.54,11.14,9.86,8.14,6.26,5.98,5.18,5.26,0.5,2.26,17.42,11.26,12.74,8.26,9.14,6.1,8.06,5.38,3.38,2.38,15.5,8.38,12.02,6.22,10.94,5.5,6.26,2.5,2.66,0.22,14.9,6.34,13.82,5.62,9.14,2.62,5.54,0.34,17.78,6.46,16.58,5.74,11.9,2.74,8.42,0.46,14.78,2.86,11.3,0.58,17.66,2.98,14.18,0.7,12.98,0.02,17.06,0.82,15.86,0.1,0.26,16.78,3.38,16.18,2.06,14.98,8.54,17.5,6.5,15.7,5.18,14.5,2.3,11.86,0.26,9.94,11.66,17.02,9.62,15.1,8.3,13.9,5.42,11.26,3.38,9.46,2.06,8.26,14.78,16.42,12.74,14.62,11.54,13.42,8.54,10.78,6.5,8.86,5.3,7.66,2.3,5.02,0.26,3.1,17.9,15.94,15.86,14.02,14.66,12.82,11.66,10.18,9.62,8.38,8.42,7.18,5.42,4.54,3.38,2.62,2.18,1.42,17.78,12.34,14.78,9.7,12.74,7.78,11.54,6.58,8.54,3.94,6.5,2.02,5.3,0.94,17.9,9.1,15.86,7.3,14.66,6.1,11.78,3.46,9.62,1.54,8.42,0.34,17.78,5.5,14.9,2.86,12.74,1.06,15.98,0.46,2.06,16.9,0.98,16.18] },
  THPT: { w: 8.58, h: 8.59, scale: DENSE_SCALE,
    segs: [0,1.96,8.58,1.96,0,6.28,8.58,6.28,0.86,8.59,0.86,6.28,0.86,1.96,0.86,0,5.06,6.28,5.06,1.96] },
  Truonghoc: { w: 10.73, h: 10.72, scale: DENSE_SCALE,
    segs: [0,0.19,10.73,0.19,0,5.59,10.73,5.59,1.34,5.59,1.34,0.19,3.98,10.72,3.98,5.59,3.98,0.19,3.98,0,6.74,5.59,6.74,0.19,9.38,10.72,9.38,5.59,9.38,0.19,9.38,0] },
  CayxanhCC: { w: 10.73, h: 9.16, dotR: 0.5,
    segs: [],
    dots: [0.65,0.7,3.33,0.7,6.02,0.7,8.7,0.7,2,2.99,4.68,2.99,7.37,2.99,10.05,2.99,0.65,5.28,3.33,5.28,6.02,5.28,8.7,5.28,2,7.57,4.68,7.57,7.37,7.57,10.05,7.57] },
  Dichvu: { w: 19.3, h: 19.3,
    segs: [10.06,1.18,10.06,10.78,0.46,0,0.46,1.18,0.46,10.78,0.46,19.3,18.1,0,18.1,1.18,18.1,10.78,18.1,19.3,8.5,1.18,8.5,10.78,16.54,0,16.54,1.18,16.54,10.78,16.54,19.3,6.82,1.18,6.82,10.78,14.86,0,14.86,1.18,14.86,10.78,14.86,19.3,5.26,1.18,5.26,10.78,13.3,0,13.3,1.18,13.3,10.78,13.3,19.3,3.58,1.18,3.58,10.78,11.62,0,11.62,1.18,11.62,10.78,11.62,19.3,2.02,1.18,2.02,10.78,10.06,0,10.06,1.18,10.06,10.78,10.06,19.3,0.46,1.18,0.46,10.78,10.06,10.78,0.46,10.78,19.3,1.18,10.06,1.18,0.46,1.18,0,1.18,10.06,12.46,0.46,12.46,19.3,2.74,10.06,2.74,0.46,2.74,0,2.74,10.06,14.02,0.46,14.02,19.3,4.42,10.06,4.42,0.46,4.42,0,4.42,10.06,15.7,0.46,15.7,19.3,5.98,10.06,5.98,0.46,5.98,0,5.98,10.06,17.26,0.46,17.26,19.3,7.54,10.06,7.54,0.46,7.54,0,7.54,10.06,18.82,0.46,18.82,19.3,9.22,10.06,9.22,0.46,9.22,0,9.22,19.3,10.78,10.06,10.78,0.46,10.78,0,10.78,10.06,1.18,0.46,1.18] },
  Baidoxe: { w: 12.05, h: 8.03,
    segs: [12.05,5.76,0,5.76,12.05,1.68,0,1.68,11.9,7.8,9.86,7.8,8.78,7.8,6.86,7.8,5.78,7.8,3.86,7.8,2.78,7.8,0.74,7.8,11.9,3.72,9.86,3.72,8.78,3.72,6.86,3.72,5.78,3.72,3.86,3.72,2.78,3.72,0.74,3.72] },
  Chuasudung: { w: 10.68, h: 10.72, scale: DENSE_SCALE,
    segs: [0,2.1,10.68,2.1,0,4.86,10.68,4.86,0,7.5,10.68,7.5,0,10.14,10.68,10.14,7.22,8.82,4.58,6.18,1.94,3.42,0,1.56,10.68,1.48,9.98,0.78,7.94,8.82,5.3,6.18,2.54,3.42,0,0.88,10.68,0.88,10.58,0.78,8.66,8.82,5.9,6.18,3.26,3.42,0.62,0.78] },
  Nhomnhao: { w: 8, h: 8, scale: DENSE_SCALE, segs: vLines(8, 8, 2) },
  Nhaobietthu: { w: 8, h: 8, scale: DENSE_SCALE, segs: vDashes(8, 8, 1.2, 0.75, 2) },
  Honhop: { w: 9, h: 9, segs: vSlashes(9, 9, 2.25) },
  Langxom: { w: 9, h: 9, segs: diagonals(9, 9, 2.25, 1) },
  Cayxanhhanche: { w: 9.6, h: 9.6, dotR: 0.42, segs: [], dots: dotGrid(9.6, 9.6, 2.4, false) },
  Cayxanhchuyendung: { w: 11.2, h: 8.4, dotR: 0.36, segs: [], dots: dotGrid(11.2, 8.4, 2.8, true) },
  Congnghiep: { w: 9, h: 9, segs: diagonals(9, 9, 2.25, -1) },
  Vatlieu: { w: 9, h: 9, segs: diagonals(9, 9, 2.25, 1) },
  DVCC: { w: 9, h: 9, segs: vLines(9, 9, 2.25).concat(hLines(9, 9, 2.25)) },
  DaotaoNC: { ...herringbone(3.2), scale: NN_DENSE_SCALE },
  // Kẻ ngang dày, kẻ dọc thưa
  Coquan: { w: 7, h: 8, segs: hLines(7, 8, 2).concat(vLines(7, 8, 7)) },
  Dulich: { w: 12, h: 10.2, segs: triangles(12, 10.2, 3) },
  Ditich: { w: 9, h: 9, scale: NN_DENSE_SCALE, segs: squares(9, 9, 3) },
  Anninh: { w: 9, h: 9, segs: crosshatch(9, 9, 2.25) },
  Quocphong: triNet(3),
  DuongGT: { w: 9, h: 9, segs: diagonals(9, 9, 1.8, -1) },
  Nghiatrang: { w: 10, h: 8, segs: plusGrid(10, 8, 2.5, 0.72, true) },
  Hatangkhac: { w: 12, h: 12, segs: doubleCross(12, 4, 1.3) },
  Nongnghiep: { w: 12, h: 9, scale: NN_DENSE_SCALE, dotR: 0.46, segs: [], dots: dotGrid(12, 9, 3, true) },
  Rungdacdung: { w: 12, h: 8, segs: hWaves(12, 8, 2, 0.55, 3) },
  Rungphongho: { ...honeycomb(2.7), scale: DENSE_SCALE },
  Rungsanxuat: { w: 9, h: 9, segs: crosshatch(9, 9, 3) },
  Thuysan: { w: 12, h: 8, segs: hDashes(12, 8, 1.7, 1.3, 2, true) },
  Honuoc: { w: 9.6, h: 7.2, dotR: 0.32, segs: [], dots: dotGrid(9.6, 7.2, 1.6, false) },
  Songsuoi: { w: 12, h: 8, segs: hDashes(12, 8, 1.35, 0.85, 1.6, false) },
  Matnuocbien: { w: 12, h: 8, scale: DENSE_SCALE, segs: hGaps(12, 8, 2) },
  // Mục 02 (QHC 1/10.000): ô lặp cắt từ nét vector ô hiện trạng PL1 (dò chu kỳ x / y trên PDF).
  // Mặt nước ven biển không lặp trong ô Phụ lục: lấy trọn bề ngang ô
  C_DVO: { w: 2.12, h: 2.12,
    segs: [0.44,2.12,0.44,0] },
  // Mục 04 PL1: hỗn hợp = nét dọc. Bản trích PDF Mục 02 bị ngang → transpose 90°.
  C_HH: transposeTile({ w: 14.18, h: 14.16,
    segs: [10.7,0.44,10.26,0,11.54,0.44,11.13,0,12.5,0.44,12.06,0,0,2.12,14.18,2.12,3.62,7.52,0.02,3.92,4.46,7.52,0.98,3.92,5.42,7.52,1.82,3.92,0,5.72,14.18,5.72,0,9.2,14.18,9.2,10.26,14.16,7.1,11,11.11,14.16,8.06,11,12.06,14.16,8.9,11,0,12.8,14.18,12.8] }),
  C_DVCC: { w: 3.54, h: 7.1,
    segs: [1.46,7.1,1.46,0,0,2.48,3.54,2.48,0,6.08,3.54,6.08] },
  C_CQDT: { w: 8.86, h: 6.64,
    segs: [1.46,6.64,1.46,0,0,1.88,8.86,1.88,0,4.16,8.86,4.16,0,6.32,8.86,6.32] },
  C_CXDT: { w: 2.87, h: 4.9, round: true,
    segs: [0.98,1.04,0.98,0.8,0.86,1.04,0.86,0.8,0.98,1.04,1.1,0.92,0.86,1.04,0.86,0.92,0.74,1.04,1.1,1.04,2.42,3.44,2.42,3.32,2.3,3.44,2.3,3.32,2.42,3.44,2.54,3.32,2.3,3.44,2.18,3.32,2.18,3.44,2.54,3.44] },
  C_GTDT: { w: 2.5, h: 2.5,
    segs: [0,2.07,2.11,0,2.1,2.5,2.5,2.1] },
  C_HTDT: { w: 5.67, h: 5.65,
    segs: [5.67,2.48,4.16,2.48,1.28,2.48,0,2.48,4.16,2.48,4.16,5.24,1.28,2.48,1.28,5.24,5.67,5.24,4.16,5.24,1.28,5.24,0,5.24] },
  C_CN: { w: 7.51, h: 7.5,
    segs: [0,0.82,0.82,0,0.76,7.5,7.51,0.75,0,5.62,5.62,0,5.68,7.5,7.51,5.67] },
  C_DT: { w: 12.83, h: 6.42, scale: NN_DENSE_SCALE,
    segs: [0,5.62,5.62,0,11.06,0.92,11.98,0,12.04,6.42,12.83,5.63,12.83,2.69,10.14,0,1.46,4.16,0,2.7,10.13,6.42,4.7,0.92,5.65,6.42,7.94,4.16] },
  C_CQ: { w: 5, h: 5,
    segs: [0,0.05,0.05,0,0.02,5,5,0.02,5,3.75,1.26,0,1.32,5,0,3.67] },
  C_DL: { w: 5.31, h: 9.2,
    segs: [2.42,1.76,0.98,4.04,2.42,1.76,3.74,4.04,3.74,4.04,0.98,4.04,5.06,6.32,3.74,8.6,5.06,6.32,5.31,6.75,0,6.91,0.98,8.6,5.31,8.6,3.74,8.6,0.98,8.6,0,8.6] },
  C_YT: { w: 6.24, h: 6.24, scale: NN_DENSE_SCALE,
    segs: [3.86,2.96,3.86,0,0,2.96,2.18,2.96,3.86,2.96,6.24,2.96,3.86,6.24,3.86,4.64] },
  C_CXHC: { w: 3.61, h: 3.6,
    segs: [2,3.44,3.44,1.88,2,2.48,2.6,1.88,2.84,3.44,3.44,2.84] },
  C_CXCD: { w: 4.04, h: 4.04,
    segs: [2.36,2.96,3.44,2,3.44,2.96,2.36,2] },
  C_DTTG: { w: 17, h: 17.01, scale: NN_DENSE_SCALE,
    segs: [13.58,17.01,13.58,0,0.74,17.01,0.74,0,5.06,2.72,5.06,0,9.26,2.72,9.26,0,0,2.72,0.74,2.72,5.06,2.72,9.26,2.72,13.58,2.72,17,2.72,0.74,7.04,5.06,7.04,9.26,7.04,13.58,7.04,5.06,11.24,5.06,7.04,9.26,11.24,9.26,7.04,0.74,11.24,5.06,11.24,9.26,11.24,13.58,11.24,0,15.56,0.74,15.56,5.06,15.56,9.26,15.56,13.58,15.56,17,15.56,5.06,17.01,5.06,15.56,9.26,17.01,9.26,15.56] },
  C_DCNT: { w: 18.04, h: 18.04,
    segs: [0,5.35,5.28,0,0,11.36,11.27,0,0,17.38,17.38,0,5.34,18.04,18.04,5.34,11.34,18.04,18.04,11.34,17.34,18.04,18.04,17.34,1.58,0.8,2.32,0,6.74,1.52,8.26,0,12.02,2.24,13.58,0.8,0,2.32,0.74,1.52,17.3,3.08,18.04,2.34,4.58,3.8,6.02,2.24,9.86,4.52,11.3,3.08,15.02,5.24,16.58,3.8,2.3,6.08,3.74,4.52,7.58,6.8,9.02,5.24,12.86,7.52,14.3,6.08,0.02,8.24,1.58,6.8,5.3,9.08,6.74,7.52,10.58,9.8,12.02,8.24,15.86,10.52,17.3,9.08,3.02,11.24,4.58,9.8,8.3,12.08,9.86,10.52,13.58,12.8,15.02,11.24,0.74,13.52,2.3,12.08,6.02,14.24,7.58,12.8,11.3,15.08,12.86,13.52,16.58,15.8,18.02,14.24,3.74,16.52,5.3,15.08,9.02,17.36,10.58,15.8,14.34,18.04,15.86,16.52,2.34,18.04,3.02,17.36] },
  C_AN: { w: 3.27, h: 5.7,
    segs: [0,3.25,1.86,0,1.83,5.7,3.27,3.18,3.03,5.7,0,0.44,3.27,0.51,2.98,0,0,1.88,3.27,1.88,0,4.76,3.27,4.76] },
  C_QP: { w: 5.67, h: 3.3,
    segs: [0.38,3.3,0.38,0,3.26,3.3,3.26,0,5.67,0.42,0.74,3.3,0.64,0,0,0.37,5.67,3.17,0.18,0,0.28,3.3,0,3.14] },
  C_GTDN: { w: 2.51, h: 2.5,
    segs: [0,1.54,1.54,0,1.56,2.5,2.51,1.55] },
  C_HTNG: { w: 6.01, h: 6.01,
    segs: [4.7,0.44,5.11,0,4.7,0.44,4.26,0,0.14,1.88,1.7,0.44,3.14,1.88,1.7,0.44,1.7,3.44,3.14,1.88,1.7,3.44,0.14,1.88,3.14,5,4.7,3.44,0.14,5,0,4.85,6.01,4.86,4.7,3.44,0,5.14,0.14,5,5.13,6.01,6.01,5.13,4.24,6.01,3.14,5] },
  C_NN: { w: 12.03, h: 11.98, scale: NN_DENSE_SCALE,
    segs: [4.7,5.96,4.7,4.4,4.7,5.96,5.78,4.88,4.7,5.96,3.5,4.88,10.7,11.96,10.7,10.4,10.7,11.96,11.78,10.88,10.7,11.96,9.62,10.88] },
  C_RDD: { w: 4.25, h: 7.35,
    segs: [3.74,0.08,3.79,0,2.66,0.08,2.62,0,0,0.08,0.62,0.08,1.7,0.08,2.66,0.08,3.74,0.08,4.25,0.08,1.1,0.92,1.7,0.08,1.1,0.92,0.62,0.08,2.66,1.88,3.26,0.92,3.74,1.88,3.26,0.92,0,1.88,0.62,1.88,1.7,1.88,2.66,1.88,3.74,1.88,4.25,1.88,0.02,2.84,0.62,1.88,2.18,2.84,1.7,1.88,1.7,3.68,2.18,2.84,0.62,3.68,0.02,2.84,0,3.68,0.62,3.68,1.7,3.68,2.66,3.68,3.74,3.68,4.25,3.68,3.26,4.64,3.74,3.68,3.26,4.64,2.66,3.68,0.62,5.6,1.1,4.64,1.7,5.6,1.1,4.64,0,5.6,0.62,5.6,1.7,5.6,2.66,5.6,3.74,5.6,4.25,5.6,2.18,6.44,2.66,5.6,4.25,6.31,3.74,5.6,3.77,7.35,4.25,6.58,2.63,7.35,2.18,6.44] },
  C_RPH: { w: 5.31, h: 3.06,
    segs: [0.62,1.16,0,0.15,5.31,0.07,5.28,0,2.3,1.16,3.01,0,0.62,1.16,2.3,1.16,3.26,2.72,2.3,1.16,0,2.17,0.62,1.16,5.06,2.72,5.31,2.25,3.26,2.72,5.06,2.72,5.24,3.06,5.06,2.72,3.05,3.06,3.26,2.72] },
  C_RSX: { w: 5.01, h: 5,
    segs: [1.46,0.8,2.26,0,3.98,0.8,3.1,0,2.66,2.12,3.98,0.8,2.66,2.12,1.46,0.8,0,2.26,0.14,2.12,3.98,3.32,5.01,2.29,1.46,3.32,0.14,2.12,0.14,4.64,1.46,3.32,0.14,4.64,0,4.49,5.01,4.46,3.98,3.32,2.3,5,2.66,4.64,3.06,5,2.66,4.64] },
  C_TS: { w: 9.91, h: 14.88,
    segs: [7.1,2.84,8.06,2,2.18,2.84,7.1,2.84,1.34,3.68,2.18,2.84,7.1,7.76,8.06,6.92,2.18,7.76,7.1,7.76,1.34,8.72,2.18,7.76,7.1,12.8,8.06,11.84,2.18,12.8,7.1,12.8,1.34,13.64,2.18,12.8] },
  C_CSD: { w: 11.39, h: 11.36,
    segs: [0,1.14,11.39,1.14,7.94,5.34,5.06,2.46,8.66,5.34,5.78,2.46,9.38,5.34,6.5,2.46,0,3.9,11.39,3.9,0,6.78,11.39,6.78,2.3,10.98,0,8.78,11.39,8.79,10.82,8.22,3.02,10.98,0.14,8.22,3.74,10.98,0.86,8.22,0,9.66,11.39,9.66] },
  C_HO: { w: 8.5, h: 4.25,
    segs: [5.06,0.44,7.1,0.44,0.74,2.6,2.9,2.6] },
  C_SS: { w: 4.95, h: 14.88,
    segs: [2.18,0.92,4.7,0.92,0,3.32,2.18,3.32,4.7,3.32,4.95,3.32,2.18,5.84,4.7,5.84,0,8.36,2.18,8.36,4.7,8.36,4.95,8.36,2.18,10.76,4.7,10.76,0,13.28,2.18,13.28,4.7,13.28,4.95,13.28] },
  C_MNB: { w: 56.94, h: 11.4,
    segs: [0,0.56,56.94,0.56,0,3.68,28.02,3.68,36.06,3.68,56.94,3.68,1.5,5.96,18.54,5.96,20.34,5.96,54.42,5.96,0,6.2,54.66,6.2,6.54,7.52,29.22,7.52,34.86,7.52,56.94,7.52,5.34,11.24,50.7,11.24] }
};

function hexToRgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function hslToHex(h, s, l) {
  const hue = ((h % 1) + 1) % 1;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = t => {
    const x = ((t % 1) + 1) % 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  const byte = t => Math.round(ch(t) * 255).toString(16).padStart(2, '0');
  return `#${byte(hue + 1 / 3)}${byte(hue)}${byte(hue - 1 / 3)}`;
}

function parseHexRgb(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Màu nét hoa văn chuẩn TT16 (hatchColor riêng nếu có; không tự đổi tông). */
export function tt16HatchColor(key) {
  const s = key && TT16_STYLES[key];
  if (!s) return null;
  return s.hatchColor || s.color || null;
}

/**
 * Màu nền tô. Mẫu TT16 Mục 04 PL1 (QHPK): ký hiệu có hoa văn = nền trắng + nét màu.
 * Chỉ dùng fillColor tường minh khi khác trắng; không đoán nền màu nếu thiếu mẫu.
 */
export function tt16FillColor(key) {
  const s = key && TT16_STYLES[key];
  if (!s) return null;
  if (s.fillColor) return s.fillColor;
  if (s.pattern) return '#ffffff';
  return s.color || null;
}

// Viền sáng hơn màu tô, giữ hue/saturation. Màu đã sáng chỉ nhích nhẹ để không hòa vào nền nhạt.
export function lightenTone(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return hex || '#e2e8f0';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  const nextL = l >= 0.70 ? Math.min(0.84, l + 0.06) : Math.min(0.74, l + (0.92 - l) * 0.55);
  return hslToHex(h, s, Math.max(l, nextL));
}

/** An ninh, quốc phòng và ba loại rừng trên nền vệ tinh: một nét mỏng sáng hơn cùng hue. */
export function thinLightOutline(key) {
  return !isLightBasemap() && THIN_LIGHT_KEYS.has(key);
}

// Đất giao thông: không viền, không quầng, mọi nền và mọi mức phóng. Tô mờ để còn thấy mặt đường.
const TRANSPORT_KEYS = new Set(['GT', 'T-GT', 'C-GTDT', 'C-GTDN']);
const TRANSPORT_RE = /GIAOTHONG|DUONGGT|DUONGGIAO|DUONGPHO|LONGDUONG|LEDUONG|VIAHE|DUONGSAT|BENTHUYEN|BENXE/;
// Mặt nước: sông, suối, đầm, hồ, kênh, mặt nước chuyên dùng / ven biển (TT16 HO/SS/MNB và biến thể cấp).
const WATER_KEYS = new Set(['HO', 'SS', 'MNB', 'C-HO', 'C-SS', 'C-MNB', 'T-HO', 'T-SS', 'T-MNB']);
const WATER_RE = /MATNUOC|HONUOC|HODIEUHOA|HOAO|NUOCMAT|SONG|SUOI|KENH|RACH|DAMHO|SMN|MNC/;
const STRIP_WIDTH_M = 18;

export function isTransportLand(key, layerName = '', lotName = '') {
  if (key && TRANSPORT_KEYS.has(key)) return true;
  const blob = foldLayer(`${layerName} ${lotName}`).replace(/[^A-Z0-9]/g, '');
  return TRANSPORT_RE.test(blob);
}

export function isWaterLand(key, layerName = '', lotName = '') {
  if (key && WATER_KEYS.has(key)) return true;
  const blob = foldLayer(`${layerName} ${lotName}`).replace(/[^A-Z0-9]/g, '');
  // Không nhận thủy sản / rừng ngập mặn làm mặt nước cắt ranh.
  if (/THUYSAN|NUOITRONG|RUNGNGAPMAN/.test(blob) && !/MATNUOC/.test(blob)) return false;
  if (WATER_RE.test(blob)) return true;
  // Chỉ gọi landPatternKey khi tên gợi ý nước (tránh quét cả đồ án hàng nghìn lô).
  if (!/(NUOC|SONG|SUOI|KENH|RACH|HO|DAM|AO|SMN|MNC)/.test(blob)) return false;
  const fromKey = landPatternKey(layerName, lotName);
  return !!(fromKey && WATER_KEYS.has(fromKey));
}

/** QHCT Rú Chá: vùng trồng thuần cây giá/chá / ngập mặn → ký hiệu cây xanh công viên (1-CV), không đổi mapping chung. */
export const RU_CHA_SLUG = 'qhct-trong-rung-ngap-man-ru-cha-c09cda81';

export function isRuChaMangrovePlanting(layerName, lotName = '') {
  const key = landPatternKey(layerName, lotName);
  if (key !== 'CX-HC') return false;
  const blob = foldLayer(`${layerName} ${lotName}`).replace(/[^A-Z0-9]/g, '');
  return /CAYGIA|CAYCHA|TRONGTHUAN.*NGAPMAN|CAYNGAPMAN|CXNM|CXHC/.test(blob);
}

export function landPatternKeyForScheme(slug, layerName, lotName = '') {
  const key = landPatternKey(layerName, lotName);
  if (slug === RU_CHA_SLUG && isRuChaMangrovePlanting(layerName, lotName)) return '1-CV';
  // Mọi đồ án QHC 1/10.000 (kể cả đồ án mới sau này): chung Mục 02 C-* — không rẽ theo slug từng đồ án.
  if (isQhc10000Cap(slug)) return toQhcMuc02Key(key);
  return key;
}

function roadLotStyle(fill) {
  const color = washTone(fill || '#5b5b5b');
  return {
    stroke: false,
    weight: 0,
    color,
    opacity: 0,
    dashArray: null,
    lineCap: 'butt',
    lineJoin: 'miter',
    casingColor: null,
    casingWeight: null,
    casingOpacity: null,
    fill: true,
    fillColor: color,
    fillOpacity: washFillOpacity(lotFillAlpha())
  };
}

function ringWidthM(ring) {
  if (!ring || ring.length < 4) return Infinity;
  const lat0 = Number(ring[0][1]) * Math.PI / 180;
  if (!Number.isFinite(lat0)) return Infinity;
  const mLng = 111320 * Math.cos(lat0);
  const pts = [];
  for (const p of ring) {
    const x = Number(p[0]) * mLng;
    const y = Number(p[1]) * 111320;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity;
    pts.push([x, y]);
  }
  let area = 0, peri = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    area += x0 * y1 - x1 * y0;
    peri += Math.hypot(x1 - x0, y1 - y0);
  }
  if (peri < 1) return Infinity;
  return Math.abs(area) / peri;
}

const narrowStripMemo = new WeakMap();

/** true khi lô là dải hẹp (bề rộng trung bình dưới STRIP_WIDTH_M). Quầng trên dải này thành lưới. */
export function isNarrowStrip(geometry) {
  const g = geometry && geometry.type ? geometry : null;
  if (!g) return false;
  if (narrowStripMemo.has(g)) return narrowStripMemo.get(g);
  const rings = g.type === 'Polygon' ? g.coordinates
    : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0])
    : null;
  if (!rings || !rings.length) {
    narrowStripMemo.set(g, false);
    return false;
  }
  const width = g.type === 'Polygon' ? ringWidthM(rings[0]) : Math.min(...rings.map(ringWidthM));
  const out = width < STRIP_WIDTH_M;
  narrowStripMemo.set(g, out);
  return out;
}

// Vẽ ô lặp 9 lần lệch ±1 ô để nét cắt ở mép ô liền với ô kế bên
function drawTile(c, t, k, pad = 0) {
  for (let ox = -t.w; ox <= t.w; ox += t.w) {
    for (let oy = -t.h; oy <= t.h; oy += t.h) {
      c.beginPath();
      for (let i = 0; i < t.segs.length; i += 4) {
        c.moveTo(ox + t.segs[i], oy + t.segs[i + 1]);
        c.lineTo(ox + t.segs[i + 2], oy + t.segs[i + 3]);
      }
      if (t.segs && t.segs.length) c.stroke();
      const dots = t.dots || [];
      const r = (t.dotR || DOT_R_PT) / k + pad;
      if (r <= 0 || !dots.length) continue;
      c.beginPath();
      for (let i = 0; i < dots.length; i += 2) {
        c.moveTo(ox + dots[i] + r, oy + dots[i + 1]);
        c.arc(ox + dots[i], oy + dots[i + 1], r, 0, Math.PI * 2);
      }
      c.fill();
    }
  }
}

// Ô mẫu vẽ ở độ phân giải màn hình (retina) để nét không nhòe; printHatchScale co ô khi xuất khổ lớn.
// Chú giải: nền 50% để đọc được nét hoa văn trên panel tối; nét / chấm vẫn alpha 1.
// Bản đồ: tách 'fill' (chỉ nền — chịu slider) và 'hatch' (chỉ nét — opacity cố định).
export const LEGEND_FILL_ALPHA = 0.5;
const tileCache = new Map();

function hatchScaleOf(key, t) {
  return (t.scale || 1) * (LOOSE_HATCH_KEYS.has(key) ? 2 : 1);
}

function hatchLineWidth(k, w, t) {
  // Co ô khi in: không nhân đủ printHatchScale. Màn hình: tối thiểu HATCH_MIN_CSS_PX.
  const base = LINE_PT / (k * Math.sqrt(printHatchScale));
  if (printHatchScale !== 1) return base;
  const minUser = (HATCH_MIN_CSS_PX * t.w) / Math.max(w, 1);
  return Math.max(base, minUser);
}

/**
 * kind: 'hatch' = nền trong suốt + nét; 'legend' = nền LEGEND_FILL_ALPHA + nét (chú giải);
 * 'combo' = nền LOT_FILL_FULL + nét (swatch/PDF cũ, không dùng tô bản đồ).
 */
function tileFor(key, wash = false, { legend = false, kind = null } = {}) {
  const mode = kind || (legend ? 'legend' : 'combo');
  const base = printHatchScale === 1 ? key : `${key}@${printHatchScale.toFixed(3)}`;
  const r = typeof window !== 'undefined' ? Math.max(1, Math.round(window.devicePixelRatio || 1)) : 1;
  // Cache theo dpr + mode: tránh pattern 1x bị nội suy trên canvas dpr 2–3.
  const cacheKey = `${base}@${mode}@r${r}${wash ? '@wash' : ''}`;
  if (tileCache.has(cacheKey)) return tileCache.get(cacheKey);
  const s = TT16_STYLES[key];
  const t = s && TILES[s.pattern];
  let tile = null;
  if (t && typeof document !== 'undefined') {
    const k = hatchScaleOf(key, t);
    const w = Math.max(4, Math.round(t.w * PT_PX * k * printHatchScale));
    const h = Math.max(4, Math.round(t.h * PT_PX * k * printHatchScale));
    const cv = document.createElement('canvas');
    cv.width = w * r;
    cv.height = h * r;
    const c = cv.getContext('2d');
    const fillHex = wash ? mixWhite(tt16FillColor(key) || s.color) : (tt16FillColor(key) || s.color);
    const inkHex = wash ? mixWhite(tt16HatchColor(key) || s.color) : (tt16HatchColor(key) || s.color);
    if (mode !== 'hatch') {
      const fillA = wash ? 1 : (mode === 'legend' ? LEGEND_FILL_ALPHA : LOT_FILL_FULL);
      c.fillStyle = hexToRgba(fillHex, fillA);
      c.fillRect(0, 0, cv.width, cv.height);
    } else {
      c.clearRect(0, 0, cv.width, cv.height);
    }
    c.scale((w * r) / t.w, (h * r) / t.h);
    // Nét đúng màu TT16, opacity 1. Không halo / không đổi tông.
    c.lineCap = t.round ? 'round' : 'butt';
    c.lineJoin = 'round';
    c.strokeStyle = c.fillStyle = inkHex;
    c.lineWidth = hatchLineWidth(k, w, t);
    drawTile(c, t, k, 0);
    tile = { canvas: cv, w, h, r, pattern: null, mode, inkHex, fillHex };
  }
  tileCache.set(cacheKey, tile);
  return tile;
}

function patternFromTile(tile) {
  if (!tile) return null;
  if (!tile.pattern) {
    // Context khác context đã vẽ ô: createPattern trên chính canvas nguồn có bản Chrome trả pattern đen
    const host = document.createElement('canvas').getContext('2d');
    tile.pattern = host ? host.createPattern(tile.canvas, 'repeat') : null;
    if (tile.pattern && tile.r > 1 && tile.pattern.setTransform && typeof DOMMatrix !== 'undefined') {
      tile.pattern.setTransform(new DOMMatrix().scale(1 / tile.r));
    }
  }
  return tile.pattern;
}

/** Pattern chỉ nét hoa văn (nền trong suốt) — tô đè lên lớp nền; không nhân slider opacity. */
export function hatchPatternFor(key, wash = false) {
  return patternFromTile(tileFor(key, wash, { kind: 'hatch' }));
}

/** Canvas ô hatch (nền trong suốt + nét) — MapLibre `addImage` / sprite; cùng pipeline `tileFor`. */
export function hatchTileCanvas(key, wash = false) {
  const tile = tileFor(key, wash, { kind: 'hatch' });
  return tile ? tile.canvas : null;
}

/**
 * Canvas ô combo (nền LOT_FILL_FULL + nét) — MapLibre fill-pattern không cần lớp *-white riêng
 * (tránh đường seam trắng mép tile WebGL khi tô #ffffee đa giác clip).
 */
export function comboTileCanvas(key, wash = false) {
  const tile = tileFor(key, wash, { kind: 'combo' });
  return tile ? tile.canvas : null;
}

/**
 * Bảng kiểm tra màu: ký hiệu | chuẩn TT16 | nét đang vẽ | nền.
 * Lệch nét so với chuẩn (kênh RGB > 8) → ok=false.
 */
export function hatchColorAudit(keys = null) {
  const list = keys || Object.keys(TT16_STYLES).filter((k) => {
    const s = TT16_STYLES[k];
    return s && s.pattern && TILES[s.pattern];
  });
  return list.map((key) => {
    const standard = tt16HatchColor(key);
    const fill = tt16FillColor(key);
    const tile = typeof document !== 'undefined' ? tileFor(key, false, { kind: 'hatch' }) : null;
    const drawn = (tile && tile.inkHex) || standard;
    const stdRgb = parseHexRgb(standard);
    const drawnRgb = parseHexRgb(drawn);
    let delta = 0;
    if (stdRgb && drawnRgb) {
      delta = Math.max(
        Math.abs(stdRgb[0] - drawnRgb[0]),
        Math.abs(stdRgb[1] - drawnRgb[1]),
        Math.abs(stdRgb[2] - drawnRgb[2])
      );
    } else {
      delta = 255;
    }
    return {
      key,
      standard,
      drawn,
      fill,
      delta,
      ok: delta <= 8
    };
  });
}

/** Tổng độ dài nét ngang / dọc / chéo trong ô pattern (để kiểm hướng). */
export function patternAxisLengths(patternKey) {
  const t = TILES[patternKey];
  if (!t || !t.segs) return { h: 0, v: 0, d: 0 };
  let h = 0;
  let v = 0;
  let d = 0;
  const segs = t.segs;
  for (let i = 0; i + 3 < segs.length; i += 4) {
    const dx = Math.abs(segs[i + 2] - segs[i]);
    const dy = Math.abs(segs[i + 3] - segs[i + 1]);
    const len = Math.hypot(dx, dy);
    if (dx < 1e-6 && dy > 1e-6) v += len;
    else if (dy < 1e-6 && dx > 1e-6) h += len;
    else d += len;
  }
  return { h, v, d };
}

export function patternDominantAxis(patternKey) {
  const { h, v, d } = patternAxisLengths(patternKey);
  const m = Math.max(h, v, d);
  if (m < 1e-6) return 'none';
  if (v >= h && v >= d) return 'v';
  if (h >= v && h >= d) return 'h';
  return 'd';
}

/**
 * Hướng kỳ vọng theo mẫu TT16 Mục 04 PL1 (ảnh Phụ lục 1) + ô vector đã đối chiếu.
 * Chỉ các mã đã có mẫu trong repo / ảnh xác nhận; không đoán.
 */
export const TT16_PATTERN_AXIS = {
  Nhomnhao: 'v', // Mục 04: Nhóm nhà ở — nét dọc
  C_HH: 'v', // Mục 04: Hỗn hợp — nét dọc (đã transpose từ bản trích ngang)
  Honhop: 'v', // QHCT hỗn hợp / chung cư — vSlashes dọc
  C_DVO: 'v', // Mục 02 đơn vị ở — nét dọc
  Langxom: 'd', // Mục 04: làng xóm — chéo
  C_DCNT: 'd', // điểm dân cư NT — chéo
  DVCC: 'mixed', // lưới dọc+ngang
  C_DVCC: 'mixed'
};

export function patternAxisAudit(keys = null) {
  const list = keys || Object.keys(TT16_PATTERN_AXIS);
  return list.map((patternKey) => {
    const expect = TT16_PATTERN_AXIS[patternKey];
    const got = patternDominantAxis(patternKey);
    const lengths = patternAxisLengths(patternKey);
    let ok = true;
    if (expect === 'mixed') ok = lengths.h > 0 && lengths.v > 0;
    else if (expect === 'v') ok = got === 'v' || (lengths.v > lengths.h * 1.5);
    else if (expect === 'h') ok = got === 'h' || (lengths.h > lengths.v * 1.5);
    else if (expect === 'd') ok = got === 'd' || (lengths.d >= lengths.h && lengths.d >= lengths.v);
    return { patternKey, expect, got, lengths, ok };
  });
}

export function symbolHatchOpacity(key) {
  const s = key && TT16_STYLES[key];
  if (!s) return 1;
  return Number.isFinite(s.hatchOpacity) ? s.hatchOpacity : 1;
}

/** Tách hatch khỏi style Leaflet (nền chịu slider; pass hatch riêng). */
export function splitHatchStyle(style) {
  if (!style) return { base: style, hatchPattern: null, hatchOpacity: 0 };
  const { hatchPattern = null, hatchOpacity = 0, ...base } = style;
  return { base, hatchPattern, hatchOpacity };
}

function patternFor(key, wash = false) {
  return patternFromTile(tileFor(key, wash, { kind: 'combo' }));
}

// "Văn hóa thể thao" (DAT_NDD_VANHOATHETHAO, nhà văn hóa - thể thao) vẫn là văn hóa; thể thao chỉ khi không kèm văn hóa
const SPORT_RE = /THEDUC|TDTT|SANVANDONG|SANGOLF|SANBONG|NHATHIDAU|BEBOI/;
function isSportText(text) {
  const s = foldLayer(text).replace(/[^A-Z0-9]/g, '');
  return SPORT_RE.test(s) || (s.includes('THETHAO') && !s.includes('VANHOA'));
}

/**
 * Loại hạ tầng + tên layer gốc / tên công trình → khóa ký hiệu. Công trình thể dục thể thao dùng ký hiệu TDTT riêng (xanh)
 * dù vẫn thuộc loại 8-VH khi tính chỉ tiêu; loại không có ký hiệu → null (tô màu trung tính), không mượn ký hiệu chưa sử dụng
 */
export function infraStyleKey(type, layer, name) {
  if (type === '8-VH' && (isSportText(layer) || isSportText(name))) return 'TDTT';
  if (type === '11-NT') return 'NTR';
  return TT16_STYLES[type] ? type : null;
}

/**
 * Style Leaflet cho ranh lô. layer: tên layer gốc trong file (tiền tố HT_ / QHDD_ / QHDH_ quyết định kiểu viền);
 * scenario: 'QH' khi vẽ trên bản đồ quy hoạch (layer không có tiền tố thì coi là quy hoạch đợt đầu);
 * detailed: phóng to → hoa văn cùng màu ký hiệu; thu nhỏ → tô đặc đúng màu đó.
 * approved = false → viền đỏ nét đứt (chờ duyệt). name: tên công trình (nhận thể dục thể thao khi layer không ghi).
 */
export function tt16ParcelStyle(type, layer, { scenario, detailed, approved, name, geometry }) {
  const key = infraStyleKey(type, layer, name);
  return tt16SymbolStyle(key, key ? TT16_STYLES[key].color : null, layer, { scenario, detailed, approved, name, geometry });
}

/**
 * Cùng nguyên tắc tt16ParcelStyle nhưng chọn thẳng khóa ký hiệu: key = khóa TT16_STYLES (null = đất không có hoa văn,
 * mọi mức zoom tô màu tone); tone = màu tô khi thu nhỏ, mặc định là màu ký hiệu.
 */
export function tt16SymbolStyle(key, tone, layer, { scenario, detailed, approved = true, name = '', geometry = null } = {}) {
  const s = key ? TT16_STYLES[key] : null;
  const fill = tone || (s && s.color) || '#94a3b8';
  if (isTransportLand(key, layer, name)) {
    const roadKey = TRANSPORT_KEYS.has(key) ? key : 'GT';
    return roadLotStyle(TT16_STYLES[roadKey]?.color || '#5b5b5b');
  }
  const wash = trafficWashOn();
  // Có hoa văn (phóng sát): nền trắng + nét màu + viền màu (Mục 04 PL1).
  // Thu nhỏ: tô đặc màu ký hiệu (không hoa văn).
  const hatch = detailed && s ? hatchPatternFor(key, wash) : null;
  const ink = s ? (tt16HatchColor(key) || s.color) : fill;
  const paint = hatch ? (tt16FillColor(key) || '#ffffff') : ink;
  const light = approved && thinLightOutline(key);
  const stroke = !approved ? '#f87171' : (light ? lightenTone(ink) : ink);
  return {
    color: wash ? mixWhite(stroke) : stroke,
    opacity: 0.95,
    ...frameStyle(layer, scenario, approved, light),
    fillColor: wash ? mixWhite(paint) : paint,
    fillOpacity: wash ? washFillOpacity(lotFillAlpha()) : lotFillAlpha(),
    hatchPattern: hatch || null,
    hatchOpacity: hatch ? 1 : 0
  };
}

// Kiểu viền theo tiền tố layer: HT_ nét mảnh, QHDD_ (hoặc không tiền tố trên kịch bản QH) nét liền, QHDH_ nét đứt.
// thinLight: một nét 0.7px, không quầng, chỉ khi caller đã quyết nhóm đất và nền vệ tinh.
function frameStyle(layer, scenario, approved = true, thinLight = false) {
  const stage = String(layer || '').trim().toUpperCase().split(/[_\s]/)[0];
  const plan = stage === 'QHDD' || stage === 'QHDH' || stage === 'QH' || (stage !== 'HT' && scenario === 'QH');
  const weight = thinLight ? THIN_LIGHT_PX : (plan ? FRAME_PX : HT_FRAME_PX);
  return {
    weight,
    lineCap: 'butt',
    lineJoin: 'miter',
    dashArray: !approved ? '4,4' : stage === 'QHDH' ? dashFor(weight) : null,
    casingColor: null,
    casingWeight: null,
    casingOpacity: null
  };
}

/** Nền CSS ô mẫu hoa văn TT16 (chú giải: nền 50%, nét đủ đậm), '' nếu không có khóa; scale thu nhỏ hoa văn trong ô nhỏ */
export function tt16SwatchCss(key, scale = 1) {
  const tile = key ? tileFor(key, false, { legend: true }) : null;
  if (!tile) return '';
  if (!tile.dataUrl) tile.dataUrl = tile.canvas.toDataURL();
  const w = +(tile.w * scale).toFixed(1), h = +(tile.h * scale).toFixed(1);
  return `background-color:#fff;background-image:url(${tile.dataUrl});background-size:${w}px ${h}px;`;
}

/** keys: khóa TT16_STYLES hoặc dòng màu đặc { label, color } (bộ QHC25 không theo ký hiệu TT16) */
function legendGroupHtml([name, keys]) {
  const rows = keys.map(key => {
    if (typeof key === 'object') {
      return `<div class="tt16-row" title="${key.label}" data-search="${foldLayer(key.label).toLowerCase()}">
      <i class="tt16-swatch" style="background:${key.color};border-color:${key.color};"></i><span>${key.label}</span></div>`;
    }
    const s = TT16_STYLES[key];
    // Có hoa văn: background-image trên nền trắng (#tabLegend / .tt16-swatch). Không gắn background-color = màu ký hiệu —
    // nét pattern cùng màu sẽ biến mất, ô chỉ còn màu đặc.
    const bg = tt16SwatchCss(key) || `background:${s.color};`;
    const aci = s.aci != null ? ` · ACI ${s.aci}` : '';
    const search = foldLayer(`${s.label} ${s.layer} ${key}`).toLowerCase();
    return `<div class="tt16-row" title="${s.label}\nLayer: ${s.layer}${aci}" data-search="${search}">
      <i class="tt16-swatch" style="${bg}border-color:${s.color};"></i><span>${s.label}</span></div>`;
  }).join('');
  return `<details class="tt16-group" open><summary><span class="tt16-group-name">${name}</span><span class="tt16-group-count">${keys.length}</span></summary>${rows}</details>`;
}

/** Chú giải ký hiệu lô đất TT16: mỗi bộ (LEGEND_SETS) một khung data-legend-pane, ẩn sẵn (legendPanel.js hiện bộ đang chọn);
 *  data-search: chữ bỏ dấu để lọc (legendPanel.js) */
export function renderTt16Legend(container) {
  if (!container) return;
  container.innerHTML = Object.entries(LEGEND_SETS).map(([set, { groups, pending }]) =>
    `<div class="tt16-set" data-legend-pane="${set}" hidden>${groups.map(legendGroupHtml).join('')}${pending && !groups.length ? `<div class="tt16-pending">${pending}</div>` : ''}</div>`
  ).join('') + '<div class="tt16-empty" hidden>Không có ký hiệu khớp từ khóa.</div>';
}

export const RESIDENTIAL_COLOR = '#d4a20b';

// Layer không có hoa văn TT16: landParcelStyle tô màu nhóm đất ở mọi mức zoom.
// Đất ở gom mọi cách đặt tên (TT16 DAT_O_*, tên trước TT16 "Đất ở đô thị", "dat o lien ke", làng xóm, biệt thự,
// liền kề, nhà vườn, chỉnh trang, tái định cư, nhà ở xã hội) về 1 màu.
const LAND_RULES = [
  { key: 'o', label: 'Đất ở', color: RESIDENTIAL_COLOR, re: /(^|[\s_.-])(DAT[\s_.-]?O|DAT[\s_.-]?ODT|DAT[\s_.-]?ONT|ODT|ONT|NOXH|TDC|NHA[\s_.-]O)($|[\s_.-])|(^|[\s_.-])O[\s_.-](DO[\s_]?THI|NONG[\s_]?THON)|LIEN[\s_]?KE|BIET[\s_]?THU|NHA[\s_]?VUON|CHUNG[\s_]?CU|DONVIO|NHOMNHAO|HON[\s_]?HOP|LANG[\s_]?XOM|DANCUNT|DAT_NO_|CHINH[\s_]?TRANG|TAI[\s_]?DINH[\s_]?CU/ },
  // Công cộng cấp đô thị / đơn vị ở, "đất dịch vụ công cộng", "đất công cộng dịch vụ"; cây xanh, bãi xe công cộng thuộc loại khác
  { key: 'cc', label: 'Đất công cộng - dịch vụ', color: '#ff0000', re: /(?<!(CAY[\s_.-]?XANH|BAI[\s_.-]?(DO[\s_.-]?)?XE)[\s_.-]*)CONG[\s_.-]?CONG|DAT_CC($|_)|HTCC|DVCC|CCDV/ },
  // Tên layer CAD trước TT16 viết rời, không dấu ("N - QH - dat co quan", "dat di tich", "An ninh", "dat DVTM")
  // Đào tạo–NC ≠ giáo dục phổ thông (QHCT «Đất giáo dục» / GD-* tô trường học, không nhãn DT-NC)
  { key: 'dtn', label: 'Đất đào tạo, nghiên cứu', color: TT16_STYLES['DT-NC'].color, re: /DAO[\s_]?TAO|NGHIEN[\s_]?CUU|NCKH/ },
  // Màu nhóm gd = TT16_STYLES['4-TH'] (không đoán hex riêng)
  { key: 'gd', label: 'Đất giáo dục', color: TT16_STYLES['4-TH'].color, re: /GIAO[\s_]?DUC|DAT_GD|TRUONG[\s_]?HOC|MAM[\s_]?NON|TIEU[\s_]?HOC|(^|[\s_.-])(THCS|THPT)($|[\s_.-])/ },
  { key: 'cq', label: 'Đất cơ quan, trụ sở', color: '#a1887f', re: /CO[\s_]?QUAN|TRU[\s_]?SO|CQNN|HANH[\s_]?CHINH/ },
  { key: 'an', label: 'Đất an ninh, quốc phòng', color: '#d9480f', re: /ANQP|QPAN|(^|[^A-Z])AN[\s_]?NINH|QUOC[\s_]?PHONG/ },
  { key: 'tg', label: 'Đất di tích, tôn giáo', color: '#7f1d1d', re: /DI[\s_]?TICH|TON[\s_]?GIAO|TIN[\s_]?NGUONG/ },
  // Lô dịch vụ không phải chợ / siêu thị / TTTM (DAT_Dichvu, "Đất khu dịch vụ"); TMD: mã kiểm kê đất thương mại, dịch vụ
  { key: 'dv', label: 'Đất dịch vụ, thương mại', color: '#e8590c', re: /DICH[\s_]?VU|THUONG[\s_]?MAI|(^|[\s_.-])(DVTM|TMDV|TMD)($|[\s_.-])/ },
  // "HG - Mặt nước", "N - AO"; SMN, MNC: mã kiểm kê sông ngòi, kênh rạch / mặt nước chuyên dùng
  { key: 'nuoc', label: 'Đất mặt nước, sông suối, kênh rạch', color: '#0066cc', re: /MAT[\s_]?NUOC|SONG[\s_]?(SUOI|NGOI)|KENH[\s_]?RACH|HO[\s_]?(NUOC|DIEU[\s_]?HOA)|(^|[\s_.-])(AO|SONG|SUOI|KENH|RACH|SMN|MNC)($|[\s_.-])/ },
  { key: 'htkt', label: 'Đất hạ tầng kỹ thuật', color: '#39264c', re: /HTKT|HA[\s_]?TANG[\s_]?KY[\s_]?THUAT|DAU[\s_]?MOI/ },
  // Đất bằng / đồi núi / núi đá chưa sử dụng (mã kiểm kê BCS, DCS, NCS): lô đất, không phải Cơ sở chưa sử dụng (12-CSD)
  { key: 'csd', label: 'Đất chưa sử dụng', color: '#c0c0c0', re: /CHUA[\s_.-]?SU[\s_.-]?DUNG|(^|[\s_.-])(BCS|DCS|NCS)($|[\s_.-])/ },
  // «Bãi cát», «Đất bãi bồi, bãi cát», «Bãi cát, bãi đá», «Đất cát ven biển» — không phải bãi đỗ xe hay địa danh Phú Cát
  { key: 'bbc', label: 'Bãi bồi, bãi cát', color: SAND_COLOR, re: /BAI[\s_.-]?(BOI|CAT)|CAT[\s_.-]?VEN[\s_.-]?BIEN/ }
];

export const LAND_LABELS = [...LAND_RULES.map(r => r.label), 'Đất khác'];

// Lô đất khớp thủ công (cadTypeMapping): layer "<tên gốc> → <khóa TT16>", khóa quyết định nhóm đất thay cho tên gốc.
// null: loại TT16 không thuộc nhóm nào của LAND_RULES (thống kê vào "Đất khác"). Đất ở / chưa sử dụng có mã khớp riêng.
const KEY_LAND_RULE = {
  'O-HH': 'o', 'O-LX': 'o', 'CC-DV': 'cc', 'CX-HC': null, 'CX-CD': null, 'SX-CN': null, 'SX-VL': null,
  'DT-NC': 'dtn', '3-MN': 'gd', '4-TH': 'gd', '5-THCS': 'gd', '6-THPT': 'gd',
  CQ: 'cq', DL: 'dv', 'DT-TG': 'tg', AN: 'an', QP: 'an', GT: 'htkt', NTR: 'htkt', HTK: 'htkt',
  NN: null, RSX: null, RPH: null, RDD: null, TS: null, BBC: 'bbc', HO: 'nuoc', SS: 'nuoc', MNB: 'nuoc'
};
export const MANUAL_LAND_KEYS = Object.keys(KEY_LAND_RULE);

function foldLayer(layerName) {
  return String(layerName || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'D').toUpperCase();
}

export function landRule(layerName) {
  const s = foldLayer(layerName);
  const key = (s.split('→')[1] || '').trim();
  if (Object.hasOwn(KEY_LAND_RULE, key)) return LAND_RULES.find(r => r.key === KEY_LAND_RULE[key]) || null;
  return LAND_RULES.find(r => r.re.test(s)) || null;
}

export function landColor(layerName) {
  return (landRule(layerName) || {}).color || '';
}

export function landLabel(layerName) {
  return (landRule(layerName) || {}).label || 'Đất khác';
}

export function landPolylineStyle(layerName) {
  const color = washTone(landColor(layerName) || '#94a3b8');
  return { color, weight: FRAME_PX, opacity: 0.95, fillColor: color, fillOpacity: washFillOpacity(lotFillAlpha()) };
}

// Lô hạ tầng nhập khớp thủ công: layer "<tên> → <mã loại>" (cadImportUi), mã cấp đô thị thêm _DT
export const TYPE_CODE_PATTERN = { CV: '1-CV', BDX: '2-BDX', MN: '3-MN', TH: '4-TH', THCS: '5-THCS', THPT: '6-THPT', YT: '7-YT', VH: '8-VH', TM: '9-TM', CSD: '12-CSD' };

// Tên loại đất tự do (shapefile gServer, CAD trước TT16) luôn đọc được tiếng Việt nhưng có thể không dấu, viết liền, tách rời
// hoặc viết tắt. Cụm từ dò trên chuỗi bỏ dấu, viết hoa, bỏ hết khoảng trắng / dấu câu nên "datcayxanh", "Đất_cây xanh" như nhau.
// Thứ tự quan trọng: cây xanh / bãi xe trước công cộng ("cây xanh sử dụng công cộng", "bãi đỗ xe công cộng"),
// thể thao trước văn hóa, hỗn hợp trước dịch vụ ("hỗn hợp nhà ở và dịch vụ"), công cộng trước dịch vụ.
const SCHOOL_LEVELS = [['6-THPT', /THPT|TRUNGHOCPHOTHONG/], ['5-THCS', /THCS|TRUNGHOCCOSO/], ['4-TH', /TIEUHOC/], ['3-MN', /MAMNON|MAUGIAO|NHATRE/]];
const PHRASE_RULES = [
  // CXHC / trồng cây giá–chá / trồng thuần ngập mặn (QHCT Rú Chá): cây xanh hạn chế — xanh #009900,
  // không mượn RSX tối (#3f7f4f) kẻo hòa nền vệ tinh rừng và không dùng thinLight (viền trắng nhạt).
  ['CX-HC', /CAYXANH(SUDUNG)?HANCHE|CAYGIA|CAYCHA|TRONGTHUAN.*NGAPMAN|CAYNGAPMAN|CXNM/],
  // Công viên chủ đề / cây xanh cách ly = chuyên dụng (CXCD); phải trước rule CONGVIEN → 1-CV.
  ['CX-CD', /CAYXANH(CHUYENDUNG|CACHLY|PHONGHO)|CONGVIENCHUDE/],
  ['1-CV', /CAYXANH|CONGVIEN|VUONHOA|DIEMXANH/],
  ['2-BDX', /BAI(DO)?XE|DOXE|TRAMSAC/],
  // "quảng trường" không phải trường học: chữ TRUONG phải đứng sau ĐẤT / KHU
  ['SCHOOL', /TRUONGHOC|(DAT|KHU)TRUONG|GIAODUC|MAMNON|MAUGIAO|NHATRE|TIEUHOC|THCS|THPT|TRUNGHOC/],
  ['7-YT', /YTE|BENHVIEN|TRAMY|PHONGKHAM/],
  ['TDTT', /THEDUC|THETHAO|TDTT|SANVANDONG/],
  ['8-VH', /VANHOA|QUANGTRUONG|TUONGDAI|SINHHOATCONGDONG/],
  ['DL', /DULICH|NGHIDUONG|RESORT/],
  ['O-HH', /HONHOP|KETHOP/],
  ['CC-DV', /CONGCONG|DVCC|CCDV|HTCC/],
  ['9-TM', /SIEUTHI|THUONGMAI|TTTM|DVTM|TMDV|DICHVU|(DAT|KHU)CHO/],
  ['O-LX', /LANGXOM|DANCUNONGTHON|DATONONGTHON/],
  ['O-NO', /NHAO|CHUNGCU|BIETTHU|LIENKE|TAIDINHCU|NOXH|DATODOTHI/],
  ['DT-TG', /DITICH|TONGIAO|TINNGUONG|DINHCHUA|LANGTAM|NHATHO/],
  ['CQ', /COQUAN|TRUSO|HANHCHINH|SUNGHIEP|CONGTRINHSUNGHIEP/],
  ['AN', /ANNINH/],
  ['QP', /QUOCPHONG/],
  ['DT-NC', /DAOTAO|NGHIENCUU/],
  ['GT', /GIAOTHONG|BENTHUYEN|BENXE|DUONGPHO|DUONGQUYHOACH|LONGDUONG|LEDUONG|VIAHE|DUONGSAT/],
  ['NTR', /NGHIA(TRANG|DIA)|CATTANG|LUHUONG|HOATANG|TANGLE/],
  ['HTK', /HTKT|HATANG(KYTHUAT|KHAC)|DAUMOI|XULY(NUOC|RAC|CHATTHAI)|TRAMBIENAP|KHUKYTHUAT|XAYDUNGNGAM|CONGTRINHNGAM|BAITAPKETRAC/],
  ['SX-CN', /CONGNGHIEP|KHOBAI|KHOTANG|BENBAI|SANBAI|TIEUTHUCONG|LANGNGHE|HATANGSANXUAT/],
  ['SX-VL', /KHOANGSAN|VATLIEU|BAITAPKETCAT/],
  // Mặt nước / sông trước rừng: «mặt nước trong rừng ngập mặn» → HO, không RPH
  ['HO', /MATNUOC|HONUOC|HODIEUHOA|HOAO/],
  ['SS', /SONG|SUOI|KENH|RACH/],
  ['RDD', /RUNGDACDUNG/],
  ['RPH', /RUNGPHONGHO|RUNGNGAPMAN/],
  ['RSX', /RUNGSANXUAT/],
  ['TS', /THUYSAN|NUOITRONG/],
  ['NN', /NONGNGHIEP|TRONGLUA|DATLUA|CAYHANGNAM|CAYLAUNAM/],
  ['BBC', /BAIBOI|BAICAT|CATVENBIEN/],
  // Đất trống / dự trữ: TT16 không có ký hiệu riêng, tô theo đất chưa sử dụng
  ['DCS', /CHUASUDUNG|BOHOANG|DUTRU|DATTRONG/]
];
// Ký hiệu viết tắt đứng riêng (ký hiệu lô "CXCD.A-01", "DDL2", "OHT.C-11"), so trên từng từ đã bỏ số ở cuối.
// Không nhận AN / TT / SON... vì trùng địa danh (Thuận An, Thanh Sơn) hay từ viết tắt chung.
// Ký hiệu lô QHPK Huế: MN = mặt nước (mầm non chỉ khi tên có chữ trường, xem SCHOOL_WORDS), CSD = đất bằng chưa sử dụng,
// DPT = đất dự trữ phát triển, DDL = đất du lịch, DTS = đất nuôi trồng thủy sản
const CODE_TOKENS = {
  CXCD: 'CX-CD', CXCL: 'CX-CD', CXHC: 'CX-HC', CXNM: 'CX-HC', CXCC: '1-CV', CXDVO: '1-CV', CXDT: '1-CV', CXBT: '1-CV', CX: '1-CV', CV: '1-CV',
  BDX: '2-BDX', BX: '2-BDX', MN: 'HO', TH: '4-TH', THCS: '5-THCS', THPT: '6-THPT', YT: '7-YT', VH: '8-VH', TDTT: 'TDTT',
  CHO: '9-TM', TM: '9-TM', TMDV: '9-TM', DVTM: '9-TM', TTTM: '9-TM', DV: '9-TM', CC: 'CC-DV', CCDV: 'CC-DV', DVCC: 'CC-DV',
  HH: 'O-HH', OHT: 'O-NO', OCT: 'O-NO', OM: 'O-NO', ODT: 'O-NO', NO: 'O-NO', NOXH: 'O-NO', OXH: 'O-NO', TDC: 'O-NO', LK: 'O-NO', BT: 'O-NO',
  OB: 'O-NO', OBT: 'O-NO', OL: 'O-NO', OLK: 'O-NO', OH: 'O-NO',
  ONT: 'O-LX', LX: 'O-LX', CQ: 'CQ', DL: 'DL', DDL: 'DL', DNG: 'DL', TG: 'DT-TG', DTTG: 'DT-TG', TGTN: 'DT-TG', ANQP: 'AN', QP: 'QP',
  GT: 'GT', DGT: 'GT', HTKT: 'HTK', NTR: 'NTR', NTD: 'NTR', CN: 'SX-CN', KCN: 'SX-CN', NN: 'NN', LUA: 'NN', LUC: 'NN',
  RPH: 'RPH', RDD: 'RDD', RSX: 'RSX', NTS: 'TS', DTS: 'TS', SMN: 'SS', MNC: 'HO', DCS: 'DCS', BCS: 'DCS', NCS: 'DCS', CSD: 'DCS', DPT: 'DCS'
};
// Chỉ nhận khi cả giá trị là ký hiệu lô ("P2", "SN.01", "DT 1.02"): đứng trong câu thì trùng chữ viết tắt khác (DT = đô thị)
// SCHOOL: đất giáo dục chưa rõ cấp (khớp thủ công → chọn cấp từng lô)
const LOT_ONLY_TOKENS = {
  P: '2-BDX', SN: 'CQ', DT: 'DT-TG', TN: 'DT-TG', AN: 'AN', GD: 'SCHOOL', HTK: 'HTK', DNN: 'NN', SX: 'SX-CN',
  CVDT: '1-CV', VHDT: '8-VH', YTDT: '7-YT', TMDT: '9-TM'
};

/** Chữ viết tắt đầu của giá trị chỉ gồm ký hiệu lô viết hoa ("CX4.14" → "CX", "OB 1.22" → "OB", "CV-CX.2" → "CV"); '' nếu không phải */
export function lotCodePrefix(text) {
  const s = String(text ?? '').trim();
  if (!s || s.length > 20 || !/^[A-Z][A-Z0-9\s._\-/]*$/.test(s)) return '';
  const head = s.match(/^[A-Z]+/)[0];
  return head.length <= 6 ? head : '';
}

/** Khóa TT16 theo ký hiệu lô viết tắt (CX/CV cây xanh, OB/OL/OH đất ở, P bãi xe, SN cơ quan, TG/DT/TN tôn giáo – di tích...) */
export function lotCodePatternKey(text) {
  const head = lotCodePrefix(text);
  return head ? CODE_TOKENS[head] || LOT_ONLY_TOKENS[head] || '' : '';
}

// Cấp trường viết tắt trong tên đã có chữ trường / giáo dục ("Đất trường THCS, TH, MN")
const SCHOOL_WORDS = { TH: '4-TH', MN: '3-MN' };
// Nhóm đất landRule (tên tách rời: "dat o", "ODT", "N - AO"...) chưa trúng cụm từ trên → ký hiệu TT16 gần nhất
const RULE_PATTERN = {
  o: () => 'O-NO', cc: () => 'CC-DV', dv: () => '9-TM', dtn: () => 'DT-NC', gd: () => '4-TH',
  cq: () => 'CQ', tg: () => 'DT-TG',
  htkt: () => 'HTK', csd: () => 'DCS', an: () => 'AN', nuoc: () => 'HO', bbc: () => 'BBC'
};

function schoolPatternKey(compact, words) {
  const hits = SCHOOL_LEVELS.filter(([, re]) => re.test(compact)).map(([k]) => k);
  Object.entries(SCHOOL_WORDS).forEach(([w, key]) => { if (words.includes(w)) hits.push(key); });
  return new Set(hits).size === 1 ? hits[0] : '4-TH';
}

function freePatternKey(text) {
  const [name, typeCode] = foldLayer(text).split('→').map(x => x.trim());
  const words = name.split(/[^A-Z0-9]+/).filter(Boolean);
  const compact = words.join('');
  const base = String(typeCode || '').replace(/_DT$/, '');
  if (TYPE_CODE_PATTERN[base]) {
    if (base === 'VH' && /THEDUC|THETHAO|TDTT/.test(compact)) return 'TDTT';
    return TYPE_CODE_PATTERN[base];
  }
  if (Object.hasOwn(KEY_LAND_RULE, base)) return base;
  // «Đất nông nghiệp…, kết hợp du lịch…» (QHPK Hương Vinh, lô DNN): tên bắt đầu bằng nông nghiệp là đất nông nghiệp,
  // dù cụm «du lịch» phía sau khớp luật DL đứng trước NN trong PHRASE_RULES (Dong 16/12/2026).
  if (/^(DAT)?NONGNGHIEP/.test(compact)) return 'NN';
  // Xếp theo chữ loại đất đứng đầu tên, trước luật «du lịch» (Dong 16/12/2026 22:02):
  // «Đất thương mại dịch vụ (Dịch vụ du lịch)» (QHPK Phía Bắc trục trung tâm Lăng Cô 2023) → 9-TM;
  // «Đất sử dụng hỗn hợp (TMDV, căn hộ du lịch, nghỉ dưỡng, khách sạn,…)» (QHPK Phía Nam… Lăng Cô 2021) → O-HH.
  // Chỉ khi tên có chữ du lịch / nghỉ dưỡng (không có thì luật cũ đã đúng); «kết hợp nhà ở» vẫn là hỗn hợp.
  if (/DULICH|NGHIDUONG|RESORT/.test(compact)) {
    if (/^(DAT)?(THUONGMAIDICHVU|TMDV)/.test(compact) && !/KETHOPNHAO/.test(compact)) return '9-TM';
    if (/^(DAT)?(SUDUNGHONHOP|SDHONHOP|HONHOP)/.test(compact)) return 'O-HH';
  }
  const hit = PHRASE_RULES.find(([, re]) => re.test(compact));
  if (hit) return hit[0] === 'SCHOOL' ? schoolPatternKey(compact, words) : hit[0];
  const rule = landRule(name);
  if (rule && RULE_PATTERN[rule.key]) return RULE_PATTERN[rule.key]();
  const code = words.map(w => w.replace(/\d+$/, '')).find(w => CODE_TOKENS[w]);
  return code ? CODE_TOKENS[code] : '';
}

// Ký hiệu lô (chữ viết tắt liền số: "CXHC.A-02", "DDL2", "OHT.C-11") chỉ rõ chức năng hơn phần mô tả kèm theo
// ("Điểm di tích CXHC.A-02" là cây xanh hạn chế có di tích bên trong)
const LOT_CODE_RE = /(?:^|[^A-Z0-9])([A-Z]{2,6})(?=[._-]?(?:[A-Z][._-]?)?\d)/g;
function lotCodeKey(text) {
  const code = [...foldLayer(text).matchAll(LOT_CODE_RE)].map(m => m[1]).find(w => CODE_TOKENS[w]);
  return code ? CODE_TOKENS[code] : '';
}

// Tên lô ghi lúc nhập: "<layer> <ký hiệu lô> – <tên file> #<thứ tự>" hoặc tên riêng; bỏ phần layer và tên file
function lotNameText(lotName, layerName) {
  let s = String(lotName || '').split(' – ')[0].trim();
  if (layerName && s.startsWith(layerName)) s = s.slice(String(layerName).length);
  return s.trim();
}

// Nhãn đồ án gisHue (QHC Chân Mây, Phú Lộc, Vĩnh Hưng, các xã) không có trong bảng TT16 nên rơi về xám: mượn màu và hoa văn
// loại đất gần nhất, tên hiển thị giữ nguyên. Khóa so trên chuỗi bỏ dấu, viết hoa, bỏ khoảng trắng / dấu câu.
const LABEL_ALIAS = {
  PHATTRIENDANCUDOTHI: 'O-NO',
  DATDANCUDOTHIHIENTRANG: 'O-NO',
  XAYDUNGCANGCHANMAYVAHAUCANCANG: 'HTK',
  DATCANGCHANMAYVAHAUCANCANG: 'HTK',
  DATCOSOHATANG: 'HTK',
  DATCONGTRINHBUUCHINHVIENTHONG: 'HTK',
  DATSANXUATKINHDOANH: '9-TM',
  DATTRONGTROT: 'NN',
  DATTRONGTROTKHAC: 'NN',
  DATHOAMAU: 'NN',
  DATRUNG: 'RSX',
  DATLAMNGHIEP: 'RSX',
  NUOCMAT: 'HO',
  // QHCT: nhãn gisHue ngoài bảng TT16 — mượn màu/hoa văn, tên hiển thị giữ nguyên (landAliasName)
  RUNGNGAPMAN: 'RPH',
  // Rú Chá: ký hiệu lô CXHC/CXNM = cây xanh hạn chế (xanh sáng), không RSX tối trên nền rừng
  DATTRONGTHUANCAYGIA: 'CX-HC',
  DATTRONGTHUANCAYNGAPMANKHAC: 'CX-HC',
  DATKHOTANGBENBAI: 'SX-CN',
  DATSANBAI: 'SX-CN',
  DATKHUQUANLY: 'CQ',
  NHAHOATANG: 'NTR',
  NHATANGLE: 'NTR',
  // «Đất quy hoạch» không chức năng chi tiết → DCS; «Đất khác»/#252 để trống (không đoán)
  DATQUYHOACH: 'DCS',
  // QHC xã / gisHue: tên rõ nghĩa nhưng không khớp PATTERN_CODES — mượn màu, giữ tên hiển thị.
  DATTRONG: 'DCS',
  DATXULYCHATTHAIRAN: 'HTK',
  HATANGSANXUAT: 'SX-CN',
  DATSINHHOATCONGDONG: '8-VH',
  DATLANGNGHE: 'SX-CN',
  DATBAITAPKETRACTHAIXAYDUNG: 'HTK',
  DATBAITAPKETCATSAN: 'SX-VL',
  // QHC trung tâm (nhãn landOf khi không khóa TT16 / tên layer đầy đủ)
  DATHATANGKYTHUATKHACCAPDOTHI: 'C-HTDT',
  DATHATANGKYTHUATKHACNGOAIDOTHI: 'C-HTNG',
  DATDUTRUPHATTRIEN: 'DCS',
  DATKHUDUTRUPHATTRIEN: 'DCS',
  DUTRUPHATTRIEN: 'DCS',
  // B8 owner duyệt 29 tên (không gồm HG bảo tồn) — mượn màu/hoa văn, giữ tên hiển thị
  DATDONVIODATNHOMOHIENHUUCAITAO: 'C-DVO', // Đất đơn vị ở - Đất nhóm ở hiện hữu, cải tạo
  DATXAYDUNGCONGTRINHNHADIEUHANH: 'CQ', // Đất xây dựng công trình nhà điều hành
  DATBAICONTAINERVABAICHUAHANG: 'SX-CN', // Đất bãi container và bãi chứa hàng
  DATDUKIENXAYDUNGBENCAPTAUMOI: 'HTK', // Đất dữ kiến xây dựng bến cập tàu mới
  DATKHUKINHDOANHNGOAITROI: '9-TM', // Đất khu kinh doanh ngoài trời
  DATNUOITHADONGVATHOANGDA: 'TS', // Đất nuôi thả động vật hoang dã
  DATNHAXUONGHIENTRANG: 'SX-CN', // Đất nhà xưởng hiện trạng
  DATXDNHAMAYXINGHIEP: 'SX-CN', // Đất XD nhà máy, xí nghiệp
  DATKHACHSANCAOTANG: 'DL', // Đất khách sạn cao tầng
  DATLAMVIENCANHQUAN: 'CX-CD', // Đất lâm viên cảnh quan
  DATKHUCONGNGHECAO: 'SX-CN', // Đất khu công nghệ cao
  CONGNGHESOTAPTRUNG: 'SX-CN', // Công nghệ số tập trung (QHPK Khu E 2026): Dong duyệt 14/12/2026 mượn tạm màu/hoa văn đất công nghiệp, giữ tên
  DATNHAKHONHAXUONG: 'SX-CN', // Đất nhà kho, nhà xưởng
  DATRUNGDEBAOTON: 'RPH', // Đất rừng dẻ bảo tồn
  BUNGALOW01TANG: 'DL', // Bungalow 01 tầng
  DATCONGTRINHDE: 'HTK', // Đất công trình đê
  DATRUNGTUNHIEN: 'RPH', // Đất rừng tự nhiên
  DATVUONTHUCVAT: 'CX-CD', // Đất vườn thực vật
  DATKHAIKHOANG: 'SX-VL', // Đất khai khoáng
  DUONGDAONOIBO: 'GT', // Đường dạo nội bộ
  DATNANGLUONG: 'HTK', // Đất năng lượng
  DATCAULACBO: '8-VH', // Đất câu lạc bộ
  DATDIEUHANH: 'CQ', // Đất điều hành
  DATNHAXUONG: 'SX-CN', // Đất nhà xưởng
  DATCAUCANG: 'HTK', // Đất cầu cảng
  BENCAPTAU: 'HTK', // Bến cập tàu
  DATDONVIO: 'C-DVO', // Đất đơn vị ở
  DATKEDA: 'HTK', // Đất kè đá
  DATKIOT: '9-TM', // Đất Ki-ốt
  VUONUOM: 'CX-CD' // vuonuom
};
const aliasOf = (text) => {
  const compact = foldLayer(text).replace(/[^A-Z0-9]+/g, '');
  if (!compact) return '';
  if (LABEL_ALIAS[compact]) return LABEL_ALIAS[compact];
  // Tiền tố nhãn dài (vd. DATTRONGTHUANCAYGIACAYCHA vẫn khớp DATTRONGTHUANCAYGIA)
  let best = '';
  let bestKey = '';
  for (const key of Object.keys(LABEL_ALIAS)) {
    if (key.length < 12) continue;
    if (compact.startsWith(key) && key.length > bestKey.length) {
      bestKey = key;
      best = LABEL_ALIAS[key];
    }
  }
  return best;
};

/** Tên gốc của lô mà màu / hoa văn mượn loại đất khác (LABEL_ALIAS), '' nếu lô theo ký hiệu TT16 thường: nơi hiển thị tên loại đất dùng tên này thay nhãn ký hiệu. */
export function landAliasName(layerName, lotName = '') {
  if (aliasOf(layerName)) return String(layerName).trim();
  const own = lotName ? lotNameText(lotName, layerName) : '';
  return own && aliasOf(own) ? own : '';
}

// Lớp GIS đã ánh xạ rõ một loại TT16: thắng mã lô lệch họ (mở rộng khóa GT/mặt nước #257).
// Chỉ tinh chỉnh thật: BDX trên GT; CXCD/CXHC trên cây xanh công cộng; cấp trường trên lớp trường chung.
const SCHOOL_KEYS = new Set(['3-MN', '4-TH', '5-THCS', '6-THPT']);
const ROAD_REFINE = new Set(['2-BDX']);
const GREEN_UPGRADE = new Set(['CX-CD', 'CX-HC', 'T-CXCD', 'T-CXHC']);
const LAYER_LOCK_ALLOW = {
  GT: ROAD_REFINE, 'T-GT': ROAD_REFINE, 'C-GTDT': ROAD_REFINE, 'C-GTDN': ROAD_REFINE,
  // Mặt nước / sông: không đổi họ (SS↛HO). Cây xanh công cộng / CC-DV: mã lô CX* được nâng xanh.
  '1-CV': GREEN_UPGRADE, 'T-CXCC': GREEN_UPGRADE,
  'CC-DV': new Set([...GREEN_UPGRADE, '1-CV'])
};

/** Lớp đã nêu đúng một cấp trường (→ MN/TH… hoặc chỉ THPT/THCS/… trong tên): giữ cấp đó. */
function layerHasExplicitSchoolLevel(layerName) {
  const typeCode = String(foldLayer(layerName).split('→')[1] || '').trim().replace(/_DT$/, '');
  if (typeCode && (TYPE_CODE_PATTERN[typeCode] === '3-MN' || TYPE_CODE_PATTERN[typeCode] === '4-TH'
    || TYPE_CODE_PATTERN[typeCode] === '5-THCS' || TYPE_CODE_PATTERN[typeCode] === '6-THPT'
    || typeCode === 'THCS' || typeCode === 'THPT')) return true;
  const compact = foldLayer(layerName).replace(/[^A-Z0-9]+/g, '');
  const hits = SCHOOL_LEVELS.filter(([, re]) => re.test(compact)).map(([k]) => k);
  return new Set(hits).size === 1;
}

function layerLocksOutCode(layerKey, codeKey, layerName = '') {
  if (!layerKey) return false;
  if (!codeKey || codeKey === layerKey) return !codeKey;
  // Trường học chung: mã lô chọn cấp. Lớp đã rõ một cấp thì khóa.
  if (SCHOOL_KEYS.has(layerKey) && SCHOOL_KEYS.has(codeKey)) {
    return layerHasExplicitSchoolLevel(layerName);
  }
  const allow = LAYER_LOCK_ALLOW[layerKey];
  if (allow) return !allow.has(codeKey);
  // Mọi khóa TT16 cụ thể khác (DT-NC, O-NO, SS, HO…): mã lô lệch không được đè.
  return !!(TT16_STYLES[layerKey] || SCHOOL_KEYS.has(layerKey));
}

/** Mã lô viết tắt (CXCD.01, TH17, GD.1): CODE_TOKENS rồi LOT_ONLY (GD → cấp trường). */
function lotNameCodeKey(text) {
  const byToken = lotCodeKey(text);
  if (byToken) return byToken;
  const only = lotCodePatternKey(text);
  if (!only) return '';
  if (only !== 'SCHOOL') return only;
  const words = foldLayer(text).split(/[^A-Z0-9]+/).filter(Boolean);
  return schoolPatternKey(words.join(''), words);
}

/** Khóa hoa văn TT16 của tên layer đất (bỏ tiền tố giai đoạn và hậu tố cấp; tên tự do theo từ khóa), '' nếu không có.
 *  lotName: layer không cho biết loại đất (VD shapefile không có trường chức năng, layer = tên file) thì dò ký hiệu / tên lô.
 *  Ký hiệu lô cùng họ được tinh chỉnh (CXCD trên cây xanh công cộng; MN/TH/THCS trên lớp trường chung).
 *  Lớp đã rõ loại (DAT_DaotaoNC, «Đất đào tạo…», GT, mặt nước…) thắng mã lô lệch họ. */
/**
 * Giá trị loai_dat/l trên tile có thể là khóa TT16 (CX-HC) hoặc tên lớp CAD (DAT_Cayxanhhanche).
 * Dùng cho filter lớp fill-pattern MapLibre (so khớp không phân biệt hoa thường).
 */
export const FREE_TEXT_NN_LAYERS = ['Đất nông nghiệp đô thị, kết hợp du lịch sinh thái'];
export const FREE_TEXT_LEADING_LAYERS = {
  '9-TM': ['Đất thương mại dịch vụ (Dịch vụ du lịch)'],
  'O-HH': ['Đất sử dụng hỗn hợp (TMDV, căn hộ du lịch, nghỉ dưỡng, khách'],
};
export function loaiDatAliasesForTt16Key(key) {
  const k = String(key || '').trim();
  if (!k) return [];
  const out = new Set([k]);
  const layer = TT16_STYLES[k]?.layer;
  if (layer) out.add(String(layer));
  for (const [code, codes] of PATTERN_CODES) {
    if (code !== k) continue;
    for (const c of codes || []) out.add(String(c));
  }
  // QHC Mục 02: lớp hatch C-* cũng khớp mã Mục 04 còn sót trên tile cũ (O-NO ↔ C-DVO…).
  if (k.startsWith('C-')) {
    for (const [muc04, muc02] of Object.entries(MUC04_TO_QHC)) {
      if (muc02 !== k) continue;
      out.add(muc04);
      const muc04Layer = TT16_STYLES[muc04]?.layer;
      if (muc04Layer) out.add(String(muc04Layer));
      for (const [code, codes] of PATTERN_CODES) {
        if (code !== muc04) continue;
        for (const c of codes || []) out.add(String(c));
      }
    }
  }
  // Biến thể hoa thường — tile QHCT hay ghi DAT_Cayxanhhanche, PATTERN_CODES ghi DAT_CAYXANHHANCHE.
  // Lớp tên tự do được xếp về NN dù có chữ «du lịch» (QHPK Hương Vinh): hatch NN lọc theo loai_dat/l nên phải thêm tên lớp.
  if (k === 'NN' || k === 'C-NN') for (const v of FREE_TEXT_NN_LAYERS) out.add(v);
  // Tên lớp tự do xếp theo chữ đứng đầu: hatch của khóa đích lọc theo loai_dat/l nên phải thêm tên lớp.
  for (const v of FREE_TEXT_LEADING_LAYERS[k] || []) out.add(v);
  if (k === 'C-HH') for (const v of FREE_TEXT_LEADING_LAYERS['O-HH'] || []) out.add(v);
  if (k === 'C-DVCC') for (const v of FREE_TEXT_LEADING_LAYERS['9-TM'] || []) out.add(v);
  for (const v of [...out]) {
    out.add(v.toUpperCase());
    out.add(v.toLowerCase());
  }
  return [...out].filter(Boolean);
}

/** Lớp = tên đồ án (QH-QHPK …) khi shapefile không có trường loại đất — không lấy chữ «du lịch» trong tên đồ án. */
export function isSchemeTitleLayer(layerName) {
  return /^QH[-_\s.]+(?:QHPK|QHCT|QHC|QHP)\b/i.test(String(layerName || '').trim());
}

function schemeTitlePatternKey(layerName, lotName) {
  const raw = String(layerName || '').trim();
  const own = lotName ? lotNameText(lotName, raw) : '';
  if (own) {
    const code = lotNameCodeKey(own);
    if (code) return code;
    if (!isSchemeTitleLayer(own)) return freePatternKey(own) || '';
  }
  const head = String(lotName || '').split(' – ')[0].trim();
  if (head && head !== raw && !isSchemeTitleLayer(head)) {
    return lotNameCodeKey(head) || freePatternKey(head) || '';
  }
  return '';
}

export function landPatternKey(layerName, lotName = '') {
  // QHPK TT phía Đông: lớp «N - QH - dat lang xom chinh trang» (lô ở ký hiệu OCT) là Đất nhóm nhà ở (Dong 15/12/2026).
  if (/^N\s*-\s*QH\s*-\s*dat\s+lang\s+xom\s+chinh\s+trang/i.test(String(layerName || '').trim())) return 'O-NO';
  // Tile QHC trung tâm ghi sẵn khóa TT16 (C-DVO, C-HH…): nhận đúng khóa, không rơi về xám #94a3b8.
  const raw = String(layerName || '').trim();
  if (raw && TT16_STYLES[raw]) return raw;
  if (isSchemeTitleLayer(raw)) return schemeTitlePatternKey(raw, lotName);
  const aliased = aliasOf(layerName) || (lotName ? aliasOf(lotNameText(lotName, layerName)) : '');
  if (aliased) return aliased;
  const t = foldLayer(layerName).split(/[_\s.-]+/).filter(Boolean);
  const core = LAYER_STAGE.has(t[0]) ? t.slice(1) : t.slice();
  while (core.length) {
    const hit = patternByCode.get(core.join('_'));
    if (hit) {
      // PATTERN_CODES đã rõ loại (DAT_DaotaoNC…): vẫn cho mã lô cùng họ tinh chỉnh, chặn lệch họ.
      const own = lotName ? lotNameText(lotName, layerName) : '';
      const fromCode = own ? lotNameCodeKey(own) : '';
      if (fromCode && !layerLocksOutCode(hit, fromCode, layerName)) return fromCode;
      return hit;
    }
    if (core.length <= 2 || !LAYER_LEVEL.has(core[core.length - 1])) break;
    core.pop();
  }
  const own = lotName ? lotNameText(lotName, layerName) : '';
  const fromLayer = freePatternKey(layerName);
  const fromCode = own ? lotNameCodeKey(own) : '';
  // «Vùng du lịch_di tích_thắng cảnh» khớp DL vì chữ du lịch đứng trước di tích.
  // Ký hiệu lô DT-* là đất di tích (QHCT Đàn Nam Giao, Dong 26/12/2026).
  if (fromCode === 'DT-TG' && (fromLayer === 'DL' || fromLayer === 'C-DL')) {
    const compact = foldLayer(layerName).replace(/[^A-Z0-9]+/g, '');
    if (/DITICH/.test(compact)) return 'DT-TG';
  }
  if (fromLayer && layerLocksOutCode(fromLayer, fromCode, layerName)) return fromLayer;
  return fromCode || fromLayer || (own ? freePatternKey(own) : '');
}

/** Các loại đất chọn được khi Admin đổi lớp 1 lô (thứ tự chú giải Mục 04) */
export const TT16_LAND_KEYS = LEGEND_KEYS.filter(k => TT16_STYLES[k]);

const ARROW_CODE = Object.fromEntries(Object.entries(TYPE_CODE_PATTERN).map(([code, key]) => [key, code]));

/**
 * Tên layer mới khi chuyển lô sang loại đất key: giữ tiền tố giai đoạn (HT_ / QHDD_ / QHDH_ / QH_) của layer cũ
 * vì viền lô đọc giai đoạn từ đó. Ưu tiên tên phân lớp TT16; loại ngoài TT16 dùng dạng khớp thủ công "<layer cũ> → <mã>".
 */
export function layerForPattern(key, oldLayer = '') {
  if (!TT16_STYLES[key]) return '';
  const old = String(oldLayer || '').trim();
  const stage = (old.match(/^(HT|QHDD|QHDH|QH)[_\s.-]/i) || [''])[0];
  const codes = (PATTERN_CODES.find(([k]) => k === key) || [key, []])[1];
  const base = old.split('→')[0].trim() || 'Lô';
  const candidates = [
    `${stage}${TT16_STYLES[key].layer}`,
    ...codes.map(c => `${stage}${c}`),
    `${base} → ${ARROW_CODE[key] || key}`
  ];
  return candidates.find(c => c.length <= 60 && landPatternKey(c) === key) || candidates[candidates.length - 1].slice(0, 60);
}

/** Ranh đất đồ án: thu nhỏ tô đặc màu ký hiệu; phóng tới ngưỡng hoa văn thì kẻ pattern cùng màu */
export function landParcelStyle(layerName, { detailed = false, phase = 'HT', name = '', geometry = null } = {}) {
  const key = landPatternKey(layerName, name);
  if (isTransportLand(key, layerName, name)) {
    // Lớp/tên giao thông: luôn xám GT — không mượn màu YT/TMDV/CX từ ký hiệu lô lệch.
    const roadKey = TRANSPORT_KEYS.has(key) ? key : 'GT';
    return roadLotStyle(TT16_STYLES[roadKey]?.color || '#5b5b5b');
  }
  if (key && TT16_STYLES[key]) {
    return tt16SymbolStyle(key, TT16_STYLES[key].color, layerName, { scenario: phase, detailed, name, geometry });
  }
  const base = landPolylineStyle(layerName);
  const frame = frameStyle(layerName, phase, true, false);
  return { ...base, ...frame, color: base.color };
}
