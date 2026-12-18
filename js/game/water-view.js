// 画粒子水（LiquidFun 的水粒子：水池、雨、车接到的水、喷射装置的水柱都是它）：试车场测试水槽的水，干净、微青、半透明，
// 看得到车的吃水；水面一条亮线，往下渐暗；溅起来的是白水和水滴，喷淋下来的是雨丝。
//   prepare(cam, pos, count, radius, opt) → prep    每帧给粒子分一次类（同一帧的几次 drawWater 共用；粒子数组每帧复用，prep 不能跨帧）
//   drawWater(ctx, cam, pos, count, radius, opt)
//     cam：{ sx, sy, k }——世界坐标 → 屏幕坐标、每米多少像素
//     pos：Float32Array [x0, y0, x1, y1, ...]（米，y 向上），前 count 个粒子；radius 粒子半径（米，0.15～0.2）
//     opt：{ rect 要画的屏幕范围 {x, y, w, h}（必须给），createCanvas(w, h) 离屏画布工厂（不给就用朴素画法），
//            theme 主题键（颜色取 world.json themes.*.water），vel 速度 Float32Array（同 pos 排列，给了水滴、雨顺着速度拉成丝），
//            time 秒（闪光用），scale 离屏画布每逻辑像素几个像素（默认 0.5），
//            clip(ctx) 在屏幕上建一条裁剪路径（world-view 用它把水裁在地面以上，粒子的圆不会渗进混凝土），
//            caustics 水下光纹的图（可选）、causticsRes 它的分辨率倍数，
//            held(x, y) 这一点在不在车身的凹槽里（给了就把“车里的水”单独分出来），
//            covered(x, y) 这一点正上方是不是压着东西（车底下的水不画水面线），这两个 prepare 用，
//            solids(ctx, x0, y0, x1, y1) 把世界里这个范围的刚体（车、浮箱……）的形状加成 ctx 的子路径（屏幕坐标），加了返回真：
//            泡在水里的部分也算水（不然粒子盖不满笔画，笔画从水里透出白边），
//            part 'held' 只画车里的水（world-view 在车身笔画之前画，笔画盖在水上）、'rest' 只画别的、不给全画，
//            prep prepare() 的结果（不给就现分），prof 给一个对象就把各步的耗时（毫秒）累加进去（工具用），
//            splash、splashes、now 落地的水花（fluid.ts 的 feed：[x, y, 时刻]×splashes，now 同一个钟的现在，秒） }
// 做法（不用 ctx.filter，不读像素）：
//   1. 分类：粒子按 2.6r 见方的格子分桶，挨着的（2.6r 以内）连成一团（并查集）。不到 MIN_BODY 粒的、跑得快又孤零零的是水滴；
//      不到 BIG 粒、整团在飞的小团（溅起来的水花）也画成水珠；别的都是水体（水池、车里的水、地上的积水），水体里头顶上
//      没有邻居、也没压着东西的是“水面粒子”；每团水按 CW 宽分列，每列水面粒子的最高点连成水面折线（没有的列插过去）。
//      比整团水快 FOAM_V 以上、四周也有水的粒子是白水（桨轮搅的、落水砸的）。大半在车身凹槽里的团是“车里的水”；
//   2. 只在水的包围盒里干活，画到半分辨率的离屏画布上。遮罩 M：自己和周围 8 格都有水的“里头的格子”按行连成长条一次填，
//      别的粒子各盖一个半径 BLOB·r 的白色圆点贴图（不用一条几百个圆的路径一次 fill：重叠子路径的填充非常慢，Skia 上
//      800 个圆 35 ms；drawImage 每次也有固定开销，所以里头的格子不盖点）；泡在水面折线以下的刚体形状（solids）也填进 M；
//      白水在 F 上盖软的白点；
//   3. 上色：渐变跟着水面折线走（每两列之间一段竖向错切的渐变，等色线和水面平行），水面附近浅、半透明，往下 DEEP 米
//      渐渐变成深水色、更不透；一次 source-in 贴到 M 上；F 涂白水色叠上去；整块贴回屏幕（双线性放大，顺带把圆点拼出的波浪边抹平）；
//   4. 水面：水面粒子按 x 排好，挨着的连成链，过链上各点画平滑曲线：下面一道宽的淡亮带（透进水里的光），上面一道亮线，几点反光；
//   5. 水滴：往下快落的是雨，画成细雨丝；别的画成亮水珠，带一小截顺着速度的尾巴；
//   6. 水花：雨落到地上、车上就没了（物理里删掉，见 fluid.ts 的 soak），落点画一下：一道散开的短亮线、两颗往上溅的小水珠，SPLASH_T 秒淡掉。
// 耗时见 tools/fx-shots.js bench。
let MAN = null;
try { MAN = require('../../assets/world/world.json'); } catch (e) { MAN = null; }

