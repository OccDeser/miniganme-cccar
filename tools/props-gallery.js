// 关卡机关和粒子水的样张：每种机关（js/game/props-view.js）摆一个假数据，水（js/game/water-view.js）给假的粒子，
// 放进真的比赛世界里（试车场背景、地面、水池），镜头挪到每组前面各拍一张，拼成图。改机关、水的画法一定要跑这个看图。
//   node tools/props-gallery.js [--out 目录] [--only c1,c4] [--bench]     默认输出到 shots/props/
// 输出：每个主题两张：gallery-<主题>.png 机关（5 × 2 格），water-<主题>.png 粒子水（水池、溅水、雨、半杯水，2 × 2 格），每格标了名字。
// --bench：量一下粒子水画一帧要多久（水池 + 溅水，约 1000 个粒子在屏幕里）。
const fs = require('fs');
const path = require('path');
const { harness, preload } = require('./ui-test.js');
const { shoot } = require('./world-shots.js');
const { createCanvas } = require('@napi-rs/canvas');
const { font } = require('../js/game/draw.js');

// 路：平地（箱子、跷跷板、称重闸门）、坑（木板桥）、平地、深池（浮桥、拦网、码头）、长平地（水炮、弹簧板、摆锤、升降台、倒水坎、吊桥、水箱）
const SCENE = {
  segs: [{ t: 'flat', len: 34 }, { t: 'pit', w: 5, d: 2.2 }, { t: 'flat', len: 10 }, { t: 'water', w: 26, d: 2.6, slope: 1 }, { t: 'flat', len: 110 }],
  picks: { rear: 'circle', body: 'wave', front: 'circle' }, time: 0.3,
};
const R = 0.17;   // 水粒子半径

const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const circle = (r, n) => Array.from({ length: n }, (_, i) => [r * Math.cos(i / n * Math.PI * 2), r * Math.sin(i / n * Math.PI * 2)]);
const rot = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
// 可复现的随机数
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// ---------- 假的水粒子 ----------
function inside(poly, x, y) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// 六角密排填满多边形里 top(x) 以下的部分（粒子离边至少 0.8r）
function fill(out, poly, top) {
  const d = 1.75 * R;
  let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  let row = 0;
  for (let y = y0 + R; y < y1; y += d * 0.866, row++) {
    for (let x = x0 + R + (row % 2) * d / 2; x < x1; x += d) {
      const jx = x + (rnd() - 0.5) * 0.04, jy = y + (rnd() - 0.5) * 0.04;
      if (jy > top(jx)) continue;
      if (!inside(poly, jx - 0.8 * R, jy) || !inside(poly, jx + 0.8 * R, jy) || !inside(poly, jx, jy - 0.8 * R)) continue;
      out.push([jx, jy, 0, 0]);
    }
  }
  return out;
}
function pack(list) {
  const pos = new Float32Array(list.length * 2), vel = new Float32Array(list.length * 2);
  list.forEach((p, i) => { pos[2 * i] = p[0]; pos[2 * i + 1] = p[1]; vel[2 * i] = p[2]; vel[2 * i + 1] = p[3]; });
  return { pos, vel, count: list.length, radius: R };
}
const poolWater = (pool, t) => fill([], pool.poly, x => pool.level - R * 0.6 + 0.05 * Math.sin(x * 1.3 + t));
// 水柱：从 (x, y) 以速度 v、角度 a 喷出，越远越散
function jet(out, x, y, a, v, n) {
  for (let i = 0; i < n; i++) {
    const t = i * 0.011, sp = t * t * 6;
    const px = x + Math.cos(a) * v * t + (rnd() - 0.5) * sp, py = y + Math.sin(a) * v * t - 4.9 * t * t + (rnd() - 0.5) * sp;
    out.push([px, py, Math.cos(a) * v, Math.sin(a) * v - 9.8 * t]);
  }
  return out;
}

