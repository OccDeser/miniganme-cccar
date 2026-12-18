// 车的材质（js/game/material.js）的性能：
//   1) 生成贴图：每个零件第一次画时烤图集的耗时（比赛大小：每米 37.5 逻辑像素 × dpr 2，取尺寸档），
//      合成的一笔画（几十到上百个短段）和全部预设零件，车身、轮子各一遍；外加变大装置（轮子 ×1.7）和备车预览的尺寸
//   2) 每帧画一辆车（三个零件 + 阴影 + 连接件 + 螺栓 + 轮毂）的耗时，转着角度画 N 帧
//   3) 比赛画面整帧 draw()：用 ui-test 的 harness 进比赛连画 N 帧（--game）
//   node tools/material-perf.js [帧数] [--game]
// 注意：这是 node + Skia（@napi-rs/canvas，CPU 光栅）的数字，手机上的绝对值不同，看相对大小和量级。
const path = require('path');
const os = require('os');
const { createCanvas } = require('@napi-rs/canvas');
const material = require('../js/game/material.js');
const hand = require('./hand-strokes.js');
const { partShape } = require('../js/core/shape.js');
const { wheelNames, bodyNames } = require('../js/core/presets.js');
const C = require('../js/core/config.js');

const N = +process.argv.find(a => /^\d+$/.test(a)) || 600;
const DPR = 2, K = 37.5;
const factory = (w, h) => createCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
const ms = t0 => Number(process.hrtime.bigint() - t0) / 1e6;
const stat = a => {
  const s = a.slice().sort((x, y) => x - y), avg = s.reduce((t, v) => t + v, 0) / s.length;
  return '平均 ' + avg.toFixed(2) + ' ms，中位 ' + s[s.length >> 1].toFixed(2) + ' ms，p95 ' + s[Math.floor(s.length * 0.95)].toFixed(2) + ' ms，最慢 ' + s[s.length - 1].toFixed(2) + ' ms';
};

const parts = [];
for (const name of hand.NAMES) for (const role of ['body', 'wheel']) parts.push({ name, role, shape: hand.make(name, role) });
for (const name of wheelNames) parts.push({ name, role: 'wheel', shape: partShape(name, 'wheel') });
for (const name of bodyNames) parts.push({ name, role: 'body', shape: partShape(name, 'body') });
// 名字是 hand-strokes.js 里的就用合成的一笔画，不然是预设零件
const part = (name, role) => (hand.SHAPES[name] ? hand.make(name, role) : partShape(name, role));

// 预热（第一次建画布、JIT）
for (let i = 0; i < 3; i++) material.renderPart(factory, hand.make('circle', 'body', { seed: 99 + i }), 80, {});

function bakeAll(dens, label, filter) {
  const rows = [];
  for (const p of parts.filter(filter || (() => true))) {
    const t0 = process.hrtime.bigint();
    const e = material.renderPart(factory, p.shape, typeof dens === 'function' ? dens(p) : dens, {});
    rows.push({ p, ms: ms(t0), px: e.px });
  }
  const worst = rows.reduce((a, b) => (b.ms > a.ms ? b : a));
  console.log(label + '：' + rows.length + ' 个零件，' + stat(rows.map(r => r.ms)) + '（最慢：' + worst.p.name + ' ' + worst.p.role + '，段数 ' + worst.p.shape.segs.length + '），贴图平均 ' + Math.round(rows.reduce((t, r) => t + r.px, 0) / rows.length / 1000) + ' k 像素');
  return rows;
}
console.log('== 生成贴图（换零件时一次）');
const race = material.tier(K * DPR);
bakeAll(race, '比赛大小（每米 ' + race.toFixed(1) + ' 像素）');
bakeAll(material.tier(K * 1.7 * DPR), '变大装置的轮子（每米 ' + material.tier(K * 1.7 * DPR).toFixed(1) + ' 像素）', p => p.role === 'wheel');
bakeAll(material.tier(30 * DPR), '备车预览（每米 ' + material.tier(30 * DPR).toFixed(1) + ' 像素）');

