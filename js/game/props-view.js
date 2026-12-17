// 画关卡机关（物理里的动态/静态刚体，见 docs/level-design.md 第 2 节）：试车场画风，钢板、木料、混凝土、黄黑警示条，
// 读数牌是深色底的等宽字（称重闸门的“≥ 5.0 kg”和实时车重、木板桥的“限重 4.5 kg”、水炮的压力表、水箱的水量）。
// 全部程序绘制，不用贴图（码头、倒水坎借地面的混凝土图案）；颜色按主题的调色（world.json themes.*.grade）压暗、偏色，读数牌自己发光不调。
//
// 每帧游戏层给一个机关：{ type, x, y, angle, polys, meta }
//   x, y, angle：刚体的位置（米，y 向上）和转角（弧度，逆时针为正）
//   polys：刚体的多边形，局部坐标（米，y 向上），[[[x, y], ...], ...]
//   meta：各类型自己的参数，见下面每个函数前的说明（都可以不给，有默认）
// cam：{ sx, sy, k, t, theme, concrete? }——世界坐标 → 屏幕坐标、每米多少像素、时间（秒）、主题键（c1..c4）、
//   画混凝土的函数 concrete(ctx, path)（world-view 给，没给就用纯色）
// 水（水池、雨、水炮的水柱、车接的水）是粒子，不归这里画，见 water-view.js。
const { text, font, roundRect } = require('./draw.js');

let MAN = null;
try { MAN = require('../../assets/world/world.json'); } catch (e) { MAN = null; }

// 基础颜色（白天、没调色）
const BASE = {
  steel: '#6b737e', steelHi: '#a7afb9', steelLo: '#3c424a', dark: '#1a1d22',
  yellow: '#f2c230', black: '#16171a', paint: '#ecebe6', red: '#d23f3f',
  wood: '#a37c50', woodHi: '#c9a170', woodLo: '#5c432b',
  concrete: '#7d828a', rope: '#202328', float: '#cf6a2c', floatLo: '#7c3a17',
  water: '#4f9cc0', waterLo: '#123c56',
};
// 读数牌：自己发光，不随主题调色
const LED = { panel: 'rgba(14,18,26,0.9)', edge: 'rgba(154,164,178,0.55)', text: '#f2f4f7', sub: '#9aa4b2', need: '#f2c230', ok: '#5fd38a', bad: '#e5484d' };

const hash = (i, s, n) => { const v = Math.sin(i * 127.1 + s * 311.7 + n * 74.7) * 43758.5453; return v - Math.floor(v); };
const sstep = (a, b, v) => { const u = Math.max(0, Math.min(1, (v - a) / (b - a))); return u * u * (3 - 2 * u); };
const kg = v => v.toFixed(1) + ' kg';

// 主题调色：跟 tools/assets/world-src/img.js 的 grade 同一个算法（乘、混、亮处保留）
const PAL = {};
function palette(key) {
  if (PAL[key]) return PAL[key];
  const g = MAN && MAN.themes[key] && MAN.themes[key].grade, out = {};
  for (const n in BASE) {
    const h = BASE[n], c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    if (g) {
      const L = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255, keep = g.keep != null ? sstep(g.keep, g.keep + 0.15, L) : 0;
      for (let i = 0; i < 3; i++) {
        let v = c[i] * g.mul[i];
        if (g.mix) v += (g.mix[i] - v) * (g.mixAmt || 0);
        c[i] = Math.round(v + (c[i] - v) * keep);
      }
    }
    out[n] = 'rgb(' + c.join(',') + ')';
  }
  // 水箱、水桶里的水用主题的水色（和水池一致）
  const w = MAN && MAN.themes[key] && MAN.themes[key].water, rgb = v => v.replace(/rgba\(([^,]+),([^,]+),([^,]+),[^)]+\)/, 'rgb($1,$2,$3)');
  if (w) { out.water = rgb(w.top); out.waterLo = rgb(w.bottom); }
  return (PAL[key] = out);
}

// ---------- 小工具 ----------
// 进入刚体的局部坐标（米，y 向上）；画完 ctx.restore()
function enter(ctx, p, c) {
  ctx.save();
  ctx.translate(c.sx(p.x), c.sy(p.y));
  if (p.angle) ctx.rotate(-p.angle);
  ctx.scale(c.k, -c.k);
}
// 局部坐标 → 世界坐标
function toWorld(p, x, y) {
  const a = p.angle || 0, ca = Math.cos(a), sa = Math.sin(a);
  return [p.x + x * ca - y * sa, p.y + x * sa + y * ca];
}
function bb(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pts of polys) for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
function poly(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}
// 世界坐标的多边形（屏幕上）
function wpoly(ctx, c, pts) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(c.sx(x), c.sy(y)) : ctx.moveTo(c.sx(x), c.sy(y))));
  ctx.closePath();
}
// 黄黑斜纹：填满 (x0, y0)-(x1, y1) 的框，条宽 per（局部坐标、屏幕坐标都能用）
function stripes(ctx, P, x0, y0, x1, y1, per) {
  if (x1 < x0) [x0, x1] = [x1, x0];
  if (y1 < y0) [y0, y1] = [y1, y0];
  const h = y1 - y0;
  ctx.save();
  ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, h); ctx.clip();
  ctx.fillStyle = P.black; ctx.fillRect(x0, y0, x1 - x0, h);
  ctx.beginPath();
  for (let x = Math.floor((x0 - h) / per) * per; x < x1 + per; x += per) {
    ctx.moveTo(x, y0); ctx.lineTo(x + per / 2, y0); ctx.lineTo(x + per / 2 + h, y1); ctx.lineTo(x + h, y1); ctx.closePath();
  }
  ctx.fillStyle = P.yellow; ctx.fill();
  ctx.restore();
}
// 上亮下暗的一层（局部坐标，y 向上），模拟顶光
function shade(ctx, b, hi, lo) {
  const g = ctx.createLinearGradient(0, b.y1, 0, b.y0);
  g.addColorStop(0, 'rgba(255,255,255,' + hi + ')'); g.addColorStop(0.35, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,' + lo + ')');
  ctx.fillStyle = g; ctx.fillRect(b.x0, b.y0, b.w, b.h);
}
function outline(ctx, pts, c, P) { poly(ctx, pts); ctx.lineWidth = 1.5 / c.k; ctx.strokeStyle = P.dark; ctx.stroke(); }
// 顶边一道高光（局部坐标）
function topLine(ctx, b, c, col) {
  ctx.beginPath(); ctx.moveTo(b.x0, b.y1 - 0.5 / c.k); ctx.lineTo(b.x1, b.y1 - 0.5 / c.k);
  ctx.lineWidth = 1 / c.k; ctx.strokeStyle = col; ctx.stroke();
}
// 工程标注样式的字：白字带一层深色投影
function label(ctx, s, X, Y, fs, col, align, face) {
  text(ctx, s, X + 1, Y + 1, fs, 'rgba(0,0,0,0.6)', align, true, face || 'mono');
  text(ctx, s, X, Y, fs, col || LED.text, align, true, face || 'mono');
}
// 读数牌：rows = [[文字, 颜色, 字号倍数, 字体]]，(X, Y) 是牌子底边中点（屏幕坐标）；返回牌子的宽高
function board(ctx, X, Y, rows, fs) {
  let w = 0, h = fs * 0.5;
  for (const r of rows) { ctx.font = font(Math.round(fs * (r[2] || 1)), true, r[3] || 'mono'); w = Math.max(w, ctx.measureText(r[0]).width); h += fs * (r[2] || 1) * 1.22; }
  w += fs * 1.1;
  const x = Math.round(X - w / 2), y = Math.round(Y - h);
  roundRect(ctx, x, y, Math.round(w), Math.round(h), 3);
  ctx.fillStyle = LED.panel; ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = LED.edge; ctx.stroke();
  let yy = y + fs * 0.25;
  for (const r of rows) {
    const s = fs * (r[2] || 1) * 1.22;
    text(ctx, r[0], X, yy + s / 2, Math.round(fs * (r[2] || 1)), r[1], 'center', true, r[3] || 'mono');
    yy += s;
  }
  return { w, h };
}
// 立柱（世界坐标 x、脚下 y0、顶 y1）
function post(ctx, c, P, x, y0, y1, wd) {
  const X = c.sx(x), w = Math.max(2, (wd || 0.08) * c.k), A = c.sy(y1), B = c.sy(y0);
  ctx.fillStyle = P.steelLo; ctx.fillRect(Math.round(X - w / 2), A, Math.round(w), B - A);
  ctx.fillStyle = P.steelHi; ctx.fillRect(Math.round(X - w / 2), A, 1, B - A);
}
// 缆绳：依次连过世界坐标的点；sag 为每米下垂多少米（拴浮物的缆有点松）
function cable(ctx, c, P, pts, sag, wd) {
  if (!pts || pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(c.sx(pts[0][0]), c.sy(pts[0][1]));
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (sag) ctx.quadraticCurveTo(c.sx((a[0] + b[0]) / 2), c.sy((a[1] + b[1]) / 2 - d * sag), c.sx(b[0]), c.sy(b[1]));
    else ctx.lineTo(c.sx(b[0]), c.sy(b[1]));
  }
  ctx.lineWidth = Math.max(1, (wd || 0.03) * c.k); ctx.strokeStyle = P.rope; ctx.stroke();
}
// 滑轮（世界坐标）
function pulley(ctx, c, P, x, y, r) {
  const X = c.sx(x), Y = c.sy(y), R = Math.max(3, r * c.k);
  ctx.beginPath(); ctx.arc(X, Y, R, 0, Math.PI * 2); ctx.fillStyle = P.steelLo; ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.stroke();
  ctx.beginPath(); ctx.arc(X, Y, R * 0.62, 0, Math.PI * 2); ctx.strokeStyle = P.steelHi; ctx.stroke();
  ctx.beginPath(); ctx.arc(X, Y, R * 0.22, 0, Math.PI * 2); ctx.fillStyle = P.yellow; ctx.fill();
}
// 拴浮物的缆：tether = [[[x, y], [x, y]], ...]（世界坐标），第二个点是岸上或池底的锚
function tethers(ctx, c, P, list) {
  for (const seg of list || []) {
    cable(ctx, c, P, seg, 0.06, 0.025);
    const a = seg[seg.length - 1], s = Math.max(3, 0.1 * c.k);
    ctx.fillStyle = P.dark; ctx.fillRect(c.sx(a[0]) - s / 2, c.sy(a[1]) - s / 2, s, s);
  }
}
// 混凝土填充：有 cam.concrete 就用地面的图案（锚在世界原点），没有就纯色；wps 是世界坐标的多边形
function concreteFill(ctx, c, P, wps) {
  const path = (ox, oy, s) => {
    ctx.beginPath();
    for (const pts of wps) { pts.forEach(([x, y], i) => (i ? ctx.lineTo((c.sx(x) - ox) / s, (c.sy(y) - oy) / s) : ctx.moveTo((c.sx(x) - ox) / s, (c.sy(y) - oy) / s))); ctx.closePath(); }
  };
  if (c.concrete) c.concrete(ctx, path);
  else { path(0, 0, 1); ctx.fillStyle = P.concrete; ctx.fill(); }
  path(0, 0, 1);
}
const worldPolys = p => p.polys.map(pts => pts.map(([x, y]) => toWorld(p, x, y)));

