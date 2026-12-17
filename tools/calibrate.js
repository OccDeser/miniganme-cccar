// 读 verify.js 的结果（OUT=结果.json npx tsx tools/verify.js），给每关建议目标：
//   两星时间 = 能过的组合里第 27% 快的用时；限时 = 中位用时 × 1.5；
//   三星雨量 = 比「上面不开口的车身」接到的最多还多一点，同时看开口车身（口山凹回）能不能在两星时间内接到。
//   npx tsx tools/calibrate.js 结果.json
const fs = require('fs');
const OPEN = new Set(Array.from('口山凹回'));

function suggest(o) {
  const rows = (o.genMat && o.genMat.filter(r => r.win).length > o.noItem.filter(r => r.win).length) ? o.genMat : o.noItem;
  const w = rows.filter(r => r.win).sort((a, b) => a.time - b.time);
  if (!w.length) return { id: o.id, note: '没有能过的组合' };
  const at = p => w[Math.min(w.length - 1, Math.floor(w.length * p))].time;
  const tt = Math.ceil(at(0.27));
  const med = at(0.5);
  const tl = Math.round(med * 1.5 / 5) * 5;
  const closedMax = Math.max(0, ...w.filter(r => !OPEN.has(r.setup[1])).map(r => r.rain));
  const openFast = w.filter(r => OPEN.has(r.setup[1]) && r.time <= tt).map(r => r.rain).sort((a, b) => b - a);
  return { id: o.id, name: o.name, n: w.length, all: rows.length, tt, med: Math.round(med), tl, closedMax, openFast: openFast.slice(0, 6), now: [o.targetTime, o.targetRain, o.timeLimit] };
}

if (require.main === module) {
  const res = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  for (const id of Object.keys(res)) {
    const s = suggest(res[id]);
    if (s.note) { console.log(id, s.note); continue; }
    console.log(`${s.id} ${s.name} 过${s.n}/${s.all} · 现在 两星${s.now[0]} 雨${s.now[1]} 限时${s.now[2]} · 建议 两星${s.tt} 限时${s.tl}（中位${s.med}）· 不开口车身最多接${s.closedMax}滴 · 开口车身两星内接雨 ${s.openFast.join(' ')}`);
  }
}
module.exports = { suggest };
