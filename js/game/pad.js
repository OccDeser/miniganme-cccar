// 画板：一个零件一笔画完，抬手就定型。造车页和比赛里的“重画”都用它。
// 画板就是零件的实际大小（parts.padBox(role)：轮子 2×2 米，以轮轴为中心；车身 4.2×3 米，前后轴装在 (±AXLE_X, 0)），
// 屏幕上按比例放大。抬手时把这一笔交给 onStroke(spec, info)：spec 是 { pts }（米，y 向上），太短是 null；info.len 用了多少墨（米）。
// 再画一笔就是重画，旧的零件在新的一笔画完以前一直淡淡留着。
// 用法：
//   const pad = createPad(G, (spec, info) => {...})
//   pad.layout(area, role)              在 area 里放一块 role 的画板（保持比例、居中），返回画板的框
//   pad.touch(type, t, enabled, exclude)  触摸先交给它，返回 true 表示画板接管了这次触摸；exclude 是画板上不算画线的按钮
//   pad.draw(opt)                       opt.part 现在的零件（PartSpec），opt.wheels { rear, front } 车身画板上淡淡画出两个轮子，
//                                       opt.ghost 教程里照着画的淡线（点列，米），opt.hint 空白时的提示，opt.on 黄框
//   pad.ink()                           { used, max }：正在画的这一笔用了多少墨；没在画时 used 是 null
//   pad.toPx(x, y) / pad.toM(x, y)      米 ↔ 屏幕
//   pad.cur / pad.touchId               正在画的点列（米）/ 触摸 id（暂停菜单会把它们清掉）
const { COLOR, text, hit, drawShape, drawShapeFlat } = require('./draw.js');
const { board } = require('./ui.js');
const material = require('./material.js');
const C = require('../core/config.js');
const { padBox, inkMax, shapeOf, strokeSpec } = require('./parts.js');

const STEP = 0.02;   // 采样间隔（米）：手指挪这么远才记一个点

