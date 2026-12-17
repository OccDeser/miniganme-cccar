// 无尽模式和每日挑战：按种子随机拼地形和机关，越往后越难；每隔几段放一个道具箱。
// 每日挑战的种子是日期，同一天所有人跑的是同一条路。
// 用的是闯关里摸清楚了的那些块：坑、台阶、坡、山丘、浅水、跷板（跨 6～7 米的坑）、宽限重的木板桥、摆锤、弱水炮、雨。
// 难度 d 从 0 涨到 2：d ≤ 1（前 600 米）的尺寸是默认的车 circle/box 实测过得去的（坑宽 ≤ 2.4、台阶 ≤ 0.9、浅水深 ≤ 1）；
// 再往后坑到 3 米、台阶到 1.4 米，默认的车迟早过不去，要靠路上捡的道具、或者开局就造一辆更好的车。
// tools/verify.js 扫几个种子：默认的车不用道具开得过 400 米，也一定会在某处停下来（无尽模式要有尽头）。
// 深水、拦网、称重闸门、弹簧板、吊桥这些“挑车”的机关不放：无尽模式开局的车不能换，放了就是死路。
import { mulberry32 } from './rng';
import type { FlatSeg, Level, LevelSegment } from './types';
import type { PropDef } from './props';

const LENGTH = 3000;   // 生成这么长；正常玩不到头

function segLen(s: LevelSegment): number {
  if (s.t === 'flat' || s.t === 'slope' || s.t === 'hills') return s.len;
  if (s.t === 'steps') return s.n * s.w;
  return s.w;
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const PICKUPS = ['ball', 'swap', 'jump', 'dash', 'float', 'grow'] as const;

function makeCourse(seed: number, name: string): Level {
  const rnd = mulberry32(seed);
  const segs: LevelSegment[] = [{ t: 'flat', len: 16 }];
  const props: PropDef[] = [];
  let x = 16, obstacles = 0, last = '';
  while (x < LENGTH) {
    const d = Math.min(2, x / 600);    // 难度 0–2：600 米时到默认的车的极限，1200 米后封顶
    const add = (s: LevelSegment) => { segs.push(s); x += segLen(s); };
    let kind = '';
    for (let tries = 0; tries < 4 && (!kind || kind === last); tries++) {
      const r = rnd();
      kind = r < 0.13 ? 'slope' : r < 0.26 ? 'hills' : r < 0.42 ? 'pit' : r < 0.55 ? 'steps' : r < 0.67 ? 'ford'
        : r < 0.75 ? 'seesaw' : r < 0.83 ? 'plank' : r < 0.91 ? 'pendulum' : 'cannon';
    }
    last = kind;
    const rain = rnd() < 0.2 + Math.min(1, d) * 0.25;
    if (kind === 'slope') add({ t: 'slope', len: r1(10 + rnd() * 8), rise: r1((rnd() < 0.55 ? 1 : -1) * (1 + d * 2.5)), rain });
    else if (kind === 'hills') add({ t: 'hills', len: r1(14 + rnd() * 10), amp: r1(0.3 + d * 0.7), n: 1 + Math.floor(rnd() * 3), rain });
    else if (kind === 'pit') add({ t: 'pit', w: r1(1.6 + d * 0.6 + rnd() * 0.2), d: r1(1 + d * 0.6) });
    else if (kind === 'steps') add({ t: 'steps', n: 1 + Math.floor(rnd() * 3), h: r1(0.4 + d * 0.5), w: r1(3 + rnd()) });
    else if (kind === 'ford') add({ t: 'water', w: r1(8 + rnd() * 6), d: r1(0.6 + d * 0.4), rain });
    else if (kind === 'seesaw') {
      const w = r1(6 + rnd()), dd = 2;
      props.push({ type: 'seesaw', x: x + w / 2, y: dd + 0.9, len: w + 0.6 });
      add({ t: 'pit', w, d: dd });
    } else if (kind === 'plank') {
      // 桥面和路面平齐（默认低半米：车下到桥上会冲一下，桥中间下沉，重车开到对岸前爬不出来）；限重 8：预设的空车都过得去，接满雨的重车会压断
      props.push({ type: 'plankbridge', x, span: 5, limit: 8, y: 0 });
      add({ t: 'pit', w: 5, d: 3, wall: 0 });
    } else if (kind === 'pendulum') {
      props.push({ type: 'pendulum', x: x + 8 });
      add({ t: 'flat', len: 16, rain });
    } else {
      props.push({ type: 'cannon', x: x + 16, y: 2.6, angle: 3.26, rate: 20 });
      add({ t: 'flat', len: 18, rain });
    }
    obstacles++;
    // 地形之间留一段平路，越往后越短；每三段放一个道具箱
    const flat: FlatSeg = { t: 'flat', len: r1(5 + Math.max(0, 1 - d) * 6 + rnd() * 4) };
    if (rain && rnd() < 0.5) flat.rain = true;
    if (obstacles % 3 === 0) {
      flat.pickup = PICKUPS[Math.floor(rnd() * PICKUPS.length)];
      flat.len = Math.max(flat.len, 6);
    }
    add(flat);
  }
  return {
    name, endless: true,
    tip: '能跑多远跑多远：卡住 10 秒就结束',
    start: { rear: 'circle', body: 'box', front: 'circle' },
    items: { swap: 1, ball: 1 },
    targetTime: 0, timeLimit: Infinity,
    segments: segs, props,
  };
}

// 今天的日期数字，如 20261217
export function today(now?: number | Date): number {
  const d = now ? new Date(now) : new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

export const ENDLESS_STUCK_END = 10;
export const makeEndless = (seed: number): Level => makeCourse(seed, '无尽之路');
export const makeDaily = (day: number): Level => makeCourse(day * 7 + 13, '每日挑战 · ' + String(day).slice(4, 6) + '月' + String(day).slice(6) + '日');
