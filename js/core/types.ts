// 核心数据的类型。这里只有类型，没有运行时代码（用 import type 引入，打包后不留东西）。
// 单位：米、秒、千克；局部坐标 y 向上。
import type { b2Body, b2WheelJoint } from '@box2d/core';
import type { BodyView } from './body-view';
import type { createPhysics } from './physics';
import type { PropDef, PropEvent, PropHandle, PropView } from './props';

// ---------------------------------------------------------------- 几何

/** 点 [x, y]（米，y 向上）。字库原始坐标是 0–1024、y 向下，buildShape 里换算 */
export type Pt = [number, number];
/** 线段 [x0, y0, x1, y1]（米，局部坐标）：一笔拆成的直线段，也是碰撞体 */
export type Seg = [number, number, number, number];

export interface Box { x0: number; y0: number; x1: number; y1: number }

// ---------------------------------------------------------------- 零件和形状

/** 车上的三个部位 */
export type Role = 'rear' | 'body' | 'front';
/** 形状按什么算：轮子还是车身 */
export type ShapeRole = 'wheel' | 'body';

/** 一笔画零件：点列（米，y 向上）。预设零件还带着预设名 */
export interface StrokeSpec { pts: Pt[]; name?: string }
/** 零件说明：字、预设名（'circle'、'box'，见 presets.ts）或一笔画 { pts } */
export type PartSpec = string | StrokeSpec;
/** 三个部位各用什么 */
export type Setup = Record<Role, PartSpec>;

/** 形状的网格：0 空、1 实心（笔画）、2 封闭（被笔画围住，水进不去）、3 凹槽（开口朝上，能盛水） */
export type CellKind = 0 | 1 | 2 | 3;

/** 非空的格子（轮子不含凹槽格），x、y 是格子中心（局部坐标） */
export interface Cells { x: Float32Array; y: Float32Array; kind: Uint8Array; n: number }
/** 整张网格：数车里的水（粒子在不在凹槽格里）。kind 按 j * nx + i 存 */
export interface Grid { x0: number; y0: number; nx: number; ny: number; kind: Uint8Array }

/** 一个字或一笔画变成的物理形状（shape.ts 的 finish() 造出来） */
export interface Shape {
  char: string | null;        // 字；一笔画是 null
  role: ShapeRole;
  th: number;                 // 笔画半宽
  strokes: Pt[][];            // 笔画（局部坐标），画面用
  segs: Seg[];                // 碰撞体
  bbox: Box;                  // 外接框，含笔画半宽
  cells: Cells;
  cellArea: number;
  grid: Grid;
  cell: number;               // 格子边长
  cavity: number[];           // 车身端正时的凹槽格序号（cells 里的序号，低到高）
  cavityArea: number;         // 车身端正时的凹槽面积（能盛多少水）
  strokeArea: number;         // 墨盖住的面积（重叠只算一次）
  inkLength: number;          // 笔画总长
  mass: number;               // 零件的质量（千克）
  reach: number;              // 离局部原点（轮子是轮轴）最远的距离，含笔画半宽
  centroid: { x: number; y: number };   // 重心（按笔画长度均匀分布）
  axleY: number;              // 轮轴在局部坐标里的高度
  airArea: number;            // 密封气舱的面积
  // 一笔画才有
  id?: string;                // 缓存键
  points?: Pt[];              // 处理过的点列
  closed?: boolean;           // 首尾接上了（里面是密封气舱）
}

// ---------------------------------------------------------------- 车

/** 一个部位：形状 + 刚体 */
export interface Part {
  role: ShapeRole;
  shape: Shape;
  b: b2Body;                  // 刚体
  body: BodyView;             // 刚体的只读视图（画面层按旧接口读位置、角度）
  scale: number;              // 现在夹具按多大比例装的
  grow: number;               // 新换上的零件从小长大：0–1
  mul: number;                // 变大装置的倍数，逐步趋向 mulTarget
  mulTarget: number;
  joint: b2WheelJoint | null; // 轮子：装在车身上的 WheelJoint
}

/** 正在生效的道具：kind 为 'ball' 或技能名，t 剩余秒数 */
export interface Effect { kind: EffectKind; t: number; total: number }

export interface Car {
  body: Part; front: Part; rear: Part;
  water: number;              // 车身凹槽里的水（面积），只是读数（粒子数 × 每个粒子的面积）
  drops: number;              // 车身凹槽里的水粒子数
  spilled: number;            // 旧的洒水效果接口，一直是 0（洒出来的水就是粒子）
  spillAt: { x: number; y: number } | null;
  flipTime: number;
  resets: number;
  lastProgressX: number; stuckTime: number;
  effect: Effect | null;      // 正在生效的道具
  ball: { body: BodyView; R: number } | null;
  ghost: boolean;             // 在球里（车是干的，入水不算）
  submerged: number;          // 车身泡在活着的池子里：1，不然 0（只是读数）
}

