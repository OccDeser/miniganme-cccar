// 手写识别：与笔顺、笔画数无关（真人会连笔、断笔，笔画数靠不住）。
// 归一化（字库和笔迹同样处理）：
//   纠斜    横画的平均角度转回水平，竖画的平均角度用斜切拉回竖直
//   矩归一  以笔墨重心为中心、按二阶矩定大小，多一点、连笔的连线不会像外接框那样把整个字挤歪
// 三级比对：
//   1. 粗筛  先用 32 维粗略特征（16 格总量 + 2×2 格×4 方向）扫全部字留 PROXY 个，
//            再用 4×4 格子 × 4 方向的笔墨分布留 SHORT1 个
//   2. 初比  点云隔一个点取一个（40 点），双向最近点距离，留 SHORT2 个
//   3. 细比  完整点云（80 点，带笔画方向）
// 只做简单算术和类型化数组，iOS 小游戏没有 JIT 也能接受（见 tools/bench.js）。
const NS = 80;            // 细比点数（初比用一半）
const DIR_W = 0.15;       // 方向在点云距离中的权重
const Q = 100;            // 字库点云存成 Int8：坐标 × Q
const CN = 4, CDIM = CN * CN * 4, CELLS = CN * CN, PD = 32;
const PROXY = 600;        // 粗略特征扫完留下的字数
const SHORT1 = 64;        // 粗筛后进入初比的字数
const SHORT2 = 12;        // 初比后进入细比的字数
const RARE = 0.02;        // 二级字（生僻）略降权
const ASPECT_MIN = 0.35;  // 很扁或很细的字不过度拉伸
const SKEW_WIN = 20 * Math.PI / 180, SKEW_MAX = 0.3, SKEW_SHRINK = 0.1;

// 把笔画摊平：xs, ys 为点，st 为每笔起点下标（最后多一个结尾）。去掉重复点，单点笔画补成很短的一笔
function flatten(S) {
  let n = 0;
  for (const s of S) n += s.length + 1;
  const xs = new Float64Array(n), ys = new Float64Array(n), st = [];
  let k = 0;
  for (const s of S) {
    const k0 = k;
    for (let i = 0; i < s.length; i++) {
      const x = s[i][0], y = s[i][1];
      if (k > k0 && x === xs[k - 1] && y === ys[k - 1]) continue;
      xs[k] = x; ys[k] = y; k++;
    }
    if (k === k0) continue;
    if (k - k0 === 1) { xs[k] = xs[k - 1] + 1e-3; ys[k] = ys[k - 1]; k++; }
    st.push(k0);
  }
  st.push(k);
  return { xs, ys, st, n: k };
}

// 纠斜（原地改坐标）
function deskew(F) {
  const { xs, ys, st } = F;
  let hw = 0, ha = 0, vw = 0, va = 0, tot = 0;
  for (let k = 0; k + 1 < st.length; k++) for (let i = st[k] + 1; i < st[k + 1]; i++) {
    const dx = xs[i] - xs[i - 1], dy = ys[i] - ys[i - 1], l = Math.sqrt(dx * dx + dy * dy);
    if (!l) continue;
    tot += l;
    let a = Math.atan2(dy, dx);
    if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI;
    if (a < SKEW_WIN && a > -SKEW_WIN) { hw += l; ha += l * a; continue; }
    const b = a > 0 ? a - Math.PI / 2 : a + Math.PI / 2;
    if (b < SKEW_WIN && b > -SKEW_WIN) { vw += l; va += l * b; }
  }
  if (!tot) return;
  const clampA = v => (v > SKEW_MAX ? SKEW_MAX : v < -SKEW_MAX ? -SKEW_MAX : v);
  const ph = hw ? clampA(ha / (hw + SKEW_SHRINK * tot)) : 0, pv = vw ? clampA(va / (vw + SKEW_SHRINK * tot)) : 0;
  if (!ph && !pv) return;
  // 先旋转 -ph（横画回到水平），再斜切：旋转后竖画偏 pv-ph，用 u += tan(pv-ph)·v 拉直
  const c = Math.cos(ph), s = -Math.sin(ph), k = Math.tan(pv - ph);
  for (let i = 0; i < F.n; i++) {
    const x = xs[i], y = ys[i], v = s * x + c * y;
    xs[i] = c * x - s * y + k * v; ys[i] = v;
  }
}

