// 无尽模式和每日挑战：按种子随机拼地形，越往后越难；每隔几段放一个道具箱。
// 每日挑战的种子是日期，同一天所有人跑的是同一条路。
import { mulberry32 } from './rng';
import type { FlatSeg, Level, LevelSegment } from './types';

const LENGTH = 3000;   // 生成这么长；正常玩不到头

function segLen(s: LevelSegment): number {
  if (s.t === 'flat' || s.t === 'slope' || s.t === 'hills') return s.len;
  if (s.t === 'steps') return s.n * s.w;
  return s.w;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function makeCourse(seed: number, name: string): Level {
  const rnd = mulberry32(seed);
  const segs: LevelSegment[] = [{ t: 'flat', len: 16 }];
  let dist = 16, obstacles = 0, lastType = '';
  while (dist < LENGTH) {
    const d = Math.min(1, dist / 1200);   // 难度 0–1，1200 米后封顶
    let s!: LevelSegment, r = rnd();
    // 同一种地形不连着出现
    for (let tries = 0; tries < 3; tries++) {
      if (r < 0.17) s = { t: 'slope', len: r1(10 + rnd() * 8), rise: r1((rnd() < 0.55 ? 1 : -1) * (1.5 + d * 3.5)) };
      else if (r < 0.34) s = { t: 'hills', len: r1(14 + rnd() * 10), amp: r1(0.6 + d * 1.7), n: 1 + Math.floor(rnd() * 3) };
      else if (r < 0.52) s = { t: 'pit', w: r1(1.8 + d * 1.6 + rnd() * 0.4), d: r1(0.8 + d * 0.9) };
      else if (r < 0.68) s = { t: 'steps', n: 2 + Math.floor(rnd() * 3), h: r1(0.4 + d * 0.55), w: r1(2.6 + rnd()) };
      else if (r < 0.86) s = { t: 'water', w: r1(12 + d * 12 + rnd() * 6), d: r1(1.8 + d * 0.8) };
      else s = { t: 'hills', len: r1(10 + rnd() * 6), amp: r1(0.3 + d * 0.5), n: 3 + Math.floor(rnd() * 3) };
      if (s.t !== lastType) break;
      r = rnd();
    }
    lastType = s.t;
    if (rnd() < 0.3 + d * 0.25) s.rain = true;
    segs.push(s);
    dist += segLen(s);
    obstacles++;
    // 地形之间留一段平路，越往后越短；每三段放一个道具箱
    const flat: FlatSeg = { t: 'flat', len: r1(4 + (1 - d) * 6 + rnd() * 4) };
    if (s.rain && rnd() < 0.5) flat.rain = true;
    if (obstacles % 3 === 0) {
      const q = rnd();
      flat.pickup = q < 0.36 ? 'swap' : q < 0.66 ? 'ball' : 'skill';
      flat.len = Math.max(flat.len, 6);
    }
    segs.push(flat);
    dist += flat.len;
  }
  return {
    name, endless: true,
    tip: '能跑多远跑多远：卡住 10 秒就结束',
    start: { front: '十', rear: '十', body: '口' },
    items: { swap: 1, ball: 1, skill: 1 },
    targetTime: 0, targetRain: 0, timeLimit: Infinity,
    segments: segs,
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
