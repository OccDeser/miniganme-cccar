// 造车：三笔画一辆车（后轮、车身、前轮各一笔），抬手就定型，再画一笔就是重画。
// 从上到下：顶栏（返回、关名、图纸）→ 这一关的提示、路况和三颗星的要求 → 试车台上装好的车（带尺寸）→ 数据单
// （质量、浮沉、气舱、接雨、离地、两个轮子的半径和水性）→ 三张部位卡（选要画哪个）→ 一排模板（预设零件，点一下就套用）→
// 画板（画的就是零件的实际大小，左上是墨水）→ 存图纸 / 出发。
// 关卡默认的车（def.start）进来就装好了，玩家上次用的车盖在上面；从图纸里选的车用 args.picks 带进来。
// args：闯关 { level }；无尽、每日 { def, mode }（见 modes.js）；都可以再带 picks
const { ROLE_NAME } = require('../../core/session.js');
const { ORDER } = require('../../core/skills.js');
const { buildTerrain } = require('../../core/terrain.js');
const { wheelNames, bodyNames } = require('../../core/presets.js');
const C = require('../../core/config.js');
const { COLOR, text, hit, drawPartThumb } = require('../draw.js');
const ui = require('../ui.js');
const { createPad } = require('../pad.js');
const P = require('../parts.js');
const { runOf, again } = require('../modes.js');
const { ENDLESS_STUCK_END } = require('../../core/endless.js');
const { createTutorial } = require('../tutorial.js');

const ENDLESS_PREVIEW = 160;   // 无尽和每日：路况只画前面这么多米
const DRAG = 8;                // 模板条拖动多远算滑动（像素）
const ROLES = P.ROLES;

