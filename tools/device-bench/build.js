// 打包真机压力测试：node tools/device-bench/build.js
const path = require('path');
require('esbuild').buildSync({
  entryPoints: [path.join(__dirname, 'src/bench.ts')],
  bundle: true, format: 'iife', target: 'es2017', minify: true,
  outfile: path.join(__dirname, 'game.js'),
});
console.log('ok', require('fs').statSync(path.join(__dirname, 'game.js')).size, 'bytes');
