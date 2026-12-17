// 画粒子水（LiquidFun 的水粒子：水池、雨、车接到的水、水炮的水柱都是它）：试车场测试水槽的水，干净、微青、半透明，看得到车的吃水。
//   drawWater(ctx, cam, pos, count, radius, opt)
//     cam：{ sx, sy, k }——世界坐标 → 屏幕坐标、每米多少像素
//     pos：Float32Array [x0, y0, x1, y1, ...]（米，y 向上），前 count 个粒子；radius 粒子半径（米，0.15～0.2）
//     opt：{ rect 要画的屏幕范围 {x, y, w, h}（必须给），createCanvas(w, h) 离屏画布工厂（不给就用朴素画法），
//            theme 主题键（颜色取 world.json themes.*.water），vel 速度 Float32Array（同 pos 排列，给了单独的水滴画成短水丝），
//            time 秒（闪光用），scale 离屏画布每逻辑像素几个像素（默认 0.5），
//            clip(ctx) 在屏幕上建一条裁剪路径（world-view 用它把水裁在地面以上，粒子的圆不会渗进混凝土），
//            caustics 水下光纹的图（可选）、causticsRes 它的分辨率倍数 }
// 做法（不用 ctx.filter，不读像素）：
//   1. 粒子按 2r 的格子分桶，找邻居：邻居不超过 1 个的（或者跑得快、邻居不超过 2 个的）是飞散的水滴，
//      单独画成细水丝（顺着速度；没给速度就是小水珠）；水团里头顶上没有邻居的是“水面粒子”；
//   2. 其余粒子每个盖一个半径 1.4r 的白色圆点贴图到半分辨率的离屏画布上 —— 重叠的圆并成一整块水（遮罩 M）；
//      （不用一条几百个圆的路径一次 fill：重叠子路径的填充非常慢，Skia 上 800 个圆要 35 ms，盖贴图 1.3 ms）
//   3. 上色：遮罩先填浅色（水面色），再叠几层往下错开的“深水色遮罩” —— 某点上方 d 米还是水，就是在水下 d 米，越深越暗。
//      深水色只叠在“宽的水”上（左边或右边 WIDE 米处也是水：水池、水槽），细的水柱、水冠、小水团不往深里暗，反而提亮一点；
//      最后用遮罩裁一遍（destination-in），水面下垫一条淡的亮带（亮色遮罩减去往下错开 GLOW 米的遮罩）；
//   4. 整张贴回屏幕（双线性放大，顺带把圆点拼出的波浪边抹平）；
//   5. 水面亮线在屏幕上按全分辨率画：水面粒子按 x 排好，相邻的连成链，过链上各点画一条平滑曲线；再挑几个粒子闪反光。
// 离屏画布 4 张（半分辨率），每帧十来次整张 drawImage，加上每个粒子一次小贴图；粒子 1500 个以内。
let MAN = null;
try { MAN = require('../../assets/world/world.json'); } catch (e) { MAN = null; }

const FALLBACK = { top: 'rgba(92,156,176,0.30)', bottom: 'rgba(10,36,50,0.84)', line: 'rgba(226,242,248,0.95)', glint: 'rgba(255,255,255,0.5)' };
const BLOB = 1.4;               // 粒子画成多大的圆（× 半径）
const DEPTH = [0.2, 0.45, 0.75, 1.1, 1.6];   // 往下错开几次（米），每次叠一层深水色（层多一点，水深的明暗才不分档）
const STEP_A = 0.2;             // 每层深水色的不透明度
const WIDE = 0.45;              // 左边或右边这么远处也是水，才算“宽的水”，才往深里暗（米）
const THIN_A = 0.32;            // 细的水提亮多少
const GLOW = 0.22;              // 水面下一条淡淡的亮带有多宽（米）
const SCALE = 0.5;              // 离屏画布默认每逻辑像素几个像素
const NB = 2048;                // 格子桶数