export type Physics = ReturnType<typeof createPhysics>;
/** 雨的旧接口（雨现在是粒子，在 physics 里）：caught() = 车里的水粒子数；drops、splashes 是空的 */
export interface Rain { caught(): number; drops: { x: number; y: number }[]; splashes: { x: number; y: number; t: number }[]; vx: number }

// ---------------------------------------------------------------- 技能和道具

export type SkillKind = 'fly' | 'dash' | 'jump' | 'float' | 'steady' | 'grow';
export type ItemKind = 'swap' | 'ball' | 'skill';
export type EffectKind = 'ball' | SkillKind;
/** 装置：路上捡、开局带，按种类计数，点一下装上（物理做法见 physics.ts）。和技能字共用 SkillKind */
export type GadgetKind = SkillKind;

export interface SkillDef { name: string; time: number; chars: string; desc: string }
export interface ItemDef { name: string; icon: string; desc: string }

// ---------------------------------------------------------------- 关卡和地形

/** 任何一段都可以下雨，中间可以放一个道具箱 */
interface SegBase { rain?: boolean; pickup?: ItemKind | GadgetKind }   // pickup 写装置种类（如 'jump'）就是装置箱
export interface FlatSeg extends SegBase { t: 'flat'; len: number }
export interface SlopeSeg extends SegBase { t: 'slope'; len: number; rise: number }
export interface HillsSeg extends SegBase { t: 'hills'; len: number; amp: number; n: number }
export interface StepsSeg extends SegBase { t: 'steps'; n: number; h: number; w: number }
export interface PitSeg extends SegBase { t: 'pit'; w: number; d: number; wall?: number }
/** 水池。slope：河岸每深 1 米横向几米（默认 2.8）；dock：出口是码头（竖墙），墙头比水面高这么多米，后面的路接在墙头上 */
export interface WaterSeg extends SegBase { t: 'water'; w: number; d: number; slope?: number; exit?: number; shelf?: number; steep?: number; dock?: number }
/** 井：竖直的深坑，上面一般盖着机关的格栅（吊桥的水桶就挂在井里） */
export interface WellSeg extends SegBase { t: 'well'; w: number; d: number }
/** 关卡里的一段地形（格式见 levels.ts 开头） */
export type LevelSegment = FlatSeg | SlopeSeg | HillsSeg | StepsSeg | PitSeg | WaterSeg | WellSeg;

export interface Level {
  name: string;               // 关名
  tip?: string;               // 开局提示
  teach?: 'basics' | 'items'; // 新手引导
  start: Setup;               // 默认的三个字（玩家开局前可以改）
  items?: Partial<Record<ItemKind, number>>;   // 开局带的道具
  gadgets?: Partial<Record<GadgetKind, number>>; // 开局带的装置
  targetTime: number;         // 两星时间
  targetRain?: number;        // 旧字段（三星要接到的雨滴数），现在用 star3 / star3Rule
  star3?: string;             // 第三颗星的要求，给玩家看的字（如“墨 ≤ 12 米”“送 40 滴水”“不用道具”）
  star3Rule?: Star3Rule;      // 第三颗星的判定（session 结算时按它算），和 star3 一一对应
  timeLimit: number;          // 超时失败
  segments: LevelSegment[];
  endless?: boolean;          // 无尽模式、每日挑战
  props?: PropDef[];          // 关卡机关（js/core/props.ts）
  // 摊平成列表时加上
  chapter?: number;           // 章节序号
  index?: number;             // 在章节里的序号
  id?: string;                // 如 1-3
}

/** 第三颗星的判定：写了的几条都要满足（到终点是前提）。
 *  ink：整局画过的墨（开局三笔 + 重画的笔）不超过这么多米；water：到终点时车里至少这么多滴水；
 *  tank：终点水箱（机关 tank）里至少这么多滴；noItems：没用过道具（重画、球、装置）；dry：车身一次也没泡进水里；
 *  noHit：没被摆锤撞到；intact：木板桥没断；noFlip：没翻过车（翻车后自动扶正算翻过） */
export interface Star3Rule { ink?: number; water?: number; tank?: number; noItems?: true; dry?: true; noHit?: true; intact?: true; noFlip?: true }

export interface Chapter { name: string; desc: string; levels: Level[] }

