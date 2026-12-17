// 所有可调的数值都在这里。单位：米、秒、千克（二维，“面积”代替体积）。
module.exports = {
  // 字形
  WHEEL_RADIUS: 0.8,        // 轮子：最远笔画到轴心的距离
  WHEEL_HALF_THICK: 0.075,  // 轮子笔画半宽
  BODY_SIZE: 2.4,           // 车身：字的长边
  BODY_HALF_THICK: 0.085,   // 车身笔画半宽
  MAX_SEGMENTS: 48,         // 每个字最多拆成多少段碰撞体
  WHEEL_CELL: 0.1,          // 浮力网格大小
  BODY_CELL: 0.12,
  CAP_ANGLES: [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75], // 预算凹槽容量的倾角

  // 车
  AXLE_X: 1.15,             // 前后轴离车身中心的水平距离
  WHEEL_MASS: 0.8,
  BODY_MASS: 1.6,
  MOTOR_SPEED: 8,           // 轮子转速（弧度/秒）
  MOTOR_TORQUE: 20,
  GROUND_FRICTION: 0.9,
  WHEEL_FRICTION: 1.0,
  BODY_FRICTION: 0.4,
  GROW_TIME: 0.3,           // 换上新字时从小长到原大的时间，防止卡进地里

  // 防翻车：倾斜超过阈值才轻推一把，重心高的车仍然更容易翻
  TILT_ASSIST_FROM: 0.7,    // 弧度，约 40°
  TILT_ASSIST_GAIN: 60,
  TILT_ASSIST_DAMP: 6,
  FLIP_RESET_AFTER: 2.5,    // 四脚朝天超过这么多秒，自动扶正
  STUCK_HINT_AFTER: 4,      // 这么久几乎没前进，提示玩家用道具

  // 水
  WATER_DENSITY: 2.0,       // 每平方米排开的水能托起的质量（封闭的字能浮起来，笔画少的字会沉）
  WATER_DRAG: 3.0,          // 浸没格子的阻力
  MUD_FRICTION: 0.15,       // 水底是烂泥，沉下去的车轮打滑
  MUD_DEPTH: 0.25,          // 轮子最低点离池底这么近，就算陷进淤泥
  MUD_DRAG: 7,              // 淤泥的拖拽（每秒衰减比例）：沉底的车很慢，浮起来的车不受影响
  PADDLE: 0.55,             // 轮子笔画在水里的划水力度
  PADDLE_MAX: 14,

  // 雨
  RAIN_RATE: 9,             // 每米宽每秒落多少滴
  RAIN_SPEED: 13,
  DROP_VOLUME: 0.004,       // 每滴雨的“面积”
  RAIN_WEIGHT: 1.0,         // 盛住的雨水每平方米多重

  // 道具 · 换字：写字时游戏变慢；换上后一小段时间内点候选字纠正，不再扣道具
  SWAP_SLOWMO: 0.25,
  SWAP_CORRECT: 2.5,        // 真实秒数

  // 道具 · 球：车被套进一个球里，球自己往前滚，车像仓鼠一样吊在里面
  BALL_TIME: 6,
  BALL_RADIUS: 2.4,
  BALL_MASS: 0.8,
  BALL_SPEED: 7,            // 目标滚动速度（米/秒）
  BALL_TORQUE: 160,         // 驱动球的最大扭矩
  BALL_FRICTION: 1.2,
  BALL_WATER_PUSH: 14,      // 浮在水上时往前推的力

  // 道具 · 技能（每种技能的持续时间在 skills.js）
  FLY_HEIGHT: 2.6,          // 飞行：离地高度
  FLY_SPEED: 8,
  DASH_ACCEL: 7,            // 冲刺：额外的向前加速度
  DASH_MAX: 13,             // 冲刺：超过这个速度不再加速
  DASH_MOTOR: 2.2,          // 冲刺：轮子转速和扭矩倍数
  JUMP_VY: 10,              // 弹跳：起跳速度
  JUMP_VX: 3,
  FLOAT_BUOY: 3,            // 浮舟：浮力倍数
  FLOAT_ACCEL: 6,           // 浮舟：在水里往前划的加速度
  FLOAT_SPEED: 7,
  STEADY_DOWN: 1.0,         // 稳重：额外下压力（倍重力）
  STEADY_MOTOR: 2.5,        // 稳重：扭矩倍数
  STEADY_FRICTION: 1.8,     // 稳重：轮子摩擦
  GROW_MUL: 1.7,            // 变大：轮子放大倍数
  GROW_TORQUE: 1.6,         // 变大：扭矩再乘这个数（在放大倍数之上）

  PHYSICS_DT: 1 / 60,
};
