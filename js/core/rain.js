// 雨：只在雨区、只在镜头附近生成雨滴。雨滴落进车身凹槽就算接到；车在球里时接不到。
const C = require('./config.js');
const { capacityAt } = require('./shape.js');

// rng：返回 0–1 随机数的函数；传固定种子的，模拟结果就可以重复
function createRain(terrain, phys, rng) {
  rng = rng || Math.random;
  const drops = [];     // {x, y}
  const splashes = [];  // {x, y, t}
  let acc = 0, caught = 0;
  const vx = -1.2;      // 微微斜着落

  // 车身的位置和角度在一帧里不变，每帧算一次（以前每滴雨每小步都算一遍 cos、sin）
  const T = { px: 0, py: 0, c: 1, sn: 0, s: 1, g: null, cell: 1 };
  function frameTransform(part) {
    const b = part.body, p = b.getPosition(), a = b.getAngle();
    T.px = p.x; T.py = p.y; T.c = Math.cos(a); T.sn = Math.sin(a); T.s = part.scale; T.g = part.shape.grid; T.cell = part.shape.cell;
  }

  // 世界坐标的点落在车身哪种格子里
  function cellKind(wx, wy) {
    const g = T.g, c = T.c, sn = T.sn, s = T.s;
    const dx = wx - T.px, dy = wy - T.py;
    const lx = (c * dx + sn * dy) / s, ly = (-sn * dx + c * dy) / s;
    const i = Math.floor((lx - g.x0) / T.cell), j = Math.floor((ly - g.y0) / T.cell);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return 0;
    return g.kind[j * g.nx + i];
  }

  // view：镜头看到的世界范围 {x0, x1, top}
  function update(dt, view) {
    // 生成
    for (const z of terrain.rains) {
      const x0 = Math.max(z.x0, view.x0 - 2), x1 = Math.min(z.x1, view.x1 + 4);
      if (x1 <= x0) continue;
      acc += C.RAIN_RATE * (x1 - x0) * dt;
      while (acc >= 1) {
        acc -= 1;
        drops.push({ x: x0 + rng() * (x1 - x0), y: view.top + rng() * 3 });
      }
    }
    const car = phys.car, body = car.body;
    const cap = capacityAt(body.shape, body.body.getAngle()) * body.scale * body.scale;
    const half = C.RAIN_SPEED * dt / 2;
    const ball = car.ball, bc = ball ? ball.body.getPosition() : null;
    if (!ball) frameTransform(body);
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      let hit = false;
      // 一帧走两小步，免得穿过细笔画
      for (let k = 0; k < 2 && !hit; k++) {
        d.y -= half; d.x += vx * dt / 2;
        if (ball) {
          if (Math.hypot(d.x - bc.x, d.y - bc.y) < ball.R) { splashes.push({ x: d.x, y: d.y, t: 0 }); hit = true; continue; }
        }
        const kind = ball ? 0 : cellKind(d.x, d.y);
        if (kind === 3) {
          if (car.water + C.DROP_VOLUME <= cap) { car.water += C.DROP_VOLUME; caught++; }
          hit = true;
        } else if (kind === 1) {
          splashes.push({ x: d.x, y: d.y, t: 0 }); hit = true;
        } else {
          const pool = terrain.poolAt(d.x);
          if (d.y < terrain.groundY(d.x) || (pool && d.y < pool.level)) { splashes.push({ x: d.x, y: d.y, t: 0 }); hit = true; }
        }
      }
      if (hit || d.y < view.top - 40) drops.splice(i, 1);
    }
    for (let i = splashes.length - 1; i >= 0; i--) { splashes[i].t += dt; if (splashes[i].t > 0.25) splashes.splice(i, 1); }
  }

  return { update, drops, splashes, vx, caught: () => caught };
}

module.exports = { createRain };
