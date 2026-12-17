// 声音：没有音频文件，全部用 WebAudio 现场合成。平台没有 WebAudio 时所有调用都是空操作。
// 音色（都在 D 宫五声音阶上，和背景音乐不打架）：
//   拨弦  古筝/琵琶：锯齿波过低通，亮度和音量一起衰减，起音略高再落回原音，外加一点拨片声
//   木鱼  很短的正弦，音高往下一沉，带一下敲击声
//   铃    碰铃/磬：几个不成倍数的泛音，高的先消失
//   鼓    低频正弦往下扫
// 背景音乐：一句八拍，句子重复再变化（A A′ B A′），低音按 宫-羽-徵-宫 走；菜单慢，比赛快一点并加木鱼。
// 音效、音乐分两路，最后一起过一点回声和压缩，叠在一起也不刺耳。
// 接口：
//   unlock()               第一次触摸时调（iOS 要用户操作后才能出声）
//   play(name, arg)        放音效，名字见 SFX；settings.sound 关着时什么也不做
//   setMusic(on, style)    style：'menu' | 'race'，或旧写法的每拍秒数（≥0.45 当菜单）
//   duck(on)               暂停时把音乐压小
//   refresh()              改了 settings 以后调，立即生效（update 里也会自己发现）
//   update()               每帧调，排背景音乐
const PENTA = [0, 2, 4, 7, 9];   // 宫商角徵羽（半音）
const hz = semi => 293.66 * Math.pow(2, semi / 12);   // 以 D4 为宫

const MUSIC_LEVEL = 0.5;   // 音乐总线音量
const DUCK = 0.35;         // 暂停时音乐剩多少
const STYLE = {
  menu: { tempo: 0.52, density: 0.55, bassEvery: 4, wood: false, bell: true },
  race: { tempo: 0.34, density: 0.7, bassEvery: 2, wood: true, bell: false },
};
const BASS = [0, 4, 3, 0];   // 每小节的低音（音阶序号）：宫 羽 徵 宫
// 铃的泛音：[频率倍数, 音量, 余音长短]
const BELL = [[1, 1, 1], [2.01, 0.35, 0.55], [2.76, 0.4, 0.4], [5.4, 0.18, 0.2], [8.93, 0.07, 0.1]];

