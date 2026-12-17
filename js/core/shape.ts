// 把一个字变成物理形状。只看字形：
//   segs   每一笔拆成的直线段（碰撞体）
//   cells  把字框切成小格：实心（笔画）、封闭（被笔画围住，水进不去）、凹槽（开口朝上，能盛水）
// 质量、气舱、凹槽面积、重心从这些数据算，和字的意思无关。物理夹具（physics.ts）用 segs，浮沉估算（traits.ts）用格子和 segs。
import glyphs = require('./glyphs');
import C = require('./config');
import { preset } from './presets';
import type { PartSpec, Pt, Seg, Shape, ShapeRole } from './types';

// 道格拉斯-普克简化。simplify、rectify 也给界面画字用（界面里的字和车的零件是同一套几何笔画）
export function simplify(p: Pt[], eps: number): Pt[] {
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

// 在网格上分类：0 空、1 实心、2 封闭、3 凹槽（能接雨的积水区）
// segs 已在局部坐标（y 向上）；返回网格信息。
// 车身构建要调 12 次（另外 11 次算各倾角的容量），iOS 没有 JIT，所以这里全用类型化数组、不建闭包；
// 每一步的算术和逐格、逐段查的写法完全一样，结果逐位相同
function classify(segs: Seg[], th: number, cs: number, x0: number, y0: number, nx: number, ny: number): Uint8Array {
  const N = nx * ny, kind = new Uint8Array(N);
  // 实心格：离某一段的距离小于半宽。每段只查它外接框（加半宽，再多留一格）里的格子
  for (const s of segs) {
    const sx = s[0], sy = s[1], dx = s[2] - sx, dy = s[3] - sy;
    const l = dx * dx + dy * dy || 1e-9;
    const i0 = Math.max(0, Math.floor((Math.min(sx, s[2]) - th - x0) / cs - 0.5) - 1);
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(sx, s[2]) + th - x0) / cs - 0.5) + 1);
    const j0 = Math.max(0, Math.floor((Math.min(sy, s[3]) - th - y0) / cs - 0.5) - 1);
    const j1 = Math.min(ny - 1, Math.ceil((Math.max(sy, s[3]) + th - y0) / cs - 0.5) + 1);
    for (let j = j0; j <= j1; j++) {
      const y = y0 + (j + 0.5) * cs;
      for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) {
        if (kind[k]) continue;
        const x = x0 + (i + 0.5) * cs;
        let t = ((x - sx) * dx + (y - sy) * dy) / l;            // 格子中心到线段的距离
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        if (Math.hypot(x - sx - t * dx, y - sy - t * dy) < th) kind[k] = 1;
      }
    }
  }
  // 优先泛洪：从四条边进水，水位 = 路径上最高点（j 越大越高）。
  // 外面够不到的空格 = 封闭；水位高于自身的空格 = 凹槽候选。
  // 每个水位一个栈（用 next 串起来）；一格第一次被推进来时的水位就是它的最终水位，和处理顺序无关
  const level = new Int16Array(N).fill(-1), next = new Int32Array(N), head = new Int32Array(ny).fill(-1);
  const push = (k: number, h: number) => { if (level[k] < 0 && kind[k] === 0) { level[k] = h; next[k] = head[h]; head[h] = k; } };
  for (let j = 0; j < ny; j++) { push(j * nx, j); push(j * nx + nx - 1, j); }
  for (let i = 0; i < nx; i++) { push(i, 0); push((ny - 1) * nx + i, ny - 1); }
  for (let h = 0; h < ny; h++) {
    while (head[h] >= 0) {
      const k = head[h]; head[h] = next[k];
      const j = (k / nx) | 0, i = k - j * nx;
      let v: number, w: number;
      if (i > 0) { v = k - 1; if (level[v] < 0 && kind[v] === 0) { w = h > j ? h : j; level[v] = w; next[v] = head[w]; head[w] = v; } }
      if (i < nx - 1) { v = k + 1; if (level[v] < 0 && kind[v] === 0) { w = h > j ? h : j; level[v] = w; next[v] = head[w]; head[w] = v; } }
      if (j > 0) { v = k - nx; if (level[v] < 0 && kind[v] === 0) { w = h > j - 1 ? h : j - 1; level[v] = w; next[v] = head[w]; head[w] = v; } }
      if (j < ny - 1) { v = k + nx; if (level[v] < 0 && kind[v] === 0) { w = h > j + 1 ? h : j + 1; level[v] = w; next[v] = head[w]; head[w] = v; } }
    }
  }
  // 能直接淋到雨的格子（上方没有笔画）
  const sky = new Uint8Array(N);
  for (let i = 0; i < nx; i++) for (let j = ny - 1; j >= 0; j--) { if (kind[j * nx + i]) break; sky[j * nx + i] = 1; }
  // 积水格（空格且水位高于自身）按连通块检查：块里至少有一格能淋到雨才算凹槽
  const wet = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    if (kind[k] === 0 && level[k] < 0) kind[k] = 2;
    else if (kind[k] === 0 && level[k] > ((k / nx) | 0)) wet[k] = 1;
  }
  const seen = new Uint8Array(N), stack = new Int32Array(N), comp = new Int32Array(N);
  for (let k = 0; k < N; k++) {
    if (!wet[k] || seen[k]) continue;
    let sp = 0, cn = 0, open = false;
    stack[sp++] = k; seen[k] = 1;
    while (sp) {
      const u = stack[--sp]; comp[cn++] = u;
      if (sky[u]) open = true;
      const j = (u / nx) | 0, i = u - j * nx;
      if (i > 0 && !seen[u - 1] && wet[u - 1]) { seen[u - 1] = 1; stack[sp++] = u - 1; }
      if (i < nx - 1 && !seen[u + 1] && wet[u + 1]) { seen[u + 1] = 1; stack[sp++] = u + 1; }
      if (j > 0 && !seen[u - nx] && wet[u - nx]) { seen[u - nx] = 1; stack[sp++] = u - nx; }
      if (j < ny - 1 && !seen[u + nx] && wet[u + nx]) { seen[u + nx] = 1; stack[sp++] = u + nx; }
    }
    if (open) for (let c = 0; c < cn; c++) kind[comp[c]] = 3;
  }
  return kind;
}

