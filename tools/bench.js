// 性能测试。iOS 小游戏没有 JIT，用 node 的 --jitless 模拟：
//   npx tsx --jitless tools/bench.js              全部
//   npx tsx --jitless tools/bench.js physics      物理每帧：每关用 verify.js 记下的第一个解法开到终点，分开引擎 world.Step（含粒子水、雨）和我们自己的每步逻辑
//   npx tsx --jitless tools/bench.js physics 2-5  只测这几关
//   npx tsx --jitless tools/bench.js shape        fromStroke 首次构建一笔（车身、轮子）
//   npx tsx --jitless tools/bench.js draw         比赛画面画一帧（用 tools/ui-test.js 的 harness 和 @napi-rs/canvas；画面层要换引擎重写，只作参考）
// 不加 --jitless 就是电脑上有 JIT 的耗时。

const now = () => Number(process.hrtime.bigint()) / 1e6;
const jit = !process.execArgv.includes('--jitless');
const f2 = v => v.toFixed(v < 1 ? 3 : v < 10 ? 2 : 1);

function benchPhysics(only) {
  const { LEVELS } = require('../js/core/session.js');
  const { run } = require('./sim.js');
  const { SOL } = require('./verify.js');
  let tot = 0, tStep = 0, tPhys = 0, frames = 0, worst = 0, maxP = 0;
  const per = [];
  for (const lv of LEVELS) {
    if (only.length && !only.includes(lv.id)) continue;
    const sol = SOL[lv.id] ? SOL[lv.id].sols[0] : [lv.start.rear + '/' + lv.start.body + '/' + lv.start.front, ''];
    let lt = 0, lf = 0, lw = 0, lp = 0, s0 = 0, p0 = 0, t = 0, hooked = null;
    // 用 each 钩子量：每步前后的时间差就是 s.update 一步（sim.js 在 each 之前调 update）
    run(lv.id, sol[0], sol[1], {
      seed: 3, each: s => {
        if (hooked !== s) {
          hooked = s;
          const w = s.phys.world, ws = w.Step.bind(w), ps = s.phys.step;
          w.Step = (...a) => { const t0 = now(); ws(...a); s0 += now() - t0; };
          s.phys.step = dt => { const t0 = now(); ps(dt); p0 += now() - t0; };
          t = now(); return;
        }
        const d = now() - t;
        lt += d; lf++; if (d > lw) lw = d;
        lp = Math.max(lp, s.phys.ps.GetParticleCount());
        t = now();
      },
    });
    tot += lt; frames += lf; tStep += s0; tPhys += p0; worst = Math.max(worst, lw); maxP = Math.max(maxP, lp);
    per.push(lv.id + ' ' + f2(lt / lf) + 'ms（最慢 ' + f2(lw) + '，粒子 ' + lp + '）');
  }
  console.log('物理每帧', f2(tot / frames) + 'ms', '（引擎 world.Step', f2(tStep / frames) + 'ms，其余每步逻辑', f2((tPhys - tStep) / frames) + 'ms）',
    '最慢一帧', f2(worst) + 'ms', '共', frames, '帧，粒子最多', maxP);
  for (const p of per) console.log('  ' + p);
}

// fromStroke 首次构建一笔（车身、轮子）：用 tools/hand-strokes.js 合成的手画笔画（带手抖），按画板的大小摆好
function benchShape() {
  const { fromStroke } = require('../js/core/shape.js');
  const hand = require('./hand-strokes.js');
  const list = [];
  for (let i = 0; list.length < (jit ? 120 : 40); i++) list.push(hand.jitter(hand.SHAPES[hand.NAMES[i % hand.NAMES.length]](), 1, i + 1));
  const wheelPts = P => P.map(([x, y]) => [x * 0.85, y * 0.85]);       // 轮子画板半边长 1 米
  const bodyPts = P => P.map(([x, y]) => [x * 1.9, 0.8 + y * 0.9]);    // 车身画板 x ±2.1、y -0.7～2.3
  let tb = 0, tw = 0, nb = 0, nw = 0, worst = 0;
  for (const P of list) {
    let t = now(); const b = fromStroke(bodyPts(P), 'body'), d = now() - t;
    if (b) { tb += d; nb++; worst = Math.max(worst, d); }
    t = now(); const w = fromStroke(wheelPts(P), 'wheel'), dw = now() - t;
    if (w) { tw += dw; nw++; }
  }
  console.log('fromStroke 首次', '车身', f2(tb / nb) + 'ms', '轮子', f2(tw / nw) + 'ms', '（车身最慢', f2(worst) + 'ms，', list.length, '笔）');
}

function benchDraw() {
  const { harness, useTestLevel, HAND } = require('./ui-test.js');
  const log = console.log; console.log = () => {};
  const T = harness({ H: 812, out: require('path').join(require('os').tmpdir(), 'ccc-bench') });
  useTestLevel();
  T.toScene('title', 4000);
  T.tap(T.L().start); T.toScene('levels');
  T.tap(T.L().lv0); T.toScene('setup');
  // 测试关开局三个零件都空着：画一个圈当后轮、一个槽当车身、一个齿轮当前轮
  T.stroke(HAND.wheel);
  T.tap(T.L().tabs.body); T.stroke(HAND.cup);
  T.tap(T.L().tabs.front); T.stroke(HAND.gear);
  T.tap(T.L().go); T.toScene('play');
  console.log = log;
  T.step(30);
  const sc = T.G.scene, d0 = sc.draw.bind(sc);
  let td = 0;
  sc.draw = () => { const t = now(); d0(); td += now() - t; };
  const N = jit ? 300 : 90;
  const t0 = now();
  T.step(N);
  const tot = now() - t0;
  sc.draw = d0;
  console.log('比赛画面一帧', f2(tot / N) + 'ms', '（其中画', f2(td / N) + 'ms，其余是物理、雨、界面更新；', N, '帧）');
}

if (require.main === module) {
  const what = process.argv[2] || 'all';
  console.log(jit ? '有 JIT' : '无 JIT（--jitless）', 'node', process.version);
  if (what === 'all' || what === 'physics') benchPhysics(process.argv.slice(3));
  if (what === 'all' || what === 'shape') benchShape();
  if (what === 'all' || what === 'draw') benchDraw();
}
