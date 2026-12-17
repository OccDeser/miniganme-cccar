// 设置：音效、音乐、震动三个开关，重置新手引导，版本号。点一下马上生效、马上存档。
// 进入：G.go('settings', { back: 'title' })；返回时回到 back 场景（可再带 backArgs）。
const { COLOR, text, hit } = require('../draw.js');
const { btn, bg, panel, heading, icon, drawToasts } = require('../ui.js');
const BRAND = require('../brand.js');

const VERSION = BRAND.version || '0.1.0';
const ROWS = [
  { key: 'sound', icon: 'sound', name: '音效', desc: '按钮、落笔、道具和碰撞的声音' },
  { key: 'music', icon: 'music', name: '音乐', desc: '古筝背景音乐' },
  { key: 'vibrate', icon: 'vibrate', name: '震动', desc: '换字、捡道具、翻车时轻轻一震' },
];

module.exports = function createSettings(G) {
  let back = 'title', backArgs = null;

  function layout() {
    const { W } = G, t = G.top(), x = 16, w = W - 32;
    const L = { back: { x: 10, y: t + 8, w: 76, h: 34 } };
    let y = t + 70;
    for (const r of ROWS) {
      L[r.key] = { x, y, w, h: 72 };
      L[r.key + 'Switch'] = { x: x + w - 86, y: y + 18, w: 70, h: 36 };
      y += 84;
    }
    L.tut = { x, y: y + 16, w, h: 50 };
    return L;
  }

  function toggle(key) {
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
      for (const r of ROWS) if (hit(L[r.key], x, y)) { toggle(r.key); return; }
      if (hit(L.tut, x, y)) { G.sfx('tap'); resetTutorial(); }
    },
    draw() {
      const { ctx, W } = G, t = G.top(), st = G.state.settings;
      const L = S.L.back ? S.L : (S.L = layout());
      bg(G, 'paper');
      btn(G, L.back, '返回', { kind: 'ghost', icon: 'back', size: 15 });
      heading(ctx, '设置', W / 2, t + 25, 26);
      for (const r of ROWS) {
        const b = L[r.key], on = !!st[r.key];
        panel(ctx, b);
        icon(ctx, r.icon, b.x + 32, b.y + b.h / 2, 30, { color: on ? COLOR.red : COLOR.inkSoft });
        text(ctx, r.name, b.x + 62, b.y + 26, 18, COLOR.ink, 'left', true);
        text(ctx, r.desc, b.x + 62, b.y + 50, 12, COLOR.inkSoft, 'left');
        btn(G, L[r.key + 'Switch'], on ? '开' : '关', { kind: on ? 'red' : 'paper', size: 16, bold: true, r: 18 });
      }
      btn(G, L.tut, '重置新手引导', { kind: 'paper', icon: 'book', size: 16 });
      text(ctx, '操作提示和字帖引导会从头再来一遍', W / 2, L.tut.y + L.tut.h + 20, 12, COLOR.inkSoft);
      text(ctx, BRAND.name + ' · 版本 ' + VERSION, W / 2, G.bottom() - 22, 12, COLOR.inkSoft);
      drawToasts(G, L.tut.y + L.tut.h + 56);
    },
  };
  return S;
};
