// 画图小工具
const material = require('./material.js');
const { simplify, rectify } = require('../core/shape.js');
const C = require('../core/config.js');
const SYS_FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
// 字体分三种用途（见 docs/art-direction.md，tools/assets/fonts.js 生成子集）：
//   title 标题、按钮、logo（得意黑）；body 正文、说明（思源黑体 500）；mono 数字、尺寸标注、HUD（Barlow Semi Condensed）
// 素材加载完后 assets.js 调 setFonts({ title: 字体名, ... })；没加载到就用系统字体
const FACES = { title: SYS_FONT, body: SYS_FONT, mono: SYS_FONT };
function setFonts(f) { for (const k in f) if (f[k]) FACES[k] = '"' + f[k] + '",' + SYS_FONT; }
function hasFont(face) { return FACES[face || 'body'] !== SYS_FONT; }

// 试车场配色（docs/art-direction.md）
const COLOR = {
  accent: '#F2C230',                 // 安全黄：主按钮、选中、进度
  accentDim: 'rgba(242,194,48,0.55)',
  onAccent: '#14161A',               // 黄底上的字
  glass: 'rgba(18,24,36,0.72)',      // 烟熏玻璃面板
  glassHi: 'rgba(30,38,54,0.78)',    // 按下、选中的面板
  line: 'rgba(255,255,255,0.16)',    // 发丝描边
  lineHi: 'rgba(255,255,255,0.32)',
  text: '#F2F4F7',                   // 正文白
  sub: '#9AA4B2',                    // 次要灰
  faint: '#5E6877',                  // 不可用、占位
  danger: '#E5484D',                 // 失败、危险
  ok: '#4CC38A',                     // 通过（少用）
  water: '#5FC4D8',                  // 水、接雨
  night: '#0F141D',                  // 最底的底色
  deep: '#161D29',                   // 菜单底色（背景图没加载时）
  stripe: '#111111',                 // 警示条的黑
  part: '#E9E9E4',                   // 车的零件：哑光白
  partEdge: '#4A4E56',               //   暗边
  // 旧名字：world-view.js、pad.js 的笔迹还在用（#13 #14 改完后可以删）
  ink: '#E9E9E4', inkSoft: '#9AA4B2', red: '#F2C230', paper: '#161D29', paperDark: '#0F141D',
  panel: '#1B2331', gold: '#F2C230', ground: '#5B6068', groundLine: '#C9CED6',
  rain: 'rgba(150,200,230,0.6)',
};

// face: 'body'（默认）| 'title' | 'mono'。title、mono 是单一字重的字体，加粗会糊，有字体时忽略 bold
function font(size, bold, face) {
  face = face || 'body';
  if (bold && face !== 'body' && hasFont(face)) bold = false;
  return (bold ? 'bold ' : '') + size + 'px ' + (FACES[face] || SYS_FONT);
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, s, x, y, size, color, align, bold, face) {
  ctx.font = font(size, bold, face);
  ctx.fillStyle = color || COLOR.text;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

// 车的零件贴图缓存（白色工程原型，见 material.js）：main.js 启动时传入离屏画布工厂和设备像素比；
// 没有就每帧直接画（平涂 + 轮廓，没有分方向的边光）
let partCache = null, inkDpr = 2;
function setInkCanvas(createCanvas, dpr) {
  partCache = createCanvas ? material.createCache({ createCanvas }) : null;
  inkDpr = dpr || 2;
}

// 界面里的字：0–1024 中线（y 向下）按 shape.js 造车身的同一套步骤（简化 → 规整）变成几何笔画，按指纹缓存。
// weight：笔画多的字线条细一些（和车身的加粗倍数一样随段数减少），小字才不糊
const uiGeoms = new Map();
function glyphGeom(strokes) {
  const key = material.strokesKey(strokes);
  let g = uiGeoms.get(key);
  if (g) return g;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const p of s) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  const L = Math.max(x1 - x0, y1 - y0) || 1, u = L / C.BODY_SIZE;   // 换算成车身大小：1 米 = u 个字形单位
  let segs = [], eps = 0.03 * u;
  for (let tries = 0; tries < 6; tries++) {
    segs = [];
    for (const s of strokes) {
      const r = simplify(s, eps);
      for (let i = 1; i < r.length; i++) {
        if (Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]) > 0.02 * u) segs.push([r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]]);
      }
      if (r.length === 2 && Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]) <= 0.02 * u) segs.push([r[0][0] - 0.03 * u, r[0][1], r[0][0] + 0.03 * u, r[0][1]]);
    }
    if (segs.length <= C.MAX_SEGMENTS) break;
    eps *= 1.6;
  }
  const n = segs.length;
  segs = rectify(segs, L);
  const thick = Math.max(C.THICK_MIN, Math.min(C.THICK_MAX, C.THICK_MAX + 0.3 - C.THICK_SLOPE * n)) / C.THICK_MAX;
  g = { lines: material.polylines(segs), weight: thick, n };
  if (uiGeoms.size > 500) uiGeoms.delete(uiGeoms.keys().next().value);
  uiGeoms.set(key, g);
  return g;
}

