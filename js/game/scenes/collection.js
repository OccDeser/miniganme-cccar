// 图纸：存下来的车（state.designs()，最新的在前）。两列卡片：车的小图、名字、浮沉、质量，跑过的最好成绩。
// 点一张看大图和数据单；从造车页进来时可以“用这辆”（装到车上回造车页），也可以删掉。多了上下滑（带一点惯性）。
// args：{ back: 返回到哪个场景（默认 title）, backArgs: 给那个场景的参数, pick: 能选一辆带回去（造车页进来） }
const { COLOR, text, hit } = require('../draw.js');
const ui = require('../ui.js');
const P = require('../parts.js');
const LEVELS = require('../../core/levels.js');
const { MODE_NAME } = require('../modes.js');

const COLS = 2, GAP = 8, DRAG = 8;

// 一条最好成绩的字：关卡号 + 星 + 用时；无尽、每日是距离
function bestLine(where, b) {
  if (b.distance != null) return (MODE_NAME[where] || where) + ' ' + b.distance + ' m';
  return where + ' ' + '★'.repeat(b.stars || 0) + (b.time ? ' ' + b.time.toFixed(1) + ' s' : '');
}
// 先关卡（按关卡顺序）后模式
const levelOrder = id => { const i = LEVELS.findIndex(d => d.id === id); return i < 0 ? 999 : i; };
function bestList(g) {
  return Object.keys(g.best || {}).sort((a, b) => levelOrder(a) - levelOrder(b)).map(k => bestLine(k, g.best[k]));
}

