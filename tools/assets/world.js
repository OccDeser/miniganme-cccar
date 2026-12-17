// 比赛世界的贴图：试车场。全游戏一套画风（docs/art-direction.md），四个主题靠光和测试区设施区分：
//   c1 黎明 · 基础测试区   c2 阴天 · 涉水测试池   c3 黄昏 · 障碍测试区   c4 夜间泛光灯 + 人工暴雨 · 全天候测试场
// 原图是 codex 画的（提示词在 tools/assets/world-src/prompts.js），放在 .cache/world-src/，不进仓库；
// 这里把它们抠底、拆开、接成无缝条带、按主题调色、加灯的光晕、缩到合适的分辨率、压缩。
// 简单的几何件（围栏、喷淋龙门架、池底沉积物、水面光纹、粒子）直接画。
// 跑：node tools/make-assets.js world。产物和清单（world.json、list.js）都在 assets/world/，不要手改。
// 预算：assets/world 不超过 1400 KB（以后放分包）。
const fs = require('fs');
const path = require('path');
const I = require('./world-src/img.js');
const { SRC } = require('./world-src/prompts.js');

const BUDGET_KB = 1400;
const SRC_DIR = path.join(__dirname, '..', '..', '.cache', 'world-src');
const THEME_KEYS = ['c1', 'c2', 'c3', 'c4'];
const PPM = 37.5;   // 逻辑像素每米（375 宽的屏，k0 = 屏宽 / 10）

// ---------------- 分辨率和尺寸（逻辑像素） ----------------
// res：贴图像素 / 逻辑像素。远的、糊的存得低一点，近的存得高一点；世界里的东西按 ppm（贴图像素每米）换算
const RES = { sky: 1.25, mid: 1.25, near: 1.5, fence: 2, concrete: 2, props: 2, crate: 2, gate: 1.5, truss: 2, fx: 2 };
const SKY_H = 440;                   // 天空（连远山）画多高
const MID = { w: 960, h: 118 };      // 中景条带
// 近景的物体：逻辑像素高
const NEAR_H = { tower: 200, flood: 232, sock: 84, boxes: 46, hut: 38, cabin: 34 };
// 中景的物体：逻辑像素高（越远越小、越淡）
const MID_H = { hangar: 34, hangar2: 27, flood: 96, flood2: 62, boxes: 20, hut: 17, cabin: 15 };
// 道具、装饰：米
const PROP_M = { cone: 0.7, barrier: 0.8, barricade: 1.0, sign: 1.7, tires: 0.75, drums: 0.9, board: 1.35, wade: 1.8 };
const GATE_W = 5.6;   // 起点、终点龙门宽（米）
const CRATE_M = 1.2;  // 道具箱边长（米）

