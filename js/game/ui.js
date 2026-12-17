// 各个场景共用的界面部件。场景里只调用这些，不自己画花样，换素材只改这里。
//   init(G)                      main.js 在建好 G.assets 后调一次（部件要用素材和离屏画布）
//   btn(G, b, label, opt)        按钮，按下有反馈。opt.kind: 'ink' 墨色（默认）| 'red' 朱红主按钮 | 'paper' 浅色次按钮 | 'ghost' 只有边框
//                                 opt.size 字号, opt.icon 图标名（画在字左边）, opt.disabled 变灰, opt.fill 自定颜色（按 ink 的样子着色）
//   bg(G, kind, rect)             整屏背景：'paper' 宣纸（默认）| 'title' 标题页山水 | 'scroll' 卷轴（深一点的旧纸）；rect 只画这一块
//   panel(ctx, b, opt)            面板/卡片：opt.kind 'paper'（默认）| 'scroll' 卷轴装裱 | 'ink' 深色 | 'slot' 凹进去的格子；opt.on 选中（朱红框）
//   heading(ctx, s, x, y, size, color, align)   书法字体的标题
//   seal(ctx, s, x, y, size, opt) 朱红印章，1–4 个字，(x, y) 是中心；opt.round 圆印；opt.white 白文（红底白字，默认）/ 朱文；opt.alpha
//   icon(ctx, name, x, y, size, opt)   图标，(x, y) 是中心；名字见 ICONS；opt.color
//   stars(ctx, n, max, x, y, size, opt) 星级，(x, y) 是中心；opt.t 每颗星出现的动画进度（数组，0–1，像盖章一样落下）
//   overlay(G, a)                 弹窗底下把整屏压暗
//   logo(ctx, x, y, w, t)         游戏名 logo，(x, y) 是中心，w 是宽，t 是时间（轻微浮动）；名字来自 brand.js
//   drawStrip / drawCands / drawRoleCard / drawToasts  比赛和备车专用的部件
// 素材在 assets/ui/（tools/assets/ui.js 生成）。图没加载到时每个部件都有朴素的画法。
// 运行时不用 ctx.filter、shadowBlur、Path2D；贴图按需画到离屏画布上缓存。
const glyphs = require('../core/glyphs.js');
const { ROLE_NAME } = require('../core/session.js');
const { SKILLS, skillOf } = require('../core/skills.js');
const { buildShape } = require('../core/shape.js');
const { COLOR, font, text, glyph, roundRect, hit, hasFont } = require('./draw.js');
const BRAND = require('./brand.js');

// 图标名 → 没有图片素材时的替代字
const ICONS = {
  swap: '换', ball: '球', skill: '技',
  fly: '飞', dash: '速', jump: '跳', float: '浮', steady: '稳', grow: '大',
  star: '★', lock: '锁', pause: 'Ⅱ', back: '‹', next: '›', close: '×', play: '▶', retry: '↻', home: '⌂',
  sound: '音', music: '乐', vibrate: '振', share: '享', book: '帖', endless: '∞', daily: '日', settings: '设',
  rain: '雨', flag: '旗', clock: '时', ruler: '尺',
};
// 图集 icons.png 里的顺序（和 tools/assets/ui.js 的 ICON_ORDER 一样），每格 120 像素
const ICON_ORDER = ['swap', 'ball', 'skill', 'fly', 'dash', 'jump', 'float', 'steady', 'grow', 'star', 'lock', 'pause',
  'back', 'next', 'close', 'play', 'retry', 'home', 'sound', 'music', 'vibrate', 'share', 'book', 'endless',
  'daily', 'settings', 'rain', 'flag', 'clock', 'ruler'];
const ICON_CELL = 120, ICON_COLS = 6;

const TINT = { up: '#b08d57', down: '#c9b27f', hills: '#a3906a', steps: '#7d6a4f', pit: '#5a4632', water: '#5b8fbf' };

