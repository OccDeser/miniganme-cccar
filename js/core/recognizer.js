// 手写识别：与笔顺无关。两级比对：
//   1. 粗筛：4×4 格子 × 4 个方向的笔画分布，和全部字比，留最像的若干个
//   2. 细比：均匀取样的点云（带笔画方向），双向最近点距离
// 只做简单算术，iOS 小游戏没有 JIT 也能接受。
const SAMPLE = 48;       // 细比的点数
const COARSE_N = 4;      // 粗筛格子边长
const COARSE_DIM = COARSE_N * COARSE_N * 4;
const SHORTLIST = 160;   // 粗筛后进入细比的字数
const DIR_W = 0.3;       // 方向在点云距离中的权重

function pathLen(s) {
  let d = 0;
  for (let i = 1; i < s.length; i++) d += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
  return d;
}

// 沿折线等距取 n 个点
function resample(s, n) {
  const L = pathLen(s);
  if (s.length === 1 || L === 0) return Array.from({ length: n }, () => [s[0][0], s[0][1]]);
  const step = L / (n - 1), out = [[s[0][0], s[0][1]]];
  let acc = 0, px = s[0][0], py = s[0][1], i = 1;
  while (i < s.length && out.length < n) {
    const qx = s[i][0], qy = s[i][1], d = Math.hypot(qx - px, qy - py);
    if (acc + d >= step && d > 0) {
      const t = (step - acc) / d;
      px += t * (qx - px); py += t * (qy - py);
      out.push([px, py]); acc = 0;
    } else { acc += d; px = qx; py = qy; i++; }
  }
  while (out.length < n) out.push([s[s.length - 1][0], s[s.length - 1][1]]);
  return out;
}

// 归一化到以外接框中心为原点、长边为 1；很扁或很细的字不过度拉伸
function normalize(S) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of S) for (const [x, y] of s) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const w = x1 - x0, h = y1 - y0, m = Math.max(w, h) || 1;
  const sx = Math.max(w, 0.35 * m), sy = Math.max(h, 0.35 * m);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  return S.map(s => s.map(([x, y]) => [(x - cx) / sx, (y - cy) / sy]));
}

// 取样：按笔画长度分配点数；每个点带无向方向 (cos2θ, sin2θ)
function samplePoints(S, total) {
  const lens = S.map(pathLen), tot = lens.reduce((a, b) => a + b, 0) || 1;
  const pts = [];
  S.forEach((s, k) => {
    const n = Math.max(2, Math.round(total * lens[k] / tot));
    const r = resample(s, n);
    for (let i = 0; i < n; i++) {
      const a = r[Math.max(0, i - 1)], b = r[Math.min(n - 1, i + 1)];
      const t = 2 * Math.atan2(b[1] - a[1], b[0] - a[0]);
      pts.push([r[i][0], r[i][1], Math.cos(t), Math.sin(t)]);
    }
  });
  return pts;
}

// 细比用的点云：固定 SAMPLE 个点（多退少补），平铺成 Float32Array
function cloud(N) {
  let pts = samplePoints(N, SAMPLE);
  if (pts.length > SAMPLE) {
    const k = pts.length / SAMPLE;
    pts = Array.from({ length: SAMPLE }, (_, i) => pts[Math.floor(i * k)]);
  }
  while (pts.length < SAMPLE) pts.push(pts[pts.length - 1]);
  const f = new Float32Array(SAMPLE * 4);
  pts.forEach((p, i) => { f[i * 4] = p[0]; f[i * 4 + 1] = p[1]; f[i * 4 + 2] = p[2] * DIR_W; f[i * 4 + 3] = p[3] * DIR_W; });
  return f;
}

// 粗筛特征：点落在 4×4 格子（双线性分摊）和 4 个方向（线性分摊）
function coarse(N) {
  const pts = samplePoints(N, 64), f = new Float32Array(COARSE_DIM);
  for (const [x, y, c, s] of pts) {
    const gx = Math.min(COARSE_N - 1.001, Math.max(0, (x + 0.5) * COARSE_N - 0.5));
    const gy = Math.min(COARSE_N - 1.001, Math.max(0, (y + 0.5) * COARSE_N - 0.5));
    const ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    let a = Math.atan2(s, c) / 2; if (a < 0) a += Math.PI;        // 0..π
    const ga = a / (Math.PI / 4), ia = Math.floor(ga) % 4, fa = ga - Math.floor(ga), ib = (ia + 1) % 4;
    for (const [dx, dy, wxy] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
      const cell = ((iy + dy) * COARSE_N + (ix + dx)) * 4;
      f[cell + ia] += wxy * (1 - fa);
      f[cell + ib] += wxy * fa;
    }
  }
  let sum = 0; for (let i = 0; i < COARSE_DIM; i++) sum += f[i];
  for (let i = 0; i < COARSE_DIM; i++) f[i] /= sum || 1;
  return f;
}

function halfDist(A, B) {
  let s = 0;
  for (let i = 0; i < SAMPLE * 4; i += 4) {
    let m = 1e9;
    const a0 = A[i], a1 = A[i + 1], a2 = A[i + 2], a3 = A[i + 3];
    for (let j = 0; j < SAMPLE * 4; j += 4) {
      const d0 = a0 - B[j], d1 = a1 - B[j + 1], d2 = a2 - B[j + 2], d3 = a3 - B[j + 3];
      const d = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
      if (d < m) m = d;
    }
    s += Math.sqrt(m);
  }
  return s / SAMPLE;
}

function createRecognizer(glyphs) {
  const n = glyphs.count;
  const coarseF = new Float32Array(n * COARSE_DIM);
  const cloudF = new Float32Array(n * SAMPLE * 4);
  const strokeN = new Uint8Array(n);
  let ready = 0;

  // 分批预处理，避免启动时卡住画面；返回进度 0–1
  function prepare(budgetMs) {
    const t0 = Date.now();
    while (ready < n && Date.now() - t0 < budgetMs) {
      const S = glyphs.strokes(ready), N = normalize(S);
      coarseF.set(coarse(N), ready * COARSE_DIM);
      cloudF.set(cloud(N), ready * SAMPLE * 4);
      strokeN[ready] = S.length;
      ready++;
    }
    return ready / n;
  }

  // strokes：玩家笔迹，任意坐标系（y 向下）。返回按可能性排序的候选
  function recognize(strokes, k = 6) {
    const S = strokes.filter(s => s.length > 0);
    if (!S.length || ready < n) return [];
    const N = normalize(S), qc = coarse(N), qf = cloud(N);
    // 粗筛
    const cand = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let d = 0; const o = i * COARSE_DIM;
      for (let j = 0; j < COARSE_DIM; j++) d += Math.abs(qc[j] - coarseF[o + j]);
      cand[i] = d;
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => cand[a] - cand[b]).slice(0, SHORTLIST);
    // 细比
    const res = order.map(i => {
      const T = cloudF.subarray(i * SAMPLE * 4, (i + 1) * SAMPLE * 4);
      let d = halfDist(qf, T) + halfDist(T, qf);
      const ds = S.length - strokeN[i];
      d += ds > 0 ? 0.012 * ds : -0.006 * ds;          // 写多了罚得重些，连笔会让笔画变少
      if (i >= glyphs.level1) d += 0.02;                 // 生僻字略降权
      return { index: i, char: glyphs.char(i), score: d };
    }).sort((a, b) => a.score - b.score);
    return res.slice(0, k);
  }

  return { prepare, recognize, isReady: () => ready >= n };
}

module.exports = { createRecognizer, normalize, resample, pathLen };