// ---------------- 主题 ----------------
// 运行时的颜色都在这里（地面明暗、远处场坪、水、雨、标注）；skyTop、haze 从天空图里取
const THEMES = {
  c1: {
    name: '黎明 · 基础测试区', chapters: [0], seed: 11,
    apron: ['#323c4d', '#161b24'],
    ground: { shade: [[0, 'rgba(150,172,210,0.08)'], [0.3, 'rgba(18,26,44,0.22)'], [1, 'rgba(6,9,18,0.72)']], rim: 'rgba(226,234,248,0.92)', top: 'rgba(196,206,224,0.30)', mark: 'rgba(238,240,236,0.5)', back: 'rgba(8,12,22,0.5)' },
    water: { top: 'rgba(96,170,194,0.6)', bottom: 'rgba(12,46,66,0.9)', line: 'rgba(230,246,252,0.95)', glint: 'rgba(255,214,170,0.6)', foam: 'rgba(214,236,244,0.62)' },
    fence: 0.92, rain: 'rgba(214,228,244,0.5)', splash: 'rgba(230,240,250,0.8)', dim: 'rgba(255,255,255,0.92)',
    near: [['tower', 1], ['flood', 2], ['sock', 1], ['boxes', 1.4], ['hut', 1], ['cabin', 1], ['', 1.6]],
    deco: [['cone', 3], ['barricade', 1.5], ['tires', 1.5], ['drums', 1], ['sign', 1]], density: 0.32,
    grade: { mul: [0.8, 0.84, 0.96], mix: [60, 76, 108], mixAmt: 0.1, keep: 0.86 },
    glow: null,
  },
  c2: {
    name: '阴天 · 涉水测试池', chapters: [1], seed: 23,
    apron: ['#454b53', '#1f2328'],
    ground: { shade: [[0, 'rgba(200,206,212,0.06)'], [0.3, 'rgba(30,34,40,0.2)'], [1, 'rgba(10,12,16,0.66)']], rim: 'rgba(232,236,240,0.85)', top: 'rgba(210,214,220,0.26)', mark: 'rgba(240,240,236,0.45)', back: 'rgba(12,14,18,0.45)' },
    water: { top: 'rgba(104,160,160,0.6)', bottom: 'rgba(16,46,50,0.9)', line: 'rgba(238,246,246,0.94)', glint: 'rgba(240,246,248,0.55)', foam: 'rgba(222,234,234,0.62)' },
    fence: 0.86, rain: 'rgba(220,228,236,0.5)', splash: 'rgba(236,242,246,0.8)', dim: 'rgba(255,255,255,0.92)',
    near: [['tower', 0.8], ['flood', 1.5], ['sock', 1], ['boxes', 1.5], ['hut', 1.2], ['cabin', 1.2], ['', 1.6]],
    deco: [['wade', 2], ['barrier', 2.5], ['cone', 2], ['drums', 1]], density: 0.3,
    grade: { mul: [0.9, 0.92, 0.95], mix: [140, 146, 152], mixAmt: 0.1, keep: 0.9 },
    glow: null,
  },
  c3: {
    name: '黄昏 · 障碍测试区', chapters: [2], seed: 37,
    apron: ['#3a3036', '#181316'],
    ground: { shade: [[0, 'rgba(255,170,110,0.10)'], [0.3, 'rgba(40,22,26,0.24)'], [1, 'rgba(12,7,10,0.74)']], rim: 'rgba(255,222,182,0.92)', top: 'rgba(240,190,150,0.26)', mark: 'rgba(250,236,220,0.5)', back: 'rgba(14,8,12,0.52)' },
    water: { top: 'rgba(108,150,166,0.6)', bottom: 'rgba(26,32,50,0.9)', line: 'rgba(255,232,206,0.95)', glint: 'rgba(255,184,120,0.75)', foam: 'rgba(240,226,212,0.62)' },
    fence: 0.94, rain: 'rgba(250,226,200,0.5)', splash: 'rgba(255,236,214,0.8)', dim: 'rgba(255,255,255,0.92)',
    near: [['tower', 1], ['flood', 2], ['sock', 1.2], ['boxes', 1.5], ['hut', 1], ['cabin', 0.8], ['', 1.4]],
    deco: [['barricade', 2.5], ['tires', 2], ['cone', 2], ['sign', 1.5], ['drums', 1]], density: 0.36,
    grade: { mul: [0.86, 0.72, 0.68], mix: [70, 44, 52], mixAmt: 0.12, keep: 0.86 },
    glow: { color: [255, 236, 214], thr: 0.8, radius: 7, strength: 1.2 },
  },
  c4: {
    name: '夜间 · 全天候测试场', chapters: [3], seed: 41,
    apron: ['#121a28', '#05070c'],
    ground: { shade: [[0, 'rgba(24,36,64,0.34)'], [0.3, 'rgba(6,10,22,0.52)'], [1, 'rgba(2,3,8,0.86)']], rim: 'rgba(206,226,255,0.95)', top: 'rgba(150,180,220,0.24)', mark: 'rgba(220,232,250,0.5)', back: 'rgba(2,4,10,0.6)' },
    water: { top: 'rgba(68,132,176,0.6)', bottom: 'rgba(6,18,34,0.92)', line: 'rgba(214,234,255,0.95)', glint: 'rgba(214,234,255,0.65)', foam: 'rgba(200,224,250,0.58)' },
    fence: 0.8, rain: 'rgba(200,222,255,0.55)', splash: 'rgba(220,236,255,0.85)', dim: 'rgba(255,255,255,0.95)',
    near: [['tower', 1], ['flood', 2.6], ['sock', 0.8], ['boxes', 1.2], ['hut', 1], ['cabin', 1], ['', 1.2]],
    deco: [['cone', 2], ['barricade', 1.5], ['barrier', 1.5], ['wade', 1], ['tires', 1], ['drums', 1], ['sign', 1]], density: 0.34,
    grade: { mul: [0.5, 0.56, 0.72], mix: [8, 14, 30], mixAmt: 0.12, keep: 0.8 },
    glow: { color: [226, 236, 255], thr: 0.78, radius: 9, strength: 1.6 },
    flash: { every: [6, 9], dur: 0.12, color: 'rgba(200,220,255,0.12)', note: '远处偶尔一道闪电，全画面闪一下' },
  },
};

// ---------------- 读原图 ----------------
async function src(name) {
  const f = path.join(SRC_DIR, name + '.png');
  if (!fs.existsSync(f)) {
    throw new Error('缺原图 .cache/world-src/' + name + '.png。原图是 codex 画的，命令见：node tools/assets/world-src/prompts.js ' + name +
      (SRC[name] ? '' : '（没有这个名字的提示词）'));
  }
  return I.load(f);
}
// 一张品红底的图 → 抠底后的一个个物体（按左边排序；rows 为真时上一行在前）
async function pieces(name, rows) {
  const k = I.key(await src(name));
  let boxes = I.components(k);
  if (rows) {
    const cy = b => (b.y0 + b.y1) / 2;
    boxes = boxes.filter(b => cy(b) < k.h / 2).concat(boxes.filter(b => cy(b) >= k.h / 2));
  }
  return boxes.map(b => I.cut(k, b, 1));
}
// 按高度缩放（逻辑像素 × res）
const fitH = (img, h, res) => I.resize(img, img.w * h * res / img.h, h * res);
const rgb = s => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const copy = im => I.crop(im, 0, 0, im.w, im.h);

// ---------------- 存图、清单 ----------------
const TEX = {};
function save(A, name, img, opt) {
  opt = opt || {};
  const jpg = opt.jpg;
  const buf = jpg ? I.jpg(img, opt.quality || 82) : I.png(img, opt.colors == null ? 256 : opt.colors, opt.dither);
  A.save(name, { toBuffer: () => buf }, jpg ? 'jpg' : 'png');
  TEX[name] = Object.assign({ file: 'assets/world/' + name + (jpg ? '.jpg' : '.png'), size: [img.w, img.h], bytes: buf.length }, opt.info || {});
  return img;
}

