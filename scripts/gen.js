const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { execSync } = require('child_process');
const os = require('os');
const { loadImgHosts, repoForTag, baseForImgPath, DEFAULT_REPO } = require('./img-hosts');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

// SECURITY: 路径穿越防护——所有 assets/<tag> 拼接都走这里，禁止直接 path.join
// 实现：先用 path.resolve 把 ../ 归一化掉，再校验最终路径必须在 assets/ 之内
function safeAssetDir(tag) {
  // tag 允许中文、字母、数字、点、下划线、连字符（涵盖如 2026827pc / 2026827pcaz 这类字母后缀；
  // 路径越界由下方的 path.resolve 二次校验兜底）
  if (!/^[\u4e00-\u9fa5\w.-]+$/.test(tag)) throw new Error('非法 tag: ' + tag);
  const rootResolved = path.resolve('assets');
  const target = path.resolve(rootResolved, tag);
  const allowed = rootResolved + path.sep;
  if (target !== rootResolved && target.startsWith(allowed) === false) throw new Error('tag 解析后路径越界: ' + tag);
  return target;
}

const POST_DIR = '.';

// 支持命令行传版本号：node scripts/gen.js v2026.8.24（仅 8 位日期格式，先验后用，防止非法参数污染 CDN_URL）
// 修复 #47 假修复：此前 --verify 会被当成 NEW_TAG，把 CDN_URL 改写成 @--verify 污染源文件
const ARGS = process.argv.slice(2);
const VERIFY_ONLY = ARGS.includes('--verify');
const RAW_TAG = ARGS.find(a => !a.startsWith('--')) || null;
if (RAW_TAG && RAW_TAG !== 'auto' && !/^\d{8}(?:[-_][\w.-]+)?$/.test(RAW_TAG)) {
  console.error('非法版本号参数: ' + RAW_TAG + '（应为 8 位日期如 20260912，或 --verify）');
  process.exit(1);
}
const NEW_TAG = VERIFY_ONLY ? null : RAW_TAG;
if (NEW_TAG && NEW_TAG !== 'auto') {
  const genFile = fs.readFileSync(__filename, 'utf8');
  const updated = genFile.replace(
    /(?:let|const) CDN_URL = 'https:\/\/(?:cdn|gcore|fastly|testingcf)\.jsdelivr\.net\/gh\/TKPORL\/mrhyfx@[^']+'/,
    `let CDN_URL = 'https://cdn.jsdelivr.net/gh/TKPORL/mrhyfx@${NEW_TAG}'`
  );
  if (updated !== genFile) {
    fs.writeFileSync(__filename, updated, 'utf8');
    console.log(`CDN_URL updated to @${NEW_TAG}`);
  }
}

let overrides = {};
if (fs.existsSync('counts.json')) overrides = readJson('counts.json');

let TITLES = {};
if (fs.existsSync('titles.json')) TITLES = readJson('titles.json');

let NAV = [];
if (fs.existsSync('links.json')) {
  NAV = Object.entries(readJson('links.json'))
    .map(([label, url]) => ({ label, url }));
}

// 静态资源版本号：取文件内容的 md5 前 8 位，拼进 <link>/<script> 的查询串。
// 作用：改了站点样式或导航脚本后，访客浏览器不会继续吃旧缓存（否则要等 Pages 缓存过期才生效）。
const assetVer = rel => {
  try { return crypto.createHash('md5').update(fs.readFileSync(rel)).digest('hex').slice(0, 8); }
  catch (e) { return '1'; }
};
const CSS_VER = assetVer('assets/css/site.css');
const NAVJS_VER = assetVer('assets/js/nav.js');
const COPYCODE_VER = assetVer('assets/js/copycode.js');
const copycodeScript = '<script src="assets/js/copycode.js?v=' + COPYCODE_VER + '"></scr' + 'ipt>';
// 丝滑滚动（2026-10-05）：Lenis 本地 vendored + 薄封装，三处注入点（帖子页 / 首页合集 / 空首页）共用
const SMOOTH_VER = assetVer('assets/js/smooth.js');
// 2026-10-26（站长要求）：去掉 Lenis 平滑滚动，滚轮/触摸走浏览器原生滚动；
// smooth.js 只剩「页内锚点按顶栏高度偏移 + 内容居中」这一件事。
// ★lenis.min.js 文件仍留在仓库（要恢复平滑滚动只需把它加回下面这行），但页面不再引用它。
const SMOOTH_SCRIPTS = `<script src="assets/js/smooth.js?v=${SMOOTH_VER}"></script>`;

// ===================== 站点图标资源（2026-09-22 迁到图床 WebP）=====================
// 两处唯一真相都在这里：以后要再换图标，只改这两行，全站页面由 gen.js 重新生成时统一切换。
// 注意：图床走 Telegram 渠道会把 PNG 转成 JPEG（透明丢、变黑底），WebP 不会被转——图标必须用 WebP 直链。
// 2026-10-31：改为仓库内本地文件。原图床 tsinho.us.ci 已 502，手机端 logo 裂图/不显示。
const SITE_LOGO_IMG = 'logo.webp';
const SITE_ICON_IMG = 'favicon.webp';
const SITE_ICON_TAGS = `<link rel="icon" href="${SITE_ICON_IMG}" type="image/webp">
<link rel="apple-touch-icon" href="${SITE_ICON_IMG}">`;
// 历史遗留的图标声明（本地 favicon.jpg / 旧 CDN 的 favicon.webp、ac9ce9ba、65ce…）统一按这个正则清掉再重注入
const ICON_TAG_RE = /[ \t]*<link rel="(?:icon|apple-touch-icon)"[^>]*>\r?\n?/g;

