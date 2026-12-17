// 选关
const LEVELS = require('../../core/levels.js');
const { COLOR, text, roundRect, hit } = require('../draw.js');
const { levelTitle } = require('../ui.js');

module.exports = function createLevels(G) {
  const S = {
    L: {},
    draw() {
      const { ctx, W, H } = G, top = G.top(), L = S.L;
      ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
      text(ctx, '选择关卡', W / 2, top + 34, 22, COLOR.ink, 'center', true);
      L.home = { x: 8, y: top + 16, w: 64, h: 34 };
      text(ctx, '‹ 返回', L.home.x + 32, L.home.y + 17, 16, COLOR.inkSoft);
      LEVELS.forEach((lv, i) => {
        const b = { x: 20, y: top + 70 + i * 84, w: W - 40, h: 72 };
        L['lv' + i] = b;
        const open = G.state.unlocked(i);
        roundRect(ctx, b.x, b.y, b.w, b.h, 12);
        ctx.fillStyle = open ? COLOR.panel : COLOR.paperDark; ctx.fill();
        ctx.strokeStyle = open ? COLOR.ink : 'rgba(0,0,0,0.15)'; ctx.lineWidth = 1.5; ctx.stroke();
        text(ctx, levelTitle(lv), b.x + 18, b.y + 26, 18, open ? COLOR.ink : COLOR.inkSoft, 'left', true);
        text(ctx, open ? lv.tip : '通过上一关解锁', b.x + 18, b.y + 52, 12, COLOR.inkSoft, 'left');
        const st = G.state.stars(i);
        for (let k = 0; k < 3; k++) text(ctx, '★', b.x + b.w - 70 + k * 22, b.y + 26, 20, k < st ? COLOR.gold : 'rgba(0,0,0,0.15)');
      });
    },
    tap(x, y) {
      const L = S.L;
      if (hit(L.home, x, y)) { G.sfx('tap'); G.go('title'); return; }
      LEVELS.forEach((lv, i) => {
        if (hit(L['lv' + i], x, y) && G.state.unlocked(i)) { G.sfx('tap'); G.go('setup', { level: i }); }
      });
    },
  };
  return S;
};