// ---------------- 天空（连远山） ----------------
// 原图 1536×1024，右边 288 像素和左边重叠找接缝裁掉，横向无缝；缩到 SKY_H 逻辑像素高
async function buildSky(A, key) {
  const im = await src(key + '-sky');
  const tile = I.seamX(im, 288, 4);
  const h = Math.round(SKY_H * RES.sky), w = Math.round(tile.w * h / tile.h);
  const out = I.resize(tile, w, h);
  save(A, key + '-sky', out, { jpg: true, quality: 80, info: { kind: 'layer', theme: key, use: THEMES[key].name + ' · 天空和远山（不透明，横向无缝）', res: RES.sky, tileX: true } });
  // 天空顶上的颜色（图上沿以上用它补满）、地平线附近的雾色（远景物体往它靠）
  THEMES[key].skyTop = I.hex(I.average(out, 0, 3));
  THEMES[key].haze = I.hex(I.average(out, Math.round(h * 0.86), Math.round(h * 0.9)));
}

// ---------------- 远处的设施：中景条带、近景物体 ----------------
// tall：控制塔、泛光灯塔、风向袋、小灯塔；wide：机库、集装箱、车间、板房
const NEAR_INFO = { tower: '控制塔', flood: '泛光灯塔', sock: '风向袋', boxes: '集装箱', hut: '车间', cabin: '板房' };
async function buildFacility(A, key) {
  const th = THEMES[key], haze = rgb(th.haze);
  const [tower, flood, sock, flood2] = await pieces(key + '-tall');
  const wide = await pieces(key + '-wide');
  const hangar = wide.reduce((a, b) => (b.w > a.w ? b : a));
  const [boxes, hut, cabin] = wide.filter(p => p !== hangar);

  // 近景：每样一张，底边中点为锚；有光晕的四周留了 pad（逻辑像素），锚点还是原物体的底边中点
  const near = { tower, flood, sock, boxes, hut, cabin };
  for (const n in near) {
    let im = fitH(near[n], NEAR_H[n], RES.near);
    im = I.haze(im, haze, 0.1);
    let pad = 0;
    if (th.glow) {
      pad = Math.ceil(th.glow.radius * 3);
      im = I.bloom(im, { pad, thr: th.glow.thr, radius: th.glow.radius, strength: th.glow.strength, color: th.glow.color });
    }
    save(A, key + '-' + n, im, { info: { kind: 'near', theme: key, res: RES.near, pad: +(pad / RES.near).toFixed(2), use: th.name + ' · 近景 ' + NEAR_INFO[n] } });
  }

  // 中景：几样东西排成一条横向无缝的条带，往雾色靠，越往下越淡（底边没进远处的场坪）
  const R = RES.mid, W = Math.round(MID.w * R), H = Math.round(MID.h * R);
  let strip = I.blank(W, H);
  const put = (img, hgt, x) => { const s = fitH(img, hgt, R); I.blit(strip, s, x * R, H - s.h, true); };
  // x 是物体左边的逻辑像素位置；后放的在前面
  put(flood, MID_H.flood, 196); put(flood2, MID_H.flood2, 470); put(flood, MID_H.flood * 0.9, 742); put(flood2, MID_H.flood2 * 0.85, 905);
  put(hangar, MID_H.hangar, 18); put(boxes, MID_H.boxes, 214); put(hut, MID_H.hut, 256);
  put(hangar, MID_H.hangar2, 520); put(cabin, MID_H.cabin, 486); put(boxes, MID_H.boxes * 0.9, 650);
  put(hut, MID_H.hut, 780); put(cabin, MID_H.cabin, 836);
  // 远处一道矮墙（场地边界），把物体的底边连起来
  for (let y = H - Math.round(3 * R); y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, a = strip.d[i + 3] / 255, wall = [60, 66, 76];
    for (let c = 0; c < 3; c++) strip.d[i + c] = strip.d[i + c] * a + wall[c] * (1 - a);
    strip.d[i + 3] = 255;
  }
  I.haze(strip, haze, v => 0.42 + 0.2 * v);
  if (th.glow) strip = glowWrap(strip, th, R);
  save(A, key + '-mid', strip, { info: { kind: 'layer', theme: key, res: R, tileX: true, use: th.name + ' · 中景（机库、远处的灯塔、集装箱、车间，横向无缝）' } });
}
// 中景条带加光晕：光晕要横向绕回，不能留边，所以左右各接一段再裁回来
function glowWrap(strip, th, R) {
  const pad = Math.ceil(th.glow.radius * 3);
  const wide = I.blank(strip.w + pad * 2, strip.h);
  I.blit(wide, strip, pad, 0); I.blit(wide, I.crop(strip, strip.w - pad, 0, pad, strip.h), 0, 0); I.blit(wide, I.crop(strip, 0, 0, pad, strip.h), strip.w + pad, 0);
  const g = I.bloom(wide, { pad: 0, thr: th.glow.thr, radius: Math.max(2, Math.round(th.glow.radius * R / 2)), strength: th.glow.strength * 0.7, color: th.glow.color });
  return I.crop(g, pad, 0, strip.w, strip.h);
}

// ---------------- 地面 ----------------
async function buildConcrete(A) {
  const im = await src('concrete');
  // 192 逻辑像素一块 = 5.12 米：两块模板宽，模板 2.56 × 1.28 米
  const n = Math.round(192 * RES.concrete);
  save(A, 'concrete', I.resize(im, n, n), { jpg: true, quality: 80, info: { kind: 'pattern', theme: '*', res: RES.concrete, tileX: true, tileY: true, use: '地面混凝土剖面：四方无缝，跟着世界移动（锚在世界原点），模板缝 2.56 × 1.28 米；上面再叠主题的明暗渐变 themes.*.ground.shade' } });
}

