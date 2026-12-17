// 毛笔字：把笔画中线（起笔→收笔的折线）画成毛笔字。纯计算 + 2D 画布，不依赖游戏、平台或引擎，
// 微信小游戏的 Canvas、Cocos 里画到 2D 画布再当贴图、node 的 @napi-rs/canvas 都能用。
//
// 坐标：字形中线 strokes1024 是 [[[x,y],...], ...]，0–1024、y 向下（makemeahanzi 的 medians，按笔顺，每笔起笔→收笔）。
// createCanvas(w, h)：画布工厂，返回有 getContext('2d') 的画布（宽高已设好）。
//
//   renderGlyph(createCanvas, strokes1024, sizePx, color, opt) → { canvas, w, h, ax, ay, scale, ms }
//       把字画到新画布（透明底），1024 字框 = sizePx 像素。(ax, ay) 是字形点 (512, 450) 在画布上的像素位置，
//       在屏幕上把这一点对准字的中心即可。opt.width 平均笔画宽（像素，默认 sizePx × 0.08）；opt.canvas 复用的画布
//   renderShape(createCanvas, shape, pxPerMeter, color, opt) → { canvas, w, h, ox, oy, scale, ms }
//       shape.js 的字形（shape.strokes 米、y 向上，shape.th 半宽），平均笔画宽 = shape.th × 2。
//       (ox, oy) 是形状原点（刚体中心）在画布上的像素位置（y 向下）；Cocos 的锚点 = (ox / w, 1 - oy / h)。
//       opt.raw 原始 0–1024 中线（数组或返回数组的函数，判断笔画类型更准）；opt.canvas 复用的画布
//   drawGlyph(ctx, strokes1024, cx, cy, sizePx, color, opt)   直接画到 ctx（没有飞白和纸纹，它们要在透明底上擦墨）
//       opt.width 平均笔画宽；opt.px 一个设备像素是几个 ctx 单位（默认 0.5）
//   drawShape(ctx, shape, x, y, k, angle, color, opt)         直接画 shape：放在 (x, y)，每米 k 像素，转 angle 弧度
//   trail(ctx, points, opt)        写字板的笔迹：按点的间距当书写速度，慢粗快细，起笔顿，快速收笔出锋。
//       opt.width 基准笔画宽；opt.color；opt.live 笔还没抬起（收笔画成圆头）；opt.em 写字框大小；opt.alpha；opt.px
//   stroke(ctx, pts, width, color, opt)   一笔装饰笔触。opt.end 收笔：'auto' | 'round' | 'heng' | 'taper' | 'pie' | 'na'
//       | 'needle' | 'dot' | 'hook'；opt.em 字框大小；opt.w 每点粗细倍数；opt.head false 不顿笔；opt.taper 出锋长度；
//       opt.halo false 不洇墨；opt.alpha；opt.fade 收笔淡多少；opt.dry 飞白 0–1（只在 opt.offscreen 为 true，即 ctx 是透明底画布时画）
//   createCache({ createCanvas, maxEntries, maxPixels }) → { glyph(strokes, sizePx, color, opt), shape(shape, pxPerMeter, color, opt),
//       stats(), clear() }   可选的 LRU 贴图缓存，淘汰的画布会复用；出错返回 null（调用方退回 drawGlyph / drawShape）
//   tier(px)       尺寸档（每档差 2^(1/3) 倍，向上取），缓存用它取整，换尺寸不至于每帧生成新贴图
// 只用基本的画布接口：路径、arc、线性渐变、drawImage、globalCompositeOperation（不支持就不画飞白和纸纹）。

// ---------- 小工具 ----------
const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const gauss = (d, w) => Math.exp(-(d * d) / (w * w));
const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));
const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

function hash32(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}
// 一维值噪声，0–1
function noise(x, seed) {
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  const a = hash32(i * 374761393 + seed) / 4294967296, b = hash32((i + 1) * 374761393 + seed) / 4294967296;
  return a + (b - a) * u;
}
function rng(seed) {
  let s = hash32(seed >>> 0) || 0x9e3779b9;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
function strHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function strokesKey(strokes) {
  let h = 2166136261 ^ strokes.length;
  for (const s of strokes) {
    h = Math.imul(h ^ s.length, 16777619);
    for (const p of s) { h = Math.imul(h ^ (p[0] * 7 | 0), 16777619); h = Math.imul(h ^ (p[1] * 13 | 0), 16777619); }
  }
  return h >>> 0;
}

// 颜色 → [r,g,b,a]；认不出返回 null（就不做浓淡，直接用原色）
const colorCache = new Map();
function parseColor(c) {
  if (colorCache.has(c)) return colorCache.get(c);
  let out = null;
  const s = String(c).trim();
  let m;
  if (s[0] === '#') {
    const h = s.slice(1);
    if (h.length === 3) out = [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16), 1];
    else if (h.length === 6 || h.length === 8) out = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  } else if ((m = /^rgba?\(([^)]+)\)$/.exec(s))) {
    const p = m[1].split(',').map(Number);
    out = [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  if (out && out.some(v => isNaN(v))) out = null;
  if (colorCache.size > 200) colorCache.clear();
  colorCache.set(c, out);
  return out;
}
const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.round(clamp(a, 0, 1) * 1000) / 1000 + ')';

// 道格拉斯-普克简化，返回保留的点序号
function dpKeep(p, eps) {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack = [0, p.length - 1];
  while (stack.length) {
    const b = stack.pop(), a = stack.pop();
    const ax = p[a][0], ay = p[a][1], dx = p[b][0] - ax, dy = p[b][1] - ay, L = Math.hypot(dx, dy) || 1e-9;
    let m = 0, k = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dx * (ay - p[i][1]) - (ax - p[i][0]) * dy) / L;
      if (d > m) { m = d; k = i; }
    }
    if (k >= 0 && m > eps) { keep[k] = 1; stack.push(a, k, k, b); }
  }
  const out = [];
  for (let i = 0; i < p.length; i++) if (keep[i]) out.push(i);
  return out;
}

