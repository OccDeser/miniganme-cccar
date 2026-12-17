// 水性表：代表性的字组合放进标准水池（平路 8 米 → 水池宽 22 米深 1.8 米 → 平路 20 米），
// 看浮沉、吃水、过池用时。改了 config.ts 里水的参数之后跑一遍，和 traits.ts 给玩家看的“水性”对一对。
//   npx tsx tools/water-table.js            全部（车身表、轮子表、车身 × 轮子过池用时、接雨上坡）
//   npx tsx tools/water-table.js --quick    只要车身表和轮子表
//   npx tsx --jitless tools/water-table.js --bench   物理每步耗时（无 JIT，接近手机上的小游戏）
const path = require('path');
const C = require('../js/core/config.js');
const { createSession } = require('../js/core/session.js');
const { traits } = require('../js/core/traits.js');

const POOL = [{ t: 'flat', len: 8 }, { t: 'water', w: 22, d: 1.8 }, { t: 'flat', len: 20 }];
const HILL = [{ t: 'flat', len: 6 }, { t: 'slope', len: 8, rise: 2 }, { t: 'slope', len: 8, rise: -3 }, { t: 'flat', len: 20 }];
const RAIN = [{ t: 'flat', len: 6 }, { t: 'flat', len: 30, rain: true }, ...HILL.slice(1)];
const BODIES = '口日田回目山凹一十人川大舟船鱼';
const WHEELS = '十米木水口回中日车之';
const LIMIT = 70;

function session(cs, segs) {
  const def = { name: 'w', start: { rear: cs[0], body: cs[1], front: cs[2] }, items: {}, targetTime: 99, targetRain: 99, timeLimit: 999, segments: segs };
  return createSession(def, null, { seed: 1 });
}

// 过池：用时（秒，过不去是 null）、池子中段车身最低点在水面下多深、轮子陷在泥里的时间比例
function cross(cs) {
  const s = session(cs, POOL), pool = s.terrain.pools[0], car = s.phys.car;
  let tIn = null, n = 0, draft = 0, mud = 0;
  for (let i = 0; i < 60 * LIMIT && s.state === 'play'; i++) {
    s.update(1 / 60);
    const b = car.body.body, x = b.getWorldCenter().x;
    if (tIn == null && x > pool.x0) tIn = s.time;
    if (x > pool.x1) return { t: s.time - tIn, draft: draft / n, mud: mud / n };
    if (x > pool.x0 + 7 && x < pool.x1 - 7) {
      const bb = car.body.shape.bbox;
      let lo = Infinity;
      for (const [lx, ly] of [[bb.x0, bb.y0], [bb.x1, bb.y0], [bb.x0, bb.y1], [bb.x1, bb.y1]]) lo = Math.min(lo, b.getWorldPoint({ x: lx, y: ly }).y);
      n++; draft += pool.level - lo; if (car.inMud) mud++;
    }
  }
  return { t: null, draft: n ? draft / n : null, mud: n ? mud / n : null };
}

const pad = (v, w) => { v = String(v); let n = 0; for (const c of v) n += c.charCodeAt(0) > 255 ? 2 : 1; return v + ' '.repeat(Math.max(0, w - n)); };
const sec = t => (t == null ? '>' + LIMIT : t.toFixed(1));

function bodyTable() {
  console.log('\n== 车身（配 米 轮） ==  traits 是静态算的，后面是标准水池里实测');
  console.log(pad('车身', 6) + pad('浮沉', 6) + pad('吃水', 12) + pad('接雨', 14) + pad('过池', 8) + pad('实测吃水', 10) + '陷泥');
  for (const b of BODIES) {
    const t = traits(b, 'body'), r = cross('米' + b + '米');
    console.log(pad(b, 6) + pad(t.浮沉, 6) + pad(t.吃水 + (t.draft != null ? ' ' + t.draft.toFixed(2) : ''), 12) + pad(t.接雨量 + ' ' + t.rain + '滴', 14) +
      pad(sec(r.t) + 's', 8) + pad(r.draft != null ? r.draft.toFixed(2) : '-', 10) + (r.mud != null ? Math.round(r.mud * 100) + '%' : '-'));
  }
}

