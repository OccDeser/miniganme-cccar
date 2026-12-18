// 关卡验收（#1、#7）。每关记下来：
//   sols   解法：[车, 道具脚本, 期望星数]。车写预设名「后轮/车身/前轮」，脚本格式见 tools/sim.js。
//          每个解法都要在 8 个种子上、再加开头多 2 米平路（shift，种子 1、2）上都过，星数不少于期望，而且不翻车；每关至少一个解法拿得到 ★★★
//          （碰巧过的解法不算：#1 合并后 2-3、4-6 换了种子就掉星）
//   traps  陷阱车（种子 1～3 加 shift）：[车, 道具脚本, 期望, 原因]。期望 'fail' = 过不去，'no3' = 拿不到第三颗星（多半过得去，差在第三颗星的要求上）；
//          原因是一串检查（全要成立），说明它是按设计的原因输的：
//            ev:类型  出过这个机关事件（bridgeBroke gateOpen springFire bridgeDown pontoonSink tankFull）   !ev:类型  没出过
//            x<数     最后停在这个位置之前（卡在哪个障碍前）   wet  车身泡过水   !wet  没泡过   hit  被摆锤撞过   flip  翻过车
//            ink>数   墨超了   drops<数  到终点时车里的水少于这么多滴   kg>数  最重的时候超过这么多千克
//          第 5 项可以写 { exceptShift: '理由' }：shift 那一局是已知的例外（结果照样打印，不算不符；种子 1～3 照常要符合）
//   noShift 这关不做 shift 测试的理由（时机类的关：开头多 2 米，车到机关的时刻就变了，本来就该不一样）
// 再用一组常用车（不用道具）扫全部关卡，打一张矩阵（#7）：没有哪辆车每关都三星（不“通吃”）。
//   npx tsx tools/verify.js                 全部：解法 + 陷阱 + 矩阵（多进程并行）
//   npx tsx tools/verify.js 3-2 3-3         只验这几关的解法和陷阱
//   npx tsx tools/verify.js --matrix        只扫矩阵；--no-matrix 不扫
//   npx tsx tools/verify.js --sols 2-3      只跑解法（不跑陷阱、矩阵、无尽）
//   npx tsx tools/verify.js 2-2 --try "circle/box|9:swap:front:paddle|1"   试别的车（车|脚本|期望星数，可以写几个 --try）
//   SOL_SEEDS=12 npx tsx tools/verify.js    解法跑种子 1～12（默认 8）
//   JOBS=8 npx tsx tools/verify.js          并行进程数（默认 CPU 数 − 2）
const os = require('os');
const { spawn } = require('child_process');

