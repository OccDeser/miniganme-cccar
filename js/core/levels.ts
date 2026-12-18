// 闯关关卡：四章，每章六关（#1、#7）。设计说明、每关的解法和陷阱见 docs/level-design.md，
// 验证（每关的录制解法、陷阱车、常用车矩阵）是 npx tsx tools/verify.js，改了任何一关都要重跑。
//
// 地形段（x 从 0 开始一段接一段往右排）：
//   { t: 'flat', len }                     平路
//   { t: 'slope', len, rise }               坡（rise 为负是下坡）
//   { t: 'hills', len, amp, n }             n 个起伏、高 amp 的山丘
//   { t: 'steps', n, h, w }                 n 级台阶，每级高 h、宽 w
//   { t: 'pit', w, d, wall? }               宽 w、深 d 的坑；wall 坑壁的水平宽度（默认 0.25，0 是竖直的）
//   { t: 'well', w, d }                     竖直的井（吊桥的水桶、埋在地下的水箱放在井里）
//   { t: 'water', w, d, slope?, exit?, shelf?, steep? }
//                                           宽 w、深 d 的水池；slope 河岸每深 1 米横向几米（默认 2.8，越小岸越陡）；exit 出口岸（默认同 slope）；
//                                           shelf、steep：出口岸分两段，池底往上先按 steep 陡着上到离岸顶 shelf 米，再按 exit 缓着上岸
// 任何一段都可以加 rain: true（这段下雨）和 pickup（这段中间有个道具箱：'swap' 'ball' 或装置名 'jump' 等）。
// 关卡字段：name 关名；tip 开局提示；teach 新手引导；start 默认的车（三个预设零件名，js/core/presets.ts）；
//   items 开局带的道具（swap 重画、ball 球）；gadgets 开局带的装置（fly 喷射、dash 加力、jump 弹跳、float 气囊、steady 配重、grow 变大）；
//   targetTime 两星时间；star3 第三颗星的要求（给玩家看的字），star3Rule 它的判定（types.ts Star3Rule，session 结算时算）；
//   timeLimit 超时失败；props 机关（js/core/props.ts，x 是绝对位置，用 at() 从地形段算出来）。
//
// 摸出来的规律（真车：预设零件拼的车，tools/sim.js 复查）：
//   坑 宽 2.2 深 1.5 几乎都过；宽 2.8 深 2 只有大圆轮、圆轮 + 轻车身、十字轮 + 横杆过得去；宽 3.4 谁也过不去（球能滚过 4 米）
//   台阶 高 1.2：圆轮 + 横杆（太轻、车身低）和方轮上不去；高 1.4：十字、桨轮、大圆轮 + 船身上不去；
//   高 1.6：大圆轮 + 方箱、小圆轮 + 横梁 9 秒上去，星轮、弯桨扒 15～17 秒，齿轮、圆轮 + 水槽 35 秒以上，圆轮 + 方箱、方轮上不去
//   深水（深 3 以上）：只有桨轮、弯桨配封闭车身（会浮又会划）过得去；圆轮浮着但划不动，沉底的车爬不上对岸的坡
//   浅水（深 0.6）：都过得去，圆轮、大圆轮车身不沾水，桨轮、齿轮溅得车身湿
//   接雨：上面开口的车身（水槽、水桶、船身）接得到，30 米的雨区水槽接 40～50 滴（一滴 0.0456 千克）
//
// 导出的是关卡列表本身（数组，上面挂着 CHAPTERS），游戏层的 JS 直接 require 它当数组用，所以用 export =
import type { Chapter, Level, LevelSegment, Setup } from './types';
import type { PropDef } from './props';

/** 默认的车：后轮 / 车身 / 前轮（只写两个就是前后轮一样） */
const car = (spec: string): Setup => { const [rear, body, front] = spec.split('/'); return { rear, body, front: front || rear }; };

const segLen = (s: LevelSegment) => s.t === 'flat' || s.t === 'slope' || s.t === 'hills' ? s.len : s.t === 'steps' ? s.n * s.w : s.w;
/** 每段地形的起点 x */
function at(segs: LevelSegment[]): number[] {
  const xs: number[] = [];
  let x = 0;
  for (const s of segs) { xs.push(x); x += segLen(s); }
  return xs;
}
/** 关卡：segments 和用起点算机关位置的函数一起给 */
function L(def: Omit<Level, 'props'>, props?: (x: number[]) => PropDef[]): Level {
  return props ? Object.assign(def, { props: props(at(def.segments)) }) : def;
}

