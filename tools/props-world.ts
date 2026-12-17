// 机关测试用的最小世界（#18 的新物理合并前先用这个）：b2World、地面链条、一个粒子系统（水）、一辆简单的车，加上画胶片。
// 车：车身是几段细长多边形（一笔画的样子），两个轮子用 WheelJoint 接在车身上（马达 + 悬挂）；整车质量可以指定。
import {
  b2World, b2Body, b2BodyType, b2PolygonShape, b2ChainShape, b2Vec2, b2WheelJointDef, b2WheelJoint, b2LinearStiffness,
} from '@box2d/core';
import { b2ParticleSystemDef, b2ParticleSystem, b2ParticleFlag } from '@box2d/particles/dist/particles/src';
import { createProps } from '../js/core/props';
import type { Props, PropDef, Pt } from '../js/core/props';

declare const require: (m: string) => any, __dirname: string;   // 没装 @types/node

export const R = 0.18;          // 水粒子半径
export const DT = 1 / 60;

export interface TestWorld {
  world: b2World; ps: b2ParticleSystem; ground: b2Body; line: Pt[]; it: number;
  props: Props | null; t: number; worldMs: number; propsMs: number; steps: number;
  step(): void;
}

// 地面：一条从左到右的折线（建链条时反过来绕：链条单面，法线在走向的右边，要朝上）
// pools：[x0, x1, level] 往折线和水面之间灌水，level 是静下来以后的水面
export function makeWorld(o: { line: Pt[]; pools?: [number, number, number][]; props?: PropDef[]; extra?: Pt[][] }): TestWorld {
  const world = b2World.Create({ x: 0, y: -10 });
  const ground = world.CreateBody();
  const chain = (line: Pt[]) => {
    const P = line.slice().reverse().map(p => new b2Vec2(p[0], p[1]));
    const n = P.length;
    const prev = new b2Vec2(P[0].x + 1, P[0].y), next = new b2Vec2(P[n - 1].x - 1, P[n - 1].y);
    ground.CreateFixture({ shape: new b2ChainShape().CreateChain(P, n, prev, next), friction: 0.9 });
  };
  chain(o.line);
  for (const l of o.extra || []) chain(l);
  const psd = new b2ParticleSystemDef();
  psd.radius = R; psd.density = 1; psd.dampingStrength = 0.2; psd.strictContactCheck = true;
  const ps = world.CreateParticleSystem(psd);
  if (o.pools && o.pools.length) fillPools(world, ps, o.line, o.pools);
  const tw: TestWorld = {
    world, ps, ground, line: o.line, it: world.CalculateReasonableParticleIterations(DT), props: null, t: 0, worldMs: 0, propsMs: 0, steps: 0,
    step() {
      const a = performance.now();
      world.Step(DT, { velocityIterations: 8, positionIterations: 3, particleIterations: tw.it });
      const b = performance.now();
      if (tw.props) tw.props.step(DT);
      const c = performance.now();
      tw.worldMs += b - a; tw.propsMs += c - b; tw.steps++;
      tw.t += DT;
    },
  };
  if (o.props) tw.props = createProps(world, ps, o.props, ground);
  return tw;
}
// 灌水：粒子水静下来会被压实（4 米深的池子一滴只占 0.5 × 间距²，差不多压掉一半），所以先按格子灌到 level，再一边走一边从上面补，直到静下来的水面到 level。
// 灌好的粒子位置按地形缓存，同一个水池下次直接摆上去
const POOLS = new Map<string, Pt[]>();
function fillPools(world: b2World, ps: b2ParticleSystem, line: Pt[], pools: [number, number, number][]) {
  const key = JSON.stringify([line, pools]), WATER = b2ParticleFlag.b2_waterParticle;
  const hit = POOLS.get(key);
  if (hit) { for (const [x, y] of hit) ps.CreateParticle({ flags: WATER, position: { x, y } }); return; }
  const s = ps.GetParticleStride();
  for (const [x0, x1, level] of pools) {
    for (let y = lineMin(line, x0, x1) - 20; y < level; y += s) {
      for (let x = x0 + s / 2; x < x1; x += s) {
        if (y > lineMin(line, x - R, x + R) + R * 0.9) ps.CreateParticle({ flags: WATER, position: { x, y } });
      }
    }
  }
  const surf = (x0: number, x1: number) => {
    const pos = ps.GetPositionBuffer(), ys: number[] = [];
    for (let i = 0; i < ps.GetParticleCount(); i++) if (pos[i].x > x0 && pos[i].x < x1) ys.push(pos[i].y);
    ys.sort((a, b) => b - a);
    const k = Math.max(1, Math.floor(ys.length / 10));
    return ys.slice(0, k).reduce((a, b) => a + b, 0) / k;
  };
  const it = world.CalculateReasonableParticleIterations(DT);
  for (let i = 0; i < 6 / DT; i++) {
    world.Step(DT, { velocityIterations: 8, positionIterations: 3, particleIterations: it });
    if (i % 20 || i > 4 / DT) continue;
    for (const [x0, x1, level] of pools) {
      if (surf(x0 + 0.5, x1 - 0.5) > level - 0.04) continue;
      for (let x = x0 + s; x < x1 - s / 2; x += s) ps.CreateParticle({ flags: WATER, position: { x, y: level + 0.3 } });
    }
  }
  const pos = ps.GetPositionBuffer(), out: Pt[] = [];
  for (let i = 0; i < ps.GetParticleCount(); i++) out.push([pos[i].x, pos[i].y]);
  POOLS.set(key, out);
}
export function lineY(line: Pt[], x: number): number {
  let best = -Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const [x0, y0] = line[i], [x1, y1] = line[i + 1];
    if (x < Math.min(x0, x1) || x > Math.max(x0, x1)) continue;
    best = Math.max(best, x1 === x0 ? Math.max(y0, y1) : y0 + (y1 - y0) * (x - x0) / (x1 - x0));
  }
  return best === -Infinity ? 0 : best;
}
function lineMin(line: Pt[], a: number, b: number): number {
  let m = -Infinity;
  for (let i = 0; i <= 4; i++) m = Math.max(m, lineY(line, a + (b - a) * i / 4));
  return m;
}