// ---------- 各类型 ----------
// 箱子：meta.material 'wood'（木箱，浮）| 'steel'（铁箱，沉，画成小集装箱）
function crate(ctx, p, c, P) {
  const steel = p.meta && p.meta.material === 'steel', px = 1 / c.k;
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const b = bb([pts]);
    poly(ctx, pts); ctx.fillStyle = steel ? P.steel : P.wood; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.lineWidth = px;
    if (steel) {
      // 瓦楞：竖条一明一暗
      for (let x = b.x0 + 0.1; x < b.x1 - 0.08; x += 0.14) {
        ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fillRect(x, b.y0, 0.05, b.h);
        ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(x + 0.05, b.y0, 0.025, b.h);
      }
      // 上下横梁、四角角件
      ctx.fillStyle = P.steelLo; ctx.fillRect(b.x0, b.y0, b.w, 0.09); ctx.fillRect(b.x0, b.y1 - 0.09, b.w, 0.09);
      ctx.fillRect(b.x0, b.y0, 0.08, b.h); ctx.fillRect(b.x1 - 0.08, b.y0, 0.08, b.h);
      ctx.fillStyle = P.dark;
      for (const [x, y] of [[b.x0, b.y0], [b.x1 - 0.13, b.y0], [b.x0, b.y1 - 0.13], [b.x1 - 0.13, b.y1 - 0.13]]) ctx.fillRect(x, y, 0.13, 0.13);
      // 一块黄色铭牌
      ctx.fillStyle = P.yellow; ctx.fillRect(b.x0 + 0.16, b.y1 - 0.3, Math.min(0.32, b.w * 0.3), 0.12);
    } else {
      // 横板缝
      ctx.strokeStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath();
      for (let y = b.y0 + 0.2; y < b.y1 - 0.05; y += 0.2) { ctx.moveTo(b.x0, y); ctx.lineTo(b.x1, y); }
      ctx.stroke();
      // 外框和一根斜撑
      const f = Math.min(0.11, b.w * 0.12);
      ctx.fillStyle = P.woodHi;
      ctx.fillRect(b.x0, b.y0, b.w, f); ctx.fillRect(b.x0, b.y1 - f, b.w, f); ctx.fillRect(b.x0, b.y0, f, b.h); ctx.fillRect(b.x1 - f, b.y0, f, b.h);
      ctx.save();
      ctx.translate(b.x0 + f, b.y0 + f);
      ctx.rotate(Math.atan2(b.h - 2 * f, b.w - 2 * f));
      const L = Math.hypot(b.w - 2 * f, b.h - 2 * f);
      ctx.fillRect(0, -f / 2, L, f);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.strokeRect(0, -f / 2, L, f);
      ctx.restore();
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.strokeRect(b.x0 + f, b.y0 + f, b.w - 2 * f, b.h - 2 * f);
      // 钉子
      ctx.fillStyle = P.dark;
      for (const [x, y] of [[b.x0 + f / 2, b.y0 + f / 2], [b.x1 - f / 2, b.y0 + f / 2], [b.x0 + f / 2, b.y1 - f / 2], [b.x1 - f / 2, b.y1 - f / 2]]) ctx.fillRect(x - 0.02, y - 0.02, 0.04, 0.04);
    }
    shade(ctx, b, 0.12, 0.3);
    ctx.restore();
    topLine(ctx, b, c, steel ? P.steelHi : P.woodHi);
    outline(ctx, pts, c, P);
  }
  ctx.restore();
}

// 防滑钢板：一行行斜的短凸纹（局部坐标）
function tread(ctx, b, c) {
  ctx.beginPath();
  let row = 0;
  for (let y = b.y0 + 0.05; y < b.y1 - 0.02; y += 0.09, row++) {
    for (let x = b.x0 + 0.04 + (row % 2) * 0.07; x < b.x1 - 0.04; x += 0.14) {
      const d = row % 2 ? 0.025 : -0.025;
      ctx.moveTo(x - 0.03, y - d); ctx.lineTo(x + 0.03, y + d);
    }
  }
  ctx.lineWidth = 1.2 / c.k; ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.stroke();
}

// 跷跷板：钢板绕支点转。meta.pivot 支点（世界，默认刚体位置）；meta.ground 支架脚下的 y（默认支点下 0.9 米）
function seesaw(ctx, p, c, P) {
  const m = p.meta || {}, pv = m.pivot || [p.x, p.y], gy = m.ground != null ? m.ground : pv[1] - (m.standH || 0.9), k = c.k;
  // 支架：梯形钢架，中间掏空，脚下一道警示条
  const X = c.sx(pv[0]), Y = c.sy(pv[1]), G = c.sy(gy), hw = Math.max(0.35, (pv[1] - gy) * 0.55) * k;
  ctx.beginPath(); ctx.moveTo(X - 0.1 * k, Y); ctx.lineTo(X + 0.1 * k, Y); ctx.lineTo(X + hw, G); ctx.lineTo(X - hw, G); ctx.closePath();
  ctx.fillStyle = P.steelLo; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.stroke();
  const ih = (G - Y) * 0.5;
  ctx.beginPath(); ctx.moveTo(X, Y + (G - Y) * 0.3); ctx.lineTo(X + hw * 0.55, Y + (G - Y) * 0.3 + ih); ctx.lineTo(X - hw * 0.55, Y + (G - Y) * 0.3 + ih); ctx.closePath();
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
  stripes(ctx, P, X - hw - 0.05 * k, G - 0.16 * k, X + hw + 0.05 * k, G, Math.max(6, 0.22 * k));
  // 板
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const b = bb([pts]);
    poly(ctx, pts); ctx.fillStyle = P.steel; ctx.fill();
    ctx.save(); ctx.clip();
    tread(ctx, b, c);
    const e = Math.min(0.45, b.w * 0.15);
    stripes(ctx, P, b.x0, b.y0, b.x0 + e, b.y1, 0.2); stripes(ctx, P, b.x1 - e, b.y0, b.x1, b.y1, 0.2);
    shade(ctx, b, 0.15, 0.35);
    ctx.restore();
    topLine(ctx, b, c, P.steelHi);
    outline(ctx, pts, c, P);
  }
  ctx.restore();
  // 轴
  ctx.beginPath(); ctx.arc(X, Y, Math.max(3, 0.11 * k), 0, Math.PI * 2); ctx.fillStyle = P.steelHi; ctx.fill(); ctx.strokeStyle = P.dark; ctx.stroke();
  ctx.beginPath(); ctx.arc(X, Y, Math.max(1, 0.04 * k), 0, Math.PI * 2); ctx.fillStyle = P.dark; ctx.fill();
}

