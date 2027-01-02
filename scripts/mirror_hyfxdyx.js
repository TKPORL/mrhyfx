#!/usr/bin/env node
'use strict';
/**
 * 主站镜像到 hyfxdyx（备用站）
 *   - gen.yml 在「运行生成脚本」「提交生成结果」之后调用
 *   - 读取工作区白名单文件（html / json / css / js / 少量小图），改写页面级链接后整份推到 TKPORL/hyfxdyx
 *   - 图片不复制：页面上的图片本来就是绝对地址（主仓 mrhyfx / 卫星仓 mrhyfx-img2 / jsDelivr）
 *
 * 用法:
 *   node scripts/mirror_hyfxdyx.js                  # 正式：clone hyfxdyx 并推送（需 MIRROR_TOKEN）
 *   node scripts/mirror_hyfxdyx.js --src <dir> --out <dir>   # 干跑：只读 <dir> 白名单文件、改写后写到 <dir>，不碰 git
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGET_REPO = 'TKPORL/hyfxdyx';
const SRC_PREFIX = 'https://tkporl.github.io/mrhyfx/';
const DST_PREFIX = 'https://tkporl.github.io/hyfxdyx/';

// 这些文件整页原样复制、不做地址改写（后台页里的 /mrhyfx/assets/ 工具链要原样）
const SKIP_REWRITE = new Set(['ht-52555b25.html']);

const ROOT_STATIC = new Set(['logo.webp', 'favicon.webp', 'favicon1.webp', 'robots.txt', 'sitemap.xml', 'style.css', 'llms.txt', 'sw.js']);
// 2026-12-26：hyfxdyx 仓库自己的 README.md（不在主站白名单里）镜像时清目录前先留住、写完放回，
//   否则每次镜像都会被「清空 clone 目录」删掉。
const KEEP_FROM_REMOTE = ['README.md'];
const EXT_OK = /\.(png|jpg|jpeg|gif|webp|svg)$/i;

function argOf(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : null;
}

// 白名单：根 html / 根 json（除 package*.json）/ 根小静态 / 几个资源目录
// 2027-01-02：app-games.json / app-version.json / app-hot.json / app-added.json 只给 APP 用，
//   备用站既没有 app-details/ 分片、也没有任何页面读它们 → 不带，省掉每镜像一次白推的 6MB。
const APP_ONLY_JSON = new Set(['app-games.json', 'app-version.json', 'app-hot.json', 'app-added.json']);
function isWanted(rel) {
  if (!rel.includes('/')) {
    if (rel.endsWith('.html')) return true;
    if (rel.endsWith('.json') && rel !== 'package.json' && rel !== 'package-lock.json' && !APP_ONLY_JSON.has(rel)) return true;
    return ROOT_STATIC.has(rel);
  }
  if (rel === 'assets/template-skeleton.html') return true;
  if (rel === 'assets/imgbed/_map.json') return true;
  if (rel.startsWith('assets/css/')) return rel.endsWith('.css');
  if (rel.startsWith('assets/js/')) return rel.endsWith('.js');
  if (rel.startsWith('assets/guide/') || rel.startsWith('assets/sponsor/') || rel.startsWith('assets/tool-icons/')) {
    return EXT_OK.test(rel);
  }
  return false;
}

function walk(dir, base, out) {
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, name.name);
    const rel = base ? base + '/' + name.name : name.name;
    if (name.isDirectory()) walk(abs, rel, out);
    else if (name.isFile()) {
      if (isWanted(rel)) out.push(rel);
    }
  }
  return out;
}
function listWanted(srcDir) {
  return walk(srcDir, '', []).sort();
}

// 页面级链接：/mrhyfx/ 后面紧跟「空(根) 或 xxx.html」才改；后面跟 assets/ 等资源的一律不动
// 用 lookahead 不吞掉文件名
const PAGE_RE = /https:\/\/tkporl\.github\.io\/mrhyfx\/(?=(?:[\w\-.%]+\.html)?["'<\s#?)])/g;

function rewrite(name, text) {
  if (SKIP_REWRITE.has(name)) return { text, n: 0 };
  if (name === 'robots.txt' || name === 'llms.txt') {
    const n = (text.match(/https:\/\/tkporl\.github\.io\/mrhyfx\//g) || []).length;
    let out = text.split(SRC_PREFIX).join(DST_PREFIX);
    // llms.txt 里「备用站」一行在镜像站应写成「主站」并指回主站（本站=hyfxdyx）
    if (name === 'llms.txt') out = out.replace('> 备用站：https://tkporl.github.io/hyfxdyx/', '> 主站：https://tkporl.github.io/mrhyfx/');
    return { text: out, n };
  }
  if (name.endsWith('.html') || name === 'sitemap.xml') {
    let n = 0;
    let out = text.replace(PAGE_RE, function () { n++; return DST_PREFIX; });
    // 2027-01-02：备用站镜像里导航的「备用站」链接会被上面改回 hyfxdyx 自己（点了只是刷新本页）。
    //   站内这个入口的语义应是「切回主站」：只把「…/hyfxdyx/ + 备用站 文字」的那一个锚点改回主站。
    if (name.endsWith('.html')) {
      out = out.replace(/(<a href=")https:\/\/tkporl\.github\.io\/hyfxdyx\/(" target="_blank" rel="noreferrer">)((?:<svg[\s\S]*?<\/svg>)?备用站<\/a>)/g, '$1' + SRC_PREFIX + '$2$3');
    }
    return { text: out, n };
  }
  return { text, n: 0 };
}

function loadAndRewrite(srcDir) {
  const list = listWanted(srcDir);
  const files = [];
  let bytes = 0;
  let rewrites = 0;
  let canon = 0;
  let og = 0;
  let srcAssetRefs = 0;
  let dstAssetRefs = 0;
  for (const rel of list) {
    const abs = path.join(srcDir, rel);
    const st = fs.statSync(abs);
    let buf = fs.readFileSync(abs);
    if (rel.endsWith('.html') || rel === 'sitemap.xml' || rel === 'robots.txt' || rel === 'llms.txt') {
      const before = buf.toString('utf8');
      const r = rewrite(rel, before);
      if (r.n) { buf = Buffer.from(r.text, 'utf8'); rewrites += r.n; }
      // 改写后的页面级链接计数
      canon += (buf.toString('utf8').match(/rel="canonical" href="https:\/\/tkporl\.github\.io\/hyfxdyx\//g) || []).length;
      og += (buf.toString('utf8').match(/property="og:url" content="https:\/\/tkporl\.github\.io\/hyfxdyx\//g) || []).length;
      // 资源地址必须原样保留（主仓 / 卫星仓都算）
      srcAssetRefs += (buf.toString('utf8').match(/https:\/\/tkporl\.github\.io\/mrhyfx(?:-img\d+)?\/assets\//g) || []).length;
      dstAssetRefs += (buf.toString('utf8').match(/https:\/\/tkporl\.github\.io\/hyfxdyx\/assets\//g) || []).length;
    }
    files.push({ rel, buf });
    bytes += buf.length;
  }
  return { files, bytes, rewrites, canon, og, srcAssetRefs, dstAssetRefs };
}

function assertSafe(r) {
  const errs = [];
  if (r.files.length < 400 || r.files.length > 700) errs.push('白名单文件数异常: ' + r.files.length + '（应在 400~700）');
  const names = new Set(r.files.map(f => f.rel));
  for (const need of ['index.html', 'qzt.html', 'site.json', 'sitemap.xml', 'assets/css/site.css', 'assets/js/nav.js']) {
    if (!names.has(need)) errs.push('缺少关键文件: ' + need);
  }
  if (r.canon < 100) errs.push('canonical 改写数异常: ' + r.canon + '（应 >= 100）');
  if (r.dstAssetRefs !== 0) errs.push('误改了资源地址: hyfxdyx/assets 出现 ' + r.dstAssetRefs + ' 次');
  if (errs.length) {
    console.error('❌ 镜像守卫未通过:\n  - ' + errs.join('\n  - '));
    process.exit(1);
  }
}

function writeOut(outDir, files) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of files) {
    const abs = path.join(outDir, f.rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.buf);
  }
}

function gitRun(cwd, args, envExtra) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...(envExtra || {}) },
    maxBuffer: 1 << 26
  });
  if (r.error) throw r.error;
  return r;
}

function main() {
  const dryOut = argOf('--out');
  const drySrc = argOf('--src');

  if (dryOut || drySrc) {
    const src = drySrc || ROOT;
    const r = loadAndRewrite(src);
    assertSafe(r);
    const out = dryOut || path.join(os.tmpdir(), 'hyfxdyx-mirror-dry');
    writeOut(out, r.files);
    console.log(`[镜像干跑] 文件 ${r.files.length} 个 / ${(r.bytes / 1048576).toFixed(2)} MB`);
    console.log(`[镜像干跑] 改写 ${r.rewrites} 处 | canonical→hyfxdyx ${r.canon} 页 | og:url→hyfxdyx ${r.og} 页`);
    console.log(`[镜像干跑] 图片/资源绝对地址保留 ${r.srcAssetRefs} 处，误改 0 处`);
    console.log(`[镜像干跑] 输出 → ${out}`);
    return;
  }

  const token = process.env.MIRROR_TOKEN || '';
  if (!token) { console.error('❌ 缺 MIRROR_TOKEN 环境变量'); process.exit(1); }

  const r = loadAndRewrite(ROOT);
  assertSafe(r);

  let sha = 'unknown';
  try {
    const s = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
    if (s.status === 0) sha = s.stdout.trim();
  } catch (e) {}

  const url = 'https://x-access-token:' + encodeURIComponent(token) + '@github.com/' + TARGET_REPO + '.git';
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hyfxdyx-mirror-'));
  gitRun(work, ['init', '-q']);
  gitRun(work, ['remote', 'add', 'origin', url]);

  let lastErr = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const f = gitRun(work, ['fetch', '--depth', '1', 'origin', 'main']);
    if (f.status !== 0) { lastErr = (f.stderr || '').slice(-300); console.error('[镜像] fetch 失败:', lastErr); continue; }
    gitRun(work, ['reset', '--hard', 'FETCH_HEAD']);

    // 清空 clone 目录（除 .git）→ 复制白名单文件（旧 hyfxdyx 的 crawl.yml / data / game.html 会被删）
    // 2026-12-26：README.md 是 hyfxdyx 自己维护的文件（不在主站镜像里），清空前先读出来、写完放回
    const keep = {};
    for (const k of KEEP_FROM_REMOTE) {
      const kp = path.join(work, k);
      if (fs.existsSync(kp)) keep[k] = fs.readFileSync(kp);
    }
    for (const name of fs.readdirSync(work)) {
      if (name === '.git') continue;
      fs.rmSync(path.join(work, name), { recursive: true, force: true });
    }
    for (const item of r.files) {
      const abs = path.join(work, item.rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, item.buf);
    }
    for (const k of KEEP_FROM_REMOTE) {
      if (keep[k] && !r.files.some(f => f.rel === k)) fs.writeFileSync(path.join(work, k), keep[k]);
    }

    gitRun(work, ['add', '-A']);
    const d = gitRun(work, ['diff', '--cached', '--quiet']);
    if (d.status === 0) { console.log('[镜像] 内容与远端一致，无需提交'); return; }

    const c = gitRun(work, [
      '-c', 'user.name=mrhx-bot', '-c', 'user.email=mrhx-bot@users.noreply.github.com',
      'commit', '-m', 'chore: 镜像主站 ' + sha + ' → hyfxdyx'
    ]);
    if (c.status !== 0) { lastErr = (c.stderr || '').slice(-300); console.error('[镜像] commit 失败:', lastErr); continue; }

    const p = gitRun(work, ['push', 'origin', 'HEAD:main']);
    if (p.status === 0) {
      console.log(`[镜像] 已推送到 ${TARGET_REPO}：${r.files.length} 个文件 / ${(r.bytes / 1048576).toFixed(2)} MB，改写 ${r.rewrites} 处`);
      return;
    }
    lastErr = (p.stderr || '').slice(-300);
    console.error('[镜像] push 失败（第 ' + attempt + ' 次）:', lastErr);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000 + attempt * 1000);
  }
  console.error('❌ 镜像三次重试仍失败，最后一次错误: ' + lastErr);
  process.exit(1);
}

main();
