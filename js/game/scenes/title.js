// 标题
const glyphs = require('../../core/glyphs.js');
const { COLOR, text, glyph, hit } = require('../draw.js');
const { btn, logo } = require('../ui.js');
const BRAND = require('../brand.js');

module.exports = function createTitle(G) {
  let t = 0;
  const S = {
    L: {},
    enter() { G.audio.setMusic(true, 0.55); },
    update(dt) { t += dt; },
    draw() {
      const { ctx, W, H } = G;
      ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
      const s = Math.min(G.W * 0.8 / BRAND.name.length, 90);
      logo(ctx, W / 2, H * 0.3, W * 0.8, t);
      text(ctx, '写三个字，造一辆车：前轮、车身、后轮', W / 2, H * 0.3 + s, 15, COLOR.inkSoft);
      text(ctx, '车怎么跑看字形；路上靠道具应变', W / 2, H * 0.3 + s + 26, 15, COLOR.inkSoft);
      S.L.start = { x: W / 2 - 90, y: H * 0.62, w: 180, h: 54 };
      btn(G, S.L.start, '开始闯关', { size: 20, bold: true, r: 27 });
    },
    tap(x, y) { if (hit(S.L.start, x, y)) { G.sfx('tap'); G.go('levels'); } },
  };
  return S;
};
