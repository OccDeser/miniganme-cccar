// 性能测试。iOS 小游戏没有 JIT，用 node 的 --jitless 模拟：
//   npx tsx --jitless tools/bench.js              全部
//   npx tsx --jitless tools/bench.js physics      物理每帧（几关取平均，分开引擎 world.Step（含粒子水、雨）和我们自己的每步逻辑）
//   npx tsx --jitless tools/bench.js recog        识别一次（中档模拟笔迹）
//   npx tsx --jitless tools/bench.js prepare      识别器启动预处理（全部字）
//   npx tsx --jitless tools/bench.js shape        buildShape 首次构建一个字（车身、轮子）
//   npx tsx --jitless tools/bench.js draw         比赛画面画一帧（用 tools/ui-test.js 的 harness 和 @napi-rs/canvas；画面层要换引擎重写，只作参考）
// 不加 --jitless 就是电脑上有 JIT 的耗时。
const glyphs = require('../js/core/glyphs.js');
const { mulberry32 } = require('../js/core/rng.js');

const now = () => Number(process.hrtime.bigint()) / 1e6;
const jit = !process.execArgv.includes('--jitless');
const f2 = v => v.toFixed(v < 1 ? 3 : v < 10 ? 2 : 1);

function benchPhysics() {
  const { createSession, LEVELS } = require('../js/core/session.js');
  const { buildShape } = require('../js/core/shape.js');
  const setups = [null, { rear: '口', body: '回', front: '口' }, { rear: '田', body: '山', front: '田' }];
  for (const st of setups) if (st) for (const r of ['rear', 'body', 'front']) buildShape(st[r], r === 'body' ? 'body' : 'wheel');
  buildShape('十', 'wheel'); buildShape('一', 'body');
  const FR = jit ? 3600 : 1200;
  let tot = 0, tStep = 0, tPhys = 0, frames = 0, worst = 0, maxP = 0;
  const per = [];
  for (let li = 0; li < LEVELS.length; li++) {
    for (const st of setups) {
      Math.random = mulberry32(3);   // 粒子系统内部排序用 Math.random
      const s = createSession(li, st, { seed: 3 });
      const w = s.phys.world, ws = w.Step.bind(w), ps = s.phys.step;
      w.Step = (...a) => { const t = now(); ws(...a); tStep += now() - t; };
      s.phys.step = dt => { const t = now(); ps(dt); tPhys += now() - t; };
      let lt = 0, lf = 0;
      for (let f = 0; f < FR && s.state === 'play'; f++) {
        const x = s.phys.x();
        const t = now();
        s.update(1 / 60, { x0: x - 4, x1: x + 9, top: s.terrain.groundY(x) + 8 });
        const d = now() - t;
        lt += d; lf++; if (d > worst) worst = d;
        maxP = Math.max(maxP, s.phys.ps.GetParticleCount());
      }
      tot += lt; frames += lf;
      per.push(LEVELS[li].name + (st ? st.rear + st.body + st.front : '默认') + ' ' + f2(lt / lf));
    }
  }
  console.log('物理每帧', f2(tot / frames) + 'ms', '（引擎 world.Step', f2(tStep / frames) + 'ms，其余每步逻辑', f2((tPhys - tStep) / frames) + 'ms）',
    '最慢一帧', f2(worst) + 'ms', '共', frames, '帧，粒子最多', maxP);
  console.log('  各局', per.join(' | '));
}

function benchPrepare() {
  const { createRecognizer } = require('../js/core/recognizer.js');
  const rec = createRecognizer(glyphs);
  const t0 = now();
  let calls = 0;
  while (rec.prepare(12) < 1) calls++;   // 和加载画面一样每帧给 12ms
  const ms = now() - t0;
  console.log('识别器预处理', f2(ms) + 'ms', '（' + glyphs.count + ' 字，按每帧 12ms 约', calls + 1, '帧）');
  return rec;
}

function benchRecog(rec) {
  const { handwrite } = require('./handwriting.js');
  const { pickChars, seedOf } = require('./rec-test.js');
  if (!rec) { const { createRecognizer } = require('../js/core/recognizer.js'); rec = createRecognizer(glyphs); while (rec.prepare(1e9) < 1); }
  const chars = pickChars(jit ? 300 : 60, 99);
  const inputs = chars.map(i => handwrite(glyphs.strokes(i), 'medium', mulberry32(seedOf(i, 'bench'))));
  rec.recognize(inputs[0]);
  const times = [];
  for (const S of inputs) { const t = now(); rec.recognize(S, 6); times.push(now() - t); }
  times.sort((a, b) => a - b);
  console.log('识别一次', f2(times.reduce((a, b) => a + b, 0) / times.length) + 'ms', '（中位', f2(times[times.length >> 1]) + 'ms，最慢', f2(times[times.length - 1]) + 'ms，', times.length, '次）');
}

function benchShape() {
  const { buildShape } = require('../js/core/shape.js');
  const r = mulberry32(5), list = [];
  while (list.length < (jit ? 120 : 40)) { const c = glyphs.char(Math.floor(r() * glyphs.level1)); if (!list.includes(c) && !'口回田山十一'.includes(c)) list.push(c); }
  let tb = 0, tw = 0, worst = 0;
  for (const c of list) {
    let t = now(); buildShape(c, 'body'); const d = now() - t; tb += d; worst = Math.max(worst, d);
    t = now(); buildShape(c, 'wheel'); tw += now() - t;
  }
  console.log('buildShape 首次', '车身', f2(tb / list.length) + 'ms', '轮子', f2(tw / list.length) + 'ms', '（车身最慢', f2(worst) + 'ms，', list.length, '个字）');
}

function benchDraw() {
  const { harness, useTestLevel } = require('./ui-test.js');
  const log = console.log; console.log = () => {};
  const T = harness({ H: 812, out: require('path').join(require('os').tmpdir(), 'ccc-bench') });
  useTestLevel();
  T.toScene('title', 4000);
  T.tap(T.L().start); T.toScene('levels');
  T.tap(T.L().lv0); T.toScene('setup');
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
  if (what === 'all' || what === 'physics') benchPhysics();
  if (what === 'all' || what === 'shape') benchShape();
  let rec = null;
  if (what === 'all' || what === 'prepare') rec = benchPrepare();
  if (what === 'all' || what === 'recog') benchRecog(rec);
  if (what === 'all' || what === 'draw') benchDraw();
}
