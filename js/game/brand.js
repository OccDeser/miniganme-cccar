// 游戏名和宣传语只写在这里：标题页、加载页、分享文案、图标和分享图（tools/assets/ 生成时读这个文件）都从这里取。
// 改名：改 name，再跑 node tools/make-assets.js 重新生成 logo 和分享图。
module.exports = {
  name: '字行车',                       // 暂定名，谐音“自行车”
  accent: 2,                            // 名字里第几个字（从 0 数）用朱红色
  seal: '以字造车',                     // logo 旁边那方印章上的字（1–4 个）
  slogan: '写一个字，造一辆车',
  // 分享文案：{chars} 开局三个字，{dist} 距离，{time} 用时，{level} 关卡，{date} 每日挑战的日期
  share: {
    default: '写一个字，造一辆车，看谁跑得远',
    level: '我用「{chars}」造的车过了 {level}，你能写出更快的吗？',
    endless: '我用「{chars}」造的车跑了 {dist} 米，你写什么字能超过我？',
    daily: '{date}每日挑战：我用「{chars}」跑了 {dist} 米，同一条路，你来试试？',
  },
};
