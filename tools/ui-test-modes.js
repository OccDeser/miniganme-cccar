// 玩法模式的界面测试（复用 ui-test.js 的 harness）：
//   主菜单：无尽、每日没解锁时只提示；图纸、设置没有场景时提示“即将开放”
//   章节选关：翻页（箭头、圆点、横滑）、锁、星数、进来翻到下一关所在的章
//   无尽之路：主菜单 → 造车（画一辆车身拖地、走不动的车）→ 出发 → 卡住 10 秒自动结束 → 结算显示距离、新纪录 → 分享；再来一趟主动结束
//   每日挑战：主菜单 → 造车 → 出发 → 主动结束 → 结算 → 分享标题带日期
//   node tools/ui-test-modes.js              截图放 shots/，812 和 667 两种屏幕高度
//   node tools/ui-test-modes.js shots 667    只跑一种高度
const fs = require('fs');
const path = require('path');
const { harness } = require('./ui-test.js');
const SMALL_SCRAPER = [[-1.95, -0.66], [1.95, -0.66]];   // 比小圆轮还低的一根横梁：车身拖地，开不动

const SHARE_IMG = path.join(__dirname, '..', 'assets', 'ui', 'share.jpg');

// 无尽之路用的种子（路随便是哪条都行：车身拖地的车在哪都开不动）
const ENDLESS_SEED = 5;
// 快进：比赛里每帧走 0.1 秒（物理照常按固定步长算，只是少画几帧）
function fastUntil(T, cond, max) { let n = 0; while (!cond() && n++ < max) T.step(1, 0.1); T.until(() => !T.G.isFading(), 60); return cond(); }

function modesFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '（模式）');
  const T = harness({ H, out });
  const G = T.G, LEVELS = require('../js/core/levels.js');
  const { today } = require('../js/core/endless.js');
  const toast = re => G.toasts.some(t => re.test(t.s));
  const lastShare = () => T.calls.share[T.calls.share.length - 1];
  const checkImage = o => T.expect(!!o.imageUrl === fs.existsSync(SHARE_IMG), '分享图：' + (o.imageUrl ? '带上 ' + o.imageUrl : '文件还没有，不传'));
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.step(40);

  // ---- 主菜单 ----
  T.expect(!G.state.modesUnlocked(), '新存档无尽、每日没解锁');
  T.tap(T.L().endless, '无尽之路'); T.step(2);
  T.expect(T.scene() === 'title' && toast(/解锁/), '点锁着的无尽之路只提示解锁条件');
  T.shot('m01-title-locked');
  for (const [k, name] of [['book', 'collection'], ['settings', 'settings']]) {
    G.toasts.length = 0;
    T.tap(T.L()[k], k);
    if (G.scenes[name]) { T.expect(T.toScene(name), '进入' + name); G.go('title'); T.toScene('title'); }
    else T.expect(T.scene() === 'title' && toast(/即将开放/), k + '：场景还没有，提示即将开放');
  }

  // ---- 章节选关 ----
  T.tap(T.L().start, '闯关'); T.expect(T.toScene('levels'), '进入选关');
  T.expect(T.S().page === 0 && !!T.L().lv0, '新存档在第一章');
  const ch1 = LEVELS.findIndex(lv => lv.chapter === 1);
  T.tap(T.L().chapters[1], '第二章标签'); T.step(20);
  T.expect(T.S().page === 1 && !!T.L()['lv' + ch1], '点标签翻到第二章');
  T.tap(T.L()['lv' + ch1], '锁着的关'); T.step(2);
  T.expect(T.scene() === 'levels' && toast(/先通过/), '锁着的关点了只提示');
  T.shot('m02-levels-locked');
  T.touch('start', 300, 400); T.touch('move', 220, 402); T.touch('end', 140, 404); T.step(1);
  T.expect(T.S().page === 2 && T.scene() === 'levels', '向左滑翻到下一章（不算点击）');
  T.touch('start', 100, 400); T.touch('move', 180, 402); T.touch('end', 260, 404); T.step(20);
  T.expect(T.S().page === 1, '向右滑翻回上一章');
  T.tap(T.L().chapters[LEVELS.CHAPTERS.length - 1], '最后一章标签'); T.step(20);
  T.expect(T.S().page === LEVELS.CHAPTERS.length - 1, '点标签翻到最后一章（锁着的章也能看）');
  // 拿几颗星，通过解锁无尽的那一关
  const unlockAt = LEVELS.indexOf(G.state.unlockLevel());
  for (let i = 0; i <= unlockAt; i++) G.state.recordStars(i, 3 - (i % 3));
  T.tap(T.L().back, '返回'); T.expect(T.toScene('title'), '回到主菜单');
  T.step(40);
  T.expect(G.state.modesUnlocked(), '通过 ' + LEVELS[unlockAt].id + ' 后无尽、每日解锁');
  T.shot('m03-title-unlocked');
  T.tap(T.L().start, '闯关'); T.expect(T.toScene('levels'), '再进选关');
  const nx = Math.min(unlockAt + 1, LEVELS.length - 1);
  T.expect(T.S().page === LEVELS[nx].chapter && !!T.L()['lv' + nx], '进来翻到下一关所在的章');
  T.expect(G.state.unlocked(nx), '下一关解锁了');
  T.step(20); T.shot('m04-levels-progress');
  T.tap(T.L().chapters[Math.max(0, T.S().page - 1)], '上一章标签'); T.step(20); T.shot('m05-levels-prev');
  T.tap(T.L().back, '返回'); T.expect(T.toScene('title'), '回到主菜单');

  // ---- 无尽之路 ----
  T.step(40);
  // 无尽之路的路是随机的，这里定死一条（种子 ENDLESS_SEED）
  const rnd = Math.random; Math.random = () => (ENDLESS_SEED + 0.5) / 1e9;
  T.tap(T.L().endless, '无尽之路'); Math.random = rnd;
  T.expect(T.toScene('setup'), '进入造车');
  T.expect(T.S().mode === 'endless', '造车是无尽模式');
  T.expect(T.S().stats.full, '无尽之路开局有一辆默认的车');
  T.shot('m06-endless-setup');
  T.tap(T.L().chips.find(c => c.name === 'small'), '小圆轮（后轮）');
  T.tap(T.L().tabs.front, '前轮'); T.tap(T.L().chips.find(c => c.name === 'small'), '小圆轮（前轮）');
  T.tap(T.L().tabs.body, '车身'); T.stroke(SMALL_SCRAPER);
  T.expect(T.S().picks.rear === 'small' && T.S().picks.front === 'small' && Array.isArray(T.S().picks.body.pts) && T.S().stats.clearance < 0, '画一根比轮子还低的横梁当车身');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
  const s = () => T.S().session;
  T.expect(T.S().mode === 'endless' && s().def.endless, '比赛是无尽模式');
  T.step(240); T.shot('m07-endless-play');
  const sess = s();
  T.expect(fastUntil(T, () => T.scene() === 'result', 2400), '卡住 10 秒自动结束，进入结算');
  T.expect(sess.phys.car.stuckTime > 10 && sess.result.distance > 0, '结束时卡了 10 秒，跑了 ' + sess.result.distance + ' 米');
  T.step(30);
  T.expect(T.S().newBest && G.state.best('endless') === sess.result.distance, '第一趟就是新纪录，存了最远距离');
  T.shot('m08-endless-result');
  const n0 = T.calls.share.length;
  T.tap(T.L().share, '分享');
  T.expect(T.calls.share.length === n0 + 1 && lastShare().title.indexOf(sess.result.distance + ' 米') >= 0 && !/[{}]/.test(lastShare().title),
    '拉起转发，标题带距离：' + lastShare().title);
  checkImage(lastShare());
  // 再来一趟，同一条路；马上点返回 = 主动结束
  T.tap(T.L().retry, '再来'); T.expect(T.toScene('play'), '再来一趟');
  T.expect(s().def === sess.def, '还是同一条路');
  T.step(60);
  T.tap(T.L().pause, '暂停');
  T.tap(T.S().menu.L.edit, '结束这一趟（暂停菜单里“改车”换成了“结束”）');
  T.expect(T.toScene('result', 120), '主动结束进入结算');
  T.step(30);
  T.expect(!T.S().newBest && G.state.best('endless') === sess.result.distance, '没破纪录，最好成绩不变');
  T.shot('m09-endless-result-2');
  T.tap(T.L().menu, '主页'); T.expect(T.toScene('title'), '回到主菜单');
  T.step(40); T.shot('m10-title-best');

  // ---- 每日挑战 ----
  T.tap(T.L().daily, '每日挑战'); T.expect(T.toScene('setup'), '进入造车');
  T.expect(T.S().mode === 'daily', '造车是每日挑战');
  T.shot('m11-daily-setup');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
  T.expect(T.S().mode === 'daily' && s().def.day === today(), '比赛是今天的每日挑战');
  T.step(360); T.shot('m12-daily-play');
  const ds = s();
  T.tap(T.L().pause, '暂停'); T.tap(T.S().menu.L.edit, '结束'); T.expect(T.toScene('result', 120), '主动结束进入结算');
  T.step(30);
  const rec = T.store.ccc_progress_v1.best.daily;
  T.expect(rec && rec.day === today() && rec.distance === ds.result.distance, '存了今天的成绩 ' + ds.result.distance + ' 米');
  T.shot('m13-daily-result');
  T.tap(T.L().share, '分享');
  const m = String(today());
  T.expect(lastShare().title.indexOf(+m.slice(4, 6) + '月' + +m.slice(6) + '日') >= 0 && lastShare().title.indexOf(ds.result.distance + ' 米') >= 0,
    '每日挑战的分享标题带日期和距离：' + lastShare().title);
  checkImage(lastShare());
  T.tap(T.L().edit, '改车'); T.expect(T.toScene('setup'), '回到造车改车');
  T.expect(T.S().mode === 'daily', '还是每日挑战');
  T.tap(T.L().back, '主页'); T.expect(T.toScene('title'), '造车返回主菜单');
  return T;
}

