import { readFileSync } from 'fs';
import { zoomToFitBox, ZOOM_WINDOW_MIN_PX } from '../public/js/zoomWindow.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(ZOOM_WINDOW_MIN_PX === 8, 'ngưỡng khung');
assert(zoomToFitBox({ x: 0, y: 600 }, { x: 10, y: 10 }, 0, 22) == null, 'rộng 0');
assert(zoomToFitBox({ x: 800, y: 600 }, { x: 0, y: 10 }, 0, 22) == null, 'span 0');

const z16 = 65536;
const exact = zoomToFitBox(
  { x: 800, y: 600 },
  { x: 800 / z16, y: 600 / z16 },
  7,
  22
);
assert(Math.abs(exact - 16) < 1e-9, `vừa cấp 16, ra ${exact}`);

const wide = zoomToFitBox(
  { x: 800, y: 600 },
  { x: 1600 / z16, y: 600 / z16 },
  7,
  22
);
assert(Math.abs(wide - 15) < 1e-9, `trục ngang chặn, ra ${wide}`);

const capped = zoomToFitBox({ x: 800, y: 600 }, { x: 800 / z16, y: 600 / z16 }, 7, 14);
assert(capped === 14, 'kẹp max');

const floor = zoomToFitBox({ x: 100, y: 100 }, { x: 100 * 8, y: 100 * 8 }, 7, 22);
assert(floor === 7, `kẹp min, ra ${floor}`);

const src = readFileSync(new URL('../public/js/zoomWindow.js', import.meta.url), 'utf8');
assert(src.includes('zoomSnap = 0'), 'chưa bỏ làm tròn khi đặt khung');
assert(src.includes('setNotchZoomBlocked'), 'chưa khóa nấc chuột khi kéo khung');
assert(src.includes("announceTool('zoom-window')"), 'chưa nhường công cụ khác');

console.log('zoom window ok');
