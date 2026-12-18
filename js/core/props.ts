// 关卡机关（docs/level-design.md 第 2 节，#19）。每个机关都是引擎里的真东西：刚体、关节（转动、棱柱、滑轮、距离）、
// 关节马达和弹簧、接触、粒子。这里不给任何物体加力、加力矩、改速度：力全由引擎算。
// 这里只做三件“规则”上的事：关节反力超过上限就拆掉关节（断桥）；按状态改关节的限位或马达（弹簧板扳机、升降台换向）；
// 数粒子（水桶、水箱）、读接触冲量（称重读数）。
//
// 单位：米、秒、千克，y 向上，重力 (0, -10)。粒子系统的密度 = 1，但粒子水静下来会被压实（深 4 米的池子里一滴只占 0.5 × 粒子间距²，浅水箱里 0.65），
// 实测等效密度 1.8～2：密度 1.0 的木块吃水六成，1.7 悬着，2.0 以上才沉（tools/props-test.ts 里沉底的车都按 ≥ 2.5 配）。
//
// 用法（#18 的 physics 建好世界、地面、粒子系统、水池之后）：
//   const props = createProps(world, ps, level.props, ground);
//   每步 world.Step(dt, …) 之后 props.step(dt)；画面每帧 props.views()；props.events 里的事件游戏层取走（取完清空）；
//   换关 props.destroy()。
//
// PropDef：{ type, x, y?, id?, ...参数 }。x 是沿赛道的米数；y 相对 x 处的地面高度（地面高度是往 ground 刚体上打射线得到的）。
// 每个参数都有默认值。各类型的参数（括号里是默认值）：
//   crate        x 中心；y 底面离地（0）；w（1.5）h（1.5，比轮子矮的箱子车直接爬过去）；material 'wood'（浮，密度 0.5）| 'steel'（沉，密度 4）；density；friction（0.6）
//   seesaw       x 支点；y 支点离地高（0.9；跨坑的跷跷板从坑底算）；len 板长（6）；thick（0.16）；density（1.2）；down 'left'（左端着地）| 'right'；
//                bearing 轴承摩擦（3 牛·米：马达速度 0、限扭矩，没人压着时板停在原处不晃）
//   weighbridge  x 称重台左端；y 台面离地高（0.45，空载时）；w 台长（4.8）；travel 台子能下沉多少（= y，压到底和路面平）；
//                need 开门要的重量（5 千克，含车里的水）；ramp 上台的引坡长（1.8）；gap 台子右端到闸门（0.25）；
//                gateH 闸门高（2.4：再矮，星形、桨叶轮子能扒着门顶翻过去）；lift 闸门升多高（3.4，比最高的车高）。台子和闸门用一根滑轮钢缆连着（b2PulleyJoint），闸门就是配重
//   plankbridge  x 左岸桥头；y 桥面离地（−0.5：桥面比两岸低半米，下桥要爬个坎，车在桥中间时关节受力最大，压断了车就掉下去）；span 跨度（5）；n 板数（span / 1 取整）；thick（0.18）；limit 限重（4.5 千克）；
//                density（0.6）；play 板间关节的转角余量（0.06 弧度）
//   pontoon      x 左岸（池边）；y 桥面相对左岸（默认自动：浮在 x 处的水面上）；span 两岸之间（10）；n 节数（span / 2.2 取整）；
//                thick 浮箱高（0.3，越厚载重越大）；density（0.25）；play 节间转角余量（0.35）。两头用松的缆拴在岸上的系缆桩，整串浮在水上。
//                事件 pontoonSink：哪一节桥面上漫了水（够铺半层水滴）持续 0.3 秒
//   boom         x 中心；y 浮木中心离地（默认自动：x 附近的水面）；len（2.4）；thick（0.5）；skirt 网裙深（0.9）；fence 浮木上的网栏高（1.0）；density（0.3）；
//                spread 画面上系缆的锚离浮木端头多远（1.0）；sink 浮木最多沉到建的时候的水面下几米（0.2）、lift 最多浮起几米（0.1）：
//                浮木套在两根桩上（滑动关节），只能在这一段里上下浮动，车顶不歪、压不下去，网下面留多高是定的
//   dock         x 码头的竖墙；y 墙顶相对墙后地面（0）；w 宽（2.5）；face 'left'（水在左边）| 'right'
//   springpad    x 中心；y 板面离地（0，扣着的时候）；w（4.4）；stroke 行程（0.6）；energy 弹簧放出的能量（300 焦：3 千克的车以 4.8 米/秒开上去飞过 6 米的坑，5 千克以上掉坑）；
//                rearm 弹完几秒后马达把板拉回去扣上（2.5）。扳机：0.15 秒内有两个物体（车的两个轮子）压过板，或者一个物体压满 0.8 秒
//   pendulum     x 支点；y 支点离地（5.2）；len 支点到锤心（3.6）；bob [宽, 高]（[0.9, 0.8]）；mass 锤重（5 千克）；
//                amp 摆幅（1.1 弧度，摆到头锤底离地 3.2 米，车从下面过得去）；motor 马达带着摆（true，false 就是自由摆）；
//                speed（1.6 弧度/秒）；torque（300）；hold 摆到头停几秒（1.2）；start 从哪头开始（1 右 / -1 左）。
//                被车顶住摆不动就往回摆（PEND_STALL）
//   elevator     x 中心；y 低位时台面离地（0）；rise 升多高（2.6）；w（3.2）；speed（1.0）；wait 两头停几秒（2）；force 马达力（600）；
//                start 'low' | 'high'
//   drawbridge   x 近岸桥头（桥放下时桥尖落在这里）；y 桥面离地（0）；span 桥长（6）；thick（0.3）；lean 收起时往后仰多少（0.12 弧度）；
//                need 桶里多少水桥就放下（1.2 千克）；bucketX 水桶中心相对 x（-2.4）；bucketTop 桶口相对路面（-0.5）；
//                bucket [宽, 高]（[1.4, 1.3]）；drop 桥放下时水桶下降多少（1.3）；sheave 导向滑轮相对 x 处路面（[-0.15, -0.35]）；
//                grate 水桶上面铺格栅（true）。铰链在对岸；钢缆从桥尖拉到近岸桥头下面的导向滑轮，再走到水桶。
//                桥收起时往后仰靠在限位上（自重压着）；桶里的水够重，缆把桥拉过竖直，桥就靠自重倒下来。
//                水桶在路面下面的井里（关卡地形要在 bucketX 处留一个坑），车开过格栅时把水倒进去，雨也会落进去
//   cannon       x 转轴；y 转轴离地（2.2）；angle 朝向（π，朝左）；speed 水柱速度（10）；rate 每秒多少滴（30：水柱的冲力 ≈ rate × 滴重 × speed ≈ 22 牛，推得动 2.5 千克的车、推不动 7 千克的）；life 每滴活几秒（1.5）；
//                spread 喷口半宽（0.22）；pressure 表上的压力（0.8，只是读数）；pulse [喷几秒, 停几秒]（不给就一直喷）
//   tank         x 中心；y 箱底离地（0）；w（按 need 留三成余量，至少 2.4）；h（1.6）；wall（0.12）；need 要多少滴（40）；grate 箱口铺格栅（false）
//   dumpramp     x 坡顶；y 坡顶基准离地（0）；h 坡高（2）；up 缓坡长（5.5）；down 陡坡长（2，45°：比轴距短一点，车头扎下去车身前倾 40° 上下）。
//                实测（tools/props-test.ts dumpramp）：壁高 0.85 的水盘洒掉七成，壁高 1.3 的深桶洒掉一半多
//
// 事件（Props.events）：{ type, id, t, ... }
//   gateOpen / gateClose（称重闸门开到 85% / 关回 15%）、bridgeBroke（木板桥第一次断，joint 是断的关节序号）、
//   pontoonSink（浮桥有一节桥面上漫了水，seg 是第几节）、springFire（弹簧板弹出）、bridgeDown（吊桥放下来了）、tankFull（水箱满了）
//
// 画面（Props.views()）：{ type, id, x, y, angle, polys, meta }，画法见 js/game/props-view.js（drawProp），meta 的字段写在那边每个函数前。
// 机关自己附带的静态外形（称重台的引坡、格栅）用 'ramp'、'grate' 两种类型画。
import {
  b2World, b2Body, b2BodyType, b2Fixture, b2Joint, b2PolygonShape, b2Vec2, b2Transform, b2AABB, b2WorldManifold,
  b2RevoluteJointDef, b2RevoluteJoint, b2PrismaticJointDef, b2PrismaticJoint, b2PulleyJointDef, b2PulleyJoint,
  b2DistanceJointDef, b2DistanceJoint,
} from '@box2d/core';
import type { XY } from '@box2d/core';
import { b2ParticleSystem } from '@box2d/particles/dist/particles/src';
import { WATER } from './water';

