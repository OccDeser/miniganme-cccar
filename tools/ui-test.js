// 界面冒烟测试：用假的 wx 和真实画布（@napi-rs/canvas）把游戏流程点一遍，每步截图。
//   npm install                       第一次先装依赖
//   node tools/ui-test.js             跑默认流程，截图放 shots/，812 和 667 两种屏幕高度
//   node tools/ui-test.js shots 667   只跑一种高度
//   node tools/ui-test-modes.js       主菜单、章节选关、无尽之路、每日挑战、分享
// 也可以在自己的脚本里用 harness() 写别的流程：
//   const { harness } = require('./tools/ui-test.js');
//   const T = harness({ H: 812, out: 'shots' });
//   T.toScene('title'); T.tap(T.L().start); T.shot('my');
// 出错会抛异常，退出码非 0。
// @napi-rs/canvas 的图片是异步解码的，所以先 await preload() 把素材清单里的图都解码好，harness 里再同步取用。
const fs = require('fs');
const path = require('path');

const PRE = new Map();   // 包内路径 → 解码好的图
async function preload() {
  const { loadImage } = require('@napi-rs/canvas');
  const root = path.join(__dirname, '..');
  const dir = path.join(root, 'assets');
  for (const cat of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const lf = path.join(dir, cat, 'list.js');
    if (!fs.existsSync(lf)) continue;
    delete require.cache[require.resolve(lf)];
    const L = require(lf);
    for (const k in L.images || {}) {
      const p = L.images[k];
      if (PRE.has(p)) continue;
      try { PRE.set(p, await loadImage(fs.readFileSync(path.join(root, p)))); } catch (e) { /* 坏图当作加载失败 */ }
    }
  }
}

