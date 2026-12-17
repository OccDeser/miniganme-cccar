// 各个场景共用的界面部件（试车场画风，见 docs/art-direction.md）。场景里只调用这些，不自己画花样，改样子只改这里。
//   init(G)                      main.js 在建好 G.assets 后调一次（背景图要用素材）
//   btn(G, b, label, opt)        按钮，按下有反馈。opt.kind: 'glass' 烟熏玻璃（默认）| 'primary' 安全黄实底黑字 | 'ghost' 只有发丝框
//                                 opt.size 字号, opt.icon 图标名（画在字左边）, opt.iconColor, opt.sub 第二行小字,
//                                 opt.disabled 变灰, opt.on 选中（黄框）, opt.face 字体（primary 默认 'title'，其余 'body'）；
//                                 'bare' 没有底和框（顶栏的返回箭头），图标白色
//   bg(G, kind, opt)             整屏背景：'menu' 试车场黎明（默认）| 'plain' 深色。opt.deck 让背景图里平台的顶边落在这个 y；opt.dim 压暗 0–1
//   panel(ctx, b, opt)           面板：opt.kind 'glass'（默认）| 'solid' 更实 | 'slot' 凹格；opt.on 黄框；opt.r 圆角；opt.ticks 四角十字标
//   heading(ctx, s, x, y, size, color, align)   得意黑标题
//   mono(ctx, s, x, y, size, color, align)      数字字体（Barlow），返回宽度
//   icon(ctx, name, x, y, size, opt)            1.5 像素线性图标，(x, y) 是中心；名字见 ICONS；opt.color；opt.fill 实心
//   stars(ctx, n, max, x, y, size, opt)         星级，(x, y) 是中心；opt.t 每颗星出现的动画进度（数组，0–1）；opt.gap 星距倍数
//   stamp(ctx, s, x, y, size, opt)              测试报告章：无衬线粗体描边章，(x, y) 中心、size 高；opt.color、opt.t 盖下来的进度、opt.rot
//   tag(ctx, s, x, y, opt)                      黄底小标签（新纪录），(x, y) 是左边中点；返回宽度
//   hazard(ctx, x, y, w, h, opt)                黄黑警示斜纹
//   dim(ctx, x0, y0, x1, y1, label, opt)        尺寸标注：细线、箭头、数字（横的写上面，竖的写右边；opt.left 竖的写左边）
//   toggle(ctx, b, on)                          开关
//   profile(ctx, terrain, b, opt)               地形剖面小图（测试单、章节卡）
//   carPreview(ctx, picks, gy, cx, k, opt)      用材质画一辆车（三个零件说明），车底落在 gy、外框中点在 cx；返回车的外框（像素和米）
//   carSketch(ctx, picks, b, opt)               平涂画一辆车，放进方框 b（图纸列表、结算）
//   demoCar(ctx, gy, cx, k)                     首页、章节卡上的样车：三笔画的零件（白色工程原型），返回外框
//   overlay(G, a)                               弹窗底下把整屏压暗
//   logo(ctx, x, y, w, t)                       游戏名 logo：得意黑 + 安全黄速度线 + 小号英文，(x, y) 是字的中心
//   board(ctx, b, opt)                          深色工程网格纸画板：十字线（opt.origin 放在哪，默认中心）；opt.axle 轮轴准星；opt.mounts 车身上的前后轴安装点；opt.label 角上的小字
//   inkBar(ctx, b, frac, opt)                   墨水条（还剩多少墨，0–1）
//   partCard(ctx, b, role, part, opt)           部位卡：部位名 + 零件缩略图（part 是 shape 或零件说明，drawPartThumb 平涂；opt.draw 可单独指定）
//   setPartDrawer(fn)                           fn(ctx, part, role, cx, cy, size)：换掉缩略图的画法
//   weightGauge(ctx, b, d)                      车重读数：整车千克（含水）+ 接到的水（d: { kg, water, cap, drops }）
//   floatBadge(ctx, f, x, y, opt)               浮沉标（'浮' | '半浮' | '沉'）
//   specSheet(ctx, b, d)                        试车数据单（窄的，竖排）：质量、浮沉、吃水、接雨、轮子、每笔的墨
//   specTable(ctx, b, st, opt)                  造车页的数据单（整宽三行）：st 是 parts.carStats(picks)；partFacts(st, role) 一个零件的一句话
//   starReqs(ctx, b, def, got)                  星级要求一行（到终点 / 时间 / 本关附加要求 def.star3）；star3Of(def) 取附加要求
//   ITEM_LABEL / ITEM_ICON / ITEM_DESC          三个道具在界面上的名字、图标、一句话说明（重画、球、装置）
//   drawStrip / drawToasts                      比赛和造车专用的部件
// 图标、面板、logo 全用代码画（清楚、省包体）；素材只有背景图和分享图（tools/assets/ui.js 生成）。图没加载到时照样能画。
// 运行时不用 ctx.filter、shadowBlur、Path2D。
const { ROLE_NAME } = require('../core/session.js');
const C = require('../core/config.js');
const { COLOR, font, text, drawShape, drawShapeFlat, drawPartThumb, drawCar, roundRect, hit } = require('./draw.js');
const { shapeOf, carBox: carBoxM } = require('./parts.js');
const BRAND = require('./brand.js');

// 背景图 bg.jpg 里平台顶边在图高的这个比例（tools/assets/ui.js 裁图时对齐到这里），上下两头的颜色
const BG = { deck: 0.62, top: '#314E7C', bottom: '#121824' };
const R = 6;   // 面板、按钮的圆角

const levelTitle = def => (def.id ? def.id + ' ' + def.name : def.name);

// ---------- 素材 ----------
let G_ = null;
function init(G) { G_ = G; }
const img = name => (G_ && G_.assets ? G_.assets.img('ui/' + name) : null);
const dpr = () => (G_ && G_.dpr) || 2;
// 对齐到屏幕像素：发丝线落在整像素上才清楚
const px = v => Math.round(v * dpr()) / dpr();

// ---------- 字 ----------
function heading(ctx, s, x, y, size, color, align) {
  text(ctx, s, x, y, size, color || COLOR.text, align || 'center', false, 'title');
}
function mono(ctx, s, x, y, size, color, align) {
  text(ctx, s, x, y, size, color || COLOR.text, align || 'center', false, 'mono');
  return ctx.measureText(s).width;
}
// 量宽度
function measure(ctx, s, size, face, bold) { ctx.font = font(size, bold, face); return ctx.measureText(s).width; }
// 字号：放不下就缩小，最小 min
function fit(ctx, s, size, w, face, min) {
  let f = size;
  while (f > (min || 10) && measure(ctx, s, f, face) > w) f -= 1;
  return f;
}

// ---------- 面板 ----------
const FILL = {
  glass: 'rgba(18,24,36,0.72)',
  solid: 'rgba(16,21,31,0.92)',
  slot: 'rgba(6,9,14,0.45)',
};
// 旧的 kind 名字（paper、scroll、ink）对到新的
const PANEL_ALIAS = { paper: 'glass', scroll: 'solid', ink: 'solid' };
function panel(ctx, b, opt) {
  opt = opt || {};
  const kind = PANEL_ALIAS[opt.kind] || opt.kind || 'glass', r = opt.r != null ? Math.min(opt.r, R) : R;
  const x = px(b.x), y = px(b.y), w = px(b.x + b.w) - x, h = px(b.y + b.h) - y;
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = opt.fill || FILL[kind] || FILL.glass;
  ctx.fill();
  // 发丝描边：画在里面半个像素
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, Math.max(0, r - 0.5));
  ctx.lineWidth = 1;
  ctx.strokeStyle = opt.on ? COLOR.accent : opt.line || (kind === 'slot' ? 'rgba(255,255,255,0.08)' : COLOR.line);
  if (opt.on) ctx.lineWidth = 1.5;
  ctx.stroke();
  // 玻璃上沿一道很淡的高光
  if (kind !== 'slot' && !opt.on && h > 14) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(x + r, y + 1, w - r * 2, 1);
  }
  if (opt.ticks) ticks(ctx, { x, y, w, h });
}

// 测试报告的四角十字标和上下边中间的小圆
function ticks(ctx, b) {
  const s = 5, i = 12;
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const [x, y] of [[b.x + i, b.y + i], [b.x + b.w - i, b.y + i], [b.x + i, b.y + b.h - i], [b.x + b.w - i, b.y + b.h - i]]) {
    ctx.moveTo(px(x) + 0.5 - s, px(y) + 0.5); ctx.lineTo(px(x) + 0.5 + s, px(y) + 0.5);
    ctx.moveTo(px(x) + 0.5, px(y) + 0.5 - s); ctx.lineTo(px(x) + 0.5, px(y) + 0.5 + s);
  }
  ctx.stroke();
  ctx.restore();
}

// 横的发丝分隔线
function rule(ctx, x0, x1, y, color) {
  ctx.fillStyle = color || COLOR.line;
  ctx.fillRect(px(x0), px(y), px(x1) - px(x0), 1);
}
// 竖的发丝分隔线
function vrule(ctx, x, y0, y1, color) {
  ctx.fillStyle = color || COLOR.line;
  ctx.fillRect(px(x), px(y0), 1, px(y1) - px(y0));
}

