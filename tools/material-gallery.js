// 车的材质（白色工程原型，js/game/material.js）展示图。零件主要是玩家一笔画完的形状（这里用 hand-strokes.js 合成，带手抖），
// 也留几个汉字。
//   node tools/material-gallery.js [输出目录]        默认 shots/material
// 输出：
//   parts.png        合成的一笔画当车身、当轮子，外加几个汉字，比赛里的大小（每米 37.5 逻辑像素，dpr 2）
//   parts-zoom.png   放大（每米 90 逻辑像素），看边缘、急弯、自交、螺栓、标记
//   cars.png         几辆整车在 0°、35°、170°（比赛大小），光应该一直在左上
//   cars-zoom.png    两辆整车放大，带物理碰撞盒（绿线）对照；变大技能的轮子；停在地面上的车
//   spin.png         同一个轮子、车身转一圈（每 30°），亮边始终在左上
//   thumbs.png       零件缩略图（drawPartThumb）：28、44、64、96 逻辑像素的框，平涂和材质两种
//   ui-glyphs.png    界面里的汉字（glyph()）：保持能用
//   trail.png        画板笔迹（白色技术笔），深底和浅底
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');

const out = process.argv[2] || path.join('shots', 'material');
fs.mkdirSync(out, { recursive: true });
const DPR = 2;
const factory = (w, h) => createCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
const draw = require('../js/game/draw.js');
draw.setInkCanvas(factory, DPR);
const { glyph, drawShape, drawCar, drawPartThumb } = draw;
const material = require('../js/game/material.js');
const glyphs = require('../js/core/glyphs.js');
const { buildShape } = require('../js/core/shape.js');
const C = require('../js/core/config.js');
const hand = require('./hand-strokes.js');

const NAMES = hand.NAMES;
const CHARS = Array.from('口回十山飞龙赢');
// 零件：'star' 这样的名字是合成的一笔画，单个汉字用 buildShape
const part = (name, role, opt) => (hand.SHAPES[name] ? hand.make(name, role, opt) : buildShape(name, role));