// 字形规整：字库是楷体，横往右上斜、竖带弧、起笔收笔带小钩。车是“工程原型”，笔画要像机加的型材：
// 去掉起收笔的小钩（主笔顺着自己的方向补回长度）→ 合并几乎共线的相邻段 → 接近水平/竖直的段拉正 →
// 相近的横（y）、相近的竖（x）对齐成一条 → 端点离别的段近的，延长/截到那条线上（拐角闭合、丁字接严）。
// segs 是 [x0,y0,x1,y1]（米），size 是字形大小（车身长边 / 轮子直径）。返回新的 segs。
const DIR_H = 1, DIR_V = 2;
// 规整时的一段：a、b 是折线 l 上相邻的两个顶点（同一个数组，改它就是改折线），d 是方向（横、竖或都不是 0）
interface Edge { a: Pt; b: Pt; l: Pt[]; d: number }
// 端点要吸附到哪儿：[横/竖线, 1 改 y / 0 改 x] 或 [null, 斜线上最近的点 x, y]
type Snap = [Edge, 0 | 1] | [null, number, number];
export function rectify(segs: Seg[], size: number): Seg[] {
  const tol = Math.sin(16 * Math.PI / 180);
  const len = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  // segs → 折线（首尾相接的段拼回去）
  const lines: Pt[][] = [];
  let cur: Pt[] | null = null;
  for (const s of segs) {
    if (cur) {
      const l = cur[cur.length - 1];
      if (Math.abs(l[0] - s[0]) < 1e-9 && Math.abs(l[1] - s[1]) < 1e-9) { cur.push([s[2], s[3]]); continue; }
    }
    cur = [[s[0], s[1]], [s[2], s[3]]];
    lines.push(cur);
  }
  // 1) 起收笔的小钩
  const hook = size * 0.09;
  const trim = (l: Pt[]) => {
    const orig = l[0].slice();
    let cut = false;
    while (l.length > 2 && len(l[0], l[1]) < hook) { l.shift(); cut = true; }
    if (!cut) return;
    const a = l[0], b = l[1], L = len(a, b) || 1, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L;
    const p = Math.max(0, (a[0] - orig[0]) * dx + (a[1] - orig[1]) * dy);
    a[0] -= dx * p; a[1] -= dy * p;
  };
  for (const l of lines) { trim(l); l.reverse(); trim(l); l.reverse(); }
  // 2) 几乎共线的相邻段
  for (const l of lines) for (let i = 1; i < l.length - 1;) {
    const a = l[i - 1], b = l[i], c = l[i + 1];
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    if (Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))) < 0.35) l.splice(i, 1); else i++;
  }
  // 3) 拉正（同一折线里相邻顶点共享：横改 y、竖改 x，互不冲突）
  for (let it = 0; it < 3; it++) for (const l of lines) for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], L = len(a, b) || 1;
    if (Math.abs(b[1] - a[1]) / L < tol) { const y = (a[1] + b[1]) / 2; a[1] = b[1] = y; }
    else if (Math.abs(b[0] - a[0]) / L < tol) { const x = (a[0] + b[0]) / 2; a[0] = b[0] = x; }
  }
  const dirOf = (a: Pt, b: Pt) => (a[1] === b[1] && a[0] !== b[0] ? DIR_H : a[0] === b[0] && a[1] !== b[1] ? DIR_V : 0);
  const list = () => {
    const o: Edge[] = [];
    for (const l of lines) for (let i = 1; i < l.length; i++) o.push({ a: l[i - 1], b: l[i], l, d: dirOf(l[i - 1], l[i]) });
    return o;
  };
  // 4) 跨笔画对齐
  const cluster = (axis: 0 | 1, d: number) => {
    const items = list().filter(t => t.d === d).sort((p, q) => p.a[axis] - q.a[axis]);
    let g: Edge[] = [];
    const flush = () => {
      if (!g.length) return;
      const v = g.reduce((t, x) => t + x.a[axis], 0) / g.length;
      for (const x of g) x.a[axis] = x.b[axis] = v;
      g = [];
    };
    for (const t of items) { if (g.length && t.a[axis] - g[g.length - 1].a[axis] > size * 0.06) flush(); g.push(t); }
    flush();
  };
  cluster(1, DIR_H); cluster(0, DIR_V);
  // 5) 拐角闭合、丁字吸附
  const near = size * 0.12;
  const isEnd = (p: Pt, l: Pt[]) => p === l[0] || p === l[l.length - 1];
  const extendTo = (t: Edge, v: number) => {   // 横/竖线在拐角处不够长就拉长（只动它自己的端点）
    const ax = t.d === DIR_H ? 0 : 1;
    const lo = t.a[ax] < t.b[ax] ? t.a : t.b, hi = lo === t.a ? t.b : t.a;
    if (v < lo[ax] && isEnd(lo, t.l)) lo[ax] = v;
    if (v > hi[ax] && isEnd(hi, t.l)) hi[ax] = v;
  };
  for (let it = 0; it < 2; it++) {
    const all = list();
    for (const s of all) for (const e of [s.a, s.b]) {
      if (!isEnd(e, s.l)) continue;
      let best: Snap | null = null, bd = near;
      for (const t of all) {
        if (t.l === s.l) continue;
        if (s.d === DIR_V && t.d === DIR_H) {
          const d = Math.abs(e[1] - t.a[1]);
          if (e[0] >= Math.min(t.a[0], t.b[0]) - near && e[0] <= Math.max(t.a[0], t.b[0]) + near && d < bd) { bd = d; best = [t, 1]; }
        } else if (s.d === DIR_H && t.d === DIR_V) {
          const d = Math.abs(e[0] - t.a[0]);
          if (e[1] >= Math.min(t.a[1], t.b[1]) - near && e[1] <= Math.max(t.a[1], t.b[1]) + near && d < bd) { bd = d; best = [t, 0]; }
        } else {
          const dx = t.b[0] - t.a[0], dy = t.b[1] - t.a[1], L2 = dx * dx + dy * dy || 1;
          const u = Math.max(0, Math.min(1, ((e[0] - t.a[0]) * dx + (e[1] - t.a[1]) * dy) / L2));
          const px = t.a[0] + dx * u, py = t.a[1] + dy * u, d = Math.hypot(e[0] - px, e[1] - py);
          if (d < bd * 0.6) { bd = d / 0.6; best = [null, px, py]; }
        }
      }
      if (!best) continue;
      if (best[0] && best[1] === 1) { e[1] = best[0].a[1]; extendTo(best[0], e[0]); }
      else if (best[0]) { e[0] = best[0].a[0]; extendTo(best[0], e[1]); }
      else { e[0] = best[1]; e[1] = best[2]; }
    }
  }
  const out: Seg[] = [];
  for (const l of lines) for (let i = 1; i < l.length; i++) if (len(l[i - 1], l[i]) > 1e-4) out.push([l[i - 1][0], l[i - 1][1], l[i][0], l[i][1]]);
  return out;
}

