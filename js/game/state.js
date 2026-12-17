// 存档和设置：星数、每关最好用时、每关上次用的零件、用过的零件、无尽和每日的最好成绩、声音震动开关
const LEVELS = require('../core/levels.js');

const SAVE_KEY = 'ccc_progress_v1';
// 无尽之路和每日挑战在通过这一关后解锁；关卡表里没有这一关时，用第三关
const MODES_UNLOCK = '1-3';

function createState(P) {
  const d = Object.assign({
    stars: [],          // 每关最好星数
    times: [],          // 每关通过时的最好用时（秒）
    picks: [],          // 每关上次开局的三个字
    mpicks: {},         // 无尽、每日上次开局的三个字：{ endless: {...}, daily: {...} }
    chars: '',          // 写过（用上车）的字，去重
    best: {},           // 最好成绩：{ endless: 米, daily: { day, distance } }
    tut: {},            // 看过的新手引导
    settings: {},
  }, P.load(SAVE_KEY, null) || {});
  if (!Array.isArray(d.stars)) d.stars = [];
  if (!Array.isArray(d.picks)) d.picks = [];
  if (!Array.isArray(d.times)) d.times = [];
  if (!d.mpicks || typeof d.mpicks !== 'object') d.mpicks = {};
  if (!d.best || typeof d.best !== 'object') d.best = {};
  d.settings = Object.assign({ sound: true, music: true, vibrate: true }, d.settings);
  // 开局的字存在哪：关卡序号存 picks，模式名（'endless' / 'daily'）存 mpicks
  const pickStore = k => (typeof k === 'string' ? d.mpicks : d.picks);
  const unlockAt = () => {
    const i = LEVELS.findIndex(lv => lv.id === MODES_UNLOCK);
    return i >= 0 ? i : Math.min(2, LEVELS.length - 1);
  };

  const S = {
    data: d,
    settings: d.settings,
    save() { P.save(SAVE_KEY, d); },
    unlocked: i => i === 0 || (d.stars[i - 1] || 0) > 0,
    hasNext: i => i >= 0 && i + 1 < LEVELS.length && S.unlocked(i + 1),
    stars: i => d.stars[i] || 0,
    totalStars: () => d.stars.reduce((a, b) => a + (b || 0), 0),
    recordStars(i, n) { if (n > (d.stars[i] || 0)) { d.stars[i] = n; S.save(); return true; } return false; },
    // 通过时的最好用时（秒，没通过过是 0）；记一次，破纪录返回 true
    bestTime: i => d.times[i] || 0,
    recordTime(i, t) { if (t > 0 && (!d.times[i] || t < d.times[i])) { d.times[i] = Math.round(t * 10) / 10; S.save(); return true; } return false; },
    // i：关卡序号，或模式名 'endless' / 'daily'
    picksFor: (i, def) => Object.assign({}, def.start, pickStore(i)[i] || {}),
    setPicks(i, p) { if (typeof i === 'string' || i >= 0) { pickStore(i)[i] = Object.assign({}, p); S.save(); } },
    // 无尽之路、每日挑战解锁了没有；没解锁时 unlockLevel() 是要通过的那一关
    modesUnlocked: () => (d.stars[unlockAt()] || 0) > 0,
    unlockLevel: () => LEVELS[unlockAt()],
    // 最好成绩（米）。mode：'endless' | 'daily'；每日挑战只算 day 这一天的（day 如 20261217）
    best(mode, day) {
      if (mode === 'daily') { const b = d.best.daily; return b && b.day === day ? b.distance : 0; }
      return d.best.endless || 0;
    },
    // 记一次成绩，破纪录返回 true
    recordBest(mode, dist, day) {
      if (!(dist > S.best(mode, day))) return false;
      if (mode === 'daily') d.best.daily = { day, distance: dist };
      else d.best.endless = dist;
      S.save();
      return true;
    },
    // 记下用过的字；返回新写的字
    addChars(list) {
      const fresh = [];
      for (const c of list) if (c && d.chars.indexOf(c) < 0) { d.chars += c; fresh.push(c); }
      if (fresh.length) S.save();
      return fresh;
    },
  };
  return S;
}

module.exports = { createState, SAVE_KEY };
