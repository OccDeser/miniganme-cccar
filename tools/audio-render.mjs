// 试听：用真的 WebAudio（node-web-audio-api 的 OfflineAudioContext）把 audio.js 的音效和音乐渲染成 wav，
// 顺便量一下峰值和最响的 50 毫秒，调音量平衡用。不用开手机。
//   npm install --no-save node-web-audio-api     第一次先装（不写进 package.json）
//   node tools/audio-render.mjs                  wav 放在 shots/audio/
//   node tools/audio-render.mjs 目录
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import fs from 'fs';
import path from 'path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || path.join(root, 'shots', 'audio');
let OfflineAudioContext;
try { ({ OfflineAudioContext } = await import('node-web-audio-api')); } catch (e) {
  console.error('需要先装：npm install --no-save node-web-audio-api');
  process.exit(1);
}
const require = createRequire(import.meta.url);
const { createAudio } = require(path.join(root, 'js/game/audio.js'));
const SR = 44100;
fs.mkdirSync(out, { recursive: true });

function wav(file, d) {
  const n = d.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24);
  b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, d[i])) * 32767), 44 + i * 2);
  fs.writeFileSync(file, b);
}
const db = x => (20 * Math.log10(Math.max(1e-9, x))).toFixed(1).padStart(6);
// 峰值、最响的 50 毫秒（RMS）
function stats(d) {
  const W = Math.floor(SR * 0.05);
  let peak = 0, win = 0, loud = 0;
  for (let i = 0; i < d.length; i++) {
    peak = Math.max(peak, Math.abs(d[i]));
    win += d[i] * d[i];
    if (i >= W) { win -= d[i - W] * d[i - W]; loud = Math.max(loud, win / W); }
  }
  return '峰值 ' + db(peak) + ' dB   最响 50ms ' + db(Math.sqrt(loud)) + ' dB';
}
const rms = (d, t0, t1) => { let s = 0; const a = Math.floor(t0 * SR), b = Math.floor(t1 * SR); for (let i = a; i < b; i++) s += d[i] * d[i]; return db(Math.sqrt(s / (b - a))); };

// script(audio, at)：at(秒, fn) 到时候做 fn；按 60 帧每秒调 audio.update()，和游戏里一样
async function render(name, secs, script, settings) {
  const ctx = new OfflineAudioContext(1, Math.floor(SR * secs), SR);
  let clock = 0;
  // 离线渲染前 currentTime 不走，这里换成自己的时钟，把整段的音都先排好
  const ac = new Proxy(ctx, { get(t, k) { if (k === 'currentTime') return clock; const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
  const audio = createAudio({ audioContext: () => ac }, Object.assign({ sound: true, music: false }, settings));
  audio.unlock();
  const ev = [];
  script(audio, (t, fn) => ev.push({ t, fn }));
  ev.sort((a, b) => a.t - b.t);
  for (let f = 0; f / 60 < secs - 0.5; f++) {
    clock = f / 60;
    while (ev.length && ev[0].t <= clock) ev.shift().fn();
    audio.update();
  }
  const d = (await ctx.startRendering()).getChannelData(0);
  wav(path.join(out, name + '.wav'), d);
  return d;
}

const ARG = { star: 0, splash: 1, thud: 1 };
const names = createAudio({}, {}).debug().names;
console.log('音效（单独放）');
for (const n of names) {
  const d = await render('sfx-' + n, n === 'win' || n === 'lose' ? 3.5 : 2, (a, at) => at(0.05, () => a.play(n, ARG[n])));
  console.log('  ' + n.padEnd(8) + stats(d));
}
console.log('音乐');
for (const style of ['menu', 'race']) {
  const d = await render('music-' + style, 24, (a, at) => at(0, () => a.setMusic(true, style)), { music: true });
  console.log('  ' + style.padEnd(8) + stats(d));
}
// 一段比赛：音乐 + 各种音效，15–18 秒暂停，22 秒过关
const mix = await render('mix-race', 26, (a, at) => {
  at(0, () => a.setMusic(true, 'race'));
  at(2, () => a.play('tap')); at(2.1, () => a.play('swap'));
  at(4, () => a.play('pickup')); at(6, () => a.play('ball')); at(9, () => a.play('pop'));
  at(10, () => a.play('splash', 0.8)); at(11.5, () => a.play('skill')); at(12.5, () => a.play('jump')); at(13.6, () => a.play('thud', 1));
  at(15, () => { a.play('tap'); a.duck(true); }); at(18, () => { a.play('tap'); a.duck(false); });
  at(20, () => a.play('flip')); at(22, () => { a.play('win'); a.setMusic(false); });
  at(24, () => a.play('star', 0)); at(24.4, () => a.play('star', 1)); at(24.8, () => a.play('star', 2)); at(25.1, () => a.play('stamp'));
}, { music: true });
console.log('比赛混音  ' + stats(mix));
console.log('  音乐 RMS：暂停前 ' + rms(mix, 14, 15) + ' dB，暂停中 ' + rms(mix, 16, 17.8) + ' dB，继续后 ' + rms(mix, 19, 19.9) + ' dB');
console.log('wav 在 ' + out);
