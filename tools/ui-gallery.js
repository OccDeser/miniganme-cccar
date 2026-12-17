// 界面部件展示图：把 ui.js 里所有部件（按钮各种 kind、面板、印章、图标、星、logo、比赛部件）画在几张图上，方便检查素材。
//   node tools/ui-gallery.js [输出目录] [dpr]      默认 shots/gallery，dpr 3
//   node tools/ui-gallery.js shots/gallery 3 plain  不用素材，看朴素画法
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

const label = (D, ctx, s, x, y) => D.text(ctx, s, x, y, 11, '#7a6f60', 'left');

async function main() {
  await preload();
// 1. 按钮、面板、印章、星、logo
gallery(1180, 'gallery-1', ({ G, ui, ctx, D }) => {
  ui.bg(G, 'paper');
  let y = 24;
  label(D, ctx, 'btn：ink / red / paper / ghost', 16, y);
  const names = { ink: '再来', red: '出发', paper: '技能字表', ghost: '选关' };
  ['ink', 'red', 'paper', 'ghost'].forEach((k, i) => ui.btn(G, { x: 16 + (i % 2) * 176, y: y + 16 + Math.floor(i / 2) * 60, w: 166, h: 48 }, names[k], { kind: k, size: 17 }));
  y += 140;
  label(D, ctx, '按下 / 不可用 / 带图标 / 小按钮', 16, y);
  G.press = { x: 56, y: y + 40 };
  ui.btn(G, { x: 16, y: y + 16, w: 110, h: 46 }, '按下', { kind: 'red', size: 16 });
  G.press = null;
  ui.btn(G, { x: 134, y: y + 16, w: 110, h: 46 }, '下一关', { kind: 'red', size: 16, disabled: true });
  ui.btn(G, { x: 252, y: y + 16, w: 106, h: 46 }, '重来', { kind: 'ink', size: 16, icon: 'retry' });
  ui.btn(G, { x: 16, y: y + 74, w: 52, h: 30 }, '清除', { size: 13, fill: 'rgba(0,0,0,0.6)', r: 8, flat: true });
  ui.btn(G, { x: 76, y: y + 74, w: 64, h: 30 }, '完成', { size: 13, fill: D.COLOR.red });
  ui.btn(G, { x: 150, y: y + 70, w: 208, h: 54 }, '开始闯关', { size: 20, bold: true, r: 27 });
  ui.btn(G, { x: 16, y: y + 114, w: 44, h: 40 }, '', { kind: 'ghost', icon: 'pause' });
  ui.btn(G, { x: 70, y: y + 114, w: 90, h: 40 }, '分享', { kind: 'paper', icon: 'share', size: 14 });
  y += 170;
  label(D, ctx, 'panel：paper / on / ink / slot', 16, y);
  ui.panel(ctx, { x: 16, y: y + 14, w: 80, h: 70 }, { kind: 'paper' });
  ui.panel(ctx, { x: 106, y: y + 14, w: 80, h: 70 }, { kind: 'paper', on: true });
  ui.panel(ctx, { x: 196, y: y + 14, w: 80, h: 70 }, { kind: 'ink' });
  ui.panel(ctx, { x: 286, y: y + 14, w: 72, h: 70 }, { kind: 'slot' });
  y += 100;
  label(D, ctx, 'panel scroll + heading + stars', 16, y);
  const sb = { x: 30, y: y + 26, w: 315, h: 150 };
  ui.panel(ctx, sb, { kind: 'scroll' });
  ui.heading(ctx, '技能字表', G.W / 2, sb.y + 40, 24);
  D.text(ctx, '这些字带技能，用「技能」道具激活', G.W / 2, sb.y + 74, 13, D.COLOR.inkSoft);
  ui.stars(ctx, 2, 3, G.W / 2, sb.y + 112, 34);
  y += 200;
  label(D, ctx, 'seal：1–4 字、白文 / 朱文 / 圆', 16, y);
  const seals = [['新', {}], ['纪录', {}], ['第一关', {}], ['以字造车', {}], ['飞', { white: false }], ['解锁', { white: false }], ['技', { round: true }], ['星', { round: true, white: false }]];
  seals.forEach(([s, o], i) => ui.seal(ctx, s, 40 + (i % 4) * 88, y + 46 + Math.floor(i / 4) * 76, i % 4 === 3 ? 60 : 52, o));
  y += 170;
  label(D, ctx, 'stars：0–3、盖章动画 t=0.2/0.5/0.8/1', 16, y);
  for (let n = 0; n <= 3; n++) ui.stars(ctx, n, 3, 60 + n * 86, y + 30, 22);
  [0.2, 0.5, 0.8, 1].forEach((t, i) => ui.stars(ctx, 1, 1, 60 + i * 86, y + 76, 30, { t: [t] }));
  y += 110;
  label(D, ctx, 'logo', 16, y);
  ui.logo(ctx, G.W / 2, y + 70, G.W * 0.8, 2);
});

// 2. 图标、比赛部件
gallery(1180, 'gallery-2', ({ G, ui, ctx, D }) => {
  ui.bg(G, 'scroll');
  let y = 24;
  label(D, ctx, 'icon（墨色；每行最后一个朱红）', 16, y);
  Object.keys(ui.ICONS).forEach((n, i) => {
    const cx = 34 + (i % 6) * 62, cy = y + 34 + Math.floor(i / 6) * 58;
    ui.icon(ctx, n, cx, cy, 34, { color: i % 6 === 5 ? D.COLOR.red : D.COLOR.ink });
    D.text(ctx, n, cx, cy + 25, 9, '#8a7f70');
  });
  y += 320;
  label(D, ctx, 'drawRoleCard：普通 / glow / on；dim / glow / 普通', 16, y);
  const r = ui.roleRow(G.W, y + 14, 64);
  ui.drawRoleCard(ctx, r.rear, 'rear', '回', {});
  ui.drawRoleCard(ctx, r.body, 'body', '山', { glow: true });
  ui.drawRoleCard(ctx, r.front, 'front', '飞', { on: true });
  const r2 = ui.roleRow(G.W, y + 88, 64);
  ui.drawRoleCard(ctx, r2.rear, 'rear', '十', { dim: true });
  ui.drawRoleCard(ctx, r2.body, 'body', '舟', { glow: true });
  ui.drawRoleCard(ctx, r2.front, 'front', '田', {});
  y += 170;
  label(D, ctx, 'drawCands', 16, y);
  ui.drawCands(ctx, ui.row(6, 12, y + 14, G.W - 24, 40, 6), ['飞', '冗', '孔', '巩', '凡', '气'], '飞');
  ui.drawCands(ctx, ui.row(6, 12, y + 62, G.W - 24, 40, 6), [], null);
  y += 120;
  label(D, ctx, 'drawStrip', 16, y);
  const { buildTerrain } = require('../js/core/terrain.js');
  const LV = require('../js/core/levels.js');
  ui.drawStrip(ctx, buildTerrain(LV[0]), { x: 16, y: y + 22, w: G.W - 32, h: 16 }, 0.35);
  ui.drawStrip(ctx, buildTerrain(LV[Math.min(3, LV.length - 1)]), { x: 16, y: y + 62, w: G.W - 32, h: 14 }, null);
  y += 100;
  label(D, ctx, 'drawToasts', 16, y);
  G.toasts.length = 0;
  G.toast('捡到「球」'); G.toast('前轮「飞」：飞行，离地飞一段');
  ui.drawToasts(G, y + 26);
  y += 90;
  label(D, ctx, 'overlay + scroll 弹窗', 16, y);
  ctx.save(); ctx.beginPath(); ctx.rect(0, y + 10, G.W, 230); ctx.clip();
  ui.panel(ctx, { x: 16, y: y + 20, w: 120, h: 60 }, {});
  ui.overlay(G);
  ui.panel(ctx, { x: 50, y: y + 44, w: 275, h: 160 }, { kind: 'scroll' });
  ui.heading(ctx, '到达终点', G.W / 2, y + 84, 26);
  ui.stars(ctx, 3, 3, G.W / 2, y + 140, 30);
  ctx.restore();
});

// 3. 标题页
gallery(812, 'gallery-3-title', ({ G, ui, ctx, D }) => {
  ui.bg(G, 'title');
  ui.logo(ctx, G.W / 2, G.H * 0.3, G.W * 0.8, 3);
  D.text(ctx, '写三个字，造一辆车：前轮、车身、后轮', G.W / 2, G.H * 0.3 + 90, 15, D.COLOR.inkSoft);
  ui.btn(G, { x: G.W / 2 - 90, y: G.H * 0.62, w: 180, h: 54 }, '开始闯关', { kind: 'red', size: 20 });
  ui.btn(G, { x: G.W / 2 - 70, y: G.H * 0.62 + 70, w: 140, h: 44 }, '无尽模式', { kind: 'ink', size: 16, icon: 'endless' });
});
}

main().catch(e => { console.error(e.stack || e); process.exit(1); });
