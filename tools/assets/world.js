// 比赛世界的贴图：每章一套远景（远山、中景山峦、近景树石，横向无缝平铺、带透明），
// 地面纹理、地面边缘的淡墨、云雾、装饰（草木石头亭子）、道具匣、起点石碑、终点牌坊。
// 只在 tools/ 里跑，可以用很费的算法：多倍频噪声、逐像素处理、ctx.filter 模糊。
// 输出自己编码的 PNG（逐行挑最省的滤波、zlib 9 级；颜色少的图存成调色板），控制包体（assets/world 不超过 550 KB）。
// 跑：node tools/make-assets.js world
//
// 远景的画法：每层是一块“画布缓冲”，每个像素两个量：A 不透明度、T 墨色（0 是纸色/雾，1 是最浓的墨）。
// 每章给一条色带（纸色 → 淡彩 → 浓墨），T 查色带得到颜色。一座座山从远到近叠上去（近的遮住远的），
// 山脊墨浓、往下渐淡、山脚没入雾里；再加皴擦（竖向纹理）、苔点、小树、亭子。
// 层的最下面几行统一成“雾”（纸色、固定透明度），游戏里在层下面接着铺同样的雾，看不出边。
const zlib = require('zlib');

// ---------------- 随机数和噪声 ----------------
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const smooth = t => t * t * (3 - 2 * t);
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a, b, v) => smooth(clamp01((v - a) / (b - a)));
const lerp = (a, b, t) => a + (b - a) * t;

// 一维值噪声，周期 period（格点数）
function noise1(seed, period) {
  const r = mulberry32(seed), v = new Float32Array(period);
  for (let i = 0; i < period; i++) v[i] = r() * 2 - 1;
  return x => {
    const i = Math.floor(x), f = x - i;
    return lerp(v[((i % period) + period) % period], v[(((i + 1) % period) + period) % period], smooth(f));
  };
}
// 二维值噪声，x 方向周期 px，y 方向周期 py
function noise2(seed, px, py) {
  const r = mulberry32(seed), v = new Float32Array(px * py);
  for (let i = 0; i < v.length; i++) v[i] = r() * 2 - 1;
  const w = (i, p) => ((i % p) + p) % p;
  return (x, y) => {
    const i = Math.floor(x), j = Math.floor(y), fx = smooth(x - i), fy = smooth(y - j);
    const i0 = w(i, px), i1 = w(i + 1, px), j0 = w(j, py) * px, j1 = w(j + 1, py) * px;
    return lerp(lerp(v[j0 + i0], v[j0 + i1], fx), lerp(v[j1 + i0], v[j1 + i1], fx), fy);
  };
}
// 多倍频，u 是 0–1 的横坐标（在 0–1 上无缝），base 为最粗一层的格数；返回约 -1–1
function fbm1(seed, base, oct, gain) {
  const ns = [];
  for (let o = 0; o < oct; o++) ns.push(noise1(seed + o * 101, base << o));
  gain = gain || 0.5;
  let norm = 0; for (let o = 0, a = 1; o < oct; o++, a *= gain) norm += a;
  return u => { let s = 0, a = 1; for (let o = 0; o < oct; o++) { s += ns[o](u * (base << o)) * a; a *= gain; } return s / norm * 1.6; };
}
// 二维多倍频：u 横向 0–1 无缝，v 纵向（任意，周期很长）；纵向格数 = 横向格数 × aspect
function fbm2(seed, base, oct, gain, aspect) {
  const ns = [];
  for (let o = 0; o < oct; o++) ns.push(noise2(seed + o * 977, base << o, 1024));
  gain = gain || 0.5;
  let norm = 0; for (let o = 0, a = 1; o < oct; o++, a *= gain) norm += a;
  return (u, v) => { let s = 0, a = 1; for (let o = 0; o < oct; o++) { const f = base << o; s += ns[o](u * f, v * f * aspect) * a; a *= gain; } return s / norm * 1.6; };
}

// ---------------- PNG 编码 ----------------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
// 逐行试 5 种滤波，挑绝对值和最小的（调色板图一律不滤波，压得更小）
function deflateRows(raw, w, h, bpp, noFilter) {
  const stride = w * bpp, out = Buffer.alloc((stride + 1) * h), cand = [0, 1, 2, 3, 4].map(() => Buffer.alloc(stride));
  for (let y = 0; y < h; y++) {
    const row = raw.subarray(y * stride, (y + 1) * stride), prev = y ? raw.subarray((y - 1) * stride, y * stride) : null;
    let best = 0, bestScore = Infinity;
    for (let f = 0; f < (noFilter ? 1 : 5); f++) {
      const c = cand[f];
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? row[i - bpp] : 0, b = prev ? prev[i] : 0, cc = prev && i >= bpp ? prev[i - bpp] : 0;
        let p;
        if (f === 0) p = 0; else if (f === 1) p = a; else if (f === 2) p = b; else if (f === 3) p = (a + b) >> 1;
        else { const pa = Math.abs(b - cc), pb = Math.abs(a - cc), pc = Math.abs(a + b - 2 * cc); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : cc; }
        const v = (row[i] - p) & 255;
        c[i] = v; score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; best = f; }
    }
    out[y * (stride + 1)] = best;
    cand[best].copy(out, y * (stride + 1) + 1);
  }
  return zlib.deflateSync(out, { level: 9, memLevel: 9 });
}
function pngHeader(w, h, depth, type) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = depth; ihdr[9] = type;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr)]);
}
const IEND = chunk('IEND', Buffer.alloc(0));
// RGBA 像素（非预乘）→ PNG。不超过 256 种颜色就存调色板，否则 RGBA（全不透明存 RGB）
function encodePNG(w, h, px) {
  const d = Buffer.from(px.buffer, px.byteOffset, px.length);
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 0) { d[i] = d[i + 1] = d[i + 2] = 0; }
  const map = new Map(), idx = Buffer.alloc(w * h);
  let pal = true;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const key = d.readUInt32BE(i);
    let k = map.get(key);
    if (k === undefined) { if (map.size >= 256) { pal = false; break; } k = map.size; map.set(key, k); }
    idx[p] = k;
  }
  const parts = [];
  if (pal) {
    const keys = [...map.keys()].sort((a, b) => (a & 255) - (b & 255));
    const re = new Map(keys.map((k, i) => [k, i])), remap = new Uint8Array(map.size);
    for (const [k, i] of map) remap[i] = re.get(k);
    for (let i = 0; i < idx.length; i++) idx[i] = remap[idx[i]];
    const plte = Buffer.alloc(keys.length * 3), trns = Buffer.alloc(keys.length);
    keys.forEach((k, i) => { plte[i * 3] = k >>> 24; plte[i * 3 + 1] = (k >>> 16) & 255; plte[i * 3 + 2] = (k >>> 8) & 255; trns[i] = k & 255; });
    let tl = keys.length; while (tl > 0 && trns[tl - 1] === 255) tl--;
    parts.push(pngHeader(w, h, 8, 3), chunk('PLTE', plte));
    if (tl) parts.push(chunk('tRNS', trns.subarray(0, tl)));
    parts.push(chunk('IDAT', deflateRows(idx, w, h, 1, true)));
  } else {
    let opaque = true;
    for (let i = 3; i < d.length; i += 4) if (d[i] !== 255) { opaque = false; break; }
    if (opaque) {
      const rgb = Buffer.alloc(w * h * 3);
      for (let i = 0, j = 0; i < d.length; i += 4, j += 3) { rgb[j] = d[i]; rgb[j + 1] = d[i + 1]; rgb[j + 2] = d[i + 2]; }
      parts.push(pngHeader(w, h, 8, 2), chunk('IDAT', deflateRows(rgb, w, h, 3)));
    } else parts.push(pngHeader(w, h, 8, 6), chunk('IDAT', deflateRows(d, w, h, 4)));
  }
  parts.push(IEND);
  return Buffer.concat(parts);
}

// 色带：[[位置 0–1, '#rrggbb'], ...] → 取色函数
function ramp(stops) {
  const st = stops.map(([p, c]) => [p, [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]]);
  return t => {
    t = clamp01(t);
    let i = 0; while (i < st.length - 2 && t > st[i + 1][0]) i++;
    const [p0, c0] = st[i], [p1, c1] = st[i + 1], f = clamp01((t - p0) / (p1 - p0 || 1));
    return [lerp(c0[0], c1[0], f), lerp(c0[1], c1[1], f), lerp(c0[2], c1[2], f)];
  };
}

// 画布缓冲 → 调色板 RGBA：墨色 tl 级 × 不透明度 al 级（tl × al ≤ 256），两个量都做误差扩散抖动，渐变不起台阶
function quantize(B, rampFn, tl, al) {
  const { w, h } = B, out = new Uint8ClampedArray(w * h * 4);
  const eA = [new Float32Array(w + 2), new Float32Array(w + 2)], eT = [new Float32Array(w + 2), new Float32Array(w + 2)];
  const lut = []; for (let i = 0; i < tl; i++) lut.push(rampFn(tl > 1 ? i / (tl - 1) : 0).map(Math.round));
  for (let y = 0; y < h; y++) {
    const ca = eA[y & 1], na = eA[(y + 1) & 1], ct = eT[y & 1], nt = eT[(y + 1) & 1];
    na.fill(0); nt.fill(0);
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const a = clamp01(B.A[p] + ca[x + 1]);
      const qa = Math.round(a * (al - 1)) / (al - 1), ea = a - qa;
      ca[x + 2] += ea * 7 / 16; na[x] += ea * 3 / 16; na[x + 1] += ea * 5 / 16; na[x + 2] += ea / 16;
      let qi = 0;
      if (qa > 0 && tl > 1) {
        const t = clamp01(B.T[p] + ct[x + 1]);
        qi = Math.round(t * (tl - 1));
        const et = t - qi / (tl - 1);
        ct[x + 2] += et * 7 / 16; nt[x] += et * 3 / 16; nt[x + 1] += et * 5 / 16; nt[x + 2] += et / 16;
      }
      const c = lut[qi];
      out[p * 4] = c[0]; out[p * 4 + 1] = c[1]; out[p * 4 + 2] = c[2]; out[p * 4 + 3] = Math.round(qa * 255);
    }
  }
  return out;
}

// ---------------- 画布缓冲 ----------------
function buf(w, h) { return { w, h, A: new Float32Array(w * h), T: new Float32Array(w * h) }; }
// 在 (x, y) 叠一层不透明度 a、墨色 t（x 自动绕回，保证横向无缝）
function over(B, x, y, a, t) {
  if (a <= 0 || y < 0 || y >= B.h) return;
  x = ((x % B.w) + B.w) % B.w;
  const p = y * B.w + x, oa = B.A[p], na = a + oa * (1 - a);
  B.T[p] = (t * a + B.T[p] * oa * (1 - a)) / na;
  B.A[p] = na;
}
// 软边圆点
function dot(B, cx, cy, r, a, t, soft) {
  soft = soft == null ? 1 : soft;
  const R = r + soft;
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) {
    for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const k = 1 - sstep(r - soft, r + soft, d);
      if (k > 0) over(B, x, y, a * k, t);
    }
  }
}
// 高斯模糊（三次盒式），在预乘空间里做，横向绕回
function blur(B, r) {
  if (r <= 0) return;
  const { w, h } = B, pa = new Float32Array(w * h), pt = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) { pa[i] = B.A[i]; pt[i] = B.A[i] * B.T[i]; }
  const box = Math.max(1, Math.round(r * 0.8));
  const tmp = new Float32Array(Math.max(w, h));
  const passH = arr => {
    for (let y = 0; y < h; y++) {
      const o = y * w; let s = 0;
      for (let i = -box; i <= box; i++) s += arr[o + ((i % w) + w) % w];
      for (let x = 0; x < w; x++) {
        tmp[x] = s / (2 * box + 1);
        s += arr[o + ((x + box + 1) % w)] - arr[o + ((x - box) % w + w) % w];
      }
      for (let x = 0; x < w; x++) arr[o + x] = tmp[x];
    }
  };
  const passV = arr => {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -box; i <= box; i++) s += arr[Math.min(h - 1, Math.max(0, i)) * w + x];
      for (let y = 0; y < h; y++) {
        tmp[y] = s / (2 * box + 1);
        s += arr[Math.min(h - 1, y + box + 1) * w + x] - arr[Math.max(0, y - box) * w + x];
      }
      for (let y = 0; y < h; y++) arr[y * w + x] = tmp[y];
    }
  };
  for (let k = 0; k < 3; k++) { passH(pa); passH(pt); passV(pa); passV(pt); }
  for (let i = 0; i < w * h; i++) { B.A[i] = pa[i]; B.T[i] = pa[i] > 1e-5 ? pt[i] / pa[i] : 0; }
}
// 用画布画细节（亭子、树、船……）：draw(ctx) 用任意颜色画，只取不透明度，按墨色 t 叠进缓冲。横向画三遍保证无缝
function paint(A, B, t, draw, alpha) {
  const c = A.canvas(B.w, B.h), ctx = c.getContext('2d');
  for (const ox of [-B.w, 0, B.w]) { ctx.save(); ctx.translate(ox, 0); draw(ctx); ctx.restore(); }
  const d = ctx.getImageData(0, 0, B.w, B.h).data;
  alpha = alpha == null ? 1 : alpha;
  for (let p = 0, i = 3; p < B.w * B.h; p++, i += 4) if (d[i]) over(B, p % B.w, (p / B.w) | 0, d[i] / 255 * alpha, t);
}

module.exports = { mulberry32, noise1, noise2, fbm1, fbm2, encodePNG, quantize, ramp, buf, over, dot, blur, paint, sstep, clamp01, lerp, smooth };