module.exports = function createSetup(G) {
  let run = null, def = null, terrain = null, picks = null, stats = null, selected = 'rear';
  let scroll = { wheel: 0, body: 0 }, drag = null, flash = null;

  // 画完一笔：太短不要，能用就装上
  const pad = createPad(G, (spec, info) => {
    const role = pad.role, sh = spec && P.shapeOf(spec, role);
    if (!sh) { G.toast(info.len < 0.05 ? '按住拖动，一笔画出' + ROLE_NAME[role] : '太短了，至少画 ' + C.MIN_STROKE + ' 米'); return; }
    setPart(role, spec);
    flash = { s: strokeNote(role, sh), t: 2 };
    G.sfx('part');
  });

  function setPart(role, spec) {
    picks[role] = spec;
    G.state.setPicks(run.key, picks);
    stats = P.carStats(picks);
  }

  // 画完一笔的一句话：闭合（气舱）还是开口（接雨、划水）
  function strokeNote(role, sh) {
    if (role === 'body') {
      if (sh.closed) return '闭合 · 气舱 ' + sh.airArea.toFixed(1) + ' m²';
      return stats.rain ? '开口朝上 · 能接 ' + stats.rain + ' 滴雨' : '开口 · 不接雨';
    }
    const t = stats.traits[role];
    return (sh.closed ? '闭合' : '开口') + (t ? ' · 划水' + t.划水 + (t.浮 ? ' · 会浮' : '') : '');
  }

  const kindOf = role => (role === 'body' ? 'body' : 'wheel');
  const names = role => (role === 'body' ? bodyNames : wheelNames);

  function layout() {
    const { W } = G, t = G.top(), btm = G.bottom(), tall = btm - t > 700;
    const x = 12, w = W - 24;
    const info = { x, y: t + 48, w, h: tall ? 76 : 66 };
    const stage = { x: 0, y: info.y + info.h, w: W, h: tall ? 118 : 90 };
    const deck = stage.y + stage.h;
    const spec = { x, y: deck + 8, w, h: tall ? 70 : 60 };
    const cardH = tall ? 46 : 40;
    const tabs = ui.roleRow(W, spec.y + spec.h + 8, cardH);
    const tpl = { x, y: tabs.rear.y + cardH + 6, w, h: tall ? 42 : 36 };
    const btnH = tall ? 50 : 46, btnY = btm - 10 - btnH;
    const area = { x, y: tpl.y + tpl.h + 8, w, h: btnY - 8 - (tpl.y + tpl.h + 8) };
    const pr = pad.layout(area, selected);
    const sw = Math.round(w * 0.34);
    // 模板：一排小卡（缩略图 + 名字），横着滑
    const cw = tall ? 84 : 78, list = names(selected), sc = scroll[kindOf(selected)];
    const chips = list.map((name, i) => ({ name, x: tpl.x + 4 + i * (cw + 6) - sc, y: tpl.y + 4, w: cw, h: tpl.h - 8 }));
    return {
      tall, info, stage, deck, spec, tabs, tpl, chips,
      tplMax: Math.max(0, list.length * (cw + 6) + 2 - tpl.w),
      back: { x: 4, y: t + 4, w: 44, h: 40 },
      designs: { x: W - 12 - 84, y: t + 7, w: 84, h: 34 },
      pad: pr, ink: { x: pr.x + 12, y: pr.y + 8, w: Math.min(170, pr.w * 0.52), h: 18 },
      save: { x, y: btnY, w: sw, h: btnH },
      go: { x: x + sw + 8, y: btnY, w: w - sw - 8, h: btnH },
    };
  }

  const S = {
    L: {},
    pad,
    get picks() { return picks; },
    get stats() { return stats; },
    get selected() { return selected; },
    get mode() { return run.mode; },
    get def() { return def; },
    // 选一个部位来画（测试、引导也用）
    select(role) { if (ROLES.indexOf(role) >= 0 && role !== selected) { selected = role; pad.reset(); flash = null; S.L = layout(); } },
    enter(args) {
      run = runOf(args);
      def = run.def;
      terrain = buildTerrain(def);
      picks = G.state.picksFor(run.key, def);
      if (args.picks) { picks = P.normSetup(Object.assign({}, picks, args.picks)); G.state.setPicks(run.key, picks); }
      stats = P.carStats(picks);
      selected = 'rear'; scroll = { wheel: 0, body: 0 }; drag = null; flash = null;
      pad.reset();
      G.toasts.length = 0;
      tut.enter(def);
      S.L = layout();
    },
    update(dt) {
      if (flash && (flash.t -= dt) <= 0) flash = null;
      S.L = layout();
      tut.update(dt);
    },
    touch(type, t) {
      if (tut.blocks(type, t)) return false;
      if (pad.touch(type, t, true)) return true;
      // 模板条：按下先记着，横着拖超过几像素就是滑动（不算点击）
      const L = S.L;
      if (type === 'start') {
        if (hit(L.tpl, t.x, t.y)) drag = { id: t.id, x0: t.x, last: t.x, moving: false };
        return false;
      }
      if (!drag || t.id !== drag.id) return false;
      if (type === 'move') {
        if (!drag.moving && Math.abs(t.x - drag.x0) > DRAG) { drag.moving = true; G.press = null; }
        if (!drag.moving) return false;
        const k = kindOf(selected);
        scroll[k] = Math.max(0, Math.min(L.tplMax, scroll[k] - (t.x - drag.last)));
        drag.last = t.x;
        return true;
      }
      const moving = drag.moving;
      drag = null;
      return moving;
    },
    tap(x, y) {
      const L = S.L;
      if (tut.tap(x, y)) return;
      if (hit(L.back, x, y)) { G.sfx('tap'); if (run.endless) G.go('title'); else G.go('levels', { level: run.level }); return; }
      if (hit(L.designs, x, y)) { G.sfx('tap'); G.go('collection', { back: 'setup', backArgs: again(run), pick: true }); return; }
      for (const r of ROLES) if (hit(L.tabs[r], x, y)) { G.sfx('tap'); S.select(r); return; }
      if (hit(L.tpl, x, y)) {
        const c = L.chips.find(b => hit(b, x, y));
        if (c) { G.sfx('tap'); setPart(selected, c.name); flash = { s: P.NAMES[c.name] + ' · ' + strokeNote(selected, P.shapeOf(c.name, selected)), t: 1.6 }; }
        return;
      }
      if (hit(L.save, x, y)) { G.sfx('tap'); saveDesign(); return; }
      if (hit(L.go, x, y)) {
        G.sfx('tap');
        const miss = ROLES.filter(r => !stats.shapes[r]);
        if (miss.length) { G.toast('还没画：' + miss.map(r => ROLE_NAME[r]).join('、')); return; }
        G.go('play', Object.assign(again(run), { picks: Object.assign({}, picks) }));
      }
    },
    draw() {
      const { ctx, W } = G;
      if (!S.L.pad) S.L = layout();
      const L = S.L, t = G.top();
      ui.bg(G, 'menu', { deck: L.deck });
      ui.shade(G, L.deck, G.H, 0.55);
      ui.shade(G, 0, L.info.y + L.info.h, 0.35, true);
      // 顶栏
      ui.btn(G, L.back, '', { kind: 'bare', icon: 'back', size: 20 });
      const title = run.endless ? (run.mode === 'daily' ? '每日挑战' : '无尽之路') : ui.levelTitle(def);
      ui.heading(ctx, title, 52, t + 25, ui.fit(ctx, title, 22, L.designs.x - 60, 'title', 15), COLOR.text, 'left');
      ui.btn(G, L.designs, '图纸', { icon: 'book', size: 14 });
      drawInfo(L.info);
      drawStage(L);
      ui.specTable(ctx, L.spec, stats, { on: selected });
      for (const r of ROLES) ui.partCard(ctx, L.tabs[r], r, stats.shapes[r], { on: r === selected });
      drawTemplates(L);
      pad.draw({ part: picks[selected], wheels: picks, ghost: tut.ghost(), hint: '一笔画出' + ROLE_NAME[selected] });
      drawPadOverlay(L);
      ui.btn(G, L.save, '存图纸', { icon: 'save', size: 15 });
      ui.btn(G, L.go, '出发', { kind: 'primary', size: 22, disabled: !stats.full });
      ui.drawToasts(G, L.stage.y + 20);
      tut.draw();
    },
  };
  const tut = S.tut = createTutorial(G, 'setup', S);

  function saveDesign() {
    const r = G.state.saveDesign(picks, def.id || run.mode);
    if (r.incomplete) G.toast('车还没画完');
    else if (r.full) G.toast('图纸满了（' + G.state.maxDesigns + ' 张），先删掉几张');
    else if (!r.fresh) G.toast('图纸里已经有这辆车：' + r.design.name);
    else { G.toast('存进图纸：' + r.design.name); G.sfx('part'); }
  }

  // 这一关：提示 + 带的道具；路况条；三颗星各要什么（无尽、每日是规则和最好成绩）
  function drawInfo(b) {
    const { ctx } = G, x0 = b.x + 12, x1 = b.x + b.w - 12;
    ui.panel(ctx, b);
    const rh = b.h / 3;
    // 带的道具和装置：右上角一排小图标 × 数量
    const carry = [];
    for (const k of ['swap', 'ball']) if (def.items && def.items[k]) carry.push([ui.ITEM_ICON[k], def.items[k]]);
    for (const k of ORDER) if (def.gadgets && def.gadgets[k]) carry.push([k, def.gadgets[k]]);
    if (def.items && def.items.skill) carry.push(['skill', def.items.skill]);   // 旧关卡没写种类的装置
    let cx = x1;
    for (let i = carry.length - 1; i >= 0; i--) {
      const [ic, n] = carry[i];
      cx -= ui.mono(ctx, '×' + n, cx, b.y + rh / 2 + 1, 12, COLOR.sub, 'right') + 15;
      ui.icon(ctx, ic, cx + 6, b.y + rh / 2, 13, { color: COLOR.accent });
      cx -= 8;
    }
    const tip = run.endless ? '越往后越难 · 卡住 ' + ENDLESS_STUCK_END + ' 秒就结束' : def.tip || '';
    text(ctx, tip, x0, b.y + rh / 2, ui.fit(ctx, tip, 13, cx - x0 - 6, 'body', 10), COLOR.text, 'left');
    ui.drawStrip(ctx, terrain, { x: x0, y: b.y + rh, w: b.w - 40, h: rh * 0.9 }, null, run.endless ? ENDLESS_PREVIEW : undefined);
    if (run.endless) {
      const best = G.state.best(run.mode, def.day);
      text(ctx, best ? (run.mode === 'daily' ? '今天最好 ' : '最远 ') + best + ' m' : '还没跑过：能跑多远跑多远', x0, b.y + rh * 2.5, 12, COLOR.sub, 'left');
    } else ui.starReqs(ctx, { x: b.x + 2, y: b.y + rh * 2 - 2, w: b.w - 4, h: rh }, def);
  }

  // 试车台：装好的车站在平台上，旁边标出长和高；比例固定（画大了车就大）
  function drawStage(L) {
    const { ctx, W } = G, st = L.stage, c = stats.box;
    if (!c) {
      text(ctx, '三笔画完，车就装在这里', W / 2, L.deck - st.h / 2, 13, COLOR.sub);
      return;
    }
    let k = Math.min((st.h - 26) / 2.6, W * 0.6 / 5.2);
    k = Math.min(k, (st.h - 12) / c.h);
    const cx = W / 2 - 14;
    const box = ui.carPreview(ctx, picks, L.deck - 1, cx, k);
    if (!box) return;
    // 尺寸：上面一道长度，右边一道高度
    ctx.fillStyle = 'rgba(242,244,247,0.45)';
    const dy = box.y0 - 9;
    if (dy > st.y + 8) {
      ctx.fillRect(Math.round(box.x0), Math.round(dy - 3), 1, Math.round(box.y0 - dy + 1));
      ctx.fillRect(Math.round(box.x1), Math.round(dy - 3), 1, Math.round(box.y0 - dy + 1));
      ui.dim(ctx, box.x0, dy, box.x1, dy, c.w.toFixed(1) + ' m', { ext: 0, size: 11 });
    }
    const vx = box.x1 + 18;
    ctx.fillRect(Math.round(box.x1 - 4), Math.round(box.y0), Math.round(vx - box.x1 + 8), 1);
    ui.dim(ctx, vx, box.y0, vx, L.deck, c.h.toFixed(1) + ' m', { ext: 0, size: 11 });
  }

  // 模板条：选中部位的预设零件，缩略图 + 名字；现在装着的那个黄框。左右两头渐隐，看得出还能滑
  function drawTemplates(L) {
    const { ctx } = G, b = L.tpl, cur = picks[selected];
    ui.panel(ctx, b, { kind: 'slot' });
    ctx.save();
    ctx.beginPath(); ctx.rect(b.x + 1, b.y, b.w - 2, b.h); ctx.clip();
    for (const c of L.chips) {
      if (c.x > b.x + b.w || c.x + c.w < b.x) continue;
      const on = cur === c.name, down = G.press && !drag && hit(c, G.press.x, G.press.y);
      ui.panel(ctx, c, { on, fill: down ? 'rgba(34,44,62,0.9)' : on ? 'rgba(242,194,48,0.08)' : 'rgba(255,255,255,0.03)', r: 4 });
      const s = c.h - 8, sh = P.shapeOf(c.name, selected);
      if (sh) drawPartThumb(ctx, sh, c.x + 4, c.y + 4, s, s, { pad: 1, minWidth: 1.4 });
      text(ctx, P.NAMES[c.name], c.x + s + 9, c.y + c.h / 2, 12, on ? COLOR.accent : COLOR.text, 'left');
    }
    ctx.restore();
    // 两头渐隐
    const sc = scroll[kindOf(selected)];
    const fade = (x, dir) => {
      const g = ctx.createLinearGradient(x, 0, x + dir * 24, 0);
      g.addColorStop(0, 'rgba(9,12,18,0.95)'); g.addColorStop(1, 'rgba(9,12,18,0)');
      ctx.fillStyle = g; ctx.fillRect(Math.min(x, x + dir * 24), b.y + 1, 24, b.h - 2);
    };
    if (sc > 1) fade(b.x + 1, 1);
    if (sc < L.tplMax - 1) fade(b.x + b.w - 1, -1);
  }

  // 画板上：左上墨水（这一笔还能画多长），右上画板的尺寸，下面画完一笔的说明
  function drawPadOverlay(L) {
    const { ctx } = G, p = L.pad, ink = pad.ink();
    const used = ink.used || 0;   // 墨水条是“这一笔还能画多长”：没在画时是满的
    // 墨水和画板尺寸垫一块深底，零件画大了压在上面也看得清
    const ib = L.ink;
    ui.panel(ctx, { x: ib.x - 6, y: ib.y - 3, w: ib.w + 12, h: ib.h + 6 }, { kind: 'solid', r: 4 });
    ui.inkBar(ctx, ib, 1 - used / ink.max);
    const B = pad.box, size = (B.x1 - B.x0).toFixed(1) + ' × ' + (B.y1 - B.y0).toFixed(1) + ' m', sw = ui.measure(ctx, size, 11, 'mono');
    ui.panel(ctx, { x: p.x + p.w - 10 - sw - 6, y: ib.y - 3, w: sw + 12, h: ib.h + 6 }, { kind: 'solid', r: 4 });
    ui.mono(ctx, size, p.x + p.w - 10, ib.y + ib.h / 2 + 0.5, 11, 'rgba(242,244,247,0.6)', 'right');
    if (flash && !pad.cur) {
      const a = Math.min(1, flash.t / 0.3);
      ctx.save();
      ctx.globalAlpha *= a;
      const w = Math.ceil(ui.measure(ctx, flash.s, 13) + 24), fb = { x: Math.round(p.x + p.w / 2 - w / 2), y: p.y + p.h - 36, w, h: 26 };
      ui.panel(ctx, fb, { kind: 'solid', r: 4 });
      text(ctx, flash.s, fb.x + w / 2, fb.y + 13.5, 13, COLOR.accent, 'center');
      ctx.restore();
    }
  }

  return S;
};
