// 真机压力测试：LiquidFun 粒子水 + 一辆车 + 下雨，看手机上每步物理多少毫秒。
// 构建：node tools/device-bench/build.js，然后在微信开发者工具里打开 tools/device-bench 这个目录，预览到手机。
// 点屏幕上方左边：换粒子半径；上方右边：开关下雨；下方：开关水的绘制（区分物理和绘制的耗时）。
import { b2World, b2BodyType, b2PolygonShape, b2ChainShape, b2Vec2, b2Body, b2WheelJointDef, b2LinearStiffness } from '@box2d/core';
import { b2ParticleSystemDef, b2ParticleGroupDef, b2ParticleFlag, b2ParticleSystem } from '@box2d/particles/dist/particles/src';

declare const wx: any;
declare function requestAnimationFrame(cb: () => void): number;

const sys = wx.getSystemInfoSync();
const dpr = Math.min(2, sys.pixelRatio || 2);
const canvas = wx.createCanvas();
canvas.width = sys.windowWidth * dpr; canvas.height = sys.windowHeight * dpr;
const ctx = canvas.getContext('2d');
const VW = sys.windowWidth, VH = sys.windowHeight;
const water = wx.createCanvas(); water.width = canvas.width; water.height = canvas.height;
const wctx = water.getContext('2d');
const perf = wx.getPerformance ? wx.getPerformance() : null;
const now = (): number => (perf ? perf.now() : Date.now());

const RADII = [0.15, 0.18, 0.22];
let ri = 1, rainOn = true, drawWater = true;
const W = 16, D = 4, TH = 0.12, INK = 1.6;
let world: b2World, ps: b2ParticleSystem, car: b2Body, t = 0;

function strokeBody(pts: number[][], closed: boolean, x: number, y: number): b2Body {
  const b = world.CreateBody({ type: b2BodyType.b2_dynamicBody, position: { x, y } });
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy);
    b.CreateFixture({ shape: new b2PolygonShape().SetAsBox(l / 2 + TH * 0.5, TH, { x: (a[0] + c[0]) / 2, y: (a[1] + c[1]) / 2 }, Math.atan2(dy, dx)), density: INK, friction: 0.9 });
  }
  return b;
}

function build(): void {
  world = b2World.Create({ x: 0, y: -10 });
  const g = world.CreateBody();
  const P = [[-30, 0], [0, 0], [9, -D], [9 + W, -D], [18 + W, 0], [60 + W, 0]].reverse().map(p => new b2Vec2(p[0], p[1]));
  g.CreateFixture({ shape: new b2ChainShape().CreateChain(P, P.length, new b2Vec2(61 + W, 0), new b2Vec2(-31, 0)), friction: 0.9 });
  const psd = new b2ParticleSystemDef();
  psd.radius = RADII[ri]; psd.density = 1; psd.dampingStrength = 0.2; psd.strictContactCheck = true;
  ps = world.CreateParticleSystem(psd);
  ps.SetDestructionByAge(true);
  const gd = new b2ParticleGroupDef(); const fill = new b2PolygonShape();
  const top = -0.5, k = 9 / D;   // 岸坡每深 1 米横向 k 米
  fill.Set([new b2Vec2(9.05, -D + 0.02), new b2Vec2(9 + W - 0.05, -D + 0.02), new b2Vec2(18 + W - (-top) * k - 0.1, top), new b2Vec2((-top) * k + 0.1, top)]);
  gd.shape = fill; gd.flags = b2ParticleFlag.b2_waterParticle; ps.CreateParticleGroup(gd);
  // 车：桨轮 + 方箱
  const AX = 1.45, x0 = -8, y0 = 1.2;
  car = strokeBody([[-1.6, -0.25], [1.6, -0.25], [1.6, 1.25], [-1.6, 1.25]], true, x0, y0);
  const paddle = [[0, 0], [0.9, 0], [0, 0], [0.45, 0.78], [0, 0], [-0.45, 0.78], [0, 0], [-0.9, 0], [0, 0], [-0.45, -0.78], [0, 0], [0.45, -0.78]];
  for (const s of [-1, 1]) {
    const w = strokeBody(paddle, false, x0 + s * AX, y0);
    const jd = new b2WheelJointDef(); jd.Initialize(car, w, w.GetPosition(), { x: 0, y: 1 });
    jd.enableMotor = true; jd.motorSpeed = -6; jd.maxMotorTorque = 60;
    b2LinearStiffness(jd, 4, 0.7, car, w);
    jd.enableLimit = true; jd.lowerTranslation = -0.25; jd.upperTranslation = 0.15;
    world.CreateJoint(jd);
  }
  t = 0;
}
build();