// ---------------- 画的件：围栏、喷淋龙门架、沉积物、水面光纹、粒子 ----------------
const canvasImg = (A, w, h, draw) => { const c = A.canvas(w, h), x = c.getContext('2d'); draw(x, w, h); return I.fromCanvas(c); };
// 圆管：从 (x0, y0) 到 (x1, y1)，半径 r，横截面上亮下暗
function tube(x, x0, y0, x1, y1, r, light) {
  const len = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
  x.save(); x.translate(x0, y0); x.rotate(a);
  const g = x.createLinearGradient(0, -r, 0, r);
  const L = light || [214, 220, 228];
  g.addColorStop(0, 'rgb(' + L.join(',') + ')'); g.addColorStop(0.35, 'rgb(' + L.map(v => v * 0.72 | 0).join(',') + ')'); g.addColorStop(1, 'rgb(' + L.map(v => v * 0.34 | 0).join(',') + ')');
  x.fillStyle = g; x.fillRect(0, -r, len, r * 2);
  x.restore();
}
// 围栏：一格 96 逻辑像素一根立柱，高 40（底下 4 像素是路缘石），铁丝网、顶上一道横杆和两道刺丝
function fence(A) {
  const R = RES.fence, w = 96 * R, h = 40 * R;
  return canvasImg(A, w, h, (x) => {
    // 铁丝网：两个方向的斜线，间距能整除宽度（横向无缝）
    x.save(); x.beginPath(); x.rect(0, 11 * R, w, h - 15 * R); x.clip();
    x.strokeStyle = 'rgba(170,178,190,0.42)'; x.lineWidth = 1;
    const s = 4 * R;
    for (let i = -h; i < w + h; i += s) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + h, h); x.stroke(); x.beginPath(); x.moveTo(i, h); x.lineTo(i + h, 0); x.stroke(); }
    x.restore();
    // 路缘石
    const cg = x.createLinearGradient(0, h - 4 * R, 0, h);
    cg.addColorStop(0, '#9aa1ab'); cg.addColorStop(0.2, '#6c727b'); cg.addColorStop(1, '#3a3f47');
    x.fillStyle = cg; x.fillRect(0, h - 4 * R, w, 4 * R);
    // 底下一道铁丝、顶上横杆
    tube(x, 0, h - 5 * R, w, h - 5 * R, 0.6 * R);
    tube(x, 0, 11 * R, w, 11 * R, 1.1 * R);
    // 刺丝：横杆上方两道，每隔一段一个刺
    x.strokeStyle = 'rgba(150,158,170,0.75)'; x.lineWidth = 0.6 * R;
    for (const y of [4.5 * R, 7.5 * R]) { x.beginPath(); x.moveTo(0, y); x.lineTo(w, y); x.stroke(); }
    x.fillStyle = 'rgba(150,158,170,0.75)';
    for (let i = 0; i < w; i += 6 * R) for (const y of [4.5 * R, 7.5 * R]) x.fillRect(i + (y === 4.5 * R ? 0 : 3 * R), y - 0.8 * R, 0.8 * R, 1.6 * R);
    // 立柱，顶上一根往外斜的臂撑着刺丝
    const px = 6 * R;
    const pg = x.createLinearGradient(px, 0, px + 2.4 * R, 0);
    pg.addColorStop(0, '#b4bbc5'); pg.addColorStop(0.4, '#7c838d'); pg.addColorStop(1, '#3c4148');
    x.fillStyle = pg; x.fillRect(px, 3 * R, 2.4 * R, h - 7 * R);
    x.save(); x.translate(px + 1.2 * R, 4 * R); x.rotate(-0.6); x.fillStyle = '#7c838d'; x.fillRect(0, -0.5 * R, 6 * R, 1 * R); x.restore();
  });
}
// 喷淋龙门架的横梁：一格 1.6 米，桁架（上下弦管 + 斜腹杆）+ 下面一根喷淋管、两个喷头
const TRUSS = { len: 1.6, h: 0.9, nozzle: 0.82 };
function truss(A) {
  const P = PPM * RES.truss, w = Math.round(TRUSS.len * P), th = 0.62 * P, h = Math.round(TRUSS.h * P);
  return canvasImg(A, w, h, (x) => {
    const top = 0.07 * P, bot = th - 0.07 * P, r = 0.05 * P;
    // 斜腹杆和竖杆（在弦管后面）
    for (const [a, b] of [[[0, bot], [w / 2, top]], [[w / 2, top], [w, bot]]]) tube(x, a[0], a[1], b[0], b[1], r * 0.62, [190, 198, 208]);
    for (const xx of [0, w]) tube(x, xx, top, xx, bot, r * 0.7, [190, 198, 208]);
    tube(x, 0, top, w, top, r); tube(x, 0, bot, w, bot, r);
    // 节点板
    x.fillStyle = '#8b939e';
    for (const [px, py] of [[0, bot], [w / 2, top], [w, bot], [0, top], [w, top]]) { x.beginPath(); x.arc(px, py, r * 1.25, 0, 7); x.fill(); }
    // 喷淋管和吊杆、喷头（喷嘴口在 TRUSS.nozzle 米处）
    const py = bot + 0.16 * P;
    for (const hx of [w * 0.25, w * 0.75]) { x.fillStyle = '#5d646e'; x.fillRect(hx - 0.012 * P, bot, 0.024 * P, py - bot); }
    tube(x, 0, py, w, py, 0.028 * P, [200, 206, 214]);
    for (const hx of [w * 0.25, w * 0.75]) {
      x.fillStyle = '#b08a3e'; x.beginPath(); x.moveTo(hx - 0.03 * P, py + 0.02 * P); x.lineTo(hx + 0.03 * P, py + 0.02 * P); x.lineTo(hx + 0.018 * P, py + 0.09 * P); x.lineTo(hx - 0.018 * P, py + 0.09 * P); x.closePath(); x.fill();
      x.fillStyle = '#e2c27a'; x.fillRect(hx - 0.02 * P, py + 0.025 * P, 0.012 * P, 0.05 * P);
    }
  });
}
// 龙门架的腿：0.5 米宽的竖向桁架，一格 1.6 米高（竖向平铺）
function leg(A) {
  const P = PPM * RES.truss, w = Math.round(0.5 * P), h = Math.round(1.6 * P);
  return canvasImg(A, w, h, (x) => {
    const r = 0.045 * P, l = 0.07 * P, rr = w - 0.07 * P;
    for (const [a, b] of [[[l, 0], [rr, h / 2]], [[rr, h / 2], [l, h]]]) tube(x, a[0], a[1], b[0], b[1], r * 0.6, [190, 198, 208]);
    tube(x, l, h / 2, rr, h / 2, r * 0.6, [190, 198, 208]); tube(x, l, 0, rr, 0, r * 0.6, [190, 198, 208]); tube(x, l, h, rr, h, r * 0.6, [190, 198, 208]);
    for (const xx of [l, rr]) {
      const g = x.createLinearGradient(xx - r, 0, xx + r, 0);
      g.addColorStop(0, '#d6dce4'); g.addColorStop(0.4, '#9aa2ad'); g.addColorStop(1, '#4a515a');
      x.fillStyle = g; x.fillRect(xx - r, 0, r * 2, h);
    }
  });
}
// 池底沉积物：参差的上沿、颗粒、几块小石子；横向无缝
function sediment(A) {
  const R = RES.fx, w = 128 * R, h = 12 * R, rnd = I.mulberry32(631);
  const edge = [];
  for (let i = 0; i < 16; i++) edge.push(rnd());
  const top = u => { const f = u * 16, i = Math.floor(f), t = I.smooth(f - i); return I.lerp(edge[i % 16], edge[(i + 1) % 16], t); };
  const img = I.blank(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, t0 = h * (0.2 + 0.35 * top(u) + 0.08 * Math.sin(u * Math.PI * 2 * 7));
    const a = I.sstep(t0 - 1.5, t0 + 1.5, y), v = y / h, n = rnd();
    const i = (y * w + x) * 4;
    img.d[i] = 92 - 40 * v + n * 18; img.d[i + 1] = 88 - 38 * v + n * 16; img.d[i + 2] = 78 - 34 * v + n * 14; img.d[i + 3] = a * 255;
  }
  const c = I.toCanvas(img), x = c.getContext('2d');
  for (let i = 0; i < 30; i++) {
    const px = rnd() * w, py = h * (0.55 + rnd() * 0.4), r = (0.6 + rnd() * 1.4) * R, a = (0.5 + rnd() * 0.4).toFixed(2);
    for (const ox of [-w, 0, w]) { x.fillStyle = 'rgba(150,146,134,' + a + ')'; x.beginPath(); x.ellipse(px + ox, py, r * 1.3, r, 0, 0, 7); x.fill(); }
  }
  return I.fromCanvas(c);
}
// 水面下的光纹：靠水面一条条横向的亮纹，往下变淡；横向无缝，运行时慢慢流动
function caustics(A) {
  const R = RES.fx, w = 128 * R, h = 24 * R, rnd = I.mulberry32(621);
  return canvasImg(A, w, h, (x) => {
    for (let i = 0; i < 26; i++) {
      const y = Math.pow(rnd(), 1.6) * h * 0.9 + 1.5 * R, len = (10 + rnd() * 26) * R * (1 - y / h * 0.5), x0 = rnd() * w;
      const a = 0.5 * (1 - y / h), lw = (0.6 + rnd() * 0.8) * R, bend = (rnd() - 0.5) * 2 * R;
      for (const ox of [-w, 0, w]) {
        const g = x.createLinearGradient(x0 + ox, 0, x0 + ox + len, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,' + a.toFixed(3) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
        x.strokeStyle = g; x.lineWidth = lw;
        x.beginPath(); x.moveTo(x0 + ox, y); x.quadraticCurveTo(x0 + ox + len / 2, y + bend, x0 + ox + len, y); x.stroke();
      }
    }
  });
}
function particles(A) {
  const R = RES.fx;
  const mk = (name, w, h, use, draw) => save(A, name, canvasImg(A, w * R, h * R, (x, W, H) => draw(x, W, H)), { colors: 0, info: { kind: 'particle', theme: '*', res: R, use } });
  mk('dust', 24, 24, '尘土（车轮在干地上快跑、落地）：放大、淡出', (x, w) => {
    const g = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(196,192,184,0.7)'); g.addColorStop(0.5, 'rgba(176,172,164,0.32)'); g.addColorStop(1, 'rgba(160,156,150,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, w);
  });
  mk('splash', 10, 10, '水花水珠：白色带一点青，左上高光', (x, w) => {
    const g = x.createRadialGradient(w * 0.42, w * 0.38, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.45, 'rgba(206,232,244,0.75)'); g.addColorStop(1, 'rgba(160,200,220,0)');
    x.fillStyle = g; x.beginPath(); x.arc(w / 2, w / 2, w / 2, 0, 7); x.fill();
  });
  mk('drop', 6, 12, '水滴（车身洒出的水）：竖着的水滴形', (x, w, h) => {
    const g = x.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.5, 'rgba(190,222,240,0.8)'); g.addColorStop(1, 'rgba(110,160,190,0.7)');
    x.fillStyle = g; x.beginPath(); x.moveTo(w / 2, 0); x.quadraticCurveTo(w, h * 0.6, w / 2, h); x.quadraticCurveTo(0, h * 0.6, w / 2, 0); x.fill();
  });
  mk('ring', 48, 48, '水纹圈：压扁成椭圆贴在水面上（入水）', (x, w) => {
    x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 1.4 * R;
    x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 2 * R, 0, 7); x.stroke();
    x.strokeStyle = 'rgba(255,255,255,0.3)'; x.lineWidth = 3 * R;
    x.beginPath(); x.arc(w / 2, w / 2, w / 2 - 5 * R, 0, 7); x.stroke();
  });
  mk('streak', 64, 6, '速度线、风线（冲刺、飞行）：两头尖的白线', (x, w, h) => {
    const g = x.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.6, 'rgba(240,244,250,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.moveTo(0, h / 2); x.quadraticCurveTo(w * 0.6, 0, w, h / 2); x.quadraticCurveTo(w * 0.6, h, 0, h / 2); x.fill();
  });
}

