// 游戏主体：加载 → 标题 → 选关 → 游戏（写字板）→ 结算
const glyphs = require('../core/glyphs.js');
const { createRecognizer } = require('../core/recognizer.js');
const { createSession, ROLES, ROLE_NAME, LEVELS } = require('../core/session.js');
const C = require('../core/config.js');
const { COLOR, text, glyph, button, hit, roundRect } = require('./draw.js');
const { createWorldView } = require('./world-view.js');

const RECOG_DELAY = 0.55;   // 停笔多久自动识别（秒）
const SAVE_KEY = 'ccc_progress_v1';

function createGame(P) {
  const { ctx, W, H, dpr } = P;
  const rec = createRecognizer(glyphs);
  let scene = 'loading';
  let progress = P.load(SAVE_KEY, null) || { stars: [] };
  let session = null, wv = null, selected = 'front', resultDelay = 0;
  const pad = { strokes: [], cur: null, touchId: null, timer: 0, cands: [], candRole: null, ghost: null, ghostT: 0 };
  let toasts = [];
  let L = {};          // 当前画面里可点的区域
  let titleT = 0;

  // ---- 布局 ----
  function layout() {
    const top = P.safeTop;
    const worldH = Math.round(H * 0.5);
    const tabsY = worldH + 8, tabH = 66, gap = 8, tabW = (W - 24 - gap * 2) / 3;
    const tabs = {};
    ROLES.forEach((r, i) => { tabs[r] = { x: 12 + i * (tabW + gap), y: tabsY, w: tabW, h: tabH }; });
    const candY = tabsY + tabH + 14, candH = 44, cw = (W - 24 - 5 * 6) / 6;
    const cands = Array.from({ length: 6 }, (_, i) => ({ x: 12 + i * (cw + 6), y: candY, w: cw, h: candH }));
    const padY = candY + candH + 10;
    const size = Math.max(120, Math.min(W - 24, H - padY - 14 - (P.safeBottom || 0)));
    const padRect = { x: (W - size) / 2, y: padY, w: size, h: size };
    return {
      top, world: { x: 0, y: 0, w: W, h: worldH },
      back: { x: 8, y: top + 2, w: 64, h: 34 },
      strip: { x: 16, y: top + 44, w: W - 32, h: 16 },
      tabs, cands, pad: padRect,
      clear: { x: padRect.x + padRect.w - 58, y: padRect.y + 6, w: 52, h: 30 },
    };
  }

  function toast(s, dur) { toasts.push({ s, t: dur || 1.6 }); if (toasts.length > 3) toasts.shift(); }

  function startLevel(i) {
    session = createSession(i);
    wv = createWorldView();
    selected = 'front';
    pad.strokes = []; pad.cur = null; pad.touchId = null; pad.cands = []; pad.ghost = null; pad.timer = 0;
    toasts = [];
    toast(LEVELS[i].tip, 4);
    resultDelay = 0;
    scene = 'play';
  }

  // ---- 识别并换字 ----
  function recognizeNow() {
    const strokes = pad.strokes;
    pad.ghost = strokes; pad.ghostT = 0.5;
    pad.strokes = [];
    if (!strokes.length || !session) return;
    const res = rec.recognize(strokes, 6);
    if (!res.length) return;
    pad.cands = res.map(r => r.char);
    pad.candRole = selected;
    submit(selected, res[0].char);
  }

  function submit(role, ch) {
    const r = session.request(role, ch);
    if (r === 'queued') toast('写好了「' + ch + '」，冷却结束换到' + ROLE_NAME[role]);
    else if (r === 'invalid') toast('「' + ch + '」没法用');
  }

  // ---- 触摸 ----
  P.onTouch((type, touches) => { for (const t of touches) onTouch(type, t); });

  function onTouch(type, t) {
    if (type === 'start') {
      if (scene === 'play' && session && session.state === 'play' && hit(L.pad, t.x, t.y) && !hit(L.clear, t.x, t.y) && pad.touchId == null) {
        pad.touchId = t.id; pad.cur = [[t.x, t.y]]; pad.timer = 0;
      }
      return;
    }
    if (type === 'move') {
      if (t.id === pad.touchId && pad.cur) {
        const last = pad.cur[pad.cur.length - 1];
        if (Math.hypot(t.x - last[0], t.y - last[1]) > 2) pad.cur.push([t.x, t.y]);
      }
      return;
    }
    // end
    if (t.id === pad.touchId && pad.cur) {
      if (pad.cur.length === 1) pad.cur.push([t.x + 1, t.y + 1]);
      pad.strokes.push(pad.cur);
      pad.cur = null; pad.touchId = null; pad.timer = RECOG_DELAY;
      return;
    }
    tap(t.x, t.y);
  }

  function tap(x, y) {
    if (scene === 'title') { if (hit(L.start, x, y)) scene = 'levels'; return; }
    if (scene === 'levels') {
      LEVELS.forEach((lv, i) => { if (hit(L['lv' + i], x, y) && unlocked(i)) startLevel(i); });
      if (hit(L.home, x, y)) scene = 'title';
      return;
    }
    if (scene === 'result') {
      if (hit(L.retry, x, y)) startLevel(session.levelIndex);
      else if (hit(L.next, x, y) && session.levelIndex + 1 < LEVELS.length && unlocked(session.levelIndex + 1)) startLevel(session.levelIndex + 1);
      else if (hit(L.menu, x, y)) scene = 'levels';
      return;
    }
    if (scene === 'play') {
      if (hit(L.back, x, y)) { scene = 'levels'; return; }
      for (const r of ROLES) if (hit(L.tabs[r], x, y)) { selected = r; return; }
      if (hit(L.clear, x, y)) { pad.strokes = []; pad.timer = 0; return; }
      L.cands.forEach((b, i) => {
        if (hit(b, x, y) && pad.cands[i]) submit(pad.candRole || selected, pad.cands[i]);
      });
    }
  }

  const unlocked = i => i === 0 || (progress.stars[i - 1] || 0) > 0;

  // ---- 每帧 ----
  function frame(dt) {
    dt = Math.min(dt, 0.1);
    L = layout();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene === 'loading') return drawLoading();
    if (scene === 'title') return drawTitle(dt);
    if (scene === 'levels') return drawLevels();
    updatePlay(dt);
    drawPlay();
    if (scene === 'result') drawResult();
  }

  function drawLoading() {
    const p = rec.prepare(12);
    ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
    text(ctx, '写字造车', W / 2, H * 0.4, 40, COLOR.ink, 'center', true);
    roundRect(ctx, W * 0.2, H * 0.5, W * 0.6, 10, 5); ctx.fillStyle = COLOR.paperDark; ctx.fill();
    roundRect(ctx, W * 0.2, H * 0.5, W * 0.6 * p, 10, 5); ctx.fillStyle = COLOR.ink; ctx.fill();
    text(ctx, '正在铺开字帖…', W / 2, H * 0.5 + 30, 14, COLOR.inkSoft);
    if (p >= 1) scene = 'title';
  }

  function drawTitle(dt) {
    titleT += dt;
    ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
    const s = Math.min(W * 0.2, 90);
    const word = '写字造车';
    for (let i = 0; i < 4; i++) {
      const bob = Math.sin(titleT * 2 + i) * 4;
      glyph(ctx, glyphs.strokesOf(word[i]), W / 2 + (i - 1.5) * s * 1.05, H * 0.3 + bob, s, i === 3 ? COLOR.red : COLOR.ink, s * 0.09);
    }
    text(ctx, '写任何一个字，它就变成车的零件', W / 2, H * 0.3 + s, 15, COLOR.inkSoft);
    text(ctx, '前轮、后轮、车身，每 3 秒换一个', W / 2, H * 0.3 + s + 26, 15, COLOR.inkSoft);
    L.start = { x: W / 2 - 90, y: H * 0.62, w: 180, h: 54 };
    button(ctx, L.start, '开始闯关', { size: 20, bold: true, r: 27 });
  }

  function drawLevels() {
    ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, W, H);
    text(ctx, '选择关卡', W / 2, L.top + 34, 22, COLOR.ink, 'center', true);
    L.home = { x: 8, y: L.top + 16, w: 64, h: 34 };
    text(ctx, '‹ 返回', L.home.x + 32, L.home.y + 17, 16, COLOR.inkSoft);
    LEVELS.forEach((lv, i) => {
      const b = { x: 20, y: L.top + 70 + i * 84, w: W - 40, h: 72 };
      L['lv' + i] = b;
      const open = unlocked(i);
      roundRect(ctx, b.x, b.y, b.w, b.h, 12);
      ctx.fillStyle = open ? COLOR.panel : COLOR.paperDark; ctx.fill();
      ctx.strokeStyle = open ? COLOR.ink : 'rgba(0,0,0,0.15)'; ctx.lineWidth = 1.5; ctx.stroke();
      text(ctx, lv.name, b.x + 18, b.y + 26, 18, open ? COLOR.ink : COLOR.inkSoft, 'left', true);
      text(ctx, open ? lv.tip : '通过上一关解锁', b.x + 18, b.y + 52, 12, COLOR.inkSoft, 'left');
      const st = progress.stars[i] || 0;
      for (let k = 0; k < 3; k++) text(ctx, '★', b.x + b.w - 70 + k * 22, b.y + 36, 20, k < st ? COLOR.gold : 'rgba(0,0,0,0.15)');
    });
  }

  function updatePlay(dt) {
    if (session.state === 'play') {
      wv.update(session, dt, L.world);
      session.update(dt, wv.view());
      if (pad.timer > 0 && !pad.cur) { pad.timer -= dt; if (pad.timer <= 0) recognizeNow(); }
    }
    for (const e of session.events.splice(0)) {
      if (e.type === 'changed') { toast(ROLE_NAME[e.role] + ' → ' + e.ch, 1.2); P.vibrate(); }
      if (e.type === 'win' || e.type === 'lose') {
        resultDelay = 0.8;
        if (e.type === 'win') {
          progress.stars[session.levelIndex] = Math.max(progress.stars[session.levelIndex] || 0, session.result.stars);
          P.save(SAVE_KEY, progress);
        }
      }
    }
    if (session.state !== 'play' && scene === 'play') { resultDelay -= dt; if (resultDelay <= 0) scene = 'result'; }
    if (pad.ghostT > 0) pad.ghostT -= dt;
    toasts.forEach(t => { t.t -= dt; });
    toasts = toasts.filter(t => t.t > 0);
  }

  function drawPlay() {
    ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, 0, W, H);
    wv.draw(ctx, session);
    drawHud();
    drawPad();
  }

  function drawHud() {
    const s = session, def = s.def;
    // 顶栏
    ctx.fillStyle = 'rgba(244,237,220,0.85)';
    ctx.fillRect(0, 0, W, L.top + 66);
    text(ctx, '‹', L.back.x + 14, L.back.y + 16, 26, COLOR.ink);
    text(ctx, def.name, W / 2, L.top + 19, 15, COLOR.ink, 'center', true);
    text(ctx, s.time.toFixed(1) + ' 秒', 84, L.top + 19, 14, COLOR.inkSoft, 'left');
    text(ctx, '接雨 ' + s.rain.caught(), W - 16, L.top + 19, 14, '#2f5f8f', 'right', true);
    // 进度条和前方地形
    const st = L.strip, fx = s.terrain.finishX;
    roundRect(ctx, st.x, st.y, st.w, st.h, 8); ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fill();
    const tint = { up: '#b08d57', down: '#c9b27f', hills: '#a3906a', steps: '#7d6a4f', pit: '#5a4632', water: '#5b8fbf' };
    for (const f of s.terrain.features) {
      if (!tint[f.type]) continue;
      ctx.fillStyle = tint[f.type];
      ctx.fillRect(st.x + st.w * f.x0 / fx, st.y + 3, Math.max(2, st.w * (f.x1 - f.x0) / fx), st.h - 6);
    }
    for (const z of s.terrain.rains) {
      ctx.fillStyle = 'rgba(47,95,143,0.35)';
      ctx.fillRect(st.x + st.w * z.x0 / fx, st.y - 3, st.w * (z.x1 - z.x0) / fx, 3);
    }
    const cx = st.x + st.w * s.progress();
    ctx.fillStyle = COLOR.red; ctx.beginPath(); ctx.arc(cx, st.y + st.h / 2, 6, 0, Math.PI * 2); ctx.fill();
    const carX = s.phys.x();
    const next = s.terrain.features.find(f => f.x1 > carX + 1 && f.type !== 'flat' && f.x0 - carX < 30);
    if (next) {
      const d = Math.max(0, next.x0 - carX);
      const rainNext = s.terrain.rains.find(z => z.x1 > carX && z.x0 - carX < 30);
      text(ctx, (d < 1 ? '正在过：' : '前方 ' + d.toFixed(0) + ' 米：') + next.label + (rainNext ? (rainNext.x0 <= carX ? ' · 下雨中' : ' · 有雨') : ''), W / 2, st.y + st.h + 14, 13, COLOR.ink);
    }
    // 提示
    let ty = L.world.h * 0.42;
    for (const t of toasts) {
      ctx.globalAlpha = Math.min(1, t.t * 2);
      ctx.font = '15px sans-serif';
      text(ctx, t.s, W / 2, ty, 15, COLOR.ink, 'center', true);
      ty += 24;
      ctx.globalAlpha = 1;
    }
    if (s.stuck() && s.state === 'play') text(ctx, '卡住了？换个轮子或车身试试', W / 2, L.world.h - 18, 14, COLOR.red, 'center', true);
  }

  function drawPad() {
    const s = session;
    ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, L.world.h, W, H - L.world.h);
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, L.world.h, W, 2);
    // 部位选择
    for (const r of ROLES) {
      const b = L.tabs[r], on = r === selected;
      roundRect(ctx, b.x, b.y, b.w, b.h, 10);
      ctx.fillStyle = on ? COLOR.ink : COLOR.panel; ctx.fill();
      ctx.strokeStyle = COLOR.ink; ctx.lineWidth = 1.5; ctx.stroke();
      text(ctx, ROLE_NAME[r], b.x + 30, b.y + b.h / 2, 15, on ? COLOR.paper : COLOR.ink, 'center', true);
      glyph(ctx, glyphs.strokesOf(s.parts[r]), b.x + b.w - 30, b.y + b.h / 2 + 2, 40, on ? COLOR.paper : (r === 'body' ? COLOR.ink : COLOR.red), 4);
      if (s.pending && s.pending.role === r) text(ctx, '待换「' + s.pending.ch + '」', b.x + b.w / 2, b.y + b.h - 8, 11, on ? COLOR.paper : COLOR.red);
    }
    // 冷却条
    const cd = Math.max(0, s.cooldown) / C.CHANGE_COOLDOWN;
    const by = L.tabs.rear.y + L.tabs.rear.h + 4;
    ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fillRect(12, by, W - 24, 4);
    if (cd > 0) { ctx.fillStyle = COLOR.red; ctx.fillRect(12, by, (W - 24) * cd, 4); }
    // 候选字
    L.cands.forEach((b, i) => {
      roundRect(ctx, b.x, b.y, b.w, b.h, 8);
      ctx.fillStyle = pad.cands[i] ? COLOR.panel : 'rgba(255,255,255,0.25)'; ctx.fill();
      if (pad.cands[i]) {
        ctx.strokeStyle = i === 0 ? COLOR.ink : 'rgba(0,0,0,0.2)'; ctx.lineWidth = i === 0 ? 2 : 1; ctx.stroke();
        text(ctx, pad.cands[i], b.x + b.w / 2, b.y + b.h / 2 + 1, 24, COLOR.ink);
      }
    });
    if (!pad.cands.length) text(ctx, '认错了就点这里换', W / 2, L.cands[0].y + L.cands[0].h / 2, 12, COLOR.inkSoft);
    // 写字格
    const p = L.pad;
    roundRect(ctx, p.x, p.y, p.w, p.h, 12);
    ctx.fillStyle = COLOR.panel; ctx.fill();
    ctx.strokeStyle = COLOR.red; ctx.lineWidth = 2; ctx.stroke();
    ctx.save();
    ctx.strokeStyle = 'rgba(168,50,42,0.25)'; ctx.lineWidth = 1;
    if (ctx.setLineDash) ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + p.h / 2); ctx.lineTo(p.x + p.w, p.y + p.h / 2);
    ctx.moveTo(p.x + p.w / 2, p.y); ctx.lineTo(p.x + p.w / 2, p.y + p.h);
    ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.w, p.y + p.h);
    ctx.moveTo(p.x + p.w, p.y); ctx.lineTo(p.x, p.y + p.h);
    ctx.stroke();
    ctx.restore();
    if (!pad.strokes.length && !pad.cur) text(ctx, '在这里写字，换「' + ROLE_NAME[selected] + '」', p.x + p.w / 2, p.y + p.h - 22, 13, COLOR.inkSoft);
    const ink = (list, alpha) => {
      ctx.strokeStyle = 'rgba(31,29,26,' + alpha + ')';
      ctx.lineWidth = Math.max(6, p.w * 0.035); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const st of list) {
        ctx.beginPath();
        st.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
    };
    if (pad.ghost && pad.ghostT > 0) ink(pad.ghost, pad.ghostT);
    ink(pad.strokes, 1);
    if (pad.cur) ink([pad.cur], 1);
    if (pad.strokes.length) button(ctx, L.clear, '清除', { size: 13, fill: 'rgba(0,0,0,0.6)', r: 8 });
  }

  function drawResult() {
    const r = session.result;
    ctx.fillStyle = 'rgba(20,18,15,0.5)'; ctx.fillRect(0, 0, W, H);
    const b = { x: 28, y: H * 0.22, w: W - 56, h: 300 };
    roundRect(ctx, b.x, b.y, b.w, b.h, 16); ctx.fillStyle = COLOR.panel; ctx.fill();
    text(ctx, r.win ? '到达终点' : '没能到终点', W / 2, b.y + 40, 26, r.win ? COLOR.ink : COLOR.red, 'center', true);
    for (let k = 0; k < 3; k++) text(ctx, '★', W / 2 + (k - 1) * 46, b.y + 92, 40, k < r.stars ? COLOR.gold : 'rgba(0,0,0,0.12)');
    const def = session.def;
    text(ctx, '用时 ' + r.time.toFixed(1) + ' 秒（两星：' + def.targetTime + ' 秒内）', W / 2, b.y + 140, 14, COLOR.ink);
    text(ctx, '接雨 ' + r.rain + ' 滴（三星：' + def.targetRain + ' 滴）', W / 2, b.y + 166, 14, COLOR.ink);
    text(ctx, '换了 ' + r.changes + ' 次，用过 ' + r.kinds + ' 个字', W / 2, b.y + 192, 14, COLOR.inkSoft);
    const bw = (b.w - 48) / 3;
    L.retry = { x: b.x + 12, y: b.y + b.h - 66, w: bw, h: 46 };
    L.next = { x: b.x + 24 + bw, y: b.y + b.h - 66, w: bw, h: 46 };
    L.menu = { x: b.x + 36 + bw * 2, y: b.y + b.h - 66, w: bw, h: 46 };
    const hasNext = session.levelIndex + 1 < LEVELS.length && unlocked(session.levelIndex + 1);
    button(ctx, L.retry, '再来', { size: 16 });
    button(ctx, L.next, '下一关', { size: 16, fill: hasNext ? COLOR.red : 'rgba(0,0,0,0.2)' });
    button(ctx, L.menu, '选关', { size: 16, fill: COLOR.inkSoft });
  }

  return { frame, _debug: { get session() { return session; }, startLevel, pad, recognizeNow, get scene() { return scene; }, set scene(v) { scene = v; }, rec } };
}

module.exports = { createGame };
