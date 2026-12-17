// 毛笔字展示图：30 个代表字的大中小三种尺寸、几辆车在不同角度，外加粗细和耗时统计。
//   node tools/brush-gallery.js [输出目录]        默认 shots/brush
//   node --jitless tools/brush-gallery.js --time  只测生成耗时（不出图）
// 输出：
//   glyphs-big.png / glyphs-mid-small.png   界面里 glyph() 的效果（大 150、中 64、小 32 逻辑像素，dpr 2）
//   cars.png                                drawShape() 画的车，比赛里的比例和放大两种，几个角度，带物理碰撞体对照
//   zoom.png                                几个字放大看细节
// 控制台：每个字的平均笔画宽 / 物理笔画宽（shape.th × 2），新字生成贴图的耗时
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');

const timeOnly = process.argv.includes('--time');
const out = process.argv.slice(2).find(a => !a.startsWith('--')) || path.join('shots', 'brush');
if (!timeOnly) fs.mkdirSync(out, { recursive: true });
const DPR = 2;
const brush = require('../js/game/brush.js');
const factory = (w, h) => createCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
const { glyph, drawShape, setInkCanvas, COLOR } = require('../js/game/draw.js');
setInkCanvas(factory, DPR);
const glyphs = require('../js/core/glyphs.js');
const { buildShape } = require('../js/core/shape.js');
const C = require('../js/core/config.js');

const CHARS = Array.from('永飞山口回十大心水火风雨龙鹰速跳稳浮舟石田目之乙九人入八必戈');

