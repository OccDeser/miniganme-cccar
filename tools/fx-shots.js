// 画面样张（真实物理数据）：粒子水、装置和球、机关事件特效。场景是真的 session（真的 @box2d 粒子水、真的装置刚体），
// 只截世界画面（js/game/world-view.js，不带界面），四个主题各画一遍。改水、装置、特效的画法一定要跑这个看图。
//   npx tsx tools/fx-shots.js water   [--out 目录] [--only 场景,...]   粒子水：静水、涉水、落水溅起、喷淋雨、车里接的水、整关 2-2
//   npx tsx tools/fx-shots.js gadgets [--out 目录]                     六种装置和球，在它们起作用的时刻
//   npx tsx tools/fx-shots.js props   [--out 目录]                     机关事件特效（wv.propEvent），每种事件几帧
//   npx tsx tools/fx-shots.js bench                                    量粒子水画一帧要多久（真实粒子，屏幕里约 900 个）
// 默认输出到 shots/fx/。每个场景一张图：四个主题横排（c1 黎明、c2 阴天、c3 黄昏、c4 夜雨）。
const fs = require('fs');
const path = require('path');
const { harness, preload } = require('./ui-test.js');
const { createCanvas } = require('@napi-rs/canvas');

const D = 2;                                   // 设备像素比
const RECT = { x: 0, y: 0, w: 375, h: 600 };    // 比赛画面（812 高的屏）
const THEMES = ['c1', 'c2', 'c3', 'c4'];
const car = (rear, body, front) => ({ rear, body, front });

let G = null;
function game() {
  if (G) return G;
  const T = harness({ H: 812, dpr: D, out: path.join('shots', 'fx') });
  T.toScene('title', 2000);
  return (G = T.G);
}
const seeded = n => { const { mulberry32 } = require('../js/core/rng.js'); Math.random = mulberry32(n * 7919 + 1); };

// 建一局：sc = { segs | level, picks, props, gadgets }；返回 { s, wv, step(n), events }
function start(sc) {
  game();   // harness 会清掉 js/ 的模块缓存：先建好它，下面取到的才是同一份模块
  const { createSession } = require('../js/core/session.js');
  const { createWorldView } = require('../js/game/world-view.js');
  const LEVELS = require('../js/core/levels.js');
  seeded(sc.seed || 1);
  let def;
  if (sc.level) def = JSON.parse(JSON.stringify(LEVELS.find(l => l.id === sc.level)));
  else def = { name: 'fx', start: sc.picks, items: {}, gadgets: sc.gadgets || {}, targetTime: 99, targetRain: 99, timeLimit: 999, segments: JSON.parse(JSON.stringify(sc.segs)), props: sc.props || [] };
  def.chapter = 0;
  const s = createSession(def, sc.picks || def.start, { seed: 1 });
  const wv = (sc.makeView || createWorldView)(game());   // sc.makeView：换一个 world-view 来比（工具用）
  const R = { run: 0, events: [] };
  R.s = s; R.wv = wv;
  R.step = n => {
    for (let i = 0; i < n; i++) {
      wv.update(s, 1 / 60, RECT);
      s.update(1 / 60, wv.view());
      for (const e of s.events.splice(0)) { R.events.push(e); if (e.type === 'prop' && wv.propEvent) wv.propEvent(e.prop); }
      R.run += 1 / 60;
      if (sc.each) sc.each(R);
    }
  };
  return R;
}
// 画一帧世界（主题 th），返回画布（375×600 逻辑像素 × D）
function frame(R, th) {
  const c = createCanvas(RECT.w * D, RECT.h * D), ctx = c.getContext('2d');
  ctx.setTransform(D, 0, 0, D, 0, 0);
  R.s.def.chapter = THEMES.indexOf(th);
  R.wv.draw(ctx, R.s);
  return c;
}
// 几张图横排（gap 像素），可选每张下面一行字
function sheet(tiles, labels, scale) {
  scale = scale || 1;
  const w = Math.round(tiles[0].width * scale), h = Math.round(tiles[0].height * scale), gap = 8, lh = labels ? 28 : 0;
  const out = createCanvas((w + gap) * tiles.length - gap, h + lh), x = out.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, out.width, out.height);
  tiles.forEach((t, i) => {
    x.drawImage(t, i * (w + gap), 0, w, h);
    if (labels) { x.fillStyle = '#fff'; x.font = '18px sans-serif'; x.fillText(labels[i], i * (w + gap) + 6, h + 20); }
  });
  return out;
}
// 几张图排成 cols 列的网格，每张下面一行字
function grid(tiles, labels, cols) {
  const w = tiles[0].width, h = tiles[0].height, gap = 8, lh = 28, rows = Math.ceil(tiles.length / cols);
  const out = createCanvas((w + gap) * cols - gap, (h + lh + gap) * rows - gap), x = out.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, out.width, out.height);
  tiles.forEach((t, i) => {
    const X = (i % cols) * (w + gap), Y = Math.floor(i / cols) * (h + lh + gap);
    x.drawImage(t, X, Y);
    x.fillStyle = '#fff'; x.font = '20px sans-serif'; x.fillText(labels[i], X + 6, Y + h + 21);
  });
  return out;
}
// 截一块（逻辑像素的矩形）
function crop(c, r) {
  const out = createCanvas(r.w * D, r.h * D);
  out.getContext('2d').drawImage(c, r.x * D, r.y * D, r.w * D, r.h * D, 0, 0, r.w * D, r.h * D);
  return out;
}
const save = (out, name, c) => { const f = path.join(out, name + '.png'); fs.writeFileSync(f, c.toBuffer('image/png')); console.log('→ ' + f); return f; };
const X = R => R.s.phys.car.body.b.GetPosition().x;
const until = (R, cond, max) => { let n = 0; while (!cond() && n++ < (max || 3600)) R.step(1); return cond(); };

