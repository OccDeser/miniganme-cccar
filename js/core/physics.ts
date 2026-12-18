// 物理世界（@box2d/core + @box2d/particles，Box2D 2.4 和 LiquidFun 的 TypeScript 移植）。
// 原则：所有的力都由引擎算。这里只建刚体、夹具、关节、粒子，设马达的转速和扭矩，不施加任何力、不改速度、不改质量。
//   地面   关卡折线做成链形（Box2D 2.4 的链是单面的：法线在走向的右侧，所以从右往左绕，法线朝上）
//   零件   一笔画（或字、预设）的每一段是一个细长的矩形夹具，两头各伸出半宽，接头处互相盖住、不漏水；
//          夹具密度 = 零件的墨量质量 / 夹具总面积，所以整个零件的质量正好等于墨量（往返、重叠的笔画不重复算）。
//          闭合的笔画里面是空的，水进不去，靠排开的水浮起来
//   车     车身 + 两个轮子，轮子用 WheelJoint：马达 + 弹簧悬挂。没有扶正力；四脚朝天太久就把车重新摆正放回路上
//   水     粒子（fluid.ts）：水池、雨、车里接到的水
//   道具   球 = 仓鼠球：外面一个实心圆（只碰地面、机关、水），里面一圈内壁（只碰车），车用 WheelJoint 挂在球心上，轮子踩着内壁带球滚；
//          装置 = 弹簧腿（棱柱关节）、气囊（多一个封闭形状）、配重块（高密度夹具）、
//          加力（马达）、变大（轮子夹具放大重建）、喷射（往压力舱里注水，水从舱口冲出去，车被反冲往前）
// 给机关（#19）用：world、ps（粒子系统）、ground（地面刚体），afterStep 里可以挂每步的回调。
import '@box2d/particles/dist/particles/src';   // 给 b2World 加上粒子系统（要在建世界之前载入）
import { b2BodyType, b2CircleShape, b2ContactFilter, b2EdgeShape, b2MotorJointDef, b2LinearStiffness, b2PolygonShape, b2PrismaticJointDef, b2Vec2, b2WheelJointDef, b2World } from '@box2d/core';
import type { b2Body, b2Fixture, b2Joint, b2PrismaticJoint, b2WheelJoint, XY } from '@box2d/core';
import C = require('./config');
import { BodyView } from './body-view';
import { createFluid, particleArea, particleMass, WATER } from './fluid';
import type { Holder } from './fluid';
import { mulberry32 } from './rng';
import { SKILLS } from './skills';
import { partShape } from './shape';
import type { PropsHost, Car, EffectKind, Part, PartSpec, Role, Seg, Setup, Shape, ShapeRole, SkillKind, Terrain, View } from './types';

// 刚体 userData 的标记：car = 车上的零件（装置的脚等），机关的 propTag 在 props.ts 里声明
declare module '@box2d/core' {
  interface b2BodyUserDataMap { car: boolean }
}

const G = 10;
const CAR_GROUP = -1;                       // 车上的零件（含装置）互不碰撞
// 碰撞类别：球的外壳不碰车（车在球里面），球的内壁只碰车。地面、机关是默认类别（1），什么都碰；粒子水不看类别，什么夹具都碰
const CAT_CAR = 0x0002, CAT_BALL = 0x0004, CAT_SHELL = 0x0008;
const CAR_FILTER = { groupIndex: CAR_GROUP, categoryBits: CAT_CAR };
const GROW_STEPS = [0.35, 0.5, 0.65, 0.8, 1];

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// ---------------------------------------------------------------- 零件的夹具

/** 一个矩形夹具：半长 hx、半宽 hy、中心 (cx, cy)、角度 a（局部坐标，米） */
export interface StrokeBox { hx: number; hy: number; cx: number; cy: number; a: number }

// 去掉被别的段整个盖住的共线段（往返的辐条原路返回的那一段）：夹具少一半，质量本来就按墨量算，不受影响
export function dedupe(segs: Seg[], th: number): Seg[] {
  const out: Seg[] = [];
  for (const s of segs) {
    const dx = s[2] - s[0], dy = s[3] - s[1], L = Math.hypot(dx, dy);
    if (L < 1e-4) continue;
    const covered = out.some(t => {
      const ex = t[2] - t[0], ey = t[3] - t[1], M = Math.hypot(ex, ey);
      if (Math.abs(dx * ey - dy * ex) / (L * M) > 0.05) return false;               // 不平行
      const off = (p: number, q: number) => Math.abs((p - t[0]) * ey - (q - t[1]) * ex) / M;
      if (off(s[0], s[1]) > th * 0.3 || off(s[2], s[3]) > th * 0.3) return false;   // 不在一条线上
      const u = (p: number, q: number) => ((p - t[0]) * ex + (q - t[1]) * ey) / M;
      const u0 = u(s[0], s[1]), u1 = u(s[2], s[3]);
      return Math.min(u0, u1) > -th * 0.5 && Math.max(u0, u1) < M + th * 0.5;
    });
    if (!covered) out.push(s);
  }
  return out;
}

