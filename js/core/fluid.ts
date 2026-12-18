// 水：LiquidFun 的粒子（@box2d/particles）。水池、雨、车里接到的水、喷射装置喷出的水都是同一个粒子系统里的粒子，
// 浮力、阻力、划水、车里的水的重量和晃动全由引擎算。这里只管粒子的生和死：
//   水池   车接近（离左岸 POOL_AHEAD 米）时按池子的截面灌满粒子，开过右岸 POOL_PAST 米以后删掉，控制粒子总数；
//   雨     喷淋龙门架的喷嘴（雨区最高的地面上方 RAIN_NOZZLE 米）往下发射粒子，带寿命，没接住的到时间就消失；
//   分类   每隔几步看一遍：在车身凹槽里的粒子（接住的雨、灌进来的池水）一直留着，并且计数（车上有多少水，只是读数）；
//          在活着的池子里的粒子一直留着；其他的（溅出去的、洒在地上的）给一个寿命，到时间消失。
// 粒子硬上限 PARTICLE_CAP：到了上限就不再发雨。
import { b2BodyType, b2PolygonShape, b2Transform, b2Vec2 } from '@box2d/core';
import type { b2Body, b2World } from '@box2d/core';
import { b2ParticleGroupDef, b2ParticleSystemDef } from '@box2d/particles/dist/particles/src';
import type { b2ParticleSystem } from '@box2d/particles/dist/particles/src';
import C = require('./config');
import { WATER } from './water';
export { WATER };
import type { Pool, Pt, Shape, Terrain, View } from './types';

const CLASSIFY_EVERY = 6;   // 每几步分类一次（改寿命会让引擎重排寿命表，别每步都改）

/** 车身：分类时要用它的凹槽区（局部网格里的凹槽格）数“车里的水”，封闭区里的粒子是漏进去的 */
export interface Holder { body: b2Body; shape: Shape; scale: number }

// 粒子系统的定义（物理、真机压力测试共用一套参数）
export function particleDef(): b2ParticleSystemDef {
  const d = new b2ParticleSystemDef();
  d.radius = C.PARTICLE_RADIUS;
  d.density = C.INK_DENSITY / C.INK_SG;
  d.pressureStrength = C.PARTICLE_PRESSURE;
  d.dampingStrength = C.PARTICLE_DAMPING;
  d.strictContactCheck = true;          // 不开的话轻的东西坐在水面上、重的悬在水里（见 docs/physics.md）
  d.maxCount = C.PARTICLE_CAP;
  d.destroyByAge = true;
  return d;
}

// 一个粒子多重（千克）：粒子系统按 0.75 倍直径的间距铺粒子，每个粒子代表间距² 的水
export const particleMass = () => (C.INK_DENSITY / C.INK_SG) * particleArea();
export const particleArea = () => (0.75 * 2 * C.PARTICLE_RADIUS) ** 2;

// 凸多边形往里缩 d（每条边平移 d，相邻两条平移后的边求交点）。pts 逆时针
function inset(pts: Pt[], d: number[]): Pt[] {
  const n = pts.length, lines: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l, ny = dx / l;   // 逆时针时左法线朝里
    lines.push([a[0] + nx * d[i], a[1] + ny * d[i], dx, dy]);
  }
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const p = lines[(i + n - 1) % n], q = lines[i];
    const den = p[2] * q[3] - p[3] * q[2];
    if (Math.abs(den) < 1e-9) { out.push([q[0], q[1]]); continue; }
    const t = ((q[0] - p[0]) * q[3] - (q[1] - p[1]) * q[2]) / den;
    out.push([p[0] + p[2] * t, p[1] + p[3] * t]);
  }
  return out;
}

// 水池格栅的一根横条：[x0, y0, x1, y1] 是条的上表面，往下有 GRATE_TH 厚
export function barShape(bar: [number, number, number, number]): b2PolygonShape {
  const [x0, y0, x1, y1] = bar, dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1, h = C.GRATE_TH / 2;
  return new b2PolygonShape().SetAsBox(l / 2, h, { x: (x0 + x1) / 2 + dy / l * h, y: (y0 + y1) / 2 - dx / l * h }, Math.atan2(dy, dx));
}