// 把车摆到 (x, 轮轴高 wy)，关掉马达（落水、水箱）
function place(R, x, wy, motor) {
  const C = require('../js/core/config.js'), car = R.s.phys.car;
  for (const [p, dx] of [[car.body, 0], [car.front, C.AXLE_X], [car.rear, -C.AXLE_X]]) {
    p.b.SetTransformXY(x + dx, p === car.body ? wy - car.body.shape.axleY : wy, 0);
    p.b.SetLinearVelocity({ x: 0, y: 0 }); p.b.SetAngularVelocity(0); p.b.SetAwake(true);
  }
  if (!motor) for (const w of [car.front, car.rear]) w.joint.EnableMotor(false);
}

// ---------------------------------------------------------------- 粒子水
const POOL = [{ t: 'flat', len: 12 }, { t: 'water', w: 22, d: 2.4 }, { t: 'flat', len: 30 }];
const WATER = {
  // 静水：车停在池底（关了马达），水静了 4 秒
  still: { segs: POOL, picks: car('cross', 'box', 'cross'), go(R) { R.step(5); const p = R.s.terrain.pools[0]; place(R, (p.x0 + p.x1) / 2 - 3, p.bottom + 0.9, false); R.step(240); } },
  // 涉水：方箱车 + 桨轮在池子中间划
  wade: { segs: POOL, picks: car('paddle', 'box', 'paddle'), go(R) { until(R, () => X(R) > 19, 60 * 30); } },
  // 落水：车从水面上 2.5 米掉进去，砸到水面 0.2 秒后
  drop: { segs: POOL, picks: car('paddle', 'box', 'paddle'), go(R) { R.step(5); place(R, 6, 1.2, false); R.step(150); const p = R.s.terrain.pools[0]; place(R, (p.x0 + p.x1) / 2, p.level + 2.5, false); until(R, () => R.s.phys.car.body.b.GetPosition().y < p.level + 0.2, 120); R.step(12); } },
  // 喷淋雨：凹形车身接雨
  rain: { segs: [{ t: 'flat', len: 6 }, { t: 'flat', len: 30, rain: true }, { t: 'flat', len: 20 }], picks: car('cross', 'cup', 'cross'), go(R) { until(R, () => X(R) > 15, 60 * 20); } },
  // 车里的水：杯形车身倒满八成，在平地上跑
  cup: { segs: [{ t: 'flat', len: 60 }], picks: car('paddle', 'cup', 'paddle'), go(R) { R.step(5); R.s.phys.pour(0.85); R.step(200); } },
  // 深水池（30 米宽、6.5 米深）：屏幕里九百来个粒子，量耗时用
  deep: { segs: [{ t: 'flat', len: 12 }, { t: 'water', w: 30, d: 6.5 }, { t: 'flat', len: 30 }], picks: car('paddle', 'box', 'paddle'), go(R) { R.step(5); const p = R.s.terrain.pools[0]; place(R, p.x0 + 12, p.level + 0.3, true); R.step(150); } },
  // 整关 2-2（两个 2.6 米深的池子 + 雨）：车在第一个池子里
  'level-2-2': { level: '2-2', picks: car('paddle', 'box', 'paddle'), go(R) { until(R, () => X(R) > 18, 60 * 40); } },
};

