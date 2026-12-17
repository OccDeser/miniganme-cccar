// 车上的道具效果（world-view.js 的 drawSkill、drawBall）在真游戏里的样子：用 ui-test 的假 wx 跑测试关，
// 开局两秒后直接打开一个效果，截比赛画面里车附近的一块，拼成一张图。
//   node tools/material-skills.js [输出目录]        默认 shots/material
// 输出 skills.png：冲刺、飞行、弹跳、稳重、变大、浮舟（开到水里再打开）、套球
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const { harness, preload, useTestLevel } = require('./ui-test.js');

const out = process.argv[2] || path.join('shots', 'material');
fs.mkdirSync(out, { recursive: true });
const KINDS = ['dash', 'fly', 'jump', 'steady', 'grow', 'float', 'ball'];
// 截取的区域（设备像素，375×812 的屏、dpr 2）：比赛画面车附近
const CROP = { x: 0, y: 380, w: 750, h: 520 };

async function main() {
  await preload();
  const tmp = path.join(out, 'skills-tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const files = [];
  for (const kind of KINDS) {
    const T = harness({ H: 812, out: tmp });
    useTestLevel();
    // 浮舟只在泡水时有效果：第一关换成一段水
    if (kind === 'float') require('../js/core/levels.js')[0].segments = [{ t: 'flat', len: 6 }, { t: 'water', w: 22, d: 1.6 }, { t: 'flat', len: 30 }];
    T.toScene('title', 2000); T.step(10);
    T.tap(T.L().start, '闯关'); T.toScene('levels');
    T.tap(T.L().lv0, '第一关'); T.toScene('setup');
    T.tap(T.L().go, '出发'); T.toScene('play');
    const phys = T.S().session.phys;
    if (kind === 'float') { T.until(() => phys.car.submerged > 0.3, 900); phys.useEffect(kind); T.step(90); }
    else { T.step(120); phys.useEffect(kind); T.step(kind === 'jump' ? 6 : 25); }
    if (!phys.car.effect || phys.car.effect.kind !== kind) throw new Error('效果没打开：' + kind);
    files.push([kind, T.shot('skill-' + kind)]);
  }
  const cols = 2, rows = Math.ceil(files.length / cols);
  const c = createCanvas(CROP.w * cols, CROP.h * rows), g = c.getContext('2d');
  g.fillStyle = '#20242C'; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < files.length; i++) {
    const im = await loadImage(fs.readFileSync(files[i][1]));
    const x = (i % cols) * CROP.w, y = Math.floor(i / cols) * CROP.h;
    g.drawImage(im, CROP.x, CROP.y, CROP.w, CROP.h, x, y, CROP.w, CROP.h);
    g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, 90, 34);
    g.fillStyle = '#fff'; g.font = '22px sans-serif'; g.fillText(files[i][0], x + 10, y + 25);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  const f = path.join(out, 'skills.png');
  fs.writeFileSync(f, c.toBuffer('image/png'));
  console.log('  ' + path.resolve(f));
}

main().catch(e => { console.error(e); process.exit(1); });
