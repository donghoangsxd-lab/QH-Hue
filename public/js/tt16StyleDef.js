// Định nghĩa thuần dữ liệu ký hiệu TT16: màu ACI, ô hatch lặp (TILES), hằng số tỷ lệ — không DOM/Canvas/Leaflet.
// Dùng chung cho luồng main thread (tt16Symbols.js), Web Worker vẽ tile và sau này MapLibre.
// Căn cứ TT 16/2025/TT-BXD Phụ lục I (Mục 02 QHC, Mục 04 QHPK, Mục 05 QHCT).

// Phải khớp qhc2045.SAND_COLOR (không import qhc2045.js vì kéo generalPlan/utils).
const SAND_COLOR = '#fde68a';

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
// Tỷ lệ ký hiệu: 1pt trong Phụ lục = PT_PX px màn hình; nét hoa văn 0.72pt, chấm r 0.36pt
export const PT_PX = 1.6;
export const LINE_PT = 0.72;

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
export const DENSE_SCALE = 0.7;
// Mật độ +50% so với Phụ lục (ô lặp × 1/√1.5 → số ký hiệu / diện tích × 1.5): nông nghiệp, đào tạo–NC, y tế, di tích–tôn giáo
export const NN_DENSE_SCALE = 1 / Math.sqrt(1.5);
// QHPK 1/2.000: hatch các loại này dày, che nền vệ tinh. Nhân tỷ lệ ô lên 2 (độ dày nét giữ nguyên, khoảng cách nét gấp đôi).
// Chỉ khóa Mục 04 còn dùng ô Mục 04; O-HH / AN / DT-TG / CX-HC đã trỏ ô Mục 02 (không nhân).
export const LOOSE_HATCH_KEYS = new Set(['O-NO', 'CC-DV', 'QP', 'HTK']);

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

export const TILES = {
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
export const LOT_FILL_FULL = 0.8;
/** Độ dày nét hatch tối thiểu trên màn hình (CSS px), không áp khi xuất PDF (printHatchScale ≠ 1). */
export const HATCH_MIN_CSS_PX = 1;
export const LEGEND_FILL_ALPHA = 0.5;

export function parseHexRgb(hex) {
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

export function hatchScaleOf(key, t) {
  return (t.scale || 1) * (LOOSE_HATCH_KEYS.has(key) ? 2 : 1);
}

export function hatchLineWidth(k, w, t, printHatchScale = 1) {
  const base = LINE_PT / (k * Math.sqrt(printHatchScale));
  if (printHatchScale !== 1) return base;
  const minUser = (HATCH_MIN_CSS_PX * t.w) / Math.max(w, 1);
  return Math.max(base, minUser);
}

export function hatchTileOf(key) {
  const s = key && TT16_STYLES[key];
  if (!s || !s.pattern) return null;
  return TILES[s.pattern] || null;
}

export function symbolHatchOpacity(key) {
  const s = key && TT16_STYLES[key];
  if (!s) return 1;
  return Number.isFinite(s.hatchOpacity) ? s.hatchOpacity : 1;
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

/** Mô tả tô lô (không CanvasPattern): nền, khóa hatch, opacity nét, màu nét. */
export function lotFillPaint(key, { detailed = false } = {}) {
  const s = key && TT16_STYLES[key];
  if (!s) {
    return { fillColor: null, hatchKey: null, hatchOpacity: 0, inkColor: null };
  }
  const inkColor = tt16HatchColor(key) || s.color || null;
  const useHatch = !!(detailed && s.pattern && TILES[s.pattern]);
  const fillColor = useHatch ? (tt16FillColor(key) || '#ffffff') : inkColor;
  return {
    fillColor,
    hatchKey: useHatch ? s.pattern : null,
    hatchOpacity: useHatch ? symbolHatchOpacity(key) : 0,
    inkColor
  };
}
