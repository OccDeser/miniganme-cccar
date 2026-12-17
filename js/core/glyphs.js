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

module.exports = {
  count: chars.length,
  level1: RAW.level1,
  char: i => chars[i],
  indexOf: c => (indexOf.has(c) ? indexOf.get(c) : -1),
  strokes,
  strokesOf: c => (indexOf.has(c) ? strokes(indexOf.get(c)) : null),
};
