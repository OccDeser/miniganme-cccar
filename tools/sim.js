// 不开画面跑关卡，调数值用。
//   npx tsx tools/sim.js                                   每关用默认的字、不用道具跑一遍
//   npx tsx tools/sim.js 2-1 十口十                         第二章第一关（也可以写总序号 6），三个字依次是 后轮、车身、前轮
//   npx tsx tools/sim.js 1 十口十 "20:ball,45:skill:body,60:swap:front:回"
//                                                          车开到 20 米用球，45 米激活车身的技能，60 米把前轮换成「回」
//   npx tsx tools/sim.js 1 十口十 auto                      卡住就自动用道具（先球，再技能，再换字）
//   npx tsx tools/sim.js shapes                            看几个字的笔画面积、封闭面积、凹槽和重心
const { createSession, LEVELS } = require('../js/core/session.js');
const { buildShape } = require('../js/core/shape.js');
const { skillOf } = require('../js/core/skills.js');
const { mulberry32 } = require('../js/core/rng.js');

function parseSetup(str) {
  if (!str) return null;
  const c = Array.from(str);
  return { rear: c[0], body: c[1], front: c[2] };
}

// 跑一局，返回结果。script：按位置触发的道具脚本，或 'auto'
// 粒子系统内部排序用 Math.random 挑基准，每局前换成固定种子，同样的输入结果才一样
function run(li, setupStr, script, opt) {
  opt = opt || {};
  Math.random = mulberry32(opt.seed || 1);
  const s = createSession(li, parseSetup(setupStr), { seed: 1 });
  const auto = script === 'auto';
  const plan = auto ? [] : (script || '').split(',').filter(Boolean).map(t => {
    const [x, kind, a, b] = t.split(':');
    return { x: +x, kind, a, b };
  });
  const log = [];
  let swapCh = opt.swapCh || '回';
  while (s.state === 'play') {
    const x = s.phys.x();
    while (plan.length && x >= plan[0].x) {
      const p = plan.shift();
      let ok;
      if (p.kind === 'ball') ok = s.useBall();
      else if (p.kind === 'skill') ok = s.useSkill(p.a);
      else if (p.kind === 'swap') { ok = s.beginSwap(p.a) && s.swapWrite(p.b) === 'applied'; s.endSwap(); }
      log.push(x.toFixed(0) + 'm ' + p.kind + (ok ? '' : '(没用成)'));
    }
    if (auto && s.phys.car.stuckTime > 1.5 && !s.busy()) {
      let used = null;
      if (s.canUse('ball')) { s.useBall(); used = 'ball'; }
      else if (s.canUse('skill')) { const r = s.skillRoles()[0]; s.useSkill(r); used = 'skill:' + skillOf(s.parts[r]); }
      else if (s.canUse('swap')) { s.beginSwap('front'); s.swapWrite(swapCh); s.endSwap(); used = 'swap'; }
      if (used) log.push(x.toFixed(0) + 'm ' + used);
    }
    s.update(1 / 60);
  }
  return { s, r: s.result, log };
}

function line(li, setupStr, script) {
  const t0 = Date.now();
  const { s, r, log } = run(li, setupStr, script);
  const p = s.parts;
  console.log((LEVELS[li].id || '') + ' ' + LEVELS[li].name, p.rear + p.body + p.front, r.win ? '通关' : '失败', '用时', r.time.toFixed(1) + 's', '雨', r.rain, '星', r.stars,
    '扶正', s.phys.car.resets, '| 到达', s.phys.x().toFixed(0) + '/' + s.terrain.finishX.toFixed(0) + 'm',
    log.length ? '| 道具 ' + log.join(' ') : '', '|', ((Date.now() - t0) / (r.time * 60)).toFixed(3) + 'ms/帧');
}

if (require.main === module) {
  const a = process.argv[2];
  if (a === 'shapes') {
    for (const ch of '一十口日山凹舟水车田人回') {
      const b = buildShape(ch, 'body'), w = buildShape(ch, 'wheel');
      const cnt = k => Array.from(b.cells.kind).filter(x => x === k).length * b.cellArea;
      console.log(ch, '车身 笔画', b.strokeArea.toFixed(2), '封闭', cnt(2).toFixed(2), '凹槽', b.cavityArea.toFixed(2), '重心高', b.centroid.y.toFixed(2), '| 轮 段数', w.segs.length);
    }
  } else if (a != null) {
    const li = /^\d+-\d+$/.test(a) ? LEVELS.findIndex(l => l.id === a) : +a;
    line(li, process.argv[3], process.argv[4]);
  }
  else for (let i = 0; i < LEVELS.length; i++) line(i);
}
module.exports = { run, parseSetup };
