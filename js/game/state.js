// 存档和设置：星数、每关上次用的字、写过的字、无尽和每日的最好成绩、声音震动开关
const LEVELS = require('../core/levels.js');

const SAVE_KEY = 'ccc_progress_v1';

function createState(P) {
  const d = Object.assign({
    stars: [],          // 每关最好星数
    picks: [],          // 每关上次开局的三个字
    chars: '',          // 写过（用上车）的字，去重
    best: {},           // 最好成绩：{ endless: 米, daily: { day, distance } }
    tut: {},            // 看过的新手引导
    settings: {},
  }, P.load(SAVE_KEY, null) || {});
  if (!Array.isArray(d.stars)) d.stars = [];
  if (!Array.isArray(d.picks)) d.picks = [];
  d.settings = Object.assign({ sound: true, music: true, vibrate: true }, d.settings);

  const S = {
    data: d,
    settings: d.settings,
    save() { P.save(SAVE_KEY, d); },
    unlocked: i => i === 0 || (d.stars[i - 1] || 0) > 0,
    hasNext: i => i >= 0 && i + 1 < LEVELS.length && S.unlocked(i + 1),
    stars: i => d.stars[i] || 0,
    totalStars: () => d.stars.reduce((a, b) => a + (b || 0), 0),
    recordStars(i, n) { if (n > (d.stars[i] || 0)) { d.stars[i] = n; S.save(); return true; } return false; },
    picksFor: (i, def) => Object.assign({}, def.start, d.picks[i] || {}),
    setPicks(i, p) { if (i >= 0) { d.picks[i] = Object.assign({}, p); S.save(); } },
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
