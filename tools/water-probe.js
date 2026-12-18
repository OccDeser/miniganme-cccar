// 水的探针（#21）：不开画面，量粒子水“像不像水”。
//   npx tsx tools/water-probe.js fill 2-2 [秒]     只灌这一关的池子（车停在起点、马达关），看建池后的水花、静下来的水面、上下密度
//   npx tsx tools/water-probe.js drive 2-1 [车] [脚本]  开一关，看车前的水堆、池子剩几成水、车在水里的俯仰
//   npx tsx tools/water-probe.js rain 4-2 [车] [脚本]   开一关，看雨落到地上、车上以后弹起多高，车接了几滴
// 环境变量：PRESS、DAMP 改粒子压力、阻尼；SEED 种子；TS=1 打印时间序列
const C = require('../js/core/config.js');
if (process.env.PRESS) C.PARTICLE_PRESSURE = +process.env.PRESS;
if (process.env.DAMP) C.PARTICLE_DAMPING = +process.env.DAMP;
if (process.env.CFG) Object.assign(C, JSON.parse(process.env.CFG));   // 任意改 config，如 CFG='{"MOTOR_SPEED":4}'
const { createSession, LEVELS } = require('../js/core/session.js');
const { mulberry32 } = require('../js/core/rng.js');

const seed = +(process.env.SEED || 1);
const fs = require('fs');
const SNAPS = (process.env.SNAP || '').split(',').filter(Boolean).map(t => Math.round(+t * 60));

// 一个池子里的粒子：高出设计水面最多多少、水面（每 0.5 米一列取最高的粒子中心，取池子中段的中位数）、平均速度²
// 格栅面（车开的那一层）在 x 处的高度：横条端点连成的折线
function grateY(pool, x) {
  if (!pool._g) { const p = []; for (const [a, b, c, d] of pool.grate) p.push([a, b], [c, d]); p.sort((u, v) => u[0] - v[0]); pool._g = p; }
  const g = pool._g;
  if (x <= g[0][0]) return g[0][1];
  for (let i = 1; i < g.length; i++) if (x <= g[i][0]) { const [a, b] = g[i - 1], [c, d] = g[i]; return c > a ? b + (d - b) * (x - a) / (c - a) : Math.max(b, d); }
  return g[g.length - 1][1];
}

function poolStats(ps, pool) {
  const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), vel = ps.GetVelocityBuffer();
  let top = -99, topX = 0, cnt = 0, ke = 0, vis = 0;
  const cols = new Map();
  for (let i = 0; i < n; i++) {
    const p = pos[i];
    if (p.x < pool.x0 - 2 || p.x > pool.x1 + 2 || p.y < pool.bottom - C.GRATE_GAP - 0.5 || p.y > pool.level + 8) continue;
    cnt++;
    if (p.x > pool.x0 && p.x < pool.x1 && p.y < pool.level + 4 && p.y > grateY(pool, p.x) - 0.05) vis++;
    const v = vel[i]; ke += v.x * v.x + v.y * v.y;
    if (p.y - pool.level > top) { top = p.y - pool.level; topX = p.x; }
    if (p.x > pool.x0 && p.x < pool.x1) { const c = Math.floor(p.x * 2); cols.set(c, Math.max(cols.get(c) ?? -99, p.y)); }
  }
  const W = pool.x1 - pool.x0;
  const mid = [...cols.entries()].filter(([c]) => c / 2 > pool.x0 + W * 0.25 && c / 2 < pool.x1 - W * 0.25).map(e => e[1]).sort((a, b) => a - b);
  const surf = mid.length ? mid[mid.length >> 1] : NaN;
  return { top, topX, cnt, vis, ke: ke / Math.max(1, cnt), surf };
}