// 关卡多了选关页放不放得下：每章补到 6 关、最后一章 9 关（复制本章第一关），重新摊平。返回每章关数
function padLevels() {
  const LEVELS = require('../js/core/levels.js'), CH = LEVELS.CHAPTERS;
  LEVELS.length = 0;
  return CH.map((c, ci) => {
    while (c.levels.length < (ci === CH.length - 1 ? 9 : 6)) c.levels.push(Object.assign({}, c.levels[0], { name: '加关' + (c.levels.length + 1) }));
    c.levels.forEach((lv, li) => { lv.chapter = ci; lv.index = li; lv.id = (ci + 1) + '-' + (li + 1); LEVELS.push(lv); });
    return c.levels.length;
  });
}

function manyLevelsFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '（关卡多的选关页）');
  const T = harness({ H, out });
  const G = T.G;
  const per = padLevels(), LEVELS = require('../js/core/levels.js');
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  for (let i = 0; i < 8; i++) G.state.recordStars(i, 1 + (i % 3));
  G.go('levels'); T.toScene('levels');
  T.expect(LEVELS.length >= 24 && T.S().page === LEVELS[8].chapter, LEVELS.length + ' 关，进来翻到下一关 ' + LEVELS[8].id + ' 所在的章');
  const cells = LEVELS.map((lv, i) => T.L()['lv' + i]).filter(Boolean);
  const bottom = G.bottom();
  T.expect(cells.length === per[T.S().page] && cells.every(b => b.y + b.h <= bottom && b.x >= 0 && b.x + b.w <= T.W), '本章 ' + cells.length + ' 关都在屏幕里，不出安全区');
  T.shot('m14-levels-many');
  T.tap(T.L().chapters[per.length - 1], '最后一章'); T.step(20);
  const last = LEVELS.map((lv, i) => T.L()['lv' + i]).filter(Boolean);
  T.expect(last.length === per[per.length - 1] && last.every(b => b.y + b.h <= G.bottom()), '最后一章 ' + last.length + ' 关也放得下');
  T.shot('m15-levels-many-last');
  T.step(1);
  G.go('title'); T.toScene('title'); T.step(40);
  T.shot('m16-title-many');
  return T;
}

if (require.main === module) {
  const out = process.argv[2] || 'shots';
  const hs = process.argv[3] ? [+process.argv[3]] : [812, 667];
  try {
    for (const h of hs) { modesFlow(h, out); manyLevelsFlow(h, out); }
    console.log('全部通过，截图在 ' + path.resolve(out));
  } catch (e) {
    console.error(e.stack || e);
    process.exit(1);
  }
}

module.exports = { modesFlow, manyLevelsFlow, padLevels };