function page(w, h) {
  const c = createCanvas(w * DPR, h * DPR), ctx = c.getContext('2d');
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.fillStyle = COLOR.paper; ctx.fillRect(0, 0, w, h);
  return { c, ctx };
}
function save(c, name) { const f = path.join(out, name); fs.writeFileSync(f, c.toBuffer('image/png')); console.log('  ' + path.resolve(f)); }
function label(ctx, s, x, y, size) { ctx.fillStyle = COLOR.inkSoft; ctx.font = (size || 12) + 'px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(s, x, y); }

if (!timeOnly) {
// 1) 大字
{
  const cell = 170, cols = 6, rows = 5;
  const { c, ctx } = page(cols * cell, rows * cell);
  CHARS.forEach((ch, i) => {
    const x = (i % cols) * cell + cell / 2, y = Math.floor(i / cols) * cell + cell / 2;
    glyph(ctx, glyphs.strokesOf(ch), x, y + 6, 150, i % 5 === 1 ? COLOR.red : COLOR.ink, 150 * 0.09);
  });
  save(c, 'glyphs-big.png');
}
// 2) 中、小字，以及深底上的浅色字（选中的部位卡片）
{
  const { c, ctx } = page(1100, 360);
  CHARS.forEach((ch, i) => {
    glyph(ctx, glyphs.strokesOf(ch), 40 + (i % 15) * 70, 50 + Math.floor(i / 15) * 76, 64, COLOR.ink, 64 * 0.09);
    glyph(ctx, glyphs.strokesOf(ch), 24 + i * 36, 200, 32, i % 2 ? COLOR.red : COLOR.ink, Math.max(3, 32 * 0.09));
  });
  ctx.fillStyle = COLOR.ink; ctx.fillRect(0, 240, 1100, 120);
  CHARS.slice(0, 15).forEach((ch, i) => glyph(ctx, glyphs.strokesOf(ch), 40 + i * 70, 300, 44, COLOR.paper, Math.max(3, 44 * 0.09)));
  save(c, 'glyphs-mid-small.png');
}
// 3) 车
function car(ctx, cx, gy, k, picks, angle, showPhys) {
  const bs = buildShape(picks.body, 'body'), fs_ = buildShape(picks.front, 'wheel'), rs = buildShape(picks.rear, 'wheel');
  const wy = gy - C.WHEEL_RADIUS * k;
  ctx.save();
  ctx.translate(cx, wy); ctx.rotate(-angle); ctx.translate(-cx, -wy);
  const wa = angle * 3.1;
  drawShape(ctx, rs, cx - C.AXLE_X * k, wy, k, wa, COLOR.red);
  drawShape(ctx, bs, cx, wy + (bs.bbox.y0 + bs.th) * k, k, 0, COLOR.ink);
  drawShape(ctx, fs_, cx + C.AXLE_X * k, wy, k, wa + 1, COLOR.red);
  if (showPhys) {
    // 物理碰撞体（胶囊的中线 + 半宽）用细线标出来对照
    const segs = (sh, x, y, a) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(-a); ctx.scale(k, -k);
      ctx.strokeStyle = 'rgba(30,140,90,0.55)'; ctx.lineWidth = 1 / k;
      for (const s of sh.segs) {
        const dx = s[2] - s[0], dy = s[3] - s[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * sh.th, ny = dx / l * sh.th;
        ctx.beginPath(); ctx.moveTo(s[0] + nx, s[1] + ny); ctx.lineTo(s[2] + nx, s[3] + ny); ctx.moveTo(s[0] - nx, s[1] - ny); ctx.lineTo(s[2] - nx, s[3] - ny); ctx.stroke();
      }
      ctx.restore();
    };
    segs(rs, cx - C.AXLE_X * k, wy, wa); segs(bs, cx, wy + (bs.bbox.y0 + bs.th) * k, 0); segs(fs_, cx + C.AXLE_X * k, wy, wa + 1);
  }
  ctx.restore();
}
{
  const { c, ctx } = page(1100, 900);
  const sets = [{ rear: '十', body: '山', front: '飞' }, { rear: '回', body: '田', front: '口' }, { rear: '心', body: '龙', front: '永' }, { rear: '目', body: '舟', front: '九' }];
  const angles = [0, 0.25, -0.35, 0.6];
  // 比赛里的比例（k = 屏宽 375 / 10）
  sets.forEach((p, i) => { car(ctx, 140 + i * 270, 190, 37.5, p, angles[i], false); label(ctx, 'k=37.5  angle ' + angles[i], 60 + i * 270, 205); });
  // 放大（变大技能、小屏以外的情况），带物理对照
  sets.slice(0, 2).forEach((p, i) => { car(ctx, 260 + i * 540, 560, 90, p, i ? -0.2 : 0.1, true); label(ctx, 'k=90, green = collision capsules', 120 + i * 540, 580); });
  // 变大技能：轮子放大 1.7 倍
  {
    const bs = buildShape('山', 'body'), fs_ = buildShape('飞', 'wheel'), k = 37.5, gy = 820, cx = 300;
    drawShape(ctx, fs_, cx + C.AXLE_X * k, gy - C.WHEEL_RADIUS * k * 1.7, k, 0.4, COLOR.red, 1.7);
    drawShape(ctx, bs, cx, gy - C.WHEEL_RADIUS * k * 1.7 + (bs.bbox.y0 + bs.th) * k, k, 0, COLOR.ink);
    drawShape(ctx, fs_, cx - C.AXLE_X * k * 1.2, gy - C.WHEEL_RADIUS * k * 1.7, k, 2.4, COLOR.red, 1.7);
    label(ctx, 'grow skill x1.7', cx - 60, gy + 6);
  }
  save(c, 'cars.png');
}
// 4) 放大看细节
{
  const { c, ctx } = page(1100, 560);
  Array.from('永飞之心').forEach((ch, i) => glyph(ctx, glyphs.strokesOf(ch), 140 + i * 270, 280, 260, COLOR.ink, 260 * 0.09));
  save(c, 'zoom.png');
}

// 5) 粗细：画出来的墨（不透明度 ≥ 0.5 的像素面积）/ 中线总长，和旧画法（圆头等宽线 th×2）同样量一遍
function inkArea(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] >= 128) n++;
  return n;
}
function measure(ch, role) {
  const sh = buildShape(ch, role);
  const dens = 80, pad = 30;
  const w = Math.ceil((sh.bbox.x1 - sh.bbox.x0) * dens + pad * 2), h = Math.ceil((sh.bbox.y1 - sh.bbox.y0) * dens + pad * 2);
  const ox = -sh.bbox.x0 * dens + pad, oy = sh.bbox.y1 * dens + pad;
  const a = createCanvas(w, h), b = createCanvas(w, h);
  // 新：drawShape 每米 dens 像素（dpr 记作 2，k = dens/2）
  const ca = a.getContext('2d'); ca.scale(2, 2);
  drawShape(ca, sh, ox / 2, oy / 2, dens / 2, 0, '#000');
  // 旧：圆头等宽线
  const cb = b.getContext('2d');
  cb.translate(ox, oy); cb.scale(dens, -dens);
  cb.strokeStyle = '#000'; cb.lineWidth = sh.th * 2; cb.lineCap = 'round'; cb.lineJoin = 'round';
  let L = 0;
  for (const s of sh.strokes) {
    cb.beginPath(); s.forEach(([x, y], i) => (i ? cb.lineTo(x, y) : cb.moveTo(x, y))); cb.stroke();
    for (let i = 1; i < s.length; i++) L += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  }
  const an = inkArea(a), ao = inkArea(b);
  return { ch, role, ratio: an / ao, widthNew: an / (L * dens) / (sh.th * 2 * dens), widthOld: ao / (L * dens) / (sh.th * 2 * dens) };
}
{
  console.log('粗细（新画法墨面积 / 旧画法墨面积；以及 面积/中线长 ÷ th×2）');
  const rows = [];
  for (const ch of CHARS) for (const role of ['body', 'wheel']) rows.push(measure(ch, role));
  const r = rows.map(x => x.ratio);
  const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
  console.log('  新/旧 面积比：平均 ' + avg(r).toFixed(3) + '，最小 ' + Math.min(...r).toFixed(3) + '（' + rows[r.indexOf(Math.min(...r))].ch + '），最大 ' + Math.max(...r).toFixed(3) + '（' + rows[r.indexOf(Math.max(...r))].ch + '）');
  console.log('  面积/中线长 ÷ th×2：新 平均 ' + avg(rows.map(x => x.widthNew)).toFixed(3) + '（' + Math.min(...rows.map(x => x.widthNew)).toFixed(2) + '–' + Math.max(...rows.map(x => x.widthNew)).toFixed(2) + '）  旧 平均 ' + avg(rows.map(x => x.widthOld)).toFixed(3));
  const bad = rows.filter(x => Math.abs(x.ratio - 1) > 0.15);
  console.log('  超出 ±15% 的：' + (bad.length ? bad.map(x => x.ch + x.role + ' ' + x.ratio.toFixed(2)).join('，') : '无'));
}

}