// 钢板平台（称重台、升降台、弹簧板共用）：防滑面、两头警示条、顶光
function deck(ctx, p, c, P, ends) {
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const b = bb([pts]);
    poly(ctx, pts); ctx.fillStyle = P.steel; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = P.steelLo; ctx.fillRect(b.x0, b.y0, b.w, Math.max(0.04, b.h * 0.45));
    tread(ctx, { x0: b.x0, x1: b.x1, y0: b.y1 - Math.min(0.12, b.h * 0.5), y1: b.y1 }, c);
    if (ends) { const e = Math.min(ends, b.w * 0.2); stripes(ctx, P, b.x0, b.y0, b.x0 + e, b.y1, 0.2); stripes(ctx, P, b.x1 - e, b.y0, b.x1, b.y1, 0.2); }
    shade(ctx, b, 0.15, 0.3);
    ctx.restore();
    topLine(ctx, b, c, P.steelHi);
    outline(ctx, pts, c, P);
  }
  ctx.restore();
}

// 称重台：平台往下压，用滑轮拉开闸门（闸门是单独的 'gate'）。
// meta.need 开门要的重量（kg）；meta.reading 现在台上的重量（kg，没车给 null）；meta.board 读数牌立柱脚下的世界坐标（默认平台右边）
function weighbridge(ctx, p, c, P) {
  const m = p.meta || {}, b = bb(p.polys), k = c.k;
  const base = m.board || [p.x + b.x1 + 0.9, p.y + b.y1];
  const top = base[1] + (m.boardH || 2.1);
  post(ctx, c, P, base[0], base[1], top, 0.1);
  deck(ctx, p, c, P, 0.35);
  const need = m.need != null ? m.need : 5, r = m.reading;
  const rc = r == null ? LED.sub : r >= need ? LED.ok : LED.text;
  board(ctx, c.sx(base[0]), c.sy(top) + Math.max(10, 0.3 * k), [
    ['称重', LED.sub, 0.72, 'body'],
    ['≥ ' + kg(need), LED.need, 1.15],
    [r == null ? '— kg' : kg(r), rc, 1],
  ], Math.max(10, Math.round(0.3 * k)));
}

// 闸门：竖着的钢门，上下滑。meta.anchors 钢缆经过的世界坐标点（从称重台到门顶，中间的点是滑轮）；
// meta.ground 门框脚下的 y（默认门底）
function gate(ctx, p, c, P) {
  const m = p.meta || {}, A = m.anchors || [], b = bb(p.polys), k = c.k;
  // 门框：门两边两根导轨立柱，顶上一根横梁
  let top = p.y + b.y1 + 0.3;
  for (const a of A) top = Math.max(top, a[1] + 0.25);
  const gy = m.ground != null ? m.ground : p.y + b.y0;
  const xl = p.x + b.x0 - 0.09, xr = p.x + b.x1 + 0.09;
  post(ctx, c, P, xl, gy, top, 0.12); post(ctx, c, P, xr, gy, top, 0.12);
  ctx.fillStyle = P.steelLo; ctx.fillRect(c.sx(xl - 0.06), c.sy(top + 0.12), (xr - xl + 0.12) * k, 0.14 * k);
  // 钢缆和滑轮（滑轮吊在一小截支架上）
  cable(ctx, c, P, A, 0, 0.03);
  // 门
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const B = bb([pts]);
    poly(ctx, pts); ctx.fillStyle = P.steelLo; ctx.fill();
    ctx.save(); ctx.clip();
    const f = Math.min(0.08, B.w * 0.2);
    stripes(ctx, P, B.x0 + f, B.y0 + f, B.x1 - f, B.y1 - f, 0.32);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    for (let y = B.y0 + 0.6; y < B.y1 - 0.2; y += 0.6) ctx.fillRect(B.x0, y, B.w, 0.05);
    shade(ctx, B, 0.1, 0.35);
    ctx.restore();
    outline(ctx, pts, c, P);
  }
  ctx.restore();
  for (let i = 1; i < A.length - 1; i++) {
    ctx.fillStyle = P.steelLo; ctx.fillRect(c.sx(A[i][0]) - 0.03 * k, c.sy(A[i][1] + 0.28), Math.max(2, 0.06 * k), 0.28 * k);
    pulley(ctx, c, P, A[i][0], A[i][1], 0.16);
  }
}

// 木板桥的一块板：几块用关节串成链，受力过大关节断开。
// meta.broken：true 两头都断，'left' / 'right' 只断一头（断头画成劈开的茬）；meta.stress 0..1 受力，大了板上出裂纹；
// meta.limit 限重（kg），配合 meta.sign（限重牌立柱脚下的世界坐标）或者 meta.index === 0（立在第一块板左端外面）画一块牌子
function plank(ctx, p, c, P) {
  const m = p.meta || {}, br = m.broken, px = 1 / c.k;
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const b = bb([pts]);
    if (br) {
      // 断头：劈开的茬
      const L = br === true || br === 'left', R = br === true || br === 'right', n = 4, d = Math.min(0.12, b.w * 0.15);
      ctx.beginPath();
      ctx.moveTo(b.x0 + (L ? d : 0), b.y1);
      ctx.lineTo(b.x1 - (R ? d : 0), b.y1);
      for (let i = 1; i <= n; i++) ctx.lineTo(b.x1 - (R ? (i % 2 ? 0 : d) * (0.4 + hash(i, 3, b.w)) : 0), b.y1 - b.h * i / n);
      ctx.lineTo(b.x0 + (L ? d * 0.6 : 0), b.y0);
      for (let i = n - 1; i >= 1; i--) ctx.lineTo(b.x0 + (L ? (i % 2 ? 0 : d) * (0.5 + hash(i, 7, b.w)) : 0), b.y0 + b.h * (n - i) / n);
      ctx.closePath();
    } else poly(ctx, pts);
    ctx.fillStyle = P.wood; ctx.fill();
    ctx.save(); ctx.clip();
    // 木纹：两三道长线
    ctx.beginPath();
    for (let i = 1; i <= 2; i++) { const y = b.y0 + b.h * i / 3; ctx.moveTo(b.x0, y); ctx.bezierCurveTo(b.x0 + b.w * 0.3, y + 0.02, b.x0 + b.w * 0.6, y - 0.02, b.x1, y); }
    ctx.lineWidth = px; ctx.strokeStyle = 'rgba(60,40,20,0.45)'; ctx.stroke();
    if (m.stress > 0.6 && !br) {
      ctx.beginPath();
      const cx = b.x0 + b.w * (0.4 + 0.2 * hash(b.w, 1, 1));
      ctx.moveTo(cx, b.y0); ctx.lineTo(cx + 0.04, b.y0 + b.h * 0.45); ctx.lineTo(cx - 0.02, b.y0 + b.h * 0.8);
      ctx.lineWidth = 1.5 * px; ctx.strokeStyle = 'rgba(20,10,5,' + (0.4 + (m.stress - 0.6)) + ')'; ctx.stroke();
    }
    shade(ctx, b, 0.12, 0.35);
    ctx.restore();
    ctx.lineWidth = 1.5 * px; ctx.strokeStyle = P.dark; ctx.stroke();
    // 两头的连接钢片和螺栓（断了的那头没有）
    for (const side of [0, 1]) {
      if (br === true || (br === 'left' && !side) || (br === 'right' && side)) continue;
      const x = side ? b.x1 - 0.13 : b.x0 - 0.03;
      ctx.fillStyle = P.steelLo; ctx.fillRect(x, b.y0 + b.h * 0.18, 0.16, b.h * 0.64);
      ctx.fillStyle = P.steelHi; ctx.fillRect(x + 0.05, b.y0 + b.h * 0.42, 0.04, 0.04);
    }
  }
  ctx.restore();
  if (m.limit != null && (m.sign || m.index === 0)) {
    const b = bb(p.polys);
    limitSign(ctx, c, P, m.sign || toWorld(p, b.x0 - 0.8, b.y1), m.limit);
  }
}
// 限重牌：白底红圈，圈里是数字，下面一块“限重 4.5 kg”
function limitSign(ctx, c, P, base, limit) {
  const k = c.k, X = c.sx(base[0]), G = c.sy(base[1]), H = 2 * k, r = Math.max(9, 0.38 * k);
  post(ctx, c, P, base[0], base[1], base[1] + 2, 0.08);
  ctx.beginPath(); ctx.arc(X, G - H, r, 0, Math.PI * 2);
  ctx.fillStyle = P.paint; ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.2); ctx.strokeStyle = P.red; ctx.stroke();
  ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.beginPath(); ctx.arc(X, G - H, r + Math.max(1, r * 0.1), 0, Math.PI * 2); ctx.stroke();
  text(ctx, limit.toFixed(1), X, G - H + 1, Math.round(r * 0.72), '#16171a', 'center', true, 'mono');
  board(ctx, X, G - H + r + Math.max(16, 0.55 * k) + 2, [['限重 ' + kg(limit), LED.text, 1, 'body']], Math.max(9, Math.round(0.26 * k)));
}

