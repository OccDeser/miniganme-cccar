// 物理回归检查：跑一批局面（各关、不同的预设车、道具、装置、无尽模式），逐帧记下车的位置、角度、速度、水量、雨滴，
// 算成一个指纹。优化物理、雨、形状之后，指纹必须和优化前完全一样（逐位相等，不是“差不多”）。
// 粒子系统内部排序用 Math.random 挑基准，每个局面开始前把 Math.random 换成固定种子的，指纹才可复现。
//   npx tsx tools/phys-check.js            打印每个局面的结果和指纹
//   npx tsx tools/phys-check.js 1-3 2-5    只跑这几关（不跑无尽）
//   npx tsx tools/phys-check.js > a.txt     改代码前存一份，改完再跑一份，diff 两个文件
// 车写预设名「后轮/车身/前轮」（只写两个就是前后轮一样），道具脚本同 tools/sim.js：ball、swap:部位:预设名、装置名（jump 等）。
const { createSession, LEVELS } = require('../js/core/session.js');
const { makeEndless } = require('../js/core/endless.js');
const { mulberry32 } = require('../js/core/rng.js');
const { ORDER } = require('../js/core/skills.js');
const { parseSetup } = require('./sim.js');

// FNV-1a，按 64 位浮点的字节算
const f64 = new Float64Array(1), u8 = new Uint8Array(f64.buffer);
function mix(h, v) {
  f64[0] = v;
  for (let i = 0; i < 8; i++) { h ^= u8[i]; h = Math.imul(h, 16777619) >>> 0; }
  return h;
}

// level：关卡序号或关卡定义；script：'auto'（卡住就用道具）或 "x:kind:a:b" 列表；extra：开局多带的 { items, gadgets }
function runOne(level, setup, script, maxFrames, view, extra) {
  Math.random = mulberry32(7);
  let def = level;
  if (extra) {
    const lv = typeof level === 'object' ? level : LEVELS[level];
    def = Object.assign({}, lv, { items: Object.assign({}, lv.items, extra.items), gadgets: Object.assign({}, lv.gadgets, extra.gadgets) });
  }
  const s = createSession(def, parseSetup(setup), { seed: 7 });
  const auto = script === 'auto';
  const plan = auto || !script ? [] : script.split(',').map(t => { const [x, kind, a, b] = t.split(':'); return { x: +x, kind, a, b }; });
  let h = 2166136261, frames = 0;
  while (s.state === 'play' && frames < maxFrames) {
    const x = s.phys.x();
    while (plan.length && x >= plan[0].x) {
      const p = plan.shift();
      if (p.kind === 'ball') s.useBall();
      else if (p.kind === 'swap') { s.beginSwap(p.a); s.swapWrite(p.b); s.endSwap(); }
      else s.useGadget(p.kind);
    }
    if (auto && s.phys.car.stuckTime > 1.5 && !s.busy()) {
      const g = ORDER.find(k => s.canUseGadget(k));
      if (s.canUse('ball')) s.useBall();
      else if (g) s.useGadget(g);
      else if (s.canUse('swap')) { s.beginSwap('front'); s.swapWrite('circle'); s.endSwap(); }
    }
    s.update(1 / 60, view ? view(x, s) : undefined);
    const car = s.phys.car;
    for (const p of [car.body, car.front, car.rear]) {
      const b = p.b, q = b.GetPosition(), v = b.GetLinearVelocity();
      h = mix(h, q.x); h = mix(h, q.y); h = mix(h, b.GetAngle()); h = mix(h, v.x); h = mix(h, v.y); h = mix(h, b.GetAngularVelocity());
      h = mix(h, p.scale);
    }
    h = mix(h, car.drops); h = mix(h, car.submerged); h = mix(h, s.rain.caught()); h = mix(h, s.phys.ps.GetParticleCount());
    frames++;
  }
  const r = s.result || { win: false, time: s.time, rain: s.rain.caught(), stars: 0 };
  return { frames, h: h.toString(16).padStart(8, '0'), r, x: s.phys.x(), resets: s.phys.car.resets };
}

// [关卡序号, 车, 道具脚本, 开局多带的道具和装置]
const CASES = [];
const ALL = { items: { swap: 1, ball: 1 }, gadgets: { jump: 1 } };
for (let i = 0; i < LEVELS.length; i++) {
  CASES.push([i, null, null]);
  CASES.push([i, 'circle/box', 'auto']);
  CASES.push([i, 'paddle/cup', 'auto']);
  CASES.push([i, 'big/boat', 'auto']);
  CASES.push([i, 'cross/bar', '10:ball,30:jump,50:swap:front:circle', ALL]);
}
// 每种装置各一局
const lv = id => LEVELS.findIndex(l => l.id === id);
CASES.push([lv('1-1'), 'circle/box', '20:fly,40:ball', { items: { ball: 1 }, gadgets: { fly: 1 } }]);
CASES.push([lv('2-5'), 'paddle/cup', '30:float', { gadgets: { float: 1 } }]);
CASES.push([lv('2-6'), 'big/boat', '15:fly,30:fly', { gadgets: { fly: 2 } }]);
CASES.push([lv('3-1'), 'circle/box', '20:steady', { gadgets: { steady: 1 } }]);
CASES.push([lv('3-5'), 'circle/box', '20:dash', { gadgets: { dash: 1 } }]);
CASES.push([lv('3-6'), 'paddle/box', '8:jump,20:jump', { gadgets: { jump: 2 } }]);
CASES.push([lv('4-2'), 'small/cup', '20:grow', { gadgets: { grow: 1 } }]);

if (require.main === module) {
  const only = process.argv.slice(2);
  const t0 = Date.now();
  let all = 2166136261;
  for (const [li, setup, script, extra] of CASES) {
    if (only.length && !only.includes(LEVELS[li].id)) continue;
    const o = runOne(li, setup, script, 60 * 200, null, extra);
    console.log(LEVELS[li].id, LEVELS[li].name, setup || '默认', script || '-', o.r.win ? '通关' : '失败', '星', o.r.stars, '雨', o.r.rain,
      '帧', o.frames, '到达', o.x.toFixed(6), '扶正', o.resets, '指纹', o.h);
    all = mix(all, parseInt(o.h, 16));
  }
  // 无尽模式：带镜头范围（和游戏一样只在附近下雨），跑 90 秒
  if (!only.length) for (const seed of [1, 2, 3]) {
    const o = runOne(makeEndless(seed), 'cross/box', 'auto', 60 * 90, x => ({ x0: x - 6, x1: x + 12, top: 12 }));
    console.log('无尽', seed, o.r.win ? '通关' : (o.r.distance != null ? '结束' : '进行中'), '雨', o.r.rain, '帧', o.frames, '到达', o.x.toFixed(6), '指纹', o.h);
    all = mix(all, parseInt(o.h, 16));
  }
  console.log('总指纹', (all >>> 0).toString(16), '耗时', ((Date.now() - t0) / 1000).toFixed(1) + 's');
}

module.exports = { runOne, CASES };