const RED = '#b3302a';
const PAPER_TEXT = '#f6efdf';
// 素材按 3 倍像素画；九宫格四边的像素数（原图）
const SRC = 3;
const SLICE = { panel: 40, 'panel-ink': 40, 'panel-slot': 40, 'panel-on': 40, mount: 60 };
const INSET = { panel: 8, 'panel-ink': 8, 'panel-slot': 6, 'panel-on': 8, mount: 6 };   // 卡片边到图边的像素（原图），外面是投影

const levelTitle = def => (def.id ? def.id + ' ' + def.name : def.name);

// ---------- 素材、离屏缓存 ----------
let G_ = null;
const cache = new Map();
const CACHE_MAX = 90;

function init(G) { G_ = G; cache.clear(); }
const img = name => (G_ && G_.assets ? G_.assets.img('ui/' + name) : null);
const dpr = () => (G_ && G_.dpr) || 2;
const assetsTag = () => (G_ && G_.assets && G_.assets.ready && G_.assets.ready() ? 'r' : 'n');

// 取缓存的离屏画布（逻辑尺寸 w×h），没有就新建并用 draw(x, w, h) 画好；没有离屏画布可用时返回 null
function cached(key, w, h, draw) {
  key = key + '|' + assetsTag();
  let c = cache.get(key);
  if (c) { cache.delete(key); cache.set(key, c); return c; }
  if (!G_ || !G_.P || !G_.P.createOffscreen || w < 1 || h < 1) return null;
  const d = dpr();
  c = G_.P.createOffscreen(Math.ceil(w * d), Math.ceil(h * d));
  const x = c.getContext('2d');
  x.scale(d, d);
  draw(x, w, h);
  c.lw = w; c.lh = h;
  cache.set(key, c);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return c;
}

// 原图着色（保留透明度），缓存
function tinted(name, color) {
  const im = img(name);
  if (!im) return null;
  const key = 'tint:' + name + ':' + color;
  let c = cache.get(key);
  if (c) return c;
  if (!G_.P.createOffscreen) return null;
  c = G_.P.createOffscreen(im.width, im.height);
  const x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, im.width, im.height);
  x.globalCompositeOperation = 'source-over';
  cache.set(key, c);
  return c;
}

// 拼接处对齐到屏幕像素：笔触是半透明的，相邻两块重叠会出深线、留缝会出浅线
const snap = v => Math.round(v * dpr()) / dpr();

// 九宫格：原图四边各 s 像素，画到 (X, Y, W, H)，边宽 s / SRC
function nine(x, im, X, Y, W, H, s) {
  const iw = im.width, ih = im.height;
  const e = Math.min(s / SRC, W / 2, H / 2);
  const sx = [0, s, iw - s, iw], sy = [0, s, ih - s, ih];
  const dx = [X, snap(X + e), snap(X + W - e), X + W], dy = [Y, snap(Y + e), snap(Y + H - e), Y + H];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      const w = dx[i + 1] - dx[i], h = dy[j + 1] - dy[j];
      if (w <= 0 || h <= 0) continue;
      x.drawImage(im, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], w, h);
    }
  }
}

// 三段横拉：左右各 cap 像素是端头，中间拉伸。画到 (X, Y, W, H)
function three(x, im, X, Y, W, H, cap) {
  const iw = im.width, ih = im.height;
  const e = Math.min(cap * H / ih, W / 2);
  const sc = cap * Math.min(1, (W / 2) / (cap * H / ih));
  const a = snap(X + e), b = snap(X + W - e);
  x.drawImage(im, 0, 0, sc, ih, X, Y, a - X, H);
  // 中间比原图窄时只取靠右端头的一段（和收笔接得上），不要把整段压扁，压扁会出一道深色
  const mw = Math.min(iw - 2 * cap, (b - a) * ih / H);
  if (b > a) x.drawImage(im, iw - cap - mw, 0, mw, ih, a, Y, b - a, H);
  x.drawImage(im, iw - sc, 0, sc, ih, b, Y, X + W - b, H);
}

