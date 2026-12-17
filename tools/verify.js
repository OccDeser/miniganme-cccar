// 关卡验收：每关跑完整字池（不用道具）、默认的字、记下来的解法；要道具的关再用一个通用道具脚本跑完整字池。
//   npx tsx tools/verify.js                 全部 24 关（多进程并行），最后打一张一行一关的表
//   npx tsx tools/verify.js 3-2 3-3         只验这几关
//   QUICK=1 npx tsx tools/verify.js         用小字池，快速看一眼
// 解法和通用脚本写在下面 SOL 里：开局三个字（后轮 车身 前轮）+ 按位置触发的道具脚本（格式见 sim.js）。
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// gen：要道具的关，给所有开局用的通用脚本（多半是先把前轮换成技能字再用技能）
// sols：验证过的解法（至少 3 种不同开局）。这张表是旧物理（planck + 自己算的浮力、划水、道具力）下记的；
//   #18 换成引擎物理以后，第二至四章大多过不了（见 docs/physics.md 的“已知问题”），要按新物理重新设计关卡、重记解法
const SOL = {
  '1-1': { sols: [['十一十', ''], ['口一口', ''], ['十山十', '']] },
  '1-2': { sols: [['十一十', ''], ['口山口', ''], ['田山田', '']] },
  '1-3': { sols: [['口一口', ''], ['田一田', ''], ['田山田', '']] },
  '1-4': { sols: [['十一十', ''], ['王山王', ''], ['田山田', '']] },
  '1-5': { sols: [['十一十', ''], ['田山田', ''], ['口山口', '']] },
  '1-6': { sols: [['十一十', ''], ['口山口', ''], ['车回车', '']] },
  '2-1': { sols: [['口一口', ''], ['回口回', ''], ['口山口', '']] },
  '2-2': { sols: [['口一口', ''], ['口凹口', ''], ['回山回', '']] },
  '2-3': { sols: [['口一口', ''], ['口口口', ''], ['回凹回', '']] },
  '2-4': {
    gen: '9:skill:body,9:skill:front,9:skill:rear,44:skill:body,44:skill:front,44:skill:rear',
    sols: [['十舟十', '9:skill:body,44:skill:body'], ['十船十', '9:skill:body,44:skill:body'], ['米舟米', '9:skill:body,44:skill:body'], ['舟一舟', '9:skill:front,44:skill:front'], ['口舟口', '9:skill:body,44:skill:body']],
  },
  '2-5': { sols: [['口一口', ''], ['口口口', ''], ['回凹回', '']] },
  '2-6': {
    gen: '9:skill:body,9:skill:front,9:skill:rear,112:skill:body,112:skill:front,112:skill:rear',
    sols: [['十舟十', '9:skill:body,112:skill:body'], ['口舟口', '9:skill:body,112:skill:body'], ['回舟回', '68:skill:body,112:skill:body'], ['米船米', '68:skill:body,112:skill:body'], ['口一口', '']],
  },
  '3-1': { gen: '8:swap:rear:口', sols: [['十一十', '8:swap:rear:口'], ['十一十', '8:swap:rear:回'], ['口一口', ''], ['口山口', '']] },
  '3-2': { gen: '9:ball,86:ball', sols: [['十一十', '9:ball,86:ball'], ['口一口', '9:ball,86:ball'], ['十口十', '9:ball,86:ball'], ['口山口', '10:ball,87:ball'], ['口凹口', '9:ball,86:ball']] },
  '3-3': {
    gen: '8:swap:front:跳,11:skill:front,82:skill:front',
    sols: [['十一十', '8:swap:front:跳,11:skill:front,82:skill:front'], ['十一十', '8:swap:body:跳,11:skill:body,82:skill:body'], ['口一口', '8:swap:body:跳,11:skill:body,82:skill:body'], ['十口十', '8:swap:body:跳,11:skill:body,82:skill:body'], ['口山口', '8:swap:rear:跳,11:skill:rear,82:skill:rear']],
  },
  '3-4': {
    gen: '8:swap:front:飞,11:skill:front,63:skill:front',
    sols: [['十一十', '8:swap:front:飞,11:skill:front,63:skill:front'], ['十一十', '8:swap:body:飞,11:skill:body,63:skill:body'], ['口一口', '8:swap:body:飞,11:skill:body,63:skill:body'], ['口飞口', '11:skill:body,63:skill:body'], ['十飞十', '11:skill:body,63:skill:body']],
  },
  '3-5': {
    gen: '8:swap:front:大,11:skill:front,67:skill:front',
    sols: [['十一十', '8:swap:front:大,11:skill:front,67:skill:front'], ['十一十', '8:swap:body:大,11:skill:body,67:skill:body'], ['口一口', '8:swap:front:大,11:skill:front,67:skill:front'], ['十口十', '8:swap:front:大,11:skill:front,67:skill:front'], ['口山口', '8:swap:front:大,11:skill:front,67:skill:front']],
  },
  '3-6': {
    gen: '9:ball,52:swap:front:大,57:skill:front,89:ball',
    sols: [['十一十', '9:ball,52:swap:front:大,57:skill:front,89:ball'], ['十一十', '9:ball,52:swap:front:飞,57:skill:front,89:skill:front'], ['口一口', '9:ball,52:swap:front:大,57:skill:front,89:ball'], ['十口十', '9:ball,52:swap:front:大,57:skill:front,89:ball'], ['口山口', '9:ball,52:swap:front:大,57:skill:front,89:ball']],
  },
  '4-1': {
    gen: '8:swap:front:大,35:skill:front,85:skill:front',
    sols: [['十一十', '8:swap:front:大,35:skill:front,85:skill:front'], ['十一十', '8:swap:front:跳,35:skill:front,85:skill:front'], ['口一口', '8:swap:front:飞,35:skill:front,85:skill:front'], ['口山口', '8:swap:front:大,35:skill:front,85:skill:front'], ['十山十', '8:swap:rear:跳,35:skill:rear,85:skill:rear']],
  },
  '4-2': {
    gen: '8:ball,95:ball',
    sols: [['十一十', '8:swap:rear:口,95:ball'], ['口一口', '8:ball,95:ball'], ['回凹回', '8:ball,95:ball'], ['口凹口', '8:ball,95:ball'], ['回口回', '8:ball,95:ball']],
  },
  '4-3': {
    gen: '8:swap:front:飞,9:skill:front,40:skill:front,84:skill:front',
    sols: [['十一十', '8:swap:front:飞,9:skill:front,40:skill:front,84:skill:front'], ['十一十', '8:swap:front:跳,9:skill:front,40:skill:front,84:skill:front'], ['口一口', '8:swap:rear:跳,9:skill:rear,40:skill:rear,84:skill:rear'], ['口山口', '8:swap:front:飞,9:skill:front,40:skill:front,84:skill:front'], ['十口十', '8:swap:body:跳,9:skill:body,40:skill:body,84:skill:body']],
  },
  '4-4': {
    gen: '43:swap:front:飞,45:skill:front',
    sols: [['口一口', '43:swap:front:飞,45:skill:front'], ['口大口', '45:skill:body'], ['回凹回', '43:swap:body:大,45:skill:body'], ['口凹口', '43:swap:body:大,45:skill:body'], ['口山口', '43:swap:body:大,45:skill:body']],
  },
  '4-5': {
    gen: '8:swap:front:大,60:skill:front,89:skill:front',
    sols: [['十一十', '8:swap:front:大,60:skill:front,89:skill:front'], ['十一十', '8:swap:front:飞,60:skill:front,89:skill:front'], ['口一口', '8:swap:front:大,60:skill:front,89:skill:front'], ['口山口', '8:swap:front:大,60:skill:front,89:skill:front'], ['井一井', '8:swap:front:大,60:skill:front,89:skill:front']],
  },
  '4-6': {
    gen: '8:swap:front:大,17:ball,74:skill:front,109:ball,153:skill:front',
    sols: [['十一十', '8:swap:front:大,17:ball,74:skill:front,109:ball,153:skill:front'], ['口一口', '8:swap:front:飞,17:skill:front,74:skill:front,109:ball,153:skill:front'], ['口山口', '8:swap:front:大,17:ball,74:skill:front,109:ball,153:skill:front'], ['口凹口', '17:ball,60:swap:front:大,74:skill:front,109:ball,153:skill:front'], ['回一回', '8:swap:front:大,17:ball,74:skill:front,109:ball,153:skill:front']],
  },
};

