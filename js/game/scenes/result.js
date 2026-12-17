// 结算：盖在比赛画面上面的“测试报告”（docs/art/ref-result.jpg）。
// 闯关：通过 / 未通过的章、星数、三颗星各要什么、用时（新纪录）、接雨、车；无尽和每日：距离、最好成绩、新纪录的章。
// 车那一行画跑完时车上的三个零件（中途重画过会注明），旁边“存图纸”。
// 下面一个安全黄主按钮 + 一排玻璃按钮；都能分享（转发）。
const { COLOR, text, hit } = require('../draw.js');
const { btn, panel, heading, mono, measure, rule, vrule, stamp, stars, starReqs, tag, overlay, carSketch, row, drawToasts, levelTitle } = require('../ui.js');
const { runOf, again, dateLabel, shareTitle, MODE_NAME } = require('../modes.js');

const SHARE_IMG = 'assets/ui/share.jpg';   // 分享图（tools/make-assets.js 生成），没有就用截屏
const CAR_ROW = [192 + 84, 202 + 84];       // 车那一行离报告框顶多远：闯关、无尽

module.exports = function createResult(G) {
  let args = null, run = null, newBest = false, prevBest = 0, timeRecord = false, shareImg, anim = null;
  const imageUrl = () => {
    if (shareImg === undefined) shareImg = G.P.exists && G.P.exists(SHARE_IMG) ? SHARE_IMG : null;
    return shareImg || undefined;
  };
  const title = () => shareTitle(run, args.session.result);
  const where = () => (run.endless ? run.mode : run.def.id || String(run.level));
  const win = () => !!args.session.result.win;
  const hasNext = () => !run.endless && win() && G.state.hasNext(args.level);

  // 按钮：主按钮 + 一排三个；闯关通过且有下一关时，“选关”放在左上角
  function layout() {
    const { W } = G, top = G.top(), btm = G.bottom();
    const w = Math.min(W - 32, 380), x = Math.round((W - w) / 2);
    const ph = run.endless ? 334 : 330;
    const box = { x, y: Math.round(Math.max(top + 50, Math.min(top + 70, btm - 128 - ph - 40))), w, h: ph };
    const main = { x, y: btm - 12 - 46 - 10 - 56, w, h: 56 };
    const r3 = row(3, x, btm - 12 - 46, w, 46, 8);
    const L = { box, main };
    if (run.endless) Object.assign(L, { share: main, retry: r3[0], edit: r3[1], menu: r3[2] });
    else if (!win()) Object.assign(L, { retry: main, edit: r3[0], share: r3[1], menu: r3[2] });
    else {
      Object.assign(L, { retry: r3[0], edit: r3[1], share: r3[2] });
      if (hasNext()) { L.next = main; L.menu = { x: 4, y: top + 4, w: 80, h: 40 }; } else L.menu = main;
    }
    // 车那一行右边的“存图纸”（车那一行的位置见 drawLevel / drawEndless 里的 carRow）
    L.save = { x: box.x + box.w - 20 - 84, y: box.y + CAR_ROW[run.endless ? 1 : 0] + 21 - 15, w: 84, h: 30 };
    return L;
  }

  // 时间轴：星星一颗颗出现（各响一声，一声比一声高），然后盖章；最后菜单音乐回来
  const STAR_AT = 0.35, STAR_GAP = 0.42, STAR_POP = 0.25;
  const stampAt = () => STAR_AT + (run.endless ? 0 : args.session.result.stars || 0) * STAR_GAP + 0.1;
  function timeline(dt) {
    const a = anim, n = run.endless ? 0 : args.session.result.stars || 0;
    a.t += dt;
    for (let i = 0; i < 3; i++) a.k[i] = Math.max(0, Math.min(1, (a.t - STAR_AT - i * STAR_GAP) / STAR_POP));
    while (a.shown < n && a.t >= STAR_AT + a.shown * STAR_GAP) G.sfx('star', a.shown++);
    a.stamp = Math.max(0, Math.min(1, (a.t - stampAt()) / 0.22));
    if (!a.stamped && a.t >= stampAt()) { a.stamped = true; if (run.endless ? newBest : win()) G.sfx('stamp'); }
    if (!a.music && a.t >= stampAt() + 1.5) { a.music = true; G.audio.setMusic(true, 'menu'); }
  }

  const S = {
    L: {},
    get newBest() { return newBest; },
    // args：闯关 { level, picks, session }；无尽、每日 { def, mode, picks, session }
    enter(a) {
      args = a; run = runOf(a);
      const r = a.session.result;
      timeRecord = false;
      if (run.endless) {
        prevBest = G.state.best(run.mode, run.def.day);
        newBest = G.state.recordBest(run.mode, r.distance, run.def.day);
      } else {
        newBest = r.win && G.state.recordStars(a.level, r.stars);
        if (r.win) {
          const had = G.state.bestTime(a.level);
          timeRecord = G.state.recordTime(a.level, r.time) && had > 0;   // 第一次通过不算“新纪录”
        }
      }
      G.state.recordDesign(a.session.setup, where(), r);   // 开局的车存过图纸，成绩记在图纸上
      G.audio.setMusic(false);
      G.toasts.length = 0;
      G.P.share(title(), false, imageUrl());   // 右上角菜单转发也带上成绩
      anim = { t: 0, k: [0, 0, 0], shown: 0, stamp: 0, stamped: false, music: false };
      S.L = layout();
    },
    update(dt) { S.L = layout(); timeline(dt); },
    draw() {
      const { ctx } = G, s = args.session, r = s.result;
      if (!S.L.box) S.L = layout();
      const L = S.L, b = L.box;
      G.scenes.play.draw(true);   // 只要路和车，不要比赛的顶栏、道具
      overlay(G, 0.42);
      panel(ctx, b, { kind: 'solid', ticks: true });
      if (run.endless) drawEndless(b, r); else drawLevel(b, r, s.def);
      drawButtons();
      drawToasts(G, b.y + b.h + 28);
    },
    tap(x, y) {
      const L = S.L, lv = args.level;
      if (L.next && hit(L.next, x, y)) { G.sfx('tap'); G.go('setup', { level: lv + 1 }); }
      else if (hit(L.retry, x, y)) { G.sfx('tap'); G.go('play', Object.assign(again(run), { picks: args.picks })); }
      else if (hit(L.edit, x, y)) { G.sfx('tap'); G.go('setup', again(run)); }
      else if (hit(L.share, x, y)) { G.sfx('tap'); G.P.share(title(), true, imageUrl()); }
      else if (hit(L.save, x, y)) { G.sfx('tap'); saveDesign(); }
      else if (hit(L.menu, x, y)) { G.sfx('tap'); if (run.endless) G.go('title'); else G.go('levels', { level: lv }); }
    },
  };

  // 存图纸：存的是跑完时车上的三个零件；没重画过，这一趟的成绩也记上
  function saveDesign() {
    const s = args.session, res = G.state.saveDesign(s.parts, where());
    if (res.full) G.toast('图纸满了（' + G.state.maxDesigns + ' 张），先删掉几张');
    else if (res.incomplete) G.toast('这辆车存不了');
    else if (!res.fresh) G.toast('图纸里已经有这辆车：' + res.design.name);
    else {
      if (!s.result.changes) G.state.recordDesign(s.setup, where(), s.result);
      G.toast('存进图纸：' + res.design.name); G.sfx('part');
    }
  }

  function drawButtons() {
    const L = S.L;
    const p = { kind: 'primary', size: 22 }, g = { size: 15 };
    if (run.endless) {
      btn(G, L.share, '分享成绩', Object.assign({ icon: 'share' }, p));
      btn(G, L.retry, '再来一趟', Object.assign({ icon: 'retry', iconColor: COLOR.accent }, g));
      btn(G, L.edit, '改车', Object.assign({ icon: 'edit' }, g));
      btn(G, L.menu, '主页', Object.assign({ icon: 'home' }, g));
    } else if (!win()) {
      btn(G, L.retry, '再测一次', Object.assign({ icon: 'retry' }, p));
      btn(G, L.edit, '改车', Object.assign({ icon: 'edit', iconColor: COLOR.accent }, g));
      btn(G, L.share, '分享', Object.assign({ icon: 'share' }, g));
      btn(G, L.menu, '选关', Object.assign({ icon: 'back' }, g));
    } else {
      if (L.next) {
        btn(G, L.next, '下一项', Object.assign({ icon: 'next' }, p));
        btn(G, L.menu, '选关', { kind: 'bare', icon: 'back', size: 15 });
      } else btn(G, L.menu, '返回选关', Object.assign({ icon: 'back' }, p));
      btn(G, L.retry, '再测一次', Object.assign({ icon: 'retry', iconColor: COLOR.accent }, g));
      btn(G, L.edit, '改车', Object.assign({ icon: 'edit' }, g));
      btn(G, L.share, '分享', Object.assign({ icon: 'share', iconColor: COLOR.accent }, g));
    }
  }

  // 报告头：大标题 + 小标题，右边盖章
  function head(b, sub, mark, color) {
    const { ctx } = G, x0 = b.x + 24;
    heading(ctx, '测试报告', x0, b.y + 42, 30, COLOR.text, 'left');
    text(ctx, sub, x0, b.y + 72, 13, COLOR.sub, 'left');
    if (mark) stamp(ctx, mark, b.x + b.w - 30 - measure(ctx, mark, 26, 'title') / 2 - 12, b.y + 50, 46, { color, t: anim.stamp, rot: -0.1 });
    rule(ctx, b.x + 16, b.x + b.w - 16, b.y + 94);
  }

  // 表格一行：项目 | 数值 [标签] | 右边的说明
  function line(b, y, label, value, opt) {
    opt = opt || {};
    const { ctx } = G, x0 = b.x + 24, x1 = b.x + b.w - 24, cy = y + 21;
    heading(ctx, label, x0, cy, 15, COLOR.text, 'left');
    vrule(ctx, x0 + 46, y + 11, y + 31);
    let vx = x0 + 60;
    if (value != null) {
      vx += mono(ctx, value, vx, cy + 1, 22, COLOR.text, 'left');
      if (opt.unit) { text(ctx, opt.unit, vx + 4, cy + 3, 13, COLOR.sub, 'left'); vx += 4 + measure(ctx, opt.unit, 13); }
    }
    if (opt.tag) tag(ctx, opt.tag, vx + 10, cy, { size: 11 });
    if (opt.hint) {
      const hw = text(ctx, opt.hint, x1, cy, 12, opt.hintColor || COLOR.sub, 'right') || measure(ctx, opt.hint, 12);
      vrule(ctx, x1 - hw - 12, y + 11, y + 31);
    }
    if (opt.draw) opt.draw(vx, cy);
    if (!opt.last) rule(ctx, b.x + 16, b.x + b.w - 16, y + 42, 'rgba(255,255,255,0.1)');
  }

  // 车：跑完时的车（中途重画过的就是换过以后的样子），右边“存图纸”
  function carRow(b, y) {
    const { ctx } = G, s = args.session, L = S.L;
    const saved = !!G.state.designOf(s.parts);
    line(b, y, '车', null, {
      last: true,
      draw: (x, cy) => {
        const sb = { x: x - 4, y: cy - 17, w: 92, h: 34 };
        panel(ctx, sb, { kind: 'slot', r: 4 });
        carSketch(ctx, s.parts, { x: sb.x + 4, y: sb.y + 3, w: sb.w - 8, h: sb.h - 6 });
        if (s.result.changes) text(ctx, '重画 ' + s.result.changes + ' 次', sb.x + sb.w + 8, cy, 11, COLOR.sub, 'left');
      },
    });
    btn(G, L.save, saved ? '已存' : '存图纸', { icon: saved ? 'check' : 'save', size: 13, disabled: saved });
  }

  function drawLevel(b, r, def) {
    const { ctx } = G, cx = b.x + b.w / 2;
    head(b, levelTitle(def), r.win ? '通过' : '未通过', r.win ? COLOR.accent : COLOR.danger);
    stars(ctx, r.stars, 3, cx, b.y + 124, 36, { t: anim.k, gap: 1.5 });
    // 三颗星各要什么：拿到的点亮。第三颗：赢了以后除掉“到终点”“时间”剩下的那颗
    const timeOk = r.win && r.time <= def.targetTime, got = [r.win, timeOk, r.win && r.stars - 1 - (timeOk ? 1 : 0) > 0];
    starReqs(ctx, { x: b.x + 14, y: b.y + 150, w: b.w - 28, h: 32 }, def, got);
    rule(ctx, b.x + 16, b.x + b.w - 16, b.y + 190);
    const y = b.y + 192;
    line(b, y, '用时', r.time.toFixed(1), { unit: 's', tag: timeRecord ? '新纪录' : null, hint: '两星 ≤ ' + def.targetTime + ' s', hintColor: timeOk ? COLOR.accent : COLOR.sub });
    line(b, y + 42, '接雨', String(r.rain), { unit: '滴', hint: r.mass != null ? '车重 ' + r.mass.toFixed(1) + ' kg' : null });
    carRow(b, y + 84);
  }

  function drawEndless(b, r) {
    const { ctx } = G, cx = b.x + b.w / 2;
    const sub = run.mode === 'daily' ? MODE_NAME.daily + ' · ' + dateLabel(run.def.day) : MODE_NAME.endless;
    head(b, sub, newBest ? '新纪录' : null, COLOR.accent);
    // 距离：大数字 + m
    const n = String(r.distance), nw = measure(ctx, n, 58, 'mono'), uw = measure(ctx, 'm', 22, 'mono'), x0 = cx - (nw + 6 + uw) / 2;
    mono(ctx, n, x0, b.y + 136, 58, COLOR.text, 'left');
    mono(ctx, 'm', x0 + nw + 6, b.y + 148, 22, COLOR.sub, 'left');
    const today = run.mode === 'daily' ? '今天' : '';
    const s = newBest ? (prevBest ? '比' + today + '之前的 ' + prevBest + ' m 更远' : today + '第一趟就是纪录') : today + '最好 ' + prevBest + ' m · 还差 ' + (prevBest - r.distance) + ' m';
    text(ctx, s, cx, b.y + 180, 13, newBest ? COLOR.accent : COLOR.sub, 'center');
    rule(ctx, b.x + 16, b.x + b.w - 16, b.y + 200);
    const y = b.y + 202;
    line(b, y, '用时', r.time.toFixed(1), { unit: 's', hint: '道具 ' + r.itemsUsed + ' 个' });
    line(b, y + 42, '接雨', String(r.rain), { unit: '滴', hint: r.mass != null ? '车重 ' + r.mass.toFixed(1) + ' kg' : null });
    carRow(b, y + 84);
  }

  return S;
};