// ---------------------------------------------------------------- 测试车
export interface CarOpt { x: number; body?: 'box' | 'cup' | 'pan' | 'bar' | 'tray'; wheel?: 'circle' | 'paddle'; mass?: number; speed?: number; torque?: number; y?: number }
export interface Car {
  body: b2Body; wheels: b2Body[]; joints: b2WheelJoint[]; parts: b2Body[];
  mass(): number; drive(on: boolean, speed?: number): void; water(): number; x(): number; y(): number;
}
const TH = 0.12;
const circle = (r: number, n: number): Pt[] => Array.from({ length: n }, (_, i) => [r * Math.cos(i / n * 2 * Math.PI), r * Math.sin(i / n * 2 * Math.PI)] as Pt);
const SHAPES: Record<string, [Pt[], boolean]> = {
  box: [[[-1.6, -0.25], [1.6, -0.25], [1.6, 1.25], [-1.6, 1.25]], true],
  // 开口的槽架在轮子上面（轮子转起来不搅槽里的水）
  cup: [[[-1.7, 1.95], [-1.7, 0.65], [1.7, 0.65], [1.7, 1.95]], false],
  pan: [[[-1.7, 1.5], [-1.7, 0.65], [1.7, 0.65], [1.7, 1.5]], false],
  tray: [[[-1.7, 1.1], [-1.7, 0.65], [1.7, 0.65], [1.7, 1.1]], false],
  bar: [[[-1.9, 0.1], [1.9, 0.1]], false],
  circle: [circle(0.8, 16), true],
  paddle: [[[0, 0], [0.9, 0], [0, 0], [0.45, 0.78], [0, 0], [-0.45, 0.78], [0, 0], [-0.9, 0], [0, 0], [-0.45, -0.78], [0, 0], [0.45, -0.78]], false],
};
function strokeArea(name: string): number {
  const [pts, closed] = SHAPES[name], n = closed ? pts.length : pts.length - 1;
  let a = 0;
  for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += (Math.hypot(q[0] - p[0], q[1] - p[1]) + 2 * TH) * 2 * TH; }
  return a;
}
function stroke(world: b2World, name: string, x: number, y: number, dens: number, fr: number): b2Body {
  const b = world.CreateBody({ type: b2BodyType.b2_dynamicBody, position: { x, y } });
  const [pts, closed] = SHAPES[name], n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    b.CreateFixture({ shape: new b2PolygonShape().SetAsBox(l / 2 + TH, TH, { x: (a[0] + c[0]) / 2, y: (a[1] + c[1]) / 2 }, Math.atan2(dy, dx)), density: dens, friction: fr });
  }
  return b;
}
export function makeCar(tw: TestWorld, o: CarOpt): Car {
  const bodyN = o.body || 'box', wheelN = o.wheel || 'circle', AX = 1.45;
  const area = strokeArea(bodyN) + 2 * strokeArea(wheelN);
  const dens = (o.mass ?? 4) / area;
  const y0 = (o.y ?? lineY(tw.line, o.x)) + 0.82;
  const body = stroke(tw.world, bodyN, o.x, y0, dens, 0.5);
  const speed = o.speed ?? 6, torque = o.torque ?? Math.min(20, 5 * (o.mass ?? 4));   // 轻车扭矩小一点，免得原地翘头
  const wheels: b2Body[] = [], joints: b2WheelJoint[] = [];
  for (const s of [-1, 1]) {
    const w = stroke(tw.world, wheelN, o.x + s * AX, y0, dens, 1.0);
    const jd = new b2WheelJointDef();
    jd.Initialize(body, w, w.GetPosition(), { x: 0, y: 1 });
    jd.enableMotor = false; jd.motorSpeed = -speed; jd.maxMotorTorque = torque;
    b2LinearStiffness(jd, 4, 0.7, body, w);
    jd.enableLimit = true; jd.lowerTranslation = -0.25; jd.upperTranslation = 0.15;
    joints.push(tw.world.CreateJoint(jd));
    wheels.push(w);
  }
  const parts = [body, ...wheels];
  const inner = bodyN === 'cup' ? [-1.58, 0.77, 1.58, 1.95] : bodyN === 'pan' ? [-1.58, 0.77, 1.58, 1.5] : bodyN === 'tray' ? [-1.58, 0.77, 1.58, 1.1] : null;
  return {
    body, wheels, joints, parts,
    mass: () => parts.reduce((s, b) => s + b.GetMass(), 0),
    drive(on: boolean, sp?: number) { for (const j of joints) { j.EnableMotor(on); j.SetMotorSpeed(-(sp ?? speed)); } },
    water() {
      if (!inner) return 0;
      const pos = tw.ps.GetPositionBuffer(), n = tw.ps.GetParticleCount(), l = new b2Vec2();
      let k = 0;
      for (let i = 0; i < n; i++) { body.GetLocalPoint(pos[i], l); if (l.x > inner[0] && l.x < inner[2] && l.y > inner[1] && l.y < inner[3]) k++; }
      return k;
    },
    x: () => body.GetPosition().x, y: () => body.GetPosition().y,
  };
}
// 往车的槽里灌 n 滴水（槽底往上一层层排）
export function fillCar(tw: TestWorld, car: Car, n: number, inner: [number, number, number, number] = [-1.55, 0.8, 1.55, 1.9]) {
  const s = tw.ps.GetParticleStride();
  let k = 0;
  for (let y = inner[1] + R; y < inner[3] && k < n; y += s) {
    for (let x = inner[0] + R; x < inner[2] - R && k < n; x += s, k++) {
      const p = car.body.GetWorldPoint({ x, y }, new b2Vec2());
      tw.ps.CreateParticle({ flags: b2ParticleFlag.b2_waterParticle, position: p });
    }
  }
}