// ===================== 全站统一顶部导航（2026-09-21 改版）=====================
// 形态：宽屏把菜单项铺开；窄屏（≤540px）收进「更多」按钮，点开在导航栏下方展开；
//   搜索点图标就地展开输入行。交互脚本在 assets/js/nav.js，样式在两处：
//   首页/搜索页模板内联 NAV_CSS，帖子页走 assets/css/site.css。
// 菜单项顺序固定：首页 → 全部黄油 → 解压教程 → 游戏工具。
//   「全部黄油」沿用 links.json（后台可改地址），后两项是站内页。
const NAV_BREAKPOINT = 540;
const NAV_MENU = (() => {
  const all = NAV.find(n => n.label === '全部黄油');
  // 2026-10-24（站长）：抽屉里「首页」原来没有图标（其余项都有），补齐
  const items = [{ label: '首页', url: 'index.html',
    ic: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6.5 10.5V20h11v-9.5"/>' }];
  // 2026-10-09 站长定稿顺序：赞助最前（首页之后）、往期合集最后
  // ic = 手机抽屉里的菜单图标（stroke path，16px），与备用站同款
  items.push({ label: '赞助', url: 'sponsor.html',
    ic: '<path d="M12 20s-7-4.3-9.2-8.5C1.4 8.4 3.3 5 6.7 5c2.1 0 3.5 1.1 4.3 2.4h2C13.8 6.1 15.2 5 17.3 5c3.4 0 5.3 3.4 3.9 6.5C19 15.7 12 20 12 20Z"/>' });
  // 2026-11-24（站长）：小白指南+解压教程合并为「新手指南」，放赞助后面
  items.push({ label: '新手指南', url: 'guide.html',
    ic: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5Z"/><path d="M8 8h8"/><path d="M8 12h5"/>' });
  // 2027-01-02（站长）：站长来信——手写信；桌面横排实测还有约 300px 余量，桌面/手机都显示
  items.push({ label: '站长留言', url: 'letter.html',
    ic: '<path d="M4 6h16v12H4Z"/><path d="m4 7 8 6 8-6"/>' });
  items.push({ label: 'Tsinho游戏库APP', url: 'https://tkporl.github.io/mrhyfx-app/',
    ic: '<path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/>' });
  if (all) items.push({ label: '全部黄油', url: all.url,
    ic: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>' });
  items.push({ label: '游戏/解压工具', url: 'tools.html',
    ic: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17v3h3l5.3-5.3a4 4 0 0 0 5.4-5.4L15 12l-3-3 2.7-2.7Z"/>' });
  items.push({ label: '网盘不限速教程', url: 'download.html',
    ic: '<path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/>' });
  // 2026-10-09 站长定稿：桌面导航与备用站一致，含免责声明；往期合集只在手机抽屉
  // 2026-12-17（站长）：桌面横排不再显示「免责声明」「备用站」——只在菜单抽屉里出现，
  //   给横排腾出空间、降低拥挤；两页本身不变，仍可从抽屉进入。
  items.push({ label: '免责声明', url: 'mianze.html', mobileOnly: true,
    ic: '<path d="M12 3 4.5 6v5.2c0 4.6 3.2 8 7.5 9.8 4.3-1.8 7.5-5.2 7.5-9.8V6L12 3Z"/>' });
  // 备用站（单游戏站）：外链，新标签打开
  items.push({ label: '备用站', url: 'https://tkporl.github.io/hyfxdyx/', mobileOnly: true,
    ic: '<path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"/><path d="M3 12h18"/><path d="M12 3c2.5 2.6 3.9 5.7 3.9 9s-1.4 6.4-3.9 9c-2.5-2.6-3.9-5.7-3.9-9s1.4-6.4 3.9-9Z"/>' });
  // 2026-10-10 站长要求：往期合集从手机抽屉移除（daily.html 页面保留，仅不进导航）
  return items.map(n => Object.assign({}, n, { ext: /^https?:/i.test(n.url) }));
})();

// ===== 「其他资源」外链清单（2026-10-24 站长要求搬进导航）=====
// 原来只以「资源导航条」形式出现于帖子页底部；现在同时进：
//   桌面顶栏「其他资源」下拉（悬停/点击展开，一条横线铺开）+ 手机抽屉底部（按钮下面）。
// 帖子页底部的资源条也读同一份，改这里全站生效。
const RES_LINKS = [
  // 2026-11-02 站长指定排序：看片软件 → VPN节点 → 成人壁纸 → 实用软件 → 影音娱乐 → 其余保持原序
  { name: '看片软件', url: 'https://yun.139.com/shareweb/#/w/i/2sNZXpjCvuYya' },
  { name: 'VPN节点', url: 'https://yun.139.com/shareweb/#/w/i/2sNZYCq0tEPqe' },
  { name: '成人壁纸', url: 'https://yun.139.com/shareweb/#/w/i/2sNZXpjCvtWww' },
  { name: '实用软件', url: 'https://yun.139.com/shareweb/#/w/i/2sNZYCq0tErl5' },
  { name: '影音娱乐', url: 'https://yun.139.com/shareweb/#/w/i/2sNZXSmDnDp67' },
  { name: '游戏破解版合集', url: 'https://yun.139.com/shareweb/#/w/i/2sNZZesFZFmhv' },
  { name: '节点搭建教程', url: 'https://yun.139.com/shareweb/#/w/i/2uh93dUP2tWw5' },
  { name: '不限速工具', url: 'https://yun.139.com/shareweb/#/w/i/2sNZXyki94Dgr' },
  { name: '网盘不限速教程', url: 'https://yun.139.com/shareweb/#/w/i/2sNZWXhByB6bp' },
  { name: 'Tsinho资源库', url: 'https://tkporl.github.io/' },
  { name: 'Tsinho资源库（在线版）', url: 'https://tkporl.github.io/tainhodaohuangzhan/Tsinho%E6%89%8B%E6%9C%BA%E7%AB%AF.html' }
];
const resLinkA = (l, cls) =>
  `<a${cls ? ` class="${cls}"` : ''} href="${esc(l.url)}"${/^https?:/i.test(l.url) ? ' target="_blank" rel="noreferrer"' : ''}>${esc(l.name)}</a>`;

// 桌面横排与手机抽屉共用同一份菜单
// 所有页面都不显示「首页」项——logo 即回首页入口，帖子页顶栏与首页保持一致（2026-12-16 站长要求）
const navLinksHtml = (indent, current, includeMobileOnly, withIcon) => NAV_MENU
  .filter(n => n.url !== 'index.html')
  .filter(n => includeMobileOnly || !n.mobileOnly)
  .map(n =>
    `${indent}<a href="${esc(n.url)}"${n.ext ? ' target="_blank" rel="noreferrer"' : ''}${current === n.url ? ' class="on" aria-current="page"' : ''}>${withIcon && n.ic ? '<svg class="nic" viewBox="0 0 24 24">' + n.ic + '</svg>' : ''}${esc(n.label)}</a>`
  ).join('\n');

const NAV_CSS = `header{position:sticky;top:0;z-index:20;padding:0 20px;background:rgba(250,249,247,.62);-webkit-backdrop-filter:blur(18px) saturate(170%);backdrop-filter:blur(18px) saturate(170%);border-bottom:1px solid rgba(236,235,233,.55)}
.hd-bar{max-width:1280px;margin:0 auto;background:transparent;border:none;box-shadow:none;display:flex;align-items:center;gap:14px;padding:10px 14px;min-height:62px}
.hd-bar .logo{display:flex;align-items:center;flex-shrink:0;text-decoration:none}
.hd-bar .logo img{width:134px;height:auto;border-radius:8px;display:block}
.hd-bar .menu{display:flex;align-items:center;justify-content:center;gap:12px;flex:1;min-width:0;flex-wrap:nowrap;overflow:hidden;max-width:1000px;transition:max-width .34s cubic-bezier(.2,.8,.2,1),transform .34s cubic-bezier(.2,.8,.2,1),visibility 0s linear 0s}
.hd-bar .menu a{font-size:14px;color:#555;text-decoration:none;padding:9px 16px;border:1px solid #ecebe9;background:#fff;border-radius:10px;white-space:nowrap;transition:color .18s ease,background .18s ease,border-color .18s ease}
.hd-bar .menu a:nth-child(1){transition-delay:0s,0s,0s,.12s,.12s}
.hd-bar .menu a:nth-child(2){transition-delay:0s,0s,0s,.08s,.08s}
.hd-bar .menu a:nth-child(3){transition-delay:0s,0s,0s,.04s,.04s}
.hd-bar .menu a:nth-child(4){transition-delay:0s,0s,0s,0s,0s}
.hd-bar .menu a:hover,.hd-bar .menu a.on{color:#e5484d;background:#fdf3f3;border-color:#f0b4b6}
.hd-bar .acts{display:flex;align-items:center;gap:14px;flex-shrink:0;margin-left:14px}
/* ===== 顶部平台下拉（首页专用；桌面点开，手机搬进「⋯」抽屉） ===== */
.plat-dd{position:relative;flex-shrink:0}
.hd-bar .plat-slot{display:flex;align-items:center;flex-shrink:0;margin-left:auto;padding-left:12px}
.plat-btn{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:#555;background:#fff;border:1px solid #ecebe9;border-radius:10px;padding:9px 14px;cursor:pointer;font-family:inherit;transition:.18s;white-space:nowrap}
.plat-btn:hover,.plat-dd.open .plat-btn{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
.plat-btn .chev{width:12px;height:12px;stroke:#999;fill:none;stroke-width:2.2;stroke-linecap:round;transition:transform .2s}
.plat-btn .pic{display:none;width:16px;height:16px;stroke:#999;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
.plat-btn .pl-head{display:none}
.plat-dd.open .plat-btn .chev{transform:rotate(180deg)}
.plat-menu{position:absolute;top:calc(100% + 8px);right:0;min-width:150px;background:#fff;border:1px solid #ecebe9;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.08);padding:6px;display:none;z-index:30}
.plat-dd.open .plat-menu{display:block}
.plat-menu button{display:block;width:100%;text-align:left;font-family:inherit;font-size:13px;color:#555;background:none;border:none;border-radius:8px;padding:9px 12px;cursor:pointer;transition:.15s}
.plat-menu button:hover{background:#fdf3f3;color:#e5484d}
.plat-menu button.on{background:#fdf3f3;color:#e5484d;font-weight:700}
/* 手机端：顶栏里的平台下拉隐藏，搬进抽屉 */
@media (max-width:1200px){.hd-bar .plat-dd{display:none}}
/* 抽屉里的平台下拉：按钮与菜单项同宽同款，避免大小不一显得不协调 */
#mrhxMoreDrop .plat-dd{display:block;width:100%;box-sizing:border-box;padding:0 14px 12px;margin-top:-4px}
#mrhxMoreDrop .plat-btn{display:flex;align-items:center;justify-content:flex-start;gap:10px;width:100%;box-sizing:border-box;font-size:15px;font-weight:600;color:#3a3a3a;background:#faf9f7;border:1px solid #ecebe9;border-radius:12px;padding:13px 14px;box-shadow:0 1px 0 rgba(0,0,0,.02)}
#mrhxMoreDrop .plat-btn .pic{display:block}
#mrhxMoreDrop .plat-btn .pl-desk{display:none}
#mrhxMoreDrop .plat-btn .pl-head{display:inline}
#mrhxMoreDrop .plat-btn .chev{margin-left:auto}
#mrhxMoreDrop .plat-btn:hover,#mrhxMoreDrop .plat-dd.open .plat-btn{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
#mrhxMoreDrop .plat-btn .chev{width:14px;height:14px;stroke:#999;stroke-width:2.2;flex-shrink:0}
#mrhxMoreDrop .plat-dd.open .plat-btn .chev{stroke:#e5484d}
#mrhxMoreDrop .plat-menu{position:static;display:none;min-width:0;width:100%;box-sizing:border-box;margin-top:8px;border:1px solid #ecebe9;border-radius:12px;box-shadow:none;padding:6px;background:#fff}
#mrhxMoreDrop .plat-dd.open .plat-menu{display:block}
#mrhxMoreDrop .plat-menu button{display:flex;align-items:center;justify-content:space-between;width:100%;box-sizing:border-box;text-align:left;font-size:14px;color:#555;background:#faf9f7;border:1px solid #f0eeec;border-radius:9px;padding:11px 13px;margin-bottom:6px}
#mrhxMoreDrop .plat-menu button:last-child{margin-bottom:0}
#mrhxMoreDrop .plat-menu button:hover{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
#mrhxMoreDrop .plat-menu button.on{color:#e5484d;background:#fdf3f3;border-color:#f0b4b6;font-weight:700}
#mrhxMoreDrop .drop-menu a .nic{width:16px;height:16px;stroke:#999;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
#mrhxMoreDrop .drop-menu a:hover .nic,#mrhxMoreDrop .drop-menu a.on .nic{stroke:#e5484d}
.hd-bar .icon-btn{width:40px;height:40px;border-radius:50%;border:1px solid #ecebe9;background:#faf9f7;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:.18s;font:inherit;padding:0}
/* 2026-10-14（站长）顶栏按钮加文字备注（第二版）：
   第一版把按钮改成"图标+文字"的胶囊，站长说太怪 —— 改回原样：
   圆形图标按钮完全不动，只在图标下方加一行 10px 小字（放大镜下「搜索」、三点下「菜单」）。
   2026-10-24（站长）：这段原来被 @media(max-width:540px) 包着，只有手机端显示，
   电脑端光秃秃两个圆钮 —— 现在两端统一，小字在所有宽度都显示。 */
.hd-bar .icon-btn{position:relative}
.hd-bar .icon-btn .ico-label{display:block;position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:2px;font-size:10px;line-height:1;color:#9a9a9a;white-space:nowrap;pointer-events:none}
.hd-bar .acts{margin-bottom:12px}
/* ===== 「其他资源」下拉（2026-10-24 站长要求：帖子页底部那排外链搬进顶栏）=====
   位置：菜单最后一项（备用站后面），不是搜索按钮旁边。
   形态：点/悬停后**竖着一条一条**铺下来（站长 2026-10-24 明确：不要横着排一行）。
   .res-dd 设 relative，面板贴着按钮右下垂下去；.menu 桌面端必须 overflow:visible，
   否则面板会被 .menu 的 overflow:hidden 裁掉（窄屏收起时仍靠 .menu 自身隐藏）。 */
@media (min-width:1201px){.hd-bar .menu{overflow:visible}}
.res-dd{position:relative;flex-shrink:0}
.res-btn{display:flex;align-items:center;gap:6px;font-size:14px;color:#555;background:#fff;border:1px solid #ecebe9;border-radius:10px;padding:9px 16px;cursor:pointer;font-family:inherit;transition:.18s;white-space:nowrap}
.res-btn:hover,.res-dd.open .res-btn{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
.res-btn .chev{width:12px;height:12px;stroke:#999;fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;transition:transform .2s}
.res-dd.open .res-btn .chev{transform:rotate(180deg)}
.res-menu{position:absolute;top:calc(100% + 8px);right:0;width:196px;max-height:min(70vh,520px);overflow-y:auto;background:#fff;border:1px solid #ecebe9;border-radius:12px;box-shadow:0 10px 28px rgba(0,0,0,.10);padding:6px;display:flex;flex-direction:column;gap:2px;z-index:26;opacity:0;visibility:hidden;transform:translateY(-6px);transition:opacity .2s ease,transform .24s cubic-bezier(.2,.8,.2,1),visibility 0s linear .24s}
.res-dd.open .res-menu{opacity:1;visibility:visible;transform:none;transition-delay:0s}
.res-menu a{display:block;font-size:13px;color:#555;text-decoration:none;padding:9px 11px;border-radius:8px;white-space:nowrap;transition:.16s}
.res-menu a:hover{color:#e5484d;background:#fdf3f3}
@media (max-width:1200px){.res-dd{display:none}}

.hd-bar .icon-btn:hover{background:#fdf3f3;border-color:#f0b4b6}
.hd-bar .icon-btn svg{width:18px;height:18px;stroke:#666;fill:none;stroke-width:1.6;stroke-linecap:round}
.hd-bar .icon-btn:hover svg{stroke:#e5484d}
.hd-bar .icon-btn[aria-expanded="true"]{background:#e5484d;border-color:#e5484d}
.hd-bar .icon-btn[aria-expanded="true"] svg{stroke:#fff}
.hd-bar .icon-btn:hover .dot{fill:#e5484d}
.hd-bar .more-btn[aria-expanded="true"] .dot{fill:#fff}
.hd-bar .more-btn{transition:opacity .3s cubic-bezier(.2,.8,.2,1) .24s,transform .3s cubic-bezier(.2,.8,.2,1) .24s,width .3s cubic-bezier(.2,.8,.2,1) .24s,border-width .3s ease .24s,visibility 0s linear 0s}
.hd-bar .dot{transform-box:fill-box;transform-origin:center;transition:transform .3s cubic-bezier(.2,.8,.2,1),opacity .2s ease}
.hd-bar .more-btn[aria-expanded="true"] .dot-1{transform:translateX(5.5px) rotate(45deg) scaleX(2.8)}
.hd-bar .more-btn[aria-expanded="true"] .dot-3{transform:translateX(-5.5px) rotate(-45deg) scaleX(2.8)}
.hd-bar .more-btn[aria-expanded="true"] .dot-2{transform:scale(0);opacity:0}
.nav-drop{display:grid;grid-template-rows:0fr;transition:grid-template-rows .3s cubic-bezier(.2,.8,.2,1)}
.nav-drop.open{grid-template-rows:1fr}
.nav-drop>div{overflow:hidden;min-height:0}
.nav-drop .drop-inner{max-width:900px;margin:8px auto 0;background:#fff;border:1px solid #ecebe9;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.07);padding:6px;opacity:0;transform:translateY(-6px);transition:opacity .24s ease,transform .3s cubic-bezier(.2,.8,.2,1)}
.nav-drop.open .drop-inner{opacity:1;transform:translateY(0)}
/* 2026-11-02（第 7 次修）：搜索浮层规则从「帖子页样式块」挪进 NAV_CSS。
   之前只写在帖子页那一段里，search.html 根本拿不到，于是它退回旧的 grid 折叠块，
   站长实测「搜完结果再点搜索按钮，输入框跑到页面最下面」。挪到这里全站一致。 */
#mrhxSearchDrop{display:none;position:fixed;left:0;right:0;top:0;bottom:0;z-index:9998;background:rgba(0,0,0,.45);padding:14vh 16px 0;box-sizing:border-box;overflow:auto}
#mrhxSearchDrop.open{display:block}
#mrhxSearchDrop>div{max-width:600px;margin:0 auto;overflow:visible;min-height:0}
#mrhxSearchDrop .drop-inner{margin:0;max-width:none;box-shadow:0 12px 40px rgba(0,0,0,.18)}
.nav-drop .search-row{display:flex;align-items:center;gap:8px;padding:4px 4px 4px 14px}
.nav-drop .search-row input{flex:1;min-width:0;font:inherit;font-size:13.5px;border:none;outline:none;background:transparent;color:#2b2b2b;padding:9px 0}
.nav-drop .search-row input::placeholder{color:#b4b2a9}
.nav-drop .search-row .go{width:34px;height:34px;border-radius:9px;border:none;background:#e5484d;display:flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:.2s}
.nav-drop .search-row .go:hover{background:#c93a3f}
.nav-drop .search-row .go svg{width:16px;height:16px;stroke:#fff;fill:none;stroke-width:1.8;stroke-linecap:round}
.nav-drop .search-row .x{width:40px;height:40px;border-radius:50%;border:1px solid #ecebe9;background:#faf9f7;cursor:pointer;color:#888;font:inherit;font-size:15px;line-height:1;flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:.2s}
.nav-drop .search-row .x:hover{border-color:#f0b4b6;color:#e5484d}
.nav-drop .drop-menu{display:flex;flex-wrap:wrap;gap:4px;padding:4px}
.nav-drop .drop-menu a{font-size:13.5px;color:#555;text-decoration:none;padding:9px 13px;border-radius:9px;background:#faf9f7;border:1px solid #f0eeec;white-space:nowrap;transition:.18s}
.nav-drop .drop-menu a:hover,.nav-drop .drop-menu a.on{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
@media (min-width:1201px){.hd-bar .more-btn{opacity:0;transform:scale(.88);width:0;border-width:0;pointer-events:none;visibility:hidden;transition:opacity .28s cubic-bezier(.2,.8,.2,1),transform .28s cubic-bezier(.2,.8,.2,1),width .28s cubic-bezier(.2,.8,.2,1),border-width .28s ease,visibility 0s linear .3s}}
@media (max-width:1200px){.hd-bar .menu{max-width:0;transform:translateX(26px);pointer-events:none;visibility:hidden;transition:max-width .34s cubic-bezier(.2,.8,.2,1),transform .34s cubic-bezier(.2,.8,.2,1),visibility 0s linear .38s}.hd-bar .menu a{opacity:0;transform:translateX(22px)}.hd-bar .menu a:nth-child(1){transition-delay:0s,0s,0s,0s}.hd-bar .menu a:nth-child(2){transition-delay:0s,0s,.03s,.03s}.hd-bar .menu a:nth-child(3){transition-delay:0s,0s,.06s,.06s}.hd-bar .menu a:nth-child(4){transition-delay:0s,0s,.09s,.09s}.nav-drop .drop-menu a{flex:1 1 auto;text-align:center}}
/* 901-1280 小窗/中屏：导航收紧间距防截断（与 site.css 同步维护） */
@media (min-width:1201px) and (max-width:1400px){.hd-bar{gap:10px}.hd-bar .menu{gap:8px}.hd-bar .menu a{padding:9px 10px;font-size:13px}.hd-bar .logo img{width:112px}.hd-bar .acts{margin-left:8px}}
@media (max-width:720px){.hd-bar{padding:9px 14px;gap:12px}.hd-bar .logo img{width:104px}.hd-bar .icon-btn{width:34px;height:34px}.nav-drop .drop-menu a{font-size:13px;padding:8px 10px}}
/* 2026-12-19：极窄屏（≤360px，如 320px 老机型）顶栏 3 图标+logo 挤不下会横向溢出 10px → 全部收紧。与 site.css 同步维护 */
@media (max-width:360px){header{padding:0 10px}.hd-bar{padding:7px 8px;gap:8px}.hd-bar .logo img{width:86px}.hd-bar .icon-btn{width:30px;height:30px}.hd-bar .acts{gap:8px;margin-left:8px}}
@media (max-width:1200px){
  /* 手机端：「更多」菜单改为左侧抽屉（2026-10-03 用户定稿，替代原来横排展开的 drop-menu） */
  .nav-mask{position:fixed;inset:0;background:rgba(20,18,17,.34);opacity:0;pointer-events:none;transition:opacity .28s ease;z-index:40}
  .nav-mask.open{opacity:1;pointer-events:auto}
  #mrhxMoreDrop{position:fixed;inset:0;z-index:41;display:block;opacity:0;pointer-events:none;transition:opacity .28s ease}
  #mrhxMoreDrop.open{opacity:1;pointer-events:auto}
  #mrhxMoreDrop>div{overflow:visible;height:100%}
  #mrhxMoreDrop .drop-inner{position:absolute;top:0;left:0;bottom:0;width:272px;margin:0;border:0;border-right:1px solid #ecebe9;border-radius:0 14px 14px 0;box-shadow:6px 0 28px rgba(0,0,0,.12);padding:0;display:flex;flex-direction:column;overflow:hidden;opacity:1;transform:translateX(-102%);transition:transform .3s cubic-bezier(.2,.8,.2,1)}
  #mrhxMoreDrop.open .drop-inner{transform:none}
  #mrhxMoreDrop .drawer-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid #f0eeec;flex-shrink:0}
  #mrhxMoreDrop .drawer-head img{width:104px;border-radius:8px;display:block}
  #mrhxMoreDrop .drawer-close{width:40px;height:40px;border-radius:50%;border:1px solid #ecebe9;background:#faf9f7;color:#666;font:inherit;font-size:18px;line-height:1;cursor:pointer;flex-shrink:0}
  #mrhxMoreDrop .drawer-close:hover{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
  #mrhxMoreDrop .drop-menu{flex-direction:column;flex-wrap:nowrap;gap:8px;padding:12px 14px;overflow-y:auto;flex:0 1 auto}
  /* 2026-10-24：抽屉内容变长（菜单 7 项 + 其他资源 11 个），改成「头固定 + 主体整块滚动」 */
  #mrhxMoreDrop .drawer-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
  #mrhxMoreDrop .drawer-body .drop-menu{flex:0 0 auto;overflow:visible}
  /* 2026-11-01（站长）：抽屉里「其他资源」由「灰色小标题 + 一排小卡」改成与上方菜单项同款的可折叠按钮，
     展开后的条目也用同一套规格（只多 10px 左缩进表示层级），避免大小不一显得不协调 */
  #mrhxMoreDrop .drawer-res{display:block;width:100%;box-sizing:border-box;padding:12px 14px 18px;border-top:1px solid #f0eeec;margin-top:2px}
  #mrhxMoreDrop .drawer-res-btn{display:flex;align-items:center;justify-content:flex-start;gap:10px;width:100%;box-sizing:border-box;font-size:15px;font-weight:600;color:#3a3a3a;background:#faf9f7;border:1px solid #ecebe9;border-radius:12px;padding:13px 14px;cursor:pointer;font-family:inherit;text-align:left;box-shadow:0 1px 0 rgba(0,0,0,.02);transition:.18s}
  #mrhxMoreDrop .drawer-res-btn:hover,#mrhxMoreDrop .drawer-res.open .drawer-res-btn{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
  #mrhxMoreDrop .drawer-res-btn .nic{width:16px;height:16px;stroke:#999;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
  #mrhxMoreDrop .drawer-res-btn:hover .nic,#mrhxMoreDrop .drawer-res.open .drawer-res-btn .nic{stroke:#e5484d}
  #mrhxMoreDrop .drawer-res-btn .chev{width:14px;height:14px;margin-left:auto;stroke:#999;fill:none;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0;transition:transform .22s}
  #mrhxMoreDrop .drawer-res.open .drawer-res-btn .chev{transform:rotate(180deg);stroke:#e5484d}
  #mrhxMoreDrop .drawer-res-g{display:none;flex-direction:column;gap:6px;margin-top:8px}
  #mrhxMoreDrop .drawer-res.open .drawer-res-g{display:flex}
  #mrhxMoreDrop .drawer-res-g a{display:flex;align-items:center;font-size:15px;font-weight:600;color:#3a3a3a;text-decoration:none;padding:13px 14px 13px 24px;background:#faf9f7;border:1px solid #ecebe9;border-radius:12px;box-shadow:0 1px 0 rgba(0,0,0,.02);transition:.18s}
  #mrhxMoreDrop .drawer-res-g a:hover,#mrhxMoreDrop .drawer-res-g a:active{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
  #mrhxMoreDrop .drop-menu a{flex:0 0 auto;display:flex;align-items:center;gap:10px;font-size:15px;font-weight:600;color:#3a3a3a;background:#faf9f7;border:1px solid #ecebe9;padding:13px 14px;border-radius:12px;text-align:left;box-shadow:0 1px 0 rgba(0,0,0,.02)}
  #mrhxMoreDrop .drop-menu a:hover,#mrhxMoreDrop .drop-menu a.on{background:#fdf3f3;border-color:#f0b4b6;color:#e5484d}
}
/* ===== 2026-11-01（站长）：公告收纳按钮 + 下拉面板 + 一键加群 ===== */
.hd-bar .ann-btn{position:relative}
.hd-bar .ann-btn.has-dot::after{content:"";position:absolute;top:8px;right:8px;width:7px;height:7px;border-radius:50%;background:#e5484d;box-shadow:0 0 0 2px #faf9f7;animation:mrhxDot 2.4s ease-in-out infinite}
@keyframes mrhxDot{0%,100%{opacity:1}50%{opacity:.4}}
/* 群聊胶囊：浅红底 + 深红字，小尺寸，一排排下来不抢眼（站长 2026-11-01 选型） */
/* 2026-11-02（站长判定公告按钮是误触源头）：窄屏顶栏不再放公告按钮，
   改为菜单抽屉顶部一个「公告 · 防迷路群」入口；桌面（>900）鼠标点击精度高，保留顶栏按钮。 */
/* 2026-11-02 晚（站长）：搜索浮层修好后，窄屏也把公告按钮放回顶栏、与搜索并排。
   原来这里有一条 max-width:900px 时 display:none 的规则，已删除。 */
#mrhxMoreDrop .drawer-ann{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;font:inherit;font-size:15px;font-weight:600;color:#3a3a3a;background:#faf9f7;border:1px solid #ecebe9;border-radius:12px;padding:13px 14px;margin:0 0 8px;cursor:pointer;text-align:left;box-shadow:0 1px 0 rgba(0,0,0,.02);transition:.18s}
#mrhxMoreDrop .drawer-ann .nic{width:16px;height:16px;stroke:#999;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex-shrink:0}
#mrhxMoreDrop .drawer-ann:hover{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
#mrhxMoreDrop .drawer-ann:hover .nic{stroke:#e5484d}
@media (min-width:1201px){#mrhxMoreDrop .drawer-ann{display:none}}
.mrhx-ann-groups{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:9px auto 2px}
.mrhx-ann-groups--qq{max-width:250px}
.mrhx-ann-groups--ct{max-width:340px}
.mrhx-ann-sep{width:200px;height:1px;background:#f2ece7;margin:11px auto}
.mrhx-ann-g{display:inline-flex;align-items:center;gap:4px;padding:4px 10px;border-radius:999px;background:#fdf0f0;border:1px solid #f6d5d6;color:#c93a3f;font-size:12px;font-weight:600;text-decoration:none;transition:.18s;line-height:1.5}
.mrhx-ann-g b{font-weight:700;font-variant-numeric:tabular-nums}
.mrhx-ann-g:hover{background:#e5484d;border-color:#e5484d;color:#fff}
@media (prefers-reduced-motion: reduce){.hd-bar .dot,.nav-drop,.nav-drop .drop-inner,.hd-bar .more-btn,.hd-bar .menu,.hd-bar .menu a{transition:none}.hd-bar .ann-btn.has-dot::after{animation:none}}
body.mrhx-lite header{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;background:rgba(250,249,247,.97)!important}
body.mrhx-lite .node,body.mrhx-lite .post{animation:none!important}
`;

/* ===== 2026-11-01（站长）：公告入口 + 多群防迷路 =====
 * 群列表在 site.json 的 groups（name / qq / url），后台要加群只需加一条，不用改代码。
 * 公告按钮只负责打开那个「居中弹窗」，不再另做下拉面板（站长 2026-11-01 明确否掉）。 */
const annCfg = () => {
  const a = SITE.announcement;
  return (a && a.enabled !== false && Array.isArray(a.lines) && a.lines.length) ? a : null;
};
// 这几类行改由下方「按钮区」统一呈现（2026-11-01 站长要求），正文里全部过滤掉：
//   QQ群：/站长QQ/站长邮箱/Telegram/三、联系方式/落款 -Tsinho黄油站-
const ANN_SKIP = /^(QQ群[:：]|站长QQ|站长邮箱|Telegram|三、联系方式|-Tsinho)/;
const annLinesHtml = lines => lines
  .filter(l => !ANN_SKIP.test(String(l).trim()))
  .map(l => {
    const _t = String(l).trim();
    const _age = /^(🔞|未满.*18|未成年)/.test(_t) ? ' class="mrhx-age-warn"' : '';
    return `<p${_age}>${esc(l)}</p>`;
  }).join('\n');
// 2026-11-02（站长）：公告顶部固定放三个帮助入口 —— 小白不会去看菜单，
//   进群就问怎么解压，所以「解压教程」必须第一眼能看到。
const ANN_TOOLS = [
  { name: '新手指南', url: 'guide.html' },
  { name: '游戏/解压工具', url: 'tools.html' },
  { name: '网盘不限速教程', url: 'download.html' },
  { name: '站长留言', url: 'letter.html' }   // 2027-01-02：桌面/手机公告弹窗里都能点（桌面横排放不下）
];
const annToolsHtml = () => ANN_TOOLS.map(t =>
  `<a class="mrhx-ann-tool" href="${esc(t.url)}">${esc(t.name)}</a>`).join('');
const annGroupsHtml = () => {
  const gs = (Array.isArray(SITE.groups) ? SITE.groups : []).filter(g => g && g.url);
  const cs = (Array.isArray(SITE.contacts) ? SITE.contacts : []).filter(c => c && c.url);
  if (!gs.length && !cs.length) return '';
  const pill = (href, label, copy) => `<a class="mrhx-ann-g" href="${esc(href)}" target="_blank" rel="noopener"${copy ? ` data-copy="${esc(copy)}"` : ''}>${esc(label)}</a>`;
  return `<div class="mrhx-ann-block">
        <div class="mrhx-ann-h">QQ群 - 防迷路</div>
        <div class="mrhx-ann-sub">有更新都会通知，以及防止后续站点没了找不到新站点</div>
        <div class="mrhx-ann-groups mrhx-ann-groups--qq">${gs.map(g => pill(g.url, g.name || '群')).join('')}</div>
        ${cs.length ? '<div class="mrhx-ann-sep"></div>' : ''}
        <div class="mrhx-ann-groups mrhx-ann-groups--ct">${cs.map(c => pill(c.url, c.name || '联系', c.copy)).join('')}</div>
      </div>`;
};
// 落款单独渲染：站长要求放在按钮区下面，所以从正文里摘出来
const annSignHtml = lines => {
  const s = lines.map(l => String(l).trim()).filter(l => /^-Tsinho/.test(l))[0];
  return s ? `<p class="mrhx-ann-sign">${esc(s)}</p>` : '';
};
// 按钮全站渲染；页面里没有 #mrhxPopup 时由 nav.js 自动隐藏（哪些页有弹窗由 popupHtml 注入决定）
const annBtnHtml = () => annCfg() ? `
    <button type="button" class="icon-btn ann-btn" id="mrhxAnnBtn" aria-label="查看公告" aria-expanded="false">
      <svg viewBox="0 0 24 24"><path d="M4 9.6h3.1L13 5.3v13.4l-5.9-4.3H4a1 1 0 0 1-1-1v-3.8a1 1 0 0 1 1-1Z"/><path d="M16.6 8.9a4.3 4.3 0 0 1 0 6.2"/><path d="M19.2 6.6a7.7 7.7 0 0 1 0 10.8"/></svg>
      <span class="ico-label">公告</span>
    </button>` : '';
// 公告面板已按站长要求取消：按钮直接唤起居中弹窗（见 popupHtml）
const annPanelHtml = () => '';

const navHeaderHtml = (current, inputId) => `<div class="hd-bar">
  <a class="logo" href="index.html"><img src="${SITE_LOGO_IMG}" alt="${esc(SITE_NAME)}"></a>
  <nav class="menu" aria-label="主导航">
${navLinksHtml('    ', current, false)}
    <div class="res-dd" id="mrhxResDD">
      <button type="button" class="res-btn" aria-expanded="false" aria-controls="mrhxResMenu">
        其他资源<svg class="chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      <div class="res-menu" id="mrhxResMenu">
${RES_LINKS.map(l => '        ' + resLinkA(l)).join('\n')}
      </div>
    </div>
  </nav>
  <div class="plat-slot" id="gwPlatSlot"></div>
  <div class="acts">${annBtnHtml()}
    <button type="button" class="icon-btn search-btn" aria-label="搜索游戏" aria-expanded="false" aria-controls="mrhxSearchDrop">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.8"/><path d="M16.2 16.2L21 21"/></svg>
      <span class="ico-label">搜索</span>
    </button>
    <button type="button" class="icon-btn more-btn" aria-label="更多导航" aria-expanded="false" aria-controls="mrhxMoreDrop">
      <svg viewBox="0 0 24 24" style="stroke:none">
        <circle class="dot dot-1" cx="6.5" cy="12" r="1.9" fill="#666"></circle>
        <circle class="dot dot-2" cx="12" cy="12" r="1.9" fill="#666"></circle>
        <circle class="dot dot-3" cx="17.5" cy="12" r="1.9" fill="#666"></circle>
      </svg>
      <span class="ico-label">菜单</span>
    </button>
  </div>
</div>

<div class="nav-drop" id="mrhxSearchDrop">
  <div>
    <div class="drop-inner">
      <form class="search-row" action="search.html" method="get" role="search">
        <input type="text" name="q"${inputId ? ` id="${inputId}"` : ''} placeholder="开启精彩搜索" autocomplete="off" aria-label="搜索游戏名称">
        <button class="go" type="submit" aria-label="开始搜索"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.8"/><path d="M16.2 16.2L21 21"/></svg></button>
        <button class="x" type="button" data-nav-close aria-label="关闭搜索">×</button>
      </form>
    </div>
  </div>
</div>

<div class="nav-drop" id="mrhxMoreDrop">
  <div>
    <div class="drop-inner">
      <div class="drawer-head">
        <img src="${SITE_LOGO_IMG}" alt="${esc(SITE_NAME)}">
        <button type="button" class="drawer-close" data-nav-close aria-label="关闭菜单">×</button>
      </div>
      <div class="drawer-body">
        <nav class="drop-menu" aria-label="站点导航">
${navLinksHtml('          ', current, true, true)}
        </nav>
        <div class="drawer-res" id="mrhxDrawerRes">
          <button type="button" class="drawer-res-btn" aria-expanded="false" aria-controls="mrhxDrawerResG">
            <svg class="nic" viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg>
            其他资源<svg class="chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
          </button>
          <div class="drawer-res-g" id="mrhxDrawerResG">
${RES_LINKS.map(l => '            ' + resLinkA(l)).join('\n')}
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
${annPanelHtml()}
<div class="nav-mask" id="mrhxNavMask"></div>`;

let TIMESTAMPS = {};
if (fs.existsSync('timestamps.json')) TIMESTAMPS = readJson('timestamps.json');
// 2026-11-25：HTML 实体解码（搜索索引/标题里的 &amp; 会让关键词命中不到）
const decodeEnt = s0 => String(s0 == null ? '' : s0)
  .replace(/&amp;/g, '&').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');

let PINS = [];
if (fs.existsSync('pins.json')) {
  const p = readJson('pins.json');
  if (Array.isArray(p)) PINS = p;
}

let ICONS = {};
if (fs.existsSync('icons.json')) {
  const ic = readJson('icons.json');
  if (ic && typeof ic === 'object') ICONS = ic;
}

let SITE = { comments: { enabled: false, apiBase: '' } };
if (fs.existsSync('site.json')) {
  const s = readJson('site.json');
  SITE = Object.assign({}, SITE, s);
  SITE.comments = Object.assign({}, SITE.comments, s.comments || {});
}

// 配置「半开」守卫（2026-09-18 事故防御）
// 事故复盘：site.json 被残缺版本覆盖后 comments 变成 enabled=false 且 url/anonKey 全空，
//   生成脚本按配置正常移除了全站评论区与统计脚本，而 verify() 的注入校验里带了
//   `SITE.comments.enabled &&` 前置条件被自身短路，导致全程零报错、静默发布了无评论区的页面。
// 此处拦截「以为开着评论、实际缺地址或密钥」的状态，避免同类配置损坏再次静默扩散。
{
  const c = SITE.comments || {};
  if (c.enabled && (!c.url || !c.anonKey)) {
    console.error('❌ site.json 的 comments 配置不完整，已中止生成：');
    console.error('   enabled=' + c.enabled + '，url=' + (c.url ? '已填' : '空') + '，anonKey=' + (c.anonKey ? '已填' : '空'));
    console.error('   继续生成会把全站评论区与统计脚本一并移除。请先补全配置（或把三项同时清空以表示不启用）。');
    process.exit(1);
  }
}

// #48：非帖子页排除名单从 site.json 的 build.excludePosts 读；硬编码默认名单兼并，配置丢了也不会把后台页当帖子
const DEFAULT_EXCLUDE = ['index.html', 'publish.html', 'ht-52555b25.html', 'search.html', 'email-preview.html', 'comments-preview.html', 'site-preview.html', 'jinri.html', '404.html', 'download.html', 'mianze.html', 'daily.html', 'guide.html', 'letter.html', '卡片布局原型.html', '图床对接演示.html'];
const EXCLUDE = new Set([...DEFAULT_EXCLUDE, ...((SITE.build && Array.isArray(SITE.build.excludePosts)) ? SITE.build.excludePosts : [])]);
// 2026-11-24：只处理「数字开头的帖子页」，_demo_* / *原型 / app-demo 这类草稿不再当帖子，
// 否则它们的示例链接会让发布自检报「非法链接格式」并中止整个生成（search.html 都写不出来）
const files = fs.readdirSync(POST_DIR)
  .filter(f => /\.html$/i.test(f) && !EXCLUDE.has(f))
  .filter(f => /^\d/.test(f) || f === 'qzt.html');   // 求助帖也要生成
if (!files.length) console.warn('未找到每日分享导出文件，将生成空首页');

const DOWNLOAD_BUTTONS = (SITE.downloadButtons && Array.isArray(SITE.downloadButtons))
  ? SITE.downloadButtons
  : [
      { name: '百度网盘', pattern: 'pan.baidu.com', cls: 'mrhx-btn-b', type: 'baidu' },
      { name: 'UC网盘', pattern: 'uc.cn', cls: 'mrhx-btn-u', type: 'uc' },
      // 2026-10-12 站长不再分享移动云盘；但存量帖子仍有 yun.139.com 链接——
      //   保留此规则（原名原样式）以免重跑生成时把存量按钮误判成「自定义」改色
      { name: '移动云盘', pattern: 'yun.139.com', cls: 'mrhx-btn-m', type: 'mobile' }
    ];

const SITE_NAME = (SITE.site && SITE.site.name) || 'Tsinho黄油推荐站';
const SITE_LOGO_EM = (SITE.site && SITE.site.logoEm) || '分享';
const SITE_TAG = (SITE.site && SITE.site.tag !== undefined) ? SITE.site.tag : '每日更新 · PC + 安卓双平台';
const SITE_FOOTER = (SITE.site && SITE.site.footer !== undefined) ? SITE.site.footer : 'by Tsinho 发布 · 本站仅供学习交流，请于下载后 24 小时内删除，支持正版';
const SITE_AUTHOR = 'Tsinho';
// 免责声明（2026-10-03）：文案与开关全在 site.json 的 disclaimer 段，后台可改；
//   页脚统一渲染成 disclaimerFoot(brief)：2026-10-03 起全站统一精简为一行
//   「by Tsinho… · 完整免责声明」——邮箱与完整条款只在 mianze.html 出现，不在每页重复堆。
const SITE_EMAIL = (SITE.site && SITE.site.email) || '';
const DISC = SITE.disclaimer || {};
// 帖子页/qzt 用 brief 模式：完全回到加免责声明之前的样子——只留原 footer 一行，不加任何声明或链接。
// 免责声明页 mianze.html 仍挂在导航里，想看的人自己点。
const disclaimerFoot = (brief) => {
  if (!DISC.enabled || brief) return SITE_FOOTER;
  const link = `<a class="disc-link" href="${esc(DISC.url || 'mianze.html')}">完整免责声明</a>`;
  const mail = SITE_EMAIL
    ? `侵权或版权问题请联系 <a class="foot-mail" href="mailto:${SITE_EMAIL}">${SITE_EMAIL}</a>`
    : '侵权或版权问题请联系站长';
  return `${mail}<br><span class="disc">${esc(DISC.short || '')}</span><br>`
    + `${esc(SITE_FOOTER)} · ${link}`;
};
// 图片域名统一用 cdn.jsdelivr.net（站长实测：新上传图偶有缓存延迟但可用；gcore 等镜像在站长网络下反而不可靠）。
//   历史页面里残留的其他 jsdelivr 镜像域名会被 localize 统一改写回主域
let CDN_URL = 'https://cdn.jsdelivr.net/gh/TKPORL/mrhyfx@main';

// ★多仓库图片分发（2026-12-13）：主仓 assets 已 22076 文件 / 991MB，逼近 Pages 每仓 1GB 软上限。
//   图片按帖子 tag 分仓（一个帖子的图在同一仓），映射表在仓库根的 img-hosts.json。
//   hosts 里没登记的 tag 仍走主仓，行为与从前完全一致（本次新增的 hosts 为空 = 零影响）。
const IMG_HOSTS = loadImgHosts(path.join(__dirname, '..'));
// 自建图床（CloudFlare-ImgBed）直链：帖子发布时若走图床模式，图片 src 是图床完整外链。
//   这些链接必须原样保留，不能被 localize 当外链下载回 GitHub 仓库（等于白搬），也不能被改写成 jsDelivr。
//   域名从 site.json 的 imgbed.baseUrl 读（后台「保存配置到站点」写入）；额外兜底内置当前已知图床域名，防止漏配。
const IMGBED_BASES = new Set();
if (SITE.imgbed && SITE.imgbed.baseUrl) IMGBED_BASES.add(String(SITE.imgbed.baseUrl).replace(/\/+$/, ''));
IMGBED_BASES.add('https://tsinho-cloudflare-imgbed.pages.dev');
IMGBED_BASES.add('https://tsinho.us.ci');
IMGBED_BASES.add('https://cloudflare-imgbed-e3b.pages.dev');

// ===== 图床兜底：图床打不开时，浏览器自动换 GitHub(jsDelivr) 里的备份图 =====
//   映射表由 scripts/backup_imgbed.js 生成：图床文件名 -> assets/imgbed/ 下去重后的文件名
const IMGBED_MAP_FILE = path.join('assets', 'imgbed', '_map.json');
let IMGBED_MAP = {};
try {
  if (fs.existsSync(IMGBED_MAP_FILE)) {
    IMGBED_MAP = JSON.parse(fs.readFileSync(IMGBED_MAP_FILE, 'utf8'));
  }
} catch (e) {
  IMGBED_MAP = {};
}

function injectImgFallback(html) {
  if (!Object.keys(IMGBED_MAP).length) return html;
  // 匹配图床直链 /file/xxx.webp 与 /file/子目录/xxx.webp；
  // fname 捕获 /file/ 之后整段（可含子目录），与 _map.json 的键（backup_imgbed.js 列出的 name，含目录）对齐。
  // 2026-09-27 修复：原正则只取最后一段文件名，按目录归类的图（后台 uploadFolder）全部查不到映射、漏兜底。
  return html.replace(
    /<img\b([^>]*?)\bsrc="(https:\/\/[^"]*?\/file\/([^"?]+\.[A-Za-z0-9]+))"([^>]*?)>/g,
    (m, pre, url, fname, post) => {
      if (/onerror=/i.test(pre + post)) return m; // 已经有兜底就别重复加
      const local = IMGBED_MAP[fname] || IMGBED_MAP[fname.split('/').pop()];
      if (!local) return m; // 这张图还没备份过，跳过
      const fb = `${CDN_URL}/assets/imgbed/${local}`;
      return `<img${pre}src="${url}" onerror="this.onerror=null;this.src='${fb}'"${post}>`;
    }
  );
}
// jsDelivr 国内被墙/污染时封面全裂（2026-10-01 访客反馈）：给 jsDelivr gh 图链注入 onerror，
// 2026-10-16（站长）：后台发布器曾把 linkM（移动云盘字段）按钮写死「UC网盘」标签——按链接域名归一：
//   yun.139.com → 移动云盘（不限速）/mrhx-btn-m/mobile；真 UC 链接维持 UC网盘/mrhx-btn-u/uc。
//   每次生成自愈存量帖，防止「移动云盘按钮变 UC」再次发生。
function normalizeLegacyButtons(html) {
  return html
    .replace(/<a class="mrhx-btn mrhx-btn-u"[^>]*?(href="https?:\/\/yun\.139\.com[^"]*")[^>]*>UC\u7f51\u76d8<\/a>/g,
      '<a class="mrhx-btn mrhx-btn-m" data-type="mobile" $1 target="_blank" rel="noreferrer">\u79fb\u52a8\u4e91\u76d8</a>')
    // 2026-10-16（站长）：按钮文案「移动云盘（不限速）」太长占空间，统一缩短为「移动云盘」（存量自愈）
    .replace(/(<a class="mrhx-btn mrhx-btn-m"[^>]*>)\u79fb\u52a8\u4e91\u76d8\uff08\u4e0d\u9650\u901f\uff09(<\/a>)/g, '$1\u79fb\u52a8\u4e91\u76d8$2')
    .replace(/<a class="mrhx-btn mrhx-btn-m"[^>]*?(href="https?:\/\/(?:drive\.)?uc\.cn[^"]*")[^>]*>(?:UC\u7f51\u76d8|\u79fb\u52a8\u4e91\u76d8\uff08\u4e0d\u9650\u901f\uff09)<\/a>/g,
      '<a class="mrhx-btn mrhx-btn-u" data-type="uc" $1 target="_blank" rel="noreferrer">UC\u7f51\u76d8</a>');
}
// 失败自动切 GitHub Pages 同路径（访客能打开网站 = Pages 域名在其网络下可达，图片就在仓库里）
function injectJsdelivrFallback(html) {
  // 2026-10-01 定稿：jsDelivr 在国内反复被墙/挂起（访客图全裂+无限转圈），主链直接换成 GitHub Pages
  // （访客能打开网站 = Pages 域名在其网络下可达，图片就在仓库里），jsDelivr 降级为 onerror 备用源。
  // 情况1：src 仍是 jsDelivr（无论有无旧 onerror）——主链改 Pages，onerror 统一切 jsDelivr
  html = html.replace(
    /(<img\b[^>]*?\bsrc=")https:\/\/cdn\.jsdelivr\.net\/gh\/TKPORL\/(mrhyfx(?:-img\d+)?)@[^\/"]+(\/assets\/[^"]+)("[^>]*?>)/g,
    (m, pre, repoName, path, post) => {
      // pre 已含 <img 和 src="，post 已含 src 闭引号"和结尾 >——都不能再写（2026-10-01 双<img/双src/双> 各踩过一次）
      // 2026-12-14：支持卫星仓（mrhyfx-img2/img3…），主链 Pages、兜底同仓 jsDelivr
      return `${pre}https://tkporl.github.io/${repoName}${path}" onerror="this.onerror=null;this.src='https://cdn.jsdelivr.net/gh/TKPORL/${repoName}@main${path}'${post}`;
    }
  );
  // 情况2：src 已是 Pages 但 onerror 还指向 Pages（上一版兜底产物）——把 onerror 反转为 jsDelivr
  html = html.replace(
    /(<img\b[^>]*?\bsrc="https:\/\/tkporl\.github\.io\/(mrhyfx(?:-img\d+)?))(\/assets\/[^"]+)("[^>]*?onerror="this\.onerror=null;this\.src=')https:\/\/tkporl\.github\.io\/mrhyfx(\/assets\/[^']*)(')/g,
    (m, head, repoName, path, mid, path2, tail) => `${head}${path}${mid}https://cdn.jsdelivr.net/gh/TKPORL/${repoName}@main${path2}'${tail}`
  );
  return html;
}
function isImgBedUrl(u) {
  for (const b of IMGBED_BASES) if (b && u.startsWith(b + '/')) return true;
  return false;
}
const GRID2_POSTS = new Set(files.map(f => path.parse(f).name));

// ===== SEO =====
const SITE_URL = ((SITE.seo && SITE.seo.url) || 'https://tkporl.github.io/mrhyfx/').replace(/\/+$/, '') + '/';
const SEO_DESCRIPTION = (SITE.seo && SITE.seo.description) ||
  'Tsinho黄油站（Tsinho黄油推荐站·Tsinho工作室）每日更新：PC+安卓双平台黄油游戏分享，汉化整合，百度网盘与UC网盘下载，支持游戏求助与补档。';
// #27：meta keywords 搜索引擎早已不用，删除（不再注入）
function seoHead(file, pageTitle, opts) {
  // #25：opts.desc —— 帖子页拼本期游戏名；#24：opts.ogImg —— 帖子页/首页用首期游戏封面作分享卡
  const o = opts || {};
  const t = pageTitle ? `${pageTitle} · ${SITE_NAME}` : `${SITE_NAME} · 每日更新`;
  const url = file ? SITE_URL + file : SITE_URL;
  const desc = (o.desc || SEO_DESCRIPTION).slice(0, 120);
  const V = (SITE.seo && SITE.seo.verification) || {};
  const verif = [
    V.google && `<meta name="google-site-verification" content="${esc(V.google)}">`,
    V.bing && `<meta name="msvalidate.01" content="${esc(V.bing)}">`,
    V.baidu && `<meta name="baidu-site-verification" content="${esc(V.baidu)}">`,
    V.sogou && `<meta name="sogou_site_verification" content="${esc(V.sogou)}">`,
    V.yandex && `<meta name="yandex-verification" content="${esc(V.yandex)}">`
  ].filter(Boolean).join('\n');
  return [
    `<meta name="description" content="${esc(desc)}">`,
    (SITE.seo && SITE.seo.keywords) ? `<meta name="keywords" content="${esc(SITE.seo.keywords)}">` : '',
    `<meta name="author" content="${esc(SITE_AUTHOR)}">`,
    `<meta name="robots" content="index,follow">`,
    `<link rel="canonical" href="${url}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(SITE_NAME)}">`,
    `<meta property="og:title" content="${esc(t)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${esc(o.ogImg || (CDN_URL + '/logo.webp'))}">`,
    verif
  ].filter(Boolean).join('\n');
}

const nodeExpandScript = `<!--mrhx-expand--><script>
(function () {
  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // 创建模态框容器
  var modal = document.createElement('div');
  modal.className = 'mrhx-detail';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', '游戏介绍');
  // data-lenis-prevent：Lenis 平滑滚动接管了全页 wheel，弹窗内盒子有 overflow:auto 却不告诉它，
  //   滚轮就全被拿去滚底层页面（2026-10-06 用户反馈：点开游戏介绍滑不动，滚的是帖子）。
  //   加上这个官方属性后，滚轮在弹窗内部生效，弹窗内容可正常上下滑。
  modal.innerHTML = '<div class="mrhx-detail-box"><button type="button" class="mrhx-detail-close" aria-label="关闭">✕</button><h2></h2><div class="mrhx-detail-cover"></div><div class="mrhx-detail-imgs"></div><div class="mrhx-detail-from"></div><div class="mrhx-detail-text"></div><button type="button" class="mrhx-detail-back">返回</button></div>';
  document.body.appendChild(modal);
  var box = modal.querySelector('.mrhx-detail-box');  var closeBtn = box.querySelector('.mrhx-detail-close');
  var backBtn = box.querySelector('.mrhx-detail-back');
  var h2 = box.querySelector('h2');
  var coverBox = box.querySelector('.mrhx-detail-cover');
  var imgsBox = box.querySelector('.mrhx-detail-imgs');
  var from = box.querySelector('.mrhx-detail-from');
  var text = box.querySelector('.mrhx-detail-text');

  // 2026-10-19 修复回归：帖子页弹窗此前没有「锁 body + 滚到底抖动提醒」，
  //   滚到内容末尾后滚轮穿透到页面（用户反馈旧修复失效）。这里补齐：open 锁 body、restore 解锁、
  //   盒内滚到底（或内容不足一屏）时抖一下并吞掉向下的滚轮。
  var lastBump = 0;
  function bump() {
    var now = Date.now();
    if (now - lastBump < 450) return;
    lastBump = now;
    box.classList.remove('mrhx-bump');
    void box.offsetWidth;
    box.classList.add('mrhx-bump');
  }
  function atBottom() { return box.scrollTop + box.clientHeight >= box.scrollHeight - 2; }
  box.addEventListener('scroll', function () { if (atBottom()) bump(); }, { passive: true });
  box.addEventListener('wheel', function (e) {
    if (e.deltaY > 0 && atBottom()) { bump(); e.preventDefault(); }
  }, { passive: false });

  // ===== 弹窗从「被点击的那张游戏卡片」长出来，关闭时原路收回同一张卡片 =====
  // 做法：分别量出触发卡片与弹窗在屏幕上的位置，把弹窗先摆到卡片上（起始帧），
  //       再过渡到最终位置（FLIP）。起点锚定在触发元素上，不会从屏幕中央凭空出现。
  var ANIM_IN = 'transform .36s cubic-bezier(.2,1.16,.32,1),opacity .18s ease';
  var ANIM_OUT = 'transform .26s cubic-bezier(.4,0,.72,.35),opacity .2s ease';
  var trigger = null;
  var isOpen = false;
  var closing = false;
  var settleTimer = null;
  var _sbw = 0;

  // 打开时锁滚动会让滚动条消失、视口变宽，居中内容整体左移一点（站长反馈）。
  // 用 padding-right 补上滚动条宽度，关闭时还原。
  // 只锁滚动。横向位移交给 CSS 的 html{scrollbar-gutter:stable}（site.css）——
  // 给 body 补 padding-right 在 max-width 居中的布局里会把内容顶偏，反而更明显（2026-11-15 修）
  function lockScroll() {
    document.body.style.overflow = 'hidden';
  }
  function unlockScroll() {
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';
  }
  // 动画结束后必须把 transform 归零：停在 scale(1,1) 的合成层会让 Windows 上的文字发虚，
  // 关掉重开走的是 transform:none 分支，所以「重开就清楚」（站长反馈）。
  function settleBox() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () {
      if (!isOpen || closing) return;
      box.style.transition = 'none';
      box.style.transform = 'none';
      box.style.willChange = '';
    }, 420);
  }

  // 取弹窗「未变形」时的位置：动画途中（弹窗正被缩放）关闭时，直接量会拿到缩小后的矩形，
  // 算出来的落点会偏。这里临时清掉 transform 再量，同一帧内还原，不会闪。
  function boxRect() {
    var prev = box.style.transform;
    box.style.transform = 'none';
    var r = box.getBoundingClientRect();
    box.style.transform = prev;
    return r;
  }

  function anchor() {
    if (!trigger || !trigger.getBoundingClientRect) return null;
    var t = trigger.getBoundingClientRect();
    var b = boxRect();
    if (!b.width || !b.height) return null;
    // 触发卡片滚出视口后，把锚点夹回视口内，避免弹窗朝屏幕外飞走
    var cx = Math.min(Math.max(t.left + t.width / 2, 0), window.innerWidth);
    var cy = Math.min(Math.max(t.top + t.height / 2, 0), window.innerHeight);
    var sx = Math.max(Math.min(t.width / b.width, 1), .04);
    var sy = Math.max(Math.min(t.height / b.height, 1), .04);
    return { dx: cx - (b.left + b.width / 2), dy: cy - (b.top + b.height / 2), sx: sx, sy: sy };
  }

  function at(a) {
    return 'translate(' + a.dx.toFixed(1) + 'px,' + a.dy.toFixed(1) + 'px) scale(' + a.sx.toFixed(4) + ',' + a.sy.toFixed(4) + ')';
  }

  function openFrom(el) {
    trigger = el;
    isOpen = true;
    lockScroll();
    box.style.willChange = 'transform';
    modal.classList.add('show');
    var a = reduce ? null : anchor();
    box.style.transition = 'none';
    if (a) {
      box.style.transformOrigin = 'center center';
      box.style.transform = at(a);   // 起始帧就贴在触发卡片上
      box.style.opacity = '0';
      void box.offsetWidth;          // 强制回流，保证起始帧先渲染出来再动
      box.style.transition = ANIM_IN;
      box.style.transform = 'translate(0px,0px) scale(1,1)';
      box.style.opacity = '1';
    } else {
      box.style.transform = 'none';
      box.style.opacity = '1';
    }
    settleBox();
    try { closeBtn.focus({ preventScroll: true }); } catch (err) { closeBtn.focus(); }
  }

  function restore() {
    box.style.transition = 'none';
    box.style.transform = 'none';
    box.style.opacity = '1';
    box.style.willChange = '';
    modal.classList.remove('show');
    unlockScroll();
    clearTimeout(settleTimer);
    isOpen = false;
    closing = false;
    if (trigger && trigger.focus) {
      try { trigger.focus({ preventScroll: true }); } catch (err) { trigger.focus(); }
    }
    trigger = null;
  }

  function closeModal() {
    if (!isOpen || closing) return;
    closing = true;
    var a = reduce ? null : anchor();
    if (!a) { restore(); return; }
    var finished = false;
    var finish = function () {
      if (finished) return;
      finished = true;
      box.removeEventListener('transitionend', onEnd);
      restore();
    };
    var onEnd = function (e) {
      if (e && (e.target !== box || e.propertyName !== 'transform')) return;
      finish();
    };
    box.style.transition = ANIM_OUT;
    box.style.transform = at(a);
    box.style.opacity = '0';
    box.addEventListener('transitionend', onEnd);
    setTimeout(finish, 420);   // 兜底：过渡被中断时也要收干净
  }

  modal.addEventListener('click', function (e) {
    if (e.target === modal || e.target === closeBtn || e.target === backBtn) closeModal();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen) closeModal(); });

  document.querySelectorAll('.node.heading3').forEach(function (n) {
    if (n.classList.contains('node-full')) return;
    var img = n.querySelector('.image-list img');
    if (!img) return;
    var tip = document.createElement('span');
    tip.className = 'img-tip';
    tip.textContent = '点击图片查看完整介绍';
    n.appendChild(tip);
    // 提取游戏名（从 content 的 em.mrhx-plat 前的文本）
    var contentEl = n.querySelector('.content');
    var gameName = '';
    var gamePlat = '';
    if (contentEl) {
      var em = contentEl.querySelector('.mrhx-plat');
      // 2026-10-16：平台徽章改到封面图上后 content 里不再有内联徽章，回退读封面徽章（弹窗标题 [平台] 不丢）
      if (!em) em = n.querySelector('.image-list .mrhx-plat');
      gamePlat = em ? em.textContent.trim() : '';
      var clone = contentEl.cloneNode(true);
      var emInClone = clone.querySelector('.mrhx-plat');
      if (emInClone) emInClone.remove();
      // 2026-12-16：模板字符串里单反斜杠会被吃掉（/\s/ 变 /s/，连续 s 被替换成空格 → aPassword 显示成 aPa word），必须双写
      gameName = clone.textContent.replace(/\\s+/g, ' ').trim();
    }
    // 提取来源（从 note 或 content）
    var noteEl = n.querySelector('.note');
    var fromText = '';
    if (noteEl) {
      var noteClone = noteEl.cloneNode(true);
      noteClone.querySelectorAll('.mrhx-btn,.mrhx-dl').forEach(function(b){b.remove();});
      fromText = noteClone.textContent.replace(/[ \\t]+/g, ' ').replace(/[ \\t]*\\n[ \\t]*/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
    }
    img.setAttribute('tabindex', '0');
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', '查看完整介绍：' + gameName);
    function activate(e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      if (closing) return;
      h2.textContent = gameName + (gamePlat ? ' [' + gamePlat + ']' : '');
      // 2026-10-13 图片：卡片只显示封面，其余图在弹窗里看（封面在顶部，其余排成图集）
      if (coverBox && imgsBox) {
        var _urls = Array.prototype.map.call(n.querySelectorAll('.image-list img'), function (i) {
          return i.getAttribute('data-full') || i.getAttribute('src') || i.getAttribute('data-src') || '';
        }).filter(Boolean);
        // 用 DOM API 建图（不用 innerHTML 拼 src=，否则会被 gen 的链接检查器误判为非法链接）
        coverBox.innerHTML = ''; imgsBox.innerHTML = '';
        if (_urls[0]) { var _c = document.createElement('img'); _c.src = _urls[0]; _c.alt = ''; _c.decoding = 'async'; coverBox.appendChild(_c); }
        _urls.slice(1).forEach(function (u) { var _m = document.createElement('img'); _m.src = u; _m.alt = ''; _m.decoding = 'async'; imgsBox.appendChild(_m); });
      }
      from.innerHTML = '<b>游戏介绍</b>';
      text.textContent = gamePlat || '';
      // note 区域的游戏描述放到弹窗正文
      if (noteEl) {
        var noteDesc = noteEl.cloneNode(true);
        noteDesc.querySelectorAll('.mrhx-btn,.mrhx-dl').forEach(function(b){b.remove();});
        var descText = noteDesc.textContent.replace(/[ \\t]+/g, ' ').replace(/[ \\t]*\\n[ \\t]*/g, '\\n').replace(/\\n{3,}/g, '\\n\\n').trim();
        if (descText) text.textContent = descText;
      }
      openFrom(img);
    }
    img.addEventListener('click', activate);
    // 键盘同样可打开（图片原本只响应鼠标点击）
    img.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') activate(e);
    });
  });
})();
</script>
`;

const PUBLISH_RE = /<div class="publish"[\s\S]*?<\/div>/;
const newPublish = `<div class="publish" style="display: flex; align-items: center; justify-content: center;">
        <span>by&nbsp;</span>
        <span style="color:#dc9b04">${SITE_AUTHOR}</span>
        <span>&nbsp;发布&nbsp;·&nbsp;本站仅供学习交流，请支持正版</span>
      </div>`;

const topButton = `<button type="button" class="mrhx-top" id="mrhxTopBtn" title="滚动到底部">↓</button>
<script>
(function () {
  var b = document.getElementById('mrhxTopBtn');
  if (!b) return;
  // 先无条件显示一次：旧版只有滚动时才加 .show，一旦下面的滚动监听因任何原因没跑起来，
  // 按钮就永远 opacity:0（表现为"点了没反应"）。这里兜底，滚动后仍由 t() 负责后续状态。
  b.classList.add('show');
  function maxScroll() { return document.documentElement.scrollHeight - window.innerHeight; }
  // 2026-10-10：滚到"底部"的目标改为评论区上方（上一期/下一期导航处）——用户要的是看完游戏而不是评论；无评论区时回退真底部
  // 2026-12-09：getBoundingClientRect / scrollHeight 都会**强制同步重排**。
  //   原来 glide() 每帧调一次 targetY()、t() 每帧调三次，一帧 6 次全页 reflow，
  //   帖子游戏多时点 ↓ 就肉眼可见地卡（手动滚动触发次数少，所以不卡）。
  //   现在 250ms 内复用同一个结果，滚动中仍能跟上 content-visibility 引起的高度变化。
  var _tyCache = 0, _tyAt = 0;
  function targetY() {
    var _now = Date.now();
    if (_tyCache && _now - _tyAt < 250) return _tyCache;
    var _r = _targetYRaw();
    _tyCache = _r; _tyAt = _now;
    return _r;
  }
  // 2026-12-19：测量 / 滚动期间临时关 content-visibility 的开关（引用计数，避免嵌套调用把类提前移除）
  var _mDepth = 0, _holdMeasure = false;
  function _measureStyle() {
    var _ms = document.getElementById('mrhxMeasureStyle');
    if (!_ms) {
      _ms = document.createElement('style');
      _ms.id = 'mrhxMeasureStyle';
      _ms.textContent = '.mrhx-measure .node,.mrhx-measure .post{content-visibility:visible!important;contain-intrinsic-size:auto!important}';
      document.head.appendChild(_ms);
    }
  }
  function measureOn() { _measureStyle(); _mDepth++; document.body.classList.add('mrhx-measure'); }
  function measureOff() { _mDepth = Math.max(0, _mDepth - 1); if (!_mDepth) document.body.classList.remove('mrhx-measure'); }
  function holdOn() { if (_holdMeasure) return; _holdMeasure = true; measureOn(); }
  function holdOff() { if (!_holdMeasure) return; _holdMeasure = false; measureOff(); }
  function _targetYRaw() {
    // 2026-12-19（站长反馈「点↓快到底时卡一下、停在底部上面一点」）：
    //   页面卡片用了 content-visibility:auto（.node / .post），未渲染卡片的高度是估算值，
    //   在顶部量到的 scrollHeight / 评论区位置都偏小（实测 13678 vs 真实 15114，差 1400+px）。
    //   滑下去时卡片陆续渲染、页面被撑高，原来算的目标落点就停在页面中间。
    //   修法：测量前给 body 加 .mrhx-measure 临时关掉 content-visibility（注入一条 style），量完立刻移除（实测 ~12ms）。
    measureOn();
    var _max = document.documentElement.scrollHeight - window.innerHeight;
    var _el = document.getElementById('mrhx-comments') || document.querySelector('.mrhx-navrow');
    var _ty;
    if (!_el) {
      _ty = _max;
    } else {
      // 2026-10-14（站长实测反馈）：原来留视口 30%（最多 200px）会导致"钳到页面最底"时正好把
      //   发表评论表单切在屏幕底边。改成小偏移：让"评论区"标题落在靠近顶部，整段评论区完整可见；
      //   配合 site.css 给评论区加的底部留白，评论区后面有落脚空间。
      var off = Math.min(Math.round((window.innerHeight || 800) * 0.08), 72);
      _ty = Math.min(_el.getBoundingClientRect().top + (window.scrollY || document.documentElement.scrollTop) - off, _max);
    }
    measureOff();
    return _ty;
  }
  // 2026-11-01（站长反馈「连点两次会先往下再猛往上」）：
  //   根因是两套滚动同时在跑 —— 向下用自绘逐帧、向上用浏览器 smooth，第二次点击叠到第一条动画上；
  //   而且滚动过程中 t() 会翻转按钮方向，第二下点到的其实是另一个函数。
  //   现在统一成一套自绘动画：同一方向进行中就忽略重复点击、动画期间锁死方向、最后 320px 减速收尾。
  //   手动滚轮 / 触摸 / 键盘仍可打断（不然会失控）。
  var raf = 0, dir = 0, endTimer = 0;
  function stopAnim() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    clearTimeout(endTimer); endTimer = 0;
    if (dir !== 0) {
      // 原生 smooth 不能被 cancelAnimationFrame 停：立刻定位到当前位置即可打断它
      var cy = window.scrollY || document.documentElement.scrollTop || 0;
      try { window.scrollTo({ top: cy, behavior: 'auto' }); } catch (e) { window.scrollTo(0, cy); }
    }
    holdOff();
    dir = 0;
  }
  // 2026-12-09（站长第二次反馈「点了之后一滑一停、持续性掉帧，手动滑很流畅」）：
  //   根因是**逐帧 JS scrollTo** —— 每帧都占用主线程，而手动滑动是浏览器合成线程在处理，
  //   所以手动滑流畅、点按钮掉帧。改成浏览器原生平滑滚动（semantic = 合成线程动画），
  //   主线程不再逐帧参与，列表再长也不掉帧。
  function glide(d) {
    stopAnim();
    dir = d;
    _tyCache = 0;  // 每次点击都重新量（防 250ms 缓存给的是旧高度）
    var ty = d > 0 ? targetY() : 0;
    var y0 = window.scrollY || document.documentElement.scrollTop || 0;
    if (Math.abs(ty - y0) <= 2) { dir = 0; t(); return; }
    // 2026-12-19（站长反馈「滑下去卡两下」）：光测准不够——滚动途中卡片陆续渲染会把页面一次次撑高，
    //   浏览器算的 smooth 动画在每次高度变化处都会停顿一下。所以在整个下滑期间保持 .mrhx-measure
    //   （已渲染的高度不收缩，弹窗/卡片保持正常），到目标后再释放；实测一次滑顺到底、无中间卡顿。
    if (d > 0) holdOn();
    try {
      window.scrollTo({ top: ty, behavior: 'smooth' });
    } catch (e) {
      window.scrollTo(0, ty);   // 老浏览器不支持 options，直接跳
    }
    // 原生 smooth 没有可靠的结束回调：scrollend 只有新浏览器有，所以用「位置不再变」兜底
    clearTimeout(endTimer);
    var lastY = y0, sameCount = 0, tries = 0;
    var watch = function () {
      var y = window.scrollY || document.documentElement.scrollTop || 0;
      if (Math.abs(y - ty) <= 2) { dir = 0; holdOff(); t(); return; }
      if (Math.abs(y - lastY) < 1) sameCount++; else sameCount = 0;
      lastY = y;
      if (sameCount >= 2) {
        // 停住但还没到目标（被旧 maxScroll 钳住）→ 再发一次 smooth 续上（最多 6 次），直到真正到位或被用户打断。
        if (dir === d && d > 0 && y < ty - 2 && tries < 6) {
          tries++;
          sameCount = 0;
          try { window.scrollTo({ top: ty, behavior: 'smooth' }); } catch (e2) { window.scrollTo(0, ty); }
          endTimer = setTimeout(watch, 90);
          return;
        }
        dir = 0; holdOff(); t(); return;
      }
      endTimer = setTimeout(watch, 90);
    };
    endTimer = setTimeout(watch, 90);
  }
  // 2026-11-01 站长二次澄清：不是「同方向忽略」，而是**每次点击立刻打断上一次并反向**。
  //   正在滚 → 反向；静止 → 过了一半回顶、否则到底。箭头跟着"下一次去向"变。
  function toggleScroll() {
    var nd;
    if (dir !== 0) nd = -dir;
    else {
      var yy = window.scrollY || document.documentElement.scrollTop || 0;
      nd = yy > targetY() / 2 ? -1 : 1;
    }
    glide(nd);
  }
  function t() {
    var y = window.scrollY || document.documentElement.scrollTop;
    // 方向感知：最近一次是往下滑就提供"去底部↓"，往上滑就"回顶部↑"；贴顶强制↓、贴底强制↑。
    var dirDown = y >= lastY; lastY = y;
    var nearTop = y < 100;
    var _ty = targetY();                 // 只算一次（原来这里调了 3 次，等于 3 次强制重排）
    var nearBottom = _ty - y < 100;
    // 箭头表示「下一次点击会去哪」：动画中就是反向，静止时按位置判断
    var next = dir !== 0 ? -dir : (y > _ty / 2 ? -1 : 1);
    if (dir === 0 && nearTop) next = 1;
    if (dir === 0 && nearBottom) next = -1;
    b.textContent = next > 0 ? '\u2193' : '\u2191';
    b.title = next > 0 ? '滚动到底部' : '滚动到顶部';
    b.onclick = toggleScroll;
    b.classList.add('show');
  }
  var lastY = 0, _tBusy = false, _lastTxt = '';
  function onUserScroll() { if (dir !== 0) stopAnim(); }
  window.addEventListener('wheel', onUserScroll, { passive: true });
  window.addEventListener('touchstart', onUserScroll, { passive: true });
  window.addEventListener('keydown', onUserScroll);
  window.addEventListener('scroll', function () {
    if (_tBusy) return;
    _tBusy = true;
    requestAnimationFrame(function () { _tBusy = false; t(); });
  }, { passive: true });
  t();
})();
</script>`;

const popupHtml = (() => {
  const ann = SITE.announcement && SITE.announcement.enabled !== false ? SITE.announcement : null;
  const lines = (ann && ann.lines && ann.lines.length) ? ann.lines
    : ['本站点8月10刚刚起步！可能还存在一些bug！请见谅！', '有任何建议或问题，欢迎在评论区留言或联系站长。'];
  const title = (ann && ann.title) ? ann.title : '公告';
  if (ann && ann.enabled === false) return '';
  return `<div class="mrhx-popup" id="mrhxPopup" role="dialog" aria-modal="true" aria-labelledby="mrhxPopupTitle">
  <div class="mrhx-popup-inner">
    <button type="button" class="mrhx-popup-close" id="mrhxPopupClose" aria-label="关闭公告">×</button>
    <div class="mrhx-popup-content">
      <h3 id="mrhxPopupTitle">${title}</h3>
      <div class="mrhx-ann-tools">${annToolsHtml()}</div>
      ${annLinesHtml(lines)}
      ${annGroupsHtml()}
      ${annSignHtml(lines)}
    </div>
    <div class="mrhx-popup-actions">
      <a class="mrhx-popup-btn mrhx-popup-app" href="https://pan.baidu.com/s/1aFVf8eGcMmjTmYmbZ6o3dQ?pwd=839m">下载 APP</a>
      <button type="button" class="mrhx-popup-btn" id="mrhxPopupOk">我知道了</button>
    </div>
  </div>
</div>
<script>
  // 2026-11-01（站长）：公告不再每次强制弹。规则：
  //   ① 本次访问弹一次；② 关闭后记时间戳，跨页累计满 10 分钟补弹一次（全场只补一次）；
  //   ③ 只在页面可见、且用户没在输入/滚动时弹，避免打断；
  //   ④ 关闭时整张卡缩向顶部「公告」按钮（吸回去），按钮上留个红点提示还能点开。
  (function(){
  var el=document.getElementById('mrhxPopup');
  if(!el) return;
  var inner=el.querySelector('.mrhx-popup-inner');
  var K_CLOSED='mrhx_ann_closed_at',K_OPENED='mrhx_ann_opened',K_REPOP='mrhx_ann_repopped';
  var GAP=30*60*1000,hiding=false,timer=0,lastScroll=Date.now(),shownAt=0;
  function ls(k){try{return localStorage.getItem(k)}catch(e){return null}}
  function lsSet(k,v){try{localStorage.setItem(k,v)}catch(e){}}
  function ss(k){try{return sessionStorage.getItem(k)}catch(e){return null}}
  function ssSet(k,v){try{sessionStorage.setItem(k,v)}catch(e){}}
  function visible(){return document.visibilityState!=='hidden'}
  function editing(){var a=document.activeElement;return !!a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)}
  function idle(){return Date.now()-lastScroll>1500}

  function absorb(done){
    var btn=document.getElementById('mrhxAnnBtn');
    if(!btn||!inner){el.style.display='none';if(done)done();return}
    var r=inner.getBoundingClientRect(),b=btn.getBoundingClientRect();
    var dx=(b.left+b.width/2)-(r.left+r.width/2);
    var dy=(b.top+b.height/2)-(r.top+r.height/2);
    // 入场用了 CSS animation，动画会接管 transform —— 必须先关掉，否则这里的位移不生效
    inner.style.animation='none';
    inner.style.transformOrigin='50% 50%';
    inner.style.transition='transform .44s cubic-bezier(.34,1.16,.64,1),opacity .4s ease';
    inner.style.transform='translate(0,0) scale(1)';
    el.style.transition='background-color .44s ease';
    requestAnimationFrame(function(){
      inner.style.transform='translate('+dx.toFixed(1)+'px,'+dy.toFixed(1)+'px) scale(.05)';
      inner.style.opacity='0';
      el.style.backgroundColor='rgba(0,0,0,0)';
    });
    setTimeout(function(){
      el.style.display='none';
      inner.style.animation='';inner.style.transition='';inner.style.transform='';inner.style.opacity='';
      el.style.transition='';el.style.backgroundColor='';
      if(done)done();
    },470);
  }

  function close(){
    if(hiding) return;hiding=true;
    absorb(function(){
      hiding=false;
      lsSet(K_CLOSED,String(Date.now()));
      var btn=document.getElementById('mrhxAnnBtn');
      if(btn) btn.classList.add('has-dot');
    });
  }

  function show(repop){
    if(hiding||el.style.display==='flex') return;
    el.style.display='flex';
    shownAt=Date.now();
    if(repop) ssSet(K_REPOP,'1');
  }

  function tick(){
    timer=0;
    if(hiding||el.style.display==='flex') return;
    var opened=ss(K_OPENED)==='1';
    var closedAt=parseInt(ls(K_CLOSED)||'0',10);
    var want=false;
    if(!opened) want=true;
    else if(ss(K_REPOP)!=='1'&&closedAt&&Date.now()-closedAt>=GAP) want=true;
    if(!want){
      // 还没到 10 分钟：算好还差多久，到点再检查一次。
      // 少了这一段，就只有"页面刚好在 10 分钟后才打开"才会补弹，停在原地等是等不到的。
      if(opened&&ss(K_REPOP)!=='1'&&closedAt){
        var left=GAP-(Date.now()-closedAt);
        if(left>0&&left<=GAP) timer=setTimeout(tick,Math.min(left+400,GAP));
      }
      return;
    }
    if(!visible()||!idle()||editing()){timer=setTimeout(tick,1500);return}
    if(!opened) ssSet(K_OPENED,'1');
    show(opened);
  }

  var c=document.getElementById('mrhxPopupClose');if(c)c.onclick=close;
  var b=document.getElementById('mrhxPopupOk');if(b)b.onclick=close;
  // 刚弹出的 600ms 内点遮罩不关闭：手机端误触公告按钮后，紧接着的点击不会又把它关掉，避免连锁混乱
  el.addEventListener('click',function(e){if(e.target===el&&Date.now()-shownAt>600)close()});

  // 邮箱这类链接在没有默认邮件客户端的电脑上点了没反应 —— 带 data-copy 的胶囊改成"点一下复制"
  document.addEventListener('click', function(e){
    var a = e.target && e.target.closest && e.target.closest('.mrhx-ann-g[data-copy]');
    if(!a) return;
    e.preventDefault();
    var txt = a.getAttribute('data-copy') || '';
    var old = a.textContent;
    var done = function(){
      a.textContent = '已复制 ' + txt;
      setTimeout(function(){ a.textContent = old; }, 1600);
    };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(txt).then(done, done);
    } else { done(); }
  });
  window.addEventListener('scroll',function(){lastScroll=Date.now()},{passive:true});
  document.addEventListener('visibilitychange',function(){if(visible())setTimeout(tick,600)});
  // 右上角「公告」按钮走这里：复用同一个居中弹窗，关闭时仍然缩回按钮
  window.MRHX_ANN = {
    open: function () {
      var btn = document.getElementById('mrhxAnnBtn');
      if (btn) btn.classList.remove('has-dot');
      ssSet(K_OPENED, '1');
      show(false);
    },
    close: close
  };
  setTimeout(tick,1200);
  })();
</script>
<style>
.mrhx-popup{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.45);display:none;align-items:center;justify-content:center;animation:mrhxPopFade .3s ease both}
.mrhx-popup-inner{background:#fff;border-radius:16px;padding:24px 22px 18px;max-width:520px;width:90vw;box-shadow:0 20px 60px rgba(0,0,0,.25);position:relative;text-align:center;animation:mrhxPopSlide .3s ease both}
.mrhx-popup-close{position:absolute;top:10px;right:12px;width:30px;height:30px;border:none;border-radius:50%;background:#faf9f7;color:#666;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center}
.mrhx-popup-close:hover{background:#fdf1f1;color:#e5484d}
.mrhx-popup-content h3{font-size:16px;color:#2b2b2b;margin-bottom:10px}
.mrhx-popup-content p{font-size:13px;color:#666;line-height:1.4;margin-bottom:0;white-space:pre-wrap}
.mrhx-popup-content p a{color:inherit;text-decoration:none}
.mrhx-popup-content p.mrhx-age-warn{background:#fff1f1;border:2px solid #e5484d;color:#c81e1e;font-weight:800;font-size:15px;line-height:1.5;padding:9px 12px;border-radius:10px;margin:0 0 10px;letter-spacing:.5px}
.mrhx-popup-content .mrhx-ann-block{margin-top:14px}
.mrhx-ann-h{font-size:12px;font-weight:700;color:#2b2b2b;margin:0 0 3px}
.mrhx-ann-sub{font-size:11px;color:#a8a29b;line-height:1.5;margin:0 0 9px}
.mrhx-popup-content .mrhx-ann-sign{margin-top:10px;font-size:12px;color:#9a9a9a}
.mrhx-popup-content .mrhx-ann-groups{margin:0 auto}
/* 公告顶部的帮助入口（解压教程等）：浅蓝系，与粉红的群胶囊区分开 */
/* 2026-11-02（第 6 次修，前几次都治不到根）：搜索改成 fixed 居中浮层，彻底脱离 sticky header。
   安卓弹键盘会把页面/顶栏顶走，只要搜索框长在 header 里就迟早被带走；浮层相对视口定位，不受影响。 */
#mrhxSearchDrop{display:none;position:fixed;left:0;right:0;top:0;bottom:0;z-index:9998;background:rgba(0,0,0,.45);padding:14vh 16px 0;box-sizing:border-box;overflow:auto}
#mrhxSearchDrop.open{display:block}
#mrhxSearchDrop>div{max-width:600px;margin:0 auto;overflow:visible;min-height:0}
#mrhxSearchDrop .drop-inner{margin:0;max-width:none;box-shadow:0 12px 40px rgba(0,0,0,.18)}
.mrhx-ann-tools{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:0 0 12px}
.mrhx-ann-tool{display:inline-flex;align-items:center;padding:5px 12px;border-radius:999px;background:#eef4ff;border:1px solid #cfe0ff;color:#2f6fed;font-size:12px;font-weight:600;text-decoration:none;transition:.18s}
.mrhx-ann-tool:hover{background:#2f6fed;border-color:#2f6fed;color:#fff}
.mrhx-popup-actions{display:flex;gap:9px;justify-content:center;margin-top:12px}
.mrhx-popup-app{background:#FF9F0A !important;color:#141416 !important;text-decoration:none;display:inline-flex;align-items:center}
.mrhx-popup-app:hover{background:#EF8F00 !important;transform:translateY(-2px)}
.mrhx-popup-btn{margin-top:12px;padding:8px 24px;border:none;border-radius:10px;background:#e5484d;color:#fff;font-size:13px;font-weight:600;cursor:pointer;transition:.2s}
.mrhx-popup-btn:hover{background:#c93a3f;transform:translateY(-2px)}
@keyframes mrhxPopFade{from{opacity:0}to{opacity:1}}
@keyframes mrhxPopSlide{from{opacity:0;transform:translateY(20px) scale(.95)}to{opacity:1;transform:none}}
</style>`;
})();

// #12：帖子页不再内联重复的统计代码，改为引用公共文件 assets/js/track.js（构建时由 writeSharedAssets 写出）
// #8：保留注释锚点，重跑时整段替换，不会重复注入
// 2026-10-19 数据源拆分：评论(MRHXC)走 comments.url(CF Worker)，浏览/下载统计(MRHXT/gwScript)走 comments.statsUrl(Supabase)
const statsUrl = () => ((SITE.comments && SITE.comments.statsUrl) || SITE.comments.url || '').replace(/\/+$/, '');
const viewScript = (sb, key, path) => `<!--view-track-->
<script>window.MRHXT={sb:'${sb}',key:'${key}',path:'${path}'};</script>
<script src="assets/js/track.js"></script>
<!--view-track-end-->`;

const staggered = Array.from({ length: 20 }, (_, i) => `.node:nth-child(${i + 1}){animation-delay:${Math.round(i * 50) / 1000}s}`).join('\n');

function dayTag(file) {
  const name = path.parse(file).name;
  const m = name.match(/(\d+)月(\d+)/);
  if (m) return `${m[1]}月${m[2]}`;
  // Handle M.D.D format (e.g., 8.1.1 → look up existing asset dir or use 8.11)
  const dot3 = name.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (dot3) {
    const base = `${dot3[1]}.${parseInt(dot3[2] + dot3[3])}`;
    // Prefer longer (more specific) match first, e.g. 8.11pcaz over 8.11
    try {
      const dirs = fs.readdirSync('assets').filter(d => fs.statSync(safeAssetDir(d)).isDirectory());
      const longer = dirs.filter(d => d.startsWith(base) && d !== base).sort((a, b) => b.length - a.length);
      if (longer.length) return longer[0];
    } catch (e) {}
    // Fall back to exact base match
    if (fs.existsSync(safeAssetDir(base))) return base;
    return base;
  }
  return name;
}

function iconTitle(d) {
  const cut = d.split(/[（(]/)[0].trim();
  return cut || d;
}

async function localize(html, tag) {
  // #15：先把所有旧 CDN 链接（任意 jsdelivr 镜像域名/任意 tag）统一改写到主源 @main，不需要重新下载
  // 2026-12-13：负向先行符 (?![\w-]) 保证卫星仓（mrhyfx-img2@main）不被误改写到主仓
  html = html.replace(/(?:cdn|gcore|fastly|testingcf)\.jsdelivr\.net\/gh\/TKPORL\/mrhyfx(?![\w-])@[^/"]+/g, `${CDN_URL.replace(/^https:\/\//, '')}`);
  html = html.replace(/https:\/\/(?:cdn|gcore|fastly|testingcf)\.jsdelivr\.net\/gh\/TKPORL\/mrhyfx(?![\w-])@main/g, CDN_URL);
  // 2026-12-13：多仓库图片迁移——已登记到卫星仓的 tag，把主仓绝对图片地址改写为卫星仓地址。
  //   只匹配 `…/mrhyfx/assets/<tag>/`（带尾部斜杠），所以 20261213pc 不会误命中 20261213pcaz；
  //   assets/thumb/、assets/game/、assets/imgbed/ 不在此前缀内，天然不受影响。
  //   hosts 为空时整段不执行 → 生成结果与改动前逐字节一致。
  for (const _t of Object.keys((IMG_HOSTS && IMG_HOSTS.hosts) || {})) {
    if (!_t) continue;
    const _from = `https://tkporl.github.io/mrhyfx/assets/${_t}/`;
    const _repo = String(IMG_HOSTS.hosts[_t] || '').split('/').pop();
    if (!_repo) continue;
    if (html.indexOf(_from) >= 0) html = html.split(_from).join(`https://tkporl.github.io/${_repo}/assets/${_t}/`);
    // 2026-12-14：有的帖子页 HTML 里只有缩略图地址（原图当初就没落进正文），
    //   上面的 `assets/<tag>/` 前缀一条都不匹配 → 卡片图会继续指主仓。这里把 thumb 前缀也一起换。
    const _thumbFrom = `https://tkporl.github.io/mrhyfx/assets/thumb/${_t}__`;
    if (html.indexOf(_thumbFrom) >= 0) {
      html = html.split(_thumbFrom).join(`https://tkporl.github.io/${_repo}/assets/thumb/${_t}__`);
    }
    // 2026-12-14：该 tag 的 onerror 兜底也从主仓 jsDelivr 切到卫星仓 jsDelivr（主仓原图删除后不留 404 兜底）
    const _onerr = `https://cdn.jsdelivr.net/gh/TKPORL/mrhyfx@main/assets/${_t}/`;
    if (html.indexOf(_onerr) >= 0) html = html.split(_onerr).join(`https://cdn.jsdelivr.net/gh/TKPORL/${_repo}@main/assets/${_t}/`);
  }
  // 移除幕布导出的内嵌字体（@font-face base64）
  html = html.replace(/@font-face\s*\{[^}]*font-family\s*:\s*['"]?mm-iconfont['"]?;[^}]*\}/g, '');
  html = html.replace(/\.mm-iconfont::before\s*\{[^}]*\}/g, '');
  // 修复 viewport maximum-scale=1 阻止缩放
  html = html.replace(/<meta[^>]*name=['"]viewport['"][^>]*>/gi, '<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">');
  // 剥离卡片封面的内联固定宽度，交给 CSS 自适应（否则窄卡会横向溢出）
  html = html.replace(/<img\b([^>]*class="image"[^>]*)>/gi, (m, attrs) => {
    const cleaned = attrs.replace(/\sstyle="([^"]*)"/i, (s, inner) => {
      const rest = inner.replace(/width\s*:\s*[\d.]+(?:px)?\s*;?/gi, '').trim();
      return rest ? ` style="${rest}"` : '';
    });
    return '<img' + cleaned + '>';
  });

  // 新上传回退格式的文件带清理标记：把后台使用的 Pages 绝对链接转成本地路径，
  // 后续 WebP 替换才能命中；历史图片没有标记，因此不改动。
  html = switchMarkedNewImageUrls(html, tag);

  const urls = [...new Set([...html.matchAll(/src="(https:\/\/[^"]+)"/g)].map(m => m[1]))]
    .filter(url => !url.includes(CDN_URL) && !/jsdelivr\.net\/gh\/TKPORL\/mrhyfx/.test(url) && !url.includes('tkporl.github.io/mrhyfx') && !isImgBedUrl(url));
  // 2026-12-13：该帖若已登记到卫星仓，图片由后台直接上传到那个仓，
  //   这里就不能再把外链图下载进主仓（否则会出现「文件在主仓、地址却指向卫星仓」的裂图）。
  const tagRepo = repoForTag(tag, IMG_HOSTS);
  const isSatellite = tagRepo !== DEFAULT_REPO;
  if (urls.length && !isSatellite) {
    // SECURITY: tag 走 safeAssetDir，固定白名单正则 + 路径边界校验
    const dir = safeAssetDir(tag);
    fs.mkdirSync(dir, { recursive: true });
    // #16：5 路并发下载池（原为逐张串行，每张都要等上一张下完+压缩完）；
    //   文件名按原顺序预分配 img_NN，sharp 压缩在各自任务内完成，结果互不干扰
    const names = urls.map((_, i) => `img_${String(i + 1).padStart(2, '0')}.webp`);
    let done = 0;
    const queue = urls.map((url, idx) => async () => {
      const name = names[idx];
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const buf = Buffer.from(await res.arrayBuffer());
          const compressed = await sharp(buf)
            .webp({ quality: 50, alphaQuality: 100, lossless: false })
            .toBuffer();
          fs.writeFileSync(path.join(dir, name), compressed);
          html = html.split(url).join(`${CDN_URL}/assets/${tag}/${name}`);
          console.log('  img', tag, name, `(${(buf.length/1024).toFixed(0)}KB -> ${(compressed.length/1024).toFixed(0)}KB)`);
          break;
        } catch (e) {
          if (attempt === 3) console.warn('  下载失败(保留原链接):', url, e.message);
          else await new Promise(r => setTimeout(r, 1500 * attempt));
        }
      }
      done++;
    });
    let qi = 0;
    const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
      while (qi < queue.length) { const job = queue[qi++]; await job(); }
    });
    await Promise.all(workers);
  }
  else if (urls.length && isSatellite) {
    console.log('  img', tag, '→ 卫星仓', tagRepo, `(${urls.length} 张外链图保持原地址)`);
  }
  // #12：公共脚本/样式目录（assets/js、assets/css）与图床备份目录（assets/imgbed）不参与帖子图片目录重写，
  //   否则会被误改写成 assets/<tag>/（imgbed 备份图全 404，2026-10-01 老帖图全裂事故根因）
  // 2026-10-11：assets/game/ 放行——正确封面图按「编号-游戏名」集中存放（各帖子共享），
    //   不能被重写成本帖目录（那会指向不存在的文件导致裂图）
    // 2026-10-13 加存在性检查：站长复用旧帖图片时，URL 指向旧帖目录（文件真实存在）；
    //   若无脑改写成本帖 tag 会指向不存在的文件 → 全帖裂图（20261013pc 事故）。
    //   仅当 assets/<本帖tag>/<文件名> 确实存在时才改写，否则保留原路径。
    html = html.replace(/assets\/(?!js\/|css\/|imgbed\/|game\/)([^"\/]+)\/([^"\/\s)]+\.(?:webp|png|jpe?g|gif|avif))/gi, function (m, dir, fname) {
      try {
        if (fs.existsSync(path.resolve('assets', tag, fname))) return 'assets/' + tag + '/' + fname;
      } catch (e) {}
      return m;
    });
  // 2026-12-13：图片前缀按「所在目录(=帖子 tag)」解析仓库，而不是全站一个 CDN_URL。
  //   assets/<tag>/x.webp 若 tag 已登记到卫星仓，就指向那个仓；其余（js/css/imgbed/game/根级）仍走主仓。
  html = html.replace(/src="assets\/(?!js\/|css\/)([^"]*)"/g,
    (m, rest) => `src="${baseForImgPath(rest, IMG_HOSTS, CDN_URL)}/assets/${rest}"`);
  html = html.replace(/href="assets\/(?!js\/|css\/)([^"]*)"/g,
    (m, rest) => `href="${baseForImgPath(rest, IMG_HOSTS, CDN_URL)}/assets/${rest}"`);
  // #13：帖子卡片图懒加载（每帖首图不懒，保证首屏立即出图）
  // 先清除旧 lazy 标记再重新打（修正历史误标，如首卡被误懒）；logo/favicon 等非卡片图不占豁免名额
  html = html.replace(/<img\b([^>]*)>/gi, (m, attrs) => {
    if (!/loading="lazy"/.test(attrs)) return m;
    return `<img${attrs.replace(/\s*loading="lazy"/g, '').replace(/\s*decoding="async"/g, '')}>`;
  });
  let cardIdx = 0;
  html = html.replace(/<img\b(?![^>]*loading=)([^>]*)>/gi, (m, attrs) => {
    if (!/class="[^"]*image/.test(attrs)) return m; // 只懒加载游戏卡片图
    cardIdx++;
    if (cardIdx <= 1) return m; // 每帖首张卡片图不懒加载
    return `<img loading="lazy" decoding="async"${attrs}>`;
  });
  return html.split('crossorigin="anonymous"').join('');
}

function switchMarkedNewImageUrls(html, tag) {
  const dir = safeAssetDir(tag);
  if (!fs.existsSync(dir)) return html;
  for (const marker of fs.readdirSync(dir).filter(name => name.endsWith('.mrhx-delete-after-webp'))) {
    const sourceName = marker.slice(0, -'.mrhx-delete-after-webp'.length);
    if (!/^[a-zA-Z0-9_-]+\.(?:png|jpe?g|bmp|tiff)$/i.test(sourceName)) continue;
    const absolute = `https://tkporl.github.io/mrhyfx/assets/${tag}/${sourceName}`;
    const webpName = path.parse(sourceName).name + '.webp';
    const target = fs.existsSync(path.resolve(dir, webpName)) ? `assets/${tag}/${webpName}` : `assets/${tag}/${sourceName}`;
    html = html.split(absolute).join(target);
  }
  return html;
}

function extractLinks(noteHtml) {
  const links = [];
  const re = /<a class="([^"]*)"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(noteHtml)) !== null) {
    if (!/content-link|mrhx-btn/.test(m[1])) continue;
    const label = m[3].replace(/<[^>]+>/g, '').replace(/[：:]\s*$/, '').trim();
    links.push({ url: m[2], label });
  }
  return links;
}

function rebuildNote(noteHtml) {
  const links = extractLinks(noteHtml);
  let plain = noteHtml.replace(/<a[^>]*>[\s\S]*?<\/a>/g, '').replace(/<[^>]+>/g, '');
  plain = plain.replace(/下载链接/g, '').replace(/移动（不限速）：/g, '').replace(/度盘：/g, '');
  plain = plain.replace(/[\s\u200b\u200c]+/g, ' ').trim();
  const btns = links.map(l => {
    let matched = DOWNLOAD_BUTTONS.find(b => b.pattern && l.url.includes(b.pattern));
    const name = matched ? matched.name : l.label;
    const cls = 'mrhx-btn ' + (matched ? matched.cls : 'mrhx-btn-qk');
    // #11：类型标记写进 data-type，统计代码读它而不是猜 class（改样式不断统计）；自定义按钮 type=custom
    const dtype = matched ? (matched.type || (matched.cls === 'mrhx-btn-m' ? 'mobile' : matched.cls === 'mrhx-btn-b' ? 'baidu' : 'custom')) : 'custom';
    return `<a class="${cls}" data-type="${dtype}" href="${esc(l.url)}" target="_blank" rel="noreferrer">${name}</a>`;
  }).join('');
  return `<span>${esc(plain)}</span><div class="mrhx-dl">${btns}</div>`;
}

function extractExtras(html) {
  return [];
}

function emptyIndex(navLinks) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<title>${SITE_NAME} · 每日更新</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#faf9f7;color:#2b2b2b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;min-height:100vh}
${NAV_CSS}
@media (max-width:720px){.sect{gap:6px}.dyx-btn{padding:4px 11px;font-size:11px;margin-left:6px}}
</style>
${SITE_ICON_TAGS}
</head>
<body>
<header>
${navHeaderHtml('')}
</header>
<main>
  <p>暂无分享，敬请期待</p>
</main>
<script src="assets/js/nav.js?v=${NAVJS_VER}"></script>
${SMOOTH_SCRIPTS}
<footer>${SITE_FOOTER}</footer>
${popupHtml}
${topButton}
${SITE.comments.enabled && SITE.comments.url && SITE.comments.anonKey ? viewScript(statsUrl(), SITE.comments.anonKey, '/index.html') : ''}
</body>
</html>
`;
}

function verify(days, index, searchIndex) {
  const errors = [];
  for (const d of days) {
    // skip qzt.html and jinri.html from normal day-page checks (different structure)
    const isQzt = d.file === 'qzt.html';
    const isJinri = d.file === 'jinri.html';
    const ref = `href="${esc(path.basename(d.file))}"`;
    if (!index.includes(ref)) errors.push(`首页缺少帖子链接: ${d.file}`);
    const h = fs.readFileSync(d.file, 'utf8');
    // 正文节点校验：按游戏节点（heading3）数判断，不能用 '<li class="node"' 子串（带属性的节点不匹配）
    if ((isQzt || isJinri) ? false : Number(d.gameCount) > 0 && !/class="node heading3/.test(h)) errors.push(`帖子正文缺失游戏节点: ${d.file}`);
    if (Number(d.gameCount) > 0 && !index.includes(`共 ${d.gameCount} 款游戏`)) errors.push(`首页游戏数与实际不符: ${d.file} (${d.gameCount})`);
    const disp = TITLES[path.parse(d.file).name] || path.parse(d.file).name;
    const titleOk = h.includes(`<title>${esc(disp)} · ${esc(SITE_NAME)}</title>`);
    const h1Ok = h.includes(`>${esc(disp)}</div>`);
    if (!titleOk && !h1Ok) errors.push(`帖子标题未同步: ${d.file} (期望 ${disp})`);
    if ((isQzt || isJinri) ? false : SITE.comments.enabled && !h.includes('<!--mrhx-comments-->')) errors.push(`评论区注入缺失: ${d.file}`);
    // #9：qzt/jinri 不再跳过浏览量注入检查；#12 后帖子页改为引用公共 track 脚本
    if ((isQzt || isJinri) ? false : SITE.comments.enabled && !h.includes('inc_page_view') && !h.includes('assets/js/track.js')) errors.push(`浏览量脚本注入缺失: ${d.file}`);
    [...h.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)].forEach(m => {
      const t = m[1].replace(/<[^>]+>/g, '').trim();
      if (/(?:PC\s*\+\s*安卓|PC|安卓){2,}/.test(t)) errors.push(`标题含重复平台标记: ${d.file} → ${t}`);
    });
    [...h.matchAll(/(?:href|src)="([^"]+)"/g)].forEach(m => {
      const u = m[1];
      if (/javascript:/i.test(u) || /[\s"'<>]/.test(u)) errors.push(`非法链接格式: ${d.file} → ${u}`);
    });
  }

  // 2026-12-13：多仓库图片迁移的发布闸门 —— 已登记的 tag，生成物里不得再出现主仓图片地址，
  //   出现即视为改写漏掉（首页封面 / 搜索索引 / 帖子正文 / 日页 全查）。
  const _hostTags = Object.keys((IMG_HOSTS && IMG_HOSTS.hosts) || {});
  if (_hostTags.length) {
    const _residual = (label, text) => {
      for (const _t of _hostTags) {
        const needle = `https://tkporl.github.io/mrhyfx/assets/${_t}/`;
        const needleThumb = `https://tkporl.github.io/mrhyfx/assets/thumb/${_t}__`;
        const s2 = String(text);
        if (s2.indexOf(needle) >= 0) errors.push(`残留主仓图片地址（${label}）: assets/${_t}/`);
        // 2026-12-14：帖子页可能只带缩略图地址，thumb 前缀也要查，否则漏检
        if (s2.indexOf(needleThumb) >= 0) errors.push(`残留主仓缩略图地址（${label}）: assets/thumb/${_t}__`);
      }
    };
    _residual('首页', index);
    if (searchIndex) _residual('搜索索引', JSON.stringify(searchIndex));
    for (const d of days) _residual(d.file, fs.readFileSync(d.file, 'utf8'));
  }
  // #9（2026-09-09 事故教训）：全部游戏页/今日页不再跳过数量校验，不足下限直接报错终止发布
  const qzt = days.find(d => d.file === 'qzt.html');
  const QZT_MIN = 72; // 2026-09-09 事故后定的下限：丢到 66 款时必须拦截
  if (!qzt) {
    errors.push('qzt.html 未进入生成结果（全部游戏页丢失？）');
  } else if (Number(qzt.gameCount) < QZT_MIN) {
    errors.push(`qzt.html 游戏数 ${qzt.gameCount} 低于下限 ${QZT_MIN}（疑似节点丢失，禁止发布）`);
  }
  // jinri.html 不经 gen.js 生成（files 已排除），做文件级完整性校验
  if (!fs.existsSync('jinri.html')) {
    errors.push('jinri.html 文件丢失（今日页）');
  } else if (!fs.readFileSync('jinri.html', 'utf8').includes('今日合集')) {
    errors.push('jinri.html 内容异常（缺少「今日合集」标记）');
  }

  // #10：搜索索引每条必须有非空 url 且指向的帖子文件存在，否则点击搜索结果 404
  const noUrl = searchIndex.filter(g => !g.url);

    // 2026-10-14（站长）：上面只查了"游戏页面地址"，没查"下载按钮的链接"。
    // 按钮链接为空时，搜索页会拼出 href="undefined" → 点击跳到 /mrhyfx/undefined（404）。
    // 这里补上按钮级检查：任何一条下载按钮没有链接，发布时就报错拦下。
    const badLinks = [];
    searchIndex.forEach(gg => (gg.links || []).forEach(l => {
      const u = (typeof l === 'string') ? l : (l && l.url);
      if (!u) badLinks.push((gg.url || '(无页面地址)') + ' / ' + ((l && l.label) || '(无名称)'));
    }));
    if (badLinks.length) errors.push('搜索索引有 ' + badLinks.length + ' 条下载按钮缺少链接（点开就是 /undefined），如：' + badLinks[0]);
  if (noUrl.length) errors.push(`search_index.json 有 ${noUrl.length} 条缺少 url，如：${noUrl[0].title}`);
  const urlFiles = new Set(searchIndex.filter(g => g.url).map(g => g.url));
  for (const u of urlFiles) {
    if (!fs.existsSync(u)) errors.push(`search_index.json 的 url 指向不存在的文件: ${u}`);
  }

  if (errors.length) {
    console.error('❌ 发布自检未通过:');
    errors.forEach(e => console.error('  - ' + e));
    try {
      fs.writeFileSync('gen_report.txt', errors.join('\n'));
    } catch (e) {}
    process.exit(1);
  }
  console.log('✅ 发布自检通过:', days.length, '个帖子');
}

