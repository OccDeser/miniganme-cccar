// 画图小工具
const brush = require('./brush.js');
const glyphs = require('../core/glyphs.js');
const SYS_FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
// 字体分两种用途：body 正文、title 标题和按钮（书法字体）。
// 素材加载完后 assets.js 调 setFonts({ body: 字体名, title: 字体名 })；没加载到就用系统字体
const FACES = { body: SYS_FONT, title: SYS_FONT };
function setFonts(f) { for (const k in f) if (f[k]) FACES[k] = '"' + f[k] + '",' + SYS_FONT; }
function hasFont(face) { return FACES[face] !== SYS_FONT; }

const COLOR = {
  paper: '#f4eddc',
  paperDark: '#e6dcc4',
  ink: '#1f1d1a',
  inkSoft: '#5b554b',
  red: '#a8322a',
  water: 'rgba(64,120,170,0.45)',
  waterLine: 'rgba(40,90,140,0.9)',
  rain: 'rgba(60,90,140,0.55)',
  ground: '#cfc2a4',
  groundLine: '#2a2722',
  panel: '#fbf7ee',
  gold: '#d19a2a',
};

// face: 'body'（默认）或 'title'
function font(size, bold, face) { return (bold ? 'bold ' : '') + size + 'px ' + (FACES[face || 'body'] || SYS_FONT); }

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
  ctx.fillStyle = color || COLOR.ink;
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