// ---------------- 山 ----------------
// 峰形：t 为 -1–1 的横向位置，返回 0–1 的高度
const SHAPES = {
  round: t => Math.pow(1 - t * t, 1.5),                         // 馒头山
  hill: t => Math.pow(1 - t * t, 2.6),                          // 缓丘
  peak: t => Math.pow(1 - Math.abs(t), 1.25),                   // 尖峰
  karst: t => Math.pow(1 - Math.pow(Math.abs(t), 3.2), 1.6),    // 石灰岩孤峰（桂林那样）
  mesa: t => 1 - sstep(0.55, 1, Math.abs(t)),                   // 方山、台地
};

// 一重山：n 座峰从高到低（从远到近）叠上去，近的遮住远的。o 的字段见各章的配方
function range(B, o) {
  const r = mulberry32(o.seed), { w, h } = B;
  const peaks = [];
  for (let i = 0; i < o.n; i++) {
    const hh = lerp(o.hMin, o.hMax, Math.pow(r(), o.hPow || 1));
    peaks.push({
      c: (i + 0.15 + r() * 0.7) / o.n * w, h: hh,
      w: lerp(o.wMin, o.wMax, r()) * (o.wByH ? (0.6 + 0.6 * hh / o.hMax) : 1),
      skew: 0.7 + r() * 0.6, base: o.base + (r() - 0.5) * (o.baseJit || 0), seed: o.seed * 31 + i * 7,
      shape: Array.isArray(o.shape) ? o.shape[Math.floor(r() * o.shape.length)] : o.shape,
    });
  }
  peaks.sort((a, b) => b.h - a.h);
  if (o.front) peaks.reverse();
  const streakN = fbm2(o.seed + 5, o.streakBase || 64, 3, 0.55, o.streakAspect || 0.12);
  const strataN = fbm1(o.seed + 9, 16, 3, 0.5);
  for (const pk of peaks) {
    const rough = fbm1(pk.seed, o.roughBase || 24, 4, 0.55), edgeN = fbm1(pk.seed + 3, 12, 3, 0.5), mistN = fbm1(pk.seed + 4, 6, 3, 0.5);
    const shapeF = SHAPES[pk.shape];
    const wl = pk.w * pk.skew, wr = pk.w / pk.skew;
    const topY = pk.base - pk.h;
    for (let xi = Math.floor(pk.c - wl); xi <= Math.ceil(pk.c + wr); xi++) {
      const tt = xi + 0.5 < pk.c ? (xi + 0.5 - pk.c) / wl : (xi + 0.5 - pk.c) / wr;
      if (Math.abs(tt) >= 1) continue;
      const s = shapeF(tt);
      if (s <= 0.002) continue;
      const u = ((xi % w) + w) % w / w;
      const top = pk.base - pk.h * s - rough(u) * (o.rough || 0) * Math.sqrt(s);
      const span = Math.max(4, pk.base - top);
      const mTop = pk.base - pk.h * (o.mistTop == null ? 0.35 : o.mistTop) + mistN(u) * (o.mistJit || 10);
      const mBot = mTop + (o.mistLen || 30);
      for (let y = Math.max(0, Math.floor(top) - 1); y < h; y++) {
        const dy = y + 0.5 - top;
        const cov = sstep(-0.75, 0.75, dy);
        if (cov <= 0) continue;
        const f = clamp01(dy / span);
        let t = lerp(o.tTop, o.tBody, sstep(0, o.bodyFall || 0.6, f));
        t += (o.tEdge || 0) * Math.exp(-dy / (o.edgeW || 2)) * (0.65 + 0.7 * (edgeN(u) * 0.5 + 0.5));
        t += (o.side || 0) * sstep(-0.3, 0.8, tt) * Math.pow(1 - f, 0.6);
        if (o.streak) {
          // 披麻皴：从峰顶往下放射的竖纹
          const rel = Math.max(0.12, (y - topY) / (pk.base - topY));
          const sx = pk.c + (xi - pk.c) / rel;
          const n = streakN(((sx % w) + w) % w / w, y / w);
          t += o.streak * Math.max(0, n - 0.15) * (1 - f * 0.7);
        }
        if (o.strata) {
          // 折带皴：横向的岩层
          const ph = (y + strataN(u) * 10) / (o.strataGap || 9);
          t += o.strata * Math.pow(Math.abs(Math.sin(ph * Math.PI)), 14) * (0.4 + 0.6 * (1 - f));
        }
        const m = sstep(mTop, mBot, y);
        const a = lerp(o.aBody, o.mistA, m) * cov;
        over(B, xi, y, a, clamp01(t) * (1 - m) + (o.mistT || 0) * m);
      }
      // 山脊上的苔点
      if (o.moss && s > 0.35 && r() < o.moss) {
        const k = 1 + Math.floor(r() * 3);
        for (let j = 0; j < k; j++) dot(B, xi + (r() - 0.5) * 4, top + r() * 3 - 0.5, 0.7 + r() * (o.mossR || 1.2), 0.9, o.mossT || 0.9, 0.6);
      }
    }
    pk.top = topY;
  }
  return peaks;
}

// 层的最下面 rows 行渐变成统一的雾（纸色，不透明度 a），游戏里接着往下铺同样的雾
function mistBottom(B, rows, a) {
  const { w, h } = B;
  for (let y = h - rows; y < h; y++) {
    const k = sstep(h - rows, h - 2, y);
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const na = lerp(B.A[p], a, k);
      B.T[p] = na > 0 ? lerp(B.T[p] * B.A[p], 0, k) / na : 0;
      B.A[p] = na;
    }
  }
}
// 一条横向的雾带：中心 y、厚 th，不透明度 a，边缘起伏
function mistBand(B, seed, y0, th, a) {
  const n = fbm1(seed, 6, 4, 0.55), n2 = fbm1(seed + 1, 10, 3, 0.5);
  for (let x = 0; x < B.w; x++) {
    const u = x / B.w, c = y0 + n(u) * th * 0.5, hh = th * (0.6 + 0.4 * (n2(u) * 0.5 + 0.5));
    for (let y = Math.floor(c - hh); y <= Math.ceil(c + hh); y++) {
      const k = 1 - sstep(0, hh, Math.abs(y - c));
      over(B, x, y, a * k * k, 0);
    }
  }
}

module.exports.range = range;
module.exports.mistBottom = mistBottom;
module.exports.mistBand = mistBand;

// ---------------- 画笔（在 canvas 上画，生成装饰和近景的细节） ----------------
// 颜色：C(t, a) 返回墨色 t（0 纸、1 浓墨）、不透明度 a 的颜色。画远景时用灰度（只取明暗），画装饰时用真墨色
const INK = [29, 27, 24], PAPER = [244, 237, 220];
const inkColor = (t, a) => {
  const c = [0, 1, 2].map(i => Math.round(lerp(PAPER[i], INK[i], clamp01(t))));
  return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (a == null ? 1 : a).toFixed(3) + ')';
};
const grayColor = (t, a) => { const g = Math.round(255 * (1 - clamp01(t))); return 'rgba(' + g + ',' + g + ',' + g + ',' + (a == null ? 1 : a).toFixed(3) + ')'; };
const hex = (c, a) => 'rgba(' + parseInt(c.slice(1, 3), 16) + ',' + parseInt(c.slice(3, 5), 16) + ',' + parseInt(c.slice(5, 7), 16) + ',' + (a == null ? 1 : a) + ')';

function bez(p0, p1, p2, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return out;
}
function bez3(p0, p1, p2, p3, n) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
  }
  return out;
}
// 一笔：沿折线画一条宽度变化的带子。wf(s) 给出 0–1 位置上的宽度
function brush(ctx, pts, wf, fill) {
  const L = [], R = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1];
    const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const w = wf(i / (n - 1)) / 2;
    L.push([pts[i][0] - ty * w, pts[i][1] + tx * w]);
    R.push([pts[i][0] + ty * w, pts[i][1] - tx * w]);
  }
  ctx.beginPath();
  ctx.moveTo(L[0][0], L[0][1]);
  for (const p of L) ctx.lineTo(p[0], p[1]);
  for (let i = n - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
  ctx.closePath();
  if (fill) ctx.fillStyle = fill;
  ctx.fill();
}
// 起笔重、收笔尖的宽度曲线
const taper = (w0, w1, head) => s => lerp(w0, w1, s) * (head ? Math.min(1, 0.45 + s * 4) : 1) * (s > 0.85 ? Math.max(0.15, (1 - s) / 0.15) : 1);

// 松：弯曲的干、几根横枝、一团团针叶
function pine(ctx, x, y, H, r, C, opt) {
  opt = opt || {};
  const lean = (r() - 0.5) * 0.4 + (opt.lean || 0);
  const top = [x + lean * H * 0.3, y - H];
  const trunk = bez3([x, y], [x - lean * H * 0.2, y - H * 0.35], [x + lean * H * 0.55, y - H * 0.6], top, 24);
  // 枝的位置先定好，叶团跟着枝走
  const pads = [[top[0], top[1] + H * 0.02, 1.15]];
  const nb = 3 + Math.floor(r() * 2), branches = [];
  for (let i = 0; i < nb; i++) {
    const p = trunk[Math.floor(lerp(10, 21, (i + r() * 0.5) / nb))];
    const dir = i % 2 ? 1 : -1, len = H * (0.16 + r() * 0.16) * (1 - i / nb * 0.35);
    const end = [p[0] + dir * len, p[1] - len * (0.1 + r() * 0.2)];
    branches.push(bez(p, [p[0] + dir * len * 0.5, p[1] + len * 0.12], end, 10));
    pads.push([end[0], end[1], 0.9 - i * 0.05]);
  }
  // 叶团下的淡墨（模糊的扁团，正好垫在针叶下面）
  if (opt.wash !== false) {
    ctx.save();
    ctx.filter = 'blur(' + (H * 0.022).toFixed(1) + 'px)';
    for (const [px, py, k] of pads) {
      ctx.fillStyle = C(0.5, 0.42);
      ctx.beginPath(); ctx.ellipse(px, py - H * 0.015, H * 0.15 * k, H * 0.045 * k, 0, 0, 7); ctx.fill();
    }
    ctx.restore();
  }
  brush(ctx, trunk, s => H * lerp(0.07, 0.022, s), C(0.85, 0.95));
  // 树皮鳞纹
  ctx.strokeStyle = C(0.95, 0.8); ctx.lineWidth = Math.max(0.8, H * 0.007);
  for (let i = 2; i < 18; i += 2) {
    const p = trunk[i], wv = H * lerp(0.07, 0.022, i / 24) * 0.4;
    ctx.beginPath(); ctx.arc(p[0] + (r() - 0.5) * wv, p[1], wv * 0.6, Math.PI * 0.1, Math.PI * 0.9); ctx.stroke();
  }
  for (const br of branches) brush(ctx, br, s => H * lerp(0.028, 0.008, s), C(0.85, 0.95));
  // 针叶：每个叶团是一排扇形针轮，上面一层浓、下面一层淡
  for (const [px, py, k] of pads) {
    const pw = H * 0.075 * k;
    for (const [layer, t, al] of [[0, 0.6, 0.7], [1, 0.95, 0.9]]) {
      const n = 5 + Math.floor(r() * 2);
      for (let q = 0; q < n; q++) {
        const cx = px + (q / (n - 1) - 0.5) * pw * 3.2 + (r() - 0.5) * pw * 0.4;
        const cy = py - layer * pw * 0.25 + Math.abs(q / (n - 1) - 0.5) * pw * 0.5 + (r() - 0.5) * pw * 0.2;
        ctx.strokeStyle = C(t, al); ctx.lineWidth = Math.max(0.7, H * 0.0055);
        const m = 11;
        for (let j = 0; j < m; j++) {
          const ang = Math.PI * (1.0 + j / (m - 1)), l = pw * (0.75 + r() * 0.3);
          ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * l, cy + Math.sin(ang) * l * 0.6); ctx.stroke();
        }
      }
    }
  }
}

// 点叶树：干、分枝、一簇簇墨点（深浅两层）
function dotTree(ctx, x, y, H, r, C, opt) {
  opt = opt || {};
  const lean = (r() - 0.5) * 0.3;
  const top = [x + lean * H * 0.3, y - H * 0.62];
  const trunk = bez([x, y], [x - lean * H * 0.2, y - H * 0.35], top, 16);
  brush(ctx, trunk, s => H * lerp(0.06, 0.025, s), C(0.85, 0.95));
  const crowns = [];
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i - 1) * 0.7 + (r() - 0.5) * 0.3, len = H * (0.2 + r() * 0.12);
    const p = trunk[10 + i * 2], end = [p[0] + Math.cos(a) * len, p[1] + Math.sin(a) * len];
    brush(ctx, bez(p, [lerp(p[0], end[0], 0.5), lerp(p[1], end[1], 0.6)], end, 8), s => H * lerp(0.025, 0.008, s), C(0.85, 0.9));
    crowns.push(end);
  }
  crowns.push([top[0], top[1] - H * 0.12]);
  const R = H * (opt.crown || 0.22);
  ctx.save();
  ctx.filter = 'blur(' + (H * 0.025).toFixed(1) + 'px)';
  ctx.fillStyle = opt.wash || C(0.3, 0.45);
  for (const c of crowns) { ctx.beginPath(); ctx.ellipse(c[0], c[1], R * 1.1, R * 0.75, 0, 0, 7); ctx.fill(); }
  ctx.restore();
  for (const [layer, t, a, n] of [[0, 0.55, 0.55, 70], [1, 0.9, 0.85, 50]]) {
    ctx.fillStyle = opt.dots ? opt.dots[layer] : C(t, a);
    for (const c of crowns) {
      for (let j = 0; j < n / crowns.length * 1.6; j++) {
        const ang = r() * Math.PI * 2, d = Math.sqrt(r());
        const px = c[0] + Math.cos(ang) * d * R, py = c[1] + Math.sin(ang) * d * R * 0.7 - layer * R * 0.15;
        const rr = H * (0.012 + r() * 0.014) * (layer ? 0.9 : 1.2);
        ctx.beginPath(); ctx.ellipse(px, py, rr * 1.4, rr, (r() - 0.5) * 0.6, 0, 7); ctx.fill();
      }
    }
  }
}