// 浮桥的一节：方的画成浮箱加钢格栅桥面，圆的（点多的多边形）画成浮筒。meta.tether 拴到岸上的缆（见 tethers）
function pontoon(ctx, p, c, P) {
  const m = p.meta || {}, px = 1 / c.k;
  tethers(ctx, c, P, m.tether);
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const b = bb([pts]);
    if (pts.length >= 10) {
      // 浮筒：侧面看是圆，一圈箍、中间封盖
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, r = Math.min(b.w, b.h) / 2;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fillStyle = P.float; ctx.fill();
      ctx.save(); ctx.clip();
      shade(ctx, b, 0.25, 0.45);
      ctx.restore();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2); ctx.lineWidth = 0.05; ctx.strokeStyle = P.floatLo; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2); ctx.fillStyle = P.steelLo; ctx.fill();
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.lineWidth = 1.5 * px; ctx.strokeStyle = P.dark; ctx.stroke();
      continue;
    }
    const dh = Math.min(0.1, b.h * 0.3);
    // 浮箱：圆角，竖向加强筋
    roundRect(ctx, b.x0 + 0.03, b.y0, b.w - 0.06, b.h - dh + 0.02, Math.min(0.14, b.h * 0.3));
    ctx.fillStyle = P.float; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let x = b.x0 + 0.35; x < b.x1 - 0.2; x += 0.5) ctx.fillRect(x, b.y0, 0.06, b.h);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    for (let x = b.x0 + 0.35; x < b.x1 - 0.2; x += 0.5) ctx.fillRect(x - 0.03, b.y0, 0.03, b.h);
    shade(ctx, { x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1 - dh }, 0.2, 0.45);
    ctx.restore();
    ctx.lineWidth = 1.5 * px; ctx.strokeStyle = P.dark; ctx.stroke();
    // 桥面：钢格栅
    ctx.fillStyle = P.steelLo; ctx.fillRect(b.x0, b.y1 - dh, b.w, dh);
    ctx.fillStyle = P.dark;
    for (let x = b.x0 + 0.05; x < b.x1 - 0.05; x += 0.12) ctx.fillRect(x, b.y1 - dh * 0.75, 0.06, dh * 0.5);
    topLine(ctx, b, c, P.steelHi);
    ctx.lineWidth = px; ctx.strokeStyle = P.dark; ctx.strokeRect(b.x0, b.y1 - dh, b.w, dh);
    // 两头的铰接耳板
    ctx.fillStyle = P.steelLo;
    ctx.fillRect(b.x0 - 0.04, b.y1 - dh - 0.08, 0.12, 0.1); ctx.fillRect(b.x1 - 0.08, b.y1 - dh - 0.08, 0.12, 0.1);
  }
  ctx.restore();
}

