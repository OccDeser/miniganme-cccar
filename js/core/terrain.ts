// 地形：把关卡里的一段段地形拼成折线，并记录水池、雨区、道具箱和每段的类型（用于预告）
import type { Feature, FeatureType, Level, Pickup, Pool, Pt, Terrain, Zone } from './types';

const LABEL: Record<Exclude<FeatureType, 'finish'>, string> = { flat: '平路', up: '上坡', down: '下坡', hills: '山丘', steps: '台阶', pit: '坑', water: '水' };

export function buildTerrain(def: Pick<Level, 'segments'>): Terrain {
  const pts: Pt[] = [[-30, 0], [0, 0]];
  const features: Feature[] = [], pools: Pool[] = [], rains: Zone[] = [], pickups: Pickup[] = [];
  let x = 0, y = 0;
  const add = (px: number, py: number) => { pts.push([px, py]); x = px; y = py; };

  for (const s of def.segments) {
    const fx0 = x;
    const type: Exclude<FeatureType, 'finish'> = s.t === 'slope' ? (s.rise >= 0 ? 'up' : 'down') : s.t;   // 坡按升降分成上坡、下坡
    switch (s.t) {
      case 'flat': add(x + s.len, y); break;
      case 'slope': {
        const n = Math.max(2, Math.round(s.len / 2));
        const ox = x, oy = y;
        // 两端稍微圆滑，免得车头直接撞上折角
        for (let i = 1; i <= n; i++) {
          const t = i / n, e = t * t * (3 - 2 * t);
          add(ox + s.len * t, oy + s.rise * (0.15 * e + 0.85 * t));
        }
        break;
      }
      case 'hills': {
        const n = Math.max(8, Math.round(s.len / 0.8));
        const ox = x, oy = y;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          add(ox + s.len * t, oy + s.amp * (1 - Math.cos(t * Math.PI * 2 * s.n)) / 2);
        }
        break;
      }
      case 'steps': {
        for (let i = 0; i < s.n; i++) { add(x + 0.05, y + s.h); add(x + s.w, y); }
        break;
      }
      case 'pit': {
        const wall = s.wall == null ? 0.25 : s.wall;
        const ox = x, oy = y;
        add(ox + wall, oy - s.d); add(ox + s.w - wall, oy - s.d); add(ox + s.w, oy);
        break;
      }
      case 'water': {
        // slope：河岸每深 1 米横向走多少米，越小岸越陡，沉底的车越难爬上来
        const sl = s.slope == null ? 2.8 : s.slope;
        const bank = s.d * sl, ox = x, oy = y;
        add(ox + bank, oy - s.d); add(ox + s.w - bank, oy - s.d); add(ox + s.w, oy);
        const level = oy - 0.15;
        // 水面多边形：沿池底走一圈
        const poly: Pt[] = [[ox + 0.15 * sl, level], [ox + bank, oy - s.d], [ox + s.w - bank, oy - s.d], [ox + s.w - 0.15 * sl, level]];
        pools.push({ x0: ox, x1: ox + s.w, level, bottom: oy - s.d, poly });
        break;
      }
      default: throw new Error('未知地形 ' + (s as { t: string }).t);
    }
    features.push({ x0: fx0, x1: x, type, label: LABEL[type] });
    if (s.rain) rains.push({ x0: fx0, x1: x });
    // 道具箱放在这段地形的中间，悬在地面（或水面）上方（y 在下面地面算好以后再填）
    if (s.pickup) pickups.push({ x: (fx0 + x) / 2, item: s.pickup, taken: false, y: 0 });
  }
  const finishX = x + 4;
  add(x + 40, y);
  features.push({ x0: finishX, x1: finishX + 1, type: 'finish', label: '终点' });

  // 按 x 查地面高度（取同一 x 处最高的那段）
  function groundY(px: number): number {
    let lo = 0, hi = pts.length - 1;
    if (px <= pts[0][0]) return pts[0][1];
    if (px >= pts[hi][0]) return pts[hi][1];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][0] <= px) lo = m; else hi = m; }
    const a = pts[lo], b = pts[hi];
    const t = b[0] === a[0] ? 1 : (px - a[0]) / (b[0] - a[0]);
    return a[1] + (b[1] - a[1]) * t;
  }
  const poolAt = (px: number) => pools.find(p => px > p.x0 && px < p.x1) || null;
  const raining = (px: number) => rains.some(r => px >= r.x0 && px <= r.x1);
  for (const p of pickups) { const pool = poolAt(p.x); p.y = Math.max(groundY(p.x), pool ? pool.level : -1e9) + 1.4; }

  return { points: pts, features, pools, rains, pickups, finishX, groundY, poolAt, raining };
}
