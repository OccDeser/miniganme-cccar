// 物理世界：地面、车（车身 + 前后轮）、换部位、水（浮力、阻力、划水）、防翻车、道具效果（球、技能）
// （#18 会换成别的物理引擎，力的部分类型先从简）
import { Box, Chain, Circle, RevoluteJoint, Vec2, World } from 'planck';
import type { Body, Contact, ContactImpulse } from 'planck';
import C = require('./config');
import { SKILLS } from './skills';
import { partShape } from './shape';
import * as water from './water';
import type { Car, EffectKind, Part, PartSpec, Role, Setup, Shape, ShapeRole, SkillKind, Terrain } from './types';

const V = (x: number, y: number) => new Vec2(x, y);
// 记下压在泥上的是哪个轮子（pre-solve 记，post-solve 用）
type MudContact = Contact & { mudWheel?: Part | null };
const GROW_STEPS = [0.35, 0.5, 0.65, 0.8, 1];

function wrapAngle(a: number) { return Math.atan2(Math.sin(a), Math.cos(a)); }
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export function createPhysics(terrain: Terrain, start: Setup) {
  const world = new World({ gravity: V(0, -10) });
  const ground = world.createBody();
  ground.createFixture(new Chain(terrain.points.map(p => V(p[0], p[1])), false), { friction: C.GROUND_FRICTION });

  const unset = null as unknown as Part;   // 下面“初始造车”马上装上
  const car: Car = {
    body: unset, front: unset, rear: unset,   // 每个部位：{ role, shape, body, scale, grow, mul, mulTarget, joint }
    water: 0,           // 车身凹槽里的水（面积），只读；水的状态在 hold 里
    hold: water.createHold(),
    spilled: 0,         // 本帧洒出的水，给画面做效果
    spillAt: null,      // 最近一次从哪儿洒的 { x, y }
    flipTime: 0,
    resets: 0,
    lastProgressX: 0, stuckTime: 0,
    effect: null,       // 正在生效的道具：{ kind: 'ball' 或技能名, t: 剩余秒数, total }
    ball: null,         // { body, R }
    ghost: false,       // 在球里：车不和任何东西碰撞
    submerged: 0,       // 本帧泡在水里的格子数
  };
  const parts = () => [car.body, car.front, car.rear];
  // 整车质量（不含槽里的水）
  const carMass = () => car.body.shape.mass + car.front.shape.mass + car.rear.shape.mass;
  const wheelReach = () => Math.max(car.front.shape.reach * car.front.mul, car.rear.shape.reach * car.rear.mul);
  const isWheelBody = (b: Body) => (car.front && b === car.front.body) || (car.rear && b === car.rear.body);
  const effectIs = (k: EffectKind) => car.effect && car.effect.kind === k;

  // 平坦的池底是烂泥：沉到底的车轮打滑（岸坡不算）。稳重技能让轮子抓地更牢
  world.on('pre-solve', (contact: MudContact) => {
    const m = contact.getWorldManifold(null);
    if (!m || !m.points.length) return;
    const p = m.points[0], pool = terrain.poolAt(p.x);
    const mud = pool && p.y < pool.bottom + 0.15;
    const steady = effectIs('steady') && (isWheelBody(contact.getFixtureA().getBody()) || isWheelBody(contact.getFixtureB().getBody()));
    // 记下这是哪个轮子压在泥上，post-solve 里累计压力
    contact.mudWheel = null;
    if (mud) for (const w of [car.front, car.rear]) if (contact.getFixtureA().getBody() === w.body || contact.getFixtureB().getBody() === w.body) contact.mudWheel = w;
    if (mud) contact.setFriction(steady ? C.MUD_FRICTION * 2 : C.MUD_FRICTION);
    else if (steady) contact.setFriction(C.STEADY_FRICTION);
  });

  world.on('post-solve', (contact: MudContact, impulse: ContactImpulse) => {
    const w = contact.mudWheel;
    if (!w) return;
    const ns = impulse.normalImpulses;
    for (let i = 0; i < ns.length; i++) w.mudJ = (w.mudJ || 0) + ns[i];
  });

  function clearFixtures(b: Body) {
    for (let f = b.getFixtureList(); f;) { const n = f.getNext(); b.destroyFixture(f); f = n; }
  }

  // 按缩放比例 s 给刚体装上碰撞体。质量 = 零件的墨量 × 墨的密度（缩放时不变）
  function fitFixtures(part: Part, s: number) {
    const b = part.body, sh = part.shape, th = sh.th * s;
    const boxes = sh.segs.map(g => {
      const len = Math.hypot(g[2] - g[0], g[3] - g[1]) * s;
      return { hx: len / 2 + th * 0.9, cx: (g[0] + g[2]) / 2 * s, cy: (g[1] + g[3]) / 2 * s, a: Math.atan2(g[3] - g[1], g[2] - g[0]) };
    });
    const area = boxes.reduce((t, x) => t + x.hx * 2 * th * 2, 0) || 1;
    const mass = sh.mass;
    clearFixtures(b);
    for (const x of boxes) {
      b.createFixture(new Box(x.hx, th, V(x.cx, x.cy), x.a), {
        density: mass / area,
        friction: part.role === 'body' ? C.BODY_FRICTION : C.WHEEL_FRICTION,
        filterGroupIndex: -1,              // 车上的部件互不碰撞
        filterMaskBits: car.ghost ? 0 : 0xffff,
      });
    }
    part.scale = s;
  }

  function setGhost(on: boolean) {
    car.ghost = on;
    for (const p of parts()) {
      for (let f = p.body.getFixtureList(); f; f = f.getNext()) f.setFilterData({ groupIndex: -1, categoryBits: 1, maskBits: on ? 0 : 0xffff });
    }
  }

  function axleLocal(bodyShape: Shape, sign: number) {
    return V(sign * C.AXLE_X, bodyShape.axleY);
  }

  function makeJoint(wheelPart: Part, sign: number) {
    const anchor = car.body.body.getWorldPoint(axleLocal(car.body.shape, sign));
    wheelPart.body.setPosition(anchor);
    wheelPart.joint = world.createJoint(new RevoluteJoint({
      enableMotor: true, motorSpeed: -C.MOTOR_SPEED, maxMotorTorque: C.MOTOR_TORQUE,
    }, car.body.body, wheelPart.body, anchor));
  }

  function setMotors(speedMul: number, torqueMul: number) {
    for (const w of [car.front, car.rear]) {
      if (!w.joint) continue;
      w.joint.setMotorSpeed(-C.MOTOR_SPEED * speedMul);
      w.joint.setMaxMotorTorque(C.MOTOR_TORQUE * torqueMul);
    }
  }

  function newPart(role: ShapeRole, shape: Shape, pos: Vec2, angle: number, vel?: Vec2, angVel?: number, grow?: boolean): Part {
    const body = world.createDynamicBody({ position: pos, angle, angularDamping: role === 'body' ? 0.3 : 0.05 });
    body.setLinearVelocity(vel || V(0, 0));
    body.setAngularVelocity(angVel || 0);
    const part: Part = { role, shape, body, scale: 1, grow: grow ? 0 : 1, mul: 1, mulTarget: 1, joint: null };
    fitFixtures(part, grow ? GROW_STEPS[0] : 1);
    return part;
  }

  // 初始造车
  {
    const bs = partShape(start.body, 'body')!, fs = partShape(start.front, 'wheel')!, rs = partShape(start.rear, 'wheel')!;
    const x = 3, wy = terrain.groundY(x) + Math.max(fs.reach, rs.reach) + 0.15;
    const axleY = bs.axleY;
    car.body = newPart('body', bs, V(x, wy - axleY), 0);
    car.front = newPart('wheel', fs, V(x + C.AXLE_X, wy), 0);
    car.rear = newPart('wheel', rs, V(x - C.AXLE_X, wy), 0);
    makeJoint(car.front, 1);
    makeJoint(car.rear, -1);
  }

  function setWheel(role: 'front' | 'rear', shape: Shape) {
    const old = car[role], b = old.body;
    const pos = b.getPosition().clone(), ang = b.getAngle(), vel = b.getLinearVelocity().clone(), av = b.getAngularVelocity();
    world.destroyBody(b);
    car[role] = newPart('wheel', shape, pos, ang, vel, av, true);
    makeJoint(car[role], role === 'front' ? 1 : -1);
  }

  function setBody(shape: Shape) {
    const fb = car.front.body, rb = car.rear.body, ob = car.body.body;
    const wf = fb.getPosition(), wr = rb.getPosition();
    const ang = Math.atan2(wf.y - wr.y, wf.x - wr.x);
    const axleY = shape.axleY;
    const mx = (wf.x + wr.x) / 2, my = (wf.y + wr.y) / 2;
    const pos = V(mx + Math.sin(ang) * axleY, my - Math.cos(ang) * axleY);
    const vel = ob.getLinearVelocity().clone(), av = ob.getAngularVelocity();
    if (car.water > 0) { car.spilled += car.water; car.spillAt = ob.getPosition().clone(); }
    car.water = 0;
    water.resetHold(car.hold);
    world.destroyBody(ob);
    car.body = newPart('body', shape, pos, ang, vel, av, true);
    car.front.joint = null; car.rear.joint = null;
    makeJoint(car.front, 1);
    makeJoint(car.rear, -1);
  }

  // 换部位：role 为 front / rear / body，spec 是字或一笔画 { pts }。道具生效时不能换
  function setPart(role: Role, spec: PartSpec): boolean {
    if (car.effect) return false;
    const shape = partShape(spec, role === 'body' ? 'body' : 'wheel');
    if (!shape) return false;
    if (role === 'body') setBody(shape); else setWheel(role, shape);
    return true;
  }

  // 把整辆车摆成端正的姿态：wheelY 为轮轴高度
  function placeCar(x: number, wheelY: number, vel?: Vec2) {
    const bs = car.body.shape, axleY = bs.axleY;
    const list: [Part, Vec2][] = [[car.body, V(x, wheelY - axleY)], [car.front, V(x + C.AXLE_X, wheelY)], [car.rear, V(x - C.AXLE_X, wheelY)]];
    for (const [p, pos] of list) {
      p.body.setTransform(pos, 0);
      p.body.setLinearVelocity(vel || V(0, 0));
      p.body.setAngularVelocity(0);
    }
  }

  // 四脚朝天时扶正：车放回当前位置上方
  function resetCar() {
    const x = car.body.body.getPosition().x;
    let gy = -1e9;
    for (let dx = -2; dx <= 2; dx += 0.25) gy = Math.max(gy, terrain.groundY(x + dx));
    placeCar(x, gy + wheelReach() + 0.4);
    car.flipTime = 0;
    car.resets++;
  }

  // ---- 道具：球 ----
  function startBall() {
    const R = C.BALL_RADIUS;
    const wf = car.front.body.getPosition(), wr = car.rear.body.getPosition();
    const mx = (wf.x + wr.x) / 2, my = (wf.y + wr.y) / 2;
    // 车轮落在球的内壁上，车身朝上
    const wr0 = wheelReach();
    const yw = -Math.sqrt(Math.max(0.1, (R - wr0 - 0.1) ** 2 - C.AXLE_X * C.AXLE_X));
    // 球心：刚好压在地面上的最低位置；车在空中时就地套上
    let cy = -1e9;
    for (let dx = -R; dx <= R; dx += 0.1) cy = Math.max(cy, terrain.groundY(mx + dx) + Math.sqrt(Math.max(0, R * R - dx * dx)));
    cy = Math.max(cy + 0.03, my - yw);
    const vel = car.body.body.getLinearVelocity().clone();
    setGhost(true);
    placeCar(mx, cy + yw, vel);
    const body = world.createDynamicBody({ position: V(mx, cy), angularDamping: 0.05 });
    body.createFixture(new Circle(R), { density: C.BALL_MASS / (Math.PI * R * R), friction: C.BALL_FRICTION });
    body.setLinearVelocity(vel);
    world.createJoint(new RevoluteJoint({}, body, car.body.body, V(mx, cy)));
    car.ball = { body, R };
  }

  function stopBall() {
    if (!car.ball) return;
    world.destroyBody(car.ball.body);   // 连同关节一起删掉
    car.ball = null;
    setGhost(false);
  }

  function ballStep() {
    const b = car.ball!.body, R = car.ball!.R;
    const w = b.getAngularVelocity(), target = -C.BALL_SPEED / R;
    b.applyTorque(clamp((target - w) * 40, -C.BALL_TORQUE, C.BALL_TORQUE), true);
    // 球是空心的，在水里浮得很高；转动像桨一样往前推
    const c = b.getPosition(), pool = terrain.poolAt(c.x);
    if (!pool) return;
    const d = Math.min(pool.level - c.y, R);
    if (d <= -R) return;
    const A = R * R * Math.acos(-d / R) + d * Math.sqrt(Math.max(0, R * R - d * d));
    const frac = A / (Math.PI * R * R), v = b.getLinearVelocity();
    const M = carMass() + C.BALL_MASS;
    const fy = C.BALL_BUOY * 10 * A - v.y * 6 * M * frac;
    const fx = clamp((C.BALL_SPEED * 0.8 - v.x) * 8, -C.BALL_WATER_PUSH, C.BALL_WATER_PUSH) * Math.min(1, frac * 4);
    b.applyForceToCenter(V(fx, fy), true);
  }

  // ---- 道具：技能 ----
  function startSkill(kind: SkillKind) {
    if (kind === 'fly') for (const p of parts()) p.body.setGravityScale(0);
    else if (kind === 'dash') setMotors(C.DASH_MOTOR, C.DASH_MOTOR);
    else if (kind === 'steady') setMotors(1, C.STEADY_MOTOR);
    else if (kind === 'grow') {
      // 轮子大了，扭矩跟着加大，贴地的推力才不变小
      car.front.mulTarget = C.GROW_MUL; car.rear.mulTarget = C.GROW_MUL;
      setMotors(1, C.GROW_MUL * C.GROW_TORQUE);
    } else if (kind === 'jump') {
      for (const p of parts()) {
        const v = p.body.getLinearVelocity();
        p.body.setLinearVelocity(V(v.x + C.JUMP_VX, Math.max(v.y, 0) + C.JUMP_VY));
      }
    }
  }

  function stopSkill(kind: SkillKind) {
    if (kind === 'fly') for (const p of parts()) p.body.setGravityScale(1);
    else if (kind === 'dash' || kind === 'steady') setMotors(1, 1);
    else if (kind === 'grow') { car.front.mulTarget = 1; car.rear.mulTarget = 1; setMotors(1, 1); }
  }

  // 摆正车身：目标角度 0
  function level(gain: number, damp: number) {
    const b = car.body.body;
    b.applyTorque(-wrapAngle(b.getAngle()) * gain - b.getAngularVelocity() * damp, true);
  }

  function skillStep(kind: EffectKind) {
    const b = car.body.body, p = b.getPosition(), v = b.getLinearVelocity();
    if (kind === 'fly') {
      let gy = -1e9;
      for (let dx = -1; dx <= 6; dx += 0.5) {
        const pool = terrain.poolAt(p.x + dx);
        gy = Math.max(gy, terrain.groundY(p.x + dx), pool ? pool.level : -1e9);
      }
      const fy = carMass() * clamp(6 * (gy + C.FLY_HEIGHT - p.y) - 4 * v.y, -25, 25);
      const fx = carMass() * clamp(3 * (C.FLY_SPEED - v.x), -10, 10);
      b.applyForceToCenter(V(fx, fy), true);
      level(40, 8);
    } else if (kind === 'dash') {
      if (v.x < C.DASH_MAX) b.applyForceToCenter(V(carMass() * C.DASH_ACCEL, 0), true);
    } else if (kind === 'steady') {
      b.applyForceToCenter(V(0, -carMass() * 10 * C.STEADY_DOWN), true);
      const a = wrapAngle(b.getAngle());
      if (Math.abs(a) > 0.25) b.applyTorque(-(a - Math.sign(a) * 0.25) * C.TILT_ASSIST_GAIN * 2 - b.getAngularVelocity() * C.TILT_ASSIST_DAMP, true);
    } else if (kind === 'float') {
      if (car.submerged > 0) {
        const push = carMass() * C.FLOAT_ACCEL * Math.max(0, 1 - v.x / C.FLOAT_SPEED);
        b.applyForceToCenter(V(push, 0), true);
        level(30, 6);
      }
    }
  }

  // 开始一个道具效果。kind 为 'ball' 或技能名；有效果在生效时不能再用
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

  // ---- 水（浮力、阻力、划水、凹槽里的水，模型在 water.ts） ----
  const nearPool = (x: number) => terrain.pools.some(p => x > p.x0 - 3 && x < p.x1 + 3);
  const poolNear = (x: number) => terrain.poolAt(x) || terrain.poolAt(x - 1.5) || terrain.poolAt(x + 1.5);
  const buoyMul = () => (effectIs('float') ? C.FLOAT_BUOY : 1);

  function waterOnPart(part: Part) {
    if (car.ghost) return 0;   // 在球里，车是干的
    const cm = part.body.getWorldCenter();
    if (!nearPool(cm.x)) return 0;
    const pool = poolNear(cm.x);
    if (!pool) return 0;
    const f = water.partForces(part, pool, buoyMul());
    if (f.fx || f.fy) part.body.applyForceToCenter(V(f.fx, f.fy), true);
    if (f.tq) part.body.applyTorque(f.tq, true);
    return f.n;
  }

  // 车身凹槽里的水：晃、洒、进水、重量、槽排开的池水
  function holdStep(dt: number) {
    const b = car.body.body, cm = b.getWorldCenter();
    const pool = car.ghost || !nearPool(cm.x) ? null : poolNear(cm.x);
    const f = water.holdStep(car.hold, car.body, pool, dt, buoyMul());
    car.water = f.water;
    if (f.spilled > 0 && !(pool && f.sy < pool.level)) { car.spilled += f.spilled; car.spillAt = V(f.sx, f.sy); }   // 水下洒的看不见
    if (f.fx || f.fy) b.applyForceToCenter(V(f.fx, f.fy), true);
    if (f.tq) b.applyTorque(f.tq, true);
  }

  // 沉到池底的轮子陷进淤泥：拖慢的力按压在泥上的力算（平滑一下，辐条轮一蹦一蹦的也照样陷着）。
  // 沉底的车整个压在泥里，很慢；浮着的车轮子偶尔蹭到池底，只拖一下
  function mudStep(dt: number) {
    for (const w of [car.front, car.rear]) {
      const load = (w.mudJ || 0) / dt;
      w.mudJ = 0;
      w.mudLoad = (w.mudLoad || 0) + (load - (w.mudLoad || 0)) * Math.min(1, dt / C.MUD_SMOOTH);
      if (car.ghost || w.mudLoad < 0.05) continue;
      const v = w.body.getLinearVelocity();
      w.body.applyForceToCenter(V(-v.x * C.MUD_DRAG * w.mudLoad / 10, 0), true);
      if (w.mudLoad > 1) car.inMud = true;
    }
  }

  function step(dt: number) {
    car.spilled = 0;
    // 新换上的字逐步长大；变大技能让轮子逐步放大或缩回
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
    const bb = car.body.body;
    const a = wrapAngle(bb.getAngle());
    // 防翻车（力矩按整车质量比例给，重的车不至于扶不动）
    if (Math.abs(a) > C.TILT_ASSIST_FROM) {
      const mk = carMass() / C.REF_CAR_MASS;
      bb.applyTorque((-(a - Math.sign(a) * C.TILT_ASSIST_FROM) * C.TILT_ASSIST_GAIN - bb.getAngularVelocity() * C.TILT_ASSIST_DAMP) * mk, true);
    }
    car.submerged = waterOnPart(car.body) + waterOnPart(car.front) + waterOnPart(car.rear);
    car.inMud = false;
    if (car.submerged) mudStep(dt);
    if (car.effect) { if (car.ball) ballStep(); else skillStep(car.effect.kind); }
    holdStep(dt);

    world.step(dt, 8, 3);

    if (car.effect) { car.effect.t -= dt; if (car.effect.t <= 0) endEffect(); }
    // 翻车检测（在球里或飞行时不算）
    const free = !car.ghost && !effectIs('fly');
    if (free && Math.cos(a) < -0.2) car.flipTime += dt; else car.flipTime = 0;
    if (car.flipTime > C.FLIP_RESET_AFTER) resetCar();
    // 卡住检测（只用于提示）
    const x = bb.getPosition().x;
    if (x > car.lastProgressX + 0.5) { car.lastProgressX = x; car.stuckTime = 0; } else car.stuckTime += dt;
  }

  return {
    world, car, setPart, step, resetCar, useEffect, endEffect, carMass,
    x: () => car.body.body.getPosition().x,
    angle: () => wrapAngle(car.body.body.getAngle()),
    // 车身凹槽现在的容量（面积）
    capacity: () => water.capacity(car.body.shape, car.body.body.getAngle()) * car.body.scale * car.body.scale,
    // 雨滴落在 (x, y)：0 没碰到车身，1 打在笔画上，2 接住了，3 落进槽里但槽满了
    catchRain(x: number, y: number, vol: number) {
      const r = car.ghost ? 0 : water.catchRain(car.hold, car.body, x, y, vol);
      if (r === 2) car.water += vol;
      return r;
    },
    // 槽里的水，给画面画：[{ poly: [x0, y0, ...], line: [x0, y0, x1, y1] }]（世界坐标）
    waterShapes: () => {
      const x = car.body.body.getWorldCenter().x, pool = nearPool(x) ? poolNear(x) : null;
      return water.holdShapes(car.hold, car.body, pool ? pool.level : null);
    },
    addWater: (vol: number) => water.addWater(car.hold, car.body, vol),
  };
}