function wheelTable() {
  console.log('\n== 轮子（配 口 车身） ==  划水 = 轴深 0.5 米、车速 1 米/秒时平均推力；平地 = 平路 20 米用时');
  console.log(pad('轮子', 6) + pad('划水', 12) + pad('平地', 14) + pad('过池', 8) + pad('实测吃水', 10) + pad('陷泥', 6) + '平路20米');
  for (const w of WHEELS) {
    const t = traits(w, 'wheel'), r = cross(w + '口' + w);
    const s = session(w + '口' + w, [{ t: 'flat', len: 60 }]);
    const x0 = s.phys.x();
    let tf = null;
    for (let i = 0; i < 60 * 30 && tf == null; i++) { s.update(1 / 60); if (s.phys.x() > x0 + 20) tf = s.time; }
    console.log(pad(w, 6) + pad(t.划水 + ' ' + t.thrust.toFixed(1) + 'N', 12) + pad(t.平地抓地 + ' ' + t.bump.toFixed(2), 14) +
      pad(sec(r.t) + 's', 8) + pad(r.draft != null ? r.draft.toFixed(2) : '-', 10) + pad(r.mud != null ? Math.round(r.mud * 100) + '%' : '-', 6) + (tf != null ? tf.toFixed(1) + 's' : '>30s'));
  }
}

function matrix() {
  console.log('\n== 过池用时（秒）：行 = 车身，列 = 前后轮 ==');
  console.log(pad('', 4) + [...WHEELS].map(w => pad(w, 7)).join(''));
  for (const b of BODIES) console.log(pad(b, 4) + [...WHEELS].map(w => pad(sec(cross(w + b + w).t), 7)).join(''));
}

// 接雨上坡：槽里先倒这么多水，过一个 2 米高的坡
function rainHill() {
  console.log('\n== 接雨上坡：槽里有水时过 8 米长 2 米高的坡（到坡顶的用时，上不去是 ×） ==');
  const vols = [0, 0.05, 0.1, 0.15, 0.2, 0.3];
  console.log(pad('', 8) + vols.map(v => pad(v + '㎡' + Math.round(v / C.DROP_VOLUME) + '滴', 13)).join(''));
  for (const cs of ['十山十', '米山米', '十凹十', '米凹米', '口凹口']) {
    console.log(pad(cs, 8) + vols.map(v => {
      const s = session(cs, HILL);
      s.update(1 / 60);
      if (v) s.phys.addWater(Math.min(v, s.phys.capacity()));
      let t = null;
      for (let i = 0; i < 60 * 15 && t == null; i++) { s.update(1 / 60); if (s.phys.x() > 14) t = s.time; }
      return pad(t == null ? '×' : t.toFixed(1) + 's 剩' + s.phys.car.water.toFixed(2), 13);
    }).join(''));
  }
}

function bench() {
  const cases = [[POOL, '米口米'], [POOL, '口口口'], [POOL, '十十十'], [POOL, '米山米'], [RAIN, '十山十'], [RAIN, '十凹十']];
  let total = 0, steps = 0;
  for (const [segs, cs] of cases) {
    const s = session(cs, segs);
    for (let i = 0; i < 60; i++) s.update(1 / 60);
    const t0 = process.hrtime.bigint();
    let n = 0;
    for (let i = 0; i < 900 && s.state === 'play'; i++) { s.update(1 / 60); n++; }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    console.log(cs + ' ' + (ms / n).toFixed(3) + ' 毫秒/步');
    total += ms; steps += n;
  }
  console.log('平均 ' + (total / steps).toFixed(3) + ' 毫秒/步' + (process.execArgv.includes('--jitless') ? '（无 JIT）' : ''));
}

const args = process.argv.slice(2);
if (args.includes('--bench')) bench();
else {
  console.log('水的密度 ' + C.WATER_DENSITY + '，墨比重 ' + C.INK_SG + '，划水系数 ' + C.PADDLE_CD + '，车身阻力 ' + C.HULL_CD + '，一滴雨 ' + C.DROP_VOLUME + '㎡');
  bodyTable();
  wheelTable();
  if (!args.includes('--quick')) { matrix(); rainHill(); }
}