// 形状 → 矩形夹具（按比例 s 缩放）。每段两头各伸出半宽：任何角度的接头都被两段盖住，接缝里没有粒子钻得过去的缝。
// 夹具比画出来的笔画薄（半宽 STROKE_PHYS_TH）：粒子离刚体表面总隔着差不多一个粒子半径，笔画要是按画的那么厚，
// 在水里就等于又胖了一圈，实心的笔画也排开一大片水、沉不下去（见 docs/physics.md）
export function strokeBoxes(sh: Shape, s: number): StrokeBox[] {
  const th = Math.min(sh.th, C.STROKE_PHYS_TH) * s;
  return dedupe(sh.segs, sh.th).map(g => {
    const len = Math.hypot(g[2] - g[0], g[3] - g[1]) * s;
    return { hx: len / 2 + th, hy: th, cx: (g[0] + g[2]) / 2 * s, cy: (g[1] + g[3]) / 2 * s, a: Math.atan2(g[3] - g[1], g[2] - g[0]) };
  });
}

// 一条折线（局部坐标）→ 矩形夹具，半宽 th，闭合就首尾相连。球壳、装置（气囊、喷射舱）用
function polyBoxes(pts: XY[], th: number, closed: boolean): StrokeBox[] {
  const out: StrokeBox[] = [], n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], len = Math.hypot(b.x - a.x, b.y - a.y);
    out.push({ hx: len / 2 + th, hy: th, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, a: Math.atan2(b.y - a.y, b.x - a.x) });
  }
  return out;
}

// 把一组矩形装到刚体上，总质量 mass（密度 = mass / 总面积）。filter：碰撞过滤（车上的零件是 CAR_FILTER，互不碰撞）
function addBoxes(b: b2Body, boxes: StrokeBox[], mass: number, friction: number, filter: { groupIndex?: number; categoryBits?: number; maskBits?: number }): b2Fixture[] {
  const area = boxes.reduce((t, x) => t + 4 * x.hx * x.hy, 0) || 1;
  return boxes.map(x => b.CreateFixture({
    shape: new b2PolygonShape().SetAsBox(x.hx, x.hy, { x: x.cx, y: x.cy }, x.a),
    density: mass / area, friction, filter,
  }));
}

// 车身最低点（夹具包围盒）
function lowestY(b: b2Body) {
  let y = Infinity;
  for (let f = b.GetFixtureList(); f; f = f.GetNext()) y = Math.min(y, f.GetAABB(0).lowerBound.y);
  return y;
}

// ---------------------------------------------------------------- 世界