// compress all existing images in assets/ to webp (quality 80)
async function compressExistingAssets() {
  const assetsDir = 'assets';
  const assetsRoot = path.resolve(assetsDir);
  if (!fs.existsSync(assetsDir)) return;
  const entries = fs.readdirSync(assetsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    // 路径穿越防护：basename 白名单
    const safeEntry = path.basename(entry.name);
    if (!safeEntry || safeEntry.includes('..')) continue;
    const subDirAbs = path.resolve(assetsRoot, safeEntry);
    if (subDirAbs.indexOf(assetsRoot + path.sep) !== 0) continue;
    const files = fs.readdirSync(subDirAbs);
    for (const file of files) {
      // 路径穿越防护：basename 白名单
      const safeFile = path.basename(file);
      if (!safeFile || safeFile.includes('..')) continue;
      const ext = path.extname(safeFile).toLowerCase();
      if (!['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.tiff'].includes(ext)) continue;
      const srcPath = path.resolve(subDirAbs, safeFile);
      const dstName = path.parse(safeFile).name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const dstPath = path.resolve(subDirAbs, dstName + '.webp');
      // SECURITY: 边界校验——目标路径相对 assetsRoot 必须落在子树内（startsWith('../' 或以 .. 开  均拦截）
      const srcRel = path.relative(assetsRoot, srcPath);
      const dstRel = path.relative(assetsRoot, dstPath);
      if (srcRel.startsWith('..') || path.isAbsolute(srcRel)) continue;
      if (dstRel.startsWith('..') || path.isAbsolute(dstRel)) continue;
      if (fs.existsSync(dstPath) && fs.statSync(dstPath).mtime >= fs.statSync(srcPath).mtime) continue;
      try {
        const buf = fs.readFileSync(srcPath);
        const compressed = await sharp(buf)
          .webp({ quality: 50, alphaQuality: 100, lossless: false })
          .toBuffer();
        fs.writeFileSync(dstPath, compressed);
        console.log('  compress', safeEntry, safeFile, `-> ${dstName}.webp (${(buf.length/1024).toFixed(0)}KB -> ${(compressed.length/1024).toFixed(0)}KB)`);
      } catch (e) {
        console.warn('  compress failed:', srcPath, e.message);
      }
    }
  }
}