// 宣纸纹理铺满一块（逻辑坐标；纹理按原像素大小平铺）
function paperFill(x, X, Y, W, H, alpha) {
  const im = img('paper');
  if (!im) return false;
  const t = im.width / dpr();
  x.save();
  if (alpha != null) x.globalAlpha *= alpha;
  for (let ty = Math.floor(Y / t) * t; ty < Y + H; ty += t) {
    for (let tx = Math.floor(X / t) * t; tx < X + W; tx += t) {
      const x0 = Math.max(tx, X), y0 = Math.max(ty, Y), x1 = Math.min(tx + t, X + W), y1 = Math.min(ty + t, Y + H);
      if (x1 <= x0 || y1 <= y0) continue;
      const k = im.width / t;
      x.drawImage(im, (x0 - tx) * k, (y0 - ty) * k, (x1 - x0) * k, (y1 - y0) * k, x0, y0, x1 - x0 + 0.3, y1 - y0 + 0.3);
    }
  }
  x.restore();
  return true;
}

const titleFace = (size, ctx) => { ctx.font = font(size, !hasFont('title'), 'title'); };
// 书法字体的字：书法字体不能加粗（会糊）；没加载到时用系统字体加粗
function ttext(ctx, s, x, y, size, color, align) {
  text(ctx, s, x, y, size, color, align, !hasFont('title'), 'title');
}

// ---------- 按钮 ----------
const KIND = {
  ink: { tint: '#1d1b18', color: PAPER_TEXT, src: 'brush' },
  red: { tint: RED, color: '#fbf2e2', src: 'brush' },
  paper: { tint: 'rgba(92,72,44,0.3)', color: COLOR.ink, src: 'brush' },
  ghost: { tint: 'rgba(31,29,26,0.85)', color: COLOR.ink, src: 'ring' },
};
// 旧代码传 fill 颜色：朱红当 red，其余按 ink 的样子着色
function kindOf(opt) {
  if (opt.kind) return opt.kind;
  if (opt.fill === COLOR.red) return 'red';
  return 'ink';
}

