// 不开画面跑关卡，调数值用。车用预设名写：后轮/车身/前轮（只写两个就是前后轮一样），见 js/core/presets.ts。
//   npx tsx tools/sim.js                                   每关用默认的车、不用道具跑一遍
//   npx tsx tools/sim.js 2-1 paddle/box/paddle             第二章第一关（也可以写总序号 6）
//   npx tsx tools/sim.js 3-4 small/bar "20:jump,45:ball,60:swap:body:box"
//                                                          开到 20 米装弹簧腿，45 米用球，60 米把车身重画成方箱
//   npx tsx tools/sim.js 3-4 small/bar "" --seed 3 --shift 2   换一个种子、开头多 2 米平路
// 道具脚本：逗号分开，每条「x:动作」，车身开到 x 米时做；动作是 ball、swap:部位:预设名，或装置名（fly dash jump float steady grow）。
// x 前面写 t 就是按时间（如 t12:jump：第 12 秒）。
// 粒子系统内部排序用 Math.random 挑基准，每局前换成固定种子，同样的输入结果才一样（docs/physics.md 第 8 条）。
// 调参时不改 config.ts 也能试：CFG='{"INK_SG":2}' 合并到 config 上（verify 的子进程也读这个环境变量）
if (process.env.CFG) Object.assign(require('../js/core/config.js'), JSON.parse(process.env.CFG));
const { createSession, LEVELS } = require('../js/core/session.js');
const { mulberry32 } = require('../js/core/rng.js');

const GADGETS = ['fly', 'dash', 'jump', 'float', 'steady', 'grow'];

// 调关卡时不改 levels.ts 也能试：LEVEL_PATCH='{"2-2":{"segments":{"1":{"shelf":2}},"props":{"0":{"sink":0.3}},"targetTime":45}}'
// segments、props 按下标合并到那一段、那个机关上，别的字段直接覆盖（verify 的子进程也读这个环境变量）
if (process.env.LEVEL_PATCH) {
  const patch = JSON.parse(process.env.LEVEL_PATCH);
  for (const id in patch) {
    const lv = LEVELS.find(l => l.id === id);
    for (const k in patch[id]) {
      if (k === 'segments' || k === 'props') for (const i in patch[id][k]) Object.assign(lv[k][+i], patch[id][k][i]);
      else lv[k] = patch[id][k];
    }
  }
}

// 'paddle/box/paddle' → { rear, body, front }；'paddle/box' → 前后轮一样
function parseSetup(str) {
  if (!str) return null;
  const p = str.split('/');
  return { rear: p[0], body: p[1], front: p[2] || p[0] };
}
const specOf = st => st.rear + '/' + st.body + '/' + st.front;

function parseScript(str) {
  return (str || '').split(',').filter(Boolean).map(t => {
    const [at, kind, a, b] = t.split(':');
    const byTime = at[0] === 't';
    return { at: +(byTime ? at.slice(1) : at), byTime, kind, a, b };
  });
}

// 关卡定义的一份拷贝，开头的平路加长 shift 米：后面所有地形、机关整体往后挪，车到每个障碍时轮子转到的角度就不一样了。
// 用来看一个解法稳不稳（只在某个角度碰巧过得去的不算）
function shifted(lv, shift) {
  if (!shift) return lv;
  const def = Object.assign({}, lv, { segments: lv.segments.map(s => Object.assign({}, s)) });
  def.segments[0].len += shift;
  if (lv.props) def.props = lv.props.map(p => Object.assign({}, p, { x: p.x + shift }));
  return def;
}

function levelOf(li) {
  if (typeof li === 'object') return li;
  if (typeof li === 'string' && /^\d+-\d+$/.test(li)) return LEVELS.find(l => l.id === li);
  return LEVELS[+li];
}

