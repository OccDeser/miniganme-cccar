// 比赛：上面是路（顶栏：暂停、关卡号、进度、用时；左边车重读数和浮沉标，右边前方地形），
// 下面是三个部位卡（车上现在的三个零件）和一排道具：重画、球，每种装置一个（喷射、加力、弹跳……）。
// 开局在顶上放一张关卡介绍卡（关名、提示、三颗星各要什么），几秒后淡出。
// 用“重画”时下面变成画板，比赛慢放：先点要重画的部位，一笔画完就换上，之后一小会儿还能再画一次。
const { createSession, ROLES, ROLE_NAME } = require('../../core/session.js');
const { SKILLS, ORDER } = require('../../core/skills.js');
const C = require('../../core/config.js');
const { COLOR, text, hit } = require('../draw.js');
const { btn, panel, heading, mono, measure, fit, icon, rule, drawStrip, partCard, drawToasts, row, roleRow, weightGauge, floatBadge, partFacts, starReqs, inkBar, ITEM_LABEL, ITEM_ICON } = require('../ui.js');
const { createPad } = require('../pad.js');
const P = require('../parts.js');
const { createWorldView } = require('../world-view.js');
const { runOf, again } = require('../modes.js');
const { ENDLESS_STUCK_END } = require('../../core/endless.js');
const { createPause } = require('../pause.js');
const { createCarWatch } = require('../events.js');
const { createTutorial } = require('../tutorial.js');

const ease = x => x * x * (3 - 2 * x);
const INTRO_T = 3.6;     // 开局介绍卡停留多久（秒）
const PROP_GAP = 2.5;    // 同一种机关提示至少隔几秒（真实时间）
const COMPACT = 5;       // 道具按钮这么多个起，换成上图标、下名字的窄按钮

// 机关的事：提示、音效（参数）、震动（0 不震、1 轻、2 重）。没有 toast 的只出声
const PROP_FX = {
  gateOpen: { toast: '闸门开了', sfx: 'gate', vib: 1 },
  gateClose: { sfx: 'gate', arg: true },
  bridgeBroke: { toast: '桥断了', sfx: 'crack', vib: 2 },
  pontoonSink: { toast: '浮桥被压沉了', sfx: 'fill', vib: 1 },
  springFire: { toast: '弹射', sfx: 'spring', vib: 1 },
  bridgeDown: { toast: '吊桥放下了', sfx: 'gate', arg: true, vib: 1 },
  tankFull: { toast: '水箱满了', sfx: 'fill' },
};

// 旧关卡、无尽之路里的“技能”道具（items.skill、pickup: 'skill'，没写是哪种装置）：按位置挑一种装置换上，
// 不然捡到了也用不了。关卡都改成写装置种类（gadgets、pickup: 'jump'）以后这里就用不到了
const legacyGadget = x => ORDER[Math.floor(Math.max(0, x) / 7) % ORDER.length];