declare module '@box2d/core' {
  interface b2BodyUserDataMap { propTag: PropTag }
  interface b2FixtureUserDataMap { propHide: boolean; dry: boolean }
}

export type Pt = [number, number];
export interface PropTag { id: string; type: string; part: string }
export interface PropView { type: string; id: string; x: number; y: number; angle: number; polys: Pt[][]; meta: Record<string, any> }
export type PropEventType = 'gateOpen' | 'gateClose' | 'bridgeBroke' | 'pontoonSink' | 'springFire' | 'bridgeDown' | 'tankFull';
export interface PropEvent { type: PropEventType; id: string; t: number; [k: string]: any }

interface Base { id?: string; x: number; y?: number }
export interface CrateDef extends Base { type: 'crate'; w?: number; h?: number; material?: 'wood' | 'steel'; density?: number; friction?: number }
export interface SeesawDef extends Base { type: 'seesaw'; len?: number; thick?: number; density?: number; down?: 'left' | 'right'; friction?: number; bearing?: number }
export interface WeighbridgeDef extends Base { type: 'weighbridge'; w?: number; travel?: number; need?: number; ramp?: number; gap?: number; gateH?: number; lift?: number }
export interface PlankbridgeDef extends Base { type: 'plankbridge'; span?: number; n?: number; thick?: number; limit?: number; density?: number; play?: number }
export interface PontoonDef extends Base { type: 'pontoon'; span?: number; n?: number; thick?: number; density?: number; play?: number }
export interface BoomDef extends Base { type: 'boom'; len?: number; thick?: number; skirt?: number; fence?: number; density?: number; spread?: number; sink?: number; lift?: number }
export interface DockDef extends Base { type: 'dock'; w?: number; face?: 'left' | 'right' }
export interface SpringpadDef extends Base { type: 'springpad'; w?: number; stroke?: number; energy?: number; rearm?: number }
export interface PendulumDef extends Base { type: 'pendulum'; len?: number; bob?: [number, number]; mass?: number; amp?: number; motor?: boolean; speed?: number; torque?: number; hold?: number; start?: 1 | -1 }
export interface ElevatorDef extends Base { type: 'elevator'; rise?: number; w?: number; speed?: number; wait?: number; force?: number; start?: 'low' | 'high' }
export interface DrawbridgeDef extends Base {
  type: 'drawbridge'; span?: number; thick?: number; lean?: number; need?: number; bucketX?: number; bucketTop?: number;
  bucket?: [number, number]; drop?: number; sheave?: [number, number]; grate?: boolean;
}
export interface CannonDef extends Base { type: 'cannon'; angle?: number; speed?: number; rate?: number; life?: number; spread?: number; pressure?: number; pulse?: [number, number] }
export interface TankDef extends Base { type: 'tank'; w?: number; h?: number; wall?: number; need?: number; grate?: boolean }
export interface DumprampDef extends Base { type: 'dumpramp'; h?: number; up?: number; down?: number }
export type PropDef = CrateDef | SeesawDef | WeighbridgeDef | PlankbridgeDef | PontoonDef | BoomDef | DockDef | SpringpadDef
  | PendulumDef | ElevatorDef | DrawbridgeDef | CannonDef | TankDef | DumprampDef;
export type PropType = PropDef['type'];

// 一个机关：游戏层和测试读状态用 state()
export interface PropHandle {
  id: string; type: PropType; def: PropDef; bodies: b2Body[]; joints: b2Joint[];
  state(): Record<string, any>;
}
export interface Props {
  step(dt: number): void;
  views(): PropView[];
  events: PropEvent[];
  list: PropHandle[];
  get(id: string): PropHandle | undefined;
  destroy(): void;
}

