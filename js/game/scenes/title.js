// 首页：试车场黎明的背景、logo、平台上一辆样车（带尺寸标注），下面「开始测试」（闯关，带进度）、
// 无尽之路和每日挑战两个按钮，最底下左边设置、右边图纸。
// 无尽和每日通过 1-3 后解锁；场景还没有时提示“即将开放”。
const LEVELS = require('../../core/levels.js');
const { COLOR, text } = require('../draw.js');
const { btn, bg, shade, logo, demoCar, dim, icon, drawToasts } = require('../ui.js');
const { MODE_NAME, newRun, dateLabel, today } = require('../modes.js');
const BRAND = require('../brand.js');

const clamp01 = v => Math.max(0, Math.min(1, v));

module.exports = function createTitle(G) {
  let t = 0;

  function layout() {
    const { W, H } = G, top = G.top(), btm = G.bottom();
    const tall = btm - top > 700, side = 20, gap = 12;
    const small = { h: 40, y: btm - (tall ? 16 : 12) - 40 };
    const modeH = tall ? 54 : 50, startH = tall ? 62 : 58;
    const my = small.y - (tall ? 22 : 16) - modeH;
    const sy = my - gap - startH;
    const cw = (W - side * 2 - gap) / 2;
    const deck = Math.round(sy - (tall ? 64 : 50));
    return {
      deck, logoY: top + (tall ? 92 : 64), tall,
      start: { x: side, y: sy, w: W - side * 2, h: startH },
      endless: { x: side, y: my, w: cw, h: modeH },
      daily: { x: side + cw + gap, y: my, w: cw, h: modeH },
      settings: { x: side, y: small.y, w: 108, h: small.h },
      book: { x: W - side - 108, y: small.y, w: 108, h: small.h },
      k: Math.min(W * 0.5 / 4.6, (deck - top - (tall ? 200 : 150)) / 2.5, 60),
      H,
    };
  }

  // 闯关进度：下一关（第一个没拿星的已解锁关；全过了就是最后一关）
  function nextLevel() {
    for (let i = 0; i < LEVELS.length; i++) if (G.state.unlocked(i) && !G.state.stars(i)) return i;
    for (let i = LEVELS.length - 1; i >= 0; i--) if (G.state.unlocked(i)) return i;
    return 0;
  }

  // 元素依次淡入、上移：i 是第几个
  function enterAnim(ctx, i, f) {
    const a = clamp01((t - 0.05 - i * 0.06) / 0.3);
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(0, (1 - a) * (1 - a) * 14);
    f();
    ctx.restore();
  }

  function openMode(mode) {
    G.sfx('tap');
    if (!G.state.modesUnlocked()) {
      const lv = G.state.unlockLevel();
      G.toast('通过 ' + (lv ? lv.id + '「' + lv.name + '」' : '前几关') + ' 后解锁');
      return;
    }
    G.go('setup', newRun(mode));
  }

  function openScene(name) {
    G.sfx('tap');
    if (G.scenes[name]) G.go(name, { from: 'title' });
    else G.toast('即将开放');
  }

  const S = {
    L: {},
    enter() {
      t = 0;
      G.audio.setMusic(true, 0.55);
      G.toasts.length = 0;
      G.P.share(BRAND.share.default);
    },
    update(dt) { t += dt; S.L = layout(); },
    draw() {
      const { ctx, W } = G;
      if (!S.L.start || S.L.H !== G.H) S.L = layout();
      const L = S.L;
      bg(G, 'menu', { deck: L.deck });
      shade(G, L.start.y - 30, G.H, 0.5);

      // logo 和宣传语
      enterAnim(ctx, 0, () => {
        const lg = logo(ctx, W / 2, L.logoY, Math.min(W * 0.8, 320), t);
        text(ctx, BRAND.slogan, W / 2, lg.bottom + (L.tall ? 34 : 26), L.tall ? 19 : 17, COLOR.text, 'center', false, 'title');
      });

      // 平台上的样车和尺寸标注
      enterAnim(ctx, 1, () => {
        const c = demoCar(ctx, L.deck - 1, W / 2, L.k);
        const dy = L.deck + 22;
        ctx.fillStyle = 'rgba(242,244,247,0.5)';
        ctx.fillRect(Math.round(c.x0), L.deck + 4, 1, dy - L.deck + 2); ctx.fillRect(Math.round(c.x1), L.deck + 4, 1, dy - L.deck + 2);
        dim(ctx, c.x0, dy, c.x1, dy, c.w.toFixed(1) + ' m', { ext: 0 });
        const vx = Math.min(W - 40, c.x1 + 26);
        ctx.fillRect(Math.round(c.x1 - 6), Math.round(c.y0), Math.round(vx - c.x1 + 12), 1);
        dim(ctx, vx, c.y0, vx, L.deck, c.h.toFixed(1) + ' m', { ext: 0 });
      });

      enterAnim(ctx, 2, () => {
        const i = nextLevel(), lv = LEVELS[i], done = G.state.stars(i) > 0;
        const sub = (done ? '全部通过 · ' : '下一项 ' + lv.id + ' ' + lv.name + ' · ') + '★ ' + G.state.totalStars() + '/' + LEVELS.length * 3;
        btn(G, L.start, i === 0 && !done ? '开始测试' : '继续测试', { kind: 'primary', size: L.tall ? 26 : 24, sub });
      });
      enterAnim(ctx, 3, () => { drawMode('endless', L.endless); drawMode('daily', L.daily); });
      enterAnim(ctx, 4, () => {
        btn(G, L.settings, '设置', { icon: 'settings', size: 15 });
        btn(G, L.book, '图纸', { icon: 'book', size: 15 });
      });
      drawToasts(G, L.start.y - 30);
    },
    tap(x, y) {
      const L = S.L, hit = (b) => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
      if (hit(L.settings)) openScene('settings');
      else if (hit(L.start)) { G.sfx('tap'); G.go('levels', { level: nextLevel() }); }
      else if (hit(L.endless)) openMode('endless');
      else if (hit(L.daily)) openMode('daily');
      else if (hit(L.book)) openScene('collection');
    },
  };

  // 无尽之路 / 每日挑战：没解锁时带锁、写解锁条件；解锁了写最好成绩或日期
  function drawMode(mode, b) {
    const open = G.state.modesUnlocked(), day = today();
    let sub;
    if (!open) { const lv = G.state.unlockLevel(); sub = '通过 ' + (lv ? lv.id : '前几关') + ' 解锁'; }
    else if (mode === 'endless') { const d = G.state.best('endless'); sub = d ? '最远 ' + d + ' m' : '能跑多远跑多远'; }
    else { const d = G.state.best('daily', day); sub = dateLabel(day) + (d ? ' · 最好 ' + d + ' m' : ' · 人人同一条路'); }
    btn(G, b, MODE_NAME[mode], { icon: open ? mode : 'lock', iconColor: open ? COLOR.accent : COLOR.sub, size: 17, sub, color: open ? COLOR.text : COLOR.sub });
  }

  return S;
};