// 地形要点：去掉平路，同类相邻的合并计数，如「坑3/1.6 水30/2.6×2 阶1×1.5」
function terrainBrief(lv) {
  const tok = s => {
    switch (s.t) {
      case 'pit': return '坑' + s.w + '/' + s.d;
      case 'water': return '水' + s.w + '/' + s.d;
      case 'steps': return '阶' + s.n + '×' + s.h;
      case 'hills': return '丘' + s.amp;
      case 'slope': return (s.rise >= 0 ? '坡+' : '坡') + s.rise;
      default: return null;
    }
  };
  const out = [];
  for (const s of lv.segments) {
    const t = tok(s);
    if (!t) continue;
    const last = out[out.length - 1];
    if (last && last.t === t) last.n++; else out.push({ t, n: 1 });
  }
  const rain = lv.segments.filter(s => s.rain).length;
  return out.map(o => o.t + (o.n > 1 ? '×' + o.n : '')).join(' ') + (rain ? ' 雨' + rain + '段' : '');
}

// 子进程：验一关，结果以 JSON 打到 stdout
function verifyOne(id, pool) {
  const { LEVELS } = require('../js/core/session.js');
  const { buildTerrain } = require('../js/core/terrain.js');
  const { run } = require('./sim.js');
  const { matrix } = require('./tune.js');
  const li = LEVELS.findIndex(l => l.id === id);
  const lv = LEVELS[li];
  const sol = SOL[id] || { sols: [] };
  const one = (setup, script) => { const o = run(li, setup, script); return { setup, script, win: o.r.win, time: o.r.time, rain: o.r.rain, stars: o.r.stars, x: o.s.phys.x() }; };
  const st = lv.start, dk = st.rear + st.body + st.front;
  const out = {
    id, name: lv.name, len: buildTerrain(lv).finishX, items: lv.items, brief: terrainBrief(lv),
    pickups: lv.segments.filter(s => s.pickup).map(s => s.pickup),
    targetTime: lv.targetTime, targetRain: lv.targetRain, timeLimit: lv.timeLimit,
    def: one(dk, ''), noItem: matrix(li, pool, ''),
    sols: sol.sols.map(([a, b]) => one(a, b)),
  };
  if (sol.gen) { out.gen = sol.gen; out.genMat = matrix(li, pool, sol.gen); out.defGen = one(dk, sol.gen); }
  return out;
}