// ---------------------------------------------------------------- 常量
export const PROPS = {
  G: 10,
  PLANK_K: 2.0,           // 木板桥：关节反力上限 = PLANK_K × 限重 × g。桥面低半米时实测真车（预设零件）过桥的最大关节反力是 1.2～2.3 × 车重，车越快、轮子越颠越大（tools/verify.js 3-2）
  PLANK_TAU: 0.15,        //   反力先低通（秒），一帧的冲击尖峰不算
  SCALE_TAU: 0.25,        // 称重读数的低通（秒）
  SCALE_FRICTION: 0.03,   // 称重台导轨的摩擦（马达速度 0、限力 = 这个 × need × g），让台子停得住
  GATE_OPEN: 0.85,        // 闸门升到这么多算开、降回 1 − 这个算关
  SINK_FILL: 0.5,         // 浮桥：一节桥面上的水滴够铺半层（× 节长 ÷ 粒子间距）算水漫上来了
  SINK_TIME: 0.3,         //   持续这么久算压沉
  SPRING_PRELOAD: 0.5,    // 弹簧板：伸到顶还剩多少预压（× 行程），顶住板
  SPRING_DELAY: 0.15,     //   这么久之内有两个以上的物体（车的两个轮子）压过板，就弹
  SPRING_HOLD: 0.8,       //   只有一个物体压着，压满这么久也弹
  ELEV_STALL: 0.5,        // 升降台卡住（速度不到一成）这么久就掉头
  PEND_STALL: 0.3,        // 摆锤被顶住这么久就往回摆
  DROP_AREA: 0.65,        // 静下来的粒子水一滴占多少面积（× 粒子间距²；实测 2.4 × 1.6 的水箱装 68 滴）
  GRATE_BAR: 0.1,         // 格栅：钢条宽、空隙（水滴直径 0.36 能漏下去，轮子半径 0.8 压不进去）
  GRATE_GAP: 0.42,
};
const G = PROPS.G;
const DYN = b2BodyType.b2_dynamicBody, STATIC = b2BodyType.b2_staticBody;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const rect = (x0: number, y0: number, x1: number, y1: number): Pt[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const rot = (x: number, y: number, a: number): Pt => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

// ---------------------------------------------------------------- 公用：建刚体、打射线、数粒子
class Ctx {
  time = 0;
  readonly statics: b2Fixture[] = [];
  private readonly wm = new b2WorldManifold();
  private readonly tmp = new b2Vec2();
  constructor(readonly world: b2World, readonly ps: b2ParticleSystem, readonly ground: b2Body, readonly events: PropEvent[]) {}

  emit(type: PropEventType, id: string, extra?: Record<string, any>) { this.events.push(Object.assign({ type, id, t: this.time }, extra)); }

  // x 处地面的高度：从上往下打射线，只看 ground 刚体（含机关加在地面上的静态外形）
  groundAt(x: number): number {
    let best = NaN;
    this.world.RayCast({ x, y: 1e3 }, { x, y: -1e3 }, (f, p, _n, fr) => {
      if (f.GetBody() !== this.ground || f.IsSensor()) return -1;
      best = p.y;
      return fr;
    });
    return isNaN(best) ? 0 : best;
  }
  // x 附近的水面：按粒子间距分成竖条，每条取最高的粒子，再取各条的中位数（溅起来的水滴、桥面上的几滴不算），加半个粒子；
  // 附近没有水返回 null
  waterAt(x: number, half = 1.5): number | null {
    const n = this.ps.GetParticleCount(), pos = this.ps.GetPositionBuffer(), w = this.ps.GetParticleStride();
    const nb = Math.max(1, Math.ceil(2 * half / w)), top = new Array<number>(nb).fill(-Infinity), cnt = new Array<number>(nb).fill(0);
    for (let i = 0; i < n; i++) {
      const k = Math.floor((pos[i].x - x + half) / w);
      if (k < 0 || k >= nb) continue;
      cnt[k]++;
      if (pos[i].y > top[k]) top[k] = pos[i].y;
    }
    const ys = top.filter((_, k) => cnt[k] >= 3).sort((p, q) => p - q);
    if (ys.length < 2) return null;
    return ys[ys.length >> 1] + this.ps.GetRadius() * 0.5;
  }
  body(type: b2BodyType, x: number, y: number, angle: number, tag: PropTag, opt?: { bullet?: boolean }): b2Body {
    return this.world.CreateBody({ type, position: { x, y }, angle, userData: { propTag: tag }, bullet: !!(opt && opt.bullet) });
  }
  // dry：水（粒子）穿得过去（physics.ts 的接触过滤），比如水面上的网
  poly(b: b2Body, pts: Pt[], density: number, friction: number, opt?: { sensor?: boolean; hide?: boolean; restitution?: number; dry?: boolean }): b2Fixture {
    const sh = new b2PolygonShape();
    sh.Set(pts.map(p => new b2Vec2(p[0], p[1])));
    return b.CreateFixture({
      shape: sh, density, friction, restitution: opt && opt.restitution || 0, isSensor: !!(opt && opt.sensor),
      userData: opt && (opt.hide || opt.dry) ? { propHide: !!opt.hide, dry: !!opt.dry } : undefined,
    });
  }
  // 地面上加一块静态外形（世界坐标的凸多边形，≤ 8 个点）
  staticPoly(pts: Pt[], friction = 0.9): b2Fixture {
    const f = this.poly(this.ground, pts, 0, friction);
    this.statics.push(f);
    return f;
  }
  revolute(a: b2Body, b: b2Body, anchor: XY, opt?: Partial<b2RevoluteJointDef>): b2RevoluteJoint {
    const d = new b2RevoluteJointDef();
    d.Initialize(a, b, anchor);
    Object.assign(d, opt);
    return this.world.CreateJoint(d);
  }
  prismatic(a: b2Body, b: b2Body, anchor: XY, axis: XY, opt?: Partial<b2PrismaticJointDef>): b2PrismaticJoint {
    const d = new b2PrismaticJointDef();
    d.Initialize(a, b, anchor, axis);
    Object.assign(d, opt);
    return this.world.CreateJoint(d);
  }
  // 绳子：只拉不推，最长 len
  rope(a: b2Body, b: b2Body, pa: XY, pb: XY, len?: number): b2DistanceJoint {
    const d = new b2DistanceJointDef();
    d.Initialize(a, b, pa, pb);
    d.minLength = 0;
    d.maxLength = len != null ? len : d.length;
    d.stiffness = 0; d.damping = 0;
    return this.world.CreateJoint(d);
  }
  // 弹簧：自然长 len、劲度 k（牛/米）
  spring(a: b2Body, b: b2Body, pa: XY, pb: XY, len: number, k: number, c: number): b2DistanceJoint {
    const d = new b2DistanceJointDef();
    d.Initialize(a, b, pa, pb);
    d.length = len; d.minLength = 0; d.maxLength = 1e3;
    d.stiffness = k; d.damping = c;
    return this.world.CreateJoint(d);
  }
  // 刚体的多边形（局部坐标），画面用；propHide 的夹具不画
  polys(b: b2Body): Pt[][] {
    const out: Pt[][] = [];
    for (let f = b.GetFixtureList(); f; f = f.GetNext()) {
      const u = f.GetUserData();
      if (u && u.propHide) continue;
      const sh = f.GetShape();
      if (sh instanceof b2PolygonShape) out.push(sh.m_vertices.slice(0, sh.m_count).map(v => [v.x, v.y] as Pt));
    }
    return out;
  }
  // 正压在 body 上的其他动态刚体（不算同一个机关的零件）
  touching(b: b2Body, id: string): b2Body[] {
    const out: b2Body[] = [];
    for (let e = b.GetContactList(); e; e = e.next) {
      const c = e.contact;
      if (!c.IsTouching() || c.GetFixtureA().IsSensor() || c.GetFixtureB().IsSensor()) continue;
      const o = e.other, t = o.GetUserData().propTag;
      if (o.GetType() !== DYN || (t && t.id === id) || out.includes(o)) continue;
      out.push(o);
    }
    return out;
  }
  // 别的刚体通过接触压在 body 上的竖直力（牛，向下为正）：接触点的法向冲量 ÷ dt
  load(b: b2Body, invDt: number): number {
    let f = 0;
    for (let e = b.GetContactList(); e; e = e.next) {
      const c = e.contact;
      if (!c.IsTouching()) continue;
      const m = c.GetManifold();
      let imp = 0;
      for (let i = 0; i < m.pointCount; i++) imp += m.points[i].normalImpulse;
      if (!imp) continue;
      c.GetWorldManifold(this.wm);
      f += imp * (c.GetFixtureA().GetBody() === b ? this.wm.normal.y : -this.wm.normal.y);
    }
    return f * invDt;
  }
  // 粒子计数：落在 b 的局部矩形 [x0, x1] × [y0, y1] 里的粒子
  count(b: b2Body | null, x0: number, y0: number, x1: number, y1: number): number {
    const xf = b ? b.GetTransform() : b2Transform.IDENTITY, aabb = new b2AABB();
    let lx = Infinity, ly = Infinity, hx = -Infinity, hy = -Infinity;
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
      const wx = xf.q.c * x - xf.q.s * y + xf.p.x, wy = xf.q.s * x + xf.q.c * y + xf.p.y;
      lx = Math.min(lx, wx); ly = Math.min(ly, wy); hx = Math.max(hx, wx); hy = Math.max(hy, wy);
    }
    aabb.lowerBound.Set(lx, ly); aabb.upperBound.Set(hx, hy);
    const pos = this.ps.GetPositionBuffer(), t = this.tmp;
    let n = 0;
    this.ps.QueryAABB(aabb, i => {
      const p = pos[i];
      // 世界 → 局部
      const dx = p.x - xf.p.x, dy = p.y - xf.p.y;
      t.x = xf.q.c * dx + xf.q.s * dy; t.y = -xf.q.s * dx + xf.q.c * dy;
      if (t.x >= x0 && t.x <= x1 && t.y >= y0 && t.y <= y1) n++;
      return true;
    });
    return n;
  }
  // 一滴水多重（千克）
  dropMass(): number { return this.ps.GetParticleMass(); }
  // 格栅：[x0, x1] 上一排钢条，条顶在 y
  grate(x0: number, x1: number, y: number): Pt[][] {
    const bar = PROPS.GRATE_BAR, pitch = bar + PROPS.GRATE_GAP, n = Math.max(2, Math.round((x1 - x0 - bar) / pitch) + 1);
    const step = (x1 - x0 - bar) / (n - 1), out: Pt[][] = [];
    for (let i = 0; i < n; i++) {
      const p = rect(x0 + i * step, y - 0.12, x0 + i * step + bar, y);
      this.staticPoly(p, 0.9);
      out.push(p);
    }
    return out;
  }
}

// 一个机关的实现
interface Mech {
  id: string; type: PropType; def: PropDef; bodies: b2Body[]; joints: b2Joint[];
  step(dt: number): void;
  views(out: PropView[]): void;
  state(): Record<string, any>;
  destroy?(): void;
}
const view = (c: Ctx, m: Mech, type: string, b: b2Body, meta: Record<string, any>, polys?: Pt[][]): PropView => {
  const p = b.GetPosition();
  return { type, id: m.id, x: p.x, y: p.y, angle: b.GetAngle(), polys: polys || c.polys(b), meta };
};
const P = (v: XY): Pt => [v.x, v.y];

// ---------------------------------------------------------------- 箱子：木箱浮、铁箱沉，推得动推不动看车的牵引力
class Crate implements Mech {
  type = 'crate' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  body: b2Body; material: 'wood' | 'steel';
  constructor(private c: Ctx, readonly id: string, readonly def: CrateDef) {
    const w = def.w ?? 1.5, h = def.h ?? 1.5;
    this.material = def.material ?? 'wood';
    const dens = def.density ?? (this.material === 'steel' ? 4 : 0.5);
    this.body = c.body(DYN, def.x, c.groundAt(def.x) + (def.y ?? 0) + h / 2 + 0.01, 0, { id, type: 'crate', part: 'box' });
    c.poly(this.body, rect(-w / 2, -h / 2, w / 2, h / 2), dens, def.friction ?? 0.6);
    this.bodies.push(this.body);
  }
  step() {}
  views(out: PropView[]) { out.push(view(this.c, this, 'crate', this.body, { material: this.material })); }
  state() { const p = this.body.GetPosition(); return { x: p.x, y: p.y, angle: this.body.GetAngle(), mass: this.body.GetMass() }; }
}

// ---------------------------------------------------------------- 跷跷板：钢板绕支点转（转动关节，限位就是板头着地）
class Seesaw implements Mech {
  type = 'seesaw' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  body: b2Body; joint: b2RevoluteJoint; pivot: Pt; gy: number; lim: number;
  constructor(private c: Ctx, readonly id: string, readonly def: SeesawDef) {
    const len = def.len ?? 6, th = def.thick ?? 0.16, ph = def.y ?? 0.9;
    this.gy = c.groundAt(def.x);
    this.pivot = [def.x, this.gy + ph];
    // 两边各找板头的下角刚好碰到地面的转角（地面高度打射线：跨坑的跷跷板就是碰到坑沿）
    const free = (s: number, a: number) => { const q = rot(s * len / 2, -th / 2, -s * a); return this.pivot[1] + q[1] > c.groundAt(this.pivot[0] + q[0]) + 0.01; };
    const touch = (s: number) => {
      let lo = 0;
      while (lo < 1.2 && free(s, lo + 0.01)) lo += 0.01;   // 从水平往下转，第一次碰到地面
      let hi = lo + 0.01;
      for (let i = 0; i < 20; i++) { const a = (lo + hi) / 2; if (free(s, a)) lo = a; else hi = a; }
      return lo;
    };
    const left = touch(-1), right = touch(1);
    this.lim = Math.min(left, right);
    this.body = c.body(DYN, this.pivot[0], this.pivot[1], 0, { id, type: 'seesaw', part: 'plank' });
    c.poly(this.body, rect(-len / 2, -th / 2, len / 2, th / 2), def.density ?? 1.2, def.friction ?? 0.9);
    this.joint = c.revolute(c.ground, this.body, { x: this.pivot[0], y: this.pivot[1] }, { enableLimit: true, lowerAngle: -right, upperAngle: left, enableMotor: true, motorSpeed: 0, maxMotorTorque: def.bearing ?? 3 });
    this.body.SetTransformXY(this.pivot[0], this.pivot[1], (def.down ?? 'left') === 'left' ? left : -right);
    this.bodies.push(this.body); this.joints.push(this.joint);
  }
  step() {}
  views(out: PropView[]) { out.push(view(this.c, this, 'seesaw', this.body, { pivot: this.pivot, ground: this.gy })); }
  // tilt：+1 左端着地，−1 右端着地
  state() { const a = this.joint.GetJointAngle(); return { angle: a, tilt: a > this.lim * 0.5 ? 1 : a < -this.lim * 0.5 ? -1 : 0 }; }
}

