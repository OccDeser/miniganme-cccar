// 设置：音效、音乐、震动三个开关，重置新手引导，版本号和字体署名。点一下马上生效、马上存档。
// 进入：G.go('settings', { back: 'title' })；返回时回到 back 场景（可再带 backArgs）。
const { COLOR, text, hit } = require('../draw.js');
const { btn, bg, shade, panel, heading, mono, icon, toggle, rule, drawToasts } = require('../ui.js');
const BRAND = require('../brand.js');

const VERSION = BRAND.version || '0.1.0';
const ROWS = [
  { key: 'sound', icon: 'sound', name: '音效', desc: '按钮、画线、道具和碰撞的声音' },
  { key: 'music', icon: 'music', name: '音乐', desc: '背景音乐' },
  { key: 'vibrate', icon: 'vibrate', name: '震动', desc: '换好零件、捡到道具、翻车时轻轻一震' },
];
// 字体署名（assets/fonts 里有各自的 OFL 许可证）
const CREDITS = '字体：得意黑 · 思源黑体 · Barlow（SIL OFL 1.1）';

module.exports = function createSettings(G) {
  let back = 'title', backArgs = null;

  function layout() {
    const { W } = G, t = G.top(), x = 16, w = W - 32;
    const L = { back: { x: 8, y: t + 6, w: 44, h: 40 } };
    let y = t + 86;
    for (const r of ROWS) {
      L[r.key] = { x, y, w, h: 66 };
      L[r.key + 'Switch'] = { x: x + w - 16 - 52, y: y + 20, w: 52, h: 26 };
      y += 74;
    }
    L.tut = { x, y: y + 42, w, h: 50 };
    return L;
  }

  function flip(key) {
    const st = G.state.settings;
    st[key] = !st[key];
    G.state.save();
    G.audio.refresh();
    if (key === 'vibrate' && st.vibrate) G.vibrate();
    G.sfx('tap');   // 刚关掉音效时这一下自然没声音
  }

  // 清掉看过的引导（原地清空，别的模块拿着的引用仍然有效）
  function resetTutorial() {
    const d = G.state.data;
    if (!d.tut || typeof d.tut !== 'object') d.tut = {};
    for (const k of Object.keys(d.tut)) delete d.tut[k];
    G.state.save();
    G.toast('新手引导已重置，下次进关会重新提示', 2);
  }

  // 分组小标题：中文 + 右边小号英文 + 发丝线
  function section(ctx, s, en, x, y, w) {
    text(ctx, s, x + 2, y, 12, COLOR.sub, 'left');
    mono(ctx, en, x + w - 2, y + 0.5, 11, COLOR.faint, 'right');
  }

  const S = {
    L: {},
    // args：{ back: 返回的场景名, backArgs: 返回时带的参数 }
    enter(args) {
      back = (args && args.back) || 'title';
      backArgs = (args && args.backArgs) || null;
      G.toasts.length = 0;
      S.L = layout();
    },
    update() { S.L = layout(); },
    tap(x, y) {
      const L = S.L;
      if (hit(L.back, x, y)) { G.sfx('tap'); G.go(back, backArgs); return; }
      for (const r of ROWS) if (hit(L[r.key], x, y)) { flip(r.key); return; }
      if (hit(L.tut, x, y)) { G.sfx('tap'); resetTutorial(); }
    },
    draw() {
      const { ctx, W } = G, t = G.top(), st = G.state.settings;
      const L = S.L.back ? S.L : (S.L = layout());
      // 平台顶边放在底部署名上面，署名压在暗的混凝土上
      const deck = Math.round(G.bottom() - 70);
      bg(G, 'menu', { deck, dim: 0.5 });
      shade(G, deck - 10, G.H, 0.6);
      btn(G, L.back, '', { kind: 'bare', icon: 'back', size: 20 });
      heading(ctx, '设置', 56, t + 27, 28, COLOR.text, 'left');
      const first = L[ROWS[0].key];
      section(ctx, '声音与震动', 'AUDIO · HAPTICS', first.x, first.y - 16, first.w);
      for (const r of ROWS) {
        const b = L[r.key], on = !!st[r.key];
        panel(ctx, b);
        icon(ctx, r.icon, b.x + 28, b.y + b.h / 2, 22, { color: on ? COLOR.accent : COLOR.faint });
        text(ctx, r.name, b.x + 54, b.y + 24, 16, on ? COLOR.text : COLOR.sub, 'left');
        text(ctx, r.desc, b.x + 54, b.y + 46, 12, COLOR.sub, 'left');
        toggle(ctx, L[r.key + 'Switch'], on);
      }
      section(ctx, '新手引导', 'TUTORIAL', L.tut.x, L.tut.y - 16, L.tut.w);
      btn(G, L.tut, '重置新手引导', { icon: 'retry', iconColor: COLOR.accent, size: 15 });
      text(ctx, '操作提示和画图引导会从头再来一遍', W / 2, L.tut.y + L.tut.h + 18, 12, COLOR.sub);
      // 底部：版本和字体署名
      const by = G.bottom() - 18;
      rule(ctx, 40, W - 40, by - 34, 'rgba(255,255,255,0.1)');
      mono(ctx, BRAND.en + ' · ' + 'v' + VERSION, W / 2, by - 18, 11, COLOR.faint);
      text(ctx, BRAND.name + ' · ' + CREDITS, W / 2, by, 11, COLOR.faint);
      drawToasts(G, L.tut.y + L.tut.h + 60);
    },
  };
  return S;
};
