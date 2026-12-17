// 关卡机关的测试场景（#19）：每种机关一个场景，里面放测试车（tools/props-world.ts），断言解法能过、陷阱真的是陷阱，
// 每个场景拍一张胶片（每行一种情况，从左到右是时间），再量每步耗时。
//   npx tsx tools/props-test.ts [场景名 ...] [--out 目录] [--bench]      默认全跑，胶片在 shots/props-test/
// --bench：每个场景再跑一遍没有机关的同一个世界，比一比每步多花多少毫秒。
// 没装 @types/node：node 的几个全局在这里声明（只在这个文件里）
declare const require: (m: string) => any, process: { argv: string[]; env: Record<string, string | undefined>; exit(c: number): never };
const fs = require('fs'), path = require('path');
import { createCanvas } from '@napi-rs/canvas';
import { makeWorld, makeCar, fillCar, frame, lineY, DT } from './props-world';
import type { TestWorld, Car, Cam, CarOpt } from './props-world';
import type { PropDef, Pt } from '../js/core/props';
import { b2ParticleFlag } from '@box2d/particles/dist/particles/src';
import { mulberry32 } from '../js/core/rng';

const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const OUT = oi >= 0 ? args.splice(oi, 2)[1] : path.join('shots', 'props-test');
const BENCH = args.includes('--bench');
const ONLY = args.filter((a: string) => !a.startsWith('--'));
const FW = 330, FH = 210, COLS = 8;

// ---------------------------------------------------------------- 框架
interface Setup { tw: TestWorld; cars: Car[] }
interface Case {
  name: string;
  build: (withProps: boolean) => Setup;
  seconds: number;
  frames?: number;
  k?: number;                                   // 胶片每米多少像素
  cam?: (s: Setup) => [number, number];         // 镜头中心（默认跟着第一辆车）
  go?: number;                                  // 第几秒开车（默认 0.5）
  each?: (s: Setup) => void;                    // 每步之前
  until?: (s: Setup) => boolean;
  label?: (s: Setup) => string;
}
interface Run { s: Setup; rec: Record<string, number>; worldMs: number; propsMs: number; steps: number; row: any }
const results: { scene: string; name: string; ok: boolean; msg: string }[] = [];
const perf: { scene: string; world: number; props: number; base?: number; particles: number }[] = [];
function check(scene: string, name: string, ok: boolean, msg: string) {
  results.push({ scene, name, ok, msg });
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + '：' + msg);
}
// 粒子系统内部排序用 Math.random 挑基准，每个场景开始前换成固定种子的，结果才可复现（同 sim.js、calib-test.js）
const seeded = (name: string) => { let h = 7; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; Math.random = mulberry32(h); };
function run(c: Case): Run {
  seeded(c.name);
  const s = c.build(true), nf = c.frames ?? COLS, N = Math.round(c.seconds / DT), go = Math.round((c.go ?? 0.5) / DT);
  const row = createCanvas(FW * Math.min(nf, COLS), (FH + 2) * Math.ceil(nf / COLS));
  const rc = row.getContext('2d');
  const rec: Record<string, number> = { maxX: -Infinity, minX: Infinity, minY: Infinity, maxY: -Infinity };
  let f = 0;
  const shoot = () => {
    const [cx, cy] = c.cam ? c.cam(s) : [s.cars[0].x(), s.cars[0].y() + 0.5];
    const cam: Cam = { x: cx, y: cy, k: c.k ?? 26, w: FW - 2, h: FH };
    const lab = 't' + s.tw.t.toFixed(1) + (s.cars[0] ? ' x' + s.cars[0].x().toFixed(1) + ' y' + s.cars[0].y().toFixed(1) : '') + (c.label ? ' ' + c.label(s) : '');
    frame(rc, s.tw, s.cars, cam, lab, (f % COLS) * FW, Math.floor(f / COLS) * (FH + 2));
    f++;
  };
  const every = Math.max(1, Math.floor(N / nf));
  for (let i = 0; i < N; i++) {
    if (i === go) for (const car of s.cars) car.drive(true);
    if (c.each) c.each(s);
    s.tw.step();
    const car = s.cars[0];
    if (car) { rec.maxX = Math.max(rec.maxX, car.x()); rec.minX = Math.min(rec.minX, car.x()); rec.minY = Math.min(rec.minY, car.y()); rec.maxY = Math.max(rec.maxY, car.y()); }
    if (i % every === every - 1 && f < nf) shoot();
    if (c.until && c.until(s)) { while (f < nf) shoot(); break; }
  }
  return { s, rec, worldMs: s.tw.worldMs / s.tw.steps, propsMs: s.tw.propsMs / s.tw.steps, steps: s.tw.steps, row };
}
function sheet(scene: string, runs: [string, Run][]) {
  const w = Math.max(...runs.map(r => r[1].row.width)), h = runs.reduce((a, r) => a + r[1].row.height + 26, 0);
  const cv = createCanvas(w, h), cx = cv.getContext('2d');
  cx.fillStyle = '#0c0e12'; cx.fillRect(0, 0, w, h);
  let y = 0;
  for (const [name, r] of runs) {
    cx.fillStyle = '#f2f4f7'; cx.font = 'bold 16px "Microsoft YaHei", f_body, sans-serif'; cx.textBaseline = 'middle';
    cx.fillText(scene + ' · ' + name, 8, y + 13);
    cx.drawImage(r.row, 0, y + 26);
    y += r.row.height + 26;
  }
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, scene + '.png');
  fs.writeFileSync(file, cv.toBuffer('image/png'));
  console.log('  胶片 → ' + file);
}
function bench(scene: string, c: Case, r: Run) {
  const row = { scene, world: r.worldMs, props: r.propsMs, particles: r.s.tw.ps.GetParticleCount(), base: undefined as number | undefined };
  if (BENCH) {
    seeded(c.name);
    const s = c.build(false), N = r.steps, go = Math.round((c.go ?? 0.5) / DT);
    // each 里读机关状态的部分没有机关会出错，跳过（倒水、开车这些照做）
    for (let i = 0; i < N; i++) { if (i === go) for (const car of s.cars) car.drive(true); if (c.each) try { c.each(s); } catch (e) { /* 没有机关 */ } s.tw.step(); }
    row.base = s.tw.worldMs / s.tw.steps;
  }
  perf.push(row);
}
// 地面折线的小工具
const flat = (x0 = -30, x1 = 80): Pt[] => [[x0, 0], [x1, 0]];
const pit = (a: number, b: number, d: number, x0 = -30, x1 = 80): Pt[] => [[x0, 0], [a, 0], [a, -d], [b, -d], [b, 0], [x1, 0]];
function W(line: Pt[], props: PropDef[], withProps: boolean, pools?: [number, number, number][]): TestWorld {
  return makeWorld({ line, pools, props: withProps ? props : [] });
}
const car = (tw: TestWorld, o: CarOpt) => makeCar(tw, o);
const ev = (s: Setup, type: string) => (s.tw.props ? s.tw.props.events.filter(e => e.type === type) : []);
const st = (s: Setup, id: string) => s.tw.props!.get(id)!.state();
// 在 (x, y) 上方往下倒水：每步 n 滴，左右散开 spread
function pour(s: Setup, x: number, y: number, n: number, spread = 0.4) {
  for (let i = 0; i < n; i++) s.tw.ps.CreateParticle({ flags: b2ParticleFlag.b2_waterParticle, position: { x: x + (Math.random() - 0.5) * spread, y: y + Math.random() * 0.3 }, velocity: { x: 0, y: -3 } });
}
// 水面：[x0, x1] 里粒子最高的一成的平均
function surface(tw: TestWorld, x0: number, x1: number): number {
  const pos = tw.ps.GetPositionBuffer(), ys: number[] = [];
  for (let i = 0; i < tw.ps.GetParticleCount(); i++) if (pos[i].x > x0 && pos[i].x < x1) ys.push(pos[i].y);
  ys.sort((a, b) => b - a);
  const k = Math.max(1, Math.floor(ys.length / 10));
  return ys.slice(0, k).reduce((a, b) => a + b, 0) / k;
}
// 先让水和浮着的东西静下来（不开车）
function settle(tw: TestWorld, sec: number) { for (let i = 0; i < sec / DT; i++) tw.step(); tw.t = 0; tw.worldMs = tw.propsMs = 0; tw.steps = 0; }