const cache = new Map<string, Shape>();

// role: 'wheel' 或 'body'。字库里没有这个字返回 null
export function buildShape(ch: string, role: ShapeRole): Shape | null {
  const key = ch + role;
  const hit = cache.get(key);
  if (hit) return hit;
  const raw = glyphs.strokesOf(ch) as Pt[][] | null;   // 笔画：[[x, y], ...]，0–1024、y 向下
  if (!raw) return null;
  const wheel = role === 'wheel';
  let th = wheel ? C.WHEEL_HALF_THICK : C.BODY_HALF_THICK;

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of raw) for (const [x, y] of s) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  let scale: number;
  if (wheel) {
    // 轮子：最远的笔画点到中心 = 轮半径，所有字一样大
    let m = 0;
    for (const s of raw) for (const [x, y] of s) m = Math.max(m, Math.hypot(x - cx, y - cy));
    scale = C.WHEEL_RADIUS / (m || 1);
  } else {
    // 车身：长边 = 车身尺寸
    scale = C.BODY_SIZE / (Math.max(x1 - x0, y1 - y0) || 1);
  }
  const strokes = raw.map(s => s.map(([x, y]): Pt => [(x - cx) * scale, -(y - cy) * scale]));

  // 拆成线段；太复杂的字逐步放宽简化，控制碰撞体数量
  let segs: Seg[] = [], eps = 0.03;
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
  // 规整成几何笔画，再按复杂度加粗
  const nRaw = segs.length;
  segs = rectify(segs, wheel ? C.WHEEL_RADIUS * 2 : C.BODY_SIZE);
  th *= Math.max(C.THICK_MIN, Math.min(C.THICK_MAX, C.THICK_MAX + 0.3 - C.THICK_SLOPE * nRaw));

  const shape = finish(segs, th, role, { char: ch, strokes, axleY: wheel ? 0 : null });
  cache.set(key, shape);
  return shape;
}


