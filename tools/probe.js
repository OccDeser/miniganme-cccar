// 探测单个地形：平路 + 障碍 + 平路，看哪些轮子 × 车身能过、用时多少。设计关卡前用它摸底。
//   npx tsx tools/probe.js '{"t":"pit","w":2.5,"d":1.2}' [轮子,轮子,…] [车身,车身,…] [道具脚本]
// 轮子、车身写预设名（逗号分开，见 js/core/presets.ts），不写就是全部预设。道具脚本同 tools/sim.js：
// ball、swap:部位:预设名、装置名（jump 等）；开局重画、球各带 3 个，每种装置各 3 个。
// 输出一张表：行是轮子（前后轮一样），列是车身；格子里是用时（秒），× 表示没过。
const { createSession } = require('../js/core/session.js');
const { wheelNames, bodyNames } = require('../js/core/presets.js');
const { ORDER } = require('../js/core/skills.js');

function probe(seg, wheels, bodies, script, opt) {
  opt = opt || {};
  const segs = Array.isArray(seg) ? seg : [seg];
  const def = {
    name: '探测', start: { front: 'circle', rear: 'circle', body: 'box' },
    items: opt.items || { swap: 3, ball: 3 },
    gadgets: opt.gadgets || Object.fromEntries(ORDER.map(k => [k, 3])),
    targetTime: 0, targetRain: 0, timeLimit: opt.limit || 60,
    segments: [{ t: 'flat', len: 10 }].concat(segs, [{ t: 'flat', len: 8 }]),
  };
  const plan0 = (script || '').split(',').filter(Boolean).map(t => { const [x, kind, a, b] = t.split(':'); return { x: +x, kind, a, b }; });
  const grid = [];
  for (const w of wheels) {
    const row = [];
    for (const b of bodies) {
      const s = createSession(def, { rear: w, body: b, front: w }, { seed: 1 });
      const plan = plan0.slice();
      while (s.state === 'play') {
        const x = s.phys.x();
        while (plan.length && x >= plan[0].x) {
          const p = plan.shift();
          if (p.kind === 'ball') s.useBall();
          else if (p.kind === 'swap') { s.beginSwap(p.a); s.swapWrite(p.b); s.endSwap(); }
          else if (ORDER.includes(p.kind)) s.useGadget(p.kind);
          else throw new Error('不认识的道具动作 ' + p.kind);
        }
        s.update(1 / 60);
      }
      row.push({ win: s.result.win, time: s.result.time, rain: s.result.rain, x: s.phys.x() });
    }
    grid.push(row);
  }
  return grid;
}

if (require.main === module) {
  const seg = JSON.parse(process.argv[2]);
  const list = (a, d) => (a ? a.split(',').filter(Boolean) : d);
  const wheels = list(process.argv[3], wheelNames);
  const bodies = list(process.argv[4], bodyNames);
  const grid = probe(seg, wheels, bodies, process.argv[5], { limit: +(process.env.LIMIT || 60) });
  const cw = Math.max(4, ...bodies.map(b => b.length)) + 1, lw = Math.max(5, ...wheels.map(w => w.length)) + 1;
  console.log('轮\\身'.padEnd(lw) + bodies.map(b => b.padStart(cw)).join(''));
  let wins = 0;
  grid.forEach((row, i) => {
    console.log(wheels[i].padEnd(lw) + row.map(c => (c.win ? (wins++, String(Math.round(c.time)).padStart(cw)) : '×'.padStart(cw))).join(''));
  });
  console.log(`过 ${wins}/${wheels.length * bodies.length}`);
}
module.exports = { probe };
