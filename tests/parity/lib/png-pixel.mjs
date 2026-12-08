/** Đọc pixel RGBA từ buffer PNG (screenshot Playwright) — không thêm dependency. */
import zlib from 'node:zlib';

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(filter, cur, prev, bpp) {
  const out = Buffer.alloc(cur.length);
  for (let i = 0; i < cur.length; i++) {
    const x = cur[i];
    const a = i >= bpp ? out[i - bpp] : 0;
    const b = prev ? prev[i] : 0;
    const c = prev && i >= bpp ? prev[i - bpp] : 0;
    let v;
    switch (filter) {
      case 0: v = x; break;
      case 1: v = (x + a) & 255; break;
      case 2: v = (x + b) & 255; break;
      case 3: v = (x + ((a + b) >> 1)) & 255; break;
      case 4: v = (x + paeth(a, b, c)) & 255; break;
      default: throw new Error(`PNG filter ${filter}`);
    }
    out[i] = v;
  }
  return out;
}

export function readPngPixels(pngBuf) {
  if (pngBuf[0] !== 0x89) throw new Error('not png');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idats = [];
  while (offset < pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.toString('ascii', offset + 4, offset + 8);
    const data = pngBuf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idats.push(data);
    } else if (type === 'IEND') break;
    offset += 12 + len;
  }
  if (!(width && height)) throw new Error('no IHDR');
  if (bitDepth !== 8) throw new Error(`bitDepth ${bitDepth}`);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : 0;
  if (!bpp) throw new Error(`colorType ${colorType}`);
  const inflated = zlib.inflateSync(Buffer.concat(idats));
  const stride = width * bpp;
  const rows = [];
  let p = 0;
  let prev = null;
  for (let y = 0; y < height; y++) {
    const filter = inflated[p++];
    const cur = inflated.subarray(p, p + stride);
    p += stride;
    const row = unfilter(filter, cur, prev, bpp);
    rows.push(row);
    prev = row;
  }
  return { width, height, bpp, colorType, rows };
}

export function centerPixelHex(pngBuf) {
  const { width, height, bpp, rows } = readPngPixels(pngBuf);
  const x = Math.floor(width / 2);
  const y = Math.floor(height / 2);
  const row = rows[y];
  const i = x * bpp;
  const r = row[i];
  const g = row[i + 1];
  const b = bpp >= 3 ? row[i + 2] : r;
  const a = bpp === 4 ? row[i + 3] : 255;
  const h = (n) => n.toString(16).padStart(2, '0');
  return { hex: `#${h(r)}${h(g)}${h(b)}`, rgba: [r, g, b, a], width, height };
}