// ---------------------------------------------------------------- 共用：线段 → 物理形状

// 笔画盖住的面积（并集）和密封气舱的面积：在细网格（INK_CELL）上数离某一段不到半宽 th 的格子（每段只查它外接框里的格子，
// 已经盖住的跳过），再从网格四边往里泛洪，外面的水够不到的空格就是气舱。质量、浮沉预估都用这两个数
export function inkAndAir(segs: Seg[], th: number): { ink: number; air: number } {
  if (!segs.length) return { ink: 0, air: 0 };
  const h = C.INK_CELL;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segs) { x0 = Math.min(x0, s[0], s[2]); x1 = Math.max(x1, s[0], s[2]); y0 = Math.min(y0, s[1], s[3]); y1 = Math.max(y1, s[1], s[3]); }
  x0 -= th + h; y0 -= th + h;
  const nx = Math.ceil((x1 + th + h - x0) / h), ny = Math.ceil((y1 + th + h - y0) / h);
  const on = new Uint8Array(nx * ny), t2 = th * th;
  let n = 0;
  for (const s of segs) {
    const sx = s[0], sy = s[1], dx = s[2] - sx, dy = s[3] - sy, l = dx * dx + dy * dy || 1e-12;
    const i0 = Math.max(0, Math.floor((Math.min(sx, s[2]) - th - x0) / h)), i1 = Math.min(nx - 1, Math.ceil((Math.max(sx, s[2]) + th - x0) / h));
    const j0 = Math.max(0, Math.floor((Math.min(sy, s[3]) - th - y0) / h)), j1 = Math.min(ny - 1, Math.ceil((Math.max(sy, s[3]) + th - y0) / h));
    for (let j = j0; j <= j1; j++) {
      const y = y0 + (j + 0.5) * h - sy;
      for (let i = i0, k = j * nx + i0; i <= i1; i++, k++) {
        if (on[k]) continue;
        const x = x0 + (i + 0.5) * h - sx;
        let t = (x * dx + y * dy) / l;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - t * dx, ey = y - t * dy;
        if (ex * ex + ey * ey < t2) { on[k] = 1; n++; }
      }
    }
  }
  // 泛洪：on 里 2 = 外面的水够得到
  const stack = new Int32Array(nx * ny);
  let sp = 0, out = 0;
  const seed = (k: number) => { if (!on[k]) { on[k] = 2; stack[sp++] = k; } };
  for (let i = 0; i < nx; i++) { seed(i); seed((ny - 1) * nx + i); }
  for (let j = 0; j < ny; j++) { seed(j * nx); seed(j * nx + nx - 1); }
  while (sp) {
    const k = stack[--sp], j = (k / nx) | 0, i = k - j * nx;
    out++;
    if (i > 0) seed(k - 1);
    if (i < nx - 1) seed(k + 1);
    if (j > 0) seed(k - nx);
    if (j < ny - 1) seed(k + nx);
  }
  return { ink: n * h * h, air: (nx * ny - n - out) * h * h };
}
// segs 局部坐标（米，y 向上），th 半宽。extra：char、strokes、axleY（车身轮轴高度，null = 车身底边）、points、closed
interface FinishExtra { char?: string; id?: string; strokes: Pt[][]; points?: Pt[]; closed?: boolean; axleY: number | null }
function finish(segs: Seg[], th: number, role: ShapeRole, extra: FinishExtra): Shape {
  const wheel = role === 'wheel';
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity, reach = 0;
  for (const s of segs) {
    bx0 = Math.min(bx0, s[0], s[2]); bx1 = Math.max(bx1, s[0], s[2]);
    by0 = Math.min(by0, s[1], s[3]); by1 = Math.max(by1, s[1], s[3]);
    reach = Math.max(reach, Math.hypot(s[0], s[1]), Math.hypot(s[2], s[3]));
  }
  bx0 -= th; by0 -= th; bx1 += th; by1 += th; reach += th;
  const cs = wheel ? C.WHEEL_CELL : C.BODY_CELL;
  const nx = Math.max(1, Math.ceil((bx1 - bx0) / cs) + 2), ny = Math.max(1, Math.ceil((by1 - by0) / cs) + 2);
  const gx0 = bx0 - cs, gy0 = by0 - cs;
  const kind = classify(segs, th, cs, gx0, gy0, nx, ny);

  const cellsX: number[] = [], cellsY: number[] = [], cellsK: number[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = kind[j * nx + i];
    if (!k) continue;
    if (wheel && k === 3) continue;        // 轮子在转，凹槽存不住水，不算浮力
    cellsX.push(gx0 + (i + 0.5) * cs); cellsY.push(gy0 + (j + 0.5) * cs); cellsK.push(k);
  }
  // 凹槽格按高度从低到高排，雨水从底部往上填
  const cavity: number[] = [];
  cellsK.forEach((k, i) => { if (k === 3) cavity.push(i); });
  cavity.sort((a, b) => cellsY[a] - cellsY[b]);

  // 墨的面积 = 笔画盖住的面积（离某一段不到半宽的地方，重叠的只算一次：往返的辐条、交叉的笔画不重复算）；
  // 质量 = 面积 × 墨的面密度。重心按笔画长度均匀分布
  let len = 0, mx = 0, my = 0;
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i], l = Math.hypot(g[2] - g[0], g[3] - g[1]);
    len += l; mx += l * (g[0] + g[2]) / 2; my += l * (g[1] + g[3]) / 2;
  }
  const fine = inkAndAir(segs, th), area = fine.ink;
  const shape: Shape = Object.assign({
    char: null as string | null, role, th, strokes: [] as Pt[][], segs,
    bbox: { x0: bx0, y0: by0, x1: bx1, y1: by1 },
    cells: { x: Float32Array.from(cellsX), y: Float32Array.from(cellsY), kind: Uint8Array.from(cellsK), n: cellsK.length },
    cellArea: cs * cs,
    grid: { x0: gx0, y0: gy0, nx, ny, kind },  // 整张网格：fluid.ts 判断粒子在不在车身凹槽里、往凹槽里倒水时用
    cell: cs,
    cavity,                                   // 车身端正时的凹槽格序号（低到高）
    cavityArea: cavity.length * cs * cs,      // 车身端正时的凹槽面积（粗算；准确的容量用 water.capacity）
    strokeArea: area,
    inkLength: len,
    mass: area * C.INK_DENSITY,               // 零件的质量（千克）
    reach,                                    // 离局部原点（轮子是轮轴）最远的距离，含笔画半宽
    centroid: { x: mx / (len || 1), y: my / (len || 1) },
  }, extra, {
    axleY: extra.axleY == null ? (wheel ? 0 : by0 + th - C.BODY_LIFT) : extra.axleY,   // 字形车身：轮轴在车身底边（往下 BODY_LIFT）
    airArea: fine.air,                        // 密封气舱的面积（细网格算的，比 cells 里的封闭格准）
  });
  return shape;
}