// ---------------------------------------------------------------- 场景
const SCENES: Record<string, () => void> = {};

// 箱子：重车推得动、轻车推不动；推进坑里当垫脚；木箱浮、铁箱沉
SCENES.crate = () => {
  const S = 'crate';
  const line = flat();
  const [cw, ch, cd, cf] = (process.env.CRATE || '1.6,1.8,1.4,0.3').split(',').map(Number);
  const props: PropDef[] = [{ type: 'crate', id: 'c', x: 7, w: cw, h: ch, material: 'steel', density: cd, friction: cf }];
  const mk = (mass: number): Case => ({
    name: mass + ' 千克的车推箱子', seconds: 7, k: 30,
    build: wp => { const tw = W(line, props, wp); return { tw, cars: [car(tw, { x: 1, mass })] }; },
    cam: s => [s.cars[0].x() + 3, 1.2], label: s => '箱 x' + st(s, 'c').x.toFixed(1),
  });
  const heavy = mk(7), light = mk(2.2);
  const rh = run(heavy), rl = run(light);
  const mc = rh.s.tw.props!.get('c')!.state().mass;
  check(S, '重车推得动', st(rh.s, 'c').x > 11, `箱子 ${mc.toFixed(1)} 千克，被 ${rh.s.cars[0].mass().toFixed(1)} 千克的车从 7 推到 ${st(rh.s, 'c').x.toFixed(2)}`);
  check(S, '轻车推不动（撞一下挪一点，推不走）', st(rl.s, 'c').x < 8.5 && rl.rec.maxX < 7, `${rl.s.cars[0].mass().toFixed(1)} 千克的车顶着，箱子从 7 挪到 ${st(rl.s, 'c').x.toFixed(2)}，车最远 ${rl.rec.maxX.toFixed(1)}`);
  // 推进坑里当垫脚：坑宽 3、深 1.8，箱子 1.6 × 1.8
  const line2 = pit(10, 13, 1.8);
  const props2: PropDef[] = [{ type: 'crate', id: 'c', x: 7.5, w: cw, h: ch, material: 'steel', density: cd, friction: cf }];
  const mk2 = (name: string, wp2: boolean): Case => ({
    name, seconds: 10, k: 26,
    build: wp => { const tw = W(line2, wp2 ? props2 : [], wp); return { tw, cars: [car(tw, { x: 1, mass: 7 })] }; },
    cam: s => [Math.min(s.cars[0].x() + 2, 15), 0.6], label: s => (s.tw.props!.list.length ? '箱 y' + st(s, 'c').y.toFixed(2) : ''),
  });
  const fillPit = mk2('推进 3 米宽的坑里当垫脚', true), noCrate = mk2('没有箱子：卡在坑里', false);
  const rp = run(fillPit), rn = run(noCrate);
  check(S, '箱子掉进坑里，车开过去', st(rp.s, 'c').y < 0 && rp.s.cars[0].x() > 16, `箱子 y ${st(rp.s, 'c').y.toFixed(2)}，车到 x ${rp.s.cars[0].x().toFixed(1)}`);
  check(S, '没有箱子过不去', rn.s.cars[0].x() < 14, `车在 x ${rn.s.cars[0].x().toFixed(1)} y ${rn.s.cars[0].y().toFixed(2)}`);
  // 水池：木箱浮、铁箱沉
  const line3 = pit(3, 15, 3);
  const props3: PropDef[] = [{ type: 'crate', id: 'wood', x: 6, y: 3.6, material: 'wood' }, { type: 'crate', id: 'steel', x: 11, y: 3.6, material: 'steel' }];
  const float: Case = {
    name: '木箱浮、铁箱沉', seconds: 5, k: 22, frames: 6,
    build: wp => { const tw = W(line3, props3, wp, [[3, 15, -0.6]]); return { tw, cars: [] }; },
    cam: () => [9, -1.2], go: 99,
  };
  const rf = run(float);
  const wy = st(rf.s, 'wood').y, sy = st(rf.s, 'steel').y, lv = surface(rf.s.tw, 3, 15);
  check(S, '木箱浮在水面', wy > lv - 0.75 && wy < lv + 0.75, `木箱中心 y ${wy.toFixed(2)}（水面 ${lv.toFixed(2)}）`);
  check(S, '铁箱沉到池底', sy < -2.2, `铁箱中心 y ${sy.toFixed(2)}（池底 −3）`);
  sheet(S, [[heavy.name, rh], [light.name, rl], [fillPit.name, rp], [noCrate.name, rn], [float.name, rf]]);
  bench(S, heavy, rh);
};

