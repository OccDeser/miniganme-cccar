// 模拟真人笔迹：从字库笔画（0–1024，y 向下）出发，加上手写常见的毛病，输出和写字板一样的屏幕坐标折线。
//   连笔        相邻笔画首尾相连合成一笔（按笔顺，离得近的更容易连）
//   拆断        折笔在拐角处拆成两笔，长笔画中间断开
//   漏一笔      笔画多的字随机少写一笔
//   多一点      随手多点一下，或笔画末尾多带一个小钩
//   整体倾斜    旋转、斜切、宽高比
//   局部比例    左右/上下结构的一边写大写小、两边挤在一起；不能拆的字用单调的非线性拉伸
//   圆转        拐角写圆
//   手抖        低频的弯曲 + 高频的抖动
//   写得快      按手指速度每帧采一个点（60Hz），快了点就稀，拐角会被切掉
// 用法：const { handwrite, TIERS } = require('./handwriting.js');
//       const strokes = handwrite(glyphs.strokes(i), 'medium', mulberry32(seed));
const TIERS = {
  // 只有正常的触摸采样，用来对照
  clean: { rot: 0, shear: 0, aspect: 0, split: 0, splitMax: 0, miss: 0, missMin: 99, comp: 0, compScale: 0, squeeze: 0, warp: 0,
    connect: 0, extra: 0, smooth: 0, lf: 0, hf: 0, step: [5, 9], order: 0 },
  light: { rot: 3, shear: 0.05, aspect: 0.08, split: 0.1, splitMax: 1, miss: 0, missMin: 99, comp: 0.3, compScale: 0.15, squeeze: 0.02, warp: 0.1,
    connect: 0.2, extra: 0, smooth: 0.5, lf: 0.005, hf: 0.003, step: [4, 9], order: 0 },
  medium: { rot: 7, shear: 0.12, aspect: 0.15, split: 0.2, splitMax: 2, miss: 0.12, missMin: 5, comp: 0.5, compScale: 0.25, squeeze: 0.05, warp: 0.2,
    connect: 0.45, extra: 0.15, smooth: 0.8, lf: 0.01, hf: 0.005, step: [6, 15], order: 0.1 },
  heavy: { rot: 10, shear: 0.18, aspect: 0.2, split: 0.3, splitMax: 3, miss: 0.25, missMin: 4, comp: 0.8, compScale: 0.32, squeeze: 0.08, warp: 0.3,
    connect: 0.75, extra: 0.3, smooth: 1, lf: 0.018, hf: 0.008, step: [10, 26], order: 0.2 },
};

const rand = (r, a, b) => a + (b - a) * r();
const sym = (r, a) => rand(r, -a, a);

function bbox(S) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of S) for (const [x, y] of s) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}
const plen = s => { let d = 0; for (let i = 1; i < s.length; i++) d += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); return d; };

// 单独施加的变形（rec-test 的 kinds 模式按种类测弱项）
const KINDS = ['connect', 'split', 'miss', 'extra', 'slant', 'comp', 'jitter', 'fast'];