// ---------------- 道具、装饰、起终点、道具箱 ----------------
const PROP_ORDER = ['cone', 'barrier', 'barricade', 'sign', 'tires', 'drums', 'board', 'wade'];
const PROP_INFO = { cone: '锥桶', barrier: '水马', barricade: '路障架', sign: '警示牌', tires: '轮胎堆', drums: '油桶', board: '距离牌（空白，数字运行时写）', wade: '涉水警示牌' };
async function buildProps(A) {
  const P = PPM * RES.props;
  const raw = await pieces('props', true);
  const scaled = PROP_ORDER.map((n, i) => fitH(raw[i], PROP_M[n] * PPM, RES.props));
  const gp = await pieces('gates');
  const gw = GATE_W * PPM * RES.gate;
  const gates = gp.map(g => I.resize(g, gw, g.h * gw / g.w));
  const tr0 = truss(A), lg0 = leg(A);
  for (const key of THEME_KEYS) {
    const th = THEMES[key];
    // 一个主题一张图集：一排，每样之间空 2 像素
    const W = scaled.reduce((s, im) => s + im.w + 2, 0), H = Math.max(...scaled.map(im => im.h));
    const atlas = I.blank(W, H), frames = {};
    let x = 0;
    scaled.forEach((im, i) => {
      I.blit(atlas, I.grade(copy(im), th.grade), x, H - im.h);
      frames[PROP_ORDER[i]] = [x, H - im.h, im.w, im.h];
      x += im.w + 2;
    });
    save(A, key + '-props', atlas, { info: { kind: 'atlas', theme: key, ppm: P, pivot: [0.5, 1], frames, use: th.name + ' · 装饰图集：' + PROP_ORDER.map(n => n + ' ' + PROP_INFO[n]).join('，') } });
    ['start', 'finish'].forEach((n, i) => save(A, key + '-' + n, I.grade(copy(gates[i]), th.grade),
      { info: { kind: 'marker', theme: key, ppm: PPM * RES.gate, pivot: [0.5, 1], use: th.name + ' · ' + (n === 'start' ? '起点龙门（起跑灯）' : '终点龙门（黑白格）') } }));
    save(A, key + '-truss', I.grade(copy(tr0), th.grade), { info: { kind: 'strip', theme: key, ppm: PPM * RES.truss, tileX: true, nozzle: TRUSS.nozzle, use: th.name + ' · 喷淋龙门架横梁（' + TRUSS.len + ' 米一格，横向平铺，高 ' + TRUSS.h + ' 米；喷嘴口在顶边往下 ' + TRUSS.nozzle + ' 米）' } });
    save(A, key + '-leg', I.grade(copy(lg0), th.grade), { info: { kind: 'strip', theme: key, ppm: PPM * RES.truss, tileY: true, use: th.name + ' · 喷淋龙门架的腿（0.5 米宽，1.6 米一格，竖向平铺）' } });
  }
  const crates = await pieces('crates');
  const cs = CRATE_M * PPM * RES.crate;
  ['swap', 'ball', 'skill'].forEach((n, i) => save(A, 'box-' + n, I.resize(crates[i], cs, cs),
    { info: { kind: 'pickup', theme: '*', ppm: PPM * RES.crate, pivot: [0.5, 0.5], use: '道具箱（工业货箱，边长 ' + CRATE_M + ' 米）：' + { swap: '换字（⇄）', ball: '球（地球仪）', skill: '技能（闪电）' }[n] } }));
}

