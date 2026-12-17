// 调关卡：把一批字的组合在某一关都跑一遍，看哪些能过、用时多少。
//   node tools/tune.js 2            第三关，不用道具
//   node tools/tune.js 2 auto       第三关，卡住就自动用道具（先球，再技能，再换字）
//   node tools/tune.js all          每关都跑，只看汇总
// 前后轮用同一个字；轮子和车身各取一批常见字形。
const { run } = require('./sim.js');
const { LEVELS } = require('../js/core/session.js');

const WHEELS = '十一口回田米木山车水王井飞大跳';
const BODIES = '一口山日田凹舟水车工回人速稳飞';

function level(li, script, quiet) {
  const rows = [];
  for (const w of WHEELS) for (const b of BODIES) {
    const { r, s } = run(li, w + b + w, script);
    rows.push({ setup: w + b + w, win: r.win, time: r.time, rain: r.rain, stars: r.stars, x: s.phys.x(), fin: s.terrain.finishX });
  }
  const wins = rows.filter(r => r.win).sort((a, b) => a.time - b.time);
  const def = rows.find(r => r.setup === '十一十');
  console.log(`${LEVELS[li].name}${script ? '（' + script + '）' : ''}：${wins.length}/${rows.length} 能过` +
    ` · 默认十一十 ${def.win ? '通关 ' + def.time.toFixed(0) + 's' : '失败，到 ' + def.x.toFixed(0) + '/' + def.fin.toFixed(0) + 'm'}` +
    ` · 两星(${LEVELS[li].targetTime}s) ${wins.filter(r => r.stars >= 2 && r.time <= LEVELS[li].targetTime).length} 个` +
    ` · 三星 ${wins.filter(r => r.stars === 3).length} 个`);
  if (quiet) return;
  console.log('  最快：' + wins.slice(0, 12).map(r => r.setup + ' ' + r.time.toFixed(0) + 's/' + r.rain + '滴').join('  '));
  const rainy = wins.slice().sort((a, b) => b.rain - a.rain).slice(0, 6);
  console.log('  接雨最多：' + rainy.map(r => r.setup + ' ' + r.rain + '滴/' + r.time.toFixed(0) + 's').join('  '));
  // 各个轮子、车身的通过数
  const by = (key) => {
    const m = {};
    for (const r of rows) { const k = key(r.setup); m[k] = (m[k] || 0) + (r.win ? 1 : 0); }
    return Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => k + v).join(' ');
  };
  console.log('  轮子能过几次：' + by(s => s[0]));
  console.log('  车身能过几次：' + by(s => s[1]));
  const fails = rows.filter(r => !r.win);
  if (fails.length) {
    const hist = {};
    for (const r of fails) { const k = Math.floor(r.x / 10) * 10; hist[k] = (hist[k] || 0) + 1; }
    console.log('  失败时停在：' + Object.entries(hist).map(([k, v]) => k + 'm×' + v).join(' '));
  }
}

if (require.main === module) {
  const a = process.argv[2], script = process.argv[3];
  if (a === 'all') for (let i = 0; i < LEVELS.length; i++) { level(i, null, true); level(i, 'auto', true); }
  else level(+a, script);
}
