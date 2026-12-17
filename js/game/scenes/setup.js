// 备车：开局前写好三个字（后轮、车身、前轮），看地形和道具，出发
const LEVELS = require('../../core/levels.js');
const { ROLES, ROLE_NAME } = require('../../core/session.js');
const { SKILLS, ORDER, ITEMS, ITEM_ORDER, skillOf } = require('../../core/skills.js');
const { buildShape } = require('../../core/shape.js');
const { buildTerrain } = require('../../core/terrain.js');
const C = require('../../core/config.js');
const { COLOR, text, drawShape, roundRect, hit } = require('../draw.js');
const { TINT, levelTitle, btn, drawStrip, drawCands, drawRoleCard, bodyTraits, drawToasts, row, roleRow } = require('../ui.js');
const { createPad } = require('../pad.js');
const { runOf, again } = require('../modes.js');
const { ENDLESS_STUCK_END } = require('../../core/endless.js');

const ENDLESS_PREVIEW = 160;   // 无尽和每日：进度条只画前面这么多米

module.exports = function createSetup(G) {
  let run = null, level = 0, def = null, terrain = null, picks = null, selected = 'front', candRole = null, overlay = null;

  // 写完一个字（fresh）填进当前部位；点候选字是改刚才那个部位
  const pad = createPad(G, (ch, fresh) => {
    if (fresh) candRole = selected;
    picks[candRole] = ch;
    G.state.setPicks(run.key, picks);
    if (fresh) G.sfx('recog');
    const k = skillOf(ch);
    if (fresh && k) G.toast('「' + ch + '」带技能：' + SKILLS[k].name, 1.6);
  });

  function layout() {
    const { W, H } = G, t = G.top(), btm = G.bottom();
    const ph = Math.round(Math.max(96, Math.min(140, H * 0.17)));
    const preview = { x: 12, y: t + 112, w: W - 24, h: ph };
    const tabs = roleRow(W, preview.y + ph + 8, 62);
    const candY = tabs.front.y + 62 + 8;
    const btnY = btm - 10 - 48, sw = Math.round((W - 36) * 0.36);
    pad.layout(candY + 48, btnY - 8);
    return {
      back: { x: 8, y: t + 4, w: 80, h: 36 },
      strip: { x: 16, y: t + 50, w: W - 32, h: 14 },
      preview, tabs, cands: row(6, 12, candY, W - 24, 40, 6),
      skills: { x: 12, y: btnY, w: sw, h: 48 },
      go: { x: 24 + sw, y: btnY, w: W - 36 - sw, h: 48 },
      pad: pad.rect, clear: pad.clear,
    };
  }

  const S = {
    L: {},
    pad,
    get picks() { return picks; },
    get overlay() { return overlay; },
    get mode() { return run.mode; },
    // args：闯关 { level: 关卡序号 }；无尽、每日 { def: 关卡定义, mode: 'endless' | 'daily' }（见 modes.js）
    enter(args) {
      run = runOf(args);
      level = run.level;
      def = run.def;
      terrain = buildTerrain(def);
      picks = G.state.picksFor(run.key, def);
      selected = 'front'; candRole = null; overlay = null;
      pad.reset();
      G.toasts.length = 0;
    },
    update(dt) { S.L = layout(); pad.update(dt); },
    touch(type, t) { return pad.touch(type, t, !overlay); },
    tap(x, y) {
      const L = S.L;
      if (overlay) { overlay = null; return; }
      if (hit(L.back, x, y)) { G.sfx('tap'); if (run.endless) G.go('title'); else G.go('levels', { level }); return; }
      for (const r of ROLES) if (hit(L.tabs[r], x, y)) { G.sfx('tap'); selected = r; return; }
      if (pad.tap(x, y)) return;
      if (hit(L.skills, x, y)) { G.sfx('tap'); overlay = 'skills'; return; }
      if (hit(L.go, x, y)) { G.sfx('tap'); G.go('play', Object.assign(again(run), { picks: Object.assign({}, picks) })); return; }
      L.cands.forEach((b, i) => { if (hit(b, x, y) && pad.cands[i]) { G.sfx('tap'); picks[candRole] = pad.cands[i]; G.state.setPicks(run.key, picks); } });
    },
    draw() {
      const { ctx, W } = G, L = S.L, t = G.top();
      if (!L.preview) S.L = layout();
      ctx.fillStyle = COLOR.paperDark; ctx.fillRect(0, 0, W, G.H);
      text(ctx, run.endless ? '‹ 主页' : '‹ 选关', L.back.x + 34, L.back.y + 18, 15, COLOR.inkSoft);
      text(ctx, levelTitle(def), W / 2, t + 22, 17, COLOR.ink, 'center', true);
      drawStrip(ctx, terrain, L.strip, null, run.endless ? ENDLESS_PREVIEW : undefined);
      const it = ITEM_ORDER.filter(k => def.items && def.items[k]).map(k => ITEMS[k].name + '×' + def.items[k]).join(' ');
      if (run.endless) {
        // 无尽、每日：路很长，只说规则和最好成绩
        const best = G.state.best(run.mode, def.day);
        text(ctx, '路上：越往后越难 · 卡住 ' + ENDLESS_STUCK_END + ' 秒就结束', W / 2, t + 78, 13, COLOR.ink);
        text(ctx, '带着：' + (it || '没有道具') + ' · ' + (best ? (run.mode === 'daily' ? '今天最好 ' : '最远 ') + best + ' 米' : '每三段路一个道具箱'), W / 2, t + 98, 12, COLOR.inkSoft);
      } else {
        // 地形和道具摘要
        const cnt = {};
        for (const f of terrain.features) if (TINT[f.type] && f.type !== 'down') cnt[f.label] = (cnt[f.label] || 0) + 1;
        const terr = Object.entries(cnt).map(([k, v]) => (v > 1 ? k + '×' + v : k)).join(' · ') + (terrain.rains.length ? ' · 有雨' : '');
        text(ctx, '路上：' + terr, W / 2, t + 78, 13, COLOR.ink);
        text(ctx, '带着：' + (it || '没有道具') + (terrain.pickups.length ? ' · 路上 ' + terrain.pickups.length + ' 个道具箱' : ''), W / 2, t + 98, 12, COLOR.inkSoft);
      }
      drawPreview(ctx, L.preview);
      for (const r of ROLES) drawRoleCard(ctx, L.tabs[r], r, picks[r], { on: r === selected });
      drawCands(ctx, L.cands, pad.cands, picks[candRole || selected]);
      if (!pad.cands.length) text(ctx, '写完会出现候选字，认错了点这里换', W / 2, L.cands[0].y + 20, 12, COLOR.inkSoft);
      pad.draw('在这里写字，当「' + ROLE_NAME[selected] + '」');
      btn(G, L.skills, '技能字表', { size: 15, fill: COLOR.inkSoft });
      btn(G, L.go, '出发', { size: 19, bold: true, fill: COLOR.red });
      drawToasts(G, pad.rect.y + 30);
      if (overlay === 'skills') drawSkillsOverlay();
    },
  };

  // 车的样子
  function drawPreview(ctx, pv) {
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
  }

  function drawSkillsOverlay() {
    const { ctx, W, H } = G;
    ctx.fillStyle = 'rgba(20,18,15,0.55)'; ctx.fillRect(0, 0, W, H);
    const rowH = 58, b = { x: 18, y: Math.max(G.top() + 10, (H - (96 + ORDER.length * rowH)) / 2), w: W - 36, h: 96 + ORDER.length * rowH };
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

  return S;
};