// ---------------- 清单：assets/world/world.json ----------------
const LAYOUT = {
  pxPerMeter: 'k0 = 屏幕宽 / 10（375 宽的屏是 37.5）；世界里的贴图按 ppm（贴图像素每米）× k 缩放，远景按 res（贴图像素每逻辑像素）画，不随 k 缩放',
  horizon: '比赛画面高度的 62% 处（镜头跟着的车身就在这条线上，地面一般在它下面 30 像素左右）',
  layers: {
    sky: { parallaxX: 0.03, parallaxY: 0.04, bottom: 56, note: '天空连远山，不透明；图的上沿以上用 themes.*.skyTop 补满' },
    mid: { parallaxX: 0.12, parallaxY: 0.1, bottom: -6, note: '中景条带（机库、远处灯塔），横向平铺' },
    near: { parallaxX: 0.3, parallaxY: 0.26, bottom: -10, cell: 230, note: '近景：物体按格子摆（见 nearRule），围栏条带横向平铺' },
  },
  layerRule: '层的底边屏幕 y = horizon + bottom + 镜头世界 y × k0 × parallaxY；横向偏移 = -镜头世界 x × k0 × parallaxX（对贴图宽取模，横向平铺）。贴图按 res 缩成逻辑像素画。近景层的底边往下到画面底用 themes.*.apron 的竖直渐变铺满（远处的场坪），地面画在它上面。',
  nearRule: '近景层坐标 u = 屏幕 x - 画面左边 + 镜头世界 x × k0 × parallaxX；每 cell 逻辑像素一格，格子 i 用 h(i, n) 选：n=0 按 themes.*.near 的权重选一样（空字符串是空格子），n=1 位置 u = (i + 0.1 + 0.5 × h) × cell（物体的底边中点），n=2 大小 0.9 + 0.2 × h。第 0 格固定是控制塔、第 1 格固定是泛光灯塔（开局第一眼）。先画物体，再画围栏 fence（同一层，横向平铺，不透明度 themes.*.fence）。有光晕的贴图四周多出 pad 逻辑像素。',
  order: ['sky 天空和远山', 'mid 中景', 'near 近景物体 → fence 围栏', 'apron 远处场坪（渐变）', 'ground 地面（混凝土 → 主题明暗渐变 → 坑和水池的后壁 → 台阶块 → 顶边亮线和路面标线 → 坑沿、台阶的黄黑警示条）',
    'gantry 雨区的喷淋龙门架', 'deco 装饰（锥桶、水马、警示牌、距离牌……）', 'start/finish 起点终点龙门', 'pickups 道具箱',
    'props 关卡机关（js/game/props-view.js，程序绘制，颜色按 themes.*.grade 调）', 'sediment 池底沉积物', 'dims 尺寸标注',
    'fx back 尘土', 'car 车', 'water 水（盖在车上，半透明）：有粒子水（session.fluid）就画粒子（js/game/water-view.js，颜色用 themes.*.water），没有就画水池多边形',
    'fx front 水花水滴', 'rain 喷淋雨丝和溅起的水（粒子水时雨也是粒子，不画这层）', 'flash 闪电（第四章）'],
};
const DECO_RULES = {
  cell: 5,
  hash: 'h(i, n) = fract(sin(i × 127.1 + theme.seed × 311.7 + n × 74.7) × 43758.5453)；n 区分用途',
  rule: '格子 i 里：h(i,0) < theme.density 才放；种类按 theme.deco 的权重用 h(i,1) 选；x = (i + 0.2 + 0.6 × h(i,2)) × cell；缩放 0.9 + 0.2 × h(i,3)；底边贴地面（贴图宽度范围内取最低的地面）往下沉 0.04 米。装饰在 cN-props 图集里，按 ppm 缩放。',
  avoid: ['水池 [x0 - 1, x1 + 1]', '坑和台阶前后 0.6 米', '贴图宽度内高差超过 0.25 米的斜坡', '道具箱前后 1.5 米', '起点 x < 6', '终点 [finishX - 4, finishX + 4]', '雨区 [x0 - 1, x1 + 1]（龙门架的腿）'],
  fixed: '每个水池左岸 x0 - 1.4 放一块涉水警示牌 wade；每 50 米一块距离牌 board（被上面那些挡住就往后挪，挪 6 米还不行就不放），牌上运行时用数字字体写“50 m”',
  start: '起点龙门 start：底边中点在 x = 2.4 的地面上（车从 x = 3 出发，开局就在门下）',
  finish: '终点龙门 finish：底边中点在 finishX 的地面上，车从门下穿过（画在车后面）',
  pickups: 'box-<道具>：中心在 (p.x, p.y)，上下浮动 sin(t×3 + x) × 0.1 米，不摇摆；正下方地面（或水面）一块淡影子',
  gantry: '雨区 [x0, x1]：横梁底（喷嘴口）在区里最高的地面 + 4.2 米，横梁从 x0 - 0.25 铺到 x1 + 0.25；两头各一条腿立到地面（在水里就立到池底），区长超过 18 米时每隔约 12 米加一条腿（水里不加）。雨丝只画在喷嘴口以下。',
};
const DIMS = {
  note: '障碍旁的白色细线尺寸标注（工程图样式），运行时画：只标镜头里车前方 9 米以内、车后 2 米以内的障碍，车开到跟前就淡掉，不挡车',
  pit: '坑宽：坑底下面 0.35 米一道横线，两端短竖线，从坑口两边引出线下来，数字在线下面居中；坑深：坑右边外 0.45 米一道竖线（坑口到坑底），坑底引一条线过去，数字在线右边',
  steps: '台阶高：第一级台阶立面往里 0.35 米、画在台阶块上的一道竖线（从下面的地面到台阶顶），数字在线右边',
  water: '水深：水池右岸外 0.45 米一道竖线（水面到池底），水面和池底各引一条线过去，数字在线右边',
  style: '线宽 1 逻辑像素，端点短线 6 像素，颜色 themes.*.dim，引出线半透明；数字用数字字体（draw.font(max(10, 0.32 × k0), true, "mono")），带一层深色投影，格式 "2.4 m"（两位小数去掉末尾的 0）',
};

