// 白色工程原型材质：把零件的几何笔画（shape.segs + 半宽 th）画成试车场里的原型车零件。
// 零件可以是玩家一笔画完的任意形状（几十到上百个短段的平滑长折线，有尖角、弧线、自交、首尾相接的环），
// 也可以是 shape.js 规整过的汉字笔画。
// 纯计算 + 2D 画布，不依赖游戏、平台或引擎：微信小游戏的 Canvas、node 的 @napi-rs/canvas 都能用。
// 画出来的形状就是碰撞的形状：中线按 2th 宽一整条描出来，圆角连接、圆头（物理是每段一个盒子、两头伸出 0.9 th，
// 只在笔画两端的角上差一点），短段之间没有接缝和凸头。
//
// 光是世界固定的左上光，零件会翻滚，光不能跟着转。所以贴图分层烤：
//   底色层：哑光白 + 顺着笔画走的拉丝 + 发丝轮廓 + 碰撞测试标记（车身），跟着零件转；
//   光照层：零件局部 +x −x +y −y 四个方向，每层是“朝这个方向的边”的亮边（倒角的软亮 + 一道硬亮线）加上反方向的暗边。
//     每帧看局部 x、y 轴转到世界里以后哪头朝光，各挑一层按朝光的程度调透明度叠上去：朝光的边亮、背光的边暗，转到多少度都对；
//   螺栓、轮毂盖每帧直接画（几个小圆，高光固定在左上）；阴影是一张很小的轮廓图，放大（自然糊）画在右下。
// 一个零件 = 底色、四个光照层（每层是一个方向的亮边 + 反方向的暗边）、阴影，六张小画布。换零件时生成一次，每帧只画缓存。
//
// 坐标：shape 是米、y 向上；画到屏幕时 (x, y) 是刚体原点的屏幕位置，kk 每米多少个 ctx 单位，angle 物理角度（逆时针为正）。
//   geometry(shape)                     几何：折线（是不是闭合的环）、外框、螺栓位置、碰撞测试标记、轮毂大小（按 shape 缓存）
//   drawThumb(ctx, shape, x, y, w, h, opt)      零件缩略图：平涂画进方框（部位卡、图纸列表），小尺寸也清楚
//   renderPart(createCanvas, shape, dens, opt) → { canvases: { base, layers, shadow }, cw, ch, ox, oy, dens, lit, px, ms }
//       烤一个零件，每米 dens 像素。opt.canvases 复用的一套画布
//   drawPart(ctx, e, shape, x, y, kk, angle, opt)   画烤好的零件。opt.shadow false 不画阴影；opt.hub false 不画轮毂盖
//   drawShadow(ctx, e, x, y, kk, angle)              只画阴影（整车先画三个零件的阴影，免得阴影落在别的零件上）
//   drawDirect(ctx, shape, x, y, kk, angle, opt)     没有离屏画布时直接画（平涂 + 轮廓 + 螺栓，没有分方向的边光）
//   drawBolts / drawHub / drawLink                   螺栓、轮毂盖、车身到轮轴的连接件
//   linkAnchor(shape, ax, ay)                        连接件在车身上的起点：笔画中线上离轮轴最近的点
//   drawFlat(ctx, lines, x, y, k, color, width)      界面里的字：平涂、圆头、均匀线宽
//   trail(ctx, points, opt)                          画板的笔迹：白色技术笔，均匀线宽、圆头
//   createCache({ createCanvas, maxEntries, maxPixels }) → { part(shape, dens), stats(), clear() }  LRU 贴图缓存
//   tier(px)                                          尺寸档（每档差 2^(1/3) 倍，向上取）
// 只用基本的画布接口：路径、arc、渐变、drawImage、globalAlpha、globalCompositeOperation
// （destination-out、source-in、source-atop；不支持就退回没有边光的平涂）。

const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

// 指向光源的方向（世界坐标，y 向上）：左上
const LIGHT = (() => { const x = -0.55, y = 0.83, l = Math.hypot(x, y); return [x / l, y / l]; })();
// 阴影往哪边落（米，世界坐标 y 向上）：右下
const SHADOW_DX = 0.07, SHADOW_DY = -0.11, SHADOW_ALPHA = 0.34;

const PAL = {
  base: '#E9E9E4',        // 哑光白
  rim: '#8D929A',         // 发丝轮廓
  hi: '#FFFFFF',          // 朝光的边
  dark: '#4A4E56',        // 背光的边
  boltRim: '#3A3F46', boltFace: '#AEB4BC',
  yellow: '#F2C230', black: '#16181C',
  steel: '#7F8791', steelHi: '#D9DDE2', steelLo: '#41464E',
  shadow: '#070B12',
};
const LIT_ALPHA = 0.9;   // 光照层最浓多少（正对着光、或正背着光的时候）

