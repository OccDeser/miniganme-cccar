// 物理世界：地面、车（车身 + 前后轮）、换部位、水（浮力、阻力、划水）、防翻车、道具效果（球、技能）
const pl = require('../libs/planck.min.js');
const C = require('./config.js');
const { SKILLS } = require('./skills.js');
const { buildShape, capacityAt } = require('./shape.js');

const V = pl.Vec2;
const GROW_STEPS = [0.35, 0.5, 0.65, 0.8, 1];
const CAR_MASS = C.BODY_MASS + C.WHEEL_MASS * 2;

function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function createPhysics(terrain, start) {
  const world = new pl.World({ gravity: V(0, -10) });
  const ground = world.createBody();
  ground.createFixture(pl.Chain(terrain.points.map(p => V(p[0], p[1])), false), { friction: C.GROUND_FRICTION });

  const car = {
    body: null, front: null, rear: null,   // 每个部位：{ role, shape, body, scale, grow, mul, mulTarget, joint }
    water: 0,           // 车身凹槽里的水（面积）
    spilled: 0,         // 本帧洒出的水，给画面做效果
    flipTime: 0,
    resets: 0,
    lastProgressX: 0, stuckTime: 0,
    effect: null,       // 正在生效的道具：{ kind: 'ball' 或技能名, t: 剩余秒数, total }
    ball: null,         // { body, R }
    ghost: false,       // 在球里：车不和任何东西碰撞
    submerged: 0,       // 本帧泡在水里的格子数
  };
  const parts = () => [car.body, car.front, car.rear];
  const isWheelBody = b => (car.front && b === car.front.body) || (car.rear && b === car.rear.body);
  const effectIs = k => car.effect && car.effect.kind === k;

  // 平坦的池底是烂泥：沉到底的车轮打滑（岸坡不算）。稳重技能让轮子抓地更牢
  world.on('pre-solve', contact => {
    const m = contact.getWorldManifold(null);
    if (!m || !m.points.length) return;
    const p = m.points[0], pool = terrain.poolAt(p.x);
    const mud = pool && p.y < pool.bottom + 0.15;
    const steady = effectIs('steady') && (isWheelBody(contact.getFixtureA().getBody()) || isWheelBody(contact.getFixtureB().getBody()));
    if (mud) contact.setFriction(steady ? C.MUD_FRICTION * 2 : C.MUD_FRICTION);
    else if (steady) contact.setFriction(C.STEADY_FRICTION);
  });

  function clearFixtures(b) {
    for (let f = b.getFixtureList(); f;) { const n = f.getNext(); b.destroyFixture(f); f = n; }
  }

  // 按缩放比例 s 给刚体装上字形碰撞体，总质量固定
  function fitFixtures(part, s) {
    const b = part.body, sh = part.shape, th = sh.th * s;
    const boxes = sh.segs.map(g => {
      const len = Math.hypot(g[2] - g[0], g[3] - g[1]) * s;
      return { hx: len / 2 + th * 0.9, cx: (g[0] + g[2]) / 2 * s, cy: (g[1] + g[3]) / 2 * s, a: Math.atan2(g[3] - g[1], g[2] - g[0]) };
    });
    const area = boxes.reduce((t, x) => t + x.hx * 2 * th * 2, 0) || 1;
    const mass = part.role === 'body' ? C.BODY_MASS : C.WHEEL_MASS;
    clearFixtures(b);
    for (const x of boxes) {
      b.createFixture(pl.Box(x.hx, th, V(x.cx, x.cy), x.a), {
        density: mass / area,
        friction: part.role === 'body' ? C.BODY_FRICTION : C.WHEEL_FRICTION,
        filterGroupIndex: -1,              // 车上的部件互不碰撞
        filterMaskBits: car.ghost ? 0 : 0xffff,
      });
    }
    part.scale = s;
  }

  function setGhost(on) {
    car.ghost = on;
    for (const p of parts()) {
      for (let f = p.body.getFixtureList(); f; f = f.getNext()) f.setFilterData({ groupIndex: -1, categoryBits: 1, maskBits: on ? 0 : 0xffff });
    }
  }

  function axleLocal(bodyShape, sign) {
    return V(sign * C.AXLE_X, bodyShape.bbox.y0 + bodyShape.th);
  }

  function makeJoint(wheelPart, sign) {
    const anchor = car.body.body.getWorldPoint(axleLocal(car.body.shape, sign));
    wheelPart.body.setPosition(anchor);
    wheelPart.joint = world.createJoint(pl.RevoluteJoint({
      enableMotor: true, motorSpeed: -C.MOTOR_SPEED, maxMotorTorque: C.MOTOR_TORQUE,
    }, car.body.body, wheelPart.body, anchor));
  }

  function setMotors(speedMul, torqueMul) {
    for (const w of [car.front, car.rear]) {
      if (!w.joint) continue;
      w.joint.setMotorSpeed(-C.MOTOR_SPEED * speedMul);
      w.joint.setMaxMotorTorque(C.MOTOR_TORQUE * torqueMul);
    }
  }

  function newPart(role, shape, pos, angle, vel, angVel, grow) {
    const body = world.createDynamicBody({ position: pos, angle, angularDamping: role === 'body' ? 0.3 : 0.05 });
    body.setLinearVelocity(vel || V(0, 0));
    body.setAngularVelocity(angVel || 0);
    const part = { role, shape, body, scale: 1, grow: grow ? 0 : 1, mul: 1, mulTarget: 1, joint: null };
    fitFixtures(part, grow ? GROW_STEPS[0] : 1);
    return part;
  }

  // 初始造车
  {
    const bs = buildShape(start.body, 'body'), fs = buildShape(start.front, 'wheel'), rs = buildShape(start.rear, 'wheel');
    const x = 3, wy = terrain.groundY(x) + C.WHEEL_RADIUS + 0.15;
    const axleY = bs.bbox.y0 + bs.th;
    car.body = newPart('body', bs, V(x, wy - axleY), 0);
    car.front = newPart('wheel', fs, V(x + C.AXLE_X, wy), 0);
    car.rear = newPart('wheel', rs, V(x - C.AXLE_X, wy), 0);
    makeJoint(car.front, 1);
    makeJoint(car.rear, -1);
  }

  function setWheel(role, shape) {
    const old = car[role], b = old.body;
    const pos = b.getPosition().clone(), ang = b.getAngle(), vel = b.getLinearVelocity().clone(), av = b.getAngularVelocity();
    world.destroyBody(b);
    car[role] = newPart('wheel', shape, pos, ang, vel, av, true);
    makeJoint(car[role], role === 'front' ? 1 : -1);
  }

  function setBody(shape) {
    const fb = car.front.body, rb = car.rear.body, ob = car.body.body;
    const wf = fb.getPosition(), wr = rb.getPosition();
    const ang = Math.atan2(wf.y - wr.y, wf.x - wr.x);
    const axleY = shape.bbox.y0 + shape.th;
    const mx = (wf.x + wr.x) / 2, my = (wf.y + wr.y) / 2;
    const pos = V(mx + Math.sin(ang) * axleY, my - Math.cos(ang) * axleY);
    const vel = ob.getLinearVelocity().clone(), av = ob.getAngularVelocity();
    if (car.water > 0) car.spilled += car.water;
    car.water = 0;
    world.destroyBody(ob);
    car.body = newPart('body', shape, pos, ang, vel, av, true);
    car.front.joint = null; car.rear.joint = null;
    makeJoint(car.front, 1);
    makeJoint(car.rear, -1);
  }

  // 换部位：role 为 front / rear / body。道具生效时不能换
  function setPart(role, ch) {
    if (car.effect) return false;
    const shape = buildShape(ch, role === 'body' ? 'body' : 'wheel');
    if (!shape) return false;
    if (role === 'body') setBody(shape); else setWheel(role, shape);
    return true;
  }

  // 把整辆车摆成端正的姿态：wheelY 为轮轴高度
  function placeCar(x, wheelY, vel) {
    const bs = car.body.shape, axleY = bs.bbox.y0 + bs.th;
    const list = [[car.body, V(x, wheelY - axleY)], [car.front, V(x + C.AXLE_X, wheelY)], [car.rear, V(x - C.AXLE_X, wheelY)]];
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
    placeCar(x, gy + C.WHEEL_RADIUS * car.front.mul + 0.4);
    car.flipTime = 0;
    car.resets++;
  }

  // ---- 道具：球 ----
  function startBall() {
    const R = C.BALL_RADIUS;
    const wf = car.front.body.getPosition(), wr = car.rear.body.getPosition();
    const mx = (wf.x + wr.x) / 2, my = (wf.y + wr.y) / 2;
    // 车轮落在球的内壁上，车身朝上
    const wr0 = C.WHEEL_RADIUS * Math.max(car.front.mul, car.rear.mul);
    const yw = -Math.sqrt(Math.max(0.1, (R - wr0 - 0.1) ** 2 - C.AXLE_X * C.AXLE_X));
    // 球心：刚好压在地面上的最低位置；车在空中时就地套上
    let cy = -1e9;
    for (let dx = -R; dx <= R; dx += 0.1) cy = Math.max(cy, terrain.groundY(mx + dx) + Math.sqrt(Math.max(0, R * R - dx * dx)));
    cy = Math.max(cy + 0.03, my - yw);
    const vel = car.body.body.getLinearVelocity().clone();
    setGhost(true);
    placeCar(mx, cy + yw, vel);
    const body = world.createDynamicBody({ position: V(mx, cy), angularDamping: 0.05 });
    body.createFixture(pl.Circle(R), { density: C.BALL_MASS / (Math.PI * R * R), friction: C.BALL_FRICTION });
    body.setLinearVelocity(vel);
    world.createJoint(pl.RevoluteJoint({}, body, car.body.body, V(mx, cy)));
    car.ball = { body, R };
  }

  function stopBall() {
    if (!car.ball) return;
    world.destroyBody(car.ball.body);   // 连同关节一起删掉
    car.ball = null;
    setGhost(false);
  }

  function ballStep() {
    const b = car.ball.body, R = car.ball.R;
    const w = b.getAngularVelocity(), target = -C.BALL_SPEED / R;
    b.applyTorque(clamp((target - w) * 40, -C.BALL_TORQUE, C.BALL_TORQUE), true);
    // 球是空心的，在水里浮得很高；转动像桨一样往前推
    const c = b.getPosition(), pool = terrain.poolAt(c.x);
    if (!pool) return;
    const d = Math.min(pool.level - c.y, R);
    if (d <= -R) return;
    const A = R * R * Math.acos(-d / R) + d * Math.sqrt(Math.max(0, R * R - d * d));
    const frac = A / (Math.PI * R * R), v = b.getLinearVelocity();
    const M = CAR_MASS + C.BALL_MASS;
    const fy = C.WATER_DENSITY * 10 * A - v.y * 6 * M * frac;
    const fx = clamp((C.BALL_SPEED * 0.8 - v.x) * 8, -C.BALL_WATER_PUSH, C.BALL_WATER_PUSH) * Math.min(1, frac * 4);
    b.applyForceToCenter(V(fx, fy), true);
  }

  // ---- 道具：技能 ----
  function startSkill(kind) {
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

  function stopSkill(kind) {
    if (kind === 'fly') for (const p of parts()) p.body.setGravityScale(1);
    else if (kind === 'dash' || kind === 'steady') setMotors(1, 1);
    else if (kind === 'grow') { car.front.mulTarget = 1; car.rear.mulTarget = 1; setMotors(1, 1); }
  }

  // 摆正车身：目标角度 0
  function level(gain, damp) {
    const b = car.body.body;
    b.applyTorque(-wrapAngle(b.getAngle()) * gain - b.getAngularVelocity() * damp, true);
  }

  function skillStep(kind) {
    const b = car.body.body, p = b.getPosition(), v = b.getLinearVelocity();
    if (kind === 'fly') {
      let gy = -1e9;
      for (let dx = -1; dx <= 6; dx += 0.5) {
        const pool = terrain.poolAt(p.x + dx);
        gy = Math.max(gy, terrain.groundY(p.x + dx), pool ? pool.level : -1e9);
      }
      const fy = CAR_MASS * clamp(6 * (gy + C.FLY_HEIGHT - p.y) - 4 * v.y, -25, 25);
      const fx = CAR_MASS * clamp(3 * (C.FLY_SPEED - v.x), -10, 10);
      b.applyForceToCenter(V(fx, fy), true);
      level(40, 8);
    } else if (kind === 'dash') {
      if (v.x < C.DASH_MAX) b.applyForceToCenter(V(CAR_MASS * C.DASH_ACCEL, 0), true);
    } else if (kind === 'steady') {
      b.applyForceToCenter(V(0, -CAR_MASS * 10 * C.STEADY_DOWN), true);
      const a = wrapAngle(b.getAngle());
      if (Math.abs(a) > 0.25) b.applyTorque(-(a - Math.sign(a) * 0.25) * C.TILT_ASSIST_GAIN * 2 - b.getAngularVelocity() * C.TILT_ASSIST_DAMP, true);
    } else if (kind === 'float') {
      if (car.submerged > 0) {
        const push = CAR_MASS * C.FLOAT_ACCEL * Math.max(0, 1 - v.x / C.FLOAT_SPEED);
        b.applyForceToCenter(V(push, 0), true);
        level(30, 6);
      }
    }
  }

  // 开始一个道具效果。kind 为 'ball' 或技能名；有效果在生效时不能再用
  function useEffect(kind) {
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

  // ---- 水 ----
  const nearPool = x => terrain.pools.some(p => x > p.x0 - 3 && x < p.x1 + 3);

  function waterOnPart(part, isBody) {
    if (car.ghost) return 0;   // 在球里，车是干的
    const b = part.body, sh = part.shape, s = part.scale;
    const cm = b.getWorldCenter(), pos = b.getPosition();
    if (!nearPool(pos.x)) return 0;
    const ang = b.getAngle(), c = Math.cos(ang), sn = Math.sin(ang);
    const vl = b.getLinearVelocity(), w = b.getAngularVelocity();
    const area = sh.cellArea * s * s;
    const buoy = C.WATER_DENSITY * 10 * area * (effectIs('float') ? C.FLOAT_BUOY : 1);
    const X = sh.cells.x, Y = sh.cells.y, K = sh.cells.kind;
    // 车身凹槽里已经有水的格子不再提供浮力
    let filled = 0;
    if (isBody && sh.cavity.length) filled = Math.min(sh.cavity.length, Math.floor(car.water / sh.cellArea));
    const filledSet = isBody && filled ? new Set(sh.cavity.slice(0, filled)) : null;
    let fx = 0, fy = 0, tq = 0, submerged = 0, cavityTop = -1e9, cavitySub = 0;
    for (let i = 0; i < sh.cells.n; i++) {
      const lx = X[i] * s, ly = Y[i] * s;
      const wx = pos.x + c * lx - sn * ly, wy = pos.y + sn * lx + c * ly;
      if (K[i] === 3) cavityTop = Math.max(cavityTop, wy);
      const pool = terrain.poolAt(wx);
      if (!pool || wy > pool.level) continue;
      submerged++;
      if (K[i] === 3) cavitySub++;
      const up = filledSet && filledSet.has(i) ? 0 : buoy;
      const vx = vl.x - w * (wy - pos.y), vy = vl.y + w * (wx - pos.x);
      const gx = -C.WATER_DRAG * area * vx, gy = up - C.WATER_DRAG * area * vy;
      fx += gx; fy += gy;
      tq += (wx - cm.x) * gy - (wy - cm.y) * gx;
    }
    // 凹槽整个没进水里：水灌满（不算接到的雨）
    if (isBody && sh.cavity.length && cavitySub > 0) {
      const pool = terrain.poolAt(pos.x);
      if (pool && cavityTop < pool.level) car.water = Math.max(car.water, capacityAt(sh, ang) * s * s);
    }
    // 轮子划水：每一笔像桨叶，垂直于笔画方向受阻力
    if (!isBody && submerged) {
      for (const g of sh.segs) {
        const lx = (g[0] + g[2]) / 2 * s, ly = (g[1] + g[3]) / 2 * s;
        const wx = pos.x + c * lx - sn * ly, wy = pos.y + sn * lx + c * ly;
        const pool = terrain.poolAt(wx);
        if (!pool || wy > pool.level) continue;
        const dx = (g[2] - g[0]) * s, dy = (g[3] - g[1]) * s, len = Math.hypot(dx, dy) || 1e-6;
        const nx = -(sn * dx + c * dy) / len, ny = (c * dx - sn * dy) / len;     // 世界坐标下的法线
        const vx = vl.x - w * (wy - pos.y), vy = vl.y + w * (wx - pos.x);
        const vn = vx * nx + vy * ny;
        const F = Math.max(-C.PADDLE_MAX, Math.min(C.PADDLE_MAX, -vn * Math.abs(vn) * len * C.PADDLE));
        fx += nx * F; fy += ny * F;
        tq += (wx - cm.x) * ny * F - (wy - cm.y) * nx * F;
      }
    }
    if (fx || fy) b.applyForceToCenter(V(fx, fy), true);
    if (tq) b.applyTorque(tq, true);
    return submerged;
  }

  // 沉到池底的轮子陷进淤泥：水平方向被强力拖慢。浮得起来的车就不受这个影响
  function mudStep() {
    if (car.ghost) return;
    for (const w of [car.front, car.rear]) {
      const p = w.body.getPosition(), pool = terrain.poolAt(p.x);
      if (!pool || p.y - C.WHEEL_RADIUS * w.mul > pool.bottom + C.MUD_DEPTH) continue;
      const v = w.body.getLinearVelocity();
      w.body.applyForceToCenter(V(-v.x * C.MUD_DRAG * CAR_MASS / 2, 0), true);
      car.inMud = true;
    }
  }

  // 凹槽里的雨水压在车身上
  function waterWeight() {
    const part = car.body, sh = part.shape;
    if (car.water <= 0 || !sh.cavity.length) return;
    const k = Math.max(1, Math.min(sh.cavity.length, Math.floor(car.water / sh.cellArea)));
    let x = 0, y = 0;
    for (let i = 0; i < k; i++) { x += sh.cells.x[sh.cavity[i]]; y += sh.cells.y[sh.cavity[i]]; }
    const p = part.body.getWorldPoint(V(x / k * part.scale, y / k * part.scale));
    part.body.applyForce(V(0, -car.water * C.RAIN_WEIGHT * 10), p, true);
  }

  function step(dt) {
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
    // 防翻车
    if (Math.abs(a) > C.TILT_ASSIST_FROM) {
      bb.applyTorque(-(a - Math.sign(a) * C.TILT_ASSIST_FROM) * C.TILT_ASSIST_GAIN - bb.getAngularVelocity() * C.TILT_ASSIST_DAMP, true);
    }
    car.submerged = waterOnPart(car.body, true) + waterOnPart(car.front, false) + waterOnPart(car.rear, false);
    car.inMud = false;
    if (car.submerged) mudStep();
    if (car.effect) { if (car.ball) ballStep(); else skillStep(car.effect.kind); }
    if (!car.ghost) waterWeight();
    // 倾斜时洒水
    const cap = capacityAt(car.body.shape, a) * car.body.scale * car.body.scale;
    if (car.water > cap) { car.spilled += car.water - cap; car.water = cap; }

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
    world, car, setPart, step, resetCar, useEffect, endEffect,
    x: () => car.body.body.getPosition().x,
    angle: () => wrapAngle(car.body.body.getAngle()),
    capacity: () => capacityAt(car.body.shape, car.body.body.getAngle()),
  };
}

module.exports = { createPhysics };