// 按地形摆假机关；返回 { props, frames: [[名字, 镜头 x, 镜头 y, 粒子]] }
function layout(tr) {
  const g = x => tr.groundY(x), P = [], F = [];
  const pit = tr.features.find(f => f.type === 'pit'), pool = tr.pools[0], L = pool.level;
  const still = pack(poolWater(pool, 0));
  // 1 箱子、跷跷板
  let x = 8, gy = g(x);
  P.push({ type: 'crate', x: x + 1.6, y: gy + 0.5, angle: 0, polys: [rect(-0.5, -0.5, 0.5, 0.5)], meta: { material: 'wood' } });
  P.push({ type: 'crate', x: x + 3.4, y: gy + 0.45, angle: 0, polys: [rect(-0.6, -0.45, 0.6, 0.45)], meta: { material: 'steel' } });
  P.push({ type: 'seesaw', x: x + 7.4, y: gy + 0.85, angle: -0.14, polys: [rect(-2.1, -0.08, 2.1, 0.08)], meta: { pivot: [x + 7.4, gy + 0.85], ground: gy } });
  F.push(['箱子（木 / 铁）· 跷跷板', x + 3.2, gy + 1.2]);
  // 2 称重闸门：读数牌、称重台、钢缆、闸门
  x = 20; gy = g(x);
  P.push({ type: 'weighbridge', x: x + 2.6, y: gy - 0.12, angle: 0, polys: [rect(-1.4, -0.15, 1.4, 0.15)], meta: { need: 5, reading: 4.2, board: [x + 0.5, gy] } });
  P.push({ type: 'gate', x: x + 7.6, y: gy + 0.5 + 1.3, angle: 0, polys: [rect(-0.15, -1.3, 0.15, 1.3)], meta: { ground: gy, anchors: [[x + 3.9, gy + 0.03], [x + 4.3, gy + 3.6], [x + 7.6, gy + 3.6], [x + 7.6, gy + 3.1]] } });
  F.push(['称重台 · 闸门（滑轮钢缆）', x + 2.9, gy + 1.4]);
  // 3 木板桥：五块板，第三块受力大有裂纹，第四、五块断了垂下去
  gy = g(pit.x0 - 0.1);
  for (let i = 0; i < 3; i++) P.push({ type: 'plank', x: pit.x0 + 0.5 + i, y: gy - 0.09, angle: 0, polys: [rect(-0.5, -0.09, 0.5, 0.09)], meta: { index: i, limit: 4.5, stress: i === 2 ? 0.9 : 0.2 } });
  { const a = -1.15, c = rot(0.5, 0, a); P.push({ type: 'plank', x: pit.x0 + 3 + c[0], y: gy - 0.09 + c[1], angle: a, polys: [rect(-0.5, -0.09, 0.5, 0.09)], meta: { index: 3, limit: 4.5, broken: 'right' } }); }
  { const a = 1.25, c = rot(-0.5, 0, a); P.push({ type: 'plank', x: pit.x1 + c[0], y: gy - 0.09 + c[1], angle: a, polys: [rect(-0.5, -0.09, 0.5, 0.09)], meta: { index: 4, limit: 4.5, broken: 'left' } }); }
  F.push(['木板桥（限重牌、裂纹、断开）', pit.x0 + 0.6, gy + 1.2]);
  // 4 浮桥：三节浮箱桥面、一个浮筒，拴在岸上
  x = pool.x0 + 2;
  for (let i = 0; i < 3; i++) {
    const t = { type: 'pontoon', x: x + 1 + i * 2, y: L - 0.02 - i * 0.04, angle: [0.03, -0.02, 0.04][i], polys: [rect(-0.95, -0.32, 0.95, 0.12)], meta: {} };
    if (!i) t.meta.tether = [[[x + 0.05, L + 0.05], [pool.x0 - 0.4, g(pool.x0 - 0.4)]]];
    P.push(t);
  }
  P.push({ type: 'pontoon', x: x + 7.1, y: L - 0.05, angle: 0, polys: [circle(0.36, 16)], meta: {} });
  F.push(['浮桥（浮箱 + 浮筒、系缆）', x + 2.4, L + 0.4, still]);
  // 5 拦网、码头
  x = pool.x1 - 10;
  P.push({ type: 'boom', x: x + 2, y: L + 0.02, angle: 0.02, polys: [rect(-1.6, -0.17, 1.6, 0.17)], meta: { skirt: 0.45, tether: [[[x + 0.35, L], [x - 0.6, pool.bottom]], [[x + 3.65, L], [x + 4.6, pool.bottom]]] } });
  P.push({ type: 'dock', x: x + 6.5, y: L, angle: 0, polys: [[[0, pool.bottom - L], [4, pool.bottom - L], [4, 0.3], [0, 0.3]]], meta: { face: 'left', level: L } });
  F.push(['拦网（网裙、系缆）· 码头', x + 2.6, L + 0.4, pack(poolWater(pool, 0).filter(p => p[0] < x + 6.5 - R))]);
  // 6 水炮：炮管抬 20°，喷出一道水柱
  x = pool.x1 + 8; gy = g(x);
  { const a = 0.35, tip = rot(1.3, 0, a); P.push({ type: 'cannon', x, y: gy + 1.1, angle: a, polys: [rect(-0.22, -0.15, 1.3, 0.15)], meta: { base: [x, gy], pressure: 0.8, unit: 'MPa', max: 1.2 } });
    F.push(['高压水炮（压力表、水柱）', x + 0.9, gy + 1.4, pack(jet([], x + tip[0], gy + 1.1 + tip[1], a, 11, 150))]); }
  // 7 弹簧板、摆锤
  x = pool.x1 + 22; gy = g(x);
  P.push({ type: 'springpad', x, y: gy + 0.55, angle: 0, polys: [rect(-0.75, -0.08, 0.75, 0.08)], meta: { base: [x, gy] } });
  { const pv = [x + 5, gy + 4.4], a = 0.5, h = rot(0, -3.3, a); P.push({ type: 'pendulum', x: pv[0] + h[0], y: pv[1] + h[1], angle: a, polys: [rect(-0.45, -0.38, 0.45, 0.38)], meta: { pivot: pv, ground: gy, beam: 1.8 } }); }
  F.push(['弹簧板 · 摆锤', x + 2.2, gy + 1.8]);
  // 8 升降台、倒水坎
  x = pool.x1 + 34; gy = g(x);
  P.push({ type: 'elevator', x, y: gy + 1.5, angle: 0, polys: [rect(-1.2, -0.12, 1.2, 0.12)], meta: { travel: [gy + 0.12, gy + 2.8], ground: gy } });
  P.push({ type: 'dumpramp', x: x + 5.6, y: gy, angle: 0, polys: [[[-2.2, 0], [0, 0.85], [0.55, 0]]], meta: {} });
  F.push(['升降台 · 倒水坎', x + 1.4, gy + 1.4]);
  // 9 吊桥：桥面抬起，水桶半满
  x = pool.x1 + 48; gy = g(x);
  { const a = 0.55, c = rot(2, 0, a); P.push({ type: 'drawbridge', x: x + c[0], y: gy - 0.12 + c[1], angle: a, polys: [rect(-2, -0.14, 2, 0.14)], meta: { hinge: [x, gy - 0.12], mast: [x - 0.6, gy + 4.6], bucket: [x - 1.9, gy + 2.1], fill: 0.55, ground: gy } }); }
  F.push(['配重吊桥（水桶 55%）', x + 0.4, gy + 1.8]);
  // 10 终点水箱：三面箱壁，倒了 23 滴，要 40 滴；旁边一个已满的
  x = pool.x1 + 60; gy = g(x);
  P.push({ type: 'tank', x, y: gy, angle: 0, polys: [rect(-1.2, 0, -1.08, 1.6), rect(1.08, 0, 1.2, 1.6), rect(-1.2, 0, 1.2, 0.12)], meta: { fill: 23, need: 40 } });
  P.push({ type: 'tank', x: x + 4.2, y: gy, angle: 0, polys: [rect(-0.9, 0, 0.9, 1.4)], meta: { fill: 46, need: 40 } });
  F.push(['终点水箱（未满 / 已满）', x + 1.2, gy + 1.4]);
  return { props: P, frames: F };
}