// ---------- 判断笔画类型 ----------
// pts：[[x,y],...]（y 向下），em：字框边长，top：字框上沿 y。
// 返回 { pts, idx（保留的点在原数组里的序号）, entry（切入段终点序号，0 = 没有）, corners: [{i, turn}], end, hookAt, L, em }
function analyze(pts, em, top, wantEnd) {
  const q = [pts[0]], idx = [0];
  const tiny = em * 0.004;
  for (let i = 1; i < pts.length; i++) {
    const a = q[q.length - 1], b = pts[i];
    if (Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) > tiny) { q.push(b); idx.push(i); }
    else if (i === pts.length - 1 && q.length > 1) { q[q.length - 1] = b; idx[idx.length - 1] = i; }
  }
  const info = { pts: q, idx, entry: 0, corners: [], end: 'round', hookAt: -1, L: 0, em };
  if (q.length < 2) { info.end = 'dot'; return info; }
  for (let i = 1; i < q.length; i++) info.L += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
  const L = info.L;
  // 判断转折用简化过的折线（手写的点很密）
  const key = q.length > 3 ? dpKeep(q, em * 0.012) : q.map((_, i) => i);
  const n = key.length, ang = [], len = [];
  for (let i = 1; i < n; i++) {
    const a = q[key[i - 1]], b = q[key[i]];
    len.push(Math.hypot(b[0] - a[0], b[1] - a[1]));
    ang.push(Math.atan2(b[1] - a[1], b[0] - a[0]));
  }
  const turn = i => wrapA(ang[i] - ang[i - 1]);   // 简化折线第 i 个顶点处的转角（带方向）
  // 起笔切入：开头一小段和后面方向不同
  if (n >= 3 && len[0] < 0.11 * em && Math.abs(turn(1)) > 25 * DEG && len[0] < 0.4 * L) info.entry = key[1];
  // 转折：单个转角大，或挨得很近的几个同向转角加起来大（比如横折的“肩”）
  let i = 1;
  if (info.entry) {
    if (Math.abs(turn(1)) > 50 * DEG) info.corners.push({ i: key[1], turn: Math.abs(turn(1)) });
    i = 2;
  }
  while (i < n - 1) {
    let t = turn(i), best = i, j = i;
    while (j + 1 < n - 1 && len[j] < 0.045 * em && Math.sign(turn(j + 1)) === Math.sign(t) && Math.abs(turn(j + 1)) > 12 * DEG) {
      j++; t += turn(j);
      if (Math.abs(turn(j)) > Math.abs(turn(best))) best = j;
    }
    if (Math.abs(t) > (j > i ? 55 : 50) * DEG) info.corners.push({ i: key[best], turn: Math.abs(t) });
    i = j + 1;
  }
  if (wantEnd && wantEnd !== 'auto') { info.end = wantEnd; if (wantEnd === 'hook') info.hookAt = key[Math.max(0, n - 2)]; return info; }
  const nc = info.corners.length - (info.entry && info.corners.length && info.corners[0].i === info.entry ? 1 : 0);
  // 点：很短；或者不长、斜着往下（右点、左点）
  const d0 = Math.atan2(q[q.length - 1][1] - q[0][1], q[q.length - 1][0] - q[0][0]) / DEG;
  if ((L < 0.15 * em && nc <= 1) || (nc === 0 && ((L < 0.25 * em && d0 >= 22 && d0 <= 66) || (L < 0.2 * em && d0 >= 98 && d0 <= 150) || (L < 0.235 * em && d0 >= 98 && d0 <= 112)))) {
    info.end = 'dot'; return info;
  }
  // 最后一段（最后一个转折之后）
  const lastC = info.corners.length ? info.corners[info.corners.length - 1] : null;
  const s0 = lastC ? lastC.i : info.entry;
  const a = q[s0], b = q[q.length - 1];
  const dir = Math.atan2(b[1] - a[1], b[0] - a[0]) / DEG;
  let lastLen = 0;
  for (let k = s0 + 1; k < q.length; k++) lastLen += Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]);
  // 钩：最后一个转折急、后面很短
  if (lastC && lastC.i !== info.entry && lastLen < 0.24 * em && lastLen < 0.45 * L && lastC.turn > 50 * DEG) { info.end = 'hook'; info.hookAt = lastC.i; return info; }
  // 钩：最后一小段朝上，和前面方向差得多（弯钩、横折弯钩）
  if (n >= 3 && L > 0.35 * em && !(d0 < -30 && d0 > -150)) {
    const dl = ang[n - 2] / DEG, dp = ang[n - 3] / DEG;
    if (dl > -150 && dl < -30 && Math.abs(wrapA((dl - dp) * DEG)) > 30 * DEG && len[n - 2] < 0.25 * em) { info.end = 'hook'; info.hookAt = key[n - 2]; return info; }
  }
  const endY = (b[1] - top) / em;
  if (dir >= -40 && dir <= 25) {
    info.end = 'heng';
    // 平捺：长，后半段有一截明显往右下走
    if (L > 0.5 * em) {
      let acc = 0;
      for (let k = 0; k < n - 1; k++) {
        if (key[k] < s0) continue;
        const d = ang[k] / DEG;
        if (acc + len[k] / 2 > 0.4 * lastLen && d > 16 && d < 70 && len[k] > 0.12 * em) { info.end = 'na'; break; }
        acc += len[k];
      }
    }
  } else if (dir > 25 && dir <= 66) info.end = lastLen > 0.25 * em ? 'na' : 'round';
  else if (dir > 66 && dir <= 112) info.end = (nc === 0 && lastLen > 0.4 * em && endY > 0.72) ? 'needle' : 'round';
  else if (dir > 112 || dir < -145) info.end = 'pie';
  else info.end = 'taper';     // 往上挑：提
  return info;
}

