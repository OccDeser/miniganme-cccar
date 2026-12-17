// 生成素材：node tools/make-assets.js [类 ...]，不写类就全部生成。
// 每类素材的画法在 tools/assets/<类>.js，见 tools/assets/lib.js 的说明。
// 包体预算：assets/ 全部加起来不超过 1.5 MB（微信小游戏主包 4 MB，字库已占 1 MB）。
const fs = require('fs');
const path = require('path');
const { category, ROOT } = require('./assets/lib.js');

const all = fs.readdirSync(path.join(__dirname, 'assets')).filter(f => f.endsWith('.js') && f !== 'lib.js').map(f => f.slice(0, -3));
const want = process.argv.slice(2).length ? process.argv.slice(2) : all;

(async () => {
  for (const cat of want) {
    if (!all.includes(cat)) { console.error('没有这类素材：' + cat); process.exitCode = 1; continue; }
    const A = category(cat);
    await require('./assets/' + cat + '.js')(A);
    A.done();
  }
  let total = 0;
  const walk = d => fs.readdirSync(d).forEach(f => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else total += fs.statSync(p).size; });
  walk(path.join(ROOT, 'assets'));
  console.log('assets/ 合计 ' + (total / 1024).toFixed(0) + ' KB（预算 1536 KB）');
  if (total > 1536 * 1024) { console.error('超出包体预算'); process.exitCode = 1; }
})();
