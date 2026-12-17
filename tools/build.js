// 打包：入口 js/index.ts 和它引用的所有模块（js/core 的 TS、js/game 的 JS、@box2d 物理引擎、字库、素材清单）→ 根目录 game.js。
// 微信开发者工具只认 game.js，所以改了 js/ 下的代码要重新打包（project.config.json 里配了编译、预览、上传前自动跑 npm run build）。
//   node tools/build.js           打包一次（压缩）
//   node tools/build.js --watch   监听改动，自动重新打包（不压缩，在开发者工具里报错能看懂）
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const watch = process.argv.includes('--watch');

const options = {
  absWorkingDir: root,
  entryPoints: ['js/index.ts'],
  outfile: 'game.js',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2017',            // 微信基础库 3.x 的 JS 引擎都支持
  minify: !watch,
  legalComments: 'eof',        // 第三方库里标了要保留的许可证声明留在 game.js 末尾（@box2d 的许可证全文见 licenses/box2d.txt）
  logLevel: 'info',
};

async function main() {
  if (watch) {
    const ctx = await esbuild.context(options);
    await ctx.watch();
    console.log('监听 js/ 的改动，Ctrl+C 结束');
  } else {
    await esbuild.build(options);
  }
}

module.exports = { options };

if (require.main === module) {
  main().catch(() => process.exit(1));
}