function btn(G, b, label, opt) {
  opt = opt || {};
  const kind = kindOf(opt), K = KIND[kind] || KIND.ink;
  let tint = opt.fill && !opt.kind && kind === 'ink' ? opt.fill : K.tint;
  let color = opt.color || K.color;
  const ctx = G.ctx, down = !opt.disabled && G.press && hit(b, G.press.x, G.press.y);
  if (opt.disabled) { tint = 'rgba(92,72,44,0.2)'; color = 'rgba(31,29,26,0.4)'; }
  const src = tinted(opt.disabled ? 'brush' : K.src, tint);
  ctx.save();
  if (down) {
    // 按下：略缩小、下沉、变淡
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2 + 1.5);
    ctx.scale(0.95, 0.93);
    ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
    ctx.globalAlpha *= 0.88;
  }
  if (src) {
    // 笔触图上下各留了白，画得比按钮高一点，笔身正好盖住按钮
    const hh = b.h * 1.22;
    three(ctx, src, b.x - b.h * 0.06, b.y + b.h / 2 - hh / 2, b.w + b.h * 0.12, hh, 120);
  } else {
    roundRect(ctx, b.x, b.y, b.w, b.h, Math.min(b.h / 2, 12));
    ctx.fillStyle = opt.disabled ? 'rgba(0,0,0,0.12)' : kind === 'paper' ? COLOR.panel : kind === 'ghost' ? 'rgba(0,0,0,0)' : tint;
    ctx.fill();
    if (kind === 'paper' || kind === 'ghost') { ctx.strokeStyle = 'rgba(31,29,26,0.5)'; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  const size = (opt.size || 18) * 1.12, cy = b.y + b.h / 2 + size * 0.04;
  if (opt.icon) {
    titleFace(size, ctx);
    const tw = label ? ctx.measureText(label).width : 0, is = size * 1.05, gap = label ? size * 0.3 : 0;
    const x0 = b.x + b.w / 2 - (tw + is + gap) / 2;
    icon(ctx, opt.icon, x0 + is / 2, b.y + b.h / 2, is, { color });
    if (label) ttext(ctx, label, x0 + is + gap, cy, size, color, 'left');
  } else if (label) {
    ttext(ctx, label, b.x + b.w / 2, cy, size, color, 'center');
  }
  ctx.restore();
}

// ---------- 背景 ----------
let vignette = null, vigKey = '';
function bg(G, kind, rect) {
  const ctx = G.ctx, W = G.W, H = G.H;
  const r = rect || { x: 0, y: 0, w: W, h: H };
  kind = kind || 'paper';
  ctx.save();
  if (rect) { ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip(); }
  ctx.fillStyle = kind === 'scroll' ? COLOR.paperDark : COLOR.paper;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  const t = kind === 'title' ? img('title') : null;
  if (t) {
    // 铺满，底边对齐（山在下面），多出来的裁掉
    const s = Math.max(W / t.width, H / t.height), w = t.width * s, h = t.height * s;
    ctx.drawImage(t, (W - w) / 2, H - h, w, h);
  } else if (paperFill(ctx, r.x, r.y, r.w, r.h)) {
    if (kind === 'scroll') { ctx.fillStyle = 'rgba(150,112,60,0.13)'; ctx.fillRect(r.x, r.y, r.w, r.h); }
  }
  if (kind !== 'title') {
    // 四周略暗，像旧纸
    const key = W + 'x' + H;
    if (vigKey !== key) {
      vigKey = key;
      vignette = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.45, W / 2, H * 0.45, Math.max(W, H) * 0.75);
      vignette.addColorStop(0, 'rgba(90,60,25,0)');
      vignette.addColorStop(1, 'rgba(90,60,25,0.16)');
    }
    ctx.fillStyle = vignette;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.restore();
}

// ---------- 面板 ----------
function panelPlain(x, X, Y, W, H, kind, on) {
  roundRect(x, X, Y, W, H, Math.min(12, H / 2));
  x.fillStyle = kind === 'ink' ? COLOR.ink : kind === 'slot' ? 'rgba(0,0,0,0.06)' : COLOR.panel;
  x.fill();
  if (kind === 'scroll') { x.strokeStyle = '#8a6a44'; x.lineWidth = 4; x.stroke(); }
  else if (kind === 'paper') { x.strokeStyle = 'rgba(120,86,50,0.3)'; x.lineWidth = 1; x.stroke(); }
  if (on) { x.strokeStyle = RED; x.lineWidth = 2.5; x.stroke(); }
}

function drawPanelTo(x, W, H, m, kind, on) {
  const X = m, Y = m;
  const name = kind === 'ink' ? 'panel-ink' : kind === 'slot' ? 'panel-slot' : kind === 'scroll' ? 'mount' : 'panel';
  const im = img(name);
  if (!im) { panelPlain(x, X, Y, W, H, kind, on); return; }
  const ins = INSET[name] / SRC;
  if (kind === 'scroll') {
    nine(x, im, X - ins, Y - ins, W + ins * 2, H + ins * 2, SLICE.mount);
    // 纸心：装裱边宽 (60 - 22) / 3 像素
    const b = (SLICE.mount - 22) / SRC - ins + 1;
    x.fillStyle = '#f7f0e0';
    x.fillRect(X + b, Y + b, W - b * 2, H - b * 2);
    paperFill(x, X + b, Y + b, W - b * 2, H - b * 2, 0.7);
    // 上下两根轴
    const ro = img('roller');
    if (ro) {
      const rh = ro.height / SRC, ext = 7;
      three(x, ro, X - ext, Y - rh * 0.62, W + ext * 2, rh, 60);
      three(x, ro, X - ext, Y + H - rh * 0.42, W + ext * 2, rh, 60);
    }
  } else {
    nine(x, im, X - ins, Y - ins, W + ins * 2, H + ins * 2, SLICE[name]);
    if (kind === 'paper') {
      x.save();
      roundRect(x, X + 2, Y + 2, W - 4, H - 4, 3.5);
      x.clip();
      paperFill(x, X, Y, W, H, 0.38);
      x.restore();
    }
  }
  if (on) {
    const o = img('panel-on');
    if (o) { const i2 = INSET['panel-on'] / SRC; nine(x, o, X - i2, Y - i2, W + i2 * 2, H + i2 * 2, SLICE['panel-on']); }
    else { roundRect(x, X, Y, W, H, 12); x.strokeStyle = RED; x.lineWidth = 2.5; x.stroke(); }
  }
}

function panel(ctx, b, opt) {
  opt = opt || {};
  const kind = opt.kind || 'paper', on = !!opt.on;
  const m = kind === 'scroll' ? 14 : 6;   // 投影、轴头留出的边
  const w = Math.round(b.w * 2) / 2, h = Math.round(b.h * 2) / 2;
  const c = cached('panel:' + kind + ':' + w + 'x' + h + (on ? ':on' : ''), w + m * 2, h + m * 2, x => drawPanelTo(x, w, h, m, kind, on));
  // 对齐到屏幕像素：缓存图和屏幕一比一，画起来最快也最清楚
  if (c) ctx.drawImage(c, snap(b.x - m), snap(b.y - m), c.width / dpr(), c.height / dpr());
  else { ctx.save(); ctx.translate(b.x - m, b.y - m); drawPanelTo(ctx, w, h, m, kind, on); ctx.restore(); }
}

// ---------- 字、印章、图标、星 ----------
function heading(ctx, s, x, y, size, color, align) {
  ttext(ctx, s, x, y, size, color || COLOR.ink, align || 'center');
}

const SEAL_POS = {
  1: [[0, 0]], 2: [[0, -0.21], [0, 0.21]], 3: [[0.21, 0], [-0.21, -0.21], [-0.21, 0.21]],
  4: [[0.205, -0.205], [0.205, 0.205], [-0.205, -0.205], [-0.205, 0.205]],
};
function drawSeal(x, s, size, round, white) {
  const base = img(white ? (round ? 'seal-round' : 'seal') : (round ? 'seal-line-round' : 'seal-line'));
  const n = Math.min(4, s.length), pos = SEAL_POS[n] || SEAL_POS[1];
  const fs = n === 1 ? size * (round ? 0.56 : 0.62) : n === 2 ? size * (round ? 0.34 : 0.4) : size * 0.37;
  const big = n === 3 ? [1.3, 1, 1] : null;   // 三个字时右边一个字大一些
  if (base) x.drawImage(base, 0, 0, size, size);
  else {
    x.fillStyle = RED; x.strokeStyle = RED; x.lineWidth = Math.max(1.5, size * 0.07);
    if (round) { x.beginPath(); x.arc(size / 2, size / 2, size * 0.45, 0, Math.PI * 2); } else roundRect(x, size * 0.06, size * 0.06, size * 0.88, size * 0.88, size * 0.06);
    if (white) x.fill(); else x.stroke();
  }
  x.save();
  if (white) x.globalCompositeOperation = 'destination-out';
  // 不用 translate：有的画布在平移后用 destination-out 写字会被裁掉
  for (let i = 0; i < n; i++) {
    const f2 = fs * (big ? big[i] : 1);
    ttext(x, s[i], size / 2 + pos[i][0] * size, size / 2 + pos[i][1] * size + f2 * 0.04, f2, white ? '#000' : RED, 'center');
  }
  x.restore();
  const grain = img('seal-grain');
  if (grain) {
    x.save();
    x.globalCompositeOperation = 'destination-out';
    x.globalAlpha = 0.75;
    x.drawImage(grain, 0, 0, size, size);
    x.restore();
  }
}

function seal(ctx, s, x, y, size, opt) {
  opt = opt || {};
  s = String(s || '');
  const white = opt.white !== false, round = !!opt.round;
  const sz = Math.round(size * 2) / 2;
  const c = cached('seal:' + s + ':' + sz + (round ? 'r' : 's') + (white ? 'w' : 'l'), sz, sz, xx => drawSeal(xx, s, sz, round, white));
  ctx.save();
  if (opt.alpha != null) ctx.globalAlpha *= opt.alpha;
  if (c) ctx.drawImage(c, snap(x - sz / 2), snap(y - sz / 2), c.width / dpr(), c.height / dpr());
  else {
    // 没有离屏画布：直接画（白文画成白字）
    ctx.translate(x - sz / 2, y - sz / 2);
    const base = img(white ? (round ? 'seal-round' : 'seal') : (round ? 'seal-line-round' : 'seal-line'));
    if (base) ctx.drawImage(base, 0, 0, sz, sz);
    else { ctx.fillStyle = RED; roundRect(ctx, 0, 0, sz, sz, sz * 0.08); if (white) ctx.fill(); else { ctx.strokeStyle = RED; ctx.stroke(); } }
    const n = Math.min(4, s.length), pos = SEAL_POS[n] || SEAL_POS[1], fs = n === 1 ? sz * 0.62 : sz * 0.4;
    for (let i = 0; i < n; i++) ttext(ctx, s[i], sz / 2 + pos[i][0] * sz, sz / 2 + pos[i][1] * sz, fs, white ? '#fff' : RED, 'center');
  }
  ctx.restore();
}

// 一个图标着色后单独存一张小图（每帧从整张图集取会慢）
function iconImage(name, color) {
  const key = 'icon:' + name + ':' + color;
  let c = cache.get(key);
  if (c) return c;
  const sheet = img('icons'), idx = ICON_ORDER.indexOf(name);
  if (!sheet || idx < 0 || !G_.P.createOffscreen) return null;
  c = G_.P.createOffscreen(ICON_CELL, ICON_CELL);
  const x = c.getContext('2d');
  x.drawImage(sheet, (idx % ICON_COLS) * ICON_CELL, Math.floor(idx / ICON_COLS) * ICON_CELL, ICON_CELL, ICON_CELL, 0, 0, ICON_CELL, ICON_CELL);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, ICON_CELL, ICON_CELL);
  cache.set(key, c);
  return c;
}

