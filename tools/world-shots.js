// 比赛世界的样张和耗时：每个主题（章节）各拍几张有坑、台阶、水池、雨区、起点、终点的画面，拼成一张对照图；
// 再量一下世界画一帧要多久（只量 world-view 的 draw，不含界面）。改世界美术一定要跑这个看图。
//   node tools/world-shots.js [--out 目录] [--only c1,c3] [--bench]     默认输出到 shots/world/
//   node --jitless tools/world-shots.js --bench --nojpg                  低端机（没有 JIT）的耗时
// 输出：每个主题一张 <主题>.png（几张样张横排），all.png 四个主题竖排。
const fs = require('fs');
const path = require('path');
const { harness, preload } = require('./ui-test.js');
const { createCanvas } = require('@napi-rs/canvas');

const car = (rear, body, front) => ({ rear, body, front });
// 场景：路、三个零件（预设名）、拍的时机（车身 x 到了 at，或者时间到了 time）
const SCENES = {
  start: { segs: [{ t: 'flat', len: 30 }], picks: car('circle', 'wave', 'circle'), time: 0.3 },
  pit: { segs: [{ t: 'flat', len: 7 }, { t: 'pit', w: 2.4, d: 0.9 }, { t: 'flat', len: 4 }, { t: 'steps', n: 2, h: 0.6, w: 3 }, { t: 'flat', len: 20 }], picks: car('circle', 'wave', 'circle'), at: 4.6 },
  steps: { segs: [{ t: 'flat', len: 5 }, { t: 'pit', w: 3.2, d: 1.7 }, { t: 'flat', len: 3 }, { t: 'steps', n: 1, h: 1.3, w: 4 }, { t: 'flat', len: 20 }], picks: car('gear', 'box', 'gear'), at: 5.6 },
  water: { segs: [{ t: 'flat', len: 6 }, { t: 'water', w: 22, d: 2.4 }, { t: 'flat', len: 20 }], picks: car('cross', 'box', 'cross'), at: 13 },
  rain: { segs: [{ t: 'flat', len: 4 }, { t: 'flat', len: 24, rain: true, pickup: 'jump' }, { t: 'flat', len: 6, pickup: 'ball' }, { t: 'flat', len: 20 }], picks: car('circle', 'wave', 'circle'), at: 9 },
  finish: { segs: [{ t: 'flat', len: 6, pickup: 'swap' }, { t: 'flat', len: 8 }], picks: car('circle', 'wave', 'circle'), at: 11.5 },
};

function shoot(T, chapter, sc) {
  const LEVELS = require('../js/core/levels.js');
  const li = LEVELS.findIndex(l => l.chapter === chapter);
  const L = LEVELS[li];
  for (const k of Object.keys(L)) if (!['chapter', 'index', 'id'].includes(k)) delete L[k];
  Object.assign(L, { name: 'shots', tip: '', start: sc.picks, items: {}, targetTime: 99, targetRain: 99, timeLimit: 300, segments: JSON.parse(JSON.stringify(sc.segs)) });
  T.G.go('play', { level: li, picks: sc.picks }, { fade: false });
  T.step(3);
  T.G.toasts.length = 0;
  const s = () => T.S().session;
  const x = () => s().phys.car.body.b.GetPosition().x;
  if (sc.time != null) T.until(() => s().time >= sc.time, 600);
  else T.until(() => x() >= sc.at || s().state !== 'play', 60 * 40);
  T.G.toasts.length = 0;
  T.step(1);
  return T.S().L.world;
}

function main() {
  const args = process.argv.slice(2);
  const opt = n => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const out = opt('--out') || path.join('shots', 'world');
  const only = (opt('--only') || '').split(',').filter(Boolean);
  const bench = args.includes('--bench');
  fs.mkdirSync(out, { recursive: true });
  const T = harness({ H: 812, dpr: 2, out });
  T.toScene('title', 2000);
  // 比赛里第一次遇到水、雨、道具箱的提示会挡画面：当作都看过了
  const tut = T.G.state.data.tut || (T.G.state.data.tut = {});
  for (const k of ['box', 'water', 'rain', 'swap', 'ball', 'gadget']) tut['h_' + k] = 1;
  const themes = ['c1', 'c2', 'c3', 'c4'].map((k, i) => ({ k, ch: i })).filter(t => !only.length || only.includes(t.k));
  const names = Object.keys(SCENES);
  const D = 2, rows = [];
  for (const th of themes) {
    const shots = [];
    for (const n of names) {
      const r = shoot(T, th.ch, SCENES[n]);
      const c = createCanvas(r.w * D, r.h * D);
      c.getContext('2d').drawImage(T.G.ctx.canvas, r.x * D, r.y * D, r.w * D, r.h * D, 0, 0, r.w * D, r.h * D);
      shots.push(c);
    }
    const w = shots[0].width, h = shots[0].height, gap = 8;
    const sheet = createCanvas((w + gap) * shots.length - gap, h);
    const sx = sheet.getContext('2d');
    shots.forEach((c, i) => sx.drawImage(c, i * (w + gap), 0));
    fs.writeFileSync(path.join(out, th.k + '.png'), sheet.toBuffer('image/png'));
    rows.push(sheet);
    console.log(th.k + ' → ' + path.join(out, th.k + '.png'));
  }
  // 总图缩小一半
  if (rows.length) {
    const w = rows[0].width / 2, h = rows[0].height / 2, gap = 8;
    const all = createCanvas(w, (h + gap) * rows.length - gap);
    const ax = all.getContext('2d');
    ax.fillStyle = '#000'; ax.fillRect(0, 0, all.width, all.height);
    rows.forEach((c, i) => ax.drawImage(c, 0, i * (h + gap), w, h));
    fs.writeFileSync(path.join(out, 'all.png'), all.toBuffer('image/png'));
  }
  if (bench) benchWorld(T);
}

// 世界画一帧：在每个主题的几个场景里，各画 N 帧取平均（只量 world-view 的 draw）
function benchWorld(T) {
  const { createWorldView } = require('../js/game/world-view.js');
  const jit = !process.execArgv.includes('--jitless');
  const N = jit ? 120 : 40;
  const now = () => Number(process.hrtime.bigint()) / 1e6;
  const res = [];
  for (const [ch, n] of [[0, 'pit'], [1, 'water'], [2, 'steps'], [3, 'rain']]) {
    shoot(T, ch, SCENES[n]);
    const session = T.S().session, r = T.S().L.world, ctx = T.G.ctx;
    const wv = createWorldView(T.G);
    wv.update(session, 1 / 60, r);
    for (let i = 0; i < 10; i++) { wv.update(session, 1 / 60, r); wv.draw(ctx, session); }
    const t0 = now();
    for (let i = 0; i < N; i++) { wv.update(session, 1 / 60, r); wv.draw(ctx, session); }
    res.push(['c' + (ch + 1) + ' ' + n, (now() - t0) / N]);
  }
  console.log((jit ? '有 JIT' : '无 JIT（--jitless）') + '，世界画一帧（375×' + T.S().L.world.h + '，dpr 2）：');
  for (const [n, ms] of res) console.log('  ' + n.padEnd(10) + ms.toFixed(2) + ' ms');
  console.log('  平均 ' + (res.reduce((a, b) => a + b[1], 0) / res.length).toFixed(2) + ' ms');
}

if (require.main === module) {
  preload().then(main).catch(e => { console.error(e.stack || e); process.exit(1); });
}

module.exports = { SCENES, shoot };
