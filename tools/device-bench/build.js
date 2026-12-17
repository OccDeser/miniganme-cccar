// 打包真机压力测试：node tools/device-bench/build.js
// 测试用的是游戏自己的物理核心（js/core）；车用预设零件，用不到字库，所以把 data/glyphs.js（几 MB）换成空的
const path = require('path');
const stubGlyphs = {
  name: 'stub-glyphs',
  setup(b) {
    b.onResolve({ filter: /data[\\/]glyphs(\.js)?$/ }, () => ({ path: 'glyphs-stub', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: "module.exports = { data: '', chars: '' };", loader: 'js' }));
  },
};
require('esbuild').build({
  entryPoints: [path.join(__dirname, 'src/bench.ts')],
  bundle: true, format: 'iife', target: 'es2017', minify: true,
  plugins: [stubGlyphs],
  outfile: path.join(__dirname, 'game.js'),
}).then(() => console.log('ok', require('fs').statSync(path.join(__dirname, 'game.js')).size, 'bytes'))
  .catch(e => { console.error(e); process.exit(1); });