function icon(ctx, name, x, y, size, opt) {
  opt = opt || {};
  const color = opt.color || COLOR.ink;
  const c = iconImage(name, color);
  if (c) { ctx.drawImage(c, x - size / 2, y - size / 2, size, size); return; }
  text(ctx, ICONS[name] || '?', x, y, size * 0.8, color, 'center', true);
}

const ROT = [-0.14, 0.05, 0.12, -0.06, 0.09];
function stars(ctx, n, max, x, y, size, opt) {
  opt = opt || {};
  const on = img('star'), off = img('star-off');
  for (let i = 0; i < max; i++) {
    const t = opt.t ? Math.max(0, Math.min(1, opt.t[i] == null ? 1 : opt.t[i])) : 1;
    const cx = x + (i - (max - 1) / 2) * size * 1.15;
    const lit = i < n;
    if (on && off) {
      ctx.save();
      ctx.translate(cx, y);
      ctx.rotate(ROT[i % 5]);
      const s = size * 1.25;
      ctx.drawImage(off, -s / 2, -s / 2, s, s);
      if (lit && t > 0) {
        // 盖章：从大到小落下，落定时有一点回弹
        const e = 1 - Math.pow(1 - t, 3), k = 1 + 0.9 * (1 - e) - 0.06 * Math.sin(t * Math.PI);
        ctx.globalAlpha *= Math.min(1, t * 2.5);
        ctx.drawImage(on, -s * k / 2, -s * k / 2, s * k, s * k);
      }
      ctx.restore();
      continue;
    }
    ctx.save();
    ctx.globalAlpha *= lit ? t : 1;
    text(ctx, '★', cx, y, size * (lit ? 0.8 + 0.4 * (1 - t) : 0.8), lit ? COLOR.red : 'rgba(0,0,0,0.15)', 'center');
    ctx.restore();
  }
}

