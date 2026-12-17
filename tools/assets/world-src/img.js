// 世界素材的图片处理（只在 tools/ 里跑）：读 codex 原图、抠品红底、拆出一个个物体、横向无缝接边、
// 缩放、调色、加灯光的光晕、编码成小 PNG / JPG。
// 图一律是 { w, h, d }：d 是 RGBA（非预乘）的 Uint8ClampedArray。
const fs = require('fs');
const zlib = require('zlib');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => t * t * (3 - 2 * t);
const sstep = (a, b, v) => smooth(clamp01((v - a) / (b - a)));
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ---------------- 读写、画布 ----------------
async function load(file) {
  const im = await loadImage(fs.readFileSync(file));
  const c = createCanvas(im.width, im.height), x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  return { w: im.width, h: im.height, d: x.getImageData(0, 0, im.width, im.height).data };
}
const blank = (w, h) => ({ w, h, d: new Uint8ClampedArray(w * h * 4) });
function toCanvas(img) {
  const c = createCanvas(img.w, img.h), x = c.getContext('2d');
  const id = x.createImageData(img.w, img.h);
  id.data.set(img.d);
  x.putImageData(id, 0, 0);
  return c;
}
function fromCanvas(c) { return { w: c.width, h: c.height, d: c.getContext('2d').getImageData(0, 0, c.width, c.height).data }; }
// 高质量缩放：每次最多缩一半（画布在预乘空间里插值，透明边不发黑）
function resize(img, w, h) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  let c = toCanvas(img), cw = img.w, ch = img.h;
  while (cw / 2 >= w * 1.0001 && ch / 2 >= h * 1.0001) {
    const nw = Math.round(cw / 2), nh = Math.round(ch / 2), n = createCanvas(nw, nh), x = n.getContext('2d');
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(c, 0, 0, nw, nh);
    c = n; cw = nw; ch = nh;
  }
  const n = createCanvas(w, h), x = n.getContext('2d');
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.drawImage(c, 0, 0, w, h);
  return fromCanvas(n);
}
function crop(img, x0, y0, w, h) {
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    const sy = y + y0;
    if (sy < 0 || sy >= img.h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x + x0;
      if (sx < 0 || sx >= img.w) continue;
      const i = (sy * img.w + sx) * 4, o = (y * w + x) * 4;
      out.d[o] = img.d[i]; out.d[o + 1] = img.d[i + 1]; out.d[o + 2] = img.d[i + 2]; out.d[o + 3] = img.d[i + 3];
    }
  }
  return out;
}
// 把 src 叠到 dst 的 (x, y)（source-over，非预乘），wrap 为真时横向绕回（拼无缝条带用）
function blit(dst, src, x, y, wrap) {
  x = Math.round(x); y = Math.round(y);
  for (let j = 0; j < src.h; j++) {
    const dy = y + j;
    if (dy < 0 || dy >= dst.h) continue;
    for (let i = 0; i < src.w; i++) {
      let dx = x + i;
      if (wrap) dx = ((dx % dst.w) + dst.w) % dst.w; else if (dx < 0 || dx >= dst.w) continue;
      const s = (j * src.w + i) * 4, a = src.d[s + 3] / 255;
      if (a <= 0) continue;
      const o = (dy * dst.w + dx) * 4, b = dst.d[o + 3] / 255, na = a + b * (1 - a);
      for (let c = 0; c < 3; c++) dst.d[o + c] = (src.d[s + c] * a + dst.d[o + c] * b * (1 - a)) / na;
      dst.d[o + 3] = na * 255;
    }
  }
}

