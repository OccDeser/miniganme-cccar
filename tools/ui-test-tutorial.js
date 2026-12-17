// 新手引导、比赛提示、字帖、技能字发现的界面测试（复用 ui-test.js 的 harness）。
//   node tools/ui-test-tutorial.js              截图放 shots/，812 和 667 两种屏幕高度
//   node tools/ui-test-tutorial.js shots 667    只跑一种高度
// 关卡用固定的测试关（加上 teach 字段），关卡怎么改都不影响这里。出错会抛异常，退出码非 0。
const path = require('path');
const { harness, useTestLevel, TEST_LEVEL } = require('./ui-test.js');

// 讲道具的测试关：开局带三种道具，前面有水
const ITEMS_LEVEL = {
  name: '测试道具', tip: '界面测试用的关卡', teach: 'items',
  start: { front: '十', rear: '十', body: '一' },
  items: { swap: 1, ball: 1, skill: 1 },
  targetTime: 60, targetRain: 30, timeLimit: 120,
  segments: [
    { t: 'flat', len: 14 },
    { t: 'water', w: 20, d: 2.2 },
    { t: 'flat', len: 12 },
  ],
};

function useLevels() {
  useTestLevel();
  const LEVELS = require('../js/core/levels.js');
  LEVELS[0].teach = 'basics';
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
  const tut = () => T.S().tut.active;
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.expect(!T.G.state.data.chars && Object.keys(T.G.state.data.tut).length === 0, '存档是空的');
  T.G.go('setup', { level: 0 }); T.expect(T.toScene('setup'), '进入 1-1 备车');
  T.expect(tut() && tut().name === 'basics' && tut().i === 0, '引导开始：认识三个部位');
  checkHole(T, [T.L().preview, T.L().tabs.rear, T.L().tabs.front], '第 1 步');
  T.shot('t01-intro');
  T.tap(T.S().tut.ui.ok, '知道了'); T.expect(tut().i === 1, '点「知道了」进入下一步');
  checkHole(T, T.L().tabs.body, '第 2 步');
  T.shot('t02-body');
  T.tap(T.L().go, '出发（高亮区外）');
  T.expect(T.scene() === 'setup' && tut().i === 1, '高亮区外的「出发」点了没反应');
  T.tap(T.L().tabs.rear, '后轮（高亮区外）');
  T.expect(T.S().selected === 'front', '高亮区外的「后轮」点了没反应');
  T.tap(T.L().tabs.body, '车身'); T.expect(tut().i === 2 && T.S().selected === 'body', '选中车身，进入写字');
  T.step(5);
  checkHole(T, T.L().pad, '第 3 步');
  T.shot('t03-write');
  T.write('口');
  T.expect(tut().i === 2 && T.S().picks.body === '口', '写成别的字（「口」）：还停在这一步');
  T.expect(T.S().tut.ui.skip.y + T.S().tut.ui.skip.h <= T.L().cands[0].y, '有了候选字，面板让开候选字');
  T.shot('t03b-miss');
  T.write('山');
  T.expect(T.S().picks.body === '山', '照着写出「山」');
  T.expect(tut().i === 3, '写出「山」进入下一步');
  checkHole(T, T.L().preview, '第 4 步');
  T.shot('t04-rain');
  T.tap(T.S().tut.ui.ok, '知道了'); T.expect(tut().i === 4, '进入「出发」');
  checkHole(T, T.L().go, '第 5 步');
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
  T.until(() => { if (hint()) keys.add(hint().key); return keys.has('box') && keys.has('rain') && keys.has('swap'); }, 60 * 40);
  T.expect(keys.has('box') && keys.has('rain') && keys.has('swap'), '依次提示了道具箱、雨、换字（' + Array.from(keys).join('、') + '）');
  const seen = T.store.ccc_progress_v1.tut;
  T.expect(seen.h_box && seen.h_rain && seen.h_swap, '提示记进存档');
  T.expect(T.until(() => s().items.ball > 0, 60 * 30), '捡到「球」');
  T.expect(T.until(() => hint() && hint().key === 'ball', 60 * 3), '捡到以后提示「球」能用了');
  T.step(15); T.shot('t07-hint-ball');
  T.tap(T.L().items.ball, '球'); T.step(5);
  T.expect(!hint(), '用了球，提示收起');

  // 回备车，写一个没给出的技能字：盖章庆祝、技能字表点亮
  T.G.go('setup', { level: 0 }); T.expect(T.toScene('setup'), '回到备车');
  T.expect(!T.S().tut.active, '看过的引导不再出现');
  T.tap(T.L().tabs.front, '前轮'); T.write('鹰');
  T.expect(T.S().picks.front === '鹰', '前轮写「鹰」');
  T.expect(T.S().tut.cele && T.S().tut.cele.ch === '鹰', '第一次写出技能字「鹰」：庆祝');
  T.expect(T.G.state.data.chars.indexOf('鹰') >= 0, '「鹰」记进字帖');
  T.shot('t08-discover');
  T.step(200);
  T.expect(!T.S().tut.cele, '庆祝提示自己收起');
  T.tap(T.L().tabs.rear, '后轮'); T.write('鹰');
  T.expect(!T.S().tut.cele, '再写一次「鹰」不再庆祝');
  T.tap(T.L().skills, '技能字表'); T.expect(T.S().overlay === 'skills', '打开技能字表');
  const fly = T.S().skillTable().find(r => r.k === 'fly').cells;
  const st = ch => fly.find(c => c.ch === ch).st;
  T.expect(st('鹰') === 'lit', '技能字表里「鹰」点亮');
  T.expect(st('飞') === 'shown' && st('鹏') === 'hidden', '没写过的：前两个直接给出，其余是空格');
  T.shot('t09-skills');
  T.tap({ x: 10, y: 10, w: 1, h: 1 }); T.expect(!T.S().overlay, '关闭技能字表');

  // 字帖
  T.G.go('collection', { back: 'setup', backArgs: { level: 0 } }); T.expect(T.toScene('collection'), '进入字帖');
  const cells = () => T.L().cells.map(c => c.ch).join('');
  T.expect(['山', '十', '鹰'].every(c => cells().indexOf(c) >= 0), '字帖里有写过的字：' + cells());
  T.shot('t10-collection');
  T.tap(T.L().cells.find(c => c.ch === '鹰'), '「鹰」');
  T.expect(T.S().detail && T.S().detail.ch === '鹰' && T.S().detail.k === 'fly', '点「鹰」看大字和技能');
  T.shot('t11-detail');
  T.tap({ x: 10, y: 10, w: 1, h: 1 }); T.expect(!T.S().detail, '关闭大字');
  // 字多了能滑动
  const glyphs = require('../js/core/glyphs.js');
  T.G.state.addChars(Array.from({ length: 150 }, (_, i) => glyphs.char(i * 37)));
  T.G.go('collection', { back: 'setup', backArgs: { level: 0 } }); T.step(30);
  T.expect(T.S().maxScroll > 0, '字多了可以滑动');
  const a = T.L().area, x = a.x + a.w / 2;
  T.touch('start', x, a.y + a.h - 40, 3);
  for (let i = 1; i <= 10; i++) { T.touch('move', x, a.y + a.h - 40 - i * 30, 3); T.step(1); }
  T.touch('end', x, a.y + a.h - 340, 3);
  T.expect(T.S().scroll > 250 && !T.S().detail, '往上拖，字帖往下滚（' + T.S().scroll.toFixed(0) + '），没误点开大字');
  const s1 = T.S().scroll; T.step(20);
  T.expect(T.S().scroll > s1, '松手后还会再滑一段');
  T.step(60); T.shot('t12-scrolled');
  T.tap(T.L().back, '返回'); T.expect(T.toScene('setup'), '返回到进来的地方');
  return T;
}

