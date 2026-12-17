// 新手引导和比赛中的一次性提示。
//
// 引导按关卡的 teach 字段走（'basics' 在造车页，'items' 在比赛里）。每一步：
//   高亮框（其余压暗）+ 说明面板 + 推进条件（画了一笔、选中了车身、点了出发……）。
//   高亮位置每帧从场景的 L 布局里取，不写死坐标。看过的引导记进 state.data.tut，面板上可以“跳过引导”。
// 比赛里第一次遇到水、雨、道具箱，第一次能用某个道具或装置，各给一句提示（不挡操作，只提示一次）。
//
// 场景里只加几行钩子（S 是场景对象，引导从 S.L 和场景暴露的状态里读）：
//   const tut = createTutorial(G, 'setup' | 'play', S)
//   enter(args) 里   tut.enter(def)                       按 def.teach 准备引导（看过的不再出现）
//   update(dt) 里    tut.update(dt)                       在场景算完 S.L 之后
//   touch(type, t)   if (tut.blocks(type, t)) return false   引导时高亮区外的触摸不交给画板
//   tap(x, y) 开头   if (tut.tap(x, y)) return             引导自己的按钮、高亮区外的点击
//   draw() 最后      tut.draw()
//   tut.ghost()      这一步要照着画的淡线（点列，米），画板画在零件下面；没有是 null
//   tut.paused()     比赛场景：引导步骤进行中，比赛要暂停（画板照常能画）
const { ROLES } = require('../core/session.js');
const { SKILLS, ORDER } = require('../core/skills.js');
const { WHEELS, BODIES } = require('../core/presets.js');
const { COLOR, font, text, roundRect, hit } = require('./draw.js');
const { btn, panel, mono, icon, ITEM_LABEL, ITEM_DESC } = require('./ui.js');

const DIM = 0.62;          // 引导时压暗多少
const HOLE_PAD = 6;        // 高亮框比目标大一圈
const HOLE_R = 6;          // 高亮框圆角
const AHEAD = 7;           // 前方多少米以内算“遇到”
const HINT_TIME = 4;       // 比赛提示显示几秒
const HINT_MIN = 1.6;      // 至少显示几秒，之后有新的提示就换掉（免得排队排到错过）

// ---- 引导脚本 ----
// 每步：rect(L, S) 高亮的区域（可以是数组，取外框）；pass(L, S) 点击和画线能穿过去的区域（默认同 rect）；
//   text 说明（字符串或 (S, run) => 字符串）；ok 有这个就显示按钮，点任意处进入下一步；
//   done(S, run) 满足就进入下一步；tapDone 点到 pass 区域（场景照常处理）就进入下一步；
//   （有 ok 的步骤默认不让点穿，要点穿就写 pass）
//   tick(S, run) 每帧调用；end(S) 满足就提前结束整段引导；ghost 画板里淡淡描出来照着画的样子（点列，米）
const noSwap = S => !S.session || !S.session.swap || S.session.state !== 'play';

const SCRIPTS = {
  // 1-1：三笔造车 → 画后轮 → 选车身 → 画车身 → 看数据单 → 出发
  basics: {
    scene: 'setup',
    steps: () => [
      { rect: L => [L.stage, L.tabs.rear, L.tabs.body, L.tabs.front], ok: '知道了',
        text: '三笔造一辆车：后轮、车身、前轮各画一笔。车怎么跑，全看画出来的形状。' },
      { rect: L => L.pad, ghost: WHEELS.circle, tick: S => S.select('rear'),
        done: (S, run) => S.picks.rear !== run.data.rear,
        text: '先画后轮：一笔画一个圈，回到起点再松手。封闭的圈里是气舱，能浮。' },
      { rect: L => L.tabs.body, done: S => S.selected === 'body',
        text: '再点「车身」。' },
      { rect: L => L.pad, ghost: BODIES.cup,
        done: (S, run) => S.picks.body !== run.data.body,
        text: '一笔画出车身。开口朝上能接雨，接到的雨也算车重。' },
      { rect: L => L.spec, ok: '知道了',
        text: '数据单：整车多重、会浮还是会沉、能接多少雨、离地多高。画不顺手，下面的模板点一下就装上。' },
      { rect: L => L.go, tapDone: true, text: '车造好了，点「出发」。' },
    ],
    start: (S, run) => { run.data.rear = S.picks.rear; run.data.body = S.picks.body; },
  },
  // 第一个讲道具的关：道具一览 → 点重画 → 选部位 → 画新零件 → 还能再画一次、完成。比赛暂停着教
  items: {
    scene: 'play',
    when: S => S.session && S.session.state === 'play' && S.session.time > 0.8 && !S.session.busy() && S.L.items,
    steps(S) {
      const steps = [{ rect: L => L.items && Object.keys(L.items).map(k => L.items[k]), ok: '知道了',
        text: '下面是道具：重画、球、装置，点一下就用。用完了，路上的箱子还能捡。' }];
      if (S.session.items.swap > 0) steps.push(
        { rect: L => L.items && L.items.swap, done: S => !!S.session.swap,
          text: '点「重画」：比赛会慢下来，可以重画一个零件。' },
        { rect: L => L.stabs && ROLES.map(r => L.stabs[r]), tapDone: true, end: noSwap,
          text: '先点要重画的部位，比如「车身」。' },
        { rect: L => L.pad, done: S => !!(S.session.swap && S.session.swap.applied), end: noSwap,
          text: '在画板上一笔画出新零件，松手就换上。封闭的形状能浮在水上。' },
        { rect: L => [L.pad, L.done], tapDone: true, end: noSwap,
          text: '这一小会儿还能再画一次，不另扣道具。画好了点「完成」，比赛恢复正常速度。' },
      );
      return steps;
    },
    also: ['h_swap'],   // 讲过重画，就不用再提示“重画能用了”
  },
};