// ---------------- 抠底 ----------------
// codex 画在纯品红（或别的纯色）底上：背景色取四条边的中位数。
// 和背景色很近的是背景；从背景连通过来、颜色介于两者之间的是物体的边（半透明），
// 它的不透明度按“离它最近的物体像素的颜色”反推，颜色直接用那个物体像素的（边上不留品红）。
// 没和背景连通的像素一律不透明（物体里偏紫的颜色不会被抠穿）。
function key(img, opt) {
  opt = opt || {};
  const { w, h, d } = img, N = w * h;
  const border = [];
  for (let x = 0; x < w; x += 2) border.push(x, x + (h - 1) * w);
  for (let y = 0; y < h; y += 2) border.push(y * w, y * w + w - 1);
  const med = c => { const v = border.map(p => d[p * 4 + c]).sort((a, b) => a - b); return v[v.length >> 1]; };
  const K = [med(0), med(1), med(2)];
  const tBg = opt.bg || 40, tEdge = opt.edge || 150, R = opt.radius || 4;
  const dist = new Float32Array(N);
  for (let p = 0; p < N; p++) dist[p] = Math.hypot(d[p * 4] - K[0], d[p * 4 + 1] - K[1], d[p * 4 + 2] - K[2]);
  // 背景连通区：从纯背景像素出发，走过 dist < tEdge 的像素
  const flood = new Uint8Array(N), q = new Int32Array(N);
  let qh = 0, qt = 0;
  for (let p = 0; p < N; p++) if (dist[p] < tBg) { flood[p] = 1; q[qt++] = p; }
  while (qh < qt) {
    const p = q[qh++], x = p % w, y = (p / w) | 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (!flood[n] && dist[n] < tEdge) { flood[n] = 1; q[qt++] = n; }
    }
  }
  // 最近的物体像素（BFS，最多 R 步）
  const near = new Int32Array(N).fill(-1), step = new Uint8Array(N);
  qh = qt = 0;
  for (let p = 0; p < N; p++) if (!flood[p]) { near[p] = p; q[qt++] = p; }
  while (qh < qt) {
    const p = q[qh++], x = p % w, y = (p / w) | 0;
    if (step[p] >= R) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (near[n] < 0) { near[n] = near[p]; step[n] = step[p] + 1; q[qt++] = n; }
    }
  }
  // 去品红溢色：品红度 m = min(r, b) - g（灰、红、橙、蓝都接近 0 或为负）。贴着背景 3 像素以内的（细杆、栏杆整根都在这里）
  // 超过 4 的部分全压掉，再往里只压超过 opt.spill（默认 12）的部分，物体本身偏紫的颜色留着
  const edgeD = new Uint8Array(N).fill(255);
  qh = qt = 0;
  for (let p = 0; p < N; p++) if (flood[p]) { edgeD[p] = 0; q[qt++] = p; }
  while (qh < qt) {
    const p = q[qh++], x = p % w, y = (p / w) | 0;
    if (edgeD[p] >= 3) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const n = ny * w + nx;
      if (edgeD[n] === 255) { edgeD[n] = edgeD[p] + 1; q[qt++] = n; }
    }
  }
  const col = new Uint8ClampedArray(N * 3), spill = opt.spill == null ? 12 : opt.spill;
  for (let p = 0; p < N; p++) {
    let r = d[p * 4], g = d[p * 4 + 1], b = d[p * 4 + 2];
    if (!flood[p] && K[0] > 200 && K[2] > 200 && K[1] < 60) {
      const m0 = edgeD[p] <= 3 ? 4 : spill, m = Math.min(r, b) - g;
      if (m > m0) { r -= m - m0; b -= m - m0; }
    }
    col[p * 3] = r; col[p * 3 + 1] = g; col[p * 3 + 2] = b;
  }
  const out = blank(w, h);
  for (let p = 0; p < N; p++) {
    const i = p * 4;
    if (!flood[p]) { out.d[i] = col[p * 3]; out.d[i + 1] = col[p * 3 + 1]; out.d[i + 2] = col[p * 3 + 2]; out.d[i + 3] = 255; continue; }
    if (dist[p] < tBg || near[p] < 0) continue;
    const f = near[p] * 4, F = [d[f], d[f + 1], d[f + 2]];
    const fk = [F[0] - K[0], F[1] - K[1], F[2] - K[2]], ck = [d[i] - K[0], d[i + 1] - K[1], d[i + 2] - K[2]];
    const a = clamp01((ck[0] * fk[0] + ck[1] * fk[1] + ck[2] * fk[2]) / (fk[0] * fk[0] + fk[1] * fk[1] + fk[2] * fk[2] + 1e-6));
    if (a < 0.03) continue;
    const c = near[p] * 3;
    out.d[i] = col[c]; out.d[i + 1] = col[c + 1]; out.d[i + 2] = col[c + 2]; out.d[i + 3] = Math.round(a * 255);
  }
  return out;
}

