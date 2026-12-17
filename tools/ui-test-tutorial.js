// 新手引导、比赛提示、图纸、旧存档迁移的界面测试（复用 ui-test.js 的 harness）。
//   node tools/ui-test-tutorial.js              截图放 shots/，812 和 667 两种屏幕高度
//   node tools/ui-test-tutorial.js shots 667    只跑一种高度
// 关卡用固定的测试关（加上 teach 字段），关卡怎么改都不影响这里。出错会抛异常，退出码非 0。
const path = require('path');
const { harness, useTestLevel, TEST_LEVEL, HAND } = require('./ui-test.js');

const START = { rear: 'circle', body: 'box', front: 'circle' };
// 讲道具的测试关：开局带重画、球和一个气囊，前面有水
const ITEMS_LEVEL = {
  name: '测试道具', tip: '界面测试用的关卡', teach: 'items',
  start: START,
  items: { swap: 1, ball: 1 },
  gadgets: { float: 1 },
  targetTime: 60, targetRain: 30, timeLimit: 120,
  segments: [
    { t: 'flat', len: 14 },
    { t: 'water', w: 20, d: 2.2 },
    { t: 'flat', len: 12 },
  ],
};

// 第一关：测试关 + basics 引导，开局装好默认的车；第二关：讲道具的关
function useLevels() {
  useTestLevel();
  const LEVELS = require('../js/core/levels.js');
  LEVELS[0].teach = 'basics';
  LEVELS[0].start = Object.assign({}, START);
  const L1 = LEVELS[1];
  for (const k of Object.keys(L1)) if (!['chapter', 'index', 'id'].includes(k)) delete L1[k];
  Object.assign(L1, JSON.parse(JSON.stringify(ITEMS_LEVEL)));
}

// 高亮框（加 6 像素边）要把目标完整框住，而且说明面板不能盖住它
function checkHole(T, target, label) {
  const tut = T.S().tut, ui = tut.ui;
  const rs = [].concat(target).reduce((a, r) => a.concat(r || []), []).filter(Boolean);
  T.expect(rs.length > 0, label + '：目标存在');
  const top = Math.min(...rs.map(r => r.y)), btm = Math.max(...rs.map(r => r.y + r.h));
  T.expect(top >= 0 && btm <= T.H, label + '：目标在屏幕内');
  const skip = ui.skip;
  T.expect(!!skip, label + '：有「跳过引导」');
  // 面板（以跳过按钮代表其位置）在目标上方或下方，不重叠
  T.expect(skip.y + skip.h <= top || skip.y >= btm, label + '：说明面板不挡住高亮区');
}

function tutorialFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '：1-1 新手引导');
  const T = harness({ H, out });
  useLevels();
  const tut = () => T.S().tut.active, S = () => T.S();
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.expect(!('chars' in T.G.state.data) && Object.keys(T.G.state.data.tut).length === 0, '存档是空的');
  T.G.go('setup', { level: 0 }); T.expect(T.toScene('setup'), '进入 1-1 造车');
  T.expect(S().picks.rear === 'circle' && S().picks.body === 'box' && S().stats.full, '关卡默认的车已经装好');
  T.expect(tut() && tut().name === 'basics' && tut().i === 0, '引导开始：三笔造车');
  checkHole(T, [T.L().stage, T.L().tabs.rear, T.L().tabs.body, T.L().tabs.front], '第 1 步');
  T.shot('t01-intro');
  T.tap(T.S().tut.ui.ok, '知道了'); T.expect(tut().i === 1, '点「知道了」进入画后轮');
  checkHole(T, T.L().pad, '第 2 步');
  T.expect(!!S().tut.ghost() && S().pad.role !== 'body', '后轮画板上有照着画的淡线');
  T.shot('t02-wheel');
  T.tap(T.L().go, '出发（高亮区外）');
  T.expect(T.scene() === 'setup' && tut().i === 1, '高亮区外的「出发」点了没反应');
  const half = T.stroke(HAND.wheel, { upto: 0.5 });
  T.shot('t02b-wheel-drawing');
  half.finish();
  T.expect(Array.isArray(S().picks.rear.pts) && tut().i === 2, '画完后轮，进入选车身');
  checkHole(T, T.L().tabs.body, '第 3 步');
  T.tap(T.L().tabs.front, '前轮（高亮区外）');
  T.expect(S().selected === 'rear', '高亮区外的「前轮」点了没反应');
  T.tap(T.L().tabs.body, '车身'); T.expect(tut().i === 3 && S().selected === 'body', '选中车身，进入画车身');
  T.step(5);
  checkHole(T, T.L().pad, '第 4 步');
  T.shot('t03-body');
  T.stroke(HAND.cup);
  T.expect(Array.isArray(S().picks.body.pts) && tut().i === 4, '画完车身，进入数据单');
  checkHole(T, T.L().spec, '第 5 步');
  T.shot('t04-spec');
  T.tap(T.S().tut.ui.ok, '知道了'); T.expect(tut().i === 5, '进入「出发」');
  checkHole(T, T.L().go, '第 6 步');
  T.shot('t05-go');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
  T.expect(T.store.ccc_progress_v1.tut.basics === 1, '存档记下看过 basics 引导');
  T.expect(!T.S().tut.active, '比赛里没有挡操作的引导');

  // 比赛中的一次性提示
  const s = () => T.S().session, hint = () => T.S().tut.hint;
  T.expect(T.until(() => hint(), 60 * 30), '比赛中出现提示');
  const first = hint().key;
  T.step(20); T.shot('t06-hint-' + first);
  const keys = new Set([first]);
  // 每种提示出现时截一张；球的提示出现时马上用球，提示要收起
  const want = ['box', 'rain', 'swap', 'ball', 'gadget'];
  let ballGone = false;
  T.until(() => {
    const h = hint();
    if (h && !keys.has(h.key)) {
      keys.add(h.key);
      T.step(20); T.shot('t06-hint-' + h.key);
      if (h.key === 'ball') { T.tap(T.L().items.ball, '球'); T.step(5); ballGone = !hint() && s().effect() && s().effect().kind === 'ball'; }
    }
    return want.every(k => keys.has(k));
  }, 60 * 60);
  T.expect(want.every(k => keys.has(k)), '依次提示了道具箱、雨、重画、球、装置（' + Array.from(keys).join('、') + '）');
  const seen = T.store.ccc_progress_v1.tut;
  T.expect(seen.h_box && seen.h_rain && seen.h_swap && seen.h_ball && seen.h_gadget, '提示记进存档');
  T.expect(ballGone, '用了球，球的提示收起');

  // 回造车：引导不再出现，上次的车还在
  T.G.go('setup', { level: 0 }); T.expect(T.toScene('setup'), '回到造车');
  T.expect(!T.S().tut.active, '看过的引导不再出现');
  T.expect(Array.isArray(S().picks.rear.pts) && Array.isArray(S().picks.body.pts), '上次画的车还在');
  return T;
}