const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
// 'rgba(r,g,b,a)' → 不透明的 'rgb(r,g,b)'
function opaque(c) {
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (!m) return c;
  const v = m[1].split(',').map(Number);
  return 'rgb(' + v[0] + ',' + v[1] + ',' + v[2] + ')';
}
const COLORS = {};
function colors(key) {
  if (COLORS[key]) return COLORS[key];
  const w = (MAN && MAN.themes[key] && MAN.themes[key].water) || FALLBACK;
  return (COLORS[key] = { top: w.top, deep: opaque(w.bottom), line: w.line, glint: w.glint, drop: opaque(w.line) });
}

// 邻居表（每帧重用）
const head = new Int32Array(NB);
let next = new Int32Array(0), flag = new Uint8Array(0), surf = new Int32Array(0);
const cellKey = (cx, cy) => (((cx * 73856093) ^ (cy * 19349663)) >>> 0) & (NB - 1);

// 离屏画布（4 张，尺寸变了才重建）
const buf = { c: null, w: 0, h: 0, make: null };
function buffers(make, w, h) {
  if (!buf.c || buf.w !== w || buf.h !== h || buf.make !== make) {
    buf.c = [0, 1, 2, 3].map(() => { const c = make(w, h); c.width = w; c.height = h; return c; });
    buf.w = w; buf.h = h; buf.make = make;
  }
  return buf.c;
}
// 白色圆点贴图（半径 R 像素），按半径缓存
const dots = {};
function disc(make, R) {
  const key = Math.round(R * 2);
  if (dots[key] && dots[key].make === make) return dots[key].c;
  const D = Math.ceil(R) + 1, c = make(D * 2, D * 2), x = c.getContext('2d');
  c.width = D * 2; c.height = D * 2;
  x.fillStyle = '#fff'; x.beginPath(); x.arc(D, D, R, 0, Math.PI * 2); x.fill();
  dots[key] = { c, make };
  return c;
}
// 离屏画布上：把 src 整张画进来（op 合成方式，dx/dy 错开像素，a 不透明度）
function put(c, src, op, dx, dy, a) {
  c.globalCompositeOperation = op; c.globalAlpha = a == null ? 1 : a;
  c.drawImage(src, dx || 0, dy || 0);
  c.globalAlpha = 1;
}
// 离屏画布：清空、盖上遮罩、整张染成 color
function tinted(c, M, W, H, color) {
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, W, H);
  c.drawImage(M, 0, 0);
  c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, W, H);
}

