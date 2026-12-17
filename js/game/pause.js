// 比赛中的暂停菜单：盖在比赛画面上。继续 / 重来 / 改字 / 选关，外加音效、音乐两个开关。
// 打开时比赛停住（play.js 不调 session.update），背景音乐压小；切到后台时自动打开。
// 用法（play.js）：
//   const menu = createPause(G, { session: () => session, pad, retry() {}, edit() {}, quit() {} });
//   enter 里 menu.reset()；update 开头 if (menu.update(dt)) return;
//   tap 开头 if (menu.tap(x, y)) return;   点暂停按钮、切后台 menu.show()；draw 最后 menu.draw()
// 无尽模式（session.def.endless）里“改字”换成“结束”：直接结算（session.giveUp）。
const { COLOR, text, hit } = require('./draw.js');
const { btn, panel, heading, overlay, levelTitle, row } = require('./ui.js');

const FADE_IN = 0.15;   // 打开时淡入（秒）

function createPause(G, opt) {
  let open = false, leaving = false, t = 0;

  function layout() {
    const { W, H } = G, w = Math.min(W - 40, 330), h = 290;
    const box = { x: Math.round((W - w) / 2), y: Math.round(Math.max(G.top() + 16, (H - h) / 2 - 24)), w, h };
    const x = box.x + 18, iw = w - 36;
    const r3 = row(3, x, box.y + 166, iw, 46, 10), r2 = row(2, x, box.y + 230, iw, 40, 10);
    return {
      box, resume: { x, y: box.y + 98, w: iw, h: 54 },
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

  function toggle(key) {
    const st = G.state.settings;
    st[key] = !st[key];
    G.state.save();
    G.audio.refresh();
    G.sfx('tap');   // 刚关掉音效时这一下自然没声音
  }

  const M = {
    L: {},
    get open() { return open; },
    // 打开；比赛已经结束（在等结算）时不开，返回 false
    show() {
      const s = opt.session();
      if (open || !s || s.state !== 'play') return false;
      open = true; leaving = false; t = 0;
      // 写到一半的笔画作废：暂停时触摸不交给写字板，松手事件会丢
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
      else if (hit(L.sound, x, y)) toggle('sound');
      else if (hit(L.music, x, y)) toggle('music');
      return true;
    },
    draw() {
      if (!open) return;
      const ctx = G.ctx, L = M.L.box ? M.L : (M.L = layout()), b = L.box, s = opt.session(), st = G.state.settings;
      const a = Math.min(1, t / FADE_IN);
      ctx.save();
      ctx.globalAlpha = a;
      overlay(G, 0.5);
      panel(ctx, b, { kind: 'scroll' });
      heading(ctx, '暂停', G.W / 2, b.y + 42, 30);
      text(ctx, levelTitle(s.def) + ' · ' + s.time.toFixed(1) + ' 秒 · 接雨 ' + s.rain.caught(), G.W / 2, b.y + 76, 13, COLOR.inkSoft);
      btn(G, L.resume, '继续', { kind: 'red', icon: 'play', size: 20, bold: true });
      btn(G, L.retry, '重来', { kind: 'paper', icon: 'retry', size: 16 });
      if (s.def.endless) btn(G, L.edit, '结束', { kind: 'paper', icon: 'flag', size: 16 });
      else btn(G, L.edit, '改字', { kind: 'paper', icon: 'swap', size: 16 });
      btn(G, L.quit, '选关', { kind: 'paper', icon: 'back', size: 16 });
      // 开关：开着是描边，关了变灰
      btn(G, L.sound, st.sound ? '音效 开' : '音效 关', { kind: 'ghost', icon: 'sound', size: 15, disabled: !st.sound });
      btn(G, L.music, st.music ? '音乐 开' : '音乐 关', { kind: 'ghost', icon: 'music', size: 15, disabled: !st.music });
      ctx.restore();
    },
  };
  return M;
}

module.exports = { createPause };