// 矩归一化参数：中心为笔墨重心，宽高为 4 倍标准差（按笔画长度积分）
function moments(F) {
  const { xs, ys, st } = F;
  let L = 0, mx = 0, my = 0;
  for (let k = 0; k + 1 < st.length; k++) for (let i = st[k] + 1; i < st[k + 1]; i++) {
    const dx = xs[i] - xs[i - 1], dy = ys[i] - ys[i - 1], l = Math.sqrt(dx * dx + dy * dy);
    L += l; mx += l * (xs[i] + xs[i - 1]); my += l * (ys[i] + ys[i - 1]);
  }
  if (!(L > 0)) return { cx: xs[0], cy: ys[0], sx: 1, sy: 1 };
  mx /= 2 * L; my /= 2 * L;
  let sxx = 0, syy = 0;
  for (let k = 0; k + 1 < st.length; k++) for (let i = st[k] + 1; i < st[k + 1]; i++) {
    const dx = xs[i] - xs[i - 1], dy = ys[i] - ys[i - 1], l = Math.sqrt(dx * dx + dy * dy);
    const a = xs[i - 1] - mx, b = xs[i] - mx, c = ys[i - 1] - my, d = ys[i] - my;
    sxx += l * (a * a + a * b + b * b); syy += l * (c * c + c * d + d * d);
  }
  const w = 4 * Math.sqrt(sxx / (3 * L)), h = 4 * Math.sqrt(syy / (3 * L)), m = Math.max(w, h) || 1;
  return { cx: mx, cy: my, sx: Math.max(w, ASPECT_MIN * m), sy: Math.max(h, ASPECT_MIN * m) };
}

// 沿笔画均匀取 NS 个点（按长度分到各笔，每笔至少 2 个，多了均匀抽掉），
// 写进 C.x, C.y（归一化坐标）和 C.c, C.s（无向的笔画方向 cos2θ, sin2θ，乘了 DIR_W）
const MAXP = 1024;
const MAXS = 256, tmpL = new Float64Array(MAXS);
const tmpX = new Float64Array(MAXP), tmpY = new Float64Array(MAXP), tmpS = new Int32Array(MAXP);
function sampleCloud(F, T, C) {
  const { xs, ys, st } = F, ns = st.length - 1;
  let tot = 0;
  const lens = ns <= MAXS ? tmpL : new Float64Array(ns);
  for (let k = 0; k < ns; k++) {
    let d = 0;
    for (let i = st[k] + 1; i < st[k + 1]; i++) { const dx = xs[i] - xs[i - 1], dy = ys[i] - ys[i - 1]; d += Math.sqrt(dx * dx + dy * dy); }
    lens[k] = d; tot += d;
  }
  tot = tot || 1;
  let sum = 0;
  for (let k = 0; k < ns && sum < MAXP; k++) {
    let n = Math.round(NS * lens[k] / tot);
    if (n < 2) n = 2;
    if (sum + n > MAXP) n = MAXP - sum;
    const a = st[k], b = st[k + 1], L = lens[k];
    if (L <= 0 || b - a < 2) { for (let j = 0; j < n; j++) { tmpX[sum] = (xs[a] - T.cx) / T.sx; tmpY[sum] = (ys[a] - T.cy) / T.sy; tmpS[sum++] = k; } continue; }
    const step = L / (n - 1);
    let i = a + 1, acc = 0, dx = xs[i] - xs[i - 1], dy = ys[i] - ys[i - 1], segL = Math.sqrt(dx * dx + dy * dy);
    for (let j = 0; j < n; j++) {
      const d = j === n - 1 ? L : j * step;
      while (i < b - 1 && acc + segL < d) {
        acc += segL; i++;
        dx = xs[i] - xs[i - 1]; dy = ys[i] - ys[i - 1]; segL = Math.sqrt(dx * dx + dy * dy);
      }
      let t = segL > 0 ? (d - acc) / segL : 0;
      if (t < 0) t = 0; else if (t > 1) t = 1;
      tmpX[sum] = (xs[i - 1] + t * dx - T.cx) / T.sx; tmpY[sum] = (ys[i - 1] + t * dy - T.cy) / T.sy; tmpS[sum++] = k;
    }
  }
  for (let j = 0; j < NS; j++) {
    const s = sum > NS ? Math.floor(j * sum / NS) : (j < sum ? j : sum - 1), k = tmpS[s];
    const pa = s > 0 && tmpS[s - 1] === k ? s - 1 : s, pb = s + 1 < sum && tmpS[s + 1] === k ? s + 1 : s;
    const dx = tmpX[pb] - tmpX[pa], dy = tmpY[pb] - tmpY[pa], dl = dx * dx + dy * dy;
    let c = 1, sn = 0;
    if (dl > 0) { c = (dx * dx - dy * dy) / dl; sn = 2 * dx * dy / dl; }
    C.x[j] = tmpX[s]; C.y[j] = tmpY[s]; C.c[j] = c * DIR_W; C.s[j] = sn * DIR_W;
  }
}