// ---------- 几何：中线 → 采样点 + 两侧半宽 ----------
// 返回 { n, x, y, tx, ty, s, ra, rb, wet, pieces: [[i0,i1],...], joints: [{i, turn}], fix, L, R, end }
// ra 是法线 n=(-ty,tx) 那一侧（沿笔画方向看的右手边）的半宽，rb 是另一侧
function chaikin(v, it) {
  for (let k = 0; k < it && v.length > 2; k++) {
    const o = [v[0]];
    for (let i = 0; i < v.length - 1; i++) {
      const a = v[i], b = v[i + 1];
      if (i > 0) o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25]);
      if (i < v.length - 2) o.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]);
    }
    o.push(v[v.length - 1]);
    v = o;
  }
  return v;
}

const TAPERS = { pie: 1, na: 1, needle: 1, taper: 1, hook: 1 };

function build(info, R, opt) {
  opt = opt || {};
  const em = info.em, end = info.end, seed = opt.seed || 1;
  const wIn = opt.w;
  // 点：[x, y, 粗细倍数]
  const v = info.pts.map((p, i) => [p[0], p[1], wIn ? wIn[Math.min(wIn.length - 1, info.idx ? info.idx[i] : i)] : 1]);
  let entryIdx = info.entry || 0, hookAt = info.hookAt;
  const cornerAt = new Map();
  for (const c of info.corners) cornerAt.set(c.i, c.turn);
  // 起笔：中线自己没有“切入”的那一小段，就补一个从左上方切入的点（毛笔落纸的顿）
  if (!entryIdx && end !== 'dot' && end !== 'na' && opt.head !== false) {
    const dx = v[1][0] - v[0][0], dy = v[1][1] - v[0][1], d = Math.hypot(dx, dy) || 1;
    const ex = 0.6, ey = 0.8;
    const cos = (ex * dx + ey * dy) / d;
    const elen = R * (0.85 + 0.3 * (1 - Math.abs(cos)));
    v.unshift([v[0][0] - ex * elen, v[0][1] - ey * elen, v[0][2]]);
    const shifted = new Map();
    for (const [i, t] of cornerAt) shifted.set(i + 1, t);
    const t0 = Math.acos(clamp(cos, -1, 1));
    if (t0 > 50 * DEG) shifted.set(1, t0);
    cornerAt.clear();
    for (const [i, t] of shifted) cornerAt.set(i, t);
    entryIdx = 1;
    if (hookAt >= 0) hookAt++;
  }
  // 按转折切成几段，每段单独平滑
  const cuts = Array.from(cornerAt.keys()).filter(i => i > 0 && i < v.length - 1).sort((a, b) => a - b);
  const bounds = [0].concat(cuts, [v.length - 1]);
  const ds = clamp(R * 0.5, 0.6, 4);
  const X = [], Y = [], Wm = [], S = [], pieces = [], joints = [];
  const vS = new Array(v.length).fill(0);   // 原始顶点对应的弧长
  let s = 0;
  for (let p = 0; p < bounds.length - 1; p++) {
    const b0 = bounds[p], b1 = bounds[p + 1];
    let seg = v.slice(b0, b1 + 1);
    let acc = 0;
    vS[b0] = 0;
    for (let k = b0 + 1; k <= b1; k++) { acc += Math.hypot(v[k][0] - v[k - 1][0], v[k][1] - v[k - 1][1]); vS[k] = acc; }
    if (seg.length > 2) seg = chaikin(seg, 2);
    const i0 = X.length;
    X.push(seg[0][0]); Y.push(seg[0][1]); Wm.push(seg[0][2]); S.push(s);
    let carry = 0;
    for (let i = 1; i < seg.length; i++) {
      const a = seg[i - 1], b = seg[i];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-6) continue;
      let t = ds - carry;
      while (t < l - ds * 0.3) {
        const f = t / l;
        const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
        s += Math.hypot(x - X[X.length - 1], y - Y[Y.length - 1]);
        X.push(x); Y.push(y); Wm.push(a[2] + (b[2] - a[2]) * f); S.push(s);
        t += ds;
      }
      carry = l - (t - ds);
    }
    const last = seg[seg.length - 1];
    s += Math.hypot(last[0] - X[X.length - 1], last[1] - Y[Y.length - 1]);
    X.push(last[0]); Y.push(last[1]); Wm.push(last[2]); S.push(s);
    pieces.push([i0, X.length - 1]);
    if (p > 0) joints.push({ i: i0, turn: cornerAt.get(b0) || 0 });
    // 原始顶点弧长按平滑后的长度缩放
    const f = (s - S[i0]) / (acc || 1);
    for (let k = b0 + 1; k <= b1; k++) vS[k] = S[i0] + vS[k] * f;
    vS[b0] = S[i0];
  }
  const n = X.length, L = S[n - 1] || 1e-6;
  // 切线
  const TX = new Float64Array(n), TY = new Float64Array(n);
  for (const [i0, i1] of pieces) {
    for (let i = i0; i <= i1; i++) {
      const a = Math.max(i0, i - 1), b = Math.min(i1, i + 1);
      const dx = X[b] - X[a], dy = Y[b] - Y[a], d = Math.hypot(dx, dy) || 1;
      TX[i] = dx / d; TY[i] = dy / d;
    }
  }
  const sEntry = entryIdx ? vS[entryIdx] : 0;
  const sHook = hookAt >= 0 ? vS[hookAt] : L;
  const jointS = joints.map(j => S[j.i]);
  const pieceLen = pieces.map(([a, b]) => S[b] - S[a]);
  // 出锋长度
  let T = 0;
  if (end === 'needle') T = Math.min(L * 0.45, em * 0.3);
  else if (end === 'pie') T = Math.max(L * 0.6, Math.min(L, R * 4));
  else if (end === 'taper') T = Math.max(L * 0.7, Math.min(L, R * 4));
  else if (end === 'hook') T = (L - sHook) + R * 0.5;
  if (opt.taper) T = Math.min(L, opt.taper);
  const taperPow = end === 'needle' ? 1.3 : end === 'hook' ? 0.8 : 0.95;
  // 半宽
  const RA = new Float64Array(n), RB = new Float64Array(n), WET = new Float64Array(n);
  const sa = seed * 7 + 11, sb = seed * 13 + 5;
  const lam = Math.max(R * 2.4, 2), lam2 = Math.max(R * 0.7, 1);
  let pc = 0;
  for (let i = 0; i < n; i++) {
    const si = S[i];
    let f = 1, wet = 0, fa = 1, fb = 1;
    // 横细竖粗：毛笔斜着拿，竖画比横画粗一点
    f *= 0.9 + 0.2 * Math.abs(TY[i]);
    if (end === 'dot') {
      // 点：尖头落笔，越按越重，圆头收
      f *= 0.3 + 1.05 * Math.pow(smooth(si / (L * 0.62)), 0.8);
      wet = gauss(L - si, R * 1.4);
    } else if (end === 'na') {
      // 捺：起笔轻，越走越重，到捺脚最重，再出锋；捺脚上沿先收，下沿平
      const k = si / L;
      f *= k < 0.8 ? 0.5 + 0.85 * smooth(k / 0.8) : 1.35 * Math.pow(Math.max(0, 1 - (k - 0.8) / 0.2), 0.7);
      if (k > 0.7) { const u = (k - 0.7) / 0.3; fb *= 1 - 0.4 * smooth(u); fa *= 1 + 0.15 * Math.sin(Math.PI * clamp(u, 0, 1)); }
      wet = gauss(k - 0.8, 0.12) * 0.7;
    } else if (sEntry > 0) {
      // 起笔：切入那一小段从细到粗，落定处顿一下
      if (si < sEntry) f *= 0.32 + 0.84 * smooth(si / sEntry);
      else f *= 1 + 0.16 * (1 - smooth((si - sEntry) / (R * 2.2)));
      wet = gauss(si - sEntry, R * 1.5);
    } else {
      f *= 1 + 0.16 * gauss(si, R * 1.6);
      wet = gauss(si, R * 1.6);
    }
    // 行笔：长画中段略细
    while (pc < pieces.length - 1 && i > pieces[pc][1]) pc++;
    if (pieceLen[pc] > R * 7) f *= 1 - 0.08 * Math.sin(Math.PI * clamp((si - S[pieces[pc][0]]) / pieceLen[pc], 0, 1));
    // 转折：顿笔加粗
    for (let j = 0; j < joints.length; j++) {
      const d = si - jointS[j];
      if (d > R * 4 || d < -R * 4) continue;
      const g = gauss(d, R * 1.2);
      f *= 1 + 0.18 * clamp(joints[j].turn / (90 * DEG), 0.4, 1.2) * g;
      if (g > wet) wet = g;
    }
    // 收笔
    const fromEnd = L - si;
    if (end === 'heng') {
      f *= 1 + 0.2 * gauss(fromEnd - R * 1.1, R);
      fb *= 1 + 0.1 * gauss(fromEnd - R * 1.3, R * 0.9);   // 横收笔：上沿鼓一点
      wet = Math.max(wet, gauss(fromEnd, R * 1.6));
    } else if (end === 'round') {
      f *= 1 + 0.14 * gauss(fromEnd - R * 0.9, R * 0.9);
      wet = Math.max(wet, gauss(fromEnd, R * 1.4));
    } else if (T > 0) {
      const u = clamp((si - (L - T)) / T, 0, 1);
      f *= 0.04 + 0.96 * Math.pow(1 - u, taperPow);
    }
    if (wIn) f *= Wm[i];
    // 边缘不齐：两侧各自的低频起伏 + 细碎的纤维
    const na = 1 + 0.08 * (noise(si / lam, sa) - 0.5) + 0.04 * (noise(si / lam2, sa + 99) - 0.5);
    const nb = 1 + 0.08 * (noise(si / lam, sb) - 0.5) + 0.04 * (noise(si / lam2, sb + 99) - 0.5);
    RA[i] = R * f * fa * na;
    RB[i] = R * f * fb * nb;
    WET[i] = wet;
  }
  const g = { n, x: Float64Array.from(X), y: Float64Array.from(Y), tx: TX, ty: TY, s: Float64Array.from(S), ra: RA, rb: RB, wet: WET, pieces, joints, L, R, end, seed, em, dry: 0, sHook };
  clampInner(g);
  return g;
}