// 跑一局，返回 { s, r, log, info }。li：关卡序号、编号（'2-3'）或关卡定义；script：道具脚本
// opt.seed：种子（Math.random 和雨都用它，默认 1）；opt.shift：开头平路加长几米（脚本的位置跟着挪）；
// opt.stuck：卡住（几乎没前进）这么多秒就提前算失败（扫矩阵省时间，默认不提前）；opt.each(s)：每步之后调用
function run(li, setupStr, script, opt) {
  opt = opt || {};
  const seed = opt.seed != null ? opt.seed : 1, shift = opt.shift || 0;
  Math.random = mulberry32(seed * 7919 + 13);
  const lv = shifted(levelOf(li), shift);
  const s = createSession(lv, parseSetup(setupStr), { seed });
  const plan = parseScript(script).map(p => Object.assign(p, { at: p.byTime ? p.at : p.at + shift }));
  const log = [];
  const info = { maxKg: 0, maxDrops: 0, minY: Infinity, events: [], stuckOut: false, steps: 0, ms: 0, maxParticles: 0 };
  const t0 = Date.now();
  while (s.state === 'play') {
    const x = s.phys.x();
    while (plan.length && (plan[0].byTime ? s.time >= plan[0].at : x >= plan[0].at)) {
      const p = plan.shift();
      let ok;
      if (p.kind === 'ball') ok = s.useBall();
      else if (p.kind === 'swap') { ok = s.beginSwap(p.a) && s.swapWrite(p.b) === 'applied'; s.endSwap(); }
      else if (GADGETS.includes(p.kind)) ok = s.useGadget(p.kind);
      else throw new Error('不认识的道具动作 ' + p.kind);
      log.push(x.toFixed(0) + 'm ' + p.kind + (p.a ? ':' + p.a : '') + (p.b ? ':' + p.b : '') + (ok ? '' : '(没用成)'));
    }
    s.update(1 / 60);
    info.steps++;
    const w = s.weight();
    info.maxKg = Math.max(info.maxKg, w.kg); info.maxDrops = Math.max(info.maxDrops, w.drops);
    info.minY = Math.min(info.minY, s.phys.car.body.b.GetPosition().y);
    info.maxParticles = Math.max(info.maxParticles, s.phys.ps.GetParticleCount());
    for (const e of s.events) if (e.type === 'prop') info.events.push(e.prop.type + '@' + e.prop.t.toFixed(1));
    s.events.length = 0;
    if (opt.each) opt.each(s);
    if (opt.stuck && s.state === 'play' && s.phys.car.stuckTime > opt.stuck) { s.giveUp(); info.stuckOut = true; }
  }
  info.ms = (Date.now() - t0) / Math.max(1, info.steps);
  return { s, r: s.result, log, info };
}

function fmt(lv, setupStr, o) {
  const { s, r, log, info } = o;
  return (lv.id || '') + ' ' + lv.name + ' ' + specOf(s.parts) + (r.win ? ' 通关 ' : ' 失败 ') + r.time.toFixed(1) + 's ★' + r.stars +
    ' 墨' + (r.ink != null ? r.ink.toFixed(1) : '?') + ' 水' + r.rain + '滴 最重' + info.maxKg.toFixed(1) + 'kg 最低y' + info.minY.toFixed(1) +
    ' 扶正' + s.phys.car.resets + ' | 到 ' + s.phys.x().toFixed(0) + '/' + s.terrain.finishX.toFixed(0) + 'm' +
    (info.events.length ? ' | 机关 ' + info.events.join(' ') : '') + (log.length ? ' | 道具 ' + log.join(' ') : '') +
    ' | ' + info.ms.toFixed(2) + 'ms/步 粒子≤' + info.maxParticles;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const take = (k, d) => { const i = args.indexOf(k); return i >= 0 ? +args.splice(i, 2)[1] : d; };
  const seed = take('--seed', 1), shift = take('--shift', 0);
  const a = args[0];
  if (a != null) {
    const lv = levelOf(a);
    if (!lv) { console.error('没有这一关：' + a); process.exit(1); }
    const st = args[1] || specOf(lv.start);
    console.log(fmt(lv, st, run(lv, st, args[2] || '', { seed, shift })));
  } else for (const lv of LEVELS) console.log(fmt(lv, specOf(lv.start), run(lv, specOf(lv.start), '', { seed, stuck: 30 })));
}
module.exports = { run, parseSetup, parseScript, specOf, shifted, levelOf, GADGETS };
