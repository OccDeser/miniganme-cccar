// 零件的“水性”，给界面用：traits(spec, role) 用 water.ts 同一套公式静态地算，不跑物理。spec 是字或一笔画 { pts }。
//   车身（role = 'body'）：配一对参考轮子（半径 0.8 米的圆轮）放进深水里，找浮力 = 重力的平衡吃水。
//     浮沉：浮 = 槽里灌满水也浮着（靠封闭气舱）；半浮 = 槽是空的才浮，接多了雨、槽沿没进水里就会进水沉下去；沉 = 怎么都沉
//     吃水：车身最低点在水面下多深（浅 / 中 / 深）
//     接雨量：车身端正时凹槽能盛多少雨滴
//   轮子（role = 'rear' / 'front' / 'wheel'）：
//     划水：轴在水下 0.5 米、车速 1 米/秒、按电机转速转一圈，平均往前推多大力（弱 / 中 / 强）
//     平地抓地：在平地上滚一圈，轴心忽高忽低多少（平稳 / 一般 / 颠簸）；鼓形的轮子还会浮
// 返回的对象是缓存的，别改它。形状无效时返回 null。
// （#18 换物理引擎以后要重写，类型先从简）
import C = require('./config');
import * as water from './water';
import { fromStroke, partShape } from './shape';
import type { HoldComp } from './water';
import type { PartSpec, Pt, Role, Shape, ShapeRole } from './types';

export interface BodyTraits {
  role: 'body'; 浮沉: '浮' | '半浮' | '沉'; 吃水: string; 接雨量: string;
  draft: number | null; rain: number; capacity: number; text: string;
}
export interface WheelTraits {
  role: 'wheel'; 划水: string; 平地抓地: string; 浮: boolean;
  thrust: number; torque: number; bump: number; text: string;
}
export type Traits = BodyTraits | WheelTraits;

const G = water.G;
// 算车身浮沉时配的参考轮子：半径 0.8 米的圆
const REF_WHEEL = () => fromStroke(Array.from({ length: 61 }, (_, i): Pt => [0.8 * Math.cos(i / 60 * 2 * Math.PI), 0.8 * Math.sin(i / 60 * 2 * Math.PI)]), 'wheel')!;
const PADDLE_DEPTH = 0.5;     // 算划水时轴在水下多深（浮着的车大概这么深）
const PADDLE_V = 1.0;         // 算划水时车速
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const level = (v: number, a: number, b: number, s: string | string[]) => (v >= b ? s[2] : v >= a ? s[1] : s[0]);

const cache = new Map<string | null, Traits | null>();

export function traits(spec: PartSpec, role: Role | ShapeRole): Traits | null {
  const wheel = role !== 'body';
  const sh = partShape(spec, wheel ? 'wheel' : 'body');
  const key = sh && (sh.id || ((wheel ? 'w' : 'b') + sh.char));
  if (sh && cache.has(key)) return cache.get(key)!;
  const t = sh ? (wheel ? wheelTraits(sh) : bodyTraits(sh)) : null;
  cache.set(key, t);
  return t;
}

// ---------------------------------------------------------------- 车身

// 水面在车身局部高度 L（车端正）时整车受的浮力（牛）。comps：哪些凹槽是空的（排开的水算浮力）
function lift(bs: Shape, ws: Shape, L: number, comps: HoldComp[] | null) {
  const ib = water.info(bs), iw = water.info(ws);
  const part = (sh: Shape, dy: number, mass: number, nInk: number) => {
    let F = 0;
    const a = sh.cell * sh.cell, inkF = mass * G / C.INK_SG / nInk;
    for (let i = 0; i < sh.cells.n; i++) {
      const k = sh.cells.kind[i];
      if (k === 3) continue;
      const f = clamp((L - sh.cells.y[i] - dy) / sh.cell + 0.5, 0, 1);
      if (f) F += (k === 1 ? inkF : C.BUOY_DENSITY * G * a) * f;
    }
    return F;
  };
  const axle = bs.axleY;
  let F = part(bs, 0, bs.mass, ib.nInk) + 2 * part(ws, axle, ws.mass, iw.nInk);
  if (comps) {
    const a = bs.cell * bs.cell;
    for (const o of comps) for (let t = 0; t < o.h.length; t++) {
      const f = clamp((L - o.h[t]) / bs.cell + 0.5, 0, 1);
      if (f <= 0) break;
      F += C.BUOY_DENSITY * G * a * f;
    }
  }
  return F;
}

