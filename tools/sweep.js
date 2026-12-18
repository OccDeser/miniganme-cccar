// 不改文件，临时改某关的参数跑一小批预设车（tune.js 的小池），迭代关卡用。
//   npx tsx tools/sweep.js 1-3 "lv.segments[1].w=2.3" "lv.segments[1].w=2.6"
// 每个参数是一段 JS（变量 lv 是这关的定义），各跑一次；不给参数就跑原样。
// 环境变量 POOL=full 用完整的车池；SCRIPT 指定道具脚本。
const { LEVELS } = require('../js/core/session.js');
const { matrix, levelIndex } = require('./tune.js');

const li = levelIndex(process.argv[2]);
const variants = process.argv.slice(3);
if (!variants.length) variants.push('');
const orig = JSON.stringify(LEVELS[li]);
for (const code of variants) {
  const lv = LEVELS[li];
  Object.assign(lv, JSON.parse(orig));
  if (code) new Function('lv', code)(lv);
  const rows = matrix(li, process.env.POOL || 'quick', process.env.SCRIPT);
  const wins = rows.filter(r => r.win).sort((a, b) => a.time - b.time);
  const d = lv.start.rear === lv.start.front ? rows.find(r => r.setup === lv.start.rear + '/' + lv.start.body) : null;
  const q = p => (wins.length ? Math.round(wins[Math.min(wins.length - 1, Math.floor(wins.length * p))].time) : '-');
  const rain = wins.slice().sort((a, b) => b.rain - a.rain).slice(0, 3).map(r => r.setup + r.rain).join(' ');
  console.log(`[${code || '原样'}] 过 ${wins.length}/${rows.length} · 默认 ${d ? (d.win ? Math.round(d.time) + 's' : '败@' + Math.round(d.x)) : '-'} · 25%/50% ${q(0.25)}/${q(0.5)}s · 最快 ${wins.slice(0, 6).map(r => r.setup + Math.round(r.time)).join(' ')} · 雨 ${rain}`);
}