const FALLBACK = { top: 'rgba(96,168,190,0.5)', bottom: 'rgba(12,44,62,0.88)', line: 'rgba(230,246,252,0.95)', glint: 'rgba(255,255,255,0.6)', foam: 'rgba(214,236,244,0.62)' };
const BLOB = 1.4;               // 粒子画成多大的圆（× 半径）
const MIN_BODY = 4;             // 一团至少几粒才画成一块水，再少就是几颗水滴
const BIG = 16;                 // 不到这么多粒的小团整团在飞（溅起来的水花）就画成水珠
const FOAM_V = 3.2;             // 比整团水快这么多（米/秒）的粒子算白水
const FOAM_D = 0.6;             // 白水只画在水面往下这么深（米）以内
const DEEP = 2.2;               // 水面往下这么深（米）变成深水色
const SCALE = 0.5;              // 离屏画布默认每逻辑像素几个像素
const CW = 0.3;                 // 水面起伏按多宽一列算（米）
const SPLASH_T = 0.25;          // 落地的水花画多久（秒）

const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
// 'rgba(r,g,b,a)' → [r, g, b, a]
function parse(c) {
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (!m) return [255, 255, 255, 1];
  const v = m[1].split(',').map(Number);
  return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
}
const rgba = (v, a) => 'rgba(' + Math.round(v[0]) + ',' + Math.round(v[1]) + ',' + Math.round(v[2]) + ',' + (a == null ? v[3] : a).toFixed(3) + ')';
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const COLORS = {};
function colors(key) {
  if (COLORS[key]) return COLORS[key];
  const w = (MAN && MAN.themes[key] && MAN.themes[key].water) || FALLBACK;
  const top = parse(w.top), deep = parse(w.bottom), line = parse(w.line);
  return (COLORS[key] = {
    // 水体的竖直渐变：[位置 0..1（水面 → 水面下 DEEP 米）, 颜色]
    grad: [[0, rgba(top)], [0.12, rgba(mix(top, deep, 0.22))], [0.45, rgba(mix(top, deep, 0.62))], [1, rgba(deep)]],
    top: rgba(top), foam: w.foam || FALLBACK.foam,
    line: w.line, glint: w.glint,
    band: rgba(line, 0.16),        // 水面下的淡亮带
    halo: rgba(line, 0.3),         // 亮线外面一圈
    rain: rgba(line, 0.55),
    drop: rgba(line, 0.92), dropTail: rgba(line, 0.42),
  });
}

// ---------------------------------------------------------------- 分类
let head = new Int32Array(0), occ = new Uint8Array(0), inner = new Uint8Array(0), cellOf = new Int32Array(0);
let next = new Int32Array(0), flag = new Uint8Array(0), up = new Uint8Array(0), nbr = new Uint8Array(0);
let parent = new Int32Array(0), size = new Int32Array(0), inCup = new Int32Array(0), clus = new Int32Array(0);
let mvx = new Float32Array(0), mvy = new Float32Array(0);
// 列高里没有值的（-Infinity）用两边的线性插过去，两头用最近的；一个都没有就全用 def；再 1-2-1 抹平两遍
function fillGaps(T, def) {
  const n = T.length;
  let last = -1;
  for (let j = 0; j < n; j++) {
    if (T[j] === -Infinity) continue;
    if (last < 0) for (let q = 0; q < j; q++) T[q] = T[j];
    else for (let q = last + 1; q < j; q++) T[q] = T[last] + (T[j] - T[last]) * (q - last) / (j - last);
    last = j;
  }
  if (last < 0) { T.fill(def); return; }
  for (let q = last + 1; q < n; q++) T[q] = T[last];
  for (let pass = 0; pass < 2 && n > 2; pass++) {
    let prev = T[0];
    for (let j = 1; j < n - 1; j++) { const cur = T[j]; T[j] = (prev + 2 * cur + T[j + 1]) / 4; prev = cur; }
  }
}
function find(i) {
  while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
  return i;
}
// flag：0 看不见，DROP 水滴，BODY 一块水；一块水再按位记 SURF 水面粒子、HELD 车里的水、FOAM 白水
const BODY = 1, DROP = 2, SURF = 4, HELD = 8, FOAM = 16;

// 往下快落、偏竖直的是雨
const isRain = (vx, vy) => vy < -3 && Math.abs(vx) < -0.5 * vy;

