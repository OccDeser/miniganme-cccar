// 界面素材（试车场画风，见 docs/art-direction.md）：菜单背景、进包的分享图；推广图（5:4 分享图、512 图标）放 promo/，不进包。
// 图标、面板、按钮、logo 都在游戏里用代码画（js/game/ui.js），这里不出图。
// 原图用 codex（gpt-6.3-astra）生成，放 .cache/codex/（不提交），下面 SOURCES 里有提示词；
// 原图不在时跳过那张，assets/ui 里已有的成品保留不动。
//   node tools/make-assets.js ui
const fs = require('fs');
const path = require('path');
const BRAND = require('../../js/game/brand.js');

// 背景图里平台顶边要落在图高的这个比例（和 js/game/ui.js 的 BG.deck 一样）
const DECK = 0.62;
const BG_W = 750, BG_H = 1624;   // 2 倍的 375×812

// codex 原图。生成（在仓库根目录）：
//   codex exec "<prompt> Save the generated image file into the current directory as <file> and reply with the saved file path only." \
//     -m gpt-6.3-astra --skip-git-repo-check -s workspace-write -C .cache/codex -i docs/art/<ref> < /dev/null
// 提示词要写在 -i 前面：-i 会把后面的参数都当成图片。
const SOURCES = {
  bg: {
    file: 'bg-menu-a.png', ref: 'ref-title.jpg',
    prompt: 'Use the attached reference image ONLY for its art style, palette, lighting and scenery (vehicle proving ground at dawn). ' +
      'Create a clean PORTRAIT background plate (about 9:19.5, e.g. 1080x2340) for a mobile game menu, seen exactly side-on: cold blue-grey dawn sky, ' +
      'pink-orange cloud streaks near the horizon, sunrise glow behind distant snowy mountains; a concrete control tower with a crash-test target on the far left, ' +
      'a lattice floodlight tower on the far right, a windsock, a hangar with lit windows, a chain-link fence. At about 62% of the height a flat concrete test deck ' +
      'with a thin bright top edge and yellow/black hazard stripes at both ends; below it a dark board-formed concrete wall fading to deep navy #121824 at the bottom. ' +
      'Top 30% open sky, bottom 30% calm dark concrete, middle of the deck EMPTY. NO vehicle, NO text, NO letters, NO UI, NO dimension lines.',
  },
  share: {
    file: 'share-c.png', ref: 'ref-title.jpg',
    prompt: 'Same proving ground at dawn, LANDSCAPE 5:4. On the deck right of center one small prototype vehicle whose rear wheel, body and front wheel ' +
      'were each drawn with a single pen stroke and built as thick bent tubes of matte white metal (rear wheel: wobbly closed loop; body: wide U / open cup ' +
      'sitting low, bolted to the wheel hubs by short brackets; front wheel: rounded-triangle loop), small bolts, black-and-yellow crash-test stickers. ' +
      'Top 38% open sky. NO text, NO letters, NO Chinese characters, NO UI.',
  },
};

const srcPath = (A, name) => path.join(A.ROOT, '.cache', 'codex', SOURCES[name].file);

// 字体：用 assets/fonts 里的子集（logo、宣传语的字都在子集里，字体流水线扫 js/ 的字符串）
function registerFonts(A) {
  const D = require('../../js/game/draw.js');
  const fam = {};
  for (const face of ['title', 'body', 'mono']) {
    const f = path.join(A.ROOT, 'assets', 'fonts', face + '.ttf');
    if (fs.existsSync(f) && A.GlobalFonts.registerFromPath(f, 'UI ' + face)) fam[face] = 'UI ' + face;
  }
  D.setFonts(fam);
  return fam;
}

// 一行一行看亮度，找平台顶边：往下突然变暗的那一行（在 50%–80% 高度之间）
function findDeck(A, im) {
  const c = A.canvas(im.width, im.height), x = c.getContext('2d');
  x.drawImage(im, 0, 0);
  const W = im.width, d = x.getImageData(0, 0, W, im.height).data;
  const rowL = y => { let s = 0; for (let X = Math.floor(W * 0.2); X < W * 0.8; X += 2) { const i = (y * W + X) * 4; s += d[i] + d[i + 1] + d[i + 2]; } return s; };
  let best = 0, by = Math.round(im.height * DECK);
  for (let y = Math.floor(im.height * 0.5); y < im.height * 0.8; y++) {
    const j = rowL(y) - rowL(y + 3);
    if (j > best) { best = j; by = y; }
  }
  return by;
}

