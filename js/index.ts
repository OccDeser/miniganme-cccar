// 微信小游戏入口。npm run build 把它和它引用的所有模块打包成根目录的 game.js
import { createPlatform } from './platform/wx';
import { createGame } from './game/main.js';

const platform = createPlatform();
const game = createGame(platform);

let last = Date.now();
function loop() {
  const now = Date.now();
  game.frame((now - last) / 1000);
  last = now;
  platform.raf(loop);
}
platform.raf(loop);