// 拆断：在最尖的拐角处拆开；没有拐角的长笔画从中间断开，断口留一点缝
function splitStroke(s, r, size) {
  let best = -1, bestTurn = 0.6;
  for (let i = 1; i < s.length - 1; i++) {
    const a = Math.atan2(s[i][1] - s[i - 1][1], s[i][0] - s[i - 1][0]), b = Math.atan2(s[i + 1][1] - s[i][1], s[i + 1][0] - s[i][0]);
    let t = Math.abs(b - a); if (t > Math.PI) t = 2 * Math.PI - t;
    if (t > bestTurn) { bestTurn = t; best = i; }
  }
  if (best > 0) {
    const off = [sym(r, 0.015 * size), sym(r, 0.015 * size)];
    return [s.slice(0, best + 1), s.slice(best).map(([x, y]) => [x + off[0], y + off[1]])];
  }
  if (plen(s) < 0.35 * size || s.length < 2) return null;
  // 直笔中间断开
  const L = plen(s), cut = L * rand(r, 0.35, 0.65), gap = 0.02 * size;
  const at = d => { let acc = 0; for (let i = 1; i < s.length; i++) { const l = Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]); if (acc + l >= d) { const t = (d - acc) / (l || 1); return [i, [s[i - 1][0] + t * (s[i][0] - s[i - 1][0]), s[i - 1][1] + t * (s[i][1] - s[i - 1][1])]]; } acc += l; } return [s.length - 1, s[s.length - 1]]; };
  const [i1, p1] = at(cut - gap / 2), [i2, p2] = at(cut + gap / 2);
  return [s.slice(0, i1).concat([p1]), [p2].concat(s.slice(i2))];
}

// 局部比例：找一条能把笔画干净分成两边的竖线或横线（左右/上下结构），一边放大或缩小，两边往中间挤
function componentDistort(S, r, P, size) {
  const B = bbox(S);
  const boxes = S.map(s => bbox([s]));
  const cuts = [];
  for (const axis of [0, 1]) {
    const lo = axis ? B.y0 : B.x0, ext = axis ? B.h : B.w;
    if (ext < 0.3 * size) continue;
    for (let f = 0.25; f <= 0.75; f += 0.025) {
      const c = lo + f * ext, tol = 0.02 * size;
      let a = 0, b = 0, ok = true;
      for (const bb of boxes) {
        const m0 = axis ? bb.y0 : bb.x0, m1 = axis ? bb.y1 : bb.x1;
        if (m1 <= c + tol) a++; else if (m0 >= c - tol) b++; else { ok = false; break; }
      }
      if (ok && a && b) cuts.push({ axis, c });
    }
  }
  if (!cuts.length) return null;
  const { axis, c } = cuts[Math.floor(r() * cuts.length)];
  const side = r() < 0.5 ? 0 : 1;
  const sc = 1 + sym(r, P.compScale);
  const squeeze = rand(r, 0, P.squeeze) * size;
  const parts = [[], []];
  S.forEach((s, k) => { const bb = boxes[k]; parts[(axis ? bb.y1 : bb.x1) <= c + 0.02 * size ? 0 : 1].push(k); });
  const pb = parts.map(ks => bbox(ks.map(k => S[k])));
  return S.map((s, k) => {
    const p = parts[0].includes(k) ? 0 : 1, bb = pb[p];
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    const k2 = p === side ? sc : 1;
    // 被放大缩小的一边以靠近分界线的边为准，免得两边重叠或分开太多
    const ax = axis === 0 ? (p === 0 ? bb.x1 : bb.x0) : cx, ay = axis === 1 ? (p === 0 ? bb.y1 : bb.y0) : cy;
    const mv = (p === 0 ? 1 : -1) * squeeze / 2;
    return s.map(([x, y]) => [ax + (x - ax) * k2 + (axis === 0 ? mv : 0), ay + (y - ay) * k2 + (axis === 1 ? mv : 0)]);
  });
}

// 单调的非线性拉伸：一边写大、一边写小，笔画的相对位置不乱
function warp(S, r, amt) {
  const B = bbox(S), gx = Math.exp(sym(r, amt)), gy = Math.exp(sym(r, amt));
  const fx = u => Math.pow(Math.max(0, Math.min(1, u)), gx), fy = u => Math.pow(Math.max(0, Math.min(1, u)), gy);
  return S.map(s => s.map(([x, y]) => [B.x0 + fx((x - B.x0) / (B.w || 1)) * B.w, B.y0 + fy((y - B.y0) / (B.h || 1)) * B.h]));
}

