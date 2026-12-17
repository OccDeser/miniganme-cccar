// 技能字（装置）和道具。
// 字形决定车怎么跑（轮子、车身、浮力、接雨），这一点不变；
// 另外有一部分字带一种装置，要用“技能”道具才能启动。一个字只有一种装置，当轮子还是车身都一样。
// 装置全是物理引擎里的东西（physics.ts），不加任何力：
//   fly    喷射：车尾的压力舱往外喷水，靠反冲往前（原来的“飞行”没有引擎里的做法，改成了它）
//   dash   加力：轮子马达转得更快、扭矩更大
//   jump   弹簧腿：棱柱关节把脚板往地上一蹬
//   float  气囊：车身顶上多一个封闭的形状，泡进水里就托着车
//   steady 配重块：车身底下一块很重的夹具
//   grow   变大：两个轮子的夹具放大重建
import type { ItemDef, ItemKind, PartSpec, SkillDef, SkillKind } from './types';

export const SKILLS: Record<SkillKind, SkillDef> = {
  fly:    { name: '喷射', time: 3,   chars: '飞翔羽鸟鹰燕翼鹏鹤雁蝶翅', desc: '车尾喷水，靠反冲往前冲' },
  dash:   { name: '加力', time: 3,   chars: '速快疾奔驰冲飙闪迅箭射', desc: '马达转得更快、更有劲' },
  jump:   { name: '弹跳', time: 0.8, chars: '跳跃蹦弹腾升蛙兔',       desc: '弹簧腿往地上一蹬，高高跳起' },
  float:  { name: '气囊', time: 6,   chars: '浮舟船漂游泳帆艇筏渡鱼', desc: '车顶多一个气囊，下水不沉' },
  steady: { name: '配重', time: 5,   chars: '稳重定铁钢固压石锚坚', desc: '车底挂一块配重，压得稳' },
  grow:   { name: '变大', time: 5,   chars: '大巨胖长高壮宽',        desc: '两个轮子一起变大' },
};
export const ORDER: SkillKind[] = ['fly', 'dash', 'jump', 'float', 'steady', 'grow'];
// 每类开头的两个字在技能字表里直接给出，其余的字要玩家自己试出来（写过就记进字帖）
export const SHOWN = 2;

const byChar = new Map<string, SkillKind>();
for (const k of ORDER) for (const c of SKILLS[k].chars) byChar.set(c, k);

// 道具
export const ITEMS: Record<ItemKind, ItemDef> = {
  swap:  { name: '换字', icon: '换', desc: '选一个部位，写字换掉它' },
  ball:  { name: '球',   icon: '球', desc: '套上一个球，滚过一切' },
  skill: { name: '技能', icon: '技', desc: '激活车上一个字的技能' },
};
export const ITEM_ORDER: ItemKind[] = ['swap', 'ball', 'skill'];

// 字带的技能；不是技能字（或者是一笔画）返回 null
export const skillOf = (ch: PartSpec | null | undefined): SkillKind | null => (typeof ch === 'string' && byChar.get(ch)) || null;