// 粗筛特征 f：点落在 4×4 格子（双线性分摊）和 4 个方向（线性分摊），总和归一。
// 粗略特征 cells：16 格各自的总量 + 2×2 格 × 4 方向，共 32 维，扫全部字用
function coarseFrom(C, f, cells) {
  f.fill(0);
  for (let j = 0; j < NS; j++) {
    const x = C.x[j], y = C.y[j];
    let gx = (x + 0.5) * CN - 0.5, gy = (y + 0.5) * CN - 0.5;
    if (gx < 0) gx = 0; else if (gx > CN - 1.001) gx = CN - 1.001;
    if (gy < 0) gy = 0; else if (gy > CN - 1.001) gy = CN - 1.001;
    const ix = gx | 0, iy = gy | 0, fx = gx - ix, fy = gy - iy;
    let a = Math.atan2(C.s[j], C.c[j]);   // 2θ
    if (a < 0) a += 2 * Math.PI;
    const ga = a / (Math.PI / 2), fl = ga | 0, fa = ga - fl, ia = fl & 3, ib = (fl + 1) & 3;
    const c00 = (iy * CN + ix) * 4, c10 = c00 + 4, c01 = c00 + CN * 4, c11 = c01 + 4;
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    f[c00 + ia] += w00 * (1 - fa); f[c00 + ib] += w00 * fa;
    f[c10 + ia] += w10 * (1 - fa); f[c10 + ib] += w10 * fa;
    f[c01 + ia] += w01 * (1 - fa); f[c01 + ib] += w01 * fa;
    f[c11 + ia] += w11 * (1 - fa); f[c11 + ib] += w11 * fa;
  }
  cells.fill(0);
  for (let i = 0; i < CDIM; i++) { const v = f[i] / NS; f[i] = v; cells[i >> 2] += v; cells[TO_2X2[i]] += v; }
}
// 64 维下标 → 2×2 格 × 4 方向在 cells 里的下标
const TO_2X2 = new Uint8Array(CDIM);
for (let i = 0; i < CDIM; i++) { const c = i >> 2, x = c % CN, y = (c / CN) | 0; TO_2X2[i] = CELLS + (((y >> 1) * 2 + (x >> 1)) * 4) + (i & 3); }

// 一个字（或一次笔迹）的特征：点云 C、粗筛 coarse（64 维）、粗略 cells（32 维）
function features(F, C, coarse, cells) {
  deskew(F);
  sampleCloud(F, moments(F), C);
  coarseFrom(C, coarse, cells);
}

const cloudBuf = () => ({ x: new Float64Array(NS), y: new Float64Array(NS), c: new Float64Array(NS), s: new Float64Array(NS) });