// 拦网：水面上拴着的浮木，黄黑相间，下面挂一道网裙、上面一道网栏。meta.skirt 网裙深（米，默认 0.35，给 0 不画）；
// meta.fence 网栏高（米，默认 0 不画；两根立柱 + 顶杆，碰撞外形在物理里）；meta.tether 拴的缆。polys 只有浮木一块
function boom(ctx, p, c, P) {
  const m = p.meta || {}, px = 1 / c.k, b = bb(p.polys), r = b.h / 2;
  tethers(ctx, c, P, m.tether);
  enter(ctx, p, c);
  const sk = m.skirt != null ? m.skirt : 0.35;
  if (sk > 0) {
    ctx.beginPath();
    for (let x = b.x0 + 0.1; x <= b.x1 - 0.1; x += 0.15) { ctx.moveTo(x, b.y0 + 0.05); ctx.lineTo(x, b.y0 - sk); }
    for (let y = b.y0 - 0.1; y >= b.y0 - sk; y -= 0.12) { ctx.moveTo(b.x0 + 0.1, y); ctx.lineTo(b.x1 - 0.1, y); }
    ctx.lineWidth = px; ctx.strokeStyle = 'rgba(20,22,26,0.7)'; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(b.x0 + 0.1, b.y0 - sk); ctx.lineTo(b.x1 - 0.1, b.y0 - sk);
    ctx.lineWidth = 2 * px; ctx.strokeStyle = P.rope; ctx.stroke();
  }
  const fe = m.fence || 0;
  if (fe > 0) {
    const xa = b.x0 + 0.05, xb = b.x1 - 0.05, top = b.y1 + fe;
    ctx.beginPath();
    for (let x = xa + 0.2; x < xb - 0.1; x += 0.2) { ctx.moveTo(x, b.y1); ctx.lineTo(x, top - 0.04); }
    for (let y = b.y1 + 0.18; y < top - 0.08; y += 0.18) { ctx.moveTo(xa, y); ctx.lineTo(xb, y); }
    ctx.lineWidth = px; ctx.strokeStyle = 'rgba(20,22,26,0.75)'; ctx.stroke();
    ctx.fillStyle = P.steel;
    ctx.fillRect(xa, b.y1 - 0.02, 0.1, fe + 0.02); ctx.fillRect(xb - 0.1, b.y1 - 0.02, 0.1, fe + 0.02);
    ctx.fillStyle = P.steelHi; ctx.fillRect(xa, top - 0.08, xb - xa, 0.08);
    ctx.lineWidth = px; ctx.strokeStyle = P.dark;
    ctx.strokeRect(xa, b.y1 - 0.02, 0.1, fe + 0.02); ctx.strokeRect(xb - 0.1, b.y1 - 0.02, 0.1, fe + 0.02); ctx.strokeRect(xa, top - 0.08, xb - xa, 0.08);
  }
  roundRect(ctx, b.x0, b.y0, b.w, b.h, r);
  ctx.fillStyle = P.yellow; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.fillStyle = P.black;
  for (let x = b.x0 + 0.4; x < b.x1; x += 0.8) { ctx.beginPath(); ctx.moveTo(x, b.y0); ctx.lineTo(x + 0.4, b.y0); ctx.lineTo(x + 0.5, b.y1); ctx.lineTo(x + 0.1, b.y1); ctx.closePath(); ctx.fill(); }
  // 圆木的体积：上面一道高光、下面压暗
  const g = ctx.createLinearGradient(0, b.y1, 0, b.y0);
  g.addColorStop(0, 'rgba(255,255,255,0.1)'); g.addColorStop(0.22, 'rgba(255,255,255,0.32)'); g.addColorStop(0.45, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
  ctx.fillStyle = g; ctx.fillRect(b.x0, b.y0, b.w, b.h);
  ctx.restore();
  roundRect(ctx, b.x0, b.y0, b.w, b.h, r);
  ctx.lineWidth = 1.5 * px; ctx.strokeStyle = P.dark; ctx.stroke();
  // 两头的系缆环
  for (const x of [b.x0 - 0.06, b.x1 + 0.06]) { ctx.beginPath(); ctx.arc(x, (b.y0 + b.y1) / 2, 0.07, 0, Math.PI * 2); ctx.lineWidth = 0.035; ctx.strokeStyle = P.steelLo; ctx.stroke(); }
  ctx.restore();
}

// 码头：出水口的竖墙（地形，但样子特别）。meta.face 'left'（默认，靠水的一面在左）| 'right'；meta.level 水面 y（画水渍）
function dock(ctx, p, c, P) {
  const m = p.meta || {}, k = c.k, wps = worldPolys(p), b = bb(wps);
  concreteFill(ctx, c, P, wps);
  ctx.save(); ctx.clip();
  ctx.fillStyle = 'rgba(30,34,40,0.18)'; ctx.fillRect(c.sx(b.x0) - 2, c.sy(b.y1) - 2, b.w * k + 4, b.h * k + 4);
  // 浇筑的水平缝
  ctx.beginPath();
  for (let y = b.y1 - 0.6; y > b.y0; y -= 0.6) { const Y = Math.round(c.sy(y)) + 0.5; ctx.moveTo(c.sx(b.x0), Y); ctx.lineTo(c.sx(b.x1), Y); }
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.stroke();
  // 水线以下的水渍
  if (m.level != null) {
    const Y = c.sy(m.level + 0.15), g = ctx.createLinearGradient(0, Y, 0, Y + 0.6 * k);
    g.addColorStop(0, 'rgba(26,44,40,0)'); g.addColorStop(0.25, 'rgba(26,44,40,0.4)'); g.addColorStop(1, 'rgba(20,34,32,0.5)');
    ctx.fillStyle = g; ctx.fillRect(c.sx(b.x0), Y, b.w * k, c.sy(b.y0) - Y);
  }
  ctx.restore();
  const right = m.face === 'right', fx = right ? b.x1 : b.x0, out = right ? 1 : -1;
  // 顶面：警示条贴着靠水的那头，再一道亮线
  const top = b.y1, hz = Math.min(1.2, b.w * 0.6);
  stripes(ctx, P, c.sx(right ? b.x1 - hz : b.x0), c.sy(top), c.sx(right ? b.x1 : b.x0 + hz), c.sy(top - 0.14), Math.max(6, 0.24 * k));
  ctx.beginPath(); ctx.moveTo(c.sx(b.x0), Math.round(c.sy(top)) + 0.5); ctx.lineTo(c.sx(b.x1), Math.round(c.sy(top)) + 0.5);
  ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(230,236,244,0.85)'; ctx.stroke();
  // 立面：橡胶护舷
  const low = m.level != null ? Math.max(b.y0 + 0.2, m.level - 0.6) : b.y0 + 0.3;
  for (let y = top - 0.3; y - 0.5 > low - 0.3; y -= 1.1) {
    const X = c.sx(fx), w = 0.16 * k, h = 0.5 * k;
    roundRect(ctx, right ? X - 0.02 * k : X - w + 0.02 * k, c.sy(y), w, h, Math.min(w, h) * 0.4);
    ctx.fillStyle = '#1b1c1f'; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.stroke();
  }
  // 系缆桩
  const bx = c.sx(fx - out * 0.55), by = c.sy(top);
  ctx.fillStyle = P.dark;
  ctx.fillRect(bx - 0.08 * k, by - 0.24 * k, 0.16 * k, 0.24 * k);
  roundRect(ctx, bx - 0.15 * k, by - 0.3 * k, 0.3 * k, 0.08 * k, 0.03 * k); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(bx - 0.08 * k, by - 0.24 * k, 0.04 * k, 0.24 * k);
}

// 弹簧板：钢板压着弹簧，底下一个箱座。meta.base 箱座顶面中点（世界，默认板下 0.6 米）
function springpad(ctx, p, c, P) {
  const m = p.meta || {}, b = bb(p.polys), k = c.k;
  const cx = p.x + (b.x0 + b.x1) / 2, padY = p.y + b.y0, base = m.base || [cx, padY - 0.6];
  const hw = b.w * 0.46;
  // 弹簧（一两根），从箱座到板底
  const n = b.w > 1.2 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? base[0] : base[0] + (i ? 1 : -1) * hw * 0.5, turns = 6, r = Math.min(0.18, hw * 0.4);
    const Y0 = c.sy(base[1]), Y1 = c.sy(padY);
    for (const [col, off] of [[P.dark, 1], [P.steelHi, 0]]) {
      ctx.beginPath();
      for (let j = 0; j <= turns * 2; j++) {
        const X = c.sx(x) + (j === 0 || j === turns * 2 ? 0 : (j % 2 ? r : -r) * k), Y = Y0 + (Y1 - Y0) * j / (turns * 2);
        j ? ctx.lineTo(X + off, Y + off) : ctx.moveTo(X + off, Y + off);
      }
      ctx.lineWidth = Math.max(1.5, 0.045 * k); ctx.strokeStyle = col; ctx.stroke();
    }
  }
  // 箱座：顶上一块钢板，正面警示条
  const X0 = c.sx(base[0] - hw - 0.08), X1 = c.sx(base[0] + hw + 0.08), Y = c.sy(base[1]);
  stripes(ctx, P, X0, Y, X1, Y + 0.32 * k, Math.max(6, 0.24 * k));
  ctx.fillStyle = P.steelLo; ctx.fillRect(X0, Y - 0.04 * k, X1 - X0, 0.08 * k);
  ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.strokeRect(X0, Y - 0.04 * k, X1 - X0, 0.36 * k);
  // 板：正面三道往上的人字箭头
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const B = bb([pts]);
    poly(ctx, pts); ctx.fillStyle = P.steel; ctx.fill();
    ctx.save(); ctx.clip();
    tread(ctx, { x0: B.x0, x1: B.x1, y0: B.y1 - Math.min(0.1, B.h * 0.4), y1: B.y1 }, c);
    ctx.beginPath();
    const ch = Math.min(B.h * 0.5, 0.12), cw = ch * 1.3;
    for (let i = -1; i <= 1; i++) {
      const x = (B.x0 + B.x1) / 2 + i * cw * 2.2, y = B.y0 + B.h * 0.25;
      ctx.moveTo(x - cw, y); ctx.lineTo(x, y + ch); ctx.lineTo(x + cw, y);
    }
    ctx.lineWidth = Math.min(0.05, B.h * 0.18); ctx.strokeStyle = P.yellow; ctx.stroke();
    shade(ctx, B, 0.15, 0.3);
    ctx.restore();
    topLine(ctx, B, c, P.steelHi);
    outline(ctx, pts, c, P);
  }
  ctx.restore();
}

// 摆锤：吊在横梁上，绕支点摆。meta.pivot 支点（世界）；meta.beam 横梁长（米，默认 1.4）；meta.ground 有的话画两条斜腿撑到地上。
// polys 里细长的当摆臂（深钢），粗的当锤头（钢块，中间一道警示条）
function pendulum(ctx, p, c, P) {
  const m = p.meta || {}, k = c.k, pv = m.pivot || [p.x, p.y + 3], bw = m.beam || 1.4;
  const X = c.sx(pv[0]), Y = c.sy(pv[1]);
  if (m.ground != null) {
    const G = c.sy(m.ground), spread = Math.max(1.2, (pv[1] - m.ground) * 0.45) * k;
    ctx.beginPath();
    for (const s of [-1, 1]) { ctx.moveTo(X + s * bw * 0.45 * k, Y - 0.18 * k); ctx.lineTo(X + s * (bw * 0.45 * k + spread), G); }
    ctx.lineWidth = Math.max(2, 0.12 * k); ctx.strokeStyle = P.steelLo; ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.stroke();
  }
  // 横梁（工字钢）和吊耳
  ctx.fillStyle = P.steelLo; ctx.fillRect(X - bw / 2 * k, Y - 0.3 * k, bw * k, 0.2 * k);
  ctx.fillStyle = P.steelHi; ctx.fillRect(X - bw / 2 * k, Y - 0.3 * k, bw * k, Math.max(1, 0.03 * k));
  ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.strokeRect(X - bw / 2 * k, Y - 0.3 * k, bw * k, 0.2 * k);
  ctx.beginPath(); ctx.moveTo(X - 0.12 * k, Y - 0.1 * k); ctx.lineTo(X + 0.12 * k, Y - 0.1 * k); ctx.lineTo(X + 0.06 * k, Y); ctx.lineTo(X - 0.06 * k, Y); ctx.closePath();
  ctx.fillStyle = P.steelLo; ctx.fill(); ctx.stroke();
  // 摆臂：支点连到刚体位置
  ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(c.sx(p.x), c.sy(p.y));
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(3, 0.11 * k); ctx.strokeStyle = P.dark; ctx.stroke();
  ctx.lineWidth = Math.max(1.5, 0.07 * k); ctx.strokeStyle = P.steelLo; ctx.stroke();
  ctx.lineCap = 'butt';
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const b = bb([pts]), thin = Math.min(b.w, b.h) < 0.25;
    poly(ctx, pts); ctx.fillStyle = thin ? P.steelLo : P.steel; ctx.fill();
    if (!thin) {
      ctx.save(); ctx.clip();
      const cy = (b.y0 + b.y1) / 2;
      stripes(ctx, P, b.x0, cy - Math.min(0.14, b.h * 0.18), b.x1, cy + Math.min(0.14, b.h * 0.18), 0.22);
      ctx.fillStyle = P.dark;
      for (const x of [b.x0 + 0.1, b.x1 - 0.1]) for (const y of [b.y0 + 0.1, b.y1 - 0.1]) ctx.fillRect(x - 0.025, y - 0.025, 0.05, 0.05);
      shade(ctx, b, 0.18, 0.4);
      ctx.restore();
      topLine(ctx, b, c, P.steelHi);
    }
    outline(ctx, pts, c, P);
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(X, Y, Math.max(3, 0.1 * k), 0, Math.PI * 2); ctx.fillStyle = P.steelHi; ctx.fill(); ctx.strokeStyle = P.dark; ctx.lineWidth = 1; ctx.stroke();
  ctx.beginPath(); ctx.arc(X, Y, Math.max(1, 0.035 * k), 0, Math.PI * 2); ctx.fillStyle = P.dark; ctx.fill();
}

