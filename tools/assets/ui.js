// 界面素材：宣纸、标题页山水、毛笔按钮底、面板（九宫格）、卷轴、印章、星、图标、logo、分享图。
// 全部按 3 倍像素画（逻辑尺寸 × 3），游戏里按逻辑尺寸缩放。尺寸和切片位置要和 js/game/ui.js 的 SLICE 对上。
// 推广图（512 图标、5:4 分享图）放 promo/，不进包。
const fs = require('fs');
const path = require('path');
const ink = require('./ink/index.js');
const BRAND = require('../../js/game/brand.js');

const { rng, fbm, line, brush, blur, tint, roughen, smooth } = ink;
const INK = '#1b1916', RED = '#b3302a', RED_DEEP = '#9e2820';
const PAPER = [243, 234, 214];   // 宣纸底色

// ---------- 宣纸 ----------
// tile 为 true 时四边能无缝拼接
function paper(A, W, H, seed, opt) {
  opt = opt || {};
  const c = A.canvas(W, H), x = c.getContext('2d');
  const img = x.createImageData(W, H), d = img.data;
  const low = fbm(seed, 2, 4), mid = fbm(seed + 5, 8, 3), fine = fbm(seed + 9, 48, 2), r = rng(seed + 13);
  const base = opt.base || PAPER, k = opt.contrast || 1;
  const su = opt.tile ? 1 : W / Math.max(W, H), sv = opt.tile ? 1 : H / Math.max(W, H);
  for (let y = 0; y < H; y++) {
    for (let X = 0; X < W; X++) {
      const u = X / W * su, v = y / H * sv;
      const m = ((low(u, v) - 0.5) * 0.07 + (mid(u, v) - 0.5) * 0.035 + (fine(u, v) - 0.5) * 0.02 + (r() - 0.5) * 0.018) * k;
      const i = (y * W + X) * 4;
      d[i] = base[0] * (1 + m); d[i + 1] = base[1] * (1 + m * 1.05); d[i + 2] = base[2] * (1 + m * 1.2); d[i + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  // 纸纤维：细短的弯线，深浅都有；平铺时在四周各画一遍
  const n = Math.round(W * H / 900 * (opt.fibers == null ? 1 : opt.fibers));
  const offs = opt.tile ? [-1, 0, 1] : [0];
  x.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const sx = r() * W, sy = r() * H, len = 8 + r() * r() * 70, a0 = r() * Math.PI * 2, bend = (r() - 0.5) * 1.6;
    const dark = r() < 0.6;
    x.strokeStyle = dark ? 'rgba(120,96,60,' + (0.04 + r() * 0.08).toFixed(3) + ')' : 'rgba(255,253,246,' + (0.25 + r() * 0.35).toFixed(3) + ')';
    x.lineWidth = 0.5 + r() * (dark ? 0.9 : 1.6);
    const ex = sx + Math.cos(a0) * len, ey = sy + Math.sin(a0) * len;
    const cx = (sx + ex) / 2 + Math.cos(a0 + 1.57) * len * bend * 0.4, cy = (sy + ey) / 2 + Math.sin(a0 + 1.57) * len * bend * 0.4;
    for (const ox of offs) for (const oy of offs) {
      x.beginPath(); x.moveTo(sx + ox * W, sy + oy * H); x.quadraticCurveTo(cx + ox * W, cy + oy * H, ex + ox * W, ey + oy * H); x.stroke();
    }
  }
  // 杂质小点
  for (let i = 0; i < n / 40; i++) {
    const sx = r() * W, sy = r() * H;
    x.fillStyle = 'rgba(90,70,40,' + (0.12 + r() * 0.2).toFixed(2) + ')';
    for (const ox of offs) for (const oy of offs) { x.beginPath(); x.arc(sx + ox * W, sy + oy * H, 0.4 + r() * 0.8, 0, 7); x.fill(); }
  }
  return c;
}

// ---------- 山 ----------
// 一层远山：山脊线以下由浓到淡（雾），ridge 是 0–1 的山脊高度函数
function hills(A, W, H, o) {
  const c = A.canvas(W, H), x = c.getContext('2d');
  const r1 = fbm(o.seed, 3, 5), r2 = fbm(o.seed + 3, 9, 3);
  const top = [];
  for (let X = 0; X <= W; X += 2) {
    const u = X / W * o.scale + o.shift;
    // 大起伏 + 尖一点的峰（ridged noise）
    const big = Math.max(0, r1(u, 0.37) * 1.3 - 0.3);
    const peak = 1 - Math.abs(r2(u * 0.6, 0.81) * 2 - 1);
    let h = Math.pow(big, 1.25) * 0.72 + Math.pow(peak, 2.2) * 0.38 * (0.4 + big);
    h += (r2(u * 3.1, 0.2) - 0.5) * 0.05;
    top.push([X, o.base - h * o.amp]);
  }
  const g = x.createLinearGradient(0, o.base - o.amp, 0, o.base + o.fade);
  g.addColorStop(0, o.color);
  g.addColorStop(0.35, o.color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.beginPath();
  x.moveTo(0, H);
  for (const [X, Y] of top) x.lineTo(X, Y);
  x.lineTo(W, H);
  x.closePath();
  x.fill();
  // 山脊线重一点
  x.save();
  x.globalAlpha = o.ridge || 0.5;
  x.strokeStyle = o.color;
  x.lineWidth = o.ridgeW || 3;
  x.beginPath();
  top.forEach(([X, Y], i) => (i ? x.lineTo(X, Y + 1) : x.moveTo(X, Y + 1)));
  x.stroke();
  x.restore();
  // 渲染出墨色的斑驳和竖向皴擦
  const t = A.canvas(W, H), tx = t.getContext('2d');
  const id = x.getImageData(0, 0, W, H), d = id.data, nz = fbm(o.seed + 9, 12, 4), streak = fbm(o.seed + 17, 64, 2);
  for (let y = 0; y < H; y++) {
    for (let X = 0; X < W; X++) {
      const i = (y * W + X) * 4;
      if (!d[i + 3]) continue;
      const m = 0.74 + 0.48 * nz(X / W, y / H * H / W) - 0.22 * Math.max(0, streak((X + y * 0.5) / W * 0.5, y / H * 0.5) - 0.45);
      d[i + 3] = Math.max(0, Math.min(255, d[i + 3] * m));
    }
  }
  tx.putImageData(id, 0, 0);
  return o.blur ? blur(t, o.blur) : t;
}

function mist(x, W, y, h, alpha) {
  const g = x.createLinearGradient(0, y - h, 0, y + h);
  g.addColorStop(0, 'rgba(246,240,226,0)');
  g.addColorStop(0.5, 'rgba(246,240,226,' + alpha + ')');
  g.addColorStop(1, 'rgba(246,240,226,0)');
  x.fillStyle = g;
  x.fillRect(0, y - h, W, h * 2);
}

function sun(A, size, color, seed) {
  const c = A.canvas(size, size), x = c.getContext('2d');
  x.fillStyle = color;
  x.beginPath(); x.arc(size / 2, size / 2, size * 0.42, 0, 7); x.fill();
  const r = roughen(c, { edge: size * 0.03, amount: 0.35, pits: 0.06, seed });
  const out = A.canvas(size, size), o = out.getContext('2d');
  o.filter = 'blur(' + (size * 0.012).toFixed(1) + 'px)';
  o.drawImage(r, 0, 0);
  return out;
}

function birds(x, list, seed) {
  list.forEach(([bx, by, s], i) => {
    brush(x, line([[bx - s, by - s * 0.25], [bx - s * 0.45, by - s * 0.42], [bx, by]], 40), { w: s * 0.16, tail: 'point', seed: seed + i * 2, dry: 0.5, bleed: 0.2, head: 0 });
    brush(x, line([[bx, by], [bx + s * 0.5, by - s * 0.5], [bx + s * 1.1, by - s * 0.42]], 40), { w: s * 0.14, tail: 'point', seed: seed + i * 2 + 1, dry: 0.4, bleed: 0.2, head: 0 });
  });
}

function titleBg(A, W, H) {
  const c = paper(A, W, H, 41, { fibers: 0.6, contrast: 0.9 });
  const x = c.getContext('2d');
  // 天光：上面暖一点，中间留白
  let g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(214,190,150,0.28)');
  g.addColorStop(0.45, 'rgba(255,252,242,0.0)');
  g.addColorStop(1, 'rgba(255,252,242,0.0)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // 朱红的日
  const s = sun(A, Math.round(W * 0.34), 'rgba(196,62,44,0.82)', 5);
  x.drawImage(s, W * 0.78 - s.width / 2, H * 0.155 - s.height / 2);
  birds(x, [[W * 0.2, H * 0.12, W * 0.024], [W * 0.27, H * 0.145, W * 0.018], [W * 0.15, H * 0.16, W * 0.014]], 70);
  // 四层山，由远及近
  const layers = [
    { seed: 3, base: H * 0.60, amp: H * 0.15, fade: H * 0.16, color: 'rgba(70,78,84,0.20)', scale: 1.1, shift: 0.1, blur: 5, ridge: 0.2 },
    { seed: 11, base: H * 0.70, amp: H * 0.16, fade: H * 0.15, color: 'rgba(55,60,62,0.34)', scale: 1.4, shift: 0.55, blur: 2.5, ridge: 0.3 },
    { seed: 23, base: H * 0.83, amp: H * 0.15, fade: H * 0.14, color: 'rgba(38,40,40,0.55)', scale: 1.2, shift: 0.3, blur: 1.2, ridge: 0.4 },
    { seed: 31, base: H * 0.97, amp: H * 0.10, fade: H * 0.10, color: 'rgba(24,24,22,0.82)', scale: 0.9, shift: 0.7, blur: 0.6, ridge: 0.6, ridgeW: 4 },
  ];
  const mists = [[H * 0.64, H * 0.05, 0.55], [H * 0.755, H * 0.05, 0.6], [H * 0.885, H * 0.045, 0.6]];
  layers.forEach((L, i) => {
    x.drawImage(hills(A, W, H, L), 0, 0);
    if (mists[i]) mist(x, W, mists[i][0], mists[i][1], mists[i][2]);
  });
  // 雾里一叶小舟
  boat(x, W * 0.3, H * 0.792, W * 0.07, 90);
  // 四角压暗一点
  g = x.createRadialGradient(W / 2, H * 0.45, W * 0.3, W / 2, H * 0.45, H * 0.75);
  g.addColorStop(0, 'rgba(60,40,20,0)');
  g.addColorStop(1, 'rgba(60,40,20,0.16)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  return c;
}

function boat(x, bx, by, s, seed) {
  // 船身：一笔弯弧；船夫：斗笠 + 身子；一根篙；水纹
  brush(x, line([[bx - s, by - s * 0.12], [bx - s * 0.3, by + s * 0.1], [bx + s * 0.5, by + s * 0.06], [bx + s * 1.05, by - s * 0.2]], 80), { w: s * 0.16, tail: 'point', seed, dry: 0.75, bleed: 0.3, color: 'rgba(28,27,25,0.9)' });
  brush(x, line([[bx + s * 0.15, by - s * 0.02], [bx + s * 0.18, by - s * 0.32]], 30), { w: s * 0.13, tail: 'round', seed: seed + 1, bleed: 0.2, color: 'rgba(28,27,25,0.9)' });
  x.fillStyle = 'rgba(28,27,25,0.92)';
  x.beginPath(); x.moveTo(bx + s * 0.02, by - s * 0.33); x.lineTo(bx + s * 0.18, by - s * 0.48); x.lineTo(bx + s * 0.34, by - s * 0.33); x.closePath(); x.fill();
  brush(x, line([[bx + s * 0.6, by - s * 0.75], [bx + s * 0.32, by + s * 0.35]], 40), { w: s * 0.035, tail: 'point', seed: seed + 2, bleed: 0.1, color: 'rgba(28,27,25,0.8)' });
  for (let i = 0; i < 3; i++) {
    brush(x, line([[bx - s * (1.2 - i * 0.2), by + s * (0.22 + i * 0.12)], [bx + s * (0.9 - i * 0.25), by + s * (0.24 + i * 0.12)]], 40), { w: s * 0.03, tail: 'point', seed: seed + 3 + i, bleed: 0.1, color: 'rgba(28,27,25,' + (0.35 - i * 0.08) + ')' });
  }
}

function pine(x, bx, by, h, seed) {
  const r = rng(seed);
  brush(x, line([[bx, by], [bx + h * 0.04, by - h * 0.5], [bx - h * 0.03, by - h]], 50), { w: h * 0.06, tail: 'point', seed, dry: 0.7, bleed: 0.3, color: 'rgba(25,24,22,0.95)' });
  for (let i = 0; i < 4; i++) {
    const yy = by - h * (0.45 + i * 0.16), dir = i % 2 ? -1 : 1, len = h * (0.42 - i * 0.07);
    for (let k = 0; k < 9; k++) {
      const ox = dir * len * (k / 9) + (r() - 0.5) * 4, oy = (r() - 0.5) * h * 0.05 - (k / 9) * h * 0.03;
      x.fillStyle = 'rgba(25,26,24,' + (0.5 + r() * 0.35).toFixed(2) + ')';
      x.beginPath(); x.ellipse(bx + ox, yy + oy, h * 0.07 * (1 - k / 14), h * 0.026, dir * 0.15, 0, 7); x.fill();
    }
  }
}

// ---------- 按钮底：一笔横画，左右端头 + 中间可拉伸 ----------
// 图 480×120：左 120 是起笔，右 120 是收笔，中间横向拉伸
function btnStroke(A, seed, opt) {
  opt = opt || {};
  const W = 480, H = 120, c = A.canvas(W, H), x = c.getContext('2d');
  const r = rng(seed);
  const y0 = H / 2 + (r() - 0.5) * 2;
  const pts = line([[24, y0 + 2], [140, y0], [300, y0], [446, y0 - 1]], 400);   // 中段走直，好和拉伸段接上
  brush(x, pts, { w: 90, seed, head: 0.08, headK: 0.55, dry: opt.dry || 0.84, streak: opt.streak == null ? 0.42 : opt.streak, tone: 0.25, rough: 0.045, bleed: 0.25, bristles: 34, color: '#000' });
  return uniformMiddle(tint(c, '#fff'), 120);
}

// 三段拉伸的图：中段（cap 到 W - cap）每一列都一样（只沿竖直方向变化），拉多长、截多短都没有接缝；
// 两个端头在靠近中段的 blend 像素里渐变成中段的样子。中段的样子取图正中一段的平均。
function uniformMiddle(c, cap, blend) {
  blend = blend || 56;
  const W = c.width, H = c.height, x = c.getContext('2d');
  const id = x.getImageData(0, 0, W, H), d = id.data;
  const prof = new Float32Array(H), x0 = Math.round(W / 2 - 40), x1 = Math.round(W / 2 + 40);
  for (let y = 0; y < H; y++) {
    let sum = 0;
    for (let X = x0; X < x1; X++) sum += d[(y * W + X) * 4 + 3];
    prof[y] = sum / (x1 - x0);
  }
  for (let y = 0; y < H; y++) {
    for (let X = 0; X < W; X++) {
      let k;   // 0 = 原图，1 = 中段
      if (X >= cap && X < W - cap) k = 1;
      else if (X < cap) k = smooth(cap - blend, cap, X);
      else k = 1 - smooth(W - cap, W - cap + blend, X);
      const i = (y * W + X) * 4;
      d[i] = d[i + 1] = d[i + 2] = 255;
      d[i + 3] = Math.round(d[i + 3] * (1 - k) + prof[y] * k);
    }
  }
  x.putImageData(id, 0, 0);
  return c;
}

// 空心按钮：毛笔勾的一圈
function btnRing(A, seed) {
  const W = 480, H = 120, c = A.canvas(W, H), x = c.getContext('2d');
  const top = line([[30, 21], [160, 20], [320, 20], [452, 19]], 260);
  const bot = line([[452, 100], [320, 100], [160, 100], [28, 101]], 260);
  const lft = line([[34, 16], [22, 60], [32, 104]], 80);
  const rgt = line([[446, 14], [458, 58], [448, 104]], 80);
  brush(x, top, { w: 7, seed, tail: 'point', dry: 0.85, head: 0.3, bleed: 0.2, color: '#000' });
  brush(x, bot, { w: 7, seed: seed + 1, tail: 'point', dry: 0.85, head: 0.3, bleed: 0.2, color: '#000' });
  brush(x, lft, { w: 6, seed: seed + 2, tail: 'point', dry: 0.6, head: 0.2, bleed: 0.2, color: '#000' });
  brush(x, rgt, { w: 6, seed: seed + 3, tail: 'point', dry: 0.6, head: 0.2, bleed: 0.2, color: '#000' });
  return uniformMiddle(tint(c, '#fff'), 120);
}

// ---------- 面板（九宫格，图 120×120，四边各 40） ----------
function rr(x, X, Y, W, H, R) {
  x.beginPath();
  x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R);
  x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath();
}

function panelPaper(A) {
  const S = 120, c = A.canvas(S, S), x = c.getContext('2d');
  // 投影
  const sh = A.canvas(S, S), sx = sh.getContext('2d');
  sx.fillStyle = 'rgba(70,50,25,0.30)'; rr(sx, 10, 13, S - 20, S - 20, 14); sx.fill();
  x.drawImage(blur(sh, 4.5), 0, 0);
  // 纸面：毛边
  const card = A.canvas(S, S), cx = card.getContext('2d');
  cx.fillStyle = '#fbf6ea'; rr(cx, 8, 8, S - 16, S - 16, 12); cx.fill();
  const edged = roughen(card, { edge: 2.5, amount: 0.25, pits: 0, seed: 4 });
  const ex = edged.getContext('2d');
  // 边缘泛黄（做旧）
  ex.globalCompositeOperation = 'source-atop';
  const lay = A.canvas(S, S), lx = lay.getContext('2d');
  lx.strokeStyle = 'rgba(176,140,86,0.55)'; lx.lineWidth = 6; rr(lx, 8, 8, S - 16, S - 16, 12); lx.stroke();
  ex.drawImage(blur(lay, 4), 0, 0);
  // 内框细线（书页的边栏）
  ex.strokeStyle = 'rgba(120,86,50,0.28)'; ex.lineWidth = 1.5; rr(ex, 17, 17, S - 34, S - 34, 6); ex.stroke();
  x.drawImage(edged, 0, 0);
  return c;
}

function panelInk(A) {
  const S = 120, c = A.canvas(S, S), x = c.getContext('2d');
  const sh = A.canvas(S, S), sx = sh.getContext('2d');
  sx.fillStyle = 'rgba(0,0,0,0.35)'; rr(sx, 10, 13, S - 20, S - 20, 14); sx.fill();
  x.drawImage(blur(sh, 4), 0, 0);
  const card = A.canvas(S, S), cx = card.getContext('2d');
  const g = cx.createLinearGradient(0, 8, 0, S - 8);
  g.addColorStop(0, '#2c2924'); g.addColorStop(1, '#1c1a17');
  cx.fillStyle = g; rr(cx, 8, 8, S - 16, S - 16, 12); cx.fill();
  const ed = roughen(card, { edge: 3, amount: 0.35, pits: 0, seed: 8 });
  const ex = ed.getContext('2d');
  ex.globalCompositeOperation = 'source-atop';
  ex.strokeStyle = 'rgba(214,190,140,0.30)'; ex.lineWidth = 1.5; rr(ex, 16, 16, S - 32, S - 32, 6); ex.stroke();
  x.drawImage(ed, 0, 0);
  return c;
}

function panelSlot(A) {
  const S = 120, c = A.canvas(S, S), x = c.getContext('2d');
  x.fillStyle = 'rgba(120,92,52,0.10)'; rr(x, 6, 6, S - 12, S - 12, 12); x.fill();
  // 内阴影：上边深、下边亮
  const s = A.canvas(S, S), sx = s.getContext('2d');
  sx.strokeStyle = 'rgba(80,58,30,0.45)'; sx.lineWidth = 6; rr(sx, 4, 7, S - 8, S - 8, 14); sx.stroke();
  const b = blur(s, 3);
  x.save(); rr(x, 6, 6, S - 12, S - 12, 12); x.clip(); x.drawImage(b, 0, 0); x.restore();
  x.strokeStyle = 'rgba(255,252,240,0.7)'; x.lineWidth = 1.5; x.beginPath(); x.moveTo(16, S - 5.5); x.lineTo(S - 16, S - 5.5); x.stroke();
  return c;
}

// 选中：朱红的双线框
function panelOn(A) {
  const S = 120, c = A.canvas(S, S), x = c.getContext('2d');
  x.strokeStyle = RED; x.lineWidth = 5; rr(x, 9, 9, S - 18, S - 18, 12); x.stroke();
  x.lineWidth = 1.6; rr(x, 17, 17, S - 34, S - 34, 6); x.stroke();
  return roughen(c, { edge: 1.5, amount: 0.3, pits: 0.1, seed: 12 });
}

// 卷轴装裱：外圈绫子 + 细线 + 纸心（中间透明，纸心在游戏里贴宣纸）。图 180×180，四边各 60
function mount(A) {
  const S = 180, B = 60, c = A.canvas(S, S), x = c.getContext('2d');
  const sh = A.canvas(S, S), sx = sh.getContext('2d');
  sx.fillStyle = 'rgba(40,28,12,0.45)'; sx.fillRect(8, 14, S - 16, S - 22);
  x.drawImage(blur(sh, 6), 0, 0);
  // 绫：淡赭色，细织纹
  const silk = A.canvas(S, S), k = silk.getContext('2d');
  const id = k.createImageData(S, S), d = id.data, nz = fbm(5, 4, 3), r = rng(9);
  for (let y = 0; y < S; y++) for (let X = 0; X < S; X++) {
    const i = (y * S + X) * 4, w = ((X + y) % 4 < 2 ? 1 : -1) * 0.018 + ((X - y + 400) % 6 < 3 ? 1 : -1) * 0.012;
    const m = 1 + (nz(X / S, y / S) - 0.5) * 0.06 + w + (r() - 0.5) * 0.02;
    d[i] = 196 * m; d[i + 1] = 178 * m; d[i + 2] = 140 * m; d[i + 3] = 255;
  }
  k.putImageData(id, 0, 0);
  x.save(); x.beginPath(); x.rect(6, 6, S - 12, S - 12); x.rect(B - 22, B - 22, S - 2 * (B - 22), S - 2 * (B - 22)); x.clip('evenodd');
  x.drawImage(silk, 0, 0); x.restore();
  // 细边：外缘深线、内缘深线 + 一圈浅色的“隔水”
  x.strokeStyle = 'rgba(70,48,24,0.75)'; x.lineWidth = 2; x.strokeRect(7, 7, S - 14, S - 14);
  x.fillStyle = '#efe3c8'; x.fillRect(B - 22, B - 22, S - 2 * (B - 22), 5); x.fillRect(B - 22, S - B + 17, S - 2 * (B - 22), 5);
  x.fillRect(B - 22, B - 22, 5, S - 2 * (B - 22)); x.fillRect(S - B + 17, B - 22, 5, S - 2 * (B - 22));
  x.strokeStyle = 'rgba(70,48,24,0.8)'; x.lineWidth = 1.5; x.strokeRect(B - 17, B - 17, S - 2 * (B - 17), S - 2 * (B - 17));
  return c;
}

// 卷轴的轴杆：图 360×48，左右 60 是轴头
function roller(A) {
  const W = 360, H = 48, c = A.canvas(W, H), x = c.getContext('2d');
  const sh = A.canvas(W, H), sx = sh.getContext('2d');
  sx.fillStyle = 'rgba(30,20,10,0.5)'; sx.fillRect(40, 20, W - 80, 20);
  x.drawImage(blur(sh, 4), 0, 0);
  // 杆：深色木头，上亮下暗
  let g = x.createLinearGradient(0, 10, 0, 38);
  g.addColorStop(0, '#6b4a30'); g.addColorStop(0.3, '#4a3220'); g.addColorStop(0.75, '#2b1c12'); g.addColorStop(1, '#1d130c');
  x.fillStyle = g; x.fillRect(44, 11, W - 88, 26);
  x.fillStyle = 'rgba(255,230,190,0.18)'; x.fillRect(44, 14, W - 88, 3);
  // 轴头：象牙色，带一道箍
  for (const side of [0, 1]) {
    const X = side ? W - 46 : 6;
    g = x.createLinearGradient(0, 4, 0, 44);
    g.addColorStop(0, '#f3ead3'); g.addColorStop(0.35, '#ddd0b0'); g.addColorStop(1, '#9e8f6e');
    x.fillStyle = g; rr(x, X, 5, 40, 38, 8); x.fill();
    x.fillStyle = 'rgba(110,80,40,0.55)'; x.fillRect(side ? X : X + 32, 7, 6, 34);
    x.strokeStyle = 'rgba(80,60,30,0.6)'; x.lineWidth = 1.2; rr(x, X, 5, 40, 38, 8); x.stroke();
  }
  return c;
}

// ---------- 印章 ----------
function sealBase(A, round, line) {
  const S = 160, c = A.canvas(S, S), x = c.getContext('2d');
  x.fillStyle = RED;
  if (line) {
    x.strokeStyle = RED; x.lineWidth = 13;
    if (round) { x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 14, 0, 7); x.stroke(); } else { rr(x, 13, 13, S - 26, S - 26, 9); x.stroke(); }
  } else if (round) { x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 8, 0, 7); x.fill(); } else { rr(x, 8, 8, S - 16, S - 16, 10); x.fill(); }
  // 印泥不匀：局部深浅
  const id = x.getImageData(0, 0, S, S), d = id.data, nz = fbm(round ? 21 : 22, 5, 4);
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const p = i / 4, m = nz((p % S) / S, Math.floor(p / S) / S);
    d[i] = Math.min(255, d[i] * (0.9 + m * 0.2)); d[i + 1] *= 0.85 + m * 0.3; d[i + 3] *= 0.86 + m * 0.14;
  }
  x.putImageData(id, 0, 0);
  return roughen(c, { edge: line ? 3 : 6, amount: line ? 0.5 : 0.75, pits: line ? 0.12 : 0.18, seed: (round ? 31 : 37) + (line ? 2 : 0) });
}

// 蚀刻颗粒：在游戏里用 destination-out 盖在印章上，让字也有残破
function sealGrain(A) {
  const S = 160, c = A.canvas(S, S), x = c.getContext('2d'), r = rng(77);
  x.fillStyle = '#000';
  for (let i = 0; i < 90; i++) {
    const px = r() * S, py = r() * S, s = 0.6 + r() * r() * 3.2;
    x.globalAlpha = 0.5 + r() * 0.5;
    x.beginPath(); x.ellipse(px, py, s, s * (0.5 + r() * 0.5), r() * 3, 0, 7); x.fill();
  }
  x.strokeStyle = '#000'; x.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const px = r() * S, py = r() * S, a = r() * 3, l = 6 + r() * 16;
    x.globalAlpha = 0.6; x.lineWidth = 0.8 + r() * 1.2;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
  }
  return c;
}

