// 一局游戏的规则：开局前定好三个零件，中途只能靠道具改变（重画、球、装置），路上能捡道具箱；计时、接雨、终点和评星。
// 雨和水都是物理引擎里的粒子（physics.ts、fluid.ts）；“接到的雨” = 终点时车身凹槽里的水粒子数。
// 评星：★ 到终点；★★ 用时 ≤ targetTime；★★★ 关卡的附加要求 star3Rule（见 types.ts 的 Star3Rule），和前两颗互不相干。
// 不依赖画面和平台，可以在 node 里直接跑。
import { b2BodyType } from '@box2d/core';
import type { b2Body } from '@box2d/core';
import C = require('./config');
import LEVELS = require('./levels');
import { skillOf } from './skills';
import { buildTerrain } from './terrain';
import { createPhysics } from './physics';
import { PROPS, createProps } from './props';
import { ENDLESS_STUCK_END } from './endless';
import type { Props, PropDef, PropEvent, PropHandle } from './props';
import type { EffectKind, Level, PartSpec, Pool, PropsHost, Rain, Role, Session, SessionEvent, Setup } from './types';

export { LEVELS };
export const ROLES: Role[] = ['rear', 'body', 'front'];
export const ROLE_NAME: Record<Role, string> = { front: '前轮', rear: '后轮', body: '车身' };

