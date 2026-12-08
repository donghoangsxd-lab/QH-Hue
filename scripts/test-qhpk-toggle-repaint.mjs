// Unit: diff tick đồ án vs pan bbox + debounce gộp nhiều lần bật/tắt thành 1 repaint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  TOGGLE_REPAINT_MS,
  createToggleRepaintScheduler,
  diffSchemeSlugs,
  shouldRepaintForSchemeChange
} from '../public/js/qhpkToggleRepaint.js';

assert.equal(TOGGLE_REPAINT_MS, 200);

{
  const { added, removed } = diffSchemeSlugs(
    ['huong-ho', 'huong-tho', 'kim-long'],
    ['huong-tho', 'kim-long']
  );
  assert.deepEqual(added, []);
  assert.deepEqual(removed, ['huong-ho']);
}

{
  const { added, removed } = diffSchemeSlugs(
    ['kim-long'],
    ['kim-long', 'huong-ho', 'huong-tho']
  );
  assert.deepEqual(added.sort(), ['huong-ho', 'huong-tho']);
  assert.deepEqual(removed, []);
}

{
  const { added, removed } = diffSchemeSlugs(['a', 'b'], ['a', 'b']);
  assert.deepEqual(added, []);
  assert.deepEqual(removed, []);
}

// Pan-only: danh sách want đổi (bbox) nhưng visibilitySig không đổi → không tô lại.
assert.equal(
  shouldRepaintForSchemeChange({
    visibilityChanged: false,
    added: [],
    removed: ['huong-ho']
  }),
  false
);
assert.equal(
  shouldRepaintForSchemeChange({
    visibilityChanged: false,
    added: ['phu-bai'],
    removed: []
  }),
  false
);

// Tick/ẩn: visibility đổi + có slug thêm/bớt → tô lại.
assert.equal(
  shouldRepaintForSchemeChange({
    visibilityChanged: true,
    added: [],
    removed: ['huong-ho', 'huong-tho']
  }),
  true
);
assert.equal(
  shouldRepaintForSchemeChange({
    visibilityChanged: true,
    added: ['huong-ho'],
    removed: []
  }),
  true
);
assert.equal(
  shouldRepaintForSchemeChange({
    visibilityChanged: true,
    added: [],
    removed: []
  }),
  false
);

// 3 lần bật/tắt trong cửa sổ debounce → đúng 1 repaint, union đủ slug.
{
  const fires = [];
  let t = 0;
  const timers = new Map();
  let nextId = 1;
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => {
    const id = nextId++;
    timers.set(id, { fn, at: t + Number(ms) });
    return id;
  };
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  try {
    const sched = createToggleRepaintScheduler({
      delay: 200,
      now: () => t,
      repaint: (union) => fires.push(union.slice().sort())
    });
    sched.schedule(['huong-ho']);
    t = 50;
    sched.schedule(['huong-tho']);
    t = 120;
    sched.schedule(['kim-long', 'huong-ho']);
    assert.equal(fires.length, 0, 'chưa hết cửa sổ debounce');
    assert.deepEqual(sched.pendingSlugs().sort(), ['huong-ho', 'huong-tho', 'kim-long']);
    t = 320;
    for (const job of [...timers.values()]) {
      if (job.at <= t) job.fn();
    }
    assert.equal(fires.length, 1, '3 toggle → đúng 1 repaint');
    assert.deepEqual(fires[0], ['huong-ho', 'huong-tho', 'kim-long']);
    assert.equal(sched.stats().fireCount, 1);
    assert.deepEqual(sched.pendingSlugs(), []);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
}

// syncMap vẫn giữ hành vi pan không bump paintGen / không _removeAllTiles.
{
  const layerJs = fs.readFileSync('public/js/qhpkTileLayer.js', 'utf8');
  assert.match(layerJs, /qhpkToggleRepaint/);
  assert.match(layerJs, /shouldRepaintForSchemeChange/);
  assert.match(layerJs, /visibilitySig/);
  assert.match(layerJs, /repaintTilesForSlugs/);
  assert.match(layerJs, /ensureToggleScheduler/);
  // Không tô lại toàn lưới khi chỉ đổi signature (pan).
  assert.match(layerJs, /không bump paintGen/);
  assert.doesNotMatch(
    layerJs,
    /else if \(layer\._schemeSig !== sig\) \{[\s\S]{0,200}layer\._paintGen = \(layer\._paintGen \|\| 0\) \+ 1/
  );
  assert.doesNotMatch(
    layerJs,
    /else if \(layer\._schemeSig !== sig\) \{[\s\S]{0,400}layer\.redraw\(\)/
  );
}

console.log('test-qhpk-toggle-repaint: ok');