// 跷跷板：开过支点才翻；停在支点前不翻
SCENES.seesaw = () => {
  const S = 'seesaw';
  const line = pit(6.5, 13.5, 2);
  const props: PropDef[] = [{ type: 'seesaw', id: 's', x: 10, y: 2.9, len: 7.6 }];   // 跨坑：支点在坑底上 2.9 米（路面上 0.9）
  const cross: Case = {
    name: '开过支点，板翻过来，开下去', seconds: 9, k: 26,
    build: wp => { const tw = W(line, props, wp); return { tw, cars: [car(tw, { x: 1, mass: 4 })] }; },
    cam: s => [Math.max(6, Math.min(s.cars[0].x(), 16)), 1.2], label: s => '板 ' + (st(s, 's').angle * 57.3).toFixed(0) + '°',
  };
  let stopped = false;
  const stop: Case = {
    name: '停在支点前：板不翻', seconds: 8, k: 26,
    build: wp => { stopped = false; const tw = W(line, props, wp); return { tw, cars: [car(tw, { x: 1, mass: 4 })] }; },
    each: s => { if (!stopped && s.cars[0].x() > 8.6) { stopped = true; for (const j of s.cars[0].joints) { j.SetMotorSpeed(0); j.SetMaxMotorTorque(60); } } },
    cam: () => [9, 1.2], label: s => '板 ' + (st(s, 's').angle * 57.3).toFixed(0) + '°',
  };
  let amin = 1;
  const rc = run({ ...cross, each: s => { amin = Math.min(amin, st(s, 's').angle); } }), rs = run(stop);
  check(S, '开过去板翻到右边', amin < -0.2 && st(rc.s, 's').tilt === -1 && rc.s.cars[0].x() > 16, `板 ${(st(rc.s, 's').angle * 57.3).toFixed(0)}°，车到 x ${rc.s.cars[0].x().toFixed(1)}`);
  check(S, '停在支点前板不翻', st(rs.s, 's').tilt === 1, `车停在 x ${rs.s.cars[0].x().toFixed(1)}（支点 10），板 ${(st(rs.s, 's').angle * 57.3).toFixed(0)}°`);
  sheet(S, [[cross.name, rc], [stop.name, rs]]);
  bench(S, cross, rc);
};

// 称重闸门：轻车打不开；重车、或者装了水的车能开
SCENES.weighbridge = () => {
  const S = 'weighbridge';
  const line = flat();
  const props: PropDef[] = [{ type: 'weighbridge', id: 'w', x: 6, need: 5 }];
  const mk = (name: string, o: CarOpt, water = 0): Case => ({
    name, seconds: 12, k: 24,
    build: wp => { const tw = W(line, props, wp); const c = car(tw, o); if (water) fillCar(tw, c, water); return { tw, cars: [c] }; },
    cam: s => [Math.max(7, Math.min(s.cars[0].x() + 1, 15)), 2.6],
    label: s => '秤 ' + st(s, 'w').reading.toFixed(1) + ' 门 ' + (st(s, 'w').gate * 100).toFixed(0) + '%' + (s.cars[0].water() ? ' 水 ' + s.cars[0].water() : ''),
  });
  const light = mk('3.5 千克的车：门不开', { x: 0, mass: 3.5 });
  const heavy = mk('6.5 千克的车：门开', { x: 0, mass: 6.5 });
  const wet = mk('3.5 千克的水槽车装 40 滴水：门开', { x: 0, mass: 3.5, body: 'cup' }, 40);
  const rl = run(light), rh = run(heavy), rw = run(wet);
  const gx = 6 + 4.8 + 0.25 + 0.15;
  check(S, '轻车过不去', rl.rec.maxX < gx && ev(rl.s, 'gateOpen').length === 0, `车最远到 x ${rl.rec.maxX.toFixed(1)}（门 ${gx.toFixed(1)}），秤 ${st(rl.s, 'w').reading.toFixed(2)} 千克`);
  check(S, '重车开门过去', ev(rh.s, 'gateOpen').length > 0 && rh.s.cars[0].x() > gx + 3, `开门 ${ev(rh.s, 'gateOpen').map(e => e.t.toFixed(1) + 's')}，车到 x ${rh.s.cars[0].x().toFixed(1)}`);
  const wm = rw.s.cars[0].mass() + 40 * rw.s.tw.ps.GetParticleMass();
  check(S, '装了水就能开门', ev(rw.s, 'gateOpen').length > 0 && rw.s.cars[0].x() > gx + 3, `车 + 水 ≈ ${wm.toFixed(1)} 千克，车里剩 ${rw.s.cars[0].water()} 滴，车到 x ${rw.s.cars[0].x().toFixed(1)}`);
  sheet(S, [[light.name, rl], [heavy.name, rh], [wet.name, rw]]);
  bench(S, heavy, rh);
};