// ---------------------------------------------------------------- 称重台 + 闸门：滑轮钢缆连着，闸门就是配重
class Weighbridge implements Mech {
  type = 'weighbridge' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  deck: b2Body; gate: b2Body; deckJ: b2PrismaticJoint; gateJ: b2PrismaticJoint; pulley: b2PulleyJoint;
  need: number; lift: number; travel: number; reading = 0; open = false; gy: number;
  groundA: Pt; groundB: Pt; rampPoly: Pt[]; board: Pt;
  constructor(private c: Ctx, readonly id: string, readonly def: WeighbridgeDef) {
    const x = def.x, w = def.w ?? 4.8, top = def.y ?? 0.45, th = 0.3, gateW = 0.3;
    const gateH = def.gateH ?? 2.4, lift = def.lift ?? 3.4, ramp = def.ramp ?? 1.8, gap = def.gap ?? 0.25;
    this.need = def.need ?? 5; this.lift = lift; this.travel = def.travel ?? top;
    const gy = this.gy = c.groundAt(x - 0.05);
    const tag = (part: string): PropTag => ({ id, type: 'weighbridge', part });
    // 引坡（静态）
    this.rampPoly = [[x - ramp, gy - 0.02], [x, gy - 0.02], [x, gy + top]];
    c.staticPoly(this.rampPoly, 0.9);
    this.board = [x - ramp - 0.7, gy];
    // 台子：棱柱关节竖着走，[−travel, 0]；导轨摩擦用速度为 0 的马达
    this.deck = c.body(DYN, x + w / 2, gy + top - th / 2, 0, tag('deck'));
    c.poly(this.deck, rect(-w / 2, -th / 2, w / 2, th / 2), 1, 0.9);
    const fric = PROPS.SCALE_FRICTION * this.need * G;
    this.deckJ = c.prismatic(c.ground, this.deck, this.deck.GetPosition(), { x: 0, y: 1 },
      { enableLimit: true, lowerTranslation: -this.travel, upperTranslation: 0, enableMotor: true, motorSpeed: 0, maxMotorForce: fric });
    // 闸门：[0, lift]，零摩擦（车顶着门不会把门卡住）
    const gx = x + w + gap + gateW / 2;
    this.gate = c.body(DYN, gx, gy + gateH / 2 + 0.01, 0, tag('gate'));
    const gf = c.poly(this.gate, rect(-gateW / 2, -gateH / 2, gateW / 2, gateH / 2), 1, 0);
    this.gateJ = c.prismatic(c.ground, this.gate, this.gate.GetPosition(), { x: 0, y: 1 },
      { enableLimit: true, lowerTranslation: 0, upperTranslation: lift });
    // 滑轮：台子降 d，闸门升 d / ratio。台子这边拉力 λ，闸门这边 ratio·λ。
    // 刚好平衡：(m台 + need)·g − 摩擦 = λ = m门·g / ratio → m门 = ratio·(need + m台 − 摩擦/g)
    const ratio = this.travel / lift, pulleyH = gateH + lift + 0.6;
    const mGate = ratio * (this.need + this.deck.GetMass() - fric / G);
    gf.SetDensity(mGate / (gateW * gateH));
    this.gate.ResetMassData();
    const anchorA: Pt = [x + w - 0.15, gy + top];
    this.groundA = [anchorA[0] + 0.35, gy + pulleyH];
    this.groundB = [gx, gy + pulleyH];
    const pd = new b2PulleyJointDef();
    pd.Initialize(this.deck, this.gate, { x: this.groundA[0], y: this.groundA[1] }, { x: gx, y: this.groundB[1] },
      { x: anchorA[0], y: anchorA[1] }, { x: gx, y: gy + gateH + 0.01 }, ratio);
    this.pulley = c.world.CreateJoint(pd);
    this.bodies.push(this.deck, this.gate); this.joints.push(this.deckJ, this.gateJ, this.pulley);
  }
  step(dt: number) {
    // 读数：别的刚体压在台面上的力 ÷ g，低通
    const kg = this.c.load(this.deck, 1 / dt) / G;
    this.reading += (kg - this.reading) * Math.min(1, dt / PROPS.SCALE_TAU);
    const f = this.gateJ.GetJointTranslation() / this.lift;
    if (!this.open && f > PROPS.GATE_OPEN) { this.open = true; this.c.emit('gateOpen', this.id); }
    else if (this.open && f < 1 - PROPS.GATE_OPEN) { this.open = false; this.c.emit('gateClose', this.id); }
  }
  views(out: PropView[]) {
    const c = this.c;
    out.push({ type: 'ramp', id: this.id, x: 0, y: 0, angle: 0, polys: [this.rampPoly], meta: {} });
    out.push(view(c, this, 'weighbridge', this.deck, { need: this.need, reading: this.reading > 0.3 ? this.reading : null, board: this.board }));
    const aA = this.pulley.GetAnchorA(new b2Vec2()), aB = this.pulley.GetAnchorB(new b2Vec2());
    out.push(view(c, this, 'gate', this.gate, { ground: this.gy, anchors: [P(aA), this.groundA, this.groundB, P(aB)] }));
  }
  state() {
    return { reading: this.reading, open: this.open, gate: this.gateJ.GetJointTranslation() / this.lift, deck: -this.deckJ.GetJointTranslation() / this.travel };
  }
}

// ---------------------------------------------------------------- 木板桥：木板用转动关节串成链，关节反力超过上限就断
class Plankbridge implements Mech {
  type = 'plankbridge' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  planks: b2Body[] = []; js: (b2RevoluteJoint | null)[] = []; ema: number[] = []; peak: number[] = [];
  limit: number; limitF: number; broken = false; tmp = new b2Vec2(); sign: Pt;
  constructor(private c: Ctx, readonly id: string, readonly def: PlankbridgeDef) {
    const span = def.span ?? 5, n = def.n ?? Math.max(2, Math.round(span)), th = def.thick ?? 0.18, play = def.play ?? 0.06;
    this.limit = def.limit ?? 4.5;
    this.limitF = PROPS.PLANK_K * this.limit * G;
    const y = def.y ?? -0.5;
    const a: Pt = [def.x, c.groundAt(def.x - 0.3) + y - th / 2], b: Pt = [def.x + span, c.groundAt(def.x + span + 0.3) + y - th / 2];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) / n, ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const at = (i: number): Pt => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n];
    this.sign = [def.x - 0.8, c.groundAt(def.x - 0.8)];
    for (let i = 0; i < n; i++) {
      const p0 = at(i), p1 = at(i + 1);
      const pl = c.body(DYN, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, ang, { id, type: 'plankbridge', part: 'plank' + i });
      c.poly(pl, rect(-L / 2, -th / 2, L / 2, th / 2), def.density ?? 0.6, 0.9);
      this.planks.push(pl);
    }
    // 关节 0：左岸—板 0；关节 i：板 i−1—板 i；关节 n：板 n−1—右岸
    for (let i = 0; i <= n; i++) {
      const A = i === 0 ? c.ground : this.planks[i - 1], B = i === n ? c.ground : this.planks[i];
      const p = at(i);
      this.js.push(c.revolute(A, B, { x: p[0], y: p[1] }, { enableLimit: true, lowerAngle: -play, upperAngle: play }));
      this.ema.push(0); this.peak.push(0);
    }
    this.bodies.push(...this.planks); this.joints.push(...(this.js as b2Joint[]));
  }
  step(dt: number) {
    const k = Math.min(1, dt / PROPS.PLANK_TAU);
    for (let i = 0; i < this.js.length; i++) {
      const j = this.js[i];
      if (!j) continue;
      j.GetReactionForce(1 / dt, this.tmp);
      this.ema[i] += (this.tmp.Length() - this.ema[i]) * k;
      this.peak[i] = Math.max(this.peak[i], this.ema[i]);
      if (this.ema[i] > this.limitF) {
        this.c.world.DestroyJoint(j);
        this.js[i] = null;
        if (!this.broken) { this.broken = true; this.c.emit('bridgeBroke', this.id, { joint: i }); }
      }
    }
  }
  views(out: PropView[]) {
    const n = this.planks.length;
    for (let i = 0; i < n; i++) {
      const L = !this.js[i], R = !this.js[i + 1];
      const stress = Math.max(this.ema[i], this.ema[i + 1]) / this.limitF;
      const meta: Record<string, any> = { index: i, limit: this.limit, stress, broken: L && R ? true : L ? 'left' : R ? 'right' : false };
      if (i === 0) meta.sign = this.sign;   // 限重牌立在左岸，不跟着板走
      out.push(view(this.c, this, 'plank', this.planks[i], meta));
    }
  }
  state() { return { broken: this.broken, joints: this.js.map(j => !!j), peak: this.peak.slice(), limitF: this.limitF }; }
}

