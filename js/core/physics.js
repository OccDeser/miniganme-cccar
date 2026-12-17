// 物理世界：地面、车（车身 + 前后轮）、换部位、水（浮力、阻力、划水）、防翻车
const pl = require('../libs/planck.min.js');
const C = require('./config.js');
const { buildShape, capacityAt } = require('./shape.js');

const V = pl.Vec2;
const GROW_STEPS = [0.35, 0.5, 0.65, 0.8, 1];

function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

function createPhysics(terrain, start) {
  const world = new pl.World({ gravity: V(0, -10) });
  const ground = world.createBody();
  ground.createFixture(pl.Chain(terrain.points.map(p => V(p[0], p[1])), false), { friction: C.GROUND_FRICTION });

  // 平坦的池底是烂泥：沉到底的车轮打滑（岸坡不算）
  world.on('pre-solve', contact => {
    const m = contact.getWorldManifold(null);
    if (!m || !m.points.length) return;
    const p = m.points[0], pool = terrain.poolAt(p.x);
    if (pool && p.y < pool.bottom + 0.15) contact.setFriction(C.MUD_FRICTION);
  });

  const car = {
    body: null, front: null, rear: null,   // 每个部位：{ shape, body, scale, grow, joint }
    water: 0,           // 车身凹槽里的水（面积）
    spilled: 0,         // 本帧洒出的水，给画面做效果
    flipTime: 0,
    resets: 0,
    lastProgressX: 0, stuckTime: 0,
  };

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
      });
    }
    part.scale = s;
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

  function newPart(role, shape, pos, angle, vel, angVel, grow) {
    const body = world.createDynamicBody({ position: pos, angle, angularDamping: role === 'body' ? 0.3 : 0.05 });
    body.setLinearVelocity(vel || V(0, 0));
    body.setAngularVelocity(angVel || 0);
    const part = { role, shape, body, scale: 1, grow: grow ? 0 : 1, joint: null };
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

  // 换部位：role 为 front / rear / body
  function setPart(role, ch) {
    const shape = buildShape(ch, role === 'body' ? 'body' : 'wheel');
    if (!shape) return false;
    if (role === 'body') setBody(shape); else setWheel(role, shape);
    return true;
  }

  // 四脚朝天时扶正：车放回当前位置上方
  function resetCar() {
    const x = car.body.body.getPosition().x;
    let gy = -1e9;
    for (let dx = -2; dx <= 2; dx += 0.25) gy = Math.max(gy, terrain.groundY(x + dx));
    const wy = gy + C.WHEEL_RADIUS + 0.4, bs = car.body.shape, axleY = bs.bbox.y0 + bs.th;
    const parts = [[car.body, V(x, wy - axleY)], [car.front, V(x + C.AXLE_X, wy)], [car.rear, V(x - C.AXLE_X, wy)]];
    for (const [p, pos] of parts) {
      p.body.setTransform(pos, 0);
      p.body.setLinearVelocity(V(0, 0));
      p.body.setAngularVelocity(0);
    }
    car.flipTime = 0;
    car.resets++;
  }

  // ---- 水 ----
  const nearPool = x => terrain.pools.some(p => x > p.x0 - 3 && x < p.x1 + 3);

  function waterOnPart(part, isBody) {
    const b = part.body, sh = part.shape, s = part.scale;
    const cm = b.getWorldCenter(), pos = b.getPosition();
    if (!nearPool(pos.x)) return 0;
    const ang = b.getAngle(), c = Math.cos(ang), sn = Math.sin(ang);
    const vl = b.getLinearVelocity(), w = b.getAngularVelocity();
    const area = sh.cellArea * s * s;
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
      let up = 0;
      if (!(filledSet && filledSet.has(i))) up = C.WATER_DENSITY * 10 * area;
      const vx = vl.x - w * (wy - pos.y), vy = vl.y + w * (wx - pos.x);
      const gx = -C.WATER_DRAG * area * vx, gy = up - C.WATER_DRAG * area * vy;
      fx += gx; fy += gy;
      tq += (wx - cm.x) * gy - (wy - cm.y) * gx;
    }
    // 凹槽整个没进水里：水灌满（不算接到的雨）
    if (isBody && sh.cavity.length && cavitySub > 0) {
      const pool = terrain.poolAt(pos.x);
      if (pool && cavityTop < pool.level) car.water = Math.max(car.water, capacityAt(sh, ang));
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
    // 新换上的字逐步长大
    for (const p of [car.body, car.front, car.rear]) {
      if (p.grow < 1) {
        p.grow = Math.min(1, p.grow + dt / C.GROW_TIME);
        const target = GROW_STEPS[Math.min(GROW_STEPS.length - 1, Math.floor(p.grow * (GROW_STEPS.length - 1) + 1e-6))];
        if (target !== p.scale) fitFixtures(p, target);
      }
    }
    const bb = car.body.body;
    const a = wrapAngle(bb.getAngle());
    // 防翻车
    if (Math.abs(a) > C.TILT_ASSIST_FROM) {
      bb.applyTorque(-(a - Math.sign(a) * C.TILT_ASSIST_FROM) * C.TILT_ASSIST_GAIN - bb.getAngularVelocity() * C.TILT_ASSIST_DAMP, true);
    }
    waterOnPart(car.body, true);
    waterOnPart(car.front, false);
    waterOnPart(car.rear, false);
    waterWeight();
    // 倾斜时洒水
    const cap = capacityAt(car.body.shape, a) * car.body.scale * car.body.scale;
    if (car.water > cap) { car.spilled += car.water - cap; car.water = cap; }

    world.step(dt, 8, 3);

    // 翻车检测
    if (Math.cos(a) < -0.2) car.flipTime += dt; else car.flipTime = 0;
    if (car.flipTime > C.FLIP_RESET_AFTER) resetCar();
    // 卡住检测（只用于提示）
    const x = bb.getPosition().x;
    if (x > car.lastProgressX + 0.5) { car.lastProgressX = x; car.stuckTime = 0; } else car.stuckTime += dt;
  }

  return {
    world, car, setPart, step, resetCar,
    x: () => car.body.body.getPosition().x,
    angle: () => wrapAngle(car.body.body.getAngle()),
    capacity: () => capacityAt(car.body.shape, car.body.body.getAngle()),
  };
}

module.exports = { createPhysics };
