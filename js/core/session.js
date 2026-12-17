// 一局游戏的规则：换部位（3 秒冷却、排队、纠正）、计时、接雨、终点和评星。
// 不依赖画面和平台，可以在 node 里直接跑。
const C = require('./config.js');
const LEVELS = require('./levels.js');
const { buildTerrain } = require('./terrain.js');
const { createPhysics } = require('./physics.js');
const { createRain } = require('./rain.js');

const ROLES = ['rear', 'body', 'front'];
const ROLE_NAME = { front: '前轮', rear: '后轮', body: '车身' };

function createSession(levelIndex) {
  const def = LEVELS[levelIndex];
  const terrain = buildTerrain(def);
  const phys = createPhysics(terrain, def.start);
  const rain = createRain(terrain, phys);

  const s = {
    def, levelIndex, terrain, phys, rain,
    parts: { front: def.start.front, rear: def.start.rear, body: def.start.body },
    time: 0,
    cooldown: 0,
    pending: null,          // 冷却中写好的字：{ role, ch }
    last: null,             // 最近一次换上的：{ role, ch, at }
    changes: 0,
    used: new Set([def.start.front, def.start.rear, def.start.body]),
    state: 'play',          // play / win / lose
    result: null,
    events: [],             // 给画面层的提示：{ type, ... }
  };
  let acc = 0;

  // at：这次换字算从什么时候开始（纠正时沿用原来的时间）
  function apply(role, ch, at) {
    if (!phys.setPart(role, ch)) return false;
    s.parts[role] = ch;
    s.used.add(ch);
    s.changes++;
    s.last = { role, ch, at: at == null ? s.time : at };
    s.events.push({ type: 'changed', role, ch });
    return true;
  }

  // 玩家写好一个字，要换到 role 上
  s.request = function (role, ch) {
    if (s.state !== 'play') return 'ended';
    // 刚换上不久、同一个部位：当作纠正识别结果，不重新计冷却。
    // 纠正窗口从最初那次换字算起，连续纠正不会延长窗口，免得一直绕过冷却。
    if (s.last && s.last.role === role && s.time - s.last.at < C.CORRECT_WINDOW) {
      return apply(role, ch, s.last.at) ? 'corrected' : 'invalid';
    }
    if (s.cooldown <= 0) {
      if (!apply(role, ch)) return 'invalid';
      s.cooldown = C.CHANGE_COOLDOWN;
      return 'applied';
    }
    s.pending = { role, ch };
    return 'queued';
  };

  // dt：真实经过的秒数；view：镜头范围，用来只在附近下雨
  s.update = function (dt, view) {
    if (s.state !== 'play') return;
    dt = Math.min(dt, 0.1);
    acc += dt;
    while (acc >= C.PHYSICS_DT) {
      acc -= C.PHYSICS_DT;
      s.time += C.PHYSICS_DT;
      if (s.cooldown > 0) s.cooldown -= C.PHYSICS_DT;
      if (s.pending && s.cooldown <= 0) {
        const p = s.pending; s.pending = null;
        if (apply(p.role, p.ch)) s.cooldown = C.CHANGE_COOLDOWN;
      }
      phys.step(C.PHYSICS_DT);
    }
    const x = phys.x();
    rain.update(dt, view || { x0: x - 8, x1: x + 10, top: terrain.groundY(x) + 10 });
    if (x >= terrain.finishX) finish(true);
    else if (s.time >= def.timeLimit) finish(false);
  };

  function finish(win) {
    s.state = win ? 'win' : 'lose';
    const rainCaught = rain.caught();
    let stars = 0;
    if (win) {
      stars = 1;
      if (s.time <= def.targetTime) stars++;
      if (rainCaught >= def.targetRain) stars++;
    }
    s.result = { win, time: s.time, rain: rainCaught, stars, changes: s.changes, kinds: s.used.size };
    s.events.push({ type: win ? 'win' : 'lose' });
  }

  s.progress = () => Math.max(0, Math.min(1, phys.x() / terrain.finishX));
  s.stuck = () => phys.car.stuckTime > C.STUCK_HINT_AFTER;
  return s;
}

module.exports = { createSession, ROLES, ROLE_NAME, LEVELS };
