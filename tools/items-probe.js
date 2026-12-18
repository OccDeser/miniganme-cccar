// 测道具对某个障碍的效果：球和每种装置 × 几个触发位置。障碍从 x=10 开始。
//   npx tsx tools/items-probe.js '{"t":"pit","w":3,"d":1.6}' [轮子] [车身]
// 轮子、车身写预设名（见 js/core/presets.ts），默认圆轮、横梁。
const { probe } = require('./probe.js');
const { SKILLS, ORDER } = require('../js/core/skills.js');
const seg = JSON.parse(process.argv[2]);
const w = process.argv[3] || 'circle', b = process.argv[4] || 'bar';
const tests = [['球', 'ball']].concat(ORDER.map(k => [SKILLS[k].name, k]));
for (const [name, k] of tests) {
  const cells = [];
  for (const x of [4, 6, 7, 8, 9]) {
    const [[c]] = probe(seg, [w], [b], x + ':' + k);
    cells.push(x + 'm:' + (c.win ? Math.round(c.time) + 's' : '×'));
  }
  console.log((name + '(' + w + '/' + b + ')').padEnd(18), cells.join('  '));
}