const SOL = {
  // ---- 第一章 基础测试
  '1-1': { focus: '墨：轻车省墨', sols: [['small/bar', '', 3], ['circle/box', '', 2]], traps: [['circle/box', '', 'no3', 'ink>12']] },
  '1-2': {
    focus: '跨坑：轮子大小、车重；球',
    sols: [['big/box', '', 3], ['big/boat', '', 2], ['circle/box', '21:ball', 2]],
    traps: [['small/bar', '', 'fail', 'x<30'], ['circle/box', '', 'fail', 'x<30']],
  },
  '1-3': {
    focus: '高台：大轮子搭得上，很轻的车扒得上；球',
    sols: [['big/box', '', 3], ['small/bar', '', 3], ['circle/box', '9:ball', 2]],
    traps: [['circle/box', '', 'fail', 'x<18'], ['square/box', '', 'fail', 'x<18']],
  },
  '1-4': { focus: '跷板：谁都过，比墨', sols: [['small/bar', '', 3], ['circle/box', '', 2]], traps: [['circle/box', '', 'no3', 'ink>11']] },
  '1-5': {
    focus: '推箱：太轻、辐条轮顶着箱子会翘头翻车',
    sols: [['circle/box', '', 3], ['big/box', '', 3], ['circle/cup', '', 3]],
    traps: [['small/bar', '', 'no3', 'flip'], ['paddle/box', '', 'no3', 'flip']],
  },
  '1-6': { focus: '接雨', sols: [['circle/cup', '', 3], ['circle/bucket', '', 3]], traps: [['circle/box', '', 'no3', 'drops<20']] },   // 26 局：水槽 40～48 滴，深桶 24～55 滴
  // ---- 第二章 涉水测试
  '2-1': { focus: '浅水：车身不沾水', sols: [['big/box', '', 3], ['circle/bar', '', 3]], traps: [['circle/box', '', 'no3', 'wet'], ['paddle/box', '', 'no3', 'wet']] },
  '2-2': {
    focus: '深水：要浮又要划',
    sols: [['paddle/hull', '', 3], ['hook/box', '', 3], ['circle/box', '9:swap:front:paddle', 2]],   // 重画后轮也过得去，但常翘头翻车（26 局里 18 局）
    // small/bar 在 shift 那局翻两次车、被扶正后贴着出水岸爬上去了（★★★ 30.9s）：26 局里只有这 1 局，每次跑都一样。
    // 加深 0.2 米能挡住，但换桨的解法会丢局；陡坎改陡、加深 0.1 米挡不住（#21）。所以只把这一局记成例外
    traps: [['circle/box', '', 'fail', 'x<30'], ['small/bar', '', 'fail', 'x<30', { exceptShift: '翻两次车后爬出水岸，26 局里的 1 局（#21）' }]],
  },
  '2-3': {
    focus: '拦网：要沉、还要矮',
    // #21 池子灌得更满、浮木高了、网深加到 0.5 以后，small/tray 浅盘车身太高、在网下卡住（网深 0.4 时 10 局过 0～6 局，0.5 时 0 局）；
    // 三星改成墨 ≤ 15 米，small/slab 拿三星
    sols: [['small/slab', '', 3]],
    traps: [['paddle/hull', '', 'fail', 'x<23'], ['circle/bar', '', 'fail', 'x<23']],
  },
  '2-4': {
    focus: '浮桥：轻车干着过，重车压沉',
    sols: [['circle/bar', '', 3]],
    // 重车把浮桥压进水里，车身泡水；大约一半掉进河里（另一半湿着冲过去）。
    // small/bar 原来也算陷阱（太低、车身沾水）：#21 池子灌得更满以后浮桥高了，2.5 千克的 small/bar 10 局 4 局干着过去（★★★）、
    // 5 局沾水、1 局掉下去——它本来就是轻车，合“轻车干着过”，不再当陷阱
    traps: [['big/boat', '', 'no3', 'wet'], ['big/box', '', 'no3', 'wet']],
  },
  '2-5': {
    focus: '雨后深水：开口车身接满水就沉',
    // hook/box 也是三星解法，但 50 局里有 1～2 局在入水坡脚下被后轮的反扭矩掀得竖起来（桨轮车在深水里的老问题）
    sols: [['paddle/hull', '', 3], ['hook/box', '', 3]],
    traps: [['paddle/cup', '', 'fail', 'x<50 kg>5']],
  },
  '2-6': {
    focus: '喷射装置：会浮不会划的车靠反冲',
    sols: [['big/boat', '13:fly,t7:fly', 2], ['paddle/hull', '', 3]],
    traps: [['big/boat', '', 'fail', 'x<28']],
  },
  // ---- 第三章 障碍测试
  '3-1': {
    focus: '称重：要雨水（或配重块）',
    sols: [['big/boat', '', 3], ['circle/box', '60:steady', 2]],
    traps: [['gear/box', '', 'fail', '!ev:gateOpen x<70'], ['circle/box', '', 'fail', '!ev:gateOpen x<70']],
  },
  '3-2': {
    focus: '限重木桥：轻车过，重车掉下去',
    sols: [['small/bar', '', 3], ['circle/bar', '', 2]],
    traps: [['circle/box', '', 'fail', 'ev:bridgeBroke x<45'], ['big/boat', '', 'fail', 'ev:bridgeBroke x<45']],
  },
  '3-3': {
    focus: '水炮：顶不住就被推回坑里',
    sols: [['circle/box', '', 3], ['big/boat', '', 3]],   // big/box 也过，但开头多 2 米时被水柱掀翻过一次
    traps: [['gear/box', '', 'fail', 'x<26'], ['small/bar', '', 'fail', 'x<26'], ['star/slab', '', 'fail', 'x<26']],
  },
  '3-4': {
    focus: '弹簧板：圆轮、重量合适',
    sols: [['circle/bar', '', 3]],
    traps: [['star/slab', '', 'fail', 'ev:springFire x<22'], ['small/bar', '', 'fail', 'ev:springFire x<22']],
  },
  '3-5': {
    focus: '摆锤：车速决定撞不撞',
    noShift: '时机关：开头多 2 米，车到摆锤的时刻就变了',
    sols: [['circle/box', '', 3]],
    traps: [['small/bar', '', 'no3', 'hit']],
  },
  '3-6': {
    focus: '升降台',
    sols: [['circle/box', '', 3], ['circle/cup', '', 3]],
    traps: [['paddle/box', '', 'fail', 'x<17']],
  },
  // ---- 第四章 全天候测试
  '4-1': {
    focus: '先重后轻：配重块只挂 5 秒',
    sols: [['small/bar', '29:steady', 3]],
    traps: [['small/bar', '', 'fail', '!ev:gateOpen x<38'], ['big/boat', '', 'fail', 'ev:gateOpen ev:bridgeBroke']],
  },
  '4-2': {
    focus: '雨后陡坡：深桶留得住水',
    sols: [['circle/bucket', '', 3]],
    traps: [['circle/cup', '', 'no3', 'drops<25']],   // 20 个种子加 shift：水桶 29～42 滴，水杯 17～21 滴
  },
  '4-3': {
    focus: '雨后弹射：装了水飞不过去',
    sols: [['circle/box', '', 3], ['big/box', '', 3]],
    traps: [['circle/cup', '', 'fail', 'ev:springFire x<52'], ['circle/bucket', '', 'fail', 'ev:springFire x<52']],
  },
  '4-4': {
    focus: '雨下进河里的水桶放吊桥：开慢点',
    sols: [['star/slab', '', 3], ['small/bar', '', 3], ['hook/box', '', 2]],
    traps: [['circle/box', '', 'fail', 'x<62'], ['big/box', '', 'fail', 'x<62']],   // 桥没放下就到了河边，掉进河里（停在 55～61 米）
  },
  '4-5': {
    focus: '雨让车沉，车身要矮，还要带水',
    sols: [['small/tray', '', 3]],
    traps: [['small/cup', '', 'fail', 'x<48'], ['paddle/hull', '', 'fail', 'x<48'], ['small/bar', '', 'no3', 'drops<8']],
  },
  '4-6': {
    focus: '沉、轻、跨坑、接雨：重画一次、球一个',
    // small/bar 开局也行（26 局里 25 局），偶尔在拦网下面被水托起来卡住；small/slab 重一点，沉得稳
    sols: [['small/slab', '40:swap:body:cup,50:ball', 3]],
    traps: [['paddle/hull', '', 'fail', 'x<23'], ['small/cup', '50:ball', 'fail', 'x<23'], ['small/bar', '50:ball', 'no3', 'drops<20']],
  },
};

