// 合成的“一笔画”零件，给材质展示图和性能测试用：圆、方、三角、星、心、U 形杯、之字、螺旋、8 字、对勾、S 形……
// 加上手抖（低频的走形 + 一点高频抖动），按 0.06 米重采样成首尾相接的短段，拼成和 shape.js 一样格式的 shape
// （segs [x0,y0,x1,y1] 米、y 向上，th 半宽，bbox，role，axleY）。游戏里这一步由 shape.js 的 fromStroke 做，这里只是测试替身。
//   const { SHAPES, make } = require('./hand-strokes.js');
//   make('star', 'body', { seed: 3, shake: 1, th: 0.15 })
const C = require('../js/core/config.js');

const TAU = Math.PI * 2;
const ring = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
// 折线按顶点插密（每条边 m 个点）
const poly = (P, m) => {
  const out = [];
  for (let i = 1; i < P.length; i++) for (let j = 0; j < m; j++) { const t = j / m; out.push([P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t]); }
  out.push(P[P.length - 1].slice());
  return out;
};

// 单位大小的点列（y 向上），按手指画的顺序
const SHAPES = {
  circle: () => ring(80, t => [Math.cos(-TAU * t + 1.9), Math.sin(-TAU * t + 1.9)]),
  square: () => poly([[-1, 1], [1, 1], [1, -1], [-1, -1], [-1, 1]], 14),
  triangle: () => poly([[0, 1], [0.95, -0.7], [-0.95, -0.7], [0, 1]], 16),
  star: () => poly(Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 2 - i * TAU * 2 / 5; return [Math.cos(a), Math.sin(a)]; }), 12),
  heart: () => ring(90, t => { const a = TAU * t; return [16 * Math.pow(Math.sin(a), 3) / 16, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16]; }),
  cup: () => poly([[-1, 1], [-0.85, -0.8], [0.85, -0.8], [1, 1]], 14),
  ucurve: () => ring(60, t => [Math.cos(Math.PI + Math.PI * t), -Math.sin(Math.PI * t) * 1.1 + 0.4]).map(p => [p[0], p[1]]),
  zigzag: () => poly([[-1, 0.6], [-0.5, -0.6], [0, 0.6], [0.5, -0.6], [1, 0.6]], 10),
  spiral: () => ring(110, t => { const a = t * TAU * 2.4, r = 0.15 + 0.85 * t; return [Math.cos(a) * r, Math.sin(a) * r]; }),
  eight: () => ring(110, t => { const a = TAU * t; return [Math.sin(a) * 0.7, Math.sin(a) * Math.cos(a) * 1.1]; }).map(p => [p[1], p[0] * 1.3]),
  check: () => poly([[-1, 0.1], [-0.35, -0.7], [1, 0.9]], 14),
  scurve: () => ring(70, t => [Math.sin((t - 0.5) * TAU * 0.9) * 0.8, 1 - 2 * t]),
  line: () => poly([[-1, -0.15], [1, 0.15]], 30),
  lshape: () => poly([[-0.8, 1], [-0.8, -0.8], [0.9, -0.8]], 16),
  wave: () => ring(80, t => [-1 + 2 * t, Math.sin(t * TAU * 1.5) * 0.45]),
  hook: () => poly([[0.4, 1], [0.4, -0.5]], 16).concat(ring(30, t => [0.4 - 0.45 + Math.cos(Math.PI * t) * 0.45, -0.5 - Math.sin(Math.PI * t) * 0.45]).slice(1)),
  bolt: () => poly([[0.3, 1], [-0.6, 0], [0.5, 0], [-0.3, -1]], 12),
  arch: () => ring(50, t => [Math.cos(Math.PI * t), Math.sin(Math.PI * t) * 0.9 - 0.4]),
};
const NAMES = Object.keys(SHAPES);

function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
// 手抖：沿弧长的低频走形（几个正弦叠加）+ 一点高频抖动；shake 0 是标准形
function jitter(P, shake, seed) {
  if (!shake) return P;
  const r = rng(seed), waves = [];
  for (let i = 0; i < 4; i++) waves.push({ f: 0.6 + r() * 2.2, p: r() * TAU, ax: (r() - 0.5) * 0.09, ay: (r() - 0.5) * 0.09 });
  let s = 0;
  return P.map((p, i) => {
    if (i) s += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]);
    let dx = 0, dy = 0;
    for (const w of waves) { dx += w.ax * Math.sin(s * w.f + w.p); dy += w.ay * Math.cos(s * w.f * 1.3 + w.p); }
    return [p[0] + (dx + (r() - 0.5) * 0.012) * shake, p[1] + (dy + (r() - 0.5) * 0.012) * shake];
  });
}
// 按弧长每 step 重采样
function resample(P, step) {
  const out = [P[0].slice()];
  let carry = 0;
  for (let i = 1; i < P.length; i++) {
    const a = P[i - 1], b = P[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = step - carry;
    while (t <= L) { out.push([a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L]); t += step; }
    carry = L - (t - step);
  }
  const l = P[P.length - 1], q = out[out.length - 1];
  if (Math.hypot(l[0] - q[0], l[1] - q[1]) > step * 0.3) out.push(l.slice()); else out[out.length - 1] = l.slice();
  return out;
}

// 点列（任意单位，y 向上）→ shape。轮子：最远的点到外框中心 = 轮半径；车身：长边 = 车身尺寸
function fromPoints(P, role, opt) {
  opt = opt || {};
  const wheel = role === 'wheel';
  const th = opt.th || (wheel ? C.WHEEL_HALF_THICK : C.BODY_HALF_THICK) * C.THICK_MAX;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of P) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let sc;
  if (wheel) { let m = 0; for (const [x, y] of P) m = Math.max(m, Math.hypot(x - cx, y - cy)); sc = C.WHEEL_RADIUS / (m || 1); }
  else sc = C.BODY_SIZE / (Math.max(x1 - x0, y1 - y0) || 1);
  const pts = resample(P.map(([x, y]) => [(x - cx) * sc, (y - cy) * sc]), opt.step || 0.06);
  const segs = [];
  for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]);
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const s of segs) { bx0 = Math.min(bx0, s[0], s[2]); bx1 = Math.max(bx1, s[0], s[2]); by0 = Math.min(by0, s[1], s[3]); by1 = Math.max(by1, s[1], s[3]); }
  return {
    char: null, role, th, segs, strokes: [pts],
    bbox: { x0: bx0 - th, y0: by0 - th, x1: bx1 + th, y1: by1 + th },
    axleY: wheel ? 0 : by0,
  };
}

// name：SHAPES 里的名字；opt.shake 手抖幅度（默认 1）、opt.seed、opt.th、opt.step
function make(name, role, opt) {
  opt = opt || {};
  const P = jitter(SHAPES[name](), opt.shake == null ? 1 : opt.shake, opt.seed || (NAMES.indexOf(name) + 1) * 7 + (role === 'wheel' ? 3 : 0));
  const s = fromPoints(P, role, opt);
  s.name = name;
  return s;
}

module.exports = { SHAPES, NAMES, make, fromPoints, resample, jitter };