// 池子中段（离两岸 0.3 宽）按设计水面往下的深度分层，累加进 acc：每层的粒子数、weight 之和、采样次数
const PBIN = +(process.env.PBIN || 0.4);
function profile(ps, pool, acc, terrain) {
  const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), wb = ps.GetWeightBuffer();
  const W = pool.x1 - pool.x0, xa = pool.x0 + W * 0.3, xb = pool.x1 - W * 0.3;
  acc.frames = (acc.frames || 0) + 1; acc.bins = acc.bins || [];
  // 每层里水能占的面积（地面往上 0.2 米以内不算：粒子离地面总有空隙）
  if (!acc.area) { acc.area = []; for (let x = xa; x < xb; x += 0.05) { const g = terrain.groundY(x) + 0.2; for (let k = 0; k < 40; k++) { const top = pool.level + 1 - k * PBIN, bot = top - PBIN, h = Math.max(0, top - Math.max(bot, g)); acc.area[k] = (acc.area[k] || 0) + h * 0.05; } } }
  for (let i = 0; i < n; i++) {
    const p = pos[i];
    if (p.x < xa || p.x > xb || p.y > pool.level + 1 || p.y < terrain.groundY(p.x) + 0.2) continue;
    const k = Math.floor((pool.level + 1 - p.y) / PBIN);
    const B = acc.bins[k] || (acc.bins[k] = { c: 0, w: 0 });
    B.c++; B.w += wb[i];
  }
  return acc;
}
// 累加的分层 → [{ d 层中心在设计水面下多深, rho 个/平方米, w 平均 weight }]
const layers = acc => acc.bins.map((b, k) => b && acc.area[k] > 0.5 ? { d: (k + 0.5) * PBIN - 1, rho: b.c / (acc.area[k] * acc.frames), w: b.w / b.c } : null).filter(Boolean);
// 局部间距：每个粒子到最近 4 个邻居的平均距离（不受池壁、分层的影响）。上层 = 水面下 0.3～1.0 米，下层 = 离地面 0.5 米以上里最深的 0.7 米。
// 返回 [上层平均间距, 下层平均间距, 下/上密度比 = (上/下)²]
function spacing(ps, pool, terrain) {
  const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), W = pool.x1 - pool.x0, xa = pool.x0 + W * 0.25, xb = pool.x1 - W * 0.25;
  const pts = [];
  for (let i = 0; i < n; i++) { const p = pos[i]; if (p.x > xa - 1 && p.x < xb + 1 && p.y < pool.level + 0.5) pts.push(p); }
  const top = [], bot = [];
  let deep = Infinity;
  for (const p of pts) if (p.x > xa && p.x < xb && p.y - terrain.groundY(p.x) > 0.5) deep = Math.min(deep, p.y);
  for (const p of pts) {
    if (p.x < xa || p.x > xb) continue;
    const g = p.y - terrain.groundY(p.x), D = pool.level - p.y;
    const isTop = D > 0.3 && D < 1.0 && g > 0.5, isBot = g > 0.5 && p.y < deep + 0.7;
    if (!isTop && !isBot) continue;
    const ds = pts.map(q => Math.hypot(q.x - p.x, q.y - p.y)).sort((a, b) => a - b).slice(1, 5);
    const m = ds.reduce((a, b) => a + b, 0) / 4;
    if (isTop) top.push(m); if (isBot) bot.push(m);
  }
  const avg = a => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const t = avg(top), b = avg(bot);
  return [t, b, (t / b) ** 2];
}

// 上下密度比：水面下 0.3 米以下的第一层 和 离池底（水道底）0.3 米以上的最后一层
function ratio(L) {
  const full = L.filter(b => b.d - PBIN / 2 > 0.25);
  return full.length >= 2 ? full[full.length - 1].rho / full[0].rho : NaN;
}