// 连通的物体（alpha > 0.1，8 邻接），太小的当噪点删掉；离得近的合并（天线、风向袋和杆子）。
// 返回 [{ x0, y0, x1, y1, area }]，按 x0 排序
function components(img, opt) {
  opt = opt || {};
  const { w, h, d } = img, N = w * h, lab = new Int32Array(N).fill(-1), q = new Int32Array(N);
  let boxes = [];
  for (let s = 0; s < N; s++) {
    if (lab[s] >= 0 || d[s * 4 + 3] < 26) continue;
    const id = boxes.length, b = { x0: w, y0: h, x1: -1, y1: -1, area: 0, id };
    let qh = 0, qt = 0; q[qt++] = s; lab[s] = id;
    while (qh < qt) {
      const p = q[qh++], x = p % w, y = (p / w) | 0;
      b.area++; if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (lab[n] < 0 && d[n * 4 + 3] >= 26) { lab[n] = id; q[qt++] = n; }
      }
    }
    boxes.push(b);
  }
  const minArea = opt.minArea || 300;
  // 删噪点
  const small = new Set(boxes.filter(b => b.area < minArea).map(b => b.id));
  if (small.size) for (let p = 0; p < N; p++) if (lab[p] >= 0 && small.has(lab[p])) { img.d[p * 4 + 3] = 0; }
  boxes = boxes.filter(b => b.area >= minArea);
  // 合并离得近的（外框间距 < gap）
  const gap = opt.gap == null ? 8 : opt.gap;
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < boxes.length && !merged; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.x0 - gap <= b.x1 && b.x0 - gap <= a.x1 && a.y0 - gap <= b.y1 && b.y0 - gap <= a.y1) {
        a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0); a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1); a.area += b.area;
        boxes.splice(j, 1); merged = true; break;
      }
    }
  }
  return boxes.sort((a, b) => a.x0 - b.x0);
}
// 按外框裁出一个物体（外框外的别的物体不带进来：先把整张图里不在这个框里的清掉没必要，框之间本来就隔着背景）
const cut = (img, b, pad) => crop(img, b.x0 - (pad || 0), b.y0 - (pad || 0), b.x1 - b.x0 + 1 + 2 * (pad || 0), b.y1 - b.y0 + 1 + 2 * (pad || 0));

// ---------------- 横向无缝 ----------------
// 把右端宽 ov 的一段和左端宽 ov 的一段重叠，逐行找两者差别最小的一条竖向接缝（动态规划，每行最多挪 1 像素），
// 缝左边用右端的、缝右边用左端的，缝两侧 feather 像素内交叉淡化。结果宽 w - ov，首尾相接看不出缝
function seamX(img, ov, feather) {
  const { w, h, d } = img, W = w - ov;
  feather = feather || 3;
  const E = new Float32Array(ov * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < ov; x++) {
    const a = (y * w + W + x) * 4, b = (y * w + x) * 4;
    let e = 0;
    for (let c = 0; c < 4; c++) { const v = d[a + c] - d[b + c]; e += v * v; }
    // 越靠重叠区两头越不该走（那里一边的图正好断开）
    const edge = Math.min(x, ov - 1 - x) / ov;
    E[y * ov + x] = Math.sqrt(e) + (edge < 0.1 ? (0.1 - edge) * 4000 : 0);
  }
  const C = new Float32Array(ov * h), P = new Int8Array(ov * h);
  for (let x = 0; x < ov; x++) C[x] = E[x];
  for (let y = 1; y < h; y++) for (let x = 0; x < ov; x++) {
    let best = C[(y - 1) * ov + x], bp = 0;
    if (x > 0 && C[(y - 1) * ov + x - 1] < best) { best = C[(y - 1) * ov + x - 1]; bp = -1; }
    if (x < ov - 1 && C[(y - 1) * ov + x + 1] < best) { best = C[(y - 1) * ov + x + 1]; bp = 1; }
    C[y * ov + x] = E[y * ov + x] + best; P[y * ov + x] = bp;
  }
  const seam = new Int32Array(h);
  let bx = 0;
  for (let x = 1; x < ov; x++) if (C[(h - 1) * ov + x] < C[(h - 1) * ov + bx]) bx = x;
  for (let y = h - 1; y >= 0; y--) { seam[y] = bx; bx += P[y * ov + bx]; }
  const out = blank(W, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
    const o = (y * W + x) * 4;
    let t = 1;   // 1 = 用左端原图
    if (x < ov) t = sstep(seam[y] - feather, seam[y] + feather, x);
    const a = (y * w + W + x) * 4, b = (y * w + x) * 4;
    for (let c = 0; c < 4; c++) out.d[o + c] = x < ov ? lerp(d[a + c], d[b + c], t) : d[b + c];
  }
  return out;
}

