// 结算：盖在比赛画面上面。
// 闯关：星数、用时、接雨、道具；无尽和每日：距离、最好成绩、是否新纪录。都显示开局的三个字，能“炫耀一下”（转发）。
const { COLOR, text, font, hit } = require('../draw.js');
const { btn, panel, heading, seal, stars, overlay, drawRoleCard, row, drawToasts } = require('../ui.js');
const { ROLES } = require('../../core/session.js');
const { runOf, again, dateLabel, shareTitle, MODE_NAME } = require('../modes.js');

const SHARE_IMG = 'assets/ui/share.jpg';   // 分享图（tools/make-assets.js 生成），没有就用截屏

module.exports = function createResult(G) {
  let args = null, run = null, newBest = false, prevBest = 0, shareImg, anim = null;
  const imageUrl = () => {
    if (shareImg === undefined) shareImg = G.P.exists && G.P.exists(SHARE_IMG) ? SHARE_IMG : null;
    return shareImg || undefined;
  };
  const title = () => shareTitle(run, args.session.result, args.session.setup);

  function layout() {
    const { W } = G, top = G.top(), btm = G.bottom();
    const h = run.endless ? 416 : 410, w = Math.min(W - 40, 360);
    const b = { x: (W - w) / 2, y: Math.max(top + 44, Math.round((top + btm) / 2 - h / 2)), w, h };
    const r1 = row(3, b.x + 18, b.y + h - 120, w - 36, 44, 10);
    const r2 = b.y + h - 64;
    const L = { box: b, cards: row(3, b.x + 18, b.y + (run.endless ? 220 : 214), w - 36, 58, 8), retry: r1[0], edit: r1[1], menu: r1[2] };
    if (run.endless) L.share = { x: b.x + 18, y: r2, w: w - 36, h: 46 };
    else {
      const bw = (w - 36 - 10) / 2;
      L.next = { x: b.x + 18, y: r2, w: bw, h: 46 };
      L.share = { x: b.x + 28 + bw, y: r2, w: bw, h: 46 };
    }
    return L;
  }


  // 时间轴：星星一颗颗出现（各响一声，一声比一声高），有新纪录再盖个章；最后菜单音乐回来
  const STAR_AT = 0.35, STAR_GAP = 0.42, STAR_POP = 0.25;
  function timeline(dt) {
    const a = anim, n = run.endless ? 0 : args.session.result.stars || 0, end = STAR_AT + n * STAR_GAP;
    a.t += dt;
    for (let i = 0; i < 3; i++) a.k[i] = Math.max(0, Math.min(1, (a.t - STAR_AT - i * STAR_GAP) / STAR_POP));
    while (a.shown < n && a.t >= STAR_AT + a.shown * STAR_GAP) G.sfx('star', a.shown++);
    if (newBest && !a.stamped && a.t >= end + 0.1) { a.stamped = true; G.sfx('stamp'); }
    if (!a.music && a.t >= end + 1.6) { a.music = true; G.audio.setMusic(true, 'menu'); }
  }

  const S = {
    L: {},
    get newBest() { return newBest; },
    // args：闯关 { level, picks, session }；无尽、每日 { def, mode, picks, session }
    enter(a) {
      args = a; run = runOf(a);
      const r = a.session.result;
      if (run.endless) {
        prevBest = G.state.best(run.mode, run.def.day);
        newBest = G.state.recordBest(run.mode, r.distance, run.def.day);
      } else newBest = r.win && G.state.recordStars(a.level, r.stars);
      G.audio.setMusic(false);
      G.toasts.length = 0;
      G.P.share(title(), false, imageUrl());   // 右上角菜单转发也带上成绩
      anim = { t: 0, k: [0, 0, 0], shown: 0, stamped: !newBest, music: false };
      S.L = layout();
    },
    update(dt) { S.L = layout(); timeline(dt); },
    draw() {
      const { ctx } = G, s = args.session, r = s.result;
      if (!S.L.box) S.L = layout();
      const L = S.L, b = L.box;
      G.scenes.play.draw();
      overlay(G, 0.5);
      panel(ctx, b, { kind: 'scroll' });
      if (run.endless) drawEndless(b, r); else drawLevel(b, r, s.def);
      // 开局的三个字
      ROLES.forEach((role, i) => drawRoleCard(ctx, L.cards[i], role, s.setup[role]));
      if (newBest && anim.stamped) {
        ctx.save();
        ctx.translate(b.x + b.w - 38, b.y + 38);
        ctx.rotate(-0.18);
        seal(ctx, '新高', 0, 0, 50);
        ctx.restore();
      }
      btn(G, L.retry, '再来', { size: 16 });
      btn(G, L.edit, '改字', { kind: 'paper', size: 16 });
      btn(G, L.menu, run.endless ? '主页' : '选关', { kind: 'paper', size: 16 });
      if (run.endless) btn(G, L.share, '炫耀一下', { kind: 'red', icon: 'share', size: 17, bold: true });
      else {
        btn(G, L.next, '下一关', { kind: 'red', icon: 'next', size: 17, bold: true, disabled: !G.state.hasNext(args.level) });
        btn(G, L.share, '炫耀一下', { kind: 'ghost', icon: 'share', size: 16 });
      }
      drawToasts(G, b.y + b.h + 24);
    },
    tap(x, y) {
      const L = S.L, lv = args.level;
      if (hit(L.retry, x, y)) { G.sfx('tap'); G.go('play', Object.assign(again(run), { picks: args.picks })); }
      else if (hit(L.edit, x, y)) { G.sfx('tap'); G.go('setup', again(run)); }
      else if (hit(L.menu, x, y)) { G.sfx('tap'); if (run.endless) G.go('title'); else G.go('levels', { level: lv }); }
      else if (hit(L.share, x, y)) { G.sfx('tap'); G.P.share(title(), true, imageUrl()); }
      else if (!run.endless && hit(L.next, x, y) && G.state.hasNext(lv)) { G.sfx('tap'); G.go('setup', { level: lv + 1 }); }
    },
  };

  // 三列小数据：标题、数值、说明
  function stat(x, y, label, value, hint, color) {
    const { ctx } = G;
    text(ctx, label, x, y, 11, COLOR.inkSoft);
    text(ctx, value, x, y + 22, 18, color || COLOR.ink, 'center', true);
    if (hint) text(ctx, hint, x, y + 42, 10, COLOR.inkSoft);
  }
  function stats(b, y, cols) {
    const cw = (b.w - 36) / cols.length;
    cols.forEach((c, i) => stat(b.x + 18 + cw * (i + 0.5), y, c[0], c[1], c[2], c[3]));
  }

  function drawLevel(b, r, def) {
    const { ctx, W } = G;
    text(ctx, def.id + ' ' + def.name, W / 2, b.y + 24, 12, COLOR.inkSoft);
    heading(ctx, r.win ? '到达终点' : '没能到终点', W / 2, b.y + 54, 26, r.win ? COLOR.ink : COLOR.red);
    stars(ctx, r.stars, 3, W / 2, b.y + 104, 40, { t: anim.k });
    stats(b, b.y + 146, [
      ['用时', r.time.toFixed(1) + ' 秒', '两星 ' + def.targetTime + ' 秒内', r.win && r.time <= def.targetTime ? COLOR.red : null],
      ['接雨', r.rain + ' 滴', '三星 ' + def.targetRain + ' 滴', r.win && r.rain >= def.targetRain ? COLOR.red : null],
      ['道具', r.itemsUsed + ' 个', null],
    ]);
  }

  function drawEndless(b, r) {
    const { ctx, W } = G;
    text(ctx, run.mode === 'daily' ? MODE_NAME.daily + ' · ' + dateLabel(run.def.day) : MODE_NAME.endless, W / 2, b.y + 24, 12, COLOR.inkSoft);
    // 距离：大数字 + “米”
    const n = String(r.distance);
    ctx.font = font(60, true, 'title');
    const nw = ctx.measureText(n).width, x0 = W / 2 - (nw + 24) / 2;
    heading(ctx, n, x0, b.y + 84, 60, COLOR.ink, 'left');
    text(ctx, '米', x0 + nw + 6, b.y + 98, 18, COLOR.ink, 'left', true);
    const today = run.mode === 'daily' ? '今天' : '';
    const sub = newBest ? (prevBest ? '比' + today + '之前的 ' + prevBest + ' 米更远' : today + '第一趟就是纪录') : today + '最好 ' + prevBest + ' 米 · 还差 ' + (prevBest - r.distance) + ' 米';
    text(ctx, sub, W / 2, b.y + 132, 13, newBest ? COLOR.red : COLOR.inkSoft, 'center', newBest);
    stats(b, b.y + 156, [
      ['用时', r.time.toFixed(1) + ' 秒', null],
      ['接雨', r.rain + ' 滴', null],
      ['道具', r.itemsUsed + ' 个', null],
    ]);
  }

  return S;
};