// 存一张池子附近的粒子图（不用游戏画面）：地面线、格栅、粒子（颜色按速度，蓝 → 红 = 0 → 3 米/秒）、设计水面（绿线）
function snap(file, ph, terrain, x0, x1, y0, y1) {
  const { createCanvas } = require('@napi-rs/canvas');
  const K = 60, W = Math.round((x1 - x0) * K), H = Math.round((y1 - y0) * K);
  const cv = createCanvas(W, H), g = cv.getContext('2d');
  const X = x => (x - x0) * K, Y = y => (y1 - y) * K;
  g.fillStyle = '#111'; g.fillRect(0, 0, W, H);
  g.strokeStyle = '#888'; g.lineWidth = 2; g.beginPath();
  terrain.points.forEach(([x, y], i) => i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); g.stroke();
  g.strokeStyle = '#ee0';
  for (const pool of terrain.pools) for (const [a, b, c, d] of pool.grate) { g.beginPath(); g.moveTo(X(a), Y(b)); g.lineTo(X(c), Y(d)); g.stroke(); }
  g.strokeStyle = '#0c0'; g.lineWidth = 1;
  for (const pool of terrain.pools) { g.beginPath(); g.moveTo(X(pool.x0), Y(pool.level)); g.lineTo(X(pool.x1), Y(pool.level)); g.stroke(); }
  for (let b = ph.world.GetBodyList(); b; b = b.GetNext()) {
    if (b === ph.ground) continue;
    g.strokeStyle = '#ccc';
    for (let f = b.GetFixtureList(); f; f = f.GetNext()) { const sh = f.GetShape(); if (!sh.m_vertices) continue; g.beginPath(); sh.m_vertices.slice(0, sh.m_count).forEach((v, i) => { const w = b.GetWorldPoint(v, { x: 0, y: 0 }); i ? g.lineTo(X(w.x), Y(w.y)) : g.moveTo(X(w.x), Y(w.y)); }); g.closePath(); g.stroke(); }
  }
  const ps = ph.ps, n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), vel = ps.GetVelocityBuffer(), R = C.PARTICLE_RADIUS * K;
  for (let i = 0; i < n; i++) {
    const p = pos[i], v = Math.min(1, Math.hypot(vel[i].x, vel[i].y) / 3);
    g.fillStyle = 'rgba(' + Math.round(60 + 195 * v) + ',' + Math.round(140 * (1 - v)) + ',' + Math.round(255 * (1 - v)) + ',0.85)';
    g.beginPath(); g.arc(X(p.x), Y(p.y), R * 0.5, 0, 7); g.fill();
  }
  fs.mkdirSync(require('path').dirname(file), { recursive: true });
  fs.writeFileSync(file, cv.toBuffer('image/png'));
}

function fill(id, secs) {
  Math.random = mulberry32(seed * 7919 + 1);
  const li = LEVELS.findIndex(l => l.id === id);
  const s = createSession(li, null, { seed });
  const ph = s.phys, L = ph.liquid, pools = s.terrain.pools;
  for (const w of [ph.car.front, ph.car.rear]) w.joint.EnableMotor(false);
  const conf = { velocityIterations: 8, positionIterations: 3, particleIterations: L.iterations };
  for (const pool of pools) L.before(0, pool.x0 + 1, { x0: 0, x1: 0, top: 0 }, null);
  const n0 = ph.ps.GetParticleCount();
  const series = pools.map(() => ({ burst: -99, at: '', ts: [] }));
  const accs = pools.map(() => ({}));
  const T0 = performance.now();
  for (let f = 1; f <= secs * 60; f++) {
    ph.world.Step(1 / 60, conf);
    const t = f / 60;
    if (f > (secs - 1) * 60) pools.forEach((pool, k) => profile(ph.ps, pool, accs[k], s.terrain));
    if (SNAPS.includes(f)) { const p0 = pools[+(process.env.SNAPPOOL || 0)]; snap(`shots/probe/fill-${id}-${t.toFixed(2)}.png`, ph, s.terrain, p0.x0 - 1, p0.x1 + 1, p0.bottom - C.GRATE_GAP - 0.3, p0.level + 2.5); }
    pools.forEach((pool, k) => {
      const st = poolStats(ph.ps, pool), sr = series[k];
      if (t <= 2 && st.top > sr.burst) { sr.burst = st.top; sr.at = `x${st.topX.toFixed(1)} ${t.toFixed(2)}s`; }
      if (f % 15 === 0) sr.ts.push(`${t.toFixed(2)}:${st.top.toFixed(2)}/${(st.surf - pool.level).toFixed(2)}/${st.ke.toFixed(2)}`);
    });
  }
  const ms = (performance.now() - T0) / (secs * 60);
  console.log(`${id} 压力${C.PARTICLE_PRESSURE} 阻尼${C.PARTICLE_DAMPING} 种子${seed} 粒子 ${n0}→${ph.ps.GetParticleCount()} 迭代${L.iterations} ${ms.toFixed(2)}ms/步`);
  pools.forEach((pool, k) => {
    const sr = series[k], st = poolStats(ph.ps, pool), pr = layers(accs[k]), sp = spacing(ph.ps, pool, s.terrain);
    console.log(`  池 ${pool.x0.toFixed(0)}～${pool.x1.toFixed(0)} 深${(pool.level - pool.bottom + 0.15).toFixed(2)} | 2秒内最高 ${sr.burst.toFixed(2)}m（${sr.at}）| ${secs}秒水面 ${(st.surf - pool.level).toFixed(2)} 动能 ${st.ke.toFixed(3)} 间距 上${sp[0].toFixed(3)} 下${sp[1].toFixed(3)} 下/上密度 ${sp[2].toFixed(2)}`);
    if (process.env.TS) console.log('    时间:最高/水面/动能 ' + sr.ts.join(' '));
    console.log('    深度 密度 weight: ' + pr.map(b => `${b.d.toFixed(2)}:${b.rho.toFixed(1)}/${b.w.toFixed(2)}`).join(' '));
  });
}

