// 暂停菜单和设置页的界面测试（复用 ui-test.js 的 harness）：
//   node tools/ui-test-pause.js             截图放 shots/，812 和 667 两种屏幕高度
//   node tools/ui-test-pause.js shots 667   只跑一种高度
// 流程：比赛中暂停 → 截图 → 继续；暂停 → 重来；切后台自动暂停；重画画到一半切后台；暂停里的开关；暂停 → 改车 / 选关；
// 设置页开关存档、重置引导、返回。
const path = require('path');
const { harness, useTestLevel: useTest, HAND } = require('./ui-test.js');

// 测试关开局装好一辆默认的车（造车页直接能出发）
function useTestLevel() {
  useTest();
  require('../js/core/levels.js')[0].start = { rear: 'circle', body: 'box', front: 'circle' };
}

// 标题 → 选关 → 第一关造车 → 出发
function toPlay(T) {
  if (T.scene() !== 'title') T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.tap(T.L().start, '开始'); T.toScene('levels');
  T.tap(T.L().lv0, '第一关'); T.toScene('setup');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
}

function pauseFlow(H, out) {
  console.log('== 暂停 · 屏幕高度 ' + H);
  const T = harness({ H, out });
  useTestLevel();
  const save = () => T.store.ccc_progress_v1 || {};
  const s = () => T.S().session;
  const menu = () => T.S().menu;
  toPlay(T);
  T.step(90);

  // 暂停 → 比赛停住 → 继续
  T.tap(T.L().pause, '暂停按钮');
  T.expect(T.S().paused, '点暂停按钮打开暂停菜单');
  const t0 = s().time, x0 = s().phys.x();
  T.step(90);
  T.expect(s().time === t0 && s().phys.x() === x0, '暂停时比赛不动');
  T.expect(T.G.audio.debug().ducked || !T.G.audio.debug().ready, '暂停时音乐压小');
  T.shot('p01-pause');
  T.tap({ x: 4, y: T.H - 4, w: 1, h: 1 }, '菜单外面');
  T.expect(T.S().paused, '点菜单外面不会关掉暂停');
  T.tap(menu().L.resume, '继续');
  T.expect(!T.S().paused, '点继续关掉菜单');
  T.step(30);
  T.expect(s().time > t0, '继续以后比赛接着跑');

  // 暂停 → 重来
  T.step(60);
  const old = s();
  T.tap(T.L().pause, '暂停按钮');
  T.tap(menu().L.retry, '重来');
  T.expect(T.scene() === 'play' && s() !== old && s().time < 0.5 && !T.S().paused, '重来：新开一局，菜单关掉');
  T.expect(!T.G.audio.debug().ducked, '重来以后音乐恢复音量');

  // 切后台自动暂停
  T.step(60);
  T.hide();
  T.expect(T.S().paused, '切到后台自动暂停');
  const t1 = s().time;
  T.step(30);
  T.expect(s().time === t1, '后台暂停时比赛不动');
  T.tap(menu().L.resume, '继续');
  T.expect(!T.S().paused, '回来点继续');

  // 重画画到一半切后台：回来以后画板还能用
  T.tap(T.L().items.swap, '重画'); T.step(20);
  T.expect(!!s().swap, '打开重画');
  const pad = T.L().pad;
  T.touch('start', pad.x + pad.w / 2, pad.y + pad.h / 3, 3);
  T.hide();
  T.expect(T.S().paused && T.S().pad.touchId == null && !T.S().pad.cur, '画到一半切后台：暂停，这一笔作废');
  T.step(12); T.shot('p02-pause-swap');
  T.tap(menu().L.resume, '继续');
  T.touch('end', pad.x + pad.w / 2, pad.y + pad.h / 3, 3);
  T.expect(s().items.swap === 1, '作废的一笔不扣道具');
  T.tap(T.L().stabs.rear, '后轮'); T.stroke(HAND.wheel);
  T.expect(Array.isArray(s().parts.rear.pts) && s().items.swap === 0, '继续以后还能画一笔换上');
  T.step(200);

  // 暂停里的音效、音乐开关
  T.tap(T.L().pause, '暂停按钮');
  T.tap(menu().L.sound, '音效开关');
  T.expect(save().settings.sound === false, '暂停里关音效，存档里记下');
  T.tap(menu().L.music, '音乐开关');
  T.expect(save().settings.music === false, '暂停里关音乐，存档里记下');
  T.step(10); T.shot('p03-pause-off');
  T.tap(menu().L.sound, '音效开关'); T.tap(menu().L.music, '音乐开关');
  T.expect(save().settings.sound === true && save().settings.music === true, '再点一次都打开');

  // 暂停 → 改车
  T.tap(menu().L.edit, '改车');
  T.expect(T.toScene('setup'), '改车：回到造车');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '再出发');
  T.expect(!T.S().paused, '重新进比赛时没有暂停');
  T.step(30);
  T.tap(T.L().pause, '暂停按钮');
  T.tap(menu().L.quit, '选关');
  T.expect(T.toScene('levels'), '选关：回到选关');

  // 比赛结束、等着进结算时不能暂停，切后台也不暂停
  T.tap(T.L().lv0, '第一关'); T.toScene('setup');
  T.tap(T.L().go, '出发'); T.toScene('play');
  s().giveUp(); T.step(1);
  T.tap(T.L().pause, '暂停按钮'); T.hide();
  T.expect(!T.S().paused, '比赛结束后不再打开暂停');
  T.expect(T.toScene('result'), '照常进入结算');
  return T;
}

