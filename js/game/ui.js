// 各个场景共用的界面部件。场景里只调用这些，不自己画花样，换素材只改这里。
//   btn(G, b, label, opt)        按钮，按下有反馈。opt.kind: 'ink' 墨色（默认）| 'red' 朱红主按钮 | 'paper' 浅色次按钮 | 'ghost' 只有边框
//                                 opt.size 字号, opt.icon 图标名（画在字左边）, opt.disabled 变灰
//   bg(G, kind)                   整屏背景：'paper' 宣纸（默认）| 'title' 标题页山水 | 'scroll' 卷轴
//   panel(ctx, b, opt)            面板/卡片：opt.kind 'paper'（默认）| 'scroll' 卷轴装裱 | 'ink' 深色 | 'slot' 凹进去的格子；opt.on 选中
//   heading(ctx, s, x, y, size, color, align)   书法字体的标题
//   seal(ctx, s, x, y, size, opt) 朱红印章，1–4 个字，(x, y) 是中心；opt.round 圆印；opt.white 白文（红底白字，默认）/ 朱文
//   icon(ctx, name, x, y, size, opt)   图标，(x, y) 是中心；名字见 ICONS；opt.color
//   stars(ctx, n, max, x, y, size, opt) 星级，(x, y) 是中心；opt.t 每颗星出现的动画进度（数组，0–1）
//   overlay(G, a)                 弹窗底下把整屏压暗
//   logo(ctx, x, y, w, t)         游戏名 logo，(x, y) 是中心，w 是宽，t 是时间（可做轻微动画）；名字来自 brand.js
//   drawStrip / drawCands / drawRoleCard / drawToasts  比赛和备车专用的部件
const glyphs = require('../core/glyphs.js');
const { ROLE_NAME } = require('../core/session.js');
const { SKILLS, skillOf } = require('../core/skills.js');
const { buildShape } = require('../core/shape.js');
const { COLOR, font, text, glyph, roundRect, hit } = require('./draw.js');
const BRAND = require('./brand.js');

// 图标名 → 没有图片素材时的替代字
const ICONS = {
  swap: '换', ball: '球', skill: '技',
  fly: '飞', dash: '速', jump: '跳', float: '浮', steady: '稳', grow: '大',
  star: '★', lock: '锁', pause: 'Ⅱ', back: '‹', next: '›', close: '×', play: '▶', retry: '↻', home: '⌂',
  sound: '音', music: '乐', vibrate: '振', share: '享', book: '帖', endless: '∞', daily: '日', settings: '设',
  rain: '雨', flag: '旗', clock: '时', ruler: '尺',
};

const TINT = { up: '#b08d57', down: '#c9b27f', hills: '#a3906a', steps: '#7d6a4f', pit: '#5a4632', water: '#5b8fbf' };

const levelTitle = def => (def.id ? def.id + ' ' + def.name : def.name);

// 按钮：G.press 是当前按住的点，按住时按钮稍微变暗下沉
const KIND = {
  ink: { fill: COLOR.ink, color: COLOR.paper },
  red: { fill: COLOR.red, color: '#fff' },
  paper: { fill: COLOR.panel, color: COLOR.ink, line: 'rgba(0,0,0,0.25)' },
  ghost: { fill: 'rgba(0,0,0,0)', color: COLOR.ink, line: COLOR.ink, flat: true },
};
function btn(G, b, label, opt) {
  opt = Object.assign({}, KIND[(opt && opt.kind) || 'ink'], opt || {});
  if (opt.disabled) { opt.fill = 'rgba(0,0,0,0.12)'; opt.color = 'rgba(0,0,0,0.35)'; opt.line = null; }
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
  if (opt.icon) {
    const s = opt.size || 18;
    ctx.font = font(s, opt.bold);
    const tw = label ? ctx.measureText(label).width : 0, x0 = b.x + b.w / 2 - (tw + s * 1.2) / 2;
    icon(ctx, opt.icon, x0 + s * 0.5, b.y + b.h / 2 + dy, s, { color: opt.color });
    if (label) text(ctx, label, x0 + s * 1.2, b.y + b.h / 2 + dy, s, opt.color || COLOR.paper, 'left', opt.bold);
    return;
  }
  text(ctx, label, b.x + b.w / 2, b.y + b.h / 2 + dy, opt.size || 18, opt.color || COLOR.paper, 'center', opt.bold);
}

