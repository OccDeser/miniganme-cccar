// 物理胶片：进一段指定的路，每隔一段时间截车附近的画面，拼成一张图，用来“看”物理对不对。
// 光看数字（用时、过没过关）看不出车在水里是浮是沉、接的水是不是平的，改物理一定要拍胶片看。
//   node tools/film.js [场景名 ...] [--out 目录]      不写场景名就全拍，默认输出到 shots/film/
// 每张图下面标着：时间、车身位置、接到的水量、速度。最后打印各场景的平均水平速度。
const fs = require('fs');
const path = require('path');
const { harness, preload } = require('./ui-test.js');
const { createCanvas } = require('@napi-rs/canvas');

const POOL = [{ t: 'flat', len: 8 }, { t: 'water', w: 22, d: 1.8 }, { t: 'flat', len: 20 }];
const RAIN = [{ t: 'flat', len: 6 }, { t: 'flat', len: 30, rain: true }, { t: 'slope', len: 8, rise: 2 }, { t: 'slope', len: 8, rise: -3 }, { t: 'flat', len: 20 }];
const FLAT = [{ t: 'flat', len: 60 }];
const STEEP = [{ t: 'flat', len: 6 }, { t: 'slope', len: 6, rise: 1.5 }, { t: 'flat', len: 30 }];
const DEEP_RAIN = [{ t: 'flat', len: 8 }, { t: 'water', w: 44, d: 4, rain: true }, { t: 'flat', len: 20 }];
const car = (rear, body, front) => ({ rear, body, front });

// 场景：路、三个字（后轮 车身 前轮）、从第几秒开始拍、每隔几秒一张、拍几张
// fill：一开始往车身凹槽里倒满几成水；brake：第几秒把轮子锁死（急刹，看水往前涌、洒出去）
const SCENES = {
  'rain-shan': { segs: RAIN, picks: car('十', '山', '十'), start: 2, every: 0.7, frames: 18 },
  'rain-hui': { segs: RAIN, picks: car('十', '凹', '十'), start: 2, every: 0.7, frames: 18 },
  'water-kou-shi': { segs: POOL, picks: car('十', '口', '十'), start: 1.5, every: 0.8, frames: 18 },
  'water-kou-kou': { segs: POOL, picks: car('口', '口', '口'), start: 1.5, every: 0.8, frames: 18 },
  'water-kou-mi': { segs: POOL, picks: car('米', '口', '米'), start: 1.5, every: 0.8, frames: 18 },
  'water-hui-mi': { segs: POOL, picks: car('米', '回', '米'), start: 1.5, every: 0.8, frames: 18 },
  'water-shi-shi': { segs: POOL, picks: car('十', '十', '十'), start: 1.5, every: 0.8, frames: 18 },
  'water-yi-mi': { segs: POOL, picks: car('米', '一', '米'), start: 1.5, every: 0.8, frames: 18 },
  'water-shan-mi': { segs: POOL, picks: car('米', '山', '米'), start: 1.5, every: 0.8, frames: 18 },
  'slosh-brake': { segs: FLAT, picks: car('米', '心', '米'), fill: 0.75, brake: 2.6, start: 1.6, every: 0.2, frames: 24 },
  'spill-slope': { segs: STEEP, picks: car('米', '心', '米'), fill: 0.9, start: 0.8, every: 0.25, frames: 18 },
  'flood-cao': { segs: DEEP_RAIN, picks: car('米', '艹', '米'), start: 2.5, every: 0.5, frames: 24 },
};

function film(name, sc, out) {
  const T = harness({ H: 812, dpr: 1, out });
  T.toScene('title', 2000);
  const L0 = require('../js/core/levels.js')[0];
  for (const k of Object.keys(L0)) if (!['chapter', 'index', 'id'].includes(k)) delete L0[k];
  Object.assign(L0, { name: 'film', tip: '', start: sc.picks, items: {}, targetTime: 99, targetRain: 99, timeLimit: 300, segments: sc.segs });
  T.G.go('play', { level: 0, picks: sc.picks }, { fade: false });
  T.step(5);
  const ph = () => T.S().session.phys;
  if (sc.fill) ph().addWater(ph().capacity() * sc.fill);
  // 一帧一帧走，到点就踩刹车
  let braked = false;
  const run = n => {
    for (let i = 0; i < n; i++) {
      if (sc.brake != null && !braked && T.S().session.time >= sc.brake) {
        braked = true;
        for (const w of [ph().car.front, ph().car.rear]) { w.joint.setMotorSpeed(0); w.joint.setMaxMotorTorque(60); }
      }
      T.step(1);
    }
  };
  const cw = 230, ch = 170, cols = 6, rows = Math.ceil(sc.frames / cols);
  const sheet = createCanvas(cw * cols, (ch + 18) * rows);
  const sx = sheet.getContext('2d');
  sx.fillStyle = '#fff'; sx.fillRect(0, 0, sheet.width, sheet.height);
  const screen = T.G.ctx.canvas, s = () => T.S().session;
  run(Math.round(sc.start * 60));
  const x0 = s().phys.car.body.body.getPosition().x, t0 = s().time;
  for (let i = 0; i < sc.frames; i++) {
    const r = T.S().L.world, cx = r.x + r.w * 0.32, cy = r.y + r.h * 0.62;
    const col = i % cols, row = Math.floor(i / cols);
    sx.drawImage(screen, cx - cw / 2, cy - ch * 0.6, cw, ch, col * cw, row * (ch + 18), cw, ch);
    const c = s().phys.car, p = c.body.body.getPosition(), v = c.body.body.getLinearVelocity();
    sx.fillStyle = '#000'; sx.font = '12px sans-serif';
    sx.fillText('t' + s().time.toFixed(1) + ' x' + p.x.toFixed(1) + ' y' + p.y.toFixed(2) + ' v' + v.x.toFixed(1) + ' 水' + c.water.toFixed(2), col * cw + 4, row * (ch + 18) + ch + 13);
    if (s().result) break;
    run(Math.round(sc.every * 60));
  }
  const f = path.join(out, name + '.png');
  fs.writeFileSync(f, sheet.toBuffer('image/png'));
  const dx = s().phys.car.body.body.getPosition().x - x0, dt = s().time - t0;
  console.log(name.padEnd(16) + ' 平均速度 ' + (dx / dt).toFixed(2) + ' 米/秒  → ' + f);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args.splice(oi, 2)[1] : path.join('shots', 'film');
  fs.mkdirSync(out, { recursive: true });
  const names = args.length ? args : Object.keys(SCENES);
  // 先把素材图解码好，胶片里才有世界美术（天空、地面、水池……），不然是朴素的纯色
  preload().then(() => {
    for (const n of names) {
      if (!SCENES[n]) { console.error('没有这个场景：' + n + '，可选：' + Object.keys(SCENES).join(' ')); process.exitCode = 1; continue; }
      film(n, SCENES[n], out);
    }
  }).catch(e => { console.error(e.stack || e); process.exit(1); });
}

module.exports = { film, SCENES };