// ---------------------------------------------------------------- 浮桥：浮箱用转动关节串成链，两头铰在岸上，再拴两根缆
class Pontoon implements Mech {
  type = 'pontoon' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  segs: b2Body[] = []; ropes: b2DistanceJoint[] = []; level: number | null; low = 0; sunk = false; th: number; span: number; L: number; wet: number[] = []; tl = 0;
  constructor(private c: Ctx, readonly id: string, readonly def: PontoonDef) {
    const span = this.span = def.span ?? 10, n = def.n ?? Math.max(2, Math.round(span / 2.2)), th = this.th = def.thick ?? 0.3, play = def.play ?? 0.35;
    const gap = 0.06, end = 0.05;
    const bankL = c.groundAt(def.x - 0.3), bankR = c.groundAt(def.x + span + 0.3);
    this.level = c.waterAt(def.x + span / 2, span / 2);
    // 桥面高度：给了 y 就按左岸算；没给就让浮箱底刚好离开水面（放下去自己沉到该吃水的地方；压进粒子里生出来会把水炸开）
    const deck = def.y != null ? bankL + def.y : this.level != null ? this.level + 0.03 + th : bankL;
    const x0 = def.x + end, L = this.L = (span - 2 * end) / n;
    // 每节：原点在桥面中点，浮箱在下面；铰点在桥面线上（桥面连续）
    for (let i = 0; i < n; i++) {
      const s = c.body(DYN, x0 + (i + 0.5) * L, deck, 0, { id, type: 'pontoon', part: 'seg' + i });
      c.poly(s, rect(-L / 2 + gap / 2, -th, L / 2 - gap / 2, 0), def.density ?? 0.25, 0.9);
      this.segs.push(s);
    }
    for (let i = 1; i < n; i++) {
      this.joints.push(c.revolute(this.segs[i - 1], this.segs[i], { x: x0 + i * L, y: deck }, { enableLimit: true, lowerAngle: -play, upperAngle: play }));
    }
    // 两头各一根缆拴到岸上的系缆桩：松一点，浮桥能上下浮、能被压下去，但漂不走
    for (const [s, side, bank] of [[this.segs[0], -1, bankL], [this.segs[n - 1], 1, bankR]] as [b2Body, number, number][]) {
      const tip = s.GetWorldPoint({ x: side * (L / 2 - gap / 2), y: -0.05 }, new b2Vec2());
      const ax = tip.x + side * 1.2, anchor = { x: ax, y: c.groundAt(ax) + 0.15 };
      const d = Math.hypot(tip.x - anchor.x, tip.y - anchor.y);
      this.ropes.push(c.rope(c.ground, s, anchor, tip, d + 0.35));
    }
    this.bodies.push(...this.segs); this.joints.push(...this.ropes);
  }
  step(dt: number) {
    if (this.level == null || this.sunk) return;
    // 压沉 = 水漫上桥面：哪一节桥面上（桥面到上面 0.4 米）的水滴够铺一层，并且持续 SINK_TIME 秒。溅上去的几滴不算
    if ((this.tl += dt) > 0.5) { this.tl = 0; const lv = this.c.waterAt(this.def.x + this.span / 2, this.span / 2); if (lv != null) this.level = lv; }
    const need = Math.max(5, Math.round(PROPS.SINK_FILL * this.L / this.c.ps.GetParticleStride()));
    let worst = 0;
    this.wet = this.segs.map(s => this.c.count(s, -this.L / 2, 0, this.L / 2, 0.4));
    for (const k of this.wet) worst = Math.max(worst, k);
    if (worst >= need) this.low += dt; else this.low = 0;
    if (this.low > PROPS.SINK_TIME) { this.sunk = true; this.c.emit('pontoonSink', this.id, { seg: this.wet.indexOf(worst) }); }
  }
  views(out: PropView[]) {
    const n = this.segs.length;
    this.segs.forEach((s, i) => {
      const meta: Record<string, any> = {};
      const r = i === 0 ? this.ropes[0] : i === n - 1 ? this.ropes[1] : null;
      if (r) meta.tether = [[P(r.GetAnchorB(new b2Vec2())), P(r.GetAnchorA(new b2Vec2()))]];
      out.push(view(this.c, this, 'pontoon', s, meta));
    });
  }
  state() {
    return { level: this.level, sunk: this.sunk, wet: this.wet.slice(), deck: this.segs.map(s => s.GetPosition().y), minDeck: Math.min(...this.segs.map(s => s.GetPosition().y)) };
  }
}

// ---------------------------------------------------------------- 拦网：水面上的浮木，下面挂一圈网裙（网裙是真夹具）
// 浮木套在两根桩上（滑动关节，竖着的轴）：只能上下浮动，不能横着挪、不能转。最低落到建的时候的水面下 sink 米（桩上的托架），
// 最多浮起 lift 米。网下面留多高只看池深和 sink。原来用两根往外斜的缆拴在池底：车从左边顶网裙，浮木绕着左边的锚往右下方摆，
// 一顶就被拖下去压在车上，网下面剩多高每局都不一样（#1 合并后 2-3、4-6 换了种子就卡）
class Boom implements Mech {
  type = 'boom' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  log: b2Body; guide: b2PrismaticJoint; anchors: XY[] = []; skirt: number; fence: number; level: number | null; len: number; th: number;
  constructor(private c: Ctx, readonly id: string, readonly def: BoomDef) {
    const len = this.len = def.len ?? 2.4, th = this.th = def.thick ?? 0.5, sk = this.skirt = def.skirt ?? 0.9, spread = def.spread ?? 1.0, fe = this.fence = def.fence ?? 1.0;
    const gy = c.groundAt(def.x);
    this.level = c.waterAt(def.x, 3);
    const cy = def.y != null ? gy + def.y : this.level != null ? this.level : gy + 2;
    this.log = c.body(DYN, def.x, cy, 0, { id, type: 'boom', part: 'log' });
    c.poly(this.log, rect(-len / 2, -th / 2, len / 2, th / 2), def.density ?? 0.3, 0.3);
    // 网裙：两头两片竖板 + 底边一根横杆（水从中间流过去，车撞上就挡住）
    const yb = -th / 2 - sk, t = 0.08;
    c.poly(this.log, rect(-len / 2, yb, -len / 2 + t, -th / 2 + 0.01), 0.8, 0.3, { hide: true });
    c.poly(this.log, rect(len / 2 - t, yb, len / 2, -th / 2 + 0.01), 0.8, 0.3, { hide: true });
    c.poly(this.log, rect(-len / 2, yb, len / 2, yb + t), 0.8, 0.3, { hide: true });
    // 浮木上面一道网栏（两根立柱 + 顶上一根横杆）：浮在水面的车轮子半径 0.8，爬不过浮木加网栏。
    // 网栏是网，水穿得过去（dry）：原来车开进池子溅起来的水滴落在网栏的角上（立柱和横杆两个夹具一起推它），
    // 正往上浮的浮木一顶，一滴水就飞到 6～8 米高（2-3 四个种子里两个，#21）
    if (fe > 0) {
      c.poly(this.log, rect(-len / 2 + 0.05, th / 2 - 0.01, -len / 2 + 0.15, th / 2 + fe), 0.5, 0.3, { hide: true, dry: true });
      c.poly(this.log, rect(len / 2 - 0.15, th / 2 - 0.01, len / 2 - 0.05, th / 2 + fe), 0.5, 0.3, { hide: true, dry: true });
      c.poly(this.log, rect(-len / 2 + 0.05, th / 2 + fe - 0.08, len / 2 - 0.05, th / 2 + fe), 0.5, 0.3, { hide: true, dry: true });
    }
    this.guide = c.prismatic(c.ground, this.log, { x: def.x, y: cy }, { x: 0, y: 1 }, { enableLimit: true, lowerTranslation: -(def.sink ?? 0.2), upperTranslation: def.lift ?? 0.1 });
    // 画面上两头各一根往外斜着拴到池底的缆（只是画，受力的是桩）
    for (const s of [-1, 1]) { const ax = def.x + s * (len / 2 + spread); this.anchors.push({ x: ax, y: c.groundAt(ax) }); }
    this.bodies.push(this.log); this.joints.push(this.guide);
  }
  step() {}
  views(out: PropView[]) {
    const tether = [-1, 1].map((s, i) => [P(this.log.GetWorldPoint({ x: s * this.len / 2, y: -this.th / 2 }, new b2Vec2())), P(this.anchors[i])]);
    out.push(view(this.c, this, 'boom', this.log, { skirt: this.skirt, fence: this.fence, tether }));
  }
  state() { const p = this.log.GetPosition(); return { x: p.x, y: p.y, level: this.level }; }
}