function itemsFlow(H, out) {
  console.log('== 屏幕高度 ' + H + '：讲道具的关');
  const T = harness({ H, out });
  useLevels();
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.G.state.data.tut.basics = 1;
  T.G.go('setup', { level: 1 }); T.expect(T.toScene('setup'), '进入讲道具的关');
  T.expect(!T.S().tut.active, '备车页没有引导');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
  const tut = () => T.S().tut.active, s = () => T.S().session;
  T.expect(T.until(() => tut(), 120) && tut().name === 'items', '比赛开始不久出现道具引导');
  const t0 = s().time; T.step(60);
  T.expect(s().time === t0, '引导时比赛暂停');
  checkHole(T, ['swap', 'ball', 'skill'].map(k => T.L().items[k]), '道具一览');
  T.shot('i01-items');
  T.tap(T.S().tut.ui.ok, '知道了'); T.expect(tut().i === 1, '进入「换字」');
  checkHole(T, T.L().items.swap, '换字');
  T.shot('i02-swap');
  T.tap(T.L().items.ball, '球（高亮区外）'); T.expect(!s().effect() && s().items.ball === 1, '高亮区外的「球」点了没反应');
  T.tap(T.L().items.swap, '换字'); T.step(20);
  T.expect(!!s().swap && tut().i === 2, '打开换字，进入选部位');
  checkHole(T, ['rear', 'body', 'front'].map(r => T.L().stabs[r]), '选部位');
  T.shot('i03-role');
  T.tap(T.L().stabs.body, '车身'); T.expect(s().swap.role === 'body' && tut().i === 3, '选车身，进入写字');
  checkHole(T, T.L().pad, '写字');
  T.shot('i04-write');
  T.write('口');
  T.expect(s().parts.body === '口' && s().items.swap === 0 && tut().i === 4, '车身换成「口」，进入纠正');
  checkHole(T, T.L().cands, '候选纠正');
  T.shot('i05-cands');
  T.tap(T.L().cands[1], '第二个候选');
  T.expect(s().parts.body !== '口' && s().items.swap === 0 && tut().i === 5, '点候选纠正，不再扣道具');
  checkHole(T, T.L().done, '完成');
  T.shot('i06-done');
  T.tap(T.L().done, '完成');
  T.expect(!s().swap && !tut(), '点「完成」，引导结束');
  const seen = T.store.ccc_progress_v1.tut;
  T.expect(seen.items === 1 && seen.h_swap === 1, '存档记下看过 items 引导');
  const t1 = s().time; T.step(30);
  T.expect(s().time > t1, '比赛恢复');
  T.expect(T.until(() => T.S().tut.hint && T.S().tut.hint.key === 'water', 60 * 20), '第一次遇到水：提示');
  T.step(20); T.shot('i07-hint-water');
  T.expect(!!T.store.ccc_progress_v1.tut.h_water, '水的提示记进存档');

  // 再进一次同一关：引导不再出现
  T.G.go('play', { level: 1, picks: { front: '十', rear: '十', body: '一' } }); T.toScene('play');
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
  T.tap(T.L().tabs.rear, '后轮'); T.expect(T.S().selected === 'rear', '跳过后正常操作');
  return T;
}

if (require.main === module) {
  const out = process.argv[2] || 'shots';
  const hs = process.argv[3] ? [+process.argv[3]] : [812, 667];
  try {
    for (const h of hs) { tutorialFlow(h, out); itemsFlow(h, out); skipFlow(h, out); }
    console.log('全部通过，截图在 ' + path.resolve(out));
  } catch (e) {
    console.error(e.stack || e);
    process.exit(1);
  }
}

module.exports = { tutorialFlow, itemsFlow, skipFlow, ITEMS_LEVEL, TEST_LEVEL };
