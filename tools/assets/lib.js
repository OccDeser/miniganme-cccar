// 素材生成的公用部分。每类素材一个脚本 tools/assets/<类>.js：
//   module.exports = function build(A) { const c = A.canvas(w, h); ...画...; A.save('名字', c); }
// A.save 存成 assets/<类>/名字.png（或 jpg），A.font 登记字体；跑完自动写 assets/<类>/list.js 清单。
// 游戏里用 G.assets.img('<类>/名字') 取图。
// 跑：node tools/make-assets.js（全部）或 node tools/make-assets.js ui（一类）
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

const ROOT = path.join(__dirname, '..', '..');

function category(cat) {
  const dir = path.join(ROOT, 'assets', cat);
  fs.mkdirSync(dir, { recursive: true });
  const images = {}, fonts = {}, sizes = {};
  const A = {
    cat, dir, ROOT, createCanvas, loadImage, GlobalFonts,
    canvas: (w, h) => createCanvas(Math.ceil(w), Math.ceil(h)),
    // fmt: 'png'（默认，带透明）或 'jpg'（不透明的大图，省空间）
    save(name, canvas, fmt, quality) {
      const ext = fmt === 'jpg' ? 'jpg' : 'png';
      const buf = ext === 'jpg' ? canvas.toBuffer('image/jpeg', quality || 85) : canvas.toBuffer('image/png');
      fs.writeFileSync(path.join(dir, name + '.' + ext), buf);
      images[name] = 'assets/' + cat + '/' + name + '.' + ext;
      sizes[name] = buf.length;
    },
    // 登记一张已经在 assets/<类>/ 下、这次不重画的图（只重画几张时，清单里照样有它）
    keep(name, file) {
      images[name] = 'assets/' + cat + '/' + file;
      sizes[name] = fs.statSync(path.join(dir, file)).size;
    },
    // 登记已经放在 assets/<类>/ 下的字体文件
    font(face, file) {
      fonts[face] = 'assets/' + cat + '/' + file;
      sizes[file] = fs.statSync(path.join(dir, file)).size;
    },
    done() {
      const lines = ['// 由 tools/assets/' + cat + '.js 生成，不要手改。node tools/make-assets.js ' + cat + ' 重新生成',
        'module.exports = ' + JSON.stringify({ images, fonts }, null, 2) + ';', ''];
      fs.writeFileSync(path.join(dir, 'list.js'), lines.join('\n'));
      const total = Object.values(sizes).reduce((a, b) => a + b, 0);
      console.log(cat + ': ' + Object.keys(sizes).length + ' 个文件，共 ' + (total / 1024).toFixed(0) + ' KB');
      return total;
    },
  };
  return A;
}

module.exports = { category, ROOT };