// 粒子水的四格：静水池、溅水、雨、半杯水
function waterFrames(tr) {
  const g = x => tr.groundY(x), pool = tr.pools[0], L = pool.level, F = [], P = [];
  F.push(['水池（静水，约 900 粒）', pool.x0 + 5, L + 0.6, pack(poolWater(pool, 0))]);
  // 溅水：水面砸出一个坑，四周甩出一圈水
  const cx = pool.x0 + 15, list = poolWater(pool, 1).filter(p => Math.hypot(p[0] - cx, (p[1] - L) * 1.4) > 0.9);
  for (let i = 0; i < 90; i++) {
    const s = rnd() < 0.5 ? -1 : 1, vx = s * (0.8 + rnd() * 2.8), vy = 2.2 + rnd() * 3.6, t = 0.12 + rnd() * 0.2;
    list.push([cx + s * (0.5 + rnd() * 0.35) + vx * t, L - 0.1 + vy * t - 4.9 * t * t, vx, vy - 9.8 * t]);
  }
  F.push(['溅水（坑、水冠、飞散的水滴）', cx - 1.6, L + 0.8, pack(list)]);
  // 雨：一片下落的雨滴，地上几摊积水和溅起的小水花
  const rx = pool.x1 + 70, rl = [];
  for (let i = 0; i < 80; i++) rl.push([rx + rnd() * 10, g(rx) + 0.4 + rnd() * 6.5, -1.2, -8 - rnd() * 2]);
  for (let c = 0; c < 6; c++) {
    const px = rx + 0.6 + c * 1.6 + rnd() * 0.5, n = 2 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) rl.push([px + i * 0.26, g(px) + R * 0.55, 0, 0]);
    for (let i = 0; i < 2; i++) rl.push([px + (rnd() - 0.5) * 0.6, g(px) + 0.15 + rnd() * 0.25, (rnd() - 0.5) * 2, 1 + rnd()]);
  }
  F.push(['雨（雨滴成丝、积水、溅起）', rx + 3, g(rx) + 1.6, pack(rl)]);
  // 半杯水：一只 U 形钢槽（像接雨的车身），水装到一半，上面还在落雨
  const ux = pool.x1 + 86, uy = g(ux) + 0.6, ul = [];
  P.push({ type: 'cup', x: ux, y: uy, angle: 0.06, polys: [rect(-0.85, 0, -0.73, 1.2), rect(0.73, 0, 0.85, 1.2), rect(-0.85, 0, 0.85, 0.12)], meta: {} });
  const inner = rect(-0.73, 0.12, 0.73, 1.2).map(([x, y]) => { const r = rot(x, y, 0.06); return [ux + r[0], uy + r[1]]; });
  fill(ul, inner, () => uy + 0.12 + 0.55);
  for (let i = 0; i < 14; i++) ul.push([ux - 1.5 + rnd() * 3, uy + 1.6 + rnd() * 4, -1.2, -9]);
  F.push(['半杯水（U 形槽，装一半）', ux - 1.2, uy + 0.6, pack(ul)]);
  return { props: P, frames: F };
}