// ---- 比赛中的一次性提示 ----
// test(S, s) 返回真值就显示；target 是要框出来的地方；gone 满足就提前收起
function stripRect(S, x0, x1) {
  const st = S.L.strip, s = S.session;
  if (!st || s.def.endless) return null;
  const fx = s.terrain.finishX, a = st.x + st.w * Math.max(0, x0) / fx, b = st.x + st.w * Math.min(x1, fx) / fx;
  return b - a < 10 ? { x: (a + b) / 2 - 9, y: st.y - 5, w: 18, h: st.h + 11 } : { x: a - 4, y: st.y - 5, w: b - a + 8, h: st.h + 10 };
}
const ahead = (x0, x1, carX) => x1 > carX && x0 - carX < AHEAD;
const HINTS = [
  { key: 'box',
    test: (S, s) => s.terrain.pickups.find(p => !p.taken && ahead(p.x, p.x, s.phys.x())),
    target: (S, p) => stripRect(S, p.x, p.x),
    text: () => '前面有道具箱，开过去就能捡到' },
  { key: 'water',
    test: (S, s) => s.terrain.features.find(f => f.type === 'water' && ahead(f.x0, f.x1, s.phys.x())),
    target: (S, f) => stripRect(S, f.x0, f.x1),
    text: () => '前面有水：封闭的形状浮得起来，带桨的轮子划得动' },
  { key: 'rain',
    test: (S, s) => s.terrain.rains.find(z => ahead(z.x0, z.x1, s.phys.x())),
    target: (S, z) => stripRect(S, z.x0, z.x1),
    text: () => '要下雨了：车身开口朝上就能接雨，水会让车变重' },
].concat(['swap', 'ball'].map(it => ({
  key: it,
  test: (S, s) => s.time > 3 && S.L.items && s.canUse(it) && it,
  target: S => S.L.items && S.L.items[it],
  gone: S => !!S.session.swap || !S.session.canUse(it),
  text: () => '「' + ITEM_LABEL[it] + '」能用了：' + ITEM_DESC[it],
})), [{
  // 装置：第一次有一种能用时提示一次
  key: 'gadget',
  test: (S, s) => s.time > 3 && S.L.items && ORDER.find(k => s.canUseGadget(k) && S.L.items[k]),
  target: (S, k) => S.L.items && S.L.items[k],
  gone: S => !!S.session.swap || S.session.busy(),
  text: k => '「' + SKILLS[k].name + '」能用了：' + SKILLS[k].desc + '，用一次少一个',
}]);