function logo(ctx, x, y, w, t) {
  t = t || 0;
  const im = img('logo');
  const bob = Math.sin(t * 1.6) * 2;
  if (im) {
    const h = w * im.height / im.width;
    ctx.save();
    // 进场：前 0.8 秒淡入、略微收拢
    const a = Math.min(1, t / 0.8), k = 1 + 0.04 * (1 - a);
    ctx.globalAlpha *= 0.25 + 0.75 * a;
    ctx.drawImage(im, x - w * k / 2, y - h * k / 2 + bob, w * k, h * k);
    ctx.restore();
    return;
  }
  const word = BRAND.name, n = word.length, s = Math.min(w / n / 1.05, 90);
  for (let i = 0; i < n; i++) {
    const b2 = Math.sin(t * 2 + i) * 4;
    glyph(ctx, glyphs.strokesOf(word[i]), x + (i - (n - 1) / 2) * s * 1.05, y + b2, s, i === BRAND.accent ? COLOR.red : COLOR.ink, s * 0.09);
  }
  if (BRAND.seal) seal(ctx, BRAND.seal, x + n * s * 0.52 + s * 0.12, y + s * 0.38, s * 0.32);
}

let overlayGrad = null, overlayKey = '';
function overlay(G, a) {
  const ctx = G.ctx, W = G.W, H = G.H;
  a = a == null ? 0.45 : a;
  ctx.fillStyle = 'rgba(22,19,15,' + (a * 0.8).toFixed(3) + ')';
  ctx.fillRect(0, 0, W, H);
  const key = W + 'x' + H;
  if (overlayKey !== key) {
    overlayKey = key;
    overlayGrad = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.72);
    overlayGrad.addColorStop(0, 'rgba(22,19,15,0)');
    overlayGrad.addColorStop(1, 'rgba(22,19,15,1)');
  }
  ctx.save();
  ctx.globalAlpha *= Math.min(1, a * 0.9);
  ctx.fillStyle = overlayGrad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