// 柳：斜干、垂下的细枝
function willow(ctx, x, y, H, r, C, opt) {
  opt = opt || {};
  const lean = 0.25 + r() * 0.2;
  const top = [x + lean * H * 0.4, y - H * 0.75];
  const trunk = bez([x, y], [x + lean * H * 0.05, y - H * 0.4], top, 16);
  ctx.save();
  ctx.filter = 'blur(' + (H * 0.04).toFixed(1) + 'px)';
  ctx.fillStyle = opt.wash || C(0.3, 0.35);
  ctx.beginPath(); ctx.ellipse(top[0] + H * 0.05, top[1] + H * 0.2, H * 0.38, H * 0.3, 0, 0, 7); ctx.fill();
  ctx.restore();
  brush(ctx, trunk, s => H * lerp(0.07, 0.03, s), C(0.85, 0.95));
  const heads = [];
  for (let i = 0; i < 4; i++) {
    const p = trunk[8 + i * 2], a = -Math.PI / 2 + (r() - 0.3) * 1.6, len = H * (0.15 + r() * 0.15);
    const end = [p[0] + Math.cos(a) * len, p[1] + Math.sin(a) * len];
    brush(ctx, bez(p, [lerp(p[0], end[0], 0.3), end[1]], end, 8), s => H * lerp(0.025, 0.008, s), C(0.85, 0.9));
    heads.push(end);
  }
  heads.push(top);
  ctx.lineCap = 'round';
  for (const hd of heads) {
    for (let j = 0; j < 9; j++) {
      const sx = hd[0] + (r() - 0.5) * H * 0.25, sy = hd[1] + (r() - 0.5) * H * 0.06;
      const len = H * (0.3 + r() * 0.35), dx = (r() - 0.3) * H * 0.12;
      ctx.strokeStyle = opt.twig || C(0.6 + r() * 0.3, 0.7);
      ctx.lineWidth = Math.max(0.6, H * 0.006);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(sx + dx * 2 + H * 0.05, sy + len * 0.15, sx + dx, sy + len); ctx.stroke();
      // 柳叶：细枝上的小撇
      ctx.fillStyle = opt.leaf || C(0.55, 0.6);
      for (let q = 0.3; q < 1; q += 0.12) {
        const lx = lerp(sx, sx + dx, q) + H * 0.02 * Math.sin(q * 3), ly = sy + len * q;
        ctx.beginPath(); ctx.ellipse(lx + (r() - 0.5) * 2, ly, H * 0.006, H * 0.018, (r() - 0.5) * 0.8, 0, 7); ctx.fill();
      }
    }
  }
}

// 枯树：蟹爪枝
function bareTree(ctx, x, y, H, r, C, opt) {
  opt = opt || {};
  const bend = opt.bend || 0;
  function branch(p, a, len, wd, depth) {
    const end = [p[0] + Math.cos(a) * len + bend * len * 0.3, p[1] + Math.sin(a) * len];
    const mid = [lerp(p[0], end[0], 0.5) + (r() - 0.5) * len * 0.3, lerp(p[1], end[1], 0.5) + (r() - 0.5) * len * 0.2];
    brush(ctx, bez(p, mid, end, 8), s => lerp(wd, wd * 0.55, s), C(0.88, 0.95));
    if (depth <= 0 || wd < 0.8) return;
    const k = 2 + (r() < 0.4 ? 1 : 0);
    for (let i = 0; i < k; i++) branch(end, a + (i - (k - 1) / 2) * (0.5 + r() * 0.4) + bend * 0.25, len * (0.55 + r() * 0.2), wd * 0.6, depth - 1);
  }
  branch([x, y], -Math.PI / 2 + (r() - 0.5) * 0.2 + bend * 0.3, H * 0.42, H * 0.07, opt.depth || 4);
}

// 竹：几竿带节的竹子和一簇簇竹叶
function bamboo(ctx, x, y, H, r, C, opt) {
  opt = opt || {};
  const bend = opt.bend || 0;
  for (let i = 0; i < 3; i++) {
    const bx = x + (i - 1) * H * 0.08 + (r() - 0.5) * H * 0.05, hh = H * (0.7 + r() * 0.3), lean = (r() - 0.5) * 0.15 + bend * 0.25;
    const n = 6 + Math.floor(r() * 3);
    for (let j = 0; j < n; j++) {
      const a = j / n, b = (j + 1) / n - 0.012;
      const p0 = [bx + lean * hh * a * a, y - hh * a], p1 = [bx + lean * hh * b * b, y - hh * b];
      brush(ctx, [p0, p1], () => H * 0.022 * (1 - a * 0.4), C(0.6 + i * 0.12, 0.9));
      if (j > 1 && r() < 0.6) {
        // 一簇叶
        const dir = r() < 0.5 ? -1 : 1;
        for (let q = 0; q < 3 + Math.floor(r() * 3); q++) {
          const ang = (dir > 0 ? 0.3 : Math.PI - 0.3) + (r() - 0.5) * 1.2 + bend * 0.4, len = H * (0.09 + r() * 0.06);
          const end = [p1[0] + Math.cos(ang) * len, p1[1] + Math.sin(ang) * len + len * 0.3];
          brush(ctx, bez(p1, [lerp(p1[0], end[0], 0.5), lerp(p1[1], end[1], 0.5) - len * 0.1], end, 8),
            s => H * 0.022 * Math.sin(Math.min(1, s * 1.1) * Math.PI) + 0.3, C(0.75 + r() * 0.2, 0.9));
        }
      }
    }
  }
}

// 草丛：一把细长的弯笔
function grass(ctx, x, y, H, r, C, opt) {
  opt = opt || {};
  const n = opt.n || 9;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / (n - 1) - 0.5) * (opt.spread || 1.6) + (r() - 0.5) * 0.3 + (opt.bend || 0) * 0.3;
    const len = H * (0.5 + r() * 0.5);
    const sx = x + (r() - 0.5) * H * 0.2;
    const end = [sx + Math.cos(a) * len + (opt.bend || 0) * len * 0.4, y + Math.sin(a) * len];
    const mid = [sx + Math.cos(a) * len * 0.5, y + Math.sin(a) * len * 0.55];
    brush(ctx, bez([sx, y], mid, end, 10), s => H * 0.035 * (1 - s) + 0.3, (opt.colors || [C(0.6, 0.85), C(0.85, 0.9)])[i % 2]);
  }
}

// 芦苇：细长的秆、长叶、羽毛似的穗
function reeds(ctx, x, y, H, r, C, opt) {
  opt = opt || {};
  const bend = opt.bend == null ? 0.15 : opt.bend;
  for (let i = 0; i < 5; i++) {
    const sx = x + (i - 2) * H * 0.06 + (r() - 0.5) * H * 0.04, hh = H * (0.65 + r() * 0.35), b = bend + (r() - 0.5) * 0.15;
    const top = [sx + b * hh * 0.5, y - hh];
    const stalk = bez([sx, y], [sx + b * hh * 0.05, y - hh * 0.5], top, 12);
    brush(ctx, stalk, s => H * 0.014 * (1 - s * 0.5), C(0.7, 0.9));
    // 穗
    ctx.strokeStyle = C(0.55, 0.7); ctx.lineWidth = Math.max(0.6, H * 0.006);
    for (let q = 0; q < 10; q++) {
      const p = [top[0] - b * q * H * 0.012, top[1] + q * H * 0.014], a = Math.PI * 0.15 + b + (q % 2 ? 0.6 : -0.6);
      ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0] + Math.cos(a + Math.PI / 2) * H * 0.04, p[1] + Math.sin(a + Math.PI / 2) * H * 0.04); ctx.stroke();
    }
    // 叶
    if (i % 2 === 0) {
      const ly = y - hh * (0.3 + r() * 0.2), dir = r() < 0.5 ? -1 : 1, len = H * 0.3;
      brush(ctx, bez([sx, ly], [sx + dir * len * 0.5, ly - len * 0.3], [sx + dir * len, ly + len * 0.15], 10), s => H * 0.022 * Math.sin(s * Math.PI) + 0.3, C(0.65, 0.85));
    }
  }
}

// 石头：不规则的轮廓、淡墨、几笔斧劈皴、苔点
function rock(ctx, x, y, S, r, C, opt) {
  opt = opt || {};
  const n = 7, pts = [];
  const wd = S * (opt.wide || 1);
  for (let i = 0; i <= n; i++) {
    const a = Math.PI + i / n * Math.PI;
    const rr = (0.75 + r() * 0.35) * (i === 0 || i === n ? 1 : 1);
    pts.push([x + Math.cos(a) * wd * 0.5 * rr, y + Math.sin(a) * S * (0.55 + r() * 0.35) * (opt.tall || 1)]);
  }
  pts[0][1] = y; pts[n][1] = y;
  ctx.save();
  ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
  const g = ctx.createLinearGradient(x - wd * 0.5, y - S, x + wd * 0.5, y);
  g.addColorStop(0, opt.light || C(0.18, 0.9)); g.addColorStop(1, opt.dark || C(0.45, 0.95));
  ctx.fillStyle = g; ctx.fill();
  ctx.clip();
  // 皴：右下暗面几道斜笔
  for (let i = 0; i < 6; i++) {
    const sx = x + (r() - 0.2) * wd * 0.5, sy = y - S * (0.1 + r() * 0.6);
    brush(ctx, bez([sx, sy], [sx + S * 0.1, sy + S * 0.1], [sx + S * 0.05, sy + S * 0.3], 6), s => S * 0.05 * (1 - s), C(0.7, 0.55));
  }
  ctx.restore();
  // 轮廓
  const out = pts.slice(0, n + 1);
  brush(ctx, out, s => S * (0.05 + 0.03 * Math.sin(s * 9)) , C(0.9, 0.95));
  // 苔点
  ctx.fillStyle = C(0.92, 0.95);
  for (let i = 0; i < 5; i++) {
    const p = pts[1 + Math.floor(r() * (n - 1))];
    ctx.beginPath(); ctx.arc(p[0] + (r() - 0.5) * 4, p[1] - r() * 2, S * (0.02 + r() * 0.02), 0, 7); ctx.fill();
  }
}

// 亭子：上翘的屋檐、柱子、台基
function pavilion(ctx, x, y, S, C) {
  ctx.lineCap = 'round';
  const roofY = y - S * 0.7, w = S * 0.55;
  ctx.fillStyle = C(0.25, 0.9);
  ctx.fillRect(x - w * 0.75, y - S * 0.08, w * 1.5, S * 0.08);
  brush(ctx, [[x - w * 0.8, y - S * 0.08], [x + w * 0.8, y - S * 0.08]], () => S * 0.025, C(0.9, 0.95));
  for (const dx of [-0.55, -0.2, 0.2, 0.55]) brush(ctx, [[x + dx * w, y - S * 0.08], [x + dx * w, roofY + S * 0.04]], () => S * 0.03, C(0.85, 0.95));
  brush(ctx, [[x - w * 0.6, roofY + S * 0.18], [x + w * 0.6, roofY + S * 0.18]], () => S * 0.02, C(0.85, 0.9));
  // 屋顶
  ctx.beginPath();
  ctx.moveTo(x - w * 1.05, roofY - S * 0.06);
  ctx.quadraticCurveTo(x - w * 0.7, roofY + S * 0.06, x - w * 0.25, roofY - S * 0.12);
  ctx.lineTo(x, roofY - S * 0.38);
  ctx.lineTo(x + w * 0.25, roofY - S * 0.12);
  ctx.quadraticCurveTo(x + w * 0.7, roofY + S * 0.06, x + w * 1.05, roofY - S * 0.06);
  ctx.quadraticCurveTo(x + w * 0.6, roofY + S * 0.02, x, roofY + S * 0.0);
  ctx.quadraticCurveTo(x - w * 0.6, roofY + S * 0.02, x - w * 1.05, roofY - S * 0.06);
  ctx.closePath();
  ctx.fillStyle = C(0.9, 0.95); ctx.fill();
  brush(ctx, [[x, roofY - S * 0.38], [x, roofY - S * 0.5]], () => S * 0.025, C(0.9, 0.95));
}

// 塔：几层上翘的檐
function pagoda(ctx, x, y, S, C, levels) {
  levels = levels || 5;
  const h = S / levels;
  for (let i = 0; i < levels; i++) {
    const by = y - i * h, w = S * 0.2 * (1 - i / levels * 0.5);
    ctx.fillStyle = C(0.3, 0.9); ctx.fillRect(x - w * 0.6, by - h * 0.75, w * 1.2, h * 0.75);
    brush(ctx, [[x - w * 0.6, by - h * 0.75], [x - w * 0.6, by]], () => S * 0.012, C(0.85, 0.9));
    brush(ctx, [[x + w * 0.6, by - h * 0.75], [x + w * 0.6, by]], () => S * 0.012, C(0.85, 0.9));
    ctx.beginPath();
    ctx.moveTo(x - w * 1.25, by - h * 0.7);
    ctx.quadraticCurveTo(x - w * 0.6, by - h * 0.65, x, by - h * 0.95);
    ctx.quadraticCurveTo(x + w * 0.6, by - h * 0.65, x + w * 1.25, by - h * 0.7);
    ctx.quadraticCurveTo(x, by - h * 0.78, x - w * 1.25, by - h * 0.7);
    ctx.fillStyle = C(0.9, 0.95); ctx.fill();
  }
  brush(ctx, [[x, y - levels * h + h * 0.1], [x, y - levels * h - h * 0.6]], () => S * 0.015, C(0.9, 0.95));
}

