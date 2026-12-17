// 微信小游戏平台适配：画布、触摸、存档、震动、分享、声音、前后台切换。
// 换平台（如抖音）只需另写一份同样接口的文件。
import BRAND = require('../game/brand.js');

// ---- 用到的微信 API（只写了这里用到的部分；可选的是低版本基础库可能没有的） ----
interface WxTouch { identifier: number; clientX: number; clientY: number }
interface WxTouchEvent { changedTouches?: ArrayLike<WxTouch> }
interface WxWindowInfo {
  windowWidth: number; windowHeight: number; pixelRatio?: number; statusBarHeight?: number;
  safeArea?: { top: number; bottom: number };
}
/** wx.createCanvas() 出来的画布：第一个是屏幕画布，之后的是离屏画布，可以 drawImage */
export interface WxCanvas {
  width: number; height: number;
  getContext(type: '2d'): CanvasRenderingContext2D;
}
export interface WxImage {
  src: string; width: number; height: number;
  onload: (() => void) | null; onerror: (() => void) | null;
}
interface WxShareMessage { title: string; imageUrl?: string }
interface Wx {
  getWindowInfo?(): WxWindowInfo;
  getSystemInfoSync(): WxWindowInfo;
  createCanvas(): WxCanvas;
  createImage?(): WxImage;
  loadFont?(file: string): string | null;
  onTouchStart(cb: (e: WxTouchEvent) => void): void;
  onTouchMove(cb: (e: WxTouchEvent) => void): void;
  onTouchEnd(cb: (e: WxTouchEvent) => void): void;
  onTouchCancel(cb: (e: WxTouchEvent) => void): void;
  showShareMenu?(opt: { withShareTicket: boolean; menus: string[] }): void;
  onShareAppMessage?(cb: () => WxShareMessage): void;
  onShareTimeline?(cb: () => WxShareMessage): void;
  shareAppMessage?(msg: WxShareMessage): void;
  createWebAudioContext?(): AudioContext;
  onHide?(cb: () => void): void;
  onShow?(cb: () => void): void;
  getStorageSync(key: string): unknown;
  setStorageSync(key: string, value: unknown): void;
  vibrateShort?(opt: { type: 'heavy' | 'medium' | 'light' }): void;
  getFileSystemManager(): { accessSync(path: string): void };
}
declare const wx: Wx;

/** 触摸：type 为 start / move / end，坐标是逻辑像素 */
export type TouchType = 'start' | 'move' | 'end';
export interface TouchPoint { id: number; x: number; y: number }
export type TouchListener = (type: TouchType, touches: TouchPoint[]) => void;

export function createPlatform() {
  const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
  const W = info.windowWidth, H = info.windowHeight, dpr = info.pixelRatio || 2;
  const canvas = wx.createCanvas();   // 第一次创建的就是屏幕画布
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d');
  const safeTop = (info.safeArea && info.safeArea.top) || info.statusBarHeight || 20;
  // 底部 Home 横条等不能放操作的高度
  const safeBottom = info.safeArea && info.safeArea.bottom ? Math.max(0, H - info.safeArea.bottom) : 0;

  const listeners: TouchListener[] = [];
  const conv = (e: WxTouchEvent) => Array.from(e.changedTouches || []).map(t => ({ id: t.identifier, x: t.clientX, y: t.clientY }));
  wx.onTouchStart(e => listeners.forEach(f => f('start', conv(e))));
  wx.onTouchMove(e => listeners.forEach(f => f('move', conv(e))));
  wx.onTouchEnd(e => listeners.forEach(f => f('end', conv(e))));
  wx.onTouchCancel(e => listeners.forEach(f => f('end', conv(e))));

  let shareTitle: string = BRAND.share.default, shareImage: string | null = null;
  const shareMsg = (): WxShareMessage => (shareImage ? { title: shareTitle, imageUrl: shareImage } : { title: shareTitle });
  if (wx.showShareMenu) wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] });
  if (wx.onShareAppMessage) wx.onShareAppMessage(shareMsg);
  if (wx.onShareTimeline) wx.onShareTimeline(shareMsg);

  // 声音：WebAudio（基础库 2.19 起）。没有就静音
  let audio: AudioContext | false | null = null;
  function audioContext(): AudioContext | null {
    if (audio === null) {
      try { audio = wx.createWebAudioContext ? wx.createWebAudioContext() : false; } catch (e) { audio = false; }
    }
    return audio || null;
  }

  const hideCbs: (() => void)[] = [], showCbs: (() => void)[] = [];
  if (wx.onHide) wx.onHide(() => { hideCbs.forEach(f => f()); if (audio && audio.suspend) audio.suspend(); });
  if (wx.onShow) wx.onShow(() => { if (audio && audio.resume) audio.resume(); showCbs.forEach(f => f()); });

  return {
    ctx, W, H, dpr, safeTop, safeBottom,
    onTouch: (f: TouchListener) => listeners.push(f),
    onHide: (f: () => void) => hideCbs.push(f),
    onShow: (f: () => void) => showCbs.push(f),
    // 存档：没存过（或读失败）返回 def。存的是 JSON 能表示的值，类型由调用的一方保证
    load<T>(key: string, def: T): T {
      try { const v = wx.getStorageSync(key); return v === '' || v == null ? def : v as T; } catch (e) { return def; }
    },
    save(key: string, v: unknown) { try { wx.setStorageSync(key, v); } catch (e) { /* 存档失败不影响游戏 */ } },
    vibrate(strong?: boolean) {
      if (strong && wx.vibrateShort) wx.vibrateShort({ type: 'heavy' });
      else if (wx.vibrateShort) wx.vibrateShort({ type: 'light' });
    },
    audioContext,
    // 图片：done(img)，失败 done(null)。src 是包内路径，如 'assets/ui/btn.png'
    loadImage(src: string, done: (img: WxImage | null) => void) {
      if (!wx.createImage) { done(null); return; }
      const img = wx.createImage();
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = src;
    },
    // 字体（只支持 ttf，基础库 2.1 起）：返回字体名，失败返回 null
    loadFont(file: string): string | null {
      try { return (wx.loadFont && wx.loadFont(file)) || null; } catch (e) { return null; }
    },
    // 离屏画布：第一个以后 wx.createCanvas() 出来的都是离屏画布，可以 drawImage 到屏幕上
    createOffscreen(w: number, h: number): WxCanvas {
      const c = wx.createCanvas();
      c.width = Math.max(1, Math.ceil(w));
      c.height = Math.max(1, Math.ceil(h));
      return c;
    },
    // 设置右上角菜单里“转发”的标题和图（包内路径，不给就用截屏）；now 为 true 时直接拉起转发
    share(title?: string, now?: boolean, imageUrl?: string) {
      shareTitle = title || shareTitle;
      shareImage = imageUrl || null;
      if (now && wx.shareAppMessage) wx.shareAppMessage(shareMsg());
    },
    // 包里有没有这个文件（如 'assets/ui/share.jpg'）
    exists(p: string): boolean {
      try { wx.getFileSystemManager().accessSync(p); return true; } catch (e) { return false; }
    },
    raf: (f: () => void) => requestAnimationFrame(f),
    now: () => Date.now(),
  };
}

export type Platform = ReturnType<typeof createPlatform>;
