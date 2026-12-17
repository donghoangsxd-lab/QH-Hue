// Tab «Hiện trạng» của bảng phân tích vùng đo / phác thảo: thửa đất địa chính 2016 (PMTiles lớp thuadat, z16)
// cắt với hình đo, gộp diện tích theo mã loại đất hiện trạng (thuộc tính l). Màu trơn theo bảng màu hiện trạng, không hatch.
import { analyzeParcelZones, parcelZonesHtml, planPlace } from './planLandStats.js';

/** Các ô tile z16 phủ khung bao [w, s, e, n]; nới mép một chút để lấy cả thửa chạm mép. */
export function tilesForBox(box, z = 16, pad = 1e-6) {
  const n = 2 ** z;
  const tx = (lng) => Math.floor(((lng + 180) / 360) * n);
  const ty = (lat) => {
    const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  };
  const x0 = Math.max(0, tx(box[0] - pad));
  const x1 = Math.min(n - 1, tx(box[2] + pad));
  const y0 = Math.max(0, ty(box[3] + pad));
  const y1 = Math.min(n - 1, ty(box[1] - pad));
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
  return out;
}

export const cadastreLandCode = (l) => (String(l || '').toUpperCase().match(/[A-Z]{3}/) || [''])[0];

/**
 * pieces: [{ id, code, geometry }] — mỗi mảnh thửa (thửa vắt nhiều tile có nhiều mảnh cùng id), đã đổi sang lng/lat.
 * Gộp mảnh cùng thửa rồi cắt với hình đo bằng analyzeParcelZones (cắt lần lượt, phần chồng do thửa trước giữ).
 * → { res, parcels } với parcels = số thửa có phần giao > 0.
 */
export async function hienTrangResult(geometry, pieces, landInfo) {
  const byId = new Map();
  (pieces || []).forEach((p, i) => {
    if (!p || !p.geometry) return;
    const id = p.id != null && p.id !== '' ? String(p.id) : 'piece:' + i;
    if (!byId.has(id)) byId.set(id, { id, code: p.code || '', polys: [] });
    const g = p.geometry;
    if (g.type === 'Polygon') byId.get(id).polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') byId.get(id).polys.push(...g.coordinates);
  });
  const turf = globalThis.turf;
  const feats = [...byId.values()].map((p) => {
    let geometry = { type: 'MultiPolygon', coordinates: p.polys };
    // Tile thửa có đệm 64/4096 nên mảnh cùng thửa ở tile kề chồng lên nhau: hợp nhất để không tính trùng diện tích.
    if (p.polys.length > 1 && turf && typeof turf.union === 'function') {
      try {
        let acc = turf.polygon(p.polys[0]);
        for (let i = 1; i < p.polys.length; i++) {
          const next = turf.polygon(p.polys[i]);
          acc = (turf.union.length >= 2 ? turf.union(acc, next) : turf.union(turf.featureCollection([acc, next]))) || acc;
        }
        const g = acc && (acc.geometry || acc);
        if (g && g.type === 'Polygon') geometry = { type: 'MultiPolygon', coordinates: [g.coordinates] };
        else if (g && g.type === 'MultiPolygon') geometry = g;
      } catch { /* giữ các mảnh */ }
    }
    return { type: 'Feature', properties: { id: p.id, code: p.code }, geometry };
  });
  const res = await analyzeParcelZones(geometry, feats, (f) => {
    const info = landInfo(f.properties.code);
    return { label: info.label, color: info.color, key: '', name: info.label, sub: f.properties.code || '', desc: '', file: '', parcelId: f.properties.id };
  });
  const parcels = new Set((res.parts || []).map((p) => p.parcelId)).size;
  return { res, parcels };
}

export function hienTrangHtml(res, parcels, place = 'measure') {
  const w = planPlace(place);
  const view = { ...res, parts: (res.parts || []).map((p) => ({ ...p })) };
  const html = parcelZonesHtml(view, 0, {
    title: 'Thông tin quy hoạch:',
    unit: 'thửa',
    cover: 'Có thửa địa chính',
    none: 'Đất khác',
    empty: w.it + ' không có thửa đất địa chính.',
    partsHead: 'Loại đất hiện trạng',
    place,
    compact: place !== 'measure'
  });
  // Số thửa (không phải số mảnh): thay số đếm trên dòng «Có thửa địa chính».
  return html.replace(/(· )[\d.,]+ thửa/, '$1' + parcels.toLocaleString('vi-VN') + ' thửa');
}
