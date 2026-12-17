// 界面部件展示图：把 ui.js 里的部件（按钮、面板、字、章、图标、造车部件、比赛部件、logo）画在几张图上，方便对着参考图检查。
//   node tools/ui-gallery.js [输出目录] [dpr]      默认 shots/gallery，dpr 3
//   node tools/ui-gallery.js shots/gallery 3 plain  不用素材（背景图没加载时的画法）
const path = require('path');
const { harness, preload, useTestLevel } = require('./ui-test.js');

const out = process.argv[2] || path.join('shots', 'gallery');
const dpr = +(process.argv[3] || 3);
const plain = process.argv[4] === 'plain';

function gallery(H, name, draw) {
  const T = harness({ W: 375, H, dpr, out });
  useTestLevel();
  T.until(() => T.G.sceneName === 'title', 3000);
  const G = T.G;
  if (plain) G.assets.img = () => null;
  const ui = require('../js/game/ui.js');
  const D = require('../js/game/draw.js');
  const ctx = G.ctx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw({ T, G, ui, ctx, D });
  console.log(T.shot(name + (plain ? '-plain' : '')));
}

const label = (D, ctx, s, x, y) => D.text(ctx, s, x, y, 11, 'rgba(242,244,247,0.45)', 'left', false, 'mono');

// 一笔画零件的样子（点列，米）：缩略图没接 #13 的画法时，部件库把点列画成一笔白线
const loop = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n * Math.PI * 2));
const PARTS = {
  rear: loop(40, a => [Math.cos(a) * (0.8 + 0.06 * Math.sin(a * 3)), Math.sin(a) * (0.8 + 0.05 * Math.cos(a * 2))]),
  body: [[-1.4, 0.9], [-1.1, 0.05], [-0.9, -0.1], [0.9, -0.1], [1.1, 0.05], [1.45, 0.85]],
  front: [[0, 0.85], [0.78, -0.55], [-0.78, -0.55], [0, 0.85]],
};
// 试车数据单的占位数据（真的由 traits(spec, role) 算）
const SPEC = {
  mass: 4.2, on: 'body',
  body: { 浮沉: '半浮', draft: 0.64, 吃水: '中', rain: 120 },
  rear: { text: '划水强 · 平地颠簸' }, front: { text: '划水弱 · 平地平稳 · 会浮' },
  ink: { rear: [5.1, 7.5], body: [9.4, 11], front: [4.8, 7.5] },
};

