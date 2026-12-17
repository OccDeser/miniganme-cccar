# 界面素材和设计说明（试车场）

画风见 `docs/art-direction.md`，参考图在 `docs/art/ref-*.jpg`。界面部件全部在 `js/game/ui.js` 里用代码画，素材只有两张图：

| 文件 | 尺寸 | 用途 |
|---|---|---|
| `bg.jpg` | 750×1624 | 菜单背景：黎明的试车场，平台顶边在图高的 62%（`ui.BG.deck`），`bg(G, 'menu', { deck })` 把它对到任意高度 |
| `share.jpg` | 500×400 | 转发图（5:4）：试车场 + 一辆三笔画的车 + logo + 宣传语 |

两张图的原图是 codex 生成的（提示词在 `tools/assets/ui.js` 的 `SOURCES`，原图放 `.cache/codex/`，不进仓库），
`node tools/make-assets.js ui` 裁图、压缩、画上 logo，顺便生成 `promo/share-1000x800.jpg` 和 `promo/icon-512.png`（不进包）。
原图不在时保留现有的 jpg。`ui.json` 是生成的清单（配色、字体、图）。展示图：`node tools/ui-gallery.js`（输出 `shots/gallery/`）。

## 配色（`draw.js` 的 `COLOR`）

| 名字 | 值 | 用在 |
|---|---|---|
| accent 安全黄 | `#F2C230` | 主按钮、选中框、进度、星、章 |
| onAccent | `#14161A` | 黄底上的字 |
| glass 烟熏玻璃 | `rgba(18,24,36,0.72)` | 面板、次按钮（solid 更实：`rgba(16,21,31,0.92)`） |
| line 发丝线 | `rgba(255,255,255,0.16)` | 面板描边、分隔线（1 像素，对齐到屏幕像素） |
| text / sub / faint | `#F2F4F7` / `#9AA4B2` / `#5E6877` | 正文 / 次要 / 不可用 |
| danger | `#E5484D` | 未通过、超时、墨快用完 |
| water | `#5FC4D8` | 水、接雨、浮 |
| part | `#E9E9E4` | 车的零件（哑光白） |

## 字体（`assets/fonts`，`tools/assets/fonts.js` 生成子集）

- **title**：得意黑 Smiley Sans Oblique（内部名 CCC Display）。标题、主按钮、logo、章。单一字重，不要加粗。
- **body**：思源黑体 Noto Sans SC，字重固定 500（内部名 CCC Text）。正文、说明、次按钮。
- **mono**：Barlow Semi Condensed SemiBold（内部名 CCC Mono），只有 ASCII 和几个符号。数字、单位、尺寸标注、HUD。
- 许可证都是 SIL OFL 1.1（`OFL-*.txt`）。得意黑保留了字体名，子集改了内部名，不再叫 Smiley / 得意黑。
- 新加了界面文字要重跑 `node tools/make-assets.js fonts`，子集才有这些字。

## 规矩

- 圆角最大 6；描边 1 像素发丝线；图标 1.5 像素线性（24 格，`ui.ICONS`）。
- 主按钮只用安全黄 + 黑字；一屏最多一个主按钮。
- 不用 `ctx.filter`、`shadowBlur`、`Path2D`（小游戏真机不稳）；投影用错开一点的暗色字代替。
- 体积：`assets/ui` + `assets/fonts` 不超过 800 KB，`node tools/make-assets.js` 会检查。
