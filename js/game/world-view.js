// 画游戏世界：天空、远景（每章一套水墨山水，多层视差、雾带）、地面（纹理、淡墨晕、毛笔墨线）、装饰、
// 起点石碑、终点牌坊、道具匣、车、球、技能效果、水、雨。
// 贴图和摆放规则来自 assets/world/（tools/assets/world.js 生成，说明见 assets/world/README.md 和 world.json）。
// 这一版只是把素材接上、让截图看得到效果；游戏要换到 Cocos，那边按 world.json 和 README.md 重做。
// 没有贴图（G 没给、或者图没载入）时也能画，只是朴素：纯色远山、纯色地面。
const { COLOR, text, drawShape, roundRect } = require('./draw.js');
const { SKILLS, ITEMS } = require('../core/skills.js');
// 画车（白色工程原型，见 material.js）
const { drawCar, font } = require('./draw.js');
const C = require('../core/config.js');

let MAN = null;
try { MAN = require('../../assets/world/world.json'); } catch (e) { MAN = null; }

// 没有清单时的朴素主题
const PLAIN = {
  sky: [[0, '#ebe3cf'], [1, '#f4eddc']], fog: '#f2ecdc', sun: { x: 0.78, y: -150, r: 17, alpha: 0.8 },
  ground: { fill: COLOR.ground, tex: 0, wash: 'rgba(60,60,60,1)', line: COLOR.groundLine, moss: COLOR.ink },
  water: { top: 'rgba(120,160,180,0.45)', bottom: 'rgba(60,100,130,0.6)', line: 'rgba(250,250,244,0.8)' },
  deco: [], density: 0, seed: 1,
};
const hash = (i, s, n) => { const v = Math.sin(i * 127.1 + s * 311.7 + n * 74.7) * 43758.5453; return v - Math.floor(v); };
const rgba = (hex, a) => 'rgba(' + parseInt(hex.slice(1, 3), 16) + ',' + parseInt(hex.slice(3, 5), 16) + ',' + parseInt(hex.slice(5, 7), 16) + ',' + a + ')';

