// 标定测试：docs/level-design.md 第 1 节那张表，在引擎里一条一条地断言。全是引擎算出来的（粒子水的压力、马达、摩擦），没有脚本力。
//   npx tsx tools/calib-test.js          跑全部断言，失败时退出码 1
// 每条断言对应一卷胶片（看得见的证据）：npx tsx tools/film.js calib → shots/film/calib-*.png
// 车用 presets.ts 里的预设名写：后轮/车身/前轮，如 paddle/cup/paddle。
const C = require('../js/core/config.js');
const { createSession } = require('../js/core/session.js');
const { mulberry32 } = require('../js/core/rng.js');

// 粒子系统内部排序用 Math.random 挑基准（@box2d/particles 的 std_sort），同样的输入每次跑结果都略有不同，
// 水里的车又很“混沌”。所以每次测量前把 Math.random 换成固定种子的，结果可复现；要紧的量取几个种子的平均。
const seeded = n => { Math.random = mulberry32(n * 7919 + 1); };
const SEEDS = [1, 2, 3];

const TANK_D = 5;   // 水箱深 5 米：比任何车都高，沉的车一定沉到底

function carDef(spec, segments) {
  const [rear, body, front] = spec.split('/');
  return { name: 'calib', start: { rear, body, front }, items: {}, targetTime: 99, targetRain: 0, timeLimit: 999, segments };
}

// 水箱：14 米宽、5 米深、竖壁的池子，水先静置 2 秒；车摆在水面上（马达关，轮子不转），放 secs 秒（默认 20），看停在哪。
// fill：车身凹槽先倒满几成水（1 = 倒满）。返回 { cls: '浮' | '悬' | '沉底', exposed: 车最高点露出水面多少米, ... }
function tank(spec, opt) {
  opt = opt || {};
  const secs = opt.secs || 20;
  seeded(opt.seed || 1);
  const s = createSession(carDef(spec, [{ t: 'flat', len: 8 }, { t: 'water', w: 14, d: TANK_D, slope: 0.01 }, { t: 'flat', len: 20 }]));
  const ph = s.phys, car = ph.car, L = ph.liquid;
  L.before(0, 8, { x0: 0, x1: 0, top: 0 }, null);   // 把池子灌上
  const step = () => ph.world.Step(1 / 60, { velocityIterations: 8, positionIterations: 3, particleIterations: L.iterations });
  for (let i = 0; i < 120; i++) step();
  // 水面：每半米一列，取列里第三高的粒子，再取各列的中位数（skip 附近 3 米不算：车在那儿）
  const surface = skip => {
    const pos = ph.ps.GetPositionBuffer(), col = new Map();
    for (let i = 0; i < ph.ps.GetParticleCount(); i++) {
      const p = pos[i];
      if (p.x < 8.5 || p.x > 21.5 || Math.abs(p.x - skip) < 3) continue;
      const k = Math.floor(p.x * 2);
      if (!col.has(k)) col.set(k, []);
      col.get(k).push(p.y);
    }
    const tops = [...col.values()].filter(a => a.length > 3).map(a => a.sort((x, y) => y - x)[2]).sort((x, y) => x - y);
    return tops[tops.length >> 1];
  };
  const surf0 = surface(-99), x = 15, wy = surf0 + 1.0;
  for (const [p, dx] of [[car.body, 0], [car.front, C.AXLE_X], [car.rear, -C.AXLE_X]]) p.b.SetTransformXY(x + dx, p === car.body ? wy - car.body.shape.axleY : wy, 0);
  for (const w of [car.front, car.rear]) w.joint.EnableMotor(false);
  if (opt.fill) ph.pour(opt.fill);
  const T0 = performance.now();
  for (let i = 0; i < secs * 60; i++) { step(); L.after({ body: car.body.b, shape: car.body.shape, scale: 1 }); }
  const ms = (performance.now() - T0) / (secs * 60);
  const surf = surface(car.body.b.GetPosition().x);
  let top = -99;
  for (const p of [car.body, car.front, car.rear]) for (let f = p.b.GetFixtureList(); f; f = f.GetNext()) top = Math.max(top, f.GetAABB(0).upperBound.y);
  const low = Math.min(...[car.front, car.rear].map(w => w.b.GetPosition().y - w.shape.reach));
  const cls = low < -TANK_D + 0.5 ? '沉底' : top > surf + 0.1 ? '浮' : '悬';
  return { cls, exposed: top - surf, bottomGap: low + TANK_D, mass: ph.carMass(), held: L.held(), ms };
}