console.log('== 每帧画一辆车');
{
  const c = createCanvas(375 * DPR, 400 * DPR), ctx = c.getContext('2d');
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const cache = material.createCache({ createCanvas: factory });
  const sets = [['circle', 'square', 'star'], ['spiral', 'heart', 'eight'], ['paddle', 'boat', 'gear']];
  for (const [r, b, f] of sets) {
    const rs = part(r, 'wheel'), bs = part(b, 'body'), fs = part(f, 'wheel');
    const dens = material.tier(K * DPR);
    const er = cache.part(rs, dens), eb = cache.part(bs, dens), ef = cache.part(fs, dens);
    const times = [];
    for (let i = 0; i < N + 30; i++) {
      const a = i * 0.05, wa = i * 0.21, bx = 180, by = 200;
      const ca = Math.cos(a), sa = Math.sin(a), at = (x, y) => [bx + (x * ca - y * sa) * K, by - (x * sa + y * ca) * K];
      const pr = at(-C.AXLE_X, bs.axleY), pf = at(C.AXLE_X, bs.axleY);
      ctx.fillStyle = '#556'; ctx.fillRect(0, 0, 375, 400);
      const t0 = process.hrtime.bigint();
      material.drawShadow(ctx, er, pr[0], pr[1], K, wa);
      material.drawShadow(ctx, eb, bx, by, K, a);
      material.drawShadow(ctx, ef, pf[0], pf[1], K, wa);
      for (const side of [-1, 1]) {
        const an = material.linkAnchor(bs, side * C.AXLE_X, bs.axleY);
        material.drawLink(ctx, bx, by, K, a, an[0], an[1], side * C.AXLE_X, bs.axleY);
      }
      material.drawPart(ctx, er, rs, pr[0], pr[1], K, wa, { shadow: false, hub: false });
      material.drawPart(ctx, eb, bs, bx, by, K, a, { shadow: false });
      material.drawPart(ctx, ef, fs, pf[0], pf[1], K, wa, { shadow: false, hub: false });
      material.drawHub(ctx, pr[0], pr[1], material.geometry(rs).hubR * K, wa);
      material.drawHub(ctx, pf[0], pf[1], material.geometry(fs).hubR * K, wa);
      if (i >= 30) times.push(ms(t0));
    }
    console.log('  ' + r + ' / ' + b + ' / ' + f + '：' + N + ' 帧，' + stat(times));
  }
}

if (process.argv.includes('--game')) {
  console.log('== 比赛画面整帧 draw()（ui-test 的测试关，手画的后轮、槽形车身、齿轮前轮）');
  const { harness, useTestLevel, preload, HAND } = require('./ui-test.js');
  preload().then(() => {
    const T = harness({ H: 812, out: path.join(os.tmpdir(), 'material-perf-shots') });
    useTestLevel();
    T.toScene('title', 2000);
    T.tap(T.L().start); T.toScene('levels');
    T.tap(T.L().lv0); T.toScene('setup');
    T.stroke(HAND.wheel);
    T.tap(T.L().tabs.body); T.stroke(HAND.cup);
    T.tap(T.L().tabs.front); T.stroke(HAND.gear);
    T.tap(T.L().go); T.toScene('play');
    const sc = T.S(), draw = sc.draw, times = [];
    sc.draw = function () { const t0 = process.hrtime.bigint(); draw.call(this); times.push(ms(t0)); };
    T.step(60);
    times.length = 0;
    for (let i = 0; i < N && T.scene() === 'play'; i++) T.step(1);
    console.log('  play draw()：' + times.length + ' 帧，' + stat(times));
    console.log('  贴图缓存：' + JSON.stringify(require('../js/game/draw.js').inkStats()));
  });
}