// 开一关（默认第一个解法），每个池子量：建池后 2 秒内（车还没到池边 3 米）水花最高、车在池里时车前的水堆、车开过以后池里还剩几成水、
// 车身最大俯仰（在水里时）、结果
function drive(id, spec, script, sd) {
  const { run } = require('./sim.js');
  const { SOL } = require('./verify.js');
  if (!spec) [spec, script] = SOL[id].sols[0];
  const st = new Map();
  let tilt = 0, tiltSum = 0, tiltN = 0, mid = 0, midSum = 0, midN = 0;
  const o = run(id, spec, script || '', {
    seed: sd, each(s) {
      const ps = s.phys.ps, x = s.phys.x(), b = s.phys.car.body.b;
      const fr = Math.round(s.time * 60);
      if (SNAPS.includes(fr)) snap(`shots/probe/drive-${id}-${s.time.toFixed(2)}.png`, s.phys, s.terrain, x - 7, x + 9, -4.5, 3);
      for (const pool of s.terrain.pools) {
        if (pool.x1 < x - 30 || pool.x0 > x + 30) continue;
        let r = st.get(pool);
        const k = poolStats(ps, pool);
        if (!k.cnt) continue;
        if (!r) st.set(pool, r = { born: s.time, burst: -99, mound: -99, enter: null, leave: null, out: 0 });
        const age = s.time - r.born;
        if (age < 2 && x < pool.x0 - 3 && k.top > r.burst) r.burst = k.top;
        if (x > pool.x0 && x < pool.x1) {
          // 车前的水堆：车身中心往前 4 米、往后 1 米里最高的粒子
          const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer();
          for (let i = 0; i < n; i++) { const p = pos[i]; if (p.x > x - 1 && p.x < x + 4 && p.y - pool.level > r.mound) r.mound = p.y - pool.level; }
          const a = Math.abs(b.GetAngle() * 57.3);
          if (s.phys.car.submerged) { tilt = Math.max(tilt, a); tiltSum += a; tiltN++; }
          // 稳定划水：池子中间一半（不算下水、上岸）
          const q = (pool.x1 - pool.x0) / 4;
          if (s.phys.car.submerged && x > pool.x0 + q && x < pool.x1 - q) { mid = Math.max(mid, a); midSum += a; midN++; }
        }
        if (r.enter == null && x > pool.x0 - 2) { r.enter = k.cnt; r.venter = k.vis; }
        if (r.enter != null && r.leave == null && x > pool.x1 + 3) { r.leave = k.cnt; r.vleave = k.vis; }
      }
    },
  });
  const res = o.r;
  const pools = [...st.values()].map(r => `水花${r.burst.toFixed(2)} 水堆${r.mound.toFixed(2)} 剩${r.leave ?? '?'}/${r.enter} 格栅上剩${r.vleave ?? '?'}/${r.venter}${r.vleave != null ? '(' + (100 * r.vleave / r.venter).toFixed(0) + '%)' : ''}`).join(' | ');
  console.log(`${id} ${spec}${script ? ' ' + script : ''} 种子${sd} ${res.win ? '过 ' + res.time.toFixed(1) + 's ★' + res.stars : '没过'} 扶正${o.s.phys.car.resets} 泡水时俯仰 最大${tilt.toFixed(0)}° 平均${tiltN ? (tiltSum / tiltN).toFixed(0) : '-'}° 池中段 最大${mid.toFixed(0)}° 平均${midN ? (midSum / midN).toFixed(0) : '-'}° | ${pools} | ${o.info.ms.toFixed(2)}ms/步 粒子≤${o.info.maxParticles}`);
}

