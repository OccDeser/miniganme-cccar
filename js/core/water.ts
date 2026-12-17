// 水的物理。和画面、平台无关：physics.ts 每步调用，traits.ts 用同一套公式给玩家算字的特点。
// 单位：米、秒、千克；二维世界里“面积”代替体积。
//
// 浮力：每个浸没的格子按排开的水受向上的力，力加在格子上（所以有扶正力矩）。
//   墨（笔画格）比水重：泡在水里只能托起自身重量的 1/INK_SG，光有笔画的字会沉；
//   封闭空腔（口、日、田、回 的里面）是密封气舱：按排开的水算浮力，没有重量；
//   开口凹槽（山、凹、凵）像船舱：槽里排开的水也算浮力，槽里的水算重量（见下面“凹槽里的水”）。
//     槽沿没进水里就开始进水，进满了，浮力和水的重量抵消，只剩墨和气舱，船就沉了。
// 阻力：车身浸没部分的迎水长度（在垂直于运动方向上的投影）× 速度²。吃水深 → 迎水长 → 慢。
// 划水：轮子的笔画切成小段，每段按法向相对速度的平方受力（横流原理）。径向的辐条转起来整段都在推水；
//   贴着圆周的笔画转起来是顺着自己滑，几乎不出力。
//   封闭的轮子（口 日 回）像一个鼓：里面的水跟着一起转，外圈只在整体平移时挡水（还有和车身一样的线性阻力），
//   转起来推不动水；鼓里面的笔画碰不到外面的水。所以鼓形轮子会浮，但几乎划不动。
//   离水面越近，水越容易往上让开，桨叶转着推水推得越虚（自由液面，PADDLE_SURF）；被拖着平移的阻力不变。
//   所以轮轴在水面附近时，下半圈（深）推、上半圈（浅，往前转）几乎不拖后腿；
//   轮轴越深，上半圈反着推得越多（吃水深 → 慢）；整个轮子沉在深水里，上下两半互相抵消，划不动。
// 凹槽里的水（接雨、进水）：按格子记水量。每步按“有效重力”的方向（重力 − 车的加速度，经过阻尼弹簧，
//   所以会滞后、会晃），把每个连通的槽里的水从低往高重新灌一遍：水面总是一条直线，
//   超过槽沿的部分洒出去，水的重量加在水实际所在的位置。
// （#18 会把水换成物理引擎里的粒子，这个文件的类型先从简）
import C = require('./config');
import type { Part, Pool, Shape } from './types';

// 划水小段（局部坐标）：中点、法线、长度、两侧是不是封闭空腔
export interface Pieces { n: number; x: Float32Array; y: Float32Array; nx: Float32Array; ny: Float32Array; l: Float32Array; f: Uint8Array }
// 字形的附加数据（懒算，挂在 shape.water 上）
export interface WaterInfo { nInk: number; reach: number; pieces: Pieces }
// 某个倾角下的一个槽（见 floodBin）
export interface HoldComp { idx: Int32Array; x: Float32Array; y: Float32Array; h: Float32Array; rim: number; rimX: number; rimY: number; rimH: number; cap: number }
export interface HoldBin { phi: number; comps: HoldComp[]; comp: Int16Array; cap: number }
export interface Forces { fx: number; fy: number; tq: number }

export const G = 10;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------- 字形的附加数据（懒算，挂在 shape 上）

