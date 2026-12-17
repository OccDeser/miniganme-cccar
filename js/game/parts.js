// 零件说明（PartSpec）在游戏层的小工具：造车、比赛、图纸、存档都用这一份。
// 零件说明只有两种：预设名（'circle'、'box'，见 core/presets.ts）或一笔画 { pts: [[x, y], ...] }（米，y 向上）。
//   轮子的点以轮轴为原点；车身的点以前后轴连线的中点为原点，轴在 (±AXLE_X, 0)。画板的范围见 padBox(role)。
//   normPart(spec, role)       不认识的（旧存档、旧关卡里的字）换成默认零件；null 还是 null（没画）
//   normSetup(setup)           三个部位都过一遍 normPart
//   validPart(spec, role)      预设名或一笔画
//   shapeOf(spec, role)        → shape（core/shape.ts 的 partShape，有缓存）；无效返回 null
//   strokeSpec(pts)            画板上的点列（米）→ 要存的 { pts }：简化、取到厘米，存档小、同样的笔画得到同样的形状
//   specKey / designKey        零件、整车的指纹（比较、找图纸用）
//   partName(spec)             预设的中文名，手画的是“手绘”
//   carStats(setup, water)     整车：质量、浮沉预估、接雨、离地、长高、两个轮子的半径和水性
//   carBox(shapes)             整车外框（米，原点在两轴连线中点）
const { partShape, simplify } = require('../core/shape.js');
const { preset, NAMES, WHEELS, BODIES } = require('../core/presets.js');
const { traits, wetArea, liftDensity } = require('../core/traits.js');
const C = require('../core/config.js');

const ROLES = ['rear', 'body', 'front'];
// 关卡没给、或者给的是旧的字时用的车
const DEFAULT = { rear: 'circle', body: 'box', front: 'circle' };
const shapeRole = role => (role === 'body' ? 'body' : 'wheel');
// 一笔最多多长（米）
const inkMax = role => (role === 'body' ? C.INK_BODY : C.INK_WHEEL);

// 画板的范围（米）：轮子以轮轴为中心，车身见 config.BODY_PAD
function padBox(role) {
  if (role === 'body') return C.BODY_PAD;
  const p = C.WHEEL_PAD;
  return { x0: -p, x1: p, y0: -p, y1: p };
}

const finitePt = p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const isStroke = s => !!s && typeof s === 'object' && Array.isArray(s.pts) && s.pts.length >= 2 && s.pts.every(finitePt);
const isPreset = (s, role) => typeof s === 'string' && /^[a-z]/.test(s) && !!preset(s, role || 'body');
// 预设的名字只在自己那一类里找（轮子的模板不拿车身的）
const presetTable = role => (role === 'body' ? BODIES : WHEELS);

function validPart(spec, role) { return isPreset(spec, role) || isStroke(spec); }

function normPart(spec, role) {
  if (spec == null) return null;
  if (isPreset(spec, role)) return spec;
  if (isStroke(spec)) return spec.name ? { pts: spec.pts, name: spec.name } : { pts: spec.pts };
  return DEFAULT[role];   // 旧的字
}
function normSetup(setup) {
  const o = {};
  for (const r of ROLES) o[r] = normPart(setup && setup[r], r);
  return o;
}

function shapeOf(spec, role) {
  if (!validPart(spec, role)) return null;
  try { return partShape(spec, shapeRole(role)); } catch (e) { return null; }
}

// 画板上的一笔（米）→ { pts }：道格拉斯-普克去掉直线上多余的点，坐标取到厘米
function strokeSpec(pts) {
  if (!pts || pts.length < 2) return null;
  const r = simplify(pts, 0.006);
  const out = [];
  for (const p of r) {
    const q = [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
    const l = out[out.length - 1];
    if (!l || l[0] !== q[0] || l[1] !== q[1]) out.push(q);
  }
  return out.length >= 2 ? { pts: out } : null;
}

function hashPts(pts) {
  let h = 2166136261 ^ pts.length;
  for (const p of pts) { h = Math.imul(h ^ Math.round(p[0] * 100), 16777619); h = Math.imul(h ^ Math.round(p[1] * 100), 16777619); }
  return (h >>> 0).toString(36);
}
const specKey = spec => (spec == null ? '-' : typeof spec === 'string' ? spec : isStroke(spec) ? '~' + hashPts(spec.pts) : '?');
const designKey = setup => ROLES.map(r => specKey(setup && setup[r])).join('|');

const partName = spec => (typeof spec === 'string' ? NAMES[spec] || spec : spec ? (spec.name && NAMES[spec.name]) || '手绘' : '');

// 整车外框（米，原点在两轴连线中点、轴线 y = 0）。没画的零件不算
function carBox(sh) {
  const A = C.AXLE_X;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (s, dx) => {
    if (!s) return;
    x0 = Math.min(x0, s.bbox.x0 + dx); x1 = Math.max(x1, s.bbox.x1 + dx);
    y0 = Math.min(y0, s.bbox.y0); y1 = Math.max(y1, s.bbox.y1);
  };
  add(sh.rear, -A); add(sh.body, 0); add(sh.front, A);
  if (x0 === Infinity) return null;
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0 };
}

// 整车浮沉预估：和 traits.floatOf 同一个算法，只是用车上真的两个轮子（可以不一样），再加上车里已经有的水（千克）
function floatOf(sh, water) {
  const rho = liftDensity();
  const M = sh.body.mass + sh.rear.mass + sh.front.mass + (water || 0);
  const sealed = wetArea(sh.body) + wetArea(sh.rear) + wetArea(sh.front);
  if (M < rho * sealed) return '浮';
  if (M < rho * (sealed + sh.body.cavityArea * C.CAVITY_LIFT)) return '半浮';
  return '沉';
}

// 整车数据（造车的数据单、比赛的浮沉标、图纸）。缺零件时能算的照算，算不了的是 null
function carStats(setup, water) {
  const sh = {}, tr = {};
  for (const r of ROLES) { sh[r] = shapeOf(setup && setup[r], r); tr[r] = sh[r] ? traits(setup[r], r) : null; }
  const full = !!(sh.rear && sh.body && sh.front);
  const box = carBox(sh);
  const wheelLow = Math.min(sh.rear ? sh.rear.bbox.y0 : Infinity, sh.front ? sh.front.bbox.y0 : Infinity);
  return {
    full, shapes: sh, traits: tr, box,
    mass: ROLES.reduce((m, r) => m + (sh[r] ? sh[r].mass : 0), 0),
    float: full ? floatOf(sh, water) : null,
    rain: tr.body ? tr.body.rain : null,               // 车身端正时最多接多少滴
    air: sh.body ? sh.body.airArea : null,             // 车身气舱（平方米）
    clearance: sh.body && wheelLow < Infinity ? sh.body.bbox.y0 - wheelLow : null,   // 车身最低点离地多高（负的是车身比轮子还低）
    radius: { rear: sh.rear ? sh.rear.reach : null, front: sh.front ? sh.front.reach : null },
    ink: { rear: sh.rear ? sh.rear.inkLength : 0, body: sh.body ? sh.body.inkLength : 0, front: sh.front ? sh.front.inkLength : 0 },
  };
}

module.exports = {
  ROLES, DEFAULT, shapeRole, inkMax, padBox, isStroke, isPreset, presetTable, validPart, normPart, normSetup, shapeOf, strokeSpec,
  specKey, designKey, partName, carBox, floatOf, carStats, NAMES,
};
