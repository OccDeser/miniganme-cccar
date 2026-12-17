// 画图小工具
const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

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

function font(size, bold) { return (bold ? 'bold ' : '') + size + 'px ' + FONT; }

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

function text(ctx, s, x, y, size, color, align, bold) {
  ctx.font = font(size, bold);
  ctx.fillStyle = color || COLOR.ink;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(s, x, y);
}

// 画标准字形。strokes 为 0–1024 坐标（y 向下），放进以 (cx, cy) 为中心、边长 size 的方框
function glyph(ctx, strokes, cx, cy, size, color, width) {
  if (!strokes) return;
  const k = size / 1024;
  ctx.strokeStyle = color || COLOR.ink;
  ctx.lineWidth = width || Math.max(2, size * 0.08);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.beginPath();
    s.forEach(([x, y], i) => {
      const px = cx + (x - 512) * k, py = cy + (y - 450) * k;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    });
    ctx.stroke();
  }
}

// 画 shape.js 生成的字形（米为单位、y 向上）：放在屏幕 (x, y)，每米 k 像素，转 angle 弧度，再放大 s 倍
function drawShape(ctx, shape, x, y, k, angle, color, s) {
  s = s || 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-(angle || 0));
  ctx.scale(k * s, -k * s);
  ctx.strokeStyle = color || COLOR.ink;
  ctx.lineWidth = shape.th * 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const st of shape.strokes) {
    ctx.beginPath();
    st.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.stroke();
  }
  ctx.restore();
}

function button(ctx, b, label, opt) {
  opt = opt || {};
  roundRect(ctx, b.x, b.y, b.w, b.h, opt.r || 10);
  ctx.fillStyle = opt.fill || COLOR.ink;
  ctx.fill();
  if (opt.line) { ctx.strokeStyle = opt.line; ctx.lineWidth = 2; ctx.stroke(); }
  text(ctx, label, b.x + b.w / 2, b.y + b.h / 2, opt.size || 18, opt.color || COLOR.paper, 'center', opt.bold);
}

const hit = (b, x, y) => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

module.exports = { COLOR, font, roundRect, text, glyph, drawShape, button, hit };
