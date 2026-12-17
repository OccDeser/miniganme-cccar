// 手写识别正确率：用 tools/handwriting.js 模拟真人笔迹，固定种子在一级字里抽字，报告第一候选、前六候选正确率和每次识别耗时。
//   node tools/rec-test.js                 各档（标准/轻/中/重）各测 600 个字
//   node tools/rec-test.js 1000            每档 1000 个字
//   node tools/rec-test.js kinds           每种毛病单独测（看弱项）
//   node tools/rec-test.js level2          二级字（生僻字，识别时略降权）能不能认出来
//   node tools/rec-test.js fails heavy     列出重档认错的字和前几个候选
//   node tools/rec-test.js show heavy 回   画出模拟笔迹（shots/hw-heavy.png），肉眼检查像不像人写的
//   --rec=路径                              换一个识别器文件（对比改前改后）
// 结果可重复：同样的参数每次抽到同样的字、同样的笔迹。
const path = require('path');
const glyphs = require('../js/core/glyphs.js');
const { mulberry32 } = require('../js/core/rng.js');
const { handwrite, TIERS, KINDS } = require('./handwriting.js');

const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const recArg = process.argv.find(a => a.startsWith('--rec='));
const recPath = recArg ? path.resolve(recArg.slice(6)) : path.join(__dirname, '..', 'js', 'core', 'recognizer.js');
const { createRecognizer } = require(recPath);

const now = () => Number(process.hrtime.bigint()) / 1e6;

// 固定种子从一级字里不重复地抽 n 个
function pickChars(n, seed, level2) {
  const r = mulberry32(seed || 20261217);
  const idx = level2 ? Array.from({ length: glyphs.count - glyphs.level1 }, (_, i) => glyphs.level1 + i) : Array.from({ length: glyphs.level1 }, (_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, Math.min(n, idx.length));
}

const seedOf = (i, tag) => { let h = 2166136261 ^ i; for (const c of tag) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

function makeRec() {
  const rec = createRecognizer(glyphs);
  const t0 = now();
  while (rec.prepare(1e9) < 1);
  return { rec, prepMs: now() - t0 };
}

// 测一档：返回 { top1, top6, ms, p95, fails }
function evaluate(rec, chars, tier, only) {
  let t1 = 0, t6 = 0;
  const times = [], fails = [];
  for (const i of chars) {
    const tag = only ? 'k:' + only : 't:' + tier;
    const S = handwrite(glyphs.strokes(i), tier, mulberry32(seedOf(i, tag)), only);
    const a = now(), res = rec.recognize(S, 6);
    times.push(now() - a);
    const pos = res.findIndex(c => c.index === i);
    if (pos === 0) t1++;
    if (pos >= 0) t6++;
    else fails.push({ i, S, res });
    if (pos > 0) fails.push({ i, S, res, pos });
  }
  times.sort((a, b) => a - b);
  return { n: chars.length, top1: t1 / chars.length, top6: t6 / chars.length,
    ms: times.reduce((a, b) => a + b, 0) / times.length, p95: times[Math.floor(times.length * 0.95)], fails };
}

const pct = v => (v * 100).toFixed(1).padStart(5) + '%';
const NAMES = { clean: '标准', light: '轻', medium: '中', heavy: '重',
  connect: '连笔', split: '拆断', miss: '漏一笔', extra: '多一点', slant: '倾斜', comp: '局部比例', jitter: '手抖圆转', fast: '写得快' };

function report(label, o) {
  console.log(label.padEnd(6, '　'), '第一候选', pct(o.top1), ' 前六', pct(o.top6), ' 识别', o.ms.toFixed(2) + 'ms', '(p95 ' + o.p95.toFixed(2) + 'ms)', ' n=' + o.n);
}

// 画出模拟笔迹，肉眼检查
function show(tier, list) {
  const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
  try { GlobalFonts.registerFromPath('C:/Windows/Fonts/simhei.ttf', 'hei'); } catch (e) { /* 没有就算了 */ }
  const fs = require('fs');
  const cols = 8, cell = 160, rows = Math.ceil(list.length / cols);
  const cv = createCanvas(cols * cell, rows * cell), ctx = cv.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
  list.forEach((i, k) => {
    const S = handwrite(glyphs.strokes(i), tier, mulberry32(seedOf(i, 't:' + tier)));
    const ox = (k % cols) * cell, oy = Math.floor(k / cols) * cell, sc = cell / 360;
    ctx.strokeStyle = '#ddd'; ctx.strokeRect(ox, oy, cell, cell);
    ctx.fillStyle = '#c33'; ctx.font = '18px hei, sans-serif'; ctx.fillText(glyphs.char(i), ox + 4, oy + 18);
    S.forEach((s, j) => {
      ctx.strokeStyle = 'hsl(' + (j * 67 % 360) + ',70%,35%)'; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.beginPath(); s.forEach(([x, y], q) => (q ? ctx.lineTo(ox + 20 + x * sc, oy + 20 + y * sc) : ctx.moveTo(ox + 20 + x * sc, oy + 20 + y * sc))); ctx.stroke();
      ctx.fillStyle = '#000'; for (const [x, y] of s) ctx.fillRect(ox + 20 + x * sc - 1, oy + 20 + y * sc - 1, 2, 2);
    });
  });
  fs.mkdirSync('shots', { recursive: true });
  const f = path.join('shots', 'hw-' + tier + '.png');
  fs.writeFileSync(f, cv.toBuffer('image/png'));
  console.log('写到', path.resolve(f));
}

if (require.main === module) {
  const mode = args[0];
  if (mode === 'show') {
    const tier = args[1] || 'heavy';
    const list = args[2] ? Array.from(args[2]).map(c => glyphs.indexOf(c)) : pickChars(48);
    show(tier, list);
  } else {
    const { rec, prepMs } = makeRec();
    console.log('识别器', path.relative(process.cwd(), recPath), '预处理', prepMs.toFixed(0) + 'ms');
    if (mode === 'level2') {
      const chars = pickChars(+args[1] || 300, 7, true);
      for (const t of ['clean', 'light', 'medium']) report('二级' + NAMES[t], evaluate(rec, chars, t));
    } else if (mode === 'kinds') {
      const chars = pickChars(+args[1] || 400);
      for (const k of KINDS) report(NAMES[k], evaluate(rec, chars, 'clean', k));
    } else if (mode === 'fails') {
      const tier = args[1] || 'heavy', chars = pickChars(+args[2] || 600);
      const o = evaluate(rec, chars, tier);
      report(NAMES[tier], o);
      for (const f of o.fails) console.log(glyphs.char(f.i), f.pos ? '第' + (f.pos + 1) : '没进前六', '笔数', f.S.length + '/' + glyphs.strokes(f.i).length, '→', f.res.map(c => c.char + c.score.toFixed(3)).join(' '));
    } else {
      const chars = pickChars(+mode || 600);
      for (const t of ['clean', 'light', 'medium', 'heavy']) report(NAMES[t], evaluate(rec, chars, t));
    }
  }
}

module.exports = { pickChars, evaluate, seedOf, makeRec };
