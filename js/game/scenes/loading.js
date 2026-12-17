// 加载：分批预处理字库（手写识别要用），不卡画面
const { COLOR, text, roundRect } = require('../draw.js');

module.exports = function createLoading(G) {
  let done = false;
  return {
    update() {
      if (!done && G.rec.prepare(12) >= 1) { done = true; G.go('title'); }
    },
    draw() {
      const { ctx, W, H } = G, p = G.rec.isReady() ? 1 : G.rec.prepare(0);
      ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
      text(ctx, '写字造车', W / 2, H * 0.4, 40, COLOR.ink, 'center', true);
      roundRect(ctx, W * 0.2, H * 0.5, W * 0.6, 10, 5); ctx.fillStyle = COLOR.paperDark; ctx.fill();
      roundRect(ctx, W * 0.2, H * 0.5, W * 0.6 * p, 10, 5); ctx.fillStyle = COLOR.ink; ctx.fill();
      text(ctx, '正在铺开字帖…', W / 2, H * 0.5 + 30, 14, COLOR.inkSoft);
    },
    tap() {},
  };
};
