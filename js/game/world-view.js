// 画游戏世界：试车场。天空连远山、中景（机库、远处灯塔）、近景（控制塔、泛光灯塔、集装箱……和围栏）、远处场坪、
// 混凝土剖面的地面（坑、台阶刷黄黑警示条）、测试水槽、雨区的喷淋龙门架和人工雨、装饰、起终点龙门、道具箱、
// 关卡机关（js/game/props-view.js）、障碍旁的尺寸标注、粒子、车、球、技能效果。四个主题（章节）同一套画风，靠光和设施区分。
// 贴图和摆放规则来自 assets/world/（tools/assets/world.js 生成，说明见 assets/world/README.md 和 world.json）。
// 这一版是 Canvas 的接法；游戏要换到 Cocos，那边按 world.json 和 README.md 重做。
// 没有贴图（G 没给、或者图没载入）时也能画，只是朴素：纯色天空、纯色地面。
const { COLOR, text, drawShape, roundRect } = require('./draw.js');
const { SKILLS, ITEMS } = require('../core/skills.js');
// 画车（白色工程原型，见 material.js）
const { drawCar, font } = require('./draw.js');
const C = require('../core/config.js');
const { drawProp } = require('./props-view.js');
const waterView = require('./water-view.js');

let MAN = null;
try { MAN = require('../../assets/world/world.json'); } catch (e) { MAN = null; }

