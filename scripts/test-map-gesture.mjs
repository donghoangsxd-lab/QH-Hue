import { readFileSync } from 'fs';
import {
  createMapGesture, MAP_DRAG_MOUSE_PX, MAP_DRAG_TOUCH_PX
} from '../public/js/mapGesture.js';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(MAP_DRAG_MOUSE_PX === 5, 'ngưỡng chuột');
assert(MAP_DRAG_TOUCH_PX === 10, 'ngưỡng cảm ứng');

const g = createMapGesture();
const down = (extra) => g.pointerDown({ x: 0, y: 0, time: 1000, onMap: true, ...extra });

down();
g.pointerUp();
assert(g.isDragClick() === false, 'click đứng yên');
assert(g.downAt() === 1000, 'ghi thời điểm pointerdown');

down();
g.pointerMove({ x: 5, y: 0 });
g.pointerUp();
assert(g.isDragClick() === false, 'đúng 5 px vẫn là click');

down();
g.pointerMove({ x: 6, y: 0 });
g.pointerUp();
assert(g.isDragClick() === true, 'chuột hơn 5 px là kéo');

down({ pointerType: 'touch' });
g.pointerMove({ x: 10, y: 0 });
g.pointerUp();
assert(g.isDragClick() === false, 'cảm ứng đúng 10 px vẫn là chạm');

down({ pointerType: 'touch' });
g.pointerMove({ x: 11, y: 0 });
g.pointerUp();
assert(g.isDragClick() === true, 'cảm ứng hơn 10 px là kéo');

down();
g.noteDragStart();
g.pointerUp();
assert(g.isDragClick() === true, 'dragstart khi đang giữ');

down();
g.noteMoveStart();
g.pointerUp();
assert(g.isDragClick() === true, 'movestart khi đang giữ');

g.pointerUp();
g.noteMoveStart();
assert(g.isDragClick() === true, 'movestart sau khi nhả không xóa cờ kéo vừa rồi');
down();
assert(g.isDragClick() === false, 'pointerdown mới xóa cờ kéo');
g.pointerUp();
assert(g.isDragClick() === false, 'click sau kéo vẫn ăn');

down();
g.pointerUp();
g.noteMoveStart();
assert(g.isDragClick() === false, 'flyTo / double-click zoom không nuốt click');

down({ button: 2 });
g.pointerMove({ x: 40, y: 0 });
g.pointerUp();
assert(g.isDragClick() === false, 'chuột phải không thành kéo');

down();
g.pointerMove({ x: 20, y: 0 });
g.pointerDown({ x: 20, y: 0, isPrimary: false, pointerType: 'touch', pointerId: 2 });
assert(g.isDragClick() === true, 'ngón thứ hai không xóa cờ kéo');

down({ onMap: false });
g.pointerMove({ x: 30, y: 0 });
g.pointerUp();
assert(g.isDragClick() === false, 'kéo ngoài bản đồ không tính');

const src = (name) => readFileSync(new URL(`../public/js/${name}`, import.meta.url), 'utf8');
assert(src('mapEngine.js').includes('bindMapGesture(map)'), 'bản đồ chính chưa gắn');
assert(src('planMap.js').includes('bindMapGesture(planMap)'), 'bản đồ quy hoạch chưa gắn');
assert(src('planMap.js').includes('isMapDragClick()'), 'passToolClick chưa thoát khi kéo');
assert(src('app.js').includes('if (isMapDragClick()) return;'), 'click bản đồ chưa thoát khi kéo');
assert(src('qhpkTileLayer.js').includes('isMapDragClick()'), 'canvas QHPK chưa thoát khi kéo');
assert(src('qhc2045Layer.js').includes('isMapDragClick()'), 'qhcClick chưa thoát khi kéo');
assert(src('mapGesture.js').includes('stopImmediatePropagation'), 'thiếu chặn click capture sau kéo');
const shellV = /export const SHELL_V = '([^']+)'/.exec(src('gbaVersion.js'))?.[1];
assert(shellV, 'SHELL_V');
console.log('map gesture ok');
