// 世界素材的原图都是 codex（gpt-6.3-astra）按 docs/art/ref-race.jpg 的画风画的，放在 .cache/world-src/（不进仓库）。
// 这里记着每张原图的提示词，原图丢了可以照着重画：
//   node tools/assets/world-src/prompts.js            列出要画的图和命令
//   node tools/assets/world-src/prompts.js c2-sky     只打印一张的命令
// 有的图要先画别的图当参考（refs）：比如 c2-tall 照着 c1-tall 的物体和摆位，只换光照，各主题的物体才对得上。
// 透明的图画在纯品红底上，tools/assets/world.js 里抠掉；天空横向无缝靠 world.js 找接缝裁掉重叠的一段。
const STYLE = 'in exactly the same art style and color treatment as the attached reference image (cinematic, realistic digital matte painting of a vehicle proving ground; crisp clean edges; muted desaturated industrial palette; mature and premium — not cartoon, not cute, no ink wash, no calligraphy).';
const BG = 'Background: perfectly flat, solid, pure magenta #FF00FF filling the whole image — no gradient, no floor, no ground line, no cast shadows, no reflections, no glow, halo, bloom or light rays spilling onto the background.';

// 四个主题的光（远景物体用）
const LIGHT = {
  c1: 'early dawn, cool blue-grey ambient light, faint warm orange rim light from the right, the windows softly lit warm from inside, floodlamps switched off.',
  c2: 'mid-morning under a heavy overcast sky: flat, soft, diffuse grey daylight, no rim light, no strong shadows, slightly cool neutral colours, surfaces slightly damp; windows unlit, lamps switched off.',
  c3: 'golden-hour dusk: a warm orange low sun from behind on the right gives a strong warm rim light on the right-facing edges and tops, while the rest of each object is in cool blue-violet shade (backlit, fairly dark, high contrast); windows lit warm from inside; floodlamps just switched on — lamp faces glowing pale white, but absolutely no glow or light rays on the background.',
  c4: 'night during heavy artificial rain: objects mostly dark navy-blue, lit from the front-left by cold white floodlight with deep shadows, wet glossy surfaces with bright specular highlights; windows brightly lit warm; floodlamps ON with brilliant white lamp faces — but absolutely no glow, halo, bloom or light rays on the background, keep the magenta background perfectly clean.',
};
// 四个主题的天空（连远山）
const SKY = {
  c1: 'Time: early dawn before sunrise. Cold blue-grey sky at the top, several long thin layers of stratus clouds with soft peach and orange undersides, a pale warm orange glow low on the horizon.',
  c2: 'Time: mid-morning under a heavy overcast sky. A uniform soft grey cloud deck with subtle darker cloud texture and a few lighter breaks, diffuse light, no sun visible, the sky slightly brighter towards the horizon; the mountains are muted blue-grey and partly veiled by low mist.',
  // 第一版（"…fading to dusty violet-blue at the top"）画出来上半张天是蓝的，跟黎明分不开；#20 重画成整张暖色
  c3: 'Time: golden-hour dusk, a warm sky overall with no blue in it. Deep amber and molten gold glow along the horizon, rising through warm apricot, peach and salmon-rose in the middle of the sky, to a muted warm mauve-grey (dusty plum) only at the very top edge — no blue or cyan anywhere in the sky. The sun is a bright soft pale-gold disc just touching the mountain ridge at about 68% of the image width, with a soft warm halo; long thin streaks of altocumulus clouds lit orange, gold and pink from below, their tops in warm grey-violet shade; the mountains are dark warm plum-brown silhouettes, backlit, with hazy glowing amber air between the ridges.',
  c4: 'Time: night with an artificial rainstorm. Very dark navy-blue sky, heavy dark storm clouds faintly lit from below by artificial light (cold blue-white, with a hint of sodium-orange glow along the horizon from distant facilities), the mountains are near-black blue silhouettes barely separated from the clouds by thin mist. No stars, no moon, no lightning bolts.',
};
const sky = t => 'Paint a wide background panorama for a 2D side-scrolling game, ' + STYLE + ' Content: ONLY the sky and a distant mountain range. Absolutely no buildings, towers, fences, poles, lights, vehicles, roads, ground objects, birds, text or UI. Landscape image 1536x1024. ' + SKY[t] +
  ' A hazy mountain range sits along the bottom: the highest peaks reach up to about 70% of the image height measured from the top, the mountain bases are at about 88%, and the bottom 12% is a flat, featureless hazy distant plain. Mountains are layered (farther ridges lighter and hazier). The image must tile seamlessly horizontally: the left edge must continue exactly into the right edge (same cloud bands and ridge height at both edges).';