// ---- 小工具 ----
function union(list) {
  const rs = [].concat(list || []).reduce((a, r) => a.concat(r || []), []).filter(r => r && r.w != null);
  if (!rs.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rs) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
const grow = (r, d) => r && { x: r.x - d, y: r.y - d, w: r.w + d * 2, h: r.h + d * 2 };
const anyHit = (rs, x, y) => [].concat(rs || []).reduce((a, r) => a.concat(r || []), []).some(r => hit(r, x, y));

// 按宽度折行；标点不放行首
const NO_START = '，。、！？：；」』）》…';
function wrap(ctx, s, maxW, size) {
  ctx.font = font(size);
  const lines = [];
  let cur = '';
  for (const ch of Array.from(s)) {
    if (cur && ctx.measureText(cur + ch).width > maxW && NO_START.indexOf(ch) < 0) { lines.push(cur); cur = ch; } else cur += ch;
  }
  if (cur) lines.push(cur);
  return lines;
}

function createTutorial(G, sceneName, S) {
  let run = null, pending = null, hint = null, t = 0;
  const ui = {};      // 上一帧画出来的面板和按钮（点击用）
  const seen = () => G.state.data.tut || (G.state.data.tut = {});
  const mark = keys => { for (const k of keys) seen()[k] = 1; G.state.save(); };
  const call = (f, ...a) => (typeof f === 'function' ? f(...a) : f);
  const step = () => run && run.steps[run.i];
  const passRects = st => (st.pass ? call(st.pass, S.L, S) : st.ok ? null : call(st.rect, S.L, S));

  function start(name) {
    pending = null;
    const sc = SCRIPTS[name], steps = sc.steps(S);
    run = { name, steps, i: 0, t: 0, data: {} };
    if (sc.start) sc.start(S, run);
    if (!steps.length) finish();
  }
  function next() {
    run.i++; run.t = 0;
    if (run.i >= run.steps.length) finish();
  }
  function finish() {
    if (!run) return;
    mark([run.name].concat(SCRIPTS[run.name].also || []));
    run = null;
  }

  const T = {
    ui,
    // 测试用：当前引导 { name, i, n }、提示 { key }
    get active() { return run && { name: run.name, i: run.i, n: run.steps.length }; },
    get hint() { return hint && { key: hint.key }; },

    enter(def) {
      run = null; pending = null; hint = null;
      const name = def && def.teach, sc = name && SCRIPTS[name];
      if (sc && sc.scene === sceneName && !seen()[name]) pending = name;
    },
    paused: () => !!run,
    // 这一步要照着画的样子（点列，米），没有是 null
    ghost() { const st = step(); return (st && st.ghost) || null; },
    skip() { finish(); G.sfx('tap'); },

    blocks(type, tc) {
      const st = step();
      return !!st && type === 'start' && !anyHit(passRects(st), tc.x, tc.y);
    },

    tap(x, y) {
      const st = step();
      if (st) {
        if (hit(ui.skip, x, y)) { T.skip(); return true; }
        if (anyHit(passRects(st), x, y)) {
          if (st.tapDone) next();
          return false;          // 场景照常处理
        }
        if (st.ok) { G.sfx('tap'); next(); }
        return true;             // 高亮区外的点击不响应
      }
      if (hint && hit(ui.hint, x, y)) { hint = null; return true; }
      return false;
    },

    update(dt) {
      t += dt;
      if (!run && pending && (!SCRIPTS[pending].when || SCRIPTS[pending].when(S))) start(pending);
      const st = step();
      if (st) {
        run.t += dt;
        if (st.end && st.end(S, run)) finish();
        else {
          if (st.tick) st.tick(S, run);
          if (st.done && st.done(S, run)) next();
        }
        return;
      }
      if (sceneName === 'play') updateHints(dt);
    },

    draw() {
      if (sceneName === 'play' && (!S.session || S.session.state !== 'play')) return;
      ui.skip = ui.ok = ui.hint = null;
      if (step()) drawStep();
      else if (hint) drawHint();
    },
  };

  function updateHints(dt) {
    const s = S.session;
    if (!s || s.state !== 'play') { hint = null; return; }
    if (hint) {
      hint.t += dt;
      if (hint.t > HINT_TIME || (hint.gone && hint.gone(S))) hint = null;
      else if (hint.t < HINT_MIN) return;
    }
    if (s.swap || pending) return;
    for (const h of HINTS) {
      if (seen()['h_' + h.key]) continue;
      const got = h.test(S, s);
      if (!got) continue;
      mark(['h_' + h.key]);
      hint = { key: h.key, text: h.text(got), target: () => h.target(S, got), gone: h.gone, t: hint ? 0.2 : 0 };
      break;
    }
  }

  // 高亮框：安全黄细框 + 四角加粗的折角，一闪一闪
  function frame(ctx, r, alpha) {
    ctx.save();
    roundRect(ctx, r.x, r.y, r.w, r.h, HOLE_R);
    ctx.strokeStyle = 'rgba(242,194,48,' + (alpha * 0.55).toFixed(3) + ')';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    const k = Math.min(14, r.w / 3, r.h / 3), o = 3;
    ctx.strokeStyle = 'rgba(242,194,48,' + alpha.toFixed(3) + ')';
    ctx.lineWidth = 3; ctx.lineCap = 'square';
    ctx.beginPath();
    for (const [x, y, dx, dy] of [[r.x - o, r.y - o, 1, 1], [r.x + r.w + o, r.y - o, -1, 1], [r.x - o, r.y + r.h + o, 1, -1], [r.x + r.w + o, r.y + r.h + o, -1, -1]]) {
      ctx.moveTo(x + dx * k, y); ctx.lineTo(x, y); ctx.lineTo(x, y + dy * k);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawStep() {
    const { ctx, W, H } = G, st = step(), L = S.L;
    const target = union(call(st.rect, L, S));
    const hole = grow(target, HOLE_PAD);
    // 压暗，挖空高亮区：外框逆时针、圆角洞顺时针，默认的 nonzero 规则就挖出洞来
    ctx.fillStyle = 'rgba(8,11,17,' + DIM + ')';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(0, H); ctx.lineTo(W, H); ctx.lineTo(W, 0); ctx.closePath();
    if (hole) {
      const { x, y, w, h } = hole, r = Math.min(HOLE_R, w / 2, h / 2);
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
    ctx.fill();
    // 照着画的淡线由画板自己画（tut.ghost()），在高亮区里看得见
    if (hole) frame(ctx, hole, 0.7 + 0.3 * Math.sin(t * 5));

    // 说明面板：放在高亮区上面或下面，哪边地方大放哪边
    const pw = Math.min(W - 32, 420), fs = 15, lh = 22, ic = 26, padX = 16;
    const lines = wrap(ctx, call(st.text, S, run), pw - padX * 2 - ic - 12, fs);
    const ph = 16 + Math.max(ic, lines.length * lh) + 14 + 34 + 14;
    const top = G.top() + 6, btm = G.bottom() - 6;
    let py;
    if (!hole) py = (H - ph) / 2;
    else {
      const up = hole.y - 10 - top, down = btm - (hole.y + hole.h + 10);
      if (up >= ph && up >= down) py = hole.y - 10 - ph;
      else if (down >= ph) py = hole.y + hole.h + 10;
      else py = up > down ? top : btm - ph;
    }
    const pb = { x: Math.round((W - pw) / 2), y: py, w: pw, h: ph };
    panel(ctx, pb, { kind: 'solid' });
    ctx.fillStyle = COLOR.accent; ctx.fillRect(pb.x + 1, pb.y + 12, 2, pb.h - 24);
    icon(ctx, 'info', pb.x + padX + ic / 2, pb.y + 16 + ic / 2, ic, { color: COLOR.accent });
    lines.forEach((s, i) => text(ctx, s, pb.x + padX + ic + 12, pb.y + 16 + lh / 2 + i * lh + (lines.length === 1 ? (ic - lh) / 2 : 0), fs, COLOR.text, 'left'));
    const by = pb.y + pb.h - 14 - 34;
    ui.skip = { x: pb.x + 12, y: by, w: 96, h: 34 };
    btn(G, ui.skip, '跳过引导', { kind: 'ghost', size: 13 });
    let cx = pb.x + pb.w - 16;
    if (st.ok) {
      ui.ok = { x: pb.x + pb.w - 12 - 104, y: by, w: 104, h: 34 };
      btn(G, ui.ok, st.ok, { kind: 'primary', size: 16 });
      cx = ui.ok.x - 14;
    }
    const pad2 = n => (n < 10 ? '0' : '') + n;
    mono(ctx, pad2(run.i + 1) + ' / ' + pad2(run.steps.length), cx, by + 17.5, 13, COLOR.sub, 'right');
  }

  // 比赛提示：不挡操作，框出目标，气泡在路面下方
  function drawHint() {
    const { ctx, W } = G, L = S.L;
    if (!L.world) return;
    const a = Math.min(1, hint.t / 0.2, (HINT_TIME - hint.t) / 0.4);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    const tg = hint.target();
    if (tg) frame(ctx, grow(tg, 3), 0.6 + 0.4 * Math.sin(t * 6));
    // 一般一行：气泡在路面下方、底部状态字上方，不挡车
    const ic = 18, fs = 13, lh = 19, lines = wrap(ctx, hint.text, W - 32 - 24 - ic - 10, fs);
    const bh = Math.max(ic, lines.length * lh) + 16;
    const b = { x: 16, y: L.world.h - 32 - bh, w: W - 32, h: bh };
    panel(ctx, b, { kind: 'solid' });
    ctx.fillStyle = COLOR.accent; ctx.fillRect(b.x + 1, b.y + 8, 2, b.h - 16);
    icon(ctx, 'info', b.x + 12 + ic / 2, b.y + bh / 2, ic, { color: COLOR.accent });
    const y0 = b.y + bh / 2 - (lines.length - 1) * lh / 2;
    lines.forEach((s, i) => text(ctx, s, b.x + 12 + ic + 10, y0 + i * lh, fs, COLOR.text, 'left'));
    ctx.restore();
    ui.hint = b;
  }

  return T;
}

module.exports = { createTutorial, SCRIPTS, HINTS };
