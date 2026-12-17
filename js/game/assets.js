// 素材：图片和字体，在加载页里预先载入。
// 清单在 assets/<类>/list.js，由 tools/assets/<类>.js 生成（node tools/make-assets.js 全部重新生成）：
//   module.exports = { images: { 名字: 'assets/<类>/名字.png', ... }, fonts: { 用途: 'assets/<类>/x.ttf' } }
// 取图：G.assets.img('ui/名字')，没有就返回 null。
// 所有用图的地方都要能在没图时照样画出来（加载失败、旧设备），只是朴素一些。
const LISTS = {
  fonts: require('../../assets/fonts/list.js'),
  ui: require('../../assets/ui/list.js'),
  world: require('../../assets/world/list.js'),
};
const { setFonts } = require('./draw.js');

function createAssets(P) {
  const images = {};
  let total = 0, loaded = 0, started = false;
  return {
    start() {
      if (started) return;
      started = true;
      const fonts = {};
      for (const cat in LISTS) {
        const L = LISTS[cat];
        for (const face in L.fonts || {}) {
          const fam = P.loadFont ? P.loadFont(L.fonts[face]) : null;
          if (fam) fonts[face] = fam;
        }
        for (const name in L.images || {}) {
          total++;
          if (!P.loadImage) { loaded++; continue; }
          P.loadImage(L.images[name], img => { if (img) images[cat + '/' + name] = img; loaded++; });
        }
      }
      setFonts(fonts);
    },
    progress: () => (total ? loaded / total : 1),
    ready: () => started && loaded >= total,
    img: name => images[name] || null,
  };
}

module.exports = { createAssets };