function createAudio(P, settings) {
  let ac = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null, failed = false;
  let ducked = false;
  const applied = { sound: null, music: null };
  const music = { on: false, style: STYLE.menu, tempo: STYLE.menu.tempo, next: 0, step: 0, phrase: null, theme: null, n: 0, idx: 7, voices: [] };

  // 可选的节点（回声、压缩）坏了不影响出声
  function optional(f) { try { f(); } catch (e) { /* 个别设备不支持，跳过 */ } }

  function ensure() {
    if (ac || failed) return ac;
    try {
      ac = P.audioContext ? P.audioContext() : null;
      if (!ac) { failed = true; return null; }
      master = ac.createGain(); master.gain.value = 0.8;
      let dest = ac.destination;
      optional(() => {
        if (!ac.createDynamicsCompressor) return;
        const c = ac.createDynamicsCompressor();
        c.threshold.value = -14; c.knee.value = 12; c.ratio.value = 4; c.attack.value = 0.003; c.release.value = 0.2;
        c.connect(dest); dest = c;
      });
      master.connect(dest);
      sfxBus = ac.createGain(); sfxBus.gain.value = 0; sfxBus.connect(master);
      musicBus = ac.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
      // 一点回声，像在屋里弹琴：音乐送得多，音效送得少
      optional(() => {
        if (!ac.createDelay) return;
        const d = ac.createDelay(1), fb = ac.createGain(), wet = ac.createGain();
        d.delayTime.value = 0.23; fb.gain.value = 0.3; wet.gain.value = 0.55;
        if (ac.createBiquadFilter) {
          const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
          d.connect(lp); lp.connect(fb);
        } else d.connect(fb);
        fb.connect(d); d.connect(wet); wet.connect(master);
        const ms = ac.createGain(); ms.gain.value = 0.35; musicBus.connect(ms); ms.connect(d);
        const ss = ac.createGain(); ss.gain.value = 0.12; sfxBus.connect(ss); ss.connect(d);
      });
      const n = Math.floor(ac.sampleRate);
      noiseBuf = ac.createBuffer(1, n, ac.sampleRate);
      const data = noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
      applyLevels(true);
    } catch (e) { failed = true; ac = null; }
    return ac;
  }

  // 音量平滑地变到 v（sec 秒内）；不支持自动化的就直接设
  function glide(param, v, sec) {
    const t = ac.currentTime;
    try {
      param.cancelScheduledValues(t);
      param.setValueAtTime(param.value, t);
      param.linearRampToValueAtTime(v, t + Math.max(0.005, sec));
    } catch (e) { param.value = v; }
  }

  // 按开关和暂停状态设两路音量。instant：刚建好时直接设
  function applyLevels(instant) {
    if (!ac) return;
    const sound = settings.sound ? 1 : 0;
    if (sound !== applied.sound) {
      if (instant) sfxBus.gain.value = sound; else glide(sfxBus.gain, sound, 0.03);
      applied.sound = sound;
    }
    const m = settings.music && music.on ? MUSIC_LEVEL * (ducked ? DUCK : 1) : 0;
    if (m !== applied.music) {
      // 关音乐要立刻停；暂停压小、换场景淡出慢一点
      const sec = !settings.music ? 0.06 : !music.on ? 0.5 : applied.music > m ? 0.25 : 0.4;
      if (instant) musicBus.gain.value = m; else glide(musicBus.gain, m, sec);
      applied.music = m;
      if (!settings.music) stopMusicVoices();
    }
  }

  // ---- 基本音 ----
  const busOf = bus => bus || sfxBus;
  function track(node, end, bus) { if (bus && bus === musicBus) music.voices.push({ node, end }); }

  // 从几乎无声升到 peak，再指数衰减到无声
  function env(g, t, peak, attack, decay) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  // 一个振荡器音：t0 相对现在的延迟，dur 余音；opt.to 滑到的频率（用 opt.glide 秒），opt.type 波形，opt.vol 音量
  function tone(freq, t0, dur, opt, bus) {
    opt = opt || {};
    const t = ac.currentTime + (t0 || 0), attack = opt.attack || 0.005;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = opt.type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (opt.to) o.frequency.exponentialRampToValueAtTime(opt.to, t + (opt.glide || dur));
    env(g, t, opt.vol == null ? 0.2 : opt.vol, attack, dur);
    o.connect(g); g.connect(busOf(bus));
    o.start(t); o.stop(t + attack + dur + 0.05);
    track(o, t + attack + dur + 0.05, bus);
  }

  // 一段噪声：过滤波器（默认带通），f0→f1 是中心频率
  function noise(t0, dur, opt, bus) {
    opt = opt || {};
    const t = ac.currentTime + (t0 || 0), attack = opt.attack || 0.004;
    const s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = noiseBuf; s.loop = true;
    let node = s;
    if (ac.createBiquadFilter) {
      const f = ac.createBiquadFilter();
      f.type = opt.filter || 'bandpass';
      f.Q.value = opt.q || 1;
      f.frequency.setValueAtTime(opt.f0 || 1000, t);
      if (opt.f1) f.frequency.exponentialRampToValueAtTime(opt.f1, t + attack + dur);
      s.connect(f); node = f;
    }
    env(g, t, opt.vol || 0.1, attack, dur);
    node.connect(g); g.connect(busOf(bus));
    s.start(t); s.stop(t + attack + dur + 0.05);
    track(s, t + attack + dur + 0.05, bus);
  }

  // 拨弦。opt.bright 滤波起始是基音的几倍（越大越亮），opt.dur 余音（默认高音短、低音长），opt.tick 拨片声
  function pluck(freq, t0, vol, opt, bus) {
    opt = opt || {};
    const t = ac.currentTime + (t0 || 0);
    const dur = opt.dur || Math.max(0.5, Math.min(2.6, 2.4 * Math.sqrt(220 / freq)));
    const o = ac.createOscillator(), g = ac.createGain();
    let src = o;
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq * 1.012, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.06);
    if (ac.createBiquadFilter) {
      const f = ac.createBiquadFilter();
      f.type = 'lowpass'; f.Q.value = 1.5;
      f.frequency.setValueAtTime(Math.min(12000, freq * (opt.bright || 7)), t);
      f.frequency.exponentialRampToValueAtTime(Math.max(150, freq * 1.2), t + dur * 0.5);
      o.connect(f); src = f;
    } else o.type = 'triangle';
    env(g, t, vol * 0.6, 0.003, dur);
    src.connect(g); g.connect(busOf(bus));
    o.start(t); o.stop(t + dur + 0.06);
    track(o, t + dur + 0.06, bus);
    // 基音垫一层正弦，余音更圆
    tone(freq, t0, dur * 1.1, { vol: vol * 0.45, attack: 0.004 }, bus);
    if (opt.tick !== false) noise(t0, 0.022, { filter: 'highpass', f0: Math.min(9000, freq * 5), vol: vol * 0.22, attack: 0.001 }, bus);
  }

  function wood(freq, t0, vol, bus) {
    tone(freq, t0, 0.08, { to: freq * 0.82, glide: 0.04, vol, attack: 0.001 }, bus);
    tone(freq * 2.63, t0, 0.025, { vol: vol * 0.25, attack: 0.001 }, bus);
    noise(t0, 0.015, { f0: Math.min(9000, freq * 3), q: 3, vol: vol * 0.35, attack: 0.001 }, bus);
  }

  function bell(freq, t0, vol, dur, bus) {
    for (const [r, v, d] of BELL) if (freq * r < 12000) tone(freq * r, t0, dur * d, { vol: vol * v, attack: 0.002 }, bus);
  }

  // 鼓：低频（手机喇叭放不出来）之上再叠一层中频的“咚”和敲击声，小喇叭也听得见
  function drum(freq, t0, vol, bus) {
    tone(freq, t0, 0.3, { to: freq * 0.45, glide: 0.16, vol, attack: 0.002 }, bus);
    tone(freq * 2.4, t0, 0.12, { to: freq * 1.2, glide: 0.08, vol: vol * 0.5, type: 'triangle', attack: 0.002 }, bus);
    noise(t0, 0.05, { filter: 'lowpass', f0: 1400, vol: vol * 0.4, attack: 0.001 }, bus);
  }

  const whoosh = (t0, dur, f0, f1, vol) => noise(t0, dur * 0.6, { f0, f1, q: 1.2, vol, attack: dur * 0.4 });
  // 水泡：一个往上滑的短音
  const drop = (t0, f, vol) => tone(f, t0, 0.05, { to: f * 1.7, glide: 0.04, vol, attack: 0.002 });

  // ---- 音效 ----
  const SFX = {
    tap: () => wood(1180, 0, 0.2),
    // 画板落笔：很轻的“沙”
    brush: () => noise(0, 0.07, { f0: 2600, f1: 1300, q: 0.7, vol: 0.14, attack: 0.01 }),
    // 一笔画完、零件装上（也用在存图纸）：两声清亮的铃
    part: () => { bell(hz(19), 0, 0.09, 0.8); bell(hz(24), 0.09, 0.11, 1.1); },
    swap: () => {
      whoosh(0, 0.24, 500, 3200, 0.09);
      [12, 16, 19].forEach((s, i) => pluck(hz(s), 0.1 + i * 0.05, 0.2, { dur: 0.9 }));
    },
    pickup: () => {
      [12, 14, 16, 19, 24].forEach((s, i) => pluck(hz(s), i * 0.045, 0.15, { dur: 0.7 }));
      bell(hz(31), 0.24, 0.06, 0.9);
    },
    ball: () => {
      tone(220, 0, 0.24, { to: 700, glide: 0.18, vol: 0.18 });
      tone(330, 0.03, 0.26, { to: 1050, glide: 0.2, vol: 0.07, type: 'triangle' });
      bell(hz(19), 0.16, 0.07, 1.0);
    },
    pop: () => {
      noise(0, 0.06, { filter: 'highpass', f0: 2500, vol: 0.22, attack: 0.001 });
      tone(1300, 0, 0.07, { to: 380, vol: 0.1, attack: 0.001 });
      [0.05, 0.09, 0.14].forEach(t => drop(t, 900 + Math.random() * 700, 0.04));
    },
    skill: () => {
      whoosh(0, 0.34, 400, 4200, 0.08);
      [0, 2, 4, 7, 9, 12].forEach((s, i) => pluck(hz(s + 12), i * 0.035, 0.11, { dur: 0.6 }));
      bell(hz(24), 0.22, 0.11, 1.2);
    },
    jump: () => { tone(190, 0, 0.24, { to: 640, glide: 0.16, vol: 0.18 }); wood(820, 0, 0.11); },
    // 入水、重落地：k 是轻重（0–1）
    splash: k => {
      k = k || 0.7;
      noise(0, 0.5, { filter: 'lowpass', f0: 3500, f1: 400, vol: 0.34 * k });
      noise(0.01, 0.16, { filter: 'highpass', f0: 4500, vol: 0.07 * k });
      for (let i = 0; i < 5; i++) drop(0.08 + i * 0.07 + Math.random() * 0.05, 500 + Math.random() * 600, 0.045 * k);
    },
    thud: k => {
      k = k || 0.7;
      drum(100, 0, 0.36 * k);
      noise(0, 0.05, { filter: 'lowpass', f0: 900, vol: 0.12 * k, attack: 0.001 });
    },
    // 翻车扶正：一阵风，再两声木鱼“嘿咻”
    flip: () => { whoosh(0, 0.3, 300, 1600, 0.12); wood(700, 0.08, 0.2); wood(1050, 0.24, 0.2); },
    // 过关：古筝刮奏一路上去，落在和弦上
    win: () => {
      [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24].forEach((s, i) => pluck(hz(s), i * 0.04, 0.11 + i * 0.005, { dur: 0.9 }));
      [12, 19, 24].forEach(s => pluck(hz(s), 0.56, 0.14, { dur: 2 }));
      bell(hz(24), 0.56, 0.1, 1.8);
    },
    lose: () => {
      [9, 7, 4, 2].forEach((s, i) => pluck(hz(s), i * 0.2, 0.16, { bright: 3, dur: 1.1 }));
      pluck(hz(-3), 0.85, 0.18, { bright: 2.5, dur: 2 });
      drum(70, 0.85, 0.12);
    },
    // 结算的星星：i 是第几颗（0–2），一颗比一颗高
    star: i => {
      const s = 24 + [0, 4, 7][i || 0];
      bell(hz(s), 0, 0.13, 1.4);
      pluck(hz(s - 12), 0, 0.11, { dur: 1 });
    },
    stamp: () => { drum(85, 0, 0.38); wood(420, 0, 0.11); },
    // ---- 机关 ----
    // 闸门、吊桥：铁链哗啦一阵，落下时一声闷响。down 为真是落下（关门、放桥）
    gate: down => {
      for (let i = 0; i < 6; i++) wood(1500 + Math.random() * 900, i * 0.045, 0.06);
      noise(0, 0.32, { f0: 1800, f1: 900, q: 2, vol: 0.06, attack: 0.02 });
      if (down) drum(90, 0.3, 0.3);
    },
    // 木桥断了：一声脆裂再一串碎木头
    crack: () => {
      noise(0, 0.05, { filter: 'highpass', f0: 2200, vol: 0.3, attack: 0.001 });
      wood(330, 0, 0.3);
      [0.06, 0.11, 0.17, 0.26].forEach((t, i) => wood(520 + i * 140 + Math.random() * 200, t, 0.12));
      drum(70, 0.05, 0.22);
    },
    // 弹射板：弹簧“嘣”往上一滑
    spring: () => { tone(160, 0, 0.3, { to: 900, glide: 0.12, vol: 0.18, type: 'triangle' }); tone(240, 0.01, 0.4, { to: 120, glide: 0.35, vol: 0.06 }); wood(900, 0, 0.12); },
    // 水箱满了、浮桥压沉：水声 + 一个往下沉的音
    fill: () => {
      noise(0, 0.4, { filter: 'lowpass', f0: 1800, f1: 500, vol: 0.14 });
      [0, 0.06, 0.13].forEach((t, i) => drop(t, 600 + i * 180, 0.05));
      tone(hz(7), 0.12, 0.5, { to: hz(0), glide: 0.4, vol: 0.06 });
    },
  };

  // ---- 背景音乐 ----
  function noteOf(i) { const o = Math.floor(i / 5); return PENTA[((i % 5) + 5) % 5] + o * 12; }
  const STEPS = [-2, -1, -1, 1, 1, 2, 0];
  // 编一句旋律：8 拍，每拍一个音（音阶序号）或空着；第 7 拍落在宫或徵，第 8 拍空着换气
  function makePhrase() {
    const p = [];
    let idx = music.idx;
    for (let i = 0; i < 8; i++) {
      if (i === 7 || (i > 0 && i < 6 && Math.random() > music.style.density)) { p.push(null); continue; }
      idx = Math.max(4, Math.min(12, idx + STEPS[Math.floor(Math.random() * STEPS.length)]));
      if (i === 6) idx = [5, 8, 10].reduce((a, b) => (Math.abs(b - idx) < Math.abs(a - idx) ? b : a));
      p.push(idx);
    }
    music.idx = idx;
    return p;
  }
  // 变奏：改一两个音
  function vary(p) {
    const q = p.slice();
    for (let k = 0; k < 2; k++) {
      const i = 1 + Math.floor(Math.random() * 5);
      if (q[i] != null) q[i] = Math.max(4, Math.min(12, q[i] + (Math.random() < 0.5 ? -1 : 1)));
    }
    return q;
  }
  // 句子顺序：A A′ B A′，然后换新的 A
  function nextPhrase() {
    const k = music.n++ % 4;
    if (k === 0 || !music.theme) { music.theme = makePhrase(); music.phrase = music.theme; }
    else if (k === 2) music.phrase = makePhrase();
    else music.phrase = vary(music.theme);
  }

  function beat(t) {
    const st = music.style, pos = music.step % 8;
    if (pos === 0 || !music.phrase) nextPhrase();
    const bar = Math.floor(music.step / 4) % 4;
    if (music.step % st.bassEvery === 0) pluck(hz(noteOf(BASS[bar]) - 12), t, 0.15, { bright: 3, tick: false }, musicBus);
    const n = music.phrase[pos];
    if (n != null) {
      // 偶尔带个装饰音（从上面一个音滑进来）
      if (Math.random() < 0.15 && t > 0.06) pluck(hz(noteOf(n + 1)), t - 0.06, 0.06, { dur: 0.3, tick: false }, musicBus);
      pluck(hz(noteOf(n)), t, 0.13 + Math.random() * 0.05, null, musicBus);
    }
    if (st.wood && music.step % 2 === 1) wood(pos % 4 === 3 ? 1400 : 1100, t, 0.045, musicBus);
    if (st.bell && music.step % 16 === 0) bell(hz(24), t, 0.035, 2.2, musicBus);
  }

  function updateMusic() {
    if (!music.on || !settings.music) return;
    const now = ac.currentTime;
    if (music.next < now) music.next = now + 0.1;
    while (music.next < now + 0.3) {
      beat(music.next - now);
      music.step++;
      music.next += music.tempo * (music.style === STYLE.menu ? 0.95 + Math.random() * 0.1 : 1);
    }
    if (music.voices.length > 80) music.voices = music.voices.filter(v => v.end > now);
  }

  // 关音乐时把已经排好、还在响的音都停掉
  function stopMusicVoices() {
    const t = ac.currentTime + 0.07;
    for (const v of music.voices) if (v.end > t) { try { v.node.stop(t); } catch (e) { /* 已经停了 */ } }
    music.voices = [];
  }

  return {
    unlock() { if (ensure() && ac.resume) { try { ac.resume(); } catch (e) { /* 忽略 */ } } },
    play(name, arg) {
      if (!settings.sound || !SFX[name] || !ensure()) return;
      try { applyLevels(); SFX[name](arg); } catch (e) { /* 个别设备不支持某个节点，忽略 */ }
    },
    setMusic(on, style) {
      if (typeof style === 'string' && STYLE[style]) { music.style = STYLE[style]; music.tempo = music.style.tempo; }
      else if (typeof style === 'number') { music.style = style >= 0.45 ? STYLE.menu : STYLE.race; music.tempo = style; }
      if (on && !music.on) music.next = 0;
      music.on = !!on;
      if (ac) applyLevels();
    },
    duck(on) { ducked = !!on; if (ac) applyLevels(); },
    refresh() { if (ac) applyLevels(); },
    update() {
      if (!ac) return;
      try { applyLevels(); updateMusic(); } catch (e) { music.on = false; }
    },
    // 旧接口：直接设音乐音量
    setMusicVolume(v) { if (musicBus) musicBus.gain.value = v; },
    // 测试用：当前状态
    debug: () => ({ ready: !!ac, sfxBus, musicBus, musicOn: music.on, ducked, style: music.style === STYLE.race ? 'race' : 'menu', names: Object.keys(SFX) }),
  };
}

module.exports = { createAudio };
