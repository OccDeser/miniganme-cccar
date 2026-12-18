// 物理胶片：进一段指定的路，每隔一段时间截车附近的画面，拼成一张图，用来“看”物理对不对。
// 光看数字（用时、过没过关）看不出车在水里是浮是沉、接的水是不是平的，改物理一定要拍胶片看。
//   npx tsx tools/film.js [场景名 ...] [--out 目录]      不写场景名就全拍（标定那几卷除外），默认输出到 shots/film/
//   npx tsx tools/film.js 3-3                          拍一关：用 verify.js 里记下来的第一个解法（开局 + 道具脚本）
//   npx tsx tools/film.js 3-3:2 3-3:trap 3-3:trap2     第二个解法、第一个陷阱、第二个陷阱
//   npx tsx tools/film.js levels                       每关拍第一个解法和第一个陷阱（48 卷）
//   npx tsx tools/film.js calib                        只拍标定那几卷（docs/level-design.md 第 1 节的表，calib-test.js 断言同样的事）
// 每张图下面标着：时间、车身位置、车里的水（粒子数）、速度。最后打印各场景的平均水平速度。
const fs = require('fs');
const path = require('path');
const { harness, preload } = require('./ui-test.js');
const { createCanvas } = require('@napi-rs/canvas');

const POOL = [{ t: 'flat', len: 8 }, { t: 'water', w: 22, d: 1.8 }, { t: 'flat', len: 20 }];
const RAIN = [{ t: 'flat', len: 6 }, { t: 'flat', len: 30, rain: true }, { t: 'slope', len: 8, rise: 2 }, { t: 'slope', len: 8, rise: -3 }, { t: 'flat', len: 20 }];
const FLAT = [{ t: 'flat', len: 60 }];
const STEEP = [{ t: 'flat', len: 6 }, { t: 'slope', len: 6, rise: 1.5 }, { t: 'flat', len: 30 }];
const DEEP_RAIN = [{ t: 'flat', len: 8 }, { t: 'water', w: 44, d: 4, rain: true }, { t: 'flat', len: 20 }];
// 标定用的路：4 米深的池子（考浮沉）、40 米长的深水（考划水）、24° 出水坡的浅池、25° 干坡
const DEEP = [{ t: 'flat', len: 8 }, { t: 'water', w: 26, d: 4 }, { t: 'flat', len: 20 }];
const TANK = [{ t: 'flat', len: 8 }, { t: 'water', w: 14, d: 5, slope: 0.01 }, { t: 'flat', len: 20 }];   // 同 calib-test.js 的水箱
const SWIM = [{ t: 'flat', len: 8 }, { t: 'water', w: 40, d: 4 }, { t: 'flat', len: 20 }];
const FORD = [{ t: 'flat', len: 8 }, { t: 'water', w: 16, d: 1.8, slope: 2.2 }, { t: 'flat', len: 20 }];
const RAMP = [{ t: 'flat', len: 8 }, { t: 'slope', len: 6, rise: 2.8 }, { t: 'flat', len: 20 }];
const car = (rear, body, front) => ({ rear, body, front });