// 菜单背景：等比缩放、上下裁切，让平台顶边正好在 DECK
async function menuBg(A) {
  const im = await A.loadImage(fs.readFileSync(srcPath(A, 'bg')));
  const deck = findDeck(A, im);
  const s = BG_W / im.width, y0 = deck * s - DECK * BG_H;   // 缩放后上面裁掉多少
  const c = A.canvas(BG_W, BG_H), x = c.getContext('2d');
  x.fillStyle = '#314E7C'; x.fillRect(0, 0, BG_W, BG_H);
  x.drawImage(im, 0, -y0, BG_W, im.height * s);
  if (im.height * s - y0 < BG_H) { x.fillStyle = '#121824'; x.fillRect(0, im.height * s - y0, BG_W, BG_H); }
  console.log('  bg：原图 ' + im.width + '×' + im.height + '，平台顶边在第 ' + deck + ' 行，裁成 ' + BG_W + '×' + BG_H + '（顶边在 ' + DECK + '）');
  return c;
}

// 分享图：codex 的场景 + 代码画的 logo（和游戏里同一个 logo()）和宣传语
async function shareImage(A, W, H) {
  const ui = require('../../js/game/ui.js'), D = require('../../js/game/draw.js');
  const im = await A.loadImage(fs.readFileSync(srcPath(A, 'share')));
  const c = A.canvas(W, H), x = c.getContext('2d');
  const s = Math.max(W / im.width, H / im.height);
  x.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s);
  // 上面压暗一点，字更清楚
  const g = x.createLinearGradient(0, 0, 0, H * 0.55);
  g.addColorStop(0, 'rgba(10,14,22,0.45)'); g.addColorStop(1, 'rgba(10,14,22,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, H * 0.55);
  const k = W / 375;   // logo() 按逻辑像素画，这里整体放大
  x.save();
  x.scale(k, k);
  const L = ui.logo(x, 375 / 2, 64, 250, 9);
  D.text(x, BRAND.slogan, 375 / 2, L.bottom + 24, 15, 'rgba(242,244,247,0.92)', 'center');
  x.restore();
  return c;
}

// 512 图标：背景图地平线那一块 + 名字第一个字 + 安全黄速度线
async function iconImage(A, S) {
  const D = require('../../js/game/draw.js');
  const c = A.canvas(S, S), x = c.getContext('2d');
  if (fs.existsSync(srcPath(A, 'bg'))) {
    const im = await A.loadImage(fs.readFileSync(srcPath(A, 'bg')));
    const deck = findDeck(A, im), side = im.width;
    x.drawImage(im, 0, Math.max(0, deck - side * 0.78), side, side, 0, 0, S, S);
  } else { x.fillStyle = '#22324F'; x.fillRect(0, 0, S, S); }
  x.fillStyle = 'rgba(10,14,22,0.42)'; x.fillRect(0, 0, S, S);
  const ch = BRAND.name[0], size = S * 0.62;
  x.font = D.font(size, false, 'title'); x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = 'rgba(6,10,18,0.5)'; x.fillText(ch, S / 2 + size * 0.03, S * 0.45 + size * 0.05);
  x.fillStyle = '#F2F4F7'; x.fillText(ch, S / 2, S * 0.45);
  const ly = S * 0.78, th = S * 0.035;
  x.fillStyle = '#F2C230';
  x.beginPath(); x.moveTo(S * 0.14, ly + th * 0.2); x.lineTo(S * 0.8, ly - th * 0.5); x.lineTo(S * 0.79, ly + th * 0.5); x.lineTo(S * 0.14, ly + th * 0.5); x.closePath(); x.fill();
  return c;
}

