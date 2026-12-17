// 比赛画面的绘制耗时：用 ui-test 的 harness 进比赛（车身「山」、前轮「飞」），连画 600 帧，统计 play 场景 draw() 的耗时。
//   node tools/brush-perf.js [帧数]
const path = require('path');
const os = require('os');
const { harness, useTestLevel } = require('./ui-test.js');

const N = +process.argv[2] || 600;
const T = harness({ H: 812, out: path.join(os.tmpdir(), 'brush-perf-shots') });
useTestLevel();
T.toScene('title', 2000);
T.tap(T.L().start); T.toScene('levels');
T.tap(T.L().lv0); T.toScene('setup');
T.tap(T.L().tabs.body); T.write('山');
T.tap(T.L().tabs.front); T.write('飞');
T.tap(T.L().go); T.toScene('play');
const sc = T.S(), draw = sc.draw;
const times = [];
sc.draw = function () {
  const t0 = process.hrtime.bigint();
  draw.call(this);
  times.push(Number(process.hrtime.bigint() - t0) / 1e6);
};
T.step(60);                       // 预热（第一次画车会生成贴图）
times.length = 0;
for (let i = 0; i < N && T.scene() === 'play'; i++) T.step(1);
const s = times.slice().sort((a, b) => a - b);
const avg = s.reduce((a, b) => a + b, 0) / s.length;
console.log('play draw()：' + s.length + ' 帧，平均 ' + avg.toFixed(3) + ' ms，中位 ' + s[s.length >> 1].toFixed(3) + ' ms，p95 ' + s[Math.floor(s.length * 0.95)].toFixed(3) + ' ms，最慢 ' + s[s.length - 1].toFixed(3) + ' ms');