// 木板桥：轻车过，重车压断
SCENES.plankbridge = () => {
  const S = 'plankbridge';
  const line = pit(5, 10, 4);
  const props: PropDef[] = [{ type: 'plankbridge', id: 'b', x: 5, span: 5, limit: 4.5 }];
  const mk = (mass: number): Case => ({
    name: mass + ' 千克的车（限重 4.5）', seconds: 7, k: 24,
    build: wp => { const tw = W(line, props, wp); return { tw, cars: [car(tw, { x: 0, mass })] }; },
    cam: s => [Math.max(4, Math.min(s.cars[0].x(), 12)), 0], label: s => '最大受力 ' + (Math.max(...st(s, 'b').peak) / st(s, 'b').limitF * 100).toFixed(0) + '%',
  });
  const out: [string, Run][] = [];
  for (const m of [2.5, 3.5, 4.0, 5.0, 6.0, 7.0]) {
    const c = mk(m), r = run(c), s = st(r.s, 'b');
    const peak = Math.max(...s.peak);
    console.log(`    ${m} 千克：最大关节反力 ${peak.toFixed(1)} 牛 = ${(peak / (m * 10)).toFixed(2)} × mg，上限 ${s.limitF.toFixed(1)}，断了 ${s.broken}`);
    if (m === 3.5) check(S, '轻车（3.5 千克）过桥', !s.broken && r.s.cars[0].x() > 12, `车到 x ${r.s.cars[0].x().toFixed(1)}，最大受力 ${(peak / s.limitF * 100).toFixed(0)}%`);
    if (m === 2.5) check(S, '更轻的车（2.5 千克）过桥', !s.broken && r.s.cars[0].x() > 12, `车到 x ${r.s.cars[0].x().toFixed(1)}`);
    if (m === 5.0) check(S, '5 千克压断', s.broken && ev(r.s, 'bridgeBroke').length === 1, `断在关节 ${ev(r.s, 'bridgeBroke').map(e => e.joint + '（' + e.t.toFixed(1) + 's）')}，车最后 x ${r.s.cars[0].x().toFixed(1)} y ${r.s.cars[0].y().toFixed(1)}（超一点点的车可能在下桥时把桥压断，自己冲过去）`);
    if (m === 7.0) check(S, '重车（7 千克）压断掉下去', s.broken && r.s.cars[0].y() < -1.5, `车 y ${r.s.cars[0].y().toFixed(1)}`);
    if (m === 3.5 || m === 5.0 || m === 7.0) out.push([mk(m).name, r]);
    if (m === 3.5) bench(S, c, r);
  }
  sheet(S, out);
};

// 浮桥：轻车在桥上走；重车把浮箱压下去，自己落水
SCENES.pontoon = () => {
  const S = 'pontoon';
  const line = pit(2, 14, 4);
  const pools: [number, number, number][] = [[2, 14, -0.45]];
  const [pth, pde, psp] = (process.env.PONT || '0.3,0.25,3').split(',').map(Number);
  const props: PropDef[] = [{ type: 'pontoon', id: 'p', x: 2, span: 12, thick: pth, density: pde }];
  let wet = 9;
  const mk = (name: string, o: CarOpt): Case => ({
    name, seconds: 10, k: 20,
    build: wp => { wet = 9; const tw = W(line, props, wp, pools); settle(tw, 1.5); return { tw, cars: [car(tw, o)] }; },
    each: s => { if (s.cars[0].x() > 2 && s.cars[0].x() < 14) wet = Math.min(wet, ...s.cars[0].wheels.map(w => w.GetPosition().y - st(s, 'p').level)); },
    cam: s => [Math.max(4, Math.min(s.cars[0].x(), 13)), -0.8], label: s => '水面 ' + st(s, 'p').level.toFixed(2) + ' 桥面上的水 ' + Math.max(...st(s, 'p').wet),
  });
  // 桨轮 + 横梁：车自己不带浮力（圆轮是浮筒，会自己浮起来）。粒子水静下来比较密，实测密度 1.8 左右才沉
  const light = mk('2.5 千克的车走桥', { x: -3, mass: 2.5, body: 'bar', wheel: 'paddle', speed: psp });
  const heavy = mk('7 千克的车把浮桥压下去，掉进水里', { x: -3, mass: 7, body: 'bar', wheel: 'paddle', speed: psp });
  const sinker = mk('12 千克的车把浮桥压到水下，车泡进水里', { x: -3, mass: 12, body: 'bar', wheel: 'paddle', speed: psp, torque: 45 });
  const rl = run(light), wl = wet, rh = run(heavy), wh = wet, rs = run(sinker), ws = wet;
  // 桨轮半径 0.9：轮心离水面不到 0.9 米，桨叶就泡在水里了
  check(S, '轻车走桥过去，桥不沉、不沾水', ev(rl.s, 'pontoonSink').length === 0 && wl > 0.6 && rl.s.cars[0].x() > 16, `车到 x ${rl.s.cars[0].x().toFixed(1)}，轮心最低在水面上 ${wl.toFixed(2)} 米`);
  check(S, '7 千克压下浮桥、轮子泡水', ev(rh.s, 'pontoonSink').length > 0 && wh < 0.45, `沉桥事件 ${ev(rh.s, 'pontoonSink').map(e => e.t.toFixed(1) + 's')}，轮心最低在水面上 ${wh.toFixed(2)} 米（桨叶入水 ${(0.9 - wh).toFixed(2)} 米）`);
  check(S, '12 千克把浮桥压到水下、车泡进水里', ev(rs.s, 'pontoonSink').length > 0 && ws < 0.15 && ws < wh, `沉桥事件 ${ev(rs.s, 'pontoonSink').map(e => e.t.toFixed(1) + 's')}，轮心最低在水面上 ${ws.toFixed(2)} 米`);
  console.log(`    轮心离水面最低：2.5 千克 ${wl.toFixed(2)}，7 千克 ${wh.toFixed(2)}，12 千克 ${ws.toFixed(2)}；沉桥 ${ev(rh.s, 'pontoonSink').map(e => e.t.toFixed(1))} / ${ev(rs.s, 'pontoonSink').map(e => e.t.toFixed(1))}`);
  sheet(S, [[light.name, rl], [heavy.name, rh], [sinker.name, rs]]);
  bench(S, light, rl);
};