// 图纸：很多张时能滑；详情里删掉一张（点两下）
function designsFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '：图纸');
  const T = harness({ H, out });
  useLevels();
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  const st = T.G.state;
  let fresh = 0;
  for (let i = 0; i < 14; i++) {
    const k = 0.7 + i * 0.02, wheel = { pts: HAND.wheel.map(q => [+(q[0] * k).toFixed(2), +(q[1] * k).toFixed(2)]) };
    if (st.saveDesign({ rear: wheel, body: ['box', 'cup', 'hull', 'boat'][i % 4], front: i % 3 ? 'circle' : 'gear' }, '1-1').fresh) fresh++;
  }
  T.expect(fresh === 14 && st.designs().length === 14, '存了 14 张图纸');
  T.expect(st.designs()[0].name === '图纸 14', '新的在前，按编号起名');
  st.recordDesign(st.designs()[0], '1-1', { win: true, stars: 3, time: 21.46, changes: 0 });
  st.recordDesign(st.designs()[0], 'endless', { endless: true, distance: 312, changes: 0 });
  T.expect(st.designs()[0].best['1-1'].stars === 3 && st.designs()[0].best.endless.distance === 312, '成绩记在图纸上');
  T.expect(!st.recordDesign(st.designs()[1], '1-1', { win: true, stars: 3, time: 20, changes: 1 }), '中途重画过的不记');
  T.G.go('collection', { back: 'title' }); T.expect(T.toScene('collection'), '从主菜单进图纸');
  T.shot('d01-designs');
  T.expect(T.S().maxScroll > 0, '图纸多了可以滑动');
  const a = T.L().area, x = a.x + a.w / 2;
  T.touch('start', x, a.y + a.h - 40, 3);
  for (let i = 1; i <= 10; i++) { T.touch('move', x, a.y + a.h - 40 - i * 30, 3); T.step(1); }
  T.touch('end', x, a.y + a.h - 340, 3);
  T.expect(T.S().scroll > 250 && !T.S().detail, '往上拖，列表往下滚（' + T.S().scroll.toFixed(0) + '），没误点开详情');
  const s1 = T.S().scroll; T.step(20);
  T.expect(T.S().scroll > s1, '松手后还会再滑一段');
  T.step(60); T.shot('d02-scrolled');
  // 回到顶上，点第一张（有成绩的）
  T.G.go('collection', { back: 'title' }); T.step(30);
  const first = T.S().items[0];
  T.tap(T.L().cells[0], '第一张图纸'); T.expect(T.S().detail === first, '打开详情');
  T.expect(!T.S().D.use, '从主菜单进来没有「用这辆」');
  T.shot('d03-detail');
  T.tap(T.S().D.del, '删除'); T.expect(!!T.S().detail, '点一下删除先要确认');
  T.shot('d04-confirm');
  T.tap(T.S().D.del, '再点一次删除');
  T.expect(!T.S().detail && st.designs().length === 13 && st.designs().indexOf(first) < 0, '删掉了这张图纸');
  T.tap(T.L().cells[0], '第一张图纸'); T.tap({ x: 2, y: 2, w: 1, h: 1 }, '详情外面');
  T.expect(!T.S().detail, '点详情外面关掉');
  T.tap(T.L().back, '返回'); T.expect(T.toScene('title'), '返回主菜单');
  return T;
}

function itemsFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '：讲道具的关');
  const T = harness({ H, out });
  useLevels();
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.G.state.data.tut.basics = 1;
  T.G.go('setup', { level: 1 }); T.expect(T.toScene('setup'), '进入讲道具的关');
  T.expect(!T.S().tut.active, '造车页没有引导');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
  const tut = () => T.S().tut.active, s = () => T.S().session;
  T.expect(T.until(() => tut(), 120) && tut().name === 'items', '比赛开始不久出现道具引导');
  const t0 = s().time; T.step(60);
  T.expect(s().time === t0, '引导时比赛暂停');
  checkHole(T, ['swap', 'ball', 'float'].map(k => T.L().items[k]), '道具一览');
  T.shot('i01-items');
  T.tap(T.S().tut.ui.ok, '知道了'); T.expect(tut().i === 1, '进入「重画」');
  checkHole(T, T.L().items.swap, '重画');
  T.shot('i02-swap');
  T.tap(T.L().items.ball, '球（高亮区外）'); T.expect(!s().effect() && s().items.ball === 1, '高亮区外的「球」点了没反应');
  T.tap(T.L().items.swap, '重画'); T.step(20);
  T.expect(!!s().swap && tut().i === 2, '打开重画，进入选部位');
  checkHole(T, ['rear', 'body', 'front'].map(r => T.L().stabs[r]), '选部位');
  T.shot('i03-role');
  T.tap(T.L().stabs.body, '车身'); T.expect(s().swap.role === 'body' && tut().i === 3, '选车身，进入画车身');
  checkHole(T, T.L().pad, '画车身');
  T.shot('i04-draw');
  T.stroke(HAND.hull);
  T.expect(Array.isArray(s().parts.body.pts) && s().items.swap === 0 && tut().i === 4, '车身换成船身，进入再画一次 / 完成');
  checkHole(T, [T.L().pad, T.L().done], '再画 / 完成');
  T.shot('i05-again');
  const before = s().parts.body;
  T.stroke(HAND.cup);
  T.expect(s().parts.body !== before && s().items.swap === 0 && s().changes === 1 && tut().i === 4, '再画一次：换成槽，不再扣道具');
  T.tap(T.L().done, '完成');
  T.expect(!s().swap && !tut(), '点「完成」，引导结束');
  const seen = T.store.ccc_progress_v1.tut;
  T.expect(seen.items === 1 && seen.h_swap === 1, '存档记下看过 items 引导');
  const t1 = s().time; T.step(30);
  T.expect(s().time > t1, '比赛恢复');
  T.expect(T.until(() => T.S().tut.hint && T.S().tut.hint.key === 'water', 60 * 20), '第一次遇到水：提示');
  T.step(20); T.shot('i07-hint-water');
  T.expect(!!T.store.ccc_progress_v1.tut.h_water, '水的提示记进存档');
  // 气囊
  T.until(() => s().canUseGadget('float'), 60 * 5);
  T.tap(T.L().items.float, '气囊'); T.step(10);
  T.expect(s().gadgets.float === 0 && s().effect() && s().effect().kind === 'float', '用上气囊');
  T.step(20); T.shot('i08-float');

  // 再进一次同一关：引导不再出现
  T.G.go('play', { level: 1, picks: START }); T.toScene('play');
  T.step(120);
  T.expect(!tut(), '看过的道具引导不再出现');
  return T;
}