// ---------- 比赛和备车专用 ----------
// 进度条：地形颜色、雨区、道具箱；prog 为 0–1 或 null；maxX 只画前面这么长（无尽模式用）
const STRIP_TINT = { up: 'rgba(150,110,60,0.55)', down: 'rgba(170,140,90,0.45)', hills: 'rgba(130,110,80,0.5)', steps: 'rgba(90,72,50,0.65)', pit: 'rgba(50,38,26,0.8)', water: 'rgba(70,120,170,0.6)' };
function drawStrip(ctx, terrain, st, prog, maxX) {
  const fx = Math.min(terrain.finishX, maxX || Infinity);
  panel(ctx, st, { kind: 'slot' });
  const ix = st.x + 3, iw = st.w - 6, iy = st.y + 3, ih = st.h - 6;
  for (const f of terrain.features) {
    if (!STRIP_TINT[f.type] || f.x0 > fx) continue;
    ctx.fillStyle = STRIP_TINT[f.type];
    const x0 = ix + iw * f.x0 / fx, w = Math.max(2, iw * (Math.min(f.x1, fx) - f.x0) / fx);
    roundRect(ctx, x0, iy, w, ih, Math.min(ih / 2, 3));
    ctx.fill();
  }
  // 雨：路上方几道斜的短线
  ctx.strokeStyle = 'rgba(47,95,143,0.75)';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  for (const z of terrain.rains) {
    if (z.x0 > fx) continue;
    const x0 = ix + iw * z.x0 / fx, x1 = ix + iw * Math.min(z.x1, fx) / fx;
    ctx.beginPath();
    for (let px = x0 + 2; px < x1 - 1; px += 5) { ctx.moveTo(px + 1.5, st.y - 7); ctx.lineTo(px - 0.5, st.y - 2); }
    ctx.stroke();
  }
  // 道具箱：路下面的小金点
  for (const p of terrain.pickups) {
    if (p.taken || p.x > fx) continue;
    const px = ix + iw * p.x / fx, py = st.y + st.h + 5;
    ctx.fillStyle = COLOR.gold;
    ctx.beginPath(); ctx.moveTo(px, py - 3.5); ctx.lineTo(px + 3.5, py); ctx.lineTo(px, py + 3.5); ctx.lineTo(px - 3.5, py); ctx.closePath(); ctx.fill();
  }
  // 终点小旗
  if (!maxX || terrain.finishX <= maxX) icon(ctx, 'flag', st.x + st.w - 2, st.y - 6, 14, { color: COLOR.ink });
  if (prog != null) seal(ctx, '', ix + iw * Math.min(1, prog), st.y + st.h / 2, st.h + 8, { round: true });
}

