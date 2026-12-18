// 在一关里试几种开局 × 几种道具脚本，看能不能过、用时多少。
//   npx tsx tools/try.js 3-2 layout                          看这关每段地形从几米到几米、道具箱在哪
//   npx tsx tools/try.js 3-2 "circle/bar paddle/box" "" "10:ball,40:ball"
//       第二个参数是一串开局（预设名「后轮/车身/前轮」，空格分开），后面每个参数是一个道具脚本（空串 = 不用道具，格式见 sim.js）
const { LEVELS } = require('../js/core/session.js');
const { buildTerrain } = require('../js/core/terrain.js');
const { run } = require('./sim.js');

function levelIndex(a) { return /^\d+-\d+$/.test(a) ? LEVELS.findIndex(l => l.id === a) : +a; }

function layout(li) {
  const t = buildTerrain(LEVELS[li]);
  return t.features.map(f => f.label + ' ' + f.x0.toFixed(0) + (f.type === 'finish' ? '' : '-' + f.x1.toFixed(0))).join(' | ') +
    (t.pickups.length ? '\n道具箱：' + t.pickups.map(p => p.item + '@' + p.x.toFixed(0)).join(' ') : '');
}

function tryAll(li, setups, scripts) {
  const out = [];
  for (const st of setups) for (const sc of scripts) {
    const o = run(li, st, sc);
    out.push({ setup: st, script: sc, win: o.r.win, time: o.r.time, rain: o.r.rain, stars: o.r.stars, x: o.s.phys.x(), log: o.log });
  }
  return out;
}

if (require.main === module) {
  const li = levelIndex(process.argv[2]);
  const lv = LEVELS[li];
  if (process.argv[3] === 'layout' || process.argv.length < 4) { console.log(lv.id, lv.name, '\n' + layout(li)); return; }
  const setups = process.argv[3].split(/\s+/).filter(Boolean);
  const scripts = process.argv.length > 4 ? process.argv.slice(4) : [''];
  for (const r of tryAll(li, setups, scripts)) {
    console.log(r.setup, (r.script || '不用道具').padEnd(28), r.win ? '通关 ' + r.time.toFixed(0) + 's 雨' + r.rain + ' ' + r.stars + '星' : '失败@' + r.x.toFixed(0) + 'm', r.log.filter(l => l.includes('没用成')).join(' '));
  }
}
module.exports = { tryAll, layout, levelIndex };