function shootWater(out, only) {
  const names = only.length ? only : Object.keys(WATER);
  for (const n of names) {
    const sc = WATER[n];
    if (!sc) { console.error('没有这个场景：' + n); continue; }
    const R = start(sc);
    sc.go(R);
    const tiles = THEMES.map(th => frame(R, th));
    save(out, 'water-' + n, sheet(tiles, THEMES.map(t => t + ' ' + n + ' 粒子 ' + R.s.fluid().count)));
    // 车附近放大一块（看水面线、水滴）
    const cx = R.wv.sx(X(R)), cy = R.wv.sy(R.s.phys.car.body.b.GetPosition().y);
    const r = { x: Math.max(0, Math.min(RECT.w - 220, cx - 110)), y: Math.max(0, Math.min(RECT.h - 220, cy - 110)), w: 220, h: 220 };
    save(out, 'water-' + n + '-zoom', sheet(tiles.map(t => crop(t, r))));
  }
}

// ---------------------------------------------------------------- 粒子水的耗时
function bench() {
  game();
  const wvMod = require('../js/game/water-view.js');
  const rows = [];
  for (const n of ['wade', 'level-2-2', 'rain', 'drop', 'deep']) {
    const sc = WATER[n], R = start(sc);
    sc.go(R);
    // 包一层计时：prepare（分类）+ drawWater（画）都算上；prof 拿各步的分项
    const origP = wvMod.prepare, origD = wvMod.drawWater;
    let ms = 0, frames = 0, prof = {};
    const timed = fn => function () { const t0 = process.hrtime.bigint(); const r = fn.apply(this, arguments); ms += Number(process.hrtime.bigint() - t0) / 1e6; return r; };
    wvMod.prepare = timed(origP);
    wvMod.drawWater = timed(function (ctx, cam, pos, count, radius, opt) { opt.prof = prof; return origD.apply(this, arguments); });
    const c = createCanvas(RECT.w * D, RECT.h * D), ctx = c.getContext('2d');
    let total = 0;
    const draw = () => { ctx.setTransform(D, 0, 0, D, 0, 0); const t0 = process.hrtime.bigint(); R.wv.draw(ctx, R.s); total += Number(process.hrtime.bigint() - t0) / 1e6; };
    for (const th of THEMES) { R.s.def.chapter = THEMES.indexOf(th); for (let i = 0; i < 5; i++) draw(); }
    ms = 0; total = 0; prof = {};
    const N = 60;
    for (let i = 0; i < N; i++) { R.s.def.chapter = i % 4; draw(); frames++; }
    wvMod.prepare = origP; wvMod.drawWater = origD;
    // 屏幕里的粒子数
    const f = R.s.fluid(), v = R.wv.view();
    let vis = 0;
    for (let i = 0; i < f.count; i++) { const x = f.pos[2 * i], y = f.pos[2 * i + 1]; if (x > v.x0 - 0.5 && x < v.x1 + 0.5 && R.wv.sy(y) > -10 && R.wv.sy(y) < RECT.h + 10) vis++; }
    const parts = Object.keys(prof).map(k2 => k2 + ' ' + (prof[k2] / frames).toFixed(2)).join('，');
    rows.push([n, f.count, vis, ms / frames, total / frames, parts]);
  }
  console.log('粒子水画一帧（prepare + drawWater，375×600，dpr ' + D + '，' + (process.execArgv.includes('--jitless') ? '无 JIT' : '有 JIT') + '；整帧 = world-view.draw 全部）：');
  for (const [n, cnt, vis, ms, tot, parts] of rows) console.log('  ' + n.padEnd(10) + ' 粒子 ' + String(cnt).padStart(4) + '，屏幕里 ' + String(vis).padStart(4) + '  水 ' + ms.toFixed(2) + ' ms  整帧 ' + tot.toFixed(2) + ' ms   （' + parts + '）');
}