// 一排候选字；current 是当前用着的字（朱红框），带技能的字右上角有个小红印
function drawCands(ctx, rects, cands, current) {
  rects.forEach((b, i) => {
    const ch = cands[i];
    if (!ch) { panel(ctx, b, { kind: 'slot' }); return; }
    const cur = !!current && ch === current;
    panel(ctx, b, { kind: 'paper', on: cur });
    const gs = Math.min(b.h - 8, b.w - 10);
    glyph(ctx, glyphs.strokesOf(ch), b.x + b.w / 2, b.y + b.h / 2 + 1, gs, COLOR.ink, Math.max(2.5, gs * 0.085));
    if (skillOf(ch)) seal(ctx, '', b.x + b.w - 7, b.y + 7, 9, { round: true });
  });
}

// 部位卡片：部位名、字、技能。opt.on 选中（深色）；opt.glow 朱红框；opt.dim 变淡
function drawRoleCard(ctx, b, role, ch, opt) {
  opt = opt || {};
  const on = !!opt.on;
  panel(ctx, b, { kind: on ? 'ink' : 'paper', on: !!opt.glow });
  const fg = on ? PAPER_TEXT : COLOR.inkSoft;
  ttext(ctx, ROLE_NAME[role], b.x + 11, b.y + 16, 15, fg, 'left');
  const gs = Math.min(b.h - 12, 44);
  glyph(ctx, glyphs.strokesOf(ch), b.x + b.w - gs / 2 - 9, b.y + b.h / 2 + 2, gs, on ? PAPER_TEXT : (role === 'body' ? COLOR.ink : COLOR.red), Math.max(3, gs * 0.09));
  const k = skillOf(ch);
  if (k) {
    ttext(ctx, SKILLS[k].name, b.x + 11, b.y + b.h - 15, 14, on ? '#f0b49a' : COLOR.red, 'left');
  } else {
    ctx.fillStyle = on ? 'rgba(246,239,223,0.35)' : 'rgba(31,29,26,0.18)';
    ctx.fillRect(b.x + 12, b.y + b.h - 15, 14, 1.5);
  }
  if (opt.dim) {
    ctx.save();
    roundRect(ctx, b.x + 1, b.y + 1, b.w - 2, b.h - 2, 4);
    ctx.fillStyle = 'rgba(236,228,208,0.62)';
    ctx.fill();
    ctx.restore();
  }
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

// 提示文字：从 y0 往下排，每条衬一笔淡墨
function drawToasts(G, y0) {
  const ctx = G.ctx, src = tinted('brush', 'rgba(29,27,24,0.8)');
  let ty = y0;
  for (const t of G.toasts) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, t.t * 2);
    ctx.font = font(15, true);
    // 底条按宽度（取整到 8）缓存成一张图
    const tw = Math.min(G.W - 24, Math.ceil((ctx.measureText(t.s).width + 44) / 8) * 8);
    const strip = src && cached('toast:' + tw, tw, 34, x => three(x, src, 0, 0, tw, 34, 120));
    if (strip) ctx.drawImage(strip, snap(G.W / 2 - tw / 2), snap(ty - 17), strip.width / dpr(), strip.height / dpr());
    else if (src) three(ctx, src, G.W / 2 - tw / 2, ty - 17, tw, 34, 120);
    text(ctx, t.s, G.W / 2, ty, 15, src ? PAPER_TEXT : COLOR.ink, 'center', true);
    ctx.restore();
    ty += src ? 32 : 24;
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

module.exports = {
  TINT, ICONS, levelTitle, init, btn, bg, panel, heading, seal, icon, stars, overlay, logo,
  drawStrip, drawCands, drawRoleCard, bodyTraits, drawToasts, row, roleRow, ROLE_NAME,
};