// ---------------------------------------------------------------- 胶片
// 每格：地面（混凝土色）、机关（props-view.js 的 drawProp）、车（夹具多边形）、水粒子；下面一行字
let drawProp: any = null;
export function loadArt() {
  if (drawProp) return;
  const path = require('path');
  const { GlobalFonts } = require('@napi-rs/canvas');
  const root = path.join(__dirname, '..');
  const faces: Record<string, string> = {};
  for (const k of ['title', 'body', 'mono']) if (GlobalFonts.registerFromPath(path.join(root, 'assets/fonts', k + '.ttf'), 'f_' + k)) faces[k] = 'f_' + k;
  require('../js/game/draw.js').setFonts(faces);
  drawProp = require('../js/game/props-view.js').drawProp;
}
export interface Cam { x: number; y: number; k: number; w: number; h: number }
export function frame(ctx: any, tw: TestWorld, cars: Car[], cam: Cam, label: string, ox: number, oy: number) {
  loadArt();
  const { k, w, h } = cam;
  const sx = (x: number) => ox + w / 2 + (x - cam.x) * k, sy = (y: number) => oy + h / 2 - (y - cam.y) * k;
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, w, h); ctx.clip();
  const g = ctx.createLinearGradient(0, oy, 0, oy + h);
  g.addColorStop(0, '#2b3444'); g.addColorStop(1, '#151a22');
  ctx.fillStyle = g; ctx.fillRect(ox, oy, w, h);
  // 地面
  const L = tw.line;
  ctx.beginPath();
  ctx.moveTo(sx(L[0][0]), oy + h + 10);
  for (const [x, y] of L) ctx.lineTo(sx(x), sy(y));
  ctx.lineTo(sx(L[L.length - 1][0]), oy + h + 10);
  ctx.closePath();
  ctx.fillStyle = '#6f747c'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#c9ced6'; ctx.stroke();
  // 机关
  if (tw.props) {
    const cm = { sx, sy, k, t: tw.t, theme: 'c1' };
    for (const p of tw.props.views()) drawProp(ctx, p, cm);
  }
  // 车
  for (const car of cars) for (const b of car.parts) {
    const xf = b.GetTransform();
    for (let f = b.GetFixtureList(); f; f = f.GetNext()) {
      const sh = f.GetShape() as b2PolygonShape;
      ctx.beginPath();
      for (let i = 0; i < sh.m_count; i++) {
        const v = sh.m_vertices[i], X = xf.q.c * v.x - xf.q.s * v.y + xf.p.x, Y = xf.q.s * v.x + xf.q.c * v.y + xf.p.y;
        i ? ctx.lineTo(sx(X), sy(Y)) : ctx.moveTo(sx(X), sy(Y));
      }
      ctx.closePath();
      ctx.fillStyle = b === car.body ? '#e9e9e4' : '#d6d6cf'; ctx.fill();
      ctx.lineWidth = 1; ctx.strokeStyle = '#4a4e56'; ctx.stroke();
    }
  }
  // 水
  const pos = tw.ps.GetPositionBuffer(), n = tw.ps.GetParticleCount();
  ctx.fillStyle = 'rgba(80,170,220,0.85)';
  for (let i = 0; i < n; i++) {
    const X = sx(pos[i].x), Y = sy(pos[i].y);
    if (X < ox - 10 || X > ox + w + 10 || Y < oy - 10 || Y > oy + h + 10) continue;
    ctx.beginPath(); ctx.arc(X, Y, R * k, 0, Math.PI * 2); ctx.fill();
  }
  // 字
  ctx.fillStyle = 'rgba(10,12,16,0.75)'; ctx.fillRect(ox, oy + h - 20, w, 20);
  ctx.fillStyle = '#f2f4f7'; ctx.font = '13px "Microsoft YaHei", f_mono, sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText(label, ox + 6, oy + h - 10);
  ctx.restore();
}
