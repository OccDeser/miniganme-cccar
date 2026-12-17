// 字库：解码 data/glyphs.js，按序号取字和笔画。坐标范围 0–1024，y 向下。
const RAW = require('../../data/glyphs.js');

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function decodeBase64(s) {
  const map = new Uint8Array(128);
  for (let i = 0; i < 64; i++) map[B64.charCodeAt(i)] = i;
  let n = s.length;
  while (n > 0 && s[n - 1] === '=') n--;
  const out = new Uint8Array((n * 3) >> 2);
  let o = 0;
  for (let i = 0; i < n; i += 4) {
    const a = map[s.charCodeAt(i)], b = map[s.charCodeAt(i + 1)];
    const c = i + 2 < n ? map[s.charCodeAt(i + 2)] : 0, d = i + 3 < n ? map[s.charCodeAt(i + 3)] : 0;
    const v = (a << 18) | (b << 12) | (c << 6) | d;
    if (o < out.length) out[o++] = (v >> 16) & 255;
    if (o < out.length) out[o++] = (v >> 8) & 255;
    if (o < out.length) out[o++] = v & 255;
  }
  return out;
}

const bytes = decodeBase64(RAW.data);
const chars = Array.from(RAW.chars);
const offsets = new Uint32Array(chars.length);
{
  let p = 0;
  for (let i = 0; i < chars.length; i++) {
    offsets[i] = p;
    const ns = bytes[p++];
    for (let s = 0; s < ns; s++) p += 1 + bytes[p] * 2;
  }
}
const indexOf = new Map(chars.map((c, i) => [c, i]));

function strokes(i) {
  let p = offsets[i];
  const ns = bytes[p++], out = [];
  for (let s = 0; s < ns; s++) {
    const np = bytes[p++], st = [];
    for (let k = 0; k < np; k++) { st.push([bytes[p] * 4, bytes[p + 1] * 4]); p += 2; }
    out.push(st);
  }
  return out;
}

// 摊平的笔画，写进 F（复用的缓冲区 { xs, ys, st, n }），给识别器预处理用，不建小数组。
// 和 recognizer.js 的 flatten 一样：去掉相邻的重复点，单点笔画补成很短的一笔
function flat(i, F) {
  let p = offsets[i];
  const ns = bytes[p++], xs = F.xs, ys = F.ys, st = F.st;
  st.length = 0;
  let k = 0;
  for (let s = 0; s < ns; s++) {
    const np = bytes[p++], k0 = k;
    for (let j = 0; j < np; j++, p += 2) {
      const x = bytes[p] * 4, y = bytes[p + 1] * 4;
      if (k > k0 && x === xs[k - 1] && y === ys[k - 1]) continue;
      xs[k] = x; ys[k] = y; k++;
    }
    if (k === k0) continue;
    if (k - k0 === 1) { xs[k] = xs[k - 1] + 1e-3; ys[k] = ys[k - 1]; k++; }
    st.push(k0);
  }
  st.push(k);
  F.n = k;
  return F;
}

module.exports = {
  flat,
  count: chars.length,
  level1: RAW.level1,
  char: i => chars[i],
  indexOf: c => (indexOf.has(c) ? indexOf.get(c) : -1),
  strokes,
  strokesOf: c => (indexOf.has(c) ? strokes(indexOf.get(c)) : null),
};