// ---------- 星 ----------
function starPath(x, cx, cy, R, inner) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, rr2 = i % 2 ? R * inner : R;
    const px = cx + Math.cos(a) * rr2, py = cy + Math.sin(a) * rr2;
    if (i) x.lineTo(px, py); else x.moveTo(px, py);
  }
  x.closePath();
}

function star(A, on) {
  const S = 128, c = A.canvas(S, S), x = c.getContext('2d');
  x.lineJoin = 'round';
  if (on) {
    x.fillStyle = RED; x.strokeStyle = RED; x.lineWidth = 7;
    starPath(x, S / 2, S / 2 + 4, 52, 0.47); x.fill(); x.stroke();
    const id = x.getImageData(0, 0, S, S), d = id.data, nz = fbm(55, 4, 4);
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const p = i / 4, m = nz((p % S) / S, Math.floor(p / S) / S);
      d[i] = Math.min(255, d[i] * (0.88 + m * 0.24)); d[i + 3] *= 0.85 + m * 0.15;
    }
    x.putImageData(id, 0, 0);
    const out = roughen(c, { edge: 4, amount: 0.6, pits: 0.16, seed: 57 });
    // 中间一道白文细线，像刻出来的
    const o = out.getContext('2d');
    o.globalCompositeOperation = 'destination-out';
    o.strokeStyle = '#000'; o.lineWidth = 3; o.lineJoin = 'round';
    starPath(o, S / 2, S / 2 + 4, 37, 0.45); o.globalAlpha = 0.85; o.stroke();
    return out;
  }
  // 空星：淡墨的一圈，里面极淡
  x.fillStyle = 'rgba(70,52,32,0.10)'; x.strokeStyle = 'rgba(70,52,32,0.45)'; x.lineWidth = 5;
  starPath(x, S / 2, S / 2 + 4, 49, 0.47); x.fill(); x.stroke();
  return roughen(c, { edge: 2, amount: 0.25, pits: 0, seed: 59 });
}