// 场景：路、三个零件（后轮 车身 前轮，presets.ts 里的预设名）、从第几秒开始拍、每隔几秒一张、拍几张
// fill：一开始往车身凹槽里倒满几成水；brake：第几秒把马达停住（急刹，看水往前涌、洒出去）
// level：拍一关（关卡编号如 '3-3'）；script：按位置用道具，格式同 sim.js
// drop：和 calib-test.js 的水箱一样，水池灌好后把车摆到池子中间的水面上、关掉马达，看它浮还是沉；whole：截整个比赛画面（看得到池底）
const SCENES = {
  'rain-wave': { segs: RAIN, picks: car('cross', 'wave', 'cross'), start: 2, every: 0.7, frames: 18 },
  'rain-cup': { segs: RAIN, picks: car('cross', 'cup', 'cross'), start: 2, every: 0.7, frames: 18 },
  'water-box-cross': { segs: POOL, picks: car('cross', 'box', 'cross'), start: 1.5, every: 0.8, frames: 18 },
  'water-box-square': { segs: POOL, picks: car('square', 'box', 'square'), start: 1.5, every: 0.8, frames: 18 },
  'water-box-paddle': { segs: POOL, picks: car('paddle', 'box', 'paddle'), start: 1.5, every: 0.8, frames: 18 },
  'water-hull-paddle': { segs: POOL, picks: car('paddle', 'hull', 'paddle'), start: 1.5, every: 0.8, frames: 18 },
  'water-bar-cross': { segs: POOL, picks: car('cross', 'bar', 'cross'), start: 1.5, every: 0.8, frames: 18 },
  'water-bar-paddle': { segs: POOL, picks: car('paddle', 'bar', 'paddle'), start: 1.5, every: 0.8, frames: 18 },
  'water-wave-paddle': { segs: POOL, picks: car('paddle', 'wave', 'paddle'), start: 1.5, every: 0.8, frames: 18 },
  'slosh-brake': { segs: FLAT, picks: car('paddle', 'bucket', 'paddle'), fill: 0.75, brake: 2.6, start: 1.6, every: 0.2, frames: 24 },
  'spill-slope': { segs: STEEP, picks: car('paddle', 'bucket', 'paddle'), fill: 0.9, start: 0.8, every: 0.25, frames: 18 },
  'flood-tray': { segs: DEEP_RAIN, picks: car('paddle', 'tray', 'paddle'), start: 2.5, every: 0.5, frames: 24 },
  // ---- 标定
  'calib-box-floats': { segs: TANK, picks: car('paddle', 'box', 'paddle'), drop: true, whole: true, start: 0, every: 1.2, frames: 18, calib: true },
  'calib-bar-sinks': { segs: TANK, picks: car('paddle', 'bar', 'paddle'), drop: true, whole: true, start: 0, every: 1.2, frames: 18, calib: true },
  'calib-circle-floats': { segs: TANK, picks: car('circle', 'bar', 'circle'), drop: true, whole: true, start: 0, every: 1.2, frames: 18, calib: true },
  'calib-cup-empty': { segs: TANK, picks: car('paddle', 'cup', 'paddle'), drop: true, whole: true, start: 0, every: 1.2, frames: 18, calib: true },
  'calib-cup-full': { segs: TANK, picks: car('paddle', 'cup', 'paddle'), fill: 1, drop: true, whole: true, start: 0, every: 1.2, frames: 18, calib: true },
  'calib-swim-paddle': { segs: SWIM, picks: car('paddle', 'box', 'paddle'), start: 2, every: 1.2, frames: 18, calib: true },
  'calib-swim-circle': { segs: SWIM, picks: car('circle', 'box', 'circle'), start: 2, every: 1.2, frames: 18, calib: true },
  'calib-ford-bank': { segs: FORD, picks: car('circle', 'box', 'circle'), start: 1, every: 0.6, frames: 18, calib: true },
  'calib-ramp25': { segs: RAMP, picks: car('paddle', 'box', 'paddle'), start: 1, every: 0.5, frames: 12, calib: true },
};

// 关卡编号 → 用 verify.js 里记下来的解法（或陷阱）拍。'3-3' 第一个解法，'3-3:2' 第二个，'3-3:trap' 第一个陷阱，'3-3:trap2' 第二个
function levelScene(name) {
  const { SOL } = require('./verify.js');
  const { parseSetup } = require('./sim.js');
  const [id, which] = name.split(':');
  const m = /^(trap)?(\d*)$/.exec(which || '');
  if (!SOL[id] || !m) return null;
  const list = m[1] ? SOL[id].traps : SOL[id].sols, sol = list[(+m[2] || 1) - 1];
  if (!sol) return null;
  const lv = require('../js/core/levels.js').find(l => l.id === id);
  const len = lv.segments.reduce((a, s) => a + (s.len || s.w || 0), 0);
  // 关越长、拍得越稀，一卷 36 张左右（6 列 6 行）
  const every = Math.max(0.5, Math.min(1.4, (lv.targetTime || 20) / 30));
  return { level: id, picks: parseSetup(sol[0]), script: sol[1], start: 0.3, every, frames: 36, len, whole: true, cw: 300 };
}

// 道具脚本：同 sim.js，「x:动作」车开到 x 米时用，「tX:动作」第 X 秒用；动作是 ball、swap:部位:预设名，或装置名
function parseScript(str) {
  return (str || '').split(',').filter(Boolean).map(t => {
    const [at, kind, a, b] = t.split(':');
    const byTime = at[0] === 't';
    return { x: +(byTime ? at.slice(1) : at), byTime, kind, a, b };
  });
}