export function createPhysics(terrain: Terrain, start: Setup, opt?: { seed?: number }) {
  const world = b2World.Create({ x: 0, y: -G });
  // @box2d/particles 新建刚体时，m_xf0（粒子防穿透用的“上一步刚体在哪”）是原点，不是刚体真正的位置。
  // 新刚体的第一步，引擎就当它从原点一下扫到了这里，把旁边的水甩到几十米每秒（套球、重画零件、变大、水满后才建的浮桥都会碰上）。
  // 建完马上对上。机关（props.ts）用的是同一个 world，一起管到
  const createBody = world.CreateBody.bind(world);
  world.CreateBody = (def) => { const b = createBody(def); b.m_xf0.Copy(b.GetTransform()); return b; };
  // 粒子水跟形状碰不碰：只有球的外壳（实心圆）不碰水。车里接的水在实心圆里面，引擎会使劲把它往外推，
  // 水在球心下面，被推向地面，反作用力就把球顶上天。外壳只管在地上、机关上滚；挡水和浮力靠里面那圈内壁（空心的环）。
  // 粒子防穿透用的射线从圆里面出发不算碰到圆，所以车里的水留在车里，只被内壁拦住。
  // 格栅横条照常跟水有压力接触（#21 试过让横条对水透明：灌水不喷了，可是格栅上面的水贴着横条、车轮垫在一层粒子上，
  // 粒子和刚体之间没有摩擦，沉底的车抓不住地；再加上水灌满到设计水位，2-3 那样的深 V 池子 88 辆预设车只过得去 1 辆。
  // 灌水喷起来的毛病在 fluid.ts 里治：粒子不贴着横条建。见 docs/physics.md 第 19 条）
  let ballSkin: b2Fixture | null = null;
  class WaterFilter extends b2ContactFilter {
    ShouldCollideFixtureParticle(f: b2Fixture) { return f !== ballSkin; }
    ShouldCollideParticleParticle() { return true; }
  }
  world.SetContactFilter(new WaterFilter());
  const rand = mulberry32(opt && opt.seed != null ? opt.seed : 1);

  // 地面：一段段单面边（从右往左走，法线朝上，带前后的“幽灵点”，跟链形一样不卡缝）。挨得太近的点合并。
  // 不用一整条链形：粒子系统查询刚体时，每碰到链的一个子边都会把整条链的所有子边再扫一遍（边数的平方），
  // 关卡几百个点时一步要几十毫秒；拆成独立的边就是线性的
  const ground = world.CreateBody();
  {
    const pts: b2Vec2[] = [];
    for (const p of terrain.points) {
      const q = pts[pts.length - 1];
      if (!q || Math.hypot(p[0] - q.x, p[1] - q.y) > 0.02) pts.push(new b2Vec2(p[0], p[1]));
    }
    pts.reverse();
    const n = pts.length, before = new b2Vec2(pts[0].x + 1, pts[0].y), after = new b2Vec2(pts[n - 1].x - 1, pts[n - 1].y);
    for (let i = 0; i + 1 < n; i++) {
      const shape = new b2EdgeShape().SetOneSided(i > 0 ? pts[i - 1] : before, pts[i], pts[i + 1], i + 2 < n ? pts[i + 2] : after);
      ground.CreateFixture({ shape, friction: C.GROUND_FRICTION });
    }
  }

  // 水池格栅：一根根短横条，也是地面的夹具。每根只有上表面一条单面边：轮子从上面压着走；
  // 桨轮、星轮的辐条从缝里伸下去以后，从下面转上来会穿过横条，不会卡死在格栅里（实心横条会卡）
  // 两头的“幽灵顶点”往横条下面折 GRATE_CORNER 度：轮子跨在缝上时，两边横条的端角托得住它（端角上的接触方向偏得不多）。
  // 幽灵顶点和横条共线时，端角上的接触全被当成“相邻的边”扔掉，慢慢压到缝上的轮子会陷进缝里、空转着卡住；
  // 折成直角又太多：轮缘是一圈小方块，端角卡进方块之间的缝里，像齿条卡住齿轮，轮子转不动
  for (const pool of terrain.pools) for (const [x0, y0, x1, y1] of pool.grate) {
    const len = Math.hypot(x1 - x0, y1 - y0), tx = (x1 - x0) / len, ty = (y1 - y0) / len;   // 横条方向（往右），朝上的法线是 (-ty, tx)
    const c = Math.cos(C.GRATE_CORNER * Math.PI / 180), s = Math.sin(C.GRATE_CORNER * Math.PI / 180);
    const shape = new b2EdgeShape().SetOneSided({ x: x1 + tx * c + ty * s, y: y1 + ty * c - tx * s }, { x: x1, y: y1 }, { x: x0, y: y0 }, { x: x0 - tx * c + ty * s, y: y0 - ty * c - tx * s });
    ground.CreateFixture({ shape, friction: C.GROUND_FRICTION });
  }

  const fluid = createFluid(world, terrain, rand);
  const stepConf = { velocityIterations: 8, positionIterations: 3, particleIterations: fluid.iterations };
  let view: View | null = null;
  const afterStep: ((dt: number) => void)[] = [];

  const unset = null as unknown as Part;   // 下面“初始造车”马上装上
  const car: Car = {
    body: unset, front: unset, rear: unset,
    water: 0,           // 车身凹槽里的水（面积），只是读数
    drops: 0,           // 车身凹槽里的粒子数
    spilled: 0, spillAt: null,   // 旧的洒水效果接口：洒出来的水现在就是粒子，这两个一直是 0 / null
    flipTime: 0, resets: 0,
    lastProgressX: 0, stuckTime: 0,
    effect: null,       // 正在生效的道具：{ kind: 'ball' 或装置名, t: 剩余秒数, total }
    ball: null,         // { body, R }
    ghost: false,       // 在球里（车是干的，不算入水）
    submerged: 0,       // 车身泡在活着的池子里：1，不然 0（只是读数）
  };
  const parts = () => [car.body, car.front, car.rear];
  const holder = (): Holder => ({ body: car.body.b, shape: car.body.shape, scale: car.body.scale });
  const wheelReach = () => Math.max(car.front.shape.reach * car.front.scale, car.rear.shape.reach * car.rear.scale);

  // 装置额外建的东西（结束时删掉）
  interface Gadget { foot?: b2Body; leg?: b2PrismaticJoint; fixtures?: b2Fixture[]; jet?: { x0: number; x1: number; y0: number; y1: number }; jetAcc: number }
  let gadget: Gadget | null = null;
  const isGadget = (f: b2Fixture) => !!gadget && !!gadget.fixtures && gadget.fixtures.indexOf(f) >= 0;

  // 整车质量（引擎里的质量：零件 + 装置），不含水
  const carMass = () => {
    let m = 0;
    for (const p of parts()) m += p.b.GetMass();
    if (gadget && gadget.foot) m += gadget.foot.GetMass();
    return m;
  };

  // 按比例 s 重新装零件的夹具（质量 = 墨量，不随比例变）。车身上的装置夹具不动
  function fitFixtures(part: Part, s: number) {
    const b = part.b;
    for (let f = b.GetFixtureList(); f;) { const n = f.GetNext(); if (!isGadget(f)) b.DestroyFixture(f); f = n; }
    addBoxes(b, strokeBoxes(part.shape, s), part.shape.mass, part.role === 'body' ? C.BODY_FRICTION : C.WHEEL_FRICTION, CAR_FILTER);
    part.scale = s;
  }

  function newPart(role: ShapeRole, shape: Shape, pos: XY, angle: number, vel?: XY, angVel?: number, grow?: boolean): Part {
    // 新刚体带着它替换掉的那个零件的速度（动量守恒），不是加力
    const b = world.CreateBody({ type: b2BodyType.b2_dynamicBody, position: pos, angle, linearVelocity: vel || { x: 0, y: 0 }, angularVelocity: angVel || 0 });
    const part: Part = { role, shape, b, body: new BodyView(b), scale: 1, grow: grow ? 0 : 1, mul: 1, mulTarget: 1, joint: null };
    fitFixtures(part, grow ? GROW_STEPS[0] : 1);
    return part;
  }

  // 轮子装到车身上：WheelJoint。车身上的锚点是轴的位置，轮子上的锚点是轮心；沿车身的“上”方向滑（弹簧悬挂），马达带轮子转
  let motorMul = { speed: 1, torque: 1 };
  function makeJoint(w: Part, sign: number) {
    const jd = new b2WheelJointDef();
    jd.bodyA = car.body.b; jd.bodyB = w.b;
    jd.localAnchorA.Set(sign * C.AXLE_X, car.body.shape.axleY * car.body.scale);
    jd.localAnchorB.Set(0, 0);
    jd.localAxisA.Set(0, 1);
    jd.enableMotor = true;
    jd.motorSpeed = -C.MOTOR_SPEED * motorMul.speed;
    jd.maxMotorTorque = C.MOTOR_TORQUE * motorMul.torque;
    b2LinearStiffness(jd, C.SUSP_FREQ, C.SUSP_DAMP, jd.bodyA, jd.bodyB);
    jd.enableLimit = true; jd.lowerTranslation = C.SUSP_LOWER; jd.upperTranslation = C.SUSP_UPPER;
    w.joint = world.CreateJoint(jd) as b2WheelJoint;
  }

  // 轮子压在车以外的刚体（地面、机关、球壳）上的力（牛）：上一步各接触点法向冲量之和 / dt
  // 车的零件（车身、轮子、装置的脚）。落地删雨时球也算车上的（fluid.ts 的 soak）
  const isCarPart = (o: b2Body) => o === car.body.b || o === car.front.b || o === car.rear.b || !!(o.GetUserData() as { car?: boolean }).car;
  fluid.carTest(o => isCarPart(o) || (car.ball != null && o === car.ball.body.b));
  function wheelLoad(b: b2Body, dt: number) {
    let imp = 0;
    for (let e = b.GetContactList(); e; e = e.next) {
      if (!e.contact.IsTouching()) continue;
      const o = e.other;
      if (isCarPart(o)) continue;
      const m = e.contact.GetManifold();
      for (let k = 0; k < m.pointCount; k++) imp += m.points[k].normalImpulse;
    }
    return imp / dt;
  }
  // 马达扭矩上限 = 抓地：MOTOR_GRIP × 轮子压在地上的力 × 轮子半径（就是摩擦能传的最大扭矩），夹在 MOTOR_TORQUE_FREE 和 MOTOR_TORQUE 之间。
  // 在球里用 ballTau（startBall 里按车重和车在球里的位置算好）
  let ballTau = 0, ballSteady: b2Joint | null = null;
  function torqueLimit(w: Part, dt: number) {
    if (car.ball) return Math.min(C.MOTOR_TORQUE, ballTau);
    const t = C.MOTOR_GRIP * wheelLoad(w.b, dt) * w.shape.reach * w.scale;
    return Math.max(C.MOTOR_TORQUE_FREE, Math.min(C.MOTOR_TORQUE, t));
  }

  function setMotors(speedMul: number, torqueMul: number) {
    motorMul = { speed: speedMul, torque: torqueMul };
    for (const w of [car.front, car.rear]) {
      if (!w.joint) continue;
      w.joint.SetMotorSpeed(-C.MOTOR_SPEED * speedMul);
      w.joint.SetMaxMotorTorque(C.MOTOR_TORQUE * torqueMul);
    }
  }

  // 整辆车端正地摆在 x 处（轮轴高度 wheelY），静止；旧的刚体删掉重建
  function buildCar(bs: Shape, fs: Shape, rs: Shape, x: number, wheelY: number) {
    for (const p of [car.body, car.front, car.rear]) if (p) world.DestroyBody(p.b);
    car.body = newPart('body', bs, { x, y: wheelY - bs.axleY }, 0);
    car.front = newPart('wheel', fs, { x: x + C.AXLE_X, y: wheelY }, 0);
    car.rear = newPart('wheel', rs, { x: x - C.AXLE_X, y: wheelY }, 0);
    makeJoint(car.front, 1);
    makeJoint(car.rear, -1);
    for (const p of parts()) fluid.clearInBody(p.b);
    fluid.clearInside(holder());
  }

  // 初始造车
  {
    const bs = partShape(start.body, 'body')!, fs = partShape(start.front, 'wheel')!, rs = partShape(start.rear, 'wheel')!;
    const x = 3;
    buildCar(bs, fs, rs, x, terrain.groundY(x) + Math.max(fs.reach, rs.reach) + 0.15);
  }

  function setWheel(role: 'front' | 'rear', shape: Shape) {
    const old = car[role], b = old.b;
    const pos = b.GetPosition().Clone(), ang = b.GetAngle(), vel = b.GetLinearVelocity().Clone(), av = b.GetAngularVelocity();
    world.DestroyBody(b);
    car[role] = newPart('wheel', shape, pos, ang, vel, av, true);
    makeJoint(car[role], role === 'front' ? 1 : -1);
  }

  function setBody(shape: Shape) {
    const fb = car.front.b, rb = car.rear.b, ob = car.body.b;
    const wf = fb.GetPosition(), wr = rb.GetPosition();
    const ang = Math.atan2(wf.y - wr.y, wf.x - wr.x);
    const mx = (wf.x + wr.x) / 2, my = (wf.y + wr.y) / 2, axleY = shape.axleY;
    const pos = { x: mx + Math.sin(ang) * axleY, y: my - Math.cos(ang) * axleY };
    const vel = ob.GetLinearVelocity().Clone(), av = ob.GetAngularVelocity();
    world.DestroyBody(ob);   // 关节跟着一起删
    car.body = newPart('body', shape, pos, ang, vel, av, true);
    car.front.joint = null; car.rear.joint = null;
    makeJoint(car.front, 1);
    makeJoint(car.rear, -1);
    fluid.clearInside(holder());
  }

  // 换部位：role 为 front / rear / body，spec 是字、预设名或一笔画 { pts }。道具生效时不能换
  function setPart(role: Role, spec: PartSpec): boolean {
    if (car.effect) return false;
    const shape = partShape(spec, role === 'body' ? 'body' : 'wheel');
    if (!shape) return false;
    if (role === 'body') setBody(shape); else setWheel(role, shape);
    return true;
  }

  // 把整辆车挪到 (x, 轮轴高度 wheelY) 并摆正：只改位置和角度（套球的时候用），速度不动。车里接的水跟着挪
  function placeCar(x: number, wheelY: number) {
    const axleY = car.body.shape.axleY * car.body.scale, water = fluid.grab(holder());
    car.body.b.SetTransformXY(x, wheelY - axleY, 0);
    car.front.b.SetTransformXY(x + C.AXLE_X, wheelY, car.front.b.GetAngle());
    car.rear.b.SetTransformXY(x - C.AXLE_X, wheelY, car.rear.b.GetAngle());
    fluid.place(holder(), water);
  }

  // 四脚朝天太久：把车重建在当前位置上方（新刚体，静止）。车里的水留在原地
  // 只看车脚下（±1.6 米）比这里高不到 1 米的地面：更高的是坑壁、井壁，车往离开坑壁的方向挪一点，不能借着翻车从坑里“长”出去
  function resetCar() {
    let x = car.body.b.GetPosition().x;
    const g0 = terrain.groundY(x);
    for (let dx = 0.2; dx <= 1.6; dx += 0.2) {
      if (terrain.groundY(x + dx) > g0 + 1) { x -= 1.7 - dx; break; }
      if (terrain.groundY(x - dx) > g0 + 1) { x += 1.7 - dx; break; }
    }
    const g1 = terrain.groundY(x);
    let gy = -1e9;
    for (let dx = -1.6; dx <= 1.6; dx += 0.2) { const g = terrain.groundY(x + dx); if (g <= g1 + 1) gy = Math.max(gy, g); }
    if (car.effect) endEffect();
    buildCar(car.body.shape, car.front.shape, car.rear.shape, x, gy + Math.max(car.front.shape.reach, car.rear.shape.reach) + 0.4);
    car.flipTime = 0;
    car.resets++;
  }

  // ---------------------------------------------------------------- 道具：球（仓鼠球）
  // 球是一个刚体：外面一个实心圆（只碰地面、机关和水，不碰车：滚起来是正圆，不颠），里面一圈细矩形是内壁（只碰车）。
  // 车身用 WheelJoint 挂在球心上：车只能沿自己的“上”方向滑、绕着球心转，车的重量把轮子压在内壁上；
  // 另有一个只管转角的 MotorJoint 让车身保持水平（扭矩有上限），车在球里不翻跟头。
  // 轮子的马达照常转，靠摩擦把内壁往后蹬，球就往前滚。球带着车原来的速度（按纯滚动设好角速度）：冲过坑、冲上坎靠的是动量
  function startBall() {
    const R = C.BALL_RADIUS, th = C.BALL_TH, Rin = R - C.BALL_WALL;
    const wf = car.front.b.GetPosition(), wr = car.rear.b.GetPosition();
    const mx = (wf.x + wr.x) / 2, my = (wf.y + wr.y) / 2;
    const dw = Rin - wheelReach() - 0.02;                                       // 轮心离球心多远：轮子刚好贴着内壁
    const h = Math.sqrt(Math.max(0.05, dw * dw - C.AXLE_X * C.AXLE_X));          // 轮轴在球心下面多深
    let cy = -1e9;
    for (let dx = -R; dx <= R; dx += 0.1) cy = Math.max(cy, terrain.groundY(mx + dx) + Math.sqrt(Math.max(0, R * R - dx * dx)));
    cy = Math.max(cy + 0.02, my + h);
    const vel = car.body.b.GetLinearVelocity().Clone();
    placeCar(mx, cy - h);
    const b = world.CreateBody({ type: b2BodyType.b2_dynamicBody, position: { x: mx, y: cy }, linearVelocity: vel, angularVelocity: -vel.x / R });
    ballSkin = b.CreateFixture({
      shape: new b2CircleShape(R), density: C.BALL_SKIN_MASS / (Math.PI * R * R), friction: C.BALL_FRICTION,
      filter: { categoryBits: CAT_BALL, maskBits: 0xffff & ~(CAT_CAR | CAT_SHELL) },
    });
    const n = C.BALL_SEGS, pts: XY[] = [];
    for (let i = 0; i < n; i++) pts.push({ x: (Rin + th) * Math.cos(i / n * 2 * Math.PI), y: (Rin + th) * Math.sin(i / n * 2 * Math.PI) });
    addBoxes(b, polyBoxes(pts, th, true), C.BALL_MASS, C.BALL_FRICTION, { categoryBits: CAT_SHELL, maskBits: CAT_CAR });
    // 车挂在球心上：沿车身的“上”方向能滑（车重把轮子压在内壁上），绕球心自由转
    const jd = new b2WheelJointDef();
    jd.bodyA = car.body.b; jd.bodyB = b;
    jd.localAnchorA.Set(0, h + car.body.shape.axleY * car.body.scale);
    jd.localAnchorB.Set(0, 0);
    jd.localAxisA.Set(0, 1);
    jd.enableMotor = false; jd.stiffness = 0; jd.damping = 0;
    jd.enableLimit = true; jd.lowerTranslation = -0.5; jd.upperTranslation = 0.5;
    world.CreateJoint(jd);
    // 马达扭矩：按车重（含车里的水）平分到两个轮子 × BALL_GRIP × 轮子半径——车越重，蹬内壁的力越大，球滚得越有劲。
    // 轮子蹬内壁的摩擦力 F = 2τ / r 对球心有 F × Rin 的力矩，会把车顺着内壁往上掀（车在球里绕球心转圈、翻跟头）。
    // 所以车身上挂一个“平衡”：车身和地面之间一个只管转角的 MotorJoint（不管位置），把车身拉回水平，扭矩上限 BALL_STEADY × F × Rin
    const wm = weight().kg;
    ballTau = C.BALL_GRIP * wm * G / 2 * wheelReach();
    const md = new b2MotorJointDef();
    md.Initialize(ground, car.body.b);
    md.angularOffset = 0; md.maxForce = 0; md.correctionFactor = 0.3;
    md.maxTorque = C.BALL_STEADY * (2 * ballTau / wheelReach()) * Rin;
    ballSteady = world.CreateJoint(md);
    fluid.clearCircle(mx, cy, R, holder());   // 球里的水删掉，车里接的水留着
    car.ball = { body: new BodyView(b), R };
    car.ghost = true;
  }

  function stopBall() {
    if (!car.ball) return;
    if (ballSteady) { world.DestroyJoint(ballSteady); ballSteady = null; }
    world.DestroyBody(car.ball.body.b);   // 挂车的关节跟着一起删
    ballSkin = null;
    car.ball = null;
    car.ghost = false;
  }

  // ---------------------------------------------------------------- 道具：装置（技能）

  function gadgetFixtures(boxes: StrokeBox[], mass: number) {
    return addBoxes(car.body.b, boxes, mass, C.BODY_FRICTION, CAR_FILTER);
  }

  function startSkill(kind: SkillKind) {
    const sh = car.body.shape, s = car.body.scale, bb = sh.bbox, b = car.body.b;
    gadget = { jetAcc: 0 };
    if (kind === 'dash') setMotors(C.DASH_SPEED, C.DASH_TORQUE);   // 加力：马达更快、更有劲
    else if (kind === 'grow') {
      // 变大：轮子夹具逐步放大重建（step 里），扭矩跟着放大，贴地的推力才不变小
      car.front.mulTarget = C.GROW_MUL; car.rear.mulTarget = C.GROW_MUL;
      setMotors(1, C.GROW_MUL);
    } else if (kind === 'jump') {
      // 弹簧腿：车身底部中间一块脚板，棱柱关节往下伸，马达把脚板压向地面，反作用力把车顶起来。
      // 脚板没有摩擦：有摩擦的话车往前跑时脚板被地面拽住，车会被绊得往后翻，水平速度也没了
      const top = (bb.y0 + sh.th) * s - 0.08, lowest = sh.axleY * s - wheelReach();
      const p = b.GetWorldPoint({ x: 0, y: top }, new b2Vec2());
      const foot = world.CreateBody({ type: b2BodyType.b2_dynamicBody, position: p, angle: b.GetAngle(), linearVelocity: b.GetLinearVelocity(), userData: { car: true } });
      foot.CreateFixture({ shape: new b2PolygonShape().SetAsBox(C.LEG_FOOT, 0.05), density: C.LEG_MASS / (C.LEG_FOOT * 0.2), friction: 0, filter: CAR_FILTER });
      const jd = new b2PrismaticJointDef();
      jd.bodyA = b; jd.bodyB = foot;
      jd.localAnchorA.Set(0, top); jd.localAnchorB.Set(0, 0); jd.localAxisA.Set(0, -1);
      jd.enableLimit = true; jd.lowerTranslation = 0; jd.upperTranslation = top - lowest + C.LEG_PUSH;
      jd.enableMotor = true; jd.maxMotorForce = C.LEG_FORCE; jd.motorSpeed = C.LEG_SPEED;
      gadget.foot = foot;
      gadget.leg = world.CreateJoint(jd) as b2PrismaticJoint;
    } else if (kind === 'float') {
      // 气囊：车身顶上一个封闭的圆角形状（里面是空的，水进不去），泡进水里就把车往上托
      const cx = (bb.x0 + bb.x1) / 2 * s, cy = bb.y1 * s + C.AIRBAG_H + 0.08, W = C.AIRBAG_W, H = C.AIRBAG_H, pts: XY[] = [];
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * 2 * Math.PI, c = Math.cos(a), sn = Math.sin(a);
        pts.push({ x: cx + W * Math.sign(c) * Math.pow(Math.abs(c), 0.6), y: cy + H * Math.sign(sn) * Math.pow(Math.abs(sn), 0.6) });   // 超椭圆：比椭圆方一点
      }
      gadget.fixtures = gadgetFixtures(polyBoxes(pts, 0.05, true), C.AIRBAG_MASS);
      const w = b.GetWorldPoint({ x: cx, y: cy }, new b2Vec2());
      fluid.clearCircle(w.x, w.y, H);   // 气囊里面不能有水
    } else if (kind === 'steady') {
      // 配重块：车身底部一块高密度的夹具，重心变低，压得住
      gadget.fixtures = gadgetFixtures([{ hx: 0.55, hy: 0.1, cx: 0, cy: sh.axleY * s + 0.12, a: 0 }], C.BALLAST_MASS);
    } else if (kind === 'fly') {
      // 喷射：车尾上方一个压力舱（三面墙，开口朝后）。每步往舱里注入和舱一起运动的粒子（注水本身不带动量），
      // 粒子挤在一起压力变大，从开口冲出去，舱的前壁被压力推着往前（反冲）——推力是引擎的粒子压力算出来的
      const x1 = bb.x0 * s - 0.06, x0 = x1 - C.JET_LEN, y0 = sh.axleY * s + 0.95, y1 = y0 + C.JET_H, t = 0.05;
      const pts: XY[] = [{ x: x0, y: y1 + t }, { x: x1 + t, y: y1 + t }, { x: x1 + t, y: y0 - t }, { x: x0, y: y0 - t }];
      gadget.fixtures = gadgetFixtures(polyBoxes(pts, t, false), 0.2);
      gadget.jet = { x0: x1 - C.JET_LEN * 0.6, x1: x1 - 0.06, y0: y0 + 0.06, y1: y1 - 0.06 };
    }
  }

  function stopSkill(kind: SkillKind) {
    if (kind === 'dash') setMotors(1, 1);
    else if (kind === 'grow') { car.front.mulTarget = 1; car.rear.mulTarget = 1; setMotors(1, 1); }
    if (gadget) {
      if (gadget.foot) world.DestroyBody(gadget.foot);
      if (gadget.fixtures) for (const f of gadget.fixtures) if (f.GetBody() === car.body.b) car.body.b.DestroyFixture(f);
      gadget = null;
    }
  }

  const jetDef = { flags: WATER, position: new b2Vec2(), velocity: new b2Vec2(), lifetime: 0 };
  function skillStep(kind: SkillKind, dt: number) {
    const e = car.effect!;
    if (!gadget) return;
    if (kind === 'jump' && gadget.leg && e.t < e.total * 0.45) gadget.leg.SetMotorSpeed(-C.LEG_SPEED * 0.5);   // 收腿
    if (kind === 'fly' && gadget.jet) {
      const j = gadget.jet, b = car.body.b, ps = fluid.ps;
      gadget.jetAcc += C.JET_RATE * dt;
      while (gadget.jetAcc >= 1) {
        gadget.jetAcc -= 1;
        if (ps.GetParticleCount() >= C.PARTICLE_CAP - 4) continue;
        b.GetWorldPoint({ x: j.x0 + rand() * (j.x1 - j.x0), y: j.y0 + rand() * (j.y1 - j.y0) }, jetDef.position);
        b.GetLinearVelocityFromWorldPoint(jetDef.position, jetDef.velocity);
        jetDef.lifetime = C.JET_LIFE;
        ps.CreateParticle(jetDef);
      }
    }
  }

  // 开始一个道具效果。kind 为 'ball' 或装置名；有效果在生效时不能再用
  function useEffect(kind: EffectKind): boolean {
    if (car.effect) return false;
    if (kind === 'ball') { startBall(); car.effect = { kind, t: C.BALL_TIME, total: C.BALL_TIME }; return true; }
    const def = SKILLS[kind];
    if (!def) return false;
    startSkill(kind);
    car.effect = { kind, t: def.time, total: def.time };
    return true;
  }

  function endEffect() {
    const e = car.effect;
    if (!e) return;
    if (e.kind === 'ball') stopBall(); else stopSkill(e.kind);
    car.effect = null;
  }

  // ---------------------------------------------------------------- 每步

  function step(dt: number) {
    // 新换上的零件逐步长大；变大装置让轮子逐步放大或缩回（重建夹具）
    for (const p of parts()) {
      if (p.grow < 1) p.grow = Math.min(1, p.grow + dt / C.GROW_TIME);
      if (p.mul !== p.mulTarget) {
        const d = dt / C.GROW_TIME * (C.GROW_MUL - 1);
        p.mul = p.mul < p.mulTarget ? Math.min(p.mulTarget, p.mul + d) : Math.max(p.mulTarget, p.mul - d);
      }
      const base = GROW_STEPS[Math.min(GROW_STEPS.length - 1, Math.floor(p.grow * (GROW_STEPS.length - 1) + 1e-6))];
      const target = base * Math.round(p.mul * 10) / 10;
      if (Math.abs(target - p.scale) > 1e-6) fitFixtures(p, target);
    }
    if (car.effect && car.effect.kind !== 'ball') skillStep(car.effect.kind, dt);
    // 马达扭矩看抓地：牵引力受轮子压在地上的力限制。车在水里几乎没有重量，轮子压得很轻，扭矩也就小；
    // 不这样的话，马达的反扭矩全压在几乎没重量的车身上，车会被自己的轮子掀翻
    for (const w of [car.front, car.rear]) if (w.joint) w.joint.SetMaxMotorTorque(torqueLimit(w, dt) * motorMul.torque);
    const bb = car.body.b, x = bb.GetPosition().x;
    fluid.before(dt, x, view || { x0: x - C.RAIN_BEHIND, x1: x + C.RAIN_AHEAD, top: 0 }, holder());

    world.Step(dt, stepConf);
    if (propsHost) propsHost.step(dt);

    fluid.after(holder());
    car.drops = fluid.held();
    car.water = car.drops * particleArea();
    const pool = terrain.poolAt(x);
    car.submerged = pool && fluid.liveAt(x) && lowestY(bb) < pool.level ? 1 : 0;
    for (const f of afterStep) f(dt);

    if (car.effect) { car.effect.t -= dt; if (car.effect.t <= 0) endEffect(); }
    // 翻车：四脚朝天太久就重新摆正（在球里不算）
    const a = wrapAngle(car.body.b.GetAngle());
    if (!car.ghost && Math.cos(a) < -0.2) car.flipTime += dt; else car.flipTime = 0;
    if (car.flipTime > C.FLIP_RESET_AFTER) resetCar();
    // 卡住检测（只用于提示）
    const nx = car.body.b.GetPosition().x;
    if (nx > car.lastProgressX + 0.5) { car.lastProgressX = nx; car.stuckTime = 0; } else car.stuckTime += dt;
  }

  // 车重读数：整车（含装置）+ 车身凹槽里的水。cap：车身端正时凹槽装满能装多少千克水
  function weight() {
    const water = car.drops * particleMass();
    const s = car.body.scale, cap = car.body.shape.cavityArea * s * s * (C.INK_DENSITY / C.INK_SG);
    return { kg: carMass() + water, water, cap, drops: car.drops };
  }

  // 关卡机关（#19）：createProps(world, ps, defs, ground) 建好以后挂上来，每步跟着 world.Step 走
  let propsHost: PropsHost | null = null;

  return {
    // world：b2World；ps：粒子系统（strictContactCheck 开着）；ground：唯一的静态地面刚体（地面的单面边 + 水池格栅）
    world, ps: fluid.ps, ground, liquid: fluid, car, afterStep,
    attachProps: (h: PropsHost | null) => { if (propsHost) propsHost.destroy(); propsHost = h; },
    props: () => (propsHost ? propsHost.views() : null),
    propEvents: () => (propsHost ? propsHost.events.splice(0) : []),
    setPart, step, resetCar, useEffect, endEffect, carMass, weight,
    setView: (v: View | null) => { view = v; },
    x: () => car.body.b.GetPosition().x,
    angle: () => wrapAngle(car.body.b.GetAngle()),
    // 车身凹槽现在的容量（面积）
    capacity: () => car.body.shape.cavityArea * car.body.scale * car.body.scale,
    // 往车身凹槽里倒水（工具、标定用）：倒到 frac 成满，返回倒了几个粒子
    pour: (frac: number) => fluid.pour(holder(), frac),
    // 画面用的粒子水：{ pos, count, radius, vel }
    fluid: () => fluid.feed(),
  };
}
