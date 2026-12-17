// 闯关关卡，按章节组织。
// 每关是一串地形段：
//   { t: 'flat', len }                     平路
//   { t: 'slope', len, rise }               坡（rise 为负是下坡）
//   { t: 'hills', len, amp, n }             n 个起伏、高 amp 的山丘
//   { t: 'steps', n, h, w }                 n 级台阶，每级高 h、宽 w
//   { t: 'pit', w, d }                      宽 w、深 d 的坑
//   { t: 'water', w, d, slope? }            宽 w、深 d 的水；slope 为河岸每深 1 米横向几米（默认 2.8）
// 任何一段都可以加 rain: true（下雨）和 pickup: 'swap' | 'ball' | 'skill'（这段中间有个道具箱）。
// 关卡字段：name 关名；tip 开局提示；start 默认的三个字（玩家开局前可以改）；items 开局带的道具；
//   targetTime 两星时间；targetRain 三星需要接到的雨滴数；timeLimit 超时失败；teach 新手引导（'basics' 或 'items'）
const CHAPTERS = [
  {
    name: '第一章 · 字有形',
    desc: '字的形状决定轮子和车身：坡、坑、台阶、雨',
    levels: [
      {
        name: '出发',
        tip: '开局前写好三个字；中途想换字，要用道具',
        teach: 'basics',
        start: { front: '十', rear: '十', body: '一' },
        items: { swap: 1 },
        targetTime: 40, targetRain: 30, timeLimit: 90,
        segments: [
          { t: 'flat', len: 14 },
          { t: 'slope', len: 12, rise: 2.5 },
          { t: 'flat', len: 8, rain: true, pickup: 'ball' },
          { t: 'flat', len: 10, rain: true },
          { t: 'slope', len: 12, rise: -2.5 },
          { t: 'pit', w: 2, d: 0.9 },
          { t: 'flat', len: 8 },
          { t: 'steps', n: 2, h: 0.6, w: 3 },
          { t: 'flat', len: 12 },
        ],
      },
    ],
  },
  {
    name: '第二章 · 过河',
    desc: '封闭的字浮得起来，笔画能划水',
    levels: [
      {
        name: '过河',
        tip: '能兜住空气的字浮得起来；舟、船、浮能在水上划',
        start: { front: '十', rear: '十', body: '一' },
        items: { swap: 1, skill: 1 },
        targetTime: 60, targetRain: 50, timeLimit: 120,
        segments: [
          { t: 'flat', len: 14 },
          { t: 'water', w: 20, d: 2.2 },
          { t: 'flat', len: 10, rain: true, pickup: 'skill' },
          { t: 'hills', len: 16, amp: 1, n: 2, rain: true },
          { t: 'water', w: 24, d: 2.2, rain: true },
          { t: 'flat', len: 12 },
        ],
      },
    ],
  },
  {
    name: '第三章 · 道具',
    desc: '换字、球、技能：深坑和高台阶',
    levels: [
      {
        name: '坑坑洼洼',
        tip: '深坑掉进去就爬不出来：跳、飞，或者套个球',
        start: { front: '十', rear: '十', body: '一' },
        items: { ball: 1, skill: 1 },
        targetTime: 50, targetRain: 40, timeLimit: 120,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'pit', w: 3, d: 1.6 },
          { t: 'flat', len: 6 },
          { t: 'pit', w: 3.2, d: 1.6, rain: true },
          { t: 'flat', len: 8, rain: true, pickup: 'skill' },
          { t: 'hills', len: 14, amp: 0.8, n: 3 },
          { t: 'pit', w: 3.5, d: 1.8 },
          { t: 'flat', len: 12 },
        ],
      },
      {
        name: '爬山',
        tip: '台阶太高：大轮子、稳重，或者棱角多的字',
        start: { front: '十', rear: '十', body: '一' },
        items: { swap: 1, skill: 1 },
        targetTime: 60, targetRain: 40, timeLimit: 140,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'steps', n: 4, h: 0.9, w: 2.8 },
          { t: 'slope', len: 10, rise: 5 },
          { t: 'flat', len: 10, rain: true, pickup: 'ball' },
          { t: 'hills', len: 20, amp: 2.2, n: 2, rain: true },
          { t: 'steps', n: 3, h: 1.1, w: 3 },
          { t: 'slope', len: 16, rise: -6 },
          { t: 'flat', len: 10 },
        ],
      },
    ],
  },
  {
    name: '第四章 · 风雨兼程',
    desc: '什么地形都有，想好带什么字',
    levels: [
      {
        name: '风雨兼程',
        tip: '山、水、坑都有：想好带什么字，道具留给最难的地方',
        start: { front: '十', rear: '十', body: '一' },
        items: { swap: 1, ball: 1, skill: 1 },
        targetTime: 90, targetRain: 80, timeLimit: 180,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'slope', len: 12, rise: 4 },
          { t: 'pit', w: 3, d: 1.6 },
          { t: 'flat', len: 8, rain: true, pickup: 'skill' },
          { t: 'slope', len: 14, rise: -4, rain: true },
          { t: 'water', w: 20, d: 2.2, rain: true },
          { t: 'flat', len: 8 },
          { t: 'steps', n: 3, h: 0.9, w: 2.8 },
          { t: 'hills', len: 20, amp: 1.5, n: 2, rain: true, pickup: 'swap' },
          { t: 'pit', w: 3.2, d: 1.6 },
          { t: 'flat', len: 8 },
          { t: 'water', w: 18, d: 2.2 },
          { t: 'flat', len: 12 },
        ],
      },
    ],
  },
];

// 摊平成一个列表：每关带上 chapter（章节序号）、index（在章节里的序号）和 id（如 1-3）
const LEVELS = [];
CHAPTERS.forEach((c, ci) => c.levels.forEach((lv, li) => {
  lv.chapter = ci; lv.index = li; lv.id = (ci + 1) + '-' + (li + 1);
  LEVELS.push(lv);
}));

module.exports = LEVELS;
module.exports.CHAPTERS = CHAPTERS;