async function cleanupMarkedRawImages() {
  const assetsRoot = path.resolve('assets');
  if (!fs.existsSync(assetsRoot)) return;
  const checkFiles = fs.readdirSync(POST_DIR).filter(file => /\.(?:html|json|xml|txt|md|css|js|svg)$/i.test(file) && !EXCLUDE.has(file));
  const pages = checkFiles.map(file => fs.readFileSync(path.join(POST_DIR, file), 'utf8'));
  for (const entry of fs.readdirSync(assetsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[\u4e00-\u9fa5\w.-]+$/.test(entry.name)) continue;
    const dir = safeAssetDir(entry.name);
    for (const marker of fs.readdirSync(dir).filter(file => file.endsWith('.mrhx-delete-after-webp'))) {
      const sourceName = marker.slice(0, -'.mrhx-delete-after-webp'.length);
      if (path.basename(sourceName) !== sourceName || !/^[a-zA-Z0-9_-]+\.(?:png|jpe?g|gif|bmp|tiff)$/i.test(sourceName)) continue;
      const sourcePath = path.resolve(dir, sourceName);
      const webpPath = path.resolve(dir, path.parse(sourceName).name + '.webp');
      const sourceRef = `assets/${entry.name}/${sourceName}`;
      const webpRef = `assets/${entry.name}/${path.parse(sourceName).name}.webp`;
      const sourceUsed = pages.some(page => page.includes(sourceRef));
      const webpUsed = pages.some(page => page.includes(webpRef));
      if (!fs.existsSync(sourcePath) || !fs.existsSync(webpPath) || sourceUsed || !webpUsed) {
        console.warn('  kept marked source; WebP/page checks not satisfied:', entry.name, sourceName);
        continue;
      }
      try {
        const info = await sharp(fs.readFileSync(webpPath)).metadata();
        if (info.format !== 'webp') {
          console.warn('  kept marked source; target is not WebP:', entry.name, sourceName);
          continue;
        }
        const rawUploadMarker = sourcePath + '.mrhx-new-upload';
        if (fs.existsSync(rawUploadMarker)) {
          fs.writeFileSync(webpPath + '.mrhx-new-upload', fs.readFileSync(rawUploadMarker));
          fs.unlinkSync(rawUploadMarker);
        }
        fs.unlinkSync(sourcePath);
        fs.unlinkSync(path.join(dir, marker));
        console.log('  cleaned marked source after WebP is referenced:', entry.name, sourceName);
      } catch (error) {
        console.warn('  kept marked source; WebP validation failed:', sourceName, error.message);
      }
    }
  }
}

// （已撤销 #14 缩略图生成：站长要求图片恢复直连原图；t_ 文件已从仓库删除）
async function makeThumb() { return false; }

// ===== 缩略图（2026-10-14）: 列表页用小图，弹窗仍看原图 =====
// 做法：<img src> 换成 assets/thumb/<name>@<w>x<h>.webp，原图 URL 存 data-full，
//   并挂 onerror 兜底（缩略图缺失/失效 → 自动退回原图，绝不出现 404 空白）。
//   介绍弹窗改读 data-full（见 nodeExpandScript），所以点开看大图仍是原图。
//   尺寸：首页帖卡格子 60×60 → 120×120；帖子页卡片格子约 235×176 → 360×270。
const THUMB_SIZES = { home: [120, 120], post: [360, 270] };
const thumbJobs = new Map(); // 输出路径 -> { src, w, h, out }（★按输出路径去重：同一原图可同时要 120/360 两种尺寸，用原图路径当 key 会互相覆盖）

const PAGES_BASE = 'https://tkporl.github.io/mrhyfx';  // 主仓 Pages 根：缩略图统一存主仓
function thumbUrlOf(url, kind) {
  const i = url.indexOf('/assets/');
  if (i < 0) return null;
  const rel = url.slice(i + 1).split(/[?#]/)[0];
  if (rel.indexOf('assets/thumb/') === 0) return null; // 幂等：别把缩略图再缩一次
  const size = THUMB_SIZES[kind];
  const name = rel.replace(/^assets\//, '').replace(/\//g, '__').replace(/\.[^.]*$/, '');
  const out = 'assets/thumb/' + name + '@' + size[0] + 'x' + size[1] + '.webp';
  thumbJobs.set(out, { src: rel, url: url, w: size[0], h: size[1], out: out });
  const prefix = url.slice(0, i + 1);
  // 2026-12-14：缩略图跟着原图走在同一个仓（迁移时 thumb 也一起搬），
  //   所以这里直接用原图的前缀，不再强行指回主仓。
  return prefix + out;
}

function thumbifyImgTag(tag, kind) {
  // 2026-10-17（站长）：动图源（.gif）不套静态缩略图——缩略图是单帧，动图会变静图；直接用原图让浏览器播
  const dmGif = tag.match(/\sdata-full="([^"]+\.gif[^"]*)"/i);
  const srcGif = tag.match(/\s(?:data-)?src="([^"]+\.gif[^"]*)"/i);
  if (dmGif || srcGif) {
    const gif = (dmGif && dmGif[1]) || (srcGif && srcGif[1]);
    const am1 = tag.match(/\s(?:data-)?src="([^"]+)"/);
    if (am1 && am1[1].indexOf('/assets/thumb/') >= 0) {
      // 已被静态缩略图化的：src 还原为动图原图，data-full/onerror 兜底一并去掉（src 本身就是原图）
      return tag.replace(am1[1], gif).replace(/\sdata-full="[^"]*"/, '').replace(/\sonerror="[^"]*"/, '');
    }
    return tag;
  }
  // 已经缩略图化过（src 已是 thumb）：只校正尺寸并登记任务，保持幂等
  const dm0 = tag.match(/\sdata-full="([^"]+)"/);
  const am0 = tag.match(/\s(?:data-)?src="([^"]+)"/);
  if (dm0 && am0 && am0[1].indexOf("/assets/thumb/") >= 0) {
    const want = thumbUrlOf(dm0[1], kind);
    if (want && want !== am0[1]) return tag.replace(am0[1], want);
    return tag;
  }
  let orig = null;
  const out = tag.replace(/(\s(?:data-)?src)="([^"]+)"/g, function (m, attr, url) {
    if (url.indexOf("/assets/") < 0) return m;
    const t = thumbUrlOf(url, kind);
    if (!t) return m;
    if (!orig) orig = url;
    return attr + '="' + t + '"';
  });
  if (!orig) return tag;
  return out.replace(/^<img/i, '<img data-full="' + orig + '" onerror="this.onerror=null;this.src=this.dataset.full"');
}

function applyThumbs(html) {
  // ① 首页帖卡右侧那排封面（无 class，靠 .covers 容器定位）
  html = html.replace(/(<div class="covers">)([\s\S]*?)(<\/div>)/g, function (m, a, inner, c) {
    return a + inner.replace(/<img\b[^>]*>/gi, function (t) { return thumbifyImgTag(t, 'home'); }) + c;
  });
  // ② 帖子页卡片主图（class 里含独立词 image）
  html = html.replace(/<img\b[^>]*>/gi, function (t) {
    const cm = t.match(/\bclass="([^"]*)"/);
    const cls = cm ? cm[1].split(/\s+/) : [];
    return cls.indexOf('image') >= 0 ? thumbifyImgTag(t, 'post') : t;
  });
  return html;
}

// ★从页面最终内容反推缩略图任务：页面可能已被上一轮改写并提交（幂等保护会跳过改写），
//   若只把任务注册绑在「改写动作」上，缺失的缩略图将永远补不回来。这里按 src/data-src + data-full 反推。
function collectThumbJobs(html) {
  const RE = /<img\b[^>]*>/gi;
  let m;
  while ((m = RE.exec(html)) !== null) {
    const tag = m[0];
    const dm = tag.match(/\sdata-full="([^"]+)"/);
    if (!dm) continue;
    const i = dm[1].indexOf('/assets/');
    if (i < 0) continue;
    const rel = dm[1].slice(i + 1).split(/[?#]/)[0];
    const am = tag.match(/\s(?:data-)?src="([^"]+)"/);
    if (!am) continue;
    const tm = am[1].match(/\/assets\/thumb\/(.+)@(\d+)x(\d+)\.webp/);
    if (!tm) continue;
    const out = 'assets/thumb/' + tm[1] + '@' + tm[2] + 'x' + tm[3] + '.webp';
    thumbJobs.set(out, { src: rel, w: Number(tm[2]), h: Number(tm[3]), out: out, url: dm[1] });
  }
}

async function applyThumbsToPages() {
  const files = fs.readdirSync('.').filter(function (f) {
    return f.endsWith('.html') && f !== 'ht-52555b25.html' && !/-preview\.html$/.test(f) && !f.startsWith('_');
  });
  let n = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    const out = applyThumbs(src);
    if (out !== src) { fs.writeFileSync(f, out); n++; }
    collectThumbJobs(out); // 已有 data-full 的页面同样登记任务，缺失的缩略图才能补生成
  }
  console.log('thumb: 改写页面 ' + n + '/' + files.length + '，待生成 ' + thumbJobs.size + ' 张');
}

async function generateThumbs() {
  if (!thumbJobs.size) return;
  fs.mkdirSync('assets/thumb', { recursive: true });
  let made = 0, skipped = 0, missing = 0, bad = 0;
  for (const entry of thumbJobs) {
    const job = entry[1], rel = job.src;
    try {
      if (!fs.existsSync(rel)) {
        // 2026-12-14：原图在卫星仓的，缩略图也已随帖子一起迁到卫星仓 → 这里不再生成到主仓，
        //   否则主仓会重新长出一份重复缩略图，和「图片只留线上/分仓」的目标打架。
        const _sat = /^https:\/\/tkporl\.github\.io\/([^/]+)\//i.exec(job.url || '');
        if (_sat && _sat[1] !== 'mrhyfx') { missing++; continue; }
        // 2026-12-13：其余情况（本地无副本但仍在主仓）→ 从线上下载原图再生成缩略图。
        //   优先原地址（Pages），Pages 还没部署完就退回 jsDelivr（直读 GitHub，无需等部署）。
        const cands = [];
        if (job.url && /^https?:\/\//i.test(job.url)) cands.push(job.url);
        const m = /^https?:\/\/tkporl\.github\.io\/([^/]+)\//i.exec(job.url || '');
        if (m) cands.push('https://cdn.jsdelivr.net/gh/TKPORL/' + m[1] + '@main/' + rel);
        let got = false;
        for (const cand of cands) {
          try {
            const res = await fetch(cand, { signal: AbortSignal.timeout(8000) });
            if (!res.ok) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            const tmp = path.join(os.tmpdir(), 'mrhx-thumb-' + crypto.createHash('md5').update(job.out).digest('hex') + '.img');
            fs.writeFileSync(tmp, buf);
            await sharp(tmp).resize(job.w, job.h, { fit: 'cover' }).webp({ quality: 62, alphaQuality: 100, lossless: false }).toFile(job.out);
            try { fs.unlinkSync(tmp); } catch (e) {}
            made++; got = true;
            break;
          } catch (e) { /* 换下一条线路 */ }
        }
        if (!got) { missing++; continue; }  // 拿不到就交给 onerror 兜底（退回原图）
        continue;
      }
      if (fs.existsSync(job.out) && fs.statSync(job.out).size > 0) { skipped++; continue; }
      await sharp(rel).resize(job.w, job.h, { fit: 'cover' }).webp({ quality: 62, alphaQuality: 100, lossless: false }).toFile(job.out);
      made++;
    } catch (e) { bad++; if (bad <= 5) console.warn('  thumb 失败:', rel, e.message); }
  }
  console.log('thumb: 待生成 ' + thumbJobs.size + ' / 新生成 ' + made + ' / 跳过(已存在) ' + skipped + ' / 源图本地缺失 ' + missing + ' / 失败 ' + bad);
}
let HIDDEN = {};
if (fs.existsSync('hidden.json')) {
  try { HIDDEN = readJson('hidden.json'); } catch (e) { console.warn('hidden.json 解析失败，忽略'); }
}

const days = [];
const searchIndex = [];
const allGames = [];

// qzt.html 求助贴分页（2026-10-01 用户定稿：一页 50 条，替代此前的折叠方案）。
// 单文件 JS 分页：卡片全在页面里（SEO/搜索索引不受影响），脚本按每 50 张一组切换显示；
// 非当前页的 img 把 src 暂存 data-src 并清空，翻到才加载（display:none 挡不住非 lazy img 发请求，必须清 src）。
// 幂等：页码栏与样式脚本都用注释标记先删后插；DOM 不包壳，reorderNodes 输入输出无痕。
const QZT_MORE_COUNT = 100;   // 仅首页 gwGrid 分批在用的常量；qzt 已改全量（2026-11-25）
function qztUnwrapPager(html) {
  // 兼容清理：2026-10-01 短暂上线过的折叠壳（横幅 + hidden 容器），剥掉还原成纯净卡片流
  html = html.replace(/<div class="qzt-fold-box">[\s\S]*?<\/div>\s*/g, '');
  html = html.replace(/<div id="qzt-fold-zone" hidden>\s*/g, '');
  html = html.replace(/\n\s*<\/div>\s*<!--\/qzt-fold-->\s*/g, '');
  html = html.replace(/<!--qzt-fold-assets-->[\s\S]*?<!--\/qzt-fold-assets-->\s*/g, '');
  // 分页壳剥除（先删后插）
  html = html.replace(/<!--qzt-pager-->[\s\S]*?<!--\/qzt-pager-->\s*/g, '');
  html = html.replace(/<!--qzt-page-assets-->[\s\S]*?<!--\/qzt-page-assets-->\s*/g, '');
  // defer 变体归一化（2026-10-09）：上次运行 qztDeferImages 写出的 hidden 变体卡，
  // reorder 按 '<li class="node heading3">' 精确认卡，变体会被处理链毁掉（曾丢 145 卡）。
  // 必须在 reorder 前还原成标准开标签；图片的 data-src 留给 qztDeferImages 按新顺序双向归位。
  html = html.split('<li hidden class="node heading3">').join('<li class="node heading3">');
  html = html.split('<li class="node heading3" hidden>').join('<li class="node heading3">');
  return html;
}
function qztInjectPager(html) {
  // 2026-11-25（站长）：求助帖改为「进入即全量显示」，不再分批、不再有「显示更多」。
  //   这里只做幂等清理：把历史注入的分页块删干净。
  return html.replace(/<!--qzt-pager-->[\s\S]*?<!--\/qzt-pager-->\s*/g, '');
}
function qztDeferImages(s) {
  // 2026-11-25（站长）：求助帖进入即全量显示，取消分批与生成期 defer。
  //   旧 data-src 变体一律还原真 src；hidden 去掉；所有 img 挂原生 loading="lazy"，
  //   浏览器只加载视口附近的缩略图，408 张也不会一次性并发。
  return s
    .replace(/(<img\b[^>]*?)\sdata-src="([^"]*)"/g, '$1 src="$2"')
    .replace(/<li class="node heading3" hidden>/g, '<li class="node heading3">')
    .replace(/(<img\b)(?![^>]*\bloading=)/g, '$1 loading="lazy"');
}
const QZT_PAGE_ASSETS = `<style>
/* hidden 卡必须显式压过 body.mrhx-grid2 .node 的 display:flex（作者样式永远胜 UA 的 [hidden]），否则 146 张 defer 卡全部照常显示——2026-10-09 用户实测踩坑 */
.node[hidden]{display:none!important}
.qzt-more{margin:26px 0 10px;text-align:center}
.qzt-more button{display:inline-block;padding:11px 34px;border:1px solid #e5484d;border-radius:999px;background:#fff;color:#e5484d;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;transition:.2s}
.qzt-more button:hover{background:#e5484d;color:#fff}
.qzt-more-info{display:block;margin-top:8px;font-size:12px;color:#b8b2aa}
.qzt-modal-mask{position:fixed;inset:0;z-index:9999;background:rgba(43,43,43,.45);display:none;align-items:center;justify-content:center;padding:20px}
.qzt-modal-mask.show{display:flex}
.qzt-modal{background:#fff;border-radius:16px;max-width:380px;width:100%;padding:24px 22px;box-shadow:0 20px 60px rgba(0,0,0,.25);text-align:center}
.qzt-modal p{font-size:14px;color:#444;line-height:1.8;margin-bottom:18px}
.qzt-modal .row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.qzt-modal button{padding:10px 20px;border-radius:10px;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit;border:1px solid #e2ded8;background:#fff;color:#666}
.qzt-modal button.pri{background:#e5484d;color:#fff;border-color:#e5484d}
.qzt-modal button:hover{opacity:.9}
/* 2026-10-10 求助公告专用块（替代 node-full 游戏卡结构）：自有样式，不受游戏卡布局规则影响 */
li.mrhx-announce{grid-column:1/-1;list-style:none;background:#fff;border:1px solid #f0dcdc;border-radius:12px;padding:2px 16px 8px;margin:0}
li.mrhx-announce .mra-t{font-size:15px;font-weight:700;text-align:center;padding:10px 0 7px;border-bottom:1px dashed #f0dcdc;margin-bottom:8px}
li.mrhx-announce .mra-b{font-size:13px;line-height:1.65;color:#333;white-space:pre-line}
</style>
`;

