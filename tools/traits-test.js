// 备车界面的浮沉估算（traits.ts 的 floatOf）和引擎对得上：每辆预设车放进 5 米深的水箱（同 calib-test.js），
// 引擎说浮的，估算要说「浮」或「半浮」（半浮 = 凹槽空着时浮）；引擎说沉底或悬在水里的，估算要说「沉」。
//   npx tsx tools/traits-test.js          断言下面 CARS 里的车（失败时退出码 1）
//   ALL=1 npx tsx tools/traits-test.js    所有轮子 × 所有车身（121 辆，几分钟），只统计吻合率，列出对不上的
// 估算的参数（WATER_GAP、FLOAT_LIFT、CAVITY_LIFT）就是用 ALL=1 的水箱结果拟合的，见 config.ts。
// 现在 ALL=1 是 101/121 吻合；对不上的主要是悬在水里的（可压缩的粒子水里密度刚好的车会停在半深处）、
// 开口的船和浅盘（掉进水箱时被溅进来的水灌满），和小轮子、齿轮配横梁这几辆在浮沉边上的。
const { WHEELS, BODIES } = require('../js/core/presets.js');
const { partShape } = require('../js/core/shape.js');
const { floatOf } = require('../js/core/traits.js');
const { tank } = require('./calib-test.js');

const CARS = [];
for (const w of ['circle', 'paddle', 'cross', 'big']) for (const b of ['box', 'bar', 'cup', 'hull']) CARS.push(`${w}/${b}/${w}`);
CARS.push('star/bar/star', 'hook/bar/hook', 'star/box/star', 'small/box/small');

function check(spec) {
  const [rear, body, front] = spec.split('/');
  const est = floatOf(partShape(body, 'body'), partShape(front, 'wheel'));
  const r = tank(spec);
  const ok = (est !== '沉') === (r.cls === '浮');
  return { spec, est, eng: r.cls, ok, text: `${spec.padEnd(22)} 估算 ${est.padEnd(2)} 引擎 ${r.cls.padEnd(2)}（${r.mass.toFixed(2)}kg，露出水面 ${r.exposed.toFixed(2)}m）` };
}

function main() {
  const all = !!process.env.ALL;
  const cars = all ? Object.keys(WHEELS).flatMap(w => Object.keys(BODIES).map(b => `${w}/${b}/${w}`)) : CARS;
  let bad = 0;
  for (const spec of cars) {
    const c = check(spec);
    console.log((c.ok ? '  ✓ ' : '  ✗ ') + c.text);
    if (!c.ok) bad++;
  }
  console.log(`吻合 ${cars.length - bad}/${cars.length}（${(100 * (cars.length - bad) / cars.length).toFixed(1)}%）`);
  if (!all && bad) process.exitCode = 1;
}

if (require.main === module) main();