function harness(opt) {
  opt = opt || {};
  const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
  const root = path.join(__dirname, '..');
  const W = opt.W || 375, H = opt.H || 812, DPR = opt.dpr || 2;
  const out = opt.out || 'shots';
  fs.mkdirSync(out, { recursive: true });
  const canvas = createCanvas(W * DPR, H * DPR);
  const ctx = canvas.getContext('2d');
  const touchCb = {}, store = {}, calls = { vibrate: 0, share: [] };
  let screenMade = false;
  global.wx = {
    getWindowInfo: () => ({ windowWidth: W, windowHeight: H, pixelRatio: DPR, safeArea: H > 700 ? { top: 44, bottom: H - 34 } : { top: 20, bottom: H } }),
    // 第一次是屏幕画布，之后都是离屏画布
    createCanvas: () => {
      if (!screenMade) { screenMade = true; return { getContext: () => ctx, set width(v) {}, set height(v) {} }; }
      return createCanvas(1, 1);
    },
    // 图片同步载入（测试是同步跑的，等不到异步回调）：用 preload() 解码好的图画到一张画布上
    createImage: () => {
      const img = createCanvas(1, 1);
      Object.defineProperty(img, 'src', {
        set(p) {
          const pre = PRE.get(p);
          if (pre) { img.width = pre.width; img.height = pre.height; img.getContext('2d').drawImage(pre, 0, 0); }
          const cb = pre ? img.onload : img.onerror;
          img.onload = img.onerror = null;
          if (cb) cb();
        },
      });
      return img;
    },
    loadFont: file => {
      const fam = 'f_' + path.basename(file, path.extname(file)).replace(/\W/g, '_');
      try { return GlobalFonts.registerFromPath(path.join(root, file), fam) ? fam : null; } catch (e) { return null; }
    },
    onTouchStart: f => { touchCb.start = f; }, onTouchMove: f => { touchCb.move = f; },
    onTouchEnd: f => { touchCb.end = f; }, onTouchCancel: f => { touchCb.cancel = f; },
    showShareMenu() {}, onShareAppMessage() {}, onShareTimeline() {},
    shareAppMessage: o => calls.share.push(o),
    getFileSystemManager: () => ({ accessSync: p => fs.accessSync(path.join(root, p)) }),
    onHide: f => { touchCb.hide = f; }, onShow: f => { touchCb.show = f; },
    getStorageSync: k => (k in store ? store[k] : ''), setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
    vibrateShort: () => { calls.vibrate++; },
  };
  global.requestAnimationFrame = () => {};
  // 每次新建都重新加载游戏模块，免得几次测试之间共享状态
  for (const k of Object.keys(require.cache)) if (k.startsWith(path.join(root, 'js'))) delete require.cache[k];
  const { createPlatform } = require('../js/platform/wx.js');
  const { createGame } = require('../js/game/main.js');
  const glyphs = require('../js/core/glyphs.js');
  const game = createGame(createPlatform());
  const G = game.G;

  const T = {
    G, game, store, calls, W, H,
    scene: () => G.sceneName,
    S: () => G.scene,
    L: () => G.scene.L || {},
    step(n, dt) { for (let i = 0; i < (n || 1); i++) game.frame(dt || 1 / 60); },
    // 等到 cond() 为真，最多 maxFrames 帧
    until(cond, maxFrames) { let n = 0; while (!cond() && n++ < (maxFrames || 600)) T.step(1); return cond(); },
    touch(type, x, y, id) { touchCb[type]({ changedTouches: [{ identifier: id || 1, clientX: x, clientY: y }] }); },
    tap(b, label) {
      if (!b) throw new Error('要点的区域不存在：' + (label || '?') + '（场景 ' + G.sceneName + '）');
      const x = b.x + b.w / 2, y = b.y + b.h / 2;
      T.touch('start', x, y); T.touch('end', x, y); T.step(1);
      T.until(() => !G.isFading(), 60);
    },
    // 在当前场景的写字板上写一个标准字
    write(ch) {
      const box = T.L().pad;
      if (!box) throw new Error('当前场景没有写字板：' + G.sceneName);
      for (const st of glyphs.strokesOf(ch)) {
        const pts = st.map(([x, y]) => [box.x + 20 + x / 1024 * (box.w - 40), box.y + 20 + y / 1024 * (box.h - 40)]);
        T.touch('start', pts[0][0], pts[0][1], 2);
        for (const p of pts.slice(1)) T.touch('move', p[0], p[1], 2);
        T.touch('end', pts[pts.length - 1][0], pts[pts.length - 1][1], 2);
        T.step(2);
      }
      T.step(45);
    },
    shot(name) { const f = path.join(out, 'h' + H + '-' + name + '.png'); fs.writeFileSync(f, canvas.toBuffer('image/png')); return f; },
    hide() { if (touchCb.hide) touchCb.hide(); },
    // 走到某个场景（等淡入淡出结束）
    toScene(name, max) { const ok = T.until(() => G.sceneName === name, max || 600); T.step(12); return ok; },
    expect(cond, msg) { if (!cond) throw new Error('检查失败：' + msg + '（场景 ' + G.sceneName + '）'); console.log('  ✓ ' + msg); },
  };
  return T;
}

// 测试用的固定关卡：默认流程把它放在第一关的位置，关卡怎么改都不影响界面测试。
// 开局带一个换字，路上有一个球，「山」车身 + 「飞」前轮能跑到终点。没有 teach，不触发新手引导。
const TEST_LEVEL = {
  name: '测试', tip: '界面测试用的关卡',
  start: { front: '十', rear: '十', body: '一' },
  items: { swap: 1 },
  targetTime: 40, targetRain: 30, timeLimit: 90,
  segments: [
    { t: 'flat', len: 14 },
    { t: 'slope', len: 12, rise: 2.5 },
    { t: 'flat', len: 8, rain: true, pickup: 'ball' },
    { t: 'flat', len: 10, rain: true },
    { t: 'slope', len: 12, rise: -2.5 },
    { t: 'pit', w: 2, d: 0.9 },
    { t: 'flat', len: 8 },
    { t: 'steps', n: 2, h: 0.6, w: 3 },
    { t: 'flat', len: 12 },
  ],
};
// 把第一关换成测试关（在 harness() 之后调用；改的是游戏正在用的那份关卡表）
function useTestLevel() {
  const L0 = require('../js/core/levels.js')[0];
  for (const k of Object.keys(L0)) if (!['chapter', 'index', 'id'].includes(k)) delete L0[k];
  Object.assign(L0, JSON.parse(JSON.stringify(TEST_LEVEL)));
}

