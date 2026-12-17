// 生成素材：node tools/make-assets.js [类 ...]，不写类就全部生成。
// 每类素材的画法在 tools/assets/<类>.js，见 tools/assets/lib.js 的说明。
// 包体预算：assets/ 里除了 world/ 加起来不超过 1.5 MB（微信小游戏主包 4 MB，字库已占 1 MB）；
// 比赛世界的美术 assets/world/ 单算，不超过 1400 KB（四个主题的天空、设施、地面、机关贴图，见 tools/assets/world.js）；
// 界面（assets/ui + assets/fonts）不超过 800 KB。
const fs = require('fs');
const path = require('path');
const { category, ROOT } = require('./assets/lib.js');

const all = fs.readdirSync(path.join(__dirname, 'assets')).filter(f => f.endsWith('.js') && f !== 'lib.js').map(f => f.slice(0, -3));
const want = process.argv.slice(2).length ? process.argv.slice(2) : all;

(async () => {
  for (const arg of want) {
    // 「类:名字,名字」只重画这一类里的几样（目前只有 world 支持：world:c3-sky、world:manifest，见 tools/assets/world.js）
    const [cat, list] = arg.split(':');
    if (!all.includes(cat)) { console.error('没有这类素材：' + cat); process.exitCode = 1; continue; }
    const A = category(cat);
    if (list) A.only = list.split(',').filter(Boolean);
    await require('./assets/' + cat + '.js')(A);
    A.done();
  }
  const size = (d, skip) => fs.readdirSync(d).reduce((n, f) => { const p = path.join(d, f); return n + (p === skip ? 0 : fs.statSync(p).isDirectory() ? size(p, skip) : fs.statSync(p).size); }, 0);
  const world = path.join(ROOT, 'assets', 'world');
  const check = (name, bytes, kb) => {
    console.log(name + ' 合计 ' + (bytes / 1024).toFixed(0) + ' KB（预算 ' + kb + ' KB）');
    if (bytes > kb * 1024) { console.error(name + ' 超出包体预算'); process.exitCode = 1; }
  };
  check('assets/（不含 world/）', size(path.join(ROOT, 'assets'), world), 1536);
  check('assets/world/', fs.existsSync(world) ? size(world) : 0, 1400);
  check('界面 ui + fonts', size(path.join(ROOT, 'assets', 'ui')) + size(path.join(ROOT, 'assets', 'fonts')), 800);
})();
