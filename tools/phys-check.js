// 物理回归检查：跑一批局面（各关、不同的字、道具、技能、无尽模式），逐帧记下车的位置、角度、速度、水量、雨滴，
// 算成一个指纹。优化物理、雨、字形之后，指纹必须和优化前完全一样（逐位相等，不是“差不多”）。
//   npx tsx tools/phys-check.js            打印每个局面的结果和指纹
//   npx tsx tools/phys-check.js > a.txt     改代码前存一份，改完再跑一份，diff 两个文件
const { createSession, LEVELS } = require('../js/core/session.js');
const { makeEndless } = require('../js/core/endless.js');
const { skillOf } = require('../js/core/skills.js');

// FNV-1a，按 64 位浮点的字节算
const f64 = new Float64Array(1), u8 = new Uint8Array(f64.buffer);
function mix(h, v) {
  f64[0] = v;
  for (let i = 0; i < 8; i++) { h ^= u8[i]; h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

function setupOf(str) { if (!str) return null; const c = Array.from(str); return { rear: c[0], body: c[1], front: c[2] }; }

// script：'auto'（卡住就用道具）或 "x:kind:a:b" 列表，同 tools/sim.js
function runOne(level, setup, script, maxFrames, view) {
  const s = createSession(level, setupOf(setup), { seed: 7 });
  const auto = script === 'auto';
  const plan = auto || !script ? [] : script.split(',').map(t => { const [x, kind, a, b] = t.split(':'); return { x: +x, kind, a, b }; });
  let h = 2166136261, frames = 0;
  while (s.state === 'play' && frames < maxFrames) {
    const x = s.phys.x();
    while (plan.length && x >= plan[0].x) {
      const p = plan.shift();
      if (p.kind === 'ball') s.useBall();
      else if (p.kind === 'skill') s.useSkill(p.a);
      else if (p.kind === 'swap') { s.beginSwap(p.a); s.swapWrite(p.b); s.endSwap(); }
    }
    if (auto && s.phys.car.stuckTime > 1.5 && !s.busy()) {
      if (s.canUse('ball')) s.useBall();
      else if (s.canUse('skill')) s.useSkill(s.skillRoles()[0]);
      else if (s.canUse('swap')) { s.beginSwap('front'); s.swapWrite('回'); s.endSwap(); }
    }
    s.update(1 / 60, view ? view(x, s) : undefined);
    const car = s.phys.car;
    for (const p of [car.body, car.front, car.rear]) {
      const b = p.body, q = b.getPosition(), v = b.getLinearVelocity();
      h = mix(h, q.x); h = mix(h, q.y); h = mix(h, b.getAngle()); h = mix(h, v.x); h = mix(h, v.y); h = mix(h, b.getAngularVelocity());
      h = mix(h, p.scale);
    }
    h = mix(h, car.water); h = mix(h, car.spilled); h = mix(h, car.submerged); h = mix(h, s.rain.caught());
    h = mix(h, s.rain.drops.length); h = mix(h, s.rain.splashes.length);
    for (const d of s.rain.drops) { h = mix(h, d.x); h = mix(h, d.y); }
    frames++;
  }
  const r = s.result || { win: false, time: s.time, rain: s.rain.caught(), stars: 0 };
  return { frames, h: h.toString(16).padStart(8, '0'), r, x: s.phys.x(), resets: s.phys.car.resets };
}

const CASES = [];
for (let i = 0; i < LEVELS.length; i++) {
  CASES.push([i, null, null]);
  CASES.push([i, '口回口', 'auto']);
  CASES.push([i, '田山田', 'auto']);
  CASES.push([i, '车舟车', 'auto']);
  CASES.push([i, '水凹水', 'auto']);
  CASES.push([i, '鸟船鸟', 'auto']);
  CASES.push([i, '速重快', 'auto']);
  CASES.push([i, '大跳大', 'auto']);
  CASES.push([i, '十日十', '10:ball,30:skill:body,50:swap:front:回']);
}
CASES.push([0, '十山飞', '20:skill:front,40:ball']);
CASES.push([1, '浮口回', '35:skill:rear']);
CASES.push([1, '十船十', '30:skill:body']);
CASES.push([3, '十石十', '20:skill:body']);
CASES.push([3, '大口大', '20:skill:rear']);
CASES.push([4, '十跳十', '15:skill:body,40:skill:body']);

if (require.main === module) {
  const t0 = Date.now();
  let all = 2166136261;
  for (const [li, setup, script] of CASES) {
    const o = runOne(li, setup, script, 60 * 200);
    console.log(LEVELS[li].name, setup || '默认', script || '-', o.r.win ? '通关' : '失败', '星', o.r.stars, '雨', o.r.rain,
      '帧', o.frames, '到达', o.x.toFixed(6), '扶正', o.resets, '指纹', o.h);
    all = mix(all, parseInt(o.h, 16));
  }
  // 无尽模式：带镜头范围（和游戏一样只在附近下雨），跑 90 秒
  for (const seed of [1, 2, 3]) {
    const o = runOne(makeEndless(seed), '十回十', 'auto', 60 * 90, x => ({ x0: x - 6, x1: x + 12, top: 12 }));
    console.log('无尽', seed, o.r.win ? '通关' : (o.r.distance != null ? '结束' : '进行中'), '雨', o.r.rain, '帧', o.frames, '到达', o.x.toFixed(6), '指纹', o.h);
    all = mix(all, parseInt(o.h, 16));
  }
  console.log('总指纹', (all >>> 0).toString(16), '耗时', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}

module.exports = { runOne, CASES };