module.exports = function createCollection(G) {
  let back = 'title', backArgs = null, pick = false, items = [], contentH = 0, builtW = 0;
  let scroll = 0, vel = 0, drag = null, detail = null;

  function layout() {
    const { W } = G, t = G.top(), btm = G.bottom();
    return {
      back: { x: 4, y: t + 4, w: 44, h: 40 },
      area: { x: 12, y: t + 78, w: W - 24, h: btm - (t + 78) - 10 },
    };
  }

  // 排好每张卡在内容里的位置（相对内容顶部）
  function build(area) {
    const cw = (area.w - GAP * (COLS - 1)) / COLS, ch = Math.round(cw * 0.62 + 64);
    items = G.state.designs().map((g, i) => ({
      g, st: P.carStats(g), best: bestList(g),
      x: (i % COLS) * (cw + GAP), y: Math.floor(i / COLS) * (ch + GAP), w: cw, h: ch,
    }));
    contentH = Math.ceil(items.length / COLS) * (ch + GAP);
    builtW = area.w;
  }

  const maxScroll = () => Math.max(0, contentH - S.L.area.h);
  const clamp = v => Math.max(0, Math.min(maxScroll(), v));

  // 详情：大图、数据单、成绩；按钮“用这辆”（能选时）、“删除”（点两下）
  function detailLayout() {
    const { W, H } = G, w = Math.min(W - 32, 380), h = 380;
    const b = { x: Math.round((W - w) / 2), y: Math.round(Math.max(G.top() + 16, (H - h) / 2)), w, h };
    const by = b.y + h - 16 - 46;
    const r = pick ? ui.row(2, b.x + 16, by, w - 32, 46, 8) : [null, { x: b.x + 16, y: by, w: w - 32, h: 46 }];
    return { box: b, use: r[0], del: r[1], stage: { x: b.x + 16, y: b.y + 52, w: w - 32, h: 116 }, spec: { x: b.x + 16, y: b.y + 178, w: w - 32, h: 66 } };
  }

  function openDetail(it) { detail = { it, confirm: false }; G.sfx('tap'); }

  const S = {
    L: {},
    get scroll() { return scroll; },
    get maxScroll() { return maxScroll(); },
    get detail() { return detail && detail.it.g; },
    get D() { return detail ? detailLayout() : null; },   // 详情的按钮（测试用）
    get items() { return items.map(it => it.g); },
    enter(args) {
      args = args || {};
      back = args.back || 'title'; backArgs = args.backArgs || null; pick = !!args.pick;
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
    // 列表里按下：先记着；拖动超过几像素就当滑动，自己处理（不算点击）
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
      if (detail) {
        const D = detailLayout(), g = detail.it.g;
        if (D.use && hit(D.use, x, y)) {
          G.sfx('tap');
          G.go(back, Object.assign({}, backArgs, { picks: { rear: g.rear, body: g.body, front: g.front } }));
          return;
        }
        if (hit(D.del, x, y)) {
          G.sfx('tap');
          if (!detail.confirm) { detail.confirm = true; return; }
          G.state.deleteDesign(g.id);
          G.toast('删掉了：' + g.name);
          detail = null;
          build(L.area); scroll = clamp(scroll);
          return;
        }
        if (!hit(D.box, x, y)) { detail = null; G.sfx('tap'); }
        return;
      }
      if (hit(L.back, x, y)) { G.sfx('tap'); G.go(back, backArgs); return; }
      if (!hit(L.area, x, y)) return;
      const c = (L.cells || []).find(b => hit(b, x, y));
      if (c) openDetail(c.it);
    },
    draw() {
      const { ctx, W } = G, t = G.top();
      if (!S.L.area) S.L = layout();
      const L = S.L, area = L.area;
      ui.bg(G, 'menu', { deck: Math.round(G.H * 0.92), dim: 0.5 });
      ui.btn(G, L.back, '', { kind: 'bare', icon: 'back', size: 20 });
      ui.heading(ctx, '图纸', 52, t + 25, 22, COLOR.text, 'left');
      ui.mono(ctx, items.length + ' / ' + G.state.maxDesigns, W - 16, t + 25, 14, COLOR.sub, 'right');
      text(ctx, pick ? '点一张图纸，装到车上' : '造车页、结算页都能存图纸', 16, t + 58, 13, COLOR.sub, 'left');

      // 卡片：只画看得见的
      L.cells = [];
      ctx.save();
      ctx.beginPath(); ctx.rect(area.x - 4, area.y, area.w + 8, area.h); ctx.clip();
      for (const it of items) {
        const y = area.y + it.y - scroll;
        if (y > area.y + area.h || y + it.h < area.y) continue;
        const b = { x: area.x + it.x, y, w: it.w, h: it.h, it };
        drawCard(b, it);
        // 只有露出大半的卡才能点
        if (y >= area.y - it.h * 0.3 && y + it.h <= area.y + area.h + it.h * 0.3) L.cells.push(b);
      }
      ctx.restore();
      if (!items.length) {
        ui.icon(ctx, 'book', W / 2, area.y + 70, 34, { color: COLOR.faint });
        ui.heading(ctx, '还没有图纸', W / 2, area.y + 116, 18, COLOR.text, 'center');
        text(ctx, '造车页点「存图纸」，或者跑完在结算页存', W / 2, area.y + 144, 13, COLOR.sub);
      }
      // 滚动条
      const ms = maxScroll();
      if (ms > 0) {
        const bh = Math.max(30, area.h * area.h / contentH), by = area.y + (area.h - bh) * scroll / ms;
        ui.panel(ctx, { x: W - 7, y: by, w: 3, h: bh }, { kind: 'slot', r: 1.5 });
      }
      if (detail) drawDetail();
    },
  };

  // 一张卡：上面车的小图（网格底），下面名字 + 浮沉，质量、接雨，最好成绩
  function drawCard(b, it) {
    const { ctx } = G, g = it.g, st = it.st;
    const down = G.press && !drag && hit(b, G.press.x, G.press.y);
    ui.panel(ctx, b, { fill: down ? 'rgba(34,44,62,0.9)' : null });
    const sb = { x: b.x + 6, y: b.y + 6, w: b.w - 12, h: b.h - 70 };
    ui.panel(ctx, sb, { kind: 'slot', r: 4 });
    ui.carSketch(ctx, g, sb, { pad: 8 });
    const x0 = b.x + 10, x1 = b.x + b.w - 10;
    let y = sb.y + sb.h + 15;
    ui.heading(ctx, g.name, x0, y, 15, COLOR.text, 'left');
    if (st.float) ui.floatBadge(ctx, st.float, x1, y, { right: true, size: 10 });
    y += 20;
    const facts = st.mass.toFixed(1) + ' kg' + (st.rain ? ' · 接雨 ' + st.rain + ' 滴' : '');
    text(ctx, facts, x0, y, ui.fit(ctx, facts, 12, x1 - x0, 'body', 9), COLOR.sub, 'left');
    y += 18;
    const best = it.best.length ? it.best[0] + (it.best.length > 1 ? ' 等 ' + it.best.length + ' 项' : '') : '还没跑出成绩';
    text(ctx, best, x0, y, ui.fit(ctx, best, 11, x1 - x0, 'body', 9), it.best.length ? COLOR.accent : COLOR.faint, 'left');
  }

  function drawDetail() {
    const { ctx } = G, D = detailLayout(), b = D.box, it = detail.it, g = it.g;
    ui.overlay(G, 0.55);
    ui.panel(ctx, b, { kind: 'solid', ticks: true });
    ui.heading(ctx, g.name, b.x + 18, b.y + 28, 20, COLOR.text, 'left');
    const from = g.from ? '存自 ' + (MODE_NAME[g.from] || g.from) : '';
    if (from) text(ctx, from, b.x + b.w - 18, b.y + 28, 12, COLOR.sub, 'right');
    // 试车台：车站在一道地面上
    const st = D.stage, gy = st.y + st.h - 12, c = it.st.box;
    ui.panel(ctx, st, { kind: 'slot', r: 4 });
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(st.x + 8, Math.round(gy), st.w - 16, 1);
    if (c) ui.carPreview(ctx, g, gy, st.x + st.w / 2, Math.min((st.h - 24) / c.h, (st.w - 40) / c.w, 46));
    ui.specTable(ctx, D.spec, it.st);
    // 成绩
    let y = D.spec.y + D.spec.h + 22;
    text(ctx, '最好成绩', b.x + 18, y, 12, COLOR.sub, 'left');
    y += 22;
    const list = it.best.length ? it.best.slice(0, 4) : ['还没跑出成绩（中途重画过的不算）'];
    list.forEach((s, i) => text(ctx, s, b.x + 18 + (i % 2) * (b.w - 36) / 2, y + Math.floor(i / 2) * 22, 13, it.best.length ? COLOR.text : COLOR.faint, 'left'));
    if (D.use) ui.btn(G, D.use, '用这辆', { kind: 'primary', size: 18 });
    ui.btn(G, D.del, detail.confirm ? '再点一次删除' : '删除', { kind: 'ghost', size: 15, color: detail.confirm ? COLOR.danger : null });
  }

  return S;
};
