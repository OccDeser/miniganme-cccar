// 比赛中的暂停菜单：盖在比赛画面上。继续 / 重来 / 改车 / 选关，外加音效、音乐两个开关。
// 打开时比赛停住（play.js 不调 session.update），背景音乐压小；切到后台时自动打开。
// 用法（play.js）：
//   const menu = createPause(G, { session: () => session, pad, retry() {}, edit() {}, quit() {} });
//   enter 里 menu.reset()；update 开头 if (menu.update(dt)) return;
//   tap 开头 if (menu.tap(x, y)) return;   点暂停按钮、切后台 menu.show()；draw 最后 menu.draw()
// 无尽模式（session.def.endless）里“改车”换成“结束”：直接结算（session.giveUp）。
const { COLOR, text, hit } = require('./draw.js');
const { btn, panel, heading, mono, icon, overlay, levelTitle, row, rule, toggle, fit } = require('./ui.js');

const FADE_IN = 0.15;   // 打开时淡入（秒）

function createPause(G, opt) {
  let open = false, leaving = false, t = 0;

  function layout() {
    const { W, H } = G, w = Math.min(W - 40, 330), h = 292;
    const box = { x: Math.round((W - w) / 2), y: Math.round(Math.max(G.top() + 16, (H - h) / 2 - 24)), w, h };
    const x = box.x + 20, iw = w - 40;
    const r3 = row(3, x, box.y + 166, iw, 46, 8), r2 = row(2, x, box.y + 226, iw, 44, 8);
    return {
      box, resume: { x, y: box.y + 100, w: iw, h: 54 },
      retry: r3[0], edit: r3[1], quit: r3[2], sound: r2[0], music: r2[1],
    };
  }

  // 离开比赛：菜单保持打开（淡出时比赛也不动），音乐恢复音量；去备车、选关时换成菜单的音乐
  function leave(fn, musicStyle) {
    G.sfx('tap');
    leaving = true;
    G.audio.duck(false);
    if (musicStyle) G.audio.setMusic(true, musicStyle);
    fn();
  }

  function flip(key) {
    const st = G.state.settings;
    st[key] = !st[key];
    G.state.save();
    G.audio.refresh();
    G.sfx('tap');   // 刚关掉音效时这一下自然没声音
  }

  // 开关一格：图标 + 名字 + 右边的开关，整格都能点
  function switchRow(ctx, b, name, ic, on) {
    panel(ctx, b, { fill: 'rgba(255,255,255,0.03)' });
    icon(ctx, ic, b.x + 20, b.y + b.h / 2, 18, { color: on ? COLOR.text : COLOR.faint });
    text(ctx, name, b.x + 36, b.y + b.h / 2, 14, on ? COLOR.text : COLOR.sub, 'left');
    toggle(ctx, { x: b.x + b.w - 56, y: b.y + (b.h - 24) / 2, w: 46, h: 24 }, on);
  }

  const M = {
    L: {},
    get open() { return open; },
    // 打开；比赛已经结束（在等结算）时不开，返回 false
    show() {
      const s = opt.session();
      if (open || !s || s.state !== 'play') return false;
      open = true; leaving = false; t = 0;
      // 画到一半的笔画作废：暂停时触摸不交给画板，松手事件会丢
      if (opt.pad) { opt.pad.cur = null; opt.pad.touchId = null; }
      G.audio.duck(true);
      M.L = layout();
      return true;
    },
    hide() { if (open && !leaving) { open = false; G.audio.duck(false); } },
    reset() { open = false; leaving = false; G.audio.duck(false); },
    // 返回 true 表示比赛停着
    update(dt) { if (open) { t += dt; M.L = layout(); } return open; },
    // 菜单开着时吃掉所有点击
    tap(x, y) {
      if (!open) return false;
      if (leaving) return true;
      const L = M.L, s = opt.session();
      if (hit(L.resume, x, y)) { G.sfx('tap'); M.hide(); }
      else if (hit(L.retry, x, y)) leave(opt.retry);
      else if (hit(L.edit, x, y)) {
        if (s.def.endless) { G.sfx('tap'); M.hide(); s.giveUp(); } else leave(opt.edit, 'menu');
      } else if (hit(L.quit, x, y)) leave(opt.quit, 'menu');
      else if (hit(L.sound, x, y)) flip('sound');
      else if (hit(L.music, x, y)) flip('music');
      return true;
    },
    draw() {
      if (!open) return;
      const ctx = G.ctx, L = M.L.box ? M.L : (M.L = layout()), b = L.box, s = opt.session(), st = G.state.settings;
      const a = Math.min(1, t / FADE_IN), endless = !!s.def.endless;
      ctx.save();
      ctx.globalAlpha = a;
      overlay(G, 0.55);
      panel(ctx, b, { kind: 'solid', ticks: true });
      // 标题行：暂停 + 右边小号英文
      const x0 = b.x + 24, x1 = b.x + b.w - 24;
      heading(ctx, '暂停', x0, b.y + 42, 28, COLOR.text, 'left');
      mono(ctx, 'PAUSED', x1, b.y + 44, 12, COLOR.faint, 'right');
      // 关卡名（左）和这一趟的数据（右）：闯关是用时，无尽是距离
      const stat = endless ? Math.floor(Math.max(0, s.phys.x())) + ' m' : s.time.toFixed(1) + ' s';
      const sw = mono(ctx, stat, x1, b.y + 74, 15, COLOR.text, 'right');
      icon(ctx, endless ? 'flag' : 'clock', x1 - sw - 12, b.y + 74, 14, { color: COLOR.sub });
      const name = levelTitle(s.def);
      text(ctx, name, x0, b.y + 74, fit(ctx, name, 13, x1 - sw - 30 - x0), COLOR.sub, 'left');
      rule(ctx, x0, x1, b.y + 89);
      btn(G, L.resume, '继续', { kind: 'primary', icon: 'play', size: 22 });
      btn(G, L.retry, '重来', { icon: 'retry', size: 15 });
      if (endless) btn(G, L.edit, '结束', { icon: 'flag', size: 15 });
      else btn(G, L.edit, '改车', { icon: 'edit', size: 15 });
      btn(G, L.quit, '选关', { icon: 'back', size: 15 });
      switchRow(ctx, L.sound, '音效', 'sound', st.sound);
      switchRow(ctx, L.music, '音乐', 'music', st.music);
      ctx.restore();
    },
  };
  return M;
}

module.exports = { createPause };