const phys: number[] = [], draws: number[] = [], frames: number[] = [];
let last = now();
const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
const p95 = (a: number[]) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length * 0.95)] || 0; };
const push = (a: number[], v: number) => { a.push(v); if (a.length > 120) a.shift(); };

wx.onTouchStart((e: any) => {
  const y = e.touches[0].clientY, x = e.touches[0].clientX;
  if (y < VH * 0.3) { if (x < VW / 2) { ri = (ri + 1) % RADII.length; build(); } else rainOn = !rainOn; }
  else if (y > VH * 0.7) drawWater = !drawWater;
});

function frame(): void {
  const t0 = now();
  push(frames, t0 - last); last = t0;
  // 下雨：车上方
  if (rainOn && t % 2 === 0) {
    const p = car.GetPosition();
    for (let k = 0; k < 3; k++) ps.CreateParticle({ flags: b2ParticleFlag.b2_waterParticle, position: { x: p.x + (Math.random() - 0.5) * 6, y: p.y + 5 + Math.random() }, velocity: { x: 0, y: -6 }, lifetime: 6 });
  }
  const s = now();
  world.Step(1 / 60, { velocityIterations: 8, positionIterations: 3, particleIterations: world.CalculateReasonableParticleIterations(1 / 60) });
  push(phys, now() - s);
  t++;
  const cp = car.GetPosition();
  if (cp.x > 24 + W || t > 60 * 45) build();

  // 绘制
  const d0 = now();
  const k = VW / 18, cx = cp.x, cy = Math.max(-2, Math.min(1, cp.y));
  const sx = (x: number) => (x - cx) * k + VW / 2, sy = (y: number) => VH * 0.5 - (y - cy) * k;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1b2430'; ctx.fillRect(0, 0, VW, VH);
  // 地面
  ctx.fillStyle = '#5b6470'; ctx.beginPath();
  const G = [[-30, 0], [0, 0], [9, -D], [9 + W, -D], [18 + W, 0], [60 + W, 0]];
  ctx.moveTo(sx(-30), VH); G.forEach(p => ctx.lineTo(sx(p[0]), sy(p[1]))); ctx.lineTo(sx(60 + W), VH); ctx.fill();
  // 水：所有粒子一个路径，离屏填实，再半透明贴上来
  if (drawWater) {
    const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), r = ps.GetRadius() * 1.7 * k;
    wctx.setTransform(dpr, 0, 0, dpr, 0, 0); wctx.clearRect(0, 0, VW, VH);
    wctx.fillStyle = '#3fb6d8'; wctx.beginPath();
    for (let i = 0; i < n; i++) { const x = sx(pos[i].x), y = sy(pos[i].y); if (x < -r || x > VW + r || y < -r || y > VH + r) continue; wctx.moveTo(x + r, y); wctx.arc(x, y, r, 0, 6.2832); }
    wctx.fill();
    ctx.globalAlpha = 0.75; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(water, 0, 0); ctx.globalAlpha = 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // 刚体
  ctx.fillStyle = '#eef0f3';
  for (let b = world.GetBodyList(); b; b = b.GetNext()) {
    if (b.GetType() !== b2BodyType.b2_dynamicBody) continue;
    const xf = b.GetTransform();
    for (let f = b.GetFixtureList(); f; f = f.GetNext()) {
      const sh = f.GetShape() as b2PolygonShape; if (!sh.m_vertices) continue;
      ctx.beginPath();
      sh.m_vertices.slice(0, sh.m_count).forEach((v, i) => { const wx_ = xf.q.c * v.x - xf.q.s * v.y + xf.p.x, wy = xf.q.s * v.x + xf.q.c * v.y + xf.p.y; if (i) ctx.lineTo(sx(wx_), sy(wy)); else ctx.moveTo(sx(wx_), sy(wy)); });
      ctx.closePath(); ctx.fill();
    }
  }
  push(draws, now() - d0);
  // 读数
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, VW, 132);
  ctx.fillStyle = '#F2C230'; ctx.font = '15px sans-serif';
  const fps = 1000 / avg(frames);
  ctx.fillText(`粒子半径 ${RADII[ri]}（点左上换）  雨 ${rainOn ? '开' : '关'}（点右上）`, 10, 24);
  ctx.fillText(`粒子 ${ps.GetParticleCount()}   帧率 ${fps.toFixed(0)}`, 10, 48);
  ctx.fillText(`物理 平均 ${avg(phys).toFixed(1)} ms   p95 ${p95(phys).toFixed(1)} ms`, 10, 72);
  ctx.fillText(`绘制 平均 ${avg(draws).toFixed(1)} ms   p95 ${p95(draws).toFixed(1)} ms`, 10, 96);
  ctx.fillText(`水${drawWater ? '画' : '不画'}（点下方切换）  ${sys.model || ''} ${sys.platform || ''}`, 10, 120);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