// 小船（远处的渔舟）
function boat(ctx, x, y, S, C) {
  ctx.beginPath();
  ctx.moveTo(x - S * 0.5, y - S * 0.12);
  ctx.quadraticCurveTo(x, y + S * 0.08, x + S * 0.55, y - S * 0.16);
  ctx.quadraticCurveTo(x, y - S * 0.02, x - S * 0.5, y - S * 0.12);
  ctx.fillStyle = C(0.9, 0.95); ctx.fill();
  // 篷
  ctx.beginPath(); ctx.arc(x - S * 0.05, y - S * 0.08, S * 0.16, Math.PI, 0); ctx.fillStyle = C(0.6, 0.9); ctx.fill();
  // 撑篙的人
  brush(ctx, [[x + S * 0.3, y - S * 0.08], [x + S * 0.3, y - S * 0.34]], () => S * 0.05, C(0.9, 0.95));
  ctx.beginPath(); ctx.arc(x + S * 0.3, y - S * 0.38, S * 0.045, 0, 7); ctx.fill();
  brush(ctx, [[x + S * 0.12, y + S * 0.12], [x + S * 0.5, y - S * 0.6]], () => S * 0.015, C(0.85, 0.9));
}

// 飞鸟（两笔）
function bird(ctx, x, y, S, C, flap) {
  const f = flap || 0;
  brush(ctx, bez([x - S, y - S * (0.2 + f)], [x - S * 0.45, y - S * (0.45 + f * 0.6)], [x, y], 8), taper(S * 0.06, S * 0.2, true), C(0.85, 0.9));
  brush(ctx, bez([x, y], [x + S * 0.45, y - S * (0.5 + f * 0.6)], [x + S, y - S * (0.25 + f)], 8), s => lerp(S * 0.2, S * 0.05, s), C(0.85, 0.9));
}

Object.assign(module.exports, { inkColor, grayColor, hex, bez, bez3, brush, taper, pine, dotTree, willow, bareTree, bamboo, grass, reeds, rock, pavilion, pagoda, boat, bird });

// 用灰度画（grayColor），把明暗当墨色叠进缓冲。横向画三遍保证无缝
function paintGray(A, B, draw) {
  const c = A.canvas(B.w, B.h), ctx = c.getContext('2d');
  for (const ox of [-B.w, 0, B.w]) { ctx.save(); ctx.translate(ox, 0); draw(ctx); ctx.restore(); }
  const d = ctx.getImageData(0, 0, B.w, B.h).data;
  for (let p = 0, i = 0; p < B.w * B.h; p++, i += 4) if (d[i + 3]) over(B, p % B.w, (p / B.w) | 0, d[i + 3] / 255, 1 - d[i] / 255);
}
// 每列最上面一个不透明度超过 th 的像素（放树用）
function topAt(B, x, th) {
  x = ((Math.round(x) % B.w) + B.w) % B.w;
  for (let y = 0; y < B.h; y++) if (B.A[y * B.w + x] > (th || 0.5)) return y;
  return B.h;
}

// ---------------- 各章远景配方 ----------------
// ramp：色带；far 远山（512×128，游戏里放大 2 倍）；mid 中景（1024×224）；near 近景（1024×160）
// 每层最下面统一成雾，不透明度 FOG（游戏里层下面接着铺同样的雾，见 world-view.js 的 THEMES）
const FOG = { far: 0.55, mid: 0.7, near: 0.8 };
const CHAPTERS = [
  { // 第一章：春山淡墨
    paper: '#f2ecdc',
    far: { ramp: [[0, '#f2ecdc'], [0.4, '#b7bfbe'], [1, '#46525a']], ranges: [
      { seed: 3, n: 9, hMin: 28, hMax: 78, hPow: 1.6, wMin: 40, wMax: 80, wByH: true, base: 112, shape: ['round', 'peak', 'round'], tTop: 0.42, tBody: 0.16, tEdge: 0.22, edgeW: 1.6, aBody: 0.9, mistA: 0.5, mistTop: 0.5, mistLen: 26, rough: 4, side: 0.1, streak: 0.16, streakBase: 40 },
      { seed: 4, n: 7, hMin: 12, hMax: 34, wMin: 34, wMax: 64, base: 122, shape: 'hill', tTop: 0.48, tBody: 0.18, tEdge: 0.18, edgeW: 1.5, aBody: 0.92, mistA: 0.6, mistTop: 0.55, mistLen: 18, rough: 2, side: 0.06 },
    ], blur: 0.7 },
    mid: { ramp: [[0, '#f2ecdc'], [0.3, '#c2c8b4'], [0.62, '#6c7b69'], [1, '#20272a']], ranges: [
      { seed: 21, n: 7, hMin: 70, hMax: 150, hPow: 1.5, wMin: 80, wMax: 150, wByH: true, base: 205, shape: ['round', 'peak', 'round'], tTop: 0.6, tBody: 0.2, tEdge: 0.38, edgeW: 2.2, aBody: 0.95, mistA: 0.72, mistTop: 0.55, mistLen: 40, mistJit: 18, rough: 7, roughBase: 18, side: 0.16, streak: 0.32, streakBase: 96, moss: 0.07 },
      { seed: 22, n: 9, hMin: 25, hMax: 62, wMin: 55, wMax: 105, base: 216, shape: 'hill', tTop: 0.55, tBody: 0.2, tEdge: 0.32, edgeW: 2, aBody: 0.95, mistA: 0.75, mistTop: 0.6, mistLen: 30, rough: 3, side: 0.1, streak: 0.2, streakBase: 96, moss: 0.1 },
    ], blur: 0.45, trees: { kind: 'tiny', n: 26, t: 0.85 }, buildings: [{ kind: 'pavilion', at: 0.3, s: 22 }, { kind: 'pagoda', at: 0.72, s: 40 }] },
    near: { ramp: [[0, '#f2ecdc'], [0.35, '#a9b49c'], [0.7, '#4c5a48'], [1, '#1c2120']], ranges: [
      { seed: 41, n: 8, hMin: 18, hMax: 46, wMin: 70, wMax: 140, base: 150, shape: 'hill', tTop: 0.55, tBody: 0.22, tEdge: 0.4, edgeW: 2, aBody: 0.96, mistA: 0.82, mistTop: 0.2, mistLen: 30, rough: 2, side: 0.08, streak: 0.15, streakBase: 128, moss: 0.12 },
    ], trees: [['dotTree', 7, 70, 110], ['pine', 3, 90, 120], ['willow', 2, 80, 100]] },
  },
  { // 第二章：江河烟雨
    paper: '#ebeae2',
    far: { ramp: [[0, '#ebeae2'], [0.45, '#b4bdc0'], [1, '#4b5960']], ranges: [
      { seed: 7, n: 14, hMin: 30, hMax: 86, hPow: 1.3, wMin: 14, wMax: 30, wByH: true, base: 114, shape: 'karst', tTop: 0.4, tBody: 0.12, tEdge: 0.16, edgeW: 1.6, aBody: 0.85, mistA: 0.55, mistTop: 0.55, mistLen: 26, rough: 2, side: 0.12, streak: 0.12, streakBase: 64 },
    ], blur: 0.9 },
    mid: { ramp: [[0, '#ebeae2'], [0.35, '#b9c3c0'], [0.7, '#5c6e6c'], [1, '#1d2628']], ranges: [
      { seed: 25, n: 11, hMin: 70, hMax: 160, hPow: 1.2, wMin: 26, wMax: 48, wByH: true, base: 200, shape: 'karst', tTop: 0.68, tBody: 0.18, tEdge: 0.3, edgeW: 2.4, aBody: 0.95, mistA: 0.78, mistTop: 0.72, mistLen: 46, mistJit: 22, rough: 3, side: 0.2, streak: 0.36, streakBase: 128, moss: 0.08 },
    ], blur: 0.5, trees: { kind: 'tiny', n: 22, t: 0.8 }, boats: 3, mists: [[170, 22, 0.6]] },
    near: { ramp: [[0, '#ebeae2'], [0.35, '#a9b6ae'], [0.7, '#4a5a56'], [1, '#1c2222']], ranges: [
      { seed: 45, n: 7, hMin: 8, hMax: 26, wMin: 90, wMax: 170, base: 148, shape: 'hill', tTop: 0.5, tBody: 0.18, tEdge: 0.35, edgeW: 2, aBody: 0.95, mistA: 0.84, mistTop: 0.1, mistLen: 26, rough: 1.5, side: 0.06, moss: 0.06 },
    ], trees: [['willow', 4, 80, 110], ['reeds', 7, 40, 60], ['dotTree', 2, 70, 90]] },
  },
  { // 第三章：峡谷赭石
    paper: '#f1e6cf',
    far: { ramp: [[0, '#f1e6cf'], [0.45, '#d3b796'], [1, '#6b5040']], ranges: [
      { seed: 9, n: 7, hMin: 26, hMax: 70, wMin: 36, wMax: 70, wByH: true, base: 114, shape: ['mesa', 'mesa', 'round'], tTop: 0.42, tBody: 0.16, tEdge: 0.2, edgeW: 1.6, aBody: 0.88, mistA: 0.5, mistTop: 0.45, mistLen: 24, rough: 3, side: 0.12, strata: 0.15, strataGap: 6 },
    ], blur: 0.8 },
    mid: { ramp: [[0, '#f1e6cf'], [0.3, '#ddbf98'], [0.55, '#b17a4e'], [0.8, '#5c3c2c'], [1, '#221a16']], ranges: [
      { seed: 29, n: 7, hMin: 70, hMax: 150, hPow: 1.3, wMin: 60, wMax: 120, wByH: true, base: 205, shape: ['mesa', 'mesa', 'peak'], tTop: 0.62, tBody: 0.3, tEdge: 0.35, edgeW: 2.2, aBody: 0.96, mistA: 0.7, mistTop: 0.45, mistLen: 40, mistJit: 14, rough: 5, roughBase: 20, side: 0.22, strata: 0.28, strataGap: 9, streak: 0.16, streakBase: 128, moss: 0.06 },
    ], blur: 0.45, trees: { kind: 'tiny', n: 14, t: 0.9 } },
    near: { ramp: [[0, '#f1e6cf'], [0.35, '#d0ac84'], [0.65, '#7c553c'], [1, '#211915']], ranges: [
      { seed: 49, n: 9, hMin: 20, hMax: 60, wMin: 30, wMax: 70, base: 150, shape: ['mesa', 'peak'], tTop: 0.58, tBody: 0.28, tEdge: 0.4, edgeW: 2, aBody: 0.96, mistA: 0.82, mistTop: 0.25, mistLen: 30, rough: 3, side: 0.2, strata: 0.25, strataGap: 7, moss: 0.08 },
    ], trees: [['pine', 4, 70, 110], ['bareTree', 2, 60, 80]] },
  },
  { // 第四章：风雨暮色
    paper: '#e9dcc4',
    far: { ramp: [[0, '#e9dcc4'], [0.45, '#9ea2a6'], [1, '#383f48']], ranges: [
      { seed: 13, n: 10, hMin: 30, hMax: 86, hPow: 1.4, wMin: 30, wMax: 60, wByH: true, base: 114, shape: ['peak', 'peak', 'round'], tTop: 0.55, tBody: 0.28, tEdge: 0.2, edgeW: 1.6, aBody: 0.9, mistA: 0.5, mistTop: 0.5, mistLen: 26, rough: 4, side: 0.14, streak: 0.16, streakBase: 40 },
    ], blur: 0.8 },
    mid: { ramp: [[0, '#e9dcc4'], [0.35, '#a7a6a0'], [0.7, '#4b4f52'], [1, '#141619']], ranges: [
      { seed: 33, n: 9, hMin: 80, hMax: 165, hPow: 1.3, wMin: 50, wMax: 110, wByH: true, base: 205, shape: ['peak', 'peak', 'round'], tTop: 0.72, tBody: 0.35, tEdge: 0.3, edgeW: 2.2, aBody: 0.96, mistA: 0.7, mistTop: 0.5, mistLen: 40, mistJit: 18, rough: 8, roughBase: 20, side: 0.2, streak: 0.36, streakBase: 96, moss: 0.06 },
    ], blur: 0.45, trees: { kind: 'tiny', n: 16, t: 0.95, bend: 0.5 } },
    near: { ramp: [[0, '#e9dcc4'], [0.35, '#9b9a90'], [0.7, '#3f4240'], [1, '#121414']], ranges: [
      { seed: 53, n: 8, hMin: 16, hMax: 44, wMin: 70, wMax: 140, base: 150, shape: ['hill', 'round'], tTop: 0.62, tBody: 0.3, tEdge: 0.4, edgeW: 2, aBody: 0.96, mistA: 0.82, mistTop: 0.2, mistLen: 30, rough: 2.5, side: 0.1, streak: 0.15, streakBase: 128, moss: 0.1 },
    ], trees: [['bareTree', 5, 70, 110, { bend: 0.5 }], ['bamboo', 3, 70, 100, { bend: 0.6 }]] },
  },
];

// 山脊上的小树（远处的树只有一竖几点）
function tinyTrees(A, B, o, seed) {
  const r = mulberry32(seed);
  paintGray(A, B, ctx => {
    for (let i = 0; i < o.n; i++) {
      const x = r() * B.w, y = topAt(B, x, 0.6);
      if (y > B.h * 0.75) continue;
      const k = 2 + Math.floor(r() * 3);
      for (let j = 0; j < k; j++) {
        const tx = x + (j - k / 2) * 3 + r() * 2, ty = topAt(B, tx, 0.6) + 1, h = 5 + r() * 6;
        const bd = (o.bend || 0) * h * 0.4;
        ctx.strokeStyle = grayColor(o.t, 0.9); ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.moveTo(tx, ty); ctx.quadraticCurveTo(tx, ty - h * 0.5, tx + bd, ty - h); ctx.stroke();
        ctx.fillStyle = grayColor(o.t, 0.85);
        for (let q = 0; q < 4; q++) {
          const qy = ty - h * (0.35 + q * 0.18), qw = (4 - q) * 0.9 + 0.8;
          ctx.beginPath(); ctx.ellipse(tx + bd * (0.35 + q * 0.18) + (r() - 0.5), qy, qw, 1.1, 0, 0, 7); ctx.fill();
        }
      }
    }
  });
}