// ---------------- 调色 ----------------
// 往某个颜色靠（大气、雾）：amt 0–1，可以是 y => amt 的函数（越往下雾越浓）
function haze(img, color, amt) {
  const { w, h, d } = img;
  for (let y = 0; y < h; y++) {
    const k = typeof amt === 'function' ? amt(y / h) : amt;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) d[i + c] = lerp(d[i + c], color[c], k);
    }
  }
  return img;
}
// 光照调色：颜色 × mul + add，再整体往 mix 色靠 mixAmt；亮部（亮度 > keep）保留原色，灯和亮窗不被压暗
function grade(img, g) {
  const { d } = img;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const L = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
    const keep = g.keep != null ? sstep(g.keep, g.keep + 0.15, L) : 0;
    for (let c = 0; c < 3; c++) {
      let v = d[i + c] * g.mul[c] + (g.add ? g.add[c] : 0);
      if (g.mix) v = lerp(v, g.mix[c], g.mixAmt || 0);
      d[i + c] = lerp(v, d[i + c], keep);
    }
  }
  return img;
}
// 光晕：亮度超过 thr 的像素（灯、亮窗）往外晕开，垫在物体后面；pad 为四周留出的像素
function bloom(img, opt) {
  const pad = opt.pad, W = img.w + pad * 2, H = img.h + pad * 2;
  const base = crop(img, -pad, -pad, W, H);
  const glow = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) {
    const i = p * 4;
    const L = (0.3 * base.d[i] + 0.59 * base.d[i + 1] + 0.11 * base.d[i + 2]) / 255 * base.d[i + 3] / 255;
    glow[p] = sstep(opt.thr, Math.min(1, opt.thr + 0.12), L);
  }
  // 三次盒式模糊
  const tmp = new Float32Array(Math.max(W, H)), r = opt.radius;
  for (let k = 0; k < 3; k++) {
    for (let y = 0; y < H; y++) {
      let s = 0; const o = y * W;
      for (let i = -r; i <= r; i++) s += glow[o + Math.min(W - 1, Math.max(0, i))];
      for (let x = 0; x < W; x++) { tmp[x] = s / (2 * r + 1); s += glow[o + Math.min(W - 1, x + r + 1)] - glow[o + Math.max(0, x - r)]; }
      for (let x = 0; x < W; x++) glow[o + x] = tmp[x];
    }
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += glow[Math.min(H - 1, Math.max(0, i)) * W + x];
      for (let y = 0; y < H; y++) { tmp[y] = s / (2 * r + 1); s += glow[Math.min(H - 1, y + r + 1) * W + x] - glow[Math.max(0, y - r) * W + x]; }
      for (let y = 0; y < H; y++) glow[y * W + x] = tmp[y];
    }
  }
  const out = blank(W, H), col = opt.color;
  for (let p = 0; p < W * H; p++) {
    const i = p * 4, ga = clamp01(glow[p] * opt.strength);
    out.d[i] = col[0]; out.d[i + 1] = col[1]; out.d[i + 2] = col[2]; out.d[i + 3] = ga * 255;
  }
  blit(out, base, 0, 0);
  return out;
}
// 整张图的平均色（只算不透明的）
function average(img, y0, y1) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0 || 0; y < (y1 || img.h); y++) for (let x = 0; x < img.w; x++) {
    const i = (y * img.w + x) * 4;
    if (img.d[i + 3] < 250) continue;
    r += img.d[i]; g += img.d[i + 1]; b += img.d[i + 2]; n++;
  }
  return [r / n, g / n, b / n].map(Math.round);
}
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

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

