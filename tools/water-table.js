// 水性表：预设零件的组合开过标准水池（平路 8 米 → 水池宽 22 米深 1.8 米 → 平路 20 米），
// 看过池用时、在池子中段车身吃水多深。水是 @box2d/particles 的粒子，浮力、阻力、划水全是引擎的粒子压力算的。
// 改了 config.ts 里水、墨、马达的参数之后跑一遍，和 traits.ts 给玩家看的“水性”对一对。
//   npx tsx tools/water-table.js            全部（车身表、轮子表、车身 × 轮子过池用时、接雨上坡）
//   npx tsx tools/water-table.js --quick    只要车身表和轮子表
//   npx tsx --jitless tools/water-table.js --bench   物理每步耗时（无 JIT，接近手机上的小游戏）
// 车写预设名「后轮/车身/前轮」（只写两个就是前后轮一样），见 js/core/presets.ts。
// 浮沉的硬指标在 tools/calib-test.js（断言）和 tools/traits-test.js（估算对引擎）。
const C = require('../js/core/config.js');
const { createSession } = require('../js/core/session.js');
const { traits } = require('../js/core/traits.js');
const { mulberry32 } = require('../js/core/rng.js');
const { wheelNames, bodyNames } = require('../js/core/presets.js');
const { parseSetup } = require('./sim.js');

const POOL = [{ t: 'flat', len: 8 }, { t: 'water', w: 22, d: 1.8 }, { t: 'flat', len: 20 }];
const HILL = [{ t: 'flat', len: 6 }, { t: 'slope', len: 8, rise: 2 }, { t: 'slope', len: 8, rise: -3 }, { t: 'flat', len: 20 }];
const RAIN = [{ t: 'flat', len: 6 }, { t: 'flat', len: 30, rain: true }, ...HILL.slice(1)];
const BODIES = bodyNames;
const WHEELS = wheelNames;
const LIMIT = 70;

// 粒子系统内部排序用 Math.random，每局前换成固定种子，表才可复现
function session(cs, segs) {
  Math.random = mulberry32(1);
  const def = { name: 'w', start: parseSetup(cs), items: {}, targetTime: 99, targetRain: 99, timeLimit: 999, segments: segs };
  return createSession(def, null, { seed: 1 });
}

// 过池：用时（秒，过不去是 null）、池子中段车身最低点在水面下多深（负数 = 在水面上）、扶正次数
function cross(cs) {
  const s = session(cs, POOL), pool = s.terrain.pools[0], car = s.phys.car;
  let tIn = null, n = 0, draft = 0;
  for (let i = 0; i < 60 * LIMIT && s.state === 'play'; i++) {
    s.update(1 / 60);
    const b = car.body.b, x = b.GetWorldCenter().x;
    if (tIn == null && x > pool.x0) tIn = s.time;
    if (x > pool.x1) return { t: s.time - tIn, draft: n ? draft / n : null, resets: car.resets };
    if (x > pool.x0 + 7 && x < pool.x1 - 7) {
      const bb = car.body.shape.bbox;
      let lo = Infinity;
      for (const [lx, ly] of [[bb.x0, bb.y0], [bb.x1, bb.y0], [bb.x0, bb.y1], [bb.x1, bb.y1]]) lo = Math.min(lo, b.GetWorldPoint({ x: lx, y: ly }, { x: 0, y: 0 }).y);
      n++; draft += pool.level - lo;
    }
  }
  return { t: null, draft: n ? draft / n : null, resets: car.resets };
}

const pad = (v, w) => { v = String(v); let n = 0; for (const c of v) n += c.charCodeAt(0) > 255 ? 2 : 1; return v + ' '.repeat(Math.max(0, w - n)); };
const sec = t => (t == null ? '>' + LIMIT : t.toFixed(1));

function bodyTable() {
  console.log('\n== 车身（配桨轮 paddle） ==  traits 是静态算的（参考轮是半径 0.8 的圆），后面是标准水池里实测');
  console.log(pad('车身', 10) + pad('浮沉', 6) + pad('吃水', 12) + pad('接雨', 14) + pad('过池', 8) + pad('实测吃水', 10) + '扶正');
  for (const b of BODIES) {
    const t = traits(b, 'body'), r = cross('paddle/' + b);
    console.log(pad(b, 10) + pad(t.浮沉, 6) + pad(t.吃水 + (t.draft != null ? ' ' + t.draft.toFixed(2) : ''), 12) + pad(t.接雨量 + ' ' + t.rain + '粒', 14) +
      pad(sec(r.t) + 's', 8) + pad(r.draft != null ? r.draft.toFixed(2) : '-', 10) + r.resets);
  }
}

