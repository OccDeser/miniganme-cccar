// 字体（全部 SIL OFL 1.1，免费、开源、可商用）：
//   title  标题、按钮、logo：得意黑 Smiley Sans Oblique（atelier-anchor/smiley-sans 的 release 压缩包里的 ttf）
//   body   正文、说明：思源黑体 Noto Sans SC（google/fonts 的可变字体，固定字重 500）
//   mono   数字、尺寸标注、HUD：Barlow Semi Condensed SemiBold（只要 ASCII 和几个符号）
// 流程：下载原始字体到 .cache/fonts/（不提交）→ 扫 js/ 里（.js 和 .ts）所有字符串里的字 + 常用标点数字字母 → 子集化 →
//       改掉字体内部的名字（OFL 的保留字体名不能用在修改版上：得意黑保留了 Smiley、得意黑）→ 写到 assets/fonts/，附许可证。
// 游戏里加了新文字要重新跑：node tools/make-assets.js fonts（不在子集里的字会退回系统字体）。
const fs = require('fs');
const path = require('path');
const https = require('https');
const zlib = require('zlib');

const GF = 'https://github.com/google/fonts/raw/main/ofl/';
const SOURCES = {
  title: {
    file: 'SmileySans-Oblique.ttf',
    zip: { url: 'https://github.com/atelier-anchor/smiley-sans/releases/download/v2.0.1/smiley-sans-v2.0.1.zip', file: 'smiley-sans-v2.0.1.zip', entry: 'SmileySans-Oblique.ttf' },
    license: 'https://raw.githubusercontent.com/atelier-anchor/smiley-sans/v2.0.1/LICENSE',
    licenseFile: 'OFL-SmileySans.txt',
    family: 'CCC Display',
    from: '得意黑 Smiley Sans Oblique v2.0.1',
  },
  body: {
    file: 'NotoSansSC-VF.ttf',
    url: GF + 'notosanssc/NotoSansSC%5Bwght%5D.ttf',
    license: GF + 'notosanssc/OFL.txt',
    licenseFile: 'OFL-NotoSansSC.txt',
    family: 'CCC Text',
    from: '思源黑体 Noto Sans SC（可变字体固定在字重 500）',
    axes: { wght: 500 },
  },
  mono: {
    file: 'BarlowSemiCondensed-SemiBold.ttf',
    url: GF + 'barlowsemicondensed/BarlowSemiCondensed-SemiBold.ttf',
    license: GF + 'barlowsemicondensed/OFL.txt',
    licenseFile: 'OFL-Barlow.txt',
    family: 'CCC Mono',
    from: 'Barlow Semi Condensed SemiBold',
    ascii: true,   // 只要 ASCII 和 MONO_EXTRA
  },
};

// 别的界面可能会用到、但现在代码里还没有的常用字（省得每加一句话都要重新生成）
const EXTRA = '暂停继续设置音效声音乐振动震关闭打开分享好友排行榜新手引导教程跳过下一步上知道确定取消提示恭喜获得成就收藏已未今日每挑战' +
  '无尽模式最高纪录得分距离用时米秒星章节第一二三四五六七八九十百千万零主页菜单重新开始来次游戏名称版本作者鸣谢字体许可' +
  '测试报告通过项目试车场基础涉水障碍全天候夜间雨天黎明上午黄昏造车车身前轮后轮出发清除库存参数尺寸宽高深长重心浮力吃水接雨划水平地抓稳颠簸';
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const PUNCT = '，。、：；！？“”‘’「」『』《》〈〉（）【】…—–·～×÷±°％‰№★☆○●◎◇◆□■△▲→←↑↓≤≥';
const MONO_EXTRA = '·×÷±°%≤≥→←↑↓–—…';

// 取出 JS 源码里所有字符串字面量（跳过注释）
function stringsOf(src) {
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? n : j + 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1, s = '';
      while (j < n && src[j] !== c) {
        if (src[j] === '\\') { s += src[j + 1]; j += 2; continue; }
        s += src[j]; j++;
      }
      out.push(s);
      i = j + 1;
      continue;
    }
    i++;
  }
  return out;
}

function collectChars(root) {
  const set = new Set();
  const walk = d => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (/\.(js|ts)$/.test(f) && !f.includes('.min.')) {   // 关卡名、提示、预设零件和装置的名字在 js/core 的 .ts 里
        for (const s of stringsOf(fs.readFileSync(p, 'utf8'))) for (const ch of s) if (ch.codePointAt(0) > 0x2000) set.add(ch);
      }
    }
  };
  walk(path.join(root, 'js'));
  for (const ch of EXTRA + PUNCT + ASCII) set.add(ch);
  return Array.from(set).sort().join('');
}

function download(url, file, hops) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'asset-builder' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 6) {
        res.resume();
        resolve(download(new URL(res.headers.location, url).toString(), file, (hops || 0) + 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('下载失败 ' + res.statusCode + ' ' + url)); return; }
      const tmp = file + '.part', out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => out.close(() => { fs.renameSync(tmp, file); resolve(file); }));
      out.on('error', reject);
    }).on('error', reject);
  });
}

