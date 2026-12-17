// 微信小游戏平台适配：画布、触摸、存档、震动、分享。换平台（如抖音）只需另写一份同样接口的文件。
function createPlatform() {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const W = info.windowWidth, H = info.windowHeight, dpr = info.pixelRatio || 2;
  const canvas = wx.createCanvas();   // 第一次创建的就是屏幕画布
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  const safeTop = (info.safeArea && info.safeArea.top) || info.statusBarHeight || 20;
  // 底部 Home 横条等不能放操作的高度
  const safeBottom = info.safeArea && info.safeArea.bottom ? Math.max(0, H - info.safeArea.bottom) : 0;

  const listeners = [];
  const conv = e => Array.from(e.changedTouches || []).map(t => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
  wx.onTouchStart(e => listeners.forEach(f => f('start', conv(e))));
  wx.onTouchMove(e => listeners.forEach(f => f('move', conv(e))));
  wx.onTouchEnd(e => listeners.forEach(f => f('end', conv(e))));
  wx.onTouchCancel(e => listeners.forEach(f => f('end', conv(e))));

  if (wx.showShareMenu) wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
  if (wx.onShareAppMessage) wx.onShareAppMessage(() => ({ title: '写一个字，造一辆车' }));

  return {
    ctx, W, H, dpr, safeTop, safeBottom,
    onTouch: f => listeners.push(f),
    load(key, def) {
      try { const v = wx.getStorageSync(key); return v === '' || v == null ? def : v; } catch (e) { return def; }
    },
    save(key, v) { try { wx.setStorageSync(key, v); } catch (e) { /* 存档失败不影响游戏 */ } },
    vibrate() { if (wx.vibrateShort) wx.vibrateShort({ type: 'light' }); },
    raf: f => requestAnimationFrame(f),
    now: () => Date.now(),
  };
}

module.exports = { createPlatform };