// ---------- 图标：毛笔画的小图，一张 6×5 的图集，每格 120。游戏里按需要的颜色重新着色 ----------
const ICON_ORDER = ['swap', 'ball', 'skill', 'fly', 'dash', 'jump',
  'float', 'steady', 'grow', 'star', 'lock', 'pause',
  'back', 'next', 'close', 'play', 'retry', 'home',
  'sound', 'music', 'vibrate', 'share', 'book', 'endless',
  'daily', 'settings', 'rain', 'flag', 'clock', 'ruler'];
const CELL = 120;

function drawIcon(x, name, seed) {
  // 坐标按 0–100 写，映射到格子里（留 8 的边）
  const k = (CELL - 16) / 100, o = 8;
  const P = pts => pts.map(([a, b]) => [o + a * k, o + b * k]);
  let sd = seed;
  const S = (pts, w, opt) => brush(x, line(P(pts), Math.max(40, pts.length * 30)), Object.assign({ w: w * k, seed: sd++, tail: 'point', dry: 0.72, head: 0.18, bleed: 0.15, streak: 0.25, bristles: 14, rough: 0.05, color: '#000' }, opt || {}));
  const arc = (cx, cy, R, a0, a1, n) => Array.from({ length: (n || 16) + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / (n || 16); return [cx + Math.cos(a) * R, cy + Math.sin(a) * R]; });
  const fill = (pts, rough) => {
    const t = A_.canvas(CELL, CELL), tx = t.getContext('2d');
    tx.fillStyle = '#000'; tx.beginPath(); P(pts).forEach(([a, b], i) => (i ? tx.lineTo(a, b) : tx.moveTo(a, b))); tx.closePath(); tx.fill();
    x.drawImage(roughen(t, { edge: 1.5, amount: rough == null ? 0.35 : rough, pits: 0.05, seed: sd++ }), 0, 0);
  };
  const dot = (cx, cy, R) => fill(arc(cx, cy, R, 0, Math.PI * 2, 20));
  const head = (tipX, tipY, ang, len, w) => {   // 箭头：两笔
    const a1 = ang + Math.PI * 0.8, a2 = ang - Math.PI * 0.8;
    S([[tipX + Math.cos(a1) * len, tipY + Math.sin(a1) * len], [tipX, tipY]], w, { tail: 'round', head: 0.1 });
    S([[tipX + Math.cos(a2) * len, tipY + Math.sin(a2) * len], [tipX, tipY]], w, { tail: 'round', head: 0.1 });
  };
  const PI = Math.PI;
  switch (name) {
    case 'swap':
      S(arc(50, 50, 32, PI * 1.08, PI * 1.9), 10, { tail: 'round' }); head(50 + Math.cos(PI * 1.9) * 32, 50 + Math.sin(PI * 1.9) * 32, PI * 0.4, 15, 8);
      S(arc(50, 50, 32, PI * 0.08, PI * 0.9), 10, { tail: 'round' }); head(50 + Math.cos(PI * 0.9) * 32, 50 + Math.sin(PI * 0.9) * 32, PI * 1.4, 15, 8);
      break;
    case 'ball': S(arc(50, 52, 36, -PI * 0.35, PI * 1.5, 30), 13, { tail: 'dry', dry: 0.62, streak: 0.4, bristles: 18 }); break;
    case 'skill':
    {
      const spark = (cx, cy, R, r0) => {
        const p = [];
        for (let i = 0; i < 4; i++) {
          const a = -PI / 2 + i * PI / 2;
          p.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]);
          for (let k = 1; k < 6; k++) {   // 内凹的弧
            const t = k / 6, b = a + t * PI / 2, rr0 = R * (1 - Math.sin(t * PI) * (1 - r0 / R));
            p.push([cx + Math.cos(b) * rr0 * (0.6 + 0.4 * Math.abs(Math.cos(t * PI))), cy + Math.sin(b) * rr0 * (0.6 + 0.4 * Math.abs(Math.cos(t * PI)))]);
          }
        }
        return p;
      };
      fill(spark(44, 56, 40, 9), 0.3);
      fill(spark(80, 18, 14, 3), 0.3);
    }
      break;
    case 'fly':
      S([[50, 60], [36, 34], [20, 30], [4, 42]], 13, { tail: 'point', head: 0.35, dry: 0.55 });
      S([[50, 60], [64, 34], [80, 30], [96, 42]], 13, { tail: 'point', head: 0.35, dry: 0.55 });
      S([[30, 80], [40, 74], [48, 78]], 5, { tail: 'point', head: 0 }); S([[52, 78], [60, 72], [70, 78]], 5, { tail: 'point', head: 0 });
      break;
    case 'dash':
      S([[6, 34], [48, 34]], 9); S([[16, 52], [56, 52]], 9); S([[6, 70], [44, 70]], 9);
      S([[60, 22], [88, 50], [60, 80]], 13, { tail: 'point', head: 0.25 });
      break;
    case 'jump':
      S([[10, 90], [90, 88]], 8, { tail: 'dry', dry: 0.7 });
      S([[50, 76], [50, 14]], 12, { tail: 'round' }); head(50, 12, -PI / 2, 22, 11);
      break;
    case 'float':
      fill([[8, 54], [92, 54], [82, 66], [66, 72], [34, 72], [18, 66]]);
      S([[50, 52], [50, 10]], 6, { tail: 'round' });
      fill([[54, 12], [54, 48], [82, 48]]);
      S([[6, 86], [22, 80], [38, 88], [54, 80], [70, 88], [94, 82]], 7, { tail: 'point' });
      break;
    case 'steady':
      S(arc(50, 18, 9, 0, PI * 2, 20), 7, { tail: 'round', head: 0 });
      S([[50, 28], [50, 88]], 11, { tail: 'round' });
      S([[28, 40], [72, 40]], 9, { tail: 'round' });
      S([[12, 60], [22, 80], [50, 90], [78, 80], [88, 60]], 9, { tail: 'point', head: 0.3 });
      head(12, 58, -PI * 0.5, 12, 7); head(88, 58, -PI * 0.5, 12, 7);
      break;
    case 'grow':
      S([[30, 70], [70, 30]], 10, { tail: 'round' });
      head(74, 26, -PI / 4, 24, 10); head(26, 74, PI * 0.75, 24, 10);
      S([[8, 8], [8, 92], [92, 92], [92, 8], [8, 8]], 4, { tail: 'point', dry: 0.9, head: 0.4 });
      break;
    case 'star': fill(Array.from({ length: 10 }, (_, i) => { const a = -PI / 2 + i * PI / 5, R = i % 2 ? 20 : 46; return [50 + Math.cos(a) * R, 54 + Math.sin(a) * R]; }), 0.5); break;
    case 'lock':
      S([[30, 50]].concat(arc(50, 38, 20, PI, PI * 2, 16), [[70, 50]]), 9, { tail: 'round', head: 0.1 });
      fill([[18, 46], [82, 46], [84, 90], [16, 90]]);
      x.save(); x.globalCompositeOperation = 'destination-out';
      x.beginPath(); x.arc(o + 50 * k, o + 64 * k, 6 * k, 0, 7); x.fill(); x.fillRect(o + 47.5 * k, o + 64 * k, 5 * k, 14 * k);
      x.restore();
      break;
    case 'pause': S([[34, 16], [34, 84]], 16, { tail: 'dry', dry: 0.75, bristles: 12 }); S([[66, 16], [66, 84]], 16, { tail: 'dry', dry: 0.75, bristles: 12 }); break;
    case 'back': S([[66, 10], [30, 50], [66, 90]], 14, { tail: 'point', head: 0.3 }); break;
    case 'next': S([[34, 10], [70, 50], [34, 90]], 14, { tail: 'point', head: 0.3 }); break;
    case 'close': S([[16, 16], [84, 84]], 13, { tail: 'point', head: 0.3 }); S([[84, 16], [16, 84]], 13, { tail: 'point', head: 0.3 }); break;
    case 'play': fill([[24, 10], [88, 50], [24, 90]], 0.45); break;
    case 'retry':
    {
      const a1 = PI * 1.3, ex = 50 + Math.cos(a1) * 34, ey = 52 + Math.sin(a1) * 34, da = a1 + PI / 2;
      S(arc(50, 52, 34, PI * 1.62, PI * 3.3, 30), 11, { tail: 'round', head: 0.2 });
      const tx = ex + Math.cos(da) * 16, ty = ey + Math.sin(da) * 16, nx = Math.cos(da + PI / 2) * 13, ny = Math.sin(da + PI / 2) * 13;
      fill([[tx, ty], [ex + nx, ey + ny], [ex - nx, ey - ny]], 0.3);
      break;
    }
    case 'home':
      S([[4, 50], [24, 40], [50, 14], [76, 40], [96, 50]], 10, { tail: 'point', head: 0.2 });
      S([[22, 48], [22, 90]], 8, { tail: 'round' }); S([[78, 48], [78, 90]], 8, { tail: 'round' });
      S([[16, 90], [84, 90]], 8, { tail: 'dry' });
      fill([[42, 62], [58, 62], [58, 90], [42, 90]]);
      break;
    case 'sound':
      fill([[8, 36], [28, 36], [50, 16], [50, 84], [28, 64], [8, 64]], 0.3);
      S(arc(52, 50, 18, -PI * 0.28, PI * 0.28, 10), 7, { tail: 'point' });
      S(arc(52, 50, 34, -PI * 0.3, PI * 0.3, 14), 7, { tail: 'point' });
      break;
    case 'music':
      fill(arc(34, 76, 14, 0, PI * 2, 20).map(([a, b]) => [34 + (a - 34) * 1.15, 76 + (b - 76) * 0.82]));
      S([[46, 74], [46, 10]], 8, { tail: 'round' });
      S([[46, 10], [70, 22], [80, 46]], 10, { tail: 'point', head: 0 });
      break;
    case 'vibrate':
      fill([[32, 12], [68, 12], [70, 16], [70, 84], [68, 88], [32, 88], [30, 84], [30, 16]], 0.2);
      x.save(); x.globalCompositeOperation = 'destination-out'; x.fillRect(o + 37 * k, o + 20 * k, 26 * k, 50 * k); x.restore();
      S([[22, 30], [12, 40], [22, 50], [12, 60], [22, 70]], 6, { tail: 'point' });
      S([[78, 30], [88, 40], [78, 50], [88, 60], [78, 70]], 6, { tail: 'point' });
      dot(50, 78, 4);
      break;
    case 'share':
      fill([[6, 48], [94, 10], [66, 90], [48, 62]], 0.3);
      x.save(); x.globalCompositeOperation = 'destination-out';
      brush(x, line(P([[48, 62], [92, 12]]), 40), { w: 4 * k, seed: sd++, tail: 'point', color: '#000', bleed: 0 });
      x.restore();
      S([[30, 66], [48, 62], [40, 86]], 6, { tail: 'round' });
      break;
    case 'book':
      S([[50, 24], [30, 14], [8, 18], [8, 82], [30, 78], [50, 88]], 8, { tail: 'round' });
      S([[50, 24], [70, 14], [92, 18], [92, 82], [70, 78], [50, 88]], 8, { tail: 'round' });
      S([[50, 24], [50, 88]], 6, { tail: 'round' });
      S([[18, 36], [38, 34]], 4); S([[18, 50], [38, 48]], 4); S([[62, 34], [82, 36]], 4); S([[62, 48], [82, 50]], 4);
      break;
    case 'endless': {
      const pts = [];
      for (let i = 0; i <= 48; i++) { const t = PI / 2 + i / 48 * PI * 2.08, s = Math.sin(t), cc = Math.cos(t), dd = 1 + s * s; pts.push([50 + 44 * cc / dd, 50 + 44 * s * cc / dd]); }
      S(pts, 10, { tail: 'dry', dry: 0.75, bristles: 16 });
      break;
    }
    case 'daily':
      S([[10, 22], [90, 22], [90, 90], [10, 90], [10, 22]], 7, { tail: 'round', head: 0 });
      fill([[10, 22], [90, 22], [90, 38], [10, 38]]);
      S([[30, 8], [30, 28]], 8, { tail: 'round' }); S([[70, 8], [70, 28]], 8, { tail: 'round' });
      for (let r2 = 0; r2 < 2; r2++) for (let c2 = 0; c2 < 3; c2++) fill([[24 + c2 * 20, 50 + r2 * 18], [36 + c2 * 20, 50 + r2 * 18], [36 + c2 * 20, 60 + r2 * 18], [24 + c2 * 20, 60 + r2 * 18]], 0.2);
      break;
    case 'settings': {
      const g = [];
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * PI * 2;
        for (const [da, R] of [[-0.2, 30], [-0.13, 44], [0.13, 44], [0.2, 30]]) g.push([50 + Math.cos(a + da) * R, 50 + Math.sin(a + da) * R]);
      }
      fill(g, 0.3);
      x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(o + 50 * k, o + 50 * k, 14 * k, 0, 7); x.fill(); x.restore();
      break;
    }
    case 'rain':
      fill(arc(34, 40, 16, PI * 0.5, PI * 1.5, 12).concat(arc(52, 30, 20, PI * 1.1, PI * 1.95, 12), arc(72, 42, 16, PI * 1.5, PI * 2.5, 12)), 0.25);
      S([[30, 66], [24, 84]], 6, { tail: 'point' }); S([[50, 64], [44, 90]], 6, { tail: 'point' }); S([[70, 66], [64, 84]], 6, { tail: 'point' });
      break;
    case 'flag':
      S([[22, 92], [22, 8]], 8, { tail: 'round' });
      fill([[24, 10], [46, 6], [66, 14], [88, 10], [88, 48], [66, 52], [46, 44], [24, 50]], 0.35);
      break;
    case 'clock':
      S(arc(50, 50, 38, -PI * 0.45, PI * 1.5, 30), 9, { tail: 'dry', dry: 0.8 });
      S([[50, 50], [50, 24]], 8, { tail: 'point', head: 0 }); S([[50, 50], [68, 60]], 8, { tail: 'point', head: 0 });
      dot(50, 50, 5);
      break;
    case 'ruler': {
      const R = (px, py) => { const a = -PI / 5, dx = px - 50, dy = py - 50; return [50 + dx * Math.cos(a) - dy * Math.sin(a), 50 + dx * Math.sin(a) + dy * Math.cos(a)]; };
      S([R(4, 36), R(96, 36), R(96, 64), R(4, 64), R(4, 36)], 7, { tail: 'round', head: 0 });
      for (let i = 0; i < 8; i++) { const X = 16 + i * 10, L = i % 2 ? 9 : 16; S([R(X, 37), R(X, 37 + L)], 4, { tail: 'point', head: 0 }); }
      break;
    }
    default: break;
  }
}