function writeManifest(A) {
  const out = {
    version: 2,
    regen: 'node tools/make-assets.js world（画法和这份清单都在 tools/assets/world.js；原图的提示词在 tools/assets/world-src/prompts.js）',
    units: '世界单位米，y 向上；屏幕像素指逻辑像素，k0 = 屏宽 / 10 像素每米',
    layout: LAYOUT,
    chapterTheme: [0, 1, 2, 3].map(i => THEME_KEYS.find(t => THEMES[t].chapters.includes(i))),
    chapterThemeNote: 'levels.js 的章节序号 → 主题：第一章 c1、第二章 c2、第三章 c3、第四章 c4',
    endless: { cycle: THEME_KEYS.slice(), every: 400, blend: 30, note: '无尽和每日：按车跑过的距离每 400 米换一个主题，交界前 30 米里下一套远景和地面明暗按距离淡入' },
    themes: THEMES,
    deco: DECO_RULES,
    dims: DIMS,
    textures: TEX,
  };
  fs.writeFileSync(path.join(A.dir, 'world.json'), JSON.stringify(out, null, 1) + '\n');
}

// ---------------- 只重画几样（原图不全时） ----------------
// node tools/make-assets.js world:c3-sky       只重画 c3 的天空（要 .cache/world-src/c3-sky.png），别的图照旧登记进清单
// node tools/make-assets.js world:manifest     一张图都不画，只按这里的 THEMES 重写 world.json（改了水色、地面明暗这些运行时颜色）
// 天空换了，地平线的雾色（themes.*.haze）跟着变：远景物体当初是往旧雾色靠的（中景 0.42～0.62、近景 0.1），
// 这里按同样的比例把它们从旧雾色挪到新雾色（haze 是线性混合，差多少补多少，不用原图）
async function patch(A, only) {
  const t0 = Date.now();
  const old = JSON.parse(fs.readFileSync(path.join(A.dir, 'world.json'), 'utf8'));
  // 先按原来的顺序全登记一遍（清单的顺序不变），重画的再覆盖
  for (const n in old.textures) { TEX[n] = old.textures[n]; A.keep(n, path.basename(TEX[n].file)); }
  const info = n => { const t = Object.assign({}, TEX[n]); delete t.file; delete t.size; delete t.bytes; return t; };
  const redone = new Set();
  for (const key of THEME_KEYS) {
    if (!only.includes(key + '-sky')) { THEMES[key].skyTop = old.themes[key].skyTop; THEMES[key].haze = old.themes[key].haze; continue; }
    const was = rgb(old.themes[key].haze);
    await buildSky(A, key);
    redone.add(key + '-sky');
    const d = rgb(THEMES[key].haze).map((v, i) => v - was[i]);
    const rehaze = async (name, amt) => {
      const im = await I.load(path.join(A.dir, name + '.png'));
      for (let y = 0; y < im.h; y++) {
        const a = typeof amt === 'function' ? amt(y / im.h) : amt;
        for (let x = 0; x < im.w; x++) { const i = (y * im.w + x) * 4; for (let c = 0; c < 3; c++) im.d[i + c] += d[c] * a; }
      }
      save(A, name, im, { info: info(name) });
      redone.add(name);
    };
    await rehaze(key + '-mid', v => 0.42 + 0.2 * v);
    for (const n of Object.keys(NEAR_H)) await rehaze(key + '-' + n, 0.1);
  }
  const unknown = only.filter(n => n !== 'manifest' && !redone.has(n));
  if (unknown.length) throw new Error('只能单独重画天空（cN-sky）或 manifest：' + unknown.join(' '));
  writeManifest(A);
  const total = Object.values(TEX).reduce((s, t) => s + t.bytes, 0);
  console.log('world 重画 ' + (redone.size ? [...redone].join(' ') : '（只写清单）') + '，贴图共 ' + (total / 1024).toFixed(0) + ' KB（预算 ' + BUDGET_KB + ' KB），用了 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
  if (total > BUDGET_KB * 1024) { console.error('assets/world 超出预算 ' + BUDGET_KB + ' KB'); process.exitCode = 1; }
}

// ---------------- 入口 ----------------
async function build(A) {
  if (A.only) return patch(A, A.only);
  const t0 = Date.now();
  // 旧图清掉（文件名变了的话，目录里不留没人用的图）
  for (const f of fs.readdirSync(A.dir)) if (/\.(png|jpg)$/.test(f)) fs.unlinkSync(path.join(A.dir, f));
  for (const key of THEME_KEYS) { await buildSky(A, key); await buildFacility(A, key); }
  await buildConcrete(A);
  save(A, 'fence', fence(A), { colors: 0, info: { kind: 'strip', theme: '*', res: RES.fence, tileX: true, use: '近景的围栏：96 逻辑像素一根立柱，高 40（底下 4 是路缘石），横向平铺，不透明度 themes.*.fence' } });
  save(A, 'sediment', sediment(A), { colors: 128, info: { kind: 'strip', theme: '*', res: RES.fx, tileX: true, use: '池底沉积物：底边贴池底，裁在水池多边形里，0.32 米高（12 逻辑像素 × k / k0），跟着世界移动' } });
  save(A, 'caustics', caustics(A), { colors: 0, info: { kind: 'strip', theme: '*', res: RES.fx, tileX: true, use: '水面下的光纹：顶边贴水面，裁在水里，按 k / k0 缩放，每秒往右流 8 逻辑像素，不透明度 0.35' } });
  particles(A);
  await buildProps(A);
  writeManifest(A);
  const total = Object.values(TEX).reduce((s, t) => s + t.bytes, 0);
  console.log('world 贴图 ' + Object.keys(TEX).length + ' 张，' + (total / 1024).toFixed(0) + ' KB（预算 ' + BUDGET_KB + ' KB），用了 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
  if (total > BUDGET_KB * 1024) { console.error('assets/world 超出预算 ' + BUDGET_KB + ' KB'); process.exitCode = 1; }
}

module.exports = build;
module.exports.BUDGET_KB = BUDGET_KB;
module.exports.THEMES = THEMES;