const CHAPTERS: Chapter[] = [
  {
    name: '第一章 · 基础测试',
    desc: '轮子、车身、重量各管什么：坑、台阶、跷板、推箱、第一场雨',
    levels: [
      L({
        name: '起步',
        tip: '车自己往前开，开到终点就过。三个零件用的墨越少，评价越高',
        teach: 'basics',
        start: car('circle/box'), items: {},
        targetTime: 17, star3: '墨 ≤ 12 米', star3Rule: { ink: 12 }, timeLimit: 40,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'hills', len: 16, amp: 0.5, n: 2 },
          { t: 'flat', len: 6 },
          { t: 'slope', len: 10, rise: 1.5 },
          { t: 'flat', len: 8 },
          { t: 'slope', len: 10, rise: -1.5 },
          { t: 'flat', len: 10 },
        ],
      }),
      L({
        name: '过坑',
        tip: '第二个坑宽 3 米：只有大轮子跨得过去。跨不过就在坑前用球，球能滚过 4 米宽的坑',
        teach: 'items',
        start: car('circle/box'), items: { ball: 1 },
        targetTime: 11, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 40,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'pit', w: 2.2, d: 1.5 },
          { t: 'flat', len: 12 },
          { t: 'pit', w: 3, d: 2 },
          { t: 'flat', len: 16 },
        ],
      }),
      L({
        name: '台阶',
        tip: '一级 1.6 米的高台。轮子够大才搭得上台边，很轻的车也扒得上去；上不去就在台前用球',
        start: car('circle/box'), items: { ball: 1 },
        targetTime: 12, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 45,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'steps', n: 1, h: 1.6, w: 6 },
          { t: 'flat', len: 14 },
        ],
      }),
      L({
        name: '跷板',
        tip: '跷板压下去就是桥。哪辆车都过得去，比的是谁用墨最省',
        start: car('circle/box'), items: {},
        targetTime: 13, star3: '墨 ≤ 11 米', star3Rule: { ink: 11 }, timeLimit: 40,
        segments: [
          { t: 'flat', len: 10 },
          { t: 'pit', w: 7, d: 2 },
          { t: 'flat', len: 8 },
          { t: 'pit', w: 7, d: 2.4 },
          { t: 'flat', len: 14 },
        ],
      }, x => [
        { type: 'seesaw', x: x[1] + 3.5, y: 2.9, len: 7.6 },
        { type: 'seesaw', x: x[3] + 3.5, y: 3.3, len: 7.6 },
      ]),
      L({
        name: '推箱',
        tip: '铁箱把路堵住了，推进前面的坑里就是桥。车太轻、或者轮子带辐条，顶着箱子会翘起车头翻过去',
        start: car('circle/box'), items: {},
        targetTime: 11, star3: '不翻车', star3Rule: { noFlip: true }, timeLimit: 45,
        segments: [
          { t: 'flat', len: 17 },
          { t: 'pit', w: 3, d: 1.8 },
          { t: 'flat', len: 20 },
        ],
      }, () => [
        // 摩擦小：轮子顶着箱子的面爬不上去，只能推（摩擦 0.3 时轮子顺着箱面往上爬，哪辆车都翻）
        { type: 'crate', x: 13, w: 1.6, h: 1.8, material: 'steel', density: 1.4, friction: 0.12 },
      ]),
      L({
        name: '初雨',
        tip: '前面是喷淋区。车身开口朝上就能接水，带着水到终点',
        start: car('circle/box'), items: {},
        targetTime: 12, star3: '带 20 滴水到终点', star3Rule: { water: 20 }, timeLimit: 40,
        segments: [
          { t: 'flat', len: 10 },
          { t: 'flat', len: 24, rain: true },
          { t: 'hills', len: 14, amp: 0.4, n: 2, rain: true },
          { t: 'flat', len: 12 },
        ],
      }),
    ],
  },
  {
    name: '第二章 · 涉水测试',
    desc: '浮还是沉、划不划得动：浅滩、深水、拦网、浮桥、雨里过河、喷射',
    levels: [
      L({
        name: '浅滩',
        tip: '两段浅水。车身泡进水里就算湿了：轮子大、溅水少的车能干着过去',
        start: car('paddle/box'), items: {},
        targetTime: 13, star3: '车身不沾水', star3Rule: { dry: true }, timeLimit: 45,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'water', w: 8, d: 0.68 },
          { t: 'flat', len: 8 },
          { t: 'water', w: 9, d: 0.68 },
          { t: 'flat', len: 12 },
        ],
      }),
      L({
        name: '深水',
        tip: '水深 3 米多。要浮得起来（封闭的车身），还要划得动（桨轮）；沉下去的车爬不上对岸。圆轮划不动水，可以重画一个轮子',
        start: car('circle/box'), items: { swap: 1 },
        targetTime: 50, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 90,
        segments: [
          { t: 'flat', len: 12 },
          // 出口岸：池底往上先是 45° 的陡坎（1.4 米高），沉底的车爬不上去；再往上是 14° 的缓坡，浮着的车轮子直接搭上缓坡，不会翘头翻过去
          { t: 'water', w: 18, d: 3.2, slope: 2, exit: 4, shelf: 1.8, steep: 1 },
          { t: 'flat', len: 14 },
        ],
      }),
      L({
        name: '拦网',
        tip: '浮在水面上的车会被拦网挡住，得沉到水底从网下面钻过去——网下面只剩一米多高',
        start: car('paddle/hull'), items: {},
        targetTime: 18, star3: '墨 ≤ 15 米', star3Rule: { ink: 15 }, timeLimit: 60,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'water', w: 16, d: 2.5, slope: 3 },
          { t: 'flat', len: 14 },
        ],
      }, x => [
        // #21 池子灌得更满（水面高了 0.1 多，浮木原来挂在桩的下限上，现在高了 0.3），circle/bar 在浮木上翻了车、扶正到池底以后，
        // 从网下面钻过去（网深 0.4 时 9 局 6 局）。网深 0.5：网下 1.69 米（原来 1.56），小轮车照样钻得过
        { type: 'boom', x: x[1] + 8, skirt: 0.5 },
      ]),
      L({
        name: '浮桥',
        tip: '浮桥只托得住轻车。太重的车把浮箱压进水里，车身泡水，多半还会掉下去',
        start: car('big/boat'), items: {},
        targetTime: 10, star3: '车身不沾水', star3Rule: { dry: true }, timeLimit: 45,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'water', w: 14, d: 3, slope: 0.8 },
          { t: 'flat', len: 14 },
        ],
      }, x => [
        { type: 'pontoon', x: x[1], span: 14, thick: 0.12 },
      ]),
      L({
        name: '雨渡',
        tip: '先淋雨，再过深水。开口的车身接满了水就浮不起来',
        start: car('paddle/cup'), gadgets: { float: 1 },
        targetTime: 46, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 75,
        segments: [
          { t: 'flat', len: 8 },
          { t: 'flat', len: 20, rain: true },
          { t: 'flat', len: 4 },
          // 出口岸缓一点（18°）：桨轮车浮着搭上 26° 的岸，常常翘头往后翻
          { t: 'water', w: 18, d: 3.2, slope: 2, exit: 3 },
          { t: 'flat', len: 14 },
        ],
      }),
      L({
        name: '喷射',
        tip: '船身浮得很好，可圆轮在水里划不动。喷射装置往后喷水，靠反冲往前推',
        start: car('big/boat'), gadgets: { fly: 2 },
        targetTime: 37, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 70,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'water', w: 16, d: 3, slope: 2, exit: 3 },   // 出口岸 18°（同 2-5）
          { t: 'flat', len: 14 },
        ],
      }),
    ],
  },
  {
    name: '第三章 · 障碍测试',
    desc: '机关只认物理：称重闸门、限重木桥、水炮、弹簧板、摆锤、升降台',
    levels: [
      L({
        name: '称重',
        tip: '闸门要 5.4 千克才开，比哪辆预设的空车都重。雨水也算重量',
        start: car('circle/box'), gadgets: { steady: 1 },
        targetTime: 23, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 50,
        segments: [
          { t: 'flat', len: 8 },
          { t: 'flat', len: 50, rain: true },
          { t: 'flat', len: 26 },
        ],
      }, x => [
        { type: 'weighbridge', x: x[2] + 6, need: 5.4 },
      ]),
      L({
        name: '断桥',
        tip: '木板桥限重 3.5 千克，开得越猛、颠得越狠，桥越容易断',
        start: car('circle/box'), items: {},
        targetTime: 12, star3: '墨 ≤ 12 米', star3Rule: { ink: 12 }, timeLimit: 40,
        segments: [
          { t: 'flat', len: 14 },
          { t: 'pit', w: 5, d: 4, wall: 0 },
          { t: 'flat', len: 10 },
          { t: 'pit', w: 5, d: 4, wall: 0 },
          { t: 'flat', len: 14 },
        ],
      }, x => [
        { type: 'plankbridge', x: x[1], span: 5, limit: 3.5 },
        { type: 'plankbridge', x: x[3], span: 5, limit: 3.5 },
      ]),
      L({
        name: '水炮',
        tip: '水炮迎面喷过来，身后是刚跨过的坑。顶不住水柱的车会被推回坑里：要冲得快、压得住',
        start: car('paddle/box'), items: {},
        targetTime: 14, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 45,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'pit', w: 2.2, d: 1.6 },
          { t: 'flat', len: 30 },
        ],
      }, x => [
        { type: 'cannon', x: x[2] + 15.8, y: 2.6, angle: 3.26 },
      ]),
      L({
        name: '弹射',
        tip: '弹簧板要两个轮子一起压上去才弹。坑宽 6 米：太轻飞过头，太重飞不远',
        start: car('star/slab'), items: {},
        targetTime: 10, star3: '墨 ≤ 14 米', star3Rule: { ink: 14 }, timeLimit: 40,
        segments: [
          { t: 'flat', len: 15 },
          { t: 'pit', w: 6, d: 3, wall: 0 },
          { t: 'flat', len: 20 },
        ],
      }, x => [
        { type: 'springpad', x: x[1] - 2.5 },
      ]),
      L({
        name: '摆锤',
        tip: '摆锤来回扫，路中间还有口井。被撞一下会退回去，躲开它看车速',
        start: car('circle/box'), gadgets: { dash: 1 },
        targetTime: 11, star3: '没被摆锤撞到', star3Rule: { noHit: true }, timeLimit: 40,
        segments: [
          { t: 'flat', len: 14 },
          { t: 'well', w: 1.4, d: 3 },
          { t: 'flat', len: 30 },
        ],
      }, x => [
        { type: 'pendulum', x: x[2] + 3.1 },
      ]),
      L({
        name: '升降',
        tip: '2.6 米的高台只能坐升降台上去。车顶着墙等，台子会把车托上去',
        start: car('paddle/box'), gadgets: { jump: 1 },
        targetTime: 12, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 45,
        segments: [
          { t: 'flat', len: 16 },
          { t: 'steps', n: 1, h: 2.6, w: 22 },
        ],
      }, x => [
        { type: 'elevator', x: x[1] - 1.65 },
      ]),
    ],
  },
  {
    name: '第四章 · 全天候测试',
    desc: '雨水是重量，也是麻烦：先重后轻、雨后爬坡、雨后弹射、雨水放吊桥、雨里钻网、结业',
    levels: [
      L({
        name: '先重后轻',
        tip: '称重闸门要 5.4 千克，过了闸门是限重 3.5 千克的木板桥。配重块只挂 5 秒',
        start: car('circle/cup'), gadgets: { steady: 1 },
        targetTime: 20, star3: '墨 ≤ 12 米', star3Rule: { ink: 12 }, timeLimit: 50,
        segments: [
          { t: 'flat', len: 8 },
          { t: 'flat', len: 20, rain: true },
          { t: 'flat', len: 20 },
          { t: 'flat', len: 4 },
          { t: 'pit', w: 5, d: 4, wall: 0 },
          { t: 'flat', len: 14 },
        ],
      }, x => [
        { type: 'weighbridge', x: x[2] + 4, need: 5.4 },
        { type: 'plankbridge', x: x[4], span: 5, limit: 3.5 },
      ]),
      L({
        name: '雨坡',
        tip: '雨后是一段 35° 的陡坡。车一仰，浅的车身里的水就往后泼出去',
        start: car('circle/cup'), items: {},
        targetTime: 18, star3: '带 25 滴水到终点', star3Rule: { water: 25 }, timeLimit: 50,
        segments: [
          { t: 'flat', len: 8 },
          { t: 'flat', len: 34, rain: true },
          { t: 'slope', len: 10, rise: 7 },
          { t: 'flat', len: 14 },
        ],
      }),
      L({
        name: '雨后弹射',
        tip: '先过喷淋区，再上弹簧板飞过 6 米的坑。车里装着水，飞出去就不是原来那辆车了',
        start: car('circle/cup'), items: { swap: 1 },
        targetTime: 16, star3: '不用道具', star3Rule: { noItems: true }, timeLimit: 50,
        segments: [
          { t: 'flat', len: 8 },
          { t: 'flat', len: 24, rain: true },
          { t: 'flat', len: 12 },
          { t: 'pit', w: 6, d: 3, wall: 0 },
          { t: 'flat', len: 16 },
        ],
      }, x => [
        { type: 'springpad', x: x[3] - 2.5 },
      ]),
      L({
        name: '吊桥',
        tip: '吊桥收着。雨下进河里吊着的水桶，桶够重桥才放下来——冲得太快就掉进河里',
        start: car('circle/box'), items: {},
        targetTime: 20, star3: '墨 ≤ 20 米', star3Rule: { ink: 20 }, timeLimit: 60,
        segments: [
          { t: 'flat', len: 10 },
          { t: 'flat', len: 16 },
          { t: 'hills', len: 16, amp: 0.6, n: 2 },
          { t: 'flat', len: 13 },
          { t: 'pit', w: 6, d: 5, wall: 0, rain: true },
          { t: 'flat', len: 14 },
        ],
      }, x => [
        // 水桶吊在河里（不要格栅：辐条轮会卡在格栅缝里），桶上的雨不看镜头一直下（session.ts）。
        // 桶里 1.8 千克水要 8.7～10.4 秒，桥什么时候放下只看开局后过了多久：圆轮车 8～9 秒就到河边，掉下去；小圆轮、星轮、桨轮 12 秒以后才到。
        // 桶原来宽 1.8：#21 雨落到河底、岸上就删掉（不再弹来弹去）以后，桶里的雨少了一成多（种子 13：9 秒时 37 滴，原来 46 滴），
        // 桥晚放半秒，small/bar 先到河边、前轮探出去挡住了正放下来的桥（30 局 4 局卡住）。加宽到 2.0，放桥的时刻和原来差不多（原来 9.1～10.6 秒）
        { type: 'drawbridge', x: x[4], bucketX: 1.4, bucket: [2.0, 2.6], need: 1.8, grate: false },
      ]),
      L({
        name: '雨中拦网',
        tip: '雨水能让车沉下去，可车身一高就钻不过拦网。到终点时车里还要剩点水',
        start: car('small/cup'), items: { swap: 1 },
        targetTime: 23, star3: '带 8 滴水到终点', star3Rule: { water: 8 }, timeLimit: 60,
        segments: [
          { t: 'flat', len: 8 },
          { t: 'flat', len: 24, rain: true },
          { t: 'flat', len: 6 },
          { t: 'water', w: 16, d: 2.5, slope: 3 },
          { t: 'flat', len: 14 },
        ],
      }, x => [
        { type: 'boom', x: x[3] + 8, skirt: 0.4 },   // #21 水灌得更满以后，网深 0.3 时 paddle/hull 9 局过了 1 局、small/tray 10 局卡了 1 局；0.4 网下 1.84 米（原来 1.79）
      ]),
      L({
        name: '全天候',
        tip: '拦网、限重桥、宽坑、最后一场雨。到终点时车里要有水',
        start: car('paddle/hull'), items: { swap: 1, ball: 1 },
        targetTime: 34, star3: '带 20 滴水到终点', star3Rule: { water: 20 }, timeLimit: 100,
        segments: [
          { t: 'flat', len: 12 },
          { t: 'water', w: 16, d: 2.5, slope: 3 },
          { t: 'flat', len: 10 },
          { t: 'pit', w: 5, d: 4, wall: 0 },
          { t: 'flat', len: 12 },
          { t: 'pit', w: 3, d: 2 },
          { t: 'flat', len: 6 },
          { t: 'flat', len: 24, rain: true },
          { t: 'flat', len: 10 },
        ],
      }, x => [
        { type: 'boom', x: x[1] + 8, skirt: 0.25 },  // #21 水灌得更满以后，网深 0.3 时 small/slab 开头多 2 米那局在网下卡了 10 秒；0.25 网下 1.97 米（原来 1.57）
        { type: 'plankbridge', x: x[3], span: 5, limit: 3.5 },
      ]),
    ],
  },
];

// 摊平成一个列表：每关带上 chapter（章节序号）、index（在章节里的序号）和 id（如 1-3）
const LEVELS: Level[] = [];
CHAPTERS.forEach((c, ci) => c.levels.forEach((lv, li) => {
  lv.chapter = ci; lv.index = li; lv.id = (ci + 1) + '-' + (li + 1);
  LEVELS.push(lv);
}));

export = Object.assign(LEVELS, { CHAPTERS });