// 墨格数、离原点最远的格子、划水小段
export function info(sh: Shape): WaterInfo {
  if (sh.water) return sh.water;
  let nInk = 0, reach = 0;
  for (let i = 0; i < sh.cells.n; i++) {
    if (sh.cells.kind[i] === 1) nInk++;
    reach = Math.max(reach, Math.hypot(sh.cells.x[i], sh.cells.y[i]) + sh.cell);
  }
  // 划水小段：每一笔切成不长于 PADDLE_PIECE 的小段，记中点、法线、长度（局部坐标）、
  // 两侧是不是封闭空腔（0 两边都是外面的水：桨叶；1 一边是空腔：鼓的外圈；2 两边都是空腔：鼓里面）。
  // 紧挨着鼓、出头不多的笔画头（口 的四个角）也算鼓的外圈，不算桨叶
  const g = sh.grid, kindAt = (x: number, y: number) => {
    const i = Math.floor((x - g.x0) / sh.cell), j = Math.floor((y - g.y0) / sh.cell);
    return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? 0 : g.kind[j * g.nx + i];
  };
  const side = (x: number, y: number, nx: number, ny: number) => {
    for (const d of [sh.th + sh.cell * 0.6, sh.th + sh.cell * 1.6]) {
      const k = kindAt(x + nx * d, y + ny * d);
      if (k !== 1) return k === 2 ? 1 : 0;
    }
    return 0;
  };
  const R = sh.th + sh.cell * C.PADDLE_STUB;
  const nearDrum = (x: number, y: number) => {
    for (let a = 0; a < 8; a++) if (kindAt(x + R * Math.cos(a * Math.PI / 4), y + R * Math.sin(a * Math.PI / 4)) === 2) return true;
    return false;
  };
  const px: number[] = [], py: number[] = [], pnx: number[] = [], pny: number[] = [], pl: number[] = [], pf: number[] = [];
  for (const s0 of sh.segs) {
    const dx = s0[2] - s0[0], dy = s0[3] - s0[1], len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const m = Math.max(1, Math.round(len / C.PADDLE_PIECE)), l = len / m;
    for (let i = 0; i < m; i++) {
      const t = (i + 0.5) / m;
      const x = s0[0] + dx * t, y = s0[1] + dy * t, nx = -dy / len, ny = dx / len;
      px.push(x); py.push(y); pnx.push(nx); pny.push(ny); pl.push(l);
      let f = side(x, y, nx, ny) + side(x, y, -nx, -ny);
      if (!f && nearDrum(x, y)) f = 1;
      pf.push(f);
    }
  }
  sh.water = {
    nInk: nInk || 1, reach,
    pieces: { n: px.length, x: Float32Array.from(px), y: Float32Array.from(py), nx: Float32Array.from(pnx), ny: Float32Array.from(pny), l: Float32Array.from(pl), f: Uint8Array.from(pf) },
  };
  return sh.water;
}

// ---------------------------------------------------------------- 凹槽：按倾角缓存“能盛水的格子”

const BIN = C.HOLD_BIN * Math.PI / 180;
const NBIN = Math.round(2 * Math.PI / BIN);
const binOf = (phi: number) => { let b = Math.round(phi / BIN) % NBIN; return b < 0 ? b + NBIN : b; };

// phi：水面法线相对车身“上”方向的角度（逆时针为正）。车身不晃、水面水平时 phi = −车身角度。
// 返回这个倾角下的各个槽：{ comps: [{ idx 格子序号（从低到高）, x, y 局部坐标, h 高度, rim 槽沿格, rimX, rimY, rimH, cap 容量 }], comp 每格属于第几个槽（从 1 起，0 不是槽）, cap 总容量 }
// 只给车身用。容量、水量都是未缩放的局部面积。
export function holdAt(sh: Shape, phi: number): HoldBin {
  const cache = sh.holdBins || (sh.holdBins = new Array<HoldBin>(NBIN));
  const b = binOf(phi);
  return cache[b] || (cache[b] = floodBin(sh, b * BIN));
}

