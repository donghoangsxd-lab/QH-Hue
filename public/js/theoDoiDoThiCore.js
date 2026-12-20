// Công thức sổ rà soát duy trì và nâng cấp đô thị. Điểm do người nhập, không nội suy.
// Ô Hiện trạng trống thì Thiếu/Đạt để trống. Phần trăm lưu dạng thập phân.

const PASS_DIEM = 75;

export function foldText(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
}

export function parseHienTrang(spec, raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (spec.kieu === 'qual') {
    const f = foldText(s);
    if (f === 'dat' || f === 'co') return 'Đạt';
    if (f === 'thieu' || f === 'chua dat' || f === 'chua' || f === 'khong') return 'Thiếu';
    return s;
  }
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return null;
  if (spec.phanTram && Math.abs(n) > 1) return n / 100;
  return n;
}

export function parseDiem(spec, raw) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const n = Number(s.replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return null;
  const max = Number(spec && spec.diemToiDa);
  if (Number.isFinite(max) && n > max + 1e-9) return null;
  return n;
}

export function gapOf(spec, value, hue) {
  if (value == null || value === '') return '';
  if (spec.kieu === 'qual') {
    const dat = value === 'Đạt';
    if (hue) return dat ? 'Đủ điều kiện' : 'Thiếu điều kiện';
    return dat ? 'Đạt' : 'Thiếu';
  }
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  if (spec.kieu === 'le') return spec.nguong - n;
  if (spec.kieu === 'range') {
    if (n < spec.nguong) return n - spec.nguong;
    if (n > spec.nguong2) return spec.nguong2 - n;
    return 0;
  }
  return n - spec.nguong;
}

export function gapThieu(gap) {
  if (gap === '' || gap == null) return false;
  if (typeof gap === 'number') return gap < 0;
  return gap === 'Thiếu' || gap === 'Thiếu điều kiện';
}

function hueDat(spec, value) {
  if (value == null || value === '') return false;
  if (spec.kieu === 'qual') return value === 'Đạt';
  const gap = gapOf(spec, value, true);
  return typeof gap === 'number' && gap >= 0;
}

function fmt1(n) {
  return (Math.round(n * 10) / 10).toFixed(1);
}

export function packForUnit(catalog, unit) {
  const pack = catalog.packs[unit.pack];
  const over = unit && unit.nguongRieng;
  if (!over) return pack;
  return {
    ...pack,
    tieuChuan: pack.tieuChuan.map((spec) => {
      if (over[spec.id] == null) return spec;
      const nguong = Number(over[spec.id]);
      return { ...spec, nguong, nguongChu: `>= ${new Intl.NumberFormat('vi-VN').format(nguong)}` };
    })
  };
}

export function scoreUnit(pack, input, hueMin) {
  const ht = (input && input.ht) || {};
  const diem = (input && input.diem) || {};
  const rows = pack.tieuChuan.map((spec) => {
    const value = parseHienTrang(spec, ht[spec.id]);
    const gap = gapOf(spec, value, pack.loai === 'hue');
    const score = pack.loai === 'hue' ? null : parseDiem(spec, diem[spec.id]);
    return { id: spec.id, value, gap, score, thieu: gapThieu(gap), dat: pack.loai === 'hue' ? hueDat(spec, value) : null };
  });
  if (pack.loai === 'hue') {
    const entered = rows.filter((r) => r.value != null).length;
    const dat = rows.filter((r) => r.dat).length;
    const min = hueMin === 10 ? 10 : 12;
    const thieu = Math.max(0, min - dat);
    let ketLuan = 'Chưa nhập số liệu';
    if (entered) ketLuan = dat >= min ? 'ĐẠT ĐÔ THỊ LOẠI I' : `THIẾU ${min - dat} TC`;
    return {
      rows,
      ketQua: dat,
      thieu,
      ketLuan,
      entered,
      hueMin: min
    };
  }
  const scores = rows.map((r) => r.score).filter((n) => n != null);
  const tong = scores.reduce((s, n) => s + n, 0);
  const thieu = rows.filter((r) => r.thieu).length;
  let ketLuan = 'Chưa có điểm';
  if (scores.length) {
    ketLuan = tong + 1e-9 >= PASS_DIEM ? 'ĐẠT (>=75đ)' : `THIẾU ${fmt1(PASS_DIEM - tong)}đ`;
  }
  return { rows, ketQua: scores.length ? tong : 0, thieu, ketLuan, entered: rows.filter((r) => r.value != null).length };
}

