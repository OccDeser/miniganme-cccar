// 一局游戏的规则：开局前定好三个零件，中途只能靠道具改变（重画、球、装置），路上能捡道具箱；计时、接雨、终点和评星。
// 雨和水都是物理引擎里的粒子（physics.ts、fluid.ts）；“接到的雨” = 终点时车身凹槽里的水粒子数。
// 不依赖画面和平台，可以在 node 里直接跑。
import C = require('./config');
import LEVELS = require('./levels');
import { skillOf } from './skills';
import { buildTerrain } from './terrain';
import { createPhysics } from './physics';
import { createProps } from './props';
import { ENDLESS_STUCK_END } from './endless';
import type { EffectKind, Level, PartSpec, Rain, Role, Session, SessionEvent, Setup } from './types';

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
  // 关卡机关：地面、粒子系统、池子都建好以后再建（机关要往下找地面、读水位）
  phys.attachProps(createProps(phys.world, phys.ps, def.props || [], phys.ground));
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
    }
    // 机关的事（闸门开了、桥断了、水箱满了……）转给画面层
    for (const pe of phys.propEvents()) s.events.push({ type: 'prop', prop: pe });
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

  function finish(win: boolean) {
    if (s.swap) s.swap = null;
    s.state = win ? 'win' : 'lose';
    const rainCaught = rain.caught();
    let stars = 0;
    if (win) {
      stars = 1;
      if (s.time <= def.targetTime) stars++;
      if (rainCaught >= def.targetRain) stars++;
    }
    s.result = { win, time: s.time, rain: rainCaught, mass: phys.weight().kg, stars, changes: s.changes, kinds: s.used.size, itemsUsed: s.itemsUsed,
      distance: Math.max(0, Math.floor(phys.x())), endless: !!def.endless };
    s.events.push({ type: win ? 'win' : 'lose' });
  }

  // 无尽模式里主动结束（暂停菜单里的“结束”）
  s.giveUp = function () { if (s.state === 'play') finish(false); };
  s.progress = () => Math.max(0, Math.min(1, phys.x() / terrain.finishX));
  s.stuck = () => phys.car.stuckTime > C.STUCK_HINT_AFTER;
  return s;
}