// 拦网：浮着的车被挡住；沉底的车从下面钻过去
SCENES.boom = () => {
  const S = 'boom';
  const line: Pt[] = [[-30, 0], [2, 0], [8, -4.5], [24, -4.5], [31.5, 0], [80, 0]];
  const pools: [number, number, number][] = [[2, 31.5, -0.4]];
  const props: PropDef[] = [{ type: 'boom', id: 'b', x: 17 }];
  const mk = (name: string, o: CarOpt): Case => ({
    name, seconds: 45, k: 18, until: s => s.cars[0].x() > 21,
    build: wp => { const tw = W(line, props, wp, pools); settle(tw, 1.5); return { tw, cars: [car(tw, o)] }; },
    cam: s => [Math.max(8, Math.min(s.cars[0].x(), 26)), -1.8],
  });
  const fl = mk('浮着的车（圆轮 + 方箱，3.5 千克）', { x: -2, mass: 3.5, body: 'box', wheel: 'circle' });
  const [bsp, btq, bm] = (process.env.BOOMSK || '3,30,13').split(',').map(Number);
  const sk = mk('沉底的车（桨轮 + 横梁，' + bm + ' 千克）', { x: -2, mass: bm, body: 'bar', wheel: 'paddle', torque: btq, speed: bsp });
  const rf = run(fl), rs = run(sk);
  const bx = 17;
  check(S, '浮着的车被拦住', rf.rec.maxX < bx - 1 && rf.rec.minY > -2.0, `车最远 x ${rf.rec.maxX.toFixed(1)}（拦网 ${bx} ± 1.2），车最低 y ${rf.rec.minY.toFixed(2)}`);
  check(S, '沉底的车钻过去', rs.s.cars[0].x() > bx + 3, `车最低 y ${rs.rec.minY.toFixed(2)}，最后 x ${rs.s.cars[0].x().toFixed(1)}`);
  sheet(S, [[fl.name, rf], [sk.name, rs]]);
  bench(S, fl, rf);
};

// 码头：只有浮在水面的车能上岸
SCENES.dock = () => {
  const S = 'dock';
  const line: Pt[] = [[-30, 0], [2, 0], [6, -4], [18, -4], [22, 0], [80, 0]];
  const pools: [number, number, number][] = [[2, 22, -0.3]];
  const props: PropDef[] = [{ type: 'dock', id: 'd', x: 16, w: 6 }];
  const mk = (name: string, o: CarOpt): Case => ({
    name, seconds: 30, k: 18,
    build: wp => { const tw = W(line, props, wp, pools); settle(tw, 1.5); return { tw, cars: [car(tw, o)] }; },
    cam: s => [Math.max(8, Math.min(s.cars[0].x(), 20)), -1.5],
    until: s => s.cars[0].x() > 25,
  });
  const fl = mk('浮着的车（圆轮 + 方箱，3.5 千克）上码头', { x: -2, mass: 3.5, body: 'box', wheel: 'circle' });
  const sk = mk('沉底的车（桨轮 + 横梁，13 千克）上不去', { x: -2, mass: 13, body: 'bar', wheel: 'paddle', torque: 30, speed: 3 });
  const rf = run(fl), rs = run(sk);
  check(S, '浮着的车上岸', rf.s.cars[0].x() > 18 && rf.s.cars[0].y() > 0, `车到 x ${rf.s.cars[0].x().toFixed(1)} y ${rf.s.cars[0].y().toFixed(2)}，用时 ${rf.s.tw.t.toFixed(1)}s`);
  check(S, '沉底的车被墙挡住', rs.s.cars[0].x() < 16 && rs.s.cars[0].y() < -2, `车在 x ${rs.s.cars[0].x().toFixed(1)} y ${rs.s.cars[0].y().toFixed(2)}`);
  sheet(S, [[fl.name, rf], [sk.name, rs]]);
  bench(S, fl, rf);
};

// 弹簧板：能量一定，越重弹得越近
SCENES.springpad = () => {
  const S = 'springpad';
  const line = pit(8, 14, 3);
  const [spE, spX] = (process.env.SPE || '300,5.5').split(',').map(Number);
  const props: PropDef[] = [{ type: 'springpad', id: 's', x: spX, energy: spE }];
  const mk = (mass: number): Case => ({
    name: mass + ' 千克的车', seconds: 7, k: 20,
    build: wp => { const tw = W(line, props, wp); return { tw, cars: [car(tw, { x: -8, mass })] }; },
    cam: s => [Math.max(4, Math.min(s.cars[0].x(), 16)), 1.5],
  });
  const out: [string, Run][] = [];
  const res: Record<number, Run> = {};
  for (const m of [3, 5, 7]) {
    const c = mk(m), r = run(c);
    res[m] = r;
    out.push([c.name, r]);
    console.log(`    ${m} 千克：最高 y ${r.rec.maxY.toFixed(2)}，最后 x ${r.s.cars[0].x().toFixed(1)} y ${r.s.cars[0].y().toFixed(2)}，弹了 ${st(r.s, 's').fires} 次`);
    if (m === 3) bench(S, c, r);
  }
  check(S, '轻车弹过 6 米的坑', ev(res[3].s, 'springFire').length > 0 && res[3].s.cars[0].x() > 15 && res[3].s.cars[0].y() > -0.5, `最后 x ${res[3].s.cars[0].x().toFixed(1)}`);
  check(S, '重车弹不远，掉坑', res[7].s.cars[0].y() < -1.5, `最后 x ${res[7].s.cars[0].x().toFixed(1)} y ${res[7].s.cars[0].y().toFixed(2)}`);
  check(S, '越重弹得越低', res[3].rec.maxY > res[5].rec.maxY && res[5].rec.maxY > res[7].rec.maxY, `最高点 ${[3, 5, 7].map(m => res[m].rec.maxY.toFixed(2)).join(' > ')}`);
  sheet(S, out);
};