// 默认流程：主菜单 → 闯关（章节选关，第一章第一关）→ 备车（写字、技能字表）→ 出发 → 换字 → 捡球用球 → 技能 → 结算 → 改字
// 无尽之路、每日挑战、选关翻页见 tools/ui-test-modes.js
function defaultFlow(H, out) {
  console.log('== 屏幕高度 ' + H);
  const T = harness({ H, out });
  useTestLevel();
  T.expect(T.toScene('title', 2000), '加载完进入标题');
  T.step(40); T.shot('01-title');
  T.tap(T.L().start, '闯关'); T.expect(T.toScene('levels'), '进入选关');
  T.expect(T.S().page === 0 && !!T.L().lv0, '翻到第一章，有第一关');
  T.shot('02-levels');
  T.tap(T.L().lv0, '第一关'); T.expect(T.toScene('setup'), '进入备车');
  T.shot('03-setup');
  T.tap(T.L().tabs.body, '车身'); T.write('山');
  T.expect(T.S().picks.body === '山', '车身写「山」');
  T.tap(T.L().tabs.front, '前轮'); T.write('飞');
  T.expect(T.S().picks.front === '飞', '前轮写「飞」');
  T.shot('04-setup-written');
  T.tap(T.L().skills, '技能字表'); T.expect(T.S().overlay === 'skills', '打开技能字表');
  T.shot('05-skills');
  T.tap({ x: 10, y: 10, w: 1, h: 1 }); T.expect(!T.S().overlay, '关闭技能字表');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
  T.step(150); T.shot('06-play');
  const s = () => T.S().session;
  T.tap(T.L().items.swap, '换字'); T.step(20);
  T.expect(!!s().swap, '打开换字');
  T.shot('07-swap-open');
  T.tap(T.L().stabs.rear, '后轮'); T.write('回');
  T.expect(s().parts.rear === '回' && s().items.swap === 0, '后轮换成「回」，扣一个换字');
  T.shot('08-swap-written');
  T.tap(T.L().cands[1], '第二个候选');
  T.expect(s().parts.rear !== '回' && s().items.swap === 0, '点候选纠正，不再扣道具');
  T.step(200); T.expect(!s().swap, '换字 2.5 秒后自动收起');
  T.until(() => s().items.ball > 0, 1500);
  T.expect(s().items.ball > 0, '捡到「球」');
  T.tap(T.L().items.ball, '球'); T.step(40);
  T.expect(s().effect() && s().effect().kind === 'ball', '套上球');
  T.shot('09-ball');
  T.until(() => !s().effect(), 600);
  s().items.skill = 1; T.step(1);
  T.tap(T.L().items.skill, '技能'); T.step(30);
  T.expect(s().effect() && s().effect().kind === 'fly', '激活「飞」的飞行');
  T.shot('10-fly');
  T.expect(T.toScene('result', 60 * 150), '到终点进入结算');
  T.step(60); T.shot('11-result');
  T.tap(T.L().edit, '改车'); T.expect(T.toScene('setup'), '回到备车');
  T.expect(T.S().picks.front === '飞' && T.S().picks.body === '山', '备车保留上次的字');
  T.expect((T.store.ccc_progress_v1.stars[0] || 0) > 0, '存了星数');
  return T;
}

if (require.main === module) {
  const out = process.argv[2] || 'shots';
  const hs = process.argv[3] ? [+process.argv[3]] : [812, 667];
  preload().then(() => {
    for (const h of hs) defaultFlow(h, out);
    console.log('全部通过，截图在 ' + path.resolve(out));
  }).catch(e => {
    console.error(e.stack || e);
    process.exit(1);
  });
}

module.exports = { harness, preload, defaultFlow, useTestLevel, TEST_LEVEL };
