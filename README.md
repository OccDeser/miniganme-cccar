# 字行车（微信小游戏）

画三笔，造一辆车。名字谐音“自行车”，游戏名和宣传语统一放在 `js/game/brand.js`。

后轮、车身、前轮各画一笔，画出来的形状就是车的零件。车怎么跑，只看形状和重心，力全由物理引擎算。

## 运行

1. 安装 [Node.js](https://nodejs.org/)（22 以上）和[微信开发者工具](https://developers.weixin.qq.com/minigame/dev/devtools/download.html)。
2. 在本文件夹里 `npm install`，再 `npm run build` 打包出 `game.js`。
3. 开发者工具里选“导入项目”，目录选本文件夹。
4. `project.config.json` 里的 AppID 是游客 ID（`touristappid`），只能在模拟器里看。要在手机上预览，换成你自己的小游戏 AppID 或测试号。

## 构建

代码是 TypeScript（入口 `js/index.ts`、平台适配 `js/platform/`、和画面无关的 `js/core/`）加 JavaScript（画面层 `js/game/`，之后再转）。微信只认根目录的 `game.js`，它是 esbuild 把入口和所有引用到的模块（包括 npm 的 @box2d 物理引擎）打成的一个文件，不进仓库。

```
npm run build        # 打包一次（压缩），生成 game.js
npm run dev          # 监听 js/ 的改动，自动重新打包（不压缩，报错好查）
npm run typecheck    # 类型检查（tsc），不出文件
npm run bundle-test  # 打包后放进假的 wx 里跑一遍：启动、标题、选关、备车、比赛
```

- `project.config.json` 的 `scripts` 里配了编译、预览、上传前自动跑 `npm run build`。开发者工具默认不执行这些命令，要在“详情 → 本地设置”里勾上“启用自定义处理命令”；没勾的话，改完代码自己 `npm run build`（或者开着 `npm run dev`）。
- 打包进 `game.js` 的源码（`js/`、`.ts`）在 `packOptions` 里排除了，不会重复上传。
- `tools/` 里的脚本用 [tsx](https://tsx.is/) 跑（它们引用 TS 写的 `js/core`）：`npx tsx tools/xxx.js`。有的脚本开头的用法说明里还写着 `node tools/…`，一样换成 `npx tsx tools/…`；要模拟手机上没有 JIT，用 `npx tsx --jitless tools/…`。

## 调数值

- 手感、物理、雨量、冷却：`js/core/config.ts`
- 关卡：`js/core/levels.ts`

改完可以先在电脑上跑，不用开画面：

```
npx tsx tools/sim.js                              # 每关用默认的车、不用道具跑一遍
npx tsx tools/sim.js 2-1 paddle/box               # 一关、一辆预设车（后轮/车身/前轮，只写两个就是前后轮一样，见 js/core/presets.ts）
npx tsx tools/sim.js 3-4 small/bar "20:jump,45:ball"   # 带道具脚本：开到 20 米装弹簧腿，45 米用球
npx tsx tools/verify.js                           # 关卡验收：每关的解法和陷阱（见 docs/level-design.md）
npx tsx tools/water-table.js                      # 水性表：预设车在标准水池里的浮沉、吃水、过池用时（改了水的参数要跑）
```

## 许可

- 物理引擎 @box2d/core + @box2d/particles（Box2D 的 TypeScript 移植，粒子部分来自 LiquidFun；npm 包，打包进 `game.js`）：MIT 和 zlib，见 `licenses/box2d.txt`
- `assets/fonts/`：得意黑 Smiley Sans、思源黑体 Noto Sans SC、Barlow Semi Condensed 的子集，SIL Open Font License 1.1，见该目录下的许可证和 `README.txt`。子集只含游戏里用到的字，界面加了新文字要重跑 `node tools/make-assets.js fonts`。界面素材的说明见 `assets/ui/README.md`，重新生成：`node tools/make-assets.js`（原始字体会下载到 `.cache/fonts/`），展示图：`npx tsx tools/ui-gallery.js`

方案和规划见 [方案与技术规划.md](方案与技术规划.md)。
