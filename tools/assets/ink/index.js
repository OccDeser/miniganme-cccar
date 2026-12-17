// 生成水墨素材用的小工具（只在 tools/ 里用，可以很费：逐像素噪声、ctx.filter 模糊都行）。
//   rng(seed)                     可复现的随机数
//   noise(seed, g)                可平铺的值噪声，周期 g 格：f(x, y)，x、y 以格为单位
//   fbm(seed, base, oct)          可平铺的分形噪声：f(u, v)，u、v 在 0–1 之间循环
//   line(points, n, closed)       过控制点的平滑曲线，按弧长取 n 个点：[{x, y, nx, ny, t}]
//   brush(ctx, pts, opt)          毛笔笔触：有洇边、笔丝纹理、收笔飞白
//   blur(canvas, r)               模糊后的副本
//   roughen(canvas, opt)          把边缘蚀得残破（印章、墨块）
//   tint(canvas, color)           保留透明度，整体换成一种颜色
const { createCanvas } = require('@napi-rs/canvas');

function rng(seed) {
  let a = (seed | 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noise(seed, g) {
  const r = rng(seed), v = new Float32Array(g * g);
  for (let i = 0; i < v.length; i++) v[i] = r();
  const s = t => t * t * (3 - 2 * t);
  return (x, y) => {
    x = ((x % g) + g) % g; y = ((y % g) + g) % g;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = s(x - x0), fy = s(y - y0);
    const x1 = (x0 + 1) % g, y1 = (y0 + 1) % g;
    const a = v[y0 * g + x0], b = v[y0 * g + x1], c = v[y1 * g + x0], d = v[y1 * g + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

function fbm(seed, base, oct) {
  const ns = [];
  for (let k = 0; k < oct; k++) ns.push([noise(seed + k * 1013, base << k), base << k]);
  return (u, v) => {
    let s = 0, amp = 0.5, tot = 0;
    for (const [f, g] of ns) { s += f(u * g, v * g) * amp; tot += amp; amp *= 0.5; }
    return s / tot;
  };
}

// 一维噪声（沿笔画方向用）
function noise1(seed, g) {
  const f = noise(seed, g);
  return t => f(t * g, 0.5);
}

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

function line(points, n, closed) {
  const P = points.slice();
  const dense = [];
  const m = P.length;
  const get = i => (closed ? P[((i % m) + m) % m] : P[Math.max(0, Math.min(m - 1, i))]);
  const segs = closed ? m : m - 1;
  for (let i = 0; i < segs; i++) {
    const a = get(i - 1), b = get(i), c = get(i + 1), d = get(i + 2);
    for (let k = 0; k < 24; k++) {
      const t = k / 24;
      dense.push([catmull(a[0], b[0], c[0], d[0], t), catmull(a[1], b[1], c[1], d[1], t)]);
    }
  }
  dense.push(closed ? dense[0].slice() : P[m - 1].slice());
  const L = [0];
  for (let i = 1; i < dense.length; i++) L.push(L[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const total = L[L.length - 1] || 1, out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = total * i / (n - 1);
    while (j < L.length - 2 && L[j + 1] < s) j++;
    const f = (s - L[j]) / ((L[j + 1] - L[j]) || 1);
    out.push({ x: dense[j][0] + (dense[j + 1][0] - dense[j][0]) * f, y: dense[j][1] + (dense[j + 1][1] - dense[j][1]) * f, t: i / (n - 1) });
  }
  for (let i = 0; i < n; i++) {
    const a = out[Math.max(0, i - 1)], b = out[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    out[i].nx = -dy / l; out[i].ny = dx / l; out[i].dx = dx / l; out[i].dy = dy / l;
  }
  out.length_ = total;
  return out;
}

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// 毛笔笔触。pts 来自 line()。opt：
//   w        笔宽（数或 t => 数）
//   color    颜色（默认墨色）
//   seed
//   head     起笔圆头的鼓起程度（0–1，默认 0.15）
//   tail     收笔：'dry' 飞白散开（默认）| 'point' 出锋尖 | 'round' 圆收
//   dry      飞白从哪里开始（0–1，默认 0.78），越小飞白越长
//   streak   笔丝纹理的深浅（0–1，默认 0.35）
//   rough    边缘毛糙程度（相对笔宽，默认 0.06）
//   bleed    洇边（0–1，默认 0.35）
function brush(ctx, pts, opt) {
  opt = opt || {};
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const seed = opt.seed || 7, r = rng(seed);
  const wf = typeof opt.w === 'function' ? opt.w : (() => opt.w || 10);
  const tail = opt.tail || 'dry', dry = opt.dry == null ? 0.78 : opt.dry;
  const head = opt.head == null ? 0.15 : opt.head, rough = opt.rough == null ? 0.06 : opt.rough;
  const streak = opt.streak == null ? 0.35 : opt.streak, bleed = opt.bleed == null ? 0.35 : opt.bleed;
  const n = pts.length;
  const edgeA = noise1(seed + 1, 6), edgeB = noise1(seed + 2, 6), fineA = noise1(seed + 3, 48), fineB = noise1(seed + 4, 48);
  const width = t => {
    let w = wf(t);
    if (head) w *= 1 + head * Math.exp(-Math.pow(t / 0.06, 2));
    const tin = smooth(0, 0.03, t);
    w *= (opt.tipIn == null ? 0.88 : opt.tipIn) + (1 - (opt.tipIn == null ? 0.88 : opt.tipIn)) * tin;
    if (tail === 'point') w *= 0.06 + 0.94 * (1 - smooth(dry, 1, t));
    else if (tail === 'round') w *= 1 - 0.3 * smooth(0.85, 1, t);
    else w *= 1 - 0.22 * smooth(dry, 1, t);
    return w;
  };
  // 1. 笔身轮廓
  const layer = createCanvas(W, H), c = layer.getContext('2d');
  const left = [], right = [];
  const edge = t => {
    const ea = 1 + rough * ((edgeA(t) - 0.5) * 2.2 + (fineA(t) - 0.5) * 0.9);
    const eb = 1 + rough * ((edgeB(t) - 0.5) * 2.2 + (fineB(t) - 0.5) * 0.9);
    return [ea, eb];
  };
  for (const p of pts) {
    const w = width(p.t) / 2, [ea, eb] = edge(p.t);
    left.push([p.x + p.nx * w * ea, p.y + p.ny * w * ea]);
    right.push([p.x - p.nx * w * eb, p.y - p.ny * w * eb]);
  }
  // 端头：半个椭圆，k 是沿笔画方向的长短（起笔圆钝，飞白收笔几乎是平的）
  const cap = (p, w, ea, eb, dir, k) => {
    for (let i = 1; i < 16; i++) {
      const a = (i / 16) * Math.PI, s = Math.sin(a), co = Math.cos(a);
      const side = co * (co > 0 ? ea : eb) * w;
      c.lineTo(p.x + p.nx * side * dir + p.dx * dir * s * w * k, p.y + p.ny * side * dir + p.dy * dir * s * w * k);
    }
  };
  c.fillStyle = '#000';
  c.beginPath();
  left.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  const pe = pts[n - 1], ee = edge(1);
  if (tail !== 'point') cap(pe, width(1) / 2, ee[0], ee[1], 1, tail === 'round' ? 0.9 : 0.3);
  for (let i = right.length - 1; i >= 0; i--) c.lineTo(right[i][0], right[i][1]);
  const p0 = pts[0], e0 = edge(0);
  cap(p0, width(0) / 2, e0[1], e0[0], -1, opt.headK == null ? 0.6 : opt.headK);
  c.closePath();
  c.fill();
  // 2. 笔丝：沿笔画方向擦淡一些细线，收笔处擦成一缕一缕（飞白）
  const K = opt.bristles || 26;
  c.globalCompositeOperation = 'destination-out';
  c.lineCap = 'round';
  for (let k = 0; k < K; k++) {
    const off = (k + r() * 0.8) / K - 0.5;
    const nk = noise1(seed + 100 + k, 10);
    const lw = Math.max(0.6, (wf(0.5) / K) * (0.5 + r() * 1.1));
    const start = dry + (1 - dry) * Math.pow(r(), 1.4) * 0.9;   // 这根笔丝从哪里开始断
    const isGap = tail === 'dry' && r() < 0.55;
    const end = 0.9 + r() * 0.1;   // 飞白收笔：每根笔丝在不同的地方断开
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i], t = b.t;
      let alpha = streak * Math.max(0, nk(t) - 0.35) * 1.4;
      if (isGap) alpha = Math.max(alpha, smooth(start, start + 0.06, t));
      if (tail === 'dry' && t > end && k % 2) alpha = 1;
      if (alpha < 0.02) continue;
      const wa = width(a.t) / 2, wb = width(t) / 2;
      c.globalAlpha = clamp01(alpha);
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(a.x + a.nx * off * 2 * wa * 0.98, a.y + a.ny * off * 2 * wa * 0.98);
      c.lineTo(b.x + b.nx * off * 2 * wb * 0.98, b.y + b.ny * off * 2 * wb * 0.98);
      c.stroke();
    }
    if (tail === 'dry' && k % 2) {
      // 端头也擦掉，让笔丝长短不齐
      const b = pts[n - 1], wb = width(1) / 2, x0 = b.x + b.nx * off * 2 * wb, y0 = b.y + b.ny * off * 2 * wb;
      c.globalAlpha = 1; c.lineWidth = lw * 1.4;
      c.beginPath(); c.moveTo(x0 - b.dx * wb * 0.3, y0 - b.dy * wb * 0.3); c.lineTo(x0 + b.dx * wb, y0 + b.dy * wb); c.stroke();
    }
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  // 3. 墨色深浅：沿笔画略有变化
  const tone = noise1(seed + 9, 5);
  c.globalCompositeOperation = 'destination-out';
  for (let i = 1; i < n; i += 2) {
    const p = pts[i], a = 0.12 * (opt.tone == null ? 1 : opt.tone) * Math.max(0, tone(p.t) - 0.4);
    if (a < 0.01) continue;
    c.globalAlpha = a;
    c.fillStyle = '#000';
    c.beginPath(); c.arc(p.x, p.y, width(p.t) * 0.55, 0, Math.PI * 2); c.fill();
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  // 4. 上色、洇边
  const colored = tint(layer, opt.color || '#1b1916');
  if (bleed > 0) {
    ctx.save();
    ctx.globalAlpha = (opt.alpha == null ? 1 : opt.alpha) * bleed * 0.55;
    ctx.filter = 'blur(' + Math.max(0.6, wf(0.5) * 0.05).toFixed(2) + 'px)';
    ctx.drawImage(colored, 0, 0);
    ctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = opt.alpha == null ? 1 : opt.alpha;
  ctx.filter = 'blur(0.45px)';
  ctx.drawImage(colored, 0, 0);
  ctx.restore();
  return layer;
}

function blur(src, r) {
  const c = createCanvas(src.width, src.height), x = c.getContext('2d');
  x.filter = 'blur(' + r + 'px)';
  x.drawImage(src, 0, 0);
  return c;
}

function tint(src, color) {
  const c = createCanvas(src.width, src.height), x = c.getContext('2d');
  x.drawImage(src, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

// 把图的边缘蚀得残破：边缘附近（模糊后透明度不高的地方）按噪声去掉一些，内部加一点斑驳
//   opt.edge 蚀边宽度（像素），opt.amount 0–1，opt.pits 内部斑点多少，opt.seed
function roughen(src, opt) {
  opt = opt || {};
  const W = src.width, H = src.height, seed = opt.seed || 3;
  const soft = blur(src, opt.edge || 4);
  const a = src.getContext('2d').getImageData(0, 0, W, H);
  const b = soft.getContext('2d').getImageData(0, 0, W, H).data;
  const nA = fbm(seed, 6, 4), nB = fbm(seed + 7, 24, 3), nC = fbm(seed + 11, 64, 2);
  const amount = opt.amount == null ? 0.5 : opt.amount, pits = opt.pits == null ? 0.25 : opt.pits;
  const d = a.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (!d[i + 3]) continue;
      const u = x / W, v = y / H;
      const edge = 1 - b[i + 3] / 255;   // 越靠边越大
      const nz = nA(u, v) * 0.5 + nB(u, v) * 0.35 + nC(u, v) * 0.15;
      let keep = 1;
      if (edge > 0.02) keep = smooth(0.0, 0.18, nz - edge * amount * 1.6 + 0.12 - amount * 0.12);
      const pit = nC(u * 1.7 + 0.3, v * 1.7) * 0.6 + nB(v, u) * 0.4;
      if (pits > 0) keep *= 1 - pits * smooth(0.62, 0.72, pit);
      d[i + 3] = Math.round(d[i + 3] * keep);
    }
  }
  const out = createCanvas(W, H);
  out.getContext('2d').putImageData(a, 0, 0);
  return out;
}

module.exports = { rng, noise, noise1, fbm, line, brush, blur, tint, roughen, smooth, clamp01 };
