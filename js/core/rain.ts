// 雨：只在雨区、只在镜头附近生成雨滴。雨滴落进车身凹槽（按车身现在的倾角算）就算接到，槽满了接不住；车在球里时接不到。
import C = require('./config');
import type { Physics, Terrain, View } from './types';

// rng：返回 0–1 随机数的函数；传固定种子的，模拟结果就可以重复
export function createRain(terrain: Terrain, phys: Physics, rng?: () => number) {
  const rand = rng || Math.random;
  const drops: { x: number; y: number }[] = [];
  const splashes: { x: number; y: number; t: number }[] = [];
  let acc = 0, caught = 0;
  const vx = -1.2;      // 微微斜着落

  // view：镜头看到的世界范围 {x0, x1, top}
  function update(dt: number, view: View) {
    // 生成
    for (const z of terrain.rains) {
      const x0 = Math.max(z.x0, view.x0 - 2), x1 = Math.min(z.x1, view.x1 + 4);
      if (x1 <= x0) continue;
      acc += C.RAIN_RATE * (x1 - x0) * dt;
      while (acc >= 1) {
        acc -= 1;
        drops.push({ x: x0 + rand() * (x1 - x0), y: view.top + rand() * 3 });
      }
    }
    const car = phys.car;
    const half = C.RAIN_SPEED * dt / 2;
    const ball = car.ball, bc = ball ? ball.body.getPosition() : null;
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      let hit = false;
      // 一帧走两小步，免得穿过细笔画
      for (let k = 0; k < 2 && !hit; k++) {
        d.y -= half; d.x += vx * dt / 2;
        if (ball) {
          if (Math.hypot(d.x - bc!.x, d.y - bc!.y) < ball.R) { splashes.push({ x: d.x, y: d.y, t: 0 }); hit = true; continue; }
        }
        const kind = ball ? 0 : phys.catchRain(d.x, d.y, C.DROP_VOLUME);
        if (kind === 2 || kind === 3) {
          if (kind === 2) caught++;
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