function mountainLayer(A, rec, w, h, layer, seed) {
  const B = buf(w, h);
  for (const R of rec.ranges) range(B, R);
  if (rec.blur) blur(B, rec.blur);
  if (rec.trees && rec.trees.kind === 'tiny') tinyTrees(A, B, rec.trees, seed + 1);
  if (rec.buildings) {
    paintGray(A, B, ctx => {
      for (const b of rec.buildings) {
        const x = b.at * w, y = topAt(B, x, 0.6) + 2;
        if (b.kind === 'pavilion') pavilion(ctx, x, y, b.s, grayColor); else pagoda(ctx, x, y, b.s, grayColor, 5);
      }
    });
  }
  if (rec.boats) {
    const r = mulberry32(seed + 7);
    paintGray(A, B, ctx => { for (let i = 0; i < rec.boats; i++) boat(ctx, (i + r()) / rec.boats * w, h - 30 - r() * 14, 22 + r() * 8, (t, a) => grayColor(t * 0.75, a)); });
  }
  if (rec.mists) for (const [y, th, a] of rec.mists) mistBand(B, seed + 3, y, th, a);
  if (Array.isArray(rec.trees)) {
    const r = mulberry32(seed + 11);
    const fns = { pine, dotTree, willow, bareTree, bamboo, reeds };
    paintGray(A, B, ctx => {
      for (const [kind, n, h0, h1, opt] of rec.trees) {
        for (let i = 0; i < n; i++) {
          const x = (i + r() * 0.8) / n * w, y = topAt(B, x, 0.6) + 3 + r() * 4;
          fns[kind](ctx, x, y, lerp(h0, h1, r()), r, (t, a) => grayColor(t, a), opt);
        }
      }
    });
  }
  mistBottom(B, layer === 'near' ? 16 : 18, FOG[layer]);
  return B;
}

Object.assign(module.exports, { CHAPTERS, FOG, mountainLayer, paintGray, topAt, tinyTrees });

// ---------------- 纹理（四方无缝） ----------------
// 两个方向都无缝的多倍频噪声，u、v 都是 0–1
function fbmT(seed, base, oct, gain) {
  const ns = [];
  for (let o = 0; o < oct; o++) ns.push(noise2(seed + o * 131, base << o, base << o));
  let norm = 0; for (let o = 0, a = 1; o < oct; o++, a *= gain) norm += a;
  return (u, v) => { let s = 0, a = 1; for (let o = 0; o < oct; o++) { const f = base << o; s += ns[o](u * f, v * f) * a; a *= gain; } return s / norm * 1.6; };
}
// 地面：淡墨晕、横向的土层、零星墨点、纸纹（只有墨，透明度很低，游戏里叠在每章的地色上）
function groundTex(n) {
  const B = buf(n, n);
  const wash = fbmT(301, 3, 4, 0.55), strata = fbmT(302, 4, 3, 0.5), fiber = fbmT(303, 64, 2, 0.5), blot = fbmT(304, 8, 3, 0.5);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n;
    let a = 0.05 + 0.07 * clamp01(wash(u, v) * 0.5 + 0.5);
    // 横向土层：沿 y 的细纹，用低频噪声扭一扭
    const ph = (v * 9 + strata(u, v) * 0.35) * Math.PI;
    a += 0.06 * Math.pow(Math.abs(Math.sin(ph)), 18) * clamp01(blot(u, v) + 0.6);
    a += 0.035 * Math.max(0, fiber(u, v));
    B.A[y * n + x] = a; B.T[y * n + x] = 0.75;
  }
  const r = mulberry32(305);
  for (let i = 0; i < 70; i++) dot(B, r() * n, r() * n, 0.4 + r() * 1.1, 0.25 + r() * 0.35, 0.85, 0.6);
  for (let i = 0; i < 26; i++) {
    // 短短的斜向皴笔
    const x0 = r() * n, y0 = r() * n, len = 6 + r() * 10;
    for (let s = 0; s < len; s += 0.7) dot(B, x0 + s * 0.9, y0 + s * 0.35, 0.5 + (1 - s / len) * 0.4, 0.12, 0.8, 0.5);
  }
  return B;
}
// 宣纸：极淡的纤维和斑驳
function paperTex(n) {
  const B = buf(n, n);
  const f1 = fbmT(311, 32, 3, 0.5), f2 = fbmT(312, 4, 3, 0.55), f3 = fbmT(313, 96, 1, 0.5);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n;
    B.A[y * n + x] = clamp01(0.025 + 0.03 * f2(u, v) + 0.03 * Math.max(0, f1(u, v) - 0.2) + 0.03 * Math.max(0, f3(u, v) - 0.3));
    B.T[y * n + x] = 0.6;
  }
  const r = mulberry32(314);
  // 纤维：细长的弯线
  for (let i = 0; i < 60; i++) {
    let x = r() * n, y = r() * n, a = r() * Math.PI;
    const len = 8 + r() * 22;
    for (let s = 0; s < len; s += 0.6) { a += (r() - 0.5) * 0.15; x += Math.cos(a) * 0.6; y += Math.sin(a) * 0.6; over(B, Math.floor(x), ((Math.floor(y) % n) + n) % n, 0.05, 0.55); }
  }
  return B;
}
// 雾：纸色的云絮，横向无缝，上下渐隐
function mistTex(w, h, seed) {
  const B = buf(w, h);
  const n1 = fbm2(seed, 6, 5, 0.55, 2), n2 = fbm1(seed + 1, 5, 3, 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const c = 0.5 + n2(u) * 0.12, band = 1 - sstep(0, 0.5, Math.abs(v - c));
    B.A[y * w + x] = clamp01(band * (0.35 + 0.65 * clamp01(n1(u, y / w) * 0.9 + 0.35))) * 0.85;
    B.T[y * w + x] = 0;
  }
  return B;
}
// 乌云：一团浓淡不匀的墨云，四周都淡出（不平铺，雨区上空一朵朵摆开）
function cloudTex(w, h, seed) {
  const B = buf(w, h);
  const n1 = fbm2(seed, 5, 5, 0.55, 1), edge = fbm1(seed + 1, 8, 4, 0.55), tone = fbm2(seed + 2, 8, 3, 0.5, 1), top = fbm1(seed + 3, 5, 3, 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const bottom = 0.7 + edge(u) * 0.14, upper = 0.22 + top(u) * 0.12;
    const side = sstep(0, 0.28, u) * sstep(0, 0.28, 1 - u);
    let a = sstep(upper - 0.18, upper + 0.12, v) * (1 - sstep(bottom - 0.25, bottom + 0.04, v)) * side;
    a *= 0.55 + 0.45 * clamp01(n1(u, y / w) * 0.8 + 0.5);
    a *= sstep(0, 0.4, v);   // 上沿一定淡出，贴着界面条也看不出边
    B.A[y * w + x] = clamp01(a) * 0.9;
    B.T[y * w + x] = clamp01(0.5 + 0.3 * (1 - v) + 0.15 * tone(u, y / w));
  }
  blur(B, 1.2);
  return B;
}