// 优先泛洪：从网格四边往里灌，每格的“水位” = 从外面走到这格的路径上最高点的最小值。
// 水位比格子本身高的就是能盛水的格子（在这个倾角下）。
function floodBin(sh: Shape, phi: number): HoldBin {
  const g = sh.grid, nx = g.nx, ny = g.ny, n = nx * ny, cs = sh.cell, K = g.kind;
  const sn = Math.sin(phi), c = Math.cos(phi);
  const H = new Float64Array(n), lev = new Float64Array(n), seen = new Uint8Array(n);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    H[j * nx + i] = -(g.x0 + (i + 0.5) * cs) * sn + (g.y0 + (j + 0.5) * cs) * c;
  }
  // 二叉最小堆
  const hk = new Float64Array(n), hv = new Int32Array(n);
  let hn = 0;
  const push = (v: number, key: number) => {
    let i = hn++;
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= key) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = key; hv[i] = v;
  };
  const pop = () => {
    const top = hv[0], key = hk[--hn], v = hv[hn];
    let i = 0;
    for (;;) {
      let m = 2 * i + 1;
      if (m >= hn) break;
      if (m + 1 < hn && hk[m + 1] < hk[m]) m++;
      if (hk[m] >= key) break;
      hk[i] = hk[m]; hv[i] = hv[m]; i = m;
    }
    hk[i] = key; hv[i] = v;
    return top;
  };
  const seed = (k: number) => { if (!seen[k] && K[k] !== 1) { seen[k] = 1; lev[k] = H[k]; push(k, H[k]); } };
  for (let i = 0; i < nx; i++) { seed(i); seed((ny - 1) * nx + i); }
  for (let j = 1; j < ny - 1; j++) { seed(j * nx); seed(j * nx + nx - 1); }
  const visit = (q: number, L: number) => { if (!seen[q] && K[q] !== 1) { seen[q] = 1; lev[q] = L > H[q] ? L : H[q]; push(q, lev[q]); } };
  while (hn) {
    const k = pop(), L = lev[k], i = k % nx;
    if (i > 0) visit(k - 1, L);
    if (i < nx - 1) visit(k + 1, L);
    if (k >= nx) visit(k - nx, L);
    if (k < n - nx) visit(k + nx, L);
  }
  const wet = new Uint8Array(n);
  for (let k = 0; k < n; k++) if (seen[k] && lev[k] > H[k] + 1e-9) wet[k] = 1;
  // 连通块 = 一个个槽
  const comp = new Int16Array(n), comps: HoldComp[] = [], a = cs * cs;
  let capAll = 0;
  for (let k0 = 0; k0 < n; k0++) {
    if (!wet[k0] || comp[k0]) continue;
    const id = comps.length + 1, cells = [k0], stack = [k0];
    comp[k0] = id;
    let rim = -1;
    while (stack.length) {
      const k = stack.pop() as number, i = k % nx;
      for (const q of [i > 0 ? k - 1 : -1, i < nx - 1 ? k + 1 : -1, k >= nx ? k - nx : -1, k < n - nx ? k + nx : -1]) {
        if (q < 0 || K[q] === 1) continue;
        if (wet[q]) { if (!comp[q]) { comp[q] = id; cells.push(q); stack.push(q); } }
        else if (rim < 0 || H[q] < H[rim]) rim = q;   // 槽沿：旁边最低的不盛水的格子，水从这里洒出去
      }
    }
    cells.sort((p, q) => H[p] - H[q]);
    const m = cells.length;
    const o = { idx: Int32Array.from(cells), x: new Float32Array(m), y: new Float32Array(m), h: new Float32Array(m), rim, rimX: 0, rimY: 0, rimH: 0, cap: 0 };
    for (let t = 0; t < m; t++) {
      const k = cells[t];
      o.x[t] = g.x0 + (k % nx + 0.5) * cs; o.y[t] = g.y0 + (((k / nx) | 0) + 0.5) * cs; o.h[t] = H[k];
    }
    if (rim < 0) rim = cells[m - 1];
    o.rim = rim; o.rimX = g.x0 + (rim % nx + 0.5) * cs; o.rimY = g.y0 + (((rim / nx) | 0) + 0.5) * cs; o.rimH = H[rim];
    o.cap = volumeAt(o, o.rimH, cs);
    capAll += o.cap;
    comps.push(o);
  }
  return { phi, comps, comp, cap: capAll };
}