// 弯得太急的地方，内侧半宽不能超过曲率半径，否则轮廓会翻过来；超了的地方补一个圆
function clampInner(g) {
  const { n, x, y, tx, ty, ra, rb } = g;
  const ka = g.ka || (g.ka = new Float64Array(n)), kb = g.kb || (g.kb = new Float64Array(n));
  ka.fill(1e9); kb.fill(1e9);
  for (const [i0, i1] of g.pieces) {
    for (let i = i0 + 1; i < i1; i++) {
      const cr = tx[i - 1] * ty[i + 1] - ty[i - 1] * tx[i + 1];
      const dt = Math.atan2(cr, tx[i - 1] * tx[i + 1] + ty[i - 1] * ty[i + 1]);
      if (Math.abs(dt) < 1e-3) continue;
      const rho = Math.hypot(x[i + 1] - x[i - 1], y[i + 1] - y[i - 1]) / Math.abs(dt) * 0.96;
      if (dt > 0) ka[i] = rho; else kb[i] = rho;
    }
  }
  g.fix = [];
  let lastFix = -9;
  for (let i = 0; i < n; i++) {
    const r = Math.max(ra[i], rb[i]);
    if (r > Math.min(ka[i], kb[i]) * 1.12 && i - lastFix > 1) { g.fix.push(i); lastFix = i; }
  }
}