// ---------- 按钮 ----------
// 旧的 kind 名字（ink、red、paper）对到新的
const KIND_ALIAS = { red: 'primary', ink: 'glass', paper: 'glass' };
function btn(G, b, label, opt) {
  opt = opt || {};
  const kind = KIND_ALIAS[opt.kind] || opt.kind || 'glass';
  const ctx = G.ctx, dis = !!opt.disabled, down = !dis && G.press && hit(b, G.press.x, G.press.y);
  const primary = kind === 'primary';
  ctx.save();
  if (down) {
    // 按下：下沉一点、略缩小
    ctx.translate(b.x + b.w / 2, b.y + b.h / 2 + 1);
    ctx.scale(0.98, 0.96);
    ctx.translate(-(b.x + b.w / 2), -(b.y + b.h / 2));
  }
  let color;
  if (primary && !dis) {
    const x = px(b.x), y = px(b.y), w = px(b.x + b.w) - x, h = px(b.y + b.h) - y;
    roundRect(ctx, x, y, w, h, R);
    ctx.fillStyle = down ? '#D9AA22' : COLOR.accent;
    ctx.fill();
    // 上沿亮、下沿暗，像一块喷漆钢板
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    ctx.fillRect(x + R, y + 1, w - R * 2, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(x + R, y + h - 2, w - R * 2, 1);
    color = COLOR.onAccent;
  } else if (primary) {
    panel(ctx, b, { fill: 'rgba(242,194,48,0.14)', line: 'rgba(242,194,48,0.3)' });
    color = 'rgba(242,194,48,0.45)';
  } else if (kind === 'bare') {
    if (down) { roundRect(ctx, px(b.x), px(b.y), Math.round(b.w), Math.round(b.h), R); ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fill(); }
    color = dis ? COLOR.faint : COLOR.text;
  } else if (kind === 'ghost') {
    panel(ctx, b, { fill: down ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0)', line: dis ? 'rgba(255,255,255,0.1)' : COLOR.lineHi, on: opt.on });
    color = dis ? COLOR.faint : COLOR.text;
  } else {
    panel(ctx, b, { fill: down ? 'rgba(34,44,62,0.82)' : null, line: down ? COLOR.lineHi : null, on: opt.on });
    color = dis ? COLOR.faint : COLOR.text;
  }
  if (opt.color && !dis) color = opt.color;
  const face = opt.face || (primary ? 'title' : 'body');
  const size = opt.size || (primary ? 22 : 16);
  const iconColor = dis ? color : opt.iconColor || (primary ? COLOR.onAccent : kind === 'bare' ? COLOR.text : COLOR.accent);
  const cy = b.y + b.h / 2 - (opt.sub ? 7 : 0);
  if (opt.icon || label) {
    const tw = label ? measure(ctx, label, size, face) : 0, is = Math.round(size * 1.15), gap = label && opt.icon ? Math.round(size * 0.5) : 0;
    const iw = opt.icon ? is : 0;
    const x0 = b.x + b.w / 2 - (tw + iw + gap) / 2;
    if (opt.icon) icon(ctx, opt.icon, x0 + is / 2, cy, is, { color: iconColor });
    if (label) text(ctx, label, x0 + iw + gap, cy + (face === 'title' ? 1 : 0), size, color, 'left', false, face);
  }
  if (opt.sub) text(ctx, opt.sub, b.x + b.w / 2, cy + size * 0.5 + 9, 11, dis ? COLOR.faint : primary ? 'rgba(20,22,26,0.7)' : COLOR.sub, 'center');
  ctx.restore();
}

// ---------- 背景 ----------
let grads = {}, gradKey = '';
function grad(ctx, key, make) {
  const k = G_ ? G_.W + 'x' + G_.H : '';
  if (gradKey !== k) { grads = {}; gradKey = k; }
  return grads[key] || (grads[key] = make());
}

function bg(G, kind, opt) {
  opt = opt || {};
  const ctx = G.ctx, W = G.W, H = G.H;
  const deck = opt.deck != null ? opt.deck : H * 0.62;
  if (kind === 'plain') {
    // 纯深色：上面略亮的蓝灰到底色
    ctx.fillStyle = grad(ctx, 'plain', () => {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#1C2535'); g.addColorStop(1, COLOR.night);
      return g;
    });
    ctx.fillRect(0, 0, W, H);
    if (opt.dim) { ctx.fillStyle = 'rgba(10,14,22,' + opt.dim + ')'; ctx.fillRect(0, 0, W, H); }
    return;
  }
  const im = img('bg');
  // 旧的 kind：'paper'、'scroll' 当成压暗的菜单背景
  if ((kind === 'paper' || kind === 'scroll') && opt.dim == null) opt = Object.assign({}, opt, { dim: 0.55 });
  if (im) {
    // 宽铺满；平台顶边对齐到 deck。图上下不够的地方用图边的颜色补
    const s = Math.max(W / im.width, (deck / BG.deck) / im.height, (H - deck) / ((1 - BG.deck) * im.height));
    const w = im.width * s, h = im.height * s, x = (W - w) / 2, y = deck - BG.deck * h;
    if (y > 0) { ctx.fillStyle = BG.top; ctx.fillRect(0, 0, W, Math.ceil(y)); }
    if (y + h < H) { ctx.fillStyle = BG.bottom; ctx.fillRect(0, Math.floor(y + h), W, H - y - h + 1); }
    ctx.drawImage(im, x, y, w, h);
  } else {
    // 没有图：天空渐变 + 地平线一点暖光 + 混凝土
    ctx.fillStyle = grad(ctx, 'sky' + deck, () => {
      const g = ctx.createLinearGradient(0, 0, 0, deck);
      g.addColorStop(0, '#2A426A'); g.addColorStop(0.7, '#4A5F86'); g.addColorStop(0.93, '#C98A6E'); g.addColorStop(1, '#3B4658');
      return g;
    });
    ctx.fillRect(0, 0, W, deck);
    ctx.fillStyle = grad(ctx, 'wall' + deck, () => {
      const g = ctx.createLinearGradient(0, deck, 0, H);
      g.addColorStop(0, '#4E555F'); g.addColorStop(0.35, '#2C3340'); g.addColorStop(1, BG.bottom);
      return g;
    });
    ctx.fillRect(0, deck, W, H - deck);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillRect(0, px(deck), W, 1);
    hazard(ctx, 0, deck + 1, 34, 6);
    hazard(ctx, W - 34, deck + 1, 34, 6);
  }
  if (opt.dim) { ctx.fillStyle = 'rgba(10,14,22,' + opt.dim + ')'; ctx.fillRect(0, 0, W, H); }
}

// 画面上、下两头的渐暗（文字和按钮压在背景图上时更清楚）
function shade(G, y0, y1, a, up) {
  const ctx = G.ctx;
  ctx.fillStyle = grad(ctx, 'shade' + y0 + ':' + y1 + ':' + a + up, () => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(up ? 1 : 0, 'rgba(10,14,22,0)');
    g.addColorStop(up ? 0 : 1, 'rgba(10,14,22,' + a + ')');
    return g;
  });
  ctx.fillRect(0, y0, G.W, y1 - y0);
}

// ---------- 图标（24 格的线稿，1.5 像素线） ----------
const TAU = Math.PI * 2;
function poly(x, pts, close) {
  x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
  if (close) x.closePath();
}
function circle(x, cx, cy, r) { x.beginPath(); x.arc(cx, cy, r, 0, TAU); }
function starPath(x, cx, cy, R0, r0) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? r0 : R0;
    const X = cx + Math.cos(a) * r, Y = cy + Math.sin(a) * r;
    if (i) x.lineTo(X, Y); else x.moveTo(X, Y);
  }
  x.closePath();
}
// 每个图标：x 是画布（已平移缩放到 24 格），S = 描线，F = 填充
const ICON_DRAW = {
  swap(x, S) { poly(x, [[4, 8], [19.5, 8]]); S(); poly(x, [[15.5, 4], [19.5, 8], [15.5, 12]]); S(); poly(x, [[20, 16], [4.5, 16]]); S(); poly(x, [[8.5, 12], [4.5, 16], [8.5, 20]]); S(); },
  ball(x, S) {
    circle(x, 12, 12, 8.5); S();
    x.beginPath(); x.ellipse(12, 12, 3.8, 8.5, 0, 0, TAU); S();
    poly(x, [[3.5, 12], [20.5, 12]]); S();
    x.beginPath(); x.moveTo(5.2, 7.5); x.quadraticCurveTo(12, 9.6, 18.8, 7.5); S();
    x.beginPath(); x.moveTo(5.2, 16.5); x.quadraticCurveTo(12, 14.4, 18.8, 16.5); S();
  },
  skill(x, S, F, o) { poly(x, [[13.5, 2.5], [5.5, 13.5], [11.5, 13.5], [10.5, 21.5], [18.5, 10.5], [12.5, 10.5]], true); if (o.fill) F(); else S(); },
  settings(x, S) {
    x.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      const p = [[7.3, a - 0.4], [9.6, a - 0.2], [9.6, a + 0.2], [7.3, a + 0.4]];
      p.forEach(([r, t], i) => { const X = 12 + Math.cos(t) * r, Y = 12 + Math.sin(t) * r; if (!k && !i) x.moveTo(X, Y); else x.lineTo(X, Y); });
    }
    x.closePath(); S();
    circle(x, 12, 12, 3.2); S();
  },
  book(x, S) {
    x.beginPath();
    x.moveTo(12, 6.5); x.bezierCurveTo(9.5, 4.9, 6, 4.7, 3, 5.4); x.lineTo(3, 18.6); x.bezierCurveTo(6, 17.9, 9.5, 18.1, 12, 19.6);
    x.bezierCurveTo(14.5, 18.1, 18, 17.9, 21, 18.6); x.lineTo(21, 5.4); x.bezierCurveTo(18, 4.7, 14.5, 4.9, 12, 6.5); x.closePath(); S();
    poly(x, [[12, 6.5], [12, 19.6]]); S();
  },
  share(x, S) {
    for (const [cx, cy] of [[17.5, 5.5], [6.5, 12], [17.5, 18.5]]) { circle(x, cx, cy, 2.6); S(); }
    poly(x, [[8.8, 10.7], [15.2, 6.8]]); S(); poly(x, [[8.8, 13.3], [15.2, 17.2]]); S();
  },
  lock(x, S) {
    roundRect(x, 5.5, 10.5, 13, 10, 1.8); S();
    x.beginPath(); x.moveTo(8.5, 10.5); x.lineTo(8.5, 7.8); x.arc(12, 7.8, 3.5, Math.PI, 0); x.lineTo(15.5, 10.5); S();
    poly(x, [[12, 14.3], [12, 16.7]]); S();
  },
  back(x, S) { poly(x, [[20, 12], [4.5, 12]]); S(); poly(x, [[10.5, 6], [4.5, 12], [10.5, 18]]); S(); },
  next(x, S) { poly(x, [[9, 5], [16, 12], [9, 19]]); S(); },
  pause(x, S) { poly(x, [[9, 6], [9, 18]]); S(); poly(x, [[15, 6], [15, 18]]); S(); },
  retry(x, S) {
    const a0 = -Math.PI / 2 + 0.35, a1 = a0 + TAU - 0.95, r = 7.5;
    x.beginPath(); x.arc(12, 12, r, a0, a1); S();
    const ex = 12 + Math.cos(a1) * r, ey = 12 + Math.sin(a1) * r, dx = -Math.sin(a1), dy = Math.cos(a1);
    const h = 4.2;
    poly(x, [[ex - (dx * Math.cos(0.6) - dy * Math.sin(0.6)) * h, ey - (dy * Math.cos(0.6) + dx * Math.sin(0.6)) * h], [ex, ey],
      [ex - (dx * Math.cos(-0.6) - dy * Math.sin(-0.6)) * h, ey - (dy * Math.cos(-0.6) + dx * Math.sin(-0.6)) * h]]); S();
  },
  home(x, S) { poly(x, [[3.5, 11.5], [12, 4], [20.5, 11.5]]); S(); poly(x, [[6.5, 9.5], [6.5, 20], [17.5, 20], [17.5, 9.5]]); S(); poly(x, [[10, 20], [10, 14.5], [14, 14.5], [14, 20]]); S(); },
  star(x, S, F, o) { starPath(x, 12, 12.6, 9.6, 4.1); if (o.fill) F(); else S(); },
  play(x, S, F, o) { poly(x, [[8, 5.5], [18.5, 12], [8, 18.5]], true); if (o.fill) F(); else S(); },
  close(x, S) { poly(x, [[6, 6], [18, 18]]); S(); poly(x, [[18, 6], [6, 18]]); S(); },
  sound(x, S) {
    poly(x, [[4, 9.5], [7.5, 9.5], [12, 5.5], [12, 18.5], [7.5, 14.5], [4, 14.5]], true); S();
    x.beginPath(); x.moveTo(15.5, 9); x.quadraticCurveTo(17.6, 12, 15.5, 15); S();
    x.beginPath(); x.moveTo(18, 6.5); x.quadraticCurveTo(21.6, 12, 18, 17.5); S();
  },
  music(x, S) { poly(x, [[9, 17.5], [9, 5.5], [19, 3.5], [19, 15.5]]); S(); circle(x, 6.6, 17.5, 2.4); S(); circle(x, 16.6, 15.5, 2.4); S(); poly(x, [[9, 9], [19, 7]]); S(); },
  vibrate(x, S) { roundRect(x, 8, 4, 8, 16, 1.6); S(); poly(x, [[4.5, 8.5], [4.5, 15.5]]); S(); poly(x, [[19.5, 8.5], [19.5, 15.5]]); S(); poly(x, [[11, 17], [13, 17]]); S(); },
  flag(x, S, F) {
    poly(x, [[5, 21], [5, 3.5]]); S();
    x.beginPath(); x.rect(5, 4, 14, 9); S();
    const w = 3.5, h = 4.5;
    x.beginPath();
    for (const [i, j] of [[0, 0], [2, 0], [1, 1], [3, 1]]) x.rect(5 + i * w, 4 + j * h, w, h);
    F();
  },
  clock(x, S) { circle(x, 12, 12, 8.5); S(); poly(x, [[12, 7], [12, 12], [15.5, 14]]); S(); },
  rain(x, S, F, o) {
    x.beginPath(); x.moveTo(12, 3.5); x.bezierCurveTo(12, 3.5, 5.8, 10.6, 5.8, 14.6); x.arc(12, 14.6, 6.2, Math.PI, 0, true);
    x.bezierCurveTo(18.2, 10.6, 12, 3.5, 12, 3.5); x.closePath(); if (o.fill) F(); else S();
  },
  edit(x, S) { poly(x, [[4.5, 19.5], [5.5, 15.2], [15.5, 5.2], [18.8, 8.5], [8.8, 18.5]], true); S(); poly(x, [[13.2, 7.5], [16.5, 10.8]]); S(); },
  endless(x, S) {
    x.beginPath(); x.moveTo(12, 12);
    x.bezierCurveTo(9.4, 7.6, 3.5, 7.8, 3.5, 12); x.bezierCurveTo(3.5, 16.2, 9.4, 16.4, 12, 12);
    x.bezierCurveTo(14.6, 7.6, 20.5, 7.8, 20.5, 12); x.bezierCurveTo(20.5, 16.2, 14.6, 16.4, 12, 12); S();
  },
  daily(x, S, F) {
    roundRect(x, 4, 5.5, 16, 14.5, 1.8); S(); poly(x, [[4, 10], [20, 10]]); S();
    poly(x, [[8.5, 3.5], [8.5, 7.5]]); S(); poly(x, [[15.5, 3.5], [15.5, 7.5]]); S();
    x.beginPath(); x.rect(13.2, 13.2, 3.4, 3.4); F();
  },
  // 重画：一笔曲线 + 笔尖
  redraw(x, S) {
    x.beginPath(); x.moveTo(3.5, 17); x.bezierCurveTo(6, 9, 10, 20, 13, 13.5); S();
    poly(x, [[13.8, 13.2], [18.6, 4.4], [21, 5.8], [16.2, 14.6], [13.2, 16.4]], true); S();
  },
  wrench(x, S) {
    x.beginPath(); x.moveTo(14.5, 3.6); x.arc(16.2, 7.8, 4.6, -1.95, 2.55, true); x.lineTo(5.2, 20.4); x.lineTo(3.6, 18.8); x.lineTo(12.5, 9.9);
    x.arc(16.2, 7.8, 4.6, 2.62, -1.2, true); x.lineTo(15.4, 7.6); x.closePath(); S();
  },
  info(x, S, F) { circle(x, 12, 12, 8.5); S(); poly(x, [[12, 11], [12, 16.5]]); S(); circle(x, 12, 7.9, 1.05); F(); },
  check(x, S) { poly(x, [[5, 12.5], [10, 17.5], [19, 7]]); S(); },
  // 壶铃（车重）
  weight(x, S) {
    circle(x, 12, 14.6, 6.4); S();
    x.beginPath(); x.moveTo(8.2, 9.6); x.lineTo(7.9, 7); x.quadraticCurveTo(12, 2.6, 16.1, 7); x.lineTo(15.8, 9.6); S();
    poly(x, [[9.6, 15.5], [14.4, 15.5]]); S();
  },
  // 存：往托盘里放的箭头
  save(x, S) { poly(x, [[12, 3.5], [12, 14.5]]); S(); poly(x, [[7.5, 10], [12, 14.5], [16.5, 10]]); S(); poly(x, [[4, 14], [4, 20], [20, 20], [20, 14]]); S(); },
  ruler(x, S) { x.beginPath(); x.rect(3, 8.5, 18, 7); S(); for (const [X, l] of [[7, 3], [11, 4.5], [15, 3], [19, 4.5]]) { poly(x, [[X, 8.5], [X, 8.5 + l]]); S(); } },
  // 技能
  fly(x, S) { poly(x, [[3, 11.5], [21, 4], [14, 20], [11.2, 13.2]], true); S(); poly(x, [[11.2, 13.2], [21, 4]]); S(); },
  dash(x, S) { for (const [y, a] of [[8, 4.5], [12, 2.5], [16, 4.5]]) { poly(x, [[a, y], [11, y]]); S(); } poly(x, [[13, 6], [19.5, 12], [13, 18]]); S(); },
  jump(x, S) { poly(x, [[12, 15], [12, 4]]); S(); poly(x, [[7.5, 8.5], [12, 4], [16.5, 8.5]]); S(); poly(x, [[5, 20], [19, 20]]); S(); poly(x, [[8.5, 17.5], [15.5, 17.5]]); S(); },
  float(x, S) { poly(x, [[3.5, 13], [20.5, 13], [17.5, 18], [6.5, 18]], true); S(); poly(x, [[12, 13], [12, 4]]); S(); poly(x, [[12, 4.5], [17.5, 11], [12, 11]]); S(); },
  steady(x, S) { poly(x, [[8, 9.5], [16, 9.5], [18.5, 19.5], [5.5, 19.5]], true); S(); circle(x, 12, 6.3, 2.4); S(); },
  grow(x, S) {
    poly(x, [[4, 9], [4, 4], [9, 4]]); S(); poly(x, [[15, 4], [20, 4], [20, 9]]); S();
    poly(x, [[20, 15], [20, 20], [15, 20]]); S(); poly(x, [[9, 20], [4, 20], [4, 15]]); S();
    x.beginPath(); x.rect(9, 9, 6, 6); S();
  },
};
const ICONS = Object.keys(ICON_DRAW);

