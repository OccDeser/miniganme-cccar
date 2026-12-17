// 零件的“水性”，给造车界面看：traits(spec, role)。不跑物理、不算力，只用几何事实：
//   质量（墨盖住的面积 × 墨的密度）、气舱面积（闭合笔画围住的、水进不去的面积）、凹槽容量（开口朝上能盛水的面积），
// 加一个浮沉预估：整车（这个车身 + 一对参考圆轮）排开的水够不够托起自己——阿基米德，按面积比。
// 粒子水离刚体表面总隔着一层空隙，排开的面积按“物理夹具外扩 WATER_GAP”算（湿面积），托力系数 FLOAT_LIFT——
// 两个数都是拿全部预设车（11 种轮 × 11 种车身）在 5 米深水箱里跑引擎拟合的，见 docs/physics.md；
// tools/traits-test.js 把预设车放进水箱跑引擎，断言预估和引擎一致。
//   车身（role = 'body'）：
//     浮沉：浮 = 凹槽灌满水也浮着（靠气舱）；半浮 = 凹槽空着才浮（像船，接多了雨或者进了水就沉）；沉 = 怎么都沉
//     吃水：浮着时车身最低点在水面下多深（按面积找平衡水线），沉的是 null
//     接雨量：车身端正时凹槽能盛多少个水粒子
//   轮子（role = 'rear' / 'front' / 'wheel'）：
//     划水：伸在外面的辐条有多长（笔画在径向上的长度，围成鼓的外圈不算）——桨叶多就划得快
//     平地抓地：在平地上滚一圈，轴心忽高忽低多少（平稳 / 一般 / 颠簸）
//     浮：自己就是浮筒（气舱够大）
// 返回的对象是缓存的，别改它。形状无效时返回 null。
import C = require('./config');
import { particleArea } from './fluid';
import { fromStroke, inkAndAir, partShape } from './shape';
import type { PartSpec, Pt, Role, Shape, ShapeRole } from './types';

export interface BodyTraits {
  role: 'body'; 浮沉: '浮' | '半浮' | '沉'; 吃水: string; 接雨量: string;
  draft: number | null; rain: number; capacity: number; mass: number; air: number; text: string;
}
export interface WheelTraits {
  role: 'wheel'; 划水: string; 平地抓地: string; 浮: boolean;
  blade: number; bump: number; mass: number; air: number; text: string;
}
export type Traits = BodyTraits | WheelTraits;

// 算车身浮沉时配的参考轮子：半径 0.8 米的圆
const REF_WHEEL = () => fromStroke(Array.from({ length: 61 }, (_, i): Pt => [0.8 * Math.cos(i / 60 * 2 * Math.PI), 0.8 * Math.sin(i / 60 * 2 * Math.PI)]), 'wheel')!;
const level = (v: number, a: number, b: number, s: string | string[]) => (v >= b ? s[2] : v >= a ? s[1] : s[0]);
// 引擎里每平方米湿面积的托力（千克）：名义密度 × FLOAT_LIFT
export const liftDensity = () => C.INK_DENSITY / C.INK_SG * C.FLOAT_LIFT;
// 湿面积：物理夹具（笔画半宽 STROKE_PHYS_TH）外扩 WATER_GAP 之后，墨 + 气舱的面积（不含开口凹槽）
const wetCache = new WeakMap<Shape, number>();
export function wetArea(sh: Shape): number {
  let v = wetCache.get(sh);
  if (v == null) { const d = inkAndAir(sh.segs, Math.min(sh.th, C.STROKE_PHYS_TH) + C.WATER_GAP); v = d.ink + d.air; wetCache.set(sh, v); }
  return v;
}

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

// 整车浮沉预估：body + 两个 wheel。返回 浮 / 半浮 / 沉。water：车里已经装了多少千克水
export function floatOf(body: Shape, wheel: Shape, water?: number): BodyTraits['浮沉'] {
  const rho = liftDensity(), M = body.mass + 2 * wheel.mass + (water || 0);
  const sealed = wetArea(body) + 2 * wetArea(wheel);   // 凹槽灌满水时排开的面积
  if (M < rho * sealed) return '浮';
  if (M < rho * (sealed + body.cavityArea * C.CAVITY_LIFT)) return '半浮';
  return '沉';
}