function hash32(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}
function rng(seed) {
  let s = hash32(seed >>> 0) || 0x9e3779b9;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
function strHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
// 0–1024 字形中线的指纹（界面字形缓存用）
function strokesKey(strokes) {
  let h = 2166136261 ^ strokes.length;
  for (const s of strokes) {
    h = Math.imul(h ^ s.length, 16777619);
    for (const p of s) { h = Math.imul(h ^ (p[0] * 7 | 0), 16777619); h = Math.imul(h ^ (p[1] * 13 | 0), 16777619); }
  }
  return h >>> 0;
}

// 设置合成方式；不支持就返回 false
function setComposite(ctx, op) {
  ctx.globalCompositeOperation = op;
  const ok = ctx.globalCompositeOperation === op;
  if (!ok) ctx.globalCompositeOperation = 'source-over';
  return ok;
}

// ---------- 几何 ----------
// segs（[x0,y0,x1,y1]）里首尾相接的段拼回折线，拐角才能斜接
function polylines(segs) {
  const out = [];
  let cur = null;
  for (const s of segs) {
    if (cur) {
      const l = cur[cur.length - 1];
      if (Math.abs(l[0] - s[0]) < 1e-6 && Math.abs(l[1] - s[1]) < 1e-6) { cur.push([s[2], s[3]]); continue; }
    }
    cur = [[s[0], s[1]], [s[2], s[3]]];
    out.push(cur);
  }
  return out;
}

// 折线描成路径：p → (ox + x·sx, oy + y·sy)
function trace(ctx, lines, ox, oy, sx, sy) {
  ctx.beginPath();
  for (const l of lines) {
    ctx.moveTo(ox + l[0][0] * sx, oy + l[0][1] * sy);
    for (let i = 1; i < l.length; i++) ctx.lineTo(ox + l[i][0] * sx, oy + l[i][1] * sy);
  }
}

// 折线的弧长表、是不是闭合的环（首尾离得比半宽近，且够长）
function lineInfo(l, th) {
  const cum = [0];
  for (let i = 1; i < l.length; i++) cum.push(cum[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
  const len = cum[cum.length - 1], a = l[0], b = l[l.length - 1];
  return { cum, len, closed: l.length > 3 && len > th * 8 && Math.hypot(a[0] - b[0], a[1] - b[1]) < th * 1.5 };
}
// 折线上弧长 s 处的点和切向
function pointAt(l, cum, s) {
  let i = 1;
  while (i < l.length - 1 && cum[i] < s) i++;
  const a = l[i - 1], b = l[i], d = cum[i] - cum[i - 1] || 1e-9, t = clamp((s - cum[i - 1]) / d, 0, 1);
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, a: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}
// 道格拉斯-普克简化，返回保留的点序号（找“近似直的一段”用）
function dpIdx(p, eps) {
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack = [0, p.length - 1];
  while (stack.length) {
    const j = stack.pop(), i = stack.pop();
    const a = p[i], b = p[j], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    let m = 0, k = -1;
    for (let q = i + 1; q < j; q++) {
      const d = Math.abs((b[0] - a[0]) * (a[1] - p[q][1]) - (a[0] - p[q][0]) * (b[1] - a[1])) / L;
      if (d > m) { m = d; k = q; }
    }
    if (k >= 0 && m > eps) { keep[k] = 1; stack.push(i, k, k, j); }
  }
  const out = [];
  for (let i = 0; i < p.length; i++) if (keep[i]) out.push(i);
  return out;
}

// 画出来的外框（米）：中线的点外扩半宽（圆头、圆角）
function extent(lines, th) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lines) for (const p of l) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  if (x0 === Infinity) { x0 = y0 = x1 = y1 = 0; }
  return { x0: x0 - th, y0: y0 - th, x1: x1 + th, y1: y1 + th };
}

// 碰撞测试标记的位置：最长的近似直段的中间（离笔画两头至少 1.6 th）；直段都太短就放在离几何中心最近的笔画上
function markerSpot(lines, infos, th, box) {
  let best = null;
  lines.forEach((l, li) => {
    const inf = infos[li], idx = dpIdx(l, th * 0.3);
    for (let q = 1; q < idx.length; q++) {
      const i = idx[q - 1], j = idx[q], chord = Math.hypot(l[j][0] - l[i][0], l[j][1] - l[i][1]);
      const s = (inf.cum[i] + inf.cum[j]) / 2;
      if (!inf.closed && (s < th * 1.6 || s > inf.len - th * 1.6)) continue;
      // 差不多长的取高的（看得见）
      const y = (l[i][1] + l[j][1]) / 2;
      if (!best || chord > best.chord * 1.06 || (chord > best.chord * 0.94 && y > best.y)) best = { chord, li, s, y };
    }
  });
  if (best && best.chord >= th * 3.5) {
    const p = pointAt(lines[best.li], infos[best.li].cum, best.s);
    return { x: p.x, y: p.y, a: p.a };
  }
  // 离几何中心最近的笔画上的点（按弧长每 th/2 取一个）
  const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
  let spot = null, bd = Infinity;
  lines.forEach((l, li) => {
    const inf = infos[li];
    for (let s = inf.closed ? 0 : Math.min(th * 1.6, inf.len / 2); s <= (inf.closed ? inf.len : Math.max(inf.len / 2, inf.len - th * 1.6)); s += th * 0.5) {
      const p = pointAt(l, inf.cum, s), d = Math.hypot(p.x - cx, p.y - cy);
      if (d < bd) { bd = d; spot = p; }
    }
  });
  return spot;
}

const geoCache = new WeakMap();
function geometry(shape) {
  let g = geoCache.get(shape);
  if (g) return g;
  const th = shape.th, lines = polylines(shape.segs), wheel = shape.role === 'wheel';
  const infos = lines.map(l => lineInfo(l, th));
  const box = extent(lines, th);
  const hubR = wheel ? Math.max(0.12, th * 0.95) : 0;
  const boltR = Math.max(0.03, th * 0.2);
  // 碰撞测试标记：只贴车身
  let marker = null;
  if (!wheel && lines.length) {
    const p = markerSpot(lines, infos, th, box);
    if (p) marker = { x: p.x, y: p.y, a: p.a, r: th * 0.7 };
  }
  // 螺栓：开口的笔画两头各一个；闭合的环没有端点，在环上均匀放 2–4 个。笔画多（汉字）就不加
  let bolts = [];
  if (lines.length <= 6) {
    const add = (x, y) => {
      if (bolts.some(q => Math.hypot(q[0] - x, q[1] - y) < th * 1.3)) return;
      if (marker && Math.hypot(marker.x - x, marker.y - y) < marker.r + boltR * 2.5) return;
      if (wheel && Math.hypot(x, y) < hubR + boltR * 2) return;
      bolts.push([x, y]);
    };
    lines.forEach((l, li) => {
      const inf = infos[li];
      if (!inf.closed) { add(l[0][0], l[0][1]); add(l[l.length - 1][0], l[l.length - 1][1]); return; }
      const n = inf.len < th * 16 ? 2 : inf.len < th * 30 ? 3 : 4;
      // 从环上最高的点起，均匀分
      let top = 0;
      for (let i = 1; i < l.length; i++) if (l[i][1] > l[top][1]) top = i;
      for (let i = 0; i < n; i++) {
        const p = pointAt(l, inf.cum, (inf.cum[top] + inf.len * (i + 0.5) / n) % inf.len);
        add(p.x, p.y);
      }
    });
    if (bolts.length > 12) bolts = [];
  }
  g = { lines, infos, th, wheel, box, marker, bolts, boltR, hubR, seed: strHash((shape.char || '') + (shape.role || '') + shape.segs.length) };
  geoCache.set(shape, g);
  return g;
}

// ---------- 烤贴图 ----------
// 临时画布（掩码、边缘层的中间结果），按画布工厂各留两张，只长不缩
const scratchOf = new WeakMap();
function scratch(createCanvas, i, w, h) {
  let s = scratchOf.get(createCanvas);
  if (!s) { s = []; scratchOf.set(createCanvas, s); }
  let c = s[i];
  if (!c || c.width < w || c.height < h) {
    const W = Math.max(w, c ? c.width : 0), H = Math.max(h, c ? c.height : 0);
    if (c) { c.width = W; c.height = H; } else c = createCanvas(W, H);
    s[i] = c;
  }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w + 2, h + 2);
  return c;
}
function canvasOf(createCanvas, reuse, w, h) {
  if (reuse) {
    if (reuse.width !== w) reuse.width = w;
    if (reuse.height !== h) reuse.height = h;
    return reuse;
  }
  return createCanvas(w, h);
}

