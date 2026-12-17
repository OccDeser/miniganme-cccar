// 选关（选择测试）：顶上章节标签，下面本章的章节卡（章名、项数、星数、这一章典型障碍的示意图），再下面是“测试单”列表：
// 每关一行：编号、名称、地形剖面小图、星级、最好用时；下一关黄框加箭头，没解锁的灰掉加锁。
// 点章节标签或横着滑换章。进来时 args.level 给了就翻到那一关所在的章。
const LEVELS = require('../../core/levels.js');
const { buildTerrain } = require('../../core/terrain.js');
const { COLOR, text, hit } = require('../draw.js');
const { btn, bg, panel, heading, mono, fit, measure, icon, stars, profile, hazard, dim, demoCar, rule, vrule, row, drawToasts } = require('../ui.js');

module.exports = function createLevels(G) {
  let page = 0, slide = 0, swipe = null;
  const CH = LEVELS.CHAPTERS;
  const terrains = new Map();   // 关卡序号 → 地形（画剖面用）
  const terrainOf = i => { if (!terrains.has(i)) terrains.set(i, buildTerrain(LEVELS[i])); return terrains.get(i); };

  const chapterStars = c => LEVELS.filter(lv => lv.chapter === c).reduce((a, lv) => a + G.state.stars(LEVELS.indexOf(lv)), 0);
  const chapterOpen = c => G.state.unlocked(LEVELS.findIndex(lv => lv.chapter === c));
  // 下一关：第一个解锁了还没拿星的关
  const nextIndex = () => LEVELS.findIndex((lv, i) => G.state.unlocked(i) && !G.state.stars(i));
  // 章名去掉“第几章 · ”
  const shortName = c => { const p = c.name.split(' · '); return p.length > 1 ? p.slice(1).join(' · ') : c.name; };

  function layout() {
    const { W } = G, top = G.top(), btm = G.bottom();
    const L = {
      back: { x: 8, y: top + 6, w: 44, h: 40 },
      chapters: row(CH.length, 12, top + 54, W - 24, 40, 0),
    };
    const ids = [];
    LEVELS.forEach((lv, i) => { if (lv.chapter === page) ids.push(i); });
    const n = Math.max(1, ids.length), cardY = top + 54 + 40 + 12, bottom = btm - 12;
    // 章节卡：地方够就带示意图（高屏幕上示意图更大），不够就只留一行标题
    let cardH = 0, gap = 8, rowH = 0;
    for (const h of [172, 140, 118, 64]) {
      cardH = h;
      gap = 8;
      rowH = (bottom - (cardY + h + 12) - gap * (n - 1)) / n;
      if (rowH < 50) { gap = 6; rowH = (bottom - (cardY + h + 12) - gap * (n - 1)) / n; }
      if (rowH >= (h > 140 ? 58 : 50)) break;
    }
    rowH = Math.floor(Math.min(58, rowH));
    L.card = { x: 12, y: cardY, w: W - 24, h: cardH };
    let y = cardY + cardH + 12;
    ids.forEach(i => { L['lv' + i] = { x: 12, y, w: W - 24, h: rowH }; y += rowH + gap; });
    L.ids = ids;
    L.header = L.card;   // 旧名字
    return L;
  }

  function turn(p) {
    p = Math.max(0, Math.min(CH.length - 1, p));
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
      terrains.clear();
      S.L = layout();
    },
    update(dt) {
      slide = slide > 0 ? Math.max(0, slide - dt * 6) : Math.min(0, slide + dt * 6);
      S.L = layout();
    },
    // 横着滑换章；其他触摸交给框架当点击处理
    touch(type, t) {
      if (type === 'start') { swipe = { x: t.x, y: t.y }; return false; }
      if (type === 'end' && swipe) {
        const dx = t.x - swipe.x, dy = t.y - swipe.y;
        swipe = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { turn(page + (dx < 0 ? 1 : -1)); return true; }
      }
      return false;
    },
    tap(x, y) {
      const L = S.L;
      if (hit(L.back, x, y)) { G.sfx('tap'); G.go('title'); return; }
      for (let i = 0; i < L.chapters.length; i++) if (hit(L.chapters[i], x, y)) { turn(i); return; }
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
      if (!S.L.card) S.L = layout();
      const L = S.L;
      bg(G, 'menu', { deck: Math.round(G.H * 0.92), dim: 0.42 });
      btn(G, L.back, '', { kind: 'bare', icon: 'back', size: 20 });
      heading(ctx, '选择测试', 56, top + 27, 28, COLOR.text, 'left');
      // 总星数
      const st = G.state.totalStars() + '/' + LEVELS.length * 3;
      const tw = measure(ctx, st, 16, 'mono');
      mono(ctx, st, W - 16, top + 27, 16, COLOR.text, 'right');
      icon(ctx, 'star', W - 16 - tw - 11, top + 26, 15, { color: COLOR.accent, fill: true });
      drawTabs(L.chapters);

      ctx.save();
      ctx.globalAlpha *= 1 - Math.abs(slide) * 0.8;
      ctx.translate(slide * 36, 0);
      drawCard(L.card);
      const nx = nextIndex();
      for (const i of L.ids) drawRow(L['lv' + i], i, i === nx);
      ctx.restore();
      drawToasts(G, L.card.y + L.card.h + 6);
    },
  };

  // 章节标签：选中的安全黄字 + 下划线，锁着的灰字加锁，中间竖的发丝线隔开
  function drawTabs(tabs) {
    const { ctx, W } = G;
    tabs.forEach((b, i) => {
      const on = i === page, open = chapterOpen(i), name = shortName(CH[i]);
      const room = b.w - 10 - (open ? 0 : 16), fs = fit(ctx, name, 16, room, 'body', 11);
      const tw = measure(ctx, name, fs, 'body'), cx = b.x + b.w / 2 - (open ? 0 : 8);
      const color = on ? COLOR.accent : open ? COLOR.text : COLOR.sub;
      text(ctx, name, cx, b.y + b.h / 2 - 2, fs, color, 'center');
      if (!open) icon(ctx, 'lock', cx + tw / 2 + 10, b.y + b.h / 2 - 2, 13, { color });
      if (on) { ctx.fillStyle = COLOR.accent; ctx.fillRect(Math.round(cx - tw / 2 - 4), Math.round(b.y + b.h - 4), Math.round(tw + 8), 3); }
      if (i) vrule(ctx, b.x, b.y + b.h / 2 - 10, b.y + b.h / 2 + 6);
    });
    rule(ctx, 12, W - 12, tabs[0].y + tabs[0].h - 1);
  }

  // 章节卡：章名、项数、星数；地方够就画这一章最典型的两种障碍
  function drawCard(b) {
    const { ctx } = G, c = CH[page], open = chapterOpen(page);
    const n = LEVELS.filter(lv => lv.chapter === page).length;
    panel(ctx, b);
    const tsz = fit(ctx, c.name, 22, b.w - 150, 'title', 16);
    heading(ctx, c.name, b.x + 16, b.y + 26, tsz, open ? COLOR.text : COLOR.sub, 'left');
    // 右上：几项 | ★ 星数
    const right = b.x + b.w - 14;
    let x = right;
    if (open) {
      const s = chapterStars(page) + '/' + n * 3;
      x -= mono(ctx, s, x, b.y + 26, 16, COLOR.text, 'right');
      icon(ctx, 'star', x - 10, b.y + 25, 14, { color: COLOR.accent, fill: true });
      x -= 22;
    } else {
      icon(ctx, 'lock', x - 7, b.y + 25, 15, { color: COLOR.sub });
      x -= 22;
    }
    vrule(ctx, x - 8, b.y + 17, b.y + 35);
    text(ctx, n + ' 项', x - 18, b.y + 26, 13, COLOR.sub, 'right');
    if (b.h < 100) return;
    const area = { x: b.x + 14, y: b.y + 46, w: b.w - 28, h: b.h - 54 };
    ctx.save();
    if (!open) ctx.globalAlpha *= 0.4;
    diagram(area);
    ctx.restore();
    if (!open) text(ctx, '通过上一章解锁', b.x + b.w / 2, area.y + area.h / 2, 14, COLOR.text, 'center');
  }

  // 本章示意图：左边一辆样车，右边两种最难的障碍（从本章关卡的地形里挑），带尺寸标注
  function diagram(a) {
    const { ctx } = G;
    const pick = { pit: null, steps: null, water: null, hills: null };
    let rain = false;
    for (const lv of LEVELS) {
      if (lv.chapter !== page) continue;
      for (const s of lv.segments) {
        if (s.rain) rain = true;
        if (s.t === 'pit' && (!pick.pit || s.d * s.w > pick.pit.d * pick.pit.w)) pick.pit = s;
        if (s.t === 'steps' && (!pick.steps || s.h > pick.steps.h)) pick.steps = s;
        if (s.t === 'water' && (!pick.water || s.d > pick.water.d)) pick.water = s;
        if (s.t === 'hills' && (!pick.hills || s.amp > pick.hills.amp)) pick.hills = s;
      }
    }
    const show = ['water', 'pit', 'steps', 'hills'].filter(k => pick[k]).slice(0, 2);
    const gy = Math.round(a.y + a.h * 0.6), k = Math.min(a.h * 0.55 / 2.4, 18);
    const carW = 4.5 * k + 8;
    demoCar(ctx, gy - 1, a.x + carW / 2, k);
    // 地面线和每种障碍
    const slots = show.length || 1, sw = (a.w - carW - 10) / slots;
    const line = (x0, x1) => { ctx.fillStyle = 'rgba(242,244,247,0.85)'; ctx.fillRect(Math.round(x0), gy, Math.round(x1 - x0), 1.5); };
    let x = a.x + carW;
    line(a.x - 4, x + 8);
    show.forEach((kind, i) => {
      const s = pick[kind], x0 = x + 8, x1 = a.x + carW + 10 + sw * (i + 1);
      const mid = (x0 + x1) / 2;
      if (kind === 'pit') {
        const w = Math.min(s.w * k * 1.3, sw * 0.6), d = Math.min(s.d * k * 1.3, a.y + a.h - gy - 2), p0 = mid - w / 2;
        line(x0, p0); line(p0 + w, x1);
        ctx.strokeStyle = 'rgba(242,244,247,0.85)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(p0, gy + 0.75); ctx.lineTo(p0, gy + d); ctx.lineTo(p0 + w, gy + d); ctx.lineTo(p0 + w, gy + 0.75); ctx.stroke();
        hazard(ctx, p0 - 3, gy, 3, d, { step: 5 }); hazard(ctx, p0 + w, gy, 3, d, { step: 5 }); hazard(ctx, p0, gy + d - 3, w, 3, { step: 6 });
        dim(ctx, p0, gy - 10, p0 + w, gy - 10, s.w + ' m', { size: 11, ext: 3 });
      } else if (kind === 'steps') {
        const n = Math.min(s.n, 3), sh = Math.min(s.h * k * 1.3, a.h * 0.5 / n), stw = Math.min(sw * 0.55 / n, 26);
        const s0 = mid - stw * n / 2;
        line(x0, s0);
        ctx.strokeStyle = 'rgba(242,244,247,0.85)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(s0, gy + 0.75);
        for (let j = 0; j < n; j++) { ctx.lineTo(s0 + j * stw, gy - (j + 1) * sh); ctx.lineTo(s0 + (j + 1) * stw, gy - (j + 1) * sh); }
        ctx.lineTo(x1, gy - n * sh); ctx.stroke();
        for (let j = 0; j < n; j++) hazard(ctx, s0 + j * stw, gy - (j + 1) * sh, stw, 3, { step: 6 });
        dim(ctx, s0 - 8, gy, s0 - 8, gy - sh, s.h + ' m', { size: 11, ext: 3, left: true });
      } else if (kind === 'water') {
        const w = Math.min(sw * 0.66, Math.max(40, s.w * k * 0.3)), d = Math.min(s.d * k, a.y + a.h - gy - 2), p0 = mid - w / 2;
        line(x0, p0); line(p0 + w, x1);
        ctx.fillStyle = 'rgba(95,196,216,0.28)'; ctx.fillRect(p0, gy + 2, w, d - 2);
        ctx.fillStyle = COLOR.water; ctx.fillRect(Math.round(p0), gy + 2, Math.round(w), 1.5);
        ctx.strokeStyle = 'rgba(242,244,247,0.85)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(p0, gy + 0.75); ctx.lineTo(p0 + d * 0.5, gy + d); ctx.lineTo(p0 + w - d * 0.5, gy + d); ctx.lineTo(p0 + w, gy + 0.75); ctx.stroke();
        dim(ctx, p0 + w + 9, gy + 2, p0 + w + 9, gy + d, s.d + ' m', { size: 11, ext: 3 });
      } else {
        const w = Math.min(sw * 0.7, s.len * k * 0.7), h = Math.min(s.amp * k * 1.6, a.h * 0.45), p0 = mid - w / 2;
        line(x0, p0); line(p0 + w, x1);
        ctx.strokeStyle = 'rgba(242,244,247,0.85)'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let j = 0; j <= 30; j++) { const t = j / 30, yy = gy - h * Math.pow(Math.sin(t * Math.PI * Math.min(2, s.n || 1)), 2); if (j) ctx.lineTo(p0 + w * t, yy); else ctx.moveTo(p0, gy); }
        ctx.stroke();
        dim(ctx, p0 - 8, gy, p0 - 8, gy - h, s.amp + ' m', { size: 11, ext: 3, left: true });
      }
      x = x1;
    });
    if (!show.length) line(x, a.x + a.w);
    // 有雨：右上角几道斜线
    if (rain) {
      ctx.strokeStyle = 'rgba(95,196,216,0.8)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let j = 0; j < 7; j++) { const rx = a.x + a.w - 70 + j * 9; ctx.moveTo(rx + 3, a.y + 2); ctx.lineTo(rx, a.y + 10); }
      ctx.stroke();
    }
  }

  // 测试单的一行：编号 | 名称 | 地形剖面 | 星级 | 最好用时（下一关是箭头，没解锁是锁）
  function drawRow(b, i, isNext) {
    const { ctx } = G, lv = LEVELS[i], open = G.state.unlocked(i);
    const down = open && G.press && hit(b, G.press.x, G.press.y);
    ctx.save();
    if (!open) ctx.globalAlpha *= 0.5;
    const y = b.y + (down ? 1 : 0), cy = y + b.h / 2;
    panel(ctx, { x: b.x, y, w: b.w, h: b.h }, { on: isNext, fill: down ? 'rgba(34,44,62,0.86)' : 'rgba(16,22,33,0.8)' });
    if (isNext) { ctx.fillStyle = COLOR.accent; ctx.fillRect(Math.round(b.x), Math.round(y + 8), 3, Math.round(b.h - 16)); }
    const fs = Math.min(21, Math.round(b.h * 0.4));
    heading(ctx, lv.id, b.x + 14, cy + 1, fs, isNext ? COLOR.accent : COLOR.text, 'left');
    const c1 = b.x + 122, c3 = b.x + b.w - 138, c4 = b.x + b.w - 60;
    text(ctx, lv.name, b.x + 60, cy, fit(ctx, lv.name, 16, c1 - b.x - 66, 'body', 11), COLOR.text, 'left');
    for (const cx of [c1, c3, c4]) vrule(ctx, cx, cy - b.h * 0.24, cy + b.h * 0.24);
    profile(ctx, terrainOf(i), { x: c1 + 10, y: y + 5, w: c3 - c1 - 22, h: b.h - 10 }, { color: open ? 'rgba(242,244,247,0.85)' : COLOR.sub });
    const n = G.state.stars(i);
    if (open && (n || !isNext)) stars(ctx, n, 3, (c3 + c4) / 2, cy, 15, { gap: 1.25 });
    const t = G.state.bestTime(i);
    if (!open) icon(ctx, 'lock', (c4 + b.x + b.w) / 2, cy, 18, { color: COLOR.text });
    else if (isNext && !n) icon(ctx, 'next', (c4 + b.x + b.w) / 2, cy, 20, { color: COLOR.accent, lw: 2 });
    else if (t) mono(ctx, t.toFixed(1) + 's', b.x + b.w - 12, cy, 17, COLOR.text, 'right');
    else text(ctx, '—', (c4 + b.x + b.w) / 2, cy, 14, COLOR.sub);
    ctx.restore();
  }

  return S;
};