function bg(G, kind) {
  G.ctx.fillStyle = kind === 'scroll' ? COLOR.paperDark : COLOR.paper;
  G.ctx.fillRect(0, 0, G.W, G.H);
}

function panel(ctx, b, opt) {
  opt = opt || {};
  const kind = opt.kind || 'paper';
  roundRect(ctx, b.x, b.y, b.w, b.h, opt.r == null ? 12 : opt.r);
  ctx.fillStyle = kind === 'ink' || opt.on ? COLOR.ink : kind === 'slot' ? 'rgba(0,0,0,0.06)' : COLOR.panel;
  ctx.fill();
  if (kind === 'scroll') { ctx.strokeStyle = COLOR.inkSoft; ctx.lineWidth = 2; ctx.stroke(); }
}

function heading(ctx, s, x, y, size, color, align) {
  text(ctx, s, x, y, size, color || COLOR.ink, align || 'center', true, 'title');
}

function seal(ctx, s, x, y, size, opt) {
  opt = opt || {};
  const white = opt.white !== false;
  ctx.save();
  if (opt.alpha != null) ctx.globalAlpha *= opt.alpha;
  if (opt.round) { ctx.beginPath(); ctx.arc(x, y, size / 2, 0, Math.PI * 2); } else roundRect(ctx, x - size / 2, y - size / 2, size, size, size * 0.08);
  if (white) { ctx.fillStyle = COLOR.red; ctx.fill(); } else { ctx.strokeStyle = COLOR.red; ctx.lineWidth = Math.max(1.5, size * 0.06); ctx.stroke(); }
  const n = s.length, fs = n === 1 ? size * 0.62 : size * 0.4;
  const pos = n === 1 ? [[0, 0]] : n === 2 ? [[0, -0.22], [0, 0.22]] : n === 3 ? [[0.22, 0], [-0.22, -0.22], [-0.22, 0.22]] : [[0.22, -0.22], [0.22, 0.22], [-0.22, -0.22], [-0.22, 0.22]];
  for (let i = 0; i < n; i++) text(ctx, s[i], x + pos[i][0] * size, y + pos[i][1] * size, fs, white ? '#fff' : COLOR.red, 'center', true, 'title');
  ctx.restore();
}

function icon(ctx, name, x, y, size, opt) {
  opt = opt || {};
  text(ctx, ICONS[name] || '?', x, y, size * 0.8, opt.color || COLOR.ink, 'center', true);
}

function stars(ctx, n, max, x, y, size, opt) {
  opt = opt || {};
  for (let i = 0; i < max; i++) {
    const t = opt.t ? Math.max(0, Math.min(1, opt.t[i] == null ? 1 : opt.t[i])) : 1;
    const cx = x + (i - (max - 1) / 2) * size * 1.15;
    ctx.save();
    ctx.globalAlpha *= i < n ? t : 1;
    text(ctx, '★', cx, y, size * (i < n ? 0.8 + 0.4 * (1 - t) : 0.8), i < n ? COLOR.red : 'rgba(0,0,0,0.15)', 'center');
    ctx.restore();
  }
}

function logo(ctx, x, y, w, t) {
  const word = BRAND.name, n = word.length, s = Math.min(w / n / 1.05, 90);
  for (let i = 0; i < n; i++) {
    const bob = Math.sin((t || 0) * 2 + i) * 4;
    glyph(ctx, glyphs.strokesOf(word[i]), x + (i - (n - 1) / 2) * s * 1.05, y + bob, s, i === BRAND.accent ? COLOR.red : COLOR.ink, s * 0.09);
  }
}

function overlay(G, a) {
  G.ctx.fillStyle = 'rgba(20,18,15,' + (a == null ? 0.45 : a) + ')';
  G.ctx.fillRect(0, 0, G.W, G.H);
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

module.exports = { TINT, ICONS, levelTitle, btn, bg, panel, heading, seal, icon, stars, overlay, logo, drawStrip, drawCands, drawRoleCard, bodyTraits, drawToasts, row, roleRow, ROLE_NAME };