// ---------------- 装饰和物件（单张贴图） ----------------
const PPM = 56;   // 装饰贴图每米多少像素（world-view.js 的 SPRITES 也用这个数）
const BOX_PPM = 80;
function glyphStrokes(ch) {
  try { return require('../../js/core/glyphs.js').strokesOf(ch); } catch (e) { return null; }
}
// 用字库的笔画中线写一个字（印章、匾额用），放进以 (cx, cy) 为中心、边长 size 的方框
function writeChar(ctx, ch, cx, cy, size, color, weight) {
  const st = glyphStrokes(ch);
  if (!st) return;
  const k = size / 1024;
  ctx.strokeStyle = color; ctx.lineWidth = size * (weight || 0.09); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const s of st) {
    ctx.beginPath();
    s.forEach(([x, y], i) => (i ? ctx.lineTo(cx + (x - 512) * k, cy + (y - 470) * k) : ctx.moveTo(cx + (x - 512) * k, cy + (y - 470) * k)));
    ctx.stroke();
  }
}
// 印章：朱红方块，白文；边缘做一点残破
function seal(ctx, cx, cy, s, ch, r) {
  ctx.save();
  ctx.fillStyle = '#b3332a';
  ctx.beginPath();
  const n = 16;
  for (let i = 0; i < n * 4; i++) {
    const side = Math.floor(i / n), t = (i % n) / n, j = (r() - 0.5) * s * 0.03;
    const p = [[-0.5 + t, -0.5], [0.5, -0.5 + t], [0.5 - t, 0.5], [-0.5, 0.5 - t]][side];
    const x = cx + p[0] * s + (side % 2 ? j : 0), y = cy + p[1] * s + (side % 2 ? 0 : j);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.fill();
  writeChar(ctx, ch, cx, cy + s * 0.04, s * 0.78, '#f6eedc', 0.105);
  // 印泥不匀：几处淡斑
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 14; i++) { ctx.fillStyle = 'rgba(0,0,0,' + (0.15 + r() * 0.3).toFixed(2) + ')'; ctx.beginPath(); ctx.arc(cx + (r() - 0.5) * s, cy + (r() - 0.5) * s, s * (0.01 + r() * 0.03), 0, 7); ctx.fill(); }
  ctx.restore();
}
// 道具匣：木匣（淡赭石、墨线、木纹），正面一方印章
function box(ctx, S, ch, r) {
  const cx = S / 2, w = S * 0.74, h = S * 0.5, top = S * 0.3, d = S * 0.12;
  // 匣盖（上面）
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, top); ctx.lineTo(cx - w / 2 + d, top - d * 0.9); ctx.lineTo(cx + w / 2 + d, top - d * 0.9); ctx.lineTo(cx + w / 2, top); ctx.closePath();
  ctx.fillStyle = '#d9b483'; ctx.fill();
  // 侧面
  ctx.beginPath();
  ctx.moveTo(cx + w / 2, top); ctx.lineTo(cx + w / 2 + d, top - d * 0.9); ctx.lineTo(cx + w / 2 + d, top + h - d * 0.9); ctx.lineTo(cx + w / 2, top + h); ctx.closePath();
  ctx.fillStyle = '#9c7048'; ctx.fill();
  // 正面
  const g = ctx.createLinearGradient(0, top, 0, top + h);
  g.addColorStop(0, '#c99a64'); g.addColorStop(1, '#ad7c4c');
  ctx.fillStyle = g; ctx.fillRect(cx - w / 2, top, w, h);
  // 木纹
  ctx.strokeStyle = 'rgba(90,55,30,0.35)'; ctx.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const y = top + h * (0.12 + i * 0.15) + (r() - 0.5) * 2;
    ctx.beginPath(); ctx.moveTo(cx - w / 2 + 2, y); ctx.bezierCurveTo(cx - w * 0.2, y + (r() - 0.5) * 4, cx + w * 0.1, y + (r() - 0.5) * 4, cx + w / 2 - 2, y + (r() - 0.5) * 2); ctx.stroke();
  }
  // 盖沿
  ctx.fillStyle = 'rgba(60,35,20,0.45)'; ctx.fillRect(cx - w / 2, top + h * 0.2, w, S * 0.025);
  // 墨线
  const C = inkColor;
  const edge = (pts, wd) => brush(ctx, pts, s => wd * (0.75 + 0.5 * Math.sin(s * Math.PI)), C(0.92, 0.95));
  edge([[cx - w / 2, top], [cx + w / 2, top]], S * 0.03);
  edge([[cx - w / 2, top + h], [cx + w / 2, top + h]], S * 0.035);
  edge([[cx - w / 2, top], [cx - w / 2, top + h]], S * 0.03);
  edge([[cx + w / 2, top], [cx + w / 2, top + h]], S * 0.028);
  edge([[cx - w / 2, top], [cx - w / 2 + d, top - d * 0.9], [cx + w / 2 + d, top - d * 0.9]], S * 0.022);
  edge([[cx + w / 2 + d, top - d * 0.9], [cx + w / 2 + d, top + h - d * 0.9], [cx + w / 2, top + h]], S * 0.022);
  edge([[cx + w / 2, top], [cx + w / 2 + d, top - d * 0.9]], S * 0.02);
  // 铜角
  ctx.fillStyle = '#6e5a3a';
  for (const [x, y] of [[cx - w / 2, top], [cx + w / 2, top], [cx - w / 2, top + h], [cx + w / 2, top + h]]) { ctx.beginPath(); ctx.arc(x + (x < cx ? 3 : -3), y + (y < top + 1 ? 3 : -3), S * 0.03, 0, 7); ctx.fill(); }
  seal(ctx, cx, top + h * 0.56, S * 0.3, ch, r);
}
// 起点石碑
function stele(ctx, W, H, r) {
  const C = inkColor, cx = W / 2, bw = W * 0.56, by = H - 6;
  // 底座
  ctx.fillStyle = C(0.3, 0.95); ctx.fillRect(cx - W * 0.42, by - H * 0.12, W * 0.84, H * 0.12);
  brush(ctx, [[cx - W * 0.44, by - H * 0.12], [cx + W * 0.44, by - H * 0.12]], () => 2.6, C(0.9, 0.95));
  brush(ctx, [[cx - W * 0.44, by], [cx + W * 0.44, by]], () => 3, C(0.9, 0.95));
  // 碑身：圆肩
  const top = H * 0.08, bot = by - H * 0.12;
  ctx.beginPath();
  ctx.moveTo(cx - bw / 2, bot); ctx.lineTo(cx - bw / 2, top + bw * 0.25);
  ctx.quadraticCurveTo(cx - bw / 2, top, cx, top); ctx.quadraticCurveTo(cx + bw / 2, top, cx + bw / 2, top + bw * 0.25);
  ctx.lineTo(cx + bw / 2, bot); ctx.closePath();
  const g = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
  g.addColorStop(0, C(0.22, 1)); g.addColorStop(0.7, C(0.3, 1)); g.addColorStop(1, C(0.5, 1));
  ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.clip();
  for (let i = 0; i < 14; i++) { ctx.fillStyle = C(0.6, 0.15 + r() * 0.15); ctx.beginPath(); ctx.arc(cx + (r() - 0.5) * bw, top + r() * (bot - top), 1 + r() * 3, 0, 7); ctx.fill(); }
  ctx.restore();
  brush(ctx, bez3([cx - bw / 2, bot], [cx - bw / 2, top + bw * 0.1], [cx - bw * 0.3, top], [cx, top], 20).concat(bez3([cx, top], [cx + bw * 0.3, top], [cx + bw / 2, top + bw * 0.1], [cx + bw / 2, bot], 20).slice(1)),
    s => 2.2 + 1.6 * Math.sin(s * Math.PI * 3) ** 2, C(0.92, 0.95));
  // 刻字“起”：深色字、右下亮边
  writeChar(ctx, '起', cx + 1, (top + bot) / 2 + 3, bw * 0.78, 'rgba(255,250,235,0.5)', 0.11);
  writeChar(ctx, '起', cx, (top + bot) / 2 + 2, bw * 0.78, C(0.95, 0.92), 0.1);
}
// 终点牌坊：两根柱子、额枋、朱红匾额“终”、上翘的屋顶
function gate(ctx, W, H, r) {
  const C = inkColor, cx = W / 2, pw = W * 0.055, px = W * 0.36, by = H - 4;
  const beamY = H * 0.34, roofY = H * 0.2;
  for (const s of [-1, 1]) {
    const x = cx + s * px;
    ctx.fillStyle = '#9c3a2e'; ctx.fillRect(x - pw / 2, beamY, pw, by - beamY - H * 0.06);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x + pw * 0.1, beamY, pw * 0.4, by - beamY - H * 0.06);
    brush(ctx, [[x - pw / 2, beamY], [x - pw / 2, by - H * 0.06]], () => 2.4, C(0.92, 0.95));
    brush(ctx, [[x + pw / 2, beamY], [x + pw / 2, by - H * 0.06]], () => 2.4, C(0.92, 0.95));
    // 抱鼓石
    ctx.fillStyle = C(0.28, 1);
    ctx.beginPath(); ctx.moveTo(x - pw * 1.6, by); ctx.lineTo(x - pw * 1.3, by - H * 0.09); ctx.quadraticCurveTo(x, by - H * 0.15, x + pw * 1.3, by - H * 0.09); ctx.lineTo(x + pw * 1.6, by); ctx.closePath(); ctx.fill();
    brush(ctx, [[x - pw * 1.6, by], [x - pw * 1.3, by - H * 0.09]], () => 2, C(0.9, 0.95));
    brush(ctx, [[x + pw * 1.6, by], [x + pw * 1.3, by - H * 0.09]], () => 2, C(0.9, 0.95));
    brush(ctx, [[x - pw * 1.8, by], [x + pw * 1.8, by]], () => 3, C(0.9, 0.95));
  }
  // 额枋
  ctx.fillStyle = C(0.35, 1); ctx.fillRect(cx - px - pw, beamY, px * 2 + pw * 2, H * 0.06);
  ctx.fillStyle = '#7a8a7a'; ctx.fillRect(cx - px + pw, beamY + H * 0.012, px * 2 - pw * 2, H * 0.036);
  brush(ctx, [[cx - px - pw * 1.2, beamY], [cx + px + pw * 1.2, beamY]], () => 2.6, C(0.92, 0.95));
  brush(ctx, [[cx - px - pw, beamY + H * 0.06], [cx + px + pw, beamY + H * 0.06]], () => 2.2, C(0.92, 0.95));
  // 屋顶
  const rw = px + pw * 3.2;
  ctx.beginPath();
  ctx.moveTo(cx - rw, roofY + H * 0.02);
  ctx.quadraticCurveTo(cx - rw * 0.7, roofY + H * 0.1, cx - rw * 0.35, roofY + H * 0.07);
  ctx.lineTo(cx - rw * 0.25, roofY - H * 0.03); ctx.lineTo(cx + rw * 0.25, roofY - H * 0.03);
  ctx.lineTo(cx + rw * 0.35, roofY + H * 0.07);
  ctx.quadraticCurveTo(cx + rw * 0.7, roofY + H * 0.1, cx + rw, roofY + H * 0.02);
  ctx.quadraticCurveTo(cx + rw * 0.65, roofY + H * 0.12, cx, roofY + H * 0.12);
  ctx.quadraticCurveTo(cx - rw * 0.65, roofY + H * 0.12, cx - rw, roofY + H * 0.02);
  ctx.closePath();
  ctx.fillStyle = C(0.9, 0.97); ctx.fill();
  // 瓦垄
  ctx.strokeStyle = C(0.55, 0.6); ctx.lineWidth = 1.2;
  for (let i = -7; i <= 7; i++) { ctx.beginPath(); ctx.moveTo(cx + i * rw * 0.045, roofY + H * 0.0); ctx.lineTo(cx + i * rw * 0.06, roofY + H * 0.1); ctx.stroke(); }
  brush(ctx, [[cx - rw * 0.3, roofY - H * 0.035], [cx + rw * 0.3, roofY - H * 0.035]], () => 4, C(0.95, 1));
  // 斗拱和立牌
  ctx.fillStyle = C(0.6, 1); ctx.fillRect(cx - px, roofY + H * 0.12, px * 2, beamY - roofY - H * 0.12);
  ctx.fillStyle = C(0.85, 1);
  for (let i = 0; i < 9; i++) ctx.fillRect(cx - px + (i + 0.3) * px * 2 / 9, roofY + H * 0.125, px * 2 / 9 * 0.4, beamY - roofY - H * 0.13);
  // 匾额
  const mw = W * 0.2, mh = H * 0.2, my = beamY + H * 0.08;
  ctx.fillStyle = '#a83228'; ctx.fillRect(cx - mw / 2, my, mw, mh);
  ctx.strokeStyle = '#d6a64a'; ctx.lineWidth = 2.5; ctx.strokeRect(cx - mw / 2 + 3, my + 3, mw - 6, mh - 6);
  brush(ctx, [[cx - mw / 2, my], [cx + mw / 2, my], [cx + mw / 2, my + mh], [cx - mw / 2, my + mh], [cx - mw / 2, my]], () => 2.2, C(0.92, 0.95));
  writeChar(ctx, '终', cx, my + mh / 2 + 1, mh * 0.78, '#f3e2b0', 0.1);
  // 挂匾的短柱
  brush(ctx, [[cx, beamY + H * 0.06], [cx, my]], () => 2.5, C(0.9, 0.95));
}
// 软边的墨点（粒子用）
function softDot(ctx, S) {
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(40,36,30,0.9)'); g.addColorStop(0.45, 'rgba(40,36,30,0.55)'); g.addColorStop(1, 'rgba(40,36,30,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
}

// 一张装饰贴图：w×h（米）、底边中点为锚点；draw(ctx, x, y, r) 在 (x, y) 处画（底边中点）
function sprite(A, name, wm, hm, seed, draw, ppm) {
  ppm = ppm || PPM;
  const w = Math.ceil(wm * ppm), h = Math.ceil(hm * ppm), c = A.canvas(w, h), ctx = c.getContext('2d');
  draw(ctx, w, h, mulberry32(seed));
  save(A, name, c);
}
// 中位切分：把 RGBA 像素减到 n 种颜色（在预乘空间里量距离，透明的地方颜色不重要）
function medianCut(d, n) {
  const counts = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const key = ((d[i] >> 2) << 18 | (d[i + 1] >> 2) << 12 | (d[i + 2] >> 2) << 6 | (d[i + 3] >> 2)) >>> 0;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const cols = [...counts].map(([k, c]) => {
    const a = (k & 63) * 4 + 2, f = a / 255;
    return { r: ((k >>> 18) & 63) * 4 + 2, g: ((k >>> 12) & 63) * 4 + 2, b: ((k >>> 6) & 63) * 4 + 2, a, c, pr: 0, pg: 0, pb: 0, set() { this.pr = this.r * f; this.pg = this.g * f; this.pb = this.b * f; } };
  });
  cols.forEach(c => c.set());
  const ch = ['pr', 'pg', 'pb', 'a'];
  let boxes = [cols];
  while (boxes.length < n - 1) {
    let bi = -1, best = 0, bc = '';
    boxes.forEach((b, i) => {
      if (b.length < 2) return;
      let tot = 0; for (const c of b) tot += c.c;
      for (const k of ch) {
        let lo = 1e9, hi = -1e9;
        for (const c of b) { if (c[k] < lo) lo = c[k]; if (c[k] > hi) hi = c[k]; }
        const score = (hi - lo) * Math.sqrt(tot);
        if (score > best) { best = score; bi = i; bc = k; }
      }
    });
    if (bi < 0) break;
    const b = boxes[bi].sort((x, y) => x[bc] - y[bc]);
    let tot = 0; for (const c of b) tot += c.c;
    let acc = 0, cut = 1;
    for (let i = 0; i < b.length - 1; i++) { acc += b[i].c; if (acc >= tot / 2) { cut = i + 1; break; } }
    boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
  }
  const pal = boxes.map(b => {
    let r = 0, g = 0, bl = 0, a = 0, w = 0;
    for (const c of b) { r += c.r * c.c; g += c.g * c.c; bl += c.b * c.c; a += c.a * c.c; w += c.c; }
    return [r / w, g / w, bl / w, a / w].map(Math.round);
  });
  pal.push([0, 0, 0, 0]);
  const cache = new Map(), out = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const key = (d[i] << 24 | d[i + 1] << 16 | d[i + 2] << 8 | d[i + 3]) >>> 0;
    let p = cache.get(key);
    if (!p) {
      const f = d[i + 3] / 255;
      let bd = Infinity;
      for (const c of pal) {
        const cf = c[3] / 255;
        const dd = (d[i] * f - c[0] * cf) ** 2 + (d[i + 1] * f - c[1] * cf) ** 2 + (d[i + 2] * f - c[2] * cf) ** 2 + ((d[i + 3] - c[3]) ** 2) * 1.5;
        if (dd < bd) { bd = dd; p = c; }
      }
      cache.set(key, p);
    }
    out[i] = p[0]; out[i + 1] = p[1]; out[i + 2] = p[2]; out[i + 3] = p[3];
  }
  return out;
}
// 存图：自己编码，减到 256 色存调色板
function save(A, name, canvas) {
  const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  const png = encodePNG(canvas.width, canvas.height, medianCut(d, 256));
  A.save(name, { toBuffer: () => png });
  SIZES[name] = [canvas.width, canvas.height, png.length];
}
const SIZES = {};   // 名字 → [宽, 高, 字节]，写清单用
function saveBuf(A, name, B, rampStops, tl, al) {
  const png = encodePNG(B.w, B.h, quantize(B, ramp(rampStops), tl || 16, al || 16));
  A.save(name, { toBuffer: () => png });
  SIZES[name] = [B.w, B.h, png.length];
}


