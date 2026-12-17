// 写字板：收集笔画，停笔一会儿自动识别，给出候选字。
// 用法：const pad = createPad(G, (ch, fresh) => {...})；每帧 pad.update(dt)，画 pad.draw(rect, hint)。
// 触摸先交给 pad.touch(type, t, rect)，返回 true 表示写字板接管了这次触摸。
const { COLOR, text, roundRect, hit } = require('./draw.js');
const { btn } = require('./ui.js');

const RECOG_DELAY = 0.55;   // 停笔多久自动识别（秒）

function createPad(G, onPick) {
  const pad = {
    strokes: [], cur: null, touchId: null, timer: 0, cands: [], ghost: null, ghostT: 0,
    rect: null, clear: null,
  };

  pad.reset = function () {
    pad.strokes = []; pad.cur = null; pad.touchId = null; pad.timer = 0; pad.cands = []; pad.ghost = null;
  };

  // 写字板的位置：顶边 y，最低到 maxBottom
  pad.layout = function (y, maxBottom) {
    const size = Math.max(110, Math.min(G.W - 24, maxBottom - y));
    pad.rect = { x: (G.W - size) / 2, y, w: size, h: size };
    pad.clear = { x: pad.rect.x + pad.rect.w - 58, y: pad.rect.y + 6, w: 52, h: 30 };
    return pad.rect;
  };

  // exclude：写字板里不算写字的按钮区域
  pad.touch = function (type, t, enabled, exclude) {
    if (type === 'start') {
      if (!enabled || pad.touchId != null || !hit(pad.rect, t.x, t.y) || hit(pad.clear, t.x, t.y)) return false;
      if (exclude && exclude.some(b => hit(b, t.x, t.y))) return false;
      pad.touchId = t.id; pad.cur = [[t.x, t.y]]; pad.timer = 0;
      G.sfx('brush');   // 落笔，很轻
      return true;
    }
    if (t.id !== pad.touchId || !pad.cur) return false;
    if (type === 'move') {
      const last = pad.cur[pad.cur.length - 1];
      if (Math.hypot(t.x - last[0], t.y - last[1]) > 2) pad.cur.push([t.x, t.y]);
      return true;
    }
    if (pad.cur.length === 1) pad.cur.push([t.x + 1, t.y + 1]);
    pad.strokes.push(pad.cur);
    pad.cur = null; pad.touchId = null; pad.timer = RECOG_DELAY;
    return true;
  };

  // 点了“清除”就返回 true
  pad.tap = function (x, y) {
    if (pad.strokes.length && hit(pad.clear, x, y)) { pad.strokes = []; pad.timer = 0; return true; }
    return false;
  };

  pad.recognizeNow = function () {
    const strokes = pad.strokes;
    pad.ghost = strokes; pad.ghostT = 0.5;
    pad.strokes = [];
    if (!strokes.length) return;
    const res = G.rec.recognize(strokes, 6);
    if (!res.length) return;
    pad.cands = res.map(r => r.char);
    onPick(pad.cands[0], true);
  };

  pad.update = function (dt) {
    if (pad.timer > 0 && !pad.cur) { pad.timer -= dt; if (pad.timer <= 0) pad.recognizeNow(); }
    if (pad.ghostT > 0) pad.ghostT -= dt;
  };

  pad.draw = function (hint) {
    const ctx = G.ctx, p = pad.rect;
    roundRect(ctx, p.x, p.y, p.w, p.h, 12);
    ctx.fillStyle = COLOR.panel; ctx.fill();
    ctx.strokeStyle = COLOR.red; ctx.lineWidth = 2; ctx.stroke();
    ctx.save();
    ctx.strokeStyle = 'rgba(168,50,42,0.25)'; ctx.lineWidth = 1;
    if (ctx.setLineDash) ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + p.h / 2); ctx.lineTo(p.x + p.w, p.y + p.h / 2);
    ctx.moveTo(p.x + p.w / 2, p.y); ctx.lineTo(p.x + p.w / 2, p.y + p.h);
    ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.w, p.y + p.h);
    ctx.moveTo(p.x + p.w, p.y); ctx.lineTo(p.x, p.y + p.h);
    ctx.stroke();
    ctx.restore();
    if (!pad.strokes.length && !pad.cur && hint) text(ctx, hint, p.x + p.w / 2, p.y + p.h - 22, 13, COLOR.inkSoft);
    const ink = (list, alpha) => {
      ctx.strokeStyle = 'rgba(31,29,26,' + alpha + ')';
      ctx.lineWidth = Math.max(6, p.w * 0.035); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (const st of list) {
        ctx.beginPath();
        st.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
    };
    if (pad.ghost && pad.ghostT > 0) ink(pad.ghost, pad.ghostT);
    ink(pad.strokes, 1);
    if (pad.cur) ink([pad.cur], 1);
    if (pad.strokes.length) btn(G, pad.clear, '清除', { size: 13, fill: 'rgba(0,0,0,0.6)', r: 8, flat: true });
  };

  return pad;
}

module.exports = { createPad, RECOG_DELAY };