function settingsFlow(H, out) {
  console.log('== 设置 · 屏幕高度 ' + H);
  const T = harness({ H, out });
  useTestLevel();
  const save = () => T.store.ccc_progress_v1 || {};
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.G.go('settings', { back: 'title' });
  T.expect(T.toScene('settings'), "G.go('settings', { back: 'title' }) 进入设置");
  T.shot('s01-settings');
  for (const k of ['sound', 'music', 'vibrate']) {
    T.tap(T.L()[k], k);
    T.expect(save().settings && save().settings[k] === false, '关掉' + k + '，存档里记下');
  }
  T.shot('s02-settings-off');
  const v0 = T.calls.vibrate;
  T.tap(T.L().vibrate, 'vibrate');
  T.expect(save().settings.vibrate === true && T.calls.vibrate > v0, '打开震动时震一下');
  T.tap(T.L().sound, 'sound'); T.tap(T.L().music, 'music');
  T.expect(save().settings.sound && save().settings.music, '音效、音乐再打开');
  T.G.state.data.tut.play = 1; T.G.state.data.tut.setup = 1; T.G.state.save();
  T.tap(T.L().tut, '重置新手引导');
  T.expect(Object.keys(save().tut).length === 0, '重置新手引导：存档里清空');
  T.step(10); T.shot('s03-settings-reset');
  T.tap(T.L().back, '返回');
  T.expect(T.toScene('title'), '返回来的地方（标题）');
  // 从别的场景进来，带参数回去
  T.G.go('settings', { back: 'setup', backArgs: { level: 0 } });
  T.toScene('settings');
  T.tap(T.L().back, '返回');
  T.expect(T.toScene('setup'), '返回来的地方（造车，带参数）');
  return T;
}

if (require.main === module) {
  const out = process.argv[2] || 'shots';
  const hs = process.argv[3] ? [+process.argv[3]] : [812, 667];
  try {
    for (const h of hs) { pauseFlow(h, out); settingsFlow(h, out); }
    console.log('全部通过，截图在 ' + path.resolve(out));
  } catch (e) {
    console.error(e.stack || e);
    process.exit(1);
  }
}

module.exports = { toPlay, pauseFlow, settingsFlow };
