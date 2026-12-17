// 加载：载入图片和字体，顺便把预设零件的形状和水性分批算好（造车页的模板一打开就有，不卡画面）。
// 背景图这时还没载入，画面全用代码画：深色底、logo、一道细进度条。
const { COLOR, text } = require('../draw.js');
const { logo, mono, rule } = require('../ui.js');
const { wheelNames, bodyNames } = require('../../core/presets.js');
const { traits } = require('../../core/traits.js');

const WARM = wheelNames.map(n => [n, 'rear']).concat(bodyNames.map(n => [n, 'body']));
const BATCH = 3;   // 每帧算几个预设

module.exports = function createLoading(G) {
  let done = false, grad = null, warmed = 0;
  G.assets.start();
  const progress = () => (warmed / WARM.length) * 0.4 + G.assets.progress() * 0.6;
  return {
    update() {
      for (let i = 0; i < BATCH && warmed < WARM.length; i++, warmed++) {
        try { traits(WARM[warmed][0], WARM[warmed][1]); } catch (e) { /* 算不了的模板，造车页里再说 */ }
      }
      if (!done && warmed >= WARM.length && G.assets.ready()) { done = true; G.go('title'); }
    },
    draw() {
      const { ctx, W, H } = G, p = progress();
      if (!grad) {
        grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, '#22324F'); grad.addColorStop(0.55, '#141B28'); grad.addColorStop(1, COLOR.night);
      }
      ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H);
      logo(ctx, W / 2, H * 0.42, Math.min(W * 0.72, 300));
      // 进度：细线 + 百分比
      const bw = Math.min(W - 96, 240), bx = Math.round((W - bw) / 2), by = Math.round(H * 0.6);
      rule(ctx, bx, bx + bw, by, 'rgba(255,255,255,0.16)');
      ctx.fillStyle = COLOR.accent; ctx.fillRect(bx, by - 0.5, Math.round(bw * p), 2);
      text(ctx, '正在准备试车场', bx, by + 20, 12, COLOR.sub, 'left');
      mono(ctx, Math.round(p * 100) + '%', bx + bw, by + 20, 13, COLOR.text, 'right');
    },
    tap() {},
  };
};
