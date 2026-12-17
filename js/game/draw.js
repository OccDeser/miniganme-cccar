// 画图小工具
const brush = require('./brush.js');
const glyphs = require('../core/glyphs.js');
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

// 毛笔字贴图缓存：main.js 启动时传入离屏画布工厂和设备像素比；没有就每帧直接画（没有飞白和纸纹）
let inkCache = null, inkDpr = 2;
function setInkCanvas(createCanvas, dpr) {
  inkCache = createCanvas ? brush.createCache({ createCanvas }) : null;
  inkDpr = dpr || 2;
}

// 画标准字形（毛笔字，见 brush.js）。strokes 为 0–1024 坐标（y 向下），放进以 (cx, cy) 为中心、边长 size 的方框；
// width 是平均笔画宽
function glyph(ctx, strokes, cx, cy, size, color, width) {
  if (!strokes) return;
  color = color || COLOR.ink; width = width || Math.max(2, size * 0.08);
  if (inkCache) {
    const T = brush.tier(size * inkDpr), e = inkCache.glyph(strokes, T, color, { width: width * T / size });
    if (e) { const f = size / T; ctx.drawImage(e.canvas, cx - e.ax * f, cy - e.ay * f, e.w * f, e.h * f); return; }
  }
  brush.drawGlyph(ctx, strokes, cx, cy, size, color, { width, px: 1 / inkDpr });
}

// 画 shape.js 生成的字形（毛笔字，米为单位、y 向上）：放在屏幕 (x, y)，每米 k 像素，转 angle 弧度，再放大 s 倍。
// 平均笔画宽和物理的 shape.th × 2 一致
const rawOf = shape => () => glyphs.strokesOf(shape.char);
function drawShape(ctx, shape, x, y, k, angle, color, s) {
  s = s || 1; color = color || COLOR.ink;
  if (inkCache) {
    // 贴图按 s ≥ 1 的尺寸档做：换字时从小长大的那几帧直接缩小，不用每帧生成
    const dens = brush.tier(k * Math.max(1, s) * inkDpr), e = inkCache.shape(shape, dens, color, { raw: rawOf(shape) });
    if (e) {
      const f = k * s / dens;
      ctx.save(); ctx.translate(x, y); ctx.rotate(-(angle || 0)); ctx.scale(f, f);
      ctx.drawImage(e.canvas, -e.ox, -e.oy);
      ctx.restore();
      return;
    }
  }
  brush.drawShape(ctx, shape, x, y, k * s, angle, color, { raw: rawOf(shape), px: 1 / inkDpr });
}
const inkStats = () => (inkCache ? inkCache.stats() : null);

function button(ctx, b, label, opt) {
  opt = opt || {};
  roundRect(ctx, b.x, b.y, b.w, b.h, opt.r || 10);
  ctx.fillStyle = opt.fill || COLOR.ink;
  ctx.fill();
  if (opt.line) { ctx.strokeStyle = opt.line; ctx.lineWidth = 2; ctx.stroke(); }
  text(ctx, label, b.x + b.w / 2, b.y + b.h / 2, opt.size || 18, opt.color || COLOR.paper, 'center', opt.bold);
}

const hit = (b, x, y) => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

module.exports = { COLOR, font, setFonts, hasFont, roundRect, text, glyph, drawShape, setInkCanvas, inkStats, button, hit };