// 零件的轮廓：一整条描出来，圆角连接、圆头，线宽 2th（短段之间没有接缝）
function strokeShape(ctx, g, ox, oy, dens, width, color) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.lineWidth = width; ctx.strokeStyle = color;
  trace(ctx, g.lines, ox, oy, dens, -dens);
  ctx.stroke();
}

// 拉丝：顺着笔画走的细线（中线往两侧平移的几条“车道”，每条分几截、浓淡不一），很淡，只是让白色不死板。
// 笔画在急弯（转角超过约 50°）处断开分别画，车道才不会在尖角里交叉。用 source-atop 画，只落在已经画了的地方
function brushed(ctx, g, ox, oy, dens) {
  const r = rng(g.seed), th = g.th, W = th * 2 * dens;
  ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(0.6, dens * 0.006);
  const lanes = Math.max(3, Math.round(W / 2));
  const runs = [];
  for (const l of g.lines) {
    let cur = [l[0]];
    for (let i = 1; i < l.length; i++) {
      cur.push(l[i]);
      if (i < l.length - 1) {
        const a1 = Math.atan2(l[i][1] - l[i - 1][1], l[i][0] - l[i - 1][0]), a2 = Math.atan2(l[i + 1][1] - l[i][1], l[i + 1][0] - l[i][0]);
        if (Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))) > 0.87) { runs.push(cur); cur = [l[i]]; }
      }
    }
    if (cur.length > 1) runs.push(cur);
  }
  for (const l of runs) {
    const n = l.length, cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]));
    const len = cum[n - 1];
    // 每个点的法向：相邻两段法向的平均
    const nx = new Float64Array(n), ny = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let x = 0, y = 0;
      for (const j of [i - 1, i]) {
        if (j < 0 || j >= n - 1) continue;
        const dx = l[j + 1][0] - l[j][0], dy = l[j + 1][1] - l[j][1], L = Math.hypot(dx, dy) || 1e-9;
        x += -dy / L; y += dx / L;
      }
      const L = Math.hypot(x, y) || 1;
      nx[i] = x / L; ny[i] = y / L;
    }
    let ci = 1;
    const at = (s, off) => {   // 弧长 s（两头可以超出，盖住圆头）、平移 off 处的像素坐标；同一条车道里 s 只增不减，游标接着往后找
      if (ci > 1 && cum[ci - 1] > s) ci = 1;
      while (ci < n - 1 && cum[ci] < s) ci++;
      const i = ci;
      const a = l[i - 1], b = l[i], d = cum[i] - cum[i - 1] || 1e-9, t = (s - cum[i - 1]) / d;
      const tt = clamp(t, 0, 1), mx = nx[i - 1] + (nx[i] - nx[i - 1]) * tt, my = ny[i - 1] + (ny[i] - ny[i - 1]) * tt;
      return [ox + (a[0] + (b[0] - a[0]) * t + mx * off) * dens, oy - (a[1] + (b[1] - a[1]) * t + my * off) * dens];
    };
    for (let j = 0; j < lanes; j++) {
      const off = (-1 + 2 * (j + 0.2 + r() * 0.6) / lanes) * th;
      let s = -th * 0.8;
      while (s < len + th * 0.8) {
        const s1 = Math.min(len + th * 0.8, s + Math.max(th * 2, (0.2 + r() * 0.6) * len));
        const light = r() < 0.6, al = light ? 0.04 + r() * 0.07 : 0.02 + r() * 0.03;
        ctx.strokeStyle = light ? 'rgba(255,255,255,' + al.toFixed(3) + ')' : 'rgba(110,112,110,' + al.toFixed(3) + ')';
        ctx.beginPath();
        let p = at(s, off);
        ctx.moveTo(p[0], p[1]);
        for (let i = 1; i < n - 1; i++) if (cum[i] > s && cum[i] < s1) { p = at(cum[i], off); ctx.lineTo(p[0], p[1]); }
        p = at(s1, off); ctx.lineTo(p[0], p[1]);
        ctx.stroke();
        s = s1 + r() * th * 0.6;
      }
    }
  }
}

