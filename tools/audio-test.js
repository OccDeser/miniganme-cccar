// 声音测试：给 harness 的假 wx 加一个假的 WebAudio（记下 createOscillator / createGain / start 等调用），
// 把游戏流程走一遍，检查：
//   每种事件都放了对应的音效，并且真的建了声音节点、接到了音效总线
//   关掉音效以后不再出声；关掉音乐以后音乐总线立即归零、不再排新的音；暂停时音乐压小
//   没有 WebAudio 时一切照常
//   node tools/audio-test.js
const { harness, useTestLevel, HAND } = require('./ui-test.js');
const CAR = { rear: 'circle', body: 'box', front: 'circle' };

// ---- 假的 WebAudio ----
function fakeAudioContext(clock) {
  const log = { created: {}, starts: [], errors: [], resumed: 0 };
  const fail = msg => { log.errors.push(msg); throw new TypeError(msg); };
  const finite = (...xs) => { if (!xs.every(Number.isFinite)) fail('参数不是有限数：' + xs.join(',')); };
  const param = v => ({
    value: v,
    setValueAtTime(x, t) { finite(x, t); this.value = x; },
    linearRampToValueAtTime(x, t) { finite(x, t); this.value = x; },
    exponentialRampToValueAtTime(x, t) { finite(x, t); if (!(x > 0)) fail('exponentialRamp 到 ' + x); this.value = x; },
    setTargetAtTime(x, t) { finite(x, t); this.value = x; },
    cancelScheduledValues(t) { finite(t); },
  });
  function node(kind, params, extra) {
    log.created[kind] = (log.created[kind] || 0) + 1;
    const n = Object.assign({ kind, outs: [], connect(d) { if (!d) fail('connect 到空节点'); n.outs.push(d); return d; }, disconnect() { n.outs = []; } }, extra);
    for (const k in params) n[k] = param(params[k]);
    return n;
  }
  function source(kind, params, extra) {
    const n = node(kind, params, extra);
    n.start = t => { if (n.startAt != null) fail('start 了两次'); finite(t || 0); n.startAt = t || 0; n.at = clock.t; log.starts.push(n); };
    n.stop = t => { if (n.startAt == null) fail('还没 start 就 stop'); finite(t || 0); n.stopAt = t || 0; };
    return n;
  }
  const ac = {
    log,
    sampleRate: 44100,
    get currentTime() { return clock.t; },
    destination: { kind: 'destination', outs: [] },
    resume() { log.resumed++; },
    suspend() {},
    createGain: () => node('gain', { gain: 1 }),
    createOscillator: () => source('osc', { frequency: 440, detune: 0 }, { type: 'sine' }),
    createBufferSource: () => source('buffer', { playbackRate: 1 }, { buffer: null, loop: false }),
    createBiquadFilter: () => node('filter', { frequency: 350, Q: 1, gain: 0 }, { type: 'lowpass' }),
    createDelay: () => node('delay', { delayTime: 0 }),
    createDynamicsCompressor: () => node('comp', { threshold: -24, knee: 30, ratio: 12, attack: 0.003, release: 0.25 }),
    createBuffer: (ch, n, sr) => {
      if (!(n > 0) || !(sr > 0)) fail('createBuffer 参数');
      const d = new Float32Array(n);
      return { length: n, sampleRate: sr, getChannelData: () => d };
    },
  };
  return ac;
}

// 节点最后接到哪条总线
function reaches(n, target) {
  const seen = new Set(), q = [n];
  while (q.length) {
    const x = q.shift();
    if (x === target) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    for (const o of x.outs || []) q.push(o);
  }
  return false;
}