let A_ = null;
function icons(A) {
  A_ = A;
  const cols = 6, rows = Math.ceil(ICON_ORDER.length / cols);
  const sheet = A.canvas(cols * CELL, rows * CELL), sx = sheet.getContext('2d');
  ICON_ORDER.forEach((name, i) => {
    const c = A.canvas(CELL, CELL);
    drawIcon(c.getContext('2d'), name, 200 + i * 37);
    sx.drawImage(c, (i % cols) * CELL, Math.floor(i / cols) * CELL);
  });
  return compact(tint(sheet, '#fff'), 8);
}

// ---------- logo：书法写游戏名 + 一方印章 ----------
function inkText(A, W, H, draw, seed) {
  const m = A.canvas(W, H), x = m.getContext('2d');
  draw(x);
  const r = roughen(m, { edge: 2.2, amount: 0.3, pits: 0.04, seed });
  // 墨色深浅
  const id = r.getContext('2d').getImageData(0, 0, W, H), d = id.data, nz = fbm(seed + 3, 8, 4), st = fbm(seed + 5, 40, 2);
  for (let y = 0; y < H; y++) for (let X = 0; X < W; X++) {
    const i = (y * W + X) * 4;
    if (!d[i + 3]) continue;
    const v = nz(X / W, y / H * H / W) * 0.7 + st(X / W * 0.4, y / H * 2) * 0.3;
    d[i + 3] *= 0.84 + 0.16 * smooth(0.25, 0.6, v);
  }
  r.getContext('2d').putImageData(id, 0, 0);
  return r;
}