// 跳过引导
function skipFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '：跳过引导');
  const T = harness({ H, out });
  useLevels();
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.G.go('setup', { level: 0 }); T.toScene('setup');
  T.tap(T.S().tut.ui.ok, '知道了');
  T.tap(T.S().tut.ui.skip, '跳过引导');
  T.expect(!T.S().tut.active && T.store.ccc_progress_v1.tut.basics === 1, '跳过后引导结束，记进存档');
  T.tap(T.L().tabs.front, '前轮'); T.expect(T.S().selected === 'front', '跳过后正常操作');
  return T;
}

// 旧存档（写字的玩法）：去掉字，星数、用时、成绩、设置留着，引导从头看
function migrateFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '：旧存档迁移');
  const old = {
    stars: [3, 2], times: [24.1, 31.5], chars: '十一山飞鹰口',
    picks: [{ front: '飞', rear: '十', body: '山' }, { front: '十', rear: '十', body: 'box' }],
    mpicks: { endless: { front: '鹰', rear: '十', body: '舟' } },
    best: { endless: 230, daily: { day: 20261217, distance: 120 } },
    tut: { basics: 1, items: 1, h_box: 1 },
    settings: { sound: false, music: true, vibrate: false },
  };
  const T = harness({ H, out, store: { ccc_progress_v1: old } });
  useLevels();
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  const d = T.G.state.data, saved = T.store.ccc_progress_v1;
  T.expect(d.v === 2 && !('chars' in d) && !('chars' in saved), '迁移到 v2，去掉写过的字（也存回去了）');
  T.expect(d.stars[0] === 3 && d.stars[1] === 2 && d.times[0] === 24.1 && d.best.endless === 230, '星数、用时、成绩留着');
  T.expect(!d.settings.sound && !d.settings.vibrate, '设置留着');
  T.expect(d.picks[0] === null && d.picks[1] && d.picks[1].body === 'box' && !d.picks[1].front && !d.mpicks.endless, '开局的车只留零件');
  T.expect(Object.keys(d.tut).length === 0, '引导从头再看');
  T.expect(Array.isArray(d.designs) && d.designs.length === 0, '图纸是空的');
  T.G.go('setup', { level: 0 }); T.expect(T.toScene('setup'), '进入造车');
  T.expect(T.S().picks.rear === 'circle' && T.S().picks.body === 'box' && T.S().stats.full, '车是关卡默认的');
  T.G.go('setup', { level: 1 }); T.toScene('setup');
  T.expect(T.S().picks.body === 'box' && T.S().picks.front === 'circle', '第二关：留下的车身 + 默认的轮子');
  return T;
}

if (require.main === module) {
  const out = process.argv[2] || 'shots';
  const hs = process.argv[3] ? [+process.argv[3]] : [812, 667];
  try {
    for (const h of hs) { tutorialFlow(h, out); designsFlow(h, out); itemsFlow(h, out); skipFlow(h, out); migrateFlow(h, out); }
    console.log('全部通过，截图在 ' + path.resolve(out));
  } catch (e) {
    console.error(e.stack || e);
    process.exit(1);
  }
}

module.exports = { tutorialFlow, designsFlow, itemsFlow, skipFlow, migrateFlow, ITEMS_LEVEL, TEST_LEVEL };
