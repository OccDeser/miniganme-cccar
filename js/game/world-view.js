// 画游戏世界：天空、远景（每章一套水墨山水，多层视差、雾带）、地面（纹理、淡墨晕、毛笔墨线）、装饰、
// 起点石碑、终点牌坊、道具匣、车、球、技能效果、水、雨。
// 贴图和摆放规则来自 assets/world/（tools/assets/world.js 生成，说明见 assets/world/README.md 和 world.json）。
// 这一版只是把素材接上、让截图看得到效果；游戏要换到 Cocos，那边按 world.json 和 README.md 重做。
// 没有贴图（G 没给、或者图没载入）时也能画，只是朴素：纯色远山、纯色地面。
const { COLOR, text, drawShape, roundRect } = require('./draw.js');
const { SKILLS, ITEMS } = require('../core/skills.js');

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
  // held：凹槽里的水（session.phys.waterShapes() 给的世界坐标多边形），先画水，笔画盖在上面
  function drawPart(ctx, part, color, held) {
    const b = part.body, p = b.getPosition(), sh = part.shape, s = part.scale;
    if (held && held.length) {
      ctx.save();
      for (const w of held) {
        ctx.beginPath();
        for (let i = 0; i < w.poly.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(w.poly[i]), sy(w.poly[i + 1]));
        ctx.closePath();
        ctx.fillStyle = 'rgba(70,130,190,0.78)';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sx(w.line[0]), sy(w.line[1])); ctx.lineTo(sx(w.line[2]), sy(w.line[3]));
        ctx.strokeStyle = 'rgba(30,80,140,0.95)'; ctx.lineWidth = Math.max(1.5, 0.05 * k); ctx.stroke();
      }
      ctx.restore();
    }
    drawShape(ctx, sh, sx(p.x), sy(p.y), k, b.getAngle(), color, s);
    if (part.role === 'wheel') {
      ctx.fillStyle = COLOR.paper;
      ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), 0.09 * k * s, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1, 0.04 * k); ctx.strokeStyle = COLOR.ink; ctx.stroke();
    }
  }
  function drawBall(ctx, ball) {
    const p = ball.body.getPosition(), a = ball.body.getAngle(), r = ball.R * k;
    const x = sx(p.x), y = sy(p.y);
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(200,222,226,0.22)'; ctx.fill();
    ctx.lineWidth = Math.max(2, 0.07 * k); ctx.strokeStyle = 'rgba(40,60,70,0.8)'; ctx.stroke();
    // 球面上的几道弧，跟着球转，看得出在滚
    ctx.lineWidth = Math.max(1.5, 0.05 * k); ctx.strokeStyle = 'rgba(40,60,70,0.35)';
    for (let i = 0; i < 6; i++) {
      const b0 = -a + i * Math.PI / 3;
      ctx.beginPath(); ctx.arc(x, y, r * 0.9, b0, b0 + 0.45); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.22, Math.PI * 1.1, Math.PI * 1.7);
    ctx.lineWidth = Math.max(2, 0.1 * k); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.stroke();
    ctx.restore();
  }
  // 技能生效时的效果：速度线、风线、浮舟的水纹、稳重的影子，加上技能名
  function drawSkill(ctx, car) {
    const e = car.effect;
    if (!e || e.kind === 'ball') return;
    const b = car.body.body, p = b.getPosition(), x = sx(p.x), y = sy(p.y);
    ctx.save();
    if (e.kind === 'dash' || e.kind === 'fly') {
      const im = img('streak');
      ctx.strokeStyle = e.kind === 'dash' ? 'rgba(168,50,42,0.55)' : 'rgba(40,50,60,0.45)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const yy = y + (i - 2) * 0.35 * k, len = (0.8 + ((t * 7 + i * 1.7) % 1)) * k;
        if (im) { ctx.globalAlpha = 0.8; ctx.drawImage(im, x - 1.8 * k - len * 1.5, yy - 3, len * 1.5, 6); ctx.globalAlpha = 1; }
        else { ctx.beginPath(); ctx.moveTo(x - 1.8 * k, yy); ctx.lineTo(x - 1.8 * k - len, yy); ctx.stroke(); }
      }
    }
    if (e.kind === 'steady') { ctx.fillStyle = 'rgba(31,29,26,0.18)'; ctx.fillRect(x - 2.2 * k, y + 1.4 * k, 4.4 * k, 0.3 * k); }
    if (e.kind === 'float' && car.submerged > 0) {
      ctx.strokeStyle = 'rgba(40,60,70,0.6)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const rr = ((t * 1.5 + i / 3) % 1) * 1.5 * k;
        ctx.beginPath(); ctx.arc(x - 1.5 * k, y + 0.8 * k, rr, Math.PI * 0.9, Math.PI * 1.1); ctx.stroke();
      }
    }
    const s = SKILLS[e.kind];
    if (s) text(ctx, s.name, x, y - 2 * k, Math.max(13, 0.45 * k), COLOR.red, 'center', true);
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

    // 车：后轮、车身、前轮
    drawSkill(ctx, car);
    drawPart(ctx, car.rear, COLOR.red);
    drawPart(ctx, car.body, COLOR.ink, car.water > 0 ? session.phys.waterShapes() : null);
    drawPart(ctx, car.front, COLOR.red);
    if (car.ball) drawBall(ctx, car.ball);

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