module.exports = async function build(A) {
  const t0 = Date.now();
  registerFonts(A);
  // 旧的水墨素材全部清掉（只留这里生成的和说明）
  const keep = new Set(['README.md', 'ui.json', 'list.js', 'bg.jpg', 'share.jpg']);
  for (const f of fs.readdirSync(A.dir)) if (!keep.has(f)) fs.unlinkSync(path.join(A.dir, f));
  const have = name => fs.existsSync(srcPath(A, name));
  // 原图不在：已有的成品原样登记进清单
  const reuse = name => {
    const file = path.join(A.dir, name + '.jpg');
    if (!fs.existsSync(file)) { console.log('  缺原图 .cache/codex/' + SOURCES[name].file + '，也没有 ' + name + '.jpg（提示词见 tools/assets/ui.js 的 SOURCES）'); return; }
    console.log('  缺原图 .cache/codex/' + SOURCES[name].file + '，保留现有的 ' + name + '.jpg');
    const buf = fs.readFileSync(file);
    A.save(name, { toBuffer: () => buf }, 'jpg');
  };
  if (have('bg')) A.save('bg', await menuBg(A), 'jpg', 80); else reuse('bg');
  if (have('share')) A.save('share', await shareImage(A, 500, 400), 'jpg', 84); else reuse('share');
  // 推广图，不进包
  const promo = path.join(A.ROOT, 'promo');
  fs.mkdirSync(promo, { recursive: true });
  if (have('share')) fs.writeFileSync(path.join(promo, 'share-1000x800.jpg'), (await shareImage(A, 1000, 800)).toBuffer('image/jpeg', 90));
  fs.writeFileSync(path.join(promo, 'icon-512.png'), (await iconImage(A, 512)).toBuffer('image/png'));
  writeManifest(A);
  console.log('  ui 素材用时 ' + ((Date.now() - t0) / 1000).toFixed(1) + ' 秒');
};

// assets/ui/ui.json：每张图的像素尺寸、用途；配色和字体（给别的引擎重做界面时对照）。设计说明见 assets/ui/README.md
function writeManifest(A) {
  const size = file => {
    const buf = fs.readFileSync(path.join(A.dir, file));
    let i = 2;
    while (i < buf.length) {
      const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xc2) return { file, w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), bytes: buf.length };
      i += 2 + len;
    }
    return { file, bytes: buf.length };
  };
  const D = {
    bg: { usage: '菜单背景（首页、选关、造车、设置、图纸）：试车场黎明，竖版。宽铺满，平台顶边对齐到要放车的 y（顶边在图高的 deck 比例处），图上下不够用 top / bottom 色补', deck: DECK, top: '#314E7C', bottom: '#121824' },
    share: { usage: '进包的转发图（5:4）：试车场 + 一辆三笔画的车 + logo + 宣传语', display: '500×400' },
  };
  const images = {};
  for (const name of Object.keys(D)) if (fs.existsSync(path.join(A.dir, name + '.jpg'))) images[name] = Object.assign(size(name + '.jpg'), D[name]);
  const out = {
    note: '由 tools/assets/ui.js 生成，不要手改。图标、面板、按钮、logo 都用代码画（js/game/ui.js），没有图。设计说明见 README.md',
    palette: PALETTE,
    fonts: {
      title: { file: 'assets/fonts/title.ttf', family: 'CCC Display', from: '得意黑 Smiley Sans Oblique（OFL）', usage: 'logo、标题、主按钮；单一字重，不要加粗' },
      body: { file: 'assets/fonts/body.ttf', family: 'CCC Text', from: '思源黑体 Noto Sans SC 500（OFL）', usage: '正文、说明、次按钮' },
      mono: { file: 'assets/fonts/mono.ttf', family: 'CCC Mono', from: 'Barlow Semi Condensed SemiBold（OFL）', usage: '数字、尺寸标注、HUD；只有 ASCII' },
    },
    images,
  };
  fs.writeFileSync(path.join(A.dir, 'ui.json'), JSON.stringify(out, null, 2) + '\n');
}

const PALETTE = {
  accent: '#F2C230', onAccent: '#14161A', glass: 'rgba(18,24,36,0.72)', solid: 'rgba(16,21,31,0.92)', line: 'rgba(255,255,255,0.16)',
  text: '#F2F4F7', sub: '#9AA4B2', faint: '#5E6877', danger: '#E5484D', water: '#5FC4D8', stripe: '#111111',
  part: '#E9E9E4', partEdge: '#4A4E56', overlay: 'rgba(8,11,17,0.62)',
};

module.exports.DECK = DECK;
module.exports.SOURCES = SOURCES;