// 拍一组：每格把镜头挪过去、换上这一格的粒子，画一帧，裁出世界区域，拼成 cols 列
function sheet(T, wv, session, frames, cols, D) {
  const r = T.S().L.world, ctx = T.G.ctx;
  const shots = frames.map(([name, cx, cy, fluid]) => {
    wv.cam.x = cx; wv.cam.y = cy;
    session.fluid = fluid || null;
    wv.draw(ctx, session);
    const c = createCanvas(r.w * D, r.h * D), cc = c.getContext('2d');
    cc.drawImage(ctx.canvas, r.x * D, r.y * D, r.w * D, r.h * D, 0, 0, r.w * D, r.h * D);
    cc.fillStyle = 'rgba(14,18,26,0.85)'; cc.fillRect(0, 0, c.width, 52);
    cc.font = font(30, true, 'body'); cc.fillStyle = '#f2f4f7'; cc.textBaseline = 'middle'; cc.fillText(name, 16, 27);
    return c;
  });
  const w = shots[0].width, h = shots[0].height, gap = 8, rows = Math.ceil(shots.length / cols);
  const out = createCanvas((w + gap) * cols - gap, (h + gap) * rows - gap), ox = out.getContext('2d');
  ox.fillStyle = '#000'; ox.fillRect(0, 0, out.width, out.height);
  shots.forEach((c, i) => ox.drawImage(c, (i % cols) * (w + gap), Math.floor(i / cols) * (h + gap)));
  return out;
}