// 摆锤：被撞了，轻车退得多、重车退得少
SCENES.pendulum = () => {
  const S = 'pendulum';
  const line = pit(0, 3, 2);
  const props: PropDef[] = [{ type: 'pendulum', id: 'p', x: 12, hold: 1.6 }];   // 摆到头停 1.6 秒：留出冲过去的时间
  // 车从坑和摆锤之间出发往摆锤开；记下被撞退的最大距离（走到的最远处往回退了多少）、有没有碰到锤
  let back = 0, far = -1e9, hit = -1, started = false;
  const touchBob = (s: Setup) => {
    const bob = s.tw.props!.get('p')!.bodies[0];
    for (const p of s.cars[0].parts) for (let e = p.GetContactList(); e; e = e.next) if (e.other === bob && e.contact.IsTouching()) return true;
    return false;
  };
  const mk = (name: string, mass: number, wait: boolean): Case => ({
    name, seconds: 9, k: 22, go: wait ? 99 : 0.2,
    build: wp => { back = 0; far = -1e9; hit = -1; started = false; const tw = W(line, props, wp); return { tw, cars: [car(tw, wait ? { x: 6, mass, speed: 6 } : { x: 6.5, mass, speed: 2.5 })] }; },
    each: s => {
      const x = s.cars[0].x(); far = Math.max(far, x); back = Math.max(back, far - x);
      if (hit < 0 && touchBob(s)) hit = s.tw.t;
      // 等的车：停在锤子扫不到的地方，锤子往右摆就跟在后面全速开（锤子比车快）
      if (wait && !started && st(s, 'p').angle > -0.3 && st(s, 'p').speed > 0) { started = true; s.cars[0].drive(true); }
    },
    cam: s => [Math.max(7, Math.min(s.cars[0].x() + 2, 15)), 2.2], label: s => '摆 ' + (st(s, 'p').angle * 57.3).toFixed(0) + '°' + (hit >= 0 ? ' 撞' : ''),
  });
  const cl = mk('2.5 千克的车迎着摆锤开（身后 3 米是坑）', 2.5, false), ch = mk('8 千克的车迎着摆锤开', 8, false), cw = mk('2.5 千克的车等锤子摆过去，全速冲过去', 2.5, true);
  const rl = run(cl), bl = back, rh = run(ch), bh = back, rw = run(cw), hw = hit, bw = back;
  const lc = rl.s.cars[0], flip = Math.abs(Math.atan2(Math.sin(lc.body.GetAngle()), Math.cos(lc.body.GetAngle()))) > 1.2, inPit = lc.x() < 3 && lc.y() < 0.5;
  check(S, '轻车被撞翻或撞回坑里，过不去', bl > 1.5 && lc.x() < 12 && (flip || inPit), `2.5 千克的车被撞退 ${bl.toFixed(2)} 米，${inPit ? '掉进坑里' : flip ? '翻了' : '还立着'}，最后 x ${lc.x().toFixed(1)}`);
  check(S, '重车退得少、不掉坑，最后过去', bh < bl * 0.6 && rh.s.cars[0].y() > 0 && rh.s.cars[0].x() > 17, `8 千克的车被撞退 ${bh.toFixed(2)} 米（轻车 ${bl.toFixed(2)}），最后 x ${rh.s.cars[0].x().toFixed(1)}`);
  check(S, '看准时机不被撞', hw < 0 && bw < 0.1 && rw.s.cars[0].x() > 17, `碰到锤子 ${hw < 0 ? '没有' : hw.toFixed(1) + 's'}，最后 x ${rw.s.cars[0].x().toFixed(1)}`);
  let lo = 0, hi = 0;
  const free: Case = { name: '没有车：马达带着摆，到头停一下', seconds: 8, k: 22, frames: 8, build: wp => ({ tw: W(line, props, wp), cars: [] }), cam: () => [12, 2.6], label: s => '摆 ' + (st(s, 'p').angle * 57.3).toFixed(0) + '°' };
  const rfree = run({ ...free, each: s => { const a = st(s, 'p').angle; lo = Math.min(lo, a); hi = Math.max(hi, a); } });
  check(S, '摆锤来回摆', lo < -1.0 && hi > 1.0, `摆角 ${(lo * 57.3).toFixed(0)}° ~ ${(hi * 57.3).toFixed(0)}°`);
  sheet(S, [[cl.name, rl], [ch.name, rh], [cw.name, rw], [free.name, rfree]]);
  bench(S, free, rfree);
};

// 升降台：等台子下来再上；台子在上面时开过去就上不去
SCENES.elevator = () => {
  const S = 'elevator';
  const line: Pt[] = [[-30, 0], [11.25, 0], [11.25, 2.6], [80, 2.6]];
  const mk = (name: string, start: 'low' | 'high'): Case => ({
    name, seconds: 14, k: 22,
    build: wp => { const tw = W(line, [{ type: 'elevator', id: 'e', x: 9.6, start }], wp); return { tw, cars: [car(tw, { x: 1, mass: 4 })] }; },
    cam: s => [Math.max(7, Math.min(s.cars[0].x(), 16)), 2], label: s => st(s, 'e').mode,
  });
  const good = mk('台子在下面：开上去、升上去、开走', 'low'), bad = mk('台子在上面：钻到台子底下，上不去', 'high');
  const rg = run(good), rb = run(bad);
  check(S, '坐升降台上高台', rg.s.cars[0].x() > 14 && rg.s.cars[0].y() > 2.6, `车到 x ${rg.s.cars[0].x().toFixed(1)} y ${rg.s.cars[0].y().toFixed(2)}`);
  check(S, '时机不对上不去（台子压到车顶就掉头）', rb.s.cars[0].y() < 1.5, `车在 x ${rb.s.cars[0].x().toFixed(1)} y ${rb.s.cars[0].y().toFixed(2)}`);
  let lo = 1, hi = 0;
  const cyc: Case = { name: '没有车：来回走', seconds: 14, k: 22, build: wp => ({ tw: W(line, [{ type: 'elevator', id: 'e', x: 9.6 }], wp), cars: [] }), cam: () => [10, 1.6], label: s => st(s, 'e').mode };
  const rc = run({ ...cyc, each: s => { const l = st(s, 'e').lift; lo = Math.min(lo, l); hi = Math.max(hi, l); } });
  check(S, '升降台来回走', lo < 0.02 && hi > 0.98, `行程 ${lo.toFixed(2)} ~ ${hi.toFixed(2)}`);
  sheet(S, [[good.name, rg], [bad.name, rb], [cyc.name, rc]]);
  bench(S, good, rg);
};