// 中位切分减到 n 种颜色（在预乘空间里量距离，透明的地方颜色不重要）；dither 为真时做误差扩散，渐变不起台阶
function quantize(img, n, dither) {
  const d = img.d, counts = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const key = ((d[i] >> 2) << 18 | (d[i + 1] >> 2) << 12 | (d[i + 2] >> 2) << 6 | (d[i + 3] >> 2)) >>> 0;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const cols = [...counts].map(([k, c]) => {
    const a = (k & 63) * 4 + 2, f = a / 255;
    const o = { r: ((k >>> 18) & 63) * 4 + 2, g: ((k >>> 12) & 63) * 4 + 2, b: ((k >>> 6) & 63) * 4 + 2, a, c };
    o.pr = o.r * f; o.pg = o.g * f; o.pb = o.b * f;
    return o;
  });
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
    let acc = 0, cutAt = 1;
    for (let i = 0; i < b.length - 1; i++) { acc += b[i].c; if (acc >= tot / 2) { cutAt = i + 1; break; } }
    boxes.splice(bi, 1, b.slice(0, cutAt), b.slice(cutAt));
  }
  const pal = boxes.filter(b => b.length).map(b => {
    let r = 0, g = 0, bl = 0, a = 0, w = 0;
    for (const c of b) { r += c.r * c.c; g += c.g * c.c; bl += c.b * c.c; a += c.a * c.c; w += c.c; }
    return [r / w, g / w, bl / w, a / w].map(Math.round);
  });
  pal.push([0, 0, 0, 0]);
  const nearest = (r, g, b, a) => {
    const f = a / 255;
    let bd = Infinity, p = null;
    for (const c of pal) {
      const cf = c[3] / 255;
      const dd = (r * f - c[0] * cf) ** 2 + (g * f - c[1] * cf) ** 2 + (b * f - c[2] * cf) ** 2 + ((a - c[3]) ** 2) * 1.5;
      if (dd < bd) { bd = dd; p = c; }
    }
    return p;
  };
  const out = new Uint8ClampedArray(d.length), cache = new Map();
  const { w, h } = img;
  const err = dither ? [new Float32Array((w + 2) * 4), new Float32Array((w + 2) * 4)] : null;
  for (let y = 0; y < h; y++) {
    if (err) err[(y + 1) & 1].fill(0);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (d[i + 3] === 0) continue;
      let r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
      if (err) {
        const e = err[y & 1], o = (x + 1) * 4;
        r = Math.max(0, Math.min(255, r + e[o])); g = Math.max(0, Math.min(255, g + e[o + 1])); b = Math.max(0, Math.min(255, b + e[o + 2]));
      }
      const key = ((r | 0) << 24 | (g | 0) << 16 | (b | 0) << 8 | a) >>> 0;
      let p = cache.get(key);
      if (!p) { p = nearest(r, g, b, a); cache.set(key, p); }
      out[i] = p[0]; out[i + 1] = p[1]; out[i + 2] = p[2]; out[i + 3] = p[3];
      if (err && a > 200 && p[3] > 200) {
        const e = err[y & 1], ne = err[(y + 1) & 1], o = (x + 1) * 4;
        for (let c = 0; c < 3; c++) {
          const v = ([r, g, b][c] - p[c]) * 0.85;
          e[o + 4 + c] += v * 7 / 16; ne[o - 4 + c] += v * 3 / 16; ne[o + c] += v * 5 / 16; ne[o + 4 + c] += v / 16;
        }
      }
    }
  }
  return out;
}
// 存 PNG：colors 种颜色的调色板（0 = 不减色，存真彩）
function png(img, colors, dither) {
  return encodePNG(img.w, img.h, colors ? quantize(img, colors, dither) : new Uint8ClampedArray(img.d));
}
function jpg(img, quality) { return toCanvas(img).toBuffer('image/jpeg', quality); }

module.exports = {
  clamp01, lerp, smooth, sstep, mulberry32, load, blank, toCanvas, fromCanvas, resize, crop, blit,
  key, components, cut, seamX, haze, grade, bloom, average, hex, encodePNG, quantize, png, jpg,
};
