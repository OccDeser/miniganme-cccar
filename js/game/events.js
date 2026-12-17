// 从物理状态里看出几件该响一声的事：入水、重落地、翻车扶正。不改物理，比赛进行时每帧看一眼车。
//   const watch = createCarWatch(G);  比赛每帧 watch(session)（换了一局会自己重新开始）
//   createCarWatch(fn) 也可以传一个函数，收到 (事件名, 轻重 0–1)，调数值、测试用
// 判断：
//   扶正    car.resets 变多
//   入水    车身最低点从水面上到水面下（在球里不算）；离开水面 DRY_MARGIN 以上满 0.3 秒才算出水，之后再入水才响
//   重落地  上一帧往下掉得快（> LAND_V），这一帧竖直速度一下子回升很多（> LAND_DV）；在水里不算
const LAND_V = 3.8;       // 米/秒
const LAND_DV = 3.2;      // 米/秒
const SPLASH_GAP = 0.8;   // 两次入水声至少隔这么久（秒）
const DRY_MARGIN = 0.3;   // 浮着的车身底边贴着水面上下晃，离开水面这么高（米）才开始算出水
const THUD_GAP = 0.4;
const DRY_AFTER = 0.3;

const clamp01 = v => Math.max(0, Math.min(1, v));

// 车身最低点（碰撞体的包围盒）
function lowestY(body) {
  let y = Infinity;
  for (let f = body.getFixtureList(); f; f = f.getNext()) {
    const a = f.getAABB(0);
    if (a && a.lowerBound.y < y) y = a.lowerBound.y;
  }
  return y === Infinity ? body.getPosition().y : y;
}

function createCarWatch(G) {
  const emit = typeof G === 'function' ? G : (type, k) => {
    if (type === 'flip') { G.sfx('flip'); G.vibrate(true); }
    else if (type === 'splash') G.sfx('splash', k);
    else if (type === 'thud') { G.sfx('thud', k); if (k > 0.6) G.vibrate(); }
  };
  let s0 = null, resets = 0, wet = false, dry = 0, vy0 = 0, t0 = 0, tSplash = -9, tThud = -9;

  return function watch(s) {
    const car = s.phys.car, b = car.body.body, vy = b.getLinearVelocity().y, now = s.realTime;
    const pool = s.terrain.poolAt(b.getPosition().x);
    const low = pool ? lowestY(b) : 0;
    const inWater = !car.ghost && !!pool && low < pool.level;
    const clear = !pool || car.ghost || low > pool.level + DRY_MARGIN;
    if (s !== s0) { s0 = s; resets = car.resets; wet = inWater; dry = 0; vy0 = vy; t0 = now; tSplash = tThud = -9; return; }
    const dt = now - t0;
    t0 = now;
    if (car.resets > resets) {
      resets = car.resets; vy0 = vy;
      emit('flip', 1);
      return;
    }
    if (inWater && !wet && now - tSplash > SPLASH_GAP) { tSplash = now; emit('splash', clamp01(0.35 - vy0 / 6)); }
    if (inWater) { wet = true; dry = 0; } else if (!clear) dry = 0; else if (wet && (dry += dt) > DRY_AFTER) wet = false;
    const dv = vy - vy0;
    if (!car.ghost && !inWater && vy0 < -LAND_V && dv > LAND_DV && now - tThud > THUD_GAP) {
      tThud = now;
      emit('thud', clamp01(0.3 + (dv - LAND_DV) / 5));
    }
    vy0 = vy;
  };
}

module.exports = { createCarWatch, LAND_V, LAND_DV };
