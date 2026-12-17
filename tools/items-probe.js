// 测道具对某个障碍的效果：每种道具 × 几个触发位置。障碍从 x=10 开始。
//   npx tsx tools/items-probe.js '{"t":"pit","w":3,"d":1.6}' [轮子] [车身]
const { probe } = require('./probe.js');
const seg = JSON.parse(process.argv[2]);
const w = process.argv[3] || '十', b0 = process.argv[4] || '一';
const tests = [['球', 'ball', b0], ['弹跳', 'skill:body', '跳'], ['飞行', 'skill:body', '飞'], ['冲刺', 'skill:body', '速'],
  ['变大', 'skill:body', '大'], ['稳重', 'skill:body', '稳'], ['浮舟', 'skill:body', '舟']];
for (const [name, k, body] of tests) {
  const cells = [];
  for (const x of [4, 6, 7, 8, 9]) {
    const [[c]] = probe(seg, [w], [body], x + ':' + k);
    cells.push(x + 'm:' + (c.win ? Math.round(c.time) + 's' : '×'));
  }
  console.log((name + '(' + w + body + w + ')').padEnd(12), cells.join('  '));
}