async function main() {
  await preload();

  // 1. 按钮、面板、字、章、星、开关、logo
  gallery(1100, 'gallery-1', ({ G, ui, ctx, D }) => {
    ui.bg(G, 'plain');
    let y = 22;
    label(D, ctx, 'BTN  primary / glass / ghost / bare', 16, y);
    ui.btn(G, { x: 16, y: y + 14, w: 343, h: 56 }, '开始测试', { kind: 'primary', sub: '下一项 1-2 过坎 · ★ 3/9' });
    ui.btn(G, { x: 16, y: y + 78, w: 110, h: 46 }, '再测一次', { icon: 'retry', iconColor: D.COLOR.accent, size: 15 });
    ui.btn(G, { x: 132, y: y + 78, w: 110, h: 46 }, '分享', { kind: 'ghost', icon: 'share', size: 15 });
    ui.btn(G, { x: 248, y: y + 78, w: 111, h: 46 }, '选关', { kind: 'bare', icon: 'back', size: 15 });
    y += 140;
    label(D, ctx, 'BTN  pressed / disabled / on / sub', 16, y);
    G.press = { x: 60, y: y + 36 };
    ui.btn(G, { x: 16, y: y + 14, w: 110, h: 46 }, '按下', { kind: 'primary', size: 18 });
    G.press = null;
    ui.btn(G, { x: 132, y: y + 14, w: 110, h: 46 }, '装置', { icon: 'skill', size: 15, disabled: true });
    ui.btn(G, { x: 248, y: y + 14, w: 111, h: 46 }, '车身', { on: true, size: 15 });
    ui.btn(G, { x: 16, y: y + 68, w: 168, h: 52 }, '无尽之路', { icon: 'endless', size: 15, sub: '最远 236 m' });
    ui.btn(G, { x: 191, y: y + 68, w: 168, h: 52 }, '每日挑战', { icon: 'lock', size: 15, sub: '通过 1-6 解锁', disabled: true });
    y += 140;
    label(D, ctx, 'PANEL  glass / solid / slot / on / ticks', 16, y);
    ui.panel(ctx, { x: 16, y: y + 14, w: 80, h: 62 });
    ui.panel(ctx, { x: 104, y: y + 14, w: 80, h: 62 }, { kind: 'solid' });
    ui.panel(ctx, { x: 192, y: y + 14, w: 80, h: 62 }, { kind: 'slot' });
    ui.panel(ctx, { x: 280, y: y + 14, w: 79, h: 62 }, { on: true });
    ui.panel(ctx, { x: 16, y: y + 86, w: 343, h: 70 }, { kind: 'solid', ticks: true });
    ui.heading(ctx, '测试报告', 40, y + 114, 26, null, 'left');
    D.text(ctx, '1-3 方与圆', 40, y + 138, 13, D.COLOR.sub, 'left');
    ui.stamp(ctx, '通过', 300, y + 120, 42);
    y += 176;
    label(D, ctx, 'TYPE  title / body / mono', 16, y);
    ui.heading(ctx, '选择测试', 16, y + 30, 28, null, 'left');
    D.text(ctx, '正文 思源黑体 500：车身开口朝上就能接雨', 16, y + 60, 14, D.COLOR.text, 'left');
    ui.mono(ctx, '1-1  24.6 s  4.2 kg  236 m  ×3', 16, y + 86, 18, D.COLOR.text, 'left');
    y += 110;
    label(D, ctx, 'STAMP / TAG / STARS / TOGGLE', 16, y);
    ui.stamp(ctx, '通过', 70, y + 44, 44);
    ui.stamp(ctx, '未通过', 190, y + 44, 44, { color: D.COLOR.danger });
    ui.stamp(ctx, '新纪录', 310, y + 44, 44);
    ui.tag(ctx, '新纪录', 16, y + 96);
    ui.tag(ctx, '下一项', 80, y + 96, { size: 11 });
    ui.toggle(ctx, { x: 160, y: y + 84, w: 52, h: 26 }, true);
    ui.toggle(ctx, { x: 220, y: y + 84, w: 52, h: 26 }, false);
    for (let n = 0; n <= 3; n++) ui.stars(ctx, n, 3, 60 + n * 86, y + 140, 20);
    [0.2, 0.5, 0.8, 1].forEach((t, i) => ui.stars(ctx, 1, 1, 60 + i * 86, y + 180, 28, { t: [t] }));
    y += 210;
    label(D, ctx, 'LOGO（brand.js 的名字）', 16, y);
    ui.logo(ctx, G.W / 2, y + 60, Math.min(G.W * 0.8, 320), 3);
  });

  // 2. 图标、读数、标注
  gallery(1060, 'gallery-2', ({ G, ui, ctx, D }) => {
    ui.bg(G, 'plain');
    let y = 22;
    label(D, ctx, 'ICON  1.5px 线性（每行最后一个安全黄）', 16, y);
    ui.ICONS.forEach((n, i) => {
      const cx = 36 + (i % 6) * 61, cy = y + 34 + Math.floor(i / 6) * 56;
      ui.icon(ctx, n, cx, cy, 26, { color: i % 6 === 5 ? D.COLOR.accent : D.COLOR.text });
      D.text(ctx, n, cx, cy + 22, 9, D.COLOR.faint, 'center', false, 'mono');
    });
    y += 34 + Math.ceil(ui.ICONS.length / 6) * 56;
    label(D, ctx, 'WEIGHT  车重（含水）+ 接到的水', 16, y);
    ui.weightGauge(ctx, { x: 16, y: y + 14, w: 118, h: 42 }, { kg: 4.2, water: 0, drops: 0 });
    ui.weightGauge(ctx, { x: 142, y: y + 14, w: 118, h: 42 }, { kg: 6.9, water: 2.7, cap: 3.3 });
    ui.weightGauge(ctx, { x: 268, y: y + 14, w: 91, h: 42 }, { kg: 7.5, water: 3.3, cap: 3.3, drops: 128 });
    y += 72;
    label(D, ctx, 'FLOAT  浮 / 半浮 / 沉', 16, y);
    let x = 16;
    for (const f of ['浮', '半浮', '沉']) x += ui.floatBadge(ctx, f, x, y + 26) + 10;
    y += 50;
    label(D, ctx, 'STARS REQ  开局介绍（白）/ 结算（拿到的点亮）', 16, y);
    const def = { targetTime: 26, targetRain: 40, star3: '墨 ≤ 12 米' };
    ui.panel(ctx, { x: 16, y: y + 12, w: 343, h: 36 }, { kind: 'solid' });
    ui.starReqs(ctx, { x: 18, y: y + 14, w: 339, h: 32 }, def);
    ui.panel(ctx, { x: 16, y: y + 54, w: 343, h: 36 }, { kind: 'solid' });
    ui.starReqs(ctx, { x: 18, y: y + 56, w: 339, h: 32 }, Object.assign({}, def, { star3: '送 40 滴水' }), [true, true, false]);
    y += 106;
    label(D, ctx, 'DIM / HAZARD / TARGET / INK', 16, y);
    ui.dim(ctx, 30, y + 40, 200, y + 40, '4.5 m');
    ui.dim(ctx, 230, y + 20, 230, y + 80, '2.2 m');
    ui.hazard(ctx, 270, y + 24, 88, 10);
    ui.target(ctx, 300, y + 64, 12);
    ui.target(ctx, 336, y + 64, 8);
    ui.inkBar(ctx, { x: 16, y: y + 92, w: 168, h: 20 }, 0.62);
    ui.inkBar(ctx, { x: 192, y: y + 92, w: 167, h: 20 }, 0.08);
    y += 130;
    label(D, ctx, 'STRIP / PROFILE', 16, y);
    const { buildTerrain } = require('../js/core/terrain.js');
    const LV = require('../js/core/levels.js');
    ui.drawStrip(ctx, buildTerrain(LV[0]), { x: 16, y: y + 20, w: G.W - 32, h: 16 }, 0.35);
    const t3 = buildTerrain(LV[Math.min(3, LV.length - 1)]);
    ui.panel(ctx, { x: 16, y: y + 48, w: 343, h: 50 }, { kind: 'slot' });
    ui.profile(ctx, t3, { x: 24, y: y + 54, w: 327, h: 38 });
    y += 116;
    label(D, ctx, 'TOAST', 16, y);
    G.toasts.length = 0;
    G.toast('捡到「重画」'); G.toast('这座桥限重 4.5 kg');
    ui.drawToasts(G, y + 30);
  });

  // 3. 造车部件：部位卡、画板、墨水条、试车数据单、清除 / 出发
  gallery(980, 'gallery-3-build', ({ G, ui, ctx, D }) => {
    ui.bg(G, 'plain');
    let y = 22;
    label(D, ctx, 'PART CARD  点列缩略图 / 选中 / 发光 / 没画', 16, y);
    const r = ui.roleRow(G.W, y + 14, 72);
    ui.partCard(ctx, r.rear, 'rear', PARTS.rear, {});
    ui.partCard(ctx, r.body, 'body', PARTS.body, { on: true });
    ui.partCard(ctx, r.front, 'front', null, {});
    const r2 = ui.roleRow(G.W, y + 94, 50);
    ui.partCard(ctx, r2.rear, 'rear', PARTS.rear, { glow: true, badge: 'skill' });
    ui.partCard(ctx, r2.body, 'body', PARTS.body, { dim: true });
    ui.partCard(ctx, r2.front, 'front', PARTS.front, {});
    y += 162;
    label(D, ctx, 'BOARD  轮子（轴心准星）/ 车身（前后轴安装点）+ 试车数据单', 16, y);
    const bw = 196, bb = { x: 16, y: y + 14, w: bw, h: bw };
    ui.board(ctx, bb, { axle: true, label: 'REAR WHEEL' });
    D.text(ctx, '一笔画出后轮', bb.x + bw / 2, bb.y + bw - 16, 12, D.COLOR.sub);
    ui.specSheet(ctx, { x: 220, y: y + 14, w: 139, h: bw }, SPEC);
    y += bw + 26;
    const b2 = { x: 16, y, w: 343, h: 200 };
    ui.board(ctx, b2, { mounts: [[0.22, 0.62], [0.78, 0.62]], label: 'BODY', on: true });
    ctx.save();
    ctx.strokeStyle = D.COLOR.text; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    PARTS.body.forEach((p, i) => { const X = b2.x + b2.w / 2 + p[0] * 80, Y = b2.y + 110 - p[1] * 60; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
    ctx.stroke(); ctx.restore();
    ui.btn(G, { x: b2.x + b2.w - 62, y: b2.y + 8, w: 54, h: 30 }, '清除', { size: 13 });
    y += 214;
    ui.inkBar(ctx, { x: 16, y, w: 343, h: 20 }, 0.38, { label: '墨水' });
    y += 30;
    label(D, ctx, 'SPEC SHEET  宽版', 16, y + 4);
    ui.specSheet(ctx, { x: 16, y: y + 16, w: 220, h: 210 }, SPEC);
    ui.specSheet(ctx, { x: 244, y: y + 16, w: 115, h: 120 }, { mass: 3.5, body: { 浮沉: '浮', draft: 0.42, 吃水: '浅', rain: 0 }, rear: null, front: null });
    y += 240;
    ui.btn(G, { x: 16, y, w: 110, h: 52 }, '清除', { icon: 'close', size: 15 });
    ui.btn(G, { x: 134, y, w: 225, h: 52 }, '出发', { kind: 'primary', icon: 'play' });
  });

  // 4. 比赛部件：顶栏、介绍卡、部位卡、道具、重画面板
  gallery(812, 'gallery-4-race', ({ G, ui, ctx, D }) => {
    ui.bg(G, 'menu');
    const { buildTerrain } = require('../js/core/terrain.js');
    const LV = require('../js/core/levels.js');
    const bar = { x: 12, y: 50, w: 351, h: 40 };
    ui.panel(ctx, bar, { kind: 'solid' });
    ui.btn(G, { x: 12, y: 50, w: 44, h: 40 }, '', { kind: 'bare', icon: 'pause', size: 18 });
    ui.mono(ctx, '1-1', 68, 70.5, 19, null, 'left');
    ui.drawStrip(ctx, buildTerrain(LV[0]), { x: 112, y: 62, w: 169, h: 16 }, 0.3);
    ui.mono(ctx, '12.4s', 351, 70.5, 19, null, 'right');
    ui.weightGauge(ctx, { x: 12, y: 96, w: 118, h: 42 }, { kg: 5.1, water: 0.9, cap: 3.3, drops: 36 });
    const ib = { x: 12, y: 148, w: 351, h: 104 };
    ui.panel(ctx, ib, { kind: 'solid' });
    ctx.fillStyle = D.COLOR.accent; ctx.fillRect(ib.x + 1, ib.y + 10, 2, ib.h - 20);
    const iw = ui.mono(ctx, '3-2', ib.x + 16, ib.y + 21, 16, D.COLOR.accent, 'left');
    ui.heading(ctx, '断桥', ib.x + 26 + iw, ib.y + 20, 18, null, 'left');
    D.text(ctx, '这座桥限重 4.5 kg', ib.x + 16, ib.y + 46, 13, D.COLOR.sub, 'left');
    ui.rule(ctx, ib.x + 12, ib.x + ib.w - 12, ib.y + 64);
    ui.starReqs(ctx, { x: ib.x + 6, y: ib.y + 66, w: ib.w - 12, h: 34 }, { targetTime: 30, star3: '不用道具' });
    const r = ui.roleRow(G.W, 560, 72);
    ui.partCard(ctx, r.rear, 'rear', PARTS.rear, {});
    ui.partCard(ctx, r.body, 'body', PARTS.body, { badge: 'skill' });
    ui.partCard(ctx, r.front, 'front', PARTS.front, {});
    ui.row(3, 12, 640, 351, 48, 8).forEach((b, i) => {
      const it = ['swap', 'ball', 'skill'][i];
      ui.btn(G, b, ui.ITEM_LABEL[it], { icon: ui.ITEM_ICON[it], size: 16, iconColor: D.COLOR.accent, disabled: i === 2 });
      ui.mono(ctx, '×' + (2 - i), b.x + b.w - 8, b.y + 11, 12, D.COLOR.sub, 'right');
    });
    ui.drawCands(ctx, ui.row(6, 12, 710, 351, 40, 6), [], null, { hint: '画完自动换上' });
  });
}

main().catch(e => { console.error(e.stack || e); process.exit(1); });