// 升降台：钢平台沿两根导轨上下走。meta.travel [低, 高]（刚体位置 y 的范围，默认上下各 1.5 米）；meta.ground 导轨脚下的 y
function elevator(ctx, p, c, P) {
  const m = p.meta || {}, b = bb(p.polys), k = c.k, tv = m.travel || [p.y - 1.5, p.y + 1.5];
  const y0 = m.ground != null ? m.ground : tv[0] + b.y0 - 0.3, y1 = tv[1] + b.y1 + 0.9;
  for (const x of [p.x + b.x0 - 0.12, p.x + b.x1 + 0.12]) {
    const X = c.sx(x), w = Math.max(3, 0.14 * k), A = c.sy(y1), B = c.sy(y0);
    ctx.fillStyle = P.steelLo; ctx.fillRect(X - w / 2, A, w, B - A);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(X - 0.5, A, 1, B - A);
    ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.strokeRect(X - w / 2, A, w, B - A);
    stripes(ctx, P, X - w / 2, B - 0.6 * k, X + w / 2, B, Math.max(5, 0.18 * k));
    ctx.fillStyle = P.dark; ctx.fillRect(X - w * 0.9, A - 0.16 * k, w * 1.8, 0.16 * k);
  }
  // 平台下面的三角桁架
  enter(ctx, p, c);
  ctx.beginPath();
  const d = 0.24, n = Math.max(2, Math.round(b.w / 0.5));
  ctx.moveTo(b.x0 + 0.1, b.y0); ctx.lineTo(b.x1 - 0.1, b.y0);
  ctx.moveTo(b.x0 + 0.1, b.y0 - d); ctx.lineTo(b.x1 - 0.1, b.y0 - d);
  for (let i = 0; i < n; i++) { const xa = b.x0 + 0.1 + (b.w - 0.2) * i / n, xb = b.x0 + 0.1 + (b.w - 0.2) * (i + 1) / n; ctx.moveTo(xa, i % 2 ? b.y0 : b.y0 - d); ctx.lineTo(xb, i % 2 ? b.y0 - d : b.y0); }
  ctx.lineWidth = 0.04; ctx.strokeStyle = P.steelLo; ctx.stroke();
  // 两头卡在导轨上的滚轮座
  ctx.fillStyle = P.dark; ctx.fillRect(b.x0 - 0.14, b.y0 - 0.12, 0.16, b.h + 0.14); ctx.fillRect(b.x1 - 0.02, b.y0 - 0.12, 0.16, b.h + 0.14);
  ctx.restore();
  deck(ctx, p, c, P, 0.3);
}

