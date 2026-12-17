// 字体：标题和按钮用马善政毛笔楷书（Ma Shan Zheng），正文用霞鹜文楷（LXGW WenKai Medium），都是 SIL OFL 1.1。
// 流程：下载原始字体到 .cache/fonts/（不提交）→ 扫 js/ 里所有字符串里的字 + 常用标点数字字母 → 子集化 →
//       改掉字体内部的名字（OFL 的保留字体名不能用在修改版上）→ 写到 assets/fonts/，附许可证。
// 游戏里加了新文字要重新跑：node tools/make-assets.js fonts（不在子集里的字会退回系统字体）。
// 玩家写的任意字（候选字、部位卡、字帖）不要用字体画，用 glyph()。
const fs = require('fs');
const path = require('path');
const https = require('https');

const SOURCES = {
  title: {
    file: 'MaShanZheng-Regular.ttf',
    url: 'https://github.com/google/fonts/raw/main/ofl/mashanzheng/MaShanZheng-Regular.ttf',
    license: 'https://github.com/google/fonts/raw/main/ofl/mashanzheng/OFL.txt',
    licenseFile: 'OFL-MaShanZheng.txt',
    family: 'CCC Brush',
  },
  body: {
    file: 'LXGWWenKai-Medium.ttf',
    url: 'https://github.com/lxgw/LxgwWenKai/releases/download/v1.530/LXGWWenKai-Medium.ttf',
    license: 'https://raw.githubusercontent.com/lxgw/LxgwWenKai/v1.530/OFL.txt',
    licenseFile: 'OFL-LXGWWenKai.txt',
    family: 'CCC Text',
  },
};

// 别的界面可能会用到、但现在代码里还没有的常用字（省得每加一句话都要重新生成）
const EXTRA = '暂停继续设置音效声音乐振动震关闭打开分享好友排行榜新手引导教程跳过下一步上知道确定取消提示恭喜获得成就收藏已未今日每挑战' +
  '无尽模式最高纪录得分距离用时米秒星章节第一二三四五六七八九十百千万零主页菜单重新开始来次游戏名称版本作者鸣谢字体许可';
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('');
const PUNCT = '，。、：；！？“”‘’「」『』《》〈〉（）【】…—–·～×÷±°％‰№★☆○●◎◇◆□■△▲→←↑↓';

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
      else if (f.endsWith('.js') && !f.includes('.min.')) {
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
  const chars = collectChars(A.ROOT);
  console.log('  子集 ' + Array.from(chars).length + ' 个字符');
  for (const face of ['title', 'body']) {
    const S = SOURCES[face];
    const src = fs.readFileSync(await cached(cacheDir, S.file, S.url));
    const lic = await cached(cacheDir, S.licenseFile, S.license);
    const sub = await subsetFont(src, chars, { targetFormat: 'truetype' });
    const out = rename(Buffer.from(sub), S.family, readNames(src)[0] || '');
    fs.writeFileSync(path.join(A.dir, face + '.ttf'), out);
    fs.copyFileSync(lic, path.join(A.dir, S.licenseFile));
    A.font(face, face + '.ttf');
  }
  fs.writeFileSync(path.join(A.dir, 'README.txt'), [
    'title.ttf：马善政毛笔楷书（Ma Shan Zheng）的子集，SIL Open Font License 1.1，见 OFL-MaShanZheng.txt。',
    'body.ttf：霞鹜文楷 Medium（LXGW WenKai）的子集，SIL Open Font License 1.1，见 OFL-LXGWWenKai.txt。',
    '两个都是修改版（只保留游戏里用到的字），按 OFL 改了字体内部名称（CCC Brush / CCC Text），版权声明保留在字体里。',
    '由 tools/assets/fonts.js 生成：node tools/make-assets.js fonts',
    '',
  ].join('\n'));
};

module.exports.collectChars = collectChars;