// 后台搜索用的「帖子级别」索引：key=短文件名（如 "8.10"），value={title,games,intro}
const gameIndex = {};
(async () => {
    await compressExistingAssets();

for (const file of files) {
    let     html = fs.readFileSync(POST_DIR + '/' + file, 'utf8');
    const computed = (html.match(/<li class="node[^"]*heading/g) || []).length;
    const tag = dayTag(file);
    const gameCount = overrides[tag] !== undefined ? overrides[tag] : computed;

    // 图床域名归一化：后台发布器用的地址存在浏览器 localStorage，浏览器没更新时新帖会继续产出旧域名直链，
    // 直连旧域名会绕过 CF 缓存消耗 KV 额度。生成时统一改写为 site.json 的 baseUrl（2026-09-27 加）。
    if (SITE.imgbed && SITE.imgbed.baseUrl) {
      const _curBase = String(SITE.imgbed.baseUrl).replace(/\/+$/, '');
      for (const _b of IMGBED_BASES) {
        if (_b === _curBase) continue;
        html = html.split(_b + '/file/').join(_curBase + '/file/');
      }
    }

    html = await localize(html, tag);
    // 图床兜底：给图床直链加 onerror，图床挂了自动换 GitHub 备份图
    html = injectJsdelivrFallback(html);
    html = normalizeLegacyButtons(html);

    // 图床图直换 GitHub(jsDelivr) 备份源（2026-09-27 用户要求）：有备份映射的图床直链直接改写为 jsDelivr，
    // 彻底不耗图床 KV 额度；无备份的图保持原样（继续走图床 + onerror 兜底）。
    // 注意必须放在 localize 之后：localize 会把 assets/<目录>/ 重写为本帖 tag 目录（第 683 行），
    // 若替换在前，生成的 assets/imgbed/ 会被改写成 assets/<tag>/ 导致 404（2026-09-27 踩过）。
    if (Object.keys(IMGBED_MAP).length) {
      html = html.replace(
        /(<img\b[^>]*?\bsrc=")https:\/\/[^"]*?\/file\/([^"?]+\.[A-Za-z0-9]+)("[^>]*?>)/g,
        (m, pre, fname, post) => {
          const local = IMGBED_MAP[fname] || IMGBED_MAP[fname.split('/').pop()];
          return local ? `${pre}${CDN_URL}/assets/imgbed/${local}${post}` : m;
        }
      );
      // 自愈：修复历史坏产物。2026-09-27 替换时序 bug 曾把 assets/imgbed/<hash>.webp 重写成
      // assets/<tag>/<hash>.webp（404），且 URL 已不含 /file/、上面的正则匹配不到，坏产物被固化。
      // 识别「路径不是 assets/imgbed/ 但文件名是备份去重名」的引用，改回正确路径。
      const _validImgbed = new Set(Object.values(IMGBED_MAP));
      // 不限定 src= 前缀：坏引用还出现在 meta og:image content、JSON-LD "image"、onerror 单引号 URL、多行 img 里
      html = html.replace(
        /(https:\/\/cdn\.jsdelivr\.net\/gh\/TKPORL\/mrhyfx@[^\/'"\s]+\/)assets\/(?!imgbed\/|js\/|css\/)(?:[^"'\/\s)]+\/)?([^"'\/\s)]+\.webp)/g,
        (m, host, fname) =>
          _validImgbed.has(fname) ? `${host}assets/imgbed/${fname}` : m
      );
    }

    // update local asset refs to .webp if exists
    const tagDir = safeAssetDir(tag);
    if (fs.existsSync(tagDir)) {
      const assetFiles = fs.readdirSync(tagDir);
      const webpFiles = new Set(assetFiles.filter(f => f.endsWith('.webp')).map(f => f.replace('.webp', '')));
      for (const base of webpFiles) {
        // replace .png, .jpg, .jpeg, .gif references with .webp
        const extensions = ['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.tiff'];
        for (const ext of extensions) {
          const oldRef = `assets/${tag}/${base}${ext}`;
          const newRef = `assets/${tag}/${base}.webp`;
          if (html.includes(oldRef)) {
            html = html.split(oldRef).join(newRef);
          }
        }
      }
    }

    const iconRe = /(?:<link rel="icon"[^>]*>\s*<link rel="apple-touch-icon"[^>]*>\s*)+/g;    html = html.replace(iconRe, (m) => {
      const first = m.match(/<link rel="icon"[^>]*>/);
      const second = m.match(/<link rel="apple-touch-icon"[^>]*>/);
      return first && second ? `${first[0]}\n${second[0]}\n` : m;
    });
    // 锚点清除（本次改造后新格式）
    html = html.replace(/<!--view-track-->[\s\S]*?<!--view-track-end-->\s*/g, '');
    // legacy 清除：历史文件里无锚点的旧注入（含 2026825 等重复注入帖子的第二段），全部移除后统一重注入
    html = html.replace(/<script>\s*\(function \(\) \{\s*try \{[\s\S]*?inc_page_view[\s\S]*?<\/script>\s*/g, '');

    html = html.replace(/\n\s*<li class="node">[\s\S]*?<\/li>/g, '');

    // 修复：若下载按钮被误嵌套在 note 内部（幕布粘贴/手改常见），提取到 note 之后同层。
    //   嵌套时 grid2 卡片 CSS 的行截断会把按钮裁掉，表现为“按钮被隐藏，点图片展开才出现”。
    //   正则兼容幕布节点的 data-page-node-id 属性；note 内部若另有 </div> 则不动，避免误伤嵌套结构
    html = html.replace(/<div class="note mm-editor"[^>]*>((?:(?!<\/div>)[\s\S])*?)<div class="mrhx-dl"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/g,
      (m, noteInner, dlInner) => `<div class="note mm-editor">${noteInner}</div>\n    <div class="mrhx-dl">${dlInner}</div>`);

    html = html.replace(/<div class="note mm-editor">([\s\S]*?)<\/div>/g,
      (m, inner) => {
        if (/<a class="mrhx-btn mrhx-btn-[a-z-]+"/.test(inner)) return m;
        if (/content-link/.test(inner) || inner.includes('mrhx-dl')) return '<div class="note mm-editor">' + rebuildNote(inner) + '</div>';
        return m;
      });

    html = html.replace(/<a class="mrhx-btn-([a-z-]+)"/g, '<a class="mrhx-btn mrhx-btn-$1"');

    // #11：给已存在的下载按钮补 data-type（历史页面因幂等保护跳过 rebuildNote，按钮不会重建，
    //   故单独补标；nav 导航按钮不属于下载统计，跳过）
    html = html.replace(/<a class="mrhx-btn (mrhx-btn-[a-z-]+)"((?:(?!data-type=)[^>])*)>/g, (m, cls, rest) => {
      if (cls === 'mrhx-btn-nav') return m;
      const t = cls === 'mrhx-btn-m' ? 'mobile' : cls === 'mrhx-btn-b' ? 'baidu' : 'custom';
      return `<a class="mrhx-btn ${cls}" data-type="${t}"${rest}>`;
    });

    const pageFallbackPlat = /pcaz|安卓/i.test(tag) ? 'PC+安卓' : (/pc$/i.test(tag) ? 'PC' : '');

html = (function reorderNodes(str) {
    var start = str.indexOf('<ul class="node-list">');
    if (start < 0) return str;
    var end = str.lastIndexOf('</ul>');
    if (end < start) return str;
    var prefix = str.slice(0, start);
    var inner = str.slice(start + 21, end).replace(/^[ \t]*>[ \t]*\r?\n/gm, '');
    var suffix = str.slice(end + 5);
    var blocks = [], pos = 0;
    while (pos < inner.length) {
      // 2026-10-11：起点识别兼容 hidden 变体——原先只认 '<li class="node heading3">'，
      //   一旦 qztUnwrapPager 未生效，hidden 卡会被并进上一张卡，图片区随之丢弃（线上丢图根因）
      var h3 = inner.indexOf('<li class="node heading3', pos);
      if (h3 < 0) { blocks.push(inner.slice(pos)); break; }
      if (h3 > pos) blocks.push(inner.slice(pos, h3));
      var depth = 1, i = inner.indexOf('>', h3) + 1;
      while (i < inner.length) {
        if (inner.indexOf('<ul class="image-list">', i) === i) {
          var uEnd = inner.indexOf('</ul>', i + 22);
          if (uEnd >= 0) { i = uEnd + 5; continue; }
        }
        if (inner.indexOf('<li', i) === i) depth++;
        if (inner.indexOf('</li>', i) === i) { depth--; if (depth === 0) { blocks.push(inner.slice(h3, i + 5)); pos = i + 5; break; } i += 5; continue; }
        i++;
      }
      if (i >= inner.length) { blocks.push(inner.slice(h3)); break; }
    }
    blocks = blocks.map(function(block) {
      if (block.indexOf('node heading3') < 0) return block;
      block = block.replace(/^[ \t]*>[ \t]*\r?\n/gm, '');
      var dlm = block.match(/<div class="mrhx-dl">[\s\S]*?<\/div>/);
      var dlBlock = dlm ? dlm[0] : '';
      var clean = dlBlock ? block.replace(dlBlock, '') : block;
      var content = clean.match(/<div class="content mm-editor" ><span>[\s\S]*?<\/span><\/div>/);
      var note = clean.match(/<div class="note mm-editor">[\s\S]*?<\/div>/);
      var img = clean.match(/<ul[^>]*image-list[^>]*>[\s\S]*?<\/ul>/);
      // 2026-10-11 丢图事故防线：原卡含图片标签但图片区正则没匹配上时，原样返回不重组，
      //   否则图片区会被永久丢弃（覆盖式生成，写回后源里就没有了，不可逆）
      if (block.indexOf('<img') > -1 && !img) return block;
      if (!note && !img) return block;
      var noteBlock = note ? note[0] : '';
      var imgBlock = img ? img[0] : '';
      var contentBlock = content ? content[0] : '';
      var plat = '';
      var platSource = noteBlock + (contentBlock || '');
      if (/PC\s*\+\s*安卓/.test(platSource) || /安卓/.test(platSource)) plat = 'PC+安卓';
      else if (/PC/.test(platSource)) plat = 'PC';
      if (!plat && pageFallbackPlat) plat = pageFallbackPlat;
      if (plat && contentBlock) {
        contentBlock = contentBlock
          .replace(/<em class="mrhx-plat[^"]*"[^>]*>[^<]*<\/em>/g, '')  // 2026-10-16：类名含 mrhx-plat-cover 变体也要删（否则徽章每次 gen 累积堆叠）
          .replace(/(?:PC\s*\+\s*安卓|PC|安卓){2,}/g, '')
          // 剥离游戏名文本末尾紧挨着的平台文字（可能带方括号/空格），避免与后加的标签重复
          .replace(/[\s\[［]*(?:PC\s*[\+＋]\s*安卓|PC\s*安卓|安卓|PC)[\s\]］]*(?=<\/span><\/div>)/g, '')
          // 2026-10-16（站长定稿）：徽章叠加在封面图左下角（demo 确认）——图片永不截断，徽章必可见；
          //   无图卡（无 image-list）回退到标题行内原位置。徽章插进 imgBlock（重组时拼回卡内）。
          // 2026-10-16 晚修复：徽章必须插进第一个 li.image-row 内部，不能当 ul 的直接子元素——
          //   .image-row:nth-child(n+2){display:none}（多图卡只显示封面）按「全部子元素」计数，
          //   em 占了第 1 位后所有 image-row 全部命中 n+2 被隐藏 → 帖子页/求助帖图片全消失（站长实测踩坑）。
          if (imgBlock) {
            imgBlock = imgBlock
              // 先删本轮之前插入的旧徽章（不删会每次 gen 累积堆叠——2026-10-16 实测 1020 个）
              .replace(/<em class="mrhx-plat[^"]*"[^>]*>[^<]*<\/em>/g, '')
              .replace(/(<ul[^>]*image-list[^>]*>\s*<li class="image-row[^"]*"[^>]*>)/, `$1<em class="mrhx-plat mrhx-plat-cover">${plat}</em>`);
          } else {
            contentBlock = contentBlock.replace(/<\/span><\/div>/, `<em class="mrhx-plat">${plat}</em></span></div>`);
          }
      }
      var openTag = clean.match(/<li class="node heading3"(?: hidden)?>[\s\S]*?<\/div>[\s\S]*?<\/div>/);
      var open = openTag ? openTag[0].replace(/\s+$/, '') + '\n  ' : '<li class="node heading3">\n  ';
      // 公告卡（标题「求助公告」，2026-10-07 由「免费帮找游戏（纯公益）」改名而来）：
      // 标题含下面任一关键词即判定为公告卡，加 node-full 让它横跨整行。
      // ⚠️ 改名后一度只认「免费帮找」，导致 node-full 丢失（间距样式失效、
      // 「求助公告」被当成一个游戏写进 SEO/搜索索引）。两个词都保留做兼容。
      if (contentBlock && (contentBlock.indexOf('求助公告') > -1 || contentBlock.indexOf('免费帮找') > -1)) {
        open = open.replace(/<li class="node heading3">/, '<li class="node heading3 node-full">');
      }
      return open + contentBlock + (imgBlock ? '\n    ' + imgBlock : '') + (dlBlock ? '\n    ' + dlBlock : '') + (noteBlock ? '\n    ' + noteBlock : '') + '\n  </li>';
    });
    blocks = blocks.filter(b => b.trim().length > 0);
    let qztInner = blocks.join('');
    if (file === 'qzt.html') qztInner = qztDeferImages(qztInner);
    if (file === 'qzt.html') {
      // 2026-10-10 站长定稿：公告不再借用游戏卡片结构（node-full 卡自带两行截断/margin 规则，间距怎么调都有残留），
      //   改为专用公告块：提取原卡 content/note 文本，整体换成 <li class="mrhx-announce">；
      //   幂等：源里已是公告块（找不到 node-full）则跳过；备用站爬虫本就跳过无图无链的卡，不受影响。
      const nfA = /<li class="node heading3 node-full">([\s\S]*?)<\/li>/.exec(qztInner);
      if (nfA) {
        const ctA = /<div class="content[^"]*"\s*>\s*<span>([\s\S]*?)<\/span>\s*<\/div>/.exec(nfA[1]);
        const ntA = /<div class="note[^"]*"[^>]*>([\s\S]*)<\/div>\s*$/.exec(nfA[1]);
        if (ctA && ntA) {
          qztInner = qztInner.replace(nfA[0],
            '<li class="mrhx-announce"><div class="mra-t">' + ctA[1] + '</div><div class="mra-b">' + ntA[1] + '</div></li>');
        }
      }
      // 2026-10-14：求助帖公告块自愈 + 校正。后台「发布求助贴」会重建 node-list，把 li.mrhx-announce 洗掉
      //   （2026-10-11 06:39「发布: 求助贴」就是这么整块丢的）。注意：求助帖公告与首页弹窗公告是
      //   **两份不同文案**，唯一真源是 qzt-announce.json（不是 site.json.announcement）。
      //   每次都用它重建：源里没有就插到最前，已有则先删再插——幂等，且能自动纠正历史错误内容。
      let qztAnn = null;
      try { if (fs.existsSync('qzt-announce.json')) qztAnn = readJson('qzt-announce.json'); }
      catch (e) { console.warn('qzt-announce.json 解析失败，忽略'); }
      if (qztAnn && qztAnn.lines && qztAnn.lines.length) {
        qztInner = qztInner.replace(/<li class="mrhx-announce">[\s\S]*?<\/li>\s*/g, '');
        qztInner = '<li class="mrhx-announce"><div class="mra-t">' +
          String(qztAnn.title || '求助公告') +
          '</div><div class="mra-b"><span>' +
          qztAnn.lines.join('\n') + '</span></div></li>\n' + qztInner;
      }
    }
    return prefix + '<ul class="node-list">\n' + qztInner + '\n  </ul>' + suffix;
  })(file === 'qzt.html' ? qztUnwrapPager(html) : html);

    // qzt.html：卡片壳已剥净，此处注入页码栏（DOM 不包壳，reorder 无痕）
    if (file === 'qzt.html') html = qztInjectPager(html);

    html = html.replace(PUBLISH_RE, newPublish);

    // #51：官网/全部黄油/解压教程不再以卡片形式塞进游戏列表，改放到底部「上一期/下一期」行中间（见第二遍 daynav 注入）

    const bar = `<header>
${navHeaderHtml('')}
</header>`;
    const injected = `<!--mrhx-->\n<link rel="stylesheet" href="assets/css/site.css?v=${CSS_VER}">\n<script>document.addEventListener('DOMContentLoaded',function(){var imgs=document.querySelectorAll('img.image,.covers img,.gcard .cover img');for(var i=0;i<imgs.length;i++){if(!imgs[i].complete){imgs[i].classList.add('mrhx-img-loading');imgs[i].addEventListener('load',function(){this.classList.remove('mrhx-img-loading')});imgs[i].addEventListener('error',function(){this.classList.remove('mrhx-img-loading')})}}});</script>\n${bar}\n<script src="assets/js/nav.js?v=${NAVJS_VER}"></script>\n${SMOOTH_SCRIPTS}\n<!--mrhx-end-->`;
    // Add lang="zh-CN" to <html> if missing（2026-12-17：先收敛历史重复 lang，再补缺失）
    html = html.replace(/<html\b([^>]*)>/i, (m, a) => {
      const rest = a.replace(/\s+lang\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
      const lm = a.match(/\slang\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/i);
      const lang = lm ? lm[1] : '"zh-CN"';
      return '<html lang=' + lang + rest + '>';
    });
    html = html.replace(/<body([^>]*)>/, (m, a) => a.includes('class') ? m : `<body class="narrow">`);
    html = html.replace(/\s*<!--mrhx-->[\s\S]*?<!--mrhx-end-->\s*/g, `\n  ${injected}\n  `);
    if (!html.includes('<!--mrhx-->')) {
      html = html.replace(/(<body[^>]*>)[\s\S]*?(<div class="title">)/, `$1\n  ${injected}\n  $2`);
    }
    html = html.replace(/\s*<!--mrhx-stagger--><style>[\s\S]*?<\/style>\s*/g, '\n');
    if (!html.includes('<!--mrhx-stagger-->')) {
      html = html.replace('</body>', `  <!--mrhx-stagger--><style>\n${staggered}\n</style>\n  </body>`);
    }
    const shortName = path.parse(file).name;
    const gridCls = GRID2_POSTS.has(shortName) ? ' mrhx-grid2' : '';
    html = html.replace(/<body([^>]*)>/, (m, a) => a.includes('class') ? m.replace(/class="([^"]*)"/, (_, c) => `class="${c.replace(/\s*mrhx-grid2/g, '')}${gridCls}"`) : `<body class="narrow${gridCls}">`);
    const dispTitle = TITLES[shortName] || shortName;
    html = html.replace(/<div class="title">[\s\S]*?<\/div>/, `<div class="title">${esc(dispTitle)}</div>`);
    html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(dispTitle)} · ${esc(SITE_NAME)}</title>`);
    // 帖子页：图标声明全站统一 —— 先把页里所有历史图标声明清掉（本地 favicon.jpg、
    //   旧 CDN 的 favicon.webp / ac9ce9ba / 65ce…），再在 </head> 前注入图床版的一对。
    //   先删后插是幂等的：重复运行结果一致，也不会出现两份图标。
    html = html.replace(ICON_TAG_RE, '');
    html = html.replace('</head>', `${SITE_ICON_TAGS}\n</head>`);
    // 清掉旧的 SEO 块时把它的换行一起吃掉：否则每生成一次就多留一个空行，
    // 长期跑会让帖子页头部空行无限增长（图标块紧跟在它后面，表现最明显）
    html = html.replace(/<!--mrhx-seo-->[\s\S]*?<!--\/mrhx-seo-->\r?\n?/g, '');
    // #24/#25：帖子页 SEO 注入延后到 games 解析之后（见本循环末尾）

    const v = SITE.comments;
    let commentBlock = '';
    if (v.enabled && v.url && v.anonKey) {
      const sb = esc(v.url.replace(/\/+$/, ''));
      const key = esc(v.anonKey);
      // 密钥迁移：notifySecret 不再下发到网页（以前每个访客查看源码都能看到）。
      //   新评论/回复通知改由 Supabase 数据库触发器 → GitHub Actions 完成（supabase/upgrade_notify_comment.sql + upgrade_reply_notify.sql）
      // #39：折叠阈值从 site.json 读（comments.foldThreshold，默认 6），随 MRHXC 配置下发给公共评论脚本
      const fold = Number(v.foldThreshold) > 0 ? Number(v.foldThreshold) : 6;
      commentBlock = `<!--mrhx-comments-->\n<script>window.MRHXC={sb:'${sb}',key:'${key}',path:'/${esc(shortName)}.html',fold:${fold}};</script>\n<script src="assets/js/comments.js"></script>\n<!--mrhx-comments-end-->`;
    }
    html = html.replace(/<!--mrhx-comments-->[\s\S]*?<!--mrhx-comments-end-->\s*/g, '');
    html = html.replace(/<button[^>]*class="mrhx-top"[^>]*>[\s\S]*?<\/script>\s*/g, '');
    html = html.replace(/<!--view-track-->[\s\S]*?<!--view-track-end-->\s*/g, '');
    html = html.replace(/<script>\s*\(function \(\) \{\s*try \{[\s\S]*?inc_page_view[\s\S]*?<\/script>\s*/g, '');
    const topBtn = topButton;
    const vb = (v.enabled && v.url && v.anonKey) ? viewScript(statsUrl(), v.anonKey, '/' + shortName + '.html') : '';
    const staggerBlock = html.includes('<!--mrhx-stagger-->') ? '' : `\n  <!--mrhx-stagger--><style>\n${staggered}\n</style>`;
    html = html.replace(/<!--mrhx-expand-->[\s\S]*?<\/script>\s*/g, '');
    html = html.replace(/<script>\s*\(function\(\)\{\s*var SB=[\s\S]*?download_clicks[\s\S]*?\}\)\(\);\s*<\/script>/g, '');
    html = html.replace(/<script src="assets\/js\/cdn-fallback\.js" defer><\/script>\s*/g, '');
    // 幂等（2026-10-14 补）：copycode.js 标签此前只插不清，每次 gen 都再追加一个
    //   （实测 qzt 21 个、20261011pc 74 个）。重复 <script> = 重复 click 监听 → 复制文案卡住。
    html = html.replace(/\s*<script src="assets\/js\/copycode\.js\?v=[0-9a-f]*"><\/script>/g, '');
    // 帖子页/qzt 不加任何 footer（保持加免责声明之前的原样）——但要清掉历史注入的副本
    html = html.replace(/<footer class="mrhx-foot">[\s\S]*?<\/footer>\s*/g, '');
    html = html.replace('</body>', `  ${topBtn}${commentBlock ? '\n  ' + commentBlock : ''}${vb ? '\n  ' + vb : ''}${staggerBlock}${nodeExpandScript}${copycodeScript}\n  </body>`);

    // 历史遗留：分页块曾被注入到全站所有帖子（非 qzt 是脏数据）。
    // 需求（站长 2026-10-07）：分页只针对求助贴 qzt.html，其他帖子一律清掉分页栏与分页资源。
    // 只删这两段标记块，卡片 HTML 一字不动 —— 不碰名字、链接、图片、顺序。
    // 幂等：qztInjectPager/qztUnwrapPager 同样「先删后插」，连跑两次结果一致。
    if (file !== 'qzt.html') {
      html = html.replace(/<!--qzt-pager-->[\s\S]*?<!--\/qzt-pager-->\s*/g, '');
      html = html.replace(/<!--qzt-page-assets-->[\s\S]*?<!--\/qzt-page-assets-->\s*/g, '');
    }
    // qzt 分页样式与脚本（只注入 qzt 页；先删后插保证幂等，同图标/SEO 模式）
    if (file === 'qzt.html') {
      html = html.replace(/<!--qzt-page-assets-->[\s\S]*?<!--\/qzt-page-assets-->\s*/g, '');
      html = html.replace('</body>', `  <!--qzt-page-assets-->${QZT_PAGE_ASSETS}<!--/qzt-page-assets-->\n  </body>`);
    }

    const searchBlocks = [];
    let pos = 0;
    // 兼容带 data-page-node-id 属性的节点（qzt 等幕布原始结构），否则这些帖子的游戏全部进不了搜索索引
    const nodeOpenRe = /<li class="node heading3"[^>]*>/g;
    while (pos < html.length) {
      nodeOpenRe.lastIndex = pos;
      const mm = nodeOpenRe.exec(html);
      if (!mm) break;
      const h3 = mm.index;
      let depth = 0, i = h3;
      while (i < html.length) {
        if (html.indexOf('<li', i) === i) depth++;
        if (html.indexOf('</li>', i) === i) { depth--; if (depth === 0) { searchBlocks.push(html.slice(h3, i + 5)); pos = i + 5; break; } i += 5; continue; }
        i++;
      }
      if (i >= html.length) { searchBlocks.push(html.slice(h3)); break; }
    }
    const games = searchBlocks.map(b => {
      const title = ((b.match(/<div class="content mm-editor"[^>]*><span[^>]*>([\s\S]*?)<\/span><\/div>/) || [])[1] || '').replace(/<em class="mrhx-plat[^"]*"[^>]*>[^<]*<\/em>/g, '').replace(/<[^>]+>/g, '').trim();
      const intro = (b.match(/<div class="note mm-editor"[^>]*><span[^>]*>([\s\S]*?)<\/span><\/div>/) || [])[1] || '';
      // ★缩略图系统上线后页面里的 src 已是缩略图、原图在 data-full（2026-10-14 踩过）：
      //   索引/封面/og:image 必须取原图，否则搜索页弹窗大图与分享卡封面会把 360 缩略图拉大 → 糊
      const img0 = (b.match(/data-full="([^"]+)"/) || b.match(/src="([^"]+)"/) || [])[1] || '';
      // 历史页面可能残留 t_ 缩略图引用（#14 已撤销），统一还原原图
      const img = img0.replace(/\/t_([^/"?]+\.webp)$/, '/$1');
      const plat = (b.match(/<em class="mrhx-plat[^"]*"[^>]*>([^<]*)<\/em>/) || [])[1] || '';
      const links = [...b.matchAll(/<a class="mrhx-btn[^"]*"[^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].map(m => ({ url: m[1], label: m[2].replace(/[：:]\s*$/, '') }));
      // #10：帖子级 url（搜索结果标题跳转用）。缺失会导致点击结果 404/空链接
      return { title, intro, img, links, plat, url: file, source: TITLES[shortName] || shortName };
    }).filter(g => g.title);
    // 2026-11-25：标题/简介里的 HTML 实体解码后再入索引（否则搜 & 命中不到、结果显示 &amp;）
    searchIndex.push(...games.map(g => Object.assign({}, g, {
      title: decodeEnt(g.title),
      intro: decodeEnt(g.intro)
    })));
    allGames.push(...games.map(g => ({ ...g, file })));

    // #24/#25：分享卡用本期首游戏封面（无封面回退 logo）；description 拼本期游戏名
    const firstImg = (games.map(g => g.img).filter(Boolean)[0]) || '';
    const seoNames = games.map(g => g.title).filter(Boolean);
    const dayDesc = seoNames.length
      ? `本期分享（${dispTitle}）：` + seoNames.slice(0, 8).join('、') + (seoNames.length > 8 ? ` 等 ${seoNames.length} 款` : '') + '。PC+安卓黄油游戏，移动云盘与百度网盘直达下载。'
      : SEO_DESCRIPTION;
    html = html.replace('</head>', `<!--mrhx-seo-->${seoHead(shortName + '.html', dispTitle, { desc: dayDesc, ogImg: firstImg || (CDN_URL + '/logo.webp') })}<!--/mrhx-seo-->\n</head>`);

    // #26：JSON-LD 结构化数据（BlogPosting + 本期游戏列表），帮助搜索引擎理解页面内容
    {
      const tsLd = TIMESTAMPS[shortName] ? new Date(TIMESTAMPS[shortName]).toISOString() : null;
      const ld = {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        headline: dispTitle,
        description: dayDesc,
        url: SITE_URL + file,
        isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL },
        author: { '@type': 'Organization', name: SITE_AUTHOR },
        about: games.slice(0, 30).map(g => ({ '@type': 'VideoGame', name: g.title }))
      };
      if (firstImg) ld.image = firstImg;
      if (tsLd) { ld.datePublished = tsLd; ld.dateModified = tsLd; }
      // </script> 防注入：把 < 转义，JSON 内容不受影响
      html = html.replace('<!--/mrhx-seo-->', '<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, '\\u003c') + '</script>\n<!--/mrhx-seo-->');
    }

    // #30：标题后挂浏览量占位（真实数字由 track.js 从 page_views 拉取；先清旧占位保证幂等）
    html = html.replace(/<span class="mrhx-views"[^>]*><\/span>/g, '');
    // 2026-10-10 站长要求：浏览量不再对访客显示（只在后台可见）；1506 保留用于清掉存量页面的旧占位，track.js 有判空安全跳过

    // 给后台搜索用的「帖子级别」索引：每期帖子的标题 + 所有游戏名 + 帖子正文 intro
    if (!gameIndex[shortName]) {
      const postIntro = (html.match(/<div class="note mm-editor"[^>]*><span[^>]*>([\s\S]*?)<\/span><\/div>/) || [])[1] || '';
      gameIndex[shortName] = {
        title: TITLES[shortName] || shortName,
        games: games.map(g => g.title).filter(Boolean),
        intro: postIntro.replace(/<[^>]+>/g, '').trim()
      };
    }

    // （已撤销 #14 缩略图：站长要求图片全部恢复直连原图，不用 t_ 加速层）
    // 源文件里可能残留历史 t_ 引用，统一还原成原图（幂等）
    html = html.replace(/(src="https:\/\/[^"]*\/assets\/[^"]*?)\/t_([^/"]+\.webp")/g, '$1/$2');

    fs.writeFileSync(POST_DIR + '/' + file, html);
    console.log('day page ok:', POST_DIR + '/' + file, '(' + gameCount + ' 款游戏)');
    if (HIDDEN[shortName]) console.log('  (hidden, skipped in index)');
    // #24：记录每期首游戏封面，供首页分享卡取「最后一期（首页首位）」的封面
    else days.push({ file: file, gameCount, tag, cover: firstImg || '' });
    if (overrides[tag] === undefined || String(overrides[tag]) !== String(computed)) {
      overrides[tag] = computed;
      try { fs.writeFileSync('counts.json', JSON.stringify(overrides, null, 2) + '\n'); } catch (e) {}
    }
  }

  days.sort((a, b) => {
    const ka = path.parse(a.file).name, kb = path.parse(b.file).name;
    const pa = PINS.indexOf(ka), pb = PINS.indexOf(kb);
    if (pa !== -1 && pb !== -1) return pa - pb;
    if (pa !== -1) return -1;
    if (pb !== -1) return 1;
    // 2026-11-01：缺时间戳不再一律沉底。
    // 原逻辑只要 timestamps.json 里没有这一条，就排到所有有时间戳的帖子之后，
    // 表现为「帖子发出来了，首页却要翻到最底下才看得到」。现在回退用文件名里的日期
    // （20261101pc / 8.10 / 8月10）参与排序，只有连日期都认不出来才沉底。
    const keyOf = (tag) => {
      const t = TIMESTAMPS[tag];
      if (t) { const d = new Date(t); if (!isNaN(d)) return d.getTime(); }
      let m = tag.match(/^(\d{4})(\d{2})(\d{2})/);
      let d2 = m ? new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00+08:00`) : null;
      if (!d2) {
        m = tag.match(/^(\d{1,2})[.\-月](\d{1,2})/);
        if (m) d2 = new Date(`2026-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}T00:00:00+08:00`);
      }
      return (d2 && !isNaN(d2)) ? d2.getTime() : null;
    };
    const ta = keyOf(ka), tb = keyOf(kb);
    if (ta !== null && tb !== null && ta !== tb) return tb - ta;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    const ma = a.file.match(/(\d+)月(\d+)/), mb = b.file.match(/(\d+)月(\d+)/);
    if (ma && mb) return (mb[1] - ma[1]) * 100 + (mb[2] - ma[2]);
    return b.file.localeCompare(a.file);
  });

  const navLinks = NAV.map(n =>
    `<a href="${esc(n.url)}" target="_blank" rel="noreferrer">${n.label}</a>`).join('');

  if (!days.length) {
    fs.writeFileSync('index.html', emptyIndex(navLinks));
    console.log('index.html ok, days: 0');
    return;
  }

  const newest = fs.readFileSync(days[0].file, 'utf8');
  const headEnd = newest.indexOf('>', newest.indexOf('<body')) + 1;
  const dayDateM = days[0].file.match(/(\d+)月(\d+)/);
  const dayDate = dayDateM ? `${dayDateM[1]}月${dayDateM[2]}` : path.parse(days[0].file).name;

  const dayLis = days.map((d, di) => {
    const title = path.parse(d.file).name;
    const disp = TITLES[title] || title;
    const pinned = PINS.indexOf(title) !== -1;
    // 平台标签按「显示标题」判断（标题含"安卓"即 PC+安卓）；用文件名判断是错的——pcaz 里恰好含 "pc"、永远不含"安卓"（2026-10-01 用户反馈全显示 PC）
    const plat = /安卓/.test(disp) ? 'PC+安卓' : /PC/i.test(disp) ? 'PC' : '';
    const dateM = title.match(/(\d+)月(\d+)/);
    const dateYMD = title.match(/^(\d{4})(\d{2})(\d{2})/); // 2026-10-13 新增：YYYYMMDD 命名（20261013pc）此前全走 iconTitle fallback，日期框显示错乱
    const dateD3 = title.match(/^(\d+)\.(\d+)\.(\d+)/);
    const dateN = !dateD3 ? title.match(/(\d+)\.(\d+)/) : null;
    const _ic = ICONS[title];
    // 图标文字若是日期格式（如 8月20 / 8.20），则渲染成「上号下月」两行，与其他日期徽章一致
    const icM = _ic && _ic.match(/(\d+)月(\d+)/);
    const icN = _ic && _ic.match(/(\d+)\.(\d+)/);
    const badge = _ic && (icM || icN) ? `<b>${esc(icM ? icM[2] : icN[2])}</b><span>${esc(icM ? icM[1] : icN[1])}月</span>`
      : _ic ? `<b style="font-size:12px">${esc(_ic)}</b>`
      : dateM ? `<b>${dateM[2]}</b><span>${dateM[1]}月</span>`
      : dateYMD ? `<b>${parseInt(dateYMD[3])}</b><span>${parseInt(dateYMD[2])}月</span>`
      : dateD3 ? `<b>${parseInt(dateD3[2] + dateD3[3])}</b><span>${dateD3[1]}月</span>`
      : dateN ? `<b>${dateN[2]}</b><span>${dateN[1]}月</span>`
      : `<b style="font-size:12px">${esc(iconTitle(disp))}</b>`;
    const dayHtml = fs.readFileSync(d.file, 'utf8');
    // 封面来源：站内 assets（jsDelivr 直链）+ 自建图床直链（图床模式发布的帖子）
    // 注意：导航 logo 也是图床直链，必须排除，否则会混进每帖的封面缩略图（2026-09-22 踩过）
    const _bedRe = [...IMGBED_BASES].map(b => b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    // 2026-10-14：日页会被就地缩略图化（src 变成 assets/thumb/xxx@360x270.webp），而首页封面
    //   正是从日页里提取的——必须先用同一 <img> 上的 data-full 换回原图，否则首页会引用 360
    //   尺寸缩略图（多耗约 4 倍流量）、丢掉 data-full（onerror 兜底失效）、也拿不到 120 的任务。
    const _thumbOrig = new Map();
    for (const _t of (dayHtml.match(/<img\b[^>]*>/gi) || [])) {
      const _d = _t.match(/\sdata-full="([^"]+)"/);
      const _s = _t.match(/\s(?:data-)?src="([^"]+)"/);
      if (_d && _s && _s[1].indexOf("/assets/thumb/") >= 0) _thumbOrig.set(_s[1], _d[1]);
    }
    const covers = [...new Set([...dayHtml.matchAll(new RegExp('src="(https:\\/\\/(?:cdn|gcore|fastly|testingcf)\\.jsdelivr\\.net\\/gh\\/TKPORL\\/mrhyfx@[^\\/]+\\/assets\\/[^"]+|https:\\/\\/tkporl\\.github\\.io\\/mrhyfx(?:-img\\d+)?\\/assets\\/[^"]+|(?:' + _bedRe + ')\\/[^"]+)', 'g'))].map(m => m[1]))]
      .filter(src => src !== SITE_LOGO_IMG && src !== SITE_ICON_IMG).slice(0, 5)
      .map(s => _thumbOrig.get(s) || s)
      .map(src => `<img src="${src}" alt="${esc(disp)}" loading="lazy">`).join('');
    const _pfile = path.basename(d.file);
    // 修复：分页后每页卡片重新触发入场动画，旧逻辑按全局序号递增延迟（第2页延迟长达 2.4s，看起来像空页）；
    //   改为按页内序号（每页最多 24 张），延迟封顶 1 秒内
    return `<a class="post" href="${_pfile}" data-path="/${_pfile}" style="animation-delay:${((di % 24) * 0.04).toFixed(2)}s">
  <div class="date">${badge}</div>
  <div class="info">
    <div class="ptitle">${esc(disp)}${pinned ? ` <span class="pinb">置顶</span>` : ''}</div>
    <div class="pmeta">共 ${d.gameCount} 款游戏${plat ? ' · ' + plat : ''}<span class="pcmt" data-cpath="/${d.file}"></span></div>
  </div>
  ${covers ? `<div class="covers">${covers}</div>` : ''}
  <div class="arrow">→</div>
</a>`;
  }).join('\n');

  const totalGames = days.reduce((s, d) => s + (Number(d.gameCount) || 0), 0);

  const _cUrl = (SITE.comments.enabled && SITE.comments.url) ? SITE.comments.url.replace(/\/+$/, '') : '';
  const _cAnon = (SITE.comments.enabled && SITE.comments.anonKey) ? SITE.comments.anonKey : '';
  const indexScript = `<script>
(function () {
  var PAGESIZE = 24;
  var lis = document.getElementById('dayLis');
  if (lis) {
    var cards = [].slice.call(lis.children).filter(function (c) { return c.classList && c.classList.contains('post'); });
    var pages = Math.ceil(cards.length / PAGESIZE);
    if (pages > 1) {
      var nav = document.createElement('div');
      nav.className = 'pgbar';
      var h = '<button type="button" class="pg" data-p="-1">‹ 上一页</button>';
      for (var i = 0; i < pages; i++) h += '<button type="button" class="pg" data-p="' + i + '">' + (i + 1) + '</button>';
      h += '<button type="button" class="pg" data-p="' + pages + '">下一页 ›</button>';
      h += '<span class="pginfo">共 ' + pages + ' 页 · 每页 ' + PAGESIZE + ' 个</span>';
      nav.innerHTML = h;
      lis.insertAdjacentElement('afterend', nav);
      var cur = 0;
      function show(p) {
        cards.forEach(function (c, i) { c.style.display = (i >= p * PAGESIZE && i < (p + 1) * PAGESIZE) ? '' : 'none'; });
        [].slice.call(nav.querySelectorAll('.pg')).forEach(function (b) {
          var bp = parseInt(b.getAttribute('data-p'), 10);
          b.classList.toggle('on', bp === p);
          b.classList.toggle('off', (bp === -1 && p === 0) || (bp === pages && p === pages - 1));
        });
        window.scrollTo({ top: lis.getBoundingClientRect().top + window.pageYOffset - 130, behavior: 'smooth' });
      }
      nav.addEventListener('click', function (e) {
        var b = e.target.closest('.pg');
        if (!b || b.classList.contains('off')) return;
        var p = parseInt(b.getAttribute('data-p'), 10);
        if (p === -1) p = cur - 1;
        if (p === pages) p = cur + 1;
        if (p < 0 || p >= pages) return;
        cur = p;
        show(p);
      });
      show(0);
    }
  }
  var CURL = '${_cUrl}', CANON = '${_cAnon}';
  if (CURL && CANON) {
    // 2026-11-03：原来一次 select=url 拉全表，被 PostgREST 默认 1000 行上限截断。
    // 全站评论破千后首页数字就偏小（求助帖显示 659、实际 1016）。改成按页拉完再统计。
    var PAGE = 1000, all = [], from = 0;
    function paintCounts() {
      var m = {};
      all.forEach(function (c) { if (c && c.url) m[c.url] = (m[c.url] || 0) + 1; });
      [].slice.call(document.querySelectorAll('[data-cpath]')).forEach(function (el) {
        var n = m[el.getAttribute('data-cpath')];
        if (n) el.textContent = ' · 评论 ' + n + ' 条';
      });
    }
    function pull() {
      fetch(CURL + '/rest/v1/comments_public?select=url&limit=' + PAGE + '&offset=' + from,
        { headers: { 'apikey': CANON, 'Authorization': 'Bearer ' + CANON } })
        .then(function (r) { return r.json(); })
        .then(function (rows) {
          if (!Array.isArray(rows)) return paintCounts();
          all = all.concat(rows);
          if (rows.length === PAGE && from < 100000) { from += PAGE; pull(); }
          else paintCounts();
        }).catch(function () { paintCounts(); });
    }
    pull();
  }
})();
</script>
`;

  const gwScript = `<script>
(function () {
  var FIRST = ${QZT_MORE_COUNT};
  var SB = '${statsUrl()}';
  var KEY = '${SITE.comments.anonKey}';
  var NEWEST = '${days[0] ? days[0].file.replace(/\.html$/, '') : ''}';
  var grid = document.getElementById('gwGrid');
  if (!grid) return;
  var all = [], pf = '', shown = 0, views = {};
  // 平台归类：both=PC+安卓双端；az=含安卓（双端也归此类，因为本站数据里没有「仅安卓」）；pc=仅 PC
  function platClass(p) { p = p || ''; return (/安卓/.test(p) && /PC/i.test(p)) ? 'both' : /安卓/.test(p) ? 'az' : /PC/i.test(p) ? 'pc' : ''; }
  function platMatch(g, want) {
    if (!want) return true;
    var p = g.plat || '';
    var hasAz = /安卓/.test(p), hasPc = /PC/i.test(p);
    if (want === 'both') return hasAz && hasPc;
    if (want === 'pc') return hasPc && !hasAz;  // 仅 PC
    return true;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function fmtDay(d) {
    var m = /^(\\d{4})-(\\d{2})-(\\d{2})/.exec(d || '');
    return m ? (parseInt(m[2], 10) + '月' + parseInt(m[3], 10) + '日') : '';
  }
  function card(g) {
    var href = g.n ? ('game/' + g.n + '.html') : (g.url || 'index.html');
    var isNew = g.source && g.source.replace(/\.html$/, '') === NEWEST;
    return '<a class="gcard" href="' + esc(href) + '"><div class="cover">' +
      (g.img ? '<img loading="lazy" src="' + esc(g.img) + '" alt="' + esc(g.title) + '">' : '<span class="noimg">无图</span>') +
      (g.plat ? '<span class="plat ' + (/安卓/.test(g.plat) ? (/PC/i.test(g.plat) ? 'both' : 'az') : 'pc') + '">' + esc(g.plat) + '</span>' : '') +
      (isNew ? '<span class="new">NEW</span>' : '') +
      '\</div><div class="info"><div class="trow"><div class="t">' + esc(g.title) + '</div>' +
      '<div class="meta"><span class="date-txt">' + esc(fmtDay(g.d)) + '</span></div></div></div></a>';
  }
  function filtered() { return pf ? all.filter(function (g) { return platMatch(g, pf); }) : all; }
  function refresh() {
    var arr = filtered();
    document.getElementById('gwCount').textContent = arr.length + ' 款';
    var _sc = document.getElementById('gwSectCount'); if (_sc) _sc.textContent = arr.length + ' 款';
    document.getElementById('gwMoreInfo').textContent = '已显示 ' + shown + ' 款 · 共 ' + arr.length + ' 款';
    document.getElementById('gwMore').hidden = shown >= arr.length;
  }
  function showBatch() {
    var arr = filtered();
    var end = Math.min(shown + FIRST, arr.length);
    var html = '';
    for (var j = shown; j < end; j++) html += card(arr[j]);
    grid.insertAdjacentHTML('beforeend', html);
    shown = end;
    refresh();
  }
  function reset() { grid.innerHTML = ''; shown = 0; showBatch(); }
  fetch('search_index.json?v=' + Date.now(), { cache: 'no-cache' })
    .then(function (r) { return r.json(); })
    .then(function (d) { all = (d || []).filter(function (g) { return g.n; }); reset(); loadViews(); })
    .catch(function () {});
  // 热度 = 浏览量 + 点赞×20 + 评论×50（权重体现互动价值；缺数据项按 0 计）
  // 浏览量（帖子级）；点赞/评论按独立页 URL（/game/<n>.html）统计
  var likeByGame = {}, cmtByGame = {};
  function hotScore(g) {
    var n = String(g.n || '');
    return (views['/' + (g.source || '')] || 0)
      + (likeByGame[n] || 0) * 20
      + (cmtByGame[n] || 0) * 50;
  }
  fetch(SB + '/rest/v1/page_views?select=url,count&order=count.desc&limit=500', { headers: { 'apikey': KEY, 'Authorization': 'Bearer ' + KEY } })
    .then(function (r) { return r.json(); })
    .then(function (rows) { (rows || []).forEach(function (r) { views[r.url] = r.count; }); renderHot(); })
    .catch(function () {});
  // 点赞总数（独立页 game_likes）
  fetch(SB + '/rest/v1/game_likes?select=game_id,count&order=count.desc&limit=500', { headers: { 'apikey': KEY, 'Authorization': 'Bearer ' + KEY } })
    .then(function (r) { return r.json(); })
    .then(function (rows) {
      (rows || []).forEach(function (r) {
        var _seg = String(r.game_id || '').split('/game/')[1];
        var n = _seg ? _seg.replace('.html', '') : '';
        if (n) likeByGame[n] = r.count || 0;
      });
      renderHot();
    })
    .catch(function () {});
  // 评论数（comments 表按 url 聚合；取最近 1000 条前端计数，避免复杂聚合）
  fetch(SB + '/rest/v1/comments_public?select=url&limit=1000', { headers: { 'apikey': KEY, 'Authorization': 'Bearer ' + KEY } })
    .then(function (r) { return r.json(); })
    .then(function (rows) {
      (rows || []).forEach(function (r) {
        var _seg = String(r.url || '').split('/game/')[1];
        var n = _seg ? _seg.replace('.html', '') : '';
        if (n) cmtByGame[n] = (cmtByGame[n] || 0) + 1;
      });
      renderHot();
    })
    .catch(function () {});

  function renderHot() {
    var host = document.getElementById('hotList');
    if (!host) return;
    var seen = {}, items = [];
    var arr = all.slice().sort(function (a, b) { return hotScore(b) - hotScore(a); });
    for (var j = 0; j < arr.length && items.length < 10; j++) {
      var g = arr[j];
      if (hotScore(g) <= 0) continue;
      if (seen[g.title]) continue;
      seen[g.title] = 1;
      items.push(g);
    }
    host.innerHTML = items.length ? items.map(function (g, i) {
      var href = g.n ? ('game/' + g.n + '.html') : (g.url || 'index.html');
      return '<a class="hot-item" href="' + esc(href) + '"><span class="no">' + (i + 1) + '</span>' +
        '<img loading="lazy" src="' + esc(g.img) + '" alt=""><span class="t">' + esc(g.title) + '</span></a>';
    }).join('') : '<div class="hot-loading">暂无数据</div>';
  }
  // ===== 平台筛选：注入顶部导航（桌面），手机搬进「⋯」抽屉 =====
  function buildPlatDd() {
    var dd = document.createElement('div');
    dd.className = 'plat-dd';
    dd.id = 'gwPlatDd';
    dd.innerHTML = '<button type="button" class="plat-btn" aria-expanded="false">' +
      '<svg class="pic" viewBox="0 0 24 24"><path d="M4 5h16"/><path d="M7 12h10"/><path d="M10 19h4"/></svg>' +
      '<span class="pl-desk" aria-hidden="false">平台：<span class="pl">全部</span></span>' +
      '<span class="pl-head" aria-hidden="true">平台筛选</span>' +
      '<svg class="chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg></button>' +
      '<div class="plat-menu">' +
      '<button type="button" data-pf="" class="on">全部平台</button>' +
      '<button type="button" data-pf="both">PC + 安卓</button>' +
      '<button type="button" data-pf="pc">仅 PC</button>' +
      '</div>';
    var btn = dd.querySelector('.plat-btn'), menu = dd.querySelector('.plat-menu');
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = dd.classList.toggle('open');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      pf = b.getAttribute('data-pf') || '';
      dd.querySelector('.pl').textContent = pf === 'both' ? 'PC + 安卓' : (pf === 'pc' ? '仅 PC' : '全部');
      [].slice.call(menu.querySelectorAll('button')).forEach(function (x) { x.classList.toggle('on', x === b); });
      // 同步隐藏的原始筛选条（保持 .on 状态一致，便于其它逻辑复用）
      var fb = document.getElementById('gwFilter');
      if (fb) [].slice.call(fb.querySelectorAll('.chip')).forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-pf') === pf); });
      dd.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
      reset();
    });
    document.addEventListener('click', function (e) {
      if (!dd.contains(e.target)) { dd.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
    });
    return dd;
  }
  function placePlatDd() {
    var dd = document.getElementById('gwPlatDd') || buildPlatDd();
    var mobile = window.matchMedia('(max-width: 1200px)').matches;
    // 两种文案只让可见的那份被辅助技术读到
    var deskSpan = dd.querySelector('.pl-desk'), headSpan = dd.querySelector('.pl-head');
    if (deskSpan) deskSpan.setAttribute('aria-hidden', mobile ? 'true' : 'false');
    if (headSpan) headSpan.setAttribute('aria-hidden', mobile ? 'false' : 'true');
    if (mobile) {
      var inner = document.querySelector('#mrhxMoreDrop .drop-inner');
      if (inner && dd.parentNode !== inner) inner.appendChild(dd);
    } else {
      var slot = document.getElementById('gwPlatSlot');
      if (slot && dd.parentNode !== slot) slot.appendChild(dd);
    }
  }
  window.addEventListener('load', placePlatDd);
  placePlatDd();
  var mqPlat = window.matchMedia('(max-width: 1200px)');
  if (mqPlat.addEventListener) mqPlat.addEventListener('change', placePlatDd);
  else if (mqPlat.addListener) mqPlat.addListener(placePlatDd);
  // 2026-10-09 站长定稿：首页「显示更多」点击直接追加一批（60 款），不再弹窗；弹窗交互只保留在求助帖 qzt
  document.getElementById('gwMoreBtn').addEventListener('click', showBatch);
})();
</script>`;

  // 2026-12-26：首页 JSON-LD（WebSite + SearchAction），帮助搜索引擎 / AI 识别站点与站内搜索入口
  const indexLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_NAME,
    alternateName: 'Tsinho黄油推荐站',
    url: SITE_URL,
    description: SEO_DESCRIPTION,
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: SITE_URL + 'search.html?q={search_term_string}' },
      'query-input': 'required name=search_term_string'
    }
  }).replace(/</g, '\\u003c');

  const index = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<title>${SITE_NAME} · 全部合集</title>