// ---------------- 条带和粒子 ----------------
// 地面顶上的墨线：横向无缝，中间一条粗细起伏、带飞白的笔触。引擎里沿地形折线贴成条带
function edgeTex(w, h) {
  const B = buf(w, h);
  const thick = fbm1(601, 6, 4, 0.55), dry = fbm2(602, 5, 3, 0.5, 14), wob = fbm1(603, 4, 3, 0.5);
  for (let x = 0; x < w; x++) {
    const u = x / w, c = h / 2 + wob(u) * h * 0.08, hw = h * (0.2 + 0.12 * thick(u));
    for (let y = 0; y < h; y++) {
      const d = Math.abs(y + 0.5 - c);
      let a = 1 - sstep(hw - 0.8, hw + 0.8, d);
      // 飞白：边缘处有断续的空白
      const g = dry(u, y / w);
      if (d > hw * 0.35) a *= sstep(-0.45, -0.05, g);
      B.A[y * w + x] = a * 0.95; B.T[y * w + x] = 0.92 + 0.08 * (1 - d / hw);
    }
  }
  return B;
}
// 地面边缘下的淡墨：上浓下淡，带竖向的皴纹。横向无缝，引擎里贴在墨线下面
function washTex(w, h) {
  const B = buf(w, h);
  const st = fbm2(611, 32, 4, 0.55, 0.15), lo = fbm1(612, 5, 3, 0.5), sp = fbmT(613, 16, 3, 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const depth = 0.55 + 0.35 * (lo(u) * 0.5 + 0.5);
    let a = Math.pow(1 - clamp01(v / depth), 1.8) * 0.5;
    a *= 0.7 + 0.5 * clamp01(st(u, y / w) * 0.8 + 0.5);
    a += 0.04 * Math.max(0, sp(u, v)) * (1 - v);
    B.A[y * w + x] = clamp01(a); B.T[y * w + x] = 0.7;
  }
  return B;
}
// 水面：半透明青灰，水面一条亮线，往下几道淡墨波纹。横向无缝；水体下部接着用纯色（见 world.json）
function waterTex(w, h) {
  const B = buf(w, h);
  const n = fbm2(621, 8, 3, 0.5, 0.6), r = mulberry32(622);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / h;
    B.A[y * w + x] = 0.42 + 0.14 * v + 0.04 * n(x / w, y / w);
    B.T[y * w + x] = 0.35 + 0.15 * v;
  }
  // 波纹：细长的两头尖的墨线
  for (let i = 0; i < 14; i++) {
    const y0 = 6 + Math.pow(r(), 1.4) * (h - 14), x0 = r() * w, len = 18 + r() * 40 * (1 - y0 / h * 0.5);
    for (let s = 0; s <= len; s += 0.5) {
      const k = Math.sin(s / len * Math.PI);
      dot(B, x0 + s, y0 + Math.sin(s * 0.18) * 0.8, 0.35 + k * 0.6, 0.22 * k, 0.75, 0.5);
    }
  }
  // 水面亮线和下面一道暗线
  for (let x = 0; x < w; x++) {
    over(B, x, 0, 0.75, 0); over(B, x, 1, 0.55, 0); over(B, x, 2, 0.25, 0);
    over(B, x, 4, 0.18, 0.8);
  }
  return B;
}
// 池底淤泥：上缘参差的褐墨
function mudTex(w, h) {
  const B = buf(w, h);
  const e = fbm1(631, 10, 4, 0.55), t = fbm2(632, 16, 3, 0.5, 1), r = mulberry32(633);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, top = h * (0.35 + 0.2 * e(u));
    const a = sstep(top - 1, top + 3, y) * (0.6 + 0.25 * (t(u, y / w) * 0.5 + 0.5));
    B.A[y * w + x] = a; B.T[y * w + x] = 0.55 + 0.3 * (y / h);
  }
  for (let i = 0; i < 40; i++) dot(B, r() * w, h * (0.5 + r() * 0.45), 0.6 + r(), 0.6, 0.95, 0.6);
  return B;
}
function particleSprites(A) {
  const mk = (name, w, h, draw) => { const c = A.canvas(w, h); draw(c.getContext('2d'), w, h); save(A, name, c); };
  // 水花：青灰水珠带高光
  mk('splash', 16, 16, (x, w) => {
    const g = x.createRadialGradient(w * 0.42, w * 0.4, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(235,242,240,0.95)'); g.addColorStop(0.35, 'rgba(120,150,160,0.85)'); g.addColorStop(1, 'rgba(70,100,115,0)');
    x.fillStyle = g; x.beginPath(); x.arc(w / 2, w / 2, w / 2, 0, 7); x.fill();
  });
  // 墨点：不规则的墨滴，带几个小溅点
  mk('inkdrop', 24, 24, (x, w) => {
    const r = mulberry32(641);
    x.fillStyle = inkColor(0.95, 0.95);
    x.beginPath();
    for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2, rr = w * (0.26 + r() * 0.08); i ? x.lineTo(w / 2 + Math.cos(a) * rr, w / 2 + Math.sin(a) * rr) : x.moveTo(w / 2 + Math.cos(a) * rr, w / 2 + Math.sin(a) * rr); }
    x.fill();
    for (let i = 0; i < 4; i++) { const a = r() * 7, d = w * (0.36 + r() * 0.1); x.beginPath(); x.arc(w / 2 + Math.cos(a) * d, w / 2 + Math.sin(a) * d, 1 + r() * 1.2, 0, 7); x.fill(); }
  });
  // 墨圈：水纹、落地、变大的墨晕（放大用）
  mk('ring', 64, 64, (x, w) => {
    x.strokeStyle = inkColor(0.8, 0.85); x.lineWidth = 3;
    x.filter = 'blur(0.8px)';
    x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 4, 0, 7); x.stroke();
    x.strokeStyle = inkColor(0.6, 0.35); x.lineWidth = 7;
    x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 8, 0.3, 5.5); x.stroke();
  });
  // 速度线 / 风线：一笔两头尖的干笔
  mk('streak', 128, 12, (x, w, h) => {
    const r = mulberry32(642);
    for (let i = 0; i < 3; i++) {
      const y = h / 2 + (i - 1) * 2.4;
      brush(x, [[2 + r() * 10, y], [w * 0.5, y + (r() - 0.5)], [w - 2 - r() * 20, y]], s => (1.2 + 1.6 * Math.sin(s * Math.PI)) * (i === 1 ? 1 : 0.6), inkColor(0.85, i === 1 ? 0.85 : 0.45));
    }
  });
  // 雨丝：竖直的细墨线（引擎里按风向转个角度）
  mk('rain', 6, 48, (x, w, h) => {
    const g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(60,70,80,0)'); g.addColorStop(0.5, 'rgba(55,65,78,0.55)'); g.addColorStop(1, 'rgba(40,48,58,0.85)');
    x.strokeStyle = g; x.lineWidth = 1.6; x.lineCap = 'round';
    x.beginPath(); x.moveTo(w / 2, 2); x.lineTo(w / 2, h - 2); x.stroke();
  });
  // 花瓣（春）、叶片（风雨）
  mk('petal', 16, 12, (x, w, h) => {
    x.fillStyle = 'rgba(226,140,140,0.9)'; x.beginPath(); x.ellipse(w / 2, h / 2, w * 0.42, h * 0.3, 0.3, 0, 7); x.fill();
    x.fillStyle = 'rgba(200,90,96,0.8)'; x.beginPath(); x.ellipse(w * 0.4, h * 0.5, w * 0.12, h * 0.12, 0, 0, 7); x.fill();
  });
  mk('leaf', 16, 12, (x, w, h) => {
    brush(x, bez([2, h * 0.7], [w * 0.5, 0], [w - 2, h * 0.4], 10), s => 5 * Math.sin(s * Math.PI) + 0.3, inkColor(0.85, 0.9));
  });
  // 太阳：朱红圆，边缘略毛
  mk('sun', 64, 64, (x, w) => {
    const r = mulberry32(643);
    x.fillStyle = 'rgba(196,62,48,0.9)';
    x.beginPath();
    for (let i = 0; i <= 48; i++) { const a = i / 48 * Math.PI * 2, rr = w * 0.46 + (r() - 0.5) * 1.2; i ? x.lineTo(w / 2 + Math.cos(a) * rr, w / 2 + Math.sin(a) * rr) : x.moveTo(w / 2 + Math.cos(a) * rr, w / 2 + Math.sin(a) * rr); }
    x.fill();
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 30; i++) { x.fillStyle = 'rgba(0,0,0,' + (0.05 + r() * 0.12).toFixed(2) + ')'; x.beginPath(); x.arc(w * (0.15 + r() * 0.7), w * (0.15 + r() * 0.7), 1 + r() * 4, 0, 7); x.fill(); }
  });
}


// ---------------- 清单：assets/world/world.json ----------------
// 引擎无关的说明：每张图干什么用、多大、是否横向平铺、视差、竖直锚点、属于哪一章、建议缩放；
// 每章的天色、雾色、地面和水的颜色、装饰表；装饰的摆放规则。粒子、镜头、雨、水纹的参数见 assets/world/README.md。
// 坐标约定：世界单位是米，y 向上；“屏幕像素”指逻辑像素（宽 375 的屏上 1 米 = 37.5 像素，即 k0 = 屏宽 / 10）。
// “地平线” horizon = 比赛画面里镜头中心线的屏幕 y（画面高的 62% 处，车就在这条线上）。
const LAYOUT = {
  pxPerMeter: 'k0 = 屏幕宽 / 10（375 宽的屏是 37.5）',
  horizon: '比赛画面高度的 62% 处（镜头跟着的车身就在这条线上）',
  layers: {
    far: { scale: 2, parallaxX: 0.06, parallaxY: 0.05, bottom: 46, note: '贴图放大 2 倍画（1024×256 屏幕像素）' },
    mist1: { scale: 1, parallaxX: 0.1, parallaxY: 0.08, bottom: 14, alpha: 0.55, driftX: -6, note: '远山和中景之间的雾带，随时间往左飘' },
    mid: { scale: 1, parallaxX: 0.18, parallaxY: 0.15, bottom: 40 },
    mist2: { scale: 1, parallaxX: 0.3, parallaxY: 0.25, bottom: 34, alpha: 0.6, driftX: -10 },
    near: { scale: 1, parallaxX: 0.42, parallaxY: 0.35, bottom: 52 },
  },
  layerRule: '层的底边屏幕 y = horizon + bottom + 镜头世界 y × k0 × parallaxY；横向偏移 = -镜头世界 x × k0 × parallaxX（对贴图宽取模，横向平铺）。每层下面接着铺满“雾”：纸色 fog、不透明度 = 该层 fogAlpha，一直铺到画面底，这样层的下边看不出接缝。',
  order: ['sky 天空渐变', 'sun 太阳', 'birds 飞鸟', 'far + 雾', 'mist1', 'mid + 雾', 'mist2', 'near + 雾', 'rain clouds 雨区乌云', 'rain curtain 雨幕', 'ground 地面（底色 → ground 纹理 → wash 条带 → 坑里的土壁 → edge 墨线 → 苔点）', 'deco 背后的装饰', 'stele/gate 起点终点', 'pickups 道具匣', 'fx back 尘土', 'car 车', 'water 水（盖在车上）', 'fx front 水花墨点', 'rain 雨丝', 'foreground grass 前景草', 'paper 宣纸纹理（全画面，很淡）'],
};
const FOG_ALPHA = { far: FOG.far, mid: FOG.mid, near: FOG.near };
const THEMES = {
  c1: { name: '春山淡墨', chapters: [0], seed: 11,
    sky: [[0, '#e7ddc6'], [0.55, '#f0e8d6'], [1, '#f4eee0']], fog: CHAPTERS[0].paper,
    sun: { x: 0.78, y: -150, r: 17, alpha: 0.85 }, birds: 3,
    ground: { fill: '#e6dbbf', tex: 0.9, wash: 'rgba(72,84,70,1)', line: '#1f1d1a', moss: '#2a2f26' },
    water: { top: 'rgba(150,176,178,0.5)', bottom: 'rgba(70,96,104,0.62)', line: 'rgba(250,250,244,0.85)' },
    deco: [['grass', 4], ['flowers', 2], ['tree', 2], ['blossom', 2], ['willow', 1], ['pine2', 1], ['rock', 1.5], ['rock3', 1.5]],
    density: 0.55, ambient: { kind: 'petal', count: 10, note: '桃花瓣从右上往左下飘' } },
  c2: { name: '江河烟雨', chapters: [1], seed: 23,
    sky: [[0, '#d5d9d5'], [0.55, '#e3e4de'], [1, '#ebeae2']], fog: CHAPTERS[1].paper,
    sun: { x: 0.7, y: -160, r: 20, alpha: 0.28 }, birds: 2,
    ground: { fill: '#dcd9c9', tex: 0.9, wash: 'rgba(60,76,78,1)', line: '#1d2022', moss: '#263030' },
    water: { top: 'rgba(140,166,170,0.52)', bottom: 'rgba(60,84,92,0.66)', line: 'rgba(245,248,246,0.85)' },
    deco: [['reeds', 3], ['grass', 3], ['willow', 2], ['bamboo', 1.5], ['rock', 1.5], ['rock3', 1]],
    density: 0.5, ambient: { kind: 'mist', count: 2, note: '多一条更低的雾带，飘得快一点' } },
  c3: { name: '峡谷赭石', chapters: [2], seed: 37,
    sky: [[0, '#e8d4b0'], [0.55, '#efe1c6'], [1, '#f2e7d0']], fog: CHAPTERS[2].paper,
    sun: { x: 0.8, y: -130, r: 24, alpha: 0.6 }, birds: 2,
    ground: { fill: '#e2cba2', tex: 1, wash: 'rgba(96,62,40,1)', line: '#221a15', moss: '#3a2a1e' },
    water: { top: 'rgba(150,160,150,0.5)', bottom: 'rgba(84,90,80,0.64)', line: 'rgba(250,244,230,0.85)' },
    deco: [['rock', 3], ['rock2', 2], ['rock3', 3], ['pine', 1.5], ['pine2', 1.5], ['grass2', 2], ['bare', 1]],
    density: 0.5, ambient: { kind: 'birds', count: 2, note: '两只鹰在远处慢慢盘旋' } },
  c4: { name: '风雨暮色', chapters: [3], seed: 41,
    sky: [[0, '#8f8f8c'], [0.45, '#c9bfae'], [1, '#ead7b8']], fog: CHAPTERS[3].paper,
    sun: { x: 0.74, y: -60, r: 22, alpha: 0.9, behindFar: true }, birds: 0,
    ground: { fill: '#d3c8b2', tex: 1, wash: 'rgba(40,44,48,1)', line: '#141618', moss: '#1d2022' },
    water: { top: 'rgba(120,136,140,0.55)', bottom: 'rgba(46,58,66,0.7)', line: 'rgba(240,236,226,0.8)' },
    deco: [['bare-wind', 2], ['bamboo', 2], ['grass2', 3], ['rock', 1.5], ['rock3', 1.5]],
    density: 0.5, clouds: true, ambient: { kind: 'leaf', count: 8, note: '墨色落叶被风往左吹，偶尔一道闪电（全画面纸色 0.2 闪 0.12 秒）' } },
};
const DECO_RULES = {
  cell: 2.6,
  hash: 'h(i, n) = fract(sin(i × 127.1 + theme.seed × 311.7 + n × 74.7) × 43758.5453)，i = floor(x / cell)；n 区分用途：0 有没有、1 选哪种、2 在格子里的位置、3 大小、4 是否镜像',
  rule: '格子 i 里：h(i,0) < theme.density 才放；种类按 theme.deco 的权重用 h(i,1) 选；x = (i + 0.15 + 0.7 × h(i,2)) × cell；缩放 0.8 + 0.4 × h(i,3)；h(i,4) < 0.5 左右镜像。底边 y = 贴图宽度范围内三个点的地面高度取最小，再往下沉 0.08 米。',
  avoid: ['水池 [x0 - 0.6, x1 + 0.6]（芦苇例外：只放在水池两岸 1.2 米以内）', '坑和台阶（terrain.features 里 type 为 pit、steps 的段）', '贴图宽度内地面高差超过 0.35 米的斜坡', '道具箱前后 1.5 米', '起点石碑 x < 1', '终点牌坊 [finishX - 3, finishX + 3]'],
  pools: '每个水池两岸各放 1–2 丛芦苇（reeds），x = x0 + 0.3 和 x1 - 0.3，画在水的后面，水面盖住根部',
  foreground: '前景小草：格子 3.7 米，h < 0.3 时放一丛 grass2（缩放 0.6），画在车前面，不透明度 0.85；同样避开水池和坑',
  start: 'stele：底边中点放在 x = -1.2 的地面上，按 ppm 缩放',
  finish: 'gate：底边中点放在 finishX 的地面上，车从门下穿过（画在车后面）',
  pickups: 'box-<道具>：中心在 (p.x, p.y)，上下浮动 sin(t×3 + x) × 0.12 米，左右摇 sin(t×2 + x) × 0.12 弧度；下面地上一块淡墨影子',
};
const DECO_INFO = {
  pine: '松（高）', pine2: '斜松', tree: '点叶树', blossom: '桃花树', willow: '柳', bare: '枯树', 'bare-wind': '风里的枯树（往右倒）', bamboo: '竹',
  grass: '草丛', grass2: '矮草', flowers: '野花', reeds: '芦苇', rock: '石头', rock2: '大石', rock3: '小石',
};