const relight = t => 'The first attached image shows the art style. The second attached image is a game sprite sheet. Redraw exactly the same objects in exactly the same positions, sizes, proportions and layout (landscape 1536x1024), ' + STYLE + ' ' + BG + ' Change only the lighting and time of day to: ' + LIGHT[t];

const SRC = {
  'c1-sky': { prompt: sky('c1') },
  'c2-sky': { prompt: sky('c2') },
  'c3-sky': { prompt: sky('c3') },
  'c4-sky': { prompt: sky('c4') },
  'c1-tall': { prompt: 'Create a game sprite sheet ' + STYLE + ' ' + BG + ' Landscape image 1536x1024. Four separate objects standing side by side in one row from left to right, bottoms aligned on one baseline near the bottom edge, separated by wide magenta gaps (never touching or overlapping), each complete and uncropped, in strict side elevation (straight-on orthographic view, no perspective): (1) a tall concrete airfield-style control tower — slender concrete shaft, a glass observation cab with a steel railing balcony near the top, a roof antenna mast and a small satellite dish, a black-and-yellow quartered crash-test target disc painted on the shaft, yellow-black hazard stripes at its base; it fills about 90% of the image height; (2) a tall galvanized steel lattice floodlight mast with a rectangular array of eight stadium lamps at the top, about 95% of the image height, thin; (3) a windsock on a thin steel pole, red-and-white striped sock blowing horizontally to the right, about 45% of the image height; (4) a smaller floodlight mast of the same design as (2), about 50% of the image height. Lighting: ' + LIGHT.c1 },
  'c2-tall': { refs: ['c1-tall'], prompt: relight('c2') },
  'c3-tall': { refs: ['c1-tall'], prompt: relight('c3') },
  'c4-tall': { refs: ['c1-tall'], prompt: relight('c4') },
  'c1-wide': { prompt: 'Create a game sprite sheet ' + STYLE + ' ' + BG + ' Landscape image 1536x1024. Four separate objects, separated by wide magenta gaps (never touching or overlapping), each complete and uncropped, in strict side elevation (straight-on orthographic view, no perspective), each standing on a flat bottom: top half of the image: (1) a wide low vehicle test hall / hangar with a gently curved corrugated metal roof, a long row of high clerestory windows and two large closed sliding doors, about 1300 px wide and 300 px tall. Bottom half, left to right: (2) a stack of two shipping containers seen from the long side (lower one weathered blue-grey, upper one rusty orange), (3) a small single-storey concrete workshop hut with a roll-up door, a small window and a wall-mounted air-conditioner unit, (4) a portable site office cabin with two windows and a short metal stair. Lighting: ' + LIGHT.c1 },
  'c2-wide': { refs: ['c1-wide'], prompt: relight('c2') },
  'c3-wide': { refs: ['c1-wide'], prompt: relight('c3') },
  'c4-wide': { refs: ['c1-wide'], prompt: relight('c4') },
  concrete: { prompt: 'Create a seamless tileable texture, square 1024x1024, matching the concrete wall in the lower half of the attached reference image: flat orthographic front view of smooth cast-in-place architectural exposed concrete, medium cool grey, subtle mottling, faint vertical water stains, very fine pores. Formwork panel joints form a regular grid of exactly 2 panels across and 4 panels down (each panel 512 px wide and 256 px tall), joints are thin, slightly darker recessed lines; small round dark form-tie holes in each panel arranged in 2 rows of 3. Even, flat, shadowless lighting, no vignette, no perspective, no objects, no text. The texture must tile seamlessly in both directions (joints exactly on the edges are fine).' },
  props: { prompt: 'Create a game sprite sheet ' + STYLE + ' ' + BG + ' Landscape image 1536x1024. Eight separate small objects, arranged in two rows of four, separated by wide magenta gaps (never touching or overlapping), each complete and uncropped, in strict side elevation (straight-on orthographic view, no perspective), each standing on a flat bottom: (1) an orange traffic cone with two white reflective bands, on a black square base; (2) a water-filled plastic road barrier, orange-red with white reflective stripes, seen from its long side; (3) a black-and-yellow striped A-frame road barricade; (4) a triangular yellow warning sign with a black exclamation mark, on a thin grey post; (5) a stack of three old black car tyres; (6) two steel oil drums side by side, one dark blue and one grey; (7) a blank rectangular distance-marker board — plain white board with a thin black border on two short grey posts, completely empty, no text; (8) a yellow diamond warning sign with a black pictogram of a car driving through water waves, on a thin grey post. Soft neutral overcast daylight. No text anywhere.' },
  crates: { prompt: 'Create a game sprite sheet ' + STYLE + ' ' + BG + ' Landscape image 1536x1024. Three industrial cargo crates of identical size, each seen perfectly straight-on as a square front face (orthographic, no perspective, no visible top or sides), about 400 px square, arranged in one row with wide magenta gaps between them. Each crate: a sturdy steel frame with chamfered steel corner brackets and bolts, dark charcoal blue-grey painted metal panels with light wear and scratches, a band of yellow-and-black diagonal hazard stripes along the bottom edge, a small blank riveted plate in the top left corner. In the centre of each front face a large bold flat safety-yellow (#F2C230) stencil icon: crate 1 — two horizontal arrows pointing in opposite directions, one above the other (a swap icon); crate 2 — a globe drawn as a circle with latitude and longitude lines; crate 3 — a single bold lightning bolt. Soft neutral daylight from the upper left. No text anywhere.' },
  gates: { prompt: 'Create a game sprite sheet ' + STYLE + ' ' + BG + ' Landscape image 1536x1024. Two gantry gates for a vehicle test track side by side, separated by a wide magenta gap, each complete and uncropped, in strict front elevation (straight-on orthographic view, no perspective), standing on a flat bottom, each about 700 px wide and 640 px tall: (1) START gate: two square galvanized steel lattice truss columns on small concrete footings, joined at the top by a horizontal steel truss beam that carries a black housing with a horizontal row of five round start lights (unlit) and yellow-and-black hazard stripes on the beam ends; (2) FINISH gate: the same two truss columns and top truss beam carrying a large black-and-white checkered banner hanging below the beam. The opening between and below the columns must be empty magenta background. Soft neutral daylight. No text, no logos.' },
};

if (require.main === module) {
  const path = require('path');
  const root = path.join(__dirname, '..', '..', '..');
  const dir = path.join(root, '.cache', 'world-src');
  const want = process.argv.slice(2);
  for (const name of want.length ? want : Object.keys(SRC)) {
    const s = SRC[name];
    if (!s) { console.error('没有这张图：' + name); continue; }
    const refs = [path.join(root, 'docs', 'art', 'ref-race.jpg')].concat((s.refs || []).map(r => path.join(dir, r + '.png')));
    console.log('# ' + name);
    console.log('codex exec -m gpt-6.3-astra --skip-git-repo-check -s workspace-write -C "' + dir + '" ' + refs.map(r => '-i "' + r + '"').join(' ') +
      ' -- "' + s.prompt.replace(/"/g, '\\"') + ' Save the generated image file into the current directory as ' + name + '.png and reply with the saved file path only." < /dev/null\n');
  }
}

module.exports = { SRC, STYLE, BG, LIGHT, SKY };