// 试车场的天色：上冷蓝灰、往下发暖（参考图 docs/art/ref-race.jpg），底下一截混凝土
function page(w, h, ground) {
  const c = createCanvas(w * DPR, h * DPR), ctx = c.getContext('2d');
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#3F4E6B'); g.addColorStop(0.7, '#6E7892'); g.addColorStop(1, '#A08E8A');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  if (ground) { ctx.fillStyle = '#5E6369'; ctx.fillRect(0, h - ground, w, ground); ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(0, h - ground, w, 1); }
  return { c, ctx };
}
function save(c, name) { const f = path.join(out, name); fs.writeFileSync(f, c.toBuffer('image/png')); console.log('  ' + path.resolve(f)); }
function label(ctx, s, x, y, size, color) { ctx.fillStyle = color || 'rgba(242,244,247,0.8)'; ctx.font = (size || 11) + 'px "Microsoft YaHei", "PingFang SC", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(s, x, y); }

// 一辆整车：车身原点在 (bx, by)（屏幕），车身转 angle，轮子在两个轮轴上（和物理一样：轮轴 = 车身局部 (±AXLE_X, axleY)）
function car(ctx, bx, by, k, picks, angle, wheelAngle, opt) {
  opt = opt || {};
  const bs = part(picks.body, 'body'), fs_ = part(picks.front, 'wheel', { seed: 11 }), rs = part(picks.rear, 'wheel', { seed: 5 });
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const at = (x, y) => [bx + (x * ca - y * sa) * k, by - (x * sa + y * ca) * k];
  const r = at(-C.AXLE_X, bs.axleY), f = at(C.AXLE_X, bs.axleY);
  const ws = opt.grow || 1;
  drawCar(ctx, k, {
    rear: { shape: rs, x: r[0], y: r[1], angle: wheelAngle, s: ws },
    body: { shape: bs, x: bx, y: by, angle },
    front: { shape: fs_, x: f[0], y: f[1], angle: wheelAngle + 1, s: ws },
  });
  if (opt.phys) {
    // 物理碰撞体（盒子：中线两头伸出 0.9 th，半宽 th）
    const boxes = (sh, x, y, a, s) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(-a); ctx.scale(k * s, -k * s);
      ctx.strokeStyle = 'rgba(40,230,140,0.7)'; ctx.lineWidth = 1 / (k * s);
      for (const g of sh.segs) {
        const dx = g[2] - g[0], dy = g[3] - g[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, th = sh.th, e = th * 0.9;
        const P = [[-e, -th], [l + e, -th], [l + e, th], [-e, th]].map(([t, o]) => [g[0] + ux * t - uy * o, g[1] + uy * t + ux * o]);
        ctx.beginPath(); P.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.stroke();
      }
      ctx.restore();
    };
    boxes(rs, r[0], r[1], wheelAngle, ws); boxes(bs, bx, by, angle, 1); boxes(fs_, f[0], f[1], wheelAngle + 1, ws);
  }
}

// 1) 一笔画和汉字：车身、轮子（比赛大小）
{
  const k = 37.5, list = NAMES.concat(CHARS), cols = 9, cw = 120, chh = 118;
  const rows = Math.ceil(list.length / cols);
  const { c, ctx } = page(cols * cw, rows * chh * 2 + 30);
  label(ctx, '车身（上）/ 轮子（下），每米 37.5 逻辑像素，dpr 2', 8, 6, 12);
  list.forEach((name, i) => {
    const x = (i % cols) * cw + cw / 2, y = 30 + Math.floor(i / cols) * chh * 2;
    drawShape(ctx, part(name, 'body'), x, y + chh / 2, k, 0);
    drawShape(ctx, part(name, 'wheel'), x, y + chh * 1.5, k, 0);
    label(ctx, name, x - cw / 2 + 4, y + 2, 10, 'rgba(242,244,247,0.45)');
  });
  save(c, 'parts.png');
}
// 2) 放大
{
  const k = 90, list = ['circle', 'star', 'heart', 'spiral', 'eight', 'check', 'cup', 'zigzag', 'bolt', 'triangle', '回', '飞'], cw = 270;
  const { c, ctx } = page(cw * 6, cw * 2);
  list.forEach((name, i) => {
    const x = (i % 6) * cw + cw / 2, y = Math.floor(i / 6) * cw + cw / 2, wheel = i % 3 === 1;
    drawShape(ctx, part(name, wheel ? 'wheel' : 'body'), x, y, wheel ? k * 1.3 : k, 0);
  });
  save(c, 'parts-zoom.png');
}
// 3) 整车翻滚
const SETS = [
  { rear: 'circle', body: 'square', front: 'star' }, { rear: 'spiral', body: 'cup', front: 'circle' },
  { rear: 'triangle', body: 'heart', front: 'eight' }, { rear: 'zigzag', body: 'arch', front: 'check' },
  { rear: '回', body: '口', front: '十' }, { rear: 'circle', body: 'line', front: 'circle' },
];
{
  const k = 37.5, A = [0, 35, 170], cw = 230, rh = 190;
  const { c, ctx } = page(cw * A.length + 40, SETS.length * rh + 30);
  label(ctx, '整车：0° / 35° / 170°（比赛大小）', 8, 6, 12);
  SETS.forEach((p, j) => A.forEach((deg, i) => {
    const a = deg * Math.PI / 180;
    car(ctx, 40 + cw * i + cw / 2, 30 + j * rh + rh / 2, k, p, a, a * 2.3 + j);
    label(ctx, p.rear + ' / ' + p.body + ' / ' + p.front + '  ' + deg + '°', 40 + cw * i + 8, 30 + j * rh + 6);
  }));
  save(c, 'cars.png');
}
// 4) 放大的整车，带物理对照；变大技能；停在地上
{
  const { c, ctx } = page(1200, 900, 60);
  const gy = 840;
  car(ctx, 300, 330, 90, SETS[0], 0, 0.2, { phys: true });
  car(ctx, 870, 350, 90, SETS[2], -0.25, 1.1, { phys: true });
  label(ctx, 'k=90，绿线 = 物理碰撞盒', 20, 20, 13);
  const k = 37.5;
  const grow = { rear: 'circle', body: 'cup', front: 'star' };
  car(ctx, 300, gy - (C.WHEEL_RADIUS * 1.7 - part(grow.body, 'body').axleY) * k, k, grow, 0, 0.3, { grow: 1.7 });
  label(ctx, '变大技能：轮子 ×1.7', 230, gy + 8, 12);
  car(ctx, 800, gy - (C.WHEEL_RADIUS - part(SETS[1].body, 'body').axleY) * k, k, SETS[1], 0, 0.6);
  label(ctx, '比赛大小，在地面上', 730, gy + 8, 12);
  save(c, 'cars-zoom.png');
}
// 5) 转一圈
{
  const n = 12, cw = 130;
  const { c, ctx } = page(n * cw, cw * 2 + 10);
  [['heart', 'body', 30], ['star', 'wheel', 60]].forEach(([name, role, k], j) => {
    const sh = part(name, role);
    for (let i = 0; i < n; i++) drawShape(ctx, sh, cw * i + cw / 2, j * cw + cw / 2 + 5, k, i * Math.PI / 6);
  });
  save(c, 'spin.png');
}
// 6) 零件缩略图
{
  const W = 1180, sizes = [28, 44, 64, 96];
  const c = createCanvas(W * DPR, 560 * DPR), ctx = c.getContext('2d');
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#151B26'; ctx.fillRect(0, 0, W, 560);
  const list = ['circle', 'star', 'cup', 'spiral', 'eight', 'zigzag', 'heart', 'check', '回', '龙'];
  let y = 10;
  sizes.forEach(sz => {
    list.forEach((name, i) => {
      const role = i % 2 ? 'wheel' : 'body', x = 10 + i * (sz + 14);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, sz, sz);
      drawPartThumb(ctx, part(name, role), x, y, sz, sz);
    });
    y += sz + 14;
  });
  label(ctx, '材质缩略图（96）', 10, y, 11);
  y += 18;
  list.forEach((name, i) => {
    const role = i % 2 ? 'wheel' : 'body', x = 10 + i * 110;
    drawPartThumb(ctx, part(name, role), x, y, 96, 96, { material: true });
  });
  save(c, 'thumbs.png');
}
// 7) 界面里的汉字（保持能用）
{
  const W = 900;
  const c = createCanvas(W * DPR, 300 * DPR), ctx = c.getContext('2d');
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#151B26'; ctx.fillRect(0, 0, W, 300);
  const list = Array.from('口回十田山人飞水速龙心赢囊永');
  list.forEach((ch, i) => glyph(ctx, glyphs.strokesOf(ch), 40 + i * 60, 50, 56, '#F2F4F7', 56 * 0.09));
  list.forEach((ch, i) => glyph(ctx, glyphs.strokesOf(ch), 24 + i * 36, 130, 30, '#F2C230', Math.max(3, 30 * 0.09)));
  list.slice(0, 6).forEach((ch, i) => glyph(ctx, glyphs.strokesOf(ch), 80 + i * 150, 230, 120, '#F2F4F7', 120 * 0.09));
  save(c, 'ui-glyphs.png');
}
// 8) 画板笔迹：合成的一笔画当成手指的采样点
{
  const W = 900, H = 330;
  const c = createCanvas(W * DPR, H * DPR), ctx = c.getContext('2d');
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = '#1A212C'; ctx.fillRect(0, 0, W / 2, H);
  ctx.fillStyle = '#FBF7EE'; ctx.fillRect(W / 2, 0, W / 2, H);
  ['star', 'spiral', 'heart', 'zigzag'].forEach((name, j) => {
    const ox = (j % 2) * 210 + Math.floor(j / 2) * (W / 2) + 20, oy = 20;
    const pts = hand.jitter(hand.SHAPES[name](), 1, j + 1).map(([x, y]) => [ox + 95 + x * 85, oy + 145 - y * 120]);
    material.trail(ctx, pts, { width: 9, color: '#F2F4F7', live: j % 2 === 1 });
  });
  save(c, 'trail.png');
}
console.log('贴图缓存：', JSON.stringify(draw.inkStats()));