function prepare(cam, pos, count, radius, opt) {
  const rect = opt.rect, k = cam.k, r = radius, vel = opt.vel;
  const R = BLOB * r * k, x0 = rect.x - R, x1 = rect.x + rect.w + R, y0 = rect.y - R, y1 = rect.y + rect.h + R;
  if (next.length < count) {
    const n = count * 2;
    next = new Int32Array(n); flag = new Uint8Array(n); up = new Uint8Array(n); nbr = new Uint8Array(n);
    parent = new Int32Array(n); size = new Int32Array(n); inCup = new Int32Array(n); clus = new Int32Array(n);
    mvx = new Float32Array(n); mvy = new Float32Array(n); cellOf = new Int32Array(n);
  }
  // 看得见的粒子：先量出范围，再按 cs 见方的格子分桶（格子正好是“挨着”的距离，找邻居只看周围 3×3 格）
  const cs = 2.6 * r;
  let vis = 0, mx0 = Infinity, my0 = Infinity, mx1 = -Infinity, my1 = -Infinity;
  for (let i = 0; i < count; i++) {
    const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]);
    flag[i] = X < x0 || X > x1 || Y < y0 || Y > y1 ? 0 : 1;
    parent[i] = i; size[i] = 0; inCup[i] = 0; clus[i] = -1; mvx[i] = 0; mvy[i] = 0;
    if (!flag[i]) continue;
    vis++;
    const px = pos[2 * i], py = pos[2 * i + 1];
    if (px < mx0) mx0 = px; if (px > mx1) mx1 = px; if (py < my0) my0 = py; if (py > my1) my1 = py;
  }
  const gx0 = Math.floor(mx0 / cs), gy0 = Math.floor(my0 / cs), GW = vis ? Math.floor(mx1 / cs) - gx0 + 1 : 0, GH = vis ? Math.floor(my1 / cs) - gy0 + 1 : 0;
  if (head.length < GW * GH) { head = new Int32Array(GW * GH * 2); occ = new Uint8Array(GW * GH * 2); inner = new Uint8Array(GW * GH * 2); }
  head.fill(-1, 0, GW * GH);
  for (let i = 0; i < count; i++) {
    if (!flag[i]) continue;
    const c = (Math.floor(pos[2 * i + 1] / cs) - gy0) * GW + Math.floor(pos[2 * i] / cs) - gx0;
    cellOf[i] = c; next[i] = head[c]; head[c] = i;
  }
  // 邻居数、头顶上有没有邻居；挨着的并成一团
  const near2 = (2.6 * r) * (2.6 * r);
  for (let i = 0; i < count; i++) {
    if (!flag[i]) continue;
    const px = pos[2 * i], py = pos[2 * i + 1], cx = cellOf[i] % GW, cy = (cellOf[i] - cx) / GW;
    let n = 0, above = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = cy + dy;
      if (yy < 0 || yy >= GH) continue;
      for (let dx = -1; dx <= 1; dx++) {
      const xx = cx + dx;
      if (xx < 0 || xx >= GW) continue;
      for (let j = head[yy * GW + xx]; j >= 0; j = next[j]) {
        if (j === i) continue;
        const ex = pos[2 * j] - px, ey = pos[2 * j + 1] - py;
        if (ex * ex + ey * ey > near2) continue;
        n++;
        if (ey > 0.6 * r && Math.abs(ex) < 1.3 * r) above = 1;
        if (j < i) { const a = find(i), b = find(j); if (a !== b) parent[a] = b; }
      }
      }
    }
    nbr[i] = n > 255 ? 255 : n; up[i] = above;
  }
  const held = opt.held, covered = opt.covered;
  for (let i = 0; i < count; i++) {
    if (!flag[i]) continue;
    const a = parent[i] = find(i);   // 压到根，下面直接用
    size[a]++;
    if (vel) { mvx[a] += vel[2 * i]; mvy[a] += vel[2 * i + 1]; }
    if (held && held(pos[2 * i], pos[2 * i + 1])) inCup[a]++;
  }
  // 一团一条记录：屏幕包围盒、世界里的横向范围、最高点；水面的起伏（下面按列算）
  const clusters = [];
  let nb = 0, nd = 0, nh = 0;
  for (let i = 0; i < count; i++) {
    if (!flag[i]) continue;
    const a = parent[i], n = nbr[i], m = size[a];
    const vx = vel ? vel[2 * i] : 0, vy = vel ? vel[2 * i + 1] : 0, fast = vx * vx + vy * vy > 6;
    const inc = inCup[a] >= m * 0.6;
    // 小团在空中飞（整团平均速度快）：溅起来的水花，一粒一粒画成水珠
    const spray = !inc && m < BIG && vel && (mvx[a] * mvx[a] + mvy[a] * mvy[a]) / (m * m) > 4;
    if (m < MIN_BODY || n === 0 || (fast && n <= 2) || spray) { flag[i] = DROP; nd++; continue; }
    let f = BODY;
    if (inc) { f |= HELD; nh++; }
    // 白水：比这团水整体快得多、四周也有水的粒子（桨轮搅起来的、落水砸起来的）；刚落进水面的雨滴（邻居少、竖着往下掉）不算
    if (vel && n >= 4 && !isRain(vx, vy)) { const rx = vx - mvx[a] / m, ry = vy - mvy[a] / m; if (rx * rx + ry * ry > FOAM_V * FOAM_V) f |= FOAM; }
    if (!up[i] && !(covered && covered(pos[2 * i], pos[2 * i + 1]))) f |= SURF;
    flag[i] = f; nb++;
    let c = clus[a];
    if (c < 0) { c = clus[a] = clusters.length; clusters.push({ n: m, held: f & HELD, foam: false, x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, top: -Infinity, wx0: Infinity, wx1: -Infinity, wy0: Infinity, c0: 0, tops: null }); }
    clus[i] = c;
    const cl = clusters[c], X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]);
    if (X < cl.x0) cl.x0 = X; if (X > cl.x1) cl.x1 = X; if (Y < cl.y0) cl.y0 = Y; if (Y > cl.y1) cl.y1 = Y;
    if (f & FOAM) cl.foam = true;
    const px = pos[2 * i], py = pos[2 * i + 1];
    if (py > cl.top) cl.top = py;
    if (px < cl.wx0) cl.wx0 = px; if (px > cl.wx1) cl.wx1 = px; if (py < cl.wy0) cl.wy0 = py;
  }
  // 水面的起伏：每团水按 CW 宽分列，每列取水面粒子（头顶上空着、也没压着东西的）的最高点；没有的列（车底下、轮子底下）
  // 用两边的插过去，再抹平两遍。水体的渐变、“水下”的范围都跟着它走，涌起来的水头和水槽里的水一样颜色
  for (const cl of clusters) { cl.c0 = Math.floor(cl.wx0 / CW); cl.tops = new Float32Array(Math.floor(cl.wx1 / CW) - cl.c0 + 1).fill(-Infinity); }
  for (let i = 0; i < count; i++) {
    if (!(flag[i] & SURF)) continue;
    const cl = clusters[clus[i]], j = Math.floor(pos[2 * i] / CW) - cl.c0;
    if (pos[2 * i + 1] > cl.tops[j]) cl.tops[j] = pos[2 * i + 1];
  }
  for (const cl of clusters) {
    // 水位：有水面粒子的列，高度偏上的分位数（75%）
    const known = Array.prototype.filter.call(cl.tops, v => v !== -Infinity).sort((a, b) => a - b);
    cl.level = known.length ? known[Math.floor(known.length * 0.75)] : cl.top;
    fillGaps(cl.tops, cl.top);
  }
  return { pos, count, vis, body: nb, drops: nd, held: nh, clusters, grid: { gx0, gy0, GW, GH, cs } };
}

