// 加载：载入图片和字体，分批预处理字库（手写识别要用），不卡画面
const { COLOR, text, roundRect } = require('../draw.js');
const BRAND = require('../brand.js');

module.exports = function createLoading(G) {
  let done = false;
  G.assets.start();
  const progress = () => ((G.rec.isReady() ? 1 : G.rec.prepare(0)) * 0.7 + G.assets.progress() * 0.3);
  return {
    update() {
      if (!done && G.rec.prepare(12) >= 1 && G.assets.ready()) { done = true; G.go('title'); }
    },
    draw() {
      const { ctx, W, H } = G, p = progress();
      ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
      text(ctx, BRAND.name, W / 2, H * 0.4, 40, COLOR.ink, 'center', true);
      roundRect(ctx, W * 0.2, H * 0.5, W * 0.6, 10, 5); ctx.fillStyle = COLOR.paperDark; ctx.fill();
      roundRect(ctx, W * 0.2, H * 0.5, W * 0.6 * p, 10, 5); ctx.fillStyle = COLOR.ink; ctx.fill();
      text(ctx, '正在铺开字帖…', W / 2, H * 0.5 + 30, 14, COLOR.inkSoft);
    },
    tap() {},
  };
};
