// 打包真机压力测试：node tools/device-bench/build.js
// 测试用的是游戏自己的物理核心（js/core），改了物理要重新打包，game.js 才跟得上
const path = require('path');
require('esbuild').build({
  entryPoints: [path.join(__dirname, 'src/bench.ts')],
  bundle: true, format: 'iife', target: 'es2017', minify: true,
  outfile: path.join(__dirname, 'game.js'),
}).then(() => console.log('ok', require('fs').statSync(path.join(__dirname, 'game.js')).size, 'bytes'))
  .catch(e => { console.error(e); process.exit(1); });