// 黑黄四分圆的碰撞测试标记，画在 (x, y)（ctx 单位，y 向下），半径 r，转 rot 弧度
function crashMark(ctx, x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = PAL.black;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PAL.yellow;
  const ri = r * 0.84;
  for (const q of [0, Math.PI]) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, ri, q - Math.PI / 2, q); ctx.closePath(); ctx.fill(); }
  ctx.restore();
}

// 底色层（不支持合成时也用它，只是没有拉丝）
function paintBase(ctx, g, ox, oy, dens, composite) {
  const W = g.th * 2 * dens, rim = clamp(dens * 0.012, 0.8, 1.6);
  strokeShape(ctx, g, ox, oy, dens, W, PAL.rim);
  strokeShape(ctx, g, ox, oy, dens, W - rim * 2, PAL.base);
  if (composite && setComposite(ctx, 'source-atop')) {
    brushed(ctx, g, ox, oy, dens);
    ctx.globalCompositeOperation = 'source-over';
  }
  if (g.marker) {
    const m = g.marker;
    crashMark(ctx, ox + m.x * dens, oy - m.y * dens, m.r * dens, -m.a);
  }
}

// 局部方向：+x −x +y −y（贴图像素里 y 向下）。i ^ 1 是反方向
const DIRS = [[1, 0], [-1, 0], [0, -1], [0, 1]];
const DARK_REL = 0.8;   // 暗边相对亮边的浓度（烤在同一层里，每帧一起调透明度）

// 一个零件的画布：底色、四个光照层、阴影，各一张小画布（比从大图集里截一块画快得多）
function canvasSet(createCanvas, reuse, cw, ch, sw, sh) {
  const r = reuse || {};
  return {
    base: canvasOf(createCanvas, r.base, cw, ch),
    layers: [0, 1, 2, 3].map(i => canvasOf(createCanvas, r.layers && r.layers[i], cw, ch)),
    shadow: canvasOf(createCanvas, r.shadow, sw, sh),
  };
}
function fresh(c, w, h) {
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, w, h);
  return g;
}