// ---------------------------------------------------------------- 装置和球
const FLAT = [{ t: 'flat', len: 80 }];
const GADGETS = {
  jump: { segs: FLAT, picks: car('cross', 'box', 'cross'), at: 0.18, use: 'jump' },
  float: { segs: POOL, picks: car('cross', 'box', 'cross'), at: 4.5, use: 'float', go(R) { until(R, () => X(R) > 11.5, 60 * 10); } },
  steady: { segs: FLAT, picks: car('cross', 'wave', 'cross'), at: 1.0, use: 'steady' },
  fly: { segs: FLAT, picks: car('cross', 'box', 'cross'), at: 1.1, use: 'fly' },
  dash: { segs: FLAT, picks: car('cross', 'box', 'cross'), at: 1.2, use: 'dash' },
  grow: { segs: FLAT, picks: car('cross', 'box', 'cross'), at: 1.6, use: 'grow' },
  ball: { segs: [{ t: 'flat', len: 10 }, { t: 'hills', len: 30, amp: 0.6, n: 3 }, { t: 'flat', len: 30 }], picks: car('cross', 'box', 'cross'), at: 2.0, use: 'ball' },
};
function shootGadgets(out, only) {
  const names = only.length ? only : Object.keys(GADGETS), all = [];
  for (const n of names) {
    const sc = GADGETS[n];
    const R = start(sc);
    if (sc.go) sc.go(R); else R.step(60);
    R.s.phys.useEffect(sc.use);
    R.step(Math.round(sc.at * 60));
    const tiles = THEMES.map(th => frame(R, th));
    save(out, 'gadget-' + n, sheet(tiles, THEMES.map(t => t + ' ' + n)));
    const cx = R.wv.sx(X(R)), cy = R.wv.sy(R.s.phys.car.body.b.GetPosition().y);
    const r = { x: Math.max(0, Math.min(RECT.w - 250, cx - 125)), y: Math.max(0, Math.min(RECT.h - 250, cy - 135)), w: 250, h: 250 };
    all.push(crop(tiles[n === 'float' ? 1 : n === 'ball' ? 2 : 0], r));
  }
  // 总图：每种装置车附近一块
  if (all.length > 1) save(out, 'gadgets', grid(all, names, 4));
}

