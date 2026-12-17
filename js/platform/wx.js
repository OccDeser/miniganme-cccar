// 微信小游戏平台适配：画布、触摸、存档、震动、分享、声音、前后台切换。
// 换平台（如抖音）只需另写一份同样接口的文件。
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

  let shareTitle = require('../game/brand.js').share.default, shareImage = null;
  const shareMsg = () => (shareImage ? { title: shareTitle, imageUrl: shareImage } : { title: shareTitle });
  if (wx.showShareMenu) wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
  if (wx.onShareAppMessage) wx.onShareAppMessage(shareMsg);
  if (wx.onShareTimeline) wx.onShareTimeline(shareMsg);

  // 声音：WebAudio（基础库 2.19 起）。没有就静音
  let audio = null;
  function audioContext() {
    if (audio === null) {
      try { audio = wx.createWebAudioContext ? wx.createWebAudioContext() : false; } catch (e) { audio = false; }
    }
    return audio || null;
  }

  const hideCbs = [], showCbs = [];
  if (wx.onHide) wx.onHide(() => { hideCbs.forEach(f => f()); if (audio && audio.suspend) audio.suspend(); });
  if (wx.onShow) wx.onShow(() => { if (audio && audio.resume) audio.resume(); showCbs.forEach(f => f()); });

  return {
    ctx, W, H, dpr, safeTop, safeBottom,
    onTouch: f => listeners.push(f),
    onHide: f => hideCbs.push(f),
    onShow: f => showCbs.push(f),
    load(key, def) {
      try { const v = wx.getStorageSync(key); return v === '' || v == null ? def : v; } catch (e) { return def; }
    },
    save(key, v) { try { wx.setStorageSync(key, v); } catch (e) { /* 存档失败不影响游戏 */ } },
    vibrate(strong) {
      if (strong && wx.vibrateShort) wx.vibrateShort({ type: 'heavy' });
      else if (wx.vibrateShort) wx.vibrateShort({ type: 'light' });
    },
    audioContext,
    // 图片：done(img)，失败 done(null)。src 是包内路径，如 'assets/ui/btn.png'
    loadImage(src, done) {
      if (!wx.createImage) { done(null); return; }
      const img = wx.createImage();
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = src;
    },
    // 字体（只支持 ttf，基础库 2.1 起）：返回字体名，失败返回 null
    loadFont(file) {
      try { return (wx.loadFont && wx.loadFont(file)) || null; } catch (e) { return null; }
    },
    // 离屏画布：第一个以后 wx.createCanvas() 出来的都是离屏画布，可以 drawImage 到屏幕上
    createOffscreen(w, h) {
      const c = wx.createCanvas();
      c.width = Math.max(1, Math.ceil(w));
      c.height = Math.max(1, Math.ceil(h));
      return c;
    },
    // 设置右上角菜单里“转发”的标题和图（包内路径，不给就用截屏）；now 为 true 时直接拉起转发
    share(title, now, imageUrl) {
      shareTitle = title || shareTitle;
      shareImage = imageUrl || null;
      if (now && wx.shareAppMessage) wx.shareAppMessage(shareMsg());
    },
    // 包里有没有这个文件（如 'assets/ui/share.jpg'）
    exists(p) {
      try { wx.getFileSystemManager().accessSync(p); return true; } catch (e) { return false; }
    },
    raf: f => requestAnimationFrame(f),
    now: () => Date.now(),
  };
}

module.exports = { createPlatform };
