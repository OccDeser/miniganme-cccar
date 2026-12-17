// 比赛：上面是路，下面是三个部位和三个道具；用“换字”时下面变成写字板，游戏慢放
const LEVELS = require('../../core/levels.js');
const { createSession, ROLES, ROLE_NAME } = require('../../core/session.js');
const { SKILLS, ITEMS, ITEM_ORDER, skillOf } = require('../../core/skills.js');
const C = require('../../core/config.js');
const { COLOR, text, roundRect, hit } = require('../draw.js');
const { levelTitle, btn, icon, drawStrip, drawCands, drawRoleCard, drawToasts, row, roleRow } = require('../ui.js');
const { createPad } = require('../pad.js');
const { createWorldView } = require('../world-view.js');
const { runOf, again } = require('../modes.js');
const { ENDLESS_STUCK_END } = require('../../core/endless.js');
const { createPause } = require('../pause.js');
const { createCarWatch } = require('../events.js');
const { createTutorial } = require('../tutorial.js');

const ease = x => x * x * (3 - 2 * x);

module.exports = function createPlay(G) {
  let session = null, wv = null, run = null, level = -1, def = null, picks = null;
  let selected = 'front', skillPick = false, swapAnim = 0, resultDelay = 0;

  const pad = createPad(G, ch => {
    if (!session || !session.swap) return;
    const r = session.swapWrite(ch);
    if (r === 'invalid') G.toast('「' + ch + '」没法用');
  });

  // 暂停菜单（js/game/pause.js）和入水、落地、扶正的音效（js/game/events.js）
  const menu = createPause(G, {
    session: () => session, pad,
    retry: () => G.go('play', { level, picks }),
    edit: () => G.go('setup', { level }),
    quit: () => G.go('levels'),
  });
  const watch = createCarWatch(G);

  function layout() {
    const { W, H } = G, t = G.top(), btm = G.bottom();
    const worldH = Math.round(H * 0.64 + (H * 0.47 - H * 0.64) * ease(swapAnim));
    const base = {
      top: t, world: { x: 0, y: 0, w: W, h: worldH },
      pause: { x: 10, y: t + 3, w: 40, h: 32 },
      strip: { x: 16, y: t + 44, w: W - 32, h: 16 },
    };
    if (session && session.swap) {
      const candY = worldH + 68;
      pad.layout(candY + 48, btm - 10);
      return Object.assign(base, {
        stabs: roleRow(W, worldH + 8, 52), cands: row(6, 12, candY, W - 24, 40, 6),
        pad: pad.rect, clear: pad.clear, done: { x: pad.rect.x + 6, y: pad.rect.y + 6, w: 64, h: 30 },
      });
    }
    const iy = worldH + 84, items = {};
    row(3, 12, iy, W - 24, 84, 8).forEach((b, i) => { items[ITEM_ORDER[i]] = b; });
    return Object.assign(base, { tiles: roleRow(W, worldH + 10, 64), items, status: { x: 12, y: iy + 96, w: W - 24, h: 26 } });
  }

  function useItem(it) {
    const s = session;
    if (s.items[it] <= 0) { G.toast('没有「' + ITEMS[it].name + '」了，路上的道具箱能捡'); return; }
    if (s.busy()) { G.toast('等这个道具用完再用'); return; }
    if (it === 'swap') { pad.reset(); s.beginSwap(selected); return; }
    if (it === 'ball') { s.useBall(); return; }
    const roles = s.skillRoles();
    if (!roles.length) { G.toast('车上没有技能字，开局前可以看「技能字表」'); return; }
    if (roles.length === 1) s.useSkill(roles[0]);
    else { skillPick = true; G.toast('点一个字，激活它的技能', 1.5); }
  }

  // 处理比赛里发生的事：提示、震动、声音、特效
  function handleEvents() {
    const s = session, carP = () => s.phys.car.body.body.getPosition();
    for (const e of s.events.splice(0)) {
      if (e.type === 'changed') { G.toast(ROLE_NAME[e.role] + ' → ' + e.ch, 1.2); G.vibrate(); G.sfx('swap'); tut.discover(e.ch); }
      else if (e.type === 'pickup') { G.toast('捡到「' + ITEMS[e.item].name + '」', 1.4); const p = carP(); wv.puff(p.x, p.y + 1, COLOR.gold); G.vibrate(); G.sfx('pickup'); }
      else if (e.type === 'effect') {
        G.toast(e.kind === 'ball' ? '套上球了！' : SKILLS[e.kind].name + '！', 1.2); G.vibrate(true);
        G.sfx(e.kind === 'ball' ? 'ball' : e.kind === 'jump' ? 'jump' : 'skill');
        if (e.kind === 'jump') { const p = carP(); wv.puff(p.x, p.y - 1, COLOR.inkSoft); }
      } else if (e.type === 'effect-end' && e.kind === 'ball') { const p = carP(); wv.puff(p.x, p.y, 'rgba(50,100,150,0.8)'); G.sfx('pop'); }
      else if (e.type === 'swap-end') pad.reset();
      else if (e.type === 'win' || e.type === 'lose') {
        resultDelay = 0.8;
        pad.reset(); skillPick = false;
        G.sfx(e.type);
      }
    }
  }

  const S = {
    L: {},
    pad,
    get session() { return session; },
    get mode() { return run.mode; },
    menu,
    get paused() { return menu.open; },
    // args：{ level: 关卡序号, picks: 开局的三个字 }；无尽、每日是 { def, mode, picks }（见 modes.js）
    enter(args) {
      run = runOf(args); level = run.level; def = run.def; picks = args.picks;
      session = createSession(run.endless ? def : level, picks);
      wv = createWorldView(G);
      selected = 'front'; skillPick = false; swapAnim = 0; resultDelay = 0;
      pad.reset(); menu.reset(); G.toasts.length = 0;
      G.toast(def.tip, 3.5);
      G.state.addChars([picks.front, picks.rear, picks.body]);
      G.audio.setMusic(true, 0.36);
      tut.enter(def);
    },
    update(dt) {
      if (menu.update(dt)) return;
      const s = session;
      swapAnim = Math.max(0, Math.min(1, swapAnim + (s.swap ? dt : -dt) * 5));
      S.L = layout();
      if (s.state === 'play') {
        if (!tut.paused()) {   // 引导讲解时比赛暂停，写字板照常识别
          wv.update(s, s.swap ? dt * C.SWAP_SLOWMO : dt, S.L.world);
          s.update(dt, wv.view());
          watch(s);
        }
        pad.update(dt);
      }
      handleEvents();
      tut.update(dt);
      if (s.state !== 'play') {
        resultDelay -= dt;
        if (resultDelay <= 0) {
          G.state.addChars(Array.from(s.used));
          G.go('result', Object.assign(again(run), { picks, session: s }), { fade: false });
        }
      }
      S.L = layout();
    },
    // 切到后台时自动暂停
    pause() { menu.show(); },
    touch(type, t) { return !menu.open && !tut.blocks(type, t) && pad.touch(type, t, session && session.swap && session.state === 'play', [S.L.done]); },
    tap(x, y) {
      const s = session, L = S.L;
      if (menu.tap(x, y)) return;
      if (tut.tap(x, y)) return;
      if (hit(L.pause, x, y)) { if (menu.show()) G.sfx('tap'); return; }
      if (s.state !== 'play') return;
      if (s.swap) {
        if (hit(L.done, x, y)) { G.sfx('tap'); s.endSwap(); return; }
        if (pad.tap(x, y)) return;
        for (const r of ROLES) {
          if (!hit(L.stabs[r], x, y)) continue;
          if (s.swap.applied) G.toast('这次只能改' + ROLE_NAME[s.swap.role]);
          else { G.sfx('tap'); s.swapRole(r); selected = r; }
          return;
        }
        L.cands.forEach((b, i) => {
          if (!hit(b, x, y) || !pad.cands[i]) return;
          const r = s.swapWrite(pad.cands[i]);
          if (r === 'invalid') G.toast('「' + pad.cands[i] + '」没法用');
        });
        return;
      }
      if (skillPick) {
        skillPick = false;
        for (const r of ROLES) if (hit(L.tiles[r], x, y) && skillOf(s.parts[r])) { s.useSkill(r); return; }
        return;   // 点别处就是取消
      }
      for (const it of ITEM_ORDER) if (hit(L.items[it], x, y)) { G.sfx('tap'); useItem(it); return; }
      for (const r of ROLES) {
        if (!hit(L.tiles[r], x, y)) continue;
        const k = skillOf(s.parts[r]);
        G.toast(ROLE_NAME[r] + '「' + s.parts[r] + '」' + (k ? '：' + SKILLS[k].name + '，' + SKILLS[k].desc : '：没有技能'), 2);
        return;
      }
    },
    draw() {
      const { ctx, W, H } = G, L = S.L;
      if (!L.world) S.L = layout();
      ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, 0, W, H);
      wv.draw(ctx, session);
      drawHud();
      ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, S.L.world.h, W, H - S.L.world.h);
      ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(0, S.L.world.h, W, 2);
      if (session.swap) drawSwapPanel(); else drawItemPanel();
      tut.draw();
      menu.draw();
    },
  };
  const tut = S.tut = createTutorial(G, 'play', S);

  function drawHud() {
    const { ctx, W } = G, s = session, L = S.L;
    ctx.fillStyle = 'rgba(244,237,220,0.85)';
    ctx.fillRect(0, 0, W, L.top + 70);
    btn(G, L.pause, '', { kind: 'paper', icon: 'pause', size: 16, r: 8 });
    text(ctx, levelTitle(def), W / 2, L.top + 19, 15, COLOR.ink, 'center', true);
    const carX = s.phys.x(), st = L.strip, ly = st.y + st.h + 16;
    if (run.endless) drawDistance(carX);
    else {
      drawStrip(ctx, s.terrain, L.strip, s.progress());
      text(ctx, s.time.toFixed(1) + ' 秒', 16, ly, 13, s.time > def.targetTime ? COLOR.red : COLOR.inkSoft, 'left');
      text(ctx, '接雨 ' + s.rain.caught(), W - 16, ly, 13, '#2f5f8f', 'right', true);
    }
    const next = s.terrain.features.find(f => f.x1 > carX + 1 && f.type !== 'flat' && f.x0 - carX < 30);
    if (next) {
      const d = Math.max(0, next.x0 - carX);
      const rainNext = s.terrain.rains.find(z => z.x1 > carX && z.x0 - carX < 30);
      text(ctx, (d < 1 ? '正在过：' : '前方 ' + d.toFixed(0) + ' 米：') + next.label + (rainNext ? (rainNext.x0 <= carX ? ' · 下雨' : ' · 有雨') : ''), W / 2, ly, 13, COLOR.ink);
    }
    drawToasts(G, L.top + 100);
    if (s.swap) {
      const left = s.swapLeft();
      text(ctx, left == null ? '慢放中 · 写一个字，换掉' + ROLE_NAME[s.swap.role] : '认错了点候选字纠正 · ' + left.toFixed(1) + ' 秒', W / 2, L.world.h - 16, 14, COLOR.red, 'center', true);
    } else if (skillPick) {
      text(ctx, '点下面一个带技能的字', W / 2, L.world.h - 16, 14, COLOR.red, 'center', true);
    } else if (s.stuck() && s.state === 'play') {
      const any = ITEM_ORDER.some(it => s.canUse(it));
      const left = Math.max(0, Math.ceil(ENDLESS_STUCK_END - s.phys.car.stuckTime));
      const msg = run.endless ? (any ? '卡住了？用个道具试试 · ' : '卡住了 · ') + left + ' 秒后结束' : any ? '卡住了？用个道具试试' : '卡住了，可以点左上角暂停，回去改字';
      text(ctx, msg, W / 2, L.world.h - 16, 14, COLOR.red, 'center', true);
    }
  }

  // 无尽、每日：进度条只画到车前面一段（有最好成绩就画到它后面一点，插一面旗），下面写已跑和最好
  function drawDistance(carX) {
    const { ctx, W } = G, st = S.L.strip, ly = st.y + st.h + 16;
    const best = G.state.best(run.mode, def.day), maxX = Math.max(120, carX + 60, best ? best + 15 : 0);
    drawStrip(ctx, session.terrain, st, carX / maxX, maxX);
    if (best) icon(ctx, 'flag', st.x + st.w * best / maxX, st.y - 7, 13, { color: COLOR.red });
    text(ctx, '已跑 ' + Math.floor(Math.max(0, carX)) + ' 米', 16, ly, 13, COLOR.ink, 'left', true);
    text(ctx, best ? '最好 ' + best + ' 米' : '第一趟', W - 16, ly, 13, COLOR.inkSoft, 'right');
  }

  function drawItemPanel() {
    const { ctx, W } = G, s = session, L = S.L;
    const skillRoles = s.skillRoles();
    for (const r of ROLES) {
      const has = skillRoles.indexOf(r) >= 0;
      drawRoleCard(ctx, L.tiles[r], r, s.parts[r], { glow: skillPick && has, dim: skillPick && !has });
    }
    for (const it of ITEM_ORDER) {
      const b = L.items[it], n = s.items[it], ok = s.canUse(it);
      const down = ok && G.press && hit(b, G.press.x, G.press.y);
      roundRect(ctx, b.x, b.y + (down ? 2 : 0), b.w, b.h, 14);
      ctx.fillStyle = ok ? (down ? '#efe6d2' : COLOR.panel) : 'rgba(255,255,255,0.35)'; ctx.fill();
      ctx.strokeStyle = ok ? COLOR.red : 'rgba(0,0,0,0.15)'; ctx.lineWidth = ok ? 2.5 : 1.5; ctx.stroke();
      const c = ok ? COLOR.red : 'rgba(0,0,0,0.3)';
      text(ctx, ITEMS[it].icon, b.x + b.w / 2, b.y + 32, 30, c, 'center', true);
      text(ctx, ITEMS[it].name + ' ×' + n, b.x + b.w / 2, b.y + 66, 13, ok ? COLOR.ink : 'rgba(0,0,0,0.35)', 'center', true);
    }
    // 道具效果剩余时间
    const e = s.effect(), st = L.status;
    if (e && s.state === 'play') {
      const name = e.kind === 'ball' ? '球' : SKILLS[e.kind].name;
      roundRect(ctx, st.x, st.y + 4, st.w, 18, 9); ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fill();
      roundRect(ctx, st.x, st.y + 4, st.w * Math.max(0, e.t / e.total), 18, 9); ctx.fillStyle = e.kind === 'ball' ? 'rgba(50,100,150,0.7)' : 'rgba(168,50,42,0.75)'; ctx.fill();
      text(ctx, name + ' · ' + Math.max(0, e.t).toFixed(1) + ' 秒', W / 2, st.y + 13, 12, COLOR.paper, 'center', true);
    } else {
      text(ctx, '点道具使用 · 点上面的字看技能', W / 2, st.y + 13, 12, COLOR.inkSoft);
    }
  }

  function drawSwapPanel() {
    const { ctx, W } = G, s = session, w = s.swap, L = S.L;
    for (const r of ROLES) drawRoleCard(ctx, L.stabs[r], r, s.parts[r], { on: r === w.role, dim: w.applied && r !== w.role });
    drawCands(ctx, L.cands, pad.cands, s.parts[w.role]);
    if (!pad.cands.length) text(ctx, '写完自动换上，认错了点这里纠正', W / 2, L.cands[0].y + 20, 12, COLOR.inkSoft);
    pad.draw(w.applied ? '还可以再写一次纠正' : '写一个字，换掉' + ROLE_NAME[w.role]);
    btn(G, L.done, w.applied ? '完成' : '取消', { size: 13, fill: w.applied ? COLOR.red : 'rgba(0,0,0,0.6)', r: 8, flat: true });
  }

  return S;
};
