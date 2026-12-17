// 画游戏世界：远山、雨区、地面、道具箱、车、球、技能效果、水、雨滴、终点
const { COLOR, text, drawShape, roundRect } = require('./draw.js');
const { SKILLS, ITEMS } = require('../core/skills.js');

function createWorldView() {
  const cam = { x: 0, y: 0, ready: false };
  const drips = [];   // 车身洒出的水
  const puffs = [];   // 捡道具、起跳时的小圆圈
  let k = 40, rect = { x: 0, y: 0, w: 1, h: 1 }, t = 0;

  const sx = x => rect.x + rect.w * 0.32 + (x - cam.x) * k;
  const sy = y => rect.y + rect.h * 0.62 - (y - cam.y) * k;

  function update(session, dt, r) {
    rect = r;
    k = r.w / 10;
    t += dt;
    const car = session.phys.car;
    const b = car.ball ? car.ball.body.getPosition() : car.body.body.getPosition();
    if (!cam.ready) { cam.x = b.x; cam.y = b.y; cam.ready = true; }
    cam.x += (b.x - cam.x) * Math.min(1, dt * 6);
    cam.y += (b.y - cam.y) * Math.min(1, dt * 3);
    // 洒水效果：从槽沿洒出的地方往下掉
    if (car.spilled > 0.001) {
      const p = car.spillAt || car.body.body.getWorldPoint({ x: 0, y: car.body.shape.bbox.y1 * 0.6 });
      const n = Math.min(12, Math.ceil(car.spilled / 0.004));
      for (let i = 0; i < n; i++) drips.push({ x: p.x + (Math.random() - 0.5), y: p.y, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, t: 0 });
    }
    for (let i = drips.length - 1; i >= 0; i--) {
      const d = drips[i];
      d.vy -= 10 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.t += dt;
      if (d.t > 1.2) drips.splice(i, 1);
    }
    for (let i = puffs.length - 1; i >= 0; i--) { puffs[i].t += dt; if (puffs[i].t > 0.5) puffs.splice(i, 1); }
  }

  function puff(x, y, color) { puffs.push({ x, y, t: 0, color: color || COLOR.gold }); }

  // 镜头看到的世界范围，给雨用
  function view() {
    return { x0: cam.x - (rect.w * 0.32) / k, x1: cam.x + (rect.w * 0.68) / k, top: cam.y + (rect.h * 0.62) / k + 1 };
  }

  function drawMountains(ctx, par, amp, base, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(rect.x, rect.y + rect.h);
    for (let px = 0; px <= rect.w + 8; px += 8) {
      const wx = (px - rect.w * 0.32) / k + cam.x * par;
      const h = Math.sin(wx * 0.21) * 0.6 + Math.sin(wx * 0.07 + 1.3) * 1.0 + Math.sin(wx * 0.5) * 0.15;
      ctx.lineTo(rect.x + px, rect.y + rect.h * base - h * amp * k);
    }
    ctx.lineTo(rect.x + rect.w, rect.y + rect.h);
    ctx.closePath();
    ctx.fill();
  }

  // held：凹槽里的水（session.phys.waterShapes() 给的世界坐标多边形），先画水，笔画盖在上面
  function drawPart(ctx, part, color, held) {
    const b = part.body, p = b.getPosition(), sh = part.shape, s = part.scale;
    if (held && held.length) {
      ctx.save();
      for (const w of held) {
        ctx.beginPath();
        for (let i = 0; i < w.poly.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(w.poly[i]), sy(w.poly[i + 1]));
        ctx.closePath();
        ctx.fillStyle = 'rgba(70,130,190,0.78)';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(sx(w.line[0]), sy(w.line[1])); ctx.lineTo(sx(w.line[2]), sy(w.line[3]));
        ctx.strokeStyle = 'rgba(30,80,140,0.95)'; ctx.lineWidth = Math.max(1.5, 0.05 * k); ctx.stroke();
      }
      ctx.restore();
    }
    drawShape(ctx, sh, sx(p.x), sy(p.y), k, b.getAngle(), color, s);
    if (part.role === 'wheel') {
      ctx.fillStyle = COLOR.paper;
      ctx.beginPath(); ctx.arc(sx(p.x), sy(p.y), 0.09 * k * s, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = Math.max(1, 0.04 * k); ctx.strokeStyle = COLOR.ink; ctx.stroke();
    }
  }

  function drawPickups(ctx, terrain, v) {
    const size = 0.9 * k;
    for (const p of terrain.pickups) {
      if (p.taken || p.x < v.x0 - 2 || p.x > v.x1 + 2) continue;
      const x = sx(p.x), y = sy(p.y + Math.sin(t * 3 + p.x) * 0.12);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.sin(t * 2 + p.x) * 0.12);
      roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.2);
      ctx.fillStyle = COLOR.panel; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = COLOR.red; ctx.stroke();
      text(ctx, ITEMS[p.item].icon, 0, 1, size * 0.6, COLOR.red, 'center', true);
      ctx.restore();
    }
  }

  function drawBall(ctx, ball) {
    const p = ball.body.getPosition(), a = ball.body.getAngle(), r = ball.R * k;
    const x = sx(p.x), y = sy(p.y);
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(190,225,250,0.28)'; ctx.fill();
    ctx.lineWidth = Math.max(2, 0.08 * k); ctx.strokeStyle = 'rgba(50,100,150,0.85)'; ctx.stroke();
    // 球面上的几道弧，跟着球转，看得出在滚
    ctx.lineWidth = Math.max(1.5, 0.05 * k); ctx.strokeStyle = 'rgba(50,100,150,0.45)';
    for (let i = 0; i < 6; i++) {
      const b0 = -a + i * Math.PI / 3;
      ctx.beginPath(); ctx.arc(x, y, r * 0.9, b0, b0 + 0.45); ctx.stroke();
    }
    // 高光
    ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.4, r * 0.22, Math.PI * 1.1, Math.PI * 1.7);
    ctx.lineWidth = Math.max(2, 0.1 * k); ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.stroke();
    ctx.restore();
  }

  // 技能生效时的效果：速度线、浮舟的水纹、稳重的影子，加上技能名
  function drawSkill(ctx, car) {
    const e = car.effect;
    if (!e || e.kind === 'ball') return;
    const b = car.body.body, p = b.getPosition(), x = sx(p.x), y = sy(p.y);
    ctx.save();
    if (e.kind === 'dash' || e.kind === 'fly') {
      ctx.strokeStyle = e.kind === 'dash' ? 'rgba(168,50,42,0.55)' : 'rgba(60,90,140,0.5)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const yy = y + (i - 2) * 0.35 * k, len = (0.8 + ((t * 7 + i * 1.7) % 1)) * k;
        ctx.beginPath(); ctx.moveTo(x - 1.8 * k, yy); ctx.lineTo(x - 1.8 * k - len, yy); ctx.stroke();
      }
    }
    if (e.kind === 'steady') {
      ctx.fillStyle = 'rgba(31,29,26,0.18)';
      ctx.beginPath(); ctx.ellipse ? ctx.ellipse(x, y + 1.6 * k, 2.2 * k, 0.25 * k, 0, 0, Math.PI * 2) : ctx.rect(x - 2.2 * k, y + 1.4 * k, 4.4 * k, 0.4 * k); ctx.fill();
    }
    if (e.kind === 'float' && car.submerged > 0) {
      ctx.strokeStyle = 'rgba(40,90,140,0.6)'; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) {
        const rr = ((t * 1.5 + i / 3) % 1) * 1.5 * k;
        ctx.beginPath(); ctx.arc(x - 1.5 * k, y + 0.8 * k, rr, Math.PI * 0.9, Math.PI * 1.1); ctx.stroke();
      }
    }
    const s = SKILLS[e.kind];
    if (s) text(ctx, s.name, x, y - 2 * k, Math.max(13, 0.45 * k), COLOR.red, 'center', true);
    ctx.restore();
  }

  function draw(ctx, session) {
    const tr = session.terrain, car = session.phys.car;
    const v = view();
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();

    ctx.fillStyle = COLOR.paper;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    drawMountains(ctx, 0.15, 1.6, 0.42, 'rgba(90,84,72,0.10)');
    drawMountains(ctx, 0.35, 1.1, 0.55, 'rgba(90,84,72,0.16)');

    // 雨区天色暗一点
    for (const z of tr.rains) {
      if (z.x1 < v.x0 || z.x0 > v.x1) continue;
      ctx.fillStyle = 'rgba(60,70,90,0.10)';
      ctx.fillRect(sx(z.x0), rect.y, (z.x1 - z.x0) * k, rect.h);
    }

    // 地面
    const pts = tr.points;
    let i0 = 0;
    while (i0 < pts.length - 1 && pts[i0 + 1][0] < v.x0 - 2) i0++;
    let i1 = i0;
    while (i1 < pts.length - 1 && pts[i1][0] < v.x1 + 2) i1++;
    ctx.beginPath();
    ctx.moveTo(sx(pts[i0][0]), rect.y + rect.h + 10);
    for (let i = i0; i <= i1; i++) ctx.lineTo(sx(pts[i][0]), sy(pts[i][1]));
    ctx.lineTo(sx(pts[i1][0]), rect.y + rect.h + 10);
    ctx.closePath();
    ctx.fillStyle = COLOR.ground;
    ctx.fill();
    ctx.beginPath();
    for (let i = i0; i <= i1; i++) (i === i0 ? ctx.moveTo : ctx.lineTo).call(ctx, sx(pts[i][0]), sy(pts[i][1]));
    ctx.strokeStyle = COLOR.groundLine;
    ctx.lineWidth = Math.max(2, k * 0.08);
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 终点旗
    {
      const fx = tr.finishX, gy = tr.groundY(fx);
      ctx.strokeStyle = COLOR.ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(sx(fx), sy(gy)); ctx.lineTo(sx(fx), sy(gy + 3.2)); ctx.stroke();
      const cs = 0.35;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
        ctx.fillStyle = (r + c) % 2 ? COLOR.ink : COLOR.paper;
        ctx.fillRect(sx(fx + c * cs), sy(gy + 3.2 - r * cs), cs * k + 0.5, cs * k + 0.5);
      }
    }

    drawPickups(ctx, tr, v);

    // 车：后轮、车身、前轮
    drawSkill(ctx, car);
    drawPart(ctx, car.rear, COLOR.red);
    drawPart(ctx, car.body, COLOR.ink, car.water > 0 ? session.phys.waterShapes() : null);
    drawPart(ctx, car.front, COLOR.red);
    if (car.ball) drawBall(ctx, car.ball);

    // 水盖在车上面
    for (const p of tr.pools) {
      if (p.x1 < v.x0 || p.x0 > v.x1) continue;
      ctx.beginPath();
      p.poly.forEach(([x, y], i) => (i ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y))));
      ctx.closePath();
      ctx.fillStyle = COLOR.water;
      ctx.fill();
      ctx.beginPath();
      const now = session.time;
      for (let x = p.poly[0][0]; x <= p.poly[3][0]; x += 0.25) {
        const y = p.level + Math.sin(x * 2.3 + now * 3) * 0.04;
        x === p.poly[0][0] ? ctx.moveTo(sx(x), sy(y)) : ctx.lineTo(sx(x), sy(y));
      }
      ctx.strokeStyle = COLOR.waterLine; ctx.lineWidth = 2; ctx.stroke();
    }

    // 雨
    const r = session.rain;
    ctx.strokeStyle = COLOR.rain; ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (const d of r.drops) {
      ctx.moveTo(sx(d.x), sy(d.y));
      ctx.lineTo(sx(d.x - r.vx * 0.03), sy(d.y + 0.35));
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(60,90,140,0.5)';
    for (const sp of r.splashes) {
      ctx.beginPath(); ctx.arc(sx(sp.x), sy(sp.y), 2 + sp.t * 30, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(70,130,190,0.8)';
    for (const d of drips) ctx.fillRect(sx(d.x) - 1.5, sy(d.y) - 1.5, 3, 3);
    for (const f of puffs) {
      ctx.globalAlpha = 1 - f.t * 2;
      ctx.strokeStyle = f.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(sx(f.x), sy(f.y), (0.3 + f.t * 3) * k, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 慢放时整个画面蒙一层
    if (session.swap) { ctx.fillStyle = 'rgba(40,50,70,0.12)'; ctx.fillRect(rect.x, rect.y, rect.w, rect.h); }

    ctx.restore();
  }

  return { update, draw, view, sx, sy, cam, puff };
}

module.exports = { createWorldView };