// 平衡水位（车身局部高度）；浮不起来返回 null
function waterline(bs: Shape, ws: Shape, comps: HoldComp[] | null) {
  const W = (bs.mass + 2 * ws.mass) * G;
  let lo = bs.bbox.y0 - 2 * ws.reach, hi = bs.bbox.y1 + bs.th;
  if (lift(bs, ws, hi, comps) < W) return null;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (lift(bs, ws, m, comps) < W) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

function bodyTraits(bs: Shape): BodyTraits {
  const ws = REF_WHEEL();
  const bin = water.holdAt(bs, 0);
  const Lsealed = waterline(bs, ws, null);    // 槽里灌满了水：只剩墨和气舱
  // 槽是空的：槽沿在水面以下的槽会灌满，不算；去掉之后车更沉，可能又淹掉别的槽，算到不变为止
  let dry = bin.comps, Lempty: number | null = null;
  for (;;) {
    Lempty = dry.length ? waterline(bs, ws, dry) : Lsealed;
    if (Lempty == null) break;
    const keep = dry.filter(o => o.rimH > Lempty!);
    if (keep.length === dry.length) break;
    dry = keep;
  }
  let float: BodyTraits['浮沉'], L: number | null;
  if (Lsealed != null) { float = '浮'; L = Lempty != null ? Lempty : Lsealed; }
  else if (Lempty != null) { float = '半浮'; L = Lempty; }
  else { float = '沉'; L = null; }
  const draft = L == null ? null : L - bs.bbox.y0;
  const drops = Math.round(bin.cap / C.DROP_VOLUME);
  const t: BodyTraits = {
    role: 'body',
    浮沉: float,
    吃水: draft == null ? '沉底' : level(draft, 0.6, 0.8, '浅中深'),
    接雨量: drops === 0 ? '不接' : level(bin.cap, 0.12, 0.375, '少中多'),
    draft,                 // 米；沉的是 null
    rain: drops,           // 端正时最多盛多少滴
    capacity: bin.cap,     // 平方米
    text: '',
  };
  t.text = (float === '沉' ? '沉' : float + ' · 吃水' + t.吃水) + ' · 接雨' + t.接雨量;
  return t;
}

// ---------------------------------------------------------------- 轮子

function wheelTraits(ws: Shape): WheelTraits {
  // 划水：转一圈的平均推力
  const P = water.info(ws).pieces, o = { fx: 0, fy: 0, tq: 0 }, N = 72;
  let fx = 0, tq = 0;
  for (let i = 0; i < N; i++) {
    const a = i / N * 2 * Math.PI;
    o.fx = 0; o.fy = 0; o.tq = 0;
    water.paddle(P, 1, 0, -PADDLE_DEPTH, Math.cos(a), Math.sin(a), 0, -PADDLE_DEPTH, PADDLE_V, 0, -C.MOTOR_SPEED, 0, o);
    fx += o.fx; tq += o.tq;
  }
  fx /= N; tq /= N;
  // 平地：轮子在地上转一圈，轴心高度 = 字形在“正下方”方向上伸出多远
  let hMin = Infinity, hMax = 0;
  for (let i = 0; i < N; i++) {
    const a = i / N * 2 * Math.PI, dx = Math.sin(a), dy = -Math.cos(a);
    let h = 0;
    for (const s of ws.segs) h = Math.max(h, s[0] * dx + s[1] * dy, s[2] * dx + s[3] * dy);
    h += ws.th;
    hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
  }
  const bump = (hMax - hMin) / hMax;
  let air = 0;
  for (let i = 0; i < ws.cells.n; i++) if (ws.cells.kind[i] === 2) air++;
  air *= ws.cell * ws.cell;
  const t: WheelTraits = {
    role: 'wheel',
    划水: level(fx, 1.2, 2.8, '弱中强'),
    平地抓地: level(-bump, -0.42, -0.3, ['颠簸', '一般', '平稳']),
    浮: air * C.BUOY_DENSITY + ws.mass / C.INK_SG > ws.mass,   // 封闭的轮子气舱够大，自己就是浮筒
    thrust: fx,            // 牛
    torque: tq,            // 牛·米，水拖着轮子转的阻力矩（电机最多 MOTOR_TORQUE）
    bump,                  // 轴心起伏 / 半径
    text: '',
  };
  t.text = '划水' + t.划水 + ' · 平地' + t.平地抓地 + (t.浮 ? ' · 会浮' : '');
  return t;
}