function renderPart(createCanvas, shape, dens, opt) {
  const t0 = now();
  opt = opt || {};
  const g = geometry(shape), b = g.box;
  const pad = 3;
  const cw = Math.ceil((b.x1 - b.x0) * dens) + pad * 2, ch = Math.ceil((b.y1 - b.y0) * dens) + pad * 2;
  const ox = -b.x0 * dens + pad, oy = b.y1 * dens + pad;
  const sd = Math.max(4, dens * 0.16), spad = 3;
  const sw = Math.ceil((b.x1 - b.x0) * sd) + spad * 2, sh = Math.ceil((b.y1 - b.y0) * sd) + spad * 2;
  const set = canvasSet(createCanvas, opt.canvases, cw, ch, sw, sh);
  const B = fresh(set.base, cw, ch);
  const composite = setComposite(B, 'source-over');
  paintBase(B, g, ox, oy, dens, composite);

  // 光照层：掩码减去“往这个方向挪 t 像素的掩码”，留下朝这个方向的边。
  //   软边：挪到约三成笔画宽，透明度按 (1 − 深度/宽)^1.6 渐淡（边上最浓），像型材倒了圆角的棱，中间是平的面；
  //   硬边：挪一两个像素，朝光的边上一道清楚的亮线。
  // 某个方向朝光时，反方向一定背光，权重一样：所以第 i 层 = 方向 i 的亮边（硬边 + 0.5 × 软边，白）
  //   + 反方向的暗边（软边 × DARK_REL，暗灰），每帧只画两层
  let lit = false;
  const W = g.th * 2 * dens;
  if (composite) {
    const L = set.layers.map(c => fresh(c, cw, ch));
    const M = scratch(createCanvas, 0, cw, ch), mg = M.getContext('2d');
    strokeShape(mg, g, ox, oy, dens, W, '#fff');
    const S = scratch(createCanvas, 1, cw, ch), sg2 = S.getContext('2d');
    const H = scratch(createCanvas, 2, cw, ch), hg = H.getContext('2d');
    const dSoft = clamp(W * 0.3, 2, 30), nSoft = clamp(Math.ceil(dSoft / 1.4), 2, 10), dHard = clamp(W * 0.07, 1, 2.6);
    lit = setComposite(sg2, 'destination-out') && setComposite(hg, 'source-in');
    // 把掩码挪 steps 里的每一步（[距离, 透明度]）擦掉，留下朝 (nx, ny) 的边
    const erode = (cg, nx, ny, steps) => {
      cg.globalCompositeOperation = 'source-over'; cg.globalAlpha = 1;
      cg.clearRect(0, 0, cw + 2, ch + 2);
      cg.drawImage(M, 0, 0, cw, ch, 0, 0, cw, ch);
      cg.globalCompositeOperation = 'destination-out';
      for (const [t, a] of steps) { cg.globalAlpha = a; cg.drawImage(M, 0, 0, cw, ch, -t * nx, -t * ny, cw, ch); }
      cg.globalAlpha = 1;
    };
    const soft = [], hard = [[dHard * 0.5, 0.5], [dHard, 1]];
    // 第 j 步擦掉多少：剩下的 = 目标轮廓在这一步的值 / 上一步的值
    const prof = t => Math.pow(Math.max(0, 1 - t / dSoft), 1.6);
    for (let j = 1; j <= nSoft; j++) { const ta = dSoft * (j - 1) / nSoft, tb = dSoft * j / nSoft; soft.push([tb, j === nSoft ? 1 : 1 - prof(tb) / prof(ta)]); }
    const put = (src, cg, color, dst, alpha) => {
      cg.globalCompositeOperation = 'source-in'; cg.globalAlpha = 1;
      cg.fillStyle = color; cg.fillRect(0, 0, cw, ch);
      dst.globalAlpha = alpha;
      dst.drawImage(src, 0, 0, cw, ch, 0, 0, cw, ch);
      dst.globalAlpha = 1;
    };
    for (let i = 0; lit && i < 4; i++) {
      const [nx, ny] = DIRS[i];
      erode(sg2, nx, ny, soft);
      erode(hg, nx, ny, hard);
      put(S, sg2, PAL.dark, L[i ^ 1], DARK_REL);
      put(S, sg2, PAL.hi, L[i], 0.5);
      put(H, hg, PAL.hi, L[i], 1);
    }
    sg2.globalCompositeOperation = 'source-over'; hg.globalCompositeOperation = 'source-over';
  }

  // 阴影：小图，画的时候放大，边自然就糊了
  const SG = fresh(set.shadow, sw, sh);
  strokeShape(SG, g, -b.x0 * sd + spad, b.y1 * sd + spad, sd, g.th * 2 * sd, PAL.shadow);

  return {
    canvases: set, cw, ch, ox, oy, dens, lit, px: cw * ch * 5 + sw * sh,
    shadow: { w: sw, h: sh, ox: -b.x0 * sd + spad, oy: b.y1 * sd + spad, dens: sd },
    ms: now() - t0,
  };
}

