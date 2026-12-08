/** Đọc điểm hạ tầng từ fixture hoặc GeoJSON GCS (infrastructure_hue.json). */
import fs from 'node:fs';
import { isApproved } from './qcvn-radii.mjs';

export function loadFacilitiesFromFile(p) {
  const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
  return normalizeFacilities(raw);
}

export function normalizeFacilities(raw) {
  let list;
  if (Array.isArray(raw.features)) {
    list = raw.features.map(f => {
      const p = f.properties || {};
      const c = f.geometry && f.geometry.coordinates;
      return {
        id: p.ID_DoiTuong || p.id,
        name: p.Ten_CongTrinh || p.name,
        type: p.Tab || p.type,
        ward: p.Ten_XaPhuong || p.ward,
        status: p.TrangThai ?? p.status,
        size: Number(p.QuyMo_HT) || Number(p.QuyMo_QH) || Number(p.size) || 0,
        nhomHaTang: p.Nhom_HaTang || p.nhomHaTang,
        lat: c ? c[1] : p.lat,
        lng: c ? c[0] : p.lng
      };
    });
  } else {
    list = raw.items || raw;
  }
  return (list || []).filter(it =>
    isApproved(it.status)
    && Number.isFinite(Number(it.lat))
    && Number.isFinite(Number(it.lng))
  ).map(it => ({ ...it, lat: Number(it.lat), lng: Number(it.lng) }));
}

export async function fetchFacilitiesFromGcs(cachePath) {
  const url = 'https://storage.googleapis.com/hue-infra-data-us/infrastructure_hue.json';
  if (cachePath && fs.existsSync(cachePath) && fs.statSync(cachePath).size > 1000) {
    return loadFacilitiesFromFile(cachePath);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`infrastructure_hue.json HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (cachePath) {
    fs.mkdirSync(pathDir(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, buf);
  }
  return normalizeFacilities(JSON.parse(buf.toString('utf8')));
}

function pathDir(p) {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
  return i >= 0 ? p.slice(0, i) : '.';
}
