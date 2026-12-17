// 打包测试：npm run build 打出 game.js，放进假的 wx（@napi-rs/canvas 的真画布）里跑，看打包后的游戏能不能启动、一帧帧跑下去。
//   npx tsx tools/bundle-test.js               先打包再测，截图放 shots/
//   npx tsx tools/bundle-test.js --no-build    直接测现有的 game.js
// 测什么：
//   1. 跑 120 帧（加载 → 标题页）不抛异常，每帧都接着调 requestAnimationFrame，屏幕上画出了东西
//   2. 再点「闯关」、第一关、（跳过新手引导）、「出发」，每点一下画面都换了（选关、备车、比赛），比赛里跑 5 秒物理不出错
// 按钮的位置用 tools/ui-test.js 的 harness 从源码版的游戏里量（同样的屏幕尺寸，布局一样）。
// 假的 wx 也借 harness 的（图片、字体、文件系统），只把屏幕画布、触摸、存档换成这里自己的。出错会抛异常，退出码非 0。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');
const { createCanvas } = require('@napi-rs/canvas');
const { harness, preload } = require('./ui-test.js');

const root = path.join(__dirname, '..');
const W = 375, H = 812, DPR = 2;

function check(cond, msg) {
  if (!cond) throw new Error('检查失败：' + msg);
  console.log('  ✓ ' + msg);
}

// 抽样比较两张截图：有多少比例的像素不一样
function diff(a, b) {
  let n = 0, d = 0;
  for (let i = 0; i < a.length; i += 4 * 37) {
    n++;
    if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) d++;
  }
  return d / n;
}

async function main() {
  const args = process.argv.slice(2);
  const out = args.find(a => !a.startsWith('--')) || 'shots';
  if (!args.includes('--no-build')) execSync('npm run build', { cwd: root, stdio: 'inherit' });
  const file = path.join(root, 'game.js');
  check(fs.existsSync(file), '有 game.js');

  // 从源码版量按钮位置；顺带让 harness 装好假的 wx、解码好图片
  await preload();
  const T = harness({ W, H, dpr: DPR, out });
  T.toScene('title', 2000);
  const rStart = T.L().start;
  T.tap(rStart, '闯关'); T.toScene('levels');
  const rLv0 = T.L().lv0;
  T.tap(rLv0, '第一关'); T.toScene('setup');
  const tut = T.S().tut, rSkip = tut && tut.ui && tut.ui.skip;   // 第一关有新手引导，先跳过
  if (rSkip) T.tap(rSkip, '跳过引导');
  const rGo = T.L().go;
  check(!!rStart && !!rLv0 && !!rGo, '量到「闯关」、第一关、「出发」的位置' + (rSkip ? '（还有「跳过引导」）' : ''));

  // 打包版用的假 wx：图片、字体、文件系统用 harness 的，屏幕画布、触摸、存档、动画帧用自己的
  const hw = global.wx;
  const screen = createCanvas(W * DPR, H * DPR), ctx = screen.getContext('2d');
  const touch = {}, store = {}, raf = [];
  let screenMade = false;
  global.wx = Object.assign({}, hw, {
    getWindowInfo: () => ({ windowWidth: W, windowHeight: H, pixelRatio: DPR, safeArea: { top: 44, bottom: H - 34 } }),
    createCanvas: () => {
      if (!screenMade) { screenMade = true; return { getContext: () => ctx, set width(v) {}, set height(v) {} }; }
      return createCanvas(1, 1);
    },
    onTouchStart: f => { touch.start = f; }, onTouchMove: f => { touch.move = f; },
    onTouchEnd: f => { touch.end = f; }, onTouchCancel: f => { touch.cancel = f; },
    onHide: f => { touch.hide = f; }, onShow: f => { touch.show = f; },
    getStorageSync: k => (k in store ? store[k] : ''), setStorageSync: (k, v) => { store[k] = JSON.parse(JSON.stringify(v)); },
  });
  global.requestAnimationFrame = f => { raf.push(f); return raf.length; };

  // 游戏循环按 Date.now() 算每帧过了多久：换成一个每帧走 1/60 秒的钟
  const realNow = Date.now;
  let clock = realNow();
  Date.now = () => clock;
  let frames = 0;
  const step = n => {
    for (let i = 0; i < n; i++) {
      const f = raf.shift();
      if (!f || raf.length) throw new Error('第 ' + frames + ' 帧：游戏循环没有正好排一帧（排了 ' + (raf.length + (f ? 1 : 0)) + ' 个）');
      clock += 1000 / 60;
      f();
      frames++;
    }
  };
  const pixels = () => ctx.getImageData(0, 0, W * DPR, H * DPR).data;
  const tap = r => {
    const x = r.x + r.w / 2, y = r.y + r.h / 2, e = { changedTouches: [{ identifier: 1, clientX: x, clientY: y }] };
    touch.start(e); touch.end(e);
  };

  try {
    console.log('== 载入 game.js（' + (fs.statSync(file).size / 1024).toFixed(0) + ' KB）');
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
    check(raf.length === 1 && !!touch.start, '启动：排了第一帧，接上了触摸');

    step(120);
    const title = pixels();
    const colors = new Set();
    for (let i = 0; i < title.length; i += 4 * 97) colors.add(title[i] << 16 | title[i + 1] << 8 | title[i + 2]);
    check(colors.size > 20, '跑了 120 帧，画面上有东西（抽样 ' + colors.size + ' 种颜色）');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'bundle-01-title.png'), screen.toBuffer('image/png'));

    tap(rStart); step(60);
    const levels = pixels();
    check(diff(title, levels) > 0.05, '点「闯关」，画面换了（选关）');
    fs.writeFileSync(path.join(out, 'bundle-02-levels.png'), screen.toBuffer('image/png'));

    tap(rLv0); step(120);
    const setup = pixels();
    check(diff(levels, setup) > 0.05, '点第一关，画面换了（备车）');
    fs.writeFileSync(path.join(out, 'bundle-03-setup.png'), screen.toBuffer('image/png'));
    if (rSkip) { tap(rSkip); step(30); }
    tap(rGo); step(300);
    check(diff(setup, pixels()) > 0.05, '点「出发」，画面换了（比赛），跑了 5 秒');
    fs.writeFileSync(path.join(out, 'bundle-04-play.png'), screen.toBuffer('image/png'));
    check(frames === 600 + (rSkip ? 30 : 0), '一共跑了 ' + frames + ' 帧，没有异常');
  } finally {
    Date.now = realNow;
  }
  console.log('全部通过，截图在 ' + path.resolve(out));
}

main().catch(e => {
  console.error(e.stack || e);
  process.exit(1);
});