// ---------- 每帧画 ----------
function drawShadow(ctx, e, x, y, kk, angle) {
  const s = e.shadow, f = kk / s.dens;
  ctx.save();
  ctx.globalAlpha *= SHADOW_ALPHA;
  ctx.translate(x + SHADOW_DX * kk, y - SHADOW_DY * kk);
  ctx.rotate(-(angle || 0));
  ctx.scale(f, f);
  ctx.drawImage(e.canvases.shadow, -s.ox, -s.oy);
  ctx.restore();
}

function drawPart(ctx, e, shape, x, y, kk, angle, opt) {
  opt = opt || {};
  angle = angle || 0;
  const g = geometry(shape), f = kk / e.dens, a0 = ctx.globalAlpha;
  if (opt.shadow !== false) drawShadow(ctx, e, x, y, kk, angle);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(-angle); ctx.scale(f, f);
  ctx.drawImage(e.canvases.base, -e.ox, -e.oy);
  if (e.lit) {
    // 局部 +x、+y 转到世界里朝哪儿，和光的方向点乘：正的画这个方向的层，负的画反方向的层
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const wx = ca * LIGHT[0] + sa * LIGHT[1], wy = -sa * LIGHT[0] + ca * LIGHT[1];
    for (const [w, i] of [[wx, 0], [wy, 2]]) {
      if (Math.abs(w) < 0.03) continue;
      ctx.globalAlpha = a0 * LIT_ALPHA * Math.pow(Math.abs(w), 0.75);
      ctx.drawImage(e.canvases.layers[w > 0 ? i : i + 1], -e.ox, -e.oy);
    }
    ctx.globalAlpha = a0;
  }
  ctx.restore();
  drawBolts(ctx, g, x, y, kk, angle);
  if (g.wheel && opt.hub !== false) drawHub(ctx, x, y, g.hubR * kk, angle);
}

// 螺栓：暗圈 + 浅色螺帽 + 左上一点高光，三遍各一个路径
function drawBolts(ctx, g, x, y, kk, angle) {
  if (!g.bolts.length) return;
  const r = g.boltR * kk;
  if (r < 0.5) return;
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const P = g.bolts.map(p => [x + (p[0] * ca - p[1] * sa) * kk, y - (p[0] * sa + p[1] * ca) * kk]);
  const pass = (dx, dy, rr, color) => {
    ctx.beginPath();
    for (const p of P) { ctx.moveTo(p[0] + dx + rr, p[1] + dy); ctx.arc(p[0] + dx, p[1] + dy, rr, 0, Math.PI * 2); }
    ctx.fillStyle = color; ctx.fill();
  };
  pass(r * 0.12, r * 0.16, r, PAL.boltRim);
  pass(-r * 0.06, -r * 0.06, r * 0.72, PAL.boltFace);
  if (r > 1.2) pass(-r * 0.28, -r * 0.3, r * 0.28, 'rgba(255,255,255,0.9)');
}