// 水面在高度 L 时槽里有多少水：每个格子在 [h − cs/2, h + cs/2] 之间线性地被淹没
export function volumeAt(o: HoldComp, L: number, cs: number): number {
  let v = 0;
  for (let t = 0; t < o.h.length; t++) {
    const f = (L - o.h[t]) / cs + 0.5;
    if (f <= 0) break;            // 从低到高排好了
    v += f >= 1 ? 1 : f;
  }
  return v * cs * cs;
}

// 水量 V 对应的水面高度
export function levelOf(o: HoldComp, V: number, cs: number): number {
  let lo = o.h[0] - cs / 2, hi = o.rimH;
  for (let it = 0; it < 24; it++) { const m = (lo + hi) / 2; if (volumeAt(o, m, cs) < V) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// 车身倾斜 angle（水面水平）时凹槽总共能盛多少水（局部面积，未缩放）
export function capacity(sh: Shape, angle: number): number {
  if (!sh.grid) return 0;
  return holdAt(sh, -angle).cap;
}

// ---------------------------------------------------------------- 浮力、阻力、划水

const out = { fx: 0, fy: 0, tq: 0, n: 0 };
const NB = 64, binW = C.BODY_CELL;
const colX = new Float32Array(NB), rowY = new Float32Array(NB);

// 一个部件（车身或轮子）在水池 pool 里受的力：浮力 + 车身阻力 或 轮子划水。
// buoyMul：浮力倍数（浮舟技能）。返回 { fx, fy, tq（绕质心）, n 浸没格子数 }，对象复用，别存着
export function partForces(part: Part, pool: Pool, buoyMul: number) {
  out.fx = 0; out.fy = 0; out.tq = 0; out.n = 0;
  const b = part.body, sh = part.shape, s = part.scale, inf = info(sh);
  const pos = b.getPosition(), lvl = pool.level;
  if (pos.y - inf.reach * s > lvl) return out;   // 整个在水面以上
  const cm = b.getWorldCenter(), v = b.getLinearVelocity(), w = b.getAngularVelocity();
  const ang = b.getAngle(), c = Math.cos(ang), sn = Math.sin(ang);
  const body = part.role === 'body';
  const cs = sh.cell * s, a = cs * cs;
  const inkF = sh.mass * G / C.INK_SG / inf.nInk * buoyMul;     // 墨：托起自身重量的 1/INK_SG
  const airF = C.BUOY_DENSITY * G * a * buoyMul;                 // 密封气舱：排开的水
  const X = sh.cells.x, Y = sh.cells.y, K = sh.cells.kind;
  let fy = 0, tq = 0, n = 0, sf = 0, sx = 0, sy = 0, ir = 0;
  if (body) { colX.fill(0); rowY.fill(0); }
  for (let i = 0; i < sh.cells.n; i++) {
    const k = K[i];
    if (k === 3) continue;                       // 凹槽归 holdStep 管
    const lx = X[i] * s, ly = Y[i] * s;
    const wy = pos.y + sn * lx + c * ly;
    const d = (lvl - wy) / cs + 0.5;
    if (d <= 0) continue;
    const f = d >= 1 ? 1 : d;
    const wx = pos.x + c * lx - sn * ly;
    const F = (k === 1 ? inkF : airF) * f;
    fy += F; tq += F * (wx - cm.x); n++;
    if (body) {
      const rx = wx - cm.x, ry = wy - cm.y;
      const bx = clamp((rx / binW + NB / 2) | 0, 0, NB - 1), by = clamp((ry / binW + NB / 2) | 0, 0, NB - 1);
      if (f > colX[bx]) colX[bx] = f;
      if (f > rowY[by]) rowY[by] = f;
      sf += f; sx += f * wx; sy += f * wy; ir += f * (rx * rx + ry * ry);
    }
  }
  out.fy = fy; out.tq = tq; out.n = n;
  if (body && sf > 0) {
    // 迎水长度：水平运动看竖直方向的投影，竖直运动看水平方向的投影
    let Hf = 0, Wf = 0;
    for (let i = 0; i < NB; i++) { Hf += rowY[i]; Wf += colX[i]; }
    Hf *= binW; Wf *= binW;
    const px = sx / sf, py = sy / sf;            // 浸没部分的中心，阻力加在这里
    const vx = v.x - w * (py - cm.y), vy = v.y + w * (px - cm.x);
    const q = 0.5 * C.WATER_DENSITY * C.HULL_CD;
    const fx = -(q * Hf * Math.abs(vx) + C.HULL_LIN * Hf) * vx;
    const gy = -(q * Wf * Math.abs(vy) + C.HULL_LIN * Wf) * vy;
    out.fx += fx; out.fy += gy;
    out.tq += (px - cm.x) * gy - (py - cm.y) * fx;
    // 在水里转动的阻尼
    out.tq -= C.SPIN_DRAG * C.WATER_DENSITY * a * ir * w;
  }
  if (!body && n) paddle(inf.pieces, s, pos.x, pos.y, c, sn, cm.x, cm.y, v.x, v.y, w, lvl, out);
  return out;
}

// 轮子划水。ox, oy 轴心；c, sn 轮子转角；cmx, cmy 质心；vx0, vy0, w 速度、角速度；lvl 水面。力累加到 o
// 每一小段先按“只平移”算一遍（像船身一样被拖着走的阻力，到哪儿都有），再按“平移 + 转动”算一遍（划水），
// 两者之间按离水面的深度插值：越靠近水面，转动推的水越容易往上让开，越接近只平移的情况。
export function paddle(P: Pieces, s: number, ox: number, oy: number, c: number, sn: number, cmx: number, cmy: number, vx0: number, vy0: number, w: number, lvl: number, o: Forces) {
  const q = 0.5 * C.WATER_DENSITY * C.PADDLE_CD, qs = 0.5 * C.WATER_DENSITY * C.PADDLE_SKIN;
  let fx = 0, fy = 0, tq = 0;
  for (let i = 0; i < P.n; i++) {
    const flag = P.f[i];
    if (flag === 2) continue;                    // 鼓里面
    const lx = P.x[i] * s, ly = P.y[i] * s, l = P.l[i] * s;
    const wy = oy + sn * lx + c * ly;
    const d = (lvl - wy) / l + 0.5;
    if (d <= 0) continue;
    const f = d >= 1 ? 1 : d;
    const dep = Math.min(1, (lvl - wy) / C.PADDLE_SURF);
    const k = dep > 0 ? Math.pow(dep, C.PADDLE_SURF_POW) : 0;
    const wx = ox + c * lx - sn * ly;
    const nx = c * P.nx[i] - sn * P.ny[i], ny = sn * P.nx[i] + c * P.ny[i];
    const vx = vx0 - w * (wy - cmy), vy = vy0 + w * (wx - cmx);
    // 法向：桨叶按全部相对速度；鼓的外圈只按平移速度（转起来是顺着自己滑）
    const nT = vx0 * nx + vy0 * ny, nR = flag ? nT : vx * nx + vy * ny;
    const tT = vy0 * nx - vx0 * ny, tR = vy * nx - vx * ny;   // 切向（沿笔画），只有一点摩擦
    const nn = nT * Math.abs(nT), tt = tT * Math.abs(tT);
    let Fn = -q * l * f * (nn + k * (nR * Math.abs(nR) - nn));
    if (flag) Fn -= C.HULL_LIN * l * f * nT;     // 鼓面跟车身一样有线性阻力（不然无桨的鼓轮靠惯性滑太远）
    const Ft = -qs * l * f * (tt + k * (tR * Math.abs(tR) - tt));
    const gx = Fn * nx - Ft * ny, gy = Fn * ny + Ft * nx;
    fx += gx; fy += gy;
    tq += (wx - cmx) * gy - (wy - cmy) * gx;
  }
  o.fx += fx; o.fy += fy; o.tq += tq;
}

// ---------------------------------------------------------------- 凹槽里的水

export interface Hold {
  shape: Shape | null; w: Float32Array | null; total: number;
  psi: number; psiV: number; psiT: number;
  ax: number; ay: number; vx: number | null; vy: number | null;
  bin: HoldBin | null; phi: number; vol: number[]; comX: number; comY: number;
}

export function createHold(): Hold {
  return {
    shape: null, w: null,     // 每格的水量（局部面积）
    total: 0,                 // 总水量（局部面积，未缩放）
    psi: 0, psiV: 0, psiT: 0, // 水面法线的世界角度（逆时针为正）、角速度、目标
    ax: 0, ay: 0, vx: null, vy: null,
    bin: null, phi: 0,        // 当前倾角下的槽
    vol: [],                  // 每个槽里的水量（和 bin.comps 对应）
    comX: 0, comY: 0,         // 水的重心（局部）
  };
}

export function resetHold(h: Hold) { if (h.w) h.w.fill(0); h.total = 0; h.vol.length = 0; h.vx = null; }

function bind(h: Hold, sh: Shape) {
  if (h.shape === sh) return;
  h.shape = sh; h.w = new Float32Array(sh.grid.nx * sh.grid.ny); h.total = 0; h.bin = null; h.vol.length = 0;
}

const hres = { fx: 0, fy: 0, tq: 0, spilled: 0, sx: 0, sy: 0, water: 0 };

// 每步一次（在 world.step 之前）。part：车身；pool：车身所在的水池（没有就 null）。
// 返回 { fx, fy, tq（绕质心）, spilled 本步洒出的水（世界面积）, sx, sy 从哪儿洒的, water 现在的水量（世界面积） }
export function holdStep(h: Hold, part: Part, pool: Pool | null, dt: number, buoyMul: number) {
  const b = part.body, sh = part.shape, s = part.scale, s2 = s * s;
  bind(h, sh);
  hres.fx = 0; hres.fy = 0; hres.tq = 0; hres.spilled = 0; hres.water = 0;
  const v = b.getLinearVelocity(), ang = b.getAngle();
  // 晃动：有效重力 = 重力 − 车的加速度；水面法线向它靠拢，阻尼弹簧，所以会滞后、会来回晃
  if (h.vx == null || h.vy == null) { h.vx = v.x; h.vy = v.y; }   // vy 总跟着 vx 一起设，多查一个 vy 只是给类型检查看
  const k = Math.min(1, dt / C.SLOSH_SMOOTH);
  h.ax += ((v.x - h.vx) / dt - h.ax) * k; h.ay += ((v.y - h.vy) / dt - h.ay) * k;
  h.vx = v.x; h.vy = v.y;
  if (G + h.ay > 2) h.psiT = clamp(Math.atan2(-h.ax, G + h.ay), -C.SLOSH_MAX, C.SLOSH_MAX);   // 失重时水面不动
  const w0 = C.SLOSH_FREQ;
  h.psiV += (-w0 * w0 * (h.psi - h.psiT) - 2 * C.SLOSH_DAMP * w0 * h.psiV) * dt;
  h.psi += h.psiV * dt;
  if (h.psi > C.SLOSH_MAX) { h.psi = C.SLOSH_MAX; if (h.psiV > 0) h.psiV = 0; }      // 拍到槽壁上：不再往上冲
  else if (h.psi < -C.SLOSH_MAX) { h.psi = -C.SLOSH_MAX; if (h.psiV < 0) h.psiV = 0; }
  h.phi = h.psi - ang;
  const pos = b.getPosition();
  const c = Math.cos(ang), sn = Math.sin(ang);
  // 没水、也不在水边：不用算槽
  const inPool = pool && pos.y - info(sh).reach * s < pool.level;
  if (h.total <= 0 && !inPool) { h.bin = null; return hres; }
  const bin = holdAt(sh, h.phi), comps = bin.comps, cs = sh.cell, W = h.w!;
  h.bin = bin;
  // 1. 每个槽里现有的水；不在任何槽里的水（倾斜后到了槽沿以上）洒出去
  let kept = 0, spill = 0, spx = 0, spy = 0;
  h.vol.length = comps.length;
  for (let ci = 0; ci < comps.length; ci++) {
    const o = comps[ci];
    let V = 0;
    for (let t = 0; t < o.idx.length; t++) V += W[o.idx[t]];
    h.vol[ci] = V; kept += V;
  }
  if (h.total - kept > 1e-9) { spill += h.total - kept; spx = h.comX; spy = h.comY; }
  // 2. 槽沿没进池水里：进水
  if (inPool) {
    for (let ci = 0; ci < comps.length; ci++) {
      const o = comps[ci], head = pool.level - (pos.y + s * (sn * o.rimX + c * o.rimY));
      if (head > 0 && h.vol[ci] < o.cap) h.vol[ci] = Math.min(o.cap, h.vol[ci] + C.FLOOD_RATE * head * dt / s2);
    }
  }
  // 3. 超过槽沿的洒出去；4. 从低往高重新灌
  W.fill(0);
  let total = 0, mx = 0, my = 0, best = 0;
  const a = cs * cs;
  for (let ci = 0; ci < comps.length; ci++) {
    const o = comps[ci];
    let V = h.vol[ci];
    if (V > o.cap) {
      const e = V - o.cap;
      spill += e; V = o.cap; h.vol[ci] = V;
      if (e > best) { best = e; spx = o.rimX; spy = o.rimY; }
    }
    total += V;
    let r = V;
    for (let t = 0; t < o.idx.length && r > 0; t++) {
      const q = r > a ? a : r;
      W[o.idx[t]] = q; r -= q;
      mx += q * o.x[t]; my += q * o.y[t];
    }
  }
  h.total = total;
  if (total > 0) { h.comX = mx / total; h.comY = my / total; }
  if (spill > 0) {
    hres.spilled = spill * s2;
    hres.sx = pos.x + s * (c * spx - sn * spy); hres.sy = pos.y + s * (sn * spx + c * spy);
  }
  hres.water = total * s2;
  const cm = b.getWorldCenter();
  // 5. 水的重量，沿有效重力方向，加在水的重心
  if (total > 0) {
    const m = total * s2 * C.BUOY_DENSITY;
    const gx = m * G * Math.sin(h.psi), gy = -m * G * Math.cos(h.psi);
    const wx = pos.x + s * (c * h.comX - sn * h.comY), wy = pos.y + s * (sn * h.comX + c * h.comY);
    hres.fx += gx; hres.fy += gy;
    hres.tq += (wx - cm.x) * gy - (wy - cm.y) * gx;
  }
  // 6. 槽排开的池水（不管槽里有没有水：有水的话，水的重量已经单独算了）
  if (inPool) {
    const F0 = C.BUOY_DENSITY * G * a * s2 * buoyMul, csw = cs * s, lvl = pool.level;
    for (let ci = 0; ci < comps.length; ci++) {
      const o = comps[ci];
      for (let t = 0; t < o.idx.length; t++) {
        const lx = o.x[t] * s, ly = o.y[t] * s;
        const wy = pos.y + sn * lx + c * ly;
        const d = (lvl - wy) / csw + 0.5;
        if (d <= 0) continue;
        const F = F0 * (d >= 1 ? 1 : d);
        hres.fy += F; hres.tq += F * (pos.x + c * lx - sn * ly - cm.x);
      }
    }
  }
  return hres;
}

// 雨滴落在世界坐标 (wx, wy)：0 没碰到车身，1 打在笔画上，2 接住了，3 落进槽里但槽满了
export function catchRain(h: Hold, part: Part, wx: number, wy: number, vol: number): 0 | 1 | 2 | 3 {
  const b = part.body, sh = part.shape, s = part.scale, g = sh.grid;
  if (!g) return 0;
  const p = b.getPosition(), an = b.getAngle(), c = Math.cos(an), sn = Math.sin(an);
  const dx = wx - p.x, dy = wy - p.y;
  const lx = (c * dx + sn * dy) / s, ly = (-sn * dx + c * dy) / s;
  const i = Math.floor((lx - g.x0) / sh.cell), j = Math.floor((ly - g.y0) / sh.cell);
  if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return 0;
  const k = j * g.nx + i;
  if (g.kind[k] === 1) return 1;
  bind(h, sh);
  const bin = holdAt(sh, h.phi);
  const id = bin.comp[k];
  if (!id) return 0;
  const o = bin.comps[id - 1], add = vol / (s * s);
  let V = 0;
  for (let t = 0; t < o.idx.length; t++) V += h.w![o.idx[t]];
  if (V + add > o.cap) return 3;
  h.w![o.idx[0]] += add; h.total += add;
  return 2;
}

// 往槽里加水（工具、测试用）：加到最大的那个槽
export function addWater(h: Hold, part: Part, vol: number): number {
  bind(h, part.shape);
  const bin = holdAt(part.shape, h.phi);
  let best: HoldComp | null = null;
  for (const o of bin.comps) if (!best || o.cap > best.cap) best = o;
  if (!best) return 0;
  const add = vol / (part.scale * part.scale);
  h.w![best.idx[0]] += add; h.total += add;
  return vol;
}

// 画面用：槽里每一块水的多边形和水面线（世界坐标）。[{ poly: [x0, y0, x1, y1, ...], line: [x0, y0, x1, y1] }]
// level：车所在水池的水面高度（没有就不传）。槽沿已经没在池水里的槽和池子连成一片，不单独画
export function holdShapes(h: Hold, part: Part, level?: number | null) {
  const res: { poly: number[]; line: number[] }[] = [];
  if (!h.bin || h.total <= 0) return res;
  const b = part.body, s = part.scale, cs = part.shape.cell;
  const p = b.getPosition(), an = b.getAngle(), c = Math.cos(an), sn = Math.sin(an);
  const phi = h.bin.phi, pc = Math.cos(phi), ps = Math.sin(phi);
  // (u 沿水面, 高度) → 局部 → 世界
  const toW = (u: number, hh: number, arr: number[]) => {
    const x = (u * pc - hh * ps) * s, y = (u * ps + hh * pc) * s;
    arr.push(p.x + c * x - sn * y, p.y + sn * x + c * y);
  };
  h.bin.comps.forEach((o, ci) => {
    const V = h.vol[ci] || 0;
    if (V < 1e-5) return;
    if (level != null && p.y + s * (sn * o.rimX + c * o.rimY) < level) return;
    const L = levelOf(o, V, cs);
    // 按 u 分列，每列取最低的格子底，得到水底的轮廓
    let u0 = Infinity, u1 = -Infinity;
    const cols = new Map<number, number>();
    for (let t = 0; t < o.h.length; t++) {
      if (o.h[t] - cs / 2 >= L) break;
      const u = o.x[t] * pc + o.y[t] * ps;
      if (u < u0) u0 = u; if (u > u1) u1 = u;
      const key = Math.round(u / cs), bot = o.h[t] - cs / 2;
      if (!cols.has(key) || bot < cols.get(key)!) cols.set(key, bot);
    }
    if (u0 > u1) return;
    const keys = Array.from(cols.keys()).sort((x, y) => y - x);
    const poly: number[] = [], line: number[] = [];
    toW(u0 - cs / 2, L, poly); toW(u1 + cs / 2, L, poly);
    // 两头的列伸到半格外，贴住槽壁
    toW(u1 + cs / 2, Math.min(L, cols.get(keys[0])!), poly);
    for (const key of keys) toW(key * cs, Math.min(L, cols.get(key)!), poly);
    toW(u0 - cs / 2, Math.min(L, cols.get(keys[keys.length - 1])!), poly);
    toW(u0 - cs / 2, L, line); toW(u1 + cs / 2, L, line);
    res.push({ poly, line });
  });
  return res;
}

