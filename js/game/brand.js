// 游戏名和宣传语只写在这里：标题页、加载页、logo、分享文案、图标和分享图（tools/assets/ 生成时读这个文件）都从这里取。
// 改名：改 name，再跑 node tools/make-assets.js fonts ui（字体子集要有新名字的字；分享图、推广图重新合成）。
// logo 在游戏里用代码画（ui.js 的 logo()），直接跟着 name 变。
module.exports = {
  name: '字行车',                       // 暂定名，谐音“自行车”
  en: 'PROVING GROUND',                 // logo 速度线右边的小号英文
  tagline: '一笔造车',                  // 跟在英文后面的宣传语
  slogan: '画三笔，造一辆车',
  version: '0.2.0',
  // 分享文案：{chars} 开局的三个零件，{dist} 距离，{time} 用时，{level} 关卡，{date} 每日挑战的日期
  share: {
    default: '画三笔，造一辆车，看谁跑得远',
    level: '我用「{chars}」造的车过了 {level}，你能画出更快的吗？',
    endless: '我用「{chars}」造的车跑了 {dist} 米，你画什么能超过我？',
    daily: '{date}每日挑战：我用「{chars}」跑了 {dist} 米，同一条路，你来试试？',
  },
};
