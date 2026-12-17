// 字帖：写过的字（state.data.chars）按笔画数分组排成格子，顶上是总数和技能字发现进度。
// 点一个字看大字、它当车身的特点和技能。字多时上下滑动（带一点惯性）。
// 字一律用 glyph() 画：界面字体只包含界面用到的字。
// args：{ back: 返回到哪个场景（默认 title）, backArgs: 给那个场景的参数 }
const glyphs = require('../../core/glyphs.js');
const { SKILLS, skillOf } = require('../../core/skills.js');
const { COLOR, text, glyph, hit } = require('../draw.js');
const { bg, panel, heading, seal, overlay, bodyTraits } = require('../ui.js');
const { skillProgress } = require('../tutorial.js');

const COLS = 6, GAP = 6, HEAD = 30, DRAG = 8;

// 字形的视觉中心在 (512, 450)，把 1024 见方的格子放到 (cx, cy) 中间
const drawChar = (ctx, strokes, cx, cy, size, color, w) => glyph(ctx, strokes, cx, cy - 62 * size / 1024, size, color, w);

module.exports = function createCollection(G) {
  let back = 'title', backArgs = null, items = [], contentH = 0, builtW = 0, count = 0;
  let scroll = 0, vel = 0, drag = null, detail = null;

  function layout() {
    const t = G.top(), btm = G.bottom();
    return {
      back: { x: 8, y: t + 4, w: 80, h: 36 },
      area: { x: 12, y: t + 80, w: G.W - 24, h: btm - (t + 80) - 10 },
    };
  }

  // 按笔画数分组，算好每个格子在内容里的位置（相对内容顶部）
  function build(area) {
    const groups = new Map();
    const chars = Array.from(G.state.data.chars);
    count = chars.length;
    for (const ch of chars) {
      const st = glyphs.strokesOf(ch), n = st ? st.length : 0;
      if (!groups.has(n)) groups.set(n, []);
      groups.get(n).push(ch);
    }
    const keys = Array.from(groups.keys()).sort((a, b) => (a || 99) - (b || 99));
    const cw = (area.w - GAP * (COLS - 1)) / COLS;
    items = [];
    let y = 0;
    for (const n of keys) {
      const list = groups.get(n);
      items.push({ head: n ? n + ' 画' : '其他', n: list.length, y });
      y += HEAD;
      list.forEach((ch, i) => items.push({ ch, st: glyphs.strokesOf(ch), k: skillOf(ch), x: (i % COLS) * (cw + GAP), y: y + Math.floor(i / COLS) * (cw + GAP), w: cw, h: cw }));
      y += Math.ceil(list.length / COLS) * (cw + GAP) + 6;
    }
    contentH = y;
    builtW = area.w;
  }

  const maxScroll = () => Math.max(0, contentH - S.L.area.h);
  const clamp = v => Math.max(0, Math.min(maxScroll(), v));

  function openDetail(ch) {
    const k = skillOf(ch), st = glyphs.strokesOf(ch);
    detail = { ch, k, st, strokes: st ? st.length : 0, traits: bodyTraits(ch) };
    G.sfx('tap');
  }

  const S = {
    L: {},
    get scroll() { return scroll; },
    get maxScroll() { return maxScroll(); },
    get detail() { return detail; },
    enter(args) {
      back = args.back || 'title'; backArgs = args.backArgs || null;
      scroll = 0; vel = 0; drag = null; detail = null;
      S.L = layout();
      build(S.L.area);
    },
    update(dt) {
      S.L = layout();
      if (builtW !== S.L.area.w) build(S.L.area);
      if (drag) {
        // 拖动时估计速度，松手后接着滑
        vel = vel * 0.6 + (drag.acc / Math.max(dt, 1e-3)) * 0.4;
        drag.acc = 0;
      } else if (Math.abs(vel) > 5) {
        scroll += vel * dt;
        vel *= Math.exp(-dt * 4);
        if (scroll <= 0 || scroll >= maxScroll()) vel = 0;
      } else vel = 0;
      scroll = clamp(scroll);
    },
    // 字帖区里按下：先记着；拖动超过几像素就当滑动，自己处理（不算点击）
    touch(type, t) {
      if (detail) return false;
      if (type === 'start') {
        if (hit(S.L.area, t.x, t.y)) { drag = { id: t.id, y0: t.y, last: t.y, acc: 0, moving: false }; vel = 0; }
        return false;
      }
      if (!drag || t.id !== drag.id) return false;
      if (type === 'move') {
        if (!drag.moving && Math.abs(t.y - drag.y0) > DRAG) { drag.moving = true; G.press = null; }
        if (!drag.moving) return false;
        const dy = t.y - drag.last;
        drag.last = t.y; drag.acc -= dy;
        scroll = clamp(scroll - dy);
        return true;
      }
      const moving = drag.moving;
      drag = null;
      return moving;
    },
    tap(x, y) {
      const L = S.L;
      if (detail) { detail = null; G.sfx('tap'); return; }
      if (hit(L.back, x, y)) { G.sfx('tap'); G.go(back, backArgs); return; }
      if (!hit(L.area, x, y)) return;
      const c = (L.cells || []).find(b => hit(b, x, y));
      if (c) openDetail(c.ch);
    },
    draw() {
      const { ctx, W } = G, t = G.top();
      if (!S.L.area) S.L = layout();
      const L = S.L, area = L.area;
      bg(G, 'paper');
      text(ctx, '‹ 返回', L.back.x + 34, L.back.y + 18, 15, COLOR.inkSoft);
      heading(ctx, '字帖', W / 2, t + 22, 22);
      const p = skillProgress(G.state.data.chars);
      text(ctx, '写过 ' + count + ' 字 · 技能字 已发现 ' + p.found + '/' + p.total, W / 2, t + 58, 14, COLOR.ink);

      // 格子：只画看得见的
      L.cells = [];
      ctx.save();
      ctx.beginPath(); ctx.rect(area.x - 4, area.y, area.w + 8, area.h); ctx.clip();
      for (const it of items) {
        const y = area.y + it.y - scroll;
        if (it.head) {
          if (y > area.y + area.h || y + HEAD < area.y) continue;
          text(ctx, it.head, area.x + 2, y + HEAD / 2, 14, COLOR.inkSoft, 'left', true);
          text(ctx, it.n + ' 字', area.x + area.w - 2, y + HEAD / 2, 12, COLOR.inkSoft, 'right');
          continue;
        }
        if (y > area.y + area.h || y + it.h < area.y) continue;
        const b = { x: area.x + it.x, y, w: it.w, h: it.h, ch: it.ch };
        panel(ctx, b, { r: 8 });
        drawChar(ctx, it.st, b.x + b.w / 2, b.y + b.h / 2, b.w * 0.7, it.k ? COLOR.red : COLOR.ink, Math.max(2.2, b.w * 0.06));
        if (it.k) seal(ctx, SKILLS[it.k].name[0], b.x + b.w - 9, b.y + 9, 13, { round: true });
        // 只有露出大半的格子才能点
        if (y >= area.y - it.h * 0.3 && y + it.h <= area.y + area.h + it.h * 0.3) L.cells.push(b);
      }
      ctx.restore();
      if (!count) {
        text(ctx, '还没写过字', W / 2, area.y + 80, 16, COLOR.inkSoft, 'center', true);
        text(ctx, '在备车页写的字，出发后都会收进字帖', W / 2, area.y + 108, 13, COLOR.inkSoft);
      }
      // 滚动条
      const ms = maxScroll();
      if (ms > 0) {
        const bh = Math.max(30, area.h * area.h / contentH), by = area.y + (area.h - bh) * scroll / ms;
        panel(ctx, { x: W - 6, y: by, w: 3, h: bh }, { kind: 'slot', r: 1.5 });
      }
      if (detail) drawDetail();
    },
  };

  function drawDetail() {
    const { ctx, W, H } = G, d = detail;
    overlay(G, 0.5);
    const size = Math.min(170, W - 150), h = size + 210;
    const b = { x: 24, y: Math.max(G.top() + 16, (H - h) / 2), w: W - 48, h };
    panel(ctx, b, { kind: 'scroll', r: 16 });
    const cy = b.y + 24 + size / 2;
    panel(ctx, { x: W / 2 - size / 2 - 8, y: cy - size / 2 - 8, w: size + 16, h: size + 16 }, { kind: 'slot', r: 10 });
    drawChar(ctx, d.st, W / 2, cy, size, d.k ? COLOR.red : COLOR.ink, Math.max(5, size * 0.06));
    let y = cy + size / 2 + 32;
    text(ctx, d.strokes ? d.strokes + ' 画' : '', W / 2, y, 13, COLOR.inkSoft);
    y += 30;
    text(ctx, '当车身：' + (d.traits || '形状太散，当不了车身'), W / 2, y, 14, COLOR.ink);
    y += 30;
    if (d.k) {
      const s = SKILLS[d.k];
      seal(ctx, s.name, b.x + 40, y + 12, 34);
      text(ctx, '技能：' + s.name + (s.time >= 1 ? '（' + s.time + ' 秒）' : ''), b.x + 68, y + 2, 14, COLOR.red, 'left', true);
      text(ctx, s.desc, b.x + 68, y + 22, 12, COLOR.inkSoft, 'left');
    } else text(ctx, '没有技能', W / 2, y + 10, 14, COLOR.inkSoft);
    text(ctx, '点任意处关闭', W / 2, b.y + b.h - 16, 12, COLOR.inkSoft);
  }

  return S;
};