function icon(ctx, name, x, y, size, opt) {
  opt = opt || {};
  const f = ICON_DRAW[name];
  if (!f) return;
  const k = size / 24, color = opt.color || COLOR.text;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(k, k);
  ctx.lineWidth = (opt.lw || Math.max(1.5, size * 0.065)) / k;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = color; ctx.fillStyle = color;
  f(ctx, () => ctx.stroke(), () => ctx.fill(), opt);
  ctx.restore();
}

// 碰撞测试标记：黑黄四分圆
function target(ctx, x, y, r) {
  ctx.save();
  for (let i = 0; i < 4; i++) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r, i * Math.PI / 2 - Math.PI / 2, (i + 1) * Math.PI / 2 - Math.PI / 2); ctx.closePath();
    ctx.fillStyle = i % 2 ? '#15171B' : COLOR.accent; ctx.fill();
  }
  circle(ctx, x, y, r); ctx.strokeStyle = '#15171B'; ctx.lineWidth = Math.max(0.8, r * 0.12); ctx.stroke();
  ctx.restore();
}

// ---------- 星 ----------
function stars(ctx, n, max, x, y, size, opt) {
  opt = opt || {};
  const gap = size * (opt.gap || 1.3);
  for (let i = 0; i < max; i++) {
    const cx = x + (i - (max - 1) / 2) * gap, lit = i < n;
    const t = opt.t ? Math.max(0, Math.min(1, opt.t[i] == null ? 1 : opt.t[i])) : 1;
    ctx.save();
    starPath(ctx, cx, y + size * 0.03, size * 0.5, size * 0.21);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.2, size * 0.045);
    ctx.strokeStyle = opt.off || 'rgba(242,244,247,0.55)';
    ctx.stroke();
    if (lit && t > 0) {
      // 出现：从大落到原大小，落定时有一点回弹
      const e = 1 - Math.pow(1 - t, 3), k = 1 + 0.7 * (1 - e) - 0.06 * Math.sin(t * Math.PI);
      ctx.globalAlpha *= Math.min(1, t * 2.5);
      starPath(ctx, cx, y + size * 0.03, size * 0.5 * k, size * 0.21 * k);
      ctx.fillStyle = COLOR.accent;
      ctx.fill();
    }
    ctx.restore();
  }
}

