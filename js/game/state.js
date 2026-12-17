// 存档和设置：星数、每关最好用时、每关上次开局的车、图纸（存下来的车）、无尽和每日的最好成绩、看过的引导、声音震动开关。
// 零件都是零件说明：预设名（'circle'）或一笔画 { pts }（见 parts.js）。
// 旧存档（v1，写字的玩法）读进来时迁移：去掉写过的字，开局的车里不是零件说明的（字）去掉，引导从头再看；星数、用时、成绩、设置不动。
const LEVELS = require('../core/levels.js');
const { ROLES, validPart, normSetup, designKey } = require('./parts.js');

const SAVE_KEY = 'ccc_progress_v1';   // 存档的键名不变（v 字段记版本）
const VERSION = 2;
const MAX_DESIGNS = 40;               // 图纸最多存几张（每张几 KB；微信一个键最多 1 MB）
// 无尽之路和每日挑战在通过这一关后解锁；关卡表里没有这一关时，用第三关
const MODES_UNLOCK = '1-3';

// 开局的车里只留认得的零件；一个都不剩返回 null
function cleanPicks(p) {
  if (!p || typeof p !== 'object') return null;
  const o = {};
  let n = 0;
  for (const r of ROLES) if (validPart(p[r], r)) { o[r] = p[r]; n++; }
  return n ? o : null;
}

// v1 → v2：去掉写过的字（chars）；开局的车只留零件说明；引导换成画画的版本，从头再看
function migrate(d) {
  if (d.v >= VERSION) return false;
  delete d.chars;
  d.picks = d.picks.map(cleanPicks);
  for (const k of Object.keys(d.mpicks)) { const p = cleanPicks(d.mpicks[k]); if (p) d.mpicks[k] = p; else delete d.mpicks[k]; }
  d.tut = {};
  d.v = VERSION;
  return true;
}

function createState(P) {
  const loaded = P.load(SAVE_KEY, null);
  const old = loaded && typeof loaded === 'object' ? loaded : null;
  const d = Object.assign({
    v: VERSION,
    stars: [],          // 每关最好星数
    times: [],          // 每关通过时的最好用时（秒）
    picks: [],          // 每关上次开局的车 { rear, body, front }
    mpicks: {},         // 无尽、每日上次开局的车：{ endless: {...}, daily: {...} }
    designs: [],        // 图纸：{ id, name, rear, body, front, key, from, best: { 关卡号或模式名: { stars, time, distance } } }，新的在前
    seq: 0,             // 图纸编号
    best: {},           // 最好成绩：{ endless: 米, daily: { day, distance } }
    tut: {},            // 看过的新手引导
    settings: {},
  }, old || {});
  if (old && !old.v) d.v = 1;
  if (!Array.isArray(d.stars)) d.stars = [];
  if (!Array.isArray(d.picks)) d.picks = [];
  if (!Array.isArray(d.times)) d.times = [];
  if (!Array.isArray(d.designs)) d.designs = [];
  if (!d.mpicks || typeof d.mpicks !== 'object') d.mpicks = {};
  if (!d.best || typeof d.best !== 'object') d.best = {};
  if (!d.tut || typeof d.tut !== 'object') d.tut = {};
  d.settings = Object.assign({ sound: true, music: true, vibrate: true }, d.settings);
  d.designs = d.designs.filter(g => g && ROLES.every(r => validPart(g[r], r)));
  for (const g of d.designs) { if (!g.best || typeof g.best !== 'object') g.best = {}; g.key = designKey(g); }
  const migrated = migrate(d);

  // 开局的车存在哪：关卡序号存 picks，模式名（'endless' / 'daily'）存 mpicks
  const pickStore = k => (typeof k === 'string' ? d.mpicks : d.picks);
  const unlockAt = () => {
    const i = LEVELS.findIndex(lv => lv.id === MODES_UNLOCK);
    return i >= 0 ? i : Math.min(2, LEVELS.length - 1);
  };
  const pad2 = n => (n < 10 ? '0' : '') + n;

  const S = {
    data: d,
    settings: d.settings,
    migrated,
    save() { P.save(SAVE_KEY, d); },
    unlocked: i => i === 0 || (d.stars[i - 1] || 0) > 0,
    hasNext: i => i >= 0 && i + 1 < LEVELS.length && S.unlocked(i + 1),
    stars: i => d.stars[i] || 0,
    totalStars: () => d.stars.reduce((a, b) => a + (b || 0), 0),
    recordStars(i, n) { if (n > (d.stars[i] || 0)) { d.stars[i] = n; S.save(); return true; } return false; },
    // 通过时的最好用时（秒，没通过过是 0）；记一次，破纪录返回 true
    bestTime: i => d.times[i] || 0,
    recordTime(i, t) { if (t > 0 && (!d.times[i] || t < d.times[i])) { d.times[i] = Math.round(t * 10) / 10; S.save(); return true; } return false; },
    // 开局的车：关卡默认的车，盖上玩家上次用的。i：关卡序号，或模式名 'endless' / 'daily'。不认识的零件（旧关卡里的字）换成默认零件
    picksFor: (i, def) => normSetup(Object.assign({}, def.start, cleanPicks(pickStore(i)[i]) || {})),
    setPicks(i, p) { if (typeof i === 'string' || i >= 0) { pickStore(i)[i] = cleanPicks(p); S.save(); } },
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

    // ---- 图纸 ----
    designs: () => d.designs,
    maxDesigns: MAX_DESIGNS,
    // 这辆车存过没有（三个零件都一样）
    designOf: setup => { const k = designKey(setup); return d.designs.find(g => g.key === k) || null; },
    // 存一张图纸。返回 { design, fresh }：存过的不再存（fresh false）；满了返回 { full: true }；车没画完返回 { incomplete: true }
    saveDesign(setup, from) {
      if (!ROLES.every(r => validPart(setup && setup[r], r))) return { incomplete: true };
      const had = S.designOf(setup);
      if (had) return { design: had, fresh: false };
      if (d.designs.length >= MAX_DESIGNS) return { full: true };
      d.seq = (d.seq || 0) + 1;
      const g = { id: d.seq, name: '图纸 ' + pad2(d.seq), rear: setup.rear, body: setup.body, front: setup.front, key: designKey(setup), from: from || null, best: {} };
      d.designs.unshift(g);
      S.save();
      return { design: g, fresh: true };
    },
    deleteDesign(id) {
      const i = d.designs.findIndex(g => g.id === id);
      if (i < 0) return false;
      d.designs.splice(i, 1);
      S.save();
      return true;
    },
    // 跑完一趟：开局的车存过图纸，就把成绩记在图纸上。where：关卡号（如 '1-4'）或模式名。中途重画过的不记
    recordDesign(setup, where, r) {
      const g = S.designOf(setup);
      if (!g || !where || !r || r.changes > 0) return false;
      const b = g.best[where] || {};
      let better = false;
      if (r.endless) { if (r.distance > (b.distance || 0)) { b.distance = r.distance; better = true; } }
      else if (r.win) {
        if (r.stars > (b.stars || 0)) { b.stars = r.stars; better = true; }
        if (!b.time || r.time < b.time) { b.time = Math.round(r.time * 10) / 10; better = true; }
      }
      if (better) { g.best[where] = b; S.save(); }
      return better;
    },
  };
  if (migrated) S.save();
  return S;
}

module.exports = { createState, SAVE_KEY, VERSION };