export type FeatureType = 'flat' | 'up' | 'down' | 'hills' | 'steps' | 'pit' | 'water' | 'finish';
/** 每段地形的类型（用于预告） */
export interface Feature { x0: number; x1: number; type: FeatureType; label: string }
/** 水池：level 水面高度，bottom 池底，poly 水面多边形（沿池底走一圈） */
/** 水池。poly：格栅以上的水面多边形（逆时针：左岸水面、左坡脚、右坡脚、右岸水面）；shell：灌水用的池壳多边形（含格栅下的水道）；grate：格栅横条 [x0, y0, x1, y1]（条的上表面） */
export interface Pool { x0: number; x1: number; level: number; bottom: number; poly: Pt[]; shell: Pt[]; grate: [number, number, number, number][] }
export interface Zone { x0: number; x1: number }
/** 道具箱：在这段地形的中间，悬在地面（或水面）上方 */
export interface Pickup { x: number; y: number; item: ItemKind; gadget?: GadgetKind; taken: boolean }   // gadget：装置箱里是哪种装置

export interface Terrain {
  points: Pt[];               // 地面折线
  features: Feature[];
  pools: Pool[];
  rains: Zone[];              // 雨区
  pickups: Pickup[];
  finishX: number;
  groundY(x: number): number; // 按 x 查地面高度（取同一 x 处最高的那段）
  poolAt(x: number): Pool | null;
  raining(x: number): boolean;
}

// ---------------------------------------------------------------- 一局

/** 镜头看到的世界范围，用来只在附近下雨 */
export interface View { x0: number; x1: number; top: number }

/** 给画面层的提示 */
export type SessionEvent =
  | { type: 'changed'; role: Role; ch: PartSpec }
  | { type: 'swap-end' }
  | { type: 'effect'; kind: 'ball' }
  | { type: 'effect'; kind: SkillKind; role?: Role; ch?: PartSpec }   // 装置没有 role、ch
  | { type: 'effect-end'; kind: EffectKind }
  | { type: 'pickup'; item: ItemKind; gadget?: GadgetKind }
  | { type: 'win' }
  | { type: 'lose' }
  | { type: 'prop'; prop: PropEvent };   // 关卡机关的事：gateOpen、bridgeBroke、tankFull ……

export interface Result {
  win: boolean; time: number; rain: number; mass?: number; stars: number;
  star3?: boolean;            // 第三颗星的要求达到了（没到终点也算一下，给工具看）
  ink?: number;               // 整局画过的墨（米）
  tank?: number;              // 终点水箱里的水（滴），没有水箱是 0
  changes: number; kinds: number; itemsUsed: number;
  distance: number; endless: boolean;
}

/** 正在用“换字”：applied 是第一次换上的时间（真实秒数） */
export interface SwapState { role: Role; applied: null | { at: number } }

export type SwapResult = 'closed' | 'invalid' | 'applied' | 'corrected';

export interface Session {
  def: Level;
  levelIndex: number;         // 关卡序号；无尽模式、每日挑战是 -1
  terrain: Terrain;
  phys: Physics;
  rain: Rain;
  setup: Setup;               // 开局的三个字
  parts: Setup;               // 现在的三个字
  items: Record<ItemKind, number>;
  gadgets: Record<GadgetKind, number>;   // 手上的装置，按种类计数
  time: number;               // 游戏时间（慢放时走得慢）
  realTime: number;
  swap: SwapState | null;
  changes: number;
  used: Set<PartSpec>;
  itemsUsed: number;
  ink: number;                // 整局画过的墨（米）：开局三笔 + 每次重画的那一笔
  wet: boolean;               // 车身泡进过水里
  hit: boolean;               // 被摆锤撞到过
  weight(): { kg: number; water: number; cap: number; drops: number };
  fluid(): { pos: Float32Array; count: number; radius: number; vel: Float32Array };
  state: 'play' | 'win' | 'lose';
  result: Result | null;
  events: SessionEvent[];
  effect(): Effect | null;
  busy(): boolean;
  skillRoles(): Role[];       // 车上带技能的部位
  canUse(item: ItemKind): boolean;
  beginSwap(role?: Role): boolean;
  swapRole(role: Role): void;
  swapWrite(ch: PartSpec): SwapResult;
  endSwap(): void;
  swapLeft(): number | null;
  useBall(): boolean;
  useSkill(role: Role): boolean;
  canUseGadget(kind: GadgetKind): boolean;
  useGadget(kind: GadgetKind): boolean;
  update(dt: number, view?: View): void;
  giveUp(): void;
  progress(): number;
  stuck(): boolean;
  propList(): PropHandle[];   // 已经建好的机关（读状态：秤的读数、桥断没断、水箱里多少水……）
}

/** 关卡机关（#19 的 js/core/props.ts 里 createProps 返回的东西）。物理层只用这几样：每步 step(dt)（和 world.Step 同一个 dt，
 *  断关节要用 1/dt）、画面要的 views()、事件队列 events、拆掉 destroy() */
export interface PropsHost { step(dt: number): void; views(): PropView[]; events: PropEvent[]; destroy(): void }
