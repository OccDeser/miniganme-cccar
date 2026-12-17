// 结算：盖在比赛画面上面
const { COLOR, text, roundRect, hit } = require('../draw.js');
const { btn } = require('../ui.js');

module.exports = function createResult(G) {
  let args = null, newBest = false;
  const S = {
    L: {},
    // args：{ level, picks, session }
    enter(a) {
      args = a;
      const r = a.session.result;
      newBest = r.win && G.state.recordStars(a.level, r.stars);
      G.audio.setMusic(false);
    },
    update() {},
    draw() {
      const { ctx, W, H } = G, L = S.L, s = args.session, r = s.result, def = s.def;
      G.scenes.play.draw();
      ctx.fillStyle = 'rgba(20,18,15,0.5)'; ctx.fillRect(0, 0, W, H);
      const b = { x: 28, y: H * 0.2, w: W - 56, h: 340 };
      roundRect(ctx, b.x, b.y, b.w, b.h, 16); ctx.fillStyle = COLOR.panel; ctx.fill();
      text(ctx, r.win ? '到达终点' : '没能到终点', W / 2, b.y + 40, 26, r.win ? COLOR.ink : COLOR.red, 'center', true);
      for (let k = 0; k < 3; k++) text(ctx, '★', W / 2 + (k - 1) * 46, b.y + 92, 40, k < r.stars ? COLOR.gold : 'rgba(0,0,0,0.12)');
      if (newBest) text(ctx, '新纪录', b.x + b.w - 44, b.y + 40, 13, COLOR.red, 'center', true);
      text(ctx, '用时 ' + r.time.toFixed(1) + ' 秒（两星：' + def.targetTime + ' 秒内）', W / 2, b.y + 140, 14, COLOR.ink);
      text(ctx, '接雨 ' + r.rain + ' 滴（三星：' + def.targetRain + ' 滴）', W / 2, b.y + 166, 14, COLOR.ink);
      const su = s.setup;
      text(ctx, '开局 ' + su.rear + su.body + su.front + ' · 用了 ' + r.itemsUsed + ' 个道具', W / 2, b.y + 192, 14, COLOR.inkSoft);
      const bw = (b.w - 36) / 2, bh = 44;
      L.retry = { x: b.x + 12, y: b.y + b.h - 112, w: bw, h: bh };
      L.edit = { x: b.x + 24 + bw, y: b.y + b.h - 112, w: bw, h: bh };
      L.next = { x: b.x + 12, y: b.y + b.h - 58, w: bw, h: bh };
      L.menu = { x: b.x + 24 + bw, y: b.y + b.h - 58, w: bw, h: bh };
      btn(G, L.retry, '再来', { size: 16 });
      btn(G, L.edit, '改字', { size: 16, fill: COLOR.inkSoft });
      btn(G, L.next, '下一关', { size: 16, fill: G.state.hasNext(args.level) ? COLOR.red : 'rgba(0,0,0,0.2)' });
      btn(G, L.menu, '选关', { size: 16, fill: COLOR.inkSoft });
    },
    tap(x, y) {
      const L = S.L, lv = args.level;
      if (hit(L.retry, x, y)) { G.sfx('tap'); G.go('play', { level: lv, picks: args.picks }); }
      else if (hit(L.edit, x, y)) { G.sfx('tap'); G.go('setup', { level: lv }); }
      else if (hit(L.next, x, y) && G.state.hasNext(lv)) { G.sfx('tap'); G.go('setup', { level: lv + 1 }); }
      else if (hit(L.menu, x, y)) { G.sfx('tap'); G.go('levels'); }
    },
  };
  return S;
};
