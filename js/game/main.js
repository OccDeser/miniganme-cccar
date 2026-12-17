// 游戏主体：加载 → 标题 → 选关 → 备车（开局前写好三个字）→ 游戏（靠道具应变）→ 结算
const glyphs = require('../core/glyphs.js');
const { createRecognizer } = require('../core/recognizer.js');
const { createSession, ROLES, ROLE_NAME, LEVELS } = require('../core/session.js');
const { SKILLS, ORDER, ITEMS, ITEM_ORDER, skillOf } = require('../core/skills.js');
const { buildShape } = require('../core/shape.js');
const { buildTerrain } = require('../core/terrain.js');
const C = require('../core/config.js');
const { COLOR, text, glyph, drawShape, button, hit, roundRect } = require('./draw.js');
const { createWorldView } = require('./world-view.js');

const RECOG_DELAY = 0.55;   // 停笔多久自动识别（秒）
const SAVE_KEY = 'ccc_progress_v1';
const ease = x => x * x * (3 - 2 * x);
const TINT = { up: '#b08d57', down: '#c9b27f', hills: '#a3906a', steps: '#7d6a4f', pit: '#5a4632', water: '#5b8fbf' };

function createGame(P) {
  const { ctx, W, H, dpr } = P;
  const rec = createRecognizer(glyphs);
  let scene = 'loading', overlay = null;
  const progress = Object.assign({ stars: [], picks: [] }, P.load(SAVE_KEY, null) || {});
  if (!Array.isArray(progress.picks)) progress.picks = [];
  let levelIndex = 0, picks = null, setupTerrain = null;
  let selected = 'front';
  let session = null, wv = null, resultDelay = 0;
  let skillPick = false;    // 正在选激活哪个字的技能
  let swapAnim = 0;         // 写字板展开的程度 0–1
  const pad = { strokes: [], cur: null, touchId: null, timer: 0, cands: [], candRole: null, ghost: null, ghostT: 0 };
  let toasts = [];
  let L = {};               // 当前画面里可点的区域
  let titleT = 0;

  const top = () => P.safeTop;
  const bottom = () => H - (P.safeBottom || 0);

  // ---- 布局 ----
  function candRow(y, h) {
    const cw = (W - 24 - 5 * 6) / 6;
    return Array.from({ length: 6 }, (_, i) => ({ x: 12 + i * (cw + 6), y, w: cw, h }));
  }
  function roleRow(y, h) {
    const gap = 8, w = (W - 24 - gap * 2) / 3, out = {};
    ROLES.forEach((r, i) => { out[r] = { x: 12 + i * (w + gap), y, w, h }; });
    return out;
  }
  function padAt(y, maxBottom) {
    const size = Math.max(110, Math.min(W - 24, maxBottom - y));
    const p = { x: (W - size) / 2, y, w: size, h: size };
    return { pad: p, clear: { x: p.x + p.w - 58, y: p.y + 6, w: 52, h: 30 } };
  }

  function layoutSetup() {
    const t = top(), btm = bottom();
    const ph = Math.round(Math.max(96, Math.min(140, H * 0.17)));
    const preview = { x: 12, y: t + 112, w: W - 24, h: ph };
    const tabs = roleRow(preview.y + ph + 8, 62);
    const candY = tabs.front.y + 62 + 8;
    const btnY = btm - 10 - 48, sw = Math.round((W - 36) * 0.36);
    return Object.assign({
      back: { x: 8, y: t + 4, w: 80, h: 36 },
      strip: { x: 16, y: t + 50, w: W - 32, h: 14 },
      preview, tabs, cands: candRow(candY, 40),
      skills: { x: 12, y: btnY, w: sw, h: 48 },
      go: { x: 24 + sw, y: btnY, w: W - 36 - sw, h: 48 },
    }, padAt(candY + 48, btnY - 8));
  }

  function layoutPlay() {
    const t = top(), btm = bottom();
    const worldH = Math.round(H * 0.64 + (H * 0.47 - H * 0.64) * ease(swapAnim));
    const base = {
      top: t, world: { x: 0, y: 0, w: W, h: worldH },
      back: { x: 8, y: t + 2, w: 64, h: 34 },
      strip: { x: 16, y: t + 44, w: W - 32, h: 16 },
    };
    if (session && session.swap) {
      const stabs = roleRow(worldH + 8, 52), candY = worldH + 68;
      const pd = padAt(candY + 48, btm - 10);
      return Object.assign(base, { stabs, cands: candRow(candY, 40), done: { x: pd.pad.x + 6, y: pd.pad.y + 6, w: 64, h: 30 } }, pd);
    }
    const tiles = roleRow(worldH + 10, 64);
    const iy = worldH + 84, gap = 8, iw = (W - 24 - gap * 2) / 3, items = {};
    ITEM_ORDER.forEach((it, i) => { items[it] = { x: 12 + i * (iw + gap), y: iy, w: iw, h: 84 }; });
    return Object.assign(base, { tiles, items, status: { x: 12, y: iy + 96, w: W - 24, h: 26 } });
  }

  function toast(s, dur) { toasts.push({ s, t: dur || 1.6 }); if (toasts.length > 3) toasts.shift(); }

  function resetPad() {
    pad.strokes = []; pad.cur = null; pad.touchId = null; pad.timer = 0; pad.cands = []; pad.candRole = null; pad.ghost = null;
  }

  // ---- 场景切换 ----
  function openSetup(i) {
    levelIndex = i;
    picks = Object.assign({}, LEVELS[i].start, progress.picks[i] || {});
    setupTerrain = buildTerrain(LEVELS[i]);
    selected = 'front'; resetPad(); toasts = []; overlay = null;
    scene = 'setup';
  }
  function savePicks() { progress.picks[levelIndex] = Object.assign({}, picks); P.save(SAVE_KEY, progress); }

  function startLevel() {
    session = createSession(levelIndex, picks);
    wv = createWorldView();
    selected = 'front'; skillPick = false; swapAnim = 0;
    resetPad(); toasts = [];
    toast(LEVELS[levelIndex].tip, 3.5);
    resultDelay = 0;
    scene = 'play';
  }

  // ---- 写字和识别 ----
  const canWrite = () => (scene === 'setup' && !overlay) || (scene === 'play' && session && session.swap && session.state === 'play');

  function recognizeNow() {
    const strokes = pad.strokes;
    pad.ghost = strokes; pad.ghostT = 0.5;
    pad.strokes = [];
    if (!strokes.length || !canWrite()) return;
    const res = rec.recognize(strokes, 6);
    if (!res.length) return;
    pad.cands = res.map(r => r.char);
    pad.candRole = scene === 'setup' ? selected : session.swap.role;
    choose(pad.cands[0], true);
  }

  // 选定一个字：备车时填进部位；用“换字”时换到车上（之后再选就是纠正）
  function choose(ch, fresh) {
    if (scene === 'setup') {
      picks[pad.candRole || selected] = ch;
      savePicks();
      const k = skillOf(ch);
      if (fresh && k) toast('「' + ch + '」带技能：' + SKILLS[k].name, 1.6);
      return;
    }
    if (scene !== 'play' || !session.swap) return;
    const r = session.swapWrite(ch);
    if (r === 'invalid') toast('「' + ch + '」没法用');
  }

  // ---- 触摸 ----
  P.onTouch((type, touches) => { for (const t of touches) onTouch(type, t); });

  function onTouch(type, t) {
    if (type === 'start') {
      if (canWrite() && hit(L.pad, t.x, t.y) && !hit(L.clear, t.x, t.y) && !hit(L.done, t.x, t.y) && pad.touchId == null) {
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

  function tapCands(x, y) {
    L.cands.forEach((b, i) => { if (hit(b, x, y) && pad.cands[i]) choose(pad.cands[i], false); });
  }

  function tap(x, y) {
    if (overlay) { overlay = null; return; }
    if (scene === 'title') { if (hit(L.start, x, y)) scene = 'levels'; return; }
    if (scene === 'levels') {
      LEVELS.forEach((lv, i) => { if (hit(L['lv' + i], x, y) && unlocked(i)) openSetup(i); });
      if (hit(L.home, x, y)) scene = 'title';
      return;
    }
    if (scene === 'setup') {
      if (hit(L.back, x, y)) { scene = 'levels'; return; }
      for (const r of ROLES) if (hit(L.tabs[r], x, y)) { selected = r; return; }
      if (hit(L.clear, x, y)) { pad.strokes = []; pad.timer = 0; return; }
      if (hit(L.skills, x, y)) { overlay = 'skills'; return; }
      if (hit(L.go, x, y)) { startLevel(); return; }
      tapCands(x, y);
      return;
    }
    if (scene === 'result') {
      const s = session;
      if (hit(L.retry, x, y)) startLevel();
      else if (hit(L.edit, x, y)) openSetup(levelIndex);
      else if (hit(L.next, x, y) && hasNext()) openSetup(levelIndex + 1);
      else if (hit(L.menu, x, y)) scene = 'levels';
      return;
    }
    if (scene === 'play') tapPlay(x, y);
  }

  function tapPlay(x, y) {
    const s = session;
    if (hit(L.back, x, y)) { openSetup(levelIndex); return; }
    if (s.state !== 'play') return;
    if (s.swap) {
      if (hit(L.done, x, y)) { s.endSwap(); return; }
      if (hit(L.clear, x, y)) { pad.strokes = []; pad.timer = 0; return; }
      for (const r of ROLES) {
        if (!hit(L.stabs[r], x, y)) continue;
        if (s.swap.applied) toast('这次只能改' + ROLE_NAME[s.swap.role]);
        else { s.swapRole(r); selected = r; }
        return;
      }
      tapCands(x, y);
      return;
    }
    if (skillPick) {
      skillPick = false;
      for (const r of ROLES) if (hit(L.tiles[r], x, y) && skillOf(s.parts[r])) { s.useSkill(r); return; }
      return;   // 点别处就是取消
    }
    for (const it of ITEM_ORDER) if (hit(L.items[it], x, y)) { useItem(it); return; }
    for (const r of ROLES) {
      if (!hit(L.tiles[r], x, y)) continue;
      const k = skillOf(s.parts[r]);
      toast(ROLE_NAME[r] + '「' + s.parts[r] + '」' + (k ? '：' + SKILLS[k].name + '，' + SKILLS[k].desc : '：没有技能'), 2);
      return;
    }
  }

  function useItem(it) {
    const s = session;
    if (s.items[it] <= 0) { toast('没有「' + ITEMS[it].name + '」了，路上的道具箱能捡'); return; }
    if (s.busy()) { toast('等这个道具用完再用'); return; }
    if (it === 'swap') { resetPad(); s.beginSwap(selected); return; }
    if (it === 'ball') { s.useBall(); return; }
    const roles = s.skillRoles();
    if (!roles.length) { toast('车上没有技能字，开局前可以看「技能字表」'); return; }
    if (roles.length === 1) s.useSkill(roles[0]);
    else { skillPick = true; toast('点一个字，激活它的技能', 1.5); }
  }

  const unlocked = i => i === 0 || (progress.stars[i - 1] || 0) > 0;
  const hasNext = () => levelIndex + 1 < LEVELS.length && unlocked(levelIndex + 1);

  // ---- 每帧 ----
  function frame(dt) {
    dt = Math.min(dt, 0.1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (scene === 'loading') return drawLoading();
    if (scene === 'title') { L = {}; return drawTitle(dt); }
    if (scene === 'levels') { L = { top: top() }; return drawLevels(); }
    if (scene === 'setup') {
      L = layoutSetup();
      updatePad(dt);
      tickToasts(dt);
      drawSetup();
    } else {
      updatePlay(dt);
      L = layoutPlay();
      drawPlay();
      if (scene === 'result') drawResult();
    }
    if (overlay === 'skills') drawSkillsOverlay();
  }

  function updatePad(dt) {
    if (pad.timer > 0 && !pad.cur) { pad.timer -= dt; if (pad.timer <= 0) recognizeNow(); }
    if (pad.ghostT > 0) pad.ghostT -= dt;
  }
  function tickToasts(dt) {
    toasts.forEach(t => { t.t -= dt; });
    toasts = toasts.filter(t => t.t > 0);
  }

  function updatePlay(dt) {
    const s = session;
    swapAnim = Math.max(0, Math.min(1, swapAnim + (s.swap ? dt : -dt) * 5));
    if (s.state === 'play') {
      L = layoutPlay();
      wv.update(s, s.swap ? dt * C.SWAP_SLOWMO : dt, L.world);
      s.update(dt, wv.view());
      updatePad(dt);
    }
    const carP = () => s.phys.car.body.body.getPosition();
    for (const e of s.events.splice(0)) {
      if (e.type === 'changed') { toast(ROLE_NAME[e.role] + ' → ' + e.ch, 1.2); P.vibrate(); }
      else if (e.type === 'pickup') { toast('捡到「' + ITEMS[e.item].name + '」', 1.4); const p = carP(); wv.puff(p.x, p.y + 1, COLOR.gold); P.vibrate(); }
      else if (e.type === 'effect') { toast(e.kind === 'ball' ? '套上球了！' : SKILLS[e.kind].name + '！', 1.2); P.vibrate(); if (e.kind === 'jump') { const p = carP(); wv.puff(p.x, p.y - 1, COLOR.inkSoft); } }
      else if (e.type === 'effect-end' && e.kind === 'ball') { const p = carP(); wv.puff(p.x, p.y, 'rgba(50,100,150,0.8)'); }
      else if (e.type === 'swap-end') resetPad();
      else if (e.type === 'win' || e.type === 'lose') {
        resultDelay = 0.8;
        resetPad(); skillPick = false;
        if (e.type === 'win') {
          progress.stars[levelIndex] = Math.max(progress.stars[levelIndex] || 0, s.result.stars);
          P.save(SAVE_KEY, progress);
        }
      }
    }
    if (s.state !== 'play' && scene === 'play') { resultDelay -= dt; if (resultDelay <= 0) scene = 'result'; }
    tickToasts(dt);
  }

  // ---- 画面：加载、标题、选关 ----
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
    text(ctx, '写三个字，造一辆车：前轮、车身、后轮', W / 2, H * 0.3 + s, 15, COLOR.inkSoft);
    text(ctx, '车怎么跑看字形；路上靠道具应变', W / 2, H * 0.3 + s + 26, 15, COLOR.inkSoft);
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
      for (let k = 0; k < 3; k++) text(ctx, '★', b.x + b.w - 70 + k * 22, b.y + 26, 20, k < st ? COLOR.gold : 'rgba(0,0,0,0.15)');
    });
  }

  // ---- 共用的小部件 ----
  // 进度条：地形颜色、雨区、道具箱；progress 为 0–1 或 null
  function drawStrip(terrain, st, prog) {
    const fx = terrain.finishX;
    roundRect(ctx, st.x, st.y, st.w, st.h, st.h / 2); ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fill();
    for (const f of terrain.features) {
      if (!TINT[f.type]) continue;
      ctx.fillStyle = TINT[f.type];
      ctx.fillRect(st.x + st.w * f.x0 / fx, st.y + 3, Math.max(2, st.w * (f.x1 - f.x0) / fx), st.h - 6);
    }
    for (const z of terrain.rains) {
      ctx.fillStyle = 'rgba(47,95,143,0.35)';
      ctx.fillRect(st.x + st.w * z.x0 / fx, st.y - 3, st.w * (z.x1 - z.x0) / fx, 3);
    }
    for (const p of terrain.pickups) {
      if (p.taken) continue;
      ctx.fillStyle = COLOR.gold;
      ctx.fillRect(st.x + st.w * p.x / fx - 2.5, st.y + st.h + 1, 5, 5);
    }
    if (prog != null) {
      ctx.fillStyle = COLOR.red; ctx.beginPath(); ctx.arc(st.x + st.w * prog, st.y + st.h / 2, 6, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawCands(role) {
    L.cands.forEach((b, i) => {
      roundRect(ctx, b.x, b.y, b.w, b.h, 8);
      ctx.fillStyle = pad.cands[i] ? COLOR.panel : 'rgba(255,255,255,0.25)'; ctx.fill();
      if (!pad.cands[i]) return;
      const cur = role && pad.cands[i] === role;
      ctx.strokeStyle = cur ? COLOR.ink : 'rgba(0,0,0,0.2)'; ctx.lineWidth = cur ? 2 : 1; ctx.stroke();
      text(ctx, pad.cands[i], b.x + b.w / 2, b.y + b.h / 2 + 1, 22, COLOR.ink);
      if (skillOf(pad.cands[i])) { ctx.fillStyle = COLOR.red; ctx.beginPath(); ctx.arc(b.x + b.w - 7, b.y + 7, 3, 0, Math.PI * 2); ctx.fill(); }
    });
  }

  function drawPadBox(hint) {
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
    if (!pad.strokes.length && !pad.cur && hint) text(ctx, hint, p.x + p.w / 2, p.y + p.h - 22, 13, COLOR.inkSoft);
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

  // 部位卡片：部位名、字、技能
  function drawRoleCard(b, role, ch, opt) {
    opt = opt || {};
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fillStyle = opt.on ? COLOR.ink : COLOR.panel; ctx.fill();
    ctx.strokeStyle = opt.glow ? COLOR.red : COLOR.ink; ctx.lineWidth = opt.glow ? 3 : 1.5; ctx.stroke();
    if (opt.dim) { ctx.fillStyle = 'rgba(230,220,196,0.6)'; ctx.fill(); }
    const fg = opt.on ? COLOR.paper : COLOR.ink;
    text(ctx, ROLE_NAME[role], b.x + 10, b.y + 15, 12, opt.on ? COLOR.paper : COLOR.inkSoft, 'left');
    const gs = Math.min(b.h - 12, 44);
    glyph(ctx, glyphs.strokesOf(ch), b.x + b.w - gs / 2 - 8, b.y + b.h / 2 + 2, gs, opt.on ? COLOR.paper : (role === 'body' ? COLOR.ink : COLOR.red), Math.max(3, gs * 0.09));
    const k = skillOf(ch);
    if (k) text(ctx, SKILLS[k].name, b.x + 10, b.y + b.h - 14, 13, opt.on ? '#f2c9a0' : COLOR.red, 'left', true);
    else text(ctx, '—', b.x + 10, b.y + b.h - 14, 12, opt.on ? COLOR.paper : 'rgba(0,0,0,0.25)', 'left');
    return fg;
  }

  // 车身字形的三个特点，帮玩家理解“字形决定怎么跑”
  function bodyTraits(ch) {
    const sh = buildShape(ch, 'body');
    if (!sh) return '';
    let closed = 0;
    for (let i = 0; i < sh.cells.n; i++) if (sh.cells.kind[i] === 2) closed++;
    closed *= sh.cellArea;
    const lv = (v, a, b, s) => (v > b ? s[2] : v > a ? s[1] : s[0]);
    return '浮力' + lv(closed, 0.4, 1.5, '弱中强') + ' · 接雨' + lv(sh.cavityArea, 0.3, 0.8, '少中多') + ' · 重心' + lv(-sh.centroid.y, -0.12, 0.1, '高中低');
  }

  // ---- 备车 ----
  function drawSetup() {
    const def = LEVELS[levelIndex], t = top();
    ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, 0, W, H);
    text(ctx, '‹ 选关', L.back.x + 34, L.back.y + 18, 15, COLOR.inkSoft);
    text(ctx, def.name, W / 2, t + 22, 17, COLOR.ink, 'center', true);
    drawStrip(setupTerrain, L.strip, null);
    // 地形和道具摘要
    const cnt = {};
    for (const f of setupTerrain.features) if (TINT[f.type] && f.type !== 'down') cnt[f.label] = (cnt[f.label] || 0) + 1;
    const terr = Object.entries(cnt).map(([k, v]) => (v > 1 ? k + '×' + v : k)).join(' · ') + (setupTerrain.rains.length ? ' · 有雨' : '');
    text(ctx, '路上：' + terr, W / 2, t + 78, 13, COLOR.ink);
    const it = ITEM_ORDER.filter(k => def.items && def.items[k]).map(k => ITEMS[k].name + '×' + def.items[k]).join(' ');
    text(ctx, '带着：' + (it || '没有道具') + (setupTerrain.pickups.length ? ' · 路上 ' + setupTerrain.pickups.length + ' 个道具箱' : ''), W / 2, t + 98, 12, COLOR.inkSoft);
    // 车的样子
    const pv = L.preview;
    roundRect(ctx, pv.x, pv.y, pv.w, pv.h, 12); ctx.fillStyle = COLOR.paper; ctx.fill();
    const k = Math.min((pv.h - 22) / 3.9, (pv.w - 20) / 5.5);
    const gy = pv.y + pv.h - 12, cx = pv.x + pv.w / 2;
    ctx.strokeStyle = COLOR.groundLine; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pv.x + 12, gy); ctx.lineTo(pv.x + pv.w - 12, gy); ctx.stroke();
    const bs = buildShape(picks.body, 'body'), fs = buildShape(picks.front, 'wheel'), rs = buildShape(picks.rear, 'wheel');
    const wy = gy - C.WHEEL_RADIUS * k;
    if (rs) drawShape(ctx, rs, cx - C.AXLE_X * k, wy, k, 0, COLOR.red);
    if (bs) drawShape(ctx, bs, cx, wy + (bs.bbox.y0 + bs.th) * k, k, 0, COLOR.ink);
    if (fs) drawShape(ctx, fs, cx + C.AXLE_X * k, wy, k, 0, COLOR.red);
    text(ctx, '车身「' + picks.body + '」' + bodyTraits(picks.body), pv.x + 10, pv.y + 13, 11, COLOR.inkSoft, 'left');
    // 三个部位
    for (const r of ROLES) drawRoleCard(L.tabs[r], r, picks[r], { on: r === selected });
    drawCands(picks[pad.candRole || selected]);
    if (!pad.cands.length) text(ctx, '写完会出现候选字，认错了点这里换', W / 2, L.cands[0].y + 20, 12, COLOR.inkSoft);
    drawPadBox('在这里写字，当「' + ROLE_NAME[selected] + '」');
    button(ctx, L.skills, '技能字表', { size: 15, fill: COLOR.inkSoft });
    button(ctx, L.go, '出发', { size: 19, bold: true, fill: COLOR.red });
    drawToasts(L.pad.y + 30);
  }

  function drawSkillsOverlay() {
    ctx.fillStyle = 'rgba(20,18,15,0.55)'; ctx.fillRect(0, 0, W, H);
    const rowH = 58, b = { x: 18, y: Math.max(top() + 10, (H - (96 + ORDER.length * rowH)) / 2), w: W - 36, h: 96 + ORDER.length * rowH };
    roundRect(ctx, b.x, b.y, b.w, b.h, 16); ctx.fillStyle = COLOR.panel; ctx.fill();
    text(ctx, '技能字表', W / 2, b.y + 28, 19, COLOR.ink, 'center', true);
    text(ctx, '这些字带技能，用「技能」道具激活；当轮子还是车身都行', W / 2, b.y + 52, 12, COLOR.inkSoft);
    ORDER.forEach((k, i) => {
      const s = SKILLS[k], y = b.y + 76 + i * rowH;
      text(ctx, s.name, b.x + 16, y + 14, 16, COLOR.red, 'left', true);
      text(ctx, s.desc + (s.time >= 1 ? '（' + s.time + ' 秒）' : ''), b.x + 70, y + 14, 12, COLOR.inkSoft, 'left');
      text(ctx, Array.from(s.chars).join(' '), b.x + 16, y + 38, 18, COLOR.ink, 'left');
    });
    text(ctx, '点任意处关闭', W / 2, b.y + b.h - 14, 12, COLOR.inkSoft);
  }

  // ---- 游戏中 ----
  function drawPlay() {
    ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, 0, W, H);
    wv.draw(ctx, session);
    drawHud();
    ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, L.world.h, W, H - L.world.h);
    ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, L.world.h, W, 2);
    if (session.swap) drawSwapPanel(); else drawItemPanel();
  }

  function drawToasts(y0) {
    let ty = y0;
    for (const t of toasts) {
      ctx.globalAlpha = Math.min(1, t.t * 2);
      text(ctx, t.s, W / 2, ty, 15, COLOR.ink, 'center', true);
      ty += 24;
      ctx.globalAlpha = 1;
    }
  }

  function drawHud() {
    const s = session, def = s.def;
    ctx.fillStyle = 'rgba(244,237,220,0.85)';
    ctx.fillRect(0, 0, W, L.top + 70);
    text(ctx, '‹', L.back.x + 14, L.back.y + 16, 26, COLOR.ink);
    text(ctx, def.name, W / 2, L.top + 19, 15, COLOR.ink, 'center', true);
    drawStrip(s.terrain, L.strip, s.progress());
    const carX = s.phys.x(), st = L.strip, ly = st.y + st.h + 16;
    text(ctx, s.time.toFixed(1) + ' 秒', 16, ly, 13, s.time > def.targetTime ? COLOR.red : COLOR.inkSoft, 'left');
    text(ctx, '接雨 ' + s.rain.caught(), W - 16, ly, 13, '#2f5f8f', 'right', true);
    const next = s.terrain.features.find(f => f.x1 > carX + 1 && f.type !== 'flat' && f.x0 - carX < 30);
    if (next) {
      const d = Math.max(0, next.x0 - carX);
      const rainNext = s.terrain.rains.find(z => z.x1 > carX && z.x0 - carX < 30);
      text(ctx, (d < 1 ? '正在过：' : '前方 ' + d.toFixed(0) + ' 米：') + next.label + (rainNext ? (rainNext.x0 <= carX ? ' · 下雨' : ' · 有雨') : ''), W / 2, ly, 13, COLOR.ink);
    }
    drawToasts(L.top + 100);
    if (s.swap) {
      const left = s.swapLeft();
      text(ctx, left == null ? '慢放中 · 写一个字，换掉' + ROLE_NAME[s.swap.role] : '认错了点候选字纠正 · ' + left.toFixed(1) + ' 秒', W / 2, L.world.h - 16, 14, COLOR.red, 'center', true);
    } else if (skillPick) {
      text(ctx, '点下面一个带技能的字', W / 2, L.world.h - 16, 14, COLOR.red, 'center', true);
    } else if (s.stuck() && s.state === 'play') {
      const any = ITEM_ORDER.some(it => s.canUse(it));
      text(ctx, any ? '卡住了？用个道具试试' : '卡住了，可以点左上角回去改字', W / 2, L.world.h - 16, 14, COLOR.red, 'center', true);
    }
  }

  function drawItemPanel() {
    const s = session;
    const skillRoles = s.skillRoles();
    for (const r of ROLES) {
      const has = skillRoles.indexOf(r) >= 0;
      drawRoleCard(L.tiles[r], r, s.parts[r], { glow: skillPick && has, dim: skillPick && !has });
    }
    for (const it of ITEM_ORDER) {
      const b = L.items[it], n = s.items[it], ok = s.canUse(it);
      roundRect(ctx, b.x, b.y, b.w, b.h, 14);
      ctx.fillStyle = ok ? COLOR.panel : 'rgba(255,255,255,0.35)'; ctx.fill();
      ctx.strokeStyle = ok ? COLOR.red : 'rgba(0,0,0,0.15)'; ctx.lineWidth = ok ? 2.5 : 1.5; ctx.stroke();
      const c = ok ? COLOR.red : 'rgba(0,0,0,0.3)';
      text(ctx, ITEMS[it].icon, b.x + b.w / 2, b.y + 32, 30, c, 'center', true);
      text(ctx, ITEMS[it].name + ' ×' + n, b.x + b.w / 2, b.y + 66, 13, ok ? COLOR.ink : 'rgba(0,0,0,0.35)', 'center', true);
    }
    // 道具效果剩余时间
    const e = s.effect(), st = L.status;
    if (e) {
      const name = e.kind === 'ball' ? '球' : SKILLS[e.kind].name;
      roundRect(ctx, st.x, st.y + 4, st.w, 18, 9); ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fill();
      roundRect(ctx, st.x, st.y + 4, st.w * Math.max(0, e.t / e.total), 18, 9); ctx.fillStyle = e.kind === 'ball' ? 'rgba(50,100,150,0.7)' : 'rgba(168,50,42,0.75)'; ctx.fill();
      text(ctx, name + ' · ' + Math.max(0, e.t).toFixed(1) + ' 秒', W / 2, st.y + 13, 12, COLOR.paper, 'center', true);
    } else {
      text(ctx, '点道具使用 · 点上面的字看技能', W / 2, st.y + 13, 12, COLOR.inkSoft);
    }
  }

  function drawSwapPanel() {
    const s = session, w = s.swap;
    for (const r of ROLES) drawRoleCard(L.stabs[r], r, s.parts[r], { on: r === w.role, dim: w.applied && r !== w.role });
    drawCands(s.parts[w.role]);
    if (!pad.cands.length) text(ctx, '写完自动换上，认错了点这里纠正', W / 2, L.cands[0].y + 20, 12, COLOR.inkSoft);
    drawPadBox(w.applied ? '还可以再写一次纠正' : '写一个字，换掉' + ROLE_NAME[w.role]);
    button(ctx, L.done, w.applied ? '完成' : '取消', { size: 13, fill: w.applied ? COLOR.red : 'rgba(0,0,0,0.6)', r: 8 });
  }

  function drawResult() {
    const r = session.result, def = session.def;
    ctx.fillStyle = 'rgba(20,18,15,0.5)'; ctx.fillRect(0, 0, W, H);
    const b = { x: 28, y: H * 0.2, w: W - 56, h: 340 };
    roundRect(ctx, b.x, b.y, b.w, b.h, 16); ctx.fillStyle = COLOR.panel; ctx.fill();
    text(ctx, r.win ? '到达终点' : '没能到终点', W / 2, b.y + 40, 26, r.win ? COLOR.ink : COLOR.red, 'center', true);
    for (let k = 0; k < 3; k++) text(ctx, '★', W / 2 + (k - 1) * 46, b.y + 92, 40, k < r.stars ? COLOR.gold : 'rgba(0,0,0,0.12)');
    text(ctx, '用时 ' + r.time.toFixed(1) + ' 秒（两星：' + def.targetTime + ' 秒内）', W / 2, b.y + 140, 14, COLOR.ink);
    text(ctx, '接雨 ' + r.rain + ' 滴（三星：' + def.targetRain + ' 滴）', W / 2, b.y + 166, 14, COLOR.ink);
    const su = session.setup;
    text(ctx, '开局 ' + su.rear + su.body + su.front + ' · 用了 ' + r.itemsUsed + ' 个道具', W / 2, b.y + 192, 14, COLOR.inkSoft);
    const bw = (b.w - 36) / 2, bh = 44;
    L.retry = { x: b.x + 12, y: b.y + b.h - 112, w: bw, h: bh };
    L.edit = { x: b.x + 24 + bw, y: b.y + b.h - 112, w: bw, h: bh };
    L.next = { x: b.x + 12, y: b.y + b.h - 58, w: bw, h: bh };
    L.menu = { x: b.x + 24 + bw, y: b.y + b.h - 58, w: bw, h: bh };
    button(ctx, L.retry, '再来', { size: 16 });
    button(ctx, L.edit, '改字', { size: 16, fill: COLOR.inkSoft });
    button(ctx, L.next, '下一关', { size: 16, fill: hasNext() ? COLOR.red : 'rgba(0,0,0,0.2)' });
    button(ctx, L.menu, '选关', { size: 16, fill: COLOR.inkSoft });
  }

  return {
    frame,
    _debug: {
      get session() { return session; }, get scene() { return scene; }, set scene(v) { scene = v; },
      get picks() { return picks; }, get L() { return L; }, get overlay() { return overlay; },
      openSetup, startLevel, pad, recognizeNow, rec,
    },
  };
}

module.exports = { createGame };