// ---------------------------------------------------------------- 码头：出水口的竖墙（静态外形）
class Dock implements Mech {
  type = 'dock' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  x0: number; top: number; poly: Pt[]; level: number | null; face: 'left' | 'right';
  constructor(private c: Ctx, readonly id: string, readonly def: DockDef) {
    const w = def.w ?? 2.5, face = this.face = def.face ?? 'left';
    const x0 = face === 'left' ? def.x : def.x - w, x1 = x0 + w;
    this.level = c.waterAt(face === 'left' ? def.x - 1.5 : def.x + 1.5, 1.5);
    const top = this.top = c.groundAt(face === 'left' ? x1 + 0.3 : x0 - 0.3) + (def.y ?? 0);
    let bot = Infinity;
    for (let i = 0; i <= 4; i++) bot = Math.min(bot, c.groundAt(x0 + 0.02 + (w - 0.04) * i / 4));
    bot -= 0.3;
    this.x0 = x0;
    const pts: Pt[] = rect(x0, bot, x1, top);
    c.staticPoly(pts, 0.9);
    // 原来在墙里的水挪不出去：直接去掉
    const sh = new b2PolygonShape();
    sh.Set(pts.map(p => new b2Vec2(p[0], p[1])));
    c.ps.DestroyParticlesInShape(sh, b2Transform.IDENTITY);
    this.poly = pts.map(([x, y]) => [x - x0, y - top] as Pt);
  }
  step() {}
  views(out: PropView[]) {
    out.push({ type: 'dock', id: this.id, x: this.x0, y: this.top, angle: 0, polys: [this.poly], meta: { face: this.face, level: this.level } });
  }
  state() { return { top: this.top, level: this.level }; }
}

// ---------------------------------------------------------------- 弹簧板：棱柱关节 + 弹簧（距离关节的劲度），扳机是关节限位
class Springpad implements Mech {
  type = 'springpad' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  pad: b2Body; slide: b2PrismaticJoint; spring: b2DistanceJoint;
  stroke: number; k: number; armed = true; one = 0; since = 0; rearming = false; fires = 0; base: Pt; seen = new Map<b2Body, number>();
  constructor(private c: Ctx, readonly id: string, readonly def: SpringpadDef) {
    const w = def.w ?? 4.4, th = 0.2, s = this.stroke = def.stroke ?? 0.6, E = def.energy ?? 300;
    const gy = c.groundAt(def.x) + (def.y ?? 0);
    this.pad = c.body(DYN, def.x, gy - th / 2 + 0.005, 0, { id, type: 'springpad', part: 'pad' });
    c.poly(this.pad, rect(-w / 2, -th / 2, w / 2, th / 2), 1, 0.9);
    this.slide = c.prismatic(c.ground, this.pad, this.pad.GetPosition(), { x: 0, y: 1 },
      { enableLimit: true, lowerTranslation: 0, upperTranslation: 0, enableMotor: false });
    // 弹簧：从板底到地下 1 米处的锚。扣着时压缩 s + e，弹到顶还剩 e：放出 ½k((s+e)² − e²) = E
    const e = PROPS.SPRING_PRELOAD * s, depth = 1;
    this.k = 2 * E / ((s + e) * (s + e) - e * e);
    const pb = { x: def.x, y: gy - th + 0.005 }, anchor = { x: def.x, y: pb.y - depth };
    this.spring = c.spring(c.ground, this.pad, anchor, pb, depth + s + e, this.k, 0.02 * this.k);
    this.base = [def.x, gy - 0.6];
    this.bodies.push(this.pad); this.joints.push(this.slide, this.spring);
  }
  step(dt: number) {
    const s = this.slide;
    if (this.armed) {
      // 最近 SPRING_DELAY 秒里压过板的物体（轻车的轮子在板上会颠，接触时有时无）
      const now = this.c.time, on = this.c.touching(this.pad, this.id);
      for (const b of on) this.seen.set(b, now);
      let n = 0;
      for (const [b, t] of this.seen) { if (now - t <= PROPS.SPRING_DELAY) n++; else this.seen.delete(b); }
      this.one = on.length >= 1 ? this.one + dt : 0;
      if (n >= 2 || this.one >= PROPS.SPRING_HOLD) {
        // 扳机：放开上限，弹簧把板顶上去
        this.armed = false; this.since = 0; this.fires++;
        s.SetLimits(0, this.stroke);
        this.c.emit('springFire', this.id);
      }
      return;
    }
    this.since += dt;
    if (!this.rearming) {
      const def = this.def;
      if (this.since > (def.rearm ?? 2.5) && this.c.touching(this.pad, this.id).length === 0) {
        // 马达把板拉回去压住弹簧
        this.rearming = true;
        s.EnableMotor(true); s.SetMotorSpeed(-1.2); s.SetMaxMotorForce(this.k * this.stroke * 2 + 200);
      }
    } else if (s.GetJointTranslation() < 0.01) {
      s.SetLimits(0, 0); s.EnableMotor(false);
      this.rearming = false; this.armed = true; this.one = 0; this.seen.clear();
    }
  }
  views(out: PropView[]) { out.push(view(this.c, this, 'springpad', this.pad, { base: this.base, armed: this.armed })); }
  state() { return { armed: this.armed, fires: this.fires, lift: this.slide.GetJointTranslation() }; }
}

// ---------------------------------------------------------------- 摆锤：转动关节，马达在两头换向带着摆
class Pendulum implements Mech {
  type = 'pendulum' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  bob: b2Body; joint: b2RevoluteJoint; pivot: Pt; gy: number; amp: number; dir: number; speed: number; stall = 0; hold = 0;
  constructor(private c: Ctx, readonly id: string, readonly def: PendulumDef) {
    const len = def.len ?? 3.6, [bw, bh] = def.bob ?? [0.9, 0.8], mass = def.mass ?? 5;
    this.amp = def.amp ?? 1.1; this.speed = def.speed ?? 1.6;
    this.gy = c.groundAt(def.x);
    this.pivot = [def.x, this.gy + (def.y ?? 5.2)];
    // 刚体原点在锤心；摆臂是细长的夹具，一直伸到支点
    this.bob = c.body(DYN, this.pivot[0], this.pivot[1] - len, 0, { id, type: 'pendulum', part: 'bob' });
    c.poly(this.bob, rect(-bw / 2, -bh / 2, bw / 2, bh / 2), mass / (bw * bh), 0.5);
    c.poly(this.bob, rect(-0.06, bh / 2 - 0.02, 0.06, len), 1.5, 0.5);
    const motor = def.motor ?? true;
    this.joint = c.revolute(c.ground, this.bob, { x: this.pivot[0], y: this.pivot[1] }, {
      enableLimit: true, lowerAngle: -this.amp - 0.6, upperAngle: this.amp + 0.6,
      enableMotor: motor, maxMotorTorque: def.torque ?? 300, motorSpeed: 0,
    });
    const a0 = (def.start ?? 1) * this.amp, q = rot(0, -len, a0);
    this.bob.SetTransformXY(this.pivot[0] + q[0], this.pivot[1] + q[1], a0);
    this.dir = -(def.start ?? 1);
    this.hold = def.hold ?? 1.2;
    this.bodies.push(this.bob); this.joints.push(this.joint);
  }
  wait = 0;
  step(dt: number) {
    if (!this.joint.IsMotorEnabled()) return;
    const a = this.joint.GetJointAngle();
    // 摆到头：马达转速 0 停住 hold 秒，再往回摆
    if (this.wait > 0) { this.wait -= dt; this.joint.SetMotorSpeed(0); return; }
    // 被车顶住、摆不动了（转速不到一成）也掉头，不会一直压着车
    this.stall = Math.abs(this.joint.GetJointSpeed()) < 0.1 * this.speed ? this.stall + dt : 0;
    if ((a >= this.amp && this.dir > 0) || (a <= -this.amp && this.dir < 0)) { this.dir = -this.dir; this.stall = 0; this.wait = this.hold; this.joint.SetMotorSpeed(0); return; }
    if (this.stall > PROPS.PEND_STALL) { this.dir = -this.dir; this.stall = 0; }
    this.joint.SetMotorSpeed(this.dir * this.speed);
  }
  views(out: PropView[]) { out.push(view(this.c, this, 'pendulum', this.bob, { pivot: this.pivot, beam: 1.6, ground: this.gy })); }
  state() { return { angle: this.joint.GetJointAngle(), speed: this.joint.GetJointSpeed() }; }
}