// 扫矩阵用的常用车（#7）
const CARS = ['circle/box', 'small/bar', 'circle/bar', 'big/box', 'gear/box', 'star/slab', 'paddle/box', 'paddle/hull', 'hook/box', 'circle/cup', 'circle/bucket', 'big/boat'];
const SEEDS = Array.from({ length: +(process.env.TRAP_SEEDS || 3) }, (_, i) => i + 1), SHIFT = 2;   // 陷阱（TRAP_SEEDS=8 跑种子 1～8）
const SOL_SEEDS = Array.from({ length: +(process.env.SOL_SEEDS || 8) }, (_, i) => i + 1), SHIFT_SEEDS = [1, 2];   // 解法
const ENDLESS_SEEDS = [1, 2, 3, 4, 5], ENDLESS_TO = 400, ENDLESS_MAX = 2500;

// ---------------------------------------------------------------- 子进程：跑一局，打印一行 JSON
function runJob(j) {
  const { run } = require('./sim.js');
  // 无尽模式：按种子生成，开到 until 米就停（看前面这一段过不过得去）
  const level = j.endless ? require('../js/core/endless.js').makeEndless(j.endless) : j.level;
  const each = j.until ? s => { if (s.phys.x() >= j.until && s.state === 'play') s.giveUp(); } : undefined;
  // 无尽：卡住 ENDLESS_STUCK_END 秒结束（和游戏一样）
  const o = run(level, j.car, j.script || '', { seed: j.seed, shift: j.shift || 0, stuck: j.stuck, each });
  const r = o.r, s = o.s;
  return {
    win: !!r.win, time: +r.time.toFixed(2), stars: r.stars || 0, star3: !!r.star3, x: +s.phys.x().toFixed(1),
    ev: o.info.events.map(e => e.split('@')[0]), wet: !!s.wet, hit: !!s.hit, ink: +(r.ink || 0).toFixed(2), drops: r.rain || 0,
    tank: r.tank || 0, resets: s.phys.car.resets, kg: +o.info.maxKg.toFixed(2), ms: +o.info.ms.toFixed(3), steps: o.info.steps, maxP: o.info.maxParticles, log: o.log,
  };
}