function sealImage(A, text, S, seed) {
  const base = sealBase(A, false, false);
  const c = A.canvas(S, S), x = c.getContext('2d');
  x.drawImage(base, 0, 0, S, S);
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = '#000';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const n = text.length, fs = n === 1 ? S * 0.62 : n === 2 ? S * 0.4 : S * 0.38;
  const pos = n === 1 ? [[0, 0]] : n === 2 ? [[0, -0.21], [0, 0.21]] : n === 3 ? [[0.21, 0], [-0.21, -0.21], [-0.21, 0.21]] : [[0.205, -0.205], [0.205, 0.205], [-0.205, -0.205], [-0.205, 0.205]];
  x.font = Math.round(fs) + 'px "' + FAM.title + '"';
  for (let i = 0; i < n; i++) x.fillText(text[i], S / 2 + pos[i][0] * S, S / 2 + pos[i][1] * S + fs * 0.04);
  x.globalAlpha = 0.7;
  x.drawImage(sealGrain(A), 0, 0, S, S);
  return roughen(c, { edge: 1.5, amount: 0.25, pits: 0.04, seed });
}

function logo(A, W, H, fam) {
  const name = BRAND.name, n = name.length;
  const c = A.canvas(W, H), x = c.getContext('2d');
  // 字依次排开，最后一个字右下角压一方印；整块居中
  const SEAL = 0.28;
  const size = Math.min(H * 0.8, (W * 0.94) / ((n - 1) * 0.9 + 1 + SEAL * 0.85));
  const sizes = [1.0, 0.9, 1.08, 0.95, 1.0, 0.92], rots = [-0.05, 0.035, -0.03, 0.04, -0.02, 0.03], dys = [-0.02, 0.07, -0.03, 0.05, 0, 0.04];
  const step = size * 0.9, blockW = step * (n - 1) + size + size * SEAL * 0.85;
  const x0 = (W - blockW) / 2 + size / 2, cy = H * 0.5;
  const glyph = (cx2, i, color) => inkText(A, W, H, g => {
    g.save(); g.translate(cx2, cy + dys[i % 6] * size); g.rotate(rots[i % 6]);
    g.font = Math.round(size * sizes[i % 6]) + 'px "' + fam + '"'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = color; g.fillText(name[i], 0, size * 0.04); g.restore();
  }, 90 + i * 7);
  // 字后面一圈纸色的光，压在山水上也看得清
  const halo = A.canvas(W, H), hx = halo.getContext('2d');
  const layers = [];
  for (let i = 0; i < n; i++) {
    const cx2 = x0 + i * step;
    const g = glyph(cx2, i, i === BRAND.accent ? RED : INK);
    layers.push(g);
    hx.drawImage(g, 0, 0);
  }
  const hal = tint(blur(halo, size * 0.06), 'rgba(250,245,232,1)');
  x.globalAlpha = 0.75; x.drawImage(hal, 0, 0); x.drawImage(hal, 0, 0); x.globalAlpha = 1;
  // 洇开的一层
  for (const g of layers) { x.globalAlpha = 0.35; x.drawImage(blur(g, 2.2), 0, 0); x.globalAlpha = 1; x.drawImage(g, 0, 0); }
  // 印章
  const ss = Math.round(size * SEAL), seal = sealImage(A, BRAND.seal || '字车', 160, 5);
  x.drawImage(seal, x0 + step * (n - 1) + size * 0.47, cy + size * 0.08, ss, ss);
  return compact(c, 10);
}