// level：关卡序号，或者一份关卡定义（无尽模式、每日挑战）
// setup：开局的三个零件 { front, rear, body }，不给就用关卡默认的；opt.seed：雨的随机种子（不给就是固定的 1，模拟可重复）
export function createSession(level: number | Level, setup?: Partial<Setup> | null, opt?: { seed?: number }): Session {
  opt = opt || {};
  const def = typeof level === 'object' ? level : LEVELS[level];
  const levelIndex = typeof level === 'object' ? -1 : level;
  const start = Object.assign({}, def.start, setup || {});
  const terrain = buildTerrain(def);
  const phys = createPhysics(terrain, start, { seed: opt.seed });
  // 关卡机关：地面、粒子系统建好以后再建（机关要往下找地面、读水位）。
  // 浮在水池里的机关（拦网、浮桥、木箱）要等池子灌上水再建：池子是车开近了才灌的（fluid.ts），
  // 先建的话它们会掉到空池底，灌水时粒子又生在它们里面（机关的测试也是先灌水再放机关）
  const defs: PropDef[] = (def.props || []).map((d, i) => Object.assign({}, d, { id: d.id || d.type + (i + 1) }));
  const later = new Map<Pool, PropDef[]>();
  const floats = (d: PropDef) => d.type === 'boom' || d.type === 'pontoon' || d.type === 'crate';
  const poolOf = (d: PropDef): Pool | null => {
    if (!floats(d)) return null;
    const span = d.type === 'pontoon' ? (d.span ?? 10) : 0;
    return terrain.poolAt(d.x + span / 2) || terrain.poolAt(d.x + 0.3);
  };
  for (const d of defs) { const pool = poolOf(d); if (pool) { if (!later.has(pool)) later.set(pool, []); later.get(pool)!.push(d); } }
  const hosts: Props[] = [createProps(phys.world, phys.ps, defs.filter(d => !poolOf(d)), phys.ground)];
  const host: PropsHost = {
    events: [] as PropEvent[],
    step(dt) { for (const h of hosts) { h.step(dt); if (h.events.length) host.events.push(...h.events.splice(0)); } },
    views() { return hosts.length === 1 ? hosts[0].views() : ([] as ReturnType<Props['views']>).concat(...hosts.map(h => h.views())); },
    destroy() { for (const h of hosts) h.destroy(); },
  };
  phys.attachProps(host);
  // 水箱、吊桥水桶里倒进去的水一直留着（fluid.ts 默认只留车里和池子里的水，别的几秒后消失）。容器的尺寸和 props.ts 里一样算
  for (const p of hosts[0].list) {
    const d = p.def as any;
    if (p.type === 'tank') {
      const h = d.h ?? 1.6, wl = d.wall ?? 0.12, need = d.need ?? 40, per = PROPS.DROP_AREA * phys.ps.GetParticleStride() ** 2;
      const w = d.w ?? Math.max(2.4, need * 1.3 * per / (h - wl) + 2 * wl), yb = terrain.groundY(d.x) + (d.y ?? 0);
      phys.liquid.keep((x, y) => x > d.x - w / 2 && x < d.x + w / 2 && y > yb && y < yb + h + 0.3);
    } else if (p.type === 'drawbridge') {
      const [bw, bh] = d.bucket ?? [1.4, 1.3], bucket = p.bodies[1];
      phys.liquid.keep((x, y) => { const q = bucket.GetPosition(); return Math.abs(x - q.x) < bw / 2 && y > q.y - bh / 2 && y < q.y + bh / 2 + 0.3; });
      // 水桶上方的雨不看镜头一直下：桥什么时候放下只看开局后过了多久，游戏里和工具里一样
      const q0 = bucket.GetPosition();
      phys.liquid.alwaysRain(q0.x - bw / 2 - 0.4, q0.x + bw / 2 + 0.4);
    }
  }
  // 池子灌上水以后再建池子里的机关。刚灌的水挤得紧，头一秒往上涌（几米每秒），很轻的浮桥会被整个掀到两米高、落下来摆成什么样每局都不一样。
  // 所以机关跟着池子一起建（画面上一直在），但先是静止的，等池子灌上水 FLOAT_SETTLE 秒、水平静了再放开
  const FLOAT_SETTLE = 1.0;
  const held: { x: number; bodies: b2Body[] }[] = [];
  function wakeProps() {
    for (const [pool, list] of later) {
      const mid = (pool.x0 + pool.x1) / 2;
      if (!phys.liquid.liveAt(mid)) continue;
      const h = createProps(phys.world, phys.ps, list, phys.ground);
      hosts.push(h);
      later.delete(pool);
      const bodies = ([] as b2Body[]).concat(...h.list.map(p => p.bodies)).filter(b => b.GetType() === b2BodyType.b2_dynamicBody);
      for (const b of bodies) b.SetType(b2BodyType.b2_staticBody);
      held.push({ x: mid, bodies });
    }
  }
  function release() {
    for (let i = held.length - 1; i >= 0; i--) {
      if (phys.liquid.ageAt(held[i].x) < FLOAT_SETTLE) continue;
      for (const b of held[i].bodies) b.SetType(b2BodyType.b2_dynamicBody);
      held.splice(i, 1);
    }
  }
  wakeProps();
  const propList = (): PropHandle[] => ([] as PropHandle[]).concat(...hosts.map(h => h.list));
  // 雨的旧接口：接到的雨 = 车里的水粒子数（画面有粒子水时不画雨丝，drops、splashes 一直是空的）
  const rain: Rain = { caught: () => phys.car.drops, drops: [], splashes: [], vx: 0 };
  const items0 = def.items || {};

  // 数据先放好，方法在下面一个个挂上去
  const s = {
    def, levelIndex, terrain, phys, rain,
    setup: Object.assign({}, start),
    parts: Object.assign({}, start),
    items: { swap: items0.swap || 0, ball: items0.ball || 0, skill: items0.skill || 0 },
    gadgets: Object.assign({ fly: 0, dash: 0, jump: 0, float: 0, steady: 0, grow: 0 }, def.gadgets || {}),
    time: 0,                // 游戏时间（慢放时走得慢）
    realTime: 0,
    swap: null,             // 正在用“换字”：{ role, applied: null 或 { at } }
    changes: 0,
    used: new Set([start.front, start.rear, start.body]),
    itemsUsed: 0,
    ink: phys.car.rear.shape.inkLength + phys.car.body.shape.inkLength + phys.car.front.shape.inkLength,
    wet: false,             // 车身泡进过水里（第三颗星“不沾水”）
    hit: false,             // 被摆锤撞到过（第三颗星“不被撞到”）
    state: 'play',          // play / win / lose
    result: null,
    events: [] as SessionEvent[],   // 给画面层的提示：{ type, ... }
  } as Session;
  let acc = 0, lastEffect: EffectKind | null = null;

  const effect = () => phys.car.effect;
  s.effect = effect;
  // 车重读数（HUD）：{ kg 整车含水, water 水的千克, cap 车身凹槽装满的千克数, drops 车里的水粒子数 }
  s.weight = () => phys.weight();
  // 画面用的粒子水：{ pos, count, radius, vel }（world-view 每帧取一次）
  s.fluid = () => phys.fluid();
  s.busy = () => !!(phys.car.effect || s.swap);
  // 车上带技能的部位
  s.skillRoles = () => ROLES.filter(r => skillOf(s.parts[r]));
  s.canUse = item => s.state === 'play' && s.items[item] > 0 && !s.busy() && (item !== 'skill' || s.skillRoles().length > 0);

  function apply(role: Role, ch: PartSpec) {
    if (!phys.setPart(role, ch)) return false;
    s.parts[role] = ch;
    s.ink += phys.car[role].shape.inkLength;   // 重画的那一笔也算墨
    s.used.add(ch);
    s.changes++;
    s.events.push({ type: 'changed', role, ch });
    return true;
  }

  // ---- 道具：换字 ----
  // 开始写字（游戏变慢）。写之前取消不扣道具
  s.beginSwap = function (role) {
    if (!s.canUse('swap')) return false;
    s.swap = { role: role || 'front', applied: null };
    return true;
  };
  s.swapRole = function (role) { if (s.swap && !s.swap.applied) s.swap.role = role; };
  // 写好一个字。第一次换上扣一个道具；之后一小段时间内可以纠正（换成候选里的其他字），不再扣
  s.swapWrite = function (ch) {
    const w = s.swap;
    if (!w || s.state !== 'play') return 'closed';
    if (!w.applied) {
      if (!apply(w.role, ch)) return 'invalid';
      s.items.swap--; s.itemsUsed++;
      w.applied = { at: s.realTime };
      return 'applied';
    }
    if (s.realTime - w.applied.at > C.SWAP_CORRECT) return 'closed';
    if (!apply(w.role, ch)) return 'invalid';
    s.changes--;   // 纠正不算多换一次
    return 'corrected';
  };
  s.endSwap = function () {
    if (!s.swap) return;
    s.swap = null;
    s.events.push({ type: 'swap-end' });
  };
  s.swapLeft = () => (s.swap && s.swap.applied ? Math.max(0, C.SWAP_CORRECT - (s.realTime - s.swap.applied.at)) : null);

  // ---- 道具：球 ----
  s.useBall = function () {
    if (!s.canUse('ball') || !phys.useEffect('ball')) return false;
    s.items.ball--; s.itemsUsed++;
    s.events.push({ type: 'effect', kind: 'ball' });
    return true;
  };

  // ---- 道具：技能。role 为要激活的那个字所在的部位 ----
  s.useSkill = function (role) {
    const kind = skillOf(s.parts[role]);
    if (!kind || !s.canUse('skill') || !phys.useEffect(kind)) return false;
    s.items.skill--; s.itemsUsed++;
    s.events.push({ type: 'effect', kind, role, ch: s.parts[role] });
    return true;
  };

  // ---- 装置：按种类计数，路上捡或开局带；点一下就装上，用掉一个 ----
  s.canUseGadget = kind => s.state === 'play' && s.gadgets[kind] > 0 && !s.busy();
  s.useGadget = function (kind) {
    if (!s.canUseGadget(kind) || !phys.useEffect(kind)) return false;
    s.gadgets[kind]--; s.itemsUsed++;
    s.events.push({ type: 'effect', kind });
    return true;
  };

  // dt：真实经过的秒数；view：镜头范围，用来只在附近下雨
  s.update = function (dt, view) {
    if (s.state !== 'play') return;
    dt = Math.min(dt, 0.1);
    s.realTime += dt;
    if (s.swap && s.swap.applied && s.realTime - s.swap.applied.at > C.SWAP_CORRECT) s.endSwap();
    const gdt = s.swap ? dt * C.SWAP_SLOWMO : dt;
    acc += gdt;
    phys.setView(view || null);
    while (acc >= C.PHYSICS_DT) {
      acc -= C.PHYSICS_DT;
      s.time += C.PHYSICS_DT;
      phys.step(C.PHYSICS_DT);
      if (later.size) wakeProps();
      if (held.length) release();
    }
    // 机关的事（闸门开了、桥断了、水箱满了……）转给画面层
    for (const pe of phys.propEvents()) s.events.push({ type: 'prop', prop: pe });
    if (phys.car.submerged) s.wet = true;
    if (!s.hit && hitBy('pendulum')) s.hit = true;
    const e = effect();
    if (lastEffect && !e) s.events.push({ type: 'effect-end', kind: lastEffect });
    lastEffect = e ? e.kind : null;

    const x = phys.x();
    for (const p of terrain.pickups) {
      if (!p.taken && Math.abs(x - p.x) < 1.5) {
        p.taken = true;
        if (p.gadget) s.gadgets[p.gadget]++;
        else s.items[p.item]++;
        s.events.push({ type: 'pickup', item: p.item, gadget: p.gadget });
      }
    }
    if (x >= terrain.finishX) finish(true);
    else if (s.time >= def.timeLimit) finish(false);
    else if (def.endless && phys.car.stuckTime > ENDLESS_STUCK_END) finish(false);
  };

  // 车（任何一个零件）正碰着某种机关
  function hitBy(type: string) {
    for (const p of [phys.car.body, phys.car.front, phys.car.rear]) {
      for (let e = p.b.GetContactList(); e; e = e.next) {
        const t = e.other.GetUserData().propTag;
        if (t && t.type === type && e.contact.IsTouching()) return true;
      }
    }
    return false;
  }
  // 终点水箱里的水（滴），几个水箱加起来
  const tankFill = () => propList().filter(h => h.type === 'tank').reduce((a, h) => a + h.state().fill, 0);

  // 第三颗星：star3Rule 里写了的几条都要满足。没写 star3Rule 的旧关卡按 targetRain（接雨）算
  function star3(rainCaught: number): boolean {
    const r = def.star3Rule;
    if (!r) return def.targetRain != null && def.targetRain > 0 && rainCaught >= def.targetRain;
    if (r.ink != null && s.ink > r.ink + 1e-6) return false;
    if (r.water != null && rainCaught < r.water) return false;
    if (r.tank != null && tankFill() < r.tank) return false;
    if (r.noItems && s.itemsUsed > 0) return false;
    if (r.dry && s.wet) return false;
    if (r.noHit && s.hit) return false;
    if (r.noFlip && phys.car.resets > 0) return false;
    if (r.intact && propList().some(h => h.type === 'plankbridge' && h.state().broken)) return false;
    return true;
  }

  function finish(win: boolean) {
    if (s.swap) s.swap = null;
    s.state = win ? 'win' : 'lose';
    const rainCaught = rain.caught(), ok3 = star3(rainCaught);
    let stars = 0;
    if (win) {
      stars = 1;
      if (s.time <= def.targetTime) stars++;
      if (ok3) stars++;
    }
    s.result = { win, time: s.time, rain: rainCaught, mass: phys.weight().kg, stars, star3: ok3, ink: s.ink, tank: tankFill(),
      changes: s.changes, kinds: s.used.size, itemsUsed: s.itemsUsed,
      distance: Math.max(0, Math.floor(phys.x())), endless: !!def.endless };
    s.events.push({ type: win ? 'win' : 'lose' });
  }

  // 无尽模式里主动结束（暂停菜单里的“结束”）
  s.giveUp = function () { if (s.state === 'play') finish(false); };
  s.progress = () => Math.max(0, Math.min(1, phys.x() / terrain.finishX));
  s.stuck = () => phys.car.stuckTime > C.STUCK_HINT_AFTER;
  s.propList = propList;
  return s;
}