// ---------------------------------------------------------------- 升降台：棱柱关节 + 马达，两头停一会儿，卡住就掉头
class Elevator implements Mech {
  type = 'elevator' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  deck: b2Body; joint: b2PrismaticJoint; rise: number; speed: number; wait: number;
  mode: 'waitLow' | 'up' | 'waitHigh' | 'down'; t = 0; stall = 0; gy: number; y0: number;
  constructor(private c: Ctx, readonly id: string, readonly def: ElevatorDef) {
    const w = def.w ?? 3.2, th = 0.24;
    this.rise = def.rise ?? 2.6; this.speed = def.speed ?? 1.0; this.wait = def.wait ?? 2;
    this.gy = c.groundAt(def.x);
    this.y0 = this.gy + (def.y ?? 0) - th / 2 + 0.005;
    this.deck = c.body(DYN, def.x, this.y0, 0, { id, type: 'elevator', part: 'deck' });
    c.poly(this.deck, rect(-w / 2, -th / 2, w / 2, th / 2), 1, 0.9);
    this.joint = c.prismatic(c.ground, this.deck, this.deck.GetPosition(), { x: 0, y: 1 }, {
      enableLimit: true, lowerTranslation: 0, upperTranslation: this.rise, enableMotor: true, motorSpeed: 0, maxMotorForce: def.force ?? 600,
    });
    this.mode = 'waitLow';
    if (def.start === 'high') { this.deck.SetTransformXY(def.x, this.y0 + this.rise, 0); this.mode = 'waitHigh'; }
    this.bodies.push(this.deck); this.joints.push(this.joint);
  }
  step(dt: number) {
    const j = this.joint, tr = j.GetJointTranslation();
    this.t += dt;
    const go = (m: Elevator['mode']) => { this.mode = m; this.t = 0; this.stall = 0; };
    switch (this.mode) {
      case 'waitLow': j.SetMotorSpeed(0); if (this.t > this.wait) go('up'); break;
      case 'waitHigh': j.SetMotorSpeed(0); if (this.t > this.wait) go('down'); break;
      case 'up':
        j.SetMotorSpeed(this.speed);
        if (tr >= this.rise - 0.01) go('waitHigh');
        break;
      case 'down':
        j.SetMotorSpeed(-this.speed);
        if (tr <= 0.01) go('waitLow');
        break;
    }
    if (this.mode === 'up' || this.mode === 'down') {
      this.stall = Math.abs(j.GetJointSpeed()) < 0.1 * this.speed && this.t > 0.2 ? this.stall + dt : 0;
      if (this.stall > PROPS.ELEV_STALL) go(this.mode === 'up' ? 'down' : 'up');
    }
  }
  views(out: PropView[]) {
    out.push(view(this.c, this, 'elevator', this.deck, { travel: [this.y0, this.y0 + this.rise], ground: this.gy, mode: this.mode }));
  }
  state() { return { mode: this.mode, lift: this.joint.GetJointTranslation() / this.rise }; }
}

// ---------------------------------------------------------------- 配重吊桥：铰在对岸、收起时往后仰；钢缆经导向滑轮拉着井里的水桶
class Drawbridge implements Mech {
  type = 'drawbridge' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  deck: b2Body; bucket: b2Body; hinge: b2RevoluteJoint; slide: b2PrismaticJoint; pulley: b2PulleyJoint;
  hingeP: Pt; sheaveP: Pt; armP: Pt; road: number; need: number; bw: number; bh: number; wall = 0.08;
  water = 0; down = false; grate: Pt[][] = []; full: number;
  constructor(private c: Ctx, readonly id: string, readonly def: DrawbridgeDef) {
    const x = def.x, span = def.span ?? 6, th = def.thick ?? 0.3, lean = def.lean ?? 0.12;
    const [bw, bh] = def.bucket ?? [1.4, 1.3], drop = def.drop ?? 1.3, sv = def.sheave ?? [-0.15, -0.35];
    this.need = def.need ?? 1.2; this.bw = bw; this.bh = bh;
    const road = this.road = c.groundAt(x - 0.3) + (def.y ?? 0);
    const F: Pt = this.hingeP = [x + span, road - th / 2];
    const tag = (part: string): PropTag => ({ id, type: 'drawbridge', part });
    // 桥面：原点在铰链，放下时往左伸（局部 −x），角度 0；收起时转到 −(π/2 + lean)
    this.deck = c.body(DYN, F[0], F[1], 0, tag('deck'));
    const df = c.poly(this.deck, rect(-span, -th / 2, 0, th / 2), 1, 0.9);
    const up = -(Math.PI / 2 + lean);
    this.hinge = c.revolute(c.ground, this.deck, { x: F[0], y: F[1] }, { enableLimit: true, lowerAngle: up, upperAngle: 0 });
    this.deck.SetTransformXY(F[0], F[1], up);
    // 缆在桥上的拴点（桥尖），导向滑轮在近岸桥头下面
    const tipL = { x: -span + 0.15, y: 0 };
    const M: Pt = this.sheaveP = [x + sv[0], road + sv[1]];
    const tipAt = (a: number): Pt => { const q = rot(tipL.x, tipL.y, a); return [F[0] + q[0], F[1] + q[1]]; };
    const lenA = (a: number) => { const t = tipAt(a); return Math.hypot(t[0] - M[0], t[1] - M[1]); };
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= 40; i++) { const l = lenA(up * i / 40); lo = Math.min(lo, l); hi = Math.max(hi, l); }
    const ratio = (hi - lo) / drop;
    // 水桶：U 形，棱柱关节竖着走（井里的导轨）
    const bx = x + (def.bucketX ?? -2.4), btop = road + (def.bucketTop ?? -0.5), w = this.wall;
    this.bucket = c.body(DYN, bx, btop - bh / 2, 0, tag('bucket'));
    c.poly(this.bucket, rect(-bw / 2, -bh / 2, -bw / 2 + w, bh / 2), 2, 0.5);
    c.poly(this.bucket, rect(bw / 2 - w, -bh / 2, bw / 2, bh / 2), 2, 0.5);
    c.poly(this.bucket, rect(-bw / 2, -bh / 2, bw / 2, -bh / 2 + w), 2, 0.5);
    this.slide = c.prismatic(c.ground, this.bucket, this.bucket.GetPosition(), { x: 0, y: 1 },
      { enableLimit: true, lowerTranslation: -drop - 0.3, upperTranslation: 0.3 });
    this.armP = [bx, M[1]];
    const pd = new b2PulleyJointDef();
    const tw = tipAt(up);
    pd.Initialize(this.deck, this.bucket, { x: M[0], y: M[1] }, { x: bx, y: M[1] + 0.5 }, { x: tw[0], y: tw[1] }, { x: bx, y: btop }, ratio);
    this.pulley = c.world.CreateJoint(pd);
    // 桥面的质量：收起时自重往后压的力矩 = 桶 + need 的水经缆拉过来的力矩
    //   m桥·g·(span/2)·sin(lean) = (m桶 + need)·g / ratio × 缆的力臂
    const u = [M[0] - tw[0], M[1] - tw[1]], ul = Math.hypot(u[0], u[1]);
    const arm = Math.abs((tw[0] - F[0]) * u[1] / ul - (tw[1] - F[1]) * u[0] / ul);
    const mDeck = (this.bucket.GetMass() + this.need) * arm / (ratio * (span / 2) * Math.sin(lean));
    df.SetDensity(mDeck / (span * th));
    this.deck.ResetMassData();
    this.full = Math.floor((bw - 2 * w) * (bh - w) / (c.ps.GetParticleStride() ** 2));
    if (def.grate ?? true) this.grate = c.grate(bx - bw / 2 - 0.25, bx + bw / 2 + 0.25, road);
    this.bodies.push(this.deck, this.bucket); this.joints.push(this.hinge, this.slide, this.pulley);
  }
  step() {
    const w = this.wall;
    this.water = this.c.count(this.bucket, -this.bw / 2 + w, -this.bh / 2 + w, this.bw / 2 - w, this.bh / 2) * this.c.dropMass();
    if (!this.down && this.hinge.GetJointAngle() > -0.05) { this.down = true; this.c.emit('bridgeDown', this.id); }
  }
  views(out: PropView[]) {
    const c = this.c, bp = this.bucket.GetPosition(), tip = this.pulley.GetAnchorA(new b2Vec2());
    if (this.grate.length) out.push({ type: 'grate', id: this.id, x: 0, y: 0, angle: 0, polys: this.grate, meta: {} });
    out.push(view(c, this, 'drawbridge', this.deck, {
      hinge: this.hingeP, mast: this.sheaveP, bucket: [bp.x, bp.y], bucketSize: [this.bw, this.bh], fill: clamp(this.water / this.need, 0, 1),
      tip: P(tip), ground: this.road, sheave: true,
    }));
  }
  state() { return { angle: this.hinge.GetJointAngle(), down: this.down, water: this.water, need: this.need, bucketY: this.bucket.GetPosition().y }; }
}