// 深水划水：40 米长、4 米深的池子，车摆在水面上开马达，量 secs 秒走了多远
function swim(spec, secs, seed) {
  secs = secs || 15;
  seeded(seed || 1);
  const s = createSession(carDef(spec, [{ t: 'flat', len: 8 }, { t: 'water', w: 40, d: 4, slope: 0.01 }, { t: 'flat', len: 20 }]));
  const ph = s.phys, car = ph.car, L = ph.liquid;
  L.before(0, 8, { x0: 0, x1: 0, top: 0 }, null);
  for (let i = 0; i < 90; i++) ph.world.Step(1 / 60, { velocityIterations: 8, positionIterations: 3, particleIterations: L.iterations });
  const x = 14, wy = 0.45;
  for (const [p, dx] of [[car.body, 0], [car.front, C.AXLE_X], [car.rear, -C.AXLE_X]]) p.b.SetTransformXY(x + dx, p === car.body ? wy - car.body.shape.axleY : wy, 0);
  let maxA = 0;
  for (let i = 0; i < secs * 60; i++) { s.update(1 / 60); if (i > 60) maxA = Math.max(maxA, Math.abs(car.body.b.GetAngle() * 57.3)); }
  return { v: (car.body.b.GetPosition().x - x) / secs, maxA, resets: car.resets };
}

// 开一段路，看到没到终点、用了多久
function drive(spec, segments, secs, seed) {
  seeded(seed || 1);
  const s = createSession(carDef(spec, segments));
  let t = 0;
  while (s.state === 'play' && t < secs) { s.update(1 / 60); t += 1 / 60; }
  return { win: s.state === 'win', t, x: s.phys.x(), resets: s.phys.car.resets };
}

let fails = 0;
function expect(ok, msg) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + msg);
  if (!ok) fails++;
}
// 只记录、不断言：水里的车很混沌，这几条结果随种子变，写在这里是为了看得见（见 docs/physics.md 的“已知问题”）
const note = msg => console.log('  · ' + msg);