// ---------------------------------------------------------------- 离屏画布
// 4 张：遮罩 M、上色 Cc、白水 F、渐变 Gd（尺寸变了才重建）；每帧只在水的包围盒 B 里干活（先裁剪到 B）
const buf = { c: null, w: 0, h: 0, make: null };
function buffers(make, w, h) {
  if (!buf.c || buf.w !== w || buf.h !== h || buf.make !== make) {
    buf.c = [0, 1, 2, 3].map(() => { const c = make(w, h); c.width = w; c.height = h; return c; });
    buf.w = w; buf.h = h; buf.make = make;
  }
  return buf.c;
}
// 白色圆点贴图（半径 R 像素），按半径缓存
const dots = {};
function disc(make, R) {
  const key = Math.round(R * 4);
  if (dots[key] && dots[key].make === make) return dots[key].c;
  const D = Math.ceil(R) + 1, c = make(D * 2, D * 2), x = c.getContext('2d');
  c.width = D * 2; c.height = D * 2;
  x.fillStyle = '#fff'; x.beginPath(); x.arc(D, D, R, 0, Math.PI * 2); x.fill();
  dots[key] = { c, make };
  return c;
}
// 软的白点（中间实、边上淡出去）：白水用，叠起来是一片雾白，不是一个个圆圈
function soft(make, R) {
  const key = 's' + Math.round(R * 4);
  if (dots[key] && dots[key].make === make) return dots[key].c;
  const D = Math.ceil(R) + 1, c = make(D * 2, D * 2), x = c.getContext('2d');
  c.width = D * 2; c.height = D * 2;
  const g = x.createRadialGradient(D, D, 0, D, D, R);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.55, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, D * 2, D * 2);
  dots[key] = { c, make };
  return c;
}
// 一团水的水面折线（离屏画布的像素坐标）：第 j 个点在第 j 列的中间，高度是这列水面粒子圆点的顶。
// floor 给了就不低于 水位 - floor 米（渐变用：车后面被推空的水沟不至于整片变浅，涌起来的水头照样跟着走）
// 折线去掉几乎在一条直线上的点（离直线不到 TOL 像素），渐变少铺几段
const TOL = 0.75;
function simplify(P) {
  const n = P.length / 2;
  if (n <= 2) return P;
  const out = [P[0], P[1]];
  let a = 0;
  for (let b = 2; b < n; b++) {
    const ax = P[2 * a], ay = P[2 * a + 1], bx = P[2 * b], by = P[2 * b + 1], dx = bx - ax;
    let ok = dx > 0;
    for (let q = a + 1; ok && q < b; q++) if (Math.abs(ay + (by - ay) * (P[2 * q] - ax) / dx - P[2 * q + 1]) > TOL) ok = false;
    if (!ok) { a = b - 1; out.push(P[2 * a], P[2 * a + 1]); }
  }
  out.push(P[2 * n - 2], P[2 * n - 1]);
  return out;
}
function profile(cl, cam, ox, oy, s, lift, floor) {
  const T = cl.tops, n = T.length, P = new Float32Array(2 * n), lo = floor == null ? -Infinity : cl.level - floor;
  for (let j = 0; j < n; j++) { P[2 * j] = (cam.sx((cl.c0 + j + 0.5) * CW) - ox) * s; P[2 * j + 1] = (cam.sy(Math.max(lo, T[j])) - oy) * s - lift; }
  return P;
}
function begin(c, B) {
  c.save();
  c.beginPath(); c.rect(B[0], B[1], B[2], B[3]); c.clip();
  c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  c.clearRect(B[0], B[1], B[2], B[3]);
}
// B 里：把 src 的同一块画过来
function put(c, src, B, op) {
  c.globalCompositeOperation = op;
  c.drawImage(src, B[0], B[1], B[2], B[3], B[0], B[1], B[2], B[3]);
}