module.exports = function createPlay(G) {
  let session = null, wv = null, run = null, level = -1, def = null, picks = null, stats = null;
  let selected = 'body', swapAnim = 0, resultDelay = 0, bottomGrad = null, gradKey = '', intro = 0;
  let gadgetKinds = [], propLast = {};

  // 重画：抬手就把这一笔交给 session（第一笔扣一个道具，之后一小会儿内再画不扣）
  const pad = createPad(G, (spec, info) => {
    const s = session;
    if (!s || !s.swap || s.state !== 'play') return;
    if (!spec || !P.shapeOf(spec, s.swap.role)) { G.toast(info.len < 0.05 ? '按住拖动，一笔画出' + ROLE_NAME[s.swap.role] : '太短了，至少画 ' + C.MIN_STROKE + ' 米'); return; }
    const r = s.swapWrite(spec);
    if (r === 'invalid') G.toast('这一笔装不上，再画一次');
    else if (r === 'closed') G.toast('重画的时间过了');
  });

  // 暂停菜单（js/game/pause.js）和入水、落地、扶正的音效（js/game/events.js）
  const menu = createPause(G, {
    session: () => session, pad,
    retry: () => G.go('play', Object.assign(again(run), { picks })),
    edit: () => G.go('setup', again(run)),
    quit: () => (run.endless ? G.go('title') : G.go('levels', { level })),
  });
  const watch = createCarWatch(G);

  // 下面一块的高度：部位卡 + 道具 + 状态一行
  const hud = tall => ({ card: tall ? 72 : 64, item: tall ? 50 : 46 });

  // 道具一排：重画、球，再是这一局有过的装置（用完了按钮还在，灰掉）；一种装置都没有就放一个灰的“装置”
  function itemKeys() {
    const s = session;
    for (const k of ORDER) if (s.gadgets[k] > 0 && gadgetKinds.indexOf(k) < 0) gadgetKinds.push(k);
    const g = ORDER.filter(k => gadgetKinds.indexOf(k) >= 0);
    return ['swap', 'ball'].concat(g.length ? g : ['gadget']);
  }

  function layout() {
    const { W } = G, t = G.top(), btm = G.bottom(), tall = btm - t > 700, h = hud(tall);
    const normal = btm - (10 + h.card + 8 + h.item + 8 + 22 + 8);
    const worldH = Math.round(normal + (G.H * 0.47 - normal) * ease(swapAnim));
    const bar = { x: 12, y: t + 6, w: W - 24, h: 40 };
    const base = {
      top: t, tall, world: { x: 0, y: 0, w: W, h: worldH }, bar,
      pause: { x: bar.x, y: bar.y, w: 44, h: bar.h },
      strip: { x: bar.x + 100, y: bar.y + 12, w: bar.w - 100 - 82, h: 16 },
      chips: bar.y + bar.h + 6,
      weight: { x: bar.x, y: bar.y + bar.h + 6, w: 118, h: 42 },
    };
    if (session && session.swap) {
      // 重画：三个部位 → 画板 → 墨水和“完成”
      const sh = tall ? 50 : 44, stabs = roleRow(W, worldH + 8, sh);
      const dh = 40, dy = btm - 10 - dh;
      const area = { x: 12, y: worldH + 8 + sh + 8, w: W - 24, h: dy - 8 - (worldH + 8 + sh + 8) };
      const pr = pad.layout(area, session.swap.role);
      const done = { x: W - 12 - 112, y: dy, w: 112, h: dh };
      return Object.assign(base, {
        stabs, pad: pr, done,
        ink: { x: 14, y: dy + dh / 2 - 9, w: Math.min(220, done.x - 14 - 16), h: 18 },
      });
    }
    const iy = worldH + 10 + h.card + 8, keys = itemKeys(), items = {};
    row(keys.length, 12, iy, W - 24, h.item, keys.length >= COMPACT ? 6 : 8).forEach((b, i) => { items[keys[i]] = b; });
    return Object.assign(base, { tiles: roleRow(W, worldH + 10, h.card), items, compact: keys.length >= COMPACT, status: { x: 12, y: iy + h.item + 8, w: W - 24, h: 22 } });
  }

  function useItem(key) {
    const s = session;
    if (key === 'gadget') { G.toast('还没有装置，路上的装置箱里能捡到'); return; }
    const gadget = !!SKILLS[key], name = gadget ? SKILLS[key].name : ITEM_LABEL[key];
    if ((gadget ? s.gadgets[key] : s.items[key]) <= 0) { G.toast(gadget ? '「' + name + '」用完了' : '没有「' + name + '」了，路上的道具箱能捡'); return; }
    if (s.busy()) { G.toast('等这个道具用完再用'); return; }
    if (key === 'swap') { pad.reset(); s.beginSwap(selected); return; }
    if (key === 'ball') { s.useBall(); return; }
    if (!s.useGadget(key)) G.toast('现在用不了「' + name + '」');
  }

  function propEvent(e) {
    if (wv.propEvent) wv.propEvent(e);
    const fx = PROP_FX[e.type];
    if (!fx) return;
    const now = session.realTime, last = propLast[e.type];
    if (last != null && now - last < PROP_GAP) return;   // 来回动的机关别一直响
    propLast[e.type] = now;
    if (fx.toast) G.toast(fx.toast, 1.4);
    G.sfx(fx.sfx, fx.arg);
    if (fx.vib) G.vibrate(fx.vib > 1);
  }

  // 处理比赛里发生的事：提示、震动、声音、特效
  function handleEvents() {
    const s = session, carP = () => s.phys.car.body.body.getPosition();
    for (const e of s.events.splice(0)) {
      if (e.type === 'changed') {
        stats = P.carStats(s.parts);
        G.toast(ROLE_NAME[e.role] + '换好了', 1.2); G.vibrate(); G.sfx('swap');
      } else if (e.type === 'pickup') {
        let gadget = e.gadget;
        if (!gadget && e.item === 'skill' && s.items.skill > 0) { gadget = legacyGadget(s.phys.x()); s.items.skill--; s.gadgets[gadget]++; }
        G.toast('捡到「' + (gadget ? SKILLS[gadget].name : ITEM_LABEL[e.item]) + '」', 1.4);
        const p = carP(); wv.puff(p.x, p.y + 1, COLOR.accent); G.vibrate(); G.sfx('pickup');
      } else if (e.type === 'effect') {
        G.toast(e.kind === 'ball' ? '套上球了' : SKILLS[e.kind].name + '！', 1.2); G.vibrate(true);
        G.sfx(e.kind === 'ball' ? 'ball' : e.kind === 'jump' ? 'jump' : 'skill');
        if (e.kind === 'jump') { const p = carP(); wv.puff(p.x, p.y - 1, COLOR.sub); }
      } else if (e.type === 'effect-end' && e.kind === 'ball') { const p = carP(); wv.puff(p.x, p.y, 'rgba(95,196,216,0.8)'); G.sfx('pop'); }
      else if (e.type === 'prop') propEvent(e.prop);
      else if (e.type === 'swap-end') pad.reset();
      else if (e.type === 'win' || e.type === 'lose') {
        resultDelay = 0.8;
        pad.reset();
        G.sfx(e.type);
      }
    }
  }

  const S = {
    L: {},
    pad,
    get session() { return session; },
    get mode() { return run.mode; },
    get stats() { return stats; },
    menu,
    get paused() { return menu.open; },
    // args：{ level: 关卡序号, picks: 开局的三个零件 }；无尽、每日是 { def, mode, picks }（见 modes.js）
    enter(args) {
      run = runOf(args); level = run.level; def = run.def;
      picks = P.normSetup(Object.assign({}, def.start, args.picks));
      session = createSession(run.endless ? def : level, picks);
      for (; session.items.skill > 0; session.items.skill--) session.gadgets[legacyGadget(0)]++;
      stats = P.carStats(session.parts);
      wv = createWorldView(G);
      selected = 'body'; swapAnim = 0; resultDelay = 0; intro = 0; gadgetKinds = []; propLast = {};
      pad.reset(); menu.reset(); G.toasts.length = 0;
      G.audio.setMusic(true, 0.36);
      tut.enter(def);
    },
    update(dt) {
      if (menu.update(dt)) return;
      const s = session;
      swapAnim = Math.max(0, Math.min(1, swapAnim + (s.swap ? dt : -dt) * 5));
      intro += dt;
      S.L = layout();
      if (s.state === 'play' && !tut.paused()) {   // 引导讲解时比赛暂停，画板照常能画
        wv.update(s, s.swap ? dt * C.SWAP_SLOWMO : dt, S.L.world);
        s.update(dt, wv.view());
        watch(s);
      }
      handleEvents();
      tut.update(dt);
      if (s.state !== 'play') {
        resultDelay -= dt;
        if (resultDelay <= 0) G.go('result', Object.assign(again(run), { picks, session: s }), { fade: false });
      }
      S.L = layout();
    },
    // 切到后台时自动暂停
    pause() { menu.show(); },
    touch(type, t) { return !menu.open && !tut.blocks(type, t) && pad.touch(type, t, !!(session && session.swap && session.state === 'play'), [S.L.done]); },
    tap(x, y) {
      const s = session, L = S.L;
      if (menu.tap(x, y)) return;
      if (tut.tap(x, y)) return;
      if (hit(L.pause, x, y)) { if (menu.show()) G.sfx('tap'); return; }
      if (s.state !== 'play') return;
      if (s.swap) {
        if (hit(L.done, x, y)) { G.sfx('tap'); s.endSwap(); return; }
        for (const r of ROLES) {
          if (!hit(L.stabs[r], x, y)) continue;
          if (s.swap.applied && r !== s.swap.role) G.toast('这次只能重画' + ROLE_NAME[s.swap.role]);
          else if (!s.swap.applied) { G.sfx('tap'); s.swapRole(r); selected = r; pad.reset(); }
          return;
        }
        return;
      }
      for (const k in L.items) if (hit(L.items[k], x, y)) { G.sfx('tap'); useItem(k); return; }
      for (const r of ROLES) {
        if (!hit(L.tiles[r], x, y)) continue;
        G.toast(ROLE_NAME[r] + '：' + (partFacts(stats, r) || '—'), 2.2);
        return;
      }
    },
    // bare：只画路和下面的底（结算盖在上面时用，不要顶栏、道具）
    draw(bare) {
      const { ctx, W, H } = G, L = S.L;
      if (!L.world) S.L = layout();
      ctx.fillStyle = COLOR.night; ctx.fillRect(0, 0, W, H);
      wv.draw(ctx, session);
      drawBottom();
      if (bare) return;
      drawHud();
      if (session.swap) drawSwapPanel(); else drawItemPanel();
      tut.draw();
      menu.draw();
    },
  };
  const tut = S.tut = createTutorial(G, 'play', S);

  // 下面一块的底：深色混凝土，顶上一道亮边
  function drawBottom() {
    const { ctx, W, H } = G, y = S.L.world.h;
    const key = H + ':' + y;
    if (gradKey !== key) {
      gradKey = key;
      bottomGrad = ctx.createLinearGradient(0, y, 0, H);
      bottomGrad.addColorStop(0, '#1A212E'); bottomGrad.addColorStop(1, '#0C1018');
    }
    ctx.fillStyle = bottomGrad; ctx.fillRect(0, y, W, H - y);
    rule(ctx, 0, W, y, 'rgba(255,255,255,0.22)');
  }

  // 顶栏：暂停 | 关卡号 | 进度 | 用时；下面左边车重和浮沉，右边前方的地形（无尽多一行最好成绩）
  function drawHud() {
    const { ctx, W } = G, s = session, L = S.L, b = L.bar;
    panel(ctx, b, { kind: 'solid' });
    btn(G, L.pause, '', { kind: 'bare', icon: 'pause', size: 18 });
    ctx.fillStyle = COLOR.line; ctx.fillRect(Math.round(b.x + 44), Math.round(b.y + 10), 1, b.h - 20);
    const carX = s.phys.x(), cy = b.y + b.h / 2;
    if (run.endless) {
      icon(ctx, run.mode === 'daily' ? 'daily' : 'endless', b.x + 70, cy, 20, { color: COLOR.accent });
      drawDistance(carX);
      mono(ctx, Math.floor(Math.max(0, carX)) + ' m', b.x + b.w - 12, cy + 0.5, 19, COLOR.text, 'right');
    } else {
      mono(ctx, def.id || '', b.x + 56, cy + 0.5, 19, COLOR.text, 'left');
      drawStrip(ctx, s.terrain, L.strip, s.progress());
      mono(ctx, s.time.toFixed(1) + 's', b.x + b.w - 12, cy + 0.5, 19, s.time > def.targetTime ? COLOR.danger : COLOR.text, 'right');
    }
    // 小标签
    const chip = (x, label, ic, color, right, dy) => {
      const tw = measure(ctx, label, 12), w = Math.ceil(tw + (ic ? 32 : 18)), cx = right ? x - w : x, y = L.chips + (dy || 0);
      panel(ctx, { x: cx, y, w, h: 24 }, { kind: 'solid', r: 4 });
      if (ic) icon(ctx, ic, cx + 13, y + 12, 13, { color: color || COLOR.accent, fill: ic === 'rain' });
      text(ctx, label, cx + (ic ? 24 : 9), y + 12.5, 12, COLOR.text, 'left');
    };
    // 左边：车重（含水）、接到的水；旁边是按现在的车和车里的水估出来的浮沉
    const wt = s.weight();
    weightGauge(ctx, L.weight, wt);
    if (stats && stats.full) floatBadge(ctx, P.floatOf(stats.shapes, wt.water), L.weight.x + L.weight.w + 6, L.weight.y + 13, { size: 11 });
    const next = s.terrain.features.find(f => f.x1 > carX + 1 && f.type !== 'flat' && f.x0 - carX < 30);
    if (next) {
      const d = Math.max(0, next.x0 - carX);
      const rainNext = s.terrain.rains.find(z => z.x1 > carX && z.x0 - carX < 30);
      chip(b.x + b.w, (d < 1 ? '正在过 ' : '前方 ' + d.toFixed(0) + ' m · ') + next.label + (rainNext ? (rainNext.x0 <= carX ? ' · 下雨' : ' · 有雨') : ''), null, null, true);
    }
    // 无尽、每日：最好成绩放在右边第二行
    if (run.endless) {
      const best = G.state.best(run.mode, def.day);
      chip(b.x + b.w, best ? '最好 ' + best + ' m' : '第一趟', 'flag', COLOR.text, true, next ? 30 : 0);
    }
    const ib = drawIntro();
    drawToasts(G, ib ? ib.y + ib.h + 24 : L.weight.y + L.weight.h + 26);
    // 画面下方的状态：重画、卡住
    let msg = null;
    if (s.swap) {
      const left = s.swapLeft();
      msg = left == null ? '慢放中 · 重画' + ROLE_NAME[s.swap.role] : '不满意可以再画一次 · ' + left.toFixed(1) + ' s';
    } else if (s.stuck() && s.state === 'play') {
      const any = s.canUse('swap') || s.canUse('ball') || ORDER.some(k => s.canUseGadget(k));
      const left = Math.max(0, Math.ceil(ENDLESS_STUCK_END - s.phys.car.stuckTime));
      msg = run.endless ? (any ? '卡住了？用个道具试试 · ' : '卡住了 · ') + left + ' 秒后结束' : any ? '卡住了？用个道具试试' : '卡住了，可以点左上角暂停，回去改车';
    }
    if (msg) {
      const tw = Math.ceil(measure(ctx, msg, 14) + 28), y = L.world.h - 40;
      panel(ctx, { x: Math.round(W / 2 - tw / 2), y, w: tw, h: 30 }, { kind: 'solid', on: true });
      text(ctx, msg, W / 2, y + 15.5, 14, COLOR.accent, 'center');
    }
  }

  // 开局介绍卡：关卡号 + 关名、提示、三颗星各要什么（无尽、每日没有星）。新手引导开着时不画。返回卡片的框
  function drawIntro() {
    if (intro >= INTRO_T || tut.active || session.swap) return null;
    const { ctx, W } = G, L = S.L, endless = run.endless;
    const w = Math.min(W - 24, 360), h = endless ? 64 : 104, x = Math.round((W - w) / 2), y = L.chips + (endless ? 62 : 52);   // 无尽右边多一行“最好”
    const a = Math.max(0, Math.min(1, intro / 0.25, (INTRO_T - intro) / 0.45));
    ctx.save();
    ctx.globalAlpha *= a;
    panel(ctx, { x, y, w, h }, { kind: 'solid' });
    ctx.fillStyle = COLOR.accent; ctx.fillRect(x + 1, y + 10, 2, h - 20);
    const id = def.id || (run.mode === 'daily' ? 'DAILY' : 'ENDLESS');
    const iw = mono(ctx, id, x + 16, y + 21, 16, COLOR.accent, 'left');
    heading(ctx, def.name || '', x + 16 + iw + 10, y + 20, 18, COLOR.text, 'left');
    const tip = def.tip || '';
    text(ctx, tip, x + 16, y + 46, fit(ctx, tip, 13, w - 32, 'body', 10), COLOR.sub, 'left');
    if (!endless) {
      rule(ctx, x + 12, x + w - 12, y + 64);
      starReqs(ctx, { x: x + 6, y: y + 66, w: w - 12, h: 34 }, def);
    }
    ctx.restore();
    return { x, y, w, h };
  }

  // 无尽、每日：进度条只画到车前面一段（有最好成绩就画到它后面一点，插一面旗）
  function drawDistance(carX) {
    const { ctx } = G, st = S.L.strip;
    const best = G.state.best(run.mode, def.day), maxX = Math.max(120, carX + 60, best ? best + 15 : 0);
    drawStrip(ctx, session.terrain, st, carX / maxX, maxX);
    if (best) icon(ctx, 'flag', st.x + st.w * best / maxX + 1, st.y + 2, 12, { color: COLOR.accent, lw: 1.1 });
  }

  // 一个道具按钮：图标 + 名字，右上角剩几个；窄按钮是图标在上、名字在下
  function itemButton(key, b, compact) {
    const { ctx } = G, s = session;
    let label, ic, n, ok;
    if (key === 'gadget') { label = '装置'; ic = 'skill'; n = 0; ok = false; }
    else if (SKILLS[key]) { label = SKILLS[key].name; ic = key; n = s.gadgets[key]; ok = s.canUseGadget(key); }
    else { label = ITEM_LABEL[key]; ic = ITEM_ICON[key]; n = s.items[key]; ok = s.canUse(key); }
    if (compact) {
      btn(G, b, '', { disabled: !ok });
      icon(ctx, ic, b.x + b.w / 2, b.y + b.h * 0.38, 17, { color: ok ? COLOR.accent : COLOR.faint });
      text(ctx, label, b.x + b.w / 2, b.y + b.h - 11, 11, ok ? COLOR.text : COLOR.faint, 'center');
      mono(ctx, '×' + n, b.x + b.w - 4, b.y + 9, 10, ok ? COLOR.sub : COLOR.faint, 'right');
    } else {
      btn(G, b, label, { icon: ic, size: 16, disabled: !ok, iconColor: COLOR.accent });
      mono(ctx, '×' + n, b.x + b.w - 8, b.y + 11, 12, ok ? COLOR.sub : COLOR.faint, 'right');
    }
  }

  function drawItemPanel() {
    const { ctx } = G, s = session, L = S.L;
    for (const r of ROLES) partCard(ctx, L.tiles[r], r, stats.shapes[r]);
    for (const k in L.items) itemButton(k, L.items[k], L.compact);
    // 道具效果剩余时间
    const e = s.effect(), st = L.status;
    if (e && s.state === 'play') {
      const name = e.kind === 'ball' ? '球' : SKILLS[e.kind].name, f = Math.max(0, e.t / e.total);
      text(ctx, name, st.x, st.y + st.h / 2, 12, COLOR.text, 'left');
      const x0 = st.x + 40, w = st.w - 40 - 48;
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x0, Math.round(st.y + st.h / 2 - 1), w, 3);
      ctx.fillStyle = e.kind === 'ball' ? COLOR.water : COLOR.accent; ctx.fillRect(x0, Math.round(st.y + st.h / 2 - 1), Math.round(w * f), 3);
      mono(ctx, Math.max(0, e.t).toFixed(1) + ' s', st.x + st.w, st.y + st.h / 2, 13, COLOR.text, 'right');
    } else {
      text(ctx, '点道具使用 · 点零件看数据', G.W / 2, st.y + st.h / 2, 12, COLOR.sub);
    }
  }

  // 重画：三个部位（换上以后只能改这一个）、画板（车身画板上淡淡画着两个轮子）、墨水、完成 / 取消
  function drawSwapPanel() {
    const { ctx } = G, s = session, w = s.swap, L = S.L;
    for (const r of ROLES) partCard(ctx, L.stabs[r], r, stats.shapes[r], { on: r === w.role, dim: !!w.applied && r !== w.role });
    pad.draw({ part: s.parts[w.role], wheels: s.parts, ghost: tut.ghost(), hint: w.applied ? '还可以再画一次' : '一笔画出新的' + ROLE_NAME[w.role], on: true });
    const ink = pad.ink();
    inkBar(ctx, L.ink, 1 - (ink.used || 0) / ink.max);   // 这一笔还能画多长
    btn(G, L.done, w.applied ? '完成' : '取消', { kind: w.applied ? 'primary' : 'glass', size: w.applied ? 17 : 15 });
  }

  return S;
};
