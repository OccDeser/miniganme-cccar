// 水粒子的标记：所有地方（水池、雨、机关的水炮水箱、喷射装置）建粒子都用这个。
// 带 fixtureContactFilter：粒子跟形状接触前先问世界的 contact filter（physics.ts 里的 WaterFilter）。
// 球的实心外壳靠它不碰水，别的形状照常碰
import { b2ContactFilter } from '@box2d/core';
import { b2ParticleFlag } from '@box2d/particles/dist/particles/src';

export const WATER = b2ParticleFlag.b2_waterParticle | b2ParticleFlag.b2_fixtureContactFilterParticle;

// @box2d/particles 给默认的 contact filter 补粒子方法时补错了名字（补成了 SayGoodbye…），
// 没设过 filter 的世界（比如机关测试自己建的）一碰到带上面标记的粒子就报错。补上默认的：都碰
Object.assign(b2ContactFilter.prototype, {
  ShouldCollideFixtureParticle: () => true,
  ShouldCollideParticleParticle: () => true,
});
