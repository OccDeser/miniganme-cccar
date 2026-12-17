// 各个场景共用的界面部件：按钮（按下有反馈）、地形进度条、候选字、部位卡片、提示文字
const glyphs = require('../core/glyphs.js');
const { ROLE_NAME } = require('../core/session.js');
const { SKILLS, skillOf } = require('../core/skills.js');
const { buildShape } = require('../core/shape.js');
const { COLOR, text, glyph, roundRect, hit } = require('./draw.js');

const TINT = { up: '#b08d57', down: '#c9b27f', hills: '#a3906a', steps: '#7d6a4f', pit: '#5a4632', water: '#5b8fbf' };

const levelTitle = def => (def.id ? def.id + ' ' + def.name : def.name);

// 按钮：G.press 是当前按住的点，按住时按钮稍微变暗下沉
function btn(G, b, label, opt) {
  opt = opt || {};
  const down = G.press && hit(b, G.press.x, G.press.y);
  const ctx = G.ctx, dy = down ? 2 : 0;
  if (!opt.flat) {
    roundRect(ctx, b.x, b.y + 3, b.w, b.h, opt.r || 10);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fill();
  }
  roundRect(ctx, b.x, b.y + dy, b.w, b.h, opt.r || 10);
  ctx.fillStyle = opt.fill || COLOR.ink; ctx.fill();
  if (down) { ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.fill(); }
  if (opt.line) { ctx.strokeStyle = opt.line; ctx.lineWidth = 2; ctx.stroke(); }
  text(ctx, label, b.x + b.w / 2, b.y + b.h / 2 + dy, opt.size || 18, opt.color || COLOR.paper, 'center', opt.bold);
}

// 进度条：地形颜色、雨区、道具箱；prog 为 0–1 或 null；maxX 只画前面这么长（无尽模式用）
function drawStrip(ctx, terrain, st, prog, maxX) {
  const fx = Math.min(terrain.finishX, maxX || Infinity);
  roundRect(ctx, st.x, st.y, st.w, st.h, st.h / 2); ctx.fillStyle = 'rgba(0,0,0,0.08)'; ctx.fill();
  for (const f of terrain.features) {
    if (!TINT[f.type] || f.x0 > fx) continue;
    ctx.fillStyle = TINT[f.type];
    ctx.fillRect(st.x + st.w * f.x0 / fx, st.y + 3, Math.max(2, st.w * (Math.min(f.x1, fx) - f.x0) / fx), st.h - 6);
  }
  for (const z of terrain.rains) {
    if (z.x0 > fx) continue;
    ctx.fillStyle = 'rgba(47,95,143,0.35)';
    ctx.fillRect(st.x + st.w * z.x0 / fx, st.y - 3, st.w * (Math.min(z.x1, fx) - z.x0) / fx, 3);
  }
  for (const p of terrain.pickups) {
    if (p.taken || p.x > fx) continue;
    ctx.fillStyle = COLOR.gold;
    ctx.fillRect(st.x + st.w * p.x / fx - 2.5, st.y + st.h + 1, 5, 5);
  }
  if (prog != null) {
    ctx.fillStyle = COLOR.red; ctx.beginPath(); ctx.arc(st.x + st.w * Math.min(1, prog), st.y + st.h / 2, 6, 0, Math.PI * 2); ctx.fill();
  }
}

// 一排候选字；current 是当前用着的字（加粗框），带技能的字右上角有红点
function drawCands(ctx, rects, cands, current) {
  rects.forEach((b, i) => {
    roundRect(ctx, b.x, b.y, b.w, b.h, 8);
    ctx.fillStyle = cands[i] ? COLOR.panel : 'rgba(255,255,255,0.25)'; ctx.fill();
    if (!cands[i]) return;
    const cur = current && cands[i] === current;
    ctx.strokeStyle = cur ? COLOR.ink : 'rgba(0,0,0,0.2)'; ctx.lineWidth = cur ? 2 : 1; ctx.stroke();
    text(ctx, cands[i], b.x + b.w / 2, b.y + b.h / 2 + 1, 22, COLOR.ink);
    if (skillOf(cands[i])) { ctx.fillStyle = COLOR.red; ctx.beginPath(); ctx.arc(b.x + b.w - 7, b.y + 7, 3, 0, Math.PI * 2); ctx.fill(); }
  });
}

// 部位卡片：部位名、字、技能。opt.on 选中；opt.glow 高亮边框；opt.dim 变灰
function drawRoleCard(ctx, b, role, ch, opt) {
  opt = opt || {};
  roundRect(ctx, b.x, b.y, b.w, b.h, 10);
  ctx.fillStyle = opt.on ? COLOR.ink : COLOR.panel; ctx.fill();
  ctx.strokeStyle = opt.glow ? COLOR.red : COLOR.ink; ctx.lineWidth = opt.glow ? 3 : 1.5; ctx.stroke();
  if (opt.dim) { ctx.fillStyle = 'rgba(230,220,196,0.6)'; ctx.fill(); }
  text(ctx, ROLE_NAME[role], b.x + 10, b.y + 15, 12, opt.on ? COLOR.paper : COLOR.inkSoft, 'left');
  const gs = Math.min(b.h - 12, 44);
  glyph(ctx, glyphs.strokesOf(ch), b.x + b.w - gs / 2 - 8, b.y + b.h / 2 + 2, gs, opt.on ? COLOR.paper : (role === 'body' ? COLOR.ink : COLOR.red), Math.max(3, gs * 0.09));
  const k = skillOf(ch);
  if (k) text(ctx, SKILLS[k].name, b.x + 10, b.y + b.h - 14, 13, opt.on ? '#f2c9a0' : COLOR.red, 'left', true);
  else text(ctx, '—', b.x + 10, b.y + b.h - 14, 12, opt.on ? COLOR.paper : 'rgba(0,0,0,0.25)', 'left');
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

// 提示文字：从 y0 往下排
function drawToasts(G, y0) {
  let ty = y0;
  for (const t of G.toasts) {
    G.ctx.globalAlpha = Math.min(1, t.t * 2);
    text(G.ctx, t.s, G.W / 2, ty, 15, COLOR.ink, 'center', true);
    ty += 24;
    G.ctx.globalAlpha = 1;
  }
}

// 横排等宽的格子
function row(n, x, y, w, h, gap) {
  const cw = (w - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({ x: x + i * (cw + gap), y, w: cw, h }));
}

// 三个部位横排：{ rear, body, front }
function roleRow(W, y, h) {
  const r = row(3, 12, y, W - 24, h, 8);
  return { rear: r[0], body: r[1], front: r[2] };
}

module.exports = { TINT, levelTitle, btn, drawStrip, drawCands, drawRoleCard, bodyTraits, drawToasts, row, roleRow, ROLE_NAME };
