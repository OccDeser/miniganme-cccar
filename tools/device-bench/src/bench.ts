// 真机压力测试：用游戏自己的物理核心（js/core 的 createSession：@box2d 刚体 + 粒子水 + 喷淋下雨），
// 一辆桨轮方箱车开过 16 米宽、4 米深的池子，看手机上每步物理多少毫秒。物理改了这里自动跟着变，不用单独同步。
// 构建：node tools/device-bench/build.js，然后在微信开发者工具里打开 tools/device-bench 这个目录，预览到手机。
// 点屏幕上方左边：换粒子半径；上方右边：开关下雨；下方：开关水的绘制（区分物理和绘制的耗时）。
import { b2BodyType, b2EdgeShape, b2PolygonShape, b2ShapeType } from '@box2d/core';
import C = require('../../../js/core/config');
import { createSession } from '../../../js/core/session';
import type { Level, Session } from '../../../js/core/types';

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

const RADII = [0.15, C.PARTICLE_RADIUS, 0.22];
let ri = 1, rainOn = true, drawWater = true;
let s: Session, t = 0;

// 平路 → 4 米深、16 米宽的池子（池子上方喷淋下雨）→ 平路
function level(): Level {
  return {
    name: 'bench', start: { rear: 'paddle', body: 'box', front: 'paddle' }, items: {}, targetTime: 99, targetRain: 0, timeLimit: 999,
    segments: [{ t: 'flat', len: 10 }, { t: 'water', w: 16, d: 4, rain: rainOn }, { t: 'flat', len: 20 }],
  } as unknown as Level;
}

function build(): void {
  C.PARTICLE_RADIUS = RADII[ri];
  s = createSession(level());
  t = 0;
}
build();

const phys: number[] = [], draws: number[] = [], frames: number[] = [];
let last = now();
const avg = (a: number[]) => a.reduce((v, x) => v + x, 0) / Math.max(1, a.length);
const p95 = (a: number[]) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length * 0.95)] || 0; };
const push = (a: number[], v: number) => { a.push(v); if (a.length > 120) a.shift(); };

wx.onTouchStart((e: any) => {
  const y = e.touches[0].clientY, x = e.touches[0].clientX;
  if (y < VH * 0.3) { if (x < VW / 2) ri = (ri + 1) % RADII.length; else rainOn = !rainOn; build(); }
  else if (y > VH * 0.7) drawWater = !drawWater;
});

function frame(): void {
  const t0 = now();
  push(frames, t0 - last); last = t0;
  const cx = s.phys.x();
  const st = now();
  s.update(1 / 60, { x0: cx - 9, x1: cx + 9, top: 6 });
  push(phys, now() - st);
  t++;
  if (s.state !== 'play' || t > 60 * 45) build();

  // 绘制
  const d0 = now();
  const k = VW / 18, cp = s.phys.car.body.b.GetPosition(), cy = Math.max(-2, Math.min(1, cp.y));
  const sx = (x: number) => (x - cp.x) * k + VW / 2, sy = (y: number) => VH * 0.5 - (y - cy) * k;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#1b2430'; ctx.fillRect(0, 0, VW, VH);
  // 地面
  ctx.fillStyle = '#5b6470'; ctx.beginPath();
  const G = s.terrain.points;
  ctx.moveTo(sx(G[0][0]), VH); for (const p of G) ctx.lineTo(sx(p[0]), sy(p[1])); ctx.lineTo(sx(G[G.length - 1][0]), VH); ctx.fill();
  // 水：所有粒子一个路径，离屏填实，再半透明贴上来
  const ps = s.phys.ps;
  if (drawWater) {
    const n = ps.GetParticleCount(), pos = ps.GetPositionBuffer(), r = ps.GetRadius() * 1.7 * k;
    wctx.setTransform(dpr, 0, 0, dpr, 0, 0); wctx.clearRect(0, 0, VW, VH);
    wctx.fillStyle = '#3fb6d8'; wctx.beginPath();
    for (let i = 0; i < n; i++) { const x = sx(pos[i].x), y = sy(pos[i].y); if (x < -r || x > VW + r || y < -r || y > VH + r) continue; wctx.moveTo(x + r, y); wctx.arc(x, y, r, 0, 6.2832); }
    wctx.fill();
    ctx.globalAlpha = 0.75; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(water, 0, 0); ctx.globalAlpha = 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // 刚体（车）和格栅
  for (let b = s.phys.world.GetBodyList(); b; b = b.GetNext()) {
    const xf = b.GetTransform(), dyn = b.GetType() === b2BodyType.b2_dynamicBody;
    for (let f = b.GetFixtureList(); f; f = f.GetNext()) {
      const sh = f.GetShape();
      if (sh.GetType() === b2ShapeType.e_polygon && dyn) {
        const p = sh as b2PolygonShape;
        ctx.fillStyle = '#eef0f3'; ctx.beginPath();
        p.m_vertices.slice(0, p.m_count).forEach((v, i) => { const wx_ = xf.q.c * v.x - xf.q.s * v.y + xf.p.x, wy = xf.q.s * v.x + xf.q.c * v.y + xf.p.y; if (i) ctx.lineTo(sx(wx_), sy(wy)); else ctx.moveTo(sx(wx_), sy(wy)); });
        ctx.closePath(); ctx.fill();
      } else if (sh.GetType() === b2ShapeType.e_edge && !dyn) {
        const e = sh as b2EdgeShape;
        ctx.strokeStyle = '#8a929c'; ctx.lineWidth = 2; ctx.beginPath();
        ctx.moveTo(sx(e.m_vertex1.x), sy(e.m_vertex1.y)); ctx.lineTo(sx(e.m_vertex2.x), sy(e.m_vertex2.y)); ctx.stroke();
      }
    }
  }
  push(draws, now() - d0);
  // 读数
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, VW, 132);
  ctx.fillStyle = '#F2C230'; ctx.font = '15px sans-serif';
  const fps = 1000 / avg(frames);
  ctx.fillText(`粒子半径 ${RADII[ri]}（点左上换）  雨 ${rainOn ? '开' : '关'}（点右上）`, 10, 24);
  ctx.fillText(`粒子 ${ps.GetParticleCount()} / 上限 ${C.PARTICLE_CAP}   帧率 ${fps.toFixed(0)}`, 10, 48);
  ctx.fillText(`物理 平均 ${avg(phys).toFixed(1)} ms   p95 ${p95(phys).toFixed(1)} ms`, 10, 72);
  ctx.fillText(`绘制 平均 ${avg(draws).toFixed(1)} ms   p95 ${p95(draws).toFixed(1)} ms`, 10, 96);
  ctx.fillText(`水${drawWater ? '画' : '不画'}（点下方切换）  ${sys.model || ''} ${sys.platform || ''}`, 10, 120);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
