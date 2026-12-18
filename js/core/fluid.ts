// 水：LiquidFun 的粒子（@box2d/particles）。水池、雨、车里接到的水、喷射装置喷出的水都是同一个粒子系统里的粒子，
// 浮力、阻力、划水、车里的水的重量和晃动全由引擎算。这里只管粒子的生和死：
//   水池   车接近（离左岸 POOL_AHEAD 米）时按池子的截面灌满粒子，开过右岸 POOL_PAST 米以后删掉，控制粒子总数；
//   雨     喷淋龙门架的喷嘴（雨区最高的地面上方 RAIN_NOZZLE 米）往下发射粒子，带寿命，没接住的到时间就消失；
//   分类   每隔几步看一遍：在车身凹槽里的粒子（接住的雨、灌进来的池水）一直留着，并且计数（车上有多少水，只是读数）；
//          在活着的池子里的粒子一直留着；其他的（溅出去的、洒在地上的）给一个寿命，到时间消失；
//   落地   雨、溅出池子的散水碰到地面（雨还有车和机关的外面）就删掉（渗掉、碎掉），画面上记一个水花（见 soak）。
// 粒子硬上限 PARTICLE_CAP：到了上限就不再发雨。
import { b2BodyType, b2PolygonShape, b2Transform, b2Vec2 } from '@box2d/core';
import type { b2Body, b2World } from '@box2d/core';
import { b2ParticleFlag, b2ParticleGroupDef, b2ParticleSystemDef } from '@box2d/particles/dist/particles/src';
import type { b2ParticleSystem } from '@box2d/particles/dist/particles/src';
import C = require('./config');
import { WATER } from './water';
export { WATER };
import type { Pool, Shape, Terrain, View } from './types';

const CLASSIFY_EVERY = 6;   // 每几步分类一次（改寿命会让引擎重排寿命表，别每步都改）
// 粒子的 userData：雨（喷嘴发出来、还没落进车里、池子里、容器里的）、散水（离开了池子、车、容器的水）。别的（池水、车里的水、喷射装置和水炮的水）不标
const RAIN = 1, STRAY = 2;
const SPLASH_N = 64;        // 画面上同时记着的水花（落地删掉的雨）最多几个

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

