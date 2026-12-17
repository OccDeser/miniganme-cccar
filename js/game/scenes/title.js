// 主菜单：logo、闯关（主入口，显示进度）、无尽之路和每日挑战两张卡片、字帖，右上角设置。
// 无尽和每日通过 1-3 后解锁；字帖、设置场景还没有时提示“即将开放”。
const LEVELS = require('../../core/levels.js');
const { COLOR, text, font, hit } = require('../draw.js');
const { btn, bg, panel, heading, icon, logo, drawToasts } = require('../ui.js');
const { MODE_NAME, newRun, dateLabel, today } = require('../modes.js');
const BRAND = require('../brand.js');

const clamp01 = v => Math.max(0, Math.min(1, v));

module.exports = function createTitle(G) {
  let t = 0;

  function layout() {
    const { W } = G, top = G.top(), btm = G.bottom();
    const roomy = btm - top > 700, side = 20, gap = 12;
    const bookH = 44, cardH = roomy ? 116 : 104, campH = roomy ? 128 : 116;
    const book = { x: W / 2 - 78, y: btm - (roomy ? 24 : 18) - bookH, w: 156, h: bookH };
    const cy = book.y - (roomy ? 20 : 16) - cardH, cw = (W - side * 2 - gap) / 2;
    const start = { x: side, y: cy - gap - campH, w: W - side * 2, h: campH };
    return {
      settings: { x: W - 14 - 42, y: top + 8, w: 42, h: 42 },
      logoY: top + (start.y - top) * 0.45,
      start,
      go: { x: start.x + start.w - 16 - 116, y: start.y + start.h - 16 - 44, w: 116, h: 44 },
      endless: { x: side, y: cy, w: cw, h: cardH },
      daily: { x: side + cw + gap, y: cy, w: cw, h: cardH },
      book,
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
      if (!S.L.start) S.L = layout();
      const L = S.L;
      bg(G, 'title');
      btn(G, L.settings, '', { kind: 'ghost', icon: 'settings', size: 20, r: 21 });

      // logo 和宣传语
      enterAnim(ctx, 0, () => {
        const s = Math.min(W * 0.78 / BRAND.name.length / 1.05, 90);
        logo(ctx, W / 2, L.logoY, W * 0.78, t);
        text(ctx, BRAND.slogan, W / 2, L.logoY + s * 0.5 + 34, 16, COLOR.ink, 'center', false, 'title');
        text(ctx, '前轮、车身、后轮，车怎么跑看字形', W / 2, L.logoY + s * 0.5 + 60, 12, COLOR.inkSoft);
      });

      enterAnim(ctx, 1, drawCampaign);
      enterAnim(ctx, 2, () => drawMode('endless', L.endless));
      enterAnim(ctx, 3, () => drawMode('daily', L.daily));
      enterAnim(ctx, 4, () => btn(G, L.book, '字帖', { kind: 'paper', icon: 'book', size: 16 }));
      drawToasts(G, L.start.y - 26);
    },
    tap(x, y) {
      const L = S.L;
      if (hit(L.settings, x, y)) openScene('settings');
      else if (hit(L.start, x, y)) { G.sfx('tap'); G.go('levels', { level: nextLevel() }); }
      else if (hit(L.endless, x, y)) openMode('endless');
      else if (hit(L.daily, x, y)) openMode('daily');
      else if (hit(L.book, x, y)) openScene('collection');
    },
  };

  // 闯关卡片：章节、总星数、下一关
  function drawCampaign() {
    const { ctx } = G, b = S.L.start, i = nextLevel(), lv = LEVELS[i];
    const ch = LEVELS.CHAPTERS[lv.chapter], max = LEVELS.length * 3;
    panel(ctx, b, { kind: 'scroll' });
    heading(ctx, '闯关', b.x + 22, b.y + 36, b.h > 120 ? 28 : 26, COLOR.ink, 'left');
    // 右上：总星数
    const st = G.state.totalStars() + ' / ' + max;
    ctx.font = font(15, true);
    const tw = ctx.measureText(st).width;
    text(ctx, st, b.x + b.w - 20, b.y + 34, 15, COLOR.ink, 'right', true);
    icon(ctx, 'star', b.x + b.w - 20 - tw - 12, b.y + 33, 18, { color: COLOR.red });
    // 左下：章节、下一关；右下：按钮
    const done = G.state.stars(i) > 0;
    text(ctx, ch.name, b.x + 22, b.y + b.h - 50, 12, COLOR.inkSoft, 'left');
    text(ctx, done ? '全部通过，再刷几颗星？' : '下一关 ' + lv.id + ' ' + lv.name, b.x + 22, b.y + b.h - 29, 15, COLOR.ink, 'left', true);
    btn(G, S.L.go, i === 0 && !done ? '开始' : '继续', { kind: 'red', size: 18, bold: true, r: 22 });
  }

  // 无尽之路 / 每日挑战卡片
  function drawMode(mode, b) {
    const { ctx } = G, open = G.state.modesUnlocked();
    const down = open && G.press && hit(b, G.press.x, G.press.y);
    const y = b.y + (down ? 2 : 0), day = today();
    panel(ctx, { x: b.x, y, w: b.w, h: b.h }, { kind: open ? 'paper' : 'slot' });
    icon(ctx, mode, b.x + 27, y + 27, 22, { color: open ? COLOR.red : COLOR.inkSoft });
    if (!open) icon(ctx, 'lock', b.x + b.w - 22, y + 27, 18, { color: COLOR.inkSoft });
    else if (mode === 'daily') text(ctx, dateLabel(day), b.x + b.w - 14, y + 27, 12, COLOR.red, 'right', true);
    heading(ctx, MODE_NAME[mode], b.x + 16, y + b.h - 46, 19, open ? COLOR.ink : COLOR.inkSoft, 'left');
    let info;
    if (!open) { const lv = G.state.unlockLevel(); info = '通过 ' + (lv ? lv.id : '前几关') + ' 解锁'; }
    else if (mode === 'endless') { const d = G.state.best('endless'); info = d ? '最远 ' + d + ' 米' : '能跑多远跑多远'; }
    else { const d = G.state.best('daily', day); info = d ? '今天最好 ' + d + ' 米' : '今天的路，人人一样'; }
    text(ctx, info, b.x + 16, y + b.h - 20, 12, COLOR.inkSoft, 'left');
  }

  return S;
};
