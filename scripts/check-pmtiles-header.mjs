import { PMTiles } from 'pmtiles';
import fs from 'fs';
import path from 'path';

const file = process.argv[2];
const fd = fs.openSync(file, 'r');
const source = {
  getKey: () => file,
  getBytes: async (o, l) => {
    const b = Buffer.alloc(l);
    fs.readSync(fd, b, 0, l, Number(o));
    return { data: b.buffer.slice(b.byteOffset, b.byteOffset + l) };
  }
};
const a = new PMTiles(source);
const h = await a.getHeader();
console.log(JSON.stringify({
  file: path.basename(file),
  minZoom: h.minZoom,
  maxZoom: h.maxZoom,
  minLon: h.minLon,
  minLat: h.minLat,
  maxLon: h.maxLon,
  maxLat: h.maxLat
}, null, 2));
fs.closeSync(fd);