export function createFluid(world: b2World, terrain: Terrain, rand: () => number) {
  const ps: b2ParticleSystem = world.CreateParticleSystem(particleDef());
  ps.SetDestructionByAge(true);
  const r = C.PARTICLE_RADIUS;
  const iterations = world.CalculateReasonableParticleIterations(C.PHYSICS_DT);

  // ---- 水池 ----
  const pools = terrain.pools.map(pool => ({ pool, live: false, age: 0 }));   // age：灌上水以后过了几秒

  // 灌满一个池子：池壳多边形（含格栅下的水道）三面往里缩一点（贴着壁建粒子，开头的压力会把水面炸起来），
  // 水面那条边不缩；格栅横条里面的粒子删掉
  const ident = new b2Transform(); ident.SetIdentity();
  function fill(pool: Pool) {
    const k = C.POOL_INSET * r, n = pool.shell.length;
    const pts = inset(pool.shell, pool.shell.map((_, i) => i === n - 1 ? 0 : k));
    const shape = new b2PolygonShape();
    shape.Set(pts.map(p => new b2Vec2(p[0], p[1])), n);
    const gd = new b2ParticleGroupDef();
    gd.shape = shape; gd.flags = WATER;
    // 组的默认颜色是灰色：一给颜色，粒子系统就中途开颜色缓冲，之前建的粒子没有颜色项，压缩死粒子时会崩。不用颜色
    gd.color.SetRGBA(0, 0, 0, 0);
    ps.CreateParticleGroup(gd);
    for (const bar of pool.grate) ps.DestroyParticlesInShape(barShape(bar), ident);
    // 池子里的静态外形（机关加在地面上的码头、水底栅栏……）里面不能有水：灌水时按池壳的范围找出来，删掉里面的粒子
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pool.shell) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    for (let b = world.GetBodyList(); b; b = b.GetNext()) {
      if (b.GetType() !== b2BodyType.b2_staticBody) continue;
      for (let f = b.GetFixtureList(); f; f = f.GetNext()) {
        const sh = f.GetShape();
        if (f.IsSensor() || !(sh instanceof b2PolygonShape)) continue;
        const a = f.GetAABB(0);
        if (a.upperBound.x < x0 || a.lowerBound.x > x1 || a.upperBound.y < y0 || a.lowerBound.y > y1) continue;
        ps.DestroyParticlesInShape(sh, b.GetTransform());
      }
    }
  }

  // 删掉一个池子的水（车里的水不删：车会带着它走）
  function drain(pool: Pool, holder: Holder | null) {
    const pos = ps.GetPositionBuffer(), n = ps.GetParticleCount();
    for (let i = 0; i < n; i++) {
      const p = pos[i];
      if (p.x < pool.x0 - 1 || p.x > pool.x1 + 1 || p.y > pool.level + 2) continue;
      if (holder && kindAt(holder, p.x, p.y) === 3) continue;
      ps.DestroyParticle(i);
    }
  }

  // 粒子在车身局部网格的哪种格子里（0 外面 1 笔画 2 封闭 3 凹槽）
  function kindAt(h: Holder, x: number, y: number) {
    const b = h.body, sh = h.shape, g = sh.grid, p = b.GetPosition(), a = b.GetAngle(), c = Math.cos(a), s = Math.sin(a);
    const dx = x - p.x, dy = y - p.y;
    const lx = (c * dx + s * dy) / h.scale, ly = (-s * dx + c * dy) / h.scale;
    const i = Math.floor((lx - g.x0) / sh.cell), j = Math.floor((ly - g.y0) / sh.cell);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return 0;
    return g.kind[j * g.nx + i];
  }

  // ---- 雨：喷嘴高度和画面的龙门架一样（雨区最高的地面 + RAIN_NOZZLE） ----
  const rains = terrain.rains.map(z => {
    let top = -Infinity;
    for (let x = z.x0 - 0.5; x <= z.x1 + 0.5; x += 0.25) top = Math.max(top, terrain.groundY(x));
    return { z, nozzle: top + C.RAIN_NOZZLE };
  });
  let rainAcc = 0;
  const pd = { flags: WATER, position: new b2Vec2(), velocity: new b2Vec2(), lifetime: 0 };

  // 一直下雨的地方（机关的容器上方，比如吊桥的水桶）：不管镜头在哪都下，不然桶里的水多少要看镜头跟得多紧
  const always: [number, number][] = [];
  function spray(g: typeof rains[number], x0: number, x1: number, dt: number) {
    if (x1 <= x0) return;
    rainAcc += C.RAIN_RATE * (x1 - x0) * dt;
    while (rainAcc >= 1) {
      rainAcc -= 1;
      if (ps.GetParticleCount() >= C.PARTICLE_CAP - 8) continue;   // 到上限了：这一滴不发
      pd.position.Set(x0 + rand() * (x1 - x0), g.nozzle - rand() * 0.3);
      pd.velocity.Set(-0.6, -C.RAIN_SPEED);
      pd.lifetime = C.RAIN_LIFE;
      ps.CreateParticle(pd);
    }
  }
  function rain(dt: number, view: View) {
    for (const g of rains) {
      const x0 = Math.max(g.z.x0, view.x0), x1 = Math.min(g.z.x1, view.x1);
      spray(g, x0, x1, dt);
      // 镜头外的“一直下”的那几段（和镜头里的那段不重复）
      for (const [a0, a1] of always) {
        const b0 = Math.max(g.z.x0, a0), b1 = Math.min(g.z.x1, a1);
        if (b1 <= b0) continue;
        if (x1 <= x0 || b1 <= x0 || b0 >= x1) spray(g, b0, b1, dt);
        else { spray(g, b0, Math.min(b1, x0), dt); spray(g, Math.max(b0, x1), b1, dt); }
      }
    }
  }

  // ---- 分类：车里的水一直留着、池子里的一直留着、别的给寿命 ----
  // 机关的容器（水箱、吊桥的水桶）：倒进去的水一直留着，不然 STRAY_LIFE 秒后就没了。fn(x, y) 为真就留
  const keepers: ((x: number, y: number) => boolean)[] = [];
  let steps = 0, held = 0, leaked = 0;
  function classify(holder: Holder | null) {
    const pos = ps.GetPositionBuffer(), exp = ps.GetExpirationTimeBuffer(), n = ps.GetParticleCount();
    held = 0; leaked = 0;
    for (let i = 0; i < n; i++) {
      const p = pos[i];
      if (p.y < -60) { ps.DestroyParticle(i); continue; }
      const k = holder ? kindAt(holder, p.x, p.y) : 0;
      let keep = k === 3;
      if (k === 3) held++;
      else if (k === 2) leaked++;
      if (!keep) for (const o of pools) if (o.live && p.x > o.pool.x0 - 0.3 && p.x < o.pool.x1 + 0.3 && p.y < o.pool.level + 0.5) { keep = true; break; }
      if (!keep) for (const fn of keepers) if (fn(p.x, p.y)) { keep = true; break; }
      const finite = exp[i] > 0;
      if (keep && finite) ps.SetParticleLifetime(i, 0);
      else if (!keep && !finite) ps.SetParticleLifetime(i, C.STRAY_LIFE);
    }
  }

  // 每步在 world.Step 之前：建、删池子，下雨。x：车的位置；view：镜头范围（只在附近下雨）
  function before(dt: number, x: number, view: View, holder: Holder | null) {
    for (const o of pools) {
      const near = x > o.pool.x0 - C.POOL_AHEAD && x < o.pool.x1 + C.POOL_PAST;
      if (o.live) o.age += dt;
      if (near && !o.live) { fill(o.pool); o.live = true; o.age = 0; }
      else if (!near && o.live && (x > o.pool.x1 + C.POOL_PAST || x < o.pool.x0 - C.POOL_AHEAD - 6)) { drain(o.pool, holder); o.live = false; }
    }
    rain(dt, view);
  }
  // 每步在 world.Step 之后
  function after(holder: Holder | null) {
    if (++steps % CLASSIFY_EVERY === 0) classify(holder);
  }

  // 删掉某个区域里的粒子：新装上的封闭形状里面、刚套上的球里面（不然水就被关在里面了）
  const xf = new b2Transform();
  function clearInBody(body: b2Body) {
    xf.Copy(body.GetTransform());
    for (let f = body.GetFixtureList(); f; f = f.GetNext()) ps.DestroyParticlesInShape(f.GetShape(), xf);
  }
  function clearInside(h: Holder) {
    const pos = ps.GetPositionBuffer(), n = ps.GetParticleCount();
    for (let i = 0; i < n; i++) if (kindAt(h, pos[i].x, pos[i].y) === 2) ps.DestroyParticle(i);
  }
  // keep：这辆车车身凹槽里的水留着（套球的时候车里的水跟着车走）
  function clearCircle(cx: number, cy: number, R: number, keep?: Holder) {
    const pos = ps.GetPositionBuffer(), n = ps.GetParticleCount();
    for (let i = 0; i < n; i++) if (Math.hypot(pos[i].x - cx, pos[i].y - cy) < R && !(keep && kindAt(keep, pos[i].x, pos[i].y) === 3)) ps.DestroyParticle(i);
  }

  // 车身要被瞬移（套球时抬高、摆正）：grab 先记下凹槽里每个水粒子在车身上的位置（车身局部坐标），
  // 车挪完再 place 放回车身上同样的地方。只改位置，不加力；不然车底一下“插进”水里，把水挤飞、把车顶起来
  function grab(h: Holder) {
    const pos = ps.GetPositionBuffer(), n = ps.GetParticleCount(), out: number[] = [], b = h.body;
    const lp = new b2Vec2();
    for (let i = 0; i < n; i++) if (kindAt(h, pos[i].x, pos[i].y) === 3) { b.GetLocalPoint(pos[i], lp); out.push(i, lp.x, lp.y); }
    return out;
  }
  function place(h: Holder, got: number[]) {
    const pos = ps.GetPositionBuffer(), b = h.body;
    for (let k = 0; k < got.length; k += 3) b.GetWorldPoint({ x: got[k + 1], y: got[k + 2] }, pos[got[k]]);
  }

  // 往车身凹槽里倒水（工具、标定用）：凹槽格里按粒子间距铺，从低往高铺到 frac 成
  function pour(h: Holder, frac: number) {
    const sh = h.shape, g = sh.grid, stride = 0.75 * 2 * r, b = h.body;
    const cells: number[] = [];
    for (let k = 0; k < g.nx * g.ny; k++) if (g.kind[k] === 3) cells.push(k);
    if (!cells.length) return 0;
    let y0 = Infinity, y1 = -Infinity;
    for (const k of cells) { const y = g.y0 + (((k / g.nx) | 0) + 0.5) * sh.cell; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const ymax = y0 - sh.cell / 2 + (y1 - y0 + sh.cell) * frac;
    let made = 0;
    const w = new b2Vec2();
    for (let y = g.y0 + stride / 2; y < ymax; y += stride) {
      for (let x = g.x0 + stride / 2; x < g.x0 + g.nx * sh.cell; x += stride) {
        const i = Math.floor((x - g.x0) / sh.cell), j = Math.floor((y - g.y0) / sh.cell);
        if (g.kind[j * g.nx + i] !== 3) continue;
        b.GetWorldPoint({ x: x * h.scale, y: y * h.scale }, w);
        pd.position.Copy(w);
        b.GetLinearVelocityFromWorldPoint(w, pd.velocity);
        pd.lifetime = 0;
        if (ps.CreateParticle(pd) >= 0) made++;
      }
    }
    return made;
  }

  // 画面用：{ pos: [x0, y0, ...], count, radius, vel }（数组每帧复用）
  let fpos = new Float32Array(0), fvel = new Float32Array(0);
  function feed() {
    const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), vel = ps.GetVelocityBuffer();
    if (fpos.length < n * 2) { fpos = new Float32Array(n * 2 + 256); fvel = new Float32Array(n * 2 + 256); }
    for (let i = 0; i < n; i++) { fpos[2 * i] = pos[i].x; fpos[2 * i + 1] = pos[i].y; fvel[2 * i] = vel[i].x; fvel[2 * i + 1] = vel[i].y; }
    return { pos: fpos, count: n, radius: r, vel: fvel };
  }

  // 某个池子现在活着吗（建了水）
  const liveAt = (x: number) => pools.some(o => o.live && x > o.pool.x0 && x < o.pool.x1);
  // x 处的池子灌上水几秒了（没灌是 -1）。刚灌的水挤得紧，头一秒往上涌（几米每秒）
  const ageAt = (x: number) => { const o = pools.find(q => q.live && x > q.pool.x0 && x < q.pool.x1); return o ? o.age : -1; };

  return {
    ps, iterations, before, after, classify, feed, pour, grab, place, clearInBody, clearInside, clearCircle, liveAt, ageAt, kindAt,
    held: () => held,          // 车身凹槽里的粒子数（每 CLASSIFY_EVERY 步更新）
    leaked: () => leaked,      // 漏进封闭气舱的粒子数（应该是 0，测试用）
    count: () => ps.GetParticleCount(),
    keep: (fn: (x: number, y: number) => boolean) => { keepers.push(fn); },
    alwaysRain: (x0: number, x1: number) => { always.push([x0, x1]); },
  };
}

export type Fluid = ReturnType<typeof createFluid>;