function drawWater(ctx, cam, pos, count, radius, opt) {
  opt = opt || {};
  const rect = opt.rect, k = cam.k, r = radius, C = colors(opt.theme || 'c1'), t = opt.time || 0, vel = opt.vel;
  if (!count || !rect) return;
  // 1. 只看屏幕里的（外扩一个圆），分桶，找邻居
  const R = BLOB * r * k, x0 = rect.x - R, x1 = rect.x + rect.w + R, y0 = rect.y - R, y1 = rect.y + rect.h + R;
  if (next.length < count) { next = new Int32Array(count * 2); flag = new Uint8Array(count * 2); surf = new Int32Array(count * 2); }
  head.fill(-1);
  const cs = 2 * r;
  for (let i = 0; i < count; i++) {
    const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]);
    flag[i] = X < x0 || X > x1 || Y < y0 || Y > y1 ? 0 : 1;
    if (!flag[i]) continue;
    const key = cellKey(Math.floor(pos[2 * i] / cs), Math.floor(pos[2 * i + 1] / cs));
    next[i] = head[key]; head[key] = i;
  }
  // flag：0 看不见，1 水团里，2 单独的水滴；水团里头顶上没有邻居的记为水面（+4）
  const near2 = (2.6 * r) * (2.6 * r);
  let ns = 0;
  for (let i = 0; i < count; i++) {
    if (!flag[i]) continue;
    const px = pos[2 * i], py = pos[2 * i + 1], cx = Math.floor(px / cs), cy = Math.floor(py / cs);
    let n = 0, above = false;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (let j = head[cellKey(cx + dx, cy + dy)]; j >= 0; j = next[j]) {
        if (j === i) continue;
        const ex = pos[2 * j] - px, ey = pos[2 * j + 1] - py;
        if (ex * ex + ey * ey > near2) continue;
        n++;
        if (ey > 0.6 * r && Math.abs(ex) < 1.3 * r) above = true;
      }
    }
    const fast = vel && vel[2 * i] * vel[2 * i] + vel[2 * i + 1] * vel[2 * i + 1] > 6;
    if (n <= 1 || (fast && n <= 2)) flag[i] = 2;
    else if (above) flag[i] = 1;
    else { flag[i] = 5; surf[ns++] = i; }
  }

  ctx.save();
  if (opt.clip) opt.clip(ctx);
  // 2～4. 水团
  const make = opt.createCanvas;
  if (make) {
    const s = opt.scale || SCALE, W = Math.max(1, Math.ceil(rect.w * s)), H = Math.max(1, Math.ceil(rect.h * s));
    const [M, Cc, Hc, Wc] = buffers(make, W, H), m = M.getContext('2d'), c = Cc.getContext('2d'), h = Hc.getContext('2d'), w = Wc.getContext('2d');
    const ox = rect.x, oy = rect.y;
    m.globalCompositeOperation = 'source-over'; m.globalAlpha = 1;
    m.clearRect(0, 0, W, H);
    // 每个粒子盖一个白色圆点贴图（重叠自然并成一块）
    const dot = disc(make, R * s), D = dot.width / 2;
    let any = false;
    for (let i = 0; i < count; i++) {
      if (!(flag[i] & 1)) continue;
      m.drawImage(dot, Math.round((cam.sx(pos[2 * i]) - ox) * s - D), Math.round((cam.sy(pos[2 * i + 1]) - oy) * s - D));
      any = true;
    }
    if (any) {
      // 宽的水（遮罩 Wc）：左边或者右边 WIDE 米处也是水的地方（水池、水槽里；细水柱、水冠、小水团都不算）
      const wd = Math.round(WIDE * k * s);
      w.globalCompositeOperation = 'source-over'; w.clearRect(0, 0, W, H);
      put(w, M, 'source-over', wd, 0); put(w, M, 'source-over', -wd, 0); put(w, M, 'destination-in');
      // 底色：水面色；细的水再提亮一点（像带气泡的白水），不然在天空前面几乎看不见
      tinted(c, M, W, H, C.top);
      tinted(h, M, W, H, C.line);
      put(h, Wc, 'destination-out');
      put(c, Hc, 'source-over', 0, 0, THIN_A);
      // 深水色：宽的水往下错开叠几层
      tinted(h, Wc, W, H, C.deep);
      for (const d of DEPTH) put(c, Hc, 'source-over', 0, Math.round(d * k * s), STEP_A);
      // 水下光纹（锚在世界里，慢慢往右流）
      if (opt.caustics) {
        const im = opt.caustics, cr = opt.causticsRes || 1, tw = im.width / cr * (k / 37.5) * s, th = im.height / cr * (k / 37.5) * s;
        c.globalCompositeOperation = 'source-atop'; c.globalAlpha = 0.18;
        const gy = th * 1.7, ph = (((cam.sx(0) - ox) * s + t * 8 * s) % tw + tw) % tw, py = (((cam.sy(0) - oy) * s) % gy + gy) % gy;
        for (let y = py - gy; y < H; y += gy) for (let x = ph - tw; x < W; x += tw) c.drawImage(im, x, y, tw, th);
        c.globalAlpha = 1;
      }
      put(c, M, 'destination-in');
      // 水面下的淡亮带
      tinted(h, M, W, H, C.line);
      put(h, M, 'destination-out', 0, Math.max(2, Math.round(GLOW * k * s)));
      put(c, Hc, 'source-atop', 0, 0, 0.18);
      c.globalCompositeOperation = 'source-over';
      ctx.drawImage(Cc, 0, 0, W, H, rect.x, rect.y, rect.w, rect.h);
    }
  } else {
    // 朴素：一条路径填一次（同向的圆按非零规则并成一块），没有水深；粒子多时很慢，只在没有离屏画布时用
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      if (!(flag[i] & 1)) continue;
      const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]);
      ctx.moveTo(X + R, Y); ctx.arc(X, Y, R, 0, Math.PI * 2);
    }
    ctx.fillStyle = C.top; ctx.fill();
  }
  // 5. 水面亮线：水面粒子按 x 排好，挨着的（横向 2.6r 内、高低 2r 内）连成一条链，过链上各点画平滑曲线
  const S = Array.prototype.slice.call(surf.subarray(0, ns)).sort((a, b) => pos[2 * a] - pos[2 * b]);
  const chains = [];
  for (const i of S) {
    const px = pos[2 * i], py = pos[2 * i + 1];
    let best = null, bd = Infinity;
    for (const ch of chains) {
      const j = ch[ch.length - 1], dx = px - pos[2 * j], dy = Math.abs(py - pos[2 * j + 1]);
      if (ch.done) continue;
      if (dx > 2.6 * r) { ch.done = true; continue; }
      if (dy < 2 * r && dx + dy < bd) { bd = dx + dy; best = ch; }
    }
    if (best) best.push(i); else chains.push([i]);
  }
  const lift = R * 0.9;
  ctx.beginPath();
  const SX = [], SY = [];
  for (const ch of chains) {
    const n = ch.length;
    if (n === 1) { const X = cam.sx(pos[2 * ch[0]]), Y = cam.sy(pos[2 * ch[0] + 1]) - lift; ctx.moveTo(X - R * 0.5, Y + R * 0.12); ctx.quadraticCurveTo(X, Y - R * 0.1, X + R * 0.5, Y + R * 0.12); continue; }
    // 粒子一直在抖：高度先按 1-2-1 平滑一下，线才不毛
    for (let a = 0; a < n; a++) { SX[a] = cam.sx(pos[2 * ch[a]]); SY[a] = cam.sy(pos[2 * ch[a] + 1]) - lift; }
    for (let a = 0; a < n; a++) SY[n + a] = (SY[Math.max(0, a - 1)] + 2 * SY[a] + SY[Math.min(n - 1, a + 1)]) / 4;
    ctx.moveTo(SX[0] - R * 0.4, SY[n] + R * 0.08);
    ctx.lineTo(SX[0], SY[n]);
    for (let a = 1; a < n - 1; a++) ctx.quadraticCurveTo(SX[a], SY[n + a], (SX[a] + SX[a + 1]) / 2, (SY[n + a] + SY[n + a + 1]) / 2);
    ctx.lineTo(SX[n - 1], SY[2 * n - 1]); ctx.lineTo(SX[n - 1] + R * 0.4, SY[2 * n - 1] + R * 0.08);
  }
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.strokeStyle = C.line;
  ctx.globalAlpha = 0.22; ctx.lineWidth = 3.5; ctx.stroke();
  ctx.globalAlpha = 1; ctx.lineWidth = 1.3; ctx.stroke();
  // 水面反光：按位置和时间挑几个水面粒子闪一下
  ctx.fillStyle = C.glint;
  const tk = Math.floor(t * 2.5);
  for (let n = 0; n < ns; n++) {
    const i = surf[n], px = pos[2 * i], gx = Math.round(px / (3 * r));
    if (hash(gx, tk) > 0.08) continue;
    const L = (0.2 + 0.25 * hash(gx, 7)) * k;
    ctx.globalAlpha = Math.sin((t * 2.5 - tk) * Math.PI);
    ctx.fillRect(cam.sx(px) - L / 2, cam.sy(pos[2 * i + 1]) - lift + 2, L, 1.5);
  }
  ctx.globalAlpha = 1;
  // 单独的水滴：有速度画成顺着速度的细水丝，没速度画成小水珠
  ctx.strokeStyle = C.drop;
  ctx.lineWidth = Math.max(1, 0.3 * r * k);
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    if (flag[i] !== 2) continue;
    const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]);
    let dx = 0, dy = 0;
    if (vel) { dx = -vel[2 * i] * 0.03 * k; dy = vel[2 * i + 1] * 0.03 * k; }
    const l = Math.hypot(dx, dy), min = 0.6 * r * k;
    if (l < min) { if (l > 0) { dx *= min / l; dy *= min / l; } else dy = -min; }
    ctx.moveTo(X, Y); ctx.lineTo(X + dx, Y + dy);
  }
  ctx.stroke();
  ctx.globalAlpha = 1; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  ctx.restore();
}

module.exports = { drawWater };
