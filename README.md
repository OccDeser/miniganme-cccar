# 字行车（微信小游戏）

写一个字，造一辆车。名字谐音“自行车”，游戏名和宣传语统一放在 `js/game/brand.js`。

写一个字，它就变成车的前轮、后轮或车身。车怎么跑，只看字的形状和重心。

## 运行

1. 安装[微信开发者工具](https://developers.weixin.qq.com/minigame/dev/devtools/download.html)。
2. 选“导入项目”，目录选本文件夹。
3. `project.config.json` 里的 AppID 是游客 ID（`touristappid`），只能在模拟器里看。要在手机上预览，换成你自己的小游戏 AppID 或测试号。

## 调数值

- 手感、物理、雨量、冷却：`js/core/config.js`
- 关卡：`js/core/levels.js`

改完可以先在电脑上跑，不用开画面：

```
node tools/sim.js                              # 5 关都用初始字跑一遍
node tools/sim.js 1 "1:body=口,5:front=车"     # 第二关：第 1 秒车身换“口”，第 5 秒前轮换“车”
node tools/sim.js shapes                       # 看几个字的笔画面积、封闭面积、凹槽和重心
node tools/water-table.js                      # 水性表：字组合在标准水池里的浮沉、吃水、过池用时（改了水的参数要跑）
```

## 重新生成字库

需要 makemeahanzi 的 `graphics.txt`：

```
node tools/build-glyphs.js 路径/graphics.txt
```

## 许可

- `js/libs/planck.min.js`：MIT，见 `js/libs/LICENSE.txt`
- `assets/fonts/`：马善政毛笔楷书、霞鹜文楷的子集，SIL Open Font License 1.1，见该目录下的许可证。界面素材的说明见 `assets/ui/README.md`，重新生成：`node tools/make-assets.js`（原始字体会下载到 `.cache/fonts/`），展示图：`node tools/ui-gallery.js`
- `data/glyphs.js`：源自 makemeahanzi 的 graphics.txt，受 Arphic Public License 约束，见 `data/LICENSE-glyphs.txt`。上架前请补上许可证全文，并核对能否商用。

方案和规划见 [方案与技术规划.md](方案与技术规划.md)。