// 画标准字形（界面用：部位卡、候选字、字帖）。strokes 为 0–1024 坐标（y 向下），放进以 (cx, cy) 为中心、边长 size 的方框；
// 和车的零件同一套几何笔画，平涂 color、圆头、均匀线宽（width 是笔画多少的字的平均宽度）
function glyph(ctx, strokes, cx, cy, size, color, width) {
  if (!strokes) return;
  color = color || COLOR.ink; width = width || Math.max(2, size * 0.08);
  const g = glyphGeom(strokes), k = size / 1024;
  material.drawFlat(ctx, g.lines, cx - 512 * k, cy - 450 * k, k, color, Math.max(1, width * (0.3 + 0.8 * g.weight)));
}

// 画 shape.js 生成的零件（米、y 向上）：放在屏幕 (x, y)，每米 k 像素，转 angle 弧度，再放大 s 倍。
// 白色工程原型材质，画出来的就是碰撞的形状（笔画宽 = shape.th × 2）；光固定在左上，不跟着零件转。
// color 不再用（零件都是白的），留着兼容。opt.shadow false 不画阴影；opt.hub false 不画轮毂盖
function partOf(shape, k, s) {
  return partCache ? partCache.part(shape, material.tier(k * Math.max(1, s) * inkDpr)) : null;
}
function drawShape(ctx, shape, x, y, k, angle, color, s, opt) {
  s = s || 1;
  const e = partOf(shape, k, s);
  if (e) material.drawPart(ctx, e, shape, x, y, k * s, angle, opt);
  else material.drawDirect(ctx, shape, x, y, k * s, angle, opt);
}
// 只画零件的阴影（落在右下）
function drawShapeShadow(ctx, shape, x, y, k, angle, s) {
  s = s || 1;
  const e = partOf(shape, k, s);
  if (e) material.drawShadow(ctx, e, x, y, k * s, angle);
}
// 轮毂盖（轮子的 shape，放在轮心）
function drawHub(ctx, shape, x, y, k, angle, s) {
  material.drawHub(ctx, x, y, material.geometry(shape).hubR * k * (s || 1), angle);
}
// 车身到两个轮轴的连接件（物理里没有，纯装饰）：从轮轴连到车身笔画上最近的点，短短一截，
// 不画物理里没有的悬挂高度差。(x, y) 车身原点的屏幕位置，s 车身缩放（换零件时从小长大，轮轴位置不变）
function drawLinks(ctx, body, x, y, k, angle, s) {
  s = s || 1;
  for (const sign of [-1, 1]) {
    const ax = sign * C.AXLE_X, ay = body.axleY, p = material.linkAnchor(body, ax / s, ay / s);
    material.drawLink(ctx, x, y, k, angle, p[0] * s, p[1] * s, ax, ay);
  }
}
// 整车：先画三个零件的阴影，再画连接件、后轮、车身、前轮，最后两个轮毂盖（轮轴在最外面）。
// parts：{ rear, body, front }，每个 { shape, x, y, angle, s }（屏幕坐标，s 缩放默认 1），k 每米像素。
// opt.beforeBody(ctx)：画车身之前调（比赛里先画车身接到的水，笔画盖在上面）
const PLAIN_PART = { shadow: false, hub: false };
function drawCar(ctx, k, parts, opt) {
  const list = [parts.rear, parts.body, parts.front].filter(p => p && p.shape);
  for (const p of list) drawShapeShadow(ctx, p.shape, p.x, p.y, k, p.angle, p.s);
  const b = parts.body && parts.body.shape ? parts.body : null;
  if (b) drawLinks(ctx, b.shape, b.x, b.y, k, b.angle, b.s);
  const one = p => { if (p && p.shape) drawShape(ctx, p.shape, p.x, p.y, k, p.angle, null, p.s, PLAIN_PART); };
  one(parts.rear);
  if (opt && opt.beforeBody) opt.beforeBody(ctx);
  one(b);
  one(parts.front);
  for (const p of [parts.rear, parts.front]) if (p && p.shape) drawHub(ctx, p.shape, p.x, p.y, k, p.angle, p.s);
}
// 零件缩略图：把一个零件（shape）画进方框 (x, y, w, h)，部位卡、图纸列表用。
// 默认平涂（opt.color，默认正文白；opt.minWidth 最细线宽；opt.outline 描边色；轮子画出黄色轮心）；
// opt.material true 用和比赛里一样的材质画（大一点的框才值得，默认不带阴影，opt.shadow true 带）
function drawPartThumb(ctx, shape, x, y, w, h, opt) {
  if (!shape) return;
  opt = opt || {};
  if (!opt.material) { material.drawThumb(ctx, shape, x, y, w, h, opt); return; }
  const f = material.thumbFit(shape, x, y, w, h, opt.pad);
  drawShape(ctx, shape, f.x, f.y, f.k, 0, null, 1, { shadow: opt.shadow === true });
}
const inkStats = () => (partCache ? partCache.stats() : null);

function button(ctx, b, label, opt) {
  opt = opt || {};
  roundRect(ctx, b.x, b.y, b.w, b.h, opt.r || 10);
  ctx.fillStyle = opt.fill || COLOR.ink;
  ctx.fill();
  if (opt.line) { ctx.strokeStyle = opt.line; ctx.lineWidth = 2; ctx.stroke(); }
  text(ctx, label, b.x + b.w / 2, b.y + b.h / 2, opt.size || 18, opt.color || COLOR.paper, 'center', opt.bold);
}

const hit = (b, x, y) => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

module.exports = { COLOR, font, setFonts, hasFont, roundRect, text, glyph, glyphGeom, drawShape, drawShapeShadow, drawHub, drawLinks, drawCar, drawPartThumb, setInkCanvas, inkStats, button, hit };
