// 把一个字变成物理形状。只看字形：
//   segs   每一笔拆成的直线段（碰撞体）
//   cells  把字框切成小格：实心（笔画）、封闭（被笔画围住，水进不去）、凹槽（开口朝上，能盛水）
// 浮力、接雨、重心都从这些数据算，和字的意思无关。
const glyphs = require('./glyphs.js');
const C = require('./config.js');

// 道格拉斯-普克简化
function simplify(p, eps) {
  if (p.length < 3) return p;
  const a = p[0], b = p[p.length - 1];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
  let m = 0, k = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / L;
    if (d > m) { m = d; k = i; }
  }
  if (m <= eps) return [a, b];
  return simplify(p.slice(0, k + 1), eps).slice(0, -1).concat(simplify(p.slice(k), eps));
}

function distToSeg(x, y, s) {
  const dx = s[2] - s[0], dy = s[3] - s[1];
  const l = dx * dx + dy * dy || 1e-9;
  let t = ((x - s[0]) * dx + (y - s[1]) * dy) / l;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy);
}

// 在网格上分类：0 空、1 实心、2 封闭、3 凹槽（能接雨的积水区）
// segs 已在局部坐标（y 向上）；返回网格信息
function classify(segs, th, cs, x0, y0, nx, ny) {
  const kind = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + (i + 0.5) * cs, y = y0 + (j + 0.5) * cs;
    for (const s of segs) if (distToSeg(x, y, s) < th) { kind[j * nx + i] = 1; break; }
  }
  // 优先泛洪：从四条边进水，水位 = 路径上最高点（j 越大越高）。
  // 外面够不到的空格 = 封闭；水位高于自身的空格 = 凹槽候选
  const level = new Int16Array(nx * ny).fill(-1);
  const buckets = Array.from({ length: ny }, () => []);
  const push = (k, h) => { if (level[k] < 0 && kind[k] === 0) { level[k] = h; buckets[h].push(k); } };
  for (let j = 0; j < ny; j++) { push(j * nx, j); push(j * nx + nx - 1, j); }
  for (let i = 0; i < nx; i++) { push(i, 0); push((ny - 1) * nx + i, ny - 1); }
  for (let h = 0; h < ny; h++) {
    const b = buckets[h];
    while (b.length) {
      const k = b.pop(), j = (k / nx) | 0, i = k % nx;
      if (i > 0) push(k - 1, Math.max(h, j));
      if (i < nx - 1) push(k + 1, Math.max(h, j));
      if (j > 0) push(k - nx, Math.max(h, j - 1));
      if (j < ny - 1) push(k + nx, Math.max(h, j + 1));
    }
  }
  // 能直接淋到雨的格子（上方没有笔画）
  const sky = new Uint8Array(nx * ny);
  for (let i = 0; i < nx; i++) for (let j = ny - 1; j >= 0; j--) { if (kind[j * nx + i]) break; sky[j * nx + i] = 1; }
  // 积水格按连通块检查：块里至少有一格能淋到雨才算凹槽
  const wet = k => kind[k] === 0 && level[k] > ((k / nx) | 0);
  const seen = new Uint8Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) {
    if (kind[k] === 0 && level[k] < 0) { kind[k] = 2; continue; }
    if (!wet(k) || seen[k]) continue;
    const stack = [k], comp = [];
    seen[k] = 1;
    let open = false;
    while (stack.length) {
      const u = stack.pop(); comp.push(u);
      if (sky[u]) open = true;
      const j = (u / nx) | 0, i = u % nx;
      for (const v of [i > 0 ? u - 1 : -1, i < nx - 1 ? u + 1 : -1, j > 0 ? u - nx : -1, j < ny - 1 ? u + nx : -1]) {
        if (v >= 0 && !seen[v] && wet(v)) { seen[v] = 1; stack.push(v); }
      }
    }
    if (open) for (const u of comp) kind[u] = 3;
  }
  return kind;
}

function rotateSegs(segs, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return segs.map(([x1, y1, x2, y2]) => [x1 * c - y1 * s, x1 * s + y1 * c, x2 * c - y2 * s, x2 * s + y2 * c]);
}

// 车身倾斜 a 弧度时凹槽能盛多少水（面积）
function cavityAt(segs, th, ext, a) {
  const r = rotateSegs(segs, a), cs = ext / 18, n = Math.ceil((ext * 2) / cs);
  const kind = classify(r, th, cs, -ext, -ext, n, n);
  let c = 0; for (let k = 0; k < kind.length; k++) if (kind[k] === 3) c++;
  return c * cs * cs;
}

const cache = new Map();