// ---------- 章、标签、警示条、尺寸标注、开关 ----------
function stamp(ctx, s, x, y, size, opt) {
  opt = opt || {};
  const color = opt.color || COLOR.accent, t = opt.t == null ? 1 : Math.max(0, Math.min(1, opt.t));
  if (t <= 0) return;
  const fs = size * 0.56, w = measure(ctx, s, fs, 'title') + size * 0.72, h = size;
  const k = 1 + 0.9 * Math.pow(1 - t, 2);
  ctx.save();
  ctx.globalAlpha *= Math.min(1, t * 1.6);
  ctx.translate(x, y);
  ctx.rotate(opt.rot == null ? -0.12 : opt.rot);
  ctx.scale(k, k);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.06);
  roundRect(ctx, -w / 2, -h / 2, w, h, size * 0.1);
  ctx.stroke();
  ctx.lineWidth = 1;
  roundRect(ctx, -w / 2 + size * 0.1, -h / 2 + size * 0.1, w - size * 0.2, h - size * 0.2, size * 0.05);
  ctx.stroke();
  text(ctx, s, 0, size * 0.03, fs, color, 'center', false, 'title');
  ctx.restore();
}

function tag(ctx, s, x, y, opt) {
  opt = opt || {};
  const size = opt.size || 12, w = Math.ceil(measure(ctx, s, size, 'body', true) + size * 1.1), h = Math.round(size * 1.65);
  roundRect(ctx, px(x), px(y - h / 2), w, h, 3);
  ctx.fillStyle = opt.color || COLOR.accent;
  ctx.fill();
  text(ctx, s, x + w / 2, y + 0.5, size, opt.text || COLOR.onAccent, 'center', true);
  return w;
}

function hazard(ctx, x, y, w, h, opt) {
  opt = opt || {};
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = opt.color || COLOR.accent;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = COLOR.stripe;
  const s = opt.step || Math.max(6, h * 1.4);
  ctx.beginPath();
  for (let X = x - h - s; X < x + w + h; X += s) {
    ctx.moveTo(X, y + h); ctx.lineTo(X + s / 2, y + h); ctx.lineTo(X + s / 2 + h, y); ctx.lineTo(X + h, y); ctx.closePath();
  }
  ctx.fill();
  ctx.restore();
}

// 尺寸标注：从 (x0, y0) 到 (x1, y1)（横的或竖的），两头有箭头和短的界线，label 写在中间（横的写上面，竖的写右边）
function dim(ctx, x0, y0, x1, y1, label, opt) {
  opt = opt || {};
  const color = opt.color || 'rgba(242,244,247,0.9)', vert = Math.abs(x1 - x0) < Math.abs(y1 - y0);
  ctx.save();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1;
  const o = 0.5;
  ctx.beginPath();
  if (vert) { ctx.moveTo(px(x0) + o, y0); ctx.lineTo(px(x0) + o, y1); } else { ctx.moveTo(x0, px(y0) + o); ctx.lineTo(x1, px(y0) + o); }
  ctx.stroke();
  // 界线
  const e = opt.ext == null ? 5 : opt.ext;
  if (e) {
    ctx.beginPath();
    if (vert) { ctx.moveTo(x0 - e, px(y0) + o); ctx.lineTo(x0 + e, px(y0) + o); ctx.moveTo(x0 - e, px(y1) + o); ctx.lineTo(x0 + e, px(y1) + o); }
    else { ctx.moveTo(px(x0) + o, y0 - e); ctx.lineTo(px(x0) + o, y0 + e); ctx.moveTo(px(x1) + o, y0 - e); ctx.lineTo(px(x1) + o, y0 + e); }
    ctx.stroke();
  }
  // 箭头
  const a = 5, b = 2.2;
  const head = (x, y, dx, dy) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dx * a - dy * b, y - dy * a + dx * b); ctx.lineTo(x - dx * a + dy * b, y - dy * a - dx * b); ctx.closePath(); ctx.fill(); };
  if (vert) { const s = y1 > y0 ? 1 : -1; head(x0 + o, y0, 0, -s); head(x0 + o, y1, 0, s); }
  else { const s = x1 > x0 ? 1 : -1; head(x0, y0 + o, -s, 0); head(x1, y0 + o, s, 0); }
  if (label) {
    const size = opt.size || 12;
    if (vert) mono(ctx, label, x0 + (opt.left ? -7 : 7), (y0 + y1) / 2, size, color, opt.left ? 'right' : 'left');
    else mono(ctx, label, (x0 + x1) / 2, y0 - size * 0.75, size, color, 'center');
  }
  ctx.restore();
}

function toggle(ctx, b, on) {
  const x = px(b.x), y = px(b.y), w = Math.round(b.w), h = Math.round(b.h);
  roundRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = on ? COLOR.accent : 'rgba(255,255,255,0.06)';
  ctx.fill();
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 3.5);
  ctx.strokeStyle = on ? COLOR.accent : COLOR.lineHi; ctx.lineWidth = 1; ctx.stroke();
  const k = h - 6, kx = on ? x + w - 3 - k : x + 3;
  roundRect(ctx, kx, y + 3, k, k, 3);
  ctx.fillStyle = on ? COLOR.onAccent : COLOR.sub;
  ctx.fill();
  mono(ctx, on ? 'ON' : 'OFF', on ? x + (w - k - 3) / 2 : x + 3 + k + (w - k - 3) / 2, y + h / 2 + 0.5, 11, on ? COLOR.onAccent : COLOR.sub);
}

// ---------- 地形剖面小图 ----------
// terrain：buildTerrain 的结果。画在 b 里：地面线（白）、下面一排短斜线、水（青）、雨（斜短线）、道具箱、终点旗
function profile(ctx, terrain, b, opt) {
  opt = opt || {};
  const fx = terrain.finishX, pts = terrain.points.filter(p => p[0] >= 0 && p[0] <= fx + 0.01);
  let y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  for (const pl of terrain.pools || []) y0 = Math.min(y0, pl.bottom != null ? pl.bottom : y0);
  const sx = b.w / fx, top = b.y + b.h * 0.3, bot = b.y + b.h * 0.78;
  const sy = Math.min(sx * (opt.exag || 3), (bot - top) / Math.max(0.5, y1 - y0));
  const X = v => b.x + v * sx, Y = v => bot - (v - y0) * sy;
  const color = opt.color || 'rgba(242,244,247,0.85)';
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // 水
  for (const z of terrain.features) {
    if (z.type !== 'water') continue;
    const wl = terrain.groundY(z.x0);
    ctx.beginPath();
    pts.filter(p => p[0] >= z.x0 && p[0] <= z.x1).forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
    ctx.lineTo(X(z.x1), Y(wl)); ctx.lineTo(X(z.x0), Y(wl)); ctx.closePath();
    ctx.fillStyle = 'rgba(95,196,216,0.35)'; ctx.fill();
    ctx.fillStyle = COLOR.water; ctx.fillRect(X(z.x0), px(Y(wl)), (z.x1 - z.x0) * sx, 1);
  }
  // 地面下的短斜线
  ctx.strokeStyle = 'rgba(242,244,247,0.3)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = b.x + 3; x < b.x + b.w; x += 5) {
    const gy = Y(terrain.groundY((x - b.x) / sx));
    ctx.moveTo(x, gy + 2); ctx.lineTo(x - 3, gy + 5.5);
  }
  ctx.stroke();
  // 地面线
  ctx.strokeStyle = color; ctx.lineWidth = opt.lw || 1.3;
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))));
  ctx.stroke();
  // 雨
  ctx.strokeStyle = 'rgba(95,196,216,0.9)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (const z of terrain.rains) {
    for (let x = X(z.x0) + 2; x < X(Math.min(z.x1, fx)) - 1; x += 4.5) {
      const gy = Math.min(Y(terrain.groundY((x - b.x) / sx)), bot) - (b.h * 0.3);
      ctx.moveTo(x + 1.5, gy - 4); ctx.lineTo(x, gy);
    }
  }
  ctx.stroke();
  // 道具箱
  ctx.fillStyle = COLOR.accent;
  for (const p of terrain.pickups) { const gx = X(p.x), gy = Y(terrain.groundY(p.x)); ctx.fillRect(px(gx - 2), px(gy - 6), 4, 4); }
  if (opt.flag !== false) icon(ctx, 'flag', X(fx) - 1, Y(terrain.groundY(fx)) - 7, 13, { color, lw: 1.1 });
  ctx.restore();
}