function summarize(o) {
  const f = r => r.win ? r.time.toFixed(0) + 's' + (r.stars === 3 ? '★3' : r.stars === 2 ? '★2' : '') : '失败@' + r.x.toFixed(0);
  const stat = rows => {
    const w = rows.filter(r => r.win);
    const two = w.filter(r => r.time <= o.targetTime).length, three = w.filter(r => r.stars === 3).length;
    const med = w.length ? w.map(r => r.time).sort((a, b) => a - b)[Math.floor(w.length / 2)].toFixed(0) : '-';
    return { n: w.length, all: rows.length, two, three, pct: w.length ? Math.round(100 * two / w.length) : 0, med };
  };
  const a = stat(o.noItem), g = o.genMat ? stat(o.genMat) : null;
  const ref = g && g.n > a.n ? g : a;
  const items = Object.entries(o.items).map(([k, v]) => k + v).join('') || '无';
  const solStr = o.sols.map(r => r.setup + (r.script ? '+道具' : '') + ' ' + f(r)).join('，');
  const solWins = new Set(o.sols.filter(r => r.win).map(r => r.setup)).size;
  return `${o.id} ${o.name} | ${o.len.toFixed(0)}m ${o.brief || ''} | 开局${items} 箱${o.pickups.join('、') || '无'} | 无道具 ${a.n}/${a.all}` +
    (g ? ` · 通用脚本 ${g.n}/${g.all}` : '') +
    ` | 默认${o.def.setup} ${f(o.def)}` + (o.defGen ? `（用道具 ${f(o.defGen)}）` : '') +
    ` | 解法(${solWins}种开局过) ${solStr}` +
    ` | 两星≤${o.targetTime}s(${ref.pct}%能过的达到) 三星雨≥${o.targetRain}(${ref.three}组) 中位${ref.med}s 限时${o.timeLimit}s`;
}

if (require.main === module) {
  const pool = process.env.QUICK ? 'quick' : 'full';
  if (process.argv[2] === '--one') {
    process.stdout.write(JSON.stringify(verifyOne(process.argv[3], pool)));
    return;
  }
  const { LEVELS } = require('../js/core/session.js');
  const ids = process.argv.length > 2 ? process.argv.slice(2) : LEVELS.map(l => l.id);
  const results = {};
  let next = 0, running = 0;
  const N = Math.max(1, os.cpus().length - 2);
  const t0 = Date.now();
  const launch = () => {
    while (running < N && next < ids.length) {
      const id = ids[next++];
      running++;
      let buf = '';
      const p = spawn(process.execPath, [...process.execArgv, __filename, '--one', id], { env: process.env });   // execArgv：带上 tsx 的加载器，子进程才能 require TS
      p.stdout.on('data', d => { buf += d; });
      p.stderr.on('data', d => process.stderr.write(d));
      p.on('close', () => {
        running--;
        try { results[id] = JSON.parse(buf); process.stderr.write(`${id} 完成 ${((Date.now() - t0) / 1000).toFixed(0)}s\n`); }
        catch (e) { results[id] = null; process.stderr.write(`${id} 出错\n`); }
        if (next < ids.length) launch();
        else if (running === 0) done();
      });
    }
  };
  const done = () => {
    for (const id of ids) console.log(results[id] ? summarize(results[id]) : id + ' 出错');
    if (process.env.OUT) require('fs').writeFileSync(process.env.OUT, JSON.stringify(results));
  };
  launch();
}
module.exports = { SOL, verifyOne, summarize, terrainBrief };