// role: 'wheel' 或 'body'
function buildShape(ch, role) {
  const key = ch + role;
  if (cache.has(key)) return cache.get(key);
  const raw = glyphs.strokesOf(ch);
  if (!raw) return null;
  const wheel = role === 'wheel';
  const th = wheel ? C.WHEEL_HALF_THICK : C.BODY_HALF_THICK;

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of raw) for (const [x, y] of s) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let scale;
  if (wheel) {
    // 轮子：最远的笔画点到中心 = 轮半径，所有字一样大
    let m = 0;
    for (const s of raw) for (const [x, y] of s) m = Math.max(m, Math.hypot(x - cx, y - cy));
    scale = C.WHEEL_RADIUS / (m || 1);
  } else {
    // 车身：长边 = 车身尺寸
    scale = C.BODY_SIZE / (Math.max(x1 - x0, y1 - y0) || 1);
  }
  const strokes = raw.map(s => s.map(([x, y]) => [(x - cx) * scale, -(y - cy) * scale]));

  // 拆成线段；太复杂的字逐步放宽简化，控制碰撞体数量
  let segs = [], eps = 0.03;
  for (let tries = 0; tries < 6; tries++) {
    segs = [];
    for (const s of strokes) {
      const r = simplify(s, eps);
      for (let i = 1; i < r.length; i++) {
        if (Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]) > 0.02) segs.push([r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]]);
      }
      if (r.length === 2 && Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]) <= 0.02) segs.push([r[0][0] - 0.03, r[0][1], r[0][0] + 0.03, r[0][1]]); // 点
    }
    if (segs.length <= C.MAX_SEGMENTS) break;
    eps *= 1.6;
  }

  // 网格
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const s of segs) {
    bx0 = Math.min(bx0, s[0], s[2]); bx1 = Math.max(bx1, s[0], s[2]);
    by0 = Math.min(by0, s[1], s[3]); by1 = Math.max(by1, s[1], s[3]);
  }
  bx0 -= th; by0 -= th; bx1 += th; by1 += th;
  const cs = wheel ? C.WHEEL_CELL : C.BODY_CELL;
  const nx = Math.max(1, Math.ceil((bx1 - bx0) / cs) + 2), ny = Math.max(1, Math.ceil((by1 - by0) / cs) + 2);
  const gx0 = bx0 - cs, gy0 = by0 - cs;
  const kind = classify(segs, th, cs, gx0, gy0, nx, ny);

  const cellsX = [], cellsY = [], cellsK = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let k = kind[j * nx + i];
    if (!k) continue;
    if (wheel && k === 3) continue;        // 轮子在转，凹槽存不住水，不算浮力
    cellsX.push(gx0 + (i + 0.5) * cs); cellsY.push(gy0 + (j + 0.5) * cs); cellsK.push(k);
  }
  // 凹槽格按高度从低到高排，雨水从底部往上填
  const cavity = [];
  cellsK.forEach((k, i) => { if (k === 3) cavity.push(i); });
  cavity.sort((a, b) => cellsY[a] - cellsY[b]);

  // 笔画面积和重心（按笔画长度均匀分布质量）
  let area = 0, mx = 0, my = 0;
  for (const s of segs) {
    const l = Math.hypot(s[2] - s[0], s[3] - s[1]) + th * 2;
    area += l * th * 2; mx += l * (s[0] + s[2]) / 2; my += l * (s[1] + s[3]) / 2;
  }
  const lsum = segs.reduce((t, s) => t + Math.hypot(s[2] - s[0], s[3] - s[1]) + th * 2, 0) || 1;

  const shape = {
    char: ch, role, th, strokes, segs,
    bbox: { x0: bx0, y0: by0, x1: bx1, y1: by1 },
    cells: { x: Float32Array.from(cellsX), y: Float32Array.from(cellsY), kind: Uint8Array.from(cellsK), n: cellsK.length },
    cellArea: cs * cs,
    grid: { x0: gx0, y0: gy0, nx, ny, kind },  // 整张网格，给雨滴查格子用
    cell: cs,
    cavity,                                   // 凹槽格序号（低到高）
    cavityArea: cavity.length * cs * cs,
    strokeArea: area,
    centroid: { x: mx / lsum, y: my / lsum },
    capByAngle: null,
  };
  if (!wheel && cavity.length) {
    // 不同倾角下的容量，用于判断洒水
    const ext = Math.max(Math.abs(bx0), Math.abs(bx1), Math.abs(by0), Math.abs(by1)) * 1.05;
    shape.capByAngle = C.CAP_ANGLES.map(d => cavityAt(segs, th, ext, d * Math.PI / 180));
  }
  cache.set(key, shape);
  return shape;
}

// 按当前倾角插值容量
function capacityAt(shape, angle) {
  if (!shape.capByAngle) return 0;
  let d = angle * 180 / Math.PI;
  d = Math.atan2(Math.sin(d * Math.PI / 180), Math.cos(d * Math.PI / 180)) * 180 / Math.PI;
  const A = C.CAP_ANGLES;
  if (d <= A[0] || d >= A[A.length - 1]) return 0;
  for (let i = 1; i < A.length; i++) {
    if (d <= A[i]) {
      const t = (d - A[i - 1]) / (A[i] - A[i - 1]);
      return shape.capByAngle[i - 1] * (1 - t) + shape.capByAngle[i] * t;
    }
  }
  return 0;
}

module.exports = { buildShape, capacityAt };