function main() {
  const args = process.argv.slice(2);
  const opt = n => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const out = opt('--out') || path.join('shots', 'props');
  const only = (opt('--only') || '').split(',').filter(Boolean);
  const bench = args.includes('--bench');
  fs.mkdirSync(out, { recursive: true });
  const T = harness({ H: 812, dpr: 2, out });
  T.toScene('title', 2000);
  const tut = T.G.state.data.tut || (T.G.state.data.tut = {});
  for (const k of ['box', 'water', 'rain', 'swap', 'ball', 'gadget']) tut['h_' + k] = 1;
  const { createWorldView } = require('../js/game/world-view.js');
  for (const [ch, key] of [[0, 'c1'], [1, 'c2'], [2, 'c3'], [3, 'c4']]) {
    if (only.length && !only.includes(key)) continue;
    shoot(T, ch, SCENE);
    const session = T.S().session, r = T.S().L.world;
    const wv = createWorldView(T.G);
    for (let i = 0; i < 30; i++) wv.update(session, 1 / 60, r);
    seed = 1;
    const A = layout(session.terrain);
    session.props = A.props;
    let file = path.join(out, 'gallery-' + key + '.png');
    fs.writeFileSync(file, sheet(T, wv, session, A.frames, 5, 2).toBuffer('image/png'));
    console.log(key + ' → ' + file);
    const W = waterFrames(session.terrain);
    session.props = W.props;
    file = path.join(out, 'water-' + key + '.png');
    fs.writeFileSync(file, sheet(T, wv, session, W.frames, 2, 2).toBuffer('image/png'));
    console.log(key + ' → ' + file);
    if (bench) benchWater(T, wv, session, W.frames);
    session.props = null; session.fluid = null;
  }
}

// 粒子水画一帧的耗时：静水池、溅水两格，各画 N 帧取平均（含整个世界）；再量一次不画水的，相减
function benchWater(T, wv, session, frames) {
  const jit = !process.execArgv.includes('--jitless'), N = jit ? 60 : 20, ctx = T.G.ctx;
  const now = () => Number(process.hrtime.bigint()) / 1e6;
  const run = f => { const t0 = now(); for (let i = 0; i < N; i++) wv.draw(ctx, session); return (now() - t0) / N; };
  for (const fr of frames.slice(0, 2)) {
    wv.cam.x = fr[1]; wv.cam.y = fr[2];
    session.fluid = null; run(); const a = run();
    session.fluid = fr[3]; run(); const b = run();
    console.log('  ' + fr[0].padEnd(16) + '世界 ' + a.toFixed(2) + ' ms，加粒子水 ' + b.toFixed(2) + ' ms（' + fr[3].count + ' 粒，水 +' + (b - a).toFixed(2) + ' ms，' + (jit ? '有 JIT' : '无 JIT') + '）');
  }
}

if (require.main === module) preload().then(main).catch(e => { console.error(e.stack || e); process.exit(1); });

module.exports = { layout, waterFrames };
