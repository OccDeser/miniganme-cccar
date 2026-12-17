// 调关卡：把一批预设轮子 × 车身的组合在某一关都跑一遍，看哪些能过、用时多少、接到多少雨、几颗星。
//   npx tsx tools/tune.js 1-3                  第一章第三关，不用道具，完整池（11 轮 × 12 车身）
//   npx tsx tools/tune.js 1-3 quick            小池（5 × 6），迭代时用
//   npx tsx tools/tune.js 3-2 full "8:ball"    每个组合都按这个道具脚本跑（脚本格式见 sim.js）
//   npx tsx tools/tune.js 5                    也可以用总序号（从 0 开始）
// 前后轮用同一个字。
const { run } = require('./sim.js');
const { LEVELS } = require('../js/core/session.js');

const POOLS = {
  full: [['circle', 'big', 'small', 'gear', 'square', 'triangle', 'star', 'oval', 'paddle', 'hook', 'cross'],
    ['box', 'slab', 'hull', 'bar', 'cup', 'bucket', 'tray', 'wave', 'arch', 'wedge', 'boat', 'box']].map(a => [...new Set(a)]),
  quick: [['circle', 'big', 'small', 'paddle', 'star'], ['box', 'bar', 'slab', 'cup', 'bucket', 'boat']],
};

function levelIndex(a) {
  if (/^\d+-\d+$/.test(a)) return LEVELS.findIndex(l => l.id === a);
  return +a;
}

// 跑矩阵，返回每个组合的结果
function matrix(li, pool, script) {
  const [W, B] = POOLS[pool] || POOLS.full;
  const rows = [];
  for (const w of W) for (const b of B) {
    const { r, s } = run(li, w + '/' + b, script, { stuck: 25 });
    rows.push({ setup: w + '/' + b, w, b, win: r.win, time: r.time, rain: r.rain, stars: r.stars, x: s.phys.x(), fin: s.terrain.finishX });
  }
  return rows;
}

function report(li, pool, script) {
  const lv = LEVELS[li];
  const rows = matrix(li, pool, script);
  const wins = rows.filter(r => r.win).sort((a, b) => a.time - b.time);
  const st = lv.start, dk = st.rear + '/' + st.body + '/' + st.front;
  const def = rows.find(r => r.setup === st.rear + '/' + st.body && st.rear === st.front) || (() => { const o = run(li, dk, script); return { win: o.r.win, time: o.r.time, x: o.s.phys.x(), fin: o.s.terrain.finishX }; })();
  const q = p => (wins.length ? wins[Math.min(wins.length - 1, Math.floor(wins.length * p))].time.toFixed(0) : '-');
  console.log(`${lv.id} ${lv.name}${script ? '（' + script + '）' : ''}：${wins.length}/${rows.length} 能过` +
    (def ? ` · 默认${dk} ${def.win ? def.time.toFixed(0) + 's' : '失败@' + def.x.toFixed(0) + '/' + def.fin.toFixed(0) + 'm'}` : '') +
    ` · 用时 25%/50%/中位 ${q(0.25)}/${q(0.5)}s · 两星(${lv.targetTime}s) ${wins.filter(r => r.time <= lv.targetTime).length}` +
    ` · 三星（${lv.star3}） ${wins.filter(r => r.stars === 3).length} · 限时 ${lv.timeLimit}s`);
  const three = wins.filter(r => r.stars === 3).sort((a, b) => a.time - b.time).slice(0, 5);
  console.log('  三星里最快：' + three.map(r => r.setup + ' ' + r.time.toFixed(0) + 's/' + r.rain + '滴').join('  '));
  console.log('  最快：' + wins.slice(0, 10).map(r => r.setup + ' ' + r.time.toFixed(0) + 's/' + r.rain + '滴').join('  '));
  console.log('  接雨最多：' + wins.slice().sort((a, b) => b.rain - a.rain).slice(0, 6).map(r => r.setup + ' ' + r.rain + '滴/' + r.time.toFixed(0) + 's').join('  '));
  const by = key => {
    const m = {};
    for (const r of rows) { const k = key(r.setup); m[k] = (m[k] || 0) + (r.win ? 1 : 0); }
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + v).join(' ');
  };
  console.log('  轮子：' + by(s => s.split('/')[0]) + '  | 车身：' + by(s => s.split('/')[1]));
  const fails = rows.filter(r => !r.win);
  if (fails.length) {
    const hist = {};
    for (const r of fails) { const k = Math.floor(r.x / 10) * 10; hist[k] = (hist[k] || 0) + 1; }
    console.log('  失败停在：' + Object.entries(hist).map(([k, v]) => k + 'm×' + v).join(' '));
  }
  return rows;
}

if (require.main === module) {
  const a = process.argv[2];
  const li = levelIndex(a);
  if (!(li >= 0 && li < LEVELS.length)) { console.error('没有这一关：' + a); process.exit(1); }
  report(li, process.argv[3] || 'full', process.argv[4]);
}
module.exports = { matrix, report, levelIndex, POOLS };