// PNG 省空间：透明度量化，全透明的像素颜色清零
function compact(c, step) {
  step = step || 6;
  const x = c.getContext('2d'), id = x.getImageData(0, 0, c.width, c.height), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = Math.min(255, Math.round(d[i + 3] / step) * step);
    d[i + 3] = a;
    if (!a) d[i] = d[i + 1] = d[i + 2] = 0;
  }
  x.putImageData(id, 0, 0);
  return c;
}

// ---------- 分享图、图标 ----------
function carSketch(A, x, cx, gy, s, fam) {
  // 一辆字做的车：后轮、车身、前轮（字要在标题字体的子集里）
  x.save();
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = Math.round(s * 0.62) + 'px "' + fam + '"';
  x.fillStyle = RED;
  x.fillText('回', cx - s * 0.5, gy - s * 0.3);
  x.fillText('口', cx + s * 0.5, gy - s * 0.3);
  x.font = Math.round(s * 1.0) + 'px "' + fam + '"';
  x.fillStyle = INK;
  x.fillText('山', cx, gy - s * 0.74);
  x.restore();
  brush(x, line([[cx - s * 1.8, gy + 2], [cx, gy], [cx + s * 1.9, gy + 3]], 200), { w: s * 0.06, seed: 41, tail: 'point', dry: 0.8, bleed: 0.3 });
}