function wheelTable() {
  console.log('\n== 轮子（配方箱车身 box） ==  划水 = 桨叶长度（traits.ts 的 bladeOf）；平地 = 转一圈轴心起伏；平路 = 平路 20 米用时');
  console.log(pad('轮子', 10) + pad('划水', 12) + pad('平地', 14) + pad('浮', 4) + pad('过池', 8) + pad('实测吃水', 10) + pad('扶正', 6) + '平路20米');
  for (const w of WHEELS) {
    const t = traits(w, 'wheel'), r = cross(w + '/box');
    const s = session(w + '/box', [{ t: 'flat', len: 60 }]);
    const x0 = s.phys.x();
    let tf = null;
    for (let i = 0; i < 60 * 30 && tf == null; i++) { s.update(1 / 60); if (s.phys.x() > x0 + 20) tf = s.time; }
    console.log(pad(w, 10) + pad(t.划水 + ' ' + t.blade.toFixed(1), 12) + pad(t.平地抓地 + ' ' + t.bump.toFixed(2), 14) + pad(t.浮 ? '浮' : '-', 4) +
      pad(sec(r.t) + 's', 8) + pad(r.draft != null ? r.draft.toFixed(2) : '-', 10) + pad(r.resets, 6) + (tf != null ? tf.toFixed(1) + 's' : '>30s'));
  }
}

function matrix() {
  console.log('\n== 过池用时（秒）：行 = 车身，列 = 前后轮 ==');
  console.log(pad('', 8) + WHEELS.map(w => pad(w, 9)).join(''));
  for (const b of BODIES) console.log(pad(b, 8) + WHEELS.map(w => pad(sec(cross(w + '/' + b).t), 9)).join(''));
}

// 接雨上坡：槽里先倒几成水（粒子），过一个 2 米高的坡
function rainHill() {
  console.log('\n== 接雨上坡：槽里有水时过 8 米长 2 米高的坡（到坡顶的用时，上不去是 ×；剩 = 到坡顶时车里还有几粒水 / 倒进去几粒） ==');
  const fills = [0, 0.25, 0.5, 0.75, 1];
  console.log(pad('', 14) + fills.map(v => pad('满' + Math.round(v * 100) + '%', 15)).join(''));
  for (const cs of ['cross/wave', 'paddle/wave', 'cross/cup', 'paddle/cup', 'square/cup']) {
    console.log(pad(cs, 14) + fills.map(v => {
      const s = session(cs, HILL);
      s.update(1 / 60);
      if (v) s.phys.pour(v);
      s.update(1 / 60);
      const n0 = s.phys.car.drops;
      let t = null;
      for (let i = 0; i < 60 * 15 && t == null; i++) { s.update(1 / 60); if (s.phys.x() > 14) t = s.time; }
      return pad(t == null ? '×' : t.toFixed(1) + 's 剩' + s.phys.car.drops + '/' + n0, 15);
    }).join(''));
  }
}

function bench() {
  const cases = [[POOL, 'paddle/box'], [POOL, 'square/box'], [POOL, 'cross/bar'], [POOL, 'paddle/wave'], [RAIN, 'cross/wave'], [RAIN, 'cross/cup']];
  let total = 0, steps = 0;
  for (const [segs, cs] of cases) {
    const s = session(cs, segs);
    for (let i = 0; i < 60; i++) s.update(1 / 60);
    const t0 = process.hrtime.bigint();
    let n = 0, np = 0;
    for (let i = 0; i < 900 && s.state === 'play'; i++) { s.update(1 / 60); n++; np = Math.max(np, s.phys.ps.GetParticleCount()); }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    console.log(cs + ' ' + (ms / n).toFixed(3) + ' 毫秒/步，最多 ' + np + ' 个粒子');
    total += ms; steps += n;
  }
  console.log('平均 ' + (total / steps).toFixed(3) + ' 毫秒/步' + (process.execArgv.includes('--jitless') ? '（无 JIT）' : ''));
}

const args = process.argv.slice(2);
if (args.includes('--bench')) bench();
else {
  console.log('墨比重 ' + C.INK_SG + '，物理笔画半宽 ' + C.STROKE_PHYS_TH + ' 米，粒子半径 ' + C.PARTICLE_RADIUS + ' 米，压力 ' + C.PARTICLE_PRESSURE + '，粒子上限 ' + C.PARTICLE_CAP);
  bodyTable();
  wheelTable();
  if (!args.includes('--quick')) { matrix(); rainHill(); }
}