function affine(S, r, P) {
  const B = bbox(S), cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
  const a = sym(r, P.rot) * Math.PI / 180, sh = sym(r, P.shear), asp = 1 + sym(r, P.aspect);
  const c = Math.cos(a), s = Math.sin(a);
  return S.map(st => st.map(([x, y]) => {
    let u = (x - cx) * asp, v = (y - cy) / asp;
    u += sh * v;
    return [cx + c * u - s * v, cy + s * u + c * v];
  }));
}

// Chaikin 圆角
function smooth(s) {
  if (s.length < 3) return s;
  const out = [s[0]];
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1];
    if (i > 0) out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
    if (i < s.length - 2) out.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
  }
  out.push(s[s.length - 1]);
  return out;
}

// 连笔：上一笔的末尾直接拖到下一笔的开头，连线微微弯
function connect(S, r, p, size) {
  if (!p) return S;
  const out = [S[0].slice()];
  for (let k = 1; k < S.length; k++) {
    const prev = out[out.length - 1], a = prev[prev.length - 1], b = S[k][0];
    const g = Math.hypot(b[0] - a[0], b[1] - a[1]) / size;
    const q = p * (g < 0.3 ? 1 : g > 0.8 ? 0 : (0.8 - g) / 0.5);
    if (r() < q) {
      const bend = sym(r, 0.15), mx = (a[0] + b[0]) / 2 - bend * (b[1] - a[1]), my = (a[1] + b[1]) / 2 + bend * (b[0] - a[0]);
      prev.push([mx, my]);
      for (const pt of S[k]) prev.push(pt);
    } else out.push(S[k].slice());
  }
  return out;
}

// 多一点：随手点一下（很短的一笔），或某一笔末尾多带一个小钩
function extraMark(S, r, size) {
  if (r() < 0.5) {
    const s = S[Math.floor(r() * S.length)], e = s[s.length - 1];
    const a = r() * Math.PI * 2, l = rand(r, 0.03, 0.06) * size;
    s.push([e[0] + Math.cos(a) * l, e[1] + Math.sin(a) * l]);
    return S;
  }
  const B = bbox(S), x = rand(r, B.x0, B.x1), y = rand(r, B.y0, B.y1);
  const a = rand(r, 0.6, 1.2), l = rand(r, 0.015, 0.04) * size;   // 点：往右下顿一下
  S.push([[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l]]);
  return S;
}

// 手抖：沿笔画方向的低频弯曲 + 每个点的高频抖动
function jitter(S, r, lf, hf, size) {
  return S.map(s => {
    const L = plen(s) || 1, k1 = rand(r, 1, 3), ph = r() * 6.3, amp = lf * size * rand(r, 0.5, 1);
    const out = [];
    let acc = 0;
    for (let i = 0; i < s.length; i++) {
      if (i) acc += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
      const a = s[Math.max(0, i - 1)], b = s[Math.min(s.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], dl = Math.hypot(dx, dy) || 1;
      const w = amp * Math.sin(ph + k1 * Math.PI * acc / L);
      out.push([s[i][0] - dy / dl * w, s[i][1] + dx / dl * w]);
    }
    return out;
  });
}

// 把折线变成触摸点：手指每帧走 step 像素（起笔收笔慢一些），写字板只收离上一点超过 2 像素的点，最后一点高频抖动
function touchSample(s, r, step, hf) {
  const L = plen(s);
  const out = [[s[0][0], s[0][1]]];
  if (L < 1e-6) { out.push([s[0][0] + 1, s[0][1] + 1]); return out; }
  const pts = [];
  let d = 0;
  while (true) {
    const t = d / L, v = step * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, Math.max(0, t))) + 0.15 * r());
    d += Math.max(1.5, v);
    if (d >= L) break;
    pts.push(d);
  }
  pts.push(L);
  let i = 1, acc = 0;
  for (const target of pts) {
    while (i < s.length) {
      const l = Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]);
      if (acc + l >= target) {
        const t = l ? (target - acc) / l : 0;
        const x = s[i - 1][0] + t * (s[i][0] - s[i - 1][0]) + sym(r, hf), y = s[i - 1][1] + t * (s[i][1] - s[i - 1][1]) + sym(r, hf);
        const last = out[out.length - 1];
        if (Math.hypot(x - last[0], y - last[1]) > 2) out.push([x, y]);
        break;
      }
      acc += l; i++;
    }
  }
  if (out.length === 1) out.push([out[0][0] + 1, out[0][1] + 1]);
  return out;
}