// 6) 生成耗时：每个字第一次生成贴图（brush.renderShape / renderGlyph，和缓存无关）
{
  const raw = ch => glyphs.strokesOf(ch);
  for (const ch of '天地人') brush.renderShape(factory, buildShape(ch, 'body'), 80.6, COLOR.ink, { raw: raw(ch) });   // 预热
  const t = [];
  for (const ch of CHARS) for (const role of ['body', 'wheel']) {
    const sh = buildShape(ch, role);
    const t0 = process.hrtime.bigint();
    brush.renderShape(factory, sh, brush.tier(37.5 * DPR), role === 'body' ? COLOR.ink : COLOR.red, { raw: raw(ch) });
    t.push({ ch, role, ms: Number(process.hrtime.bigint() - t0) / 1e6 });
  }
  const ms = t.map(x => x.ms).sort((a, b) => a - b);
  const worst = t.reduce((a, b) => (b.ms > a.ms ? b : a));
  console.log('车的部件贴图（比赛尺寸，每米 ' + brush.tier(37.5 * DPR).toFixed(1) + ' 像素）：平均 ' + (ms.reduce((s, v) => s + v, 0) / ms.length).toFixed(2) + ' ms，中位 ' + ms[ms.length >> 1].toFixed(2) + ' ms，最慢 ' + worst.ms.toFixed(2) + ' ms（' + worst.ch + worst.role + '）');
  const t2 = [];
  for (const ch of CHARS) {
    const t0 = process.hrtime.bigint();
    brush.renderGlyph(factory, raw(ch), brush.tier(90 * DPR), COLOR.ink, { width: brush.tier(90 * DPR) * 0.09 });
    t2.push(Number(process.hrtime.bigint() - t0) / 1e6);
  }
  console.log('界面大字（90 逻辑像素 × dpr 2）：平均 ' + (t2.reduce((s, v) => s + v, 0) / t2.length).toFixed(2) + ' ms，最慢 ' + Math.max(...t2).toFixed(2) + ' ms');
}