function createRecognizer(glyphs) {
  const n = glyphs.count;
  const coarseF = new Float32Array(n * CDIM);
  const cellsF = new Float32Array(n * PD);
  // 字库点云：坐标、方向都乘 Q 存成 Int8；TN 为每点的模长平方，比对时用 |q−t|² = |q|² + |t|² − 2q·t 省掉减法
  const TX = new Int8Array(n * NS), TY = new Int8Array(n * NS), TC = new Int8Array(n * NS), TS = new Int8Array(n * NS);
  const TN = new Uint16Array(n * NS);
  const C = cloudBuf(), co = new Float64Array(CDIM), ce = new Float64Array(PD);
  const F = { xs: new Float64Array(4096), ys: new Float64Array(4096), st: [], n: 0 };
  const q8 = v => { v *= Q; return v >= 127 ? 127 : v <= -127 ? -127 : v < 0 ? Math.ceil(v - 0.5) : Math.floor(v + 0.5); };
  let ready = 0;

  // 分批预处理，避免启动时卡住画面；返回进度 0–1
  function prepare(budgetMs) {
    const t0 = Date.now();
    while (ready < n && Date.now() - t0 < budgetMs) {
      for (let r = 0; r < 16 && ready < n; r++, ready++) {
        features(glyphs.flat ? glyphs.flat(ready, F) : flatten(glyphs.strokes(ready)), C, co, ce);
        for (let j = 0, o = ready * NS; j < NS; j++, o++) {
          const x = q8(C.x[j]), y = q8(C.y[j]), c = q8(C.c[j]), s = q8(C.s[j]);
          TX[o] = x; TY[o] = y; TC[o] = c; TS[o] = s; TN[o] = x * x + y * y + c * c + s * s;
        }
        coarseF.set(co, ready * CDIM);
        cellsF.set(ce, ready * PD);
      }
    }
    return ready / n;
  }

  // 笔迹点云（乘了 −2Q，配合 TN 算距离）和每点模长平方
  const QC = cloudBuf(), QN = new Float64Array(NS);
  const colMin = new Float64Array(NS);
  // 双向最近点距离（两个方向的平均距离之和），隔 step 个点取一个
  function chamfer(i, step) {
    const base = i * NS, end = base + NS, m = NS / step;
    const qx = QC.x, qy = QC.y, qc = QC.c, qs = QC.s;
    for (let b = 0; b < m; b++) colMin[b] = 1e9;
    let sa = 0;
    for (let a = 0; a < NS; a += step) {
      const a0 = qx[a], a1 = qy[a], a2 = qc[a], a3 = qs[a], an = QN[a];
      let best = 1e9;
      for (let p = base, b = 0; p < end; p += step, b++) {
        const d = an + TN[p] + a0 * TX[p] + a1 * TY[p] + a2 * TC[p] + a3 * TS[p];
        if (d < best) best = d;
        if (d < colMin[b]) colMin[b] = d;
      }
      sa += best > 0 ? Math.sqrt(best) : 0;
    }
    let sb = 0;
    for (let b = 0; b < m; b++) { const d = colMin[b]; sb += d > 0 ? Math.sqrt(d) : 0; }
    return (sa + sb) / (m * Q) + (i >= glyphs.level1 ? RARE : 0);
  }

  // 保留得分最小的 K 个：bestD 升序
  function keep(bestD, bestI, cnt, K, d, i) {
    let p = cnt < K ? cnt : K - 1;
    if (cnt >= K && d >= bestD[p]) return cnt;
    while (p > 0 && bestD[p - 1] > d) { bestD[p] = bestD[p - 1]; bestI[p] = bestI[p - 1]; p--; }
    bestD[p] = d; bestI[p] = i;
    return cnt < K ? cnt + 1 : K;
  }

  const keys = new Float64Array(n), keys2 = new Float64Array(n), KM = 16384;
  const i1 = new Int32Array(SHORT1);
  const d2 = new Float64Array(SHORT2), i2 = new Int32Array(SHORT2);
  const qco = new Float64Array(CDIM), qce = new Float64Array(PD);

  // strokes：玩家笔迹，任意坐标系（y 向下）。返回按可能性排序的候选 [{ index, char, score }]
  function recognize(strokes, k = 6) {
    const S = strokes.filter(s => s.length > 0);
    if (!S.length || ready < n) return [];
    const QF = flatten(S);
    if (!QF.n) return [];
    features(QF, QC, qco, qce);
    for (let j = 0; j < NS; j++) {
      const x = QC.x[j] * Q, y = QC.y[j] * Q, c = QC.c[j] * Q, s = QC.s[j] * Q;
      QN[j] = x * x + y * y + c * c + s * s;
      QC.x[j] = -2 * x; QC.y[j] = -2 * y; QC.c[j] = -2 * c; QC.s[j] = -2 * s;
    }
    // 1. 粗筛：先用 32 维的粗略特征扫全部字，留 PROXY 个；再用 64 维特征留 SHORT1 个。
    //    都用距离平方（没有分支，解释执行快）；结果编成“距离·KM + 序号”的浮点数，用原生排序
    for (let i = 0, o = 0; i < n; i++, o += PD) {
      let d = 0;
      for (let c = 0; c < PD; c += 4) {
        const t0 = qce[c] - cellsF[o + c], t1 = qce[c + 1] - cellsF[o + c + 1], t2 = qce[c + 2] - cellsF[o + c + 2], t3 = qce[c + 3] - cellsF[o + c + 3];
        d += t0 * t0 + t1 * t1 + t2 * t2 + t3 * t3;
      }
      keys[i] = Math.floor(d * 1e9) * KM + i;
    }
    keys.sort();
    const np = Math.min(PROXY, n);
    for (let r = 0; r < np; r++) {
      const i = keys[r] % KM;
      let d = 0;
      for (let j = 0, o = i * CDIM; j < CDIM; j += 4) {
        const t0 = qco[j] - coarseF[o + j], t1 = qco[j + 1] - coarseF[o + j + 1], t2 = qco[j + 2] - coarseF[o + j + 2], t3 = qco[j + 3] - coarseF[o + j + 3];
        d += t0 * t0 + t1 * t1 + t2 * t2 + t3 * t3;
      }
      keys2[r] = Math.floor(d * 1e9) * KM + i;
    }
    const k2 = keys2.subarray(0, np);
    k2.sort();
    const c1 = Math.min(SHORT1, np);
    for (let r = 0; r < c1; r++) i1[r] = k2[r] % KM;
    // 2. 初比：隔一个点取一个
    let c2 = 0;
    for (let r = 0; r < c1; r++) c2 = keep(d2, i2, c2, SHORT2, chamfer(i1[r], 2), i1[r]);
    // 3. 细比：全部点
    const res = [];
    for (let r = 0; r < c2; r++) res.push({ index: i2[r], char: glyphs.char(i2[r]), score: chamfer(i2[r], 1) });
    res.sort((a, b) => a.score - b.score);
    return res.slice(0, k);
  }

  return { prepare, recognize, isReady: () => ready >= n };
}

module.exports = { createRecognizer, flatten };