const PPM = 37.5;   // 贴图的“逻辑像素每米”（375 宽的屏 k0 = 37.5），世界里的贴图按 ppm 换算成米
// 没有清单时的朴素主题
const PLAIN = {
  key: 'plain', seed: 1, skyTop: '#3e4b64', haze: '#8a92a0', apron: ['#323c4d', '#161b24'],
  ground: { shade: [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.5)']], rim: 'rgba(226,234,248,0.9)', top: 'rgba(196,206,224,0.3)', mark: 'rgba(238,240,236,0.5)', back: 'rgba(8,12,22,0.5)' },
  water: { top: 'rgba(92,156,176,0.3)', bottom: 'rgba(10,36,50,0.84)', line: 'rgba(226,242,248,0.95)', glint: 'rgba(255,255,255,0.5)' },
  fence: 0.9, rain: 'rgba(214,228,244,0.5)', splash: 'rgba(230,240,250,0.8)', dim: 'rgba(255,255,255,0.92)', near: [], deco: [], density: 0,
};
const CONCRETE = '#5f656e';   // 没有贴图时的地面底色
const HAZARD = ['#f2c230', '#141518'];
const hash = (i, s, n) => { const v = Math.sin(i * 127.1 + s * 311.7 + n * 74.7) * 43758.5453; return v - Math.floor(v); };
const pick = (list, r) => { let tot = 0; for (const e of list) tot += e[1]; r *= tot; for (const e of list) { if (r < e[1]) return e[0]; r -= e[1]; } return list.length ? list[list.length - 1][0] : ''; };
// 尺寸标注的数字：两位小数，去掉末尾的 0
const meters = v => String(Math.round(v * 100) / 100) + ' m';

// G 可选：给了才能取贴图（G.assets.img）
function createWorldView(G) {
  const cam = { x: 0, y: 0, ready: false };
  const drips = [];   // 车身洒出的水
  const puffs = [];   // 捡道具、起跳时的小圆圈
  const fx = [];      // 粒子：尘土、水花、水纹圈
  let k = 40, k0 = 40, rect = { x: 0, y: 0, w: 1, h: 1 }, t = 0, zoom = 1, look = 0;
  let dustAcc = [0, 0], wet = false, flash = 0, flashNext = 7;
  const cache = {};   // 渐变、图案，按键缓存
  const gantries = new Map();   // 雨区 → 龙门架的位置（每局算一次）

  const img = name => (G && G.assets ? G.assets.img('world/' + name) : null);
  const offscreen = G && G.P && G.P.createOffscreen ? (w, h) => G.P.createOffscreen(w, h) : null;   // 粒子水要的离屏画布
  const tex = name => (MAN && MAN.textures[name]) || null;
  const sx = x => rect.x + rect.w * 0.34 + (x - cam.x) * k;
  const sy = y => rect.y + rect.h * 0.62 - (y - cam.y) * k;
  const horizon = () => rect.y + rect.h * 0.62;
  const LY = MAN ? MAN.layout.layers : null;
  const layerY = L => horizon() + L.bottom + cam.y * k0 * L.parallaxY;

  const theme = key => { const th = MAN.themes[key]; th.key = key; return th; };
  // 当前主题；无尽和每日按距离换，交界前 blend 米里下一套淡入（b 和它的权重 w）
  function themeOf(session) {
    const def = session.def;
    if (!MAN) return { a: PLAIN, b: null, w: 0 };
    if (def.chapter != null) return { a: theme(MAN.chapterTheme[def.chapter] || 'c1'), b: null, w: 0 };
    const E = MAN.endless, d = Math.max(0, cam.x), i = Math.floor(d / E.every), n = E.cycle.length;
    const a = theme(E.cycle[i % n]), left = (i + 1) * E.every - d;
    return left < E.blend ? { a, b: theme(E.cycle[(i + 1) % n]), w: 1 - left / E.blend } : { a, b: null, w: 0 };
  }

  // ---------- 粒子 ----------
  function spawn(p) { if (fx.length >= 140) fx.shift(); fx.push(p); }
  // 车轮碰着地面的点（碰的是静止的地面）；没碰着返回 null
  function contactOf(part) {
    for (let ce = part.body.getContactList(); ce; ce = ce.next) {
      const c = ce.contact;
      if (!c.isTouching() || !ce.other.isStatic()) continue;
      const m = c.getWorldManifold(null);
      if (m && m.points && m.points.length) return m.points[0];
    }
    return null;
  }
  function lowestY(body) {
    let y = Infinity;
    for (let f = body.getFixtureList(); f; f = f.getNext()) { const a = f.getAABB(0); if (a && a.lowerBound.y < y) y = a.lowerBound.y; }
    return y === Infinity ? body.getPosition().y : y;
  }
  function updateFx(session, dt) {
    const car = session.phys.car, tr = session.terrain;
    // 尘土：车轮在干地上跑得快时，从着地点往后扬
    if (!car.ball) [car.rear, car.front].forEach((w, i) => {
      const v = w.body.getLinearVelocity(), cp = contactOf(w);
      if (!cp || Math.abs(v.x) < 1.5 || tr.poolAt(cp.x)) { dustAcc[i] = 0; return; }
      dustAcc[i] += 3 * Math.abs(v.x) * dt;
      while (dustAcc[i] >= 1) {
        dustAcc[i] -= 1;
        spawn({ kind: 'dust', x: cp.x, y: cp.y + 0.05, vx: -0.3 * v.x + (Math.random() - 0.5), vy: 0.3 + Math.random() * 0.5, t: 0, life: 0.6 + Math.random() * 0.3, s0: 0.15, s1: 0.5, a0: 0.32, g: -0.3 });
      }
    });
    // 入水：车身最低点从水面上到水面下，往上溅一圈水花、水面两道水纹
    const b = car.ball ? car.ball.body : car.body.body, bp = b.getPosition(), pool = tr.poolAt(bp.x);
    const low = car.ball ? bp.y - car.ball.R : lowestY(b);
    const inWater = !!pool && low < pool.level;
    if (inWater && !wet && !fluidOf(session)) {
      const vy = b.getLinearVelocity().y, n = Math.round(Math.min(20, 10 + Math.max(0, -vy) * 3));
      for (let i = 0; i < n; i++) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        spawn({ kind: 'splash', x: bp.x + (Math.random() - 0.5) * 1.6, y: pool.level, vx: dir * (0.5 + Math.random() * 2.5), vy: 2 + Math.random() * 3 * Math.min(1.5, 0.4 - vy / 6), t: 0, life: 0.7 + Math.random() * 0.4, s0: 0.12, s1: 0.06, a0: 0.9, g: 10, level: pool.level });
      }
      for (let i = 0; i < 2; i++) spawn({ kind: 'ring', x: bp.x, y: pool.level, vx: 0, vy: 0, t: -i * 0.15, life: 1.2, s0: 0.6, s1: 3, a0: 0.5, g: 0 });
    }
    wet = inWater || (wet && !!pool && low < pool.level + 0.3);
    for (let i = fx.length - 1; i >= 0; i--) {
      const p = fx[i];
      p.t += dt;
      if (p.t < 0) continue;
      if (p.t > p.life || (p.level != null && p.vy < 0 && p.y < p.level)) { fx.splice(i, 1); continue; }
      p.vy -= p.g * dt;
      if (p.kind === 'dust') p.vx *= Math.pow(0.2, dt);
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
  }
  // front 为假画尘土（车后面），为真画水花、水纹（水面上面）
  function drawFx(ctx, front) {
    for (const p of fx) {
      if (p.t < 0 || (p.kind !== 'dust') !== front) continue;
      const u = p.t / p.life, s = (p.s0 + (p.s1 - p.s0) * u) * k;
      const a = p.a0 * Math.min(1, p.t / 0.1) * (1 - u);
      const im = img(p.kind);
      ctx.globalAlpha = a;
      if (p.kind === 'ring') { if (im) ctx.drawImage(im, sx(p.x) - s / 2, sy(p.y) - s * 0.125, s, s * 0.25); }
      else if (im) ctx.drawImage(im, sx(p.x) - s / 2, sy(p.y) - s / 2, s, s);
      else { ctx.fillStyle = p.kind === 'dust' ? 'rgb(180,176,168)' : '#e6f2f8'; ctx.fillRect(sx(p.x) - s / 2, sy(p.y) - s / 2, s, s); }
    }
    ctx.globalAlpha = 1;
  }

  function update(session, dt, r) {
    rect = r;
    t += dt;
    const car = session.phys.car;
    const body = car.ball ? car.ball.body : car.body.body, b = body.getPosition(), v = body.getLinearVelocity();
    // 镜头：按速度往前多看一点，套球时拉远一点；在水池上方时拉远到水面和池底都在画面里，镜头对准水池中间
    look += (Math.max(-0.6, Math.min(1.8, v.x * 0.28)) - look) * Math.min(1, dt * 1.5);
    k0 = r.w / 10;
    const pool = session.terrain.poolAt(b.x), span = pool ? pool.level - pool.bottom + 2.2 : 0;
    zoom += (Math.min(car.ball ? 0.82 : 1, pool ? r.h / (span * k0) : 1) - zoom) * Math.min(1, dt * 2);
    k = k0 * zoom;
    const ty = pool ? (pool.level + pool.bottom + 1) / 2 - 0.12 * r.h / k : b.y;
    if (!cam.ready) { cam.x = b.x; cam.y = ty; cam.ready = true; }
    cam.x += (b.x + look - cam.x) * Math.min(1, dt * 6);
    cam.y += (ty - cam.y) * Math.min(1, dt * 3);
    // 洒水效果：从槽沿洒出的地方往下掉
    if (car.spilled > 0.001) {
      const p = car.spillAt || car.body.body.getWorldPoint({ x: 0, y: car.body.shape.bbox.y1 * 0.6 });
      const n = Math.min(12, Math.ceil(car.spilled / 0.004));
      for (let i = 0; i < n; i++) drips.push({ x: p.x + (Math.random() - 0.5), y: p.y, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, t: 0 });
    }
    for (let i = drips.length - 1; i >= 0; i--) {
      const d = drips[i];
      d.vy -= 10 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.t += dt;
      if (d.t > 1.2) drips.splice(i, 1);
    }
    for (let i = puffs.length - 1; i >= 0; i--) { puffs[i].t += dt; if (puffs[i].t > 0.5) puffs.splice(i, 1); }
    updateFx(session, dt);
    flash = Math.max(0, flash - dt);
  }

  function puff(x, y, color) { puffs.push({ x, y, t: 0, color: color || COLOR.gold }); }

  // 镜头看到的世界范围，给雨用
  function view() {
    return { x0: cam.x - (rect.w * 0.34) / k, x1: cam.x + (rect.w * 0.66) / k, top: cam.y + (rect.h * 0.62) / k + 1 };
  }

  // 图案（createPattern 在图没解码完时会抛错，下次再试）
  function pattern(ctx, name) {
    if (cache['p:' + name]) return cache['p:' + name];
    const im = img(name);
    if (!im) return null;
    try { cache['p:' + name] = ctx.createPattern(im, 'repeat'); } catch (e) { return null; }
    return cache['p:' + name];
  }
  // 竖直渐变（从 y0 到 y1），按键缓存
  function vgrad(ctx, key, y0, y1, stops) {
    const ck = 'g:' + key + ':' + y0 + ':' + y1;
    if (!cache[ck]) {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      for (const [p, c] of stops) g.addColorStop(p, c);
      cache[ck] = g;
    }
    return cache[ck];
  }

  // ---------- 远景 ----------
  // 横向平铺的一层：底边在屏幕 y = bottom，横向视差 par；返回贴图的逻辑高（没图返回 0）
  function tileX(ctx, name, bottom, par) {
    const im = img(name), T = tex(name);
    if (!im || !T) return 0;
    const w = im.width / T.res, h = im.height / T.res;
    let x = Math.round(-(cam.x * k0 * par)) % w;
    if (x > 0) x -= w;
    for (; x < rect.w; x += w) ctx.drawImage(im, rect.x + x, Math.round(bottom - h), w, h);
    return h;
  }
  // 天空连远山、中景、近景物体和围栏、远处场坪；alpha 给无尽模式换主题时淡入用
  function drawBackdrop(ctx, th, alpha) {
    ctx.globalAlpha = alpha;
    const ST = tex(th.key + '-sky');
    if (!LY || !img(th.key + '-sky') || !ST) {
      // 朴素：天空渐变，远处场坪
      ctx.fillStyle = vgrad(ctx, 'sky' + th.key, rect.y, Math.round(horizon()), [[0, th.skyTop], [1, th.haze]]);
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      drawApron(ctx, th, horizon() - 10);
      ctx.globalAlpha = 1;
      return;
    }
    const sb = layerY(LY.sky), top = Math.round(sb - ST.size[1] / ST.res);
    if (top > rect.y) { ctx.fillStyle = th.skyTop; ctx.fillRect(rect.x, rect.y, rect.w, top - rect.y + 1); }
    tileX(ctx, th.key + '-sky', sb, LY.sky.parallaxX);
    tileX(ctx, th.key + '-mid', layerY(LY.mid), LY.mid.parallaxX);
    const nb = layerY(LY.near);
    drawNear(ctx, th, nb, alpha);
    drawApron(ctx, th, nb);
    ctx.globalAlpha = 1;
  }
  // 近景：控制塔、泛光灯塔、风向袋、集装箱、车间、板房按格子摆（第 0、1 格固定是控制塔和灯塔），前面一道围栏
  function drawNear(ctx, th, base, alpha) {
    const L = LY.near, off = cam.x * k0 * L.parallaxX, C = L.cell;
    for (let i = Math.floor((off - 160) / C); i <= Math.ceil((off + rect.w + 160) / C); i++) {
      const kind = i === 0 ? 'tower' : i === 1 ? 'flood' : pick(th.near, hash(i, th.seed, 20));
      if (!kind) continue;
      const name = th.key + '-' + kind, im = img(name), T = tex(name);
      if (!im || !T) continue;
      const s = 0.9 + 0.2 * hash(i, th.seed, 22), w = im.width / T.res * s, h = im.height / T.res * s, pad = (T.pad || 0) * s;
      const X = rect.x + (i + 0.1 + 0.5 * hash(i, th.seed, 21)) * C - off;
      if (X + w / 2 < rect.x || X - w / 2 > rect.x + rect.w) continue;
      ctx.drawImage(im, Math.round(X - w / 2), Math.round(base - h + pad), w, h);
    }
    ctx.globalAlpha = alpha * th.fence;
    tileX(ctx, 'fence', base, L.parallaxX);
    ctx.globalAlpha = alpha;
  }
  // 远处的场坪：近景底边往下铺到画面底（地面画在它上面）
  function drawApron(ctx, th, top) {
    top = Math.round(top);
    ctx.save();
    ctx.translate(0, top);
    ctx.fillStyle = vgrad(ctx, 'apron' + th.key, 0, Math.round(rect.h * 0.35), [[0, th.apron[0]], [1, th.apron[1]]]);
    ctx.fillRect(rect.x, 0, rect.w, rect.y + rect.h - top + 1);
    ctx.restore();
  }

  // ---------- 地面 ----------
  // path(ox, oy, s)：在平移 (ox, oy)、缩放 s 的坐标里重建路径；混凝土图案锚在世界原点、按 k 缩放
  function concrete(ctx, path) {
    const im = img('concrete'), T = tex('concrete'), pat = im && T ? pattern(ctx, 'concrete') : null;
    if (!pat) { path(0, 0, 1); ctx.fillStyle = CONCRETE; ctx.fill(); return; }
    const s = k / (PPM * T.res), tile = im.width * s;
    const ox = ((sx(0) % tile) + tile) % tile, oy = ((sy(0) % tile) + tile) % tile;
    ctx.save();
    ctx.translate(ox, oy); ctx.scale(s, s);
    path(ox, oy, s);
    ctx.fillStyle = pat; ctx.fill();
    ctx.restore();
  }
  const steep = (a, b) => Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]) * 2;
  const featPts = (tr, f) => tr.points.filter(p => p[0] >= f.x0 - 1e-6 && p[0] <= f.x1 + 1e-6);
  function drawGround(ctx, th, thB, w, tr, v) {
    const pts = tr.points, gd = th.ground;
    let i0 = 0;
    while (i0 < pts.length - 1 && pts[i0 + 1][0] < v.x0 - 2) i0++;
    let i1 = i0;
    while (i1 < pts.length - 1 && pts[i1][0] < v.x1 + 2) i1++;
    const bottom = rect.y + rect.h + 10, P = [];
    for (let i = i0; i <= i1; i++) P.push(sx(pts[i][0]), sy(pts[i][1]));
    const path = (ox, oy, s) => {
      ctx.beginPath();
      ctx.moveTo((P[0] - ox) / s, (bottom - oy) / s);
      for (let i = 0; i < P.length; i += 2) ctx.lineTo((P[i] - ox) / s, (P[i + 1] - oy) / s);
      ctx.lineTo((P[P.length - 2] - ox) / s, (bottom - oy) / s);
      ctx.closePath();
    };
    concrete(ctx, path);
    // 主题的明暗：屏幕上越往下越暗（坑底、池底自然更暗）
    const gy0 = Math.round(horizon()), gy1 = Math.round(rect.y + rect.h);
    path(0, 0, 1);
    ctx.fillStyle = vgrad(ctx, 'shade' + th.key, gy0, gy1, gd.shade); ctx.fill();
    if (thB) { ctx.globalAlpha = w; ctx.fillStyle = vgrad(ctx, 'shade' + thB.key, gy0, gy1, thB.ground.shade); ctx.fill(); ctx.globalAlpha = 1; }
    // 坑和水池里看到的后壁
    for (const f of tr.features) if ((f.type === 'pit' || f.type === 'water') && f.x1 > v.x0 - 1 && f.x0 < v.x1 + 1) drawHole(ctx, th, tr, f);
    // 台阶块：每级台阶底下一道竖缝，台阶坐在地面上的地方一道横缝
    ctx.lineWidth = 1;
    for (const f of tr.features) {
      if (f.type !== 'steps' || f.x1 < v.x0 - 1 || f.x0 > v.x1 + 1) continue;
      const fp = featPts(tr, f), y0 = fp[0][1];
      ctx.beginPath();
      for (let i = 1; i < fp.length - 1; i += 2) { ctx.moveTo(Math.round(sx(fp[i][0])) + 0.5, sy(fp[i][1])); ctx.lineTo(Math.round(sx(fp[i][0])) + 0.5, sy(y0)); }
      ctx.moveTo(sx(fp[0][0]), Math.round(sy(y0)) + 0.5); ctx.lineTo(sx(f.x1), Math.round(sy(y0)) + 0.5);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke();
    }
    // 顶面：贴着地面线往下一条浅色的面（陡的段——坑壁、台阶立面——不画），最上面一道亮线
    const flat = () => {
      ctx.beginPath();
      for (let i = i0; i < i1; i++) {
        const a = pts[i], b = pts[i + 1];
        if (steep(a, b)) continue;
        ctx.moveTo(sx(a[0]), sy(a[1])); ctx.lineTo(sx(b[0]), sy(b[1]));
      }
    };
    ctx.save();
    path(0, 0, 1); ctx.clip();
    flat();
    ctx.lineCap = 'butt';
    ctx.lineWidth = Math.max(3, 0.2 * k); ctx.strokeStyle = gd.top; ctx.stroke();
    ctx.lineWidth = Math.max(1, 0.05 * k); ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.translate(0, 0.1 * k); ctx.stroke();
    ctx.restore();
    flat();
    ctx.lineWidth = 1.5; ctx.strokeStyle = gd.rim; ctx.stroke();
    // 路面标线：每 5 米一段 1.6 米长的白线（坑、台阶、水池附近没有）
    ctx.beginPath();
    for (let c = Math.floor(v.x0 / 5); c <= Math.ceil(v.x1 / 5); c++) {
      const xa = c * 5 + 1, xb = xa + 1.6;
      if (tr.poolAt(xa) || tr.poolAt(xb) || tr.features.some(f => (f.type === 'pit' || f.type === 'steps') && xb > f.x0 - 0.3 && xa < f.x1 + 0.3)) continue;
      const ya = tr.groundY(xa), yb = tr.groundY(xb);
      if (Math.abs(yb - ya) > 0.8) continue;
      ctx.moveTo(sx(xa), sy(ya) + 0.06 * k); ctx.lineTo(sx(xb), sy(yb) + 0.06 * k);
    }
    ctx.lineWidth = Math.max(1.5, 0.05 * k); ctx.strokeStyle = gd.mark; ctx.stroke();
    // 黄黑警示条：坑沿和坑壁、坑底，台阶的踏面，水池的岸
    for (const f of tr.features) {
      if (f.x1 < v.x0 - 1 || f.x0 > v.x1 + 1) continue;
      const fp = featPts(tr, f);
      if (f.type === 'pit') hazard(ctx, [[f.x0 - 0.35, fp[0][1]]].concat(fp, [[f.x1 + 0.35, fp[fp.length - 1][1]]]), 0.12);
      else if (f.type === 'steps') for (let i = 1; i < fp.length - 1; i += 2) hazard(ctx, [fp[i], [Math.min(fp[i + 1][0], fp[i][0] + 2.4), fp[i + 1][1]]], 0.1);
      else if (f.type === 'water') { hazard(ctx, [[f.x0 - 0.4, fp[0][1]], fp[0], fp[1]], 0.1); hazard(ctx, [fp[2], fp[3], [f.x1 + 0.4, fp[3][1]]], 0.1); }
    }
  }
  // 沿折线（世界坐标，地面在走向的右手边）往地里刷一条宽 wd 米的黄黑斜纹
  function hazard(ctx, line, wd) {
    const n = line.length, N = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = line[i + 1][0] - line[i][0], dy = line[i + 1][1] - line[i][1], l = Math.hypot(dx, dy) || 1;
      N.push([dy / l, -dx / l]);
    }
    const off = [];
    for (let i = 0; i < n; i++) {
      const a = N[Math.max(0, i - 1)], b = N[Math.min(N.length - 1, i)];
      let mx = a[0] + b[0], my = a[1] + b[1];
      const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
      const len = Math.min(3, 1 / Math.max(0.3, mx * a[0] + my * a[1])) * wd;
      off.push([line[i][0] + mx * len, line[i][1] + my * len]);
    }
    ctx.save();
    ctx.beginPath();
    line.forEach((p, i) => (i ? ctx.lineTo(sx(p[0]), sy(p[1])) : ctx.moveTo(sx(p[0]), sy(p[1]))));
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(sx(off[i][0]), sy(off[i][1]));
    ctx.closePath();
    ctx.fillStyle = HAZARD[1]; ctx.fill();
    ctx.clip();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of line.concat(off)) { const X = sx(p[0]), Y = sy(p[1]); x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
    const per = Math.max(6, 0.24 * k), hh = y1 - y0;
    ctx.beginPath();
    for (let x = Math.floor((x0 - hh) / per) * per; x < x1 + per; x += per) { ctx.moveTo(x, y1); ctx.lineTo(x + per / 2, y1); ctx.lineTo(x + per / 2 + hh, y0); ctx.lineTo(x + hh, y0); ctx.closePath(); }
    ctx.fillStyle = HAZARD[0]; ctx.fill();
    ctx.restore();
  }
  // 坑、水池里面：看进去看到的是后壁。混凝土，压暗，上沿下面一道阴影，远处的沿一道亮线
  function drawHole(ctx, th, tr, f) {
    const fp = featPts(tr, f);
    if (fp.length < 3) return;
    const a = fp[0], b = fp[fp.length - 1];
    let low = a[1];
    for (const p of fp) low = Math.min(low, p[1]);
    const path = (ox, oy, s) => {
      ctx.beginPath();
      fp.forEach((p, i) => (i ? ctx.lineTo((sx(p[0]) - ox) / s, (sy(p[1]) - oy) / s) : ctx.moveTo((sx(p[0]) - ox) / s, (sy(p[1]) - oy) / s)));
      ctx.closePath();
    };
    concrete(ctx, path);
    path(0, 0, 1);
    ctx.fillStyle = th.ground.back; ctx.fill();
    ctx.save();
    ctx.clip();
    // 上沿下面的阴影：在坑自己的坐标里画（米，y 向上），渐变只建一次
    const key = 'hole:' + th.key + ':' + f.x0;
    if (!cache[key]) {
      const g = ctx.createLinearGradient(0, 0, 0, low - a[1]);
      g.addColorStop(0, 'rgba(0,0,0,0.42)'); g.addColorStop(Math.min(0.5, 0.35 / Math.max(0.2, a[1] - low)), 'rgba(0,0,0,0.1)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
      cache[key] = g;
    }
    ctx.translate(sx(a[0]), sy(a[1]));
    ctx.scale(k, -k);
    ctx.fillStyle = cache[key];
    ctx.fillRect(0, low - a[1] - 0.1, b[0] - a[0], a[1] - low + 0.2);
    ctx.restore();
    // 远处的沿：坑口下面一道亮线
    ctx.beginPath();
    ctx.moveTo(sx(a[0]), Math.round(sy(a[1]) + 0.08 * k) + 0.5); ctx.lineTo(sx(b[0]), Math.round(sy(b[1]) + 0.08 * k) + 0.5);
    ctx.lineWidth = 1; ctx.strokeStyle = th.ground.top; ctx.stroke();
  }

  // ---------- 喷淋龙门架（雨区） ----------
  // 喷嘴口在区里最高的地面 + 4.2 米；两头各一条腿，区长超过 18 米每隔约 12 米加一条（水里不加）
  function gantryOf(tr, z) {
    let g = gantries.get(z);
    if (g) return g;
    let top = -Infinity;
    for (let x = z.x0 - 0.5; x <= z.x1 + 0.5; x += 0.25) top = Math.max(top, tr.groundY(x));
    const legs = [z.x0 - 0.25, z.x1 + 0.25];
    const n = Math.round((z.x1 - z.x0) / 12);
    if (z.x1 - z.x0 > 18) for (let i = 1; i < n; i++) { const x = z.x0 + (z.x1 - z.x0) * i / n; if (!tr.poolAt(x)) legs.push(x); }
    g = { nozzle: top + 4.2, legs };
    gantries.set(z, g);
    return g;
  }
  function drawGantries(ctx, th, tr, v) {
    const bim = img(th.key + '-truss'), lim = img(th.key + '-leg'), BT = tex(th.key + '-truss'), LT = tex(th.key + '-leg');
    for (const z of tr.rains) {
      if (z.x1 < v.x0 - 2 || z.x0 > v.x1 + 2) continue;
      const g = gantryOf(tr, z);
      if (!bim || !BT || !lim || !LT) {
        // 朴素：一根横梁、几条腿
        ctx.fillStyle = 'rgba(150,158,170,0.9)';
        ctx.fillRect(sx(z.x0 - 0.25), sy(g.nozzle + 0.8), (z.x1 - z.x0 + 0.5) * k, 0.5 * k);
        for (const x of g.legs) ctx.fillRect(sx(x) - 0.12 * k, sy(g.nozzle + 0.3), 0.24 * k, (g.nozzle + 0.3 - tr.groundY(x)) * k);
        continue;
      }
      const s = k / BT.ppm, bw = bim.width * s, bh = bim.height * s, topY = sy(g.nozzle + BT.nozzle);
      // 腿：从横梁下弦往下竖向平铺到地面（水里到池底），底下一块底板
      const lw = lim.width * s, lh = lim.height * s;
      for (const x of g.legs) {
        const X = sx(x), y0 = topY + bh * 0.62, y1 = sy(tr.groundY(x));
        if (X < rect.x - lw || X > rect.x + rect.w + lw) continue;
        ctx.save();
        ctx.beginPath(); ctx.rect(X - lw / 2, y0, lw, y1 - y0); ctx.clip();
        for (let y = y0; y < y1; y += lh) ctx.drawImage(lim, X - lw / 2, y, lw, lh);
        ctx.restore();
        ctx.fillStyle = '#2a2e35'; ctx.fillRect(X - lw * 0.7, y1 - 0.06 * k, lw * 1.4, 0.08 * k);
      }
      // 横梁
      const xa = sx(z.x0 - 0.25), xb = sx(z.x1 + 0.25);
      ctx.save();
      ctx.beginPath(); ctx.rect(xa, topY - 1, xb - xa, bh + 2); ctx.clip();
      const start = xa + Math.max(0, Math.floor((rect.x - bw - xa) / bw)) * bw;
      for (let x = start; x < Math.min(xb, rect.x + rect.w + bw); x += bw) ctx.drawImage(bim, x, topY, bw, bh);
      ctx.restore();
      // 喷嘴下的水雾：淡淡一层往下散开
      const ny = sy(g.nozzle);
      ctx.save();
      ctx.translate(0, ny);
      ctx.fillStyle = vgrad(ctx, 'mist' + th.key + k, 0, Math.round(1.6 * k), [[0, 'rgba(225,236,248,0.16)'], [1, 'rgba(225,236,248,0)']]);
      ctx.fillRect(xa, 0, xb - xa, 1.6 * k);
      ctx.restore();
    }
  }

  // ---------- 装饰 ----------
  // 图集里的一样（底边中点在 (x, y)），s 缩放；返回画出来的宽高（像素）
  function prop(ctx, th, name, x, y, s) {
    const im = img(th.key + '-props'), T = tex(th.key + '-props');
    if (!im || !T || !T.frames[name]) return null;
    const f = T.frames[name], sc = k / T.ppm * (s || 1), w = f[2] * sc, h = f[3] * sc;
    ctx.drawImage(im, f[0], f[1], f[2], f[3], sx(x) - w / 2, sy(y) - h, w, h);
    return { w, h };
  }
  const DECO_W = { cone: 0.6, barrier: 1.8, barricade: 1.4, sign: 0.6, tires: 0.9, drums: 1.2, board: 1.3, wade: 0.7 };
  function blocked(tr, x, hw) {
    if (x < 6 || Math.abs(x - tr.finishX) < 4) return true;
    for (const p of tr.pools) if (x > p.x0 - 1 - hw && x < p.x1 + 1 + hw) return true;
    for (const f of tr.features) if ((f.type === 'pit' || f.type === 'steps') && x > f.x0 - hw - 0.6 && x < f.x1 + hw + 0.6) return true;
    for (const z of tr.rains) if (x > z.x0 - 1 - hw && x < z.x1 + 1 + hw) return true;
    for (const p of tr.pickups) if (Math.abs(x - p.x) < 1.5) return true;
    return Math.abs(tr.groundY(x - hw) - tr.groundY(x + hw)) > 0.25;
  }
  const footY = (tr, x, hw) => Math.min(tr.groundY(x - hw), tr.groundY(x), tr.groundY(x + hw)) - 0.04;
  function drawDeco(ctx, th, tr, v) {
    if (!MAN) return;
    const C = MAN.deco.cell;
    if (th.deco.length) for (let i = Math.floor((v.x0 - 2) / C); i <= Math.ceil((v.x1 + 2) / C); i++) {
      if (hash(i, th.seed, 0) >= th.density) continue;
      const name = pick(th.deco, hash(i, th.seed, 1)), hw = (DECO_W[name] || 1) / 2;
      const x = (i + 0.2 + 0.6 * hash(i, th.seed, 2)) * C;
      if (blocked(tr, x, hw)) continue;
      prop(ctx, th, name, x, footY(tr, x, hw), 0.9 + 0.2 * hash(i, th.seed, 3));
    }
    // 水池左岸的涉水警示牌
    for (const p of tr.pools) if (p.x0 > v.x0 - 3 && p.x0 < v.x1 + 3) prop(ctx, th, 'wade', p.x0 - 1.4, footY(tr, p.x0 - 1.4, 0.3));
    // 距离牌：每 50 米一块，挡住了就往后挪
    for (let m = Math.max(50, Math.floor(v.x0 / 50) * 50); m <= v.x1 + 3; m += 50) {
      let x = m;
      while (x < m + 6 && blocked(tr, x, 0.7)) x += 0.5;
      if (x >= m + 6 || x > v.x1 + 3) continue;
      const r = prop(ctx, th, 'board', x, footY(tr, x, 0.6));
      if (!r) continue;
      text(ctx, m + ' m', sx(x), sy(footY(tr, x, 0.6)) - r.h * 0.7, Math.max(8, Math.round(r.h * 0.22)), '#1c1f25', 'center', true, 'mono');
    }
  }
  function drawMarkers(ctx, th, tr, v) {
    const gate = (name, x) => {
      const im = img(th.key + '-' + name), T = tex(th.key + '-' + name);
      if (!im || !T) return false;
      const s = k / T.ppm, w = im.width * s, h = im.height * s;
      ctx.drawImage(im, sx(x) - w / 2, sy(tr.groundY(x)) - h + 0.04 * k, w, h);
      return true;
    };
    if (v.x0 < 6) gate('start', 2.4);
    const fx0 = tr.finishX, gy = tr.groundY(fx0);
    if (fx0 < v.x0 - 4 || fx0 > v.x1 + 4) return;
    if (gate('finish', fx0)) return;
    // 朴素：一根杆子一面黑白格旗
    ctx.strokeStyle = '#dfe3e8'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(sx(fx0), sy(gy)); ctx.lineTo(sx(fx0), sy(gy + 3.2)); ctx.stroke();
    const cs = 0.35;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#141518' : '#f2f4f7';
      ctx.fillRect(sx(fx0 + c * cs), sy(gy + 3.2 - r * cs), cs * k + 0.5, cs * k + 0.5);
    }
  }
  function drawPickups(ctx, tr, v) {
    for (const p of tr.pickups) {
      if (p.taken || p.x < v.x0 - 2 || p.x > v.x1 + 2) continue;
      const bob = Math.sin(t * 3 + p.x) * 0.1, x = sx(p.x), y = sy(p.y + bob), im = img('box-' + p.item), T = tex('box-' + p.item);
      const pool = tr.poolAt(p.x), base = pool ? pool.level : tr.groundY(p.x), gy = sy(base);
      // 地上（水面上）的影子：箱子越高越淡
      ctx.fillStyle = 'rgba(0,0,0,' + Math.max(0.05, 0.3 - 0.08 * (p.y + bob - base - 1.4)).toFixed(3) + ')';
      ctx.beginPath(); ctx.ellipse(x, gy + 1, 0.45 * k, 0.07 * k, 0, 0, Math.PI * 2); ctx.fill();
      if (im && T) { const s = im.width * k / T.ppm; ctx.drawImage(im, x - s / 2, y - s / 2, s, s); continue; }
      const size = 1.1 * k;
      roundRect(ctx, x - size / 2, y - size / 2, size, size, 3);
      ctx.fillStyle = '#2a313c'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = HAZARD[0]; ctx.stroke();
      text(ctx, ITEMS[p.item].icon, x, y + 1, size * 0.5, HAZARD[0], 'center', true);
    }
  }
  // 关卡机关：session.props（数组，或者每帧给数组的函数），每个 { type, x, y, angle, polys, meta }，画法在 props-view.js
  function propsOf(session) {
    const p = session.props != null ? session.props : session.phys && session.phys.props;
    return typeof p === 'function' ? p() : p || null;
  }
  function drawProps(ctx, th, props, v) {
    const pc = { sx, sy, k, t, theme: th.key, concrete };
    for (const p of props) if (p.x > v.x0 - 8 && p.x < v.x1 + 8) drawProp(ctx, p, pc);
  }

  // ---------- 尺寸标注 ----------
  // 工程图样式的白色细线：标在障碍旁边的混凝土里（坑宽标在坑底下面，坑深、水深标在右边，台阶高标在台阶块上），不会压到车
  function drawDims(ctx, th, tr, v, carX) {
    ctx.save();
    ctx.lineWidth = 1;
    const col = th.dim, fs = Math.max(10, Math.round(0.32 * k0)), tick = 3;
    const label = (s, x, y, align) => {
      text(ctx, s, x + 1, y + 1, fs, 'rgba(0,0,0,0.6)', align, true, 'mono');
      text(ctx, s, x, y, fs, col, align, true, 'mono');
    };
    // 竖的尺寸线：x 处从 ya 到 yb（世界），两端短横线，数字在 side 那边
    const vdim = (x, ya, yb, s, side) => {
      const X = Math.round(sx(x)) + 0.5, A = sy(ya), B = sy(yb);
      ctx.beginPath();
      ctx.moveTo(X, A); ctx.lineTo(X, B);
      ctx.moveTo(X - tick, A); ctx.lineTo(X + tick, A); ctx.moveTo(X - tick, B); ctx.lineTo(X + tick, B);
      ctx.stroke();
      label(s, X + side * 5, (A + B) / 2, side > 0 ? 'left' : 'right');
    };
    // 横的尺寸线：数字在线下面居中
    const hdim = (xa, xb, y, s) => {
      const Y = Math.round(sy(y)) + 0.5, A = sx(xa), B = sx(xb);
      ctx.beginPath();
      ctx.moveTo(A, Y); ctx.lineTo(B, Y);
      ctx.moveTo(A, Y - tick); ctx.lineTo(A, Y + tick); ctx.moveTo(B, Y - tick); ctx.lineTo(B, Y + tick);
      ctx.stroke();
      label(s, (A + B) / 2, Y + fs * 0.75, 'center');
    };
    // 引出线：从被标的边引到尺寸线
    const ext = (xa, ya, xb, yb) => { ctx.moveTo(Math.round(sx(xa)) + 0.5, Math.round(sy(ya)) + 0.5); ctx.lineTo(Math.round(sx(xb)) + 0.5, Math.round(sy(yb)) + 0.5); };
    for (const f of tr.features) {
      if (f.type !== 'pit' && f.type !== 'steps' && f.type !== 'water') continue;
      if (f.x1 < carX - 3 || f.x0 > carX + 9 || f.x1 < v.x0 || f.x0 > v.x1) continue;
      const fp = featPts(tr, f);
      // 远处的淡进来、车开过去了淡出
      const a = Math.min(1, (carX + 9 - f.x0) / 2, (f.x1 - carX + 3) / 2);
      if (a <= 0) continue;
      ctx.strokeStyle = col;
      if (f.type === 'pit') {
        const y0 = fp[0][1], low = Math.min(...fp.map(p => p[1])), yd = low - 0.35;
        ctx.globalAlpha = a * 0.55;
        ctx.beginPath(); ext(f.x0, y0 - 0.06, f.x0, yd - 0.12); ext(f.x1, y0 - 0.06, f.x1, yd - 0.12); ext(fp[fp.length - 2][0] + 0.06, low, f.x1 + 0.6, low); ctx.stroke();
        ctx.globalAlpha = a;
        hdim(f.x0, f.x1, yd, meters(f.x1 - f.x0));
        vdim(f.x1 + 0.45, y0, low, meters(y0 - low), 1);
      } else if (f.type === 'steps') {
        const y0 = fp[0][1], h = fp[1][1] - y0;
        ctx.globalAlpha = a;
        vdim(fp[1][0] + 0.35, y0, y0 + h, meters(h), 1);
      } else {
        const pool = tr.pools.find(p => p.x0 === f.x0);
        if (!pool) continue;
        const xr = f.x1 + 0.45, xb = fp[2][0];
        ctx.globalAlpha = a * 0.55;
        ctx.beginPath(); ext(pool.poly[3][0] + 0.06, pool.level, xr + 0.15, pool.level); ext(xb + 0.06, pool.bottom, xr + 0.15, pool.bottom); ctx.stroke();
        ctx.globalAlpha = a;
        vdim(xr, pool.level, pool.bottom, meters(pool.level - pool.bottom), 1);
      }
    }
    ctx.restore();
  }

  // ---------- 车、球、技能 ----------
  // 零件是白色工程原型（draw.js 的 drawCar、material.js）：光固定在左上，阴影落在右下
  const WHITE = '#F2F4F7', YELLOW = '#F2C230';
  const L2S = (b, lx, ly) => {   // 刚体局部（米，y 向上）→ 屏幕
    const p = b.getPosition(), a = b.getAngle(), c = Math.cos(a), s = Math.sin(a);
    return [sx(p.x + lx * c - ly * s), sy(p.y + lx * s + ly * c)];
  };

  // 整车：技能效果（在车后面）→ 阴影、连接件、后轮、车身、前轮、轮毂盖 → 套着的球 → 技能标签（车里接到的水是粒子，和池水一起画）
  function drawPart(ctx, session) {
    const car = session.phys.car;
    const pose = part => { const b = part.body, p = b.getPosition(); return { shape: part.shape, x: sx(p.x), y: sy(p.y), angle: b.getAngle(), s: part.scale }; };
    drawSkill(ctx, car, session);
    drawCar(ctx, k, { rear: pose(car.rear), body: pose(car.body), front: pose(car.front) }, null);
    if (car.ball) drawBall(ctx, car.ball);
    drawSkillTag(ctx, car);
  }

  // 透明聚碳酸酯滚球：几乎透明的壳（边上厚、泛一点青灰），细描边，左上一道高光（不跟着转），
  // 一圈斜着看的接缝和一排通气孔跟着球转，看得出在滚。画在车上面，车透出来
  function drawBall(ctx, ball) {
    const p = ball.body.getPosition(), a = ball.body.getAngle(), r = ball.R * k;
    ctx.save();
    ctx.translate(sx(p.x), sy(p.y));
    const key = 'ball:' + Math.round(r);
    if (!cache[key]) {
      const g = ctx.createRadialGradient(-r * 0.18, -r * 0.22, r * 0.15, 0, 0, r);
      g.addColorStop(0, 'rgba(210,230,240,0.02)'); g.addColorStop(0.72, 'rgba(200,222,236,0.07)');
      g.addColorStop(0.93, 'rgba(190,216,232,0.2)'); g.addColorStop(1, 'rgba(225,240,250,0.32)');
      cache[key] = g;
    }
    ctx.fillStyle = cache[key];
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    // 背光的右下，壳看起来厚一点
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, 0.09 * k); ctx.strokeStyle = 'rgba(16,26,38,0.2)';
    ctx.beginPath(); ctx.arc(0, 0, r - ctx.lineWidth / 2, -0.15, Math.PI * 0.72); ctx.stroke();
    ctx.lineWidth = Math.max(1, 0.028 * k); ctx.strokeStyle = 'rgba(236,244,250,0.62)';
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
    // 接缝：一圈赤道斜着看是个扁椭圆，跟着球转；通气孔排在接缝上
    ctx.save(); ctx.rotate(-a); ctx.scale(1, 0.3);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.985, 0, Math.PI * 2);
    ctx.restore();
    ctx.lineWidth = Math.max(1, 0.022 * k); ctx.strokeStyle = 'rgba(236,244,250,0.3)'; ctx.stroke();
    ctx.beginPath();
    const ca = Math.cos(-a), sa = Math.sin(-a), hr = Math.max(1, 0.045 * k);
    for (let i = 0; i < 10; i++) {
      const t = (i + 0.5) / 10 * Math.PI * 2, ex = Math.cos(t) * r * 0.86, ey = Math.sin(t) * r * 0.86 * 0.3;
      if (Math.sin(t) < 0) continue;   // 只画朝着我们的半圈
      const X = ex * ca - ey * sa, Y = ex * sa + ey * ca;
      ctx.moveTo(X + hr, Y); ctx.arc(X, Y, hr, 0, Math.PI * 2);
    }
    ctx.strokeStyle = 'rgba(236,244,250,0.38)'; ctx.stroke();
    // 高光：左上一道弧 + 一小段；右下一道很淡的反光
    ctx.lineWidth = Math.max(2, 0.075 * k); ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.88, Math.PI * 1.1, Math.PI * 1.36); ctx.stroke();
    ctx.lineWidth = Math.max(1.5, 0.04 * k); ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.88, Math.PI * 1.42, Math.PI * 1.47); ctx.stroke();
    ctx.lineWidth = Math.max(1, 0.03 * k); ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.9, Math.PI * 0.12, Math.PI * 0.32); ctx.stroke();
    ctx.restore();
  }

  // 技能效果：试车场里的实验装置，克制，不卡通。画在车后面（车盖住装置的根部）
  //   冲刺：车尾一个喷口往后喷（白热的芯 + 安全黄的焰，带点闪），车后几道很淡的气流线
  //   飞行：车身底下两个升力喷口往下喷冷气（淡青白）
  //   弹跳：车身底下弹出一根黄色螺旋弹簧，脚下一块钢底板，弹完收回
  //   浮舟：泡在水里时车尾冒气泡，水面上拖两道白色尾迹
  //   稳重：车身上方三道往下压的白色折线（下压力，方向跟着重力，不跟着车转）
  //   变大：前轮旁边一条白色尺寸线，标出轮子直径
  const HALO = 'rgba(10,14,20,0.3)';   // 白色标注线下面垫的深色描边：背景亮的时候也看得清
  function drawSkill(ctx, car, session) {
    const e = car.effect;
    if (!e || e.kind === 'ball') return;
    const part = car.body, b = part.body, sh = part.shape, s = part.scale || 1, bb = sh.bbox;
    const p = b.getPosition(), u = 1 - e.t / e.total, fade = Math.min(1, e.t / 0.3, (e.total - e.t) / 0.15 + 0.2);
    const lw = px => px / k;   // 车身局部坐标里的线宽
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, fade));
    const local = () => { const a = b.getAngle(); ctx.translate(sx(p.x), sy(p.y)); ctx.rotate(-a); ctx.scale(k, -k); };
    const nozzle = (x, y, ang, r) => {   // 一个钢喷口（车身局部，朝 ang 方向）
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      ctx.fillStyle = '#5B6169';
      ctx.beginPath(); ctx.moveTo(-0.05, -r * 0.7); ctx.lineTo(0.16, -r); ctx.lineTo(0.16, r); ctx.lineTo(-0.05, r * 0.7); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9AA1AA'; ctx.fillRect(0.12, -r, 0.04, r * 2);
      ctx.restore();
    };
    const plume = (x, y, ang, len, r, core, edge) => {   // 一束喷流：从 (x, y) 朝 ang 方向，长 len，根部半宽 r
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      const g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, edge[0]); g.addColorStop(0.45, edge[1]); g.addColorStop(1, edge[2]);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, r); ctx.quadraticCurveTo(len * 0.45, r * 1.25, len, 0); ctx.quadraticCurveTo(len * 0.45, -r * 1.25, 0, -r); ctx.closePath(); ctx.fill();
      ctx.fillStyle = core;
      ctx.beginPath(); ctx.moveTo(0, r * 0.5); ctx.quadraticCurveTo(len * 0.2, r * 0.55, len * 0.42, 0); ctx.quadraticCurveTo(len * 0.2, -r * 0.55, 0, -r * 0.5); ctx.closePath(); ctx.fill();
      ctx.restore();
    };
    if (e.kind === 'dash') {
      ctx.save(); local();
      const x0 = bb.x0 * s + 0.05, y0 = sh.axleY * s + 0.32, len = 1.05 + 0.16 * Math.sin(t * 47) + 0.1 * Math.sin(t * 83 + 1);
      plume(x0 - 0.16, y0, Math.PI, len, 0.13, 'rgba(255,250,236,0.95)', ['rgba(255,236,170,0.95)', 'rgba(242,194,48,0.6)', 'rgba(242,140,48,0)']);
      nozzle(x0, y0, Math.PI, 0.13);
      ctx.restore();
      // 气流线（世界水平方向）
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const yy = sy(p.y) + (i - 1.5) * 0.42 * k, ph = (t * 3.1 + i * 0.37) % 1, x1 = sx(p.x) - (1.9 + ph * 1.2) * k;
        ctx.moveTo(x1, yy); ctx.lineTo(x1 - (0.6 + 0.5 * ((i * 0.61) % 1)) * k, yy);
      }
      ctx.strokeStyle = 'rgba(10,14,20,0.12)'; ctx.lineWidth = 3; ctx.stroke();
      ctx.strokeStyle = 'rgba(242,244,247,0.45)'; ctx.lineWidth = 1.2; ctx.stroke();
    } else if (e.kind === 'fly') {
      ctx.save(); local();
      const hw = Math.min(0.62, (bb.x1 - bb.x0) * s * 0.28), y0 = bb.y0 * s + sh.th * s;
      for (const xx of [-hw, hw]) {
        const len = 0.8 + 0.12 * Math.sin(t * 39 + xx * 5);
        plume(xx, y0 - 0.1, -Math.PI / 2, len, 0.11, 'rgba(240,248,255,0.85)', ['rgba(220,238,255,0.75)', 'rgba(170,205,240,0.35)', 'rgba(150,190,235,0)']);
        nozzle(xx, y0 + 0.02, -Math.PI / 2, 0.11);
      }
      ctx.restore();
    } else if (e.kind === 'jump') {
      ctx.save(); local();
      const out = Math.sin(Math.min(1, u * 2.6) * Math.PI / 2) * (u > 0.6 ? Math.max(0, 1 - (u - 0.6) / 0.4) : 1);
      const top = bb.y0 * s + sh.th * s, L = 0.2 + 1.0 * out, n = 7, w = 0.17;
      ctx.beginPath(); ctx.moveTo(0, top);
      for (let i = 1; i <= n * 2; i++) ctx.lineTo((i % 2 ? w : -w) * (i === n * 2 ? 0 : 1), top - L * i / (n * 2));
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = '#2A2D33'; ctx.lineWidth = 0.085; ctx.stroke();
      ctx.strokeStyle = YELLOW; ctx.lineWidth = 0.05; ctx.stroke();
      ctx.fillStyle = '#5B6169'; ctx.fillRect(-0.3, top - L - 0.07, 0.6, 0.07);
      ctx.fillStyle = '#9AA1AA'; ctx.fillRect(-0.3, top - L - 0.012, 0.6, 0.012);
      ctx.restore();
    } else if (e.kind === 'float' && car.submerged > 0) {
      const pool = session.terrain.poolAt(p.x);
      // 气泡：车尾水下，往后上方飘（只画在水面以下）
      ctx.save();
      if (pool) { ctx.beginPath(); ctx.rect(sx(pool.x0), sy(pool.level), sx(pool.x1) - sx(pool.x0), sy(pool.bottom) - sy(pool.level) + k); ctx.clip(); }
      local();
      ctx.strokeStyle = 'rgba(230,245,250,0.7)'; ctx.lineWidth = lw(1.2);
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const ph = (t * 1.4 + i / 7) % 1, r = 0.035 + 0.035 * ((i * 0.37) % 1);
        const x = bb.x0 * s - 0.1 - ph * 1.1, y = sh.axleY * s + 0.1 + ph * 0.5 + 0.08 * Math.sin(t * 6 + i);
        ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.stroke();
      ctx.restore();
      if (pool) {
        // 尾迹：从车尾往后拖，不拖出水面以外
        const xr = Math.max(pool.x0, Math.min(pool.x1, p.x + bb.x0 * s)), X = sx(xr), Y = sy(pool.level);
        ctx.strokeStyle = 'rgba(242,248,250,0.55)'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
        ctx.beginPath();
        for (const [dy, l] of [[-0.05, 2.4], [0.09, 1.6]]) {
          const ll = Math.min(l, xr - pool.x0);
          if (ll > 0.1) { ctx.moveTo(X, Y + dy * k); ctx.lineTo(X - ll * k, Y + dy * k * (1 + 1.2 * ll / l)); }
        }
        ctx.stroke();
      }
    } else if (e.kind === 'steady') {
      const top = Math.min(...[bb.x0, bb.x1].map(x => L2S(b, x * s, bb.y1 * s)[1])) - 0.35 * k;
      const lwS = Math.max(1.5, 0.05 * k);
      ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
      for (let i = 0; i < 3; i++) {
        const ph = (t * 1.2 + i * 0.33) % 1, X = sx(p.x) + (i - 1) * 0.9 * k, Y = top - (0.5 - ph * 0.4) * k, w = 0.2 * k;
        ctx.globalAlpha = Math.max(0, Math.min(1, fade)) * 0.8 * Math.sin(ph * Math.PI);
        ctx.beginPath(); ctx.moveTo(X - w, Y - w * 0.7); ctx.lineTo(X, Y); ctx.lineTo(X + w, Y - w * 0.7);
        ctx.strokeStyle = HALO; ctx.lineWidth = lwS + 2; ctx.stroke();
        ctx.strokeStyle = WHITE; ctx.lineWidth = lwS; ctx.stroke();
      }
    } else if (e.kind === 'grow') {
      const f = car.front, fp = f.body.getPosition(), R = C.WHEEL_RADIUS * (f.scale || 1);
      const X = sx(fp.x + R + 0.35), y0 = sy(fp.y + R), y1 = sy(fp.y - R), tk = 0.12 * k;
      ctx.beginPath();
      ctx.moveTo(X, y0); ctx.lineTo(X, y1);
      ctx.moveTo(X - tk, y0); ctx.lineTo(sx(fp.x + 0.15), y0); ctx.moveTo(X - tk, y1); ctx.lineTo(sx(fp.x + 0.15), y1);
      ctx.strokeStyle = HALO; ctx.lineWidth = 3; ctx.stroke();
      ctx.strokeStyle = 'rgba(242,244,247,0.9)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(X, y0); ctx.lineTo(X - 3, y0 + 7); ctx.lineTo(X + 3, y0 + 7); ctx.closePath();
      ctx.moveTo(X, y1); ctx.lineTo(X - 3, y1 - 7); ctx.lineTo(X + 3, y1 - 7); ctx.closePath();
      ctx.fillStyle = 'rgba(242,244,247,0.9)'; ctx.fill();
      ctx.shadowColor = 'rgba(10,14,20,0.75)'; ctx.shadowBlur = 3;
      text(ctx, 'Ø ' + (R * 2).toFixed(1) + ' m', X + 6, (y0 + y1) / 2, 11, 'rgba(242,244,247,0.95)', 'left', true);
      ctx.shadowColor = 'rgba(0,0,0,0)'; ctx.shadowBlur = 0;
    }
    ctx.restore();
  }
  // 技能标签：车上方，技能名（安全黄）+ 剩余时间条，烟熏玻璃底
  function drawSkillTag(ctx, car) {
    const e = car.effect;
    if (!e || e.kind === 'ball') return;
    const sk = SKILLS[e.kind];
    if (!sk) return;
    const p = car.body.body.getPosition(), x = sx(p.x), y = sy(p.y) - 2.3 * k;
    ctx.save();
    ctx.font = font(12, true);
    const w = Math.max(44, ctx.measureText(sk.name).width + 18), h = 22;
    roundRect(ctx, x - w / 2, y - h / 2, w, h, 5);
    ctx.fillStyle = 'rgba(18,24,36,0.72)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)'; ctx.lineWidth = 1; ctx.stroke();
    text(ctx, sk.name, x, y - 1.5, 12, YELLOW, 'center', true);
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x - w / 2 + 6, y + h / 2 - 4, w - 12, 1.5);
    ctx.fillStyle = YELLOW; ctx.fillRect(x - w / 2 + 6, y + h / 2 - 4, (w - 12) * Math.max(0, e.t / e.total), 1.5);
    ctx.restore();
  }

  // ---------- 水、雨 ----------
  // 池底沉积物：铺满池宽，底边贴池底，裁在水体多边形里（两头顺着岸坡收掉）；画在车后面
  function drawSediment(ctx, tr, v) {
    const im = img('sediment'), T = tex('sediment');
    if (!im || !T) return;
    for (const p of tr.pools) {
      if (p.x1 < v.x0 || p.x0 > v.x1) continue;
      ctx.save();
      ctx.beginPath(); p.poly.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.closePath(); ctx.clip();
      const s = k / (PPM * T.res), w = im.width * s, h = im.height * s, Y = sy(p.bottom) - h + 0.03 * k;
      const X0 = Math.max(sx(p.x0), rect.x - w), X1 = Math.min(sx(p.x1), rect.x + rect.w + w);
      const ph = ((sx(0) % w) + w) % w;
      for (let x = X0 - ((X0 - ph) % w + w) % w; x < X1; x += w) ctx.drawImage(im, x, Y, w, h);
      ctx.restore();
    }
  }
  // 水池格栅：车开在格栅上，水能从格栅底下的水道流过去（见 js/core/terrain.ts）
  function drawGrates(ctx, tr, v) {
    ctx.save();
    ctx.strokeStyle = 'rgba(62,66,70,0.95)'; ctx.lineWidth = Math.max(1.5, C.GRATE_TH * k); ctx.lineCap = 'butt';
    ctx.beginPath();
    for (const p of tr.pools) {
      if (p.x1 < v.x0 || p.x0 > v.x1 || !p.grate) continue;
      for (const [x0, y0, x1, y1] of p.grate) {
        if (x1 < v.x0 || x0 > v.x1) continue;
        const l = Math.hypot(x1 - x0, y1 - y0) || 1, ox = (y1 - y0) / l * C.GRATE_TH / 2, oy = -(x1 - x0) / l * C.GRATE_TH / 2;
        ctx.moveTo(sx(x0 + ox), sy(y0 + oy)); ctx.lineTo(sx(x1 + ox), sy(y1 + oy));
      }
    }
    ctx.stroke();
    ctx.restore();
  }
  function drawWater(ctx, th, tr, v, now) {
    const wt = th.water, cim = img('caustics'), CT = tex('caustics');
    for (const p of tr.pools) {
      if (p.x1 < v.x0 || p.x0 > v.x1) continue;
      const key = 'w:' + (th.key || '') + ':' + p.x0;
      if (!cache[key]) {
        const g = ctx.createLinearGradient(0, 0, 0, p.bottom - p.level);
        g.addColorStop(0, wt.top); g.addColorStop(0.55, wt.bottom.replace(/[\d.]+\)$/, m => (parseFloat(m) * 0.82).toFixed(2) + ')')); g.addColorStop(1, wt.bottom);
        cache[key] = g;
      }
      // 水体：在池子自己的坐标里画（米，y 向上），渐变只建一次
      ctx.save();
      ctx.translate(sx(p.x0), sy(p.level));
      ctx.scale(k, -k);
      ctx.beginPath();
      p.poly.forEach(([x, y], i) => (i ? ctx.lineTo(x - p.x0, y - p.level) : ctx.moveTo(x - p.x0, y - p.level)));
      ctx.closePath();
      ctx.fillStyle = cache[key];
      ctx.fill();
      ctx.restore();
      const x0 = sx(p.poly[0][0]), x1 = sx(p.poly[3][0]), y0 = sy(p.level);
      // 水面下的光纹（慢慢往右流），裁在水里
      if (cim && CT) {
        ctx.save();
        ctx.beginPath(); p.poly.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.closePath(); ctx.clip();
        ctx.globalAlpha = 0.35;
        const s = k / (PPM * CT.res), w = cim.width * s, h = cim.height * s;
        const ph = ((now * 8 + sx(0)) % w + w) % w;
        const xa = Math.max(x0, rect.x - w);
        for (let x = xa - ((xa - ph) % w + w) % w; x < Math.min(x1, rect.x + rect.w); x += w) ctx.drawImage(cim, x, y0, w, h);
        ctx.restore();
      }
      // 水面：一道亮线（微微起伏），下面一道淡的
      ctx.beginPath();
      const xs = Math.max(p.poly[0][0], v.x0 - 0.5), xe = Math.min(p.poly[3][0], v.x1 + 0.5);
      for (let x = xs; x <= xe + 1e-6; x += 0.25) {
        const xx = Math.min(x, xe), y = p.level + Math.sin(xx * 2.3 + now * 3) * 0.03;
        x === xs ? ctx.moveTo(sx(xx), sy(y)) : ctx.lineTo(sx(xx), sy(y));
      }
      ctx.strokeStyle = wt.line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.save(); ctx.translate(0, 3); ctx.globalAlpha = 0.25; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
      // 水面上的几点反光，跟着波浪闪
      ctx.fillStyle = wt.glint;
      for (let c = Math.ceil(xs / 1.7); c * 1.7 < xe; c++) {
        const x = c * 1.7 + hash(c, 5, 1) * 0.8, a = Math.sin(now * 2.2 + c * 1.9);
        if (a < 0.2) continue;
        ctx.globalAlpha = a;
        const L = (0.25 + 0.35 * hash(c, 5, 2)) * k;
        ctx.fillRect(sx(x) - L / 2, sy(p.level + Math.sin(x * 2.3 + now * 3) * 0.03) + 1, L, 1.5);
      }
      ctx.globalAlpha = 1;
    }
  }
  // 粒子水：session.fluid（或者 session.phys.fluid），{ pos, count, radius, vel } 或者每帧给它的函数；画法在 water-view.js
  function fluidOf(session) {
    const f = session.fluid != null ? session.fluid : session.phys && session.phys.fluid;
    return typeof f === 'function' ? f() : f || null;
  }
  function drawFluid(ctx, th, tr, v, fl) {
    const T = tex('caustics');
    waterView.drawWater(ctx, { sx, sy, k }, fl.pos, fl.count, fl.radius, {
      rect, theme: th.key, vel: fl.vel, time: t, createCanvas: offscreen,
      caustics: T ? img('caustics') : null, causticsRes: T ? T.res : 1,
      clip: c => clipAir(c, tr, v),
    });
  }
  // 裁剪到地面线以上：粒子画成的圆比粒子大，不裁会渗进池壁和地里
  function clipAir(ctx, tr, v) {
    const pts = tr.points, top = rect.y - 10;
    let i0 = 0;
    while (i0 < pts.length - 1 && pts[i0 + 1][0] < v.x0 - 2) i0++;
    ctx.beginPath();
    ctx.moveTo(sx(pts[i0][0]), top);
    let i = i0;
    for (; i < pts.length; i++) { ctx.lineTo(sx(pts[i][0]), sy(pts[i][1])); if (pts[i][0] > v.x1 + 2) break; }
    ctx.lineTo(sx(pts[Math.min(i, pts.length - 1)][0]), top);
    ctx.closePath();
    ctx.clip();
  }
  // 雨丝和溅起的水：雨丝只画在喷淋龙门架的喷嘴口下面
  function drawRain(ctx, th, session, tr, v) {
    const r = session.rain;
    if (!r || (!r.drops.length && !r.splashes.length)) return;
    ctx.save();
    ctx.beginPath();
    for (const z of tr.rains) {
      if (z.x1 < v.x0 - 4 || z.x0 > v.x1 + 4) continue;
      const g = gantryOf(tr, z), top = sy(g.nozzle);
      ctx.rect(sx(z.x0 - 0.6), top, (z.x1 - z.x0 + 1.2) * k, rect.y + rect.h - top);
    }
    ctx.clip();
    ctx.strokeStyle = th.rain; ctx.lineWidth = 1;
    ctx.beginPath();
    for (const d of r.drops) {
      ctx.moveTo(sx(d.x), sy(d.y));
      ctx.lineTo(sx(d.x - r.vx * 0.03), sy(d.y + 0.35));
    }
    ctx.stroke();
    ctx.restore();
    // 溅起的水：落点一道短亮线，两颗水珠先上后落
    ctx.fillStyle = th.splash;
    for (const sp of r.splashes) {
      const u = sp.t * 4, X = sx(sp.x), Y = sy(sp.y);
      if (u < 0.5) ctx.fillRect(X - 3 * (1 - u), Y - 0.5, 6 * (1 - u), 1);
      ctx.fillRect(X - 2 - u * 6, Y - 1 - u * 5 + u * u * 6, 1.5, 1.5);
      ctx.fillRect(X + 1 + u * 6, Y - 1 - u * 6 + u * u * 7, 1.5, 1.5);
    }
  }

  function draw(ctx, session) {
    const tr = session.terrain, car = session.phys.car, T = themeOf(session), th = T.a;
    const v = view();
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();

    drawBackdrop(ctx, th, 1);
    if (T.b) drawBackdrop(ctx, T.b, T.w);
    drawGround(ctx, th, T.b, T.w, tr, v);
    drawGantries(ctx, th, tr, v);
    drawDeco(ctx, th, tr, v);
    drawMarkers(ctx, th, tr, v);
    drawPickups(ctx, tr, v);
    const props = propsOf(session), fluid = fluidOf(session);
    if (props) drawProps(ctx, th, props, v);
    drawSediment(ctx, tr, v);
    drawGrates(ctx, tr, v);
    drawDims(ctx, th, tr, v, car.body.body.getPosition().x);
    drawFx(ctx, false);

    // 车：技能效果、整车、套着的球、技能标签
    drawPart(ctx, session);

    // 水盖在车上面：有粒子水就画粒子（水池、雨、水炮的水柱、车接的水都在里面），没有就画多边形的水池和雨丝
    if (fluid) drawFluid(ctx, th, tr, v, fluid);
    else drawWater(ctx, th, tr, v, session.time);
    drawFx(ctx, true);
    if (!fluid) drawRain(ctx, th, session, tr, v);
    const dim = img('drop');
    for (const d of drips) {
      ctx.globalAlpha = Math.max(0, 1 - d.t / 1.2);
      if (dim) ctx.drawImage(dim, sx(d.x) - 2, sy(d.y) - 4, 4, 8);
      else { ctx.fillStyle = 'rgba(200,226,240,0.85)'; ctx.fillRect(sx(d.x) - 1.5, sy(d.y) - 1.5, 3, 3); }
    }
    ctx.globalAlpha = 1;
    for (const f of puffs) {
      ctx.globalAlpha = Math.max(0, 1 - f.t * 2);
      ctx.strokeStyle = f.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), (0.3 + f.t * 3) * k, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 第四章：远处偶尔一道闪电，全画面闪一下
    if (th.flash && session.state === 'play') {
      if (t > flashNext) { flash = th.flash.dur; flashNext = t + th.flash.every[0] + Math.random() * (th.flash.every[1] - th.flash.every[0]); }
      if (flash > 0) { ctx.fillStyle = th.flash.color; ctx.fillRect(rect.x, rect.y, rect.w, rect.h); }
    }
    // 慢放时整个画面蒙一层
    if (session.swap) { ctx.fillStyle = 'rgba(40,50,70,0.12)'; ctx.fillRect(rect.x, rect.y, rect.w, rect.h); }
    ctx.restore();
  }

  return { update, draw, view, sx, sy, cam, puff };
}

module.exports = { createWorldView };