// ---------------------------------------------------------------- 机关事件特效
// 一段路上摆几个机关，事件用 wv.propEvent 直接发（位置从 phys.props() 里按 id 找）；每种事件拍 4 帧（0.05、0.2、0.4、0.7 秒）
const PROP_SCENE = {
  segs: [{ t: 'flat', len: 14 }, { t: 'pit', w: 5, d: 2.2 }, { t: 'flat', len: 12 }, { t: 'water', w: 26, d: 2.6, slope: 1 }, { t: 'flat', len: 80 }],
  picks: car('cross', 'box', 'cross'),
  props: [
    { type: 'weighbridge', id: 'wb', x: 4, need: 3 },
    { type: 'plankbridge', id: 'pb', x: 14, span: 5 },
    { type: 'pontoon', id: 'pt', x: 33, span: 10 },
    { type: 'springpad', id: 'sp', x: 62 },
    { type: 'drawbridge', id: 'db', x: 76 },
    { type: 'tank', id: 'tk', x: 96 },
  ],
};
const PROP_EVENTS = [['gateOpen', 'wb'], ['gateClose', 'wb'], ['bridgeBroke', 'pb', { joint: 2 }], ['pontoonSink', 'pt', { seg: 1 }], ['springFire', 'sp'], ['bridgeDown', 'db'], ['tankFull', 'tk']];
// 每种事件看哪一类视图（镜头对准它）
const PROP_FOCUS = { gateOpen: 'gate', gateClose: 'gate', bridgeBroke: 'plank', pontoonSink: 'pontoon', springFire: 'springpad', bridgeDown: 'drawbridge', tankFull: 'tank' };
function shootProps(out) {
  const rows = [];
  for (const [type, id, extra] of PROP_EVENTS) {
    const R = start(PROP_SCENE);
    R.step(5);
    let v = (R.s.phys.props() || []).filter(p => p.id === id && p.type === PROP_FOCUS[type]);
    if (!v.length) { console.error('没有机关 ' + id); continue; }
    // 浮桥：车停到桥上（水池在车附近才灌水）；别的车留在起点自己走一小段
    if (type === 'pontoonSink') { const p = v[Math.min(v.length - 1, (extra && extra.seg) | 0)]; place(R, p.x, p.y + 1.3, false); }
    // 吊桥：事件是“放下来了”，先把桥面转到放下的位置（铰链拉着）
    if (type === 'bridgeDown') for (let b = R.s.phys.world.GetBodyList(); b; b = b.GetNext()) { const u = b.GetUserData(); if (u && u.id === id && u.part === 'deck') { b.SetTransformXY(b.GetPosition().x, b.GetPosition().y, 0); b.SetAngularVelocity(0); b.SetAwake(true); } }
    R.step(type === 'bridgeDown' ? 2 : 145);
    v = (R.s.phys.props() || []).filter(p => p.id === id && p.type === PROP_FOCUS[type]);
    if (!R.wv.propEvent) { console.error('world-view 没有 propEvent'); return; }
    R.wv.propEvent(Object.assign({ type, id, t: R.s.time }, extra || {}));
    // 镜头直接对准机关（画面中间偏下），不跟车
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of v) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const fx = (x0 + x1) / 2, fy = (y0 + y1) / 2;
    const tiles = [];
    let last = 0;
    for (const at of [0.05, 0.2, 0.4, 0.7]) {
      R.step(Math.round((at - last) * 60)); last = at;
      const k = R.wv.sx(1) - R.wv.sx(0);
      R.wv.cam.x = fx - RECT.w * 0.16 / k; R.wv.cam.y = fy - RECT.h * 0.1 / k;
      tiles.push(frame(R, 'c3'));
    }
    const r = { x: RECT.w / 2 - 130, y: RECT.h * 0.52 - 170, w: 260, h: 300 };
    const strip = sheet(tiles.map(t => crop(t, r)), ['0.05 s', '0.2 s', '0.4 s', '0.7 s'].map(s => type + ' ' + s));
    save(out, 'prop-' + type, strip);
    rows.push(strip);
  }
  if (rows.length) {
    const w = rows[0].width / 2, h = rows[0].height / 2, all = createCanvas(w, (h + 6) * rows.length), x = all.getContext('2d');
    rows.forEach((c, i) => x.drawImage(c, 0, i * (h + 6), w, h));
    save(out, 'props', all);
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = n => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const out = opt('--out') || path.join('shots', 'fx');
  const only = (opt('--only') || '').split(',').filter(Boolean);
  const what = args[0] || 'water';
  fs.mkdirSync(out, { recursive: true });
  preload().then(() => {
    if (what === 'water') shootWater(out, only);
    else if (what === 'bench') bench();
    else if (what === 'gadgets') shootGadgets(out, only);
    else if (what === 'props') shootProps(out);
    else { console.error('可选：water gadgets props bench'); process.exitCode = 1; }
  }).catch(e => { console.error(e.stack || e); process.exit(1); });
}

module.exports = { game, grid, start, frame, sheet, crop, WATER, GADGETS };