// ---------------------------------------------------------------- 高压水炮：喷口一直往外造带速度的水粒子，粒子有寿命
class Cannon implements Mech {
  type = 'cannon' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  body: b2Body; acc = 0; k = 0; t = 0; dir: Pt; muzzle: Pt; perp: Pt; gy: number; emitted = 0;
  constructor(private c: Ctx, readonly id: string, readonly def: CannonDef) {
    const a = def.angle ?? Math.PI, barrel = 1.3;
    this.gy = c.groundAt(def.x);
    const py = this.gy + (def.y ?? 2.2);
    // 炮管：静态刚体上的传感器夹具（不挡车，也不挡水）
    this.body = c.body(STATIC, def.x, py, a, { id, type: 'cannon', part: 'barrel' });
    c.poly(this.body, rect(-0.22, -0.15, barrel, 0.15), 0, 0, { sensor: true });
    this.dir = [Math.cos(a), Math.sin(a)];
    this.perp = [-this.dir[1], this.dir[0]];
    this.muzzle = [def.x + this.dir[0] * (barrel + 0.2), py + this.dir[1] * (barrel + 0.2)];
    this.bodies.push(this.body);
  }
  on(): boolean {
    const p = this.def.pulse;
    if (!p) return true;
    return this.t % (p[0] + p[1]) < p[0];
  }
  step(dt: number) {
    this.t += dt;
    if (!this.on()) { this.acc = 0; return; }
    const d = this.def, v = d.speed ?? 10, life = d.life ?? 1.5, sp = d.spread ?? 0.22;
    this.acc += (d.rate ?? 30) * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      // 喷口上均匀错开的 5 个位置轮流出水
      const o = ((this.k++ % 5) / 4 - 0.5) * 2 * sp;
      this.c.ps.CreateParticle({
        flags: WATER, lifetime: life,
        position: { x: this.muzzle[0] + this.perp[0] * o, y: this.muzzle[1] + this.perp[1] * o },
        velocity: { x: this.dir[0] * v, y: this.dir[1] * v },
      });
      this.emitted++;
    }
  }
  views(out: PropView[]) {
    const pr = this.def.pressure ?? 0.8;
    out.push(view(this.c, this, 'cannon', this.body, { base: [this.def.x, this.gy], pressure: this.on() ? pr : 0, unit: 'MPa', max: Math.ceil(pr * 16) / 10 }));
  }
  state() { return { emitted: this.emitted, on: this.on() }; }
}

// ---------------------------------------------------------------- 终点水箱：静态的 U 形箱，数箱里的粒子
class Tank implements Mech {
  type = 'tank' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  x: number; yb: number; w: number; h: number; wall: number; need: number; fill = 0; full = false; walls: Pt[][]; cap: number; grate: Pt[][] = [];
  constructor(private c: Ctx, readonly id: string, readonly def: TankDef) {
    const h = this.h = def.h ?? 1.6, wl = this.wall = def.wall ?? 0.12;
    this.need = def.need ?? 40; this.x = def.x;
    // 默认宽度按 need 留三成余量：静下来的粒子水一滴大约占 0.65 × 间距²（会被压实）
    const per = PROPS.DROP_AREA * c.ps.GetParticleStride() ** 2;
    const w = this.w = def.w ?? Math.max(2.4, this.need * 1.3 * per / (h - wl) + 2 * wl);
    const yb = this.yb = c.groundAt(def.x) + (def.y ?? 0);
    this.walls = [rect(-w / 2, 0, -w / 2 + wl, h), rect(w / 2 - wl, 0, w / 2, h), rect(-w / 2, 0, w / 2, wl)];
    for (const p of this.walls) c.staticPoly(p.map(([x, y]) => [x + def.x, y + yb] as Pt), 0.8);
    this.cap = Math.floor((w - 2 * wl) * (h - wl) / per);
    if (def.grate) this.grate = c.grate(def.x - w / 2 + wl, def.x + w / 2 - wl, yb + h);
  }
  step() {
    const wl = this.wall;
    this.fill = this.c.count(null, this.x - this.w / 2 + wl, this.yb + wl, this.x + this.w / 2 - wl, this.yb + this.h);
    if (!this.full && this.fill >= this.need) { this.full = true; this.c.emit('tankFull', this.id, { fill: this.fill }); }
  }
  views(out: PropView[]) {
    if (this.grate.length) out.push({ type: 'grate', id: this.id, x: 0, y: 0, angle: 0, polys: this.grate, meta: {} });
    out.push({ type: 'tank', id: this.id, x: this.x, y: this.yb, angle: 0, polys: this.walls, meta: { fill: this.fill, need: this.need, cap: Math.max(this.cap, this.need), wall: this.wall } });
  }
  state() { return { fill: this.fill, full: this.full, cap: this.cap }; }
}

// ---------------------------------------------------------------- 倒水坎：一段很陡的短下坡（静态外形）
class Dumpramp implements Mech {
  type = 'dumpramp' as const; bodies: b2Body[] = []; joints: b2Joint[] = [];
  x: number; y: number; poly: Pt[];
  constructor(private c: Ctx, readonly id: string, readonly def: DumprampDef) {
    const h = def.h ?? 2, up = def.up ?? 5.5, down = def.down ?? 2;
    this.x = def.x; this.y = c.groundAt(def.x) + (def.y ?? 0);
    const a: Pt = [def.x - up, c.groundAt(def.x - up) - 0.02], b: Pt = [def.x + down, c.groundAt(def.x + down) - 0.02];
    const world: Pt[] = [a, [def.x, this.y + h], b];
    c.staticPoly(world, 0.9);
    this.poly = world.map(([x, y]) => [x - this.x, y - this.y] as Pt);
  }
  step() {}
  views(out: PropView[]) { out.push({ type: 'dumpramp', id: this.id, x: this.x, y: this.y, angle: 0, polys: [this.poly], meta: {} }); }
  state() { return {}; }
}

const MAKERS: Record<PropType, new (c: Ctx, id: string, def: any) => Mech> = {
  crate: Crate, seesaw: Seesaw, weighbridge: Weighbridge, plankbridge: Plankbridge, pontoon: Pontoon, boom: Boom, dock: Dock,
  springpad: Springpad, pendulum: Pendulum, elevator: Elevator, drawbridge: Drawbridge, cannon: Cannon, tank: Tank, dumpramp: Dumpramp,
};

// ---------------------------------------------------------------- 入口
export function createProps(world: b2World, ps: b2ParticleSystem, defs: PropDef[], ground: b2Body): Props {
  const events: PropEvent[] = [];
  const c = new Ctx(world, ps, ground, events);
  // 静态外形（码头、倒水坎、水箱）先建，后面的机关找地面高度时能踩在上面
  const order = defs.map((d, i) => i).sort((a, b) => +isDynamicFirst(defs[a]) - +isDynamicFirst(defs[b]));
  const mechs: Mech[] = new Array(defs.length);
  for (const i of order) {
    const d = defs[i], make = MAKERS[d.type];
    if (!make) throw new Error('unknown prop type: ' + (d as any).type);
    const id = d.id || d.type + (i + 1);
    mechs[i] = new make(c, id, d);
  }
  const list: PropHandle[] = mechs.map(m => ({ id: m.id, type: m.type, def: m.def, bodies: m.bodies, joints: m.joints, state: () => m.state() }));
  let alive = true;
  return {
    events, list,
    get: id => list.find(h => h.id === id),
    step(dt: number) {
      if (!alive || dt <= 0) return;
      c.time += dt;
      for (const m of mechs) m.step(dt);
    },
    views() {
      const out: PropView[] = [];
      if (alive) for (const m of mechs) m.views(out);
      return out;
    },
    destroy() {
      if (!alive) return;
      alive = false;
      for (const m of mechs) {
        if (m.destroy) m.destroy();
        for (const b of m.bodies) world.DestroyBody(b);   // 连着的关节一起删
      }
      for (const f of c.statics) ground.DestroyFixture(f);
      events.length = 0;
    },
  };
}
const isDynamicFirst = (d: PropDef) => !(d.type === 'dock' || d.type === 'dumpramp' || d.type === 'tank');
