// 装置和道具。
// 装置路上捡（装置箱）或开局带，按种类计数，点一下装上，用掉一个。
// 装置全是物理引擎里的东西（physics.ts），不加任何力：
//   fly    喷射：车尾的压力舱往外喷水，靠反冲往前
//   dash   加力：轮子马达转得更快、扭矩更大
//   jump   弹簧腿：棱柱关节把脚板往地上一蹬
//   float  气囊：车身顶上多一个封闭的形状，泡进水里就托着车
//   steady 配重块：车身底下一块很重的夹具
//   grow   变大：两个轮子的夹具放大重建
import type { ItemDef, PickupKind, SkillDef, SkillKind } from './types';

export const SKILLS: Record<SkillKind, SkillDef> = {
  fly:    { name: '喷射', time: 3,   desc: '车尾喷水，靠反冲往前冲' },
  dash:   { name: '加力', time: 3,   desc: '马达转得更快、更有劲' },
  jump:   { name: '弹跳', time: 0.8, desc: '弹簧腿往地上一蹬，高高跳起' },
  float:  { name: '气囊', time: 6,   desc: '车顶多一个气囊，下水不沉' },
  steady: { name: '配重', time: 5,   desc: '车底挂一块配重，压得稳' },
  grow:   { name: '变大', time: 5,   desc: '两个轮子一起变大' },
};
export const ORDER: SkillKind[] = ['fly', 'dash', 'jump', 'float', 'steady', 'grow'];

// 道具箱：重画、球，'skill' 是装置箱（里面是哪种装置见 Pickup.gadget）。icon 是箱子贴图没载入时画在箱子上的字
export const ITEMS: Record<PickupKind, ItemDef> = {
  swap:  { name: '重画', icon: '换', desc: '选一个部位，重画一笔换掉它' },
  ball:  { name: '球',   icon: '球', desc: '套上一个球，滚过一切' },
  skill: { name: '装置', icon: '技', desc: '装在车上用一次' },
};