// ---------------------------------------------------------------- 手绘零件：一笔画
// points：[[x, y], ...] 局部坐标（米，y 向上）。轮子以轮轴为原点；车身以前后轴连线的中点为原点，轴在 (±AXLE_X, 0)。
// 重采样、去手抖、简化成线段；终点离起点不到 CLOSE_GAP 就接上（闭合，里面是密封气舱）。笔画太短返回 null
function resample(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = [pts[0].slice() as Pt];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-9) continue;
    let t = step - carry;
    while (t <= l) { out.push([a[0] + (b[0] - a[0]) * t / l, a[1] + (b[1] - a[1]) * t / l]); t += step; }
    carry = l - (t - step);
  }
  const last = pts[pts.length - 1], o = out[out.length - 1];
  if (Math.hypot(last[0] - o[0], last[1] - o[1]) > step * 0.3) out.push(last.slice() as Pt);
  return out;
}
function smoothPts(p: Pt[], closed: boolean, passes: number): Pt[] {
  for (let k = 0; k < passes; k++) {
    const q = p.map(v => v.slice() as Pt), n = p.length;
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const a = p[(i - 1 + n) % n], b = p[(i + 1) % n];
      q[i][0] = (a[0] + 2 * p[i][0] + b[0]) / 4; q[i][1] = (a[1] + 2 * p[i][1] + b[1]) / 4;
    }
    p = q;
  }
  return p;
}
function strokeKey(points: Pt[], role: ShapeRole): string {
  let h = 2166136261 ^ points.length;
  for (const p of points) { h = Math.imul(h ^ Math.round(p[0] * 1000), 16777619); h = Math.imul(h ^ Math.round(p[1] * 1000), 16777619); }
  return 'd' + (h >>> 0).toString(36) + role;
}
export function fromStroke(points: Pt[] | null | undefined, role: ShapeRole): Shape | null {
  if (!points || points.length < 2) return null;
  const wheel = role === 'wheel';
  const key = strokeKey(points, role);
  const hit = cache.get(key);
  if (hit) return hit;
  // 限制在画板里
  const B = wheel ? { x0: -C.WHEEL_PAD, x1: C.WHEEL_PAD, y0: -C.WHEEL_PAD, y1: C.WHEEL_PAD } : C.BODY_PAD;
  let p = points.map(([x, y]): Pt => [Math.max(B.x0, Math.min(B.x1, x)), Math.max(B.y0, Math.min(B.y1, y))]);
  p = resample(p, 0.04);
  // 墨水有上限：超出的部分不要
  const maxLen = wheel ? C.INK_WHEEL : C.INK_BODY;
  let L = 0;
  for (let i = 1; i < p.length; i++) { L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (L > maxLen) { p = p.slice(0, i); break; } }
  if (L < C.MIN_STROKE || p.length < 3) return null;
  const gap = Math.hypot(p[p.length - 1][0] - p[0][0], p[p.length - 1][1] - p[0][1]);
  // 首尾挨着、而且真的围出了一块面积才算闭合（原路返回的辐条首尾也挨着，但围不出东西）
  let enclosed = 0;
  for (let i = 0, n = p.length; i < n; i++) { const u = p[i], v = p[(i + 1) % n]; enclosed += u[0] * v[1] - v[0] * u[1]; }
  const closed = gap < C.CLOSE_GAP && L > C.CLOSE_GAP * 5 && Math.abs(enclosed / 2) > 0.08;
  if (closed) p.pop();
  p = smoothPts(p, closed, 3);
  if (closed) p.push(p[0].slice() as Pt);
  // 简化成线段（段数有上限）
  let segs: Seg[] = [], eps = 0.018;
  for (let tries = 0; tries < 8; tries++) {
    // 闭合的折线首尾是同一点，道格拉斯-普克的基线退化：从离起点最远的点切成两半分别简化
    let r: Pt[];
    if (closed) {
      let far = 1, fd = 0;
      for (let i = 1; i < p.length - 1; i++) { const d = Math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1]); if (d > fd) { fd = d; far = i; } }
      r = simplify(p.slice(0, far + 1), eps).concat(simplify(p.slice(far), eps).slice(1));
    } else r = simplify(p, eps);
    segs = [];
    for (let i = 1; i < r.length; i++) if (Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]) > 1e-4) segs.push([r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]]);
    if (segs.length <= C.MAX_SEGMENTS) break;
    eps *= 1.5;
  }
  const th = wheel ? C.DRAW_WHEEL_TH : C.DRAW_BODY_TH;
  const shape = finish(segs, th, role, { id: key, strokes: [p], points: p, closed, axleY: 0 });
  cache.set(key, shape);
  return shape;
}

// 零件说明 → 形状：一笔画 { pts: [[x, y], ...] }、预设名（'circle'、'box'，见 presets.ts）或字（旧的玩法和工具用）
export function partShape(spec: PartSpec | null | undefined, role: ShapeRole): Shape | null {
  if (!spec) return null;
  if (typeof spec === 'string' && /^[a-z]/.test(spec)) spec = preset(spec, role);
  if (!spec) return null;
  if (typeof spec === 'string') return buildShape(spec, role);
  return fromStroke(spec.pts, role);
}