export function createFluid(world: b2World, terrain: Terrain, rand: () => number) {
  const ps: b2ParticleSystem = world.CreateParticleSystem(particleDef());
  ps.SetDestructionByAge(true);
  const r = C.PARTICLE_RADIUS;
  const iterations = world.CalculateReasonableParticleIterations(C.PHYSICS_DT);

  // ---- 水池 ----
  const pools = terrain.pools.map(pool => ({ pool, live: false, age: 0 }));   // age：灌上水以后过了几秒

  // 灌满一个池子。粒子按六角格一行一行地摆，从设计水面往下，每行的间距按深度一点点变密：深处的粒子本来就要被上面的水压得紧一点
  // （LiquidFun 的压力 = 粒子的 weight 超过 1 的部分，六角格间距 a 时 weight = 6(1 - a/直径)，按 POOL_FILL_G 每米多 weight 摆）。
  // 这样灌好的水一开始就差不多是压好、静止的样子，不会像原来那样（方格、各处一样密）一放开就塌下去、往岸坡上冲。
  // 范围是真正的地面（池壳底的边）以上，离地面和格栅横条 POOL_FILL_GAP 以外：引擎算粒子离一条边多远时不分上下，
  // 贴着横条（上面、下面都算）建的粒子会被一下弹开——原来灌水时岸坡上喷 2～3 米高，就是这个
  function fill(pool: Pool) {
    const d = 2 * r, G = C.POOL_FILL_G, gap = C.POOL_FILL_GAP;
    const seg = terrain.points.filter((p, i, a) => i + 1 < a.length && a[i + 1][0] >= pool.x0 - 1 && p[0] <= pool.x1 + 1);
    seg.push(terrain.points[terrain.points.indexOf(seg[seg.length - 1]) + 1]);
    // 最深处：按地面高度量（地形的折线在竖壁处可能有往下伸很远的点，不能拿点的最低值）
    let ylo = Infinity;
    for (let x = pool.x0; x <= pool.x1; x += 0.1) ylo = Math.min(ylo, terrain.groundY(x));
    const close = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      return Math.hypot(x - ax - dx * t, y - ay - dy * t) < gap;
    };
    const near = (x: number, y: number) => {
      for (let i = 0; i + 1 < seg.length; i++) if (close(x, y, seg[i][0], seg[i][1], seg[i + 1][0], seg[i + 1][1])) return true;
      for (const [ax, ay, bx, by] of pool.grate) if (close(x, y, ax, ay, bx, by)) return true;
      return false;
    };
    const P: b2Vec2[] = [];
    for (let y = pool.level + C.POOL_FILL_TOP, j = 0; y > ylo; j++) {
      const a = d * (1 - (1 + G * Math.max(0, pool.level - y)) / 6);
      for (let x = pool.x0 + (j % 2 ? a / 2 : 0) + 0.01; x < pool.x1; x += a) if (y > terrain.groundY(x) && !near(x, y)) P.push(new b2Vec2(x, y));
      y -= a * Math.sqrt(3) / 2;
    }
    const gd = new b2ParticleGroupDef();
    gd.flags = WATER; gd.positionData = P; gd.particleCount = P.length;
    // 组的默认颜色是灰色：一给颜色，粒子系统就中途开颜色缓冲，之前建的粒子没有颜色项，压缩死粒子时会崩。不用颜色
    gd.color.SetRGBA(0, 0, 0, 0);
    ps.CreateParticleGroup(gd);
    // 池子里的静态外形（机关加在地面上的码头、水底栅栏……）里面不能有水：灌水时按池子的范围找出来，删掉里面的粒子
    const x0 = pool.x0 - 0.5, x1 = pool.x1 + 0.5, y0 = ylo - 0.5, y1 = pool.level + 1;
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
  const pd = { flags: WATER, position: new b2Vec2(), velocity: new b2Vec2(), lifetime: 0, userData: undefined as number | undefined };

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
      pd.userData = RAIN;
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
  // 这一点的水留着吗（活着的池子里、机关的容器里；车身凹槽另外看）
  function kept(x: number, y: number) {
    for (const o of pools) if (o.live && x > o.pool.x0 - 0.3 && x < o.pool.x1 + 0.3 && y < o.pool.level + 0.5) return true;
    for (const fn of keepers) if (fn(x, y)) return true;
    return false;
  }
  let steps = 0, held = 0, leaked = 0;
  function classify(holder: Holder | null) {
    const pos = ps.GetPositionBuffer(), exp = ps.GetExpirationTimeBuffer(), n = ps.GetParticleCount(), ud = ps.GetUserDataBuffer<number | undefined>();
    held = 0; leaked = 0;
    for (let i = 0; i < n; i++) {
      const p = pos[i];
      if (p.y < -60) { ps.DestroyParticle(i); continue; }
      const k = holder ? kindAt(holder, p.x, p.y) : 0;
      if (k === 3) held++;
      else if (k === 2) leaked++;
      const keep = k === 3 || kept(p.x, p.y);
      const finite = exp[i] > 0;
      if (keep) { if (finite) ps.SetParticleLifetime(i, 0); ud[i] = undefined; }      // 接住了：不再是雨、散水
      else if (!finite) { ps.SetParticleLifetime(i, C.STRAY_LIFE); ud[i] = STRAY; }   // 离开池子、车、容器的水
    }
  }

  // ---- 落地：雨和散水碰到地面就删掉 ----
  // 引擎里粒子和刚体之间的压力接触像一根弹簧：粒子靠近刚体时有阻尼，弹回去时没有。成片的水互相压着、拖着，看不出来；
  // 一颗一颗的雨落到地上就被弹起来（4-2：87% 的雨弹起 0.3 米以上，中位 0.68 米；阻尼加到 1 也还有 64%），像一地乱跳的珠子。
  // 真的雨落地就碎了、渗进地里、顺着地面流走。所以每步之后看引擎的粒子-刚体接触：
  //   雨碰到地面和机关、散水碰到地面，并且不在池子、容器里，就删掉（只是删粒子，不加力），删的地方记一个水花给画面（不进物理）。
  //   碰到车的雨不删：打在车身边沿上弹进凹槽的雨也是接到的雨，删了的话 4-2 接的雨少两成（30～42 滴变成 18～33 滴），
  //   关卡接雨的星是按原来的接法定的。车的零件由 isCar 判断（physics.ts 给）
  const splash = new Float32Array(SPLASH_N * 3);   // [x, y, 时刻] 环形
  let nsplash = 0;
  let isCar: (b: b2Body) => boolean = () => false;
  function soak() {
    const nc = ps.GetBodyContactCount();
    if (!nc) return;
    const bc = ps.GetBodyContacts(), ud = ps.GetUserDataBuffer<number | undefined>(), flags = ps.GetFlagsBuffer(), pos = ps.GetPositionBuffer();
    const t = steps * C.PHYSICS_DT, D = 2 * r;
    for (let k = 0; k < nc; k++) {
      const c = bc[k], i = c.index, tag = ud[i];
      if (!tag || flags[i] & b2ParticleFlag.b2_zombieParticle) continue;
      if (tag === STRAY ? c.body.GetType() !== b2BodyType.b2_staticBody : isCar(c.body)) continue;
      const p = pos[i];
      if (kept(p.x, p.y)) continue;
      ps.DestroyParticle(i);
      // 水花画在碰到的那一点（粒子中心顺着接触法线走到刚体表面）
      const d = (1 - c.weight) * D, j = (nsplash++ % SPLASH_N) * 3;
      splash[j] = p.x + c.normal.x * d; splash[j + 1] = p.y + c.normal.y * d; splash[j + 2] = t;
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
    soak();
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

  // 往车身凹槽里倒水（工具、标定用）：凹槽格里按六角格铺（间距是粒子刚好不互相挤的 5/6 直径，和灌池子一样；
  // 按 0.75 直径的方格铺的话，方格一放开就塌成六角格、挤得 weight 超过 1，水从槽里炸出来，把车顶飞），从低往高铺到 frac 成
  function pour(h: Holder, frac: number) {
    const sh = h.shape, g = sh.grid, a = 2 * r * 5 / 6 / h.scale, b = h.body;
    const cells: number[] = [];
    for (let k = 0; k < g.nx * g.ny; k++) if (g.kind[k] === 3) cells.push(k);
    if (!cells.length) return 0;
    let y0 = Infinity, y1 = -Infinity;
    for (const k of cells) { const y = g.y0 + (((k / g.nx) | 0) + 0.5) * sh.cell; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const ymax = y0 - sh.cell / 2 + (y1 - y0 + sh.cell) * frac;
    let made = 0;
    const w = new b2Vec2();
    for (let y = g.y0 + a / 2, row = 0; y < ymax; y += a * Math.sqrt(3) / 2, row++) {
      for (let x = g.x0 + (row % 2 ? a : a / 2); x < g.x0 + g.nx * sh.cell; x += a) {
        const i = Math.floor((x - g.x0) / sh.cell), j = Math.floor((y - g.y0) / sh.cell);
        if (g.kind[j * g.nx + i] !== 3) continue;
        b.GetWorldPoint({ x: x * h.scale, y: y * h.scale }, w);
        pd.position.Copy(w);
        b.GetLinearVelocityFromWorldPoint(w, pd.velocity);
        pd.lifetime = 0;
        pd.userData = undefined;
        if (ps.CreateParticle(pd) >= 0) made++;
      }
    }
    return made;
  }

  // 画面用：{ pos: [x0, y0, ...], count, radius, vel, splash, splashes, now }（数组每帧复用）。这一步刚删掉的粒子（引擎下一步才真删）不给。
  // splash：落地的水花 [x, y, 时刻]×splashes（环形，最多 SPLASH_N 个，时刻和 now 同一个钟，秒）
  let fpos = new Float32Array(0), fvel = new Float32Array(0);
  function feed() {
    const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), vel = ps.GetVelocityBuffer(), flags = ps.GetFlagsBuffer();
    if (fpos.length < n * 2) { fpos = new Float32Array(n * 2 + 256); fvel = new Float32Array(n * 2 + 256); }
    let m = 0;
    for (let i = 0; i < n; i++) {
      if (flags[i] & b2ParticleFlag.b2_zombieParticle) continue;
      fpos[2 * m] = pos[i].x; fpos[2 * m + 1] = pos[i].y; fvel[2 * m] = vel[i].x; fvel[2 * m + 1] = vel[i].y; m++;
    }
    return { pos: fpos, count: m, radius: r, vel: fvel, splash, splashes: Math.min(nsplash, SPLASH_N), now: steps * C.PHYSICS_DT };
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
    carTest: (fn: (b: b2Body) => boolean) => { isCar = fn; },   // 哪些刚体是车的零件（落地删雨时不算）
  };
}

export type Fluid = ReturnType<typeof createFluid>;
