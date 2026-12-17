// 声音：没有音频文件，全部用 WebAudio 现场合成。
// 音效：短音、扫频、噪声；音乐：五声音阶的拨弦，随机游走，轻轻的。
// 平台没有 WebAudio 时所有调用都是空操作。
const PENTA = [0, 2, 4, 7, 9];   // 宫商角徵羽

function createAudio(P, settings) {
  let ac = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null, failed = false;
  const music = { on: false, next: 0, step: 0, idx: 5, tempo: 0.42 };

  function ensure() {
    if (ac || failed) return ac;
    try {
      ac = P.audioContext ? P.audioContext() : null;
      if (!ac) { failed = true; return null; }
      master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination);
      sfxBus = ac.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
      musicBus = ac.createGain(); musicBus.gain.value = 0.22; musicBus.connect(master);
      const n = Math.floor(ac.sampleRate * 0.6);
      noiseBuf = ac.createBuffer(1, n, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { failed = true; ac = null; }
    return ac;
  }

  // 一个音：freq 起始频率，t0 相对现在的延迟，dur 时长；opt.to 结束频率，opt.type 波形，opt.vol 音量
  function tone(freq, t0, dur, opt, bus) {
    opt = opt || {};
    const t = ac.currentTime + (t0 || 0);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = opt.type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (opt.to) o.frequency.exponentialRampToValueAtTime(opt.to, t + dur);
    const v = opt.vol == null ? 0.3 : opt.vol;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + (opt.attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // 一段噪声：f0→f1 是带通滤波的中心频率（没有滤波器就直接放）
  function noise(t0, dur, opt) {
    opt = opt || {};
    const t = ac.currentTime + (t0 || 0);
    const s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = noiseBuf;
    let node = s;
    if (ac.createBiquadFilter) {
      const f = ac.createBiquadFilter();
      f.type = opt.filter || 'bandpass';
      f.Q.value = opt.q || 1.2;
      f.frequency.setValueAtTime(opt.f0 || 1000, t);
      if (opt.f1) f.frequency.exponentialRampToValueAtTime(opt.f1, t + dur);
      s.connect(f); node = f;
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opt.vol || 0.3, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g); g.connect(sfxBus);
    s.start(t); s.stop(t + dur + 0.05);
  }

  const hz = semi => 293.66 * Math.pow(2, semi / 12);   // 以 D 为宫

  const SFX = {
    tap: () => tone(740, 0, 0.06, { vol: 0.12 }),
    recog: () => { tone(880, 0, 0.14, { type: 'triangle', vol: 0.2 }); tone(1318, 0.07, 0.2, { type: 'triangle', vol: 0.2 }); },
    swap: () => { noise(0, 0.28, { f0: 500, f1: 3500, vol: 0.22 }); tone(660, 0.12, 0.16, { type: 'triangle', vol: 0.2 }); tone(990, 0.2, 0.22, { type: 'triangle', vol: 0.2 }); },
    pickup: () => [1046, 1318, 1568, 2093].forEach((f, i) => tone(f, i * 0.055, 0.2, { type: 'triangle', vol: 0.18 })),
    ball: () => { tone(380, 0, 0.4, { to: 160, vol: 0.4 }); tone(760, 0, 0.2, { to: 320, vol: 0.12 }); },
    pop: () => { noise(0, 0.14, { f0: 2500, f1: 600, vol: 0.45 }); tone(900, 0, 0.08, { to: 300, vol: 0.15 }); },
    skill: () => { tone(300, 0, 0.4, { to: 1200, type: 'sawtooth', vol: 0.08 }); tone(600, 0.05, 0.35, { to: 1800, type: 'triangle', vol: 0.12 }); },
    jump: () => tone(240, 0, 0.25, { to: 760, type: 'square', vol: 0.08 }),
    splash: () => { noise(0, 0.45, { f0: 1800, f1: 350, vol: 0.35 }); noise(0.05, 0.3, { f0: 4000, f1: 1500, vol: 0.12, filter: 'highpass' }); },
    thud: () => tone(120, 0, 0.18, { to: 45, vol: 0.45 }),
    flip: () => { tone(500, 0, 0.18, { to: 250, type: 'triangle', vol: 0.15 }); tone(350, 0.12, 0.25, { to: 180, type: 'triangle', vol: 0.15 }); },
    win: () => [0, 2, 4, 7, 9, 12, 16].forEach((s, i) => tone(hz(s + 12), i * 0.085, 0.5, { type: 'triangle', vol: 0.18 })),
    lose: () => [7, 4, 2, 0].forEach((s, i) => tone(hz(s), i * 0.16, 0.45, { type: 'triangle', vol: 0.2 })),
    star: i => { tone(hz(12 + [0, 4, 7][i || 0]), 0, 0.5, { type: 'triangle', vol: 0.25 }); tone(hz(24 + [0, 4, 7][i || 0]), 0, 0.3, { vol: 0.08 }); },
    stamp: () => { tone(90, 0, 0.2, { to: 40, vol: 0.5 }); noise(0, 0.08, { f0: 800, vol: 0.2 }); },
  };

  // 背景音乐：每拍有一定概率拨一个音，音高随机游走；每四拍一个低音
  function pluck(semi, t0, vol) {
    tone(hz(semi), t0, 1.4, { type: 'triangle', vol, attack: 0.004 }, musicBus);
    tone(hz(semi + 12), t0, 0.5, { vol: vol * 0.25, attack: 0.004 }, musicBus);
  }
  function noteOf(i) { const o = Math.floor(i / 5); return PENTA[((i % 5) + 5) % 5] + o * 12; }

  function updateMusic() {
    if (!ac || !music.on || !settings.music) return;
    if (music.next < ac.currentTime) music.next = ac.currentTime + 0.05;
    while (music.next < ac.currentTime + 0.25) {
      const t = music.next - ac.currentTime;
      if (music.step % 4 === 0) pluck(noteOf(Math.random() < 0.6 ? 0 : 3) - 12, t, 0.22);
      if (Math.random() < 0.62) {
        music.idx += [-2, -1, -1, 1, 1, 2][Math.floor(Math.random() * 6)];
        music.idx = Math.max(2, Math.min(11, music.idx));
        pluck(noteOf(music.idx), t, 0.16 + Math.random() * 0.08);
      }
      music.step++;
      music.next += music.tempo * (Math.random() < 0.15 ? 1.5 : 1);
    }
  }

  return {
    // 第一次触摸时调用：iOS 要用户操作后才能出声
    unlock() { if (ensure() && ac.resume) ac.resume(); },
    play(name, arg) {
      if (!settings.sound || !ensure()) return;
      try { SFX[name](arg); } catch (e) { /* 个别设备不支持某个节点，忽略 */ }
    },
    // 菜单里慢一点，比赛中快一点
    setMusic(on, tempo) { music.on = on; if (tempo) music.tempo = tempo; },
    update() { try { updateMusic(); } catch (e) { music.on = false; } },
    setMusicVolume(v) { if (musicBus) musicBus.gain.value = v; },
  };
}

module.exports = { createAudio };
