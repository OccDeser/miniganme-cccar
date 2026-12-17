// 章节选关：一章一页，左右翻（点箭头、点圆点或横着滑）。每关一个格子：序号、关名、星数；没解锁的显示锁。
// 进来时 args.level 给了就翻到那一关所在的章。
const LEVELS = require('../../core/levels.js');
const { COLOR, text, font, hit } = require('../draw.js');
const { btn, bg, panel, heading, seal, icon, stars, drawToasts } = require('../ui.js');

const COLS = 3;

// 按宽度折行，最多 maxLines 行，超出的用省略号
function wrap(ctx, s, w, size, maxLines) {
  ctx.font = font(size);
  const lines = [];
  let cur = '';
  for (const ch of s) {
    if (ctx.measureText(cur + ch).width > w && cur) { lines.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(last + '…').width > w) last = last.slice(0, -1);
    lines[maxLines - 1] = last + '…';
  }
  return lines;
}

module.exports = function createLevels(G) {
  let page = 0, slide = 0, swipe = null;
  const CH = LEVELS.CHAPTERS;

  const chapterStars = c => LEVELS.filter(lv => lv.chapter === c).reduce((a, lv) => a + G.state.stars(LEVELS.indexOf(lv)), 0);
  const chapterOpen = c => G.state.unlocked(LEVELS.findIndex(lv => lv.chapter === c));
  // 下一关：第一个解锁了还没拿星的关
  const nextIndex = () => LEVELS.findIndex((lv, i) => G.state.unlocked(i) && !G.state.stars(i));

  function layout() {
    const { W } = G, top = G.top(), btm = G.bottom();
    const roomy = btm - top > 700;
    const header = { x: 16, y: top + 60, w: W - 32, h: roomy ? 104 : 96 };
    const py = btm - (roomy ? 22 : 14) - 44;
    const L = {
      back: { x: 14, y: top + 6, w: 42, h: 42 },
      header,
      prev: { x: 16, y: py, w: 44, h: 44 },
      next: { x: W - 60, y: py, w: 44, h: 44 },
      dots: [],
    };
    // 章节圆点
    const n = CH.length, dw = 22;
    for (let i = 0; i < n; i++) L.dots.push({ x: W / 2 + (i - (n - 1) / 2) * dw - dw / 2, y: py + 4, w: dw, h: 36 });
    // 本章关卡格子：三列，最后一行居中
    const ids = [];
    LEVELS.forEach((lv, i) => { if (lv.chapter === page) ids.push(i); });
    const gap = 12, y0 = header.y + header.h + (roomy ? 20 : 14), y1 = py - 16;
    const cw = (W - 32 - gap * (COLS - 1)) / COLS, rows = Math.ceil(ids.length / COLS);
    const ch = Math.min(cw * 1.25, (y1 - y0 - gap * (rows - 1)) / Math.max(1, rows));
    ids.forEach((i, k) => {
      const r = Math.floor(k / COLS), inRow = Math.min(COLS, ids.length - r * COLS), c = k % COLS;
      const x0 = W / 2 - (inRow * cw + (inRow - 1) * gap) / 2;
      L['lv' + i] = { x: x0 + c * (cw + gap), y: y0 + r * (ch + gap), w: cw, h: ch };
    });
    L.ids = ids;
    return L;
  }

  function turn(d) {
    const p = Math.max(0, Math.min(CH.length - 1, page + d));
    if (p === page) return;
    G.sfx('tap');
    slide = p > page ? 1 : -1;
    page = p;
    S.L = layout();
  }

  const S = {
    L: {},
    get page() { return page; },
    // args：{ level } 翻到这一关所在的章；不给就翻到下一关所在的章
    enter(args) {
      const i = args && args.level != null ? args.level : nextIndex();
      page = i >= 0 && LEVELS[i] ? LEVELS[i].chapter : CH.length - 1;
      slide = 0; swipe = null;
      G.toasts.length = 0;
      S.L = layout();
    },
    update(dt) {
      slide = slide > 0 ? Math.max(0, slide - dt * 6) : Math.min(0, slide + dt * 6);
      S.L = layout();
    },
    // 横着滑翻页；其他触摸交给框架当点击处理
    touch(type, t) {
      if (type === 'start') { swipe = { x: t.x, y: t.y }; return false; }
      if (type === 'end' && swipe) {
        const dx = t.x - swipe.x, dy = t.y - swipe.y;
        swipe = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { turn(dx < 0 ? 1 : -1); return true; }
      }
      return false;
    },
    tap(x, y) {
      const L = S.L;
      if (hit(L.back, x, y)) { G.sfx('tap'); G.go('title'); return; }
      if (hit(L.prev, x, y)) { turn(-1); return; }
      if (hit(L.next, x, y)) { turn(1); return; }
      for (let i = 0; i < L.dots.length; i++) if (hit(L.dots[i], x, y)) { turn(i - page); return; }
      for (const i of L.ids) {
        if (!hit(L['lv' + i], x, y)) continue;
        G.sfx('tap');
        if (G.state.unlocked(i)) G.go('setup', { level: i });
        else G.toast('先通过 ' + LEVELS[i - 1].id + '「' + LEVELS[i - 1].name + '」');
        return;
      }
    },
    draw() {
      const { ctx, W } = G, top = G.top();
      if (!S.L.header) S.L = layout();
      const L = S.L;
      bg(G, 'paper');
      btn(G, L.back, '', { kind: 'ghost', icon: 'back', size: 22, r: 21 });
      heading(ctx, '闯关', W / 2, top + 28, 22);
      // 总星数
      const st = G.state.totalStars() + ' / ' + LEVELS.length * 3;
      ctx.font = font(14, true);
      const tw = ctx.measureText(st).width;
      text(ctx, st, W - 18, top + 28, 14, COLOR.ink, 'right', true);
      icon(ctx, 'star', W - 18 - tw - 11, top + 27, 16, { color: COLOR.red });

      ctx.save();
      ctx.globalAlpha *= 1 - Math.abs(slide) * 0.8;
      ctx.translate(slide * 36, 0);
      drawHeader(L.header);
      const nx = nextIndex();
      for (const i of L.ids) drawCell(L['lv' + i], i, i === nx);
      ctx.restore();

      // 翻页
      btn(G, L.prev, '', { kind: 'ghost', icon: 'back', size: 20, r: 22, disabled: page === 0 });
      btn(G, L.next, '', { kind: 'ghost', icon: 'next', size: 20, r: 22, disabled: page === CH.length - 1 });
      L.dots.forEach((d, i) => text(ctx, i === page ? '●' : '○', d.x + d.w / 2, d.y + d.h / 2, i === page ? 13 : 11, i === page ? COLOR.red : COLOR.inkSoft));
      drawToasts(G, L.prev.y - 24);
    },
  };

  // 章节标题：印章（第几章）、章名、简介、本章星数
  function drawHeader(b) {
    const { ctx } = G, c = CH[page], open = chapterOpen(page);
    const parts = c.name.split(' · '), num = parts.length > 1 ? parts[0].replace('第', '') : String(page + 1);
    const title = parts.length > 1 ? parts.slice(1).join(' · ') : c.name;
    panel(ctx, b, { kind: 'scroll' });
    const ss = b.h - 40;
    seal(ctx, num.slice(0, 4), b.x + 18 + ss / 2, b.y + b.h / 2, ss, { alpha: open ? 1 : 0.4 });
    const tx = b.x + 18 + ss + 16, tw = b.x + b.w - 16 - tx;
    heading(ctx, title, tx, b.y + 32, 22, open ? COLOR.ink : COLOR.inkSoft, 'left');
    // 本章星数 / 锁
    const n = LEVELS.filter(lv => lv.chapter === page).length;
    if (open) {
      const s = chapterStars(page) + '/' + n * 3;
      ctx.font = font(13, true);
      const w = ctx.measureText(s).width;
      text(ctx, s, b.x + b.w - 16, b.y + 32, 13, COLOR.inkSoft, 'right', true);
      icon(ctx, 'star', b.x + b.w - 16 - w - 9, b.y + 31, 14, { color: COLOR.red });
    } else icon(ctx, 'lock', b.x + b.w - 24, b.y + 32, 18, { color: COLOR.inkSoft });
    const desc = open ? c.desc || '' : '通过上一章解锁';
    wrap(ctx, desc, tw, 12, 2).forEach((s, k) => text(ctx, s, tx, b.y + 60 + k * 18, 12, COLOR.inkSoft, 'left'));
  }

  // 关卡格子
  function drawCell(b, i, isNext) {
    const { ctx } = G, lv = LEVELS[i], open = G.state.unlocked(i);
    const down = open && G.press && hit(b, G.press.x, G.press.y);
    const y = b.y + (down ? 2 : 0), cx = b.x + b.w / 2;
    panel(ctx, { x: b.x, y, w: b.w, h: b.h }, { kind: open ? 'paper' : 'slot', on: isNext });
    const fg = isNext ? COLOR.paper : COLOR.ink;
    if (!open) {
      icon(ctx, 'lock', cx, y + b.h * 0.38, 24, { color: 'rgba(0,0,0,0.3)' });
      text(ctx, lv.name, cx, y + b.h * 0.68, 12, 'rgba(0,0,0,0.3)');
      return;
    }
    text(ctx, lv.id, b.x + 10, y + 14, 10, isNext ? 'rgba(244,237,220,0.6)' : COLOR.inkSoft, 'left');
    heading(ctx, String(lv.index + 1), cx, y + b.h * 0.36, Math.min(34, b.h * 0.3), fg);
    text(ctx, lv.name, cx, y + b.h * 0.62, 12, isNext ? COLOR.paper : COLOR.ink, 'center', true);
    if (isNext) text(ctx, '去挑战', cx, y + b.h * 0.83, 11, '#f2c9a0', 'center', true);
    else stars(ctx, G.state.stars(i), 3, cx, y + b.h * 0.83, Math.min(16, b.w / 6));
  }

  return S;
};