// ---------- 车 ----------
// picks：{ rear, body, front } 三个零件说明（预设名或 { pts }），也可以直接是三个 shape（{ rear: shape, ... }，见 carShapes）
const isShape = v => !!v && typeof v === 'object' && Array.isArray(v.segs);
function carShapes(picks) {
  const o = {};
  for (const r of ['rear', 'body', 'front']) { const v = picks && picks[r]; o[r] = isShape(v) ? v : shapeOf(v, r); }
  return o;
}
// 车的外框（米，原点在两轴连线中点）；一个零件都没有返回 null
function carBox(picks) { return carBoxM(carShapes(picks)); }

// 用材质画一辆车（造车台、结算）：车的最低点落在 gy，外框中点在 cx，每米 k 像素。opt.shadow false 不画地上的影子。
// 返回外框 { x0, x1, y0, y1 }（像素）和 { w, h }（米）；一个零件都没有返回 null
function carPreview(ctx, picks, gy, cx, k, opt) {
  opt = opt || {};
  const sh = carShapes(picks), c = carBoxM(sh);
  if (!c) return null;
  const ox = cx - (c.x0 + c.x1) / 2 * k, ay = gy + c.y0 * k, A = C.AXLE_X;   // 车原点（两轴连线中点）的屏幕位置
  if (opt.shadow !== false) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(cx, gy, c.w * k * 0.5, Math.max(2, k * 0.08), 0, 0, TAU); ctx.fill();
    ctx.restore();
  }
  drawCar(ctx, k, {
    rear: sh.rear && { shape: sh.rear, x: ox - A * k, y: ay, angle: 0 },
    body: sh.body && { shape: sh.body, x: ox, y: ay, angle: 0 },
    front: sh.front && { shape: sh.front, x: ox + A * k, y: ay, angle: 0 },
  });
  return { x0: ox + c.x0 * k, x1: ox + c.x1 * k, y0: gy - c.h * k, y1: gy, w: c.w, h: c.h, ox, ay };
}

// 平涂画一辆车，放进方框 b（图纸列表、结算里的小图）：opt.color、opt.pad 留边、opt.k 固定比例（不给就按方框放大）
function carSketch(ctx, picks, b, opt) {
  opt = opt || {};
  const sh = carShapes(picks), c = carBoxM(sh);
  if (!c) return null;
  const pad = opt.pad == null ? 4 : opt.pad;
  const k = opt.k || Math.min((b.w - pad * 2) / c.w, (b.h - pad * 2) / c.h);
  const ox = b.x + b.w / 2 - (c.x0 + c.x1) / 2 * k, ay = b.y + b.h / 2 + (c.y0 + c.y1) / 2 * k, A = C.AXLE_X;
  const o = { color: opt.color || COLOR.part, min: 1.2 };
  if (sh.rear) drawShapeFlat(ctx, sh.rear, ox - A * k, ay, k, o);
  if (sh.body) drawShapeFlat(ctx, sh.body, ox, ay, k, o);
  if (sh.front) drawShapeFlat(ctx, sh.front, ox + A * k, ay, k, o);
  // 轮心：安全黄小点
  ctx.fillStyle = COLOR.accent;
  for (const [s, ax] of [[sh.rear, -A], [sh.front, A]]) if (s) { circle(ctx, ox + ax * k, ay, Math.max(1.3, k * 0.08)); ctx.fill(); }
  return { k, x0: ox + c.x0 * k, x1: ox + c.x1 * k, y0: ay - c.y1 * k, y1: ay - c.y0 * k };
}

// 样车：后轮一圈歪歪的圆、车身一笔 U 形、前轮一笔圆角三角，都是“一笔画”的样子。单位米，y 向上，原点在两轴中间的地面上。
// 画法：管子一样的哑光白（暗边、左上高光），轮心有轮毂盖，车身底角用短支架接到轮轴（和物理一样，车身底边就在轮轴高度）
const DEMO = (() => {
  const Rw = C.WHEEL_RADIUS, A = C.AXLE_X;
  const loop = (cx, cy, r, n, f, turn) => Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n * (TAU + (turn || 0.35)) - 1.9, rr = r * f(t);
    return [cx + Math.cos(t) * rr, cy + Math.sin(t) * rr];
  });
  return {
    rear: loop(-A, Rw, Rw * 0.94, 40, t => 1 + 0.05 * Math.sin(t * 3 + 1) + 0.03 * Math.sin(t * 5)),
    front: loop(A, Rw, Rw * 0.95, 48, t => 0.86 + 0.16 * Math.cos(t * 3 + 0.5), 0.25),
    body: [[-0.96, 2.25], [-0.58, Rw + 0.12], [-0.46, Rw], [0.44, Rw], [0.56, Rw + 0.1], [0.9, 2.2], [1.14, 2.36]],
    th: C.BODY_HALF_THICK * 2,
  };
})();
function tube(ctx, pts, X, Y, w) {
  const path = () => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  path(); ctx.strokeStyle = COLOR.partEdge; ctx.lineWidth = w + 2.2; ctx.stroke();
  path(); ctx.strokeStyle = COLOR.part; ctx.lineWidth = w; ctx.stroke();
  // 左上来的光：往左上挪一点画一道细亮线
  ctx.save(); ctx.translate(-w * 0.16, -w * 0.18);
  path(); ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = Math.max(1, w * 0.22); ctx.stroke();
  ctx.restore();
}
function demoCar(ctx, gy, cx, k) {
  const X = v => cx + v * k, Y = v => gy - v * k, w = Math.max(3, DEMO.th * k), Rw = C.WHEEL_RADIUS, A = C.AXLE_X;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(cx, gy + 1, (A + Rw) * k * 1.05, Math.max(2, k * 0.08), 0, 0, TAU); ctx.fill();
  // 支架：车身底角到轮轴
  ctx.strokeStyle = '#8E949D'; ctx.lineWidth = Math.max(2, w * 0.55); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(X(-A), Y(Rw)); ctx.lineTo(X(-0.5), Y(Rw)); ctx.moveTo(X(A), Y(Rw)); ctx.lineTo(X(0.5), Y(Rw)); ctx.stroke();
  tube(ctx, DEMO.rear, X, Y, w);
  tube(ctx, DEMO.front, X, Y, w);
  tube(ctx, DEMO.body, X, Y, w);
  // 轮毂盖、螺栓、碰撞测试标记
  for (const ax of [-A, A]) {
    circle(ctx, X(ax), Y(Rw), w * 0.95); ctx.fillStyle = '#C9CDD3'; ctx.fill();
    ctx.strokeStyle = COLOR.partEdge; ctx.lineWidth = 1; ctx.stroke();
    circle(ctx, X(ax), Y(Rw), w * 0.3); ctx.fillStyle = '#5A5F68'; ctx.fill();
  }
  for (const p of [[-0.48, Rw], [0.46, Rw]]) { circle(ctx, X(p[0]), Y(p[1]), Math.max(1, w * 0.16)); ctx.fillStyle = '#6B7079'; ctx.fill(); }
  target(ctx, X(0), Y(Rw), Math.max(3, w * 0.62));
  target(ctx, X(-A), Y(Rw * 2) + w * 0.15, Math.max(2.5, w * 0.48));
  ctx.restore();
  return { x0: X(-A - Rw), x1: X(A + Rw), y0: Y(2.36 + DEMO.th / 2), y1: gy, w: (A + Rw) * 2, h: 2.36 + DEMO.th / 2 };
}

// ---------- 遮罩、logo ----------
function overlay(G, a) {
  const ctx = G.ctx;
  ctx.fillStyle = 'rgba(8,11,17,' + (a == null ? 0.62 : a).toFixed(3) + ')';
  ctx.fillRect(0, 0, G.W, G.H);
}