// ---------- 路径 ----------
// 把一笔的轮廓加进当前路径（都按同一方向绕，非零规则下叠在一起不会挖空）。
// ext：半宽额外加多少（洇墨用）；wetK：湿的地方再加多少倍 R；jit：外扩部分的起伏；step：隔几个点取一个
function addOutline(ctx, g, ext, wetK, jit, step) {
  const { x, y, tx, ty, ra, rb, wet, ka, kb, s } = g;
  const R = g.R, js = g.seed * 3 + 17, jl = Math.max(R * 0.55, 1);
  let E = null;
  if (ext || wetK) {
    E = new Float64Array(g.n);
    for (let i = 0; i < g.n; i++) {
      let e = ext + wetK * wet[i] * R;
      if (jit) e *= 1 - jit + 2 * jit * noise(s[i] / jl, js);
      E[i] = e;
    }
  }
  const A = i => Math.min(ra[i] + (E ? E[i] : 0), ka[i]);
  const B = i => Math.min(rb[i] + (E ? E[i] : 0), kb[i]);
  step = step || 1;
  const last = g.pieces.length - 1;
  for (let p = 0; p <= last; p++) {
    const [i0, i1] = g.pieces[p];
    // B 侧（法线反方向）往前
    let b = B(i0);
    ctx.moveTo(x[i0] + ty[i0] * b, y[i0] - tx[i0] * b);
    for (let i = i0 + step; i < i1; i += step) { b = B(i); ctx.lineTo(x[i] + ty[i] * b, y[i] - tx[i] * b); }
    b = B(i1);
    ctx.lineTo(x[i1] + ty[i1] * b, y[i1] - tx[i1] * b);
    // 收笔的圆头
    let a = A(i1);
    if (p === last) capArc(ctx, x[i1], y[i1], tx[i1], ty[i1], b, a, true);
    // A 侧往回
    ctx.lineTo(x[i1] - ty[i1] * a, y[i1] + tx[i1] * a);
    for (let i = i1 - step; i > i0; i -= step) { a = A(i); ctx.lineTo(x[i] - ty[i] * a, y[i] + tx[i] * a); }
    a = A(i0);
    ctx.lineTo(x[i0] - ty[i0] * a, y[i0] + tx[i0] * a);
    if (p === 0) capArc(ctx, x[i0], y[i0], tx[i0], ty[i0], a, B(i0), false);
    ctx.closePath();
  }
  // 转折处补一个圆，略往外偏，像顿笔的“肩”
  for (const j of g.joints) {
    const i = j.i, e = E ? E[i] : 0;
    const r = Math.max(ra[i], rb[i], ra[i - 1], rb[i - 1]);
    const ox = tx[i - 1] - tx[i], oy = ty[i - 1] - ty[i], ol = Math.hypot(ox, oy) || 1;
    const sh = r * 0.2 * clamp(j.turn / (90 * DEG), 0, 1);
    disc(ctx, x[i] + ox / ol * sh, y[i] + oy / ol * sh, r + e);
  }
  for (const i of g.fix) disc(ctx, x[i], y[i], Math.max(ra[i], rb[i]) + (E ? E[i] : 0));
}

function disc(ctx, cx, cy, r) {
  if (!(r > 0.05)) return;
  ctx.moveTo(cx + r, cy);
  ctx.arc(cx, cy, r, 0, Math.PI * 2, false);
}

// 半圆头：front 为 true 是收笔（从 B 侧绕到前面再到 A 侧），否则是起笔（从 A 侧绕到后面到 B 侧）
function capArc(ctx, cx, cy, tx, ty, r0, r1, front) {
  const r = Math.max(r0, r1);
  const m = r < 1.2 ? 2 : r < 3 ? 3 : r < 8 ? 5 : 8;
  const nx = -ty, ny = tx;
  for (let k = 1; k < m; k++) {
    const ph = Math.PI * k / m, c = Math.cos(ph), sn = Math.sin(ph);
    const rr = r0 + (r1 - r0) * (k / m);
    const dx = front ? -nx * c + tx * sn : nx * c - tx * sn;
    const dy = front ? -ny * c + ty * sn : ny * c - ty * sn;
    ctx.lineTo(cx + dx * rr, cy + dy * rr);
  }
}

// ---------- 飞白：笔画后段顺着笔走的几道白丝（在透明底的画布上擦墨） ----------
function dryStreaks(ctx, g, px) {
  const L = g.L, R = g.R;
  if (g.dry <= 0 || R < 1.5 * px || L < R * 5) return;
  const { n, x, y, tx, ty, ra, rb, s } = g;
  const rand = rng(g.seed * 31 + 7);
  const hook = g.end === 'hook', taper = !!TAPERS[g.end] && !hook;
  const sEnd = hook ? g.sHook - R * 1.2 : L;     // 钩：飞白只在钩前面那一长段
  const pieceStart = new Uint8Array(n);
  for (let p = 1; p < g.pieces.length; p++) pieceStart[g.pieces[p][0]] = 1;
  const cnt = Math.round((taper ? 3 + rand() * 4 : 2 + rand() * 2) * clamp(R / (3 * px), 0.6, 1.3));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let k = 0; k < cnt; k++) {
    const c = (rand() * 2 - 1) * 0.8;
    const s0 = taper ? L * (0.45 + rand() * 0.3) : sEnd * (0.3 + rand() * 0.35);
    const s1 = taper ? L : Math.min(sEnd - R * 1.8, s0 + sEnd * (0.12 + rand() * 0.3));
    const lw = Math.max(0.55 * px, R * (0.05 + rand() * 0.13));
    const al = clamp((0.3 + rand() * 0.55) * g.dry, 0, 0.9);
    const mid = s0 + (s1 - s0) * (0.35 + rand() * 0.3);
    if (s1 - s0 < R * 1.5) continue;
    // 前半淡、后半浓：两段各画一次
    for (let pass = 0; pass < 2; pass++) {
      const a = pass ? mid : s0;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < n; i++) {
        if (s[i] < a) continue;
        if (s[i] > s1 || (started && pieceStart[i])) break;   // 不跨过转折
        const r = c >= 0 ? ra[i] : rb[i];
        if (r * (1 - Math.abs(c)) < lw * 0.45) break;      // 太细了，留着笔尖
        const off = c * r;
        const qx = x[i] - ty[i] * off, qy = y[i] + tx[i] * off;
        if (started) ctx.lineTo(qx, qy); else { ctx.moveTo(qx, qy); started = true; }
      }
      if (!started) break;
      ctx.lineWidth = pass ? lw : lw * 0.7;
      ctx.strokeStyle = 'rgba(0,0,0,' + (al * (pass ? 0.6 : 0.5)).toFixed(3) + ')';
      ctx.stroke();
    }
  }
}