function shareImage(A, W, H, fam, logoImg) {
  const c = paper(A, W, H, 61, { fibers: 0.5 });
  const x = c.getContext('2d');
  const bgc = titleBg(A, Math.round(W * 0.62), Math.round(W * 0.62 * 2.165));
  // 用标题页的山水下半截当背景
  x.globalAlpha = 0.95;
  x.drawImage(bgc, 0, bgc.height * 0.5, bgc.width, bgc.height * 0.5, 0, H * 0.3, W, W / bgc.width * bgc.height * 0.5);
  x.globalAlpha = 1;
  const s = sun(A, Math.round(H * 0.34), 'rgba(196,62,44,0.85)', 9);
  x.drawImage(s, W * 0.84 - s.width / 2, H * 0.2 - s.height / 2);
  const lw = W * 0.66;
  x.drawImage(logoImg, W * 0.03, H * 0.04, lw, lw * logoImg.height / logoImg.width);
  x.font = Math.round(H * 0.07) + 'px "' + fam + '"';
  x.fillStyle = 'rgba(40,36,30,0.9)'; x.textAlign = 'left'; x.textBaseline = 'middle';
  x.fillText(BRAND.slogan, W * 0.09, H * 0.47);
  carSketch(A, x, W * 0.66, H * 0.86, H * 0.2, fam);
  return c;
}

function iconImage(A, S, fam) {
  const c = paper(A, S, S, 71, { fibers: 0.8 });
  const x = c.getContext('2d');
  const ch = BRAND.name[BRAND.accent] || BRAND.name[0];
  // 朱红圆相
  const pts = [];
  for (let i = 0; i <= 40; i++) { const a = -1.1 + i / 40 * Math.PI * 1.88; pts.push([S / 2 + Math.cos(a) * S * 0.36, S / 2 + Math.sin(a) * S * 0.36]); }
  brush(x, line(pts, 500), { w: t => S * 0.075 * (1 - 0.45 * t), seed: 17, dry: 0.62, color: RED, streak: 0.5, bristles: 30 });
  const t = inkText(A, S, S, g => { g.font = Math.round(S * 0.5) + 'px "' + fam + '"'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = INK; g.fillText(ch, S / 2, S * 0.52); }, 19);
  x.globalAlpha = 0.35; x.drawImage(blur(t, 3), 0, 0); x.globalAlpha = 1; x.drawImage(t, 0, 0);
  const seal = sealImage(A, BRAND.name.slice(0, 2), 160, 7);
  x.drawImage(seal, S * 0.8, S * 0.81, S * 0.13, S * 0.13);
  return c;
}

const FAM = { title: 'CCC Brush' };

function registerFonts(A) {
  // 小包里的子集字体（logo 用）；推广图用缓存里的完整字体（字不一定在子集里）
  const sub = path.join(A.ROOT, 'assets', 'fonts', 'title.ttf');
  if (fs.existsSync(sub)) A.GlobalFonts.registerFromPath(sub, 'UI Title');
  const full = path.join(A.ROOT, '.cache', 'fonts', 'MaShanZheng-Regular.ttf');
  const hasFull = fs.existsSync(full) && A.GlobalFonts.registerFromPath(full, 'UI Title Full');
  FAM.title = 'UI Title';
  return hasFull ? 'UI Title Full' : 'UI Title';
}