// 配重吊桥：桥面绕铰链转，远端的缆绕过桅杆顶的滑轮吊着一只水桶，桶满了桥就放下。
// meta.hinge 铰链（世界）；meta.mast 桅杆顶滑轮（世界）；meta.bucket 水桶中心（世界）；meta.bucketSize [宽, 高]；meta.fill 桶里的水 0..1；
// meta.tip 缆拴在桥面上的点（世界，默认桥面远端）
function drawbridge(ctx, p, c, P) {
  const m = p.meta || {}, b = bb(p.polys), k = c.k;
  const hinge = m.hinge || toWorld(p, b.x0, (b.y0 + b.y1) / 2);
  const tip = m.tip || toWorld(p, b.x1 - 0.15, b.y1);
  const mast = m.mast || [hinge[0] - 0.5, hinge[1] + 4.5];
  const bs = m.bucketSize || [0.9, 1], bk = m.bucket || [mast[0] - 1, mast[1] - 2.2];
  const fill = Math.max(0, Math.min(1, m.fill || 0));
  // 桅杆：桁架柱，顶上伸一根横臂到水桶上方。meta.sheave：钢缆走的是路面下的导向滑轮（mast 就是滑轮），没有桅杆
  const mx = c.sx(mast[0]), w = 0.36 * k, Yt = c.sy(mast[1] + 0.2), Yb = c.sy(m.ground != null ? m.ground : hinge[1] - 0.3);
  if (!m.sheave) {
  ctx.beginPath();
  ctx.moveTo(mx - w / 2, Yt); ctx.lineTo(mx - w / 2, Yb); ctx.moveTo(mx + w / 2, Yt); ctx.lineTo(mx + w / 2, Yb);
  ctx.lineWidth = Math.max(2, 0.07 * k); ctx.strokeStyle = P.steelLo; ctx.stroke();
  ctx.beginPath();
  for (let y = Yt, i = 0; y < Yb - 1; y += w, i++) { ctx.moveTo(mx - w / 2, y); ctx.lineTo(mx + w / 2, Math.min(Yb, y + w)); ctx.moveTo(mx - w / 2, y); ctx.lineTo(mx + w / 2, y); }
  ctx.lineWidth = Math.max(1, 0.03 * k); ctx.stroke();
  const ax = c.sx(bk[0]);
  ctx.fillStyle = P.steelLo; ctx.fillRect(Math.min(mx, ax) - 0.1 * k, Yt - 0.06 * k, Math.abs(ax - mx) + 0.2 * k, 0.14 * k);
  stripes(ctx, P, mx - w / 2 - 2, Yb - 0.5 * k, mx + w / 2 + 2, Yb, Math.max(5, 0.18 * k));
  }
  // 缆：桥面远端 → 桅杆顶 → 横臂端 → 桶
  const bTop = [bk[0], bk[1] + bs[1] / 2 + 0.25];
  cable(ctx, c, P, [tip, mast, [bk[0], mast[1]], bTop], 0, 0.03);
  // 水桶：剖开看得到里面的水，侧面刻度
  const BX = c.sx(bk[0]), BY = c.sy(bk[1]), bw = bs[0] * k, bh = bs[1] * k;
  ctx.beginPath(); ctx.arc(BX, BY - bh / 2, bw * 0.45, Math.PI, 0); ctx.lineWidth = Math.max(1.5, 0.04 * k); ctx.strokeStyle = P.steelLo; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(BX - bw / 2, BY - bh / 2); ctx.lineTo(BX + bw / 2, BY - bh / 2); ctx.lineTo(BX + bw * 0.4, BY + bh / 2); ctx.lineTo(BX - bw * 0.4, BY + bh / 2); ctx.closePath();
  ctx.fillStyle = P.steelLo; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.stroke();
  const iw = bw * 0.62, ih = bh * 0.78, ix = BX - iw / 2, iy = BY - bh / 2 + bh * 0.1;
  ctx.fillStyle = 'rgba(8,12,18,0.85)'; ctx.fillRect(ix, iy, iw, ih);
  if (fill > 0) {
    const wh = ih * fill, g = ctx.createLinearGradient(0, iy + ih - wh, 0, iy + ih);
    g.addColorStop(0, P.water); g.addColorStop(1, P.waterLo);
    ctx.fillStyle = g; ctx.fillRect(ix, iy + ih - wh, iw, wh);
    ctx.fillStyle = 'rgba(226,242,248,0.9)'; ctx.fillRect(ix, iy + ih - wh, iw, 1.5);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  for (let i = 1; i < 4; i++) ctx.fillRect(ix + iw - Math.max(3, iw * 0.18), Math.round(iy + ih * i / 4), Math.max(3, iw * 0.18), 1);
  ctx.strokeStyle = P.dark; ctx.strokeRect(ix, iy, iw, ih);
  label(ctx, Math.round(fill * 100) + '%', BX + bw / 2 + 5, BY, Math.max(10, Math.round(0.3 * k)), LED.text, 'left');
  // 桥面：钢板，侧面一道 V 字桁架，远端警示条
  enter(ctx, p, c);
  for (const pts of p.polys) {
    const B = bb([pts]);
    poly(ctx, pts); ctx.fillStyle = P.steel; ctx.fill();
    ctx.save(); ctx.clip();
    ctx.beginPath();
    const n = Math.max(2, Math.round(B.w / Math.max(0.3, B.h * 1.2)));
    for (let i = 0; i < n; i++) { const xa = B.x0 + B.w * i / n, xb = B.x0 + B.w * (i + 1) / n; ctx.moveTo(xa, B.y1 - 0.05); ctx.lineTo((xa + xb) / 2, B.y0 + 0.05); ctx.lineTo(xb, B.y1 - 0.05); }
    ctx.lineWidth = Math.min(0.05, B.h * 0.12); ctx.strokeStyle = P.steelLo; ctx.stroke();
    stripes(ctx, P, B.x1 - Math.min(0.5, B.w * 0.15), B.y0, B.x1, B.y1, 0.22);
    shade(ctx, B, 0.15, 0.35);
    ctx.restore();
    topLine(ctx, B, c, P.steelHi);
    outline(ctx, pts, c, P);
  }
  ctx.restore();
  pulley(ctx, c, P, mast[0], mast[1], 0.16);
  pulley(ctx, c, P, bk[0], mast[1], 0.13);
  const HX = c.sx(hinge[0]), HY = c.sy(hinge[1]);
  ctx.beginPath(); ctx.arc(HX, HY, Math.max(3, 0.12 * k), 0, Math.PI * 2); ctx.fillStyle = P.steelHi; ctx.fill(); ctx.strokeStyle = P.dark; ctx.lineWidth = 1; ctx.stroke();
}

// 终点水箱：剖开看得到水位，右边一根液位管，上面一块读数牌。
// meta.fill 倒进来的水（滴）；meta.need 要多少（滴）；meta.cap 水箱满的时候是多少（默认 need × 1.25）；meta.wall 壁厚（米，默认 0.12）
// polys 多于一个就当作箱壁（照画）；只有一个就当作水箱的外轮廓，壁自己画
function tank(ctx, p, c, P) {
  const m = p.meta || {}, b = bb(p.polys), k = c.k, wl = m.wall || 0.12;
  const need = m.need || 0, fill = m.fill || 0, cap = m.cap || (need ? need * 1.25 : 1);
  const lv = Math.max(0, Math.min(1, fill / cap));
  enter(ctx, p, c);
  const ix0 = b.x0 + wl, ix1 = b.x1 - wl, iy0 = b.y0 + wl, iy1 = b.y1, ih = iy1 - iy0;
  ctx.fillStyle = 'rgba(8,12,18,0.82)'; ctx.fillRect(ix0, iy0, ix1 - ix0, ih);
  if (lv > 0) {
    const g = ctx.createLinearGradient(0, iy0 + ih * lv, 0, iy0);
    g.addColorStop(0, P.water); g.addColorStop(1, P.waterLo);
    ctx.fillStyle = g; ctx.fillRect(ix0, iy0, ix1 - ix0, ih * lv);
    ctx.fillStyle = 'rgba(226,242,248,0.9)'; ctx.fillRect(ix0, iy0 + ih * lv - 1.5 / k, ix1 - ix0, 1.5 / k);
  }
  // 要求的水位：一道黄色虚线
  if (need) {
    const y = iy0 + ih * Math.min(1, need / cap);
    ctx.beginPath();
    for (let x = ix0; x < ix1; x += 0.16) { ctx.moveTo(x, y); ctx.lineTo(Math.min(ix1, x + 0.09), y); }
    ctx.lineWidth = 1.5 / k; ctx.strokeStyle = LED.need; ctx.stroke();
  }
  // 箱壁
  const walls = p.polys.length > 1 ? p.polys : [
    [[b.x0, b.y0], [b.x0 + wl, b.y0], [b.x0 + wl, b.y1], [b.x0, b.y1]],
    [[b.x1 - wl, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x1 - wl, b.y1]],
    [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y0 + wl], [b.x0, b.y0 + wl]],
  ];
  for (const pts of walls) {
    const B = bb([pts]);
    poly(ctx, pts); ctx.fillStyle = P.steel; ctx.fill();
    ctx.save(); ctx.clip(); shade(ctx, B, 0.15, 0.3); ctx.restore();
    outline(ctx, pts, c, P);
  }
  // 箱口一圈警示条
  stripes(ctx, P, b.x0 - 0.04, b.y1 - 0.12, b.x0 + wl + 0.04, b.y1, 0.16);
  stripes(ctx, P, b.x1 - wl - 0.04, b.y1 - 0.12, b.x1 + 0.04, b.y1, 0.16);
  // 液位管
  const gx = b.x1 + 0.08, gw = 0.12;
  ctx.fillStyle = 'rgba(160,200,220,0.25)'; ctx.fillRect(gx, iy0, gw, ih);
  ctx.fillStyle = P.water; ctx.fillRect(gx, iy0, gw, ih * lv);
  ctx.lineWidth = 1 / k; ctx.strokeStyle = P.dark; ctx.strokeRect(gx, iy0, gw, ih);
  ctx.beginPath();
  for (let i = 1; i < 5; i++) { ctx.moveTo(gx + gw, iy0 + ih * i / 5); ctx.lineTo(gx + gw + 0.08, iy0 + ih * i / 5); }
  ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.stroke();
  ctx.restore();
  const top = toWorld(p, (b.x0 + b.x1) / 2, b.y1);
  const done = need && fill >= need;
  board(ctx, c.sx(top[0]), c.sy(top[1]) - Math.max(8, 0.3 * k), [
    ['送水', LED.sub, 0.72, 'body'],
    [Math.floor(fill) + (need ? ' / ' + need : ''), done ? LED.ok : need ? LED.need : LED.text, 1.15],
  ], Math.max(10, Math.round(0.3 * k)));
}

// 倒水坎：一段很陡的短下坡（静止），坡面刷警示条，侧面喷“倒水”
function dumpramp(ctx, p, c, P) {
  const k = c.k, wps = worldPolys(p);
  concreteFill(ctx, c, P, wps);
  ctx.fillStyle = 'rgba(20,24,30,0.12)'; ctx.fill();
  // 朝上的边：刷一条警示条（往里 0.14 米），边上一道亮线
  for (const pts of wps) {
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
    const s = area > 0 ? 1 : -1;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      if (L < 0.05) continue;
      const nx = s * dy / L, ny = -s * dx / L;
      if (ny < 0.3) continue;
      const d = 0.14, A = [a[0] - nx * d, a[1] - ny * d], B = [b[0] - nx * d, b[1] - ny * d];
      ctx.save();
      wpoly(ctx, c, [a, b, B, A]); ctx.clip();
      ctx.translate(c.sx(a[0]), c.sy(a[1])); ctx.rotate(Math.atan2(-dy, dx));
      stripes(ctx, P, -0.3 * k, 0, (L + 0.3) * k, d * k * 1.2, Math.max(6, 0.24 * k));
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(c.sx(a[0]), c.sy(a[1])); ctx.lineTo(c.sx(b[0]), c.sy(b[1]));
      ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(230,236,244,0.85)'; ctx.stroke();
    }
  }
  // 侧面喷的字：放在坡最高处往缓坡那边一点，深色描边
  const b = bb(wps), fs = Math.max(11, Math.round(Math.min(0.5 * k, b.h * k * 0.42)));
  let top = wps[0][0];
  for (const pts of wps) for (const q of pts) if (q[1] > top[1]) top = q;
  const X = c.sx(top[0] + (top[0] - b.x0 > b.x1 - top[0] ? -1 : 1) * Math.min(1, b.w * 0.3)), Y = c.sy(b.y0 + b.h * 0.34);
  ctx.font = font(fs, true, 'body'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(12,14,18,0.75)'; ctx.lineJoin = 'round'; ctx.strokeText('倒水', X, Y); ctx.lineJoin = 'miter';
  ctx.fillStyle = P.yellow; ctx.fillText('倒水', X, Y);
}