// logo：游戏名（brand.js 的 name）得意黑白字、字距略开；下面一道安全黄速度线（左细右粗），右边小号英文 + 宣传语，和字的右边对齐。
// (x, y) 是字的中心，w 是整个 logo 宽；t 是进场时间（速度线从左边划进来）。返回 { size, w, bottom }
function logo(ctx, x, y, w, t) {
  t = t == null ? 9 : t;
  const name = Array.from(BRAND.name), n = name.length, track = 0.1;
  let size = Math.round(w / (n * 0.98 + (n - 1) * track));
  ctx.font = font(size, false, 'title');
  const widths = () => name.map(c => ctx.measureText(c).width);
  let ws = widths(), tw = ws.reduce((a, b) => a + b, 0) + size * track * (n - 1);
  if (tw > w) { size = Math.floor(size * w / tw); ctx.font = font(size, false, 'title'); ws = widths(); tw = ws.reduce((a, b) => a + b, 0) + size * track * (n - 1); }
  const left = x - tw / 2;
  const a = Math.min(1, t / 0.5);
  ctx.save();
  ctx.globalAlpha *= a;
  let cx = left;
  name.forEach((c, i) => {
    // 字底下压一层淡淡的暗影（不用 shadowBlur）
    text(ctx, c, cx + size * 0.012, y + size * 0.03, size, 'rgba(6,10,18,0.35)', 'left', false, 'title');
    text(ctx, c, cx, y, size, COLOR.text, 'left', false, 'title');
    cx += ws[i] + size * track;
  });
  // 英文 + 宣传语：右边和字对齐，放不下就缩小
  const en = (BRAND.en || '') + (BRAND.tagline ? ' · ' : ''), tag = BRAND.tagline || '';
  let ts = Math.max(10, Math.round(size * 0.15));
  const tagW = () => measure(ctx, en, ts, 'mono') + measure(ctx, tag, ts, 'body');
  while (ts > 9 && tagW() > tw * 0.62) ts--;
  const ew = measure(ctx, en, ts, 'mono'), right = left + tw, tx = right - tagW();
  // 速度线：从左边划进来，停在英文前面
  const ly = y + size * 0.66, e = 1 - Math.pow(1 - Math.min(1, Math.max(0, (t - 0.15) / 0.55)), 3);
  const lx0 = left - size * 0.18, lx1 = lx0 + (tx - 10 - lx0) * e, th = Math.max(3, size * 0.055);
  if (lx1 > lx0 + 2) {
    ctx.fillStyle = COLOR.accent;
    ctx.beginPath(); ctx.moveTo(lx0, ly + th * 0.3); ctx.lineTo(lx1 + th * 0.4, ly - th * 0.5); ctx.lineTo(lx1, ly + th * 0.5); ctx.lineTo(lx0, ly + th * 0.5); ctx.closePath(); ctx.fill();
  }
  ctx.save();
  ctx.globalAlpha *= e;
  mono(ctx, en, tx, ly, ts, 'rgba(242,244,247,0.92)', 'left');
  text(ctx, tag, tx + ew, ly, ts, 'rgba(242,244,247,0.92)', 'left');
  ctx.restore();
  ctx.restore();
  return { size, w: tw, bottom: ly + th };
}

// ---------- 比赛和备车专用 ----------
const TINT = { up: 1, down: 1, hills: 1, steps: 1, pit: 1, water: 1 };   // 要预告的地形

// 进度条（顶栏里）：细线、水段青色、雨段上方斜线、道具箱小黄点、走过的部分安全黄 + 圆点、终点格子旗。
// prog 为 0–1 或 null；maxX 只画前面这么长（无尽模式用）
function drawStrip(ctx, terrain, st, prog, maxX) {
  const fx = Math.min(terrain.finishX, maxX || Infinity);
  const x0 = st.x, w = st.w, y = px(st.y + st.h / 2);
  const X = v => x0 + w * Math.max(0, Math.min(1, v / fx));
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.fillRect(x0, y - 1, w, 2);
  for (const f of terrain.features) {
    if (f.x0 > fx) continue;
    if (f.type === 'water') { ctx.fillStyle = COLOR.water; ctx.fillRect(X(f.x0), y - 1, Math.max(2, X(f.x1) - X(f.x0)), 2); }
    else if (f.type === 'pit') { ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillRect(X(f.x0), y + 2, Math.max(2, X(f.x1) - X(f.x0)), 1); }
    else if (f.type === 'steps' || f.type === 'up') { ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(px(X(f.x0)), y - 3, 1, 6); }
  }
  ctx.strokeStyle = 'rgba(95,196,216,0.85)'; ctx.lineWidth = 1; ctx.lineCap = 'round';
  ctx.beginPath();
  for (const z of terrain.rains) {
    if (z.x0 > fx) continue;
    for (let x = X(z.x0) + 1.5; x < X(Math.min(z.x1, fx)) - 1; x += 4) { ctx.moveTo(x + 1.5, y - 8); ctx.lineTo(x, y - 4.5); }
  }
  ctx.stroke();
  ctx.fillStyle = COLOR.accent;
  for (const p of terrain.pickups) {
    if (p.taken || p.x > fx) continue;
    const cx = X(p.x);
    ctx.beginPath(); ctx.moveTo(cx, y + 3); ctx.lineTo(cx + 3, y + 6); ctx.lineTo(cx, y + 9); ctx.lineTo(cx - 3, y + 6); ctx.closePath(); ctx.fill();
  }
  if (!maxX || terrain.finishX <= maxX) icon(ctx, 'flag', x0 + w + 1, y - 6, 12, { color: COLOR.text, lw: 1.1 });
  if (prog != null) {
    const p = X(Math.min(1, prog) * fx);
    ctx.fillStyle = COLOR.accent; ctx.fillRect(x0, y - 1, p - x0, 2);
    circle(ctx, p, y, 5); ctx.fill();
    circle(ctx, p, y, 5); ctx.strokeStyle = 'rgba(10,14,22,0.8)'; ctx.lineWidth = 1.5; ctx.stroke();
  }
}

// ---------- 零件缩略图、部位卡、画板、墨水条 ----------
// 三个道具在界面上的名字和图标（装置在比赛里按种类各一个按钮，名字和图标用 SKILLS 的）
const ITEM_LABEL = { swap: '重画', ball: '球', skill: '装置' };
const ITEM_ICON = { swap: 'redraw', ball: 'ball', skill: 'skill' };
const ITEM_DESC = { swap: '重画一个零件，画的时候比赛变慢', ball: '套上一个球，滚过坑和坎', skill: '装在车上用一次，路上的装置箱里捡' };

// 零件缩略图：part 可以是 shape、零件说明（预设名或 { pts }），或者一串点（[[x, y], ...] 米，y 向上）。
// 默认用 drawPartThumb 平涂画进以 (cx, cy) 为中心、边长 size 的方框；setPartDrawer(fn) 可以换掉（fn(ctx, part, role, cx, cy, size)）
let partDrawer = null;
function setPartDrawer(fn) { partDrawer = fn || null; }
function drawPart(ctx, part, role, cx, cy, size, fn) {
  if (part == null) return;
  if (fn || partDrawer) { (fn || partDrawer)(ctx, part, role, cx, cy, size); return; }
  if (Array.isArray(part)) {
    // 一串点：画成一笔白线
    if (part.length < 2) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of part) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const k = size / Math.max(x1 - x0, y1 - y0, 1e-6), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    ctx.save();
    ctx.strokeStyle = COLOR.text; ctx.lineWidth = Math.max(2, size * 0.09); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath();
    part.forEach((p, i) => { const X = cx + (p[0] - mx) * k, Y = cy - (p[1] - my) * k; if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); });
    ctx.stroke();
    ctx.restore();
    return;
  }
  const sh = isShape(part) ? part : shapeOf(part, role || 'body');
  if (sh) drawPartThumb(ctx, sh, cx - size / 2, cy - size / 2, size, size, { pad: 0, minWidth: Math.max(1.6, size * 0.06) });
}

// 部位卡：上面部位名，下面零件缩略图。opt.on 选中（黄框）；opt.glow 黄框一闪一闪；opt.dim 变淡；opt.draw 单独指定缩略图画法；opt.badge 右上角图标
function partCard(ctx, b, role, part, opt) {
  opt = opt || {};
  ctx.save();
  if (opt.dim) ctx.globalAlpha *= 0.35;
  panel(ctx, b, { on: !!opt.on || !!opt.glow, fill: opt.on ? 'rgba(24,31,45,0.82)' : null });
  if (opt.glow) {
    const a = 0.55 + 0.45 * Math.sin(Date.now() / 120);
    roundRect(ctx, px(b.x) - 2, px(b.y) - 2, Math.round(b.w) + 4, Math.round(b.h) + 4, R + 2);
    ctx.strokeStyle = 'rgba(242,194,48,' + (a * 0.5).toFixed(2) + ')'; ctx.lineWidth = 2; ctx.stroke();
  }
  const ls = b.h >= 60 ? 13 : 12, flat = b.h < 58;
  // 矮的卡片：部位名在左、零件在右；高的：部位名在上、零件在下
  let cx, cy, gs;
  if (flat) {
    text(ctx, ROLE_NAME[role] || role, b.x + 12, b.y + b.h / 2, ls, opt.on ? COLOR.text : COLOR.sub, 'left');
    gs = Math.min(b.h - 14, b.w * 0.42); cx = b.x + b.w - 12 - gs / 2; cy = b.y + b.h / 2;
  } else {
    text(ctx, ROLE_NAME[role] || role, b.x + b.w / 2, b.y + ls * 0.5 + 8, ls, opt.on ? COLOR.text : COLOR.sub, 'center');
    const top = b.y + ls + 12;
    gs = Math.min(b.h - ls - 18, b.w * 0.5, 48); cx = b.x + b.w / 2; cy = top + (b.y + b.h - 5 - top) / 2;
  }
  if (part == null) {
    // 还没画：虚线方框
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1;
    if (ctx.setLineDash) ctx.setLineDash([3, 3]);
    ctx.strokeRect(px(cx - gs / 2) + 0.5, px(cy - gs / 2) + 0.5, Math.round(gs), Math.round(gs));
    ctx.restore();
  } else drawPart(ctx, part, role, cx, cy, gs, opt.draw);
  if (opt.badge) icon(ctx, opt.badge, b.x + b.w - 11, b.y + 11, 12, { color: COLOR.accent, fill: true });
  ctx.restore();
}