async function cached(dir, name, url) {
  const f = path.join(dir, name);
  if (!fs.existsSync(f) || fs.statSync(f).size < 1000) {
    console.log('  下载 ' + url);
    await download(url, f);
  }
  return f;
}

// 从 zip 里取出一个文件（只认 stored / deflate 两种压缩，够用了）。读中央目录，不依赖本地文件头里的大小
function unzipEntry(buf, entry) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('不是 zip 文件');
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42), name = buf.toString('utf8', p + 46, p + 46 + nl);
    if (name === entry || name.endsWith('/' + entry)) {
      const d = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const raw = buf.slice(d, d + csize);
      if (method === 0) return raw;
      if (method === 8) return zlib.inflateRawSync(raw);
      throw new Error('不支持的压缩方式 ' + method);
    }
    p += 46 + nl + xl + cl;
  }
  throw new Error('zip 里没有 ' + entry);
}

// 原始字体：直接下载，或者下载压缩包再解出来
async function source(dir, S) {
  const f = path.join(dir, S.file);
  if (S.zip && (!fs.existsSync(f) || fs.statSync(f).size < 1000)) {
    const z = await cached(dir, S.zip.file, S.zip.url);
    fs.writeFileSync(f, unzipEntry(fs.readFileSync(z), S.zip.entry));
  }
  return S.zip ? f : cached(dir, S.file, S.url);
}

// 字体 cmap 里有哪些字（找出子集里缺的字，提示一下）
function cmapChars(buf) {
  const t = tableDir(buf).cmap, set = new Set();
  if (!t) return set;
  const n = buf.readUInt16BE(t.offset + 2);
  for (let i = 0; i < n; i++) {
    const r = t.offset + 4 + i * 8, off = t.offset + buf.readUInt32BE(r + 4), fmt = buf.readUInt16BE(off);
    if (fmt === 12) {
      const g = buf.readUInt32BE(off + 12);
      for (let k = 0; k < g; k++) {
        const a = buf.readUInt32BE(off + 16 + k * 12), b = buf.readUInt32BE(off + 20 + k * 12);
        for (let c = a; c <= b; c++) set.add(c);
      }
    } else if (fmt === 4) {
      const segX2 = buf.readUInt16BE(off + 6), ends = off + 14, starts = ends + segX2 + 2;
      for (let k = 0; k < segX2 / 2; k++) {
        const a = buf.readUInt16BE(starts + k * 2), b = buf.readUInt16BE(ends + k * 2);
        for (let c = a; c <= b && c < 0xffff; c++) set.add(c);
      }
    }
  }
  return set;
}

// ---- 改 TrueType 字体的 name 表 ----
function readNames(buf) {
  const tables = tableDir(buf), t = tables.name;
  const names = {};
  if (!t) return names;
  const base = t.offset, count = buf.readUInt16BE(base + 2), strOff = base + buf.readUInt16BE(base + 4);
  for (let i = 0; i < count; i++) {
    const r = base + 6 + i * 12;
    const pid = buf.readUInt16BE(r), eid = buf.readUInt16BE(r + 2), lang = buf.readUInt16BE(r + 4), id = buf.readUInt16BE(r + 6);
    const len = buf.readUInt16BE(r + 8), off = buf.readUInt16BE(r + 10);
    if (pid === 3 && eid === 1 && lang === 0x409 && !(id in names)) {
      const s = buf.slice(strOff + off, strOff + off + len);
      let str = '';
      for (let k = 0; k + 1 < s.length; k += 2) str += String.fromCharCode(s.readUInt16BE(k));
      names[id] = str;
    }
  }
  return names;
}

function tableDir(buf) {
  const n = buf.readUInt16BE(4), tables = {};
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    tables[buf.toString('latin1', r, r + 4)] = { offset: buf.readUInt32BE(r + 8), length: buf.readUInt32BE(r + 12) };
  }
  return tables;
}

function checksum(b) {
  let sum = 0;
  const padded = Buffer.alloc((b.length + 3) & ~3);
  b.copy(padded);
  for (let i = 0; i < padded.length; i += 4) sum = (sum + padded.readUInt32BE(i)) >>> 0;
  return sum;
}

function nameTable(entries) {
  const ids = Object.keys(entries).map(Number).sort((a, b) => a - b);
  const strs = ids.map(id => {
    const s = entries[id], b = Buffer.alloc(s.length * 2);
    for (let i = 0; i < s.length; i++) b.writeUInt16BE(s.charCodeAt(i), i * 2);
    return b;
  });
  const head = Buffer.alloc(6 + ids.length * 12);
  head.writeUInt16BE(0, 0); head.writeUInt16BE(ids.length, 2); head.writeUInt16BE(head.length, 4);
  let off = 0;
  ids.forEach((id, i) => {
    const r = 6 + i * 12;
    head.writeUInt16BE(3, r); head.writeUInt16BE(1, r + 2); head.writeUInt16BE(0x409, r + 4);
    head.writeUInt16BE(id, r + 6); head.writeUInt16BE(strs[i].length, r + 8); head.writeUInt16BE(off, r + 10);
    off += strs[i].length;
  });
  return Buffer.concat([head].concat(strs));
}

