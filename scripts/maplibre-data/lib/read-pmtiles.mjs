import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PMTiles } from 'pmtiles';

const require = createRequire(import.meta.url);
const { VectorTile } = require('@mapbox/vector-tile');
const pbfMod = require('pbf');
const Pbf = pbfMod.default || pbfMod;

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

function openArchive(file) {
  const fd = fs.openSync(file, 'r');
  const source = {
    getKey: () => file,
    getBytes: async (offset, length) => {
      const buf = Buffer.alloc(length);
      fs.readSync(fd, buf, 0, length, Number(offset));
      return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
    }
  };
  return { fd, archive: new PMTiles(source) };
}

/**
 * Đọc thuộc tính unique theo `i` ở maxZoom (không giữ geometry MVT).
 * Dùng khi chỉ còn PMTiles — docs pipeline ghi rõ hạn chế (geometry đã clip/simplify).
 */
export async function readPmtilesAttrs(file, { layerName = 'lots', withGeometry = false } = {}) {
  const { fd, archive } = openArchive(file);
  try {
    const h = await archive.getHeader();
    const z = h.maxZoom;
    const x0 = lon2x(h.minLon, z);
    const x1 = lon2x(h.maxLon, z);
    const y0 = lat2y(h.maxLat, z);
    const y1 = lat2y(h.minLat, z);
    const byId = new Map();
    let tiles = 0;
    let featureHits = 0;
    const propKeys = new Set();

    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        const t = await archive.getZxy(z, x, y);
        if (!t || !t.data) continue;
        tiles += 1;
        const layers = new VectorTile(new Pbf(new Uint8Array(t.data))).layers;
        const layer = layers[layerName] || layers[Object.keys(layers)[0]];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i += 1) {
          featureHits += 1;
          const feat = layer.feature(i);
          const p = feat.properties || {};
          Object.keys(p).forEach((k) => propKeys.add(k));
          const rawId = p.i != null ? String(p.i) : (p.id != null ? String(p.id) : '');
          if (!rawId) continue;
          if (byId.has(rawId)) continue;
          const row = {
            rawId,
            layer: p.l != null ? String(p.l) : '',
            name: p.n != null ? String(p.n) : '',
            kind: p.k != null ? String(p.k) : '',
            phase: p.ph != null ? String(p.ph) : '',
            tone: p.c != null ? String(p.c) : '',
            gap: p.g != null ? String(p.g) : '',
            slugHint: p.s != null ? String(p.s) : ''
          };
          if (withGeometry) {
            try {
              row.geometry = feat.toGeoJSON(x, y, z);
            } catch {
              row.geometry = null;
            }
          }
          byId.set(rawId, row);
        }
      }
    }

    return {
      header: {
        minZoom: h.minZoom,
        maxZoom: h.maxZoom,
        minLon: h.minLon,
        minLat: h.minLat,
        maxLon: h.maxLon,
        maxLat: h.maxLat
      },
      tiles,
      featureHits,
      unique: byId.size,
      propKeys: [...propKeys].sort(),
      features: [...byId.values()]
    };
  } finally {
    fs.closeSync(fd);
  }
}

/** Chỉ header + ước lượng — nhanh cho inventory. */
export async function readPmtilesHeader(file) {
  const { fd, archive } = openArchive(file);
  try {
    const h = await archive.getHeader();
    return {
      minZoom: h.minZoom,
      maxZoom: h.maxZoom,
      minLon: h.minLon,
      minLat: h.minLat,
      maxLon: h.maxLon,
      maxLat: h.maxLat,
      tileBytes: Number(h.tileDataBytes || 0) || null
    };
  } finally {
    fs.closeSync(fd);
  }
}
