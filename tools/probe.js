// 探测单个地形：平路 + 障碍 + 平路，看哪些轮子 × 车身能过、用时多少。设计关卡前用它摸底。
//   npx tsx tools/probe.js '{"t":"pit","w":2.5,"d":1.2}' [轮子字池] [车身字池] [道具脚本]
// 输出一张表：行是轮子（前后轮同字），列是车身；格子里是用时（秒），× 表示没过。
const { createSession } = require('../js/core/session.js');

function probe(seg, wheels, bodies, script, opt) {
  opt = opt || {};
  const segs = Array.isArray(seg) ? seg : [seg];
  const def = {
    name: '探测', start: { front: '十', rear: '十', body: '一' },
    items: opt.items || { swap: 3, ball: 3, skill: 3 },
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
          else if (p.kind === 'skill') s.useSkill(p.a);
          else if (p.kind === 'swap') { s.beginSwap(p.a); s.swapWrite(p.b); s.endSwap(); }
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
  const wheels = Array.from(process.argv[3] || '十一口回田米木山车井日大');
  const bodies = Array.from(process.argv[4] || '一口山日田凹舟人回车');
  const grid = probe(seg, wheels, bodies, process.argv[5], { limit: +(process.env.LIMIT || 60) });
  console.log('轮\\身 ' + bodies.map(b => b.padStart(3)).join(' '));
  let wins = 0;
  grid.forEach((row, i) => {
    console.log(wheels[i] + '    ' + row.map(c => (c.win ? (wins++, String(Math.round(c.time)).padStart(4)) : '   ×')).join(''));
  });
  console.log(`过 ${wins}/${wheels.length * bodies.length}`);
}
module.exports = { probe };
