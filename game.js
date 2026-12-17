// 微信小游戏入口
const { createPlatform } = require('./js/platform/wx.js');
const { createGame } = require('./js/game/main.js');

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