// 检查原因：'ev:bridgeBroke x<45' 这样的串
function why(spec, r) {
  const bad = [];
  for (const c of (spec || '').split(' ').filter(Boolean)) {
    let ok;
    if (c.startsWith('!ev:')) ok = !r.ev.includes(c.slice(4));
    else if (c.startsWith('ev:')) ok = r.ev.includes(c.slice(3));
    else if (c.startsWith('x<')) ok = r.x < +c.slice(2);
    else if (c === 'wet') ok = r.wet;
    else if (c === '!wet') ok = !r.wet;
    else if (c === 'hit') ok = r.hit;
    else if (c === 'flip') ok = r.resets > 0;
    else if (c.startsWith('ink>')) ok = r.ink > +c.slice(4);
    else if (c.startsWith('drops<')) ok = r.drops < +c.slice(6);
    else if (c.startsWith('kg>')) ok = r.kg > +c.slice(3);
    else throw new Error('不认识的检查 ' + c);
    if (!ok) bad.push(c);
  }
  return bad;
}

function pool(jobs, n, onDone) {
  return new Promise(resolve => {
    let next = 0, running = 0, done = 0;
    const res = new Array(jobs.length);
    if (!jobs.length) return resolve(res);
    const launch = () => {
      while (running < n && next < jobs.length) {
        const i = next++; running++;
        let buf = '';
        const p = spawn(process.execPath, [...process.execArgv, __filename, '--one', JSON.stringify(jobs[i])], { env: process.env });   // execArgv：带上 tsx 的加载器
        p.stdout.on('data', d => buf += d);
        p.stderr.on('data', d => process.stderr.write(d));
        p.on('close', () => {
          running--; done++;
          try { res[i] = JSON.parse(buf.slice(buf.lastIndexOf('\n{') + 1)); } catch (e) { res[i] = { err: buf.slice(-300) }; }
          if (onDone) onDone(done, jobs.length);
          if (done === jobs.length) resolve(res); else launch();
        });
      }
    };
    launch();
  });
}

const pad = (s, n) => { s = String(s); let w = 0; for (const ch of s) w += ch.charCodeAt(0) > 255 ? 2 : 1; return s + ' '.repeat(Math.max(0, n - w)); };