// 轮毂盖：钢圈（高光在左上，不跟着转）+ 跟着轮子转的黑黄标记，看得出轮子在转
const hubGrad = new Map();
function drawHub(ctx, x, y, r, angle) {
  if (r < 1) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(7,11,18,0.3)';
  ctx.beginPath(); ctx.arc(r * 0.14, r * 0.2, r * 1.04, 0, Math.PI * 2); ctx.fill();
  const key = Math.round(r * 4);
  let gr = hubGrad.get(key);
  if (!gr) {
    gr = ctx.createRadialGradient(-r * 0.38, -r * 0.42, r * 0.05, 0, 0, r);
    gr.addColorStop(0, '#FFFFFF'); gr.addColorStop(0.5, '#C8CCD2'); gr.addColorStop(1, '#6B727C');
    if (hubGrad.size > 64) hubGrad.clear();
    hubGrad.set(key, gr);
  }
  ctx.fillStyle = gr;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = Math.max(0.5, r * 0.07); ctx.strokeStyle = 'rgba(28,31,37,0.75)'; ctx.stroke();
  crashMark(ctx, 0, 0, r * 0.6, -(angle || 0));
  ctx.fillStyle = '#2A2E35';
  ctx.beginPath(); ctx.arc(0, 0, Math.max(0.6, r * 0.11), 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// 连接件在车身上的起点：笔画中线上离轮轴 (ax, ay) 最近的点（米，车身局部）。
// 物理里轮轴是钉死在车身上的：车身底边平的，连接件就是水平的一小截；底边一头翘起来（比如一条腿伸得更低），
// 那一头离轮轴本来就有高度差，连接件斜着连过去，画的就是物理里的样子
function linkAnchor(shape, ax, ay) {
  let best = null, bd = Infinity;
  for (const s of shape.segs) {
    const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy || 1e-12;
    const u = clamp(((ax - s[0]) * dx + (ay - s[1]) * dy) / l2, 0, 1), px = s[0] + dx * u, py = s[1] + dy * u;
    const d = Math.hypot(ax - px, ay - py);
    if (d < bd) { bd = d; best = [px, py]; }
  }
  return best || [0, ay];
}

// 连接件：车身局部 (xa, ya) 到 (xb, yb)（米，y 向上）的一根扁钢，够长的话中段一个黄色减震套。
// (x, y) 车身原点的屏幕位置，kk 每米 ctx 单位，angle 车身角度
function drawLink(ctx, x, y, kk, angle, xa, ya, xb, yb) {
  const len = Math.hypot(xb - xa, yb - ya);
  if (len < 0.02) return;
  const hw = 0.045, a = Math.atan2(yb - ya, xb - xa);
  ctx.save();
  ctx.translate(x, y); ctx.rotate(-(angle || 0)); ctx.scale(kk, -kk);
  ctx.translate(xa, ya); ctx.rotate(a);
  // 扁钢的上沿（局部 +y）转到世界里朝不朝光
  const up = -Math.sin((angle || 0) + a) * LIGHT[0] + Math.cos((angle || 0) + a) * LIGHT[1];
  const hiSide = up > 0 ? PAL.steelHi : PAL.steelLo, loSide = up > 0 ? PAL.steelLo : PAL.steelHi;
  ctx.fillStyle = PAL.steel; ctx.fillRect(0, -hw, len, hw * 2);
  ctx.fillStyle = hiSide; ctx.fillRect(0, hw * 0.45, len, hw * 0.55);
  ctx.fillStyle = loSide; ctx.fillRect(0, -hw, len, hw * 0.55);
  if (len > 0.32) {
    const sl = Math.min(0.32, len * 0.45), sc = len * 0.45, sh = 0.075;
    ctx.fillStyle = PAL.yellow; ctx.fillRect(sc - sl / 2, -sh, sl, sh * 2);
    ctx.fillStyle = 'rgba(20,20,20,0.38)';
    const n = Math.max(3, Math.round(sl / 0.05));
    for (let i = 1; i < n; i++) ctx.fillRect(sc - sl / 2 + sl * i / n - 0.006, -sh, 0.012, sh * 2);
    ctx.fillStyle = up > 0 ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.3)'; ctx.fillRect(sc - sl / 2, sh * 0.5, sl, sh * 0.5);
  }
  ctx.restore();
}

// 没有离屏画布时：平涂 + 轮廓 + 螺栓（每帧画路径，没有分方向的边光）
function drawDirect(ctx, shape, x, y, kk, angle, opt) {
  opt = opt || {};
  const g = geometry(shape);
  angle = angle || 0;
  ctx.save();
  ctx.translate(x, y); ctx.rotate(-angle);
  if (opt.shadow !== false) {
    ctx.save();
    ctx.globalAlpha *= SHADOW_ALPHA * 0.6;
    ctx.rotate(angle); ctx.translate(SHADOW_DX * kk, -SHADOW_DY * kk); ctx.rotate(-angle);
    strokeShape(ctx, g, 0, 0, kk, g.th * 2 * kk, PAL.shadow);
    ctx.restore();
  }
  paintBase(ctx, g, 0, 0, kk, false);
  ctx.restore();
  drawBolts(ctx, g, x, y, kk, angle);
  if (g.wheel && opt.hub !== false) drawHub(ctx, x, y, g.hubR * kk, angle);
}

// ---------- 零件缩略图 ----------
// 零件放进方框 (x, y, w, h) 的比例和原点：轮子以轮心（转轴）居中、按最远的笔画定大小；车身按外框居中。
// 返回 { k 每米 ctx 单位, x, y 零件原点的位置 }
function thumbFit(shape, x, y, w, h, pad) {
  const g = geometry(shape), b = g.box;
  if (pad == null) pad = Math.min(w, h) * 0.1;
  if (g.wheel) {
    const R = Math.max(-b.x0, b.x1, -b.y0, b.y1) || 1;
    return { k: (Math.min(w, h) - pad * 2) / (2 * R), x: x + w / 2, y: y + h / 2 };
  }
  const k = Math.min((w - pad * 2) / (b.x1 - b.x0 || 1), (h - pad * 2) / (b.y1 - b.y0 || 1));
  return { k, x: x + w / 2 - (b.x0 + b.x1) / 2 * k, y: y + h / 2 + (b.y0 + b.y1) / 2 * k };
}
// 平涂缩略图（部位卡、图纸列表）：线宽按比例，太细就加到 opt.minWidth（默认 1.6）免得小图看不清。
// opt.color 默认 '#F2F4F7'；opt.pad 留边（默认短边的 10%）；opt.outline 先描一圈这个颜色的边（浅底上用）；
// 轮子默认画出轮心（opt.axle false 不画），安全黄小圆点，看得出绕哪儿转
function drawThumb(ctx, shape, x, y, w, h, opt) {
  opt = opt || {};
  const g = geometry(shape), f = thumbFit(shape, x, y, w, h, opt.pad);
  const lw = Math.max(opt.minWidth || 1.6, g.th * 2 * f.k);
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (opt.outline) {
    ctx.lineWidth = lw + 2; ctx.strokeStyle = opt.outline;
    trace(ctx, g.lines, f.x, f.y, f.k, -f.k); ctx.stroke();
  }
  ctx.lineWidth = lw; ctx.strokeStyle = opt.color || '#F2F4F7';
  trace(ctx, g.lines, f.x, f.y, f.k, -f.k); ctx.stroke();
  if (g.wheel && opt.axle !== false) {
    const r = Math.max(1.6, lw * 0.55);
    ctx.fillStyle = opt.outline || 'rgba(10,14,20,0.85)';
    ctx.beginPath(); ctx.arc(f.x, f.y, r + 1, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = opt.accent || PAL.yellow;
    ctx.beginPath(); ctx.arc(f.x, f.y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  return f;
}

// ---------- 界面里的字、写字板的笔迹 ----------
// lines：折线（任意单位），画到 (x + px·k, y + py·k)；平涂、圆头、均匀线宽
function drawFlat(ctx, lines, x, y, k, color, width) {
  if (!lines || !lines.length) return;
  ctx.save();
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.lineWidth = width; ctx.strokeStyle = color;
  trace(ctx, lines, x, y, k, k);
  ctx.stroke();
  ctx.restore();
}

// 写字板：白色技术笔。均匀线宽、圆头，折线用中点二次曲线连顺；底下垫一道很淡的暗边，浅底上也看得见。
// opt.width 线宽；opt.color；opt.alpha；opt.live 笔还按着（笔尖一点微光）
function trail(ctx, points, opt) {
  opt = opt || {};
  if (!points || !points.length) return;
  const width = opt.width || 8, color = opt.color || '#F2F4F7';
  ctx.save();
  if (opt.alpha != null) ctx.globalAlpha *= opt.alpha;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const path = () => {
    ctx.beginPath();
    const p0 = points[0];
    ctx.moveTo(p0[0], p0[1]);
    if (points.length === 1) { ctx.lineTo(p0[0] + 0.01, p0[1]); return; }
    for (let i = 1; i < points.length - 1; i++) {
      const p = points[i], q = points[i + 1];
      ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    }
    const pl = points[points.length - 1];
    ctx.lineTo(pl[0], pl[1]);
  };
  path();
  ctx.strokeStyle = opt.under || 'rgba(8,12,18,0.3)'; ctx.lineWidth = width + Math.max(2, width * 0.22); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  if (opt.live) {
    const p = points[points.length - 1];
    ctx.globalAlpha *= 0.22;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(p[0], p[1], width * 1.15, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// ---------- LRU 贴图缓存 ----------
// 每个零件 6 张小画布（底色、四个光照层、阴影）；淘汰的整套留着给下一个零件复用，不反复建画布
function createCache(o) {
  const createCanvas = o.createCanvas;
  const maxEntries = o.maxEntries || 15, maxPixels = o.maxPixels || 3e6;
  const map = new Map(), pool = [], ids = new WeakMap();
  let pixels = 0, seq = 0, broken = false;
  const st = { hits: 0, misses: 0, buildMs: 0, maxBuildMs: 0, evicted: 0 };
  function put(key, e) {
    map.set(key, e);
    pixels += e.px;
    st.misses++; st.buildMs += e.ms; if (e.ms > st.maxBuildMs) st.maxBuildMs = e.ms;
    while ((map.size > maxEntries || pixels > maxPixels) && map.size > 1) {
      const k = map.keys().next().value, old = map.get(k);
      map.delete(k); pixels -= old.px; st.evicted++;
      if (pool.length < 3) pool.push(old.canvases);
    }
    return e;
  }
  return {
    // dens：每米多少像素（建议先用 tier() 取整）
    part(shape, dens) {
      let id = ids.get(shape);
      if (!id) { id = ++seq; ids.set(shape, id); }
      const key = id + '|' + dens.toFixed(1);
      const e = map.get(key);
      if (e) { map.delete(key); map.set(key, e); st.hits++; return e; }
      if (broken) return null;
      try { return put(key, renderPart(createCanvas, shape, dens, { canvases: pool.pop() })); } catch (err) { broken = true; return null; }
    },
    stats: () => Object.assign({ entries: map.size, pixels, pool: pool.length, broken }, st),
    clear() { for (const e of map.values()) if (pool.length < 3) pool.push(e.canvases); map.clear(); pixels = 0; },
  };
}

// 尺寸档：每档相差 2^(1/3) 倍，向上取（贴图只缩小不放大）
function tier(v) {
  return Math.pow(2, Math.ceil(Math.log2(Math.max(v, 4)) * 3 - 0.08) / 3);
}

module.exports = {
  LIGHT, PAL, geometry, polylines, renderPart, drawPart, drawShadow, drawDirect, drawBolts, drawHub, drawLink, linkAnchor,
  crashMark, thumbFit, drawThumb, drawFlat, trail, createCache, tier, strokesKey,
};