// glyph：字库笔画；tier：TIERS 的名字或一组参数；返回屏幕坐标的笔画（写字板约 300 像素见方）
function handwrite(glyph, tier, r, only) {
  let P = typeof tier === 'string' ? TIERS[tier] : tier;
  if (only) P = kindParams(only);
  const size = 1024;
  let S = glyph.map(s => s.map(([x, y]) => [x, y]));
  // 笔顺偶尔写反（影响连笔连到哪）
  if (P.order && S.length > 2 && r() < P.order * S.length / 4) {
    const k = Math.floor(r() * (S.length - 1));
    [S[k], S[k + 1]] = [S[k + 1], S[k]];
  }
  // 漏一笔
  if (S.length >= P.missMin && r() < P.miss) S.splice(Math.floor(r() * S.length), 1);
  // 局部比例
  if (P.comp && r() < P.comp) S = componentDistort(S, r, P, size) || S;
  if (P.warp) S = warp(S, r, P.warp);
  // 拆断
  if (P.split) {
    let n = 0;
    const out = [];
    for (const s of S) {
      const parts = n < P.splitMax && r() < P.split ? splitStroke(s, r, size) : null;
      if (parts) { out.push(...parts); n++; } else out.push(s);
    }
    S = out;
  }
  // 整体倾斜
  if (P.rot || P.shear || P.aspect) S = affine(S, r, P);
  // 圆转
  if (P.smooth && r() < P.smooth) S = S.map(s => smooth(smooth(s)));
  // 连笔
  S = connect(S, r, P.connect, size);
  // 多一点
  if (P.extra && r() < P.extra) S = extraMark(S, r, size);
  // 手抖（低频）
  if (P.lf) S = jitter(S, r, P.lf, 0, size);
  // 映射到写字板：板子 260–340 像素，字占 55%–90%，位置随意
  const B = bbox(S), pad = rand(r, 260, 340), cs = pad * rand(r, 0.55, 0.9);
  const k = cs / Math.max(B.w, B.h, 1), ox = rand(r, 0, pad - B.w * k), oy = rand(r, 0, pad - B.h * k);
  S = S.map(s => s.map(([x, y]) => [ox + (x - B.x0) * k, oy + (y - B.y0) * k]));
  const step = rand(r, P.step[0], P.step[1]) * pad / 300;
  return S.map(s => touchSample(s, r, step * rand(r, 0.8, 1.25), P.hf * cs));
}

// 只开一种毛病（中档力度），用来看各项弱点
function kindParams(kind) {
  const P = Object.assign({}, TIERS.clean);
  const M = TIERS.medium, H = TIERS.heavy;
  if (kind === 'connect') P.connect = H.connect;
  if (kind === 'split') { P.split = H.split; P.splitMax = H.splitMax; }
  if (kind === 'miss') { P.miss = 1; P.missMin = 4; }
  if (kind === 'extra') P.extra = 1;
  if (kind === 'slant') { P.rot = H.rot; P.shear = H.shear; P.aspect = H.aspect; }
  if (kind === 'comp') { P.comp = 1; P.compScale = H.compScale; P.squeeze = H.squeeze; P.warp = H.warp; }
  if (kind === 'jitter') { P.lf = H.lf; P.hf = H.hf; P.smooth = 1; }
  if (kind === 'fast') P.step = H.step;
  void M;
  return P;
}

module.exports = { handwrite, TIERS, KINDS };