function writeManifest(A) {
  const tex = {};
  const add = (name, o) => { const sz = SIZES[name]; if (!sz) return; tex[name] = Object.assign({ file: 'assets/world/' + name + '.png', size: [sz[0], sz[1]], bytes: sz[2] }, o); };
  CHAPTERS.forEach((ch, ci) => {
    const th = 'c' + (ci + 1);
    for (const layer of ['far', 'mid', 'near']) {
      const L = LAYOUT.layers[layer];
      add(th + '-' + layer, { kind: 'layer', theme: th, use: THEMES[th].name + ' · ' + { far: '远山', mid: '中景山峦', near: '近景树石' }[layer],
        tileX: true, scale: L.scale, parallax: [L.parallaxX, L.parallaxY], anchor: { to: 'horizon', edge: 'bottom', offset: L.bottom },
        fogBelow: { color: ch.paper, alpha: FOG_ALPHA[layer] } });
    }
  });
  add('mist', { kind: 'layer', theme: '*', use: '雾带（纸色云絮，随时间飘）', tileX: true, scale: 1, layers: { mist1: LAYOUT.layers.mist1, mist2: LAYOUT.layers.mist2 } });
  add('cloud', { kind: 'sprite', theme: '*', use: '乌云（一朵，四周淡出，不平铺），不能进比赛界面顶上的标题和进度条那一条：雨区上空从 x0 - 3 到 x1 + 3 每 6 米一朵（世界 x，视差 1），上下错开 0–20 像素，顶边在画面高 20% 处，左右镜像交替；第四章整段天上都有（不透明度 0.5），其它章只在雨区（0.85）', scale: 1, anchor: { to: 'sky', edge: 'top', offset: '画面高 × 0.2' } });
  add('sun', { kind: 'sprite', theme: '*', use: '太阳（朱红圆）。位置见 themes.*.sun：x 为画面宽的比例，y 为相对地平线的屏幕像素，r 为半径', scale: 'r / 30' });
  add('bird', { kind: 'sprite', theme: '*', use: '飞鸟，两帧（左右各 40×24），0.25 秒换一帧；画在天上，视差 0.05，慢慢横飞', frames: 2, scale: 0.5 });
  add('ground', { kind: 'pattern', theme: '*', use: '地面纹理：四方无缝，叠在每章的地面底色上（themes.*.ground.fill），不透明度 ground.tex；跟着世界移动', tileX: true, tileY: true, scale: 1 });
  add('wash', { kind: 'strip', theme: '*', use: '地面边缘下的淡墨晕：沿地形顶边贴成条带，上边贴着地面线，往下 1.2 米渐淡；可以按 ground.wash 着色', tileX: true, meters: [256 / 37.5, 1.2] });
  add('edge', { kind: 'strip', theme: '*', use: '地面顶上的毛笔墨线：沿地形折线贴成条带（中线就是地面线），粗细起伏、带飞白', tileX: true, meters: [256 / 37.5, 0.26] });
  add('water', { kind: 'strip', theme: '*', use: '水面：横向无缝，顶边对齐水面 level，往下 64 像素；再往下用 themes.*.water 的渐变填满到池底。贴图本身横向慢慢流动（每秒 6 像素）', tileX: true, scale: 1 });
  add('mud', { kind: 'strip', theme: '*', use: '池底淤泥：铺满整个池子宽，底边对齐池底（terrain.pools 的 bottom），裁在水体多边形里，两头顺着岸坡收掉，不透明度 0.75', tileX: true, meters: [256 / 37.5, 32 / 37.5] });
  add('paper', { kind: 'pattern', theme: '*', use: '宣纸纹理：整个比赛画面最后叠一层（屏幕空间，不跟世界动），不透明度 1（纹理本身很淡）', tileX: true, tileY: true, scale: 1 });
  for (const n in DECO_INFO) add(n, { kind: 'deco', theme: Object.keys(THEMES).filter(t => THEMES[t].deco.some(d => d[0] === n)), use: DECO_INFO[n], ppm: PPM, pivot: [0.5, 1], meters: SIZES[n] && [+(SIZES[n][0] / PPM).toFixed(2), +(SIZES[n][1] / PPM).toFixed(2)] });
  add('stele', { kind: 'marker', use: '起点石碑（刻“起”）', ppm: PPM, pivot: [0.5, 1] });
  add('gate', { kind: 'marker', use: '终点牌坊（匾额“终”）', ppm: PPM, pivot: [0.5, 1] });
  for (const k of ['swap', 'ball', 'skill']) add('box-' + k, { kind: 'pickup', use: '道具匣（木匣 + 印章「' + { swap: '换', ball: '球', skill: '技' }[k] + '」）', ppm: BOX_PPM, pivot: [0.5, 0.5] });
  const P = { dot: '软墨点：尘土、墨晕（放大、淡出）', inkdrop: '墨滴：落地、起跳溅起的墨点', splash: '水花水珠', ring: '墨圈：水纹、落地冲击、变大技能的墨晕（压扁成椭圆就是水纹）', streak: '干笔线：冲刺的速度线、飞行的风线', rain: '雨丝（竖直，按风向转约 -5°）', petal: '桃花瓣（第一章飘落）', leaf: '墨色落叶（第四章被风吹）' };
  for (const n in P) add(n, { kind: 'particle', use: P[n], scale: 0.5, note: '参数见 README.md' });
  const out = {
    version: 1,
    regen: 'node tools/make-assets.js world（画法和这份清单都在 tools/assets/world.js）',
    units: '世界单位米，y 向上；屏幕像素指逻辑像素，k0 = 屏宽 / 10 像素每米',
    layout: LAYOUT,
    chapterTheme: CHAPTERS.map((c, i) => Object.keys(THEMES).find(t => THEMES[t].chapters.includes(i))),
    chapterThemeNote: 'levels.js 的章节序号 → 主题：第一章 c1、第二章 c2、第三章 c3、第四章 c4',
    endless: { cycle: ['c1', 'c2', 'c3', 'c4'], every: 400, blend: 30, note: '无尽和每日：按车跑过的距离每 400 米换一个主题，交界处 30 米内两套远景按距离交叉淡入' },
    themes: THEMES,
    deco: DECO_RULES,
    textures: tex,
  };
  require('fs').writeFileSync(require('path').join(A.dir, 'world.json'), JSON.stringify(out, null, 1) + '\n');
}

// ---------------- 入口 ----------------
function build(A) {
  const t0 = Date.now();
  // 远景
  CHAPTERS.forEach((ch, ci) => {
    for (const [layer, w, h] of [['far', 512, 128], ['mid', 1024, 224], ['near', 1024, 160]]) {
      const B = mountainLayer(A, ch[layer], w, h, layer, ci * 100 + (layer === 'far' ? 1 : layer === 'mid' ? 2 : 3));
      saveBuf(A, 'c' + (ci + 1) + '-' + layer, B, ch[layer].ramp);
    }
  });
  // 纹理
  const neutral = [[0, '#f4eddc'], [1, '#1d1b18']];
  saveBuf(A, 'ground', groundTex(256), neutral, 8, 32);
  saveBuf(A, 'paper', paperTex(256), neutral, 4, 32);
  saveBuf(A, 'mist', mistTex(512, 64, 401), [[0, '#ffffff'], [1, '#ffffff']], 1, 64);
  saveBuf(A, 'cloud', cloudTex(384, 128, 402), [[0, '#9a9a96'], [0.5, '#5d5f60'], [1, '#2b2d30']], 8, 32);
  saveBuf(A, 'edge', edgeTex(256, 24), neutral, 4, 32);
  saveBuf(A, 'wash', washTex(256, 64), neutral, 4, 32);
  saveBuf(A, 'water', waterTex(256, 64), [[0, '#e8efec'], [0.4, '#7c979c'], [1, '#2f3f46']], 8, 32);
  saveBuf(A, 'mud', mudTex(256, 32), [[0, '#8a7458'], [0.6, '#4f4232'], [1, '#221c16']], 8, 16);
  particleSprites(A);
  // 装饰（底边中点为锚，PPM 像素一米）
  const C = inkColor;
  sprite(A, 'pine', 2.8, 3.6, 501, (x, w, h, r) => pine(x, w / 2, h - 2, h * 0.9, r, C));
  sprite(A, 'pine2', 2.8, 2.8, 502, (x, w, h, r) => pine(x, w * 0.4, h - 2, h * 0.88, r, C, { lean: 0.45 }));
  sprite(A, 'tree', 2.4, 2.9, 503, (x, w, h, r) => dotTree(x, w / 2, h - 2, h * 0.95, r, C, { dots: ['rgba(110,128,92,0.6)', 'rgba(36,44,34,0.88)'], wash: 'rgba(150,168,125,0.4)' }));
  sprite(A, 'blossom', 2.4, 2.7, 504, (x, w, h, r) => dotTree(x, w / 2, h - 2, h * 0.95, r, C, { dots: ['rgba(226,150,150,0.65)', 'rgba(196,84,92,0.8)'], wash: 'rgba(236,190,180,0.45)', crown: 0.2 }));
  sprite(A, 'willow', 2.8, 3.0, 505, (x, w, h, r) => willow(x, w * 0.35, h - 2, h * 0.95, r, C, { wash: 'rgba(160,180,120,0.35)', leaf: 'rgba(84,112,64,0.6)', twig: 'rgba(60,72,50,0.7)' }));
  sprite(A, 'bare', 3.0, 3.0, 506, (x, w, h, r) => bareTree(x, w / 2, h - 2, h * 0.68, r, C, { depth: 4 }));
  sprite(A, 'bare-wind', 3.2, 2.8, 507, (x, w, h, r) => bareTree(x, w * 0.32, h - 2, h * 0.68, r, C, { depth: 4, bend: 0.6 }));
  sprite(A, 'bamboo', 1.8, 2.8, 508, (x, w, h, r) => bamboo(x, w / 2, h - 2, h * 0.95, r, (t, a) => C(t, a)));
  sprite(A, 'grass', 0.9, 0.55, 509, (x, w, h, r) => grass(x, w / 2, h - 1, h * 0.95, r, C, { colors: ['rgba(96,118,80,0.85)', 'rgba(40,46,36,0.9)'] }));
  sprite(A, 'grass2', 0.7, 0.42, 510, (x, w, h, r) => grass(x, w / 2, h - 1, h * 0.95, r, C, { n: 7, spread: 2.2, colors: ['rgba(70,76,60,0.85)', 'rgba(30,32,28,0.9)'] }));
  sprite(A, 'flowers', 0.9, 0.5, 511, (x, w, h, r) => {
    grass(x, w / 2, h - 1, h * 0.9, r, C, { n: 6, colors: ['rgba(96,118,80,0.85)', 'rgba(40,46,36,0.9)'] });
    for (let i = 0; i < 5; i++) { x.fillStyle = i % 2 ? 'rgba(200,80,70,0.85)' : 'rgba(236,226,200,0.95)'; x.beginPath(); x.arc(w * (0.25 + r() * 0.5), h * (0.15 + r() * 0.3), 2.4, 0, 7); x.fill(); x.strokeStyle = C(0.8, 0.6); x.lineWidth = 0.6; x.stroke(); }
  });
  sprite(A, 'reeds', 1.4, 1.6, 512, (x, w, h, r) => reeds(x, w / 2, h - 1, h * 0.95, r, C));
  sprite(A, 'rock', 1.1, 0.75, 513, (x, w, h, r) => rock(x, w / 2, h - 1, h * 0.95, r, C, { wide: 1.35 }));
  sprite(A, 'rock2', 1.6, 1.1, 514, (x, w, h, r) => rock(x, w / 2, h - 1, h * 0.92, r, C, { wide: 1.5, tall: 1.05 }));
  sprite(A, 'rock3', 0.7, 0.42, 515, (x, w, h, r) => rock(x, w / 2, h - 1, h * 0.95, r, C, { wide: 1.5 }));
  sprite(A, 'stele', 1.5, 1.9, 516, (x, w, h, r) => stele(x, w, h, r));
  sprite(A, 'gate', 5.2, 4.6, 517, (x, w, h, r) => gate(x, w, h, r));
  // 道具匣：每样一个，BOX_PPM 像素一米
  const ICON = { swap: '换', ball: '球', skill: '技' };
  for (const k in ICON) sprite(A, 'box-' + k, 1.2, 1.2, 520 + k.length, (x, w, h, r) => box(x, w, ICON[k], r), BOX_PPM);
  // 飞鸟两帧，粒子用的软墨点
  { const c = A.canvas(80, 24), x = c.getContext('2d'); bird(x, 20, 16, 16, C, 0); bird(x, 60, 16, 16, C, 0.5); save(A, 'bird', c); }
  { const c = A.canvas(32, 32); softDot(c.getContext('2d'), 32); save(A, 'dot', c); }
  writeManifest(A);
  console.log('world 贴图生成用了 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
}

// 工具函数也挂在 build 上，方便单独调试某张图
const lib = module.exports;
module.exports = Object.assign(build, lib);
