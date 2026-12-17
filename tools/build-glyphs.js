// 从 makemeahanzi 的 graphics.txt 生成游戏用字库：只取 GB2312 收录的字，只保留笔画中线
// 用法：node tools/build-glyphs.js <graphics.txt 路径>
// 输出：data/glyphs.js（CommonJS，导出 {chars, level1, data}，data 为 base64）
const fs = require('fs');
const path = require('path');

const src = process.argv[2];
if (!src) { console.error('用法: node tools/build-glyphs.js <graphics.txt>'); process.exit(1); }

// GB2312 一级字（常用，B0A1–D7F9）和二级字（D8A1–F7FE），用 GBK 解码得到
const dec = new TextDecoder('gbk');
function gbRange(r0, r1) {
  const out = [];
  for (let a = r0; a <= r1; a++) for (let b = 0xA1; b <= 0xFE; b++) {
    const c = dec.decode(Uint8Array.from([a, b]));
    if (c.length === 1 && c !== '\uFFFD') out.push(c);
  }
  return out;
}
const L1 = gbRange(0xB0, 0xD7), L2 = gbRange(0xD8, 0xF7);

const med = new Map();
for (const line of fs.readFileSync(src, 'utf8').split('\n')) {
  if (!line) continue;
  const j = JSON.parse(line);
  med.set(j.character, j.medians);
}

// 道格拉斯-普克简化，保留拐角
function simplify(p, eps) {
  if (p.length < 3) return p;
  const a = p[0], b = p[p.length - 1];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let m = 0, k = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / L;
    if (d > m) { m = d; k = i; }
  }
  if (m <= eps) return [a, b];
  return simplify(p.slice(0, k + 1), eps).slice(0, -1).concat(simplify(p.slice(k), eps));
}

const q = v => Math.max(0, Math.min(255, Math.round(v / 4)));
const bytes = [], chars = [];
let level1 = 0, pts = 0;
for (const [list, lv] of [[L1, 1], [L2, 2]]) {
  for (const c of list) {
    const m = med.get(c);
    if (!m) continue;
    chars.push(c); if (lv === 1) level1++;
    bytes.push(m.length);
    for (const s of m) {
      const r = simplify(s.map(([x, y]) => [x, 900 - y]), 6);
      bytes.push(r.length);
      for (const [x, y] of r) { bytes.push(q(x), q(y)); pts++; }
    }
  }
}
const b64 = Buffer.from(Uint8Array.from(bytes)).toString('base64');
const out = '// 由 tools/build-glyphs.js 生成，勿手改。笔画数据来自 makemeahanzi（Arphic Public License，见 data/LICENSE-glyphs.txt）\n' +
  'module.exports = ' + JSON.stringify({ chars: chars.join(''), level1, data: b64 }) + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'data', 'glyphs.js'), out);
console.log('字数', chars.length, '一级字', level1, '缺字', L1.length + L2.length - chars.length, '点数', pts, '二进制', (bytes.length / 1024).toFixed(0) + 'KB', '文件', (out.length / 1024).toFixed(0) + 'KB');
