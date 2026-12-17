// 三种玩法：闯关（level）、无尽之路（endless）、每日挑战（daily）。
// 备车、比赛、结算之间传的参数有两种写法，这里统一解开：
//   闯关       { level: 关卡序号 }
//   无尽/每日  { def: 关卡定义, mode: 'endless' | 'daily' }   每日挑战的 def.day 是日期数字（如 20261217）
const LEVELS = require('../core/levels.js');
const { makeEndless, makeDaily, today } = require('../core/endless.js');
const BRAND = require('./brand.js');

const MODE_NAME = { endless: '无尽之路', daily: '每日挑战' };

// 开一局：无尽之路每次换一条路（“再来”还是同一条），每日挑战同一天所有人同一条路
function newRun(mode, now) {
  if (mode === 'daily') {
    const day = today(now), def = makeDaily(day);
    def.day = day;
    return { def, mode: 'daily' };
  }
  return { def: makeEndless(Math.floor(Math.random() * 1e9)), mode: 'endless' };
}

// 场景参数 → { def, mode, level, key }。key 是存开局字用的（关卡序号或模式名）
function runOf(args) {
  if (args.def) {
    const mode = args.mode === 'daily' ? 'daily' : 'endless';
    return { def: args.def, mode, level: -1, key: mode, endless: true };
  }
  return { def: LEVELS[args.level], mode: 'level', level: args.level, key: args.level, endless: false };
}

// 再进一次同一局用的参数（不带开局的字和比赛）
const again = run => (run.endless ? { def: run.def, mode: run.mode } : { level: run.level });

const dateLabel = day => +String(day).slice(4, 6) + '月' + +String(day).slice(6) + '日';

// 分享标题：开局三个字 + 成绩；每日挑战带日期
function shareTitle(run, result, picks) {
  const T = BRAND.share, chars = picks.rear + picks.body + picks.front;
  const v = { chars, dist: result.distance, time: result.time.toFixed(1) };
  let tpl;
  if (run.mode === 'daily') { tpl = T.daily || T.endless; v.date = dateLabel(run.def.day || today()); }
  else if (run.endless) tpl = T.endless;
  else { tpl = T.level; v.level = run.def.id + '「' + run.def.name + '」'; }
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m));
}

module.exports = { MODE_NAME, newRun, runOf, again, dateLabel, shareTitle, today };