function setup(H) {
  const T = harness({ H: H || 812, out: 'shots' });
  useTestLevel();
  const clock = { t: 0 };
  const ac = fakeAudioContext(clock);
  global.wx.createWebAudioContext = () => ac;
  // 每帧时间往前走
  const step0 = T.step;
  T.step = (n, dt) => { for (let i = 0; i < (n || 1); i++) { clock.t += dt || 1 / 60; step0(1, dt); } };
  // 记下每次放的音效，和这次建出来的声音
  const plays = [];
  const play0 = T.G.audio.play;
  T.G.audio.play = (name, arg) => {
    const n0 = ac.log.starts.length;
    play0(name, arg);
    plays.push({ name, arg, voices: ac.log.starts.slice(n0), scene: T.scene() });
  };
  const bus = () => T.G.audio.debug();
  const musicVoices = since => ac.log.starts.filter(n => n.at >= since && reaches(n, bus().musicBus));
  return { T, ac, clock, plays, bus, musicVoices };
}

function main() {
  const { T, ac, clock, plays, bus, musicVoices } = setup();
  const G = T.G, st = G.state.settings;
  const heard = name => plays.filter(p => p.name === name);
  const s = () => G.scenes.play.session;
  const watchFor = (name, frames) => T.until(() => heard(name).length > 0, frames || 600);

  console.log('== 菜单');
  T.expect(T.toScene('title', 2000), '进入标题');
  T.tap(T.L().start, '开始');   // 第一次触摸：建 AudioContext
  T.expect(bus().ready && ac.log.resumed > 0, '第一次触摸后建好 AudioContext 并 resume');
  T.toScene('levels');
  T.expect(bus().musicOn && bus().style === 'menu', '菜单音乐（慢）');
  const tm = clock.t; T.step(240);
  const menuNotes = musicVoices(tm).length;
  T.expect(menuNotes > 0, '菜单音乐在排音：4 秒 ' + menuNotes + ' 个声音节点');

  console.log('== 造车：落笔、零件装上、按钮');
  T.tap(T.L().lv0, '第一关'); T.toScene('setup');
  T.stroke(HAND.wheel);
  T.tap(T.L().tabs.body, '车身'); T.stroke(HAND.cup);
  T.tap(T.L().tabs.front, '前轮'); T.stroke(HAND.wheel);
  T.expect(heard('brush').length >= 3, '落笔：每一笔一声（' + heard('brush').length + ' 声）');
  T.expect(heard('part').length >= 3, '画完一笔、零件装上');
  T.expect(heard('tap').length >= 3, '按钮');

  console.log('== 比赛：重画、捡道具、套球、球破、装置、过关、星星');
  T.tap(T.L().go, '出发'); T.toScene('play');
  T.expect(bus().style === 'race', '比赛音乐（快）');
  const tr = clock.t; T.step(240);
  const raceNotes = musicVoices(tr).length;
  T.expect(raceNotes > menuNotes, '比赛音乐比菜单密：4 秒 ' + raceNotes + ' 个声音节点');
  T.tap(T.L().items.swap, '重画'); T.step(20);
  T.tap(T.L().stabs.rear, '后轮'); T.stroke(HAND.gear);
  T.expect(heard('swap').length > 0, '重画换上');
  T.step(200);
  T.expect(watchFor('pickup', 1500), '捡道具');
  T.tap(T.L().items.ball, '球'); T.step(10);
  T.expect(heard('ball').length > 0, '套球');
  T.expect(watchFor('pop', 600), '球破');
  T.until(() => !s().effect(), 600);
  s().gadgets.dash = 1; T.step(1);
  T.tap(T.L().items.dash, '加力'); T.step(10);
  T.expect(heard('skill').length > 0, '装置（加力）');

  // 机关：闸门、断桥、浮桥、弹射板、吊桥、水箱各一声；同一种连着来只响一次
  const PROPS = { gateOpen: 'gate', gateClose: 'gate', bridgeBroke: 'crack', pontoonSink: 'fill', springFire: 'spring', bridgeDown: 'gate', tankFull: 'fill' };
  for (const type of Object.keys(PROPS)) {
    const n = heard(PROPS[type]).length, v = T.calls.vibrate;
    s().events.push({ type: 'prop', prop: { type, id: 't', t: s().time } }); T.step(1);
    T.expect(heard(PROPS[type]).length === n + 1, '机关 ' + type + '：' + PROPS[type] + (T.calls.vibrate > v ? '，震一下' : ''));
    if (type === 'bridgeBroke') T.expect(G.toasts.some(t => t.s === '桥断了'), '断桥有提示');
  }
  const nc = heard('crack').length;
  s().events.push({ type: 'prop', prop: { type: 'bridgeBroke', id: 't', t: s().time } }); T.step(1);
  T.expect(heard('crack').length === nc, '同一种机关连着来不重复响');

  // 暂停：音乐压小，继续后恢复
  T.tap(T.L().pause, '暂停');
  T.step(2);
  const mg = bus().musicBus.gain.value;
  T.expect(bus().ducked && mg > 0 && mg < 0.3, '暂停时音乐压小（音乐总线 ' + mg.toFixed(3) + '）');
  T.tap(T.S().menu.L.resume, '继续'); T.step(2);
  T.expect(!bus().ducked && bus().musicBus.gain.value > 0.4, '继续后音乐恢复（' + bus().musicBus.gain.value.toFixed(3) + '）');

  const stampsBefore = heard('stamp').length;
  T.expect(T.toScene('result', 60 * 150), '到终点');
  T.expect(heard('win').length === 1, '过关');
  T.expect(!bus().musicOn, '结算时音乐停下，让过关的声音出来');
  T.step(150);
  const r = s().result;
  const stars = heard('star');
  T.expect(r.stars > 0 && stars.length === r.stars && stars.every((p, i) => p.arg === i), '星星逐个出现：' + r.stars + ' 颗，各响一声，音一个比一个高');
  T.expect(stars.length < 2 || stars[1].voices[0].at - stars[0].voices[0].at > 0.3, '星星之间有间隔');
  T.expect(heard('stamp').length - stampsBefore === 1, '新纪录盖章');
  T.step(60);
  T.expect(bus().musicOn && bus().style === 'menu', '结算后菜单音乐回来');

  console.log('== 失败');
  T.tap(T.L().retry, '再来'); T.toScene('play');
  s().giveUp(); T.step(1);
  T.expect(heard('lose').length === 1, '失败');
  T.toScene('result');

  console.log('== 弹跳、重落地、翻车扶正');
  G.go('play', { level: 0, picks: CAR }); T.toScene('play');
  T.step(60);
  T.tap(T.L().items.jump, '弹跳'); T.step(5);
  T.expect(heard('jump').length > 0, '弹跳');
  T.expect(watchFor('thud', 300), '重落地（' + (heard('thud')[0] ? '轻重 ' + heard('thud')[0].arg.toFixed(2) : '') + '）');
  // 跳完可能真的翻过一次车（粒子和碰撞有随机性），只看扶正这一下多出来的一声
  const v0 = T.calls.vibrate, f0 = heard('flip').length;
  s().phys.resetCar(); T.step(2);
  T.expect(heard('flip').length === f0 + 1 && T.calls.vibrate > v0, '翻车扶正：响一声、震一下');

  console.log('== 入水');
  // 第二关换成固定的水关，不受关卡调整影响
  // 整关换掉（只留章节和编号）：原关卡的新手引导（teach）、机关、三星规则都不要
  const L1 = require('../js/core/levels.js')[1];
  for (const k of Object.keys(L1)) if (!['chapter', 'index', 'id'].includes(k)) delete L1[k];
  Object.assign(L1, { name: '入水', tip: '', start: {}, items: {}, targetTime: 99, timeLimit: 300, segments: [{ t: 'flat', len: 8 }, { t: 'water', w: 14, d: 1.2 }, { t: 'flat', len: 20 }] });
  G.go('play', { level: 1, picks: CAR }); T.toScene('play');
  T.expect(watchFor('splash', 60 * 30), '入水（轻重 ' + (heard('splash')[0] ? heard('splash')[0].arg.toFixed(2) : '?') + '）');
  T.step(120);
  T.expect(heard('splash').length === 1, '泡在水里不会一直响');

  console.log('== 每种音效都建了声音节点，接在音效总线上');
  const want = ['tap', 'brush', 'part', 'swap', 'pickup', 'ball', 'pop', 'skill', 'jump', 'splash', 'thud', 'flip', 'win', 'lose', 'star', 'stamp', 'gate', 'crack', 'spring', 'fill'];
  T.expect(want.every(n => bus().names.includes(n)), '音效表里有全部 ' + want.length + ' 种');
  for (const n of want) {
    const p = heard(n).find(x => x.voices.length);
    T.expect(p && p.voices.every(v => reaches(v, bus().sfxBus)), n + '：' + (p ? p.voices.length : 0) + ' 个声音节点');
  }
  const unknown = plays.filter(p => !bus().names.includes(p.name)).map(p => p.name);
  T.expect(!unknown.length, '没有放不存在的音效' + (unknown.length ? '：' + unknown.join(',') : ''));

  console.log('== 关掉音效');
  G.go('settings', { back: 'levels' }); T.toScene('settings');
  T.tap(T.L().sound, '音效开关');
  T.expect(st.sound === false && T.store.ccc_progress_v1.settings.sound === false, '音效关掉并存档');
  T.step(2);
  T.expect(bus().sfxBus.gain.value === 0, '音效总线归零');
  const n0 = ac.log.starts.filter(v => reaches(v, bus().sfxBus)).length;
  T.tap(T.L().vibrate, '震动开关'); T.tap(T.L().vibrate, '震动开关');
  G.audio.play('win'); G.audio.play('splash', 1); G.sfx('tap');
  T.tap(T.L().back, '返回'); T.toScene('levels');
  T.tap(T.L().lv0, '第一关'); T.toScene('setup');
  T.tap(T.L().tabs.body, '车身'); T.stroke(HAND.hull);
  const n1 = ac.log.starts.filter(v => reaches(v, bus().sfxBus)).length;
  T.expect(n1 === n0, '关掉以后按钮、画线、过关都不再建音效节点');

  console.log('== 关掉音乐');
  T.step(60);
  T.expect(musicVoices(clock.t - 1).length > 0, '关之前音乐在响');
  G.go('settings', { back: 'setup', backArgs: { level: 0 } }); T.toScene('settings');
  T.tap(T.L().music, '音乐开关');
  T.expect(st.music === false && T.store.ccc_progress_v1.settings.music === false, '音乐关掉并存档');
  T.expect(bus().musicBus.gain.value === 0, '音乐总线立即归零');
  const live = ac.log.starts.filter(v => reaches(v, bus().musicBus) && v.stopAt > clock.t + 0.1);
  T.expect(live.length === 0, '已经排好的音都提前停掉');
  const toff = clock.t; T.step(300);
  T.expect(musicVoices(toff).length === 0, '关掉后 5 秒没有新的音乐');
  T.tap(T.L().music, '音乐开关');
  const ton = clock.t; T.step(120);
  T.expect(musicVoices(ton).length > 0 && bus().musicBus.gain.value > 0, '再打开音乐接着响');

  T.expect(ac.log.errors.length === 0, '假 WebAudio 没报错（参数都合法）' + (ac.log.errors.length ? '：' + ac.log.errors.slice(0, 3).join(' / ') : ''));
  console.log('  节点统计：' + JSON.stringify(ac.log.created));
}

// 没有 WebAudio：照常跑，不出错
function noAudio() {
  console.log('== 没有 WebAudio');
  const T = harness({ H: 667, out: 'shots' });
  useTestLevel();
  T.expect(!global.wx.createWebAudioContext, '假 wx 里没有 createWebAudioContext');
  T.toScene('title', 2000);
  T.tap(T.L().start, '开始'); T.toScene('levels');
  for (const n of T.G.audio.debug().names) T.G.audio.play(n, 1);
  T.G.audio.setMusic(true, 'race'); T.G.audio.duck(true); T.G.audio.refresh(); T.step(30);
  T.expect(!T.G.audio.debug().ready, '没有声音也不报错');
}

if (require.main === module) {
  try {
    main();
    noAudio();
    console.log('全部通过');
  } catch (e) {
    console.error(e.stack || e);
    process.exit(1);
  }
}

module.exports = { fakeAudioContext };
