// 地形：把关卡里的一段段地形拼成折线，并记录水池、雨区、道具箱和每段的类型（用于预告）
import type { Feature, FeatureType, GadgetKind, ItemKind, Level, Pickup, Pool, Pt, Terrain, Zone } from './types';
import { SKILLS } from './skills';
import C = require('./config');

const LABEL: Record<Exclude<FeatureType, 'finish'>, string> = { flat: '平路', up: '上坡', down: '下坡', hills: '山丘', steps: '台阶', pit: '坑', water: '水' };

export function buildTerrain(def: Pick<Level, 'segments'>): Terrain {
  const pts: Pt[] = [[-30, 0], [0, 0]];
  const features: Feature[] = [], pools: Pool[] = [], rains: Zone[] = [], pickups: Pickup[] = [];
  let x = 0, y = 0;
  const add = (px: number, py: number) => { pts.push([px, py]); x = px; y = py; };

  for (const s of def.segments) {
    const fx0 = x;
    const type: Exclude<FeatureType, 'finish'> = s.t === 'slope' ? (s.rise >= 0 ? 'up' : 'down') : s.t === 'well' ? 'pit' : s.t;   // 坡按升降分成上坡、下坡；井画成坑
    let label = LABEL[type];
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
        // 每级正好宽 w（台阶面从这级的起点量）：关卡、无尽模式按 n × w 算机关的位置
        for (let i = 0; i < s.n; i++) { const sx = x; add(sx + 0.05, y + s.h); add(sx + s.w, y); }
        break;
      }
      case 'pit': {
        const wall = s.wall == null ? 0.25 : s.wall;
        const ox = x, oy = y;
        add(ox + wall, oy - s.d); add(ox + s.w - wall, oy - s.d); add(ox + s.w, oy);
        break;
      }
      case 'well': {
        // 竖直的井壁（差 1 厘米，免得折线有两个点 x 一样）
        const ox = x, oy = y;
        add(ox + 0.01, oy - s.d); add(ox + s.w - 0.01, oy - s.d); add(ox + s.w, oy);
        label = '井';
        break;
      }
      case 'water': {
        // slope：河岸每深 1 米横向走多少米，越小岸越陡，沉底的车越难爬上来；exit：出口那边的岸（默认和 slope 一样）。
        // shelf：出口岸分两段——池底往上先按 steep（默认 slope）陡着上去，到离岸顶 shelf 米的地方再按 exit 缓着上岸（默认整段都按 exit）。
        // 沉在池底的车先得爬陡的那段（水里车轻，抓不住地，爬不上去）；浮在水面的车轮子够不着陡的那段，直接搭上缓的那段（不会翘头翻过去）
        const sl = s.slope == null ? 2.8 : s.slope, sl2 = s.exit == null ? sl : s.exit;
        const sh = s.shelf == null ? s.d : Math.min(s.d, s.shelf), st = s.steep == null ? sl : s.steep;
        const bank = s.d * sl, bank2 = (s.d - sh) * st + sh * sl2, ox = x, oy = y;
        const level = oy - 0.15;
        // 车开的是一层格栅（岸坡 + 池底），格栅底下还有 GRATE_GAP 米高的水道，真正的池壳在水道下面。
        // 二维里车轮压在实心池底上会把水封住：车前的水被推成一堵墙（像活塞），轮子底下也没有往上的水压（被“吸”在池底）。
        // 有了水道，水能从车底下流过去
        const g = C.GRATE_GAP, drop = g * Math.hypot(sl, 1) / sl, drop2 = g * Math.hypot(sl2, 1) / sl2, dropS = g * Math.hypot(st, 1) / Math.max(st, 0.05);   // 岸坡上垂直方向要让出的高度
        const bx = Math.min(ox + s.w / 2 - 0.5, ox + (s.d + g - drop) * sl);         // 池壳的坡脚
        // 出口那边的坡脚：两岸一样就对称（分两段的出口岸，池壳在转折处也跟着折一下）
        const bx2 = sl2 === sl && sh === s.d ? ox + s.w - (bx - ox)
          : Math.max(bx + 0.5, sh === s.d ? ox + s.w - (s.d + g - drop2) * sl2 : ox + s.w - bank2 + (dropS - g) * st);
        // 码头：出口是一堵竖墙，墙头比水面高 dock 米。只有浮在水面上的车爬得上去，沉在池底的车被墙挡住
        const dock = s.dock, top = dock != null ? level + dock : oy;
        if (dock != null) { add(ox, oy - drop); add(bx, oy - s.d - g); add(ox + s.w - 0.01, oy - s.d - g); add(ox + s.w, top); label = '码头'; }
        else { add(ox, oy - drop); add(bx, oy - s.d - g); add(bx2, oy - s.d - g); add(ox + s.w, oy - drop2); add(ox + s.w, oy); }
        // 格栅：沿 岸顶 → 坡脚 → 池底 → 坡脚（→ 转折）→ 岸顶 每隔一段放一根短横条（码头那边池底一直铺到墙根）
        const exitPath: Pt[] = sh < s.d ? [[ox + s.w - sh * sl2, oy - sh], [ox + s.w, oy]] : [[ox + s.w, oy]];
        const path: Pt[] = dock != null ? [[ox, oy], [ox + bank, oy - s.d], [ox + s.w - 0.3, oy - s.d], [ox + s.w - 0.25, oy - s.d]]
          : [[ox, oy], [ox + bank, oy - s.d], [ox + s.w - bank2, oy - s.d], ...exitPath];
        const grate: [number, number, number, number][] = [];
        const last = path.length - 2;
        const lens = path.slice(0, -1).map((p, i) => Math.hypot(path[i + 1][0] - p[0], path[i + 1][1] - p[1]));
        const at = (t: number): Pt => { for (let i = 0; i <= last; i++) { if (t <= lens[i] || i === last) { const u = Math.min(1, t / lens[i]); return [path[i][0] + (path[i + 1][0] - path[i][0]) * u, path[i][1] + (path[i + 1][1] - path[i][1]) * u]; } t -= lens[i]; } return path[last + 1]; };
        const total = lens.reduce((a, b) => a + b, 0), pitch = C.GRATE_BAR + C.GRATE_SLOT;
        const n = Math.max(1, Math.round((total - C.GRATE_BAR) / pitch)), step = (total - C.GRATE_BAR) / n;   // 两头各一根，正好压在岸顶
        for (let i = 0; i <= n; i++) { const a = at(i * step), b = at(i * step + C.GRATE_BAR); grate.push([a[0], a[1], b[0], b[1]]); }
        // 水面多边形（格栅以上，画面、镜头用）和灌水用的池壳多边形（含水道）
        const poly: Pt[] = dock != null ? [[ox + 0.15 * sl, level], [ox + bank, oy - s.d], [ox + s.w, oy - s.d], [ox + s.w, level]]
          : [[ox + 0.15 * sl, level], [ox + bank, oy - s.d], [ox + s.w - bank2, oy - s.d], ...(sh < s.d ? [exitPath[0]] : []), [ox + s.w - 0.15 * sl2, level]];
        const shell: Pt[] = dock != null ? [[ox, level], [ox, oy - drop], [bx, oy - s.d - g], [ox + s.w, oy - s.d - g], [ox + s.w, level]]
          : [[ox, level], [ox, oy - drop], [bx, oy - s.d - g], [bx2, oy - s.d - g], ...(sh < s.d ? [[exitPath[0][0], exitPath[0][1] - Math.max(dropS, drop2)] as Pt] : []), [ox + s.w, oy - drop2], [ox + s.w, level]];
        pools.push({ x0: ox, x1: ox + s.w, level, bottom: oy - s.d, poly, shell, grate });
        break;
      }
      default: throw new Error('未知地形 ' + (s as { t: string }).t);
    }
    features.push({ x0: fx0, x1: x, type, label });
    if (s.rain) rains.push({ x0: fx0, x1: x });
    // 道具箱放在这段地形的中间，悬在地面（或水面）上方（y 在下面地面算好以后再填）
    if (s.pickup) {
      const gadget = s.pickup in SKILLS ? (s.pickup as GadgetKind) : undefined;
      pickups.push({ x: (fx0 + x) / 2, item: gadget ? 'skill' : (s.pickup as ItemKind), gadget, taken: false, y: 0 });
    }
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
