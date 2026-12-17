// 游戏框架：场景切换（带淡入淡出）、触摸分发、按钮按下反馈、声音、提示文字、存档。
// 每个场景在 scenes/ 下一个文件，接口：
//   enter(args)        进入场景
//   update(dt)         每帧更新（可选）
//   draw()             画
//   touch(type, t)     原始触摸，返回 true 表示自己处理了（可选，写字板用）
//   tap(x, y)          点了一下
//   L                  当前画面里可点的区域（测试用）
// 场景之间通过 G 共享：画布、尺寸、平台、识别器、声音、素材、存档、提示、切换场景。
// 画界面统一用 ui.js 的部件（按钮、面板、印章、图标、背景），别在场景里自己画花样，这样换素材只改一处。
const glyphs = require('../core/glyphs.js');
const { createRecognizer } = require('../core/recognizer.js');
const { createState } = require('./state.js');
const { createAudio } = require('./audio.js');
const { createAssets } = require('./assets.js');
const { COLOR, setInkCanvas } = require('./draw.js');
const ui = require('./ui.js');

const SCENES = {
  loading: require('./scenes/loading.js'),
  title: require('./scenes/title.js'),
  levels: require('./scenes/levels.js'),
  setup: require('./scenes/setup.js'),
  play: require('./scenes/play.js'),
  result: require('./scenes/result.js'),
  settings: require('./scenes/settings.js'),
  collection: require('./scenes/collection.js'),
};

const FADE = 0.16;   // 淡出、淡入各多少秒

function createGame(P) {
  const { ctx, W, H, dpr } = P;
  setInkCanvas(P.createOffscreen ? (w, h) => P.createOffscreen(w, h) : null, dpr);   // 毛笔字贴图缓存
  const state = createState(P);
  const G = {
    P, ctx, W, H, dpr,
    top: () => P.safeTop,
    bottom: () => H - (P.safeBottom || 0),
    rec: createRecognizer(glyphs),
    state,
    audio: createAudio(P, state.settings),
    assets: createAssets(P),   // 图片和字体，G.assets.img('ui/名字')
    toasts: [],
    press: null,          // 正按着的点（非写字的触摸），按钮画成按下的样子
    scenes: {},
    scene: null, sceneName: '',
    toast(s, dur) { G.toasts.push({ s, t: dur || 1.6 }); if (G.toasts.length > 3) G.toasts.shift(); },
    sfx(name, arg) { G.audio.play(name, arg); },
    vibrate(strong) { if (state.settings.vibrate) P.vibrate(strong); },
    // 切换场景；opt.fade 为 false 时直接切
    go(name, args, opt) {
      if (opt && opt.fade === false) { enter(name, args); return; }
      fade = { t: 0, name, args, switched: false };
    },
  };
  G.isFading = () => !!fade;
  ui.init(G);   // 界面部件要用素材和离屏画布
  for (const k in SCENES) G.scenes[k] = SCENES[k](G);

  let fade = null, unlocked = false;
  const downs = new Map();   // 触摸 id → 按下的位置（判断是点击还是拖动）

  function enter(name, args) {
    G.sceneName = name;
    G.scene = G.scenes[name];
    G.press = null;
    if (G.scene.enter) G.scene.enter(args || {});
  }
  enter('loading');

  P.onTouch((type, touches) => {
    if (!unlocked) { unlocked = true; G.audio.unlock(); }
    for (const t of touches) onTouch(type, t);
  });

  function onTouch(type, t) {
    if (fade) return;
    const sc = G.scene;
    if (sc.touch && sc.touch(type, t)) { downs.delete(t.id); return; }
    if (type === 'start') { downs.set(t.id, { x: t.x, y: t.y }); G.press = { x: t.x, y: t.y }; return; }
    const d = downs.get(t.id);
    if (!d) return;
    if (type === 'move') {
      if (Math.hypot(t.x - d.x, t.y - d.y) > 24) { downs.delete(t.id); G.press = null; }
      return;
    }
    downs.delete(t.id);
    G.press = null;
    if (sc.tap) sc.tap(t.x, t.y);
  }

  // 切到后台时让场景自己决定要不要暂停
  if (P.onHide) P.onHide(() => { if (G.scene && G.scene.pause) G.scene.pause(); });

  function frame(dt) {
    dt = Math.min(dt, 0.1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    G.audio.update();
    if (fade) {
      fade.t += dt;
      if (!fade.switched && fade.t >= FADE) { fade.switched = true; enter(fade.name, fade.args); }
    }
    const sc = G.scene;
    if (sc.update) sc.update(dt);
    G.toasts.forEach(t => { t.t -= dt; });
    G.toasts = G.toasts.filter(t => t.t > 0);
    sc.draw();
    if (fade) {
      const a = fade.switched ? 1 - (fade.t - FADE) / FADE : fade.t / FADE;
      ctx.fillStyle = COLOR.paper;
      ctx.globalAlpha = Math.max(0, Math.min(1, a));
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
      if (fade.t >= FADE * 2) fade = null;
    }
  }

  return { frame, G };
}

module.exports = { createGame };