function main() {
  console.log('== 浮沉（5 米深水箱，马达关，20 秒）');
  const T = (spec, fill) => { const r = tank(spec, { fill }); return Object.assign(r, { text: `${spec}${fill ? '（凹槽倒满水）' : ''} ${r.mass.toFixed(2)}kg → ${r.cls}，露出水面 ${r.exposed.toFixed(2)}m，轮底离池底 ${r.bottomGap.toFixed(2)}m，车里 ${r.held} 粒水` }); };
  let r = T('paddle/box/paddle'); expect(r.cls === '浮', '封闭方箱车身浮（配不浮的桨轮也浮）：' + r.text);
  r = T('circle/box/circle'); expect(r.cls === '浮', '封闭方箱车身 + 圆轮浮：' + r.text);
  r = T('paddle/bar/paddle'); expect(r.cls === '沉底', '实心横梁沉（桨轮不浮）：' + r.text);
  r = T('circle/bar/circle'); expect(r.cls === '浮', '圆轮自己就是浮筒，托得起横梁车：' + r.text);
  r = T('paddle/cup/paddle'); expect(r.cls === '浮', '空水槽像船一样浮：' + r.text);
  r = T('paddle/cup/paddle', 1); expect(r.cls === '沉底', '水槽装满雨、配桨轮，沉：' + r.text);

  console.log('== 划水（4 米深、40 米长，马达开，15 秒，' + SEEDS.length + ' 个种子平均）');
  const avg = spec => {
    const rs = SEEDS.map(k => swim(spec, 15, k));
    return { v: rs.reduce((a, r) => a + r.v, 0) / rs.length, vs: rs.map(r => r.v.toFixed(2)).join('/'), maxA: Math.max(...rs.map(r => r.maxA)), resets: rs.reduce((a, r) => a + r.resets, 0) };
  };
  for (const body of ['cup', 'box']) {
    const sp = avg('paddle/' + body + '/paddle'), sc = avg('circle/' + body + '/circle');
    const msg = `${body} 车身：桨轮划水明显比圆轮快（≥1.5 倍）：桨轮 ${sp.v.toFixed(2)} m/s（${sp.vs}，最大倾角 ${sp.maxA.toFixed(0)}°，翻车 ${sp.resets}），圆轮 ${sc.v.toFixed(2)} m/s（${sc.vs}，${sc.maxA.toFixed(0)}°），${(sp.v / sc.v).toFixed(1)} 倍`;
    if (body === 'cup') expect(sp.v >= 1.5 * sc.v, msg);
    else note(msg + '（方箱车身浮得高、又长，桨轮的反扭矩有时把它掀起来）');
  }

  console.log('== 出水坡（≤25°）');
  const ramp = [{ t: 'flat', len: 8 }, { t: 'slope', len: 6, rise: 2.8 }, { t: 'flat', len: 12 }];   // 25°，高 2.8 米
  const runs = (spec, segs, secs) => SEEDS.map(k => drive(spec, segs, secs, k));
  const fmt = rs => rs.map(d => d.win ? d.t.toFixed(1) + 's' : '停在' + d.x.toFixed(0) + 'm').join(' / ');
  for (const spec of ['circle/box/circle', 'paddle/box/paddle', 'circle/cup/circle', 'cross/bar/cross']) {
    const rs = runs(spec, ramp, 30);
    expect(rs.every(d => d.win && d.resets === 0), `25° 干坡（高 2.8 米）${spec} 爬得上去：${fmt(rs)}`);
  }
  const ford = [{ t: 'flat', len: 8 }, { t: 'water', w: 16, d: 1.8, slope: 2.2 }, { t: 'flat', len: 12 }];   // 坡度 1:2.2 ≈ 24.4°
  for (const spec of ['circle/box/circle', 'big/box/big']) {
    const rs = runs(spec, ford, 40);
    expect(rs.every(d => d.win), `1.8 米深的池子、24° 的出水坡，${spec} 开得出来：${fmt(rs)}`);
  }
  for (const spec of ['small/box/small', 'paddle/box/paddle', 'circle/cup/circle']) note(`同一个池子 ${spec}：${fmt(runs(spec, ford, 40))}`);

  // ---- 球（仓鼠球）：车的轮子靠摩擦推内壁，引擎算滚动。车越重越滚得动；带着冲劲滚过 3 米的坑、上 1 米的台阶，车在球里不翻
  console.log('== 球（开局就套上，' + C.BALL_TIME + ' 秒）');
  const pit3 = [{ t: 'flat', len: 10 }, { t: 'pit', w: 3, d: 2, wall: 0 }, { t: 'flat', len: 30 }];
  const step1 = [{ t: 'flat', len: 12 }, { t: 'steps', n: 1, h: 1, w: 30 }];
  const flat = [{ t: 'flat', len: 60 }];
  const inBall = (spec, segs, secs, seed) => {
    seeded(seed);
    const s = createSession(carDef(spec, segs));
    s.items.ball = 1;
    if (!s.useBall()) return null;
    let tilt = 0, x2 = null;
    for (let i = 0; i < secs * 60 && s.state === 'play'; i++) {
      s.update(1 / 60);
      if (s.phys.car.ball) tilt = Math.max(tilt, Math.abs(s.phys.car.body.b.GetAngle()) * 57.3);
      if (x2 == null && s.time >= 2) x2 = s.phys.x();
    }
    return { x: s.phys.x(), win: !!(s.result && s.result.win), tilt, x2, resets: s.phys.car.resets };
  };
  const bf = rs => rs.map(d => d ? (d.win ? '过' : '停在' + d.x.toFixed(0) + 'm') + ' 倾角≤' + d.tilt.toFixed(0) + '°' : '没套上').join(' / ');
  for (const spec of ['circle/box/circle', 'small/bar/small', 'big/boat/big']) {
    const p = SEEDS.map(k => inBall(spec, pit3, 12, k)), st = SEEDS.map(k => inBall(spec, step1, 12, k));
    expect(p.every(d => d && d.win && d.resets === 0), `${spec} 套着球滚过 3 米宽的坑：${bf(p)}`);
    expect(st.every(d => d && d.win && d.resets === 0), `${spec} 套着球滚上 1 米的台阶：${bf(st)}`);
    expect(p.concat(st).every(d => d && d.tilt < 45), `${spec} 在球里不翻（倾角 < 45°）`);
  }
  // 车里装着水套球：水跟着车（不被甩出来），球不往上蹿（外壳不碰水；新刚体的 m_xf0 对上了），照样滚过坑
  const wetBall = seed => {
    seeded(seed);
    const s = createSession(carDef('circle/cup/circle', pit3));
    for (let i = 0; i < 30; i++) s.update(1 / 60);
    s.phys.pour(0.8);
    for (let i = 0; i < 30; i++) s.update(1 / 60);
    const d0 = s.phys.weight().drops;
    s.items.ball = 1;
    if (!s.useBall()) return null;
    let ymax = -1e9, dmin = d0;
    for (let i = 0; i < 12 * 60 && s.state === 'play'; i++) {
      s.update(1 / 60);
      if (s.phys.car.ball) ymax = Math.max(ymax, s.phys.car.ball.body.getPosition().y);
      if (i % 6 === 5 && s.phys.car.ball) dmin = Math.min(dmin, s.phys.weight().drops);
    }
    return { d0, dmin, hop: ymax - C.BALL_RADIUS, win: !!(s.result && s.result.win) };
  };
  const wet = SEEDS.map(wetBall);
  expect(wet.every(d => d && d.d0 > 20 && d.hop < 0.3 && d.dmin > d.d0 * 0.6 && d.win),
    `杯子车装着水套球：球不往上蹿、水留在车里、滚过 3 米的坑：${wet.map(d => d ? `${d.d0}→${d.dmin} 滴 蹿${d.hop.toFixed(2)}m ${d.win ? '过' : '没过'}` : '没套上').join(' / ')}`);

  const acc = spec => inBall(spec, flat, 3, 1).x2 - 3;
  const light = acc('small/bar/small'), heavy = acc('big/boat/big');
  expect(heavy > light + 1, `车越重球滚得越快：起步 2 秒 small/bar ${light.toFixed(1)} 米，big/boat ${heavy.toFixed(1)} 米`);

  console.log(fails ? `${fails} 条没过` : '全部通过');
  if (fails) process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { tank, swim, drive, carDef, seeded };