// 一块水（want：0 别的水，HELD 车里的水）：水体 + 白水
function drawBody(ctx, cam, pos, count, r, opt, C, prep, want, prof) {
  const make = opt.createCanvas, rect = opt.rect, k = cam.k, s = opt.scale || SCALE, R = BLOB * r * k;
  const list = prep.clusters.filter(cl => cl.held === want);
  if (!list.length) return;
  let t0 = prof ? now() : 0;
  const sel = f => (f & BODY) !== 0 && (f & HELD) === want;
  if (!make) {
    // 朴素：一条路径填一次（同向的圆按非零规则并成一块），没有水深；粒子多时很慢，只在没有离屏画布时用
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      if (!sel(flag[i])) continue;
      const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]);
      ctx.moveTo(X + R, Y); ctx.arc(X, Y, R, 0, Math.PI * 2);
    }
    ctx.fillStyle = C.top; ctx.fill();
    return;
  }
  const W = Math.max(1, Math.ceil(rect.w * s)), H = Math.max(1, Math.ceil(rect.h * s)), ox = rect.x, oy = rect.y;
  // 屏幕包围盒 → 离屏画布上的像素框（外扩一个圆）
  const box = (x0, y0, x1, y1) => {
    const bx = Math.max(0, Math.floor((x0 - R - ox) * s) - 2), by = Math.max(0, Math.floor((y0 - R - oy) * s) - 2);
    return [bx, by, Math.min(W, Math.ceil((x1 + R - ox) * s) + 2) - bx, Math.min(H, Math.ceil((y1 + R - oy) * s) + 2) - by];
  };
  let X0 = Infinity, Y0 = Infinity, X1 = -Infinity, Y1 = -Infinity, foam = false;
  for (const cl of list) { X0 = Math.min(X0, cl.x0); Y0 = Math.min(Y0, cl.y0); X1 = Math.max(X1, cl.x1); Y1 = Math.max(Y1, cl.y1); foam = foam || cl.foam; }
  const B = box(X0, Y0, X1, Y1);
  if (B[2] <= 0 || B[3] <= 0) return;
  const [M, Cc, F, Gd] = buffers(make, W, H), m = M.getContext('2d'), c = Cc.getContext('2d'), f = F.getContext('2d'), gd = Gd.getContext('2d');
  // 遮罩：每个粒子盖一个白色圆点（水体进 M，白水进 F）
  const dot = disc(make, R * s), D = dot.width / 2, fdot = soft(make, R * s * 1.1), FD = fdot.width / 2;
  begin(m, B);
  if (foam) begin(f, B);
  // 格子：有这一份水的格子记 occ；自己和周围 8 格都有水的是“里头的格子”，整格（四边各外扩半格）一起填，
  // 里头格子里的粒子就不用一个个盖圆点了（盖圆点是这里最费时的：每个 drawImage 都有固定开销）
  const { gx0, gy0, GW, GH, cs } = prep.grid, NC = GW * GH;
  occ.fill(0, 0, NC); inner.fill(0, 0, NC);
  for (let i = 0; i < count; i++) if (sel(flag[i])) occ[cellOf[i]] = 1;
  m.beginPath();
  let runs = 0;
  for (let cy = 1; cy < GH - 1; cy++) {
    let start = -1;
    for (let cx = 1; cx <= GW - 1; cx++) {
      const c = cy * GW + cx;
      const ok = cx < GW - 1 && occ[c] && occ[c - 1] && occ[c + 1] && occ[c - GW] && occ[c + GW] && occ[c - GW - 1] && occ[c - GW + 1] && occ[c + GW - 1] && occ[c + GW + 1];
      if (ok) { inner[c] = 1; if (start < 0) start = cx; continue; }
      if (start >= 0) {
        const wx0 = (gx0 + start - 0.5) * cs, wx1 = (gx0 + cx + 0.5) * cs, wy0 = (gy0 + cy - 0.5) * cs, wy1 = (gy0 + cy + 1.5) * cs;
        const X0 = (cam.sx(wx0) - ox) * s, X1 = (cam.sx(wx1) - ox) * s, Yt = (cam.sy(wy1) - oy) * s, Yb = (cam.sy(wy0) - oy) * s;
        m.rect(X0, Yt, X1 - X0, Yb - Yt); runs++;
        start = -1;
      }
    }
  }
  if (runs) { m.fillStyle = '#fff'; m.fill(); }
  for (let i = 0; i < count; i++) {
    const g = flag[i];
    if (!sel(g)) continue;
    const X = (cam.sx(pos[2 * i]) - ox) * s, Y = (cam.sy(pos[2 * i + 1]) - oy) * s;
    if (!inner[cellOf[i]]) m.drawImage(dot, Math.round(X - D), Math.round(Y - D));
    // 白水只在水面附近（深处的快粒子是水流，不是白沫）
    if (g & FOAM) {
      const cl = prep.clusters[clus[i]], j = Math.floor(pos[2 * i] / CW) - cl.c0;
      if (pos[2 * i + 1] > cl.tops[j] - FOAM_D) f.drawImage(fdot, Math.round(X - FD), Math.round(Y - FD));
    }
  }
  const lift = 0.9 * R * s, prof2 = list.map(cl => profile(cl, cam, ox, oy, s, lift)), profG = list.map(cl => profile(cl, cam, ox, oy, s, lift, 0.15));
  // 泡在水里的东西（车的笔画、轮子、浮箱……）也算进遮罩：粒子挨不着刚体，圆点盖不满笔画，不补上笔画会从水里透出一圈白边。
  // 只补水面以下的部分（按上面的水面折线裁），车里的水不补（车身画在它上面）
  if (opt.solids && !want) {
    m.save();
    m.beginPath();
    list.forEach((cl, q) => {
      const b = box(cl.x0, cl.y0, cl.x1, cl.y1), P = prof2[q], n = P.length / 2, bot = b[1] + b[3];
      m.moveTo(b[0], bot); m.lineTo(b[0], P[1]);
      for (let j = 0; j < n; j++) m.lineTo(P[2 * j], P[2 * j + 1]);
      m.lineTo(b[0] + b[2], P[2 * n - 1]); m.lineTo(b[0] + b[2], bot); m.closePath();
    });
    m.clip();
    m.setTransform(s, 0, 0, s, -ox * s, -oy * s);
    m.beginPath();
    let wx0 = Infinity, wy0 = Infinity, wx1 = -Infinity, wy1 = -Infinity;
    for (const cl of list) { wx0 = Math.min(wx0, cl.wx0); wx1 = Math.max(wx1, cl.wx1); wy0 = Math.min(wy0, cl.wy0); wy1 = Math.max(wy1, cl.top); }
    if (opt.solids(m, wx0 - r, wy0 - r, wx1 + r, wy1 + r)) { m.fillStyle = '#fff'; m.fill(); }
    m.restore();
  }
  if (prof) { const t = now(); prof.stamp = (prof.stamp || 0) + t - t0; t0 = t; }
  // 水体：竖直渐变跟着水面折线走（每两列之间一段，竖向错切，渐变的等色线和水面平行，段和段之间接得上）；
  // source-in：颜色和不透明度都换成渐变的
  // 先在 Gd 上铺满渐变（每团一块，大的先铺），再一次 source-in 贴到遮罩上
  begin(gd, B);
  const G = gd.createLinearGradient(0, 0, 0, DEEP * k * s);
  for (const [p, col] of C.grad) G.addColorStop(p, col);
  gd.fillStyle = G;
  list.map((cl, q) => q).sort((a, b) => list[b].n - list[a].n).forEach(q => {
    const cl = list[q], b = box(cl.x0, cl.y0, cl.x1, cl.y1), P = simplify(profG[q]), n = P.length / 2, L = b[0], Rr = b[0] + b[2];
    gd.save();
    gd.beginPath(); gd.rect(b[0], b[1], b[2], b[3]); gd.clip();
    for (let j = -1; j < n; j++) {
      const ja = Math.max(0, j), jb = Math.min(n - 1, j + 1);
      const xa = j < 0 ? L : P[2 * ja], xb = j >= n - 1 ? Rr : P[2 * jb];
      // 段的左右边对齐到整像素：段和段之间不留缝、不叠一道
      const a0 = Math.round(Math.max(xa, L)), a1 = Math.round(Math.min(xb, Rr));
      if (a1 <= a0) continue;
      const ya = P[2 * ja + 1], yb = P[2 * jb + 1], k1 = xb > xa ? (yb - ya) / (xb - xa) : 0;
      gd.setTransform(1, k1, 0, 1, 0, ya - k1 * xa);   // (x, y) → (x, y + 这段水面在 x 处的高)
      gd.fillRect(a0, b[1] - Math.max(ya, yb) - 2, a1 - a0, b[3] + Math.abs(yb - ya) + 4);
    }
    gd.setTransform(1, 0, 0, 1, 0, 0);
    gd.restore();
  });
  begin(c, B);
  put(c, M, B, 'source-over');
  put(c, Gd, B, 'source-in');
  gd.restore();
  // 水下的光纹（锚在世界里，慢慢往右流）
  if (opt.caustics) {
    const im = opt.caustics, cr = opt.causticsRes || 1, tw = im.width / cr * (k / 37.5) * s, th = im.height / cr * (k / 37.5) * s;
    c.globalCompositeOperation = 'source-atop'; c.globalAlpha = 0.14;
    const t = opt.time || 0, gy = th * 1.7, ph = (((cam.sx(0) - ox) * s + t * 8 * s) % tw + tw) % tw, py = (((cam.sy(0) - oy) * s) % gy + gy) % gy;
    for (let y = py - gy; y < B[1] + B[3]; y += gy) {
      if (y + th < B[1]) continue;
      for (let x = ph - tw; x < B[0] + B[2]; x += tw) if (x + tw > B[0]) c.drawImage(im, x, y, tw, th);
    }
    c.globalAlpha = 1;
  }
  // 白水叠上去（只叠在水体上）
  if (foam) {
    f.globalCompositeOperation = 'source-in'; f.fillStyle = C.foam; f.fillRect(B[0], B[1], B[2], B[3]);
    put(c, F, B, 'source-atop');
    f.restore();
  }
  m.restore(); c.restore();
  ctx.drawImage(Cc, B[0], B[1], B[2], B[3], ox + B[0] / s, oy + B[1] / s, B[2] / s, B[3] / s);
  if (prof) prof.layers = (prof.layers || 0) + now() - t0;
}