async function main() {
  const args = process.argv.slice(2);
  const onlySols = args.includes('--sols') || args.includes('--try');
  const onlyMatrix = args.includes('--matrix'), noMatrix = args.includes('--no-matrix') || onlySols;
  const ids = args.filter(a => /^\d-\d$/.test(a));
  // --try '车|脚本|星数'（可以写几个）：不跑记下的解法和陷阱，只把这几辆车当解法跑（调关卡时试车用）
  const tries = args.map((a, i) => a === '--try' ? args[i + 1] : null).filter(Boolean).map(t => { const [car, script, want] = t.split('|'); return [car, script || '', +(want || 1)]; });
  if (tries.length) { for (const id of ids) SOL[id] = Object.assign({}, SOL[id], { sols: tries }); }
  const LEVELS = require('../js/core/levels.js');
  const levels = ids.length ? LEVELS.filter(l => ids.includes(l.id)) : LEVELS;
  const N = +(process.env.JOBS || Math.max(2, os.cpus().length - 2));
  const jobs = [];
  if (!onlyMatrix) for (const lv of levels) {
    const sol = SOL[lv.id];
    if (!sol) { console.log(lv.id + ' 没有记解法'); continue; }
    const variants = SEEDS.map(seed => ({ seed, shift: 0 })).concat(sol.noShift ? [] : [{ seed: 1, shift: SHIFT }]);
    const solVariants = SOL_SEEDS.map(seed => ({ seed, shift: 0 })).concat(sol.noShift ? [] : SHIFT_SEEDS.map(seed => ({ seed, shift: SHIFT })));
    sol.sols.forEach(([car, script, want], k) => { for (const v of solVariants) jobs.push({ kind: 'sol', id: lv.id, k, level: lv.id, car, script, want, ...v }); });
    if (!onlySols) sol.traps.forEach(([car, script, expect, reason], k) => { for (const v of variants) jobs.push({ kind: 'trap', id: lv.id, k, level: lv.id, car, script, expect, reason, ...v }); });
  }
  if (!noMatrix && !ids.length) for (const lv of LEVELS) for (const car of CARS) jobs.push({ kind: 'mx', id: lv.id, level: lv.id, car, script: '', seed: 1, stuck: 25 });
  // 无尽模式：几个种子，默认的车不用道具开前 ENDLESS_TO 米
  if (!onlyMatrix && !onlySols && !ids.length) for (const seed of ENDLESS_SEEDS) for (const car of ['circle/box', 'big/box']) jobs.push({ kind: 'endless', id: 'endless', endless: seed, car, seed: 1, until: ENDLESS_MAX, stuck: require('../js/core/endless.js').ENDLESS_STUCK_END });
  const t0 = Date.now();
  const res = await pool(jobs, N, (d, n) => { if (process.stdout.isTTY) process.stdout.write('\r' + d + '/' + n); });
  if (process.stdout.isTTY) process.stdout.write('\r');
  let fails = 0;
  const flag = (ok, msg) => { if (!ok) { fails++; return '✗ ' + msg; } return '✓ ' + msg; };
  const pick = (kind, id, k) => jobs.map((j, i) => [j, res[i]]).filter(([j]) => j.kind === kind && j.id === id && j.k === k).map(([j, r]) => Object.assign({ shift: j.shift, seed: j.seed }, r));

  // ---- 解法和陷阱
  if (!onlyMatrix) {
    console.log('\n关卡  解法（种子 ' + SOL_SEEDS.join(',') + '，再加 shift +' + SHIFT + ' 米的种子 ' + SHIFT_SEEDS.join(',') + '）/ 陷阱（种子 ' + SEEDS.join(',') + '，再加 shift +' + SHIFT + ' 米）');
    for (const lv of levels) {
      const sol = SOL[lv.id];
      if (!sol) continue;
      console.log('\n' + lv.id + ' ' + lv.name + '  —— ' + sol.focus + '   ★★ ≤ ' + lv.targetTime + 's，★★★ ' + (lv.star3 || '?') + '，限时 ' + lv.timeLimit + 's' + (sol.noShift ? '（不做 shift：' + sol.noShift + '）' : ''));
      let three = false;
      sol.sols.forEach(([car, script, want], k) => {
        const rs = pick('sol', lv.id, k);
        // 解法不许靠翻车：翻了以后自动扶正、再过去的不算干净的解法
        const good = r => r.win && r.stars >= want && !r.resets;
        const ok = rs.every(good);
        if (ok && want === 3) three = true;
        const ts = rs.filter(r => r.win).map(r => r.time);
        console.log('  ' + flag(ok, '解法 ' + pad(car, 15) + pad(script || '不用道具', 32) + ' 期望 ★' + want + '  ' + rs.filter(good).length + '/' + rs.length + '  用时 ' + (ts.length ? Math.min(...ts).toFixed(1) + '～' + Math.max(...ts).toFixed(1) : '-') + 's' +
          '  实际 ★' + rs.map(r => r.err ? '?' : r.stars).join('/') + '  ' + rs.map(r => (r.time || 0).toFixed(1)).join('/') + 's' +
          '  墨 ' + rs[0].ink + ' 水 ' + rs.map(r => r.drops).join('/') + (rs.some(r => r.log && r.log.some(l => l.includes('没用成'))) ? ' 有道具没用成' : '') +
          (rs.some(r => r.resets) ? ' 翻车 ' + rs.map(r => r.resets).join('/') : '')));
      });
      console.log('  ' + flag(three, '有拿得到 ★★★ 的解法'));
      if (!onlySols) sol.traps.forEach(([car, script, expect, reason, opt], k) => {
        const rs = pick('trap', lv.id, k);
        const except = opt && opt.exceptShift;
        const bads = rs.map(r => r.err ? ['出错'] : except && r.shift ? [] : (expect === 'fail' ? (r.win ? ['过关了'] : []) : (r.win && r.star3 ? ['拿了三星'] : [])).concat(why(reason, r)));
        const ok = bads.every(b => !b.length);
        console.log('  ' + flag(ok, '陷阱 ' + pad(car, 15) + pad(script || '不用道具', 20) + ' ' + (expect === 'fail' ? '过不去' : '拿不到三星') + '（' + reason + '）' +
          '  结果 ' + rs.map(r => (r.win ? '过 ★' + r.stars : '败') + ' x' + r.x).join(' / ') + (except ? '  （shift 那局例外：' + except + '）' : '') + (ok ? '' : '  不符：' + bads.map(b => b.join(',') || '-').join(' / '))));
      });
    }
  }

  // ---- 矩阵（#7）
  if (!noMatrix && !ids.length) {
    const mx = jobs.map((j, i) => [j, res[i]]).filter(([j]) => j.kind === 'mx');
    const cell = (car, id) => mx.find(([j]) => j.car === car && j.id === id)[1];
    console.log('\n常用车矩阵（不用道具，种子 1；- 过不去，数字 = 星数）');
    console.log(pad('', 15) + LEVELS.map(l => pad(l.id, 4)).join('') + ' 过关  三星');
    const full = [];
    for (const car of CARS) {
      const row = LEVELS.map(l => { const r = cell(car, l.id); return r.err ? '?' : r.win ? String(r.stars) : '-'; });
      const wins = row.filter(c => c !== '-' && c !== '?').length, threes = row.filter(c => c === '3').length;
      if (threes === LEVELS.length) full.push(car);
      console.log(pad(car, 15) + row.map(c => pad(c, 4)).join('') + ' ' + pad(wins + '/' + LEVELS.length, 6) + threes);
    }
    const passAll = CARS.filter(car => LEVELS.every(l => cell(car, l.id).win));
    console.log('  ' + flag(!full.length, '没有一辆车每关都三星（通吃）' + (full.length ? '：' + full.join(' ') : '')));
    console.log('  不用道具每关都过得去的车：' + (passAll.length ? passAll.join(' ') : '没有'));
    console.log('  每关过得去的车数：' + LEVELS.map(l => l.id + ' ' + mx.filter(([j, r]) => j.id === l.id && r.win).length).join('  '));
  }

  // ---- 无尽模式
  if (!onlyMatrix && !onlySols && !ids.length) {
    console.log('\n无尽模式（种子 ' + ENDLESS_SEEDS.join(',') + '，不用道具，卡住 10 秒结束；要开得过 ' + ENDLESS_TO + ' 米，也要在 ' + ENDLESS_MAX + ' 米以前停下来）');
    for (const car of ['circle/box', 'big/box']) {
      const rs = jobs.map((j, i) => [j, res[i]]).filter(([j]) => j.kind === 'endless' && j.car === car).map(([j, r]) => [j.endless, r]);
      const ok = rs.every(([, r]) => r.x >= ENDLESS_TO && r.x < ENDLESS_MAX);
      console.log('  ' + flag(ok, pad(car, 14) + rs.map(([sd, r]) => '种子' + sd + ' 停在 ' + r.x + ' 米（' + r.time.toFixed(0) + 's ' + r.ms.toFixed(2) + 'ms P' + r.maxP + '）').join('  ')));
    }
  }

  // ---- 每步耗时、粒子（台式机、JIT；手机慢 2～4 倍）
  if (!onlyMatrix) {
    console.log('\n每关物理耗时（第一个解法、种子 1；毫秒/步，最多粒子数）');
    const line = [];
    for (const lv of levels) {
      const r = jobs.map((j, i) => [j, res[i]]).find(([j]) => j.kind === 'sol' && j.id === lv.id && j.k === 0 && j.seed === 1 && !j.shift);
      if (r && !r[1].err) line.push(lv.id + ' ' + r[1].ms.toFixed(2) + 'ms P' + r[1].maxP);
    }
    console.log('  ' + line.join('  '));
  }
  console.log('\n' + (fails ? fails + ' 项不符' : '全部符合') + '，' + jobs.length + ' 局，' + ((Date.now() - t0) / 1000).toFixed(0) + ' 秒');
  if (fails) process.exitCode = 1;
}

if (require.main === module) {
  if (process.argv[2] === '--one') process.stdout.write('\n' + JSON.stringify(runJob(JSON.parse(process.argv[3]))));
  else main().catch(e => { console.error(e.stack || e); process.exit(1); });
}

module.exports = { SOL, CARS, runJob, why };