// ---------- 画一组笔画 ----------
// geoms：build() 的结果。opt.px：一个设备像素是多少单位；opt.offscreen：ctx 是透明底的画布，可以擦墨画飞白
function paint(ctx, geoms, color, opt) {
  opt = opt || {};
  const rgb = parseColor(color);
  const a0 = (rgb ? rgb[3] : 1) * (opt.alpha == null ? 1 : opt.alpha);
  const px = opt.px || 1;
  // 洇墨：湿的地方（起笔、转折、回锋）往外渗的一层淡晕，加上贴着边的一圈软边
  if (opt.halo !== false && rgb) {
    ctx.beginPath();
    for (const g of geoms) addOutline(ctx, g, g.R * 0.1 + 0.8 * px, 0.3, 0.6, 2);
    ctx.fillStyle = rgba(rgb, a0 * 0.05);
    ctx.fill();
    ctx.beginPath();
    for (const g of geoms) addOutline(ctx, g, g.R * 0.03 + 0.45 * px, 0.08, 0.4, 2);
    ctx.fillStyle = rgba(rgb, a0 * 0.22);
    ctx.fill();
  }
  const canErase = !!opt.offscreen && setComposite(ctx, 'destination-out');
  if (canErase) ctx.globalCompositeOperation = 'source-over';
  // 墨：每笔从起笔浓到收笔淡；画完一笔马上擦出它的飞白（后面的笔画会盖在上面）
  for (const g of geoms) {
    ctx.beginPath();
    addOutline(ctx, g, 0, 0, 0, 1);
    const x0 = g.x[0], y0 = g.y[0], x1 = g.x[g.n - 1], y1 = g.y[g.n - 1];
    if (rgb && Math.hypot(x1 - x0, y1 - y0) > g.R) {
      const fade = opt.fade == null ? clamp(0.06 + 0.17 * g.L / (g.em || g.L * 2), 0.06, 0.2) : opt.fade;
      const gr = ctx.createLinearGradient(x0, y0, x1, y1);
      gr.addColorStop(0, rgba(rgb, a0));
      gr.addColorStop(0.35, rgba(rgb, a0 * (1 - fade * 0.3)));
      gr.addColorStop(1, rgba(rgb, a0 * (1 - fade)));
      ctx.fillStyle = gr;
    } else ctx.fillStyle = rgb ? rgba(rgb, a0) : color;
    ctx.fill();
    if (canErase && g.dry > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      dryStreaks(ctx, g, px);
      ctx.globalCompositeOperation = 'source-over';
    }
  }
}

// 设置合成方式；不支持就返回 false
function setComposite(ctx, op) {
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = op;
  const ok = ctx.globalCompositeOperation === op;
  if (!ok) ctx.globalCompositeOperation = prev;
  return ok;
}

// 纸纹：在画布上擦掉一点点墨，显出纸的纤维和墨里的颗粒
let grainTile = null;
function grain(createCanvas, ctx, w, h, seed, strength) {
  if (grainTile === null) grainTile = makeGrain(createCanvas) || false;
  if (!grainTile || !setComposite(ctx, 'destination-out')) return;
  const T = 128, r = rng(seed);
  const ox = -r() * T, oy = -r() * T;
  ctx.globalAlpha = strength;
  for (let yy = oy; yy < h; yy += T) for (let xx = ox; xx < w; xx += T) ctx.drawImage(grainTile, xx, yy);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function makeGrain(createCanvas) {
  let c;
  try { c = createCanvas(128, 128); } catch (e) { return null; }
  const g = c.getContext('2d'), r = rng(20240611), T = 128;
  g.clearRect(0, 0, T, T);
  // 细小的颗粒
  for (let i = 0; i < 900; i++) {
    const a = r();
    g.fillStyle = 'rgba(0,0,0,' + (0.04 + a * a * a * 0.5).toFixed(3) + ')';
    const sz = 0.7 + r() * 1.3;
    g.fillRect(r() * T, r() * T, sz, sz * (0.6 + r() * 0.8));
  }
  // 纸的纤维：短而弯的细线；四周各画一份，贴图能无缝平铺
  g.lineCap = 'round';
  for (let i = 0; i < 34; i++) {
    const x = r() * T, y = r() * T, a = r() * Math.PI, l = 8 + r() * 22, bend = (r() - 0.5) * 8;
    g.strokeStyle = 'rgba(0,0,0,' + (0.12 + r() * 0.25).toFixed(3) + ')';
    g.lineWidth = 0.5 + r() * 0.8;
    for (const [dx, dy] of [[0, 0], [-T, 0], [0, -T], [-T, -T]]) {
      const x0 = x + dx, y0 = y + dy;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(x0 + Math.cos(a) * l / 2 - Math.sin(a) * bend, y0 + Math.sin(a) * l / 2 + Math.cos(a) * bend, x0 + Math.cos(a) * l, y0 + Math.sin(a) * l);
      g.stroke();
    }
  }
  return c;
}

// ---------- 整个字 ----------
// raw：0–1024 的原始中线（判断笔画类型）；strokes：同样的点换到目标坐标；k：原始 1 单位 = 目标多少单位；R：半宽
const infoCache = new Map();
function glyphGeoms(raw, strokes, k, R, seed, rawKey) {
  let infos = rawKey ? infoCache.get(rawKey) : null;
  if (!infos) {
    infos = raw.map(st => analyze(st, 1024, 0));
    if (rawKey) { infoCache.set(rawKey, infos); if (infoCache.size > 300) infoCache.delete(infoCache.keys().next().value); }
  }
  const geoms = [];
  for (let i = 0; i < strokes.length; i++) {
    const inf = infos[i], dst = strokes[i];
    const info = { pts: inf.idx.map(j => dst[j]), idx: null, entry: inf.entry, corners: inf.corners, end: inf.end, hookAt: inf.hookAt, L: inf.L * k, em: 1024 * k };
    const g = build(info, R, { seed: seed + i * 977 });
    // 出锋的笔画走得快，飞白多；长横长竖偶尔有一点
    const h = hash32(seed * 131 + i) / 4294967296;
    g.dry = TAPERS[g.end] ? (g.L > R * 8 ? 1 : 0.5) : g.end === 'dot' ? 0 : g.L > R * 10 && h < 0.55 ? 0.55 : 0;
    geoms.push(g);
  }
  // 整体平均粗细对齐 R（物理笔画就是这么粗）
  let num = 0, den = 0;
  for (const g of geoms) for (let i = 1; i < g.n; i++) { const d = g.s[i] - g.s[i - 1]; num += (g.ra[i] + g.rb[i]) * 0.5 * d; den += d; }
  if (den > 0) {
    const f = clamp(R / (num / den), 0.85, 1.3);
    if (Math.abs(f - 1) > 0.01) for (const g of geoms) { for (let i = 0; i < g.n; i++) { g.ra[i] *= f; g.rb[i] *= f; } clampInner(g); }
  }
  return geoms;
}

function bboxOf(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const p of s) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

// 画进一张透明底的画布。raw：原始中线；src：要画的点；toPx(p, pad)：点 → 画布像素；kPx：src 1 单位 = 几像素；
// kRaw：raw 1 单位 = 几像素；Rpx：半宽（像素）
function bake(createCanvas, reuse, raw, src, toPx, bb, kPx, kRaw, Rpx, color, seed, rawKey, opt) {
  const t0 = now();
  const pad = Math.ceil(Rpx * 2.2 + 3);
  const w = Math.ceil(bb.w * kPx + pad * 2), h = Math.ceil(bb.h * kPx + pad * 2);
  const strokes = src.map(s => s.map(p => toPx(p, pad)));
  const geoms = glyphGeoms(raw, strokes, kRaw, Rpx, seed, rawKey);
  let canvas = reuse;
  if (canvas) { canvas.width = w; canvas.height = h; } else canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, w, h);
  paint(ctx, geoms, color, { px: 1, offscreen: true, halo: opt && opt.halo });
  if (Rpx > 2 && !(opt && opt.grain === false)) grain(createCanvas, ctx, w, h, seed, clamp(Rpx / 10, 0.25, 0.55));
  return { canvas, w, h, pad, ms: now() - t0 };
}