// 吊桥：往桶里倒水，桥放下来；不倒水桥不放，车掉河里
SCENES.drawbridge = () => {
  const S = 'drawbridge';
  const line: Pt[] = [[-30, 0], [2.65, 0], [2.65, -3.6], [4.55, -3.6], [4.55, 0], [6, 0], [6, -5], [12, -5], [12, 0], [80, 0]];
  const props: PropDef[] = [{ type: 'drawbridge', id: 'd', x: 6 }];
  let poured = 0;
  const wet: Case = {
    name: '往桶里倒水：桥放下，车过河', seconds: 16, k: 20, go: 7,
    build: wp => { poured = 0; const tw = W(line, props, wp); return { tw, cars: [car(tw, { x: -6, mass: 4 })] }; },
    each: s => { if (s.tw.t < 5 && s.tw.steps % 4 === 0) { pour(s, 3.6, 2.2, 1); poured++; } },
    cam: s => [Math.max(6, Math.min(s.cars[0].x() + 2, 14)), 1.2],
    label: s => '桶 ' + st(s, 'd').water.toFixed(2) + 'kg 桥 ' + (st(s, 'd').angle * 57.3).toFixed(0) + '°',
  };
  const dry: Case = {
    name: '不倒水：桥不放，车掉河里', seconds: 10, k: 20, go: 1,
    build: wp => { const tw = W(line, props, wp); return { tw, cars: [car(tw, { x: -6, mass: 4 })] }; },
    cam: s => [Math.max(6, Math.min(s.cars[0].x() + 2, 14)), 0.5],
    label: s => '桶 ' + st(s, 'd').water.toFixed(2) + 'kg 桥 ' + (st(s, 'd').angle * 57.3).toFixed(0) + '°',
  };
  const rw = run(wet), rd = run(dry);
  const dn = ev(rw.s, 'bridgeDown');
  check(S, '倒水放桥', dn.length > 0, `倒了 ${poured} 滴，${dn.length ? dn[0].t.toFixed(1) + 's 放下来' : '没放下'}，桶里 ${st(rw.s, 'd').water.toFixed(2)} 千克（要 ${st(rw.s, 'd').need}）`);
  check(S, '桥放下以后车过河', rw.s.cars[0].x() > 14 && rw.s.cars[0].y() > -0.5, `车到 x ${rw.s.cars[0].x().toFixed(1)} y ${rw.s.cars[0].y().toFixed(2)}`);
  check(S, '不倒水桥不放，车掉河里', ev(rd.s, 'bridgeDown').length === 0 && rd.s.cars[0].y() < -2, `桥 ${(st(rd.s, 'd').angle * 57.3).toFixed(0)}°，车 y ${rd.s.cars[0].y().toFixed(2)}`);
  sheet(S, [[wet.name, rw], [dry.name, rd]]);
  bench(S, dry, rd);
};

// 水炮：轻车被推回去、重车顶得住；开口的槽接得到水
SCENES.cannon = () => {
  const S = 'cannon';
  const line = flat();
  const [cr, cv] = (process.env.CAN || '0,0').split(',').map(Number);
  const extra = cr ? { rate: cr, speed: cv } : {};
  const props: PropDef[] = [{ type: 'cannon', id: 'c', x: 17, y: 2.6, angle: Math.PI + 0.12, ...extra }];
  const mk = (name: string, o: CarOpt): Case => ({
    name, seconds: 10, k: 22,
    build: wp => { const tw = W(line, props, wp); return { tw, cars: [car(tw, o)] }; },
    cam: s => [Math.max(8, Math.min(s.cars[0].x() + 2, 18)), 1.6], label: s => '粒子 ' + s.tw.ps.GetParticleCount(),
  });
  const light = mk('2.5 千克的车被水柱推回去', { x: 2, mass: 2.5 }), heavy = mk('7 千克的车顶着水柱开过去', { x: 2, mass: 7 });
  const rl = run(light), rh = run(heavy);
  check(S, '轻车过不去', rl.rec.maxX < 14 && rl.s.cars[0].x() < rl.rec.maxX - 0.5, `最远 x ${rl.rec.maxX.toFixed(1)}，最后 x ${rl.s.cars[0].x().toFixed(1)}`);
  check(S, '重车顶过去', rh.s.cars[0].x() > 19, `最后 x ${rh.s.cars[0].x().toFixed(1)}`);
  const cup: Case = {
    name: '停着的水槽车接水', seconds: 6, k: 22, go: 99,
    // 炮口抬高、往下斜着喷，水柱落进槽里
    build: wp => { const tw = W(line, [{ type: 'cannon', id: 'c', x: 17, y: 4.5, angle: Math.PI + 0.15, ...extra }], wp); const c = car(tw, { x: 11, mass: 4, body: 'cup' }); for (const j of c.joints) { j.EnableMotor(true); j.SetMotorSpeed(0); j.SetMaxMotorTorque(80); } return { tw, cars: [c] }; },
    cam: () => [13, 2.2], label: s => '槽里 ' + s.cars[0].water() + ' 滴',
  };
  const rcup = run(cup);
  check(S, '水槽接到水', rcup.s.cars[0].water() >= 10, `槽里 ${rcup.s.cars[0].water()} 滴`);
  const n = rh.s.tw.ps.GetParticleCount();
  check(S, '水滴有寿命（粒子数不涨）', n < 200, `喷了 ${st(rh.s, 'c').emitted} 滴，现在 ${n} 滴`);
  sheet(S, [[light.name, rl], [heavy.name, rh], [cup.name, rcup]]);
  bench(S, light, rl);
};

