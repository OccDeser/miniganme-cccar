// 预设零件：一笔画的点列（米，y 向上）。关卡的默认车、教程示范、工具（water-table、sim、verify）都用它。
//   轮子：以轮轴为原点，画板半边长 WHEEL_PAD（1 米）
//   车身：以前后轴连线中点为原点，轴在 (±AXLE_X, 0)，画板见 BODY_PAD
// 闭合的笔画（首尾相接）里面是密封气舱，会浮；开口朝上的笔画会接雨水。
import type { Pt, Role, ShapeRole } from './types';

/** 预设零件：一笔画 + 预设名 */
export interface Preset { pts: Pt[]; name: string }

const TAU = Math.PI * 2;
const loop = (n: number, f: (a: number) => Pt): Pt[] => { const p: Pt[] = []; for (let i = 0; i <= n; i++) p.push(f(i / n * TAU)); return p; };
const poly = (pts: Pt[]): Pt[] => pts.concat([pts[0]]);

// 往返辐条：从轴心出去、原路回来、转一个角度再出去……一笔画完
function spokes(n: number, r: number, bend: number): Pt[] {
  const p: Pt[] = [[0, 0]];
  for (let k = 0; k < n; k++) {
    const a = k / n * TAU;
    // bend：辐条末端往旋转反方向弯一点（像桨叶），0 = 直的
    p.push([r * 0.55 * Math.cos(a + bend * 0.4), r * 0.55 * Math.sin(a + bend * 0.4)]);
    p.push([r * Math.cos(a + bend), r * Math.sin(a + bend)]);
    p.push([r * 0.55 * Math.cos(a + bend * 0.4), r * 0.55 * Math.sin(a + bend * 0.4)]);
    p.push([0, 0]);
  }
  return p;
}

const W: Record<string, Pt[]> = {
  circle: loop(60, a => [0.8 * Math.cos(a), 0.8 * Math.sin(a)]),               // 圆轮：平地最稳，会浮，划水弱
  big: loop(64, a => [0.95 * Math.cos(a), 0.95 * Math.sin(a)]),                 // 大圆轮：离地高、浮得更好、更重
  small: loop(40, a => [0.55 * Math.cos(a), 0.55 * Math.sin(a)]),               // 小圆轮：轻，车身低
  gear: loop(96, a => { const r = 0.72 + 0.16 * Math.cos(a * 8); return [r * Math.cos(a), r * Math.sin(a)]; }),   // 齿轮：会浮也能划水
  square: poly([[0.7, 0.7], [-0.7, 0.7], [-0.7, -0.7], [0.7, -0.7]]),           // 方轮：颠簸，爬坡抓地
  triangle: poly([0, 1, 2].map((k): Pt => [0.9 * Math.cos(k / 3 * TAU + Math.PI / 2), 0.9 * Math.sin(k / 3 * TAU + Math.PI / 2)])),
  star: poly(Array.from({ length: 10 }, (_, k): Pt => { const r = k % 2 ? 0.42 : 0.92, a = k / 10 * TAU + Math.PI / 2; return [r * Math.cos(a), r * Math.sin(a)]; })),
  oval: loop(56, a => [0.9 * Math.cos(a), 0.55 * Math.sin(a)]),                // 椭圆：一高一低地颠
  paddle: spokes(6, 0.9, 0),                                                   // 桨轮：六根辐条，划水强，不浮
  hook: spokes(4, 0.9, -0.5),                                                  // 弯桨：四根弯辐条，划水更强，平地很颠
  cross: spokes(4, 0.85, 0),                                                   // 十字：轻，划水中等
};

const B: Record<string, Pt[]> = {
  box: poly([[-1.6, -0.25], [1.6, -0.25], [1.6, 1.25], [-1.6, 1.25]]),          // 方箱：大气舱，稳稳浮着，不接雨
  slab: poly([[-1.8, -0.2], [1.8, -0.2], [1.8, 0.35], [-1.8, 0.35]]),           // 扁箱：气舱小，吃水深
  hull: poly([[-2.0, 1.0], [-1.3, -0.35], [1.3, -0.35], [2.0, 1.0]]),           // 船身：上宽下窄的密封舱，浮得好
  bar: [[-1.9, 0.1], [1.9, 0.1]],                                              // 一根横梁：最轻，不浮，不接雨
  cup: [[-1.7, 1.4], [-1.7, -0.3], [1.7, -0.3], [1.7, 1.4]],                    // 开口槽：接很多雨，越接越重
  bucket: [[-1.1, 2.2], [-1.1, -0.3], [1.1, -0.3], [1.1, 2.2]],                 // 深桶：窄而深，接雨最多，重心高
  tray: [[-1.9, 0.5], [-1.9, -0.2], [1.9, -0.2], [1.9, 0.5]],                   // 浅盘：接一点雨就满
  wave: [[-1.9, 0.9], [-1.4, -0.2], [-0.5, -0.2], [0, 0.6], [0.5, -0.2], [1.4, -0.2], [1.9, 0.9]],   // 双槽：两个小水窝
  arch: Array.from({ length: 33 }, (_, i): Pt => { const a = Math.PI * (1 - i / 32); return [1.7 * Math.cos(a), -0.2 + 1.4 * Math.sin(a)]; }),   // 拱：倒扣的半圆，不接雨，不浮
  wedge: poly([[-1.8, -0.2], [1.8, -0.2], [-1.2, 1.3]]),                       // 楔形：前低后高的密封舱
  boat: [[-2.0, 1.2], [-2.0, -0.1], [-1.4, -0.35], [1.4, -0.35], [2.0, -0.1], [2.0, 1.2], [1.4, 1.2], [1.4, 0.3], [-1.4, 0.3], [-1.4, 1.2]],
  //   ↑ 船：开口的船舱，底下有一层“夹层”，接了雨也还能浮一阵（开口笔画，不算气舱，靠形状吃水）
};

export const NAMES: Record<string, string> = {
  circle: '圆轮', big: '大圆轮', small: '小圆轮', gear: '齿轮', square: '方轮', triangle: '三角轮', star: '星轮',
  oval: '椭圆轮', paddle: '桨轮', hook: '弯桨', cross: '十字轮',
  box: '方箱', slab: '扁箱', hull: '船身', bar: '横梁', cup: '水槽', bucket: '深桶', tray: '浅盘', wave: '双槽',
  arch: '拱', wedge: '楔形', boat: '船',
};

const isWheel = (role: Role | ShapeRole) => role !== 'body';
// 预设名 → { pts }；不认识返回 null
export function preset(name: string, role: Role | ShapeRole): Preset | null {
  const table = isWheel(role) ? W : B;
  const pts = table[name] || (isWheel(role) ? B : W)[name];
  return pts ? { pts, name } : null;
}

// 一辆预设车：{ rear, body, front } 都是预设名
export const car = (rear: string, body: string, front?: string): Record<Role, Preset | null> => ({ rear: preset(rear, 'rear'), body: preset(body, 'body'), front: preset(front || rear, 'front') });

export const WHEELS = W, BODIES = B, wheelNames = Object.keys(W), bodyNames = Object.keys(B);