// ---------- 对外 ----------
function renderGlyph(createCanvas, strokes, sizePx, color, opt) {
  opt = opt || {};
  const k = sizePx / 1024, width = opt.width || sizePx * 0.08;
  const id = strokesKey(strokes), bb = bboxOf(strokes);
  const e = bake(createCanvas, opt.canvas, strokes, strokes, (p, pad) => [(p[0] - bb.x0) * k + pad, (p[1] - bb.y0) * k + pad], bb, k, k, width / 2, color, opt.seed || id % 9973 + 1, 'g' + id, opt);
  e.ax = (512 - bb.x0) * k + e.pad; e.ay = (450 - bb.y0) * k + e.pad; e.scale = k;
  return e;
}

// shape：shape.js 的字形。原始中线：opt.raw，或者按 shape 自己的点估一个
function shapeRaw(shape, opt) {
  let raw = opt && opt.raw;
  if (typeof raw === 'function') raw = raw();
  if (raw && raw.length === shape.strokes.length) return raw;
  // 换成 y 向下、长边约 820 的 0–1024 坐标
  const bb = bboxOf(shape.strokes), sc = 820 / (Math.max(bb.w, bb.h) || 1);
  return shape.strokes.map(st => st.map(p => [(p[0] - bb.x0) * sc + 100, (bb.y1 - p[1]) * sc + 100]));
}
// 原始字形 1 个单位 = 多少米
function shapeUnit(shape, raw) {
  let best = 0, unit = 1 / 400;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = shape.strokes[i];
    for (let j = 1; j < a.length; j++) {
      const d = Math.hypot(a[j][0] - a[0][0], a[j][1] - a[0][1]);
      if (d > best) { best = d; unit = Math.hypot(b[j][0] - b[0][0], b[j][1] - b[0][1]) / d; }
    }
  }
  return unit;
}
const shapeSeed = shape => strHash((shape.char || '') + (shape.role || '')) % 9973 + 1;

function renderShape(createCanvas, shape, pxPerMeter, color, opt) {
  opt = opt || {};
  const raw = shapeRaw(shape, opt), dens = pxPerMeter;
  const bb = bboxOf(shape.strokes);
  // 用 shape 自己的点（和碰撞体完全对齐）；米、y 向上 → 像素、y 向下
  const e = bake(createCanvas, opt.canvas, raw, shape.strokes, (p, pad) => [(p[0] - bb.x0) * dens + pad, (bb.y1 - p[1]) * dens + pad], bb, dens, dens * shapeUnit(shape, raw), shape.th * dens, color, opt.seed || shapeSeed(shape), 's' + strokesKey(raw) + (shape.role || ''), opt);
  e.ox = -bb.x0 * dens + e.pad; e.oy = bb.y1 * dens + e.pad; e.scale = dens;
  return e;
}

function drawGlyph(ctx, strokes, cx, cy, sizePx, color, opt) {
  if (!strokes || !strokes.length) return;
  opt = opt || {};
  const k = sizePx / 1024, width = opt.width || sizePx * 0.08, id = strokesKey(strokes);
  const pts = strokes.map(s => s.map(p => [cx + (p[0] - 512) * k, cy + (p[1] - 450) * k]));
  paint(ctx, glyphGeoms(strokes, pts, k, width / 2, opt.seed || id % 9973 + 1, 'g' + id), color, { px: opt.px || 0.5, alpha: opt.alpha, halo: opt.halo });
}

function drawShape(ctx, shape, x, y, k, angle, color, opt) {
  opt = opt || {};
  const raw = shapeRaw(shape, opt);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-(angle || 0));
  ctx.scale(k, k);
  const pts = shape.strokes.map(st => st.map(p => [p[0], -p[1]]));
  paint(ctx, glyphGeoms(raw, pts, shapeUnit(shape, raw), shape.th, opt.seed || shapeSeed(shape), 's' + strokesKey(raw) + (shape.role || '')), color, { px: (opt.px || 0.5) / k, alpha: opt.alpha, halo: opt.halo });
  ctx.restore();
}