function film(name, sc, out) {
  const T = harness({ H: 812, dpr: 1, out });
  T.toScene('title', 2000);
  const LEVELS = require('../js/core/levels.js');
  let li = 0;
  if (sc.level) {
    li = LEVELS.findIndex(l => l.id === sc.level);
    delete LEVELS[li].teach;   // 新手引导会把比赛停住，拍胶片不要
  }
  else {
    const L0 = LEVELS[0];
    for (const k of Object.keys(L0)) if (!['chapter', 'index', 'id'].includes(k)) delete L0[k];
    Object.assign(L0, { name: 'film', tip: '', start: sc.picks, items: {}, targetTime: 99, targetRain: 99, timeLimit: 300, segments: sc.segs });
  }
  T.G.go('play', { level: li, picks: sc.picks }, { fade: false });
  T.step(5);
  const s = () => T.S().session, ph = () => s().phys;
  if (sc.drop) {
    // 等水池灌好、静一静，再把车摆到池子中间的水面上方 1 米，马达关掉
    T.step(120);
    const pool = s().terrain.pools[0], car = ph().car, C = require('../js/core/config.js');
    const x = (pool.x0 + pool.x1) / 2, wy = pool.level + 1.0;
    for (const [p, dx] of [[car.body, 0], [car.front, C.AXLE_X], [car.rear, -C.AXLE_X]]) p.b.SetTransformXY(x + dx, p === car.body ? wy - car.body.shape.axleY : wy, 0);
    for (const w of [car.front, car.rear]) w.joint.EnableMotor(false);
  }
  if (sc.fill) ph().pour(sc.fill);
  const plan = parseScript(sc.script), used = [];
  // 一帧一帧走：到点用道具、踩刹车
  let braked = false;
  const run = n => {
    for (let i = 0; i < n && !s().result; i++) {
      const x = ph().x();
      while (plan.length && (plan[0].byTime ? s().time >= plan[0].x : x >= plan[0].x)) {
        const p = plan.shift();
        let ok;
        if (p.kind === 'ball') ok = s().useBall();
        else if (['fly', 'dash', 'jump', 'float', 'steady', 'grow'].includes(p.kind)) ok = s().useGadget(p.kind);
        else if (p.kind === 'swap') { ok = s().beginSwap(p.a) && s().swapWrite(p.b) === 'applied'; s().endSwap(); }
        used.push(x.toFixed(0) + 'm ' + p.kind + (p.a ? ':' + p.a : '') + (ok ? '' : '(没用成)'));
      }
      if (sc.brake != null && !braked && s().time >= sc.brake) {
        braked = true;
        for (const w of [ph().car.front, ph().car.rear]) w.joint.SetMotorSpeed(0);   // 扭矩上限照常按轮子压力算
      }
      T.step(1);
    }
  };
  const R0 = T.S().L.world, cw = sc.whole ? (sc.cw || 200) : 230, ch = sc.whole ? Math.round(200 * R0.h / R0.w) : 170, cols = 6, rows = Math.ceil(sc.frames / cols);
  const sheet = createCanvas(cw * cols, (ch + 18) * rows);
  const sx = sheet.getContext('2d');
  sx.fillStyle = '#fff'; sx.fillRect(0, 0, sheet.width, sheet.height);
  const screen = T.G.ctx.canvas;
  run(Math.round(sc.start * 60));
  const x0 = ph().car.body.b.GetPosition().x, t0 = s().time;
  let shots = 0;
  for (let i = 0; i < sc.frames; i++) {
    shots = i + 1;
    const r = T.S().L.world, cx = r.x + r.w * 0.32, cy = r.y + r.h * 0.62;
    const col = i % cols, row = Math.floor(i / cols);
    if (sc.whole) sx.drawImage(screen, r.x, r.y, r.w, r.h, col * cw, row * (ch + 18), cw, ch);
    else sx.drawImage(screen, cx - cw / 2, cy - ch * 0.6, cw, ch, col * cw, row * (ch + 18), cw, ch);
    const c = ph().car, p = c.body.b.GetPosition(), v = c.body.b.GetLinearVelocity();
    sx.fillStyle = '#000'; sx.font = '12px sans-serif';
    sx.fillText('t' + s().time.toFixed(1) + ' x' + p.x.toFixed(1) + ' y' + p.y.toFixed(2) + ' v' + v.x.toFixed(1) + ' 水' + c.drops, col * cw + 4, row * (ch + 18) + ch + 13);
    if (s().result) break;
    run(Math.round(sc.every * 60));
  }
  const f = path.join(out, name + '.png');
  // 提前到终点（或失败）就把下面空着的行裁掉
  const usedH = Math.ceil(shots / cols) * (ch + 18), cut = createCanvas(sheet.width, usedH);
  cut.getContext('2d').drawImage(sheet, 0, 0);
  fs.writeFileSync(f, cut.toBuffer('image/png'));
  const dx = ph().car.body.b.GetPosition().x - x0, dt = s().time - t0;
  const res = s().result ? (s().result.win ? ' 过关' : ' 失败') : '';
  console.log(name.padEnd(20) + ' 平均速度 ' + (dx / dt).toFixed(2) + ' 米/秒' + res + (used.length ? ' | 道具 ' + used.join(' ') : '') + '  → ' + f);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args.splice(oi, 2)[1] : path.join('shots', 'film');
  fs.mkdirSync(out, { recursive: true });
  let names = args.length ? args : Object.keys(SCENES).filter(n => !SCENES[n].calib);
  if (names.length === 1 && names[0] === 'calib') names = Object.keys(SCENES).filter(n => SCENES[n].calib);
  if (names.length === 1 && names[0] === 'levels') names = [].concat(...require('../js/core/levels.js').map(l => [l.id, l.id + ':trap']));
  // 先把素材图解码好，胶片里才有世界美术（天空、地面、水池……），不然是朴素的纯色
  preload().then(() => {
    for (const n of names) {
      const sc = SCENES[n] || (/^\d-\d(:|$)/.test(n) ? levelScene(n) : null);
      if (!sc) { console.error('没有这个场景：' + n + '，可选：' + Object.keys(SCENES).join(' ') + '，或关卡编号如 3-3'); process.exitCode = 1; continue; }
      film(n.replace(':', '-'), sc, out);
    }
  }).catch(e => { console.error(e.stack || e); process.exit(1); });
}

module.exports = { film, SCENES };