// 水炮：高压水枪，喷出的水柱（水粒子，水的画法在 water-view.js）推车。刚体位置是炮管的转轴，angle 是炮管朝向（0 朝右，逆时针为正）。
// polys 炮管（局部坐标，x 轴朝炮口；不给就画 1.3 米长的默认炮管）；meta.base 底座脚下的世界坐标（默认转轴下 1.1 米）；
// meta.pressure 压力；meta.unit 单位（默认 'MPa'）；meta.max 表盘满量程（默认压力的 1.6 倍）
function cannon(ctx, p, c, P) {
  const m = p.meta || {}, k = c.k, base = m.base || [p.x, p.y - 1.1];
  const back = Math.cos(p.angle || 0) >= 0 ? -1 : 1;   // 炮口朝右时，压力表装在左边
  // 底座：混凝土墩，顶上一圈警示条
  const bw = 0.9, bh = 0.36;
  concreteFill(ctx, c, P, [[[base[0] - bw / 2, base[1]], [base[0] + bw / 2, base[1]], [base[0] + bw / 2, base[1] + bh], [base[0] - bw / 2, base[1] + bh]]]);
  ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.stroke();
  stripes(ctx, P, c.sx(base[0] - bw / 2), c.sy(base[1] + bh), c.sx(base[0] + bw / 2), c.sy(base[1] + bh - 0.1), Math.max(6, 0.22 * k));
  // 供水软管：从底座后面拖到地上
  ctx.beginPath();
  ctx.moveTo(c.sx(base[0] + back * 0.3), c.sy(base[1] + 0.5));
  ctx.bezierCurveTo(c.sx(base[0] + back * 0.9), c.sy(base[1] + 0.5), c.sx(base[0] + back * 0.8), c.sy(base[1] + 0.06), c.sx(base[0] + back * 1.6), c.sy(base[1] + 0.06));
  ctx.lineWidth = Math.max(3, 0.11 * k); ctx.strokeStyle = P.dark; ctx.stroke();
  ctx.lineWidth = Math.max(1, 0.04 * k); ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.stroke();
  // 立管：钢管，两道法兰
  const rx = c.sx(p.x), rw = Math.max(4, 0.2 * k), top = c.sy(p.y), bot = c.sy(base[1] + bh);
  ctx.fillStyle = P.steelLo; ctx.fillRect(rx - rw / 2, top, rw, bot - top);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(rx - rw / 2, top, rw * 0.3, bot - top);
  ctx.fillStyle = P.dark;
  for (const y of [bot - 0.08 * k, top + (bot - top) * 0.45]) ctx.fillRect(rx - rw * 0.75, y, rw * 1.5, Math.max(2, 0.06 * k));
  // 压力表：从立管引一根短管出去
  const gx = p.x + back * 0.42, gy = p.y - 0.42, GX = c.sx(gx), GY = c.sy(gy), gr = Math.max(7, 0.19 * k);
  ctx.fillStyle = P.steelLo; ctx.fillRect(Math.min(rx, GX), GY - Math.max(1, 0.025 * k), Math.abs(GX - rx), Math.max(2, 0.05 * k));
  ctx.beginPath(); ctx.arc(GX, GY, gr, 0, Math.PI * 2); ctx.fillStyle = P.dark; ctx.fill();
  ctx.beginPath(); ctx.arc(GX, GY, gr * 0.84, 0, Math.PI * 2); ctx.fillStyle = '#e9ebe6'; ctx.fill();
  const pr = m.pressure || 0, mx = m.max || Math.max(1, Math.ceil(pr * 1.6 * 10) / 10), a0 = Math.PI * 0.75, span = Math.PI * 1.5;
  // 刻度和红区（最后 20%）
  ctx.beginPath(); ctx.arc(GX, GY, gr * 0.68, a0 + span * 0.8, a0 + span); ctx.lineWidth = Math.max(1.5, gr * 0.14); ctx.strokeStyle = '#d23f3f'; ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) { const a = a0 + span * i / 8; ctx.moveTo(GX + Math.cos(a) * gr * 0.58, GY + Math.sin(a) * gr * 0.58); ctx.lineTo(GX + Math.cos(a) * gr * 0.76, GY + Math.sin(a) * gr * 0.76); }
  ctx.lineWidth = 1; ctx.strokeStyle = '#2a2d33'; ctx.stroke();
  const na = a0 + span * Math.max(0, Math.min(1, pr / mx));
  ctx.beginPath(); ctx.moveTo(GX, GY); ctx.lineTo(GX + Math.cos(na) * gr * 0.7, GY + Math.sin(na) * gr * 0.7);
  ctx.lineWidth = Math.max(1.2, gr * 0.1); ctx.strokeStyle = '#c8302f'; ctx.stroke();
  ctx.beginPath(); ctx.arc(GX, GY, Math.max(1.5, gr * 0.12), 0, Math.PI * 2); ctx.fillStyle = '#2a2d33'; ctx.fill();
  label(ctx, (Math.round(pr * 100) / 100) + ' ' + (m.unit || 'MPa'), GX + back * (gr + 5), GY, Math.max(10, Math.round(0.3 * k)), LED.text, back < 0 ? 'right' : 'left');
  // 炮管：转台上一根收口的钢管，两道箍，炮口一截深色喷嘴，顶上一根操纵杆
  enter(ctx, p, c);
  const pb = p.polys && p.polys.length ? bb(p.polys) : null, L = pb ? Math.max(0.6, pb.x1) : 1.3;
  ctx.beginPath();
  ctx.moveTo(-0.22, 0.15); ctx.lineTo(L - 0.22, 0.085); ctx.lineTo(L - 0.22, -0.085); ctx.lineTo(-0.22, -0.15); ctx.closePath();
  ctx.fillStyle = P.steel; ctx.fill();
  ctx.save(); ctx.clip(); shade(ctx, { x0: -0.22, x1: L, y0: -0.15, y1: 0.15 }, 0.25, 0.45); ctx.restore();
  ctx.lineWidth = 1.5 / k; ctx.strokeStyle = P.dark; ctx.stroke();
  ctx.fillStyle = P.dark;
  ctx.fillRect(L - 0.24, -0.1, 0.24, 0.2);
  ctx.fillStyle = P.yellow; ctx.fillRect(L - 0.3, -0.105, 0.05, 0.21);
  ctx.fillStyle = P.steelLo; ctx.fillRect(0.25, -0.155, 0.06, 0.31);
  ctx.beginPath(); ctx.moveTo(0.1, 0.14); ctx.lineTo(-0.1, 0.42); ctx.lineWidth = 0.045; ctx.strokeStyle = P.steelLo; ctx.stroke();
  ctx.beginPath(); ctx.arc(-0.1, 0.42, 0.04, 0, Math.PI * 2); ctx.fillStyle = P.red; ctx.fill();
  ctx.restore();
  // 转台
  ctx.beginPath(); ctx.arc(rx, top, Math.max(4, 0.18 * k), 0, Math.PI * 2); ctx.fillStyle = P.steelLo; ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = P.dark; ctx.stroke();
  ctx.beginPath(); ctx.arc(rx, top, Math.max(1.5, 0.06 * k), 0, Math.PI * 2); ctx.fillStyle = P.steelHi; ctx.fill();
}

// 坡（称重台前上台子的斜坡）：静态的混凝土三角，世界坐标在 polys 里（x = y = 0）
function ramp(ctx, p, c, P) {
  const wps = worldPolys(p);
  concreteFill(ctx, c, P, wps);
  for (const pts of wps) {
    let top = 0;
    for (let i = 1; i < pts.length; i++) if (pts[i][1] > pts[top][1]) top = i;
    const a = pts[(top + pts.length - 1) % pts.length], b = pts[top];
    ctx.beginPath(); ctx.moveTo(c.sx(a[0]), c.sy(a[1])); ctx.lineTo(c.sx(b[0]), c.sy(b[1]));
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(230,236,244,0.85)'; ctx.stroke();
  }
}
// 格栅：一排钢条（水滴漏得下去，轮子压不进去），世界坐标
function grate(ctx, p, c, P) {
  for (const pts of worldPolys(p)) {
    wpoly(ctx, c, pts); ctx.fillStyle = P.steelLo; ctx.fill();
    const b = bb([pts]);
    ctx.fillStyle = P.steelHi; ctx.fillRect(c.sx(b.x0), c.sy(b.y1), Math.max(1, b.w * c.k), Math.max(1, 0.03 * c.k));
  }
}

// 不认识的类型：钢板，描边
function generic(ctx, p, c, P) {
  enter(ctx, p, c);
  for (const pts of p.polys) { poly(ctx, pts); ctx.fillStyle = P.steel; ctx.fill(); outline(ctx, pts, c, P); }
  ctx.restore();
}

const DRAW = { crate, seesaw, weighbridge, gate, ramp, plank, pontoon, boom, dock, springpad, pendulum, elevator, drawbridge, grate, tank, dumpramp, cannon };

function drawProp(ctx, p, cam) {
  const P = palette(cam.theme || 'c1');
  ctx.save();
  (DRAW[p.type] || generic)(ctx, p, cam, P);
  ctx.restore();
}
module.exports = { drawProp, TYPES: Object.keys(DRAW) };