// G 可选：给了才能取贴图（G.assets.img）
function createWorldView(G) {
  const cam = { x: 0, y: 0, ready: false };
  const drips = [];   // 车身洒出的水
  const puffs = [];   // 捡道具、起跳时的小圆圈
  let k = 40, k0 = 40, rect = { x: 0, y: 0, w: 1, h: 1 }, t = 0, zoom = 1, look = 0;
  const cache = {};   // 渐变、图案，按键缓存

  const img = name => (G && G.assets ? G.assets.img('world/' + name) : null);
  const sx = x => rect.x + rect.w * 0.34 + (x - cam.x) * k;
  const sy = y => rect.y + rect.h * 0.62 - (y - cam.y) * k;
  const horizon = () => rect.y + rect.h * 0.62;

  function themeOf(session) {
    const def = session.def;
    if (!MAN) return PLAIN;
    let key;
    if (def.chapter != null) key = MAN.chapterTheme[def.chapter] || 'c1';
    else key = MAN.endless.cycle[Math.floor(Math.max(0, cam.x) / MAN.endless.every) % MAN.endless.cycle.length];
    const th = MAN.themes[key];
    th.key = key;
    return th;
  }

  function update(session, dt, r) {
    rect = r;
    t += dt;
    const car = session.phys.car;
    const body = car.ball ? car.ball.body : car.body.body, b = body.getPosition(), v = body.getLinearVelocity();
    // 镜头：按速度往前多看一点，套球时拉远一点
    look += (Math.max(-0.6, Math.min(1.8, v.x * 0.28)) - look) * Math.min(1, dt * 1.5);
    zoom += ((car.ball ? 0.82 : 1) - zoom) * Math.min(1, dt * 2);
    k0 = r.w / 10; k = k0 * zoom;
    if (!cam.ready) { cam.x = b.x; cam.y = b.y; cam.ready = true; }
    cam.x += (b.x + look - cam.x) * Math.min(1, dt * 6);
    cam.y += (b.y - cam.y) * Math.min(1, dt * 3);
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

  // ---------- 远景 ----------
  function drawSky(ctx, th) {
    const key = 'sky:' + (th.key || '') + ':' + rect.h;
    if (!cache[key]) {
      const g = ctx.createLinearGradient(0, rect.y, 0, horizon());
      for (const [p, c] of th.sky) g.addColorStop(p, c);
      cache[key] = g;
    }
    ctx.fillStyle = cache[key];
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }
  function drawSun(ctx, th) {
    const s = th.sun, x = rect.x + rect.w * s.x - cam.x * k0 * 0.02, y = horizon() + s.y + cam.y * k0 * 0.03;
    const im = img('sun');
    ctx.globalAlpha = s.alpha;
    if (im) ctx.drawImage(im, x - s.r, y - s.r, s.r * 2, s.r * 2);
    else { ctx.fillStyle = 'rgb(196,62,48)'; ctx.beginPath(); ctx.arc(x, y, s.r, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
  }
  function drawBirds(ctx, th) {
    const im = img('bird');
    if (!im || !th.birds) return;
    for (let i = 0; i < th.birds; i++) {
      const span = rect.w + 80, x = rect.x + span - ((t * (9 + i * 3) + i * 137 + cam.x * k0 * 0.05) % span) - 40;
      const y = horizon() - 175 + i * 14 + Math.sin(t * 0.8 + i) * 4;
      const f = Math.floor(t * 4 + i) % 2;
      ctx.drawImage(im, f * 40, 0, 40, 24, x, y, 20 - i * 3, 12 - i * 2);
    }
  }
  // 一层横向平铺的远景；返回层底边的屏幕 y
  function drawLayer(ctx, name, L, alpha, drift) {
    const im = img(name);
    const bottom = horizon() + L.bottom + cam.y * k0 * L.parallaxY;
    if (!im) return bottom;
    const w = im.width * L.scale, h = im.height * L.scale;
    let x0 = -(cam.x * k0 * L.parallaxX) + (drift || 0) * t;
    x0 = ((x0 % w) + w) % w - w;
    if (alpha != null) ctx.globalAlpha = alpha;
    for (let x = x0; x < rect.w; x += w) ctx.drawImage(im, rect.x + x, bottom - h, w, h);
    ctx.globalAlpha = 1;
    return bottom;
  }
  function fogBelow(ctx, th, y, a) {
    if (y >= rect.y + rect.h) return;
    ctx.fillStyle = rgba(th.fog, a);
    ctx.fillRect(rect.x, y - 0.5, rect.w, rect.y + rect.h - y + 1);
  }
  function drawBackdrop(ctx, th) {
    const LY = MAN && MAN.layout.layers, key = th.key;
    if (!LY || !img(key + '-far')) {
      // 朴素：两重纯色远山
      for (const [par, amp, base, col] of [[0.15, 1.6, 0.42, 'rgba(90,84,72,0.10)'], [0.35, 1.1, 0.55, 'rgba(90,84,72,0.16)']]) {
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(rect.x, rect.y + rect.h);
        for (let px = 0; px <= rect.w + 8; px += 8) {
          const wx = (px - rect.w * 0.34) / k0 + cam.x * par;
          const h = Math.sin(wx * 0.21) * 0.6 + Math.sin(wx * 0.07 + 1.3) * 1.0 + Math.sin(wx * 0.5) * 0.15;
          ctx.lineTo(rect.x + px, rect.y + rect.h * base - h * amp * k0);
        }
        ctx.lineTo(rect.x + rect.w, rect.y + rect.h); ctx.closePath(); ctx.fill();
      }
      return;
    }
    const F = MAN.textures;
    if (th.sun.behindFar) drawSun(ctx, th);
    fogBelow(ctx, th, drawLayer(ctx, key + '-far', LY.far), F[key + '-far'].fogBelow.alpha);
    drawLayer(ctx, 'mist', LY.mist1, LY.mist1.alpha, LY.mist1.driftX);
    fogBelow(ctx, th, drawLayer(ctx, key + '-mid', LY.mid), F[key + '-mid'].fogBelow.alpha);
    drawLayer(ctx, 'mist', LY.mist2, LY.mist2.alpha, LY.mist2.driftX);
    fogBelow(ctx, th, drawLayer(ctx, key + '-near', LY.near), F[key + '-near'].fogBelow.alpha);
  }
  // 雨区上空的乌云（第四章一直有）：每 6 米一朵
  function drawClouds(ctx, th, tr, v) {
    const im = img('cloud');
    const zones = th.clouds ? [{ x0: v.x0 - 12, x1: v.x1 + 12, all: true }] : tr.rains;
    for (const z of zones) {
      if (z.x1 < v.x0 - 8 || z.x0 > v.x1 + 8) continue;
      if (!im) { ctx.fillStyle = 'rgba(60,70,90,0.10)'; ctx.fillRect(sx(z.x0), rect.y, (z.x1 - z.x0) * k, rect.h); continue; }
      ctx.globalAlpha = z.all ? 0.5 : 0.85;
      // 比赛界面顶上的标题、进度条、计时一直画到 G.top() + 70：云的顶边放在那下面，贴图上沿本来就是淡出的
      const hud = G && G.top ? G.top() + 70 : rect.y;
      const top = Math.max(rect.y + rect.h * 0.2, hud);
      ctx.save();
      ctx.beginPath(); ctx.rect(rect.x, hud, rect.w, rect.y + rect.h - hud); ctx.clip();
      for (let i = Math.ceil((Math.max(z.x0 - 3, v.x0 - 8)) / 6); i * 6 <= Math.min(z.x1 + 3, v.x1 + 8); i++) {
        const x = sx(i * 6) + Math.sin(t * 0.3 + i) * 8, y = top + hash(i, 3, 7) * 20;
        if (i % 2) ctx.drawImage(im, x - im.width / 2, y);
        else { ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1); ctx.drawImage(im, -im.width / 2, y); ctx.restore(); }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
  }

  // ---------- 地面 ----------
  function drawGround(ctx, th, tr, v) {
    const pts = tr.points, gd = th.ground;
    let i0 = 0;
    while (i0 < pts.length - 1 && pts[i0 + 1][0] < v.x0 - 2) i0++;
    let i1 = i0;
    while (i1 < pts.length - 1 && pts[i1][0] < v.x1 + 2) i1++;
    const bottom = rect.y + rect.h + 10;
    // 图案跟着世界走：把原点挪到世界原点（对图案大小取模）
    const ox = ((sx(0) % 256) + 256) % 256, oy = ((sy(0) % 256) + 256) % 256;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.beginPath();
    ctx.moveTo(sx(pts[i0][0]) - ox, bottom - oy);
    for (let i = i0; i <= i1; i++) ctx.lineTo(sx(pts[i][0]) - ox, sy(pts[i][1]) - oy);
    ctx.lineTo(sx(pts[i1][0]) - ox, bottom - oy);
    ctx.closePath();
    ctx.fillStyle = gd.fill; ctx.fill();
    const pat = gd.tex ? pattern(ctx, 'ground') : null;
    if (pat) { ctx.globalAlpha = gd.tex; ctx.fillStyle = pat; ctx.fill(); ctx.globalAlpha = 1; }
    // 边缘下的淡墨晕：裁在地面里，沿地面线描几道宽而淡的笔
    ctx.clip();
    ctx.beginPath();
    for (let i = i0; i <= i1; i++) (i === i0 ? ctx.moveTo : ctx.lineTo).call(ctx, sx(pts[i][0]) - ox, sy(pts[i][1]) - oy);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const wash = gd.wash.replace(/,\s*[\d.]+\)$/, ',');
    for (const w of [2.6, 2.1, 1.7, 1.35, 1.05, 0.8, 0.55, 0.35]) { ctx.lineWidth = w * k; ctx.strokeStyle = wash + '0.028)'; ctx.stroke(); }
    if (pat) { ctx.lineWidth = 0.7 * k; ctx.globalAlpha = 0.5; ctx.strokeStyle = pat; ctx.stroke(); ctx.globalAlpha = 1; }
    ctx.restore();
    for (const f of tr.features) if (f.type === 'pit' && f.x1 > v.x0 - 1 && f.x0 < v.x1 + 1) drawPitWall(ctx, th, tr, f, ox, oy, pat, wash);
    // 毛笔墨线：沿地面线每 0.4 米取一点，宽度按世界 x 起伏（上侧 40%，下侧 60%）
    const L = [], R = [];
    const wAt = x => (0.075 + 0.04 * Math.sin(x * 1.7) + 0.025 * Math.sin(x * 4.3 + 1)) * k;
    for (let i = i0; i < i1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 1e-4) continue;
      const nx = -dy / len, ny = dx / len, n = Math.max(1, Math.ceil(len / 0.4));
      for (let j = 0; j <= n; j++) {
        const x = a[0] + dx * j / n, y = a[1] + dy * j / n, w = wAt(x);
        L.push(sx(x) + nx * w * 0.4, sy(y) - ny * w * 0.4);
        R.push(sx(x) - nx * w * 0.6, sy(y) + ny * w * 0.6);
      }
    }
    if (L.length) {
      ctx.beginPath();
      ctx.moveTo(L[0], L[1]);
      for (let i = 2; i < L.length; i += 2) ctx.lineTo(L[i], L[i + 1]);
      for (let i = R.length - 2; i >= 0; i -= 2) ctx.lineTo(R[i], R[i + 1]);
      ctx.closePath();
      ctx.fillStyle = gd.line; ctx.fill();
    }
    // 苔点：按 x 哈希，每 1.3 米最多一簇
    ctx.fillStyle = gd.moss;
    ctx.beginPath();
    for (let c = Math.floor(v.x0 / 1.3); c <= Math.ceil(v.x1 / 1.3); c++) {
      if (hash(c, th.seed, 9) > 0.35) continue;
      for (let j = 0; j < 3; j++) {
        const x = (c + hash(c, j, 10)) * 1.3, r = (0.03 + 0.03 * hash(c, j, 11)) * k;
        if (tr.poolAt(x)) continue;
        const X = sx(x), Y = sy(tr.groundY(x)) - 0.06 * k * hash(c, j, 12);
        ctx.moveTo(X + r, Y);
        ctx.arc(X, Y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  }

  // 坑的里面：看进坑里，看到的是坑后面的土壁。和周围地面同色同纹理，往下越来越暗，沿坑壁和坑底有淡墨，
  // 坑口远处的边沿一道淡线
  function drawPitWall(ctx, th, tr, f, ox, oy, pat, wash) {
    const pts = tr.points.filter(p => p[0] >= f.x0 - 1e-6 && p[0] <= f.x1 + 1e-6);
    if (pts.length < 3) return;
    const a = pts[0], b = pts[pts.length - 1];
    let low = a[1];
    for (const p of pts) low = Math.min(low, p[1]);
    const path = () => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(sx(p[0]) - ox, sy(p[1]) - oy) : ctx.moveTo(sx(p[0]) - ox, sy(p[1]) - oy)));
      ctx.closePath();
    };
    ctx.save();
    ctx.translate(ox, oy);
    path();
    ctx.fillStyle = th.ground.fill; ctx.fill();
    if (pat) { ctx.globalAlpha = th.ground.tex; ctx.fillStyle = pat; ctx.fill(); ctx.globalAlpha = 1; }
    ctx.clip();
    // 往下渐深的影子：渐变建在坑自己的坐标里（米，y 向上，原点在坑口左边），只建一次
    const key = 'pit:' + (th.key || '') + ':' + f.x0;
    if (!cache[key]) {
      const g = ctx.createLinearGradient(0, 0, 0, low - a[1]);
      g.addColorStop(0, wash + '0.10)'); g.addColorStop(0.7, wash + '0.22)'); g.addColorStop(1, wash + '0.34)');
      cache[key] = g;
    }
    ctx.save();
    ctx.translate(sx(a[0]) - ox, sy(a[1]) - oy);
    ctx.scale(k, -k);
    ctx.fillStyle = cache[key];
    ctx.fillRect(0, low - a[1] - 0.1, b[0] - a[0], a[1] - low + 0.2);
    ctx.restore();
    // 沿坑壁、坑底的淡墨（从里面看是土壁的阴影）
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(sx(p[0]) - ox, sy(p[1]) - oy) : ctx.moveTo(sx(p[0]) - ox, sy(p[1]) - oy)));
    ctx.lineJoin = 'round';
    for (const w of [1.2, 0.8, 0.5, 0.28]) { ctx.lineWidth = w * k; ctx.strokeStyle = wash + '0.05)'; ctx.stroke(); }
    // 坑口远处的边沿
    ctx.beginPath();
    ctx.moveTo(sx(a[0]) - ox, sy(a[1]) - oy + 0.12 * k); ctx.lineTo(sx(b[0]) - ox, sy(b[1]) - oy + 0.12 * k);
    ctx.lineWidth = Math.max(1, 0.04 * k); ctx.strokeStyle = wash + '0.35)'; ctx.stroke();
    ctx.restore();
  }

  // ---------- 装饰 ----------
  const PPM = 56;
  function sprite(ctx, name, x, y, s, flip, ppm, alpha) {
    const im = img(name);
    if (!im) return;
    const w = im.width * k / (ppm || PPM) * s, h = im.height * k / (ppm || PPM) * s;
    if (alpha != null) ctx.globalAlpha = alpha;
    if (flip) { ctx.save(); ctx.translate(sx(x), 0); ctx.scale(-1, 1); ctx.drawImage(im, -w / 2, sy(y) - h, w, h); ctx.restore(); }
    else ctx.drawImage(im, sx(x) - w / 2, sy(y) - h, w, h);
    ctx.globalAlpha = 1;
  }
  function blocked(tr, x, hw) {
    if (x < 1 || Math.abs(x - tr.finishX) < 3) return true;
    for (const p of tr.pools) if (x > p.x0 - 0.6 - hw && x < p.x1 + 0.6 + hw) return true;
    for (const f of tr.features) if ((f.type === 'pit' || f.type === 'steps') && x > f.x0 - hw - 0.3 && x < f.x1 + hw + 0.3) return true;
    for (const p of tr.pickups) if (Math.abs(x - p.x) < 1.5) return true;
    return Math.abs(tr.groundY(x - hw) - tr.groundY(x + hw)) > 0.35;
  }
  function drawDeco(ctx, th, tr, v) {
    if (!th.deco.length || !MAN) return;
    const C = MAN.deco.cell, tot = th.deco.reduce((s, d) => s + d[1], 0);
    for (let i = Math.floor((v.x0 - 2) / C); i <= Math.ceil((v.x1 + 2) / C); i++) {
      if (hash(i, th.seed, 0) >= th.density) continue;
      let pick = hash(i, th.seed, 1) * tot, name = th.deco[0][0];
      for (const [n, w] of th.deco) { if (pick < w) { name = n; break; } pick -= w; }
      const tex = MAN.textures[name];
      if (!tex) continue;
      const s = 0.8 + 0.4 * hash(i, th.seed, 3), hw = tex.meters[0] * s * 0.35;
      const x = (i + 0.15 + 0.7 * hash(i, th.seed, 2)) * C;
      if (blocked(tr, x, hw)) continue;
      const y = Math.min(tr.groundY(x - hw), tr.groundY(x), tr.groundY(x + hw)) - 0.08;
      sprite(ctx, name, x, y, s, hash(i, th.seed, 4) < 0.5);
    }
    // 水池两岸的芦苇
    for (const p of tr.pools) {
      if (p.x1 < v.x0 - 2 || p.x0 > v.x1 + 2) continue;
      sprite(ctx, 'reeds', p.x0 + 0.3, tr.groundY(p.x0 + 0.3) - 0.05, 0.9, false);
      sprite(ctx, 'reeds', p.x1 - 0.3, tr.groundY(p.x1 - 0.3) - 0.05, 0.8, true);
    }
  }
  function drawForeground(ctx, th, tr, v) {
    if (!MAN || !th.deco.length) return;
    for (let i = Math.floor(v.x0 / 3.7); i <= Math.ceil(v.x1 / 3.7); i++) {
      if (hash(i, th.seed, 5) >= 0.3) continue;
      const x = (i + 0.5) * 3.7;
      if (blocked(tr, x, 0.3)) continue;
      sprite(ctx, 'grass2', x, tr.groundY(x) - 0.05, 0.6, hash(i, th.seed, 6) < 0.5, PPM, 0.85);
    }
  }
  function drawMarkers(ctx, tr, v) {
    if (v.x0 < 2) sprite(ctx, 'stele', -1.2, tr.groundY(-1.2) - 0.05, 1, false);
    const fx = tr.finishX, gy = tr.groundY(fx);
    if (fx < v.x0 - 4 || fx > v.x1 + 4) return;
    if (img('gate')) { sprite(ctx, 'gate', fx, gy - 0.05, 1, false); return; }
    ctx.strokeStyle = COLOR.ink; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(sx(fx), sy(gy)); ctx.lineTo(sx(fx), sy(gy + 3.2)); ctx.stroke();
    const cs = 0.35;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 ? COLOR.ink : COLOR.paper;
      ctx.fillRect(sx(fx + c * cs), sy(gy + 3.2 - r * cs), cs * k + 0.5, cs * k + 0.5);
    }
  }
  function drawPickups(ctx, tr, v) {
    for (const p of tr.pickups) {
      if (p.taken || p.x < v.x0 - 2 || p.x > v.x1 + 2) continue;
      const x = sx(p.x), y = sy(p.y + Math.sin(t * 3 + p.x) * 0.12), im = img('box-' + p.item);
      const pool = tr.poolAt(p.x), gy = sy(pool ? pool.level : tr.groundY(p.x));
      ctx.fillStyle = 'rgba(30,28,24,0.12)';
      ctx.fillRect(x - 0.35 * k, gy - 0.05 * k, 0.7 * k, 0.08 * k);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t * 2 + p.x) * 0.12);
      if (im) { const s = 1.2 * k; ctx.drawImage(im, -s / 2, -s / 2, s, s); }
      else {
        const size = 0.9 * k;
        roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.2);
        ctx.fillStyle = COLOR.panel; ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = COLOR.red; ctx.stroke();
        text(ctx, ITEMS[p.item].icon, 0, 1, size * 0.6, COLOR.red, 'center', true);
      }
      ctx.restore();
    }
  }

  // ---------- 车、球、技能 ----------
  // 零件是白色工程原型（draw.js 的 drawCar、material.js）：光固定在左上，阴影落在右下
  const WHITE = '#F2F4F7', YELLOW = '#F2C230';
  const L2S = (b, lx, ly) => {   // 刚体局部（米，y 向上）→ 屏幕
    const p = b.getPosition(), a = b.getAngle(), c = Math.cos(a), s = Math.sin(a);
    return [sx(p.x + lx * c - ly * s), sy(p.y + lx * s + ly * c)];
  };

  // 车身凹槽里接到的水（session.phys.waterShapes() 给的世界坐标多边形）：水下偏青，水面一道亮线
  function drawHeld(ctx, held) {
    ctx.save();
    for (const w of held) {
      ctx.beginPath();
      for (let i = 0; i < w.poly.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(w.poly[i]), sy(w.poly[i + 1]));
      ctx.closePath();
      ctx.fillStyle = 'rgba(52,128,150,0.8)';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx(w.line[0]), sy(w.line[1])); ctx.lineTo(sx(w.line[2]), sy(w.line[3]));
      ctx.strokeStyle = 'rgba(214,240,246,0.95)'; ctx.lineWidth = Math.max(1.2, 0.035 * k); ctx.stroke();
    }
    ctx.restore();
  }

  // 整车：技能效果（在车后面）→ 阴影、连接件、后轮、接到的水（先画水，笔画盖在上面）、车身、前轮、轮毂盖 → 套着的球 → 技能标签
  function drawPart(ctx, session) {
    const car = session.phys.car, held = car.water > 0 ? session.phys.waterShapes() : null;
    const pose = part => { const b = part.body, p = b.getPosition(); return { shape: part.shape, x: sx(p.x), y: sy(p.y), angle: b.getAngle(), s: part.scale }; };
    drawSkill(ctx, car, session);
    drawCar(ctx, k, { rear: pose(car.rear), body: pose(car.body), front: pose(car.front) },
      held && held.length ? { beforeBody: c => drawHeld(c, held) } : null);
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
  function drawWater(ctx, th, tr, v, now) {
    const wt = th.water, wim = img('water'), mud = img('mud');
    for (const p of tr.pools) {
      if (p.x1 < v.x0 || p.x0 > v.x1) continue;
      const key = 'w:' + (th.key || '') + ':' + p.x0;
      if (!cache[key]) {
        const g = ctx.createLinearGradient(0, 0, 0, p.bottom - p.level);
        g.addColorStop(0, wt.top); g.addColorStop(1, wt.bottom);
        cache[key] = g;
      }
      // 池底淤泥：铺满整个池子宽，裁在水体（池底和两岸）里，两头顺着岸坡收掉
      if (mud) {
        ctx.save();
        ctx.beginPath(); p.poly.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.closePath(); ctx.clip();
        ctx.globalAlpha = 0.75;
        const mh = 0.85 * k, X0 = sx(p.x0), X1 = sx(p.x1), Y = sy(p.bottom) - mh;
        const ph = ((sx(0) % 256) + 256) % 256;
        for (let x = X0 - ((X0 - ph) % 256 + 256) % 256; x < X1; x += 256) ctx.drawImage(mud, x, Y, 256, mh);
        ctx.restore();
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
      // 水面的波纹贴图（横向流动），裁在水里
      const x0 = sx(p.poly[0][0]), x1 = sx(p.poly[3][0]), y0 = sy(p.level);
      if (wim) {
        ctx.save();
        ctx.beginPath(); p.poly.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.closePath(); ctx.clip();
        ctx.globalAlpha = 0.7;
        const ph = ((now * 6 + p.x0 * 37) % 256 + 256) % 256;
        for (let x = x0 - ph; x < x1; x += 256) ctx.drawImage(wim, x, y0 - 1, 256, 64);
        ctx.restore();
      }
      ctx.beginPath();
      for (let x = p.poly[0][0]; x <= p.poly[3][0]; x += 0.25) {
        const y = p.level + Math.sin(x * 2.3 + now * 3) * 0.035;
        x === p.poly[0][0] ? ctx.moveTo(sx(x), sy(y)) : ctx.lineTo(sx(x), sy(y));
      }
      ctx.strokeStyle = wt.line; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  function drawRain(ctx, session) {
    const r = session.rain;
    ctx.strokeStyle = 'rgba(48,56,66,0.45)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const d of r.drops) {
      ctx.moveTo(sx(d.x), sy(d.y));
      ctx.lineTo(sx(d.x - r.vx * 0.03), sy(d.y + 0.35));
    }
    ctx.stroke();
    // 溅起的两颗小墨点，先上后落
    ctx.fillStyle = 'rgba(48,56,66,0.6)';
    for (const sp of r.splashes) {
      const u = sp.t * 4, X = sx(sp.x), Y = sy(sp.y);
      ctx.fillRect(X - 2 - u * 6, Y - 1 - u * 5 + u * u * 6, 1.6, 1.6);
      ctx.fillRect(X + 1 + u * 6, Y - 1 - u * 6 + u * u * 7, 1.6, 1.6);
    }
  }

  function draw(ctx, session) {
    const tr = session.terrain, car = session.phys.car, th = themeOf(session);
    const v = view();
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();

    drawSky(ctx, th);
    if (!th.sun.behindFar) drawSun(ctx, th);
    drawBirds(ctx, th);
    drawBackdrop(ctx, th);
    drawClouds(ctx, th, tr, v);
    drawGround(ctx, th, tr, v);
    drawDeco(ctx, th, tr, v);
    drawMarkers(ctx, tr, v);
    drawPickups(ctx, tr, v);

    // 车：技能效果、整车、套着的球、技能标签
    drawPart(ctx, session);

    // 水盖在车上面
    drawWater(ctx, th, tr, v, session.time);
    drawForeground(ctx, th, tr, v);
    drawRain(ctx, session);
    ctx.fillStyle = 'rgba(70,100,115,0.8)';
    for (const d of drips) ctx.fillRect(sx(d.x) - 1.5, sy(d.y) - 1.5, 3, 3);
    for (const f of puffs) {
      ctx.globalAlpha = Math.max(0, 1 - f.t * 2);
      ctx.strokeStyle = f.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), (0.3 + f.t * 3) * k, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 宣纸纹理（很淡，整个画面一层）
    const pp = pattern(ctx, 'paper');
    if (pp) { ctx.globalAlpha = 0.45; ctx.fillStyle = pp; ctx.fillRect(rect.x, rect.y, rect.w, rect.h); ctx.globalAlpha = 1; }
    // 慢放时整个画面蒙一层
    if (session.swap) { ctx.fillStyle = 'rgba(40,50,70,0.12)'; ctx.fillRect(rect.x, rect.y, rect.w, rect.h); }
    ctx.restore();
  }

  return { update, draw, view, sx, sy, cam, puff };
}

module.exports = { createWorldView };