// 水面：水面粒子按 x 排好，挨着的（横向 2.6r 内、高低 2r 内）连成一条链，过链上各点画平滑曲线
const SX = [], SY = [];
let surfList = new Int32Array(0);
function drawSurface(ctx, cam, pos, count, r, C, want, t, prep) {
  const k = cam.k, R = BLOB * r * k;
  if (surfList.length < count) surfList = new Int32Array(count * 2);
  let ns = 0;
  for (let i = 0; i < count; i++) { const f = flag[i]; if ((f & (BODY | SURF)) === (BODY | SURF) && (f & HELD) === want) surfList[ns++] = i; }
  if (!ns) return;
  const S = Array.prototype.slice.call(surfList.subarray(0, ns)).sort((a, b) => pos[2 * a] - pos[2 * b]);
  const chains = [];
  for (const i of S) {
    const px = pos[2 * i], py = pos[2 * i + 1];
    let best = null, bd = Infinity;
    for (const ch of chains) {
      if (ch.done) continue;
      const j = ch[ch.length - 1], dx = px - pos[2 * j], dy = Math.abs(py - pos[2 * j + 1]);
      if (dx > 2.6 * r) { ch.done = true; continue; }
      if (dy < 2 * r && dx + dy < bd) { bd = dx + dy; best = ch; }
    }
    if (best) best.push(i); else chains.push([i]);
  }
  const lift = R * 0.9;
  const trace = (ch, dy) => {
    const n = ch.length;
    if (n === 1) { const X = cam.sx(pos[2 * ch[0]]), Y = cam.sy(pos[2 * ch[0] + 1]) - lift + dy; ctx.moveTo(X - R * 0.5, Y + R * 0.15); ctx.quadraticCurveTo(X, Y - R * 0.12, X + R * 0.5, Y + R * 0.15); return; }
    // 粒子一直在抖：高度先按 1-2-1 平滑两遍，线才不毛、不起尖
    for (let a = 0; a < n; a++) { SX[a] = cam.sx(pos[2 * ch[a]]); SY[a] = cam.sy(pos[2 * ch[a] + 1]) - lift + dy; }
    for (let a = 0; a < n; a++) SY[n + a] = (SY[Math.max(0, a - 1)] + 2 * SY[a] + SY[Math.min(n - 1, a + 1)]) / 4;
    for (let a = 0; a < n; a++) SY[a] = (SY[n + Math.max(0, a - 1)] + 2 * SY[n + a] + SY[n + Math.min(n - 1, a + 1)]) / 4;
    for (let a = 0; a < n; a++) SY[n + a] = SY[a];
    ctx.moveTo(SX[0] - R * 0.45, SY[n] + R * 0.2);
    ctx.quadraticCurveTo(SX[0] - R * 0.1, SY[n], SX[0], SY[n]);
    for (let a = 1; a < n - 1; a++) ctx.quadraticCurveTo(SX[a], SY[n + a], (SX[a] + SX[a + 1]) / 2, (SY[n + a] + SY[n + a + 1]) / 2);
    ctx.lineTo(SX[n - 1], SY[2 * n - 1]); ctx.quadraticCurveTo(SX[n - 1] + R * 0.1, SY[2 * n - 1], SX[n - 1] + R * 0.45, SY[2 * n - 1] + R * 0.2);
  };
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // 亮带：水面下一道宽的淡光（只给长的水面：水池、车里的水）
  ctx.beginPath();
  let long = 0;
  for (const ch of chains) if (ch.length >= 4) { trace(ch, 0.16 * k + 2); long++; }
  if (long) { ctx.strokeStyle = C.band; ctx.lineWidth = Math.max(4, 0.26 * k); ctx.stroke(); }
  ctx.beginPath();
  // 只有一两粒、又比这一列的水面低一截的“水面”，是压在桨叶、笔画底下的小气窝，不画（水面上鼓起来的小包照画）
  const pocket = i => { const cl = prep.clusters[clus[i]], j = Math.floor(pos[2 * i] / CW) - cl.c0; return pos[2 * i + 1] < cl.tops[j] - 0.3; };
  for (const ch of chains) if (ch.length >= 3 || !pocket(ch[0])) trace(ch, 0);
  ctx.strokeStyle = C.halo; ctx.lineWidth = 3.5; ctx.stroke();
  ctx.strokeStyle = C.line; ctx.lineWidth = 1.4; ctx.stroke();
  // 水面反光：按位置和时间挑几个水面粒子闪一下
  ctx.fillStyle = C.glint;
  const tk = Math.floor(t * 2.5);
  for (let n = 0; n < ns; n++) {
    const i = surfList[n], px = pos[2 * i], gx = Math.round(px / (3 * r));
    if (hash(gx, tk) > 0.08) continue;
    const L = (0.2 + 0.25 * hash(gx, 7)) * k;
    ctx.globalAlpha = Math.sin((t * 2.5 - tk) * Math.PI);
    ctx.fillRect(cam.sx(px) - L / 2, cam.sy(pos[2 * i + 1]) - lift + 2, L, 1.5);
  }
  ctx.globalAlpha = 1;
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
}