function stroke(ctx, pts, width, color, opt) {
  opt = opt || {};
  if (!pts || !pts.length) return;
  if (pts.length === 1) pts = [pts[0], [pts[0][0] + 0.5, pts[0][1] + 0.5]];
  let L = 0, top = Infinity;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  for (const p of pts) top = Math.min(top, p[1]);
  const em = opt.em || Math.max(L * 1.6, width * 6);
  const info = analyze(pts, em, opt.top == null ? top - em * 0.1 : opt.top, opt.end || 'auto');
  const g = build(info, width / 2, { seed: opt.seed || 7, w: opt.w, head: opt.head, taper: opt.taper });
  g.dry = opt.dry || 0;
  paint(ctx, [g], color || '#1f1d1a', { alpha: opt.alpha, halo: opt.halo, px: opt.px || 0.5, fade: opt.fade, offscreen: opt.offscreen });
}

// 写字板笔迹：相邻两点的距离（每次触摸移动）当书写速度。抬笔后的笔画几何按点数组缓存
const trailCache = new WeakMap();
function trail(ctx, points, opt) {
  opt = opt || {};
  if (!points || !points.length) return;
  const width = opt.width || 12, em = opt.em || width * 18;
  let g = !opt.live ? trailCache.get(points) : null;
  if (!g || g.npts !== points.length || g.width !== width) {
    const pts = points.length === 1 ? [points[0], [points[0][0] + 0.6, points[0][1] + 0.6]] : points;
    // 速度 → 粗细：慢（每次移动 ≤ 3 像素）粗，快（≥ 22 像素）细；前后平滑一下
    const n = pts.length, sp = new Float64Array(n), w = new Array(n);
    for (let i = 1; i < n; i++) sp[i] = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    sp[0] = sp[1] || 0;
    const ref = em / 30;
    for (let i = 0; i < n; i++) {
      let a = 0, c = 0;
      for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) { a += sp[j]; c++; }
      const v = a / c / ref;                      // 1 ≈ 中等速度
      w[i] = clamp(1.22 - 0.32 * (v - 0.4), 0.58, 1.25);
    }
    // 收笔：笔还按着就是圆头；抬笔时走得快就出锋
    let end = 'auto', taper = 0;
    if (opt.live) end = 'round';
    else {
      let a = 0, c = 0;
      for (let j = Math.max(1, n - 3); j < n; j++) { a += sp[j]; c++; }
      const v = c ? a / c : 0;
      if (v > ref * 1.1 && n > 3) { end = 'taper'; taper = clamp(v * 4, width * 1.5, width * 6); }
    }
    let top = Infinity;
    for (const p of pts) top = Math.min(top, p[1]);
    const info = analyze(pts, em, opt.top == null ? top : opt.top, end);
    if (info.end === 'dot' && pts.length > 2 && info.L > width * 1.2) info.end = 'round';
    g = build(info, width / 2, { seed: opt.seed || (n * 131 + 7), w, taper });
    g.npts = points.length; g.width = width;
    g.dry = !opt.live && end === 'taper' ? 0.8 : 0;
    if (!opt.live) trailCache.set(points, g);
  }
  paint(ctx, [g], opt.color || '#1f1d1a', { alpha: opt.alpha, px: opt.px || 0.5, offscreen: opt.offscreen, halo: opt.halo });
}

// ---------- 可选的 LRU 贴图缓存 ----------
function createCache(o) {
  const createCanvas = o.createCanvas;
  const maxEntries = o.maxEntries || 72, maxPixels = o.maxPixels || 5e6;
  const map = new Map(), pool = [], ids = new WeakMap();
  let pixels = 0, seq = 0, broken = false;
  const st = { hits: 0, misses: 0, buildMs: 0, maxBuildMs: 0, evicted: 0 };
  function get(key) {
    const e = map.get(key);
    if (e) { map.delete(key); map.set(key, e); st.hits++; }
    return e;
  }
  function put(key, e) {
    map.set(key, e);
    pixels += e.w * e.h;
    st.misses++; st.buildMs += e.ms; if (e.ms > st.maxBuildMs) st.maxBuildMs = e.ms;
    while ((map.size > maxEntries || pixels > maxPixels) && map.size > 1) {
      const k = map.keys().next().value, old = map.get(k);
      map.delete(k); pixels -= old.w * old.h; st.evicted++;
      if (pool.length < 6) pool.push(old.canvas);
    }
    return e;
  }
  function attempt(f) {
    if (broken) return null;
    try { return f(); } catch (err) { broken = true; return null; }
  }
  return {
    // sizePx：1024 字框是几像素（建议先用 tier() 取整）
    glyph(strokes, sizePx, color, opt) {
      const width = (opt && opt.width) || sizePx * 0.08;
      const key = 'g' + strokesKey(strokes) + '|' + sizePx.toFixed(1) + '|' + Math.round(width / sizePx * 400) + '|' + color;
      return get(key) || attempt(() => put(key, renderGlyph(createCanvas, strokes, sizePx, color, Object.assign({}, opt, { width, canvas: pool.pop() }))));
    },
    shape(shape, pxPerMeter, color, opt) {
      let id = ids.get(shape);
      if (!id) { id = ++seq; ids.set(shape, id); }
      const key = 's' + id + '|' + pxPerMeter.toFixed(1) + '|' + color;
      return get(key) || attempt(() => put(key, renderShape(createCanvas, shape, pxPerMeter, color, Object.assign({}, opt, { canvas: pool.pop() }))));
    },
    stats: () => Object.assign({ entries: map.size, pixels, pool: pool.length, broken }, st),
    clear() { for (const e of map.values()) if (pool.length < 6) pool.push(e.canvas); map.clear(); pixels = 0; },
  };
}

// 尺寸档：每档相差 2^(1/3) 倍，向上取（贴图只缩小不放大）
function tier(v) {
  return Math.pow(2, Math.ceil(Math.log2(Math.max(v, 4)) * 3 - 0.08) / 3);
}

module.exports = { renderGlyph, renderShape, drawGlyph, drawShape, trail, stroke, createCache, tier, analyze, build, paint, parseColor };