// 画板：深色工程网格纸，16 小格、每 4 格一道粗线，中心十字虚线。
// opt.axle 中心画轮轴准星；opt.mounts [[fx, fy], ...]（0–1，相对画板）画车身上的前后轴安装点；opt.label 左上角小字；opt.on 黄框
function board(ctx, b, opt) {
  opt = opt || {};
  const x = px(b.x), y = px(b.y), w = Math.round(b.w), h = Math.round(b.h);
  roundRect(ctx, x, y, w, h, R);
  ctx.fillStyle = 'rgba(11,15,23,0.88)';
  ctx.fill();
  ctx.save();
  roundRect(ctx, x, y, w, h, R); ctx.clip();
  const n = opt.cells || 16, cw = w / n, ch = h / Math.round(n * h / w), rows = Math.round(n * h / w);
  for (let i = 1; i < n; i++) { ctx.fillStyle = i % 4 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.1)'; ctx.fillRect(px(x + i * cw), y, 1, h); }
  for (let j = 1; j < rows; j++) { ctx.fillStyle = j % 4 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.1)'; ctx.fillRect(x, px(y + j * ch), w, 1); }
  // 十字虚线：默认在中心，opt.origin [fx, fy] 放到别处（车身画板放在两轴连线中点）
  const ox = x + w * (opt.origin ? opt.origin[0] : 0.5), oy = y + h * (opt.origin ? opt.origin[1] : 0.5);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'; ctx.lineWidth = 1;
  if (ctx.setLineDash) ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x, px(oy) + 0.5); ctx.lineTo(x + w, px(oy) + 0.5);
  ctx.moveTo(px(ox) + 0.5, y); ctx.lineTo(px(ox) + 0.5, y + h);
  ctx.stroke();
  if (ctx.setLineDash) ctx.setLineDash([]);
  // 边上的刻度
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  for (let i = 1; i < n * 2; i++) { const l = i % 2 ? 3 : 6; ctx.fillRect(px(x + i * cw / 2), y, 1, l); ctx.fillRect(px(x + i * cw / 2), y + h - l, 1, l); }
  ctx.restore();
  const cx = x + w / 2, cy = y + h / 2;
  if (opt.axle) {
    // 轮轴准星：小圆 + 断开的十字
    const r = Math.max(6, w * 0.035);
    ctx.save();
    ctx.strokeStyle = COLOR.accent; ctx.lineWidth = 1.5;
    circle(ctx, cx + 0.5, cy + 0.5, r); ctx.stroke();
    ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(cx + 0.5 + dx * r * 0.45, cy + 0.5 + dy * r * 0.45); ctx.lineTo(cx + 0.5 + dx * r * 1.9, cy + 0.5 + dy * r * 1.9); }
    ctx.stroke();
    ctx.restore();
  }
  for (const m of opt.mounts || []) {
    const mx = x + m[0] * w, my = y + m[1] * h;
    ctx.fillStyle = COLOR.accent; circle(ctx, mx, my, 3.5); ctx.fill();
    ctx.strokeStyle = 'rgba(242,194,48,0.45)'; ctx.lineWidth = 1; circle(ctx, mx, my, 7.5); ctx.stroke();
  }
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, R - 0.5);
  ctx.strokeStyle = opt.on ? COLOR.accent : COLOR.lineHi; ctx.lineWidth = opt.on ? 1.5 : 1; ctx.stroke();
  if (opt.label) mono(ctx, opt.label, x + 10, y + 14, 11, 'rgba(242,244,247,0.5)', 'left');
}

// 墨水条：左边“墨水”，右边百分比，中间细条（少于 15% 变红）
function inkBar(ctx, b, frac, opt) {
  opt = opt || {};
  frac = Math.max(0, Math.min(1, frac));
  const low = frac < 0.15, color = low ? COLOR.danger : COLOR.accent;
  const lw = opt.label === false ? 0 : 34, nw = 38;
  if (lw) text(ctx, opt.label || '墨水', b.x, b.y + b.h / 2, 12, COLOR.sub, 'left');
  const x = px(b.x + lw), w = Math.round(b.w - lw - nw), y = px(b.y + b.h / 2 - 2);
  ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, y, w, 4);
  ctx.fillStyle = color; ctx.fillRect(x, y, Math.round(w * frac), 4);
  ctx.fillStyle = 'rgba(10,14,22,0.9)';
  for (let i = 1; i < 10; i++) ctx.fillRect(px(x + w * i / 10), y, 1, 4);
  mono(ctx, Math.round(frac * 100) + '%', b.x + b.w, b.y + b.h / 2 + 0.5, 13, low ? COLOR.danger : COLOR.text, 'right');
}

// ---------- 车重、试车数据单、星级要求 ----------
// 车重读数（比赛顶栏下面）：上面砝码 + 整车重量（含水），下面一条接到的水。
// d: { kg 整车千克（含水）, water 水的千克, cap 车身最多盛多少千克（水条的满格，可选）, drops 接到多少滴（可选，有就显示滴数） }
function weightGauge(ctx, b, d) {
  d = d || {};
  panel(ctx, b, { kind: 'solid', r: 4 });
  const x0 = b.x + 10, x1 = b.x + b.w - 10, y1 = b.y + 15, y2 = b.y + b.h - 11;
  icon(ctx, 'weight', x0 + 6, y1, 14, { color: COLOR.text });
  const nw = mono(ctx, d.kg == null ? '—' : d.kg.toFixed(1), x0 + 19, y1 + 0.5, 18, COLOR.text, 'left');
  mono(ctx, 'kg', x0 + 21 + nw, y1 + 2, 11, COLOR.sub, 'left');
  // 水：水滴 + 细条 + 读数
  const water = d.water || 0, label = d.drops != null ? d.drops + ' 滴' : water.toFixed(1) + ' kg';
  const lw = d.drops != null ? measure(ctx, String(d.drops), 11, 'mono') + measure(ctx, ' 滴', 11) : measure(ctx, label, 11, 'mono');
  icon(ctx, 'rain', x0 + 6, y2, 11, { color: COLOR.water, fill: water > 0 || d.drops > 0 });
  const bx = px(x0 + 16), bw = Math.max(10, Math.round(x1 - lw - 6 - bx)), by = px(y2 - 1.5);
  const frac = d.cap ? Math.max(0, Math.min(1, water / d.cap)) : water > 0 ? 1 : 0;
  ctx.fillStyle = 'rgba(95,196,216,0.18)'; ctx.fillRect(bx, by, bw, 3);
  ctx.fillStyle = COLOR.water; ctx.fillRect(bx, by, Math.round(bw * frac), 3);
  if (d.drops != null) {
    mono(ctx, String(d.drops), x1 - measure(ctx, ' 滴', 11), y2 + 0.5, 11, COLOR.water, 'right');
    text(ctx, ' 滴', x1, y2, 11, COLOR.water, 'right');
  } else mono(ctx, label, x1, y2 + 0.5, 11, COLOR.water, 'right');
}

// 浮沉标：'浮' 青底、'半浮' 青框、'沉' 灰底。(x, y) 是左边中点（opt.right 时是右边中点）；返回宽度
function floatBadge(ctx, f, x, y, opt) {
  opt = opt || {};
  const size = opt.size || 12, w = Math.ceil(measure(ctx, f, size, 'body', true) + size * 1.2), h = Math.round(size * 1.7);
  const bx = px(opt.right ? x - w : x), by = px(y - h / 2);
  roundRect(ctx, bx, by, w, h, 3);
  if (f === '浮') { ctx.fillStyle = COLOR.water; ctx.fill(); }
  else if (f === '沉') { ctx.fillStyle = '#3A4250'; ctx.fill(); }
  else { roundRect(ctx, bx + 0.5, by + 0.5, w - 1, h - 1, 2.5); ctx.strokeStyle = COLOR.water; ctx.lineWidth = 1; ctx.stroke(); }
  text(ctx, f, bx + w / 2, y + 0.5, size, f === '浮' ? COLOR.onAccent : f === '沉' ? COLOR.text : COLOR.water, 'center', true);
  return w;
}