// 水滴：往下快落的是雨（细雨丝），别的是水珠（亮的圆点 + 顺着速度的一小截尾巴）
function drawDrops(ctx, cam, pos, count, r, C, vel) {
  const k = cam.k, rw = Math.max(1, 0.035 * k), dr = Math.max(1.2, 0.058 * k);
  // 雨丝：一条路径
  ctx.beginPath();
  let n = 0;
  for (let i = 0; vel && i < count; i++) {
    if (flag[i] !== DROP) continue;
    const vx = vel[2 * i], vy = vel[2 * i + 1];
    if (!isRain(vx, vy)) continue;
    const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]), L = Math.min(0.7, -vy * 0.07) * k / -vy;
    ctx.moveTo(X, Y); ctx.lineTo(X - vx * L, Y - vy * L);
    n++;
  }
  if (n) { ctx.strokeStyle = C.rain; ctx.lineWidth = rw; ctx.stroke(); }
  // 水珠的尾巴
  ctx.beginPath();
  n = 0;
  for (let i = 0; vel && i < count; i++) {
    if (flag[i] !== DROP) continue;
    const vx = vel[2 * i], vy = vel[2 * i + 1], sp = Math.hypot(vx, vy);
    if (sp < 1 || isRain(vx, vy)) continue;
    const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]), L = Math.min(0.6, sp * 0.06) * k / sp;
    ctx.moveTo(X, Y); ctx.lineTo(X - vx * L, Y + vy * L);
    n++;
  }
  if (n) { ctx.strokeStyle = C.dropTail; ctx.lineWidth = dr * 1.3; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineCap = 'butt'; }
  // 水珠（雨丝的头也点一下）
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    if (flag[i] !== DROP) continue;
    const X = cam.sx(pos[2 * i]), Y = cam.sy(pos[2 * i + 1]);
    if (vel && isRain(vel[2 * i], vel[2 * i + 1])) { ctx.rect(X - rw * 0.7, Y - rw * 0.7, rw * 1.4, rw * 1.6); continue; }
    ctx.moveTo(X + dr, Y); ctx.arc(X, Y, dr, 0, Math.PI * 2);
  }
  ctx.fillStyle = C.drop; ctx.fill();
}