export function summaryRows(catalog, yearPack) {
  const hueMin = yearPack && yearPack.hueMin === 10 ? 10 : 12;
  const units = (yearPack && yearPack.units) || {};
  return catalog.donVi.map((unit) => {
    const pack = packForUnit(catalog, unit);
    const scored = scoreUnit(pack, units[unit.id] || {}, hueMin);
    return {
      id: unit.id,
      ten: unit.ten,
      nhom: unit.nhom,
      uuTien: !!unit.uuTien,
      pack: unit.pack,
      ketQua: scored.ketQua,
      thieu: scored.thieu,
      ketLuan: scored.ketLuan,
      hue: pack.loai === 'hue'
    };
  });
}

export function summaryTotal(rows) {
  const thieu = rows.reduce((s, r) => s + (Number(r.thieu) || 0), 0);
  const dat = rows.filter((r) => /\bĐẠT\b/i.test(r.ketLuan) || /ĐẠT/.test(r.ketLuan)).length;
  const thieuKl = rows.filter((r) => /THIẾU/.test(r.ketLuan)).length;
  return { thieu, dat, thieuKl, text: `${dat} Đạt / ${thieuKl} Thiếu` };
}

export function emptyYear(nam, hueMin) {
  return { nam, khoa: false, hueMin: hueMin === 10 ? 10 : 12, units: {} };
}

export function parseYearPack(catalog, raw, nam) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = emptyYear(nam, src.hueMin);
  out.khoa = !!src.khoa;
  const units = src.units && typeof src.units === 'object' ? src.units : {};
  for (const unit of catalog.donVi) {
    const pack = catalog.packs[unit.pack];
    const got = units[unit.id];
    if (!got || typeof got !== 'object') continue;
    const ht = {};
    const diem = {};
    const srcHt = got.ht && typeof got.ht === 'object' ? got.ht : {};
    const srcDiem = got.diem && typeof got.diem === 'object' ? got.diem : {};
    for (const spec of pack.tieuChuan) {
      if (srcHt[spec.id] != null && String(srcHt[spec.id]).trim() !== '') {
        const value = parseHienTrang(spec, srcHt[spec.id]);
        if (value == null) {
          const err = new Error(`Hiện trạng không hợp lệ: ${unit.ten} ${spec.id}`);
          err.status = 400;
          throw err;
        }
        ht[spec.id] = value;
      }
      if (pack.loai !== 'hue' && srcDiem[spec.id] != null && String(srcDiem[spec.id]).trim() !== '') {
        const score = parseDiem(spec, srcDiem[spec.id]);
        if (score == null) {
          const err = new Error(`Điểm không hợp lệ: ${unit.ten} ${spec.id}`);
          err.status = 400;
          throw err;
        }
        diem[spec.id] = score;
      }
    }
    if (Object.keys(ht).length || Object.keys(diem).length) out.units[unit.id] = { ht, diem };
  }
  return out;
}

export function parseStore(catalog, raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const yearsIn = src.years && typeof src.years === 'object' ? src.years : {};
  const years = {};
  for (const [key, pack] of Object.entries(yearsIn)) {
    const nam = Number(key);
    if (!Number.isInteger(nam) || nam < 2020 || nam > 2045) continue;
    years[String(nam)] = parseYearPack(catalog, pack, nam);
  }
  return { v: 1, saved: Number(src.saved) || 0, years };
}