// 终点水箱：倒满触发事件
SCENES.tank = () => {
  const S = 'tank';
  const line = flat();
  const props: PropDef[] = [{ type: 'tank', id: 't', x: 8, need: 40 }];
  let at = -1, fillAt = 0;
  const c: Case = {
    name: '往水箱里倒水，到 40 滴触发 tankFull', seconds: 8, k: 30, go: 99,
    build: wp => { at = -1; return { tw: W(line, props, wp), cars: [] }; },
    each: s => { if (s.tw.t < 4 && s.tw.steps % 3 === 0) pour(s, 8, 3, 1, 1.4); const e = ev(s, 'tankFull'); if (at < 0 && e.length) { at = s.tw.t; fillAt = e[0].fill; } },
    cam: () => [8, 1.4], label: s => '箱里 ' + st(s, 't').fill + ' 滴',
  };
  const r = run(c);
  const e = ev(r.s, 'tankFull');
  check(S, '倒满触发', e.length === 1 && fillAt >= 40, `${at.toFixed(1)}s 触发，那时 ${fillAt} 滴；最后 ${st(r.s, 't').fill} 滴`);
  // 倒得不够不触发
  const few: Case = { ...c, name: '只倒 25 滴：不触发', each: s => { if (s.tw.steps % 3 === 0 && s.tw.steps / 3 < 25) pour(s, 8, 3, 1, 1.4); } };
  const rf = run(few);
  check(S, '不够不触发', ev(rf.s, 'tankFull').length === 0, `箱里 ${st(rf.s, 't').fill} 滴`);
  sheet(S, [[c.name, r], [few.name, rf]]);
  bench(S, c, r);
};

// 倒水坎：车过坎前倾，槽里的水洒掉；平路上不洒
SCENES.dumpramp = () => {
  const S = 'dumpramp';
  const [dh, du, dd] = (process.env.DR || '0,0,0').split(',').map(Number);
  const shape = dh ? { h: dh, up: du, down: dd } : {};
  // 车开到坎前 4 米时记一次槽里的水，开过坎 6 米再记一次：只算坎洒掉的（起步那一下晃出去的不算）
  let before = -1, after = -1;
  const mk = (name: string, withRamp: boolean, body: 'cup' | 'pan', n: number): Case => ({
    name, seconds: 8, k: 24, go: 0.5,
    build: wp => {
      before = after = -1;
      const tw = W(flat(), withRamp ? [{ type: 'dumpramp', id: 'r', x: 12, ...shape }] : [], wp);
      const c = car(tw, { x: 1, mass: 3.5, body, speed: 5, torque: 8 });
      fillCar(tw, c, n, body === 'pan' ? [-1.55, 0.8, 1.55, 1.5] : undefined);
      return { tw, cars: [c] };
    },
    each: s => { const x = s.cars[0].x(); if (before < 0 && x > 6) before = s.cars[0].water(); if (after < 0 && x > 18) after = s.cars[0].water(); },
    until: () => after >= 0,
    cam: s => [s.cars[0].x() + 1, 1.5], label: s => '槽里 ' + s.cars[0].water() + ' 滴',
  });
  const out: [string, Run][] = [];
  const res: Record<string, [number, number]> = {};
  for (const [key, name, ramp, body, n] of [
    ['pr', '水盘（壁高 0.85）过倒水坎', true, 'pan', 25], ['pf', '水盘走平路', false, 'pan', 25],
    ['cr', '深桶（壁高 1.3）过倒水坎', true, 'cup', 40],
  ] as [string, string, boolean, 'cup' | 'pan', number][]) {
    const r = run(mk(name, ramp, body, n));
    res[key] = [before, after];
    out.push([name, r]);
    console.log(`    ${name}：坎前 ${before} 滴，过后 ${after} 滴`);
    if (key === 'pr') bench(S, mk(name, ramp, body, n), r);
  }
  const lost = (k: string) => res[k][0] - res[k][1], frac = (k: string) => lost(k) / Math.max(1, res[k][0]);
  check(S, '水盘过坎洒掉一大半', frac('pr') >= 0.5, `${res.pr[0]} 滴洒掉 ${lost('pr')}`);
  check(S, '平路上同一段不怎么洒', frac('pf') <= 0.15, `${res.pf[0]} 滴洒掉 ${lost('pf')}`);
  check(S, '深桶倒不干净（洒得比水盘少）', frac('cr') < frac('pr') && res.cr[1] > 10, `${res.cr[0]} 滴洒掉 ${lost('cr')}，还剩 ${res.cr[1]}`);
  sheet(S, out);
};

// ---------------------------------------------------------------- 主程序
const names = ONLY.length ? ONLY : Object.keys(SCENES);
for (const n of names) {
  if (!SCENES[n]) { console.log('没有场景 ' + n); continue; }
  console.log('[' + n + ']');
  SCENES[n]();
}
console.log('\n每步耗时（毫秒，含物理世界）：');
for (const p of perf) {
  console.log(`  ${p.scene.padEnd(12)} 世界 ${p.world.toFixed(3)}  机关 step ${p.props.toFixed(4)}` + (p.base != null ? `  没有机关的同一个世界 ${p.base.toFixed(3)}（机关多 ${(p.world + p.props - p.base).toFixed(3)}）` : '') + `  粒子 ${p.particles}`);
}
const bad = results.filter(r => !r.ok);
console.log(`\n${results.length - bad.length} / ${results.length} 通过`);
if (bad.length) { for (const b of bad) console.log('  ✗ ' + b.scene + ' · ' + b.name + '：' + b.msg); process.exit(1); }
void lineY;