// 落地的水花：一道往两边散开的短亮线，两颗往上溅、落回去的小水珠（每个水花溅的方向、高低不一样），SPLASH_T 秒淡掉
function drawSplash(ctx, cam, S, n, now, C) {
  const k = cam.k, rw = Math.max(1, 0.03 * k), dr = Math.max(0.8, 0.032 * k);
  ctx.save();
  ctx.strokeStyle = C.rain; ctx.fillStyle = C.drop; ctx.lineWidth = rw;
  for (let j = 0; j < n; j++) {
    const age = now - S[3 * j + 2];
    if (age < 0 || age > SPLASH_T) continue;
    const x = S[3 * j], y = S[3 * j + 1], X = cam.sx(x), Y = cam.sy(y), w = (0.05 + 0.6 * age) * k;
    ctx.globalAlpha = 1 - age / SPLASH_T;
    ctx.beginPath(); ctx.moveTo(X - w, Y); ctx.lineTo(X + w, Y); ctx.stroke();
    ctx.beginPath();
    for (let m = -1; m <= 1; m += 2) {
      const vx = m * (0.4 + 0.6 * hash(x * 7.3 + m, y)), vy = 0.8 + 0.9 * hash(y * 5.1, x + m);
      const px = X + vx * age * k, py = Y - Math.max(0, vy * age - 5 * age * age) * k;
      ctx.moveTo(px + dr, py); ctx.arc(px, py, dr, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.restore();
}

function drawWater(ctx, cam, pos, count, radius, opt) {
  opt = opt || {};
  const rect = opt.rect, r = radius, C = colors(opt.theme || 'c1'), prof = opt.prof;
  if (rect && opt.splashes && opt.part !== 'held') drawSplash(ctx, cam, opt.splash, opt.splashes, opt.now || 0, C);
  if (!count || !rect) return;
  let t0 = prof ? now() : 0;
  let prep = opt.prep;
  if (!prep || prep.pos !== pos || prep.count !== count) {
    prep = prepare(cam, pos, count, radius, opt);
    if (prof) prof.classify = (prof.classify || 0) + now() - t0;
  }
  if (!prep.vis) return;
  const part = opt.part, wants = part === 'held' ? [HELD] : part === 'rest' ? [0] : [HELD, 0];
  ctx.save();
  if (opt.clip) opt.clip(ctx);
  for (const want of wants) {
    if (want === HELD ? !prep.held : prep.body === prep.held) continue;
    drawBody(ctx, cam, pos, count, r, opt, C, prep, want, prof);
    t0 = prof ? now() : 0;
    drawSurface(ctx, cam, pos, count, r, C, want, opt.time || 0, prep);
    if (prof) prof.surface = (prof.surface || 0) + now() - t0;
  }
  if (part !== 'held' && prep.drops) {
    t0 = prof ? now() : 0;
    drawDrops(ctx, cam, pos, count, r, C, opt.vel);
    if (prof) prof.drops = (prof.drops || 0) + now() - t0;
  }
  ctx.restore();
}

module.exports = { drawWater, prepare };
