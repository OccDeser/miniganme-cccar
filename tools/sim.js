// 不开画面跑关卡，检查能不能跑通。用法：node tools/sim.js [关卡序号] [换字脚本]
// 换字脚本例：'5:body=口,20:front=日' 表示第 5 秒车身换“口”、第 20 秒前轮换“日”
const { createSession, LEVELS } = require('../js/core/session.js');
const { buildShape } = require('../js/core/shape.js');

function run(li, script) {
  const s = createSession(li);
  const plan = (script || '').split(',').filter(Boolean).map(t => { const [tm, rest] = t.split(':'); const [role, ch] = rest.split('='); return { tm: +tm, role, ch }; });
  const t0 = Date.now();
  let marks = [];
  while (s.state === 'play') {
    while (plan.length && s.time >= plan[0].tm) { const p = plan.shift(); s.request(p.role, p.ch); }
    s.update(1 / 60);
    if (Math.abs(s.time % 10) < 1 / 60) marks.push(s.phys.x().toFixed(0));
  }
  const r = s.result;
  console.log(LEVELS[li].name, r.win ? '通关' : '失败', '用时', r.time.toFixed(1) + 's', '雨', r.rain, '星', r.stars, '扶正', s.phys.car.resets, '| 每10秒位置', marks.join(' '), '| 计算', ((Date.now() - t0) / (r.time * 60)).toFixed(3) + 'ms/帧');
}

if (require.main === module) {
  const li = process.argv[2];
  if (li === 'shapes') {
    for (const ch of '一十口日山凹舟水车田人回') {
      const b = buildShape(ch, 'body'), w = buildShape(ch, 'wheel');
      const cnt = k => Array.from(b.cells.kind).filter(x => x === k).length * b.cellArea;
      console.log(ch, '车身 笔画', b.strokeArea.toFixed(2), '封闭', cnt(2).toFixed(2), '凹槽', b.cavityArea.toFixed(2), '重心高', b.centroid.y.toFixed(2), '| 轮 段数', w.segs.length);
    }
  } else if (li != null) run(+li, process.argv[3]);
  else for (let i = 0; i < LEVELS.length; i++) run(i);
}
module.exports = { run };
