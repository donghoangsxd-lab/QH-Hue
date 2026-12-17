/**
 * Đọc unique lot features từ PMTiles lớp gộp MapLibre (properties đầy đủ + geometry).
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { PMTiles } from 'pmtiles';
import { unionFragmentsSafe } from './union-fragments.mjs';
import { union } from '@turf/union';
import { featureCollection } from '@turf/helpers';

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
 * @param {string} file
 * @param {{ layerName?: string }} [opts]
 */
export async function readMergedLotFeatures(file, opts = {}) {
  const layerName = opts.layerName || 'lots';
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
          const rawId = p.id != null ? String(p.id) : (p.i != null ? String(p.i) : '');
          if (!rawId) continue;
          let geom = null;
          try {
            geom = feat.toGeoJSON(x, y, z).geometry;
          } catch {
            geom = null;
          }
          if (!byId.has(rawId)) {
            byId.set(rawId, {
              type: 'Feature',
              properties: { ...p },
              geometry: geom,
              _frags: geom ? [geom] : []
            });
            continue;
          }
          if (geom) byId.get(rawId)._frags.push(geom);
        }
      }
    }

    const features = [];
    for (const row of byId.values()) {
      const frags = row._frags || [];
      delete row._frags;
      if (frags.length > 1) {
        // Khong bao gio bo manh: sua hinh roi union; van loi thi giu TAT CA manh (MultiPolygon) + canh bao.
        const u = unionFragmentsSafe(frags, String(row.properties?.id ?? row.rawId ?? ''));
        if (u.geometry) row.geometry = u.geometry;
      }
      features.push(row);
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
      unique: features.length,
      features
    };
  } finally {
    fs.closeSync(fd);
  }
}
