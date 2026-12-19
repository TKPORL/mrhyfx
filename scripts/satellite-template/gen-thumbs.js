// 自动补全卫星图片仓缺失的缩略图（在本仓库自己的 Actions 里跑）
// 规则与主站 mrhyfx/scripts/gen.js 的 thumbUrlOf 一致：
//   assets/<tag>/<name>.webp → assets/thumb/<tag>__<name>@360x270.webp 与 @120x120.webp
// 只补缺的（已存在且非空就跳过）；gif / 标记文件跳过（与主仓一致：gif 不套静态缩略图）
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = process.cwd();
const THUMB_DIR = path.join(ROOT, 'assets', 'thumb');
const SIZES = [[360, 270], [120, 120]];
const SKIP = new Set(['thumb', 'game', 'imgbed']);

(async () => {
  fs.mkdirSync(THUMB_DIR, { recursive: true });
  const assetsDir = path.join(ROOT, 'assets');
  const tags = fs.readdirSync(assetsDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && !SKIP.has(d.name))
    .map(d => d.name)
    .sort();
  let made = 0, skipped = 0, bad = 0;
  for (const tag of tags) {
    const dir = path.join(assetsDir, tag);
    const files = fs.readdirSync(dir).filter(f => /\.webp$/i.test(f));
    for (const f of files) {
      const base = f.replace(/\.webp$/i, '');
      for (const [w, h] of SIZES) {
        const out = path.join(THUMB_DIR, tag + '__' + base + '@' + w + 'x' + h + '.webp');
        if (fs.existsSync(out) && fs.statSync(out).size > 0) { skipped++; continue; }
        try {
          await sharp(path.join(dir, f)).resize(w, h, { fit: 'cover' }).webp({ quality: 62, alphaQuality: 100, lossless: false }).toFile(out);
          made++;
        } catch (e) { bad++; if (bad <= 5) console.warn('fail:', tag + '/' + f, e.message); }
      }
    }
  }
  console.log('thumbs: made ' + made + ' / skipped ' + skipped + ' / bad ' + bad);
  if (!made && bad) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