module.exports = async function build(A) {
  const promoFam = registerFonts(A);
  const t0 = Date.now();
  A.save('paper', paper(A, 384, 384, 7, { tile: true }), 'jpg', 80);
  A.save('title', titleBg(A, 480, 1040), 'jpg', 78);
  A.save('brush', btnStroke(A, 5), 'png');
  A.save('ring', btnRing(A, 15), 'png');
  A.save('panel', panelPaper(A), 'png');
  A.save('panel-ink', panelInk(A), 'png');
  A.save('panel-slot', panelSlot(A), 'png');
  A.save('panel-on', panelOn(A), 'png');
  A.save('mount', mount(A), 'png');
  A.save('roller', roller(A), 'png');
  A.save('seal', sealBase(A, false, false), 'png');
  A.save('seal-round', sealBase(A, true, false), 'png');
  A.save('seal-line', sealBase(A, false, true), 'png');
  A.save('seal-line-round', sealBase(A, true, true), 'png');
  A.save('seal-grain', sealGrain(A), 'png');
  A.save('star', star(A, true), 'png');
  A.save('star-off', star(A, false), 'png');
  A.save('icons', icons(A), 'png');
  const lg = logo(A, 720, 300, FAM.title);
  A.save('logo', lg, 'png');
  // 进包的小分享图（< 60 KB）
  A.save('share', shareImage(A, 500, 400, FAM.title, lg), 'jpg', 80);
  // 推广图，不进包
  const promo = path.join(A.ROOT, 'promo');
  fs.mkdirSync(promo, { recursive: true });
  const bigLogo = logo(A, 1080, 450, promoFam);
  fs.writeFileSync(path.join(promo, 'share-1000x800.jpg'), shareImage(A, 1000, 800, promoFam, bigLogo).toBuffer('image/jpeg', 90));
  fs.writeFileSync(path.join(promo, 'icon-512.png'), iconImage(A, 512, promoFam).toBuffer('image/png'));
  writeManifest(A);
  console.log('  ui 素材用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
};

// assets/ui/ui.json：每张图的像素尺寸、九宫格边（[左, 上, 右, 下]，原图像素）、投影留边 pad、建议显示尺寸、用途。
// 所有图按 3 倍画：逻辑尺寸 = 像素 / 3。设计说明见 assets/ui/README.md。
function writeManifest(A) {
  const size = name => {
    const file = fs.readdirSync(A.dir).find(f => f.startsWith(name + '.'));
    const buf = fs.readFileSync(path.join(A.dir, file));
    // PNG / JPEG 头里读宽高
    if (file.endsWith('.png')) return { file, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), bytes: buf.length };
    let i = 2;
    while (i < buf.length) {
      const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xc2) return { file, w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), bytes: buf.length };
      i += 2 + len;
    }
    return { file, bytes: buf.length };
  };
  const D = {
    paper: { usage: '宣纸纹理，四边无缝，平铺（Cocos: Sprite TILED）。整屏背景、面板纸面都铺它', display: '按原像素平铺（3 倍屏上 128×128 逻辑像素一块）' },
    title: { usage: '标题页整屏背景（纸 + 日 + 远山 + 小舟），铺满裁切、底边对齐', display: '宽 ≥ 屏宽，等比放大' },
    brush: { usage: '按钮底：一笔横画，白色蒙版，用颜色乘出 ink / red / paper（Sprite.color）。左右端头不拉伸，中间横向拉伸（中段每一列都一样，拉多长都没有接缝；按钮很短时把端头整段压窄，不要裁）', border: [120, 0, 120, 0], tint: true, display: '节点高 = 按钮高 × 1.22（笔身约占图高 80%），节点宽 = 按钮宽 + 按钮高 × 0.12，居中' },
    ring: { usage: '空心按钮（ghost）：毛笔勾的一圈，白色蒙版', border: [120, 0, 120, 0], tint: true, display: '同 brush' },
    panel: { usage: '纸卡片：毛边、做旧的边、内框细线、投影。中心是平色，叠一层 paper 纹理（38% 不透明）更像纸', border: [40, 40, 40, 40], pad: [8, 8, 8, 8], display: '节点每边比卡片大 pad/3 ≈ 2.7 逻辑像素' },
    'panel-ink': { usage: '深色卡片（选中的部位卡等），上面的字用 #f6efdf', border: [40, 40, 40, 40], pad: [8, 8, 8, 8] },
    'panel-slot': { usage: '凹进去的格子（空候选、进度条底）', border: [40, 40, 40, 40], pad: [6, 6, 6, 6] },
    'panel-on': { usage: '选中：朱红双线框，叠在 panel 上面', border: [40, 40, 40, 40], pad: [8, 8, 8, 8] },
    mount: { usage: '卷轴装裱（弹窗）：外圈赭色绫子 + 隔水细边；中间透明，下面先铺纸心 #f7f0e0 + paper 纹理（70%）', border: [60, 60, 60, 60], pad: [6, 6, 6, 6], core: 38, display: '纸心离图边 38 像素（约 12.7 逻辑像素）' },
    roller: { usage: '卷轴的天杆、地杆：深色木杆 + 象牙轴头，横向拉伸', border: [60, 0, 60, 0], display: '高 16 逻辑像素，比弹窗左右各长 7；上杆中心在弹窗上边往上 4，下杆在下边往下 3' },
    seal: { usage: '方印底（白文：红底，字挖空）。字用 title 字体，挖空露出底下的纸；再叠 seal-grain 挖出残破', display: '1 字：字号 = 印宽 × 0.62；2 字竖排 × 0.40；3、4 字 × 0.37（三字时右边一字 × 1.3）' },
    'seal-round': { usage: '圆印底（白文）' },
    'seal-line': { usage: '方印框（朱文：红字红框，中间透明）' },
    'seal-line-round': { usage: '圆印框（朱文）' },
    'seal-grain': { usage: '印章残破颗粒，用 destination-out（或做成遮罩）盖在整方印上，不透明度 75%' },
    star: { usage: '朱红印星（拿到的星）', display: '显示边长 = 星距 × 1.09；每颗略转 -8° / 3° / 7°' },
    'star-off': { usage: '空星：淡墨描边' },
    icons: { usage: '图标图集，白色蒙版，6 列 × 5 行，每格 120，顺序见 order。用颜色乘出墨色、朱红等', tint: true, cell: 120, cols: 6, order: ICON_ORDER },
    logo: { usage: '游戏名书法 + 印章（名字来自 js/game/brand.js，改名后重新生成）', display: '宽 = 屏宽 × 0.8，高按比例' },
    share: { usage: '进包的转发图（5:4）', display: '500×400' },
  };
  const images = {};
  for (const name of Object.keys(D)) images[name] = Object.assign(size(name), D[name]);
  const out = {
    note: '由 tools/assets/ui.js 生成，不要手改。所有图按 3 倍像素画（逻辑尺寸 = 像素 / 3）。border 是九宫格四边 [左, 上, 右, 下]，单位原图像素；pad 是图里卡片外面留的投影边。设计说明见 README.md',
    scale: SRC_SCALE,
    palette: PALETTE,
    fonts: {
      title: { file: 'assets/fonts/title.ttf', family: 'CCC Brush', from: '马善政毛笔楷书 Ma Shan Zheng（OFL）', usage: '标题、按钮、印章、部位名；不要加粗' },
      body: { file: 'assets/fonts/body.ttf', family: 'CCC Text', from: '霞鹜文楷 Medium（OFL）', usage: '正文、说明、数字' },
    },
    images,
  };
  fs.writeFileSync(path.join(A.dir, 'ui.json'), JSON.stringify(out, null, 2) + '\n');
}

const SRC_SCALE = 3;
const PALETTE = {
  paper: '#f4eddc', paperDark: '#e6dcc4', card: '#fbf6ea', scrollCore: '#f7f0e0',
  ink: '#1f1d1a', inkBrush: '#1d1b18', inkSoft: '#5b554b', textOnInk: '#f6efdf',
  red: '#b3302a', redSoft: '#f0b49a', gold: '#d19a2a', rainBlue: '#2f5f8f',
  paperBtn: 'rgba(92,72,44,0.30)', disabledBtn: 'rgba(92,72,44,0.20)', overlay: 'rgba(22,19,15,0.36) + 四周暗角',
};

module.exports.ICON_ORDER = ICON_ORDER;
module.exports.CELL = CELL;