// 雨落地弹不弹：开一关（默认第一个解法），跟踪每一滴雨（喷嘴发出来的粒子），第一次碰到刚体（地面、车和机关的外面；车身凹槽里不算）
// 以后弹起多高（之后的最高点 - 之前的最低点）。还量车接了几滴雨
function rain(id, spec, script, sd) {
  const { run } = require('./sim.js');
  const { SOL } = require('./verify.js');
  if (!spec) [spec, script] = SOL[id].sols[0];
  const drops = [];
  let wrapped = false;
  const touched = new Map();
  const o = run(id, spec, script || '', {
    seed: sd, each(s) {
      const ps = s.phys.ps, liq = s.phys.liquid, car = s.phys.car;
      if (!wrapped) {
        wrapped = true;
        const orig = ps.CreateParticle.bind(ps);
        ps.CreateParticle = def => {
          const i = orig(def);
          if (i >= 0 && def.velocity && def.velocity.x === -0.6 && def.velocity.y === -C.RAIN_SPEED) drops.push({ h: ps.GetParticleHandleFromIndex(i), on: null, low: 99, up: 0, caught: false, gone: false });
          return i;
        };
      }
      const hold = { body: car.body.b, shape: car.body.shape, scale: car.body.scale };
      const pos = ps.GetPositionBuffer(), bc = ps.GetBodyContacts(), nc = ps.GetBodyContactCount();
      touched.clear();
      for (let k = 0; k < nc; k++) if (bc[k].weight > 0) touched.set(bc[k].index, bc[k].body);
      const carBodies = new Set([car.body.b, car.front.b, car.rear.b, car.ball && car.ball.body.b].filter(Boolean));
      for (const d of drops) {
        if (d.gone) continue;
        const i = d.h.GetIndex();
        if (i < 0) { d.gone = true; continue; }
        const p = pos[i];
        const cav = liq.kindAt(hold, p.x, p.y) === 3;
        if (cav) d.caught = true;
        const b = touched.get(i);
        if (!d.on && b && !cav) d.on = b.GetType() === 0 ? 'ground' : carBodies.has(b) ? 'car' : 'prop';
        if (d.on) { if (p.y < d.low) d.low = p.y; if (p.y - d.low > d.up) d.up = p.y - d.low; }
      }
    },
  });
  const L = drops.filter(d => d.on);
  const q = (a, f) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * f))].toFixed(2) : '-';
  const by = k => { const a = L.filter(d => d.on === k).map(d => d.up).sort((x, y) => x - y); return a.length ? `${k} ${a.length}滴 弹起 中位${q(a, 0.5)} 90%${q(a, 0.9)} 最高${q(a, 0.999)} >0.1米${(100 * a.filter(v => v > 0.1).length / a.length).toFixed(0)}% >0.3米${(100 * a.filter(v => v > 0.3).length / a.length).toFixed(0)}%` : ''; };
  const all = L.map(d => d.up).sort((x, y) => x - y);
  const res = o.r;
  console.log(`${id} ${spec}${script ? ' ' + script : ''} 种子${sd} ${res.win ? '过 ' + res.time.toFixed(1) + 's ★' + res.stars : '没过'} 接雨${res.rain}滴 | 发雨${drops.length} 落地${L.length}（≤0.1米 ${all.length ? (100 * all.filter(v => v <= 0.1).length / all.length).toFixed(0) : '-'}%）| ${['ground', 'car', 'prop'].map(by).filter(Boolean).join(' | ')} | ${o.info.ms.toFixed(2)}ms/步`);
}

const [mode, id, a1, a2] = process.argv.slice(2);
if (mode === 'fill') for (const one of id.split(',')) fill(one, +(a1 || 4));
if (mode === 'drive') for (const one of id.split(',')) for (const sd of (process.env.SEEDS || '1').split(',')) drive(one, a1, a2, +sd);
module.exports = { poolStats, profile, snap };
if (mode === 'rain') for (const one of id.split(',')) for (const sd of (process.env.SEEDS || '1').split(',')) rain(one, a1, a2, +sd);