// 换掉 name 表，重新拼字体文件（表按标签排序、4 字节对齐、重算校验和）
function rename(buf, family, copyright) {
  const tables = tableDir(buf);
  const ps = family.replace(/\s+/g, '') + '-Regular';
  tables.name = {
    data: nameTable({
      0: copyright, 1: family, 2: 'Regular', 3: ps, 4: family, 5: 'Version 1.0 (subset)', 6: ps,
      13: 'This Font Software is licensed under the SIL Open Font License, Version 1.1.', 14: 'https://openfontlicense.org',
    }),
  };
  const tags = Object.keys(tables).sort();
  const datas = tags.map(tag => {
    const t = tables[tag];
    return t.data || Buffer.from(buf.slice(t.offset, t.offset + t.length));
  });
  const headIdx = tags.indexOf('head');
  if (headIdx >= 0) datas[headIdx].writeUInt32BE(0, 8);   // checkSumAdjustment 先清零
  const n = tags.length;
  let es = 0;
  while ((1 << (es + 1)) <= n) es++;
  const header = Buffer.alloc(12 + n * 16);
  buf.copy(header, 0, 0, 4);
  header.writeUInt16BE(n, 4);
  header.writeUInt16BE((1 << es) * 16, 6);
  header.writeUInt16BE(es, 8);
  header.writeUInt16BE(n * 16 - (1 << es) * 16, 10);
  let off = header.length;
  const parts = [header];
  tags.forEach((tag, i) => {
    const d = datas[i], r = 12 + i * 16;
    header.write(tag, r, 4, 'latin1');
    header.writeUInt32BE(checksum(d), r + 4);
    header.writeUInt32BE(off, r + 8);
    header.writeUInt32BE(d.length, r + 12);
    const pad = Buffer.alloc((4 - (d.length % 4)) % 4);
    parts.push(d, pad);
    off += d.length + pad.length;
  });
  const out = Buffer.concat(parts);
  if (headIdx >= 0) {
    const hOff = out.readUInt32BE(12 + headIdx * 16 + 8);
    out.writeUInt32BE((0xB1B0AFBA - checksum(out)) >>> 0, hOff + 8);
  }
  return out;
}

module.exports = async function build(A) {
  const subsetFont = require('subset-font');
  const cacheDir = path.join(A.ROOT, '.cache', 'fonts');
  fs.mkdirSync(cacheDir, { recursive: true });
  const chars = collectChars(A.ROOT), mono = Array.from(new Set(ASCII + MONO_EXTRA)).join('');
  console.log('  子集 ' + Array.from(chars).length + ' 个字符（mono ' + mono.length + ' 个）');
  // 换掉的旧字体和许可证
  for (const f of fs.readdirSync(A.dir)) if (/^OFL-.*\.txt$/.test(f) && !Object.values(SOURCES).some(S => S.licenseFile === f)) fs.unlinkSync(path.join(A.dir, f));
  const readme = [];
  for (const face of ['title', 'body', 'mono']) {
    const S = SOURCES[face], want = S.ascii ? mono : chars;
    const src = fs.readFileSync(await source(cacheDir, S));
    const lic = await cached(cacheDir, S.licenseFile, S.license);
    const have = cmapChars(src), miss = Array.from(want).filter(c => c.trim() && !have.has(c.codePointAt(0)));
    if (miss.length) console.log('  ' + face + ' 缺 ' + miss.length + ' 个字（退回系统字体）：' + miss.join(''));
    const opt = { targetFormat: 'truetype' };
    if (S.axes) opt.variationAxes = S.axes;
    const sub = await subsetFont(src, want, opt);
    const out = rename(Buffer.from(sub), S.family, readNames(src)[0] || '');
    fs.writeFileSync(path.join(A.dir, face + '.ttf'), out);
    fs.copyFileSync(lic, path.join(A.dir, S.licenseFile));
    A.font(face, face + '.ttf');
    readme.push(face + '.ttf：' + S.from + ' 的子集，SIL Open Font License 1.1，见 ' + S.licenseFile + '。内部名改成 ' + S.family + '。');
  }
  fs.writeFileSync(path.join(A.dir, 'README.txt'), readme.concat([
    '都是修改版（只保留游戏里用到的字），按 OFL 改了字体内部名称（得意黑的保留字体名是 Smiley、得意黑），版权声明保留在字体里。',
    '由 tools/assets/fonts.js 生成：node tools/make-assets.js fonts',
    '',
  ]).join('\n'));
};

module.exports.collectChars = collectChars;
module.exports.SOURCES = SOURCES;
