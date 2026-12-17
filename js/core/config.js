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
  STUCK_HINT_AFTER: 5,      // 这么久几乎没前进，提示玩家换字

  // 水
  WATER_DENSITY: 1.15,      // 每平方米排开的水能托起的质量
  WATER_DRAG: 3.0,          // 浸没格子的阻力
  MUD_FRICTION: 0.15,       // 水底是烂泥，沉下去的车轮打滑
  PADDLE: 0.55,             // 轮子笔画在水里的划水力度
  PADDLE_MAX: 14,

  // 雨
  RAIN_RATE: 9,             // 每米宽每秒落多少滴
  RAIN_SPEED: 13,
  DROP_VOLUME: 0.004,       // 每滴雨的“面积”
  RAIN_WEIGHT: 1.0,         // 盛住的雨水每平方米多重

  // 规则
  CHANGE_COOLDOWN: 3,       // 每换一次部位，冷却 3 秒
  CORRECT_WINDOW: 2,        // 换上后这么多秒内点候选字纠正，不再计冷却
  PHYSICS_DT: 1 / 60,
};