// 试车数据单（造车画面，放在画板旁边）：整车质量 + 浮沉标，吃水、接雨，两个轮子的划水 / 抓地，三笔各用了多少墨。
// d: { mass 整车千克, body / rear / front: traits(spec, role) 的结果（没画就是 null），
//      ink: { rear: [用了, 上限], body: [...], front: [...] }（米）, on: 正在画的部位（墨条高亮） }
// 窄（150 起）宽都能放，行高按 b.h 自己分
function specSheet(ctx, b, d) {
  d = d || {};
  panel(ctx, b, { kind: 'solid' });
  const x0 = b.x + 12, x1 = b.x + b.w - 12, iw = x1 - x0, narrow = b.w < 200, bt = d.body, none = '—';
  // 每行：[名字, 值, 颜色]；窄的时候轮子那两行放不下，名字一行、值一行（占两格）
  const lines = [
    ['吃水', !bt ? none : bt.draft == null ? '沉底' : bt.draft.toFixed(2) + ' m · ' + bt.吃水],
    ['接雨', !bt ? none : bt.rain ? '最多 ' + bt.rain + ' 滴' : '不接', bt && bt.rain ? COLOR.water : null],
    ['后轮', d.rear ? d.rear.text : none],
    ['前轮', d.front ? d.front.text : none],
  ].map(l => Object.assign(l, { two: narrow && measure(ctx, l[1], 10) > iw - 40 }));
  const units = lines.reduce((n, l) => n + (l.two ? 1.7 : 1), 0) + (d.ink ? 3 : 0);
  const rh = Math.max(15, Math.min(24, (b.h - 66) / units));
  // 头：质量 + 浮沉
  const hy = b.y + 22;
  const nw = mono(ctx, d.mass == null ? '—' : d.mass.toFixed(1), x0, hy + 1, 22, COLOR.text, 'left');
  mono(ctx, 'kg', x0 + nw + 3, hy + 3, 12, COLOR.sub, 'left');
  if (bt && bt.浮沉) floatBadge(ctx, bt.浮沉, x1, hy, { right: true, size: 12 });
  text(ctx, '整车', x0, hy + 17, 10, COLOR.faint, 'left');
  let y = b.y + 52;
  rule(ctx, x0, x1, y - 4);
  for (const [label, value, color] of lines) {
    const l = lines.find(z => z[0] === label);
    if (l.two) {
      text(ctx, label, x0, y + rh * 0.42, 12, COLOR.sub, 'left');
      text(ctx, value, x1, y + rh * 1.2, fit(ctx, value, 11, iw, 'body', 9), color || COLOR.text, 'right');
      y += rh * 1.7;
    } else {
      text(ctx, label, x0, y + rh / 2, 12, COLOR.sub, 'left');
      text(ctx, value, x1, y + rh / 2, fit(ctx, value, 12, iw - 40, 'body', 9), color || COLOR.text, 'right');
      y += rh;
    }
  }
  if (!d.ink) return;
  rule(ctx, x0, x1, y + 2);
  y += 6;
  const num = v => String(Math.round(v * 10) / 10);
  for (const role of ['rear', 'body', 'front']) {
    const v = d.ink[role] || [0, 1], f = v[1] ? Math.max(0, Math.min(1, v[0] / v[1])) : 0, on = d.on === role;
    const cy = y + rh / 2, label = num(v[0]) + '/' + num(v[1]) + ' m';
    text(ctx, ROLE_NAME[role], x0, cy, 11, on ? COLOR.text : COLOR.sub, 'left');
    const lw = measure(ctx, label, 11, 'mono'), bx = px(x0 + 30), bw = Math.max(8, Math.round(x1 - lw - 8 - bx));
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(bx, px(cy - 1.5), bw, 3);
    ctx.fillStyle = f >= 0.999 ? COLOR.danger : on ? COLOR.accent : 'rgba(242,244,247,0.7)';
    ctx.fillRect(bx, px(cy - 1.5), Math.round(bw * f), 3);
    mono(ctx, label, x1, cy + 0.5, 11, on ? COLOR.text : COLOR.sub, 'right');
    y += rh;
  }
}

// 零件的一句话说明（造车数据单、比赛里点部位卡）：轮子是半径、划水、平地、会不会浮；车身是气舱、接雨、离地。
// st：parts.carStats(picks)；没画的零件返回 null
function partFacts(st, role) {
  if (!st || !st.shapes[role]) return null;
  if (role === 'body') {
    return [
      st.air > 0.05 ? '气舱 ' + st.air.toFixed(1) + ' m²' : '没有气舱',
      st.rain ? '接雨 ' + st.rain + ' 滴' : '不接雨',
      st.clearance == null ? null : st.clearance < 0.03 ? '车身蹭地' : '离地 ' + st.clearance.toFixed(2) + ' m',
    ].filter(Boolean).join(' · ');
  }
  const t = st.traits[role];
  return ['半径 ' + st.radius[role].toFixed(2) + ' m', t && '划水' + t.划水, t && '平地' + t.平地抓地, t && t.浮 ? '会浮' : null].filter(Boolean).join(' · ');
}

// 造车页的数据单（整宽，三行）：整车质量 + 浮沉标，右边车身的气舱、接雨、离地；下面两行是后轮、前轮。
// st：parts.carStats(picks)；opt.on 正在画的部位（那一行的名字是黄的）
function specTable(ctx, b, st, opt) {
  opt = opt || {};
  panel(ctx, b, { kind: 'solid' });
  const x0 = b.x + 12, x1 = b.x + b.w - 12, h1 = Math.round(b.h * 0.4), rh = (b.h - h1) / 2;
  const name = (role, y) => text(ctx, ROLE_NAME[role], x0, y, 12, opt.on === role ? COLOR.accent : COLOR.sub, 'left');
  // 第一行：质量、浮沉
  let y = b.y + h1 / 2 + 1;
  const nw = mono(ctx, st && st.mass ? st.mass.toFixed(1) : '—', x0, y + 1, 20, COLOR.text, 'left');
  mono(ctx, 'kg', x0 + nw + 3, y + 3, 11, COLOR.sub, 'left');
  let bx = x0 + nw + 24;
  if (st && st.float) bx += floatBadge(ctx, st.float, bx, y, { size: 11 }) + 10;
  const facts = partFacts(st, 'body') || '还没画';
  const fs = fit(ctx, facts, 12, x1 - bx - 36, 'body', 9), fw = measure(ctx, facts, fs);
  text(ctx, facts, x1, y, fs, !st || !st.shapes.body ? COLOR.faint : st.rain ? COLOR.water : COLOR.text, 'right');
  text(ctx, ROLE_NAME.body, x1 - fw - 8, y, 11, opt.on === 'body' ? COLOR.accent : COLOR.faint, 'right');
  rule(ctx, x0, x1, b.y + h1, 'rgba(255,255,255,0.1)');
  // 两个轮子
  ['rear', 'front'].forEach((role, i) => {
    const cy = b.y + h1 + rh * (i + 0.5);
    name(role, cy);
    const v = partFacts(st, role) || '还没画';
    text(ctx, v, x0 + 36, cy, fit(ctx, v, 12, x1 - x0 - 36, 'body', 9), st && st.shapes[role] ? COLOR.text : COLOR.faint, 'left');
  });
}

// 第三颗星的要求：关卡里写的 def.star3（如“墨 ≤ 12 米”“送 40 滴水”“不用道具”）；旧关卡没有时按接雨算
function star3Of(def) { return def.star3 || (def.targetRain ? '接雨 ≥ ' + def.targetRain + ' 滴' : ''); }
// 三颗星各要什么：[到终点, 时间, 附加要求]
function starReqList(def) { return ['到达终点', '用时 ≤ ' + def.targetTime + ' s', star3Of(def)]; }

// 星级要求一行：三格，每格前面 1–3 颗小星 + 要求。got：[真假 ×3] 拿到的点亮（黄），没拿到的变灰；不给 got（开局介绍）时都是白的
function starReqs(ctx, b, def, got) {
  const reqs = starReqList(def), n = reqs.length, cw = b.w / n, cy = b.y + b.h / 2;
  for (let i = 0; i < n; i++) {
    const x = b.x + cw * i, on = got ? !!got[i] : true;
    if (i) vrule(ctx, x, b.y + 6, b.y + b.h - 6);
    const color = got ? (on ? COLOR.accent : COLOR.faint) : COLOR.text;
    // 小星：横排 1、2、3 颗
    const ss = 8, gap = 7.5, sx = x + (i ? 10 : 8);
    for (let k = 0; k <= i; k++) {
      starPath(ctx, sx + k * gap, cy, ss / 2, ss * 0.21);
      if (on && got) { ctx.fillStyle = COLOR.accent; ctx.fill(); }
      else { ctx.lineWidth = 1; ctx.strokeStyle = color; ctx.stroke(); }
    }
    const tx = sx + i * gap + 9, tw = x + cw - 4 - tx;
    text(ctx, reqs[i], tx, cy + 0.5, fit(ctx, reqs[i], 12, tw, 'body', 9), got ? (on ? COLOR.text : COLOR.sub) : COLOR.text, 'left');
  }
}

// 提示条：从 y0 往下排，玻璃底、左边一道安全黄
function drawToasts(G, y0) {
  const ctx = G.ctx;
  let ty = y0;
  for (const t of G.toasts) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, t.t * 3);
    const tw = Math.min(G.W - 32, Math.ceil(measure(ctx, t.s, 14) + 36));
    const b = { x: Math.round(G.W / 2 - tw / 2), y: Math.round(ty - 17), w: tw, h: 34 };
    panel(ctx, b, { kind: 'solid' });
    ctx.fillStyle = COLOR.accent; ctx.fillRect(b.x + 1, b.y + 8, 2, b.h - 16);
    text(ctx, t.s, G.W / 2 + 1, ty, 14, COLOR.text, 'center');
    ctx.restore();
    ty += 40;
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
  BG, TINT, ICONS, ITEM_LABEL, ITEM_ICON, setPartDrawer, drawPart, partCard, board, inkBar, levelTitle, init, btn, bg, shade, panel, rule, vrule, heading, mono, measure, fit, icon, target, stars,
  stamp, tag, hazard, dim, toggle, profile, carShapes, carBox, carPreview, carSketch, demoCar, overlay, logo,
  ITEM_DESC, weightGauge, floatBadge, specSheet, specTable, partFacts, starReqs, starReqList, star3Of,
  drawStrip, drawToasts, row, roleRow, ROLE_NAME,
};