// 平衡水线（车身局部高度，车端正）：水线以下的墨、气舱（和空的凹槽）面积 × 水的托力 = 整车质量。浮不起来返回 null
function waterline(bs: Shape, ws: Shape, withCavity: boolean): number | null {
  const rho = liftDensity(), M = bs.mass + 2 * ws.mass;
  const below = (sh: Shape, L: number, dy: number, cav: boolean) => {
    let n = 0;
    const X = sh.cells, cs = sh.cell;
    for (let i = 0; i < X.n; i++) {
      const k = X.kind[i];
      if (k === 3 && !cav) continue;
      const f = Math.max(0, Math.min(1, (L - X.y[i] - dy) / cs + 0.5));
      n += f;
    }
    return n * cs * cs;
  };
  // 格子数的面积和细网格的面积不完全一样，按比例校一下；很细的字（如「一」）格子里没有墨，就把湿面积按高度均摊
  const part = (sh: Shape, cav: boolean, dy: number) => {
    const coarse = below(sh, 1e9, 0, cav), fine = wetArea(sh) + (cav ? sh.cavityArea * C.CAVITY_LIFT : 0);
    if (coarse > 0) return (L: number) => below(sh, L, dy, cav) * fine / coarse;
    const y0 = sh.bbox.y0 + dy, h = Math.max(1e-6, sh.bbox.y1 - sh.bbox.y0);
    return (L: number) => fine * Math.max(0, Math.min(1, (L - y0) / h));
  };
  const db = part(bs, withCavity, 0), dw = part(ws, false, bs.axleY);
  const disp = (L: number) => db(L) + 2 * dw(L);
  let lo = bs.bbox.y0 - 2 * ws.reach, hi = Math.max(bs.bbox.y1 + bs.th, bs.axleY + ws.reach);   // 车身顶和轮顶取高的
  if (rho * disp(hi) < M) return null;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (rho * disp(m) < M) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

function bodyTraits(bs: Shape): BodyTraits {
  const ws = REF_WHEEL();
  const f = floatOf(bs, ws);
  const L = f === '沉' ? null : waterline(bs, ws, f === '半浮');
  const draft = L == null ? null : L - bs.bbox.y0;
  const drops = Math.round(bs.cavityArea / particleArea());
  const t: BodyTraits = {
    role: 'body',
    浮沉: f,
    吃水: draft == null ? '沉底' : level(draft, 0.6, 0.8, '浅中深'),
    接雨量: drops === 0 ? '不接' : level(bs.cavityArea, 0.8, 2.5, '少中多'),
    draft,                 // 米；沉的是 null
    rain: drops,           // 端正时最多盛多少个水粒子
    capacity: bs.cavityArea,   // 平方米
    mass: bs.mass, air: bs.airArea,
    text: '',
  };
  t.text = (f === '沉' ? '沉' : f + ' · 吃水' + t.吃水) + ' · 接雨' + t.接雨量;
  return t;
}

// ---------------------------------------------------------------- 轮子

// 桨叶长度：每段笔画在径向上的投影长度（辐条整段都是，贴着圆周的几乎没有）；围着气舱的笔画（鼓的外圈）不算
export function bladeOf(ws: Shape): number {
  let blade = 0;
  for (const s of ws.segs) {
    const mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2, r = Math.hypot(mx, my);
    if (r < 1e-6) continue;
    const dx = s[2] - s[0], dy = s[3] - s[1];
    blade += Math.abs(dx * mx + dy * my) / r;
  }
  // 闭合的轮子（鼓）：里面的水跟着转，外圈推不动水
  return ws.closed || ws.airArea > 0.3 ? blade * 0.25 : blade;
}

function wheelTraits(ws: Shape): WheelTraits {
  // 平地：轮子在地上转一圈，轴心高度 = 字形在“正下方”方向上伸出多远
  const N = 72;
  let hMin = Infinity, hMax = 0;
  for (let i = 0; i < N; i++) {
    const a = i / N * 2 * Math.PI, dx = Math.sin(a), dy = -Math.cos(a);
    let h = 0;
    for (const s of ws.segs) h = Math.max(h, s[0] * dx + s[1] * dy, s[2] * dx + s[3] * dy);
    h += ws.th;
    hMin = Math.min(hMin, h); hMax = Math.max(hMax, h);
  }
  const bump = (hMax - hMin) / hMax, blade = bladeOf(ws);
  const t: WheelTraits = {
    role: 'wheel',
    划水: level(blade, 1.5, 3.5, '弱中强'),
    平地抓地: level(-bump, -0.42, -0.3, ['颠簸', '一般', '平稳']),
    浮: (ws.strokeArea + ws.airArea) * liftDensity() > ws.mass,   // 封闭的轮子气舱够大，自己就是浮筒
    blade,                 // 米
    bump,                  // 轴心起伏 / 半径
    mass: ws.mass, air: ws.airArea,
    text: '',
  };
  t.text = '划水' + t.划水 + ' · 平地' + t.平地抓地 + (t.浮 ? ' · 会浮' : '');
  return t;
}
