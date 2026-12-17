// 画游戏世界：远山、雨区、地面、水、车、雨滴、终点
const { COLOR, text } = require('./draw.js');

function createWorldView() {
  const cam = { x: 0, y: 0, ready: false };
  const drips = [];   // 车身洒出的水
  let k = 40, rect = { x: 0, y: 0, w: 1, h: 1 };

  const sx = x => rect.x + rect.w * 0.32 + (x - cam.x) * k;
  const sy = y => rect.y + rect.h * 0.62 - (y - cam.y) * k;

  function update(session, dt, r) {
    rect = r;
    k = r.w / 10;
    const b = session.phys.car.body.body.getPosition();
    if (!cam.ready) { cam.x = b.x; cam.y = b.y; cam.ready = true; }
    cam.x += (b.x - cam.x) * Math.min(1, dt * 6);
    cam.y += (b.y - cam.y) * Math.min(1, dt * 3);
    // 洒水效果
    const car = session.phys.car;
    if (car.spilled > 0.001) {
      const p = car.body.body.getWorldPoint({ x: 0, y: car.body.shape.bbox.y1 * 0.6 });
      const n = Math.min(12, Math.ceil(car.spilled / 0.004));
      for (let i = 0; i < n; i++) drips.push({ x: p.x + (Math.random() - 0.5), y: p.y, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2, t: 0 });
    }
    for (let i = drips.length - 1; i >= 0; i--) {
      const d = drips[i];
      d.vy -= 10 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.t += dt;
      if (d.t > 1.2) drips.splice(i, 1);
    }
  }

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

  function drawPart(ctx, part, color, waterCells) {
    const b = part.body, p = b.getPosition(), sh = part.shape, s = part.scale;
    ctx.save();
    ctx.translate(sx(p.x), sy(p.y));
    ctx.rotate(-b.getAngle());
    ctx.scale(k * s, -k * s);
    if (waterCells) {
      ctx.fillStyle = 'rgba(70,130,190,0.75)';
      const c = sh.cell;
      for (let i = 0; i < waterCells; i++) {
        const j = sh.cavity[i];
        ctx.fillRect(sh.cells.x[j] - c / 2, sh.cells.y[j] - c / 2, c + 0.01, c + 0.01);
      }
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = sh.th * 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const st of sh.strokes) {
      ctx.beginPath();
      st.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    if (part.role === 'wheel') {
      ctx.fillStyle = COLOR.paper;
      ctx.beginPath(); ctx.arc(0, 0, 0.09, 0, Math.PI * 2); ctx.fill();
      ctx.lineWidth = 0.04; ctx.strokeStyle = COLOR.ink; ctx.stroke();
    }
    ctx.restore();
  }

  function draw(ctx, session) {
    const t = session.terrain, car = session.phys.car;
    const v = view();
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();

    ctx.fillStyle = COLOR.paper;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    drawMountains(ctx, 0.15, 1.6, 0.42, 'rgba(90,84,72,0.10)');
    drawMountains(ctx, 0.35, 1.1, 0.55, 'rgba(90,84,72,0.16)');

    // 雨区天色暗一点
    for (const z of t.rains) {
      if (z.x1 < v.x0 || z.x0 > v.x1) continue;
      ctx.fillStyle = 'rgba(60,70,90,0.10)';
      ctx.fillRect(sx(z.x0), rect.y, (z.x1 - z.x0) * k, rect.h);
    }

    // 地面
    const pts = t.points;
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
      const fx = t.finishX, gy = t.groundY(fx);
      ctx.strokeStyle = COLOR.ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(sx(fx), sy(gy)); ctx.lineTo(sx(fx), sy(gy + 3.2)); ctx.stroke();
      const cs = 0.35;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) {
        ctx.fillStyle = (r + c) % 2 ? COLOR.ink : COLOR.paper;
        ctx.fillRect(sx(fx + c * cs), sy(gy + 3.2 - r * cs), cs * k + 0.5, cs * k + 0.5);
      }
    }

    // 车：后轮、车身、前轮
    const waterCells = car.body.shape.cavity.length ? Math.min(car.body.shape.cavity.length, Math.floor(car.water / car.body.shape.cellArea)) : 0;
    drawPart(ctx, car.rear, COLOR.red);
    drawPart(ctx, car.body, COLOR.ink, waterCells);
    drawPart(ctx, car.front, COLOR.red);

    // 水盖在车上面
    for (const p of t.pools) {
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

    ctx.restore();
  }

  return { update, draw, view, sx, sy, cam };
}

module.exports = { createWorldView };
