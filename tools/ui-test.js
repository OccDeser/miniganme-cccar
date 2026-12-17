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

// 折线按间距 step（米）插密
function dense(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}
// 测试用的手画零件（米）：有点歪的圆轮、开口朝上的槽、带齿的轮、船身
const TAU = Math.PI * 2;
const HAND = {
  wheel: Array.from({ length: 61 }, (_, i) => { const a = 1.9 - i / 60 * TAU, r = 0.72 * (1 + 0.04 * Math.sin(a * 3)); return [r * Math.cos(a), r * Math.sin(a)]; }),
  gear: Array.from({ length: 97 }, (_, i) => { const a = 1.2 - i / 96 * TAU, r = 0.66 + 0.18 * Math.max(0, Math.cos(a * 6)); return [r * Math.cos(a), r * Math.sin(a)]; }),
  cup: [[-1.75, 1.35], [-1.68, 0.2], [-1.6, -0.32], [0, -0.38], [1.62, -0.3], [1.7, 0.3], [1.76, 1.3]],
  hull: [[-1.9, 0.95], [-1.25, -0.4], [1.3, -0.38], [1.95, 0.9], [-1.9, 0.95]],
};

function harness(opt) {
  opt = opt || {};
  const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
  const root = path.join(__dirname, '..');
  const W = opt.W || 375, H = opt.H || 812, DPR = opt.dpr || 2;
  const out = opt.out || 'shots';
  fs.mkdirSync(out, { recursive: true });
  const canvas = createCanvas(W * DPR, H * DPR);
  const ctx = canvas.getContext('2d');
  // opt.store：开局时存档里已有的东西（测旧存档迁移用）
  const touchCb = {}, store = opt.store ? JSON.parse(JSON.stringify(opt.store)) : {}, calls = { vibrate: 0, share: [] };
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
    // 在当前场景的画板上画一笔：pts 是零件坐标（米，y 向上；轮子以轮轴为原点，车身以两轴中点为原点），按 3 厘米插密后
    // 换成屏幕坐标一点点拖过去。opt.upto（0–1）只画前面这么多、不松手，返回 { finish() } 接着画完（截“画到一半”用）
    stroke(pts, opt) {
      opt = opt || {};
      const pad = T.S().pad;
      if (!pad || !pad.rect) throw new Error('当前场景没有画板：' + G.sceneName);
      const P = dense(pts, 0.03).map(q => pad.toPx(q[0], q[1]));
      const n = opt.upto != null && opt.upto < 1 ? Math.max(2, Math.round(P.length * opt.upto)) : P.length;
      T.touch('start', P[0][0], P[0][1], 2);
      for (const q of P.slice(1, n)) T.touch('move', q[0], q[1], 2);
      const end = () => { const q = P[P.length - 1]; T.touch('end', q[0], q[1], 2); T.step(3); };
      if (n < P.length) {
        T.step(1);
        return { finish() { for (const q of P.slice(n)) T.touch('move', q[0], q[1], 2); end(); } };
      }
      end();
      return null;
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
// 开局三个零件都空着（从头画），带一个重画、一个弹跳；路上捡一个球、一个加力。没有 teach，不触发新手引导。
const TEST_LEVEL = {
  name: '测试', tip: '界面测试用的关卡',
  start: {},
  items: { swap: 1 },
  gadgets: { jump: 1 },
  targetTime: 40, targetRain: 30, timeLimit: 90,
  segments: [
    { t: 'flat', len: 14 },
    { t: 'slope', len: 12, rise: 2.5 },
    { t: 'flat', len: 8, rain: true, pickup: 'ball' },
    { t: 'flat', len: 10, rain: true },
    { t: 'slope', len: 12, rise: -2.5 },
    { t: 'pit', w: 2, d: 0.9 },
    { t: 'flat', len: 8, pickup: 'dash' },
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

const isStroke = v => !!v && Array.isArray(v.pts);

// 默认流程：主菜单 → 闯关（第一章第一关）→ 造车（空着的三个零件：画后轮、画车身、前轮点模板）→ 存图纸 → 图纸里选回来 →
// 出发 → 重画后轮（再画一次纠正）→ 捡球用球 → 弹跳 → 捡到加力 → 结算 → 存图纸 → 改车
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
  T.tap(T.L().lv0, '第一关'); T.expect(T.toScene('setup'), '进入造车');
  const S = () => T.S();
  T.expect(!S().picks.rear && !S().picks.body && !S().picks.front && !S().stats.full, '三个零件都空着，不能出发');
  T.shot('03-setup-empty');
  T.tap(T.L().go, '出发（没画完）');
  T.expect(T.scene() === 'setup', '没画完不能出发');
  // 后轮：一笔画个圈
  T.expect(S().selected === 'rear', '默认先画后轮');
  T.stroke(HAND.wheel);
  T.expect(isStroke(S().picks.rear) && !!S().stats.shapes.rear && S().stats.shapes.rear.closed, '后轮画成一个闭合的圈');
  // 车身：画到一半截图，再画完
  T.tap(T.L().tabs.body, '车身');
  T.expect(S().selected === 'body' && S().pad.role === 'body', '切到车身画板');
  const half = T.stroke(HAND.cup, { upto: 0.55 });
  T.expect(!!S().pad.cur && !S().picks.body, '画到一半，零件还没装上');
  T.shot('04-setup-drawing');
  half.finish();
  T.expect(isStroke(S().picks.body) && !S().stats.shapes.body.closed && S().stats.rain > 0, '车身是开口的槽，能接雨');
  // 前轮：点模板
  T.tap(T.L().tabs.front, '前轮');
  const chip = T.L().chips.find(c => c.name === 'circle');
  T.tap(chip, '圆轮模板');
  T.expect(S().picks.front === 'circle', '前轮点模板装上圆轮');
  T.expect(S().stats.full && S().stats.mass > 0 && !!S().stats.float, '三个零件齐了，数据单有质量和浮沉');
  T.shot('05-setup-complete');
  // 太短的一笔不要
  T.stroke([[0, 0], [0.2, 0.1]]);
  T.expect(S().picks.front === 'circle', '太短的一笔不换零件');
  // 存图纸、再存一次不重复
  T.tap(T.L().save, '存图纸');
  T.expect(T.G.state.designs().length === 1, '存进一张图纸');
  T.tap(T.L().save, '再存一次');
  T.expect(T.G.state.designs().length === 1, '同一辆车不重复存');
  const saved = JSON.stringify(S().picks);
  // 改一下前轮，再从图纸里选回来
  T.tap(T.L().chips.find(c => c.name === 'small'), '小圆轮模板');
  T.expect(S().picks.front === 'small', '前轮换成小圆轮');
  T.tap(T.L().designs, '图纸'); T.expect(T.toScene('collection'), '进入图纸');
  T.expect(T.S().items.length === 1, '图纸里有一辆车');
  T.shot('06-designs');
  T.tap(T.L().cells[0], '第一张图纸'); T.expect(!!T.S().detail, '打开图纸详情');
  T.shot('07-design-detail');
  T.tap(T.S().D.use, '用这辆');
  T.expect(T.toScene('setup'), '回到造车');
  T.expect(JSON.stringify(S().picks) === saved, '装上图纸里的车');
  T.tap(T.L().go, '出发'); T.expect(T.toScene('play'), '进入比赛');
  T.step(150); T.shot('08-play');
  const s = () => T.S().session;
  T.expect(!!T.L().items.swap && !!T.L().items.ball && !!T.L().items.jump, '道具：重画、球、弹跳');
  T.expect(isStroke(s().parts.rear) && s().parts.front === 'circle', '比赛用的是画的车');
  // 重画后轮
  T.tap(T.L().items.swap, '重画'); T.step(20);
  T.expect(!!s().swap && s().swap.role === 'body', '打开重画，默认车身');
  T.tap(T.L().stabs.rear, '后轮'); T.step(2);
  T.expect(s().swap.role === 'rear' && T.S().pad.role === 'rear', '换成重画后轮');
  T.shot('09-swap-open');
  const h2 = T.stroke(HAND.gear, { upto: 0.6 });
  T.shot('10-swap-drawing');
  h2.finish();
  T.expect(isStroke(s().parts.rear) && s().items.swap === 0 && s().changes === 1, '后轮换成齿轮，扣一个重画');
  T.step(6); T.shot('11-swap-applied');
  T.stroke(HAND.wheel.map(q => [q[0] * 0.85, q[1] * 0.85]));
  T.expect(s().items.swap === 0 && s().changes === 1, '再画一次是纠正，不再扣道具');
  T.tap(T.L().done, '完成');
  T.expect(!s().swap, '点完成收起画板');
  T.until(() => s().items.ball > 0, 1500);
  T.expect(s().items.ball > 0, '捡到「球」');
  T.tap(T.L().items.ball, '球'); T.step(40);
  T.expect(s().effect() && s().effect().kind === 'ball', '套上球');
  T.shot('12-ball');
  T.until(() => !s().effect(), 600);
  T.tap(T.L().items.jump, '弹跳'); T.step(10);
  T.expect(s().gadgets.jump === 0 && s().itemsUsed >= 3, '用掉弹跳');
  T.until(() => s().gadgets.dash > 0, 2400);
  T.expect(s().gadgets.dash > 0 && !!T.L().items.dash, '捡到「加力」，多一个按钮');
  T.expect(T.G.toasts.some(t => t.s.indexOf('加力') >= 0), '提示捡到加力');
  // 装置一多换成窄按钮
  for (const k of ['fly', 'float', 'grow']) s().gadgets[k] = 1;
  T.step(2);
  T.expect(T.L().compact && Object.keys(T.L().items).length === 7, '七个道具按钮，换成窄按钮');
  T.shot('13-play-gadgets');
  T.tap(T.L().tiles.body, '车身卡');
  T.expect(T.G.toasts.some(t => t.s.indexOf('车身：') === 0), '点部位卡看零件数据');
  T.expect(T.toScene('result', 60 * 150), '到终点进入结算');
  T.step(60); T.shot('14-result');
  T.tap(T.L().save, '结算存图纸');
  T.expect(T.G.state.designs().length === 2, '跑完的车（换过后轮）存成第二张图纸');
  T.tap(T.L().edit, '改车'); T.expect(T.toScene('setup'), '回到造车');
  T.expect(JSON.stringify(S().picks) === saved, '造车保留上次出发的车');
  T.expect((T.store.ccc_progress_v1.stars[0] || 0) > 0, '存了星数');
  T.expect(!('chars' in T.store.ccc_progress_v1), '存档里没有字');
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

module.exports = { harness, preload, defaultFlow, useTestLevel, TEST_LEVEL, HAND, dense };