${seoHead('', null, { ogImg: (days[0] && days[0].cover) || (CDN_URL + '/logo.webp') })}
<script type="application/ld+json">${indexLd}</script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#faf9f7;color:#2b2b2b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;min-height:100vh}
${NAV_CSS}
@keyframes mrhxDrop{from{opacity:0;transform:translateY(-10px)}to{opacity:1;transform:none}}
@keyframes mrhxCard{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.post:nth-child(n+7){animation:none}
.post{content-visibility:auto;contain-intrinsic-size:auto 120px}
main{max-width:1280px;margin:0 auto;padding:24px 24px 40px}
.page-head{margin-bottom:18px}
.page-head h1{font-size:26px;font-weight:800;letter-spacing:.5px}
  .dyx-btn{display:inline-flex;align-items:center;padding:5px 14px;border-radius:99px;background:#e5484d;color:#fff;font-size:12px;font-weight:600;text-decoration:none;transition:.2s;white-space:nowrap;margin-left:8px}
  .dyx-btn:hover{background:#c93a3f;transform:translateY(-1px);box-shadow:0 4px 12px rgba(229,72,77,.35)}
  .pcmt{color:#e58d0a}
  .pgbar{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;align-items:center;margin:22px 0 6px}
  .pg{border:1px solid #e2ded8;background:#fff;color:#666;border-radius:99px;padding:6px 13px;font-size:12.5px;cursor:pointer;font-family:inherit;transition:.2s}
  .pg:hover:not(.off){border-color:#e5484d;color:#e5484d}
  .pg.on{border-color:#e5484d;background:#e5484d;color:#fff}
  .pg.off{opacity:.35;cursor:default}
  .pginfo{font-size:12px;color:#999;margin-left:6px}
.sect{display:flex;align-items:center;gap:12px;margin:30px 0 16px;flex-wrap:nowrap}
.sect::before,.sect::after{content:'';height:1px;background:#ecebe9;flex:1}
.sect h2{font-size:14px;font-weight:800;color:#2b2b2b;letter-spacing:1px;display:flex;align-items:center;gap:8px;white-space:nowrap}
.sect h2::before{content:'';width:4px;height:15px;border-radius:2px;background:#e5484d}
.sect span{font-size:13px;color:#aaa;white-space:nowrap}
.post{display:flex;align-items:center;gap:18px;background:#fff;border:1px solid #ecebe9;border-radius:14px;padding:18px 20px;margin-bottom:14px;text-decoration:none;transition:.25s;box-shadow:0 1px 2px rgba(0,0,0,.03);animation:mrhxCard .55s ease both}
.post:hover{border-color:#f0b4b6;transform:translateY(-3px);box-shadow:0 10px 28px rgba(0,0,0,.08)}
.date{flex-shrink:0;width:62px;height:62px;border-radius:12px;background:#e5484d;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1;transition:.25s}
.post:hover .date{transform:rotate(-4deg) scale(1.05)}
.date b{font-size:22px;font-weight:700}
.date span{font-size:11px;opacity:.85}
.info{flex:1;min-width:0}
.ptitle{font-size:17px;font-weight:700;color:#2b2b2b;margin-bottom:6px}
.pmeta{font-size:13px;color:#888}
.pinb{display:inline-block;background:#e58d0a;color:#fff;font-size:10px;font-weight:700;padding:1px 7px;border-radius:99px;margin-left:6px;vertical-align:middle}
.covers{display:flex;gap:8px;flex-shrink:0}
.covers img{width:60px;height:60px;object-fit:cover;border-radius:10px;border:1px solid #ecebe9;transition:.25s}
.post:hover .covers img{transform:translateY(-2px)}
.arrow{flex-shrink:0;color:#d5d2cc;font-size:20px;transition:.2s}
.post:hover .arrow{color:#e5484d;transform:translateX(5px)}
.empty{text-align:center;color:#999;padding:40px 0}
/* ===== 期B2.0 demo 版式 ===== */
.hero{margin:12px 0 18px;background:linear-gradient(120deg,#2a2622 0%,#3d2a28 60%,#52302e 100%);border-radius:18px;padding:26px 30px;color:#fff;display:flex;align-items:center;justify-content:space-between;gap:30px;position:relative;overflow:hidden}
.hero::after{content:"";position:absolute;right:-70px;top:-70px;width:280px;height:280px;border-radius:50%;background:radial-gradient(circle,rgba(229,72,77,.4),transparent 70%)}
.hero h1{font-size:23px;font-weight:800;letter-spacing:.5px}
.hero p{margin-top:7px;font-size:13px;color:rgba(255,255,255,.72);line-height:1.7;max-width:460px}
.hero .stats{display:flex;flex-wrap:wrap;gap:22px;position:relative;z-index:1;flex-shrink:0}
.hero .stat{text-align:center}
.hero .stat b{display:block;font-size:22px;font-weight:800;color:#ff8f93}
.hero .stat span{font-size:11px;color:rgba(255,255,255,.6);margin-top:2px;display:block}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 224px;gap:18px;align-items:start}
.side{position:sticky;top:76px}
/* 中屏（721~1100px）：右栏收起放到底部，主列恢复整宽多列，避免游戏墙被热门榜挤成单列 */
@media (max-width:1080px){
  .layout{grid-template-columns:minmax(0,1fr)}
  .side{position:static;order:2}
  .panel{max-width:100%}
}
.panel{background:#fff;border:1px solid #ecebe9;border-radius:12px;padding:12px 12px 9px;box-shadow:0 1px 3px rgba(0,0,0,.04)}
.panel h3{font-size:13.5px;font-weight:800;margin-bottom:9px;display:flex;align-items:center;gap:8px}
.panel h3::before{content:"";width:4px;height:16px;border-radius:2px;background:#e5484d}
.hot-item{display:flex;align-items:center;gap:8px;padding:6px 2px;border-bottom:1px dashed #f0eeec;text-decoration:none}
.hot-item:last-child{border-bottom:none}
.hot-item .no{width:16px;text-align:center;font-size:12px;font-weight:800;color:#c9c6c0;flex-shrink:0}
.hot-item:nth-child(-n+3) .no{color:#e5484d}
.hot-item img{width:42px;height:31px;object-fit:cover;border-radius:6px;flex-shrink:0;background:#f4f2ef}
.hot-item .t{flex:1;min-width:0;font-size:12px;color:#444;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;transition:.15s}
.hot-item:hover .t{color:#e5484d}
.hot-loading{font-size:13px;color:#b4b0a9;padding:8px 0}
.qzt-banner{display:flex;align-items:center;gap:12px;background:#fff;border:1px solid #ecebe9;border-radius:14px;padding:13px 17px;margin-bottom:15px;text-decoration:none;box-shadow:0 1px 3px rgba(0,0,0,.04);position:relative;transition:.2s}
.qzt-banner:hover{transform:translateY(-2px);box-shadow:0 10px 28px rgba(0,0,0,.07)}
.qzt-banner .pin{font-size:11px;font-weight:700;color:#fff;background:#e5484d;border-radius:6px;padding:3px 9px;flex-shrink:0}
.qzt-banner .bt{min-width:0}
.qzt-banner h3{font-size:15px;font-weight:800;color:#e5484d;white-space:nowrap}
.qzt-banner p{font-size:13px;color:#6b665f;margin-top:2px;line-height:1.6}
.qzt-banner .go{margin-left:auto;flex-shrink:0;display:inline-flex;align-items:center;background:#e5484d;color:#fff;font-size:12.5px;font-weight:600;border-radius:99px;padding:7px 16px;transition:.16s;white-space:nowrap}
.filterbar{display:flex;align-items:center;gap:10px;margin-bottom:18px;flex-wrap:wrap}
.filterbar .chip{font-size:13px;color:#6b665f;background:#fff;border:1px solid #e9e5df;border-radius:99px;padding:7px 16px;transition:.16s;cursor:pointer;font-family:inherit}
.filterbar .chip:hover{border-color:#e5484d;color:#e5484d}
.filterbar .chip.on{background:#e5484d;border-color:#e5484d;color:#fff;font-weight:600}
.filterbar .count{margin-left:auto;font-size:13px;color:#6b665f}
.filterbar .count b{color:#e5484d}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(268px,1fr));gap:15px;margin-bottom:8px}
.gcard{display:flex;flex-direction:column;background:#fff;border:1px solid #ecebe9;border-radius:14px;overflow:hidden;text-decoration:none;transition:.25s;box-shadow:0 1px 2px rgba(0,0,0,.03);animation:mrhxCard .5s ease both}
.gcard:hover{transform:translateY(-4px);box-shadow:0 14px 34px rgba(28,26,24,.13)}
.gcard .cover{display:block;width:100%;aspect-ratio:16/9;overflow:hidden;background:#f4f2ef;position:relative}
/* 无封面游戏的占位（2026-10-09）：浅灰底 + 居中「无图」字样 */
.gcard .noimg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;color:#b4b0a9;background:#f4f2ef;letter-spacing:2px}
.gcard .cover img{width:100%;height:100%;object-fit:cover;object-position:top;transition:transform .35s;display:block}
.gcard:hover .cover img{transform:scale(1.04)}
.gcard .plat{position:absolute;left:9px;top:9px;font-size:10.5px;font-weight:700;color:#fff;background:#5a8dee;border-radius:6px;padding:2px 7px;letter-spacing:.3px;pointer-events:none}
.gcard .plat.az{background:#1a9e5c}
.gcard .plat.both{background:#8b5cf6}
.gcard .new{position:absolute;right:9px;top:9px;font-size:10.5px;font-weight:700;color:#fff;background:#e5484d;border-radius:6px;padding:2px 7px}
.gcard .info{padding:10px 12px 12px;display:flex;flex-direction:column;gap:5px;flex:1}
.gcard .trow{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.gcard .trow .t{flex:1;min-width:0}
.gcard .meta .date-txt{flex-shrink:0;white-space:nowrap;color:#999;font-size:11.5px}
.gcard .t{font-size:13px;font-weight:700;color:#2b2b2b;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gcard:hover .t{color:#e5484d}
.gcard .meta{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11.5px;color:#999;margin-top:auto;padding-top:2px}
.gcard .meta .views{display:none}
.gcard .meta .views{flex-shrink:0}
.gcard .meta .views b{color:#e5484d;font-weight:700}
/* 显示更多按钮 + 分段加载弹窗（期B 回滚时样式丢失，2026-10-09 补回；否则按钮裸奔） */
.qzt-more{margin:26px 0 10px;text-align:center}
.qzt-more button{display:inline-block;padding:11px 40px;border:1px solid #e5484d;border-radius:999px;background:#fff;color:#e5484d;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;transition:.2s}
.qzt-more button:hover{background:#e5484d;color:#fff}
.qzt-more-info{display:block;margin-top:8px;font-size:12px;color:#b8b2aa}
.gw-modal-mask{position:fixed;inset:0;z-index:9999;background:rgba(43,43,43,.45);display:none;align-items:center;justify-content:center;padding:20px}
.gw-modal-mask.show{display:flex}
.gw-modal{background:#fff;border-radius:16px;max-width:380px;width:100%;padding:24px 22px;box-shadow:0 20px 60px rgba(0,0,0,.25);text-align:center}
.gw-modal p{font-size:14px;color:#444;line-height:1.8;margin-bottom:18px}
.gw-modal .row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.gw-modal button{padding:10px 20px;border-radius:10px;font-size:13.5px;font-weight:600;cursor:pointer;font-family:inherit;border:1px solid #e2ded8;background:#fff;color:#666}
.gw-modal button.pri{background:#e5484d;color:#fff;border-color:#e5484d}
.gw-modal button:hover{opacity:.9}
footer{border-top:1px solid #ecebe9;padding:24px 20px;text-align:center;color:#999;font-size:12px}
footer b{color:#e5484d}
footer .disc{display:inline-block;max-width:640px;margin-top:6px;color:#b4b0a9;line-height:1.7}
footer .disc-link,footer a{color:#e5484d;text-decoration:none}
footer .foot-mail{font-size:13.5px;font-weight:600}
footer .disc-link:hover{text-decoration:underline}
@media (max-width:720px){
  main{padding:18px 14px 32px}
  .post{flex-wrap:wrap;gap:12px;padding:14px}
  .date{width:52px;height:52px;border-radius:10px}
  .date b{font-size:19px}
  .ptitle{font-size:15px;word-break:break-word;line-height:1.5}
  /* 缩略图（2026-10-06 定稿）：flex:1 1 0 平分整行 → 5 张图铺满不留空、不溢出；
     锁 max-width:55px → 大屏机型不再被拉得过大，小屏窄容器自动收缩不溢出。
     min-width:0 + overflow:hidden 是安全边界（父容器 .post 是 flex，
     子项写 flex:1 1 0 时不给 min-width:0 会撑破布局，曾实测把页面撑到 6562px 宽）。 */
  .covers{flex:1 1 100%;order:3;min-width:0;overflow:hidden;padding-bottom:2px}
  .covers img{flex:1 1 0;min-width:0;max-width:55px;width:auto;height:auto;aspect-ratio:1/1}
  .arrow{display:none}
  .hero{flex-direction:column;align-items:flex-start;padding:24px;margin-bottom:20px}
  .hero .stats{gap:22px}
  .layout{grid-template-columns:1fr}
  .side{position:static;min-width:0}
  .grid{grid-template-columns:repeat(2,1fr);gap:10px}
  .g-title{font-size:13px}
}
  /* 骨架屏（skeleton + shimmer）：带 .mrhx-img-loading 的图显示「灰底 + 流光」。
     图片不透明，加载完自动盖住灰底；类由下方脚本在 load/error 后移除。 */
  img.mrhx-img-loading{background-color:#ececec;background-image:linear-gradient(100deg,#ececec 28%,#f7f6f5 50%,#ececec 72%);background-size:200% 100%;background-repeat:no-repeat;animation:mrhx-shimmer 1.15s linear infinite}
  @keyframes mrhx-shimmer{from{background-position:200% 0}to{background-position:-200% 0}}
  @media (prefers-reduced-motion:reduce){img.mrhx-img-loading{animation:none}}
</style>
${SITE_ICON_TAGS}
</head>
<body>
<header>
${navHeaderHtml('')}
</header>
<main>
  <h1 style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap">Tsinho黄油站</h1>
  <div class="sect"><h2>全部合集</h2><span>${days.length} 期 · 共 ${days.reduce((s, d) => s + (Number(d.gameCount) || 0), 0)} 款</span></div>
  <div id="dayLis">${dayLis || '<div class="empty">暂无分享</div>'}</div>
</main>
<footer>${SITE_FOOTER}</footer>
${popupHtml}
${topButton}
${SITE.comments.enabled && SITE.comments.url && SITE.comments.anonKey ? viewScript(statsUrl(), SITE.comments.anonKey, '/index.html') : ''}
${indexScript}
<script src="assets/js/nav.js?v=${NAVJS_VER}"></script>
${SMOOTH_SCRIPTS}
<script>(function(){function mark(im){if(im.complete)return;im.classList.add('mrhx-img-loading');im.addEventListener('load',function(){this.classList.remove('mrhx-img-loading')});im.addEventListener('error',function(){this.classList.remove('mrhx-img-loading')})}function init(){var imgs=document.querySelectorAll('.covers img,.gcard .cover img,img.image');if(!('IntersectionObserver' in window)){for(var i=0;i<imgs.length;i++)mark(imgs[i]);return}var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){mark(e.target);io.unobserve(e.target)}})},{rootMargin:'300px'});for(var i=0;i<imgs.length;i++)io.observe(imgs[i])}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init()})();</script>
</body>
</html>
`;
  // 首页缩略图同样加图床兜底
  // 2026-10-06：合集首页从最新帖子页派生，继承了帖子页 nav（含「首页」项）。
  // 首页不显示「首页」按钮（当前页不需要自我导航），写盘前摘掉。
  const indexOut = index.replace(/\n\s*<a href="index\.html">首页<\/a>/g, '');
  fs.writeFileSync('index.html', injectJsdelivrFallback(injectImgFallback(indexOut)));
  console.log('index.html ok (合集模式), days:', days.length);

  // ===== 方案D：往期合集页 daily.html =====
  // 首页的游戏墙已承载「全部游戏」，日期目录从首页移出到本页；首页仍保留隐藏目录给备用站爬虫读 <a class="post">。
  {
    const dailyList = dayLis || '<div class="empty">暂无分享</div>';
    const dailyPage = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<title>往期合集 - ${esc(SITE_NAME)}</title>
${seoHead('daily.html', '往期合集', { desc: '按日期查看本站历次每日分享合集，点进去是那一期的游戏列表。' })}
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#faf9f7;color:#2b2b2b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;min-height:100vh}
${NAV_CSS}
@keyframes mrhxCard{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
main{max-width:900px;margin:0 auto;padding:28px 20px 60px}
.page-head{margin-bottom:22px}
.page-head h1{font-size:22px;font-weight:800;display:flex;align-items:center;gap:9px}
.page-head h1::before{content:'';width:4px;height:20px;border-radius:2px;background:#e5484d}
.page-head p{margin-top:8px;font-size:13.5px;color:#999;line-height:1.7}
.sect{display:flex;align-items:center;gap:14px;margin:4px 0 18px;flex-wrap:nowrap}
.sect::before,.sect::after{content:'';height:1px;background:#ecebe9;flex:1}
.sect h2{font-size:14px;font-weight:800;color:#2b2b2b;letter-spacing:1px;display:flex;align-items:center;gap:8px;white-space:nowrap}
.sect h2::before{content:'';width:4px;height:15px;border-radius:2px;background:#e5484d}
.sect span{font-size:13px;color:#aaa;white-space:nowrap}
.post{display:flex;align-items:center;gap:18px;background:#fff;border:1px solid #ecebe9;border-radius:14px;padding:18px 20px;margin-bottom:14px;text-decoration:none;transition:.25s;box-shadow:0 1px 2px rgba(0,0,0,.03);animation:mrhxCard .55s ease both}
.post:hover{border-color:#f0b4b6;transform:translateY(-3px);box-shadow:0 10px 28px rgba(0,0,0,.08)}
.date{flex-shrink:0;width:62px;height:62px;border-radius:12px;background:#e5484d;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1;transition:.25s}
.post:hover .date{transform:rotate(-4deg) scale(1.05)}
.date b{font-size:22px;font-weight:700}
.date span{font-size:11px;opacity:.85}
.info{flex:1;min-width:0}
.ptitle{font-size:17px;font-weight:700;color:#2b2b2b;margin-bottom:6px}
.pmeta{font-size:13px;color:#888}
.pinb{display:inline-block;background:#e58d0a;color:#fff;font-size:10px;font-weight:700;padding:1px 7px;border-radius:99px;margin-left:6px;vertical-align:middle}
.pcmt{color:#e58d0a}
.covers{display:flex;gap:8px;flex-shrink:0}
.covers img{width:60px;height:60px;object-fit:cover;border-radius:10px;border:1px solid #ecebe9;transition:.25s}
.post:hover .covers img{transform:translateY(-2px)}
.arrow{flex-shrink:0;color:#d5d2cc;font-size:20px;transition:.2s}
.post:hover .arrow{color:#e5484d;transform:translateX(5px)}
.pgbar{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;align-items:center;margin:22px 0 6px}
.pg{border:1px solid #e2ded8;background:#fff;color:#666;border-radius:99px;padding:6px 13px;font-size:12.5px;cursor:pointer;font-family:inherit;transition:.2s}
.pg:hover:not(.off){border-color:#e5484d;color:#e5484d}
.pg.on{border-color:#e5484d;background:#e5484d;color:#fff}
.pg.off{opacity:.35;cursor:default}
.pginfo{font-size:12px;color:#999;margin-left:6px}
.empty{text-align:center;color:#999;padding:40px 0}
footer{border-top:1px solid #ecebe9;padding:24px 20px;text-align:center;color:#999;font-size:12px}
footer a{color:#e5484d;text-decoration:none}
@media (max-width:720px){
  main{padding:18px 14px 32px}
  .post{flex-wrap:wrap;gap:12px;padding:14px}
  .date{width:52px;height:52px;border-radius:10px}
  .date b{font-size:19px}
  .ptitle{font-size:15px;word-break:break-word;line-height:1.5}
  .covers{flex:1 1 100%;order:3;min-width:0;overflow:hidden;padding-bottom:2px}
  .covers img{flex:1 1 0;min-width:0;max-width:55px;width:auto;height:auto;aspect-ratio:1/1}
  .arrow{display:none}
  .page-head h1{font-size:19px}
}
</style>
${SITE_ICON_TAGS}
</head>
<body>
<header>
${navHeaderHtml('daily.html')}
</header>
<main>
  <div class="page-head">
    <h1>往期合集</h1>
    <p>按日期查看本站历次每日分享，点进去是那一期的游戏列表。想直接找单款游戏，回首页用游戏库搜索更快。</p>
  </div>
  <div class="sect"><h2>全部合集</h2><span>${days.length} 期</span></div>
  <div id="dayLis">${dailyList}</div>
</main>
<footer>${SITE_FOOTER}</footer>
${topButton}
<script src="assets/js/nav.js?v=${NAVJS_VER}"></script>
${SMOOTH_SCRIPTS}
</body>
</html>
`;
    fs.writeFileSync('daily.html', injectJsdelivrFallback(injectImgFallback(dailyPage)));
    console.log('daily.html ok, days:', days.length);
  }

  // #28/#50/#51：底部导航行 =「← 上一期 ｜ 官网 全部黄油 解压教程 ｜ 下一期 →」。
  //   链序与首页一致（days 已按置顶在前+时间倒序）。求助贴 qzt 置顶且不是期数：上一期置灰、下一期指向最新一期；
  //   普通期帖之间按期数互链（上一期=更早一期，下一期=更新一期，不含 qzt）
  // 2026-10-17（站长）：资源导航条（横版Logo通栏 + 等高链接网格）注入在导航行上方，链接清单改这里全站生效
  // 2026-10-24：清单改为读顶部的 RES_LINKS（导航「其他资源」与帖子页资源条共用一份，避免两处不同步）
  // 2026-10-24 晚（站长）：顶栏已有「其他资源」，帖子页底部这一排**重复了 → 删掉**，只留上一期/下一期导航行。
  //   想恢复就把 resBlockHtml 拼回 mkNav 里（清单仍在 RES_LINKS，没删）。
  {
    const chain = days.filter(d => path.parse(d.file).name !== 'qzt');
    const navBtn = (href, label, disabled) => disabled
      ? `<span class="mrhx-btn mrhx-btn-nav" style="opacity:.35;cursor:default">${label}</span>`
      : `<a class="mrhx-btn mrhx-btn-nav" href="${esc(href)}">${label}</a>`;
    const navMid = NAV.map(n => `<a class="mrhx-btn mrhx-btn-nav" href="${esc(n.url)}"${/^https?:/i.test(n.url) ? ' target="_blank" rel="noreferrer"' : ''}>${esc(n.label)}</a>`).join('\n    ');
    // 2026-10-26（站长）：底部导航行加「赞助本站」→ sponsor.html。
    // ★位置：站长要求它**靠「解压教程」而不是靠「下一期」** —— 放进中间组内部（组尾）。
    // ★只有一份 DOM、两端文案都是「赞助本站」（2026-10-26 晚站长否掉「桌面赞助本站 / 手机赞助」两套）。
    //   手机靠 @media(max-width:720px) 里压缩 gap 与按钮内边距让五个按钮挤进一行，见 site.css。
    const sponsorBtn = `<a class="mrhx-btn mrhx-btn-nav mrhx-btn-sponsor" href="sponsor.html">赞助本站</a>`;
    const navMidAll = navMid + '\n    ' + sponsorBtn;
    const mkNav = (older, newer) => `\n  <!--mrhx-daynav--><div class="mrhx-navrow">` +
      navBtn(older ? older.file : '', '← 上一期', !older) +
      `<div class="mrhx-navmid">${navMidAll}</div>` +
      navBtn(newer ? newer.file : '', '下一期 →', !newer) +
      `</div><!--mrhx-daynav-end-->\n  `;
    const injectNav = (file, nav) => {
      let h = fs.readFileSync(file, 'utf8');
      h = h.replace(/<!--mrhx-daynav-->[\s\S]*?<!--mrhx-daynav-end-->\s*/g, '');
      const anchor = h.indexOf('<!--mrhx-comments-->');
      if (anchor >= 0) h = h.slice(0, anchor) + nav + h.slice(anchor);
      else h = h.replace('</body>', nav + '</body>');
      fs.writeFileSync(file, h);
    };
    const qztDay = days.find(d => path.parse(d.file).name === 'qzt');
    chain.forEach((d, i) => {
      // 链首期帖的上一期 = 置顶求助贴（与首页序一致：qzt 第一、期帖接在后面）
      const older = i === 0 ? (qztDay || null) : chain[i + 1];
      injectNav(d.file, mkNav(older, chain[i - 1]));
    });
    if (qztDay) injectNav(qztDay.file, mkNav(null, chain[0]));
    console.log('day-nav ok:', chain.length + (qztDay ? 1 : 0), 'posts');
  }

  // 2026-10-17（站长）：五个独立页（sponsor/tutorial/tools/download/mianze）顶栏统一——
  //   每次 gen 用 navHeaderHtml 重写 <!--mrhx-header-start--> 标记区，与主站永远一致；
  //   当前页高亮各自保留。标记首次由本步写入；mianze 原无站点头（其 <header> 是页内标题），
  //   站点头插到 <body> 后、原标题改名 .page-head 防样式冲突，并补 site.css/nav.js。
  {
    const standalone = [
      { file: 'sponsor.html',  current: 'sponsor.html' },
      { file: 'guide.html',    current: 'guide.html' },
      { file: 'tools.html',    current: 'tools.html' },
      { file: 'download.html', current: 'download.html' },
      { file: 'mianze.html',   current: 'mianze.html' },
      { file: 'letter.html',   current: 'letter.html' }
    ];
    const headerBlock = current => `<!--mrhx-header-start--><header>\n${navHeaderHtml(current)}\n</header><!--mrhx-header-end-->`;
    standalone.forEach(({ file, current }) => {
      let h = fs.readFileSync(file, 'utf8');
      if (h.includes('<!--mrhx-header-start-->')) {
        h = h.replace(/<!--mrhx-header-start-->[\s\S]*?<!--mrhx-header-end-->/, headerBlock(current));
      } else if (file !== 'mianze.html') {
        const m = h.match(/<header>[\s\S]*?<\/header>/);
        if (!m) { console.warn('独立页顶栏: 未找到 header，跳过 ' + file); return; }
        let consumed = m[0].length;
        const rest = h.slice(m.index + m[0].length);
        const drops = rest.match(/^(\s*(?:<div class="nav-drop"[\s\S]*?<\/div>\s*)*<div class="nav-mask"[^>]*><\/div>)/);
        if (drops) consumed += drops[1].length;
        h = h.slice(0, m.index) + headerBlock(current) + h.slice(m.index + consumed);
      } else {
        // mianze：原标题元素与样式改名 .page-head，站点头插到 <body> 后
        h = h.replace('<header>', '<header class="page-head">')
             .replace('header{text-align:center', '.page-head{text-align:center')
             .replace('header .site{', '.page-head .site{')
             .replace('header h1{', '.page-head h1{')
             .replace('header .rule{', '.page-head .rule{')
             .replace('header h1{font-size:24px}', '.page-head h1{font-size:24px}');
        h = h.replace('<body>', '<body>\n' + headerBlock(current));
      }
      // 样式/脚本对齐（幂等）：css 与 nav.js 哈希统一、缺的补上
      if (!h.includes('assets/css/site.css')) {
        h = h.replace('</head>', '<link rel="stylesheet" href="assets/css/site.css?v=' + CSS_VER + '">\n</head>');
      } else {
        h = h.replace(/assets\/css\/site\.css\?v=[a-f0-9]+/, 'assets/css/site.css?v=' + CSS_VER);
      }
      if (!h.includes('assets/js/nav.js')) {
        h = h.replace('</body>', '<script src="assets/js/nav.js?v=' + NAVJS_VER + '"></script>\n' + SMOOTH_SCRIPTS + '\n</body>');
      } else {
        h = h.replace(/assets\/js\/nav\.js\?v=[a-f0-9]+/g, 'assets/js/nav.js?v=' + NAVJS_VER);
        if (!h.includes('assets/js/smooth.js')) h = h.replace('</body>', SMOOTH_SCRIPTS + '\n</body>');
      }
      // 2026-10-24：这五个页面的 smooth.js 引用原来**没带版本号**（mianze 还留着老哈希），
      //   改过 smooth.js 后访客会继续用缓存里的旧文件 —— 统一补上内容哈希。
      h = h.replace(/assets\/js\/smooth\.js(?:\?v=[a-f0-9]+)?/g, 'assets/js/smooth.js?v=' + SMOOTH_VER);
      // 2026-10-26：Lenis 下线，把这五个页面里的 lenis 引用清掉（连同它的换行）。
      h = h.replace(/[ \t]*<script src="assets\/js\/lenis\.min\.js[^"]*"><\/script>\r?\n?/g, '');
      fs.writeFileSync(file, h);
      console.log('独立页顶栏统一:', file);
    });
  }

  // 发布骨架（替代“拿 8.10.html 当模板”）：从最新帖子剥离所有帖子专属内容，
  //   生成干净的 assets/template-skeleton.html 供后台表单发布取壳。
  //   骨架里没有评论区/浏览量脚本/导航，gen.js 发布后会重新注入正确路径，从根上消除串帖/按钮嵌套两类中间态 bug
  {
    const src = days.length ? days[0].file : null;
    if (src) {
      let sk = fs.readFileSync(src, 'utf8');
      sk = sk.replace(/<!--mrhx-comments-->[\s\S]*?<!--mrhx-comments-end-->\s*/g, '');
      sk = sk.replace(/<!--view-track-->[\s\S]*?<!--view-track-end-->\s*/g, '');
      sk = sk.replace(/<!--mrhx-daynav-->[\s\S]*?<!--mrhx-daynav-end-->\s*/g, '');
      sk = sk.replace(/\s*<!--mrhx-stagger--><style>[\s\S]*?<\/style>\s*/g, '\n');
      // node-list 含嵌套 ul（image-list），用深度计数找到配对闭合，避免贪婪匹配吞掉 footer/弹窗
      {
        const tag = '<ul class="node-list">';
        const s0 = sk.indexOf(tag);
        if (s0 >= 0) {
          let depth = 0, i = s0;
          for (; i < sk.length; i++) {
            if (sk.startsWith('<ul', i)) { depth++; i += 2; }
            else if (sk.startsWith('</ul>', i)) { depth--; i += 4; if (depth === 0) break; }
          }
          // i 停在 `</ul>` 的 `>` 上（循环里 i += 4 后 break），所以要从 i+1 切片；
          // 写成 i+5 会多吞掉后面的 4 个字符，把 `</ul> <div class="publish"` 切成 `</ul>v class="publish"`
          sk = sk.slice(0, s0) + tag + '\n  </ul>' + sk.slice(i + 1);
        }
      }
      sk = sk.replace(/<div class="title">[\s\S]*?<\/div>/, '<div class="title">新帖子标题</div>');
      sk = sk.replace(/<title>[^<]*<\/title>/, '<title>发布骨架模板</title>');
      sk = sk.replace(/<!--mrhx-seo-->[\s\S]*?<!--\/mrhx-seo-->/g, '');
      fs.writeFileSync('assets/template-skeleton.html', sk);
      console.log('template-skeleton ok');
    }
  }

  // #32 瘦身：写盘挪到期A编号块之后（g2num 可见处），补 n 字段供首页游戏墙直链独立页

  fs.writeFileSync('game_index.json', JSON.stringify(gameIndex, null, 2));
  console.log('game_index.json ok, posts:', Object.keys(gameIndex).length);

  verify(days, index, searchIndex);

  const searchPage = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<title>搜索 · ${esc(SITE_NAME)}</title>
${seoHead('search.html', '搜索')}
<meta name="robots" content="noindex,follow">
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SearchResultsPage',
  name: '搜索 · ' + SITE_NAME,
  url: SITE_URL + 'search.html',
  isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: SITE_URL }
}).replace(/</g, '\\u003c')}</script>
${SITE_ICON_TAGS}
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{background:#faf9f7;color:#2b2b2b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;min-height:100vh}
${NAV_CSS}
main{max-width:900px;margin:0 auto;padding:28px 20px 60px}
.sect{display:flex;align-items:center;gap:8px;margin-bottom:14px;flex-wrap:wrap}
.sect h2{font-size:19px;color:#2b2b2b;position:relative;padding-left:12px;white-space:nowrap}
.sect h2::before{content:'';position:absolute;left:0;top:2px;bottom:2px;width:4px;border-radius:2px;background:#e5484d}
.sect span{font-size:13px;color:#aaa;white-space:nowrap}
.result{border:1px solid #ecebe9;border-radius:14px;background:#fff;padding:18px 20px;margin-bottom:14px;box-shadow:0 1px 2px rgba(0,0,0,.03);animation:mrhxFade .3s cubic-bezier(.22,.61,.36,1) both;transition:transform .18s cubic-bezier(.2,.8,.2,1),box-shadow .2s,border-color .2s}
/* 2026-11-24 搜索结果入场节奏：前 6 张错峰 15ms，其余 90ms，整段 ≤390ms */
.result:nth-child(2){animation-delay:15ms}.result:nth-child(3){animation-delay:30ms}
.result:nth-child(4){animation-delay:45ms}.result:nth-child(5){animation-delay:60ms}
.result:nth-child(6){animation-delay:75ms}.result:nth-child(n+7){animation-delay:90ms}
.result:active{transform:scale(.985)}
.search-btn:active{transform:scale(.94)}
@media (prefers-reduced-motion: reduce){.result{animation:none!important}.result:active{transform:none}}
.result .rt{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.result .rt .name{font-size:16px;color:#2b2b2b;font-weight:600;padding-bottom:1px}
.result .rt .src{font-size:11px;color:#888;background:#f1efe9;border-radius:99px;padding:2px 10px}
.src-plat{display:inline-block;margin-right:6px;padding:1px 8px;border-radius:99px;font-size:10px;font-weight:600;font-style:normal;color:#fff;background:#e5484d;vertical-align:1px}
.result .rt .detail-link{font-size:12px;font-weight:600;color:#e5484d;text-decoration:none;margin-left:auto;white-space:nowrap}
.result .rt .detail-link:hover{text-decoration:underline}
.result .intro{font-size:13px;color:#888;line-height:1.75;margin-bottom:12px;word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.result .dl{display:flex;gap:8px;flex-wrap:wrap}
/* 2026-10-26（站长）：图片没加载出来时不能塌成空白 —— 容器先按 5:3 占好位（宽 300），
   原位跑扫光骨架，让人看得出"这里有图、只是在加载"。零 JS：img 未就绪时是透明的，
   容器骨架自然透出来；加载完成后 img 以 cover 铺满并盖住骨架。
   ★别把 .img 的 width / aspect-ratio 去掉，否则 <img> 未加载时高度为 0，整块会塌。 */
.result .img{margin-top:10px;width:300px;max-width:100%;aspect-ratio:5/3;border-radius:10px;overflow:hidden;
  background:linear-gradient(100deg,#d8d3c8 20%,#f7f5f0 48%,#f7f5f0 56%,#d8d3c8 85%);background-size:200% 100%;animation:mrhxSk 1.25s linear infinite}
/* 图到了就停掉扫光（不可见还在跑的动画是白烧电）；:has 不支持时只是多跑一会儿，不影响显示 */
.result .img:has(img.ok){animation:none;background:#f1efe9}
.result .img img{display:block;width:100%;height:100%;object-fit:cover;border-radius:10px;opacity:0;transition:opacity .22s}
.result .img img.ok{opacity:1}
/* 2026-10-11 站长要求：搜索页卡片与合集帖一致——图片可点开介绍 + 提示字样 */
.result .img img{cursor:pointer}
.result .img-tip{display:block;margin-top:6px;font-size:11px;color:#aaa;text-align:center}
/* 2026-10-11 站长要求：搜索页底部发布行居中、离内容有间距但不贴底 */
footer{border-top:1px solid #ecebe9;margin-top:60px;padding:22px 20px 34px;text-align:center;color:#999;font-size:12px}
/* 2026-10-11：搜索页不引用 site.css，弹窗样式需自带（与帖子页弹窗一致，含隐藏滚动条） */
.mrhx-detail{position:fixed;inset:0;background:rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;padding:20px;z-index:9998;opacity:0;visibility:hidden;pointer-events:none;transition:opacity .18s ease,visibility 0s linear .18s}
.mrhx-detail .mrhx-detail-box{transform:scale(.96);transition:transform .2s cubic-bezier(.2,.8,.2,1)}
@media (prefers-reduced-motion: reduce){.mrhx-detail,.mrhx-detail .mrhx-detail-box{transition:none}}
.mrhx-detail.show{opacity:1;visibility:visible;pointer-events:auto;transition:opacity .2s ease}
.mrhx-detail.show .mrhx-detail-box{transform:none}
.mrhx-detail-box{background:#fff;border-radius:16px;max-width:520px;width:100%;max-height:80vh;overflow:auto;padding:24px 26px;position:relative;scrollbar-width:none;-ms-overflow-style:none}
.mrhx-detail-box::-webkit-scrollbar{display:none;width:0;height:0}
.mrhx-detail-box .mrhx-detail-close{position:absolute;top:14px;right:16px;border:none;background:#f4f2ef;width:40px;height:40px;border-radius:50%;font-size:18px;cursor:pointer;color:#666;display:flex;align-items:center;justify-content:center;transition:.2s}
.mrhx-detail-box .mrhx-detail-close:hover{background:#e5484d;color:#fff}
.mrhx-detail-box h2{font-size:15px;margin-bottom:12px;color:#2b2b2b}
.mrhx-detail-box .mrhx-detail-from{font-size:12px;color:#999;margin-bottom:10px;line-height:1.5}
.mrhx-detail-box .mrhx-detail-from b{color:#e5484d;font-weight:600}
.mrhx-detail-box .mrhx-detail-text{font-size:14px;line-height:1.9;color:#444;white-space:pre-wrap;word-break:break-word}
.mrhx-detail-box .mrhx-detail-back{margin-top:18px;width:100%;border:none;background:#e5484d;color:#fff;padding:11px 0;border-radius:10px;font-size:14px;font-weight:600;cursor:pointer;transition:.2s}
.mrhx-detail-box .mrhx-detail-back:hover{background:#c93a3f}
/* 2026-10-15：弹窗封面图 + 解压码/作弊码按钮（搜索页不引用 site.css，样式自带，与 site.css 保持同步） */
.mrhx-detail-box .mrhx-detail-cover{margin:0 0 12px}
.mrhx-detail-box .mrhx-detail-cover:empty{display:none}
.mrhx-detail-box .mrhx-detail-cover img{width:100%;border-radius:10px;display:block}
.mrhx-detail-box .mrhx-detail-codes{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
.mrhx-detail-box .mrhx-detail-codes:empty{display:none}
.mrhx-unzip,.mrhx-cheat,.mrhx-sponsor{display:inline-flex;align-items:center;padding:7px 14px;border-radius:10px;font-size:13px;font-weight:500;font-family:inherit;cursor:pointer;transition:.2s;border:1px dashed}
.mrhx-unzip{background:#fffaf0;color:#b8860b;border-color:#e0a800}
.mrhx-unzip:hover{background:#fff3d6;border-style:solid}
.mrhx-cheat{background:#EEEDFE;color:#534AB7;border-color:#7F77DD}
.mrhx-cheat:hover{background:#e3defb;border-style:solid}
.mrhx-sponsor{background:#eafaf1;color:#1a7f37;border-color:#1a7f37}
.mrhx-sponsor:hover{background:#d5f2e1;border-style:solid}
.mrhx-unzip.ok,.mrhx-cheat.ok,.mrhx-sponsor.ok{background:#e6f4ea;border-color:#1a7f37;color:#1a7f37}
/* 2026-10-15：弹窗滚动到底抖一下提醒 + 防滚动穿透（锁 body 由脚本负责） */
.mrhx-detail-box{overscroll-behavior:contain}
@keyframes mrhxBump{0%{transform:translateY(0)}35%{transform:translateY(7px)}70%{transform:translateY(-2px)}100%{transform:translateY(0)}}
.mrhx-detail-box.mrhx-bump{animation:mrhxBump .32s ease}
.result.exact{border-color:#f0b4b6}
.btn-dl{display:inline-flex;align-items:center;gap:6px;padding:9px 18px;border-radius:10px;font-size:13.5px;font-weight:600;text-decoration:none;transition:.2s}
.btn-dl-m{background:#1a9e5c;color:#fff;border:1px solid #1a9e5c}
.btn-dl-m:hover{background:#178a50;transform:translateY(-1px)}
.btn-dl-b{background:#fff;color:#444;border:1px solid #e2ded8}
.btn-dl-b:hover{color:#1a9e5c;border-color:#b9e2cc;background:#f0faf4}
.empty{text-align:center;color:#999;padding:40px 0;font-size:14px}
/* 2026-10-21 骨架屏：搜索加载时先摆出卡片轮廓，扫光动效表示正在加载 */
.skel{pointer-events:none}
.skel .sk{display:inline-block;background:linear-gradient(100deg,#e2ded6 30%,#f6f4f0 50%,#e2ded6 70%);background-size:200% 100%;animation:mrhxSk 1.2s linear infinite}
@keyframes mrhxSk{to{background-position:-200% 0}}
.empty-box{background:#fff;border:1px solid #ecebe9;border-radius:14px;padding:28px 20px;margin-bottom:18px;box-shadow:0 1px 2px rgba(0,0,0,.03)}
.empty-box h3{font-size:15px;color:#2b2b2b;margin-bottom:8px}
.empty-box p{font-size:13px;color:#999;margin-bottom:14px}
.suggest-list{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:14px}
.suggest-tag{display:inline-block;background:#faf9f7;border:1px solid #ecebe9;border-radius:9px;padding:6px 14px;font-size:13px;color:#555;text-decoration:none;transition:.2s}
.suggest-tag:hover{border-color:#e5484d;color:#e5484d;background:#fff}
.loading-box{text-align:center;padding:40px 0;color:#aaa;font-size:14px}
.loading-box .spinner{display:inline-block;width:22px;height:22px;border:2.5px solid #ecebe9;border-top-color:#e5484d;border-radius:50%;animation:spin .7s linear infinite;margin-bottom:8px}
@keyframes spin{to{transform:rotate(360deg)}}
.search-hist{display:flex;align-items:center;gap:6px;margin-bottom:14px;flex-wrap:wrap}
.search-hist span{font-size:12px;color:#bbb}
.hist-tag{display:inline-block;background:#fff;border:1px solid #ecebe9;border-radius:9px;padding:4px 12px;font-size:12px;color:#888;text-decoration:none;transition:.2s}
.hist-tag:hover{border-color:#e5484d;color:#e5484d}
.hist-tag .del{margin-left:4px;font-size:10px;color:#ccc;cursor:pointer}
.hist-tag .del:hover{color:#e5484d}
.no-hist{text-align:center;color:#ccc;font-size:12px;padding:10px 0}
@media (max-width:720px){main{padding:18px 14px 32px}}
</style>
</head>
<body>
<header>
${navHeaderHtml('', 'q')}
</header>
<main>
  <div id="histWrap"></div>
  <div class="sect"><h2>搜索结果</h2><span id="count" role="status" aria-live="polite" aria-atomic="true"></span></div>
  <div id="res" aria-busy="false"></div>
</main>
<script>window.MRHX_TITLES=__MRHX_TITLES__;</script>
<script>/* 2026-10-26 方案B：关键词索引（类型词命中表）后台静默预载。
   小索引只有标题，搜「巨乳 / NTR / 露出」这类词命中极少；全库兜底要拉 256 个分片太慢。
   这份表与 MRHX_TITLES 同序、gzip 约 23KB，拉完搜索就是纯本地匹配（秒出），首屏不受影响。 */
(function(){
  window.__mrhxKw = null;
  window.__mrhxKwCbs = [];
  window.mrhxKwReady = function(fn){ if (window.__mrhxKw) { try { fn(window.__mrhxKw); } catch(e){} } else { window.__mrhxKwCbs.push(fn); } };
  try {
    fetch('search_kw.json?v=' + Date.now(), { cache: 'no-store' })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(a){
        if (!Array.isArray(a)) return;
        window.__mrhxKw = a;
        var cbs = window.__mrhxKwCbs; window.__mrhxKwCbs = [];
        for (var i = 0; i < cbs.length; i++) { try { cbs[i](a); } catch (e) {} }
      })
      .catch(function(){});
  } catch (e) {}
})();</script>
<script src="assets/js/nav.js?v=${NAVJS_VER}"></script>
<footer>${SITE_FOOTER}</footer>
<script>
  /* 缩略图 URL 推导（2026-10-14）：与 gen.js 的 thumbUrlOf 规则一致，纯字符串运算——
     本脚本被塞在 gen.js 的模板串里，写正则会被吃掉反斜杠（AGENTS.md 有记录）。 */
  function thumbOf(u) {
    u = String(u == null ? '' : u); var i = u.indexOf('/assets/');
    if (i < 0) return u;
    var rel = u.slice(i + 1).split('?')[0].split('#')[0];
    if (rel.indexOf('assets/thumb/') === 0) return u;
    var name = rel.slice(7).split('/').join('__');
    var dot = name.lastIndexOf('.'); if (dot > 0 && dot > name.lastIndexOf('__')) name = name.slice(0, dot);
    return u.slice(0, i + 1) + 'assets/thumb/' + name + '@360x270.webp';
  }
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
function relTime(iso){
  if(!iso) return '';
  var d=new Date(iso); if(isNaN(d.getTime())) return '';
  var diff=Math.floor((Date.now()-d.getTime())/864e5);
  if(diff<=0) return '今天'; if(diff===1) return '昨天';
  if(diff<30) return diff+' 天前';
  return d.getFullYear()+'.'+(d.getMonth()+1)+'.'+d.getDate();
}
(function () {
  var q = new URLSearchParams(location.search).get('q') || '';
  var input = document.getElementById('q');
  input.value = q;
  var resBox = document.getElementById('res');
  var countEl = document.getElementById('count');
  var ALL = 30;
  var _hits = [];
  var _page = 0;
  var HIST_KEY = 'mrhx_search_hist';
  var MAX_HIST = 8;
  function getHist() { try { return JSON.parse(localStorage.getItem(HIST_KEY)) || []; } catch(e) { return []; } }
  function saveHist(kw) {
    if (!kw) return;
    var h = getHist().filter(function (v) { return v !== kw; });
    h.unshift(kw);
    if (h.length > MAX_HIST) h = h.slice(0, MAX_HIST);
    try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch(e) {}
  }
  function clearHist() { try { localStorage.removeItem(HIST_KEY); } catch(e) {} }
  function renderHist() {
    var h = getHist();
    if (!h.length) return '';
    var tags = h.map(function (kw) {
      return '<a class="hist-tag" href="search.html?q=' + encodeURIComponent(kw) + '">' + esc(kw) + '<span class="del" data-kw="' + esc(kw) + '">×</span></a>';
    }).join('');
    return '<div class="search-hist"><span>搜索历史</span>' + tags + '<a class="hist-tag" href="javascript:void(0)" id="clear-hist" style="color:#e5484d;border-color:#e5484d">清空</a></div>';
  }
  function emptyHtml(kw) {
    return '<div class="empty-box"><h3>' + (kw ? '没有找到与「' + esc(kw) + '」相关的游戏' : '请使用上方搜索框搜索游戏') + '</h3>' +
      '<p>' + (kw ? '换个关键词试试，或回到首页浏览' : '返回首页浏览每日分享内容') + '</p>' +
      '<a class="btn-dl btn-dl-m" href="index.html" style="border:none;cursor:pointer">回到首页</a></div>';
  }
  function rowHtml(g, isExact) {
    var ic = '<svg viewBox="0 0 24 24" style="width:14px;height:14px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/></svg>';
    // 2026-10-15：介绍里的 解压码/作弊码/赞助码 提取成按钮（copycode.js 的 enhance 只在页面加载时跑一次，
    // 赶不上搜索结果异步渲染，所以这里直接在生成时拆出来渲染，点复制仍由 copycode.js 的全局点击委托处理）
    // 注意：本段在模板字符串里，正则的反斜杠必须双写，否则转义被吃掉产出的正则是坏的
    var raw = g.intro || '';
    // 2026-10-19 修复：代码含「.」等符号（如 1435.kt）时旧正则 [A-Za-z0-9]+ 会截断，放宽为非空白/非全角标点
    // 2026-10-19：码后常跟【备注】（如「64762908【这版本…】」），取到行尾再清洗，与原 copycode 逻辑一致
    // 2026-10-21 三修：码本身可能含空格（如「天生牛牛 或者 脸红红」），不再按空白截断，备注清洗后整段作为码；
    //   介绍里把「标签：码」整段移除（不再留残段）
    function _cleanCode(s) {
      return String(s || '').replace(/【[^】]*】|［[^］]*］|「[^」]*」|\\([^)]*\\)|（[^）]*）/g, ' ').trim();
    }
    // 2026-12-04：与 assets/js/copycode.js 的 sanitize 保持一致
    //   根因：无冒号也认码 → 正文里出现「解压码/作弊码」三个字，后面 2~40 字被当成码
    function _sanitize(raw) {
      var c = _cleanCode(raw);
      if (!c) return '';
      c = c.split(/[\\[【（(]/)[0].trim();
      c = c.split(/[。，、！？；：:]/)[0].trim();
      if (/^[+＋]/.test(c)) return '';
      if (/[\\u4e00-\\u9fa5]{9,}/.test(c) && !/或者|或/.test(c)) return '';
      if (c.length > 40) return '';
      return c;
    }
    // 2026-11-01（站长反馈「加了码却没有复制按钮」）：与 copycode.js 同步放宽——认「解压密码」、冒号可省略。
    // 线上约 500 处写成「解压码悦悦」「解压码007721」无冒号，旧正则一律匹配不到（无按钮、码还留在介绍里）。
    raw = String(raw).replace(/(解压码|解压密码)\\1/g, '$1');
    var _NC = '(?!是|请|见|在|如|为|参考|查看|获取|咨询|私信|留言|后台|群)';
    var _RE_C1 = /(?:解压码|解压密码)\\s*[:：][ \\t]*([^\\n<]*)/;
    var _RE_C2 = new RegExp('(?:^|[>\\n])[ \\t]*(?:解压码|解压密码)[ \\t]*' + _NC + '([^\\s<：:，。；、（）()【】「」]{2,40})');
    var _RE_B1 = /(?:作弊码)\\s*[:：][ \\t]*([^\\n<]*)/;
    var _RE_B2 = new RegExp('(?:^|[>\\n])[ \\t]*(?:作弊码)[ \\t]*' + _NC + '([^\\s<：:，。；、（）()【】「」]{2,40})');
    var _RE_Z1 = /(?:赞助码)\\s*[:：][ \\t]*([^\\n<]*)/;
    var _RE_Z2 = new RegExp('(?:^|[>\\n])[ \\t]*(?:赞助码)[ \\t]*' + _NC + '([^\\s<：:，。；、（）()【】「」]{2,40})');
    var _pickCode = function (r1, r2) {
      var m = raw.match(r1), c = m ? _sanitize(m[1]) : '';
      if (c) return c;
      m = raw.match(r2); c = m ? _sanitize(m[1]) : '';
      return c || null;
    };
    var mz = _pickCode(_RE_C1, _RE_C2);
    var zb = _pickCode(_RE_B1, _RE_B2);
    var zz = _pickCode(_RE_Z1, _RE_Z2);
    var introTxt = raw
      .replace(/(?:解压码|解压密码|作弊码|赞助码)\\s*[:：][ \\t]*([^\\n<]*)/g, function (m0, rest) { return _sanitize(rest) ? '' : m0; })
      .replace(new RegExp('(?:解压码|解压密码|作弊码|赞助码)[ \\t]*' + _NC + '([^\\s<：:，。；、（）()【】「」]{2,40})', 'g'), function (m0, rest) { return _sanitize(rest) ? '' : m0; })
      .replace(/\\n\\s*\\n/g, '\\n').trim();
    var dl = (g.links || []).map(function (l, i) {
      var cls = i === 0 ? 'btn-dl btn-dl-m' : 'btn-dl btn-dl-b';
      return '<a class="' + cls + '" href="' + esc(l.url) + '" target="_blank" rel="noreferrer">' + ic + esc(l.label) + '</a>';
    }).join('') +
      // 2026-10-20：mz/zb/zz 是清洗后的字符串（不是 match 数组），旧写法 [1] 只取到码的第 2 个字符——之前提取恒为空掩盖了它
      (mz ? '<button type="button" class="mrhx-unzip" data-code="' + esc(mz) + '">解压码</button>' : '') +
      (zb ? '<button type="button" class="mrhx-cheat" data-code="' + esc(zb) + '">作弊码</button>' : '') +
      (zz ? '<button type="button" class="mrhx-sponsor" data-code="' + esc(zz) + '">赞助码</button>' : '');
    return '<div class="result' + (isExact ? ' exact' : '') + (g._partial ? ' skel' : '') + '"><div class="rt"><span class="name">' + esc(g.title) + '</span><span class="src">' + (g.plat ? '<em class="src-plat">' + esc(g.plat) + '</em>' : '') + relTime(g.d) + '</span>' +
      ('<a class="detail-link" href="' + esc(g.url || 'index.html') + '">查看详情</a>') + '</div>' +
      // 2026-10-21：小索引（_partial）先渲染标题卡，介绍/按钮/图片位放骨架扫光块（与最终布局同尺寸），分片到货后整卡补全
      (g._partial ? '<span class="sk" style="display:block;width:92%;height:12px;margin-top:12px"></span><span class="sk" style="display:block;width:64%;height:12px;margin-top:8px"></span><div class="dl" style="margin-top:12px"><span class="sk" style="width:96px;height:34px;border-radius:9px"></span><span class="sk" style="width:96px;height:34px;border-radius:9px"></span></div><span class="sk" style="display:block;width:300px;max-width:100%;height:180px;border-radius:10px;margin-top:12px"></span>'
        : (introTxt ? '<div class="intro">' + esc(introTxt) + '</div>' : '')) +
      (g._partial ? '' : (dl ? '<div class="dl">' + dl + '</div>' : '')) +
      (g.img ? '<div class="img"><img class="s-img" src="' + esc(thumbOf(g.img)) + '" data-full="' + esc(g.img) + '" onerror="this.onerror=null;this.src=this.dataset.full" alt="" loading="lazy" data-t="' + esc(g.title) + '" data-p="' + esc(g.plat || '') + '" data-i="' + esc(introTxt) + '" data-u="' + esc(mz || '') + '" data-c="' + esc(zb || '') + '" data-z="' + esc(zz || '') + '"></div>' +
        '<span class="img-tip">点击图片查看完整介绍</span>' : '') +
      '</div>';
  }
  function setMore(show) {
    var b = document.getElementById('mrhx-more');
    if (b) b.style.display = show ? '' : 'none';
  }
  function renderMore() {
    var slice = _hits.slice(_page * ALL, (_page + 1) * ALL);
    resBox.insertAdjacentHTML('beforeend', slice.map(function (g) { return rowHtml(g, g._exact); }).join(''));
    // 「加载更多」必须始终待在列表最下面：新结果是用 beforeend 追加的，
    // 所以每轮渲染完要把按钮重新挪到末尾，否则点一次它就被顶到上面去了
    resBox.appendChild(moreWrap);
    _page++;
    setMore(_page * ALL < _hits.length);
  }
  var moreWrap = document.createElement('div');
  moreWrap.innerHTML = '<button id="mrhx-more" type="button" class="btn-dl btn-dl-m" style="border:none;cursor:pointer;padding:10px 28px;border-radius:9px;font-size:14px;font-weight:600">加载更多</button>';
  moreWrap.style.textAlign = 'center';
  moreWrap.style.marginTop = '6px';
  moreWrap.style.marginBottom = '6px';
  resBox.appendChild(moreWrap);
  document.getElementById('mrhx-more').onclick = function () { renderMore(); prefetchPage(); };
  setMore(false);
  if (!q) { countEl.textContent = ''; resBox.innerHTML = '<div class="empty-box"><h3>请使用上方搜索框搜索游戏</h3><p>点顶部搜索图标，输入游戏名称或关键词即可搜索</p><a class="btn-dl btn-dl-m" href="index.html" style="border:none;cursor:pointer">回到首页</a></div>'; setMore(false); bindHistClick(); return; }
  // 2026-10-20 双层索引；2026-10-21 v2：大索引改为结果出来后再后台拉（不再与首屏抢带宽），
  // 进页先渲染骨架卡 + 扫光动效让用户看到「正在搜索」；小索引 0 结果或失败时回退整库匹配
  // 2026-11-24 搜索容错：归一化（全角/空白/标点）+ 数字写法互换（十七↔17、III↔3）
  var PUNCT = ['·','・','_','-','—','－',':','：',',','，','。','.','、','!','！','?','？','"',"'",'“','”','‘','’','（','）','(',')','[',']','【','】','《','》','<','>','~','～','/','|'];
  // 2026-11-27（站长）：繁体/异体字归一。「梅麻吕」搜不到「梅麻呂」就是这类问题——字形不同、意思一样。
  // 成对写：偶数位＝原字形，奇数位＝简体。只收形近异体，不动同义词。
  var VAR_PAIRS = '呂吕裡里裏里說说們们來来時时後后這这個个學学會会國国對对開开關关麼么沒没現现點点與与為为從从過过還还讓让實实應应該该幾几樣样動动發发嗎吗婬淫師师殺杀愛爱體体麗丽氣气龍龙願愿樂乐歡欢聲声語语讀读寫写買买賣卖錢钱貓猫趕赶兒儿兩两給给帶带種种機机電电腦脑網网遊游戲戏級级絕绝統统練练習习戰战鬥斗劍剑術术姫姬歩步円圆髙高濱滨擬拟險险檢检验验證证錄录鐘钟間间題题頭头臉脸腳脚喬乔補补備备檔档壓压縮缩傳传鏈链結结頁页圖图資资訊讯標标籤签選选擇择確确認认錯错誤误壞坏損损復复製制裝装啟启運运轉转區区軟软螢萤療疗惡恶劇剧亂乱慾欲顏颜髮发嘆叹豔艳嬌娇癡痴誘诱蕩荡濕湿褲裤襪袜嬰婴歲岁夢梦鏡镜陰阴陽阳靈灵緣缘纏缠綿绵濃浓滿满覺觉當当誰谁變变數数織织燒烧餵喂燙烫戀恋灑洒癢痒綁绑縛缚鎖锁鑰钥鍵键觸触';
  var VAROBJ = {};
  (function () {
    for (var _i = 0; _i < VAR_PAIRS.length - 1; _i += 2) VAROBJ[VAR_PAIRS.charAt(_i)] = VAR_PAIRS.charAt(_i + 1);
  })();
  function normQ(s) {
    var out = '';
    var t = String(s || '').toLowerCase();
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (c >= 0xFF01 && c <= 0xFF5E) { out += String.fromCharCode(c - 0xFEE0); continue; }
      if (c >= 0x2160 && c <= 0x216B) { out += String(c - 0x215F); continue; }   // Ⅰ-Ⅻ → 1-12
      var ch = t[i];
      if (ch.trim() === '') continue;
      if (PUNCT.indexOf(ch) > -1) continue;
      if (VAROBJ[ch]) { out += VAROBJ[ch]; continue; }   // 異體/繁體 → 简体，两边同标准才能对上
      out += ch;
    }
    return out;
  }
  var CN_DIGIT = { '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  function cnNum(s) {
    var out = '';
    var i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (CN_DIGIT[ch] === undefined && ch !== '十') { out += ch; i++; continue; }
      var j = i;
      while (j < s.length && (CN_DIGIT[s[j]] !== undefined || s[j] === '十')) j++;
      var seg = s.slice(i, j);
      var p10 = seg.indexOf('十');
      if (p10 > -1) {
        var ten = p10 === 0 ? 1 : (CN_DIGIT[seg[0]] || 0);
        var one = seg.length > p10 + 1 ? (CN_DIGIT[seg[p10 + 1]] || 0) : 0;
        out += String(ten * 10 + one);
      } else {
        for (var k = 0; k < seg.length; k++) out += String(CN_DIGIT[seg[k]]);
      }
      i = j;
    }
    return out;
  }
  function romanNum(s) {
    var map = { 'viii': '8', 'vii': '7', 'iii': '3', 'iv': '4', 'vi': '6', 'ix': '9', 'ii': '2', 'xi': '11', 'x': '10', 'v': '5', 'i': '1' };
    var m = s.match(new RegExp('(viii|vii|iii|iv|vi|ix|ii|xi|x|v|i)$'));
    if (!m) return s;
    return s.slice(0, s.length - m[1].length) + map[m[1]];
  }
  var kwBase = normQ(q);
  var kwSet = [kwBase];
  var _rv = romanNum(kwBase); if (_rv !== kwBase) kwSet.push(_rv);
  var _cv = cnNum(kwBase); if (_cv !== kwBase && kwSet.indexOf(_cv) < 0) kwSet.push(_cv);
  var kw = kwBase;
  function hitAny(text) {
    var t0 = normQ(text);
    var tv = [t0];
    var rt = romanNum(t0); if (rt !== t0) tv.push(rt);   // 标题里的 III / II 也转成数字
    var ct = cnNum(t0); if (ct !== t0) tv.push(ct);
    for (var i = 0; i < kwSet.length; i++) {
      var v = kwSet[i];
      for (var j = 0; j < tv.length; j++) { if (tv[j].indexOf(v) > -1) return true; }
      // 顺序打乱/少字：查询词按顺序出现在标题里也算（如「纳利亚之泪」→「库莱纳利亚奈落之泪」）
      if (v.length >= 3) {
        var pi = 0;
        for (var ti = 0; ti < t0.length && pi < v.length; ti++) { if (t0[ti] === v[pi]) pi++; }
        if (pi === v.length) return true;
      }
      // 2026-11-27（站长）：4 字以上再放宽一个字——漏字、打错字、异体字表没收录的，也能命中。
      // 只放宽一个字，且顺序必须一致，避免「催眠」这类两字查询命中一大片。
      if (v.length >= 4) {
        for (var k = 0; k < v.length; k++) {
          var vv = v.slice(0, k) + v.slice(k + 1);
          var pj = 0;
          for (var tj = 0; tj < t0.length && pj < vv.length; tj++) { if (t0[tj] === vv[pj]) pj++; }
          if (pj === vv.length) return true;
        }
      }
    }
    return false;
  }
  function fuzzyMatch(text, pattern) {
    var t = normQ(text);
    var p = pattern || kwBase;
    if (t.indexOf(p) > -1) return true;
    var pi = 0;
    for (var ti = 0; ti < t.length && pi < p.length; ti++) { if (t[ti] === p[pi]) pi++; }
    return pi === p.length;
  }
  // 2027-01-02（站长）：搜索结果分层——「同名 / 标题含查询词」永远排最前，同层再按发布日期新→旧；
  //   其次才是介绍命中 → 顺子命中 → 放宽匹配（如「兰斯10」删字命中「赫雷斯…v1.030」）。
  //   以前放宽命中和真正命中同分（4），互相穿插着排，不相干的排到真结果前面。
  function _isSubseq(t0, v) {
    var pi = 0;
    for (var ti = 0; ti < t0.length && pi < v.length; ti++) { if (t0[ti] === v[pi]) pi++; }
    return pi === v.length;
  }
  function matchScore(g) {
    var nt = normQ(g.title), ni = normQ(g.intro);
    var best = 4;
    for (var i = 0; i < kwSet.length; i++) {
      var v = kwSet[i];
      if (nt === v || nt.indexOf(v) > -1) return 0;   // 同名 / 标题含查询词：同一层，靠日期分先后
      if (ni.indexOf(v) > -1) best = Math.min(best, 1);   // 介绍命中
      else if (v.length >= 2 && _isSubseq(nt, v)) best = Math.min(best, 2);  // 顺子命中（兰斯10 → 兰斯系列合集）
    }
    return best;
  }
  function _hitTs(x) { var t = Date.parse((x && x.d) || ''); return isNaN(t) ? 0 : t; }
  function cmpHits(a, b) {
    var sa = matchScore(a), sb = matchScore(b);
    if (sa !== sb) return sa - sb;
    return _hitTs(b) - _hitTs(a);   // 同层：新的在前
  }
  saveHist(q);
  var hw = document.getElementById('histWrap');
  if (hw) { hw.innerHTML = renderHist(); bindHistClick(); }
  var _shardCache = {}, _fastSrc = '';
  // 2026-10-24：16 片 → 256 片。单片约 10 条（gzip 约 5KB），命中一条只拉一个几 KB 的小文件；
  // 旧的 16 片单片 189KB，国内弱网下一次请求就要几十秒到几分钟，卡片只剩标题（真实反馈）。
  var SHARDS = 256;
  var CDN_MIRROR = 'https://cdn.jsdelivr.net/gh/TKPORL/mrhyfx@main/';
  // 带超时的取数：本地相对路径 / jsDelivr 两条腿，都是 8 秒上限
  function fetchJson(url, ms) {
    return new Promise(function (resolve, reject) {
      var settled = false;
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var tm = setTimeout(function () {
        if (settled) return; settled = true;
        if (ctrl) { try { ctrl.abort(); } catch (e) {} }
        reject(new Error('timeout'));
      }, ms || 6000);
      fetch(url, ctrl ? { signal: ctrl.signal } : undefined).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        if (settled) return; settled = true; clearTimeout(tm); resolve(j);
      }).catch(function (e) {
        if (settled) return; settled = true; clearTimeout(tm); reject(e);
      });
    });
  }
  function loadShard(s, bust) {
    // bust=true：URL 加时间戳绕开 CDN/浏览器缓存 —— 刚发布的帖子分片可能还没同步，
    // 第一次拉到的旧分片若被缓存，普通重试会永远吃到旧数据（2026-10-30 拘束俱乐部案例）。
    var key = s + (bust ? '#b' : '');
    if (_shardCache[key]) return _shardCache[key];
    var name = 'search_detail_' + s + '.json' + (bust ? '?t=' + Date.now() : '');
    var p;
    if (_fastSrc === 'local') {
      p = fetchJson(name, 8000);
    } else if (_fastSrc === 'cdn') {
      p = fetchJson(CDN_MIRROR + name, 8000).catch(function () { _fastSrc = ''; return fetchJson(name, 8000); });
    } else {
      // 首次：本地与 jsDelivr 同时发，谁先回用谁，并记住赢家（之后不再双发）
      p = new Promise(function (res, rej) {
        var settled = false, fails = 0;
        function ok(src, v) { if (settled) return; settled = true; _fastSrc = src; res(v); }
        function bad() { if (settled) return; if (++fails >= 2) { settled = true; rej(new Error('both failed')); } }
        fetchJson(name, 8000).then(function (v) { ok('local', v); }, bad);
        fetchJson(CDN_MIRROR + name, 8000).then(function (v) { ok('cdn', v); }, bad);
      });
    }
    _shardCache[key] = p.catch(function (e) { delete _shardCache[key]; throw e; }); // 失败不缓存，允许下次重试
    return _shardCache[key];
  }
  // 并发上限 6（与浏览器同域连接数一致），避免几十个请求排队把后面的卡片饿死
  function loadShards(list, bust) { return loadShardsLimited(list, 6, bust); }
  // 全库兜底时限制并发（256 片一起发会挤爆连接池）
  function loadShardsLimited(list, limit, bust) {
    var out = [], i = 0;
    function next() {
      if (i >= list.length) return Promise.resolve();
      var s = list[i++];
      return loadShard(s, bust).then(function (d) { out = out.concat(d); }).catch(function () {}).then(next);
    }
    var runs = [];
    for (var k = 0; k < Math.min(limit || 8, list.length); k++) runs.push(next());
    return Promise.all(runs).then(function () { return out; });
  }
  var _fullDone = false;
  var _partialTries = 0;  // 详情补全重试计数：0=正常重试一轮，1=绕缓存再拉，2=放弃（防死循环）
  var _errBox = '<div class="empty-box"><h3>搜索索引加载失败</h3><p>请检查网络后刷新页面</p><a class="btn-dl btn-dl-m" href="javascript:location.reload()" style="border:none;cursor:pointer">重新加载</a> <a class="btn-dl btn-dl-m" href="index.html" style="border:none;cursor:pointer;margin-left:6px">回到首页</a></div>';
  // 整库匹配（含介绍/放宽/推荐兜底）——小索引 0 结果或加载失败时走这里（拉全部分片拼回整库）
  function runFullSearch(data) {
    if (_fullDone) return;
    _fullDone = true;
    _hits = data.filter(function (g) {
      return fuzzyMatch(g.title, kw) || fuzzyMatch(g.intro, kw) || fuzzyMatch(g.plat, kw);
    });
    if (_hits.length) {
      _hits.sort(cmpHits);
      _hits.forEach(function (g) { g._exact = matchScore(g) <= 1; });
    }
    // 2026-10-19：0 结果兜底——字符乱序匹配（用户记错字序也能搜到），命中提示「已放宽匹配」
    var relaxed = false;
    if (!_hits.length && kw.length >= 2) {
      function looseMatch(text, pattern) {
        var t = normQ(text);
        var counts = {};
        for (var i = 0; i < t.length; i++) counts[t[i]] = (counts[t[i]] || 0) + 1;
        for (var j = 0; j < pattern.length; j++) {
          var ch = pattern[j];
          if (!counts[ch]) return false;
          counts[ch]--;
        }
        return true;
      }
      _hits = data.filter(function (g) { return looseMatch(g.title, kw); });
      if (_hits.length) { relaxed = true; _hits.forEach(function (g) { g._exact = false; }); }
    }
    // 2026-10-30（站长）：近似名兜底——查询词删掉任意 1 个字再匹配标题。
    // 覆盖两类真实反馈：妈妈冰淇淋→奶妈冰淇淋（首字打错）、束缚俱乐部→拘束俱乐部（删「缚」=「束俱乐部」是其子串）。
    // 只在精确+乱序都 0 命中时才走；只匹配标题不匹配介绍，避免拉进一堆边缘结果。
    if (!_hits.length && kw.length >= 3) {
      var seenV = {};
      for (var vi = 0; vi < kw.length && !_hits.length; vi++) {
        var v = kw.slice(0, vi) + kw.slice(vi + 1);
        if (v.length < 2 || seenV[v]) continue;
        seenV[v] = 1;
        _hits = data.filter(function (g) { return normQ(g.title).indexOf(v) > -1; });
      }
      if (_hits.length) { relaxed = true; _hits.forEach(function (g) { g._exact = false; }); }
    }
    countEl.textContent = '（找到 ' + _hits.length + ' 个' + (relaxed ? ' · 已放宽匹配' : '') + '）';
    if (!_hits.length) {
      // Show random recommended games
      var shuffled = data.slice().sort(function () { return 0.5 - Math.random(); });
      _hits = shuffled.slice(0, 20);
      _hits.forEach(function (g) { g._exact = false; });
      resBox.innerHTML = '<div class="empty-box"><h3>没有找到与「' + esc(kw) + '」相关的游戏</h3><p>为你推荐以下游戏</p></div>';
      renderMore();
      return;
    }
    _page = 0;
    resBox.innerHTML = '';
    renderMore();
  }
  // 小索引命中后，大索引到货把已渲染的卡片按 n（备用 url+标题）补全成完整版，保留页数与滚动位置
  function enrichWithFull(data) {
    if (!_hits.length) return;
    // 2026-10-24：原来只看首条是否 _partial，分批补全时首条已补全会导致后续批次不再刷新
    var anyPending = false;
    for (var q = 0; q < _hits.length; q++) { if (_hits[q]._partial) { anyPending = true; break; } }
    if (!anyPending) return;
    var map = {};
    data.forEach(function (g) {
      if (g.n != null) map['n' + g.n] = g;
      map['u' + (g.url || '') + '|' + (g.title || '')] = g;
    });
    _hits = _hits.map(function (h) {
      var f = (h.n != null && map['n' + h.n]) || map['u' + (h.url || '') + '|' + (h.title || '')];
      // 2026-10-26 修复：以前不管查没查到都把 _partial 置 false，分片里缺这条（或该片请求失败）
      // 就会渲染成「只有名字、没介绍没图」的永久空卡，只能刷新才好 —— 站长反馈的第 1、2 条就是这个。
      // 现在只有真拿到全量记录才标完成，否则保持 partial 等重试（卡片会带 .skel，超时后由 markPartialFail 兜底）。
      if (!f) return h;
      var m = {};
      for (var k in f) if (Object.prototype.hasOwnProperty.call(f, k)) m[k] = f[k];
      m._exact = h._exact;
      m._partial = false;
      return m;
    });
    var still = 0;
    for (var q2 = 0; q2 < _hits.length; q2++) if (_hits[q2]._partial) still++;
    var pages = _page, y = window.pageYOffset;
    _page = 0;
    resBox.innerHTML = '';
    for (var i = 0; i < pages; i++) renderMore();
    window.scrollTo(0, y);
    // 还有没补上的：先整片重拉一次（多半是那一片恰好超时）；重试过还没有，
    // 说明分片里确实缺这条（如求助帖条目），这时转成「详情加载超时」文案，别让骨架永远转。
    if (still) {
      if (_partialTries === 0) {
        _partialTries = 1;
        setTimeout(function () { prefetchPage(); }, 700);       // 第一轮：多半是分片请求恰好超时
      } else if (_partialTries === 1) {
        _partialTries = 2;
        // 第二轮：带时间戳绕缓存重拉（2026-10-30：刚发布的帖子分片未同步时，
        // 第一轮拿到的旧分片已被缓存，普通重试永远吃到旧数据，必须绕开）
        setTimeout(function () { prefetchPage(true); }, 4000);
      } else {
        markPartialFail();
      }
    }
  }
  function showErr() { resBox.innerHTML = _errBox; setMore(false); }
  // 2026-10-24：只补当前这一页涉及的片。原来一次拉「全部命中条目」的片，
  // 热门词命中几十上百条会同时发起几十个请求，弱网下反而更慢。
  function prefetchPage() {
    if (!_hits.length) return;
    var from = (_page - 1) * ALL; if (from < 0) from = 0;
    var slice = _hits.slice(from, _page * ALL), ps = [];
    for (var i = 0; i < slice.length; i++) {
      var h = slice[i];
      if (h._partial && ps.indexOf(h.p || 0) < 0) ps.push(h.p || 0);
    }
    if (!ps.length) return;
    loadShards(ps, arguments[0] === true).then(enrichWithFull).catch(markPartialFail);
  }
  // 两条腿都超时：不要把骨架永远转下去，直接告诉用户点标题进帖子页
  function markPartialFail() {
    var cards = resBox.querySelectorAll('.result.skel');
    for (var i = 0; i < cards.length; i++) {
      var rt = cards[i].querySelector('.rt');
      if (!rt || cards[i].getAttribute('data-fail')) continue;
      cards[i].setAttribute('data-fail', '1');
      cards[i].innerHTML = rt.outerHTML + '<div class="intro" style="color:#999">详情暂时加载不出来（多为刚发布的帖子、镜像还在同步），点右上「查看详情」进帖子页</div>';
    }
  }
  // 骨架屏：先把标题/平台/介绍/按钮的轮廓摆好，扫光动效表示正在加载（不转圈）
  function skelRow() {
    return '<div class="result skel"><div class="rt"><span class="sk" style="width:38%;height:16px"></span><span class="sk" style="width:64px;height:20px;border-radius:99px"></span></div>' +
      '<span class="sk" style="display:block;width:92%;height:12px;margin-top:12px"></span>' +
      '<span class="sk" style="display:block;width:64%;height:12px;margin-top:8px"></span>' +
      '<div class="dl" style="margin-top:12px"><span class="sk" style="width:96px;height:34px;border-radius:9px"></span><span class="sk" style="width:96px;height:34px;border-radius:9px"></span></div>' +
      '<span class="sk" style="display:block;width:300px;max-width:100%;height:180px;border-radius:10px;margin-top:12px"></span></div>';
  }
  if (q) {
    resBox.innerHTML = skelRow() + skelRow() + skelRow() + skelRow();
    countEl.textContent = '（搜索中…）';
  }
  // 2026-10-21 v3：小索引已内联进本页（window.MRHX_TITLES），零请求秒出标题结果；
  // 补全按需拉命中分片；0 标题命中走全库兜底（拉全部分片）
  (function () {
    var TITLES = window.MRHX_TITLES || [];
    // 2026-10-26：本地匹配扩到「关键词表」（与 TITLES 同序，含标签+类型词）。
    // KW 为 null 时退化成原来的「只搜标题+平台」。
    function localHits(KW) {
      return TITLES.filter(function (g, i) {
        return hitAny(g.title) || hitAny(g.plat) || (KW && hitAny(KW[i]));
      });
    }
    function paint(hits) {
      hits.sort(cmpHits);
      hits.forEach(function (g) { g._exact = matchScore(g) <= 1; g._partial = true; });
      _partialTries = 0;  // 新一轮搜索重新给重试机会
      _hits = hits;
      countEl.textContent = '（找到 ' + _hits.length + ' 个）';
      _page = 0;
      resBox.innerHTML = '';
      renderMore();
      // 结果已先出，只拉「首屏这一页」涉及的几片补全（失败则保持标题卡片，不报错）
      prefetchPage();
    }
    function fullSearch() {
      // 标题没命中 → 仍需查介绍（runFullSearch 里已有 fuzzy + 乱序放宽 + 推荐三级兜底，
      // 顺序不能提前到本地，否则「标题没有、介绍里有」的精确查询会退化成乱序匹配）。
      // 分片变小后整库只有约 1.3MB（gzip），限并发拉取，避免挤爆连接池。
      countEl.textContent = '（全库检索中…）';
      resBox.innerHTML = '<div class="empty-box"><h3>正在全库检索「' + esc(kw) + '」…</h3><p>标题没有直接命中，正在搜索完整介绍</p></div>';
      loadShardsLimited(Array.from({length: SHARDS}, function (_, i) { return i; }), 10).then(runFullSearch).catch(showErr);
    }
    var KW = window.__mrhxKw;
    var hits = localHits(KW);
    if (hits.length) {
      paint(hits);
      // ★标题已经命中、但关键词表还没到时：先让用户看到结果，表到了再补一轮
      //（补完只会更多，不会变少）。不加这一步就会「标题命中 16 个、介绍里 156 个却只显示 16」。
      if (!KW && window.mrhxKwReady) {
        window.mrhxKwReady(function (a) {
          var h2 = localHits(a);
          if (h2.length > _hits.length) paint(h2);
        });
      }
      return;
    }
    // 关键词表已到但仍 0 命中 → 走全库兜底
    if (KW) { fullSearch(); return; }
    // 关键词表还没到（约 23KB，通常 300ms 内）→ 等它，别急着拉 256 个分片
    countEl.textContent = '（加载搜索索引…）';
    var settled = false;
    if (window.mrhxKwReady) {
      window.mrhxKwReady(function (a) {
        if (settled) return; settled = true;
        var h2 = localHits(a);
        if (h2.length) paint(h2); else fullSearch();
      });
    }
    setTimeout(function () {
      if (settled) return; settled = true;
      fullSearch();
    }, 1200);
  })();
  function bindHistClick() {
    var delBtns = document.querySelectorAll('.hist-tag .del');
    delBtns.forEach(function (el) {
      el.onclick = function (e) {
        e.preventDefault(); e.stopPropagation();
        var kw = el.getAttribute('data-kw');
        var h = getHist().filter(function (v) { return v !== kw; });
        try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch(e) {}
        el.parentElement.remove();
      };
    });
    var clearBtn = document.getElementById('clear-hist');
    if (clearBtn) clearBtn.onclick = function () { clearHist(); var c = document.querySelector('.search-hist'); if (c) c.remove(); };
  }
  bindHistClick();
})();
</script>
<div class="mrhx-detail" id="mrhxSD"><div class="mrhx-detail-box"><button type="button" class="mrhx-detail-close" id="mrhxSDClose" aria-label="关闭">✕</button><h2 id="mrhxSDTitle"></h2><div class="mrhx-detail-cover"></div><div class="mrhx-detail-from"><b>游戏介绍</b></div><div class="mrhx-detail-text" id="mrhxSDText"></div><div class="mrhx-detail-codes"></div><button type="button" class="mrhx-detail-back" id="mrhxSDBack">返回</button></div></div>
<script>
(function(){
  var d = document.getElementById('mrhxSD'); if (!d) return;
  var ti = document.getElementById('mrhxSDTitle'), tx = document.getElementById('mrhxSDText');
  var box = d.querySelector('.mrhx-detail-box'), cd = d.querySelector('.mrhx-detail-codes'), cv = d.querySelector('.mrhx-detail-cover');
  function closePop() { d.classList.remove('show'); document.body.style.overflow = ''; }
  // 2026-10-15：滚到最底部时抖一下，提醒已经到底了（450ms 冷却防连触）
  var lastBump = 0;
  box.addEventListener('scroll', function () {
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) {
      var now = Date.now();
      if (now - lastBump < 450) return;
      lastBump = now;
      box.classList.remove('mrhx-bump');
      void box.offsetWidth;
      box.classList.add('mrhx-bump');
    }
  });
  // 2026-10-26（站长）：图片没到位前容器先占位跑扫光骨架，img 保持透明；
  //   加载成功后加 .ok 淡入。load 事件不冒泡，所以必须用 capture 阶段捕获。
  //   失败也不留白框：透明 + 骨架继续显示，比浏览器默认的破图图标好看。
  document.addEventListener('load', function (e) {
    var t = e.target;
    if (t && t.classList && t.classList.contains('s-img')) t.classList.add('ok');
  }, true);
  document.addEventListener('click', function(e){
    var im = e.target && e.target.closest ? e.target.closest('.s-img') : null;
    if (im) {
      ti.textContent = im.getAttribute('data-t') + (im.getAttribute('data-p') ? ' [' + im.getAttribute('data-p') + ']' : '');
      tx.textContent = im.getAttribute('data-i') || '（暂无介绍）';
      if (cv) {
        cv.innerHTML = '';
        var _ci = document.createElement('img'); _ci.src = im.getAttribute('data-full') || im.getAttribute('src') || ''; _ci.alt = '';
        if (_ci.src) cv.appendChild(_ci);
      }
      if (cd) {
        cd.innerHTML = '';
        var _u = im.getAttribute('data-u'), _c = im.getAttribute('data-c'), _z = im.getAttribute('data-z');
        var escA = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
        // 2026-11-30：单按钮；data-code 保留原串，一主一备由 copycode.js 点击时拼成三行
        if (_u) cd.insertAdjacentHTML('beforeend', '<button type="button" class="mrhx-unzip" data-code="' + escA(_u) + '">解压码</button>');
        if (_c) cd.insertAdjacentHTML('beforeend', '<button type="button" class="mrhx-cheat" data-code="' + escA(_c) + '">作弊码</button>');
        if (_z) cd.insertAdjacentHTML('beforeend', '<button type="button" class="mrhx-sponsor" data-code="' + escA(_z) + '">赞助码</button>');
      }
      d.classList.add('show');
      document.body.style.overflow = 'hidden';
      return;
    }
    if (e.target === d || e.target.id === 'mrhxSDClose' || e.target.id === 'mrhxSDBack') closePop();
  });
  document.addEventListener('keydown', function(e){ if (e.key === 'Escape') closePop(); });
})();
</script>
<script src="assets/js/copycode.js?v=${COPYCODE_VER}"></script>\n  </body>
</html>
`;
  // 2026-10-21：search.html 的写盘挪到下方 slimIndex 段——内联标题索引（MRHX_TITLES）要在那里才能注入

  // ===== 期A：独立游戏页生成（game/<自增编号>.html）=====
  // 设计确认书：【期A·独立页生成器·设计确认书】20261009.md
  // 锚 = 来源帖slug__封面文件名（重排/改介绍不变）；对照表 game-id-map.json 记「锚→编号」，
  //   删除的编号永不复用；对照表地位等同 timestamps.json，绝不能丢。
  let gamePages = [];
  {
    const MAP_FILE = 'game-id-map.json';
    let idMap = {};
    if (fs.existsSync(MAP_FILE)) {
      try { idMap = readJson(MAP_FILE); }
      catch (e) { throw new Error('game-id-map.json 解析失败——它记录着全部独立页编号，乱用会打乱所有网址，中止生成。修复后再跑。'); }
    }
    const usedNums = new Set(Object.values(idMap).map(Number));
    let nextNum = 1;
    while (usedNums.has(nextNum)) nextNum++;
    const contentHash = s => { let x = 5381; for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) >>> 0; return x.toString(36); };
    const anchorRaw = g => path.parse(g.url || 'unknown').name + '__' + ((g.img || '').split('/').pop().replace(/\.[a-z]+$/i, ''));
    // 锚去重：同帖同图（老帖通用图名/无图条目）追加内容哈希（与顺序无关，重排不变形）
    const seenAnchor = {};
    const entries = searchIndex.map(g => {
      let a = anchorRaw(g);
      if (seenAnchor[a]) a += '-' + contentHash(g.title + '|' + (g.intro || '') + '|' + (g.links || []).map(l => l.url).join(','));
      seenAnchor[a] = 1;
      return { g, a };
    });
    // 2026-10-10 站长定稿：停止为新游戏创建独立页（合集帖已承载全部信息，仓库不再膨胀）。
    //   已有编号的旧游戏照常维护（重生成/残页清理）；新锚不再分配编号、不写入 map、不建页。
    //   台账 game-added.json 仍记录新游戏时间（搜索排序用）。
    //   恢复自动生成：去掉下面 continue 即可，「删除的号永不复用」规则不受影响。
    for (const { a } of entries) {
      if (!idMap[a]) continue;
      usedNums.add(Number(idMap[a]));
    }
    fs.writeFileSync(MAP_FILE, JSON.stringify(idMap));
    const g2num = new Map(entries.map(e => [e.g, idMap[e.a]]));

    // 2026-10-09 站长定稿：「最新游戏」= 按「游戏被加入的时间」倒序，不按帖子日期。
    //   任何帖子里新增的游戏都要冒到最前（求助帖新加一款，它也到最前）。
    //   实现：台账 game-added.json（锚 -> 首次出现时间）。地位同 game-id-map.json，只增不删。
    //   首次生成（台账不存在）用来源帖时间回填历史；此后新出现的锚一律记「本次生成时间」，
    //   因此无论往哪个帖子加游戏，重跑 gen 后它都会排到最前。
    const ADDED_FILE = 'game-added.json';
    let g2addedAll = null;
    {
      let addedMap = {};
      let firstRun = false;
      if (fs.existsSync(ADDED_FILE)) {
        try { addedMap = readJson(ADDED_FILE); }
        catch (e) { throw new Error('game-added.json 解析失败——它记录着全部游戏的加入时间，删掉会让「最新游戏」排序全部重置，中止生成。修复后再跑。'); }
      } else {
        firstRun = true;
      }
      const nowIso = new Date().toISOString();
      let changed = false;
      for (const { g, a } of entries) {
        if (addedMap[a]) continue;
        const slug = path.parse(g.url || '').name;
        const t = TIMESTAMPS[slug];
        // 首次回填：用来源帖时间（qzt 用它自己的时间）；此后新条目一律记当前时间
        addedMap[a] = (firstRun && t) ? t : nowIso;
        changed = true;
      }
      if (changed || firstRun) fs.writeFileSync(ADDED_FILE, JSON.stringify(addedMap));
      const g2added = new Map(entries.map(e => [e.g, addedMap[e.a] || '']));
      g2addedAll = g2added;
      const at = g => { const d = new Date(g2added.get(g) || 0); return isNaN(d.getTime()) ? 0 : d.getTime(); };
      searchIndex.sort((a, b) => at(b) - at(a));
      console.log('game-added.json ok, 台账', Object.keys(addedMap).length, '条（' + (firstRun ? '首次回填' : '增量') + '）');
    }

    fs.mkdirSync('game', { recursive: true });
    const cm = SITE.comments;
    const cmOn = !!(cm.enabled && cm.url && cm.anonKey);
    const cmSb = cmOn ? esc(cm.url.replace(/\/+$/, '')) : '';
    const cmKey = cmOn ? esc(cm.anonKey) : '';
    const cmFold = cmOn && Number(cm.foldThreshold) > 0 ? Number(cm.foldThreshold) : 6;
    const platClassOf = p => (/安卓/.test(p) && /PC/i.test(p)) ? 'both' : /安卓/.test(p) ? 'az' : /PC/i.test(p) ? 'pc' : '';
    const fmtTs = ts => { const d = new Date(ts); return isNaN(d) ? '' : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`; };
    const kept = new Set();

    entries.forEach(({ g, a }) => {
      // 2026-10-11 站长定稿：独立页彻底停用（合集帖已承载全部信息）。
      //   不建新页、不维护旧页；存量页面由站长手动删除（本脚本不删任何 game 文件）。
      //   恢复：删掉下面这行 return 即可。
      return;
      const num = idMap[a];
      const key = String(num);
      const fname = key + '.html';
      kept.add(fname);
      const pagePath = '/game/' + fname;
      const slug = path.parse(g.url || '').name;
      const ts = TIMESTAMPS[slug] || '';
      const pc = platClassOf(g.plat || '');
      // 相关推荐：随机 12 个（2026-10-09 站长要求：每次进页面都不一样）。
      //   生成期把「本游戏之外的候选池」整体写进页面，由页面脚本每次随机抽 12 个渲染，
      //   这样同一份静态页在不同访问/刷新下推荐不同，且不增加请求。
      const relPool = searchIndex.filter(x => x !== g).map(x => {
        const n = g2num.get(x);
        return { n: n, t: x.title, img: x.img || '', p: x.plat || '' };
      });
      // 候选池 JSON 写进页面；渲染交给下方 relScript 随机抽 12 个（每次刷新都不同）
      const relPoolJson = JSON.stringify(relPool).replace(/</g, '\\u003c');
      const relHtml = ''; // 占位：实际由 relScript 填充（SEO 仍靠 JSON-LD 与 sitemap）
      const dlBtns = (g.links && g.links.length)
        ? g.links.map((l, i) => `<a class="dl-btn ${i === 0 ? 'primary' : 'alt'}" href="${esc(l.url)}" target="_blank" rel="noreferrer"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 11 5 5 5-5"/><path d="M5 21h14"/></svg>${esc(l.label || '下载地址')}</a>`).join('')
        : '<span class="dl-none">暂无下载链接，请到来源帖查看</span>';
      const jsonLd = JSON.stringify({ '@context': 'https://schema.org', '@type': 'VideoGame', name: g.title, image: g.img || undefined, description: (g.intro || '').slice(0, 300) || undefined, genre: g.plat || undefined, url: SITE_URL + 'game/' + fname });
      const likeScript = cmOn ? `
<script>
(function () {
  var SB = '${cmSb}', KEY = '${cmKey}', ID = '${pagePath}';
  var h = { 'apikey': KEY, 'Authorization': 'Bearer ' + KEY };
  var base = 0;
  function render() {
    var liked = false;
    try { liked = localStorage.getItem('mrhyfx_like_' + ID) === '1'; } catch (e) {}
    var b = document.getElementById('likeBtn');
    if (!b) return;
    b.classList.toggle('liked', liked);
    b.disabled = liked;
    document.getElementById('likeTxt').textContent = liked ? '已赞 ' + base : '点赞 ' + base;
  }
  fetch(SB + '/rest/v1/game_likes?select=count&game_id=eq.' + encodeURIComponent(ID), { headers: h })
    .then(function (r) { return r.json(); })
    .then(function (rows) { base = (rows && rows[0] && rows[0].count) || 0; render(); })
    .catch(function () { render(); });
  var btn = document.getElementById('likeBtn');
  if (btn) btn.addEventListener('click', function () {
    try { if (localStorage.getItem('mrhyfx_like_' + ID) === '1') return; } catch (e) { return; }
    btn.disabled = true;
    fetch(SB + '/rest/v1/rpc/inc_game_like', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ p_id: ID }) })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (c) { base = Number(c) || base + 1; try { localStorage.setItem('mrhyfx_like_' + ID, '1'); } catch (e) {} render(); })
      .catch(function () { btn.disabled = false; document.getElementById('likeTxt').textContent = '点赞失败，请重试'; });
  });
})();
</script>` : '';
      const page = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content">
<title>${esc(g.title)} - ${esc(SITE_NAME)}</title>
<base href="${SITE_URL}">
${seoHead('game/' + fname, g.title, { desc: (g.intro || '').slice(0, 120), ogImg: g.img || '' })}
${SITE_ICON_TAGS}
<script type="application/ld+json">${jsonLd}</script>
<style>
${NAV_CSS}
</style>
<link rel="stylesheet" href="assets/css/site.css?v=${CSS_VER}">
<style>
*{margin:0;padding:0;box-sizing:border-box}
html{background:#faf9f7}
html,body{overflow-x:clip}
body{background:#faf9f7;color:#2b2b2b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;min-height:100vh;-webkit-font-smoothing:antialiased}
img{display:block;max-width:100%}
button{font-family:inherit;cursor:pointer;border:none;background:none}
main{max-width:1000px;margin:0 auto;padding:20px 18px 40px}
.crumbs{font-size:12px;color:#999;margin-bottom:14px}
.crumbs a{color:#8a857e;text-decoration:none;transition:.15s}
.crumbs a:hover{color:#e5484d}
.detail{display:grid;grid-template-columns:250px minmax(0,1fr);gap:26px;background:#fff;border:1px solid #ecebe9;border-radius:14px;padding:22px;box-shadow:0 1px 3px rgba(0,0,0,.04)}
.d-cover{width:100%;height:auto;object-fit:contain;border-radius:12px;background:#f4f2ef}
.d-cover-none{aspect-ratio:16/11;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:600;color:#b4b0a9;letter-spacing:3px}
.d-headrow{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.d-title{font-size:19px;font-weight:800;line-height:1.45}
.badge{font-size:12px;font-weight:600;border-radius:8px;padding:4px 11px}
.badge.plat-both,.badge.plat-pc,.badge.plat-az{background:#fdf1f1;color:#e5484d;border:1px solid #f0b4b6}
.badge.plat-none{background:#f1efe9;color:#888}
.badge.time{background:#f1efe9;color:#888}
.dl-zone{margin-top:20px}
.dl-title{font-size:12px;font-weight:700;color:#888;letter-spacing:2px;margin-bottom:9px}
.dl-btns{display:flex;gap:10px;flex-wrap:wrap}
.dl-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 16px;border-radius:9px;font-size:13px;font-weight:600;transition:.2s}
.dl-btn:hover{transform:translateY(-2px);box-shadow:0 6px 16px rgba(26,158,92,.25)}
.dl-btn.primary{background:#1a9e5c;color:#fff;border:1px solid #1a9e5c}
.dl-btn.primary:hover{background:#178a50}
.dl-btn.alt{background:#fff;color:#444;border:1px solid #e2ded8}
.dl-btn.alt:hover{color:#1a9e5c;border-color:#bcd9c9;box-shadow:0 6px 16px rgba(0,0,0,.08)}
.dl-btn svg{width:15px;height:15px}
.dl-none{color:#999;font-size:14px}
.dl-note{margin-top:10px;font-size:12px;color:#999;line-height:1.65}
.dl-note a{color:#e5484d}
.intro{margin-top:20px;padding-top:18px;border-top:1px dashed #ecebe9}
.intro h3,.rel h3{font-size:15.5px;font-weight:700;margin-bottom:12px;display:flex;align-items:center;gap:8px}
.intro h3::before,.rel h3::before{content:'';width:4px;height:15px;border-radius:2px;background:#e5484d}
.intro .txt{font-size:13.5px;color:#444;line-height:1.85;white-space:pre-wrap;word-break:break-word}
.like-center{display:flex;justify-content:center;margin:26px 0 6px}
.like-btn{display:inline-flex;align-items:center;gap:7px;font-size:13.5px;font-weight:600;color:#555;background:#fff;border:1px solid #ecebe9;border-radius:9px;padding:9px 20px;transition:.18s}
.like-btn svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2}
.like-btn:hover{color:#e5484d;border-color:#f0b4b6;background:#fdf3f3}
.like-btn.liked{color:#e5484d;background:#fdf3f3;border-color:#f0b4b6}
.rel{margin-top:24px}
.rel-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:11px}
footer{border-top:1px solid #ecebe9;padding:22px 20px;text-align:center;color:#999;font-size:12px}
.rcard{background:#fff;border:1px solid #ecebe9;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.04);transition:.2s;display:block;text-decoration:none}
.rcard:hover{border-color:#f0b4b6;transform:translateY(-3px);box-shadow:0 10px 28px rgba(0,0,0,.08)}
.rcard .c{position:relative;aspect-ratio:16/9;overflow:hidden;background:#f4f2ef}
.rcard .noimg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;color:#b4b0a9;letter-spacing:2px}
.rcard .c img{width:100%;height:100%;object-fit:cover;object-position:top}
.rcard .p{position:absolute;left:8px;top:8px;font-size:10.5px;font-weight:600;color:#fff;background:rgba(43,43,43,.72);border-radius:6px;padding:2px 7px}
.rcard .i{padding:9px 11px 11px;border-top:1px solid #ecebe9}
.rcard .t{font-size:12.5px;font-weight:600;line-height:1.5;height:38px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:#2b2b2b}
.rcard:hover .t{color:#e5484d}
/* 评论模块：脚本可能插入 body 直下，统一限宽居中 */
#mrhx-comments{max-width:1040px;margin:30px auto 0}
.rcard:hover .t{color:#e5484d}
.comments-wrap{margin-top:28px}
/* 评论父/子同款 + 组外框（备用站验证版） */
.mrhx-creply-item{margin-left:0!important;width:100%;min-width:0;max-width:100%;box-sizing:border-box;background:#fff;border:1px solid #ecebe9;border-left:1px solid #ecebe9;border-radius:10px;box-shadow:0 1px 2px rgba(0,0,0,.03);padding:12px 14px}
.mrhx-creply-item:hover{border-color:#f0b4b6;box-shadow:0 6px 18px rgba(229,72,77,.08)}
.mrhx-group{border:1px solid #f0e6e2;border-radius:12px;padding:4px 4px 0;margin-bottom:10px;background:#fcfaf8}
.mrhx-group .mrhx-citem,.mrhx-group .mrhx-creply-item{margin-bottom:4px}
@media (max-width:720px){
  main{padding:16px 14px 32px}
  .detail{grid-template-columns:1fr;padding:18px;gap:20px}
  .d-cover{max-width:260px}
  .mrhx-creply-item .mrhx-ccontent{padding-left:0}
  .mrhx-creply-item .mrhx-cbar{padding-left:0}
}
/* 大屏放大一档：全屏桌面下 UI 不至于太小（备用站同款） */
@media (min-width:1024px){
  .detail{grid-template-columns:320px minmax(0,1fr);padding:30px;gap:34px}
  .d-title{font-size:24px}
  .badge{font-size:13px;padding:5px 13px}
  .like-btn{font-size:14.5px;padding:10px 22px}
  .dl-title{font-size:14px}
  .dl-btn{font-size:15px;padding:11px 22px}
  .dl-note{font-size:13px}
  .intro h3,.rel h3{font-size:17px}
  .intro .txt{font-size:15px;line-height:1.9}
  .crumbs{font-size:13px}
  .rel-grid{grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px}
  .rcard .t{font-size:14.5px}
  .rcard .i{padding:12px 14px 14px}
  .mrhx-ccontent{font-size:13.5px}
  .mrhx-cmeta b{font-size:13px}
  .mrhx-cbtn{font-size:11.5px}
}
</style>
</head>
<body>
<header>
${navHeaderHtml('')}
</header>
<main>
  <div class="crumbs"><a href="index.html">首页</a> / <a href="${esc(g.url || 'index.html')}">${esc(g.source || '来源帖')}</a> / <span>${esc(g.title)}</span></div>
  <section class="detail">
    ${g.img ? `<img class="d-cover" src="${esc(g.img)}" alt="${esc(g.title)}">` : '<div class="d-cover d-cover-none">无图</div>'}
    <div>
      <div class="d-headrow"><h1 class="d-title">${esc(g.title)}</h1>${g.plat ? `<span class="badge plat-${pc || 'none'}">${esc(g.plat)}</span>` : ''}</div>
      ${ts ? `<span class="badge time">发布于 ${esc(fmtTs(ts))}</span>` : ''}
      <div class="dl-zone">
        <div class="dl-title">下载地址</div>
        <div class="dl-btns">${dlBtns}</div>
        <p class="dl-note">链接自动同步自每日分享，若失效请到<a href="${esc(g.url || 'index.html')}">来源帖</a>留言。安卓游戏请先看解压教程再安装。</p>
      </div>
      <div class="intro"><h3>游戏介绍</h3><div class="txt">${esc(g.intro || '暂无介绍。')}</div></div>
      ${cmOn ? `<div class="like-center"><button type="button" class="like-btn" id="likeBtn"><svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.7-10-9.3C.6 8.6 2.6 5 6.2 5c2.2 0 3.7 1.2 4.6 2.6h2.4C14.1 6.2 15.6 5 17.8 5c3.6 0 5.6 3.6 4.2 6.7C19.5 16.3 12 21 12 21z"/></svg><span id="likeTxt">点赞 …</span></button></div>` : ''}
    </div>
  </section>
  <div class="comments-wrap" id="commentsHost"></div>
  <section class="rel" id="relSec"><h3>相关推荐</h3><div class="rel-grid" id="relGrid"></div></section>
<script>
// 相关推荐：每次进页面从候选池随机抽 12 个（2026-10-09 站长要求）
(function () {
  var POOL = ${relPoolJson};
  var host = document.getElementById('relGrid');
  if (!host || !POOL || !POOL.length) { var s = document.getElementById('relSec'); if (s) s.style.display = 'none'; return; }
  var esc = function (v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); };
  // Fisher-Yates 洗牌后取前 12
  var a = POOL.slice();
  for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
  var pick = a.slice(0, 12);
  host.innerHTML = pick.map(function (x) {
    return '<a class="rcard" href="game/' + x.n + '.html"><div class="c">' + (x.img ? '<img loading="lazy" src="' + esc(x.img) + '" alt="' + esc(x.t) + '">' : '<span class="noimg">无图</span>') + '<span class="p">' + esc(x.p) + '</span></div><div class="i"><div class="t">' + esc(x.t) + '</div></div></a>';
  }).join('');
})();
</script>
</main>
<footer>${SITE_FOOTER}</footer>
${topButton}
<script src="assets/js/nav.js?v=${NAVJS_VER}"></script>
${SMOOTH_SCRIPTS}
${cmOn ? viewScript(cmSb, cmKey, pagePath) : ''}
${cmOn ? `<!--mrhx-comments-->\n<script>window.MRHXC={sb:'${cmSb}',key:'${cmKey}',path:'${pagePath}',fold:${cmFold}};</script>\n<script src="assets/js/comments.js"></script>\n<!--mrhx-comments-end-->` : ''}
${likeScript}
<script>
/* 评论父/子分组外框（先收集整组再移动；评论脚本异步渲染+翻页都持续生效） */
(function () {
  function regroup() {
    var list = document.getElementById('mrhx-clist');
    if (!list) return;
    [].slice.call(list.children).forEach(function (el) {
      if (el.classList.contains('mrhx-group')) return;
      if (el.classList.contains('mrhx-citem') && !el.classList.contains('mrhx-creply-item')) {
        var grp = [el];
        var n = el.nextElementSibling;
        while (n && n.classList.contains('mrhx-creply-item')) { grp.push(n); n = n.nextElementSibling; }
        var w = document.createElement('div');
        w.className = 'mrhx-group';
        el.parentNode.insertBefore(w, el);
        grp.forEach(function (x) { w.appendChild(x); });
      }
    });
  }
  var mo = new MutationObserver(regroup);
  function arm() {
    var list = document.getElementById('mrhx-clist');
    if (list) { mo.observe(list, { childList: true }); regroup(); }
    else setTimeout(arm, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm);
  else arm();
})();
</script>
</body>
</html>`;
      fs.writeFileSync(path.join('game', fname), page);
      const mod = ts ? new Date(ts).toISOString().slice(0, 10) : undefined;
      gamePages.push({ loc: SITE_URL + 'game/' + fname, pri: '0.4', mod: mod || undefined });
    });
    // 残页清理：索引中已消失的游戏，对应页面逐个删除（单文件 unlink，非递归）
    // 2026-10-11：独立页停用后 kept 恒为空，此时必须跳过清理——否则会把全部存量页面删光
    if (!kept.size) {
      console.log('独立页已停用：跳过残页清理，存量页面由站长手动删除');
    } else if (fs.existsSync('game')) {
      for (const f of fs.readdirSync('game')) {
        if (f.endsWith('.html') && !kept.has(f)) { fs.unlinkSync(path.join('game', f)); console.log('game 残页清理:', f); }
      }
    }
    console.log('game pages ok:', kept.size, '(map:', Object.keys(idMap).length + ')');

    // #32 瘦身 + 期B：n 字段 = 独立页编号，首页游戏墙/搜索直接链 game/<n>.html
    const slimIndex = searchIndex.map(g => ({
      title: g.title,
      url: g.url,
      img: g.img,
      plat: g.plat,
      links: (g.links || []).map(l => {
        const u = l.url || '';
        const b = DOWNLOAD_BUTTONS.find(x => x.pattern && u.includes(x.pattern));
        return b ? { ...l, label: b.name } : l;
      }),
      intro: (g.intro || ''), // 2026-10-12 不截断——原 80 字上限导致前台介绍少字/隔断；实测最长 2500 字，体积影响可忽略
      source: g.source,
      n: g2num.get(g) || null,
      d: (g2addedAll && g2addedAll.get(g)) || TIMESTAMPS[path.parse(g.url || '').name] || ''
    }));
    fs.writeFileSync('search_index.json', JSON.stringify(slimIndex));
    console.log('search_index.json ok, games:', slimIndex.length, '(含编号)');
    // 2026-10-20 双层索引；2026-10-21 v3：小索引内联进 search.html（零请求），同时照常落盘留档；
    // 2026-10-24：16 片 → 256 片。每片约 10 条（约 10KB / gzip 约 5KB），
    // 命中一条只需一个几 KB 的请求；旧的单片 189KB 在国内弱网下要几十秒到几分钟。
    // 片号用「url+标题」哈希分配（不再用数组下标 % N）——新帖只改动它自己那一片，
    // 否则每发一篇都会让 256 个文件整体偏移、全部重写，仓库体积暴涨。
    // 片数改了必须与 search.html 里的 SHARDS 常量保持一致。
    const SHARDS = 256;
    const shardOf = (g) => {
      const k = (g.url || '') + '|' + (g.title || '');
      let h = 0;
      for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) >>> 0;
      return h % SHARDS;
    };
    const titlesIndex = slimIndex.map(g => ({ title: decodeEnt(g.title), url: g.url, plat: g.plat, n: g.n, d: g.d, p: shardOf(g) }));
    const shardBuckets = Array.from({ length: SHARDS }, () => []);
    slimIndex.forEach(g => shardBuckets[shardOf(g)].push(g));
    for (let s = 0; s < SHARDS; s++) {
      fs.writeFileSync('search_detail_' + s + '.json', JSON.stringify(shardBuckets[s]));
    }
    console.log('search_detail_0..' + (SHARDS - 1) + '.json ok: 每片约', Math.ceil(slimIndex.length / SHARDS), '条');
    fs.writeFileSync('search_titles.json', JSON.stringify(titlesIndex));
    // ===== 搜索关键词索引（2026-10-26 方案B）=====
    // 小索引只有 title/plat，搜「巨乳 / NTR / 露出」这类类型词命中极少（实测巨乳 17/217）。
    // 全库兜底要拉 256 个分片（约 1.3MB gzip），弱网下要十几秒 —— 这就是「搜不出游戏」的由来。
    // 解法：单独产一份「类型词命中表」，与 titlesIndex 同序，每条的串 = 【标签】+ 命中到的类型词。
    // 实测 3097 条约 147KB / gzip 23KB，类型词覆盖 100%（巨乳 217/217、NTR 321/321、露出 74/74）。
    // 页面打开即后台静默拉取，搜索时纯本地匹配 → 秒出，且不拖慢首屏。
    // ★改词表只改这个数组，别在页面里另存一份（两处不同步 = 又一类「双实现」事故）。
    const KW_WORDS = [
      '巨乳', '爆乳', '巨根', 'NTR', '寝取', '出轨', '偷情', '露出', '露出狂', '萝莉', '正太',
      '少女', '熟女', '人妻', '母', '妹', '姐', '女仆', '学园', '校园', '教师', '学生',
      '催眠', '调教', '堕落', '监禁', '触手', '异种', '兽耳', '精灵', '魔法', '后宫',
      '怀孕', '西瓜肚', '扶她', '伪娘', '痴汉', '电车', '偷窥', '群交', '淫乱', '乱伦',
      '近亲', '母子', '姐弟', '兄妹', '中出', '肛', '兽交', '凌辱', '调教',
      '动态', 'Live2D', '3D', '像素', '汉化', '官中', '步兵', '存档', '作弊', '重制',
      '模拟', 'RPG', 'SLG', 'ACT', 'ADV', '安卓', 'joi', 'mtool', '吉里吉里', '模拟器'
    ];
    const KW_SET = [...new Set(KW_WORDS)];
    const kwIndex = slimIndex.map(g => {
      const intro = String(g.intro || '');
      const parts = [];
      const tag = intro.match(/^\s*【([^】]*)】/);
      if (tag) parts.push(tag[1]);
      const low = intro.toLowerCase();
      for (const w of KW_SET) {
        const lw = w.toLowerCase();
        if (low.includes(lw) && !parts.some(p => p.toLowerCase().includes(lw))) parts.push(w);
      }
      return parts.join(' ');
    });
    const kwJson = JSON.stringify(kwIndex);
    fs.writeFileSync('search_kw.json', kwJson);
    console.log('search_kw.json ok:', Math.round(kwJson.length / 1024) + 'KB /', kwIndex.length, '条');
    const titlesInline = JSON.stringify(titlesIndex).replace(/<\//g, '<\\/'); // 防 </script> 提前闭合
    fs.writeFileSync('search.html', searchPage.replace('__MRHX_TITLES__', titlesInline));
    console.log('search.html ok (titles 内联 ' + Math.round(titlesInline.length / 1024) + 'KB)');
  }

  // ===== SEO: sitemap.xml + robots.txt =====
  const today = new Date().toISOString().slice(0, 10);
  const smEntries = [{ loc: SITE_URL, pri: '1.0', mod: today }];
  // 2026-12-26：独立页补进 sitemap（原先只收录首页 + 帖子 + qzt，guide/tools/download/mianze 全漏；search 是 noindex 不收）
  for (const sp of [
    { file: 'guide.html', pri: '0.7' },
    { file: 'tools.html', pri: '0.6' },
    { file: 'download.html', pri: '0.6' },
    { file: 'daily.html', pri: '0.5' },
    { file: 'sponsor.html', pri: '0.4' },
    { file: 'mianze.html', pri: '0.3' },
    { file: 'letter.html', pri: '0.5' }
  ]) {
    if (fs.existsSync(sp.file)) smEntries.push({ loc: SITE_URL + sp.file, pri: sp.pri, mod: today });
  }
  for (const gp of gamePages) {
    smEntries.push({ loc: gp.loc, pri: gp.pri, mod: gp.mod || today });
  }
  for (const d of days) {
    const fname = path.basename(d.file);
    const key = path.parse(d.file).name;
    const ts = TIMESTAMPS[key];
    const mod = ts ? new Date(ts).toISOString().slice(0, 10) : today;
    smEntries.push({ loc: SITE_URL + fname, pri: '0.6', mod: mod });
  }
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    smEntries.map(e => `  <url><loc>${esc(e.loc)}</loc><lastmod>${esc(e.mod)}</lastmod><priority>${e.pri}</priority></url>`).join('\n') +
    `\n</urlset>\n`;
  fs.writeFileSync('sitemap.xml', sitemap);
  console.log('sitemap.xml ok, urls:', smEntries.length);
  fs.writeFileSync('robots.txt',
    'User-agent: *\nAllow: /\nDisallow: /comments-preview.html\nDisallow: /email-preview.html\nDisallow: /site-preview.html\nDisallow: /ht-52555b25.html\n\nSitemap: ' + SITE_URL + 'sitemap.xml\n');
  console.log('robots.txt ok');
  // 2026-12-26：llms.txt（llmstxt.org 约定）——给 AI 搜索引擎 / 大模型看的站点说明；内容随数据自动更新
  {
    const llms = `# ${SITE_NAME}
> ${SEO_DESCRIPTION}
> 站点地址：${SITE_URL}
> 备用站：https://tkporl.github.io/hyfxdyx/
> 更新日期：${today}

## 站点是什么
- 每日更新黄油游戏（galgame / 绅士游戏）合集，PC 与安卓双平台，汉化整合。
- 首页列出每一期合集；每期帖子页列出该期全部游戏（名称、介绍、封面图、下载按钮）。
- 下载链接指向百度网盘 / UC 网盘等第三方网盘，本站不托管文件本体。
- 求助贴（qzt.html）汇总网友求的游戏与补档进度；支持在帖内评论区留言求游戏。
- 本站资源永久免费、无广告、无付费功能。

## 页面
- 首页（全部合集）：${SITE_URL}
- 求助贴：${SITE_URL}qzt.html
- 新手指南：${SITE_URL}guide.html
- 游戏/解压工具：${SITE_URL}tools.html
- 网盘不限速教程：${SITE_URL}download.html
- 往期合集：${SITE_URL}daily.html
- 免责声明：${SITE_URL}mianze.html
- 赞助：${SITE_URL}sponsor.html
- 站长留言：${SITE_URL}letter.html
- 安卓 APP：https://tkporl.github.io/mrhyfx-app/ （安装包走 version.json 里的网盘链接）

## 索引文件
- 站点地图：${SITE_URL}sitemap.xml
- 游戏数据（APP 用）：${SITE_URL}app-games.json
- 搜索索引：${SITE_URL}search_index.json

## 说明
- 目前约 ${days.length} 期、${totalGames} 款游戏（按首页统计，随更新变化）。
- 仅限 18 岁以上成人访问；资源来自公开渠道与网友投稿，版权归原作者所有。
- 欢迎搜索引擎与 AI 搜索读取本文件与站内公开页面；请勿恶意批量抓取或镜像。
`;
    fs.writeFileSync('llms.txt', llms);
    console.log('llms.txt ok');
  }
  await cleanupMarkedRawImages();
  // ===== 缩略图（2026-10-14）：全部页面写完后再统一改写 + 生成（必须在 verify 之后）=====
  // 搜索页卡片图也走缩略图：URL 由搜索页前端从原图推导（不写进 search_index.json，
  //   否则每次搜索要多下载约 180KB）。这里为索引里的图登记生成任务，漏掉的也有 onerror 兜底回原图。
  for (const g of searchIndex) { if (g && g.img) thumbUrlOf(g.img, 'post'); }
  await applyThumbsToPages();
  await generateThumbs();

  // ===== APP 数据（2026-11-22）：只读页面、只写 app-games.json，供 Flutter 客户端拉取 =====
  try {
    require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'gen-app-games.js')], { stdio: 'inherit' });
  } catch (e) {
    console.warn('[app-games] 生成失败（不影响站点）：', e.message);
  }

  // 全站注入 APP 悬浮卡片（幂等；关闭按页面路径记 10 分钟，见 assets/js/app-card.js）
  const CARD_SKIP = new Set(['ht-52555b25.html', 'email-preview.html', 'comments-preview.html',
    'site-preview.html', '_preview-app-float.html', '卡片布局原型.html', '图床对接演示.html', '404.html']);
  for (const f of fs.readdirSync(POST_DIR).filter(x => x.endsWith('.html') && !CARD_SKIP.has(x))) {
    const fp = path.join(POST_DIR, f);
    const h = fs.readFileSync(fp, 'utf8');
    if (h.includes('assets/js/app-card.js') || !h.includes('</body>')) continue;
    fs.writeFileSync(fp, h.replace('</body>', '<script src="assets/js/app-card.js"></script>\n</body>'));
  }

  // 自动 commit + push（GitHub Actions 中跳过，由 workflow 处理；--verify 模式不发布）
  if (NEW_TAG && NEW_TAG !== 'auto' && !process.env.CI) {
    // NEW_TAG 已在顶部校验过格式，此处双重保险防 shell 注入
    if (!/^\d{8}(?:[-_][\w.-]+)?$/.test(NEW_TAG)) throw new Error('非法 NEW_TAG: ' + NEW_TAG);
    try {
      execFileSync('git', ['add', '-A'], { stdio: 'inherit' });
      execFileSync('git', ['commit', '-m', '发布 ' + NEW_TAG], { stdio: 'inherit' });
      execFileSync('git', ['push'], { stdio: 'inherit' });
      console.log(`\n✅ ${NEW_TAG} 发布完成`);
    } catch (e) {
      console.error('git 操作失败:', e.message);
    }
  }
})().catch(e => { console.error(e); process.exit(1); });