function createPad(G, onStroke) {
  const pad = {
    role: 'body', rect: null, box: padBox('body'), k: 1,
    cur: null, touchId: null, len: 0, full: false,
  };

  pad.reset = function () { pad.cur = null; pad.touchId = null; pad.len = 0; pad.full = false; };

  // 在 area 里放一块 role 的画板：保持零件的长宽比，居中
  pad.layout = function (area, role) {
    if (role && role !== pad.role && pad.cur) pad.reset();
    pad.role = role || pad.role;
    const B = pad.box = padBox(pad.role), bw = B.x1 - B.x0, bh = B.y1 - B.y0;
    const k = Math.max(10, Math.min(area.w / bw, area.h / bh));
    const w = Math.round(bw * k), h = Math.round(bh * k);
    pad.k = w / bw;
    pad.rect = { x: Math.round(area.x + (area.w - w) / 2), y: Math.round(area.y + (area.h - h) / 2), w, h };
    return pad.rect;
  };

  pad.toPx = (x, y) => [pad.rect.x + (x - pad.box.x0) * pad.k, pad.rect.y + (pad.box.y1 - y) * pad.k];
  pad.toM = (x, y) => {
    const B = pad.box;
    return [Math.max(B.x0, Math.min(B.x1, B.x0 + (x - pad.rect.x) / pad.k)), Math.max(B.y0, Math.min(B.y1, B.y1 - (y - pad.rect.y) / pad.k))];
  };
  pad.ink = () => ({ used: pad.cur ? pad.len : null, max: inkMax(pad.role) });

  function finish() {
    const pts = pad.cur, len = pad.len;
    pad.reset();
    onStroke(pts && pts.length >= 2 ? strokeSpec(pts) : null, { len });
  }

  pad.touch = function (type, t, enabled, exclude) {
    if (type === 'start') {
      if (!enabled || pad.touchId != null || !pad.rect || !hit(pad.rect, t.x, t.y)) return false;
      if (exclude && exclude.some(b => b && hit(b, t.x, t.y))) return false;
      pad.touchId = t.id; pad.cur = [pad.toM(t.x, t.y)]; pad.len = 0; pad.full = false;
      G.sfx('brush');   // 落笔，很轻
      return true;
    }
    if (t.id !== pad.touchId || !pad.cur) return false;
    if (type === 'move') {
      if (pad.full) return true;
      const p = pad.toM(t.x, t.y), last = pad.cur[pad.cur.length - 1], d = Math.hypot(p[0] - last[0], p[1] - last[1]);
      if (d < STEP) return true;
      const max = inkMax(pad.role);
      if (pad.len + d >= max) {
        // 墨用完：这一笔停在正好用完的地方，后面的不要
        const f = (max - pad.len) / d;
        pad.cur.push([last[0] + (p[0] - last[0]) * f, last[1] + (p[1] - last[1]) * f]);
        pad.len = max; pad.full = true;
        G.sfx('tap');
      } else { pad.cur.push(p); pad.len += d; }
      return true;
    }
    finish();
    return true;
  };

  // 笔画在屏幕上的宽度：和画完的零件一样粗
  const strokeWidth = () => C[pad.role === 'body' ? 'DRAW_BODY_TH' : 'DRAW_WHEEL_TH'] * 2 * pad.k;

  pad.draw = function (opt) {
    opt = opt || {};
    const ctx = G.ctx, r = pad.rect, B = pad.box, k = pad.k, body = pad.role === 'body';
    if (!r) return;
    const o = pad.toPx(0, 0);
    // 车身画板：十字线放在两轴连线中点，标出前后轴的安装点
    const mounts = body ? [-C.AXLE_X, C.AXLE_X].map(ax => [(ax - B.x0) / (B.x1 - B.x0), B.y1 / (B.y1 - B.y0)]) : null;
    board(ctx, r, { axle: !body, mounts, origin: [(o[0] - r.x) / r.w, (o[1] - r.y) / r.h], on: opt.on, label: opt.label });
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    // 车身画板上淡淡画出两个轮子，看得出车身和轮子的相对位置
    if (body && opt.wheels) {
      for (const [role, ax] of [['rear', -C.AXLE_X], ['front', C.AXLE_X]]) {
        const ws = shapeOf(opt.wheels[role], role);
        if (ws) drawShapeFlat(ctx, ws, o[0] + ax * k, o[1], k, { color: 'rgba(242,244,247,0.12)' });
      }
    }
    if (opt.ghost) {
      ctx.save();
      ctx.globalAlpha = 0.18;
      material.trail(ctx, opt.ghost.map(p => pad.toPx(p[0], p[1])), { width: Math.max(4, strokeWidth() * 0.9), color: '#F2F4F7' });
      ctx.restore();
    }
    // 现在的零件：画的时候淡下去，画完换成新的
    const sh = shapeOf(opt.part, pad.role);
    if (sh) {
      if (pad.cur) drawShapeFlat(ctx, sh, o[0], o[1], k, { color: 'rgba(242,244,247,0.18)' });
      else drawShape(ctx, sh, o[0], o[1], k, 0, null, 1, { shadow: false });
    } else if (!pad.cur && opt.hint) text(ctx, opt.hint, r.x + r.w / 2, r.y + r.h - 22, 13, COLOR.sub);
    if (pad.cur) drawLive(ctx);
    ctx.restore();
  };

  // 正在画的一笔 + 闭合提示：画得够长以后，起点画一个圈，笔尖回到圈里松手就首尾接上
  function drawLive(ctx) {
    const pts = pad.cur.map(p => pad.toPx(p[0], p[1])), a = pts[0], z = pts[pts.length - 1];
    if (pad.len > C.CLOSE_GAP * 5) {
      const R = C.CLOSE_GAP * pad.k, near = Math.hypot(z[0] - a[0], z[1] - a[1]) < R;
      ctx.save();
      ctx.beginPath(); ctx.arc(a[0], a[1], R, 0, Math.PI * 2);
      if (near) { ctx.fillStyle = 'rgba(242,194,48,0.22)'; ctx.fill(); }
      ctx.strokeStyle = near ? COLOR.accent : 'rgba(242,194,48,0.6)'; ctx.lineWidth = 1.5;
      if (!near && ctx.setLineDash) ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.restore();
      if (near) text(ctx, '松手闭合', a[0], a[1] - R - 10, 12, COLOR.accent);
    }
    material.trail(ctx, pts, { width: Math.max(4, strokeWidth()), color: pad.full ? '#F0A0A3' : '#F2F4F7', live: true });
  }

  return pad;
}

module.exports = { createPad };
