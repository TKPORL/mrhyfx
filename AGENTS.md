# AGENTS.md —— 给 AI 的入口（读完这页就能开工）

## ★ 换 AI / 新会话时，把下面这句原样发给它（用户可直接复制）

```
读本项目的 AGENTS.md，按里面「强制理解协议」走完三层：
1) 按序读（AGENTS.md → README → scripts/README → 交接文档 → gen.js 关键段 → git log/status + .workbuddy/memory）
2) 自答那 9 道验收题
3) 向我复述现状（当前 commit、本地比远端多/少什么、qzt 条目数、接下来要做的活与相关红线）
复述发我确认后才许动手。
```

## 这是什么

**黄油分享博客（mrhyfx）** —— 每日黄油分享站，PC + 安卓双平台。纯静态站，部署在 GitHub Pages：
`https://tkporl.github.io/mrhyfx/`

日常流水线：幕布导出 HTML → `scripts/parse.js` 解析出 `games.json` → `scripts/gen.js` 本地化图片、
注入页头/按钮/动效/评论区、生成首页 → 推送 GitHub → Actions 自动部署。
后台页 `Tsinhoht.html` 可在线发布/编辑/置顶帖子、管评论、改导航链接（自动提交 GitHub）。

## 动手前：强制理解协议（★每个新会话必走，走完才许开工）

**意义**：让 AI 对这个项目的理解 = 做过它的人的理解，而不是"读了个入口就开干"。
三件套：**按序读 → 过验收题 → 向用户复述现状**，缺一样都不算"了解了"。

### 1. 按序读（上→下，从上层的"它是什么"到具体的"上次改到哪"）

| 序 | 读什么 | 读完要能说出 |
|---|---|---|
| ① | 本文件（AGENTS.md） | 这是个什么站、最高危陷阱、禁令清单 |
| ② | `README.md` | 完整结构、幕布→parse→gen→push 流水线、Supabase 评论 |
| ③ | `scripts/README.md` | 同步红线、图片只在线上不落本地、历史上炸过的雷 |
| ④ | 根目录所有 `【…】交接文档.md`（site.json 保护 / 导航与样式 / 图床域名替换） | 每个区域的坑、"改完必须配套做什么" |
| ⑤ | `scripts/gen.js`（不用全读，读：顶部常量区 `assetVer/NAV_MENU`、`verify()`、注入点 `injected/topButton/staggered`、骨架生成段）+ `assets/js/nav.js` + `assets/css/site.css` 开头 | 生成器怎么注入、版本哈希机制、改样式/脚本后为什么必须重跑 |
| ⑥ | `git log --oneline -15` + `git status --short` + `.workbuddy/memory/MEMORY.md`（项目长期记忆）+ `.workbuddy/memory/` 最近 2 天日志 | 现在到哪一步了、上次改了啥、工作区常态（1700+ 条 D 是正常） |
| ⑦ | 数据文件作用（`site.json` 评论开关命门 / `timestamps.json` 排序 / `titles.json` 显示名 / `pins.json` 置顶 / `links.json`） | 哪些文件 gen.js 只读、哪些会回写 |

### 2. 验收题（答不出 = 没了解，继续读，不许开工）

1. 这个站怎么从一篇幕布稿变成线上页面的？（parse→gen→push→Actions，哪步会覆盖手改）
2. 本地 `git status` 常绿的"事故感"其实是常态——哪 1700 条 D 是什么，为什么绝不能 add -A / checkout -- . / stash
3. 改 `site.css` 或 `nav.js` 后必须配套做什么？不做的后果？（重跑 gen.js，否则线上还是旧哈希版本）
4. 后台 `Tsinhoht.html` 发布一篇新帖，走的是什么链路？（fetch 骨架 template-skeleton.html + GitHub API 直推，本地可能根本没有）
5. `site.json` 被清空过会怎样？（评论区+统计全站静默消失，gen.js 守卫拦不全"enabled=false+全空"）
6. 一次提交推送前必须过哪三步核验？（本文件红线段"事故实录"里的 0 条 D 检查）
7. 图片资源现在在哪？本地为什么一个都不该有？（只存 GitHub/图床，磁盘不足，2026-09-15 定）
8. 独立页（`game/N.html`）现在是什么状态？（2026-10-11 起**已彻底停用**：gen.js 不再建也不维护，存量 1776 个文件已由站长手动删除；`assets/game/` 是 175 张正确封面，**是修图用的解药，绝对不能删**）
9. 本地落后远端时怎么同步才安全？（`git fetch` → **`git reset --soft origin/main`** → `git reset` 清 index → 只 add 明确文件名 → 核验 0 删除 → commit → push。**禁用 `git merge -s ours`**：整树取我方会丢掉用户后台发布的内容）

### 3. 复述确认（读完必须发给用户，≤5 行）

> 当前 main 在哪个 commit、本地比远端多/少什么、qzt 条目数、
> 接下来要做的活与红线里哪几条相关、改完要配套做什么。

用户点头后才算"了解了"，才许进"改什么/为什么/影响/验证/回滚"那一步。
**"读过了" ≠ "理解了"**——验收题答错照样是仪式。

## 硬性规则（★必读）

- ★★★ **图片只保留在线上（GitHub），本地一律不保留 —— 这是用户明确规定的规则**。
  这是本项目**最高危的陷阱**，2026-09-28 已有 AI 差点踩中：
  - 本地 `git status` 会显示 **约 1700 条「已删除」**（都是 `assets/` 下的图片）。
    **这是正常状态，不是事故，不要去"修"它、不要去"恢复"那些图片**
  - **绝对禁止**：`git add -A` / `git add .` / `git commit -a` / `git checkout -- .` / `git restore .` /
    `git stash` / `git clean` —— 任何会批量提交或批量恢复工作区改动的命令。
    一旦执行，线上图片会被删光，**整个站点图全裂**（流量大，影响面极大）
  - 要提交别的东西时：**只 `git add <具体文件路径>`**，绝不整流、整目录
  - **事故实录（2026-10-05，这颗雷真炸过一次）**：某 AI 提交时用了 `git add -u .`，
    把 1562 条本地图片删除提交上远端（commit `adbc8fbc`），全站裂图，群里消息爆。
    救法：git 对象层树手术（`git commit-tree` 拼新 tree，assets 回滚至事故前 `a98d6ffc`
    完整集，保留后续新增文件），恢复 commit `de49502b`。**没走任何删图/拉图指令，
    本地磁盘零改动**。
  - **提交前强制核验（每次 push 前必做，缺一不可）
  - **APP 数据文件（app-games / app-details / app-added）同样是后台+CI 直写的「本地落后」文件**（2026-11-25 事故）：本地缺某帖子页时重算 gen-app-games 会把该帖分片暂存成删除。流程 = 先 `git show FETCH_HEAD:<帖子页>` 拉回本地 → 重算 → add 前核验暂存区 D 数 = 0。
**：
    ① `git diff --name-status <父提交>..HEAD | grep -c "^D.*assets/"` 必须 = 0；
    ② 只 add 过具体文件（`git status` 里暂存区无 ` D assets/` 记录）；
    ③ 核验不过就停，不许推。`git add -u .` / `git add .` / `git commit -a` 在
    本仓库**任何场景下**都不允许，包括"只是刷新生成物"这种看似无害的动机。
  - 要同步线上（`git pull` / `git rebase`）**必须先问用户**，不要自己动手
  - 本地落后线上时盲推会覆盖用户新发布的帖子（见 `scripts/README.md` 2026-09-12 事故）
- ★★★ **合并 / 同步纪律（2026-10-11 两次真实事故后立）**：
  - **禁用 `git merge -s ours`** —— 整树取我方，会**静默丢掉用户通过后台发布的新内容**。
    真实事故：2026-10-11 06:07 某 AI 用它合并，把用户 05:54 发布的「脱衣麻将」卡丢掉
    （该卡封面图随后因成孤儿被生成器清理，线上 404；卡片信息只能从 git 历史 `269950c70:qzt.html` 找回）。
  - **禁用通配符 add**：`git add 2026*.html` / `git add game/` 这类写法会把「远端有、本地没有」的
    文件暂存成**删除**。真实事故：2026-10-11 一次 add 暂存了 **243 个帖子页删除**，提交前核验才发现，
    否则线上会少 243 个帖子页。
  - **落后的安全同步法（标准流程）**：`git fetch` → `git reset --soft origin/main`（只动 HEAD、
    不动工作区，本地改动保留）→ `git reset`（清 index，防止混入删除）→ 只 add 明确文件名 →
    核验暂存区 0 个 `D` → commit → push。
  - **推送前必查远端是否有用户新内容**：`git cat-file -p origin/main:qzt.html | grep -c 'li class="node heading3'`
    与本地对比；远端卡片数更多 = 用户在后台加了新游戏，**绝不能用本地版本覆盖**。
  - ★★★ **数据文件提交前必须与远端核对（2026-10-13 事故）**：`titles.json` / `timestamps.json` / `counts.json` /
    `pins.json` / `hidden.json` / `games.json` / `site.json` / `links.json` 由**后台发布器直推远端**，
    本地副本常年落后——add 这些文件前**必须** `git diff origin/main -- <文件>` 检查；若差异是「远端有条目、本地没有」
    = 本地旧版会洗掉后台写入的数据（真实事故：2026-10-13 发布器写了 20261013pc/pcaz 的时间戳，AI 推送本地旧版
    把它洗掉，导致首页不显示新帖，AI 又"补条目"才恢复——补的其实就是自己洗掉的）。**正确流程**：数据文件一律
    以远端为准，本地改动只在明确知道本地更新过时才提交。
- 项目根目录 = `D:\Tsinho文件夹\Tsinho黄油站\mrhyfx`
  （路径中 `Tsinho文件夹`、`Tsinho黄油站` **都没有空格**）
- Git 远端：`git@github.com:TKPORL/mrhyfx.git`（部署 = 推送）
- **不要反复跑 `scripts/gen.js`** —— 它会重写生成物、覆盖手改内容，跑之前先确认
- 根目录下多个 `_xxx备份_日期/` 目录（域名替换 / 损坏 / 本地改动备份）是**本项目的历史存档，不是垃圾，别删**
- 动手前先说清「改什么 / 为什么 / 影响 / 怎么验证 / 怎么回滚」，等用户点头
- 改完写变更记录，必须含「之前 → 现在」；只改点名要改的，不顺手改别的

## 本仓与 APP 仓库的关系（2026-12-03 加，别搞混）

本仓（`mrhyfx`，静态站）和 APP 仓库（`TKPORL/mrhyfx-app`，Flutter）是**两个仓库**，职责分开：

| 事情 | 在哪做 |
|---|---|
| 帖子 / 游戏数据、封面、指南·工具·下载三页正文 | 本仓 |
| `app-games.json` / `app-details/*.json` / `app-articles.json`（APP 拉的数据） | 本仓 CI 生成 |
| APP 代码、`version.json`（更新配置）、`app-links.json`（群链接）、`announcements.json` | **APP 仓库** |
| 发版（升版本、构建、正式签名、Release） | **APP 仓库**，本仓不参与 |
| APP 的更新机制 / 签名 / 踩坑 / 待办 | `mrhyfx-app/HANDOVER.md`（换 AI 先读） |

**两个 APP 下载页**（内容基本一致，改一处要同步另一处）：

- 主入口：`https://tkporl.github.io/mrhyfx-app/` = APP 仓库根目录 `index.html`（GitHub Pages）。
- 站内镜像：本仓 `app.html`，导航「APP 下载」；读的也是 APP 仓库的 `version.json` / `app-links.json`。
- 下载按钮都指向 `https://github.com/TKPORL/mrhyfx-app/releases/latest/download/app-release.apk`，不需要随版本改。

**发版纪律**：APP 仓库的 commit 以 `release:` 开头 + pubspec 的 `+N` 加 1，CI 构建成功后自动同步 `version.json`；本仓只负责把「APP 下载」入口指过去，不用改版本号。

## 目录

| 路径 | 作用 |
|---|---|
| `index.html` | 首页：每日分享列表 |
| `8.10.html` 等 | 每日分享页（幕布导出原风格） |
| `Tsinhoht.html` | 后台管理（发布 / 编辑 / 置顶 / 评论 / 链接配置 / 赞助记录 / **APP 管理**）。★APP 管理页签（2026-11-22 加）**只读写 APP 仓库 `TKPORL/mrhyfx-app` 的 `announcements.json`、`version.json` 与 `app-links.json`**，与本站帖子/评论/赞助数据**完全隔离**，不要把它接到 Supabase；仓库地址在面板内的「APP 仓库」输入框，Token 复用「发布帖子」页那一栏。**★APP 面板内的控件 id 一律用 `ap*` 前缀**（如 `apTitle`/`apBody`），因为站点设置面板已有 `annTitle` 等同名 id，`getElementById` 只会拿到第一个，会导致「标题不能为空」这类假报错（2026-11-23 踩过）。**版本卡 2026-12-02 起含强更线 `minVersionCode`、备用下载源 `updateUrls`、提示文案 `updateMsg`**，连同 `version/apk/forceUpdate/notes` 写入 `TKPORL/mrhyfx-app` 的 `version.json`；APP 端由 `lib/ui/update_check.dart` 消费 |
| `sponsor.html` | 赞助页（收款码 + **感谢名单**）。★2026-11-12 起**名单是静态写在 HTML 里的**：`#spList` 内含 `<!-- SPONSORS:BEGIN -->…<!-- SPONSORS:END -->` 标记块，页面**不请求任何数据库**，只数 `<li>` 条数；块为空则整块隐藏。后台「赞助记录」页签的 **「同步名单到赞助页」** 按钮会把库里 `visible=true` 的名字写进这个块并自动提交。金额、统计卡都已按站长要求移除 |
| `guide.html` | **新手指南**（2026-11-30 **v7 主题聚合版**：01 找游戏 / 02 转存与下载 / 03 解开压缩包 / 04 跑起来 / 05 游戏工具；`tutorial.html` 已删除，「新手指南」在导航赞助之后）。★v7 结构纪律：①**报错不再独立成节**，按阶段挂到各主题末尾——02.3 下载 3 条 / 03.8 解压 5 条 / 04.1 运行 4 条，合计仍是 12 条；**再加报错请按阶段追加，不要另开 section**（v6 的「教学 + 工具 + 排错」三套体系并行，就是站长说"乱"的根源）；②导航分两排——`.steps` 4 格（`repeat(4,1fr)`，01-04）+ `.quick` 2 格辅助入口，**不要再往 `.steps` 里加第 5 个**（7 格塞 5 列会破版，第二行只剩 2 格）；③03 解压一节最长（7 子节 + 2 表 + 1 图），顶部 `.secnav` 七项快速跳转，手机上横向滚动 + 右缘 22px 渐隐（`padding-right:26px` 保证滚到底最后一项不发灰），**新增子节要补进 `.secnav`**；④**12 条报错全部默认 `open`**（2026-11-30 站长明确要求：折叠要点一下才看得到，体验差），CSS 折叠能力保留；新增报错同样写 `open`；⑤视频不单独成节，7 条按后缀并进 3.4 表格行、模拟器视频并进工具区「附：模拟器视频教程」；⑥工具区组标签用 `.tg`（浅灰小字+分隔线），**不要用 `.gt`**（红条是 01-04 步骤标题的层级）；⑦免责/版权在 `footer .law`，不放报错区；⑧工具/小节锚点的 `.flash` 高亮必须**独占**——`stopFlash()` 先清空全场再点亮本次目标，多个同时闪就是 2026-11-30 站长反馈的 bug；**闪 3 次**（1.1–1.2s ×3，原来 5 次太久）；分组标签 `.tg` 只点亮它下面那排 `.pill`、标题本身不闪；报错卡用 `details.flash`（`boxFlash`：整卡粉底 + 红色外发光），**点「2.3 第 1 条」要闪那张卡，不是小节标题**（所以 `id="fix"` 挂在 02.3 的第一个 `<details>` 上）；**任何锚点目标都必须有动画**——`section` 下沉到内部 `.card`（`resolveTarget()`）、空 `span` 上溯到父级、`li` 等用兜底 `.flash`/`mrhxFlash`（只动 `background-color`，**别碰 box-shadow**，否则会顶掉卡片原投影）；**点亮时机要等滚动停稳**（`scrollend` + 1200ms 兜底，老浏览器 340ms，已在视野内则立刻），否则长距离跳转是"闪给空气看"。正文手维护，gen.js 只重写页头区（已加入 `standalone` 清单） |
| `features.html` | **功能页**（2026-12-03 加）：APP 现有功能一览，2026-12-03 同日晚从导航移除，内容迁到 APP「我的 → 功能」（`mrhyfx-app/lib/ui/info_page.dart`）。已加入 `gen.js` 的 `standalone`（只重写页头）与 `DEFAULT_EXCLUDE`（不被当帖子注入评论区）；新增同类独立页必须两处都加，否则会被 gen.js 当帖子处理。 |
| `faq.html` | **常见问题**（2026-12-03 加）：下载 / 解压 / 运行 / 更新 / 网络五类，`details open` 全展开；2026-12-03 同日晚从导航移除，迁到 APP「我的 → 常见问题」。同样在 `standalone` + `DEFAULT_EXCLUDE` 两处登记。`download.html` 底部「群与联系方式」块直接 fetch APP 仓库的 `app-links.json`（与 APP 同一份，后台改完网页自动更新），不在网页里硬写群号。 |
| `app.html` | **APP 下载页**（2026-12-03 加）：APP 图标 + 版本号（读 APP 仓库 `version.json`）+ 「下载最新版 APK」按钮（`releases/latest/download/app-release.apk`）+ 功能亮点 + 安装步骤 + 群与联系方式（读 `app-links.json`）。导航「APP 下载」；`standalone` + `DEFAULT_EXCLUDE` 已登记。 | **APP 仓库的更新机制 / 发版流程 / 签名 / 踩过的坑见 `mrhyfx-app/HANDOVER.md`**（换 AI 先读）。 |
| `app.html` | **APP 下载页**（2026-12-03 加）：APP 图标 + 版本号（读 APP 仓库 `version.json`）+ 「下载最新版 APK」按钮（`releases/latest/download/app-release.apk`）+ 功能亮点 + 安装步骤 + 群与联系方式（读 `app-links.json`）。导航「APP 下载」；`standalone` + `DEFAULT_EXCLUDE` 已登记。 |
| ↑ `guide.html` 的硬性配套 | **必须同时在 `DEFAULT_EXCLUDE` 里**。只加 `standalone` 不加排除时，gen.js 会把它当帖子处理：标题被改成文件名、页面底部被注入「上一期/下一期 + 评论区」（2026-11-02 踩过）。判据：`grep -c "comments.js" guide.html` 必须为 0 |
| `supabase/add_sponsors.sql` | **赞助记录表建表脚本**（`public.sponsors`）。新环境 / 换库时必须在 SQL Editor 跑一次，否则后台「赞助记录」页签和赞助页统计都不会有数据 |
| `supabase/add_app_metrics.sql` | **APP 埋点表**（2026-12-02 加，`public.app_metrics`）：记录 APP 的 open / view / download 三类事件，`app_track` 写入（同设备同事件 1 分钟 1 次）、`app_stats` 读今日 / 7 天 / 总计。后台「APP 管理 → APP 数据」卡片展示；新环境必须跑一次，否则卡片会提示「先在 Supabase 跑 ...」。APP 侧实现在 `mrhyfx-app/lib/services/app_stats.dart`。 |
| `assets/<日期>/` | 本地化的游戏封面图（**只存线上，本地不保留**） |
| `assets/game/<编号-游戏名>/` | **175 张正确封面图**（2026-10-11 建）——修复帖子卡图错配用的「解药」，**绝对不能删**；gen.js 已放行该目录不被本地化改写 |
| `assets/guide/` | **新手指南页专用图**（2026-11-30 建，与 `assets/qzt`、`assets/sponsor` 同类）。目前只有 `mt-mp4-to-zip.png`——站内评论截图，3.6 节引用。`guide.html` 是 standalone，gen.js 不会重写它的 `src="assets/..."`，相对路径可长期使用；但 `compressExistingAssets()` 会额外生成同名 `.webp`（**不删原图**，无害，忽略即可） |
| `.workbuddy/memory/` | 项目记忆：`MEMORY.md`（长期规则）+ `YYYY-MM-DD.md`（每日工作日志，只追加） |
| `games.json` `links.json` `counts.json` `titles.json` `pins.json` `site.json` | 数据与配置（`site.json` 是评论功能配置，改动需谨慎） |
| `qzt-announce.json` | **求助帖（qzt.html）公告文案唯一真源**（`title` + `lines`）。gen.js 每次据此重建 `li.mrhx-announce`，幂等且能纠错；与首页弹窗公告（`site.json.announcement`）**互不相干** |
| `assets/thumb/` | **列表页缩略图**（2026-10-14 建，2166 个 / 24.8 MB）。首页封面 120×120、帖子页卡片 360×270；页面把原图地址存 `data-full` 并挂 `onerror` 兜底。**不要手删**（删了会自动重建，但首次要几十秒）；强制全量重建 = 删目录后跑 gen |
| `scripts/gen.js` | 生成器（本地化图片 + 注入页头按钮动效评论区 + 生成首页） |
| `scripts/parse.js` | 幕布 HTML → `games.json` |
| `scripts/gen.js` 的搜索段 | **搜索容错（2026-11-24 加）**：`normQ()` 归一化（去空格/全角转半角/去标点/Ⅰ-Ⅻ→数字），`cnNum()` 中文数字→阿拉伯（十七→17），`romanNum()` 词尾罗马数字→数字（III→3），三者合成 `kwSet` 查询变体；`hitAny()` 命中判定 = 变体包含 + 子序列（支持「纳利亚之泪」这类少字查询）；标题库 0 命中时**推荐 20 款**（原 12）。**改这段必须重跑 `gen.js`**（`search.html` 是生成物），且跑完**务必抽 script 块做语法校验**：`gen.js` 里的搜索脚本处于模板字符串内，`\'`、`\"` 会被还原、写坏生成的 JS（2026-11-24 因此线上搜索页整页空白）。另：`files` 只收「数字开头的帖子页 + qzt.html」，`_demo_*`/`*原型`/`app-demo.html` 等草稿**不能进帖子列表**，否则发布自检会因它们的示例链接报「非法链接格式」并中止，`search.html` 根本写不出来（2026-11-24 真实踩到） |
| `scripts/gen-app-games.js` | **APP 数据生成器**（2026-11-22 加）：只读帖子 HTML、只写根目录 `app-games.json`，供 Flutter 客户端（`mrhyfx-app`）拉取。字段契约 `{games:[{id,title,cover,platform,size,tags,intro,linkPc,linkMobile,links:[{label,url,type}],code,date}]}`，**不去重**（站长 2026-11-22 明确要求：同名可能是不同版本，全部保留），每张卡一条；`id = hash(文件名|标题|序号)` 保证唯一。**只统计「数字开头的帖子页」**（`20261023pc.html` / `8.10.html`），`qzt.html`、`_demo_*.html`、`*原型.html` 等非数字开头的页面一律不读——2026-11-24 实测它们会灌进 demo 示例卡，导致条数虚高 175 条（本地 5279 vs 线上 5104）。**求助帖 `qzt.html` 已纳入**（站长 2026-11-24 确认），条目带 `source` 字段（`post` / `qzt`），共 262 条；总计 5366 条。
| `scripts/gen-app-articles.js` | **APP 原生文章生成器**（2026-12-02 加）：读 `guide.html` / `tools.html` / `download.html` 正文，写根目录 `app-articles.json`，供 APP「我的 → 新手指南 / 游戏工具 / 网盘不限速」原生渲染（不再开 WebView）。块类型 `p / h2 / h3 / ul / tip / faq / table / pills / tools / steps / img / svg`；文本保留 `**粗体**` 与 `[文字](网址)`，`#锚点` 链接降级为纯文本（APP 没有页内锚点，避免跳首页）。`tools` 块每项带 `icon`（内联 base64 落成 `assets/tool-icons/*.webp`）、`btns:[{label,url,kind}]`（`main` / `alt` 绿色 / `dead` 失效灰）；`pills` 分组标题由 `.tg` 解析成 `h3`，每项会按归一化名称（去空格/标点）匹配 `tools` 的 `icon`，匹配不到 APP 用首字色块。`gen.yml` 在 `gen.js` 之后跑，随 Actions 部署。**改三页正文结构后必须重跑**，否则 APP 读到旧内容；解析器不认的新结构会静默丢块，跑完看输出的 blocks 数。 |
  **2026-11-24 起拆包**：`app-games.json` 只留轻量字段（id/title/cover/platform/size/tags/date/source/page，约 2MB），长文本与下载链接拆到 **`app-details/<帖子名>.json`**（详情页打开时按 `page` 懒加载）；另产出 **`app-hot.json`**（热门榜）：拉 Supabase `download_clicks` 按 `game_name` 聚合，取前 60；APP 有独立的「热门」页签（底部第 2 个 tab），每次进入重新拉榜单。**排序看 `app-added.json`**：记录每个游戏键 `页面|标题` 的 **首次收录日期**，`app-games.json` 的 `date` 就用它，再按日期倒序稳定排序 → 新帖的整批游戏、以及老帖里新加的单款，都会自动排到最前；没变过的老游戏保持原日期不会漂。**该文件必须提交**，否则 CI 每次都会重建基线、把所有游戏刷成当天。求助帖 `qzt.html` 没有单条时间，且**页面底部才是最新**：按页面顺序倒着编 `qztRank`（1 = 最新），`qztRank<=10` 的记当天排最前，其余压到 30 天前基线。APP 侧：首页置顶这 10 条、剩下 250 多条**每 6 条穿插一条**融进列表（不整块堆一处），另有独立「求助」页签看全量。**改了列表字段就必须同步改 APP 的 `Game` 模型与 `withDetail()`**，否则详情页没有简介。`gen.js` 结尾会自动调用它，失败只 warn、不影响站点。同时产出 **`app-version.json`**（只有 `updated`+`count`，几百字节）：APP 每次启动先比对它，变了才下载 8MB 的 `app-games.json`，所以发帖后大约 Actions 跑完（1-3 分钟）就能在 APP 里看到 |
| `scripts/*.js` | 各类链接 / 结构检查脚本 |
| `supabase/` | 评论功能的 SQL 迁移与 Edge Functions |
| `.github/workflows/` | `gen.yml`（推送后自动跑 gen.js）、`send-mail.yml`、`notify-comment.yml`、`backup-imgbed.yml`、`ops.yml` |

## 当前状态

- **求助帖（qzt.html）2026-11-25 起为全量显示**：不再分批、没有「显示更多」按钮，408 张卡一次全出，图片靠原生 `loading="lazy"` 控带宽。gen.js 里 `qztDeferImages` 只做 data-src 还原 + 加 lazy，`qztInjectPager` 只清理不注入。**改这段时严禁整段删 QZT_PAGE_ASSETS 的 <script>**——该模板常量里还有评论计数等其它脚本。

- **新手指南（2026-11-30 v7 主题聚合）**：`guide.html` 由「教学 / 工具 / 排错」三套体系并行改成**按主题聚合**——报错并入各阶段末尾，同一知识点不再在多处各讲一遍。锚点：**a1 找游戏 / a2 转存与下载 / a3 解开压缩包 / a4 跑起来 / fix（`id` 挂在 02.3 **第一条报错 `<details>`** 上，点它闪那张卡而非小节标题）/ tools 工具**；小节锚点另有 `mp4` `pwd` `pwdtable` `prep` `sfxtable` `enc-how` `phone-unzip` `repair` `mojibake`；工具区 34 个 `tool-*` 全部保留。站内 54 个内链零悬空；站外仅 `_qa_390.html` 引 `#phone-unzip`。`tutorial.html` 已删除；导航「新手指南」在**赞助之后**。★导航有两处真相：`gen.js` NAV_MENU + **`links.json`**（NAV 常量），改导航两处都要动。改完不用跑 gen.js（本页 `standalone` 且自带内联 `<style>`，与 `site.css` 无关）。

- **帮助页（`guide.html` / `tutorial.html`）内容纪律**：只用站长给的渠道——解压软件仅 WinRAR 与手机 RAR（网盘链接见 memory 2026-11-24）；**手机端改后缀 + 3.1 的「悦悦」包解压用 MT 管理器**，页内所有「MT 管理器」必须带下载链接 `https://pan.baidu.com/s/1tulRSEinRFpJe_1NSzIVIA?pwd=839m`（2026-11-30 站长要求，原来 3.1 写的是「手机 RAR 解压」，已纠正）；正文里的「RAR」指向 `https://pan.baidu.com/s/1HyfLA_9uu0fREYoI6eYqFg?pwd=839m`（2.2 的 mp4 改完后缀要用它解）、`.lz4`/`.enc` 专用工具、其余工具统一指 `tools.html`；不限速一律链 `download.html`；**必须强调先转存、禁止网盘内解压**；mp4 类密码错误要写「换手机下、清晰度选原画」；图片包可能套很多层，要写「继续改 zip」。**不要自行补充站里没有的工具或说法。**
- ★**手机端 mp4 的完整链路（2026-11-30 按站长评论区原话定稿，`#phone-unzip` 即 3.6 节）**：手机下载 → 清晰度选「原画」→ **MT 管理器**长按重命名把 `.mp4` 改成 `.zip` → 用 **RAR** 解压。**改后缀是 MT 管理器的活，不是 RAR 里重命名**（此前写法是「RAR 里长按重命名」，与站长在评论区教用户的操作不一致，已改）。MT 管理器下载：`https://pan.baidu.com/s/1tulRSEinRFpJe_1NSzIVIA?pwd=839m`。用户反馈「电脑上 7z / Bandizip 都解不开、手机上就行」——所以 2.2 与 3.6 都写明「电脑上基本打不开」。3.6 下方挂了**站内评论截图** `assets/guide/mt-mp4-to-zip.png`（站长回复 + 用户确认有效），这是本页唯一「实拍证据图」，**不要换成示意图、也不要删**；手机上它带「点开看大图」角标（`.shot-tip`）。

- **搜索页动效（2026-11-24 加，在 `gen.js` 的 search 页样式段）**：`.result` 结果卡片 `mrhxFade .3s` + 前 6 张 15ms 错峰、其余 90ms；`.result:active` 与 `.search-btn:active` 按压缩放；`.mrhx-detail` 弹窗改为 `opacity+visibility` 过渡 + 内容 `scale(.96)→1`（原来是 `display:none` 硬切）。**该段在模板字符串里，改完必须抽 script/style 校验**。
- **卡片动效（2026-11-24 加，在 `assets/css/site.css`）**：`.node` 入场 `mrhxFade .3s` + 前 6 张错峰 15ms、其余 90ms（整体 ≤390ms，动效库「元素进场节奏」要求 400ms 内）；`.node:active` 缩 3.5%、封面反向放大 1.03（「按压回弹」要求 3%–5%）；跨页用 `@view-transition`（Chrome 126+ 生效，老浏览器自动忽略）；全部带 `prefers-reduced-motion` 降级。**改 `site.css` 后必须重跑 `gen.js`**（页面引用的是内容哈希地址），这两条别写回 gen.js 的 NAV_CSS。

- ★**弹窗里的图片不能加 `loading="lazy"`**（2026-11-24）：游戏介绍弹窗有 FLIP 动画，初始被判不可见，懒加载永不触发、img 高度为 0，表现为「弹窗只有文字没有图」。弹窗内图片用 `decoding="async"`。

- ★**解压码/作弊码按钮（`assets/js/copycode.js`）三条硬纪律**（2026-11-18 修「复制出来是空白」）：
  ⓪ **码要同时留在介绍文本里**（2026-11-18 站长要求）。两趟提取规则的 `return ''` 已改回 `return m0`，
     也就是「介绍里有『解压码：xxx』文字 + 下载行有按钮」双通道——有人浏览器不显示按钮时，点开介绍还能看到码。
     **不要再把文本删掉**，那是 11-18 之前的行为，正是这次被反馈的问题；
  ① 按钮的 `data-code` **必须 HTML 转义**（`escA()`），码里含 `"`/`&`/`<` 时属性会被截断 → 读到空串；
     `gen.js` 搜索页那段同样是运行时拼串，也要转义；
  ② 复制顺序固定为 `navigator.clipboard.writeText → document.execCommand('copy')(临时 textarea) → 气泡兜底`，
     **不要只写 clipboard，也不要依赖 `prompt`** —— 手机 WebView（QQ/夸克/微信/系统浏览器）经常没有该 API、
     静默 reject，甚至 resolve 了却没真写（用户会报「显示已复制但没有内容」）；
  ③ **点击后必须在页面上把码显示出来**（`showCodeTip()` 气泡，`user-select:all`），复制成功也显示。
     剪贴板结果无法回读校验，气泡是唯一能让用户自己救回的手段，别删；
  ③ 按钮全靠页面运行时生成（`.note.mm-editor` + `.result .intro`），**改 copycode.js 后必须重跑 gen.js**
     更新 `?v=` 哈希，否则访客拿的还是旧缓存。
  判据：帖子页上 `document.querySelectorAll('.mrhx-unzip').length` 应等于该页含「解压码」的 note 数，
  且 `data-code` 无空值。

- ★**游戏介绍弹窗（FLIP）两条硬纪律**（2026-11-15 修）：
  ① 动画结束后必须把 `transform` 归零为 `none` 并清 `will-change`（`settleBox()`，420ms 后），
     否则元素常驻合成层，Windows 下小字会发虚——用户表现为「关掉重开就清楚」；
  ② 锁滚动时页面不能横向抖：**正确做法是 `site.css` 里的 `html{scrollbar-gutter:stable}`**（常驻滚动条槽位），
     `lockScroll()` 只设 `body.overflow='hidden'`。
     **不要再给 body 补 `padding-right`** —— `body.narrow` 是 `max-width` 居中容器，加右内边距会把内容顶偏，
     用户看到的就是「打开弹窗后整页往左移」（2026-11-15 第一版就是这么错的）。
  **改 gen.js 的弹窗段后必须重跑 `node scripts/gen.js`，且只提交 gen.js 不提交生成物**（远端可能有后台新帖）。

- ★**首页卡片「评论 N 条」必须分页拉全表**（2026-11-03 修）：`gen.js` 里给首页注入的脚本
  原本一次 `comments?select=url` 拉全表，被 **PostgREST 默认 1000 行上限**截断——全站评论破千后，
  首页数字会明显偏小（求助帖显示 659，实际 1016）。现在按 `limit/offset` 每页 1000 拉到不足一页再统计，
  上限 100000 行兜底防死循环。**判据**：首页求助帖卡片数字应与该帖评论区标题条数一致。
  改的是 `gen.js`，改完必须重跑。

- 最后更新：**2026-11-01**（此后每次状态变化都要更新本段 —— 见下方「AI 维护义务」）
- **「其他资源」菜单排序（2026-11-02 站长指定）**：顺序的唯一真源是 `gen.js` 顶部的 `RES_LINKS` 数组，  **桌面下拉与手机抽屉共用同一份**，改数组即两处同时生效。当前顺序：看片软件 → VPN节点 → 成人壁纸 →
  实用软件 → 影音娱乐 → 游戏破解版合集 → 节点搭建教程 → 不限速工具 → 网盘不限速教程 →
  Tsinho资源库 → Tsinho资源库（在线版）。
  ★**手机抽屉的「点空白收起」白名单必须包含 `.drawer-res`**（`nav.js` 的 `moreDrop` click）：
  漏了的话点「其他资源」按钮会被当成点空白 → 抽屉关闭、列表却展开了（2026-11-02 修过）。
- ★**`resize` 兜底不能用「任何尺寸变化」触发关闭浮层**（2026-11-02，安卓搜索面板被关的真因）：
  `nav.js` 里为「窗口左右缩放防白屏」加过 `window.resize → closeAll()` 的兜底。
  安卓弹出输入法**只改视口高度**，也会触发 resize → 搜索面板刚展开就被关掉（苹果不会，所以只有安卓复现）。
  现在监听里先比 `innerWidth`，宽度没变就 return。**键盘是高度事件，不是缩放。**
- ★**只有真机复现的问题，先上诊断再改代码**（2026-11-02 教训）：连续 7 版靠猜全错。
  现在 `assets/js/nav.js` 内置诊断：网址加 `?diag=1`，右下角出现「日志 N 条 · 点此下载」，
  可导出含 UA / 视口 / 每次面板开关调用栈的 txt。定位完再动手，别再盲改。
- ★**`fixed` 浮层不能放在 `header` 里**（2026-11-02 血泪）：`header` 有 `backdrop-filter:blur(...)`，
  按 CSS 规范这会形成**包含块**，内部 `position:fixed` 会退化为「相对顶栏」定位而不是视口，
  表现是浮层只有顶栏那么高、内容被推出屏幕（搜索框曾经只剩一片灰）。
  **解法**：`nav.js` 初始化时把浮层 `appendChild(document.body)`（`#mrhxSearchDrop` 就是这么做的）。
  同理，`transform` / `filter` / `will-change` 的祖先也会有这个问题。
- ★**搜索浮层规则必须写在 `NAV_CSS` 里，不能只写在帖子页样式块**（2026-11-02 第 7 次修）：
  `#mrhxSearchDrop{position:fixed;inset:0;padding:14vh…}` 原先只在帖子页那段 `<style>` 里，
  `search.html` 拿不到 → 退回旧的 `.nav-drop` grid 折叠块，站长实测「搜完结果再点搜索按钮，
  输入框跑到页面最下面」。现已挪进 `gen.js` 的 `NAV_CSS`（第 244 行附近），全站统一。
  **判据**：`grep -c "14vh" search.html` 应为 1。
- **首页时抽屉不显示「首页」项（2026-11-02 晚）**：已经在首页还列一个「首页」不合常理。
  实现在 **`assets/js/nav.js` 运行时**（按 `location.pathname` 判断，首页/根路径时把
  `#mrhxMoreDrop .drop-menu` 里 `href=index.html` 的项 `display:none`），**不在生成器里过滤**——
  因为帖子页等是 `navHeaderHtml('')` 注入的，`current` 为空，生成侧分不出「首页」和「搜索页」，
  早期按 `current` 过滤会把帖子页/搜索页的首页入口一起删掉（试过，已回退）。
  **改 nav.js 后记得重跑 gen.js**（页面引用带哈希的地址）。
- **公告按钮回窄屏顶栏（2026-11-02 晚，站长要求）**：搜索浮层修好后，撤掉
  `@media (max-width:900px){.hd-bar .ann-btn{display:none}}`，公告按钮与搜索并排显示在手机上；
  同时删掉菜单抽屉里的 `#mrhxAnnDrawer`（避免两个入口）。`nav.js` 里那段绑定有 `if (annDrawer)` 保护，
  删了不会报错。判据：`grep -c "ann-btn{display:none}" index.html` 应为 0。
  ★注意：NAV_CSS 是模板字符串，**往里写注释千万别带反引号**，否则 gen.js 直接语法报错（今天踩过）。
- **公告顶部三个帮助入口（2026-11-02）**：`gen.js` 的 `ANN_TOOLS` 常量渲染
  「解压教程 / 游戏-解压工具 / 网盘不限速教程」三个浅蓝胶囊（`.mrhx-ann-tool`），**固定放在公告标题正下方、正文之前**
  —— 小白不会去看菜单，进群就问怎么解压，所以解压教程必须第一眼能看到。
  同时菜单项「游戏工具」已改名为「游戏/解压工具」（`NAV_MENU`，url 仍 `tools.html`）。
- ★**首页公告改「收纳式」+ 多群防迷路（2026-11-01 夜，站长，两轮调整后定稿）**：
  ① 公告不再每次访问强弹：**本次访问弹一次**，关闭时写 `localStorage` 时间戳；**跨页**累计满 30 分钟
     补弹一次（`sessionStorage` 标记，全场只补一次）；只在页面可见、且用户没在输入/滚动（`idle()` 1.5s）时才弹。
     ★`tick()` 里「还没到 30 分钟」的分支会**按剩余时间预约下一次检查**——少了这段，只有"刚好 30 分钟后
     打开页面"才会补弹，停在原地等是等不到的。
  ② **导航右上角「公告」按钮不展开下拉面板**（第一版做了下拉，站长当场否掉）：点它直接唤起居中弹窗，
     关闭时整张卡缩回这个按钮。逻辑在 `popupHtml` 内暴露的 `window.MRHX_ANN.open()`，`nav.js` 只负责调用。
     ★按钮全站渲染，但 `nav.js` 发现页面没有 `#mrhxPopup`（目前只有首页注入）就把它 `display:none`，
     避免帖子页点了没反应。**要给帖子页也加公告，得先在那里注入 `popupHtml`**。
  ③ 关闭动效 `absorb()` 用 FLIP 把卡片缩向按钮，按钮留红点 `.has-dot`，打开即清。
     ★必须先 `inner.style.animation='none'`，否则入场动画抢走 transform，位移不生效。
  ④ **公告按钮区**（2026-11-01 定稿排版，站长逐条指定）：标题「QQ群 - 防迷路」+ 副标题
     「有更新都会通知，以及防止后续站点没了找不到新站点」，下面 6 个群胶囊 + 3 个联系方式胶囊
     （站长QQ / 站长邮箱 / Telegram），落款 `-Tsinho黄油站-` 在按钮区下方、红色按钮上方。
     数据：`site.json.groups`（`name/qq/url`，**只显示 name 不显示群号**）与 `site.json.contacts`（`name/url`）。
     ★联系方式里带 `copy` 字段的（目前只有站长邮箱）点击行为是**复制到剪贴板**并短暂显示「已复制 …」，
     不是跳转 —— 电脑没配邮件客户端时 `mailto:` 点了没反应（站长 2026-11-01 反馈）。
     `annLinesHtml()` 用 `ANN_SKIP` 把「QQ群：/站长QQ/站长邮箱/Telegram/三、联系方式/-Tsinho」这些行
     从正文滤掉（避免和按钮区重复），落款由 `annSignHtml()` 单独输出。
     群号：主群 1081159850 / 二群 1065985313 / 三群 1063428520 / 四群 1063427149 /
     五群 636931604 / 六群 398770111。
     ★`.mrhx-ann-groups` 有 `max-width:330px`（让 6 群占一行、联系方式占第二行），
     弹窗上下文里要用 `.mrhx-popup-content .mrhx-ann-groups{margin:0 auto}` 才不会被 `margin:0` 压掉居中。
  ⑤ ★样式两份：`gen.js` 的 `NAV_CSS` 与 `assets/css/site.css` **都要有**（首页内联、帖子页读文件），
     漏一份就是"帖子页掉样式"（今晚踩过一次）。
- ★**右下角回到顶部/底部按钮重写（2026-11-01 夜）**：站长反馈「连点两次会先往下再猛往上」。
  根因是两套滚动同时在跑（向下自绘逐帧、向上浏览器 `smooth`），且滚动中 `t()` 会翻转按钮方向，
  第二下点到的是另一个函数。**定稿行为（站长二次澄清）**：每次点击都**立刻打断上一次并反向** ——
  正在滚 → 反向；静止 → 过了一半回顶、否则到底。箭头始终表示「下一次点击会去向哪」。
  实现：统一 `glide(dir)`，内部先 `stopAnim()`；`onclick` 固定为 `toggleScroll`；并加无条件
  `b.classList.add('show')` 兜底。后台 `Tsinhoht.html` 同款：`_toggleScroll` + `_scrollToken` 令牌
  （旧链发现令牌变了立即退出），用 `_scrollUntil` 判断"是否仍在动画中"。
  ★注意：**首页不引 `site.css`**，`.mrhx-top` 的固定样式只在帖子页生效（首页那个按钮无样式，属旧有情况，不用修）。
- ★**搜索加了「类型关键词索引」（2026-10-26，`gen.js` + `search.html` 模板，全站生效）**：
  站长反馈「搜不出游戏」。根因不是丢数据（线上索引 3097 条、帖子页 2276 个标题全在），
  而是**小索引只有标题、没有介绍**，所以搜「巨乳/NTR/露出」这类类型词几乎命中不到；
  含介绍的整库检索只在「标题 0 命中」时才触发。
  解法（方案 B，站长选定）：gen.js 生成 `search_kw.json` —— 每条 = 「【标签】+ 命中类型词」，
  **与 `titlesIndex` 同序**，词表是 gen.js 顶部的 `KW_WORDS`（70 个，要加词改这里）。
  实测线上（3097 条，2.5 秒预算内出结果）：巨乳 17→**217**、露出 10→**74**、NTR 72→**334**，游戏名不受影响（幸福人生 7）。
  ★**体积**：本地 2990 条 60KB / gzip 15KB，线上 3097 条约 118KB / gzip 20KB 左右 ——
  体积小是因为**对 intro 全文做词表检测后再压成短串**，不是截取前 N 字（那样体积大 9 倍还覆盖不全）。
  ★**三级兜底顺序不能乱**：① 表已到 → 本地匹配（标题 ∪ 平台 ∪ 关键词串）；② 表没到但标题有命中 →
  **先出结果，表到了再 `paint()` 补一轮**（漏了这步就只显示标题那几个，症状像「改了没生效」）；
  ③ 表已到仍 0 命中 → 才走原来的 256 分片全库检索。
  ★新增/改词后必须重跑 gen.js（否则 `search_kw.json` 还是旧的）。
- ★**教程页锚点改贴顶 + 解压码速查配图（2026-11-01）**：
  ① `assets/js/smooth.js` 原先把锚点目标**居中**（站长 2026-10-26 要求，适用于帖子页那种整块跳转）；
     教程页是「点一行跳小节」的目录式页面，居中会让只有标题的小块浮在屏幕中间、正文全在下面。
     现加开关：`<body data-anchor="top">` 的页面一律**贴顶**（`tutorial.html` 已加），其他页面行为不变。
  ② 教程页 `#codemap` 六行各加网盘文件名截图，图放 **`assets/tutorial/`**（8 张、约 100KB，命名 `c-<码>.png`）。
     **这批图是教程页专用，别当冗余删掉**；换图同名覆盖即可。
- ★**手机抽屉「其他资源」改为可折叠按钮（2026-11-01，站长）**：原来是「灰色小标题 + 11 个 13px 小卡平铺」，
  与上方 15px 菜单项尺寸不一、还占很长。现在入口是与菜单项同款按钮（`#mrhxDrawerRes` → `.drawer-res-btn`，
  默认 `aria-expanded="false"`），点一下加 `.open` 展开，展开项同规格、左缩进 10px 表示层级。
  **改动必须同步 4 处**：`gen.js` 抽屉 HTML、`gen.js` 的 `NAV_CSS`、`assets/css/site.css`（第二份样式）、
  `assets/js/nav.js`（点击切换）。桌面顶栏 `.res-dd` 下拉不变。
- ★**解压教程页加「看文件名认密码」速查卡（2026-11-01）**：`tutorial.html` 第 02 节后新增 `#codemap`，
  6 条「文件名特征 → 密码」（二小姐/xiebao、多平台真实案例/game、hh/1435.kt、第DEEE节/摸摸鱼ACG、
  动画免责声明与 LXNDGP691 分卷/LXNDLXND、.enc/ykacg），外加「密码是悦悦的请在手机上解」说明。
  同页 02 节末尾那句「没覆盖全部帖子」的提示已随码识别修复一起改写。
- ★**码按钮识别规则放宽（2026-11-01，修「加了码却没有复制按钮」）**：前台靠 `assets/js/copycode.js`
  从 `.note.mm-editor` 的介绍文字里抠出码并渲染成可点复制按钮。旧正则只认「解压码 + 冒号」，导致两类失败：
  ① 写「解压密码: XXX」（求助帖与部分帖子，约 100 处）完全不认；
  ② 写「解压码悦悦」「解压码007721」（无冒号，约 500 处）不认 —— 既没有按钮，码还留在介绍里（站长看到的正是这个）。
  现在三处统一同一套规则：**`copycode.js` / `gen.js` 搜索页 `rowHtml` / `Tsinhoht.html` 的编辑提取与发布清洗**，
  认 `解压码|解压密码|作弊码|赞助码`、冒号可有可无；无冒号时限定 2~40 字、遇空白或标点截断，
  并用黑名单（是/请/见/在/如/为/参考/查看/获取/咨询/私信/留言/后台/群）挡住「解压码是什么」这类句子。
  实测 10月29号帖：78 张卡，旧规则处理后 19 张仍在介绍里残留码文字 → 新规则 0 张；求助帖 332 张卡生成 119 个解压码按钮。
  ★**改完必须重跑 `gen.js`** —— 页面引用的是 `assets/js/copycode.js?v=<内容哈希>`，不重跑访客拿的还是旧文件。
- ★**发布器时间戳并入主提交（2026-11-01，修「帖子发了却看不到」）**：症状 = 帖子页、标题、图标都上线了，
  但 `timestamps.json` 里没有这一条 → 首页与后台列表都按「无时间」排到最后，看着像没发布（本次 11月1号帖）。
  根因两处：① 时间戳是**发布成功之后**才单独写的一步，用户看到「发布成功」就关页面，那一步直接中断；
  ② 那一步走 `putFile` 只重试 5 次（累计 12 秒），而发布立刻触发 Actions 连推，经常打不过。
  现在：`publish()` 把 timestamps **并进同一次 `atomicCommit`**（帖子+标题+图标+时间戳一次提交完），
  补写路径也改用 atomicCommit；读不到线上 timestamps 时先发帖、事后补写，不阻断发布。
  排序侧双保险：`gen.js` 首页排序与后台列表在缺时间戳时**回退文件名日期**（20261101pc / 8.10 / 8月10），
  只有认不出日期才沉底。★编辑旧帖仍不更新时间戳（站长 2026-09-23 要求，帖子留在原位）。
  ★历史同源事故：10-23（人工补 20261023pc）、10-13（时间戳被本地旧版洗掉）、11-01（本次）。
- ★**后台统计页口径修正（2026-10-31）**：`postCount` 原来是「`page_views` 里有访问记录的页面数」
  （实测恒为 61），却被当成「帖子总数」显示，且 7 天快照每行都套用最新一条 → 整列都是 61。
  现在改为 **GitHub tree 根目录 `2026*.html` 数 + `qzt.html`**（真实 76），并写进 `window.__mrhxPostTotal`
  供快照回写使用；明细表把恒定的「帖子数」列换成**下载率**（当日下载 ÷ 当日访问），每日 KPI 也加了「下载率」。
- ★**站点头部 logo / 标签图标改为仓库本地文件（2026-10-31，图床挂了）**：
  原 `SITE_LOGO_IMG` / `SITE_ICON_IMG` 指向自建图床 `tsinho.us.ci`，**该域名已整体 502**，
  表现为「电脑端正常（缓存）、安卓不显示、iOS 裂图」。现改为**仓库根目录的 `logo.webp` + `favicon.webp`**，
  彻底不依赖外部图床。换 logo 的正确流程：
  ① 替换根目录 `logo.webp`（建议 ≤320px 宽、WebP、裁掉白边）与 `favicon.webp`（180×180 方形，取 logo 左侧猫头）；
  ② `scripts/gen.js` 顶部两个常量保持相对路径，**重跑 gen 让所有生成页换上新图**；
  ③ 生成流程之外的页面要手改：`daily.html`、`pc_live2.html`、`pcaz_live.html`、`404.html`
  （sponsor/tutorial/tools/download/mianze 由 gen 每次重写页头，无需手改）。
  ★图片清单里 logo/favicon 属于**品牌资源，允许常驻仓库**，不受「图片只存线上」那条约束。
- ★**近似名兜底 + 补全绕缓存重试（2026-10-30，站长反馈「妈妈冰淇淋搜不到」）**：
  ① `runFullSearch` 在 精确→乱序 都 0 命中后，加第三层「查询词删任意 1 字再匹配**标题**」——
  妈妈冰淇淋→奶妈冰淇淋（删「妈」=「妈冰淇淋」是子串）、束缚俱乐部→拘束俱乐部（删「缚」同理）；
  命中后照旧标「已放宽匹配」。只匹配标题不匹配介绍，防止边缘结果泛滥。
  ② 「详情加载超时」真因不是数据缺失：**刚发布的帖子分片还没同步到 raw/jsDelivr，而第一次拉到的
  旧分片结果被 `_shardCache` 缓存，普通重试永远吃旧数据**。已改三级重试：
  700ms 普通重试 → 4s 后**带 `?t=时间戳` 绕缓存重拉**（`loadShard(s,bust)`，缓存键 `s+'#b'`）→ 才降级文案。
  ★给分片加任何新的取数路径都要考虑 `bust` 透传（`loadShards/loadShardsLimited/prefetchPage`）。
- ★**搜索结果「只有名字没图」的真因已修（2026-10-26，`gen.js` 搜索段，站长反馈第 1、2 条）**：
  `enrichWithFull()` 原来**不管有没有查到全量记录都把 `_partial` 置 false** —— 分片里少一条（或该片请求超时）
  就渲染成永久空卡（只有标题+查看详情，没介绍没图），**只能刷新才好**。现在三条一起改：
  ① 只有真拿到全量记录才标完成；② 结果卡在 `_partial` 时补上 `skel` class（旧代码 `markPartialFail` 查
  `.result.skel` 但卡片根本没这个 class，所以「详情加载超时」兜底从来没生效过）；③ 整片重拉一次（`_retriedOnce`），
  重试过还缺就 `markPartialFail()` 转成超时文案，骨架不会永远转。`paint()` 里要重置 `_retriedOnce`。
  ★验证口径：`grep -o '<div class="result[^"]*"><div class="rt">'` 只数真实卡片 ——
  直接 grep `class="result skel"` 会把页面里 `skelRow()` 的源码字符串也算进去，看着像「还有骨架没补全」（已多次误判）。
- ★**搜索卡图片必须先占位再加载（2026-10-26 晚，站长要求「图没出来也要留位置 + 骨架扫描」）**：
  `.result .img` 现在**固定 `width:300px; max-width:100%; aspect-ratio:5/3`**，容器自带扫光骨架
  （`linear-gradient` + `mrhxSk` 动画），`img` 默认 `opacity:0`，加载成功后由 **capture 阶段的 `load` 监听**
  加 `.ok` 淡入；`.result .img:has(img.ok)` 把扫光停掉。
  ★**不能去掉容器的 width / aspect-ratio**：`<img>` 未加载时高度是 0，整块会塌成一条空白（站长截图就是这个）。
  ★`load` 事件**不冒泡**，监听必须用 `addEventListener('load', fn, true)`，否则永远收不到。
  ★`skelRow()` 与 `_partial` 骨架里的图位也统一成 300×180，否则补全完成时卡片会跳一下。
  ★改完重跑 `node scripts/gen.js`（CSS 与骨架都在 `searchPage` 模板里）。
- ★**后台「滚动到底部」按钮停半路（2026-10-26，`Tsinhoht.html`）**：`topBtn` 原来只算一次
  `scrollTo(documentElement.scrollHeight)`；卡片加了 `content-visibility:auto` 后，屏外卡片是在滚动过程中才真正渲染，
  **scrollHeight 会一边滚一边变大**，所以第一次必然停在半路，点三四次才到底。现在改成
  `mrhxScrollToBottom()`：滚到当前底 → 结束后重量一次 → 还差就续滚（最多 6 段）。
  ★以后后台再加「滚动到某个位置」的逻辑，都要考虑 `content-visibility` 带来的高度变化。
- ★**后台点「＋ 添加一个游戏」没滚到新卡片（2026-10-27，`Tsinhoht.html` 的 `scrollCardIntoView`）**：
  根因同上一条 —— 屏外卡片按 `contain-intrinsic-size` **估高**（原来写 600px，真实卡片约 800px），
  265 张卡累积误差能到**几千像素**，滚过去自然不在新卡片上。两处一起改：
  ① `contain-intrinsic-size` 600px → **800px**（接近真实高度，误差小一个量级）；
  ② `scrollCardIntoView` 改成**反复校正**：先 `smooth` 滚一次，320ms 后量 `d.getBoundingClientRect().top`
  与目标差 > 6px 就 `auto` 补跳，再 130ms 一校，**最多 5 次**（每次滚过去都会让更多卡片完成真实布局，
  位置还会变，所以必须校到收敛；上限是防死循环）。
  ★实测（独立复现页，40 张卡）：最终 top=85、目标 84，2 步收敛。
  ★**别用「给容器加 class 关掉 content-visibility，量完再恢复」的解法** —— 实测恢复后
  `contain-intrinsic-size:auto` **并不会记住**刚才的真实高度（25 张卡时位置从 15704 弹回 15128），
  滚动位置会突然跳走。
- ★**赞助统计与感谢名单（2026-10-28，`sponsor.html` + `Tsinhoht.html` + `supabase/add_sponsors.sql`）**：
  站长要求「赞助页显示有多少人赞助、赞助了多少」。**硬约束**：微信/支付宝个人赞赏码**没有回调接口**，
  到账拿不到 → 数据只能站长在后台「赞助记录」页签**手动逐笔录入**（别去接支付 API，做不到）。
  前台：**2026-10-28 v6 定稿 = 上下堆叠单栏**（站长迭代三轮：640px 太小 → 码要主位不是副位 → 两栏一长一短不好看
  → 最终「二维码在上、感谢名单在下，跟手机端一样」）。容器 **960px 单栏**，顺序固定为
  **标题 → 宣讲 → 统计（两格并排：人数/累计）→ 两张收款码（各约 330px）→ 感谢名单（桌面两列 / ≤780px 单列）
  → 说明四格（桌面 4 列 / ≤920px 2 列）**。手机与桌面**结构完全一致**，只差宽度和名单列数。
  ★**对齐约束**：收款码区 `.qr-row` 必须与上方 `.stats` 两格**同宽同中心**（去掉 max-width、`gap:0`），
  两码之间用 `.qr-item+.qr-item{border-left}` 的竖线分隔，与统计格的分隔线落在同一条 x 上 —— 四宫格结构。
  实测 1440 视口：统计格1/码1 都是 250–705（中心 477）、格2/码2 都是 705–1160（中心 932），码宽 429px。
  ★**两码图案必须视觉等大**：原图留白比例不同 —— `weixin.webp` 图案只占宽 **85.4%**（396 图里 338），
  `alipay.webp` 占 **90.6%**（1146 里 1038），所以元素同宽也会「微信小、支付宝大」。
  解法是给支付宝图补内边距 `.qr-item:nth-child(2) img{padding:2.87%}`（把 90.6% 压到 85.4%），
  实测图案 365px vs 364px 等大。**换任何一张赞赏码图都要重测占比**（`sharp().trim()` 量），别照抄 2.87%。
  ★纪律：**不要再改回左右两栏** —— 两栏会出现「一边长一边短」，站长已明确否掉；收款码必须排在名单之前。
  ★**人数口径 = 唯一昵称数**（同名多笔算 1 人），累计 = 全部金额之和；表里**没有备注字段**（站长明确不要）。
  ★**降级铁律**：表没建（404）、无记录（空数组）、网络失败 —— 三种情况统计条与名单都必须保持 `hidden`，
  页面主体照常，**不许出现报错文案或空白框**（三种都已实测）。
  ★RLS：anon 只读 `visible = true`，`x-admin-key` 全权；密钥当前沿用 README 里那串（见审计 R-02 的轮换建议）。
  ★**建表脚本在 `supabase/add_sponsors.sql`**，换库/新环境必须跑一次，否则前两块永远不出现。
  首批 16 笔历史赞助的录入脚本是 `supabase/seed_sponsors_20261028.sql`（按「昵称+金额」判重，可重复执行）。
  前台名单**只显示序号 / 昵称 / 金额，不显示日期、不区分微信还是支付宝**（站长 2026-10-28 明确要求）。
- ★**后台卡片「移动」按钮点了只见页面下移、看不到输入框（2026-10-28，`Tsinhoht.html` 的 `.move-box`）**：
  `.move-box` 原来是卡片的**最后一个子元素**，`position:absolute; top:100%` 让它落到卡片底边之外；
  卡片带 `content-visibility:auto`（隐含 `contain: paint`，会裁剪超出边界的绘制），于是框被裁掉看不见，
  而 `input.focus()` 又把页面滚到那个不可见的位置 —— 症状就是「页面往下移，但没有位置输入框」。
  修法：把 `.move-box` 移进 `.ghead` 内（紧跟 `.gbtns`），并给 `.ghead` 加 `position:relative`；
  `focus()` 改 `focus({preventScroll:true})`。实测对照：旧结构 offsetParent=`game`、框落在卡片外 3px（被裁）；
  新结构 offsetParent=`ghead`、框完整落在卡片内。
  ★**纪律**：以后在 `.game` 卡片里新增任何**绝对定位弹层/下拉**，都必须挂在 `.ghead` 或卡片内的上游元素上，
  **不能挂在卡片末尾靠 `top:100%`** —— `content-visibility` 的 paint 裁剪会把它吃掉（卡片外的东西一律不可见）。
- ★**窗口缩放后整页变白（2026-10-26，`assets/js/nav.js`，防御性修复）**：根因未复现（无头环境无法真实改窗口宽度），
  怀疑是断点来回切时 `.open` 浮层没收、或 `body{overflow:hidden}` 锁没解开。现在加了 160ms 防抖的 resize 兜底：
  统一 `closeAll()` + `moveDrops()` + 清 `body.style.overflow`，资源下拉也单独在 resize 时收起。
  **以后新增任何浮层，都要在 resize 兜底里一起收掉。**
- ★**导航新增「其他资源」下拉 + 抽屉资源区（2026-10-24，`gen.js` / `site.css` / `nav.js`，全站生效）**：
  帖子页底部那排外链搬进导航 —— 桌面顶栏「其他资源」按钮放在**菜单最后一项（备用站后面）**，
  悬停或点击后**竖着一条一条**往下铺（196px 宽、右对齐、超过 520px 高可滚动）；
  手机抽屉在菜单按钮下方加资源区（**一行一条全宽**，2026-10-24 站长改：一开始做成多列小胶囊被否）。
  **清单唯一真相是 `gen.js` 顶部 `RES_LINKS`**。★**帖子页底部那排重复的资源按钮已删**
  （2026-10-24 站长：顶栏有了就不用放两遍），只保留「← 上一期 ｜ 官网 解压教程 ｜ 下一期 →」；
  恢复办法：把 `resBlockHtml` 拼回 `mkNav`（`RES_LINKS` 没删）。
  ★`.menu` 桌面端必须 `overflow:visible`，否则竖排面板会被 `.menu` 的 `overflow:hidden` 裁掉。
- ★**帖子底部导航行加了「赞助本站」（2026-10-26，`gen.js` 的 `mkNav` + `site.css`，全站帖子生效）**：
  ★**位置（站长二次纠正）**：必须**紧挨「解压教程」**，不是挨着「下一期」—— 所以它只有**一份 DOM**，
  放在 `.mrhx-navmid` 组尾（桌面就是 `上一期 ｜ 官网 解压教程 赞助本站 ｜ 下一期`）。
  ★**只有一份 DOM、两端文案都是「赞助本站」**（2026-10-26 晚站长否掉「桌面赞助本站 / 手机赞助」两套，
  也否掉淡红底红字 —— **颜色必须与旁边按钮完全一致**，一排里只它是红的像报错）。
  手机端靠 `@media(max-width:720px)` 里把 `gap` 压到 4px、按钮 `padding` 压到 7px 8~9px，让五个按钮挤进 342~350px；
  **内边距 8px 已是硬上限**，加按钮或改文案前先按 350px 重算总宽（当前实测 334/350）。
  ★手机端 `.mrhx-navmid{min-width:0;overflow-x:auto}` 只是兜底，**别把它当主要手段**（横滑会把「官网」藏起来）；
  改这一行也别给 `.mrhx-navrow` 加 `flex:1` 的东西，否则中间组失去收缩空间就会溢出。
  三个坑写在 `【全站导航与样式维护】交接文档.md` §2.5：`.res-dd` 不能 `position:relative`（否则面板缩成按钮宽）；
  按钮与面板间 10px 空档要留 220ms 关闭缓冲；悬停已展开时点按钮必须仍是「开」（`resByClick` 标记）。
  同批：顶栏「搜索/菜单」小字改为**两端都显示**（原来被 `@media(max-width:540px)` 包着，电脑端没有）；
  抽屉「首页」补图标；抽屉结构改「头固定 + `.drawer-body` 整块滚动」。
  **代价：顶栏高了 10px**（`.hd-bar .acts{margin-bottom:12px}` 给那行小字腾位置）。
- **解压工具页 + 解压教程页新增 enc（2026-10-24）**：`tools.html`「解压工具」区在 lz4 之后加
  「enc 解压工具 · 先解密出 zip」（百度 `1JxWiph5imY8Z-3kEM-9ORg`，pwd 839m）；
  `tutorial.html` 04 区加 `#enc` 卡片「enc 加密文件怎么解」（拖进程序 → 原处生成 zip → 正常解压），
  文件类型表加 `enc` 行，01 快速定位加「文件是 .enc」一行。**enc 是加密容器不是压缩包**，
  WinRAR/ZArchiver 都打不开，必须先解密再解压 —— 文案不要写成「换解压软件」。
  ★卡片下载按钮放在**标题右边**（`.enc-card .faq-title{display:flex;gap:10px}`），文案「下载 enc 解压工具」；
  曾试过放第一行步骤右侧（要 150px 留白）被站长否掉。
  ★文件类型表里指向下方卡片的措辞必须是**「见下面」**——卡片就在表的下方（曾误写「见上面」）。
- ★**全站锚点跳转 bug 已修（2026-10-24，`assets/js/smooth.js`，影响全站）**：原来
  `var target = id === 0 ? document.documentElement : querySelector(href.slice(id))` ——
  但 `href="#pwd"` 的 `indexOf('#')` **也是 0**，于是所有纯锚点链接都被当成「回页面顶部」，
  表现就是「点了速查表没到对应位置」。同时它对 `tools.html#unzip` 这类**跨页锚点也 preventDefault**，
  导致跨页跳转直接失效。改后规则：**只处理 `href` 以 `#` 开头的纯页内锚点**，其余一律放行；
  目标解析用 `hash === '#'` 判回顶部；`offset` 70→78。
  **这段代码是全站共用**，以后动它必须同时回归：① 页内 `#锚点` 能滚到位；② `xxx.html#锚点` 能正常跳页。
  ★**落点策略（站长要求「内容要落在中间、不能被顶栏挡住、不能划过头」）**：目标是「区块」不是「标题」，
  按**目标块高度**决定落点 —— `th <= vh - 顶栏` 时**居中**（`lead = (vh-th)/2`），
  块比视口还高时**留出约 18% 视口**（`lead = vh*0.18`，电脑 900px 视口约 162px、手机约 137px）。
  ★**2026-10-26 起 Lenis 已下线**（站长要求「不用那个滑动动效了」）：`smooth.js` 不再 new Lenis，
  滚轮/触摸一律原生；锚点改成 `window.scrollTo({top: 目标绝对位置 - lead, behavior:'smooth'})`，
  lead 算法不变（居中 / 18% 两条分支）。gen.js 的 `SMOOTH_SCRIPTS` 只剩 smooth.js 一行，
  独立页里的 lenis 标签会被剥掉；`assets/js/lenis.min.js` 文件仍留在仓库，要恢复平滑滚动把它加回那行即可。
- ★**浮层锁滚动（历史坑，Lenis 时代踩过，仍然有效）**：当年 `smooth.js` 用 Lenis 直接驱动 window 滚动，
  **光把 body 设 `overflow:hidden` 是拦不住它的** —— 滚轮落在浮层上会被接走滚页面，浮层自己不动
  （站长原话「滑动之后是页面在滑动 不是侧边栏」）。当时三条一起修：`window.__mrhxLenis` 暴露实例、
  开浮层 `lenis.stop()`、内部容器 `data-lenis-prevent` + `overscroll-behavior:contain`。
  **Lenis 下线后只剩 `overscroll-behavior:contain` 真正起作用**（`data-lenis-prevent`、nav.js 里的
  stop/start 都成了空跑兜底，保留不删是为了以后恢复 Lenis 不丢逻辑）。
  **以后任何新的全屏浮层/抽屉，锁背景滚动必须写 `overscroll-behavior:contain`。**
- ★**独立页的 smooth.js 引用要带内容哈希**（2026-10-24 修）：五个独立页原来**没带 `?v=`**
  （mianze 还留着老哈希），改过脚本后访客会继续用缓存旧文件；gen.js 的独立页同步步骤已统一补齐，
  并会顺带删掉页面里的 lenis 引用。
- ★**查 GitHub Pages 是否已部署，curl 必须带 `--compressed`**（2026-10-24 差点误报成「没部署」）：
  Pages 返回 gzip，curl 不解压时 `grep -c` **永远返回 0**，看起来像线上还是旧版。正确命令：
  `curl -s --compressed "https://tkporl.github.io/mrhyfx/xxx.html?cb=$RANDOM" | grep -c 关键词`。
  判断「仓库有没有」用 `raw.githubusercontent.com`（不压缩，可以直接 grep）；两者都确认才算部署完成。
  配套兜底：`tutorial.html` / `tools.html` 的 `.sect[id]{scroll-margin-top:88px}`（lenis 不启用时走原生跳转）。
- **游戏工具页：27 个工具图标（2026-10-24，`tools.html`，本地完成 · 未推送）**：
  演进过程：第一版（速查表 + 分类编号 + 线条图标 + 27 条用途说明）被站长否掉并还原 →
  第二版字母圆标 → 站长坚持要**应用自己的图标**，于是第三版定稿：
  **15 个真图标以 WebP 72×72 base64 内联**（`.tool-ico img` + `object-fit:cover`，36px 圆角方块，零外链）：
  joi / RPGMPlugin / Kirikiroid2 / Tyranor / Winlator / ONScripter / 解压专家 / ZArchiver Pro / RAR-mod /
  WinRAR / Motrix / IDM / NDM / ADM / DirectX 运行库；
  **其余 12 个用分类描边 SVG**（`.tool-ico svg`，19px 灰线：手柄 / 翻译 / 扳手 / 文件 / 压缩包 / 下载 / 齿轮 / 地球 / 放大）。
  ★**凑不齐的原因**（实测记录，别再重复挖）：能自动抓到的是 zarchiver.ru、win-rar.com、motrix.app、
  internetdownloadmanager.com、neatdownloadmanager.com（`/templates/neat/favicon.ico`）、winlator.com、
  GitHub `Weiss-UltimateSavior/Tyranor-Next`、`YuriSizuku/OnscripterYuri`；
  **rpgmakerplugin / joiplay 停更、Kirikiroid2 仓库无 app 图标、汉化/改数据/自动解压/转区/放大是民间打包工具没有 logo、
  运行库是微软组件** —— 这 12 个只能由站长手动提供图片。
  素材与转换脚本在 `_本地改动备份_20261024_0625/tool-icons/`（`icons.json` / `icons2.json` / `strip*.png`）。
  ★**站长给的图可能是「白色图形 + 透明底」**（2026-10-24 joi 踩到）：直接内联会在 `#f6f5f3` 浅色卡片上**整块看不见**，
  表现为「图标是白的 / 空的」。判断法：解 WebP 看 `非白像素占比`，joi 只有 4.4%（其余真图标 20%~94%）。
  **修法：把 logo 居中合成到深色方形画布**（joi 用 `#171A2D`，logo 缩到高 470/512）再缩到 72×72 出 WebP，
  既保住原图形又跟真机图标一致。以后收到透明底白图先做这一步，别直接往 HTML 里塞。
  ★**给 27 个工具批量加图标时的坑**：用「工具名前缀」做替换会互相吃掉 —— `自动解压工具 · 无需设置` 和
  `自动解压工具` 前者包含后者，`replace` 直接把图标插到了前者头上，导致一个工具有两个图标、另一个没有。
  **教训：同类条目名有包含关系时，必须用完整结构（`<div class="tool-name">全文</div>`）匹配，不要用前缀。**
  核验：27 工具 / 27 图标（15 img + 12 svg）/ 结构平衡；Chrome 无头截图 1000px 与 390px 两档已肉眼过。
  **`#unzip` `#runtime` `#other` 三个锚点必须保留**（解压教程页跨页链接目标）。这页**不参与 gen.js 生成**。
- **解压教程页重排（2026-10-24，`tutorial.html`，本地完成 · 未推送）**：结构从
  「先装工具 → 按类型 → 手机 → 密码 → 损坏 → 常见问题 → 快速定位」改成
  **「你是哪种情况（7 条可点跳转）→ 解压密码 → 按报错解决 → 按文件类型解压 → 手机 → 解压完了打不开」**。
  改动依据（`search_index.json` 2620 帖实测）：**942 帖（36%）带解压码**，原页却把「解压密码」写成「无」并注「某些游戏可能有」；
  「常见问题」与「快速定位」有 5 条完全重复（CRC/缺字/报毒/乱码/mp4），已合并去重；
  补上 **lz4**（站内 11 帖，原页完全没提，工具在 tools 页）；「让电脑显示文件后缀」从列表中间提到类型表之前当**前置步骤**。
  锚点：`#pwd` `#err` `#type` `#run` `#tools`，`.sect[id]{scroll-margin-top:88px}` 防 sticky 顶栏压住标题；
  速查表用 `<a class="tut-item">`，**必须显式给 `color:inherit;text-decoration:none`**（本站没有全局 a 样式，否则蓝字下划线）。
  **第二轮（同日）按站长反馈补的四处**：
  ① 「解压密码」区新增前置说明 **「帖子里的介绍怎么打开」= 进帖子后点封面图才会弹出介绍**
  （卡片下面那行「点击图片查看完整介绍」用户根本不看，必须写死）；密码位置改成 **上 / 中 / 下三段都可能**，
  并写明「解压码按钮没覆盖全部帖子，老帖不少没转换成功，没按钮≠没密码」；
  ② 新增区块 **「先装一个解压工具」**（`#tools`）：WinRAR / ZArchiver Pro / RAR-mod / lz4 解压工具，各带下载跳转；
  ③ 跨页链接精准化：`tools.html#unzip`（解压工具）/ `#runtime`（运行库）/ `#other`（转区工具）——
  **为此给 tools.html 的三个 `<h2>` 加了 id**（`unzip`/`runtime`/`other`）并补了 `scroll-margin-top`；
  ④ 速查表第 3 条文案「下来是」→「下载下来是」。
  ⑤ 页面最底部新增 **「还是搞不定？进 QQ 群问」**：QQ 一群 `1065985313`、QQ 聊天群 `1063428520`，
  跳转 `https://qm.qq.com/q/IF0izlaKQg` / `https://qm.qq.com/q/9duTl9TlYW`，按钮 `.qq-btn`（浅红胶囊，hover 反色）。
  加群的理由写的是真实原因：**求助帖目前只能发文字、发不了截图**。以后 qzt 支持图片了记得回来改这句。
  **第三轮（同日）结构收敛——站长原话「感觉内容特别乱但说不上来」**：量化诊断是
  「2921 字切成 8 章 / 8 白卡 / 6 列表 = 14 个容器，平均每 200 字换一个块，且解释用白卡、清单用列表、
  速查用可点列表三种外壳交替」。改法：**章节 8→6、容器 14→9**，容器统一成「解释整段进一张卡、清单才用列表」，
  并给 6 个章节加 **01-06 编号**（`.sect h2 .no`，浅红胶囊，红竖线保留）。现在的 6 章是：
  **01 你的问题是什么 / 02 解压密码 / 03 解压时提示出错 / 04 解压怎么解 / 05 解压完了打不开 / 06 进 QQ 群问**。
  锚点 `#pwd #err #unzip #run #qq`。内容未删，只是合并容器、压缩措辞。
  **04 节的四个解压工具下载按钮 `.tut-dl`（红底白字胶囊，与 tools.html 的 `.tool-dl` 同款）直接指向百度网盘分享**（不是跳 tools.html），链接与 tools.html 里同一工具一致：
  WinRAR `11dfLh1SqSUqJD4oDQaj6tg`、ZArchiver Pro `1Khcpamh93AVuGLWDqfuDMQ`、RAR-mod `1HyfLA_9uu0fREYoI6eYqFg`、
  lz4 `13Bs3RyYl5df2AKwCwMejzg`（均 `?pwd=839m`），全部 `target="_blank"`。
  ★**这两处链接是重复维护的**：以后换网盘地址，`tools.html` 和 `tutorial.html` 都要改。
  ★**按钮样式必须提权写 `.tut-card a.tut-dl`**：`.tut-card a{color:#e5484d}`（0,1,1）优先于 `.tut-dl`（0,1,0），
  只写 `.tut-dl{color:#fff}` 会被覆盖成**红底红字、文字完全看不见**（2026-10-24 真实踩到）。
  本站所有「在 .tut-card 里放按钮」的场景都要用「父级 + 类」的组合选择器。
  **类型表补了 7z 一条**；下面新增一张「这几种有视频」卡，4 个「看视频」按钮（同为 `.tut-dl` 样式）：
  视频类 `16iW75rSGu6cDhed0HB-swA`、7z `1kyZze6rwJQVpD81N4EJ4GA`、lz4 `1DBeXVIELRgyzJkDa4sy3oA`、
  mp4 `1J85sfzM6wvsMqzUudQ4nBA`（均 `?pwd=839m`）。**这些都是站长提供的网盘分享，换地址要跟着改。**
  ★**卡内按钮必须右对齐成一条竖线**（2026-10-24 站长反馈「按钮不平行、很影响观感」）：
  `.faq-step{padding-right:104px}` + `.faq-step .tut-dl{position:absolute;right:0;top:50%;transform:translateY(-50%)}`；
  手机端 `position:static;display:block;width:fit-content`（按钮独占一行、左对齐）。
  **因为绝对定位了，`.tut-dl:hover` 里不能再写 `transform`**（会把 translateY(-50%) 顶掉导致按钮跳动）。
  按钮文案统一 4 个字：「前往下载」「前往观看」——字数一样才会左右边缘都对齐。
  这页同样**不参与 gen.js 生成**。备份 `_本地改动备份_20261024_0625/tutorial.before.html`。
- **不限速教程页重做（2026-10-24，`download.html`，**已上线 commit `4d54cdeb9`**）：整页从「答疑」改成
  **5 个网盘的教程入口**（百度 / 夸克 / UC / 迅雷 / 123）+ 一个本站工具卡（**TsinhoLink**），
  每张卡片跳对应的**百度网盘分享链接**，教程正文放百度网盘、页面只做索引。
  **所有链接集中在页面顶部 `var TUT_LINKS = {...}` 一处**（baidu/quark/uc/xunlei/pan123/tool），
  留空时卡片自动去 href 并显示「教程准备中」（`is-todo`），绝不会跳错页 —— 换链接只改这一处。
  **图标是 base64 内联的 WebP**（96x96，工具卡 144x144，共约 24KB），零外部请求、不会裂；
  素材与转换产物在 `_本地改动备份_20261024_0625/icons/`（含 5 个官方 favicon 原件 + `icons.json`）。
  **卡片是横排**：`.np-ico`(38px 圆角) + `.np-body`（`.np-name` 主名 + `.np-speed` 实测速度小字）+ `.np-go`(浅红胶囊，hover 反色)，
  `flex-wrap` 让工具卡的 `.np-desc` 独占第二行；`.np-body{min-height:44px}` 保证缺速度行的卡也等高。
  ★**命名要一眼看出是「教程」而不是「下载 APP」**（用户明确反馈过这个歧义）：
  卡片名写成「百度网盘不限速教程」「迅雷网盘不限速教程」（不是「迅雷」），板块标题是「按网盘看不限速教程」，
  hero 副标题「5 个常用网盘的不限速下载教程，想看哪个点哪个」。
  **实测速度（2026-10-24 站长自测，随网络/账号权益变化）**：百度 80MB/s（看自家网速）、夸克 5MB/s、
  UC 7MB/s（看账号权益）、迅雷网盘 1MB/s 稳定、**123 网盘 15MB/s 左右**。五张卡都有速度行，
  速度数据只能来自站长实测，**不要替缺数据的网盘编数字**。
  **没有备注、没有分类标签**——这是用户明确要求的：
  ★**不要为「页面看起来太空」自造通用建议 / 分类标签 / 口号式备注**，用户一眼识别为 AI 凑内容，
  且与工具真实功能对不上。宁可留白，只写真实可核的信息（例：站点实际用了哪些网盘、
  移动云盘 609 条老帖可能失效）。
  这页**不参与 gen.js 生成**（在 `DEFAULT_EXCLUDE` 里），改它不需要重跑 gen。
  已补 `meta description`（与 tutorial/tools/index 一致；手维护页新增内容时记得顺手补 SEO 两件套）。
  备份：`download.before.html`（初版）/ `download.before-v3.html`（删内容前）在同目录。
- **搜索提速（2026-10-24，commit `0dc51a65e`，已上线）**：搜索卡片"只有标题、详情十几分钟不出来"的根因是
  **补全分片太大**（16 片，单片 189KB / gzip 65KB），国内弱网下一个请求就能卡死。改动四处：
  ① **分片 16 → 256 片**（`gen.js` 的 `SHARDS`，生成侧与 search.html 里的常量必须一致），
  单片约 10 条 ≈ 10KB / gzip 5KB；片号改用 **`url+标题` 哈希**分配（不是数组下标 % N），
  这样新发一篇只改动它自己那一片，否则每篇都会让 256 个文件整体偏移、仓库暴涨；
  ② 搜索页只补**当前这一页**涉及的片（`prefetchPage`），不再一次拉全部命中片；
  ③ **两条腿竞速**：本地相对路径与 jsDelivr 镜像同时发，谁先回用谁并记住赢家（`_fastSrc`），
  每条腿 8 秒超时；④ 两条都失败时把骨架换成「详情加载超时，点右上查看详情」（`markPartialFail`），
  不让骨架永远转。**改片数时三处要同步**：`SHARDS`（生成侧）、`SHARDS`（search.html 常量）、
  以及「分片数变了旧文件不会自动删」——0..N-1 覆盖写，缩小时会留孤儿文件（无害但会占仓库）。
  ★**验证方法**：`raw.githubusercontent.com` 拉 `search_detail_0.json` 看体积（应约 7-10KB），
  再解析 `search.html` 里的 `window.MRHX_TITLES` 取某条的 `p`，拉对应片确认含该条完整数据。
  ★**本地不要跑 gen 后提交产物**：本地长期缺后台发布的帖子页（`git status` 里的 ` D 2026xxxx.html`），
  本地生成的索引会少游戏——只提交 `scripts/gen.js`，让 CI 在远端全量生成。
- **后台发布卡片改版（2026-10-23，Tsinhoht.html，未提交）**：① 游戏介绍粘贴单行【…】标题自动补换行；
  ② 粘贴时自动提取游戏名称（**仅名称为空时**，不覆盖手填）。
  ★**2026-11-02 重写提取规则**（旧规则只认「开头带【】标签组」，站长爬取工具的 275 条标题里
  19 条是「名称直接开头、【PC+安卓】在结尾」→ 名称留空，3 条英文游戏被抓成「NTR」「JK」）。
  现规则在 `Tsinhoht.html` 的 `pickName()`：① 只取第一行；② 剥掉开头与结尾的所有【…】标签组；
  ③ 在**中英交界处**切（空格前是中文/中文标点、空格后是拉丁字母）→「怪物娘酒馆 Monster Girl Tavern v1.0b」
  得「怪物娘酒馆」；④ 纯英文标题才去版本号（`v0.3` / `Ep.1` / `Beta`）。
  275 条实测：提取为空 0 条。**改这段前先拿那 275 条标题回归一遍**，别再靠单条例子判断。
  备份 `_本地改动备份_20261102_pickname/`。
- ★**卡片「下载链接」的「打开」按钮（2026-11-04 加，2026-11-07 改为每框一个）**：`Tsinhoht.html` 的
  `.links` 里两个输入框各自包一层 `.lnk-wrap`，右端内嵌一个 `.lnk-open`「打开」小胶囊，
  `data-target` 指向自己那个输入框（`.g-linkB` / `.g-linkM`）。点了在新标签打开该框里的地址。
  存在理由：站长复制游戏名后想直接点开网盘粘贴，若先去浏览器粘链接会占掉剪贴板、只能再按 Win+V；
  而双端游戏两条链接时，只做一个按钮会分不清开哪条。
  空值不跳转只 toast；没写协议自动补 `https://`。用事件委托，动态建的卡也生效。
  实测：`btns=2 | first=…/AAA | second=…/BBB | insideInput=true`。
  ★**位置定稿：按钮组绝对定位在输入框内右侧**（2026-11-07 站长两次返工后的结论）：
  `.lnk-wrap` 定位上下文，`.lnk-acts{position:absolute;right:8px;top:50%;transform:translateY(-50%)}`，
  输入框 `padding-right:112px` 留位，按钮 `white-space:nowrap;flex-wrap:nowrap`（不加就会挤成两行）。
  中途试过「放到输入框下方一行」，站长明确要「放框内」，别再改。
- ★**链接框的「删除 / 回退」（2026-11-07 站长加）**：每个 `.lnk-wrap` 里除「打开」还有
  `.lnk-del`（清空）与 `.lnk-undo`（恢复）。
  - 「删除」显隐靠 CSS `:has(input:not(:placeholder-shown))`——**有值才出现，不需要 JS 初始化**；
  - 点了把原值存 `input.dataset.prev` 再清空，wrap 加 `.can-undo`，按钮就地换成「回退」；
  - 「回退」把 `dataset.prev` 写回并移除 `.can-undo`；
  - **手动输入非空内容会移除 `.can-undo`**，避免回退把刚输的覆盖掉。
  实测：`delVisible=true | undoVisible0=false | afterDel_value="" | afterDel_undo=true | afterUndo_value=XYZ`。
  依赖 `:has()`（Chrome 105+），后台自用无妨。
- ★**从爬取结果导入（2026-11-02 新建，Tsinhoht.html，未推送）**：发布页「＋ 添加一个游戏」左边多了
  「↓ 从爬取结果导入」。流程：选爬取工具导出的 HTML → 解析出全部游戏 → 勾选（1~200 款）→ 建卡。
  - 字段来源：`.card-title`（名称用 `pickName()`）、`.intro-body[data-copy]`（介绍**全文**，页面上是折叠的，
    必须读 data-copy 而不是 textContent）、`button.btn-code[data-copy]`（按按钮文字区分解压/作弊/赞助）、
    `a.link-btn[href]` 里命中 `/pan\.baidu\.com/` 的（产物只有百度，没有 UC）。
  - 图片：**产物里的图是 `images/<id>/xxx.jpg` 相对路径，不是内嵌 base64**。再选一次 `images` 文件夹
    （`input[webkitdirectory]`），按相对路径后缀逐层登记匹配，命中后塞进卡片 `.g-files`，
    **走现有发布流程上传**（没有新增任何上传代码）。不选文件夹也能建卡，只是没图。
  - ★**双端游戏的两条百度链接都要导**（2026-11-07 修）：爬取 HTML 里双端游戏会拆成
    `百度网盘(PC)` + `百度网盘(安卓)` 两条 `a.link-btn`（样本 378 卡里有 163 张这样）。
    旧写法 `forEach` 覆盖 `linkB`，只剩最后一条（通常是安卓）。
    现在按 label 识别：PC 那条进 `.g-linkB`（百度网盘框），安卓那条进 `.g-linkM`（UC 网盘框，复用第二个输入框）。
    列表 chips 显示「百度 ✓ 双链」。实测：`parsed=378 | withM=163 | cardB=pwd=6vpk | cardM=pwd=d8ke`。
    **遗留**：前台按钮文案仍按 URL 判断，两条都显示「百度网盘」，未区分 PC/安卓（待站长定）。
  - ★**列表必须分页渲染**（2026-11-11 修，Chrome 崩溃 0xe0000008）：爬取产物单份 1000+ 款，
    原来 `impRender()` 一次性把全部卡片铺进 DOM（每条含 3 张缩略图 + blob URL）直接把浏览器干崩。
    现在 `IMP_PAGE = 50`，只渲染当前页；`impRenderPager()` 出「上一页 / 第 x / y 页 · 共 N 款 / 下一页」；
    「全选」改成「全选本页」（`IMP.pageShown`）；换 HTML / 搜索 / 排序都 `IMP.page = 0`；
    勾选仍存 `IMP.checked` 原始下标，**跨页保持**。改这块别再退回一次性全量渲染。
  - ★★★ **导入必须落盘**（2026-11-11 事故）：`impGo` 原来只用 `impAttach` 把 File 塞进内存的
    `.g-files`，**从没调 `saveCardImages()`**，IndexedDB `cardsByCid` 一条都没有 → 一刷新图片全丢
    （站长因此白干一小时）。现在 `impGo` 是 `async`，`saveDraft()` 后 `await saveCardImages()` 才关窗。
    **以后任何往卡片塞图片的新路径，都必须跟一次 `saveCardImages()`。**
  - ★**补图工具**（同上事故的补救）：工具栏 `#reimpBtn`「补回导入的图片」→ `reimpApply(files, cache)`，
    读 `__impCache` 的上次导入记录，让用户选爬取产物的 `images` 文件夹，按「卡片名 = pickName(title)」
    匹配、对不上再按导入顺序兜底，把 `g.imgs` 里的文件名取出来塞回卡片并落盘。
    已有图的卡跳过；结束 toast 报 成功/本来就有/没找到图/对不上 四个数。
  - ★**导入上限已放到 2000 并自动分批**（2026-11-15）：`IMP_MAX = 2000`；`impGo` 用 `for` + 每 25 张
    `await setTimeout(0)` 让出主线程，按钮显示「导入中 x/N」。**不要退回一句 `forEach` 一次性建卡**——
    一次性铺 500+ 张卡会卡死标签页。
  - ★**卡片记源标题**：建卡时 `card.dataset.src = g.title`，草稿 `srcTitle` 字段保存/恢复；
    `reimpApply`（补回导入的图片）**优先按源标题匹配**，改过卡片名也能对上图。
  - ★**导入后自检**：`saveCardImages()` 之后读回 `cardsByCid`，有图卡片数少于应存数会 toast 警告
    ——这是 2026-11-11「图片没写进 IndexedDB，刷新全丢」事故的防复现检查。
    导入时置 `window.__mrhxBulk`，跳过每张卡的 renum/聚焦/滚动，否则 100+ 张会 O(n²) 卡死。
  - ★**刷新后保留**：列表 + 勾选 + 搜索词 + 排序存 IndexedDB（`idbSet('__impCache', …)`，
    `impSaveCache()` 400ms 防抖），`impOpen()` 时若内存为空就 `impRestoreCache()` 恢复。
    **图片 File 无法持久化**，所以刷新后缩略图为空，重选一次 images 文件夹即按路径重新匹配；
    换新 HTML 时 `impReset()` 会清掉缓存。实测：275 条 + 勾 25 款 → 清空内存 → 恢复 → 275 条 / 25 勾全在。
  - ★★★ **导入必须与编辑区已有卡片查重**（2026-11-30 修，站长实测「只发一个却多出一张」）：
    `impPruneEmpty()` 只删空卡，**不检查相同游戏**。编辑求助帖时先把全量 415 张载入编辑区，
    再导入爬取包；包里只要有帖子里已有的同一款，就会再插一张一模一样的，发布前 `validateCards`
    报「同一条链接不能给两个游戏」。现在 `impGo` 先建 `_existingCardKeys()`（`_dupKey` = host+pathname，
    去掉 `?pwd=` 等查询参数与末尾斜杠，同一网盘文件不同提取码也认成同一款），导入时命中即跳过，
    **已有卡片一张不动**，只不重复插入；结束 toast 报「已导入 N 款，跳过 M 款（帖子里已有）」。
    **不要改成删除已有卡**——站长明确担心误删其他游戏。
  - **记住最后操作位置**：`IMP.anchor` 在勾选 / 点行 / 选封面图时更新，随缓存一起存；
    `impOpen()` 渲染后 `requestAnimationFrame(impScrollToAnchor)` 把该项滚到列表中间并加 `.imp-flash` 高亮。
    该项被搜索过滤掉时不动（不强行清搜索）。实测：anchor=130 → `scrollTop=11899`、目标项在可视区内、高亮生效。
  - ★`pickName()` 已从 `addGameCard` 内部提到**全局**（粘贴自动填名与导入共用一份），改规则只改这一处。
  - 实测（275 条真实产物，浏览器内跑从文件里抽出的真函数）：解析 275/275、名称 275/275、
    介绍 275、解压码 28、作弊码 4、百度链接 275、有图 275；伪造 File 验证图片匹配 3/3 命中。
  - **未做**：每款多图目前只取第 1 张（卡片里可再点「换这张」）；图片在**发布时**才上传，导入时不上传
    （避免没填 Token 时报错）。
  - ★导入前会先删掉页面上自动生成的那张**空卡**（`impPruneEmpty()`），否则导入 3 款会变成
    「1 张空卡 + 3 张」，发布校验直接报「第 N 张卡片：游戏名称是空的」。
  - QA（跳过门禁的临时副本，跑完即删）：275 款全解析、列表 275 条渲染正常、勾 3 款按钮变
    「导入选中的 3 款」、建成**恰好 3 张**卡（无空卡），名称/解压码/介绍 16~30 行/百度链接全部带对。
  - ★**导入后不清空列表**（2026-11-02 站长反馈「导入一次就没了，想再导得重新选两次文件」）：
    `impGo` 末尾调 `impAfterImport()`（只清勾选），`impReset()` 只在**换新 HTML** 时用。
    实测再次打开仍是 275 条、勾选归零、缩略图仍能加载（3/3）。
  - 缩略图 48×36 → **88×66**（站长嫌太小）。（列宽 276px，三张并排）
  - **双击缩略图看大图**（2026-11-03 定稿：**单击 = 选这张作封面，双击 = 看大图**。
    中间试过「右键触发」「单击同时选封面+开大图」，站长都否掉了，别再改回来。
    `#impLight` 全屏遮罩，点任意处 / Esc 关闭）；缩略图 104×78、列宽 324px；
    大图用 `width:min(1180px,94vw);height:min(780px,88vh);object-fit:contain` ——
    **contain 会把抓取来的小图放大填满容器**，否则 400px 宽的图在笔记本上看着很小。
    实测：thumb=104×78、右键 lightShow=true、大图 785×780（视口 848）。
    ★**单击缩略图绝对不能整列表重渲染**：`impRender()` 会换掉 img 节点，双击的第二下落在新节点上，
    原生 `dblclick` 永远不触发（2026-11-02 站长报「双击没反应」的真因）。现在只切 `.on` class。
  - **搜索框**（`#impSearch`，120ms 防抖）：只过滤显示，`data-i` 仍是原始下标，勾选不受影响；
    「全选」只选**当前搜索出来的**（`IMP.shown`）。
  - **已导入标记**：`localStorage['mrhx_imp_done_v1']` 存「图片目录 id + 标题」，跨刷新记住，
    列表里显示绿色「已导入」小标签；同一款重复导入仍允许（站长确认不需要"同名只建一张"）。
  - ★**导入后的滚动必须延后**：弹窗关掉的瞬间 body 溢出/滚动条恢复会重排，同步调用
    `scrollCardIntoView()` 会被这次重排吃掉，表现成「只滑了一下，没到新卡」。
    现在 `impClose()` 之后 `setTimeout(..., 90)` 再滚，并加 `.newcard-focus` 高亮。
    实测 32 张卡时 `scrollY=25013`、首张新卡 top=65px（顶栏 56px）、高亮在位。
  - 图片**发布时才上传**；上传失败重试仍是同一张卡（图片文件存在草稿 IndexedDB，刷新也在），
    **不需要重新导入**。
  **★介绍/名称的插入必须走 `document.execCommand('insertText')`，禁止直写 `.value`**——
  直写会让浏览器原生 Ctrl+Z 撤销栈错乱（真实 bug：删空再粘、撤销后名称框串出「新名+旧名」拼接，同日已修）；
  ③ 「选择图片」按钮已删除，只剩「添加图片到本卡」（选完即传，纯预览路径废弃，`filebtn` 的事件绑定代码已移除）；
  ④ 上传成功后不再渲染「已上传 ✓」缩略图（g-img-list 已有同图）；⑤ 下载链接输入框 padding 9→13px。
  备份在 `_本地改动备份_20261023_0420/`。改动详情见 `.workbuddy/memory/2026-10-23.md`。
  **已上线**：commit `1d19f5f25`（后台改版）+ `1b1eaf6be`（补 20261023pc 时间戳）。
  ★当天新坑：发布器「更新 timestamps.json」是独立提交，两次发布靠得近时可能只写后一帖的时间戳、
  丢前一帖的（10-23 实测 20261023pc 丢失，首页靠标题日期兜底才没消失）——排查首页缺帖先看 timestamps.json。
  **★已修（commit `6ce4f3ee9`）**：真实根因是时间戳写入失败被 `.catch(() => {})` 静默吞掉
  （updateTimestamp 读 raw.githubusercontent.com 失败即抛错）。现改为 `updateTimestampSafe()`：
  重试 3 次 + 仍失败在发布状态栏醒目警告。**新增任何网络写入步骤严禁 `.catch(() => {})` 静默吞错**。
- **★gen.js 模板串里的正则改完必须跑 gen 并 grep 产物核对反斜杠（2026-10-20 事故后立）**：
  搜索页 `_cleanCode` 的 `\([^)]*\)` 在模板串里被吃成 `([^)]*)`（空匹配逐字拆串），
  解压/作弊/赞助码提取永远为空、按钮全失效（commit `0f7eebec8` 修复）。
  模板串里写 `\(` 必须双写成 `\\(`；改后跑 gen，产物里 grep 该正则确认 `\(` 还在。
- **后台快照每日下载窗口 8 小时错位已修（2026-10-20，commit `244d78867`）**：
  `Tsinhoht.html` loadSnapshots 的 `'T00:00:00+08:00'` 已是北京零点 UTC 时刻，原代码再多减 8h
  把窗口错成「昨天 16:00 起」，昨天傍晚下载被算进今天；修后打开统计页自动重算回写，历史自愈。
- **搜索页双层索引 v3（2026-10-21，commit `933960bc8`）**：
  ① 小索引**内联进 search.html**（`window.MRHX_TITLES`，gen.js 在 slimIndex 段注入 `__MRHX_TITLES__`
  占位符，JSON 里 `</` 转义为 `<\/`）——页面打开即有标题数据，零请求秒出结果；
  ② 大索引切 **16 片** `search_detail_0..15.json`（titlesIndex 每条带 `p` 片号），补全只拉命中片
  （每片 gzip 约 55KB），0 结果整库兜底才拉全部分片（按 SHARDS 常量全量生成，**勿硬编码片号数组**）；
  ③ 补全等待期间卡片内介绍/按钮/图片位显示**骨架扫光块**（.skel/.sk/@keyframes mrhxSk）。
  `search_titles.json` 照常落盘留档但前端已不请求。**改搜索逻辑 = 只改 gen.js 的 searchPage 模板**；
  两份索引由同一段 slimIndex 代码产出，字段改动必须同步。
  ⚠️ 首页/帖子页顶部的搜索浮层（nav 模板，gen.js 约 1993 行）仍直拉 2.6MB 大索引，待接分片/小索引。
- **★三码（解压/作弊/赞助）提取规则（2026-10-21，commit `ba3315a7a`）**：码 = 「标签：」后**到行尾、
  去掉【】（）「」备注块后的整段**——码可能含空格（如「天生牛牛 或者 脸红红」），**严禁再按空白截断**；
  介绍里把「标签：码」**整行移除**（不留残段）。三处必须同步改：`assets/js/copycode.js`（帖子页）、
  gen.js searchPage 模板（搜索页）、`Tsinhoht.html` 的两处读写正则（保存前清旧码、编辑时读回）。
  历史教训：旧正则 `[A-Za-z0-9]+` 只认英文数字、`split(/\s+/)[0]` 按空白截断，中文码/含空格码全被砍。
- **★gen 跑完必看「search_index.json ok, games: N」行（2026-10-16 事故后立）**：N 应为 2086+（qzt 242、55 帖）。
  gen 是「读输入→改写→写回」——**产出坏一次就落盘固化**，后续所有实验/重跑都拿坏输入跑（二分失效、
  症状会自我伪装）。掉数/丢卡时的标准动作：`git checkout HEAD -- 全部根目录html`（恢复干净基线）→ 重跑 → 再排查。
  排查红线：①搜卡禁用跨标签字符串匹配（gen 会在标题里插 `<em class="mrhx-plat">` 徽章拆串，用标题前缀或先剥标签）；
  ②恢复输入清单必须覆盖**全部**帖子（含 qzt.html 和不以数字开头的帖子，别用 2026/8x 正则漏文件）；
  ③改 gen 的文本替换时，替换串里绝不能重复捕获组已含的片段（10-01/10-16 两次同款事故）。
- **★按钮标签按链接域名归一（2026-10-16）**：normalizeLegacyButtons 每次 gen 自愈（139→移动云盘（不限速）、
  uc.cn→UC网盘）——后台发布器 linkM 曾把移动链接写死「UC网盘」标签（Tsinhoht.html 已同步按域名判断）。
  新增网盘类型 = 在 gen.js DOWNLOAD_BUTTONS + Tsinhoht 发布器两处同步加映射。
- - **★gen 跑完必看「search_index.json ok, games: N」行（2026-10-16 事故后立）**：N 应为 2086+（qzt 242、55 帖）。
  gen 是「读输入→改写→写回」——**产出坏一次就落盘固化**，后续所有实验/重跑都拿坏输入跑（二分失效、
  症状会自我伪装）。掉数/丢卡时的标准动作：`git checkout HEAD -- 全部根目录html`（恢复干净基线）→ 重跑 → 再排查。
  排查红线：①搜卡禁用跨标签字符串匹配（gen 会在标题里插 `<em class="mrhx-plat">` 徽章拆串，用标题前缀或先剥标签）；
  ②恢复输入清单必须覆盖**全部**帖子（含 qzt.html 和不以数字开头的帖子，别用 2026/8x 正则漏文件）；
  ③改 gen 的文本替换时，替换串里绝不能重复捕获组已含的片段（10-01/10-16 两次同款事故）。
- **★按钮标签按链接域名归一（2026-10-16）**：normalizeLegacyButtons 每次 gen 自愈（139→移动云盘（不限速）、
  uc.cn→UC网盘）——后台发布器 linkM 曾把移动链接写死「UC网盘」标签（Tsinhoht.html 已同步按域名判断）。
  新增网盘类型 = 在 gen.js DOWNLOAD_BUTTONS + Tsinhoht 发布器两处同步加映射。
- - **★评论/计数数据源：Supabase（2026-10-16 凌晨回滚）**：10-15 晚曾切到 CF Worker（api.tiho.us.ci），
  因部署摩擦+若干 CORS/排序小坑，站长决定回滚 Supabase。**数据零丢失**（切换期间 Supabase 一直在收镜像写入）；
  D1 里留有同步到 10-15 23:50 的全量副本。**Worker 与全部修复代码保留在 `scripts/cf_worker.js`（已入库），
  CORS 白名单/多字段排序/daily_snapshots/总数头都修好了，将来想再切只需去 Dashboard 粘贴部署**——
  迁移全记录、踩坑清单（X-Admin-Token 鉴权头、Range 头、x-admin-key 头、多字段排序截断）都在
  《【CF主用·Supabase备用·双写容灾设计】20261010.md》
  - ⚠️ **2026-10-19 晚间终裁：全部数据回滚 Supabase**（站长原话「CF 不要了」）。现架构＝评论/浏览/下载/统计全部直连 Supabase；
    CF Worker 代码保留在  仅作应急备份，**不再参与任何流量**，后台切换卡片已移除。
    迁移全过程与 9 条事故见本文件末尾《2026-10-19 数据源迁移事故台账 + 新增铁律》。
- Git：是（`main`）；本地存在大量历史备份目录，占用体积较大
- **求助帖 qzt.html：220 张游戏卡**（+1 个公告专用块 `li.mrhx-announce`）。**公告文案唯一真源 = `qzt-announce.json`**（2026-10-14 定）：gen.js 每次都用它**重建** `.mrhx-announce`（先删再插，幂等 + 自动纠错）。⚠️ **不要再改 qzt.html 里的文本**（后台「发布求助贴」会重建 node-list 把它洗掉）。注意：它与**首页弹窗公告**（`site.json.announcement`）是**两份不同文案**，不要混用——2026-10-14 曾因混用把首页那 12 行注进了求助帖
- **独立页：已彻底停用**（2026-10-11）。gen.js 建页段 `return` 跳过、残页清理已加 `if (!kept.size)` 保护；
  存量 1776 个 `game/*.html` 已由站长在 GitHub 网页手动删除；`assets/game/`（175 张正确封面）**保留不可删**
- **列表页缩略图（2026-10-14）**：首页封面走 120×120、帖子页卡片走 360×270 的 WebP 小图，原图地址存 `data-full` + `onerror` 兜底。首页图片载荷 **46.4MB → 0.85MB（−98.2%）**，帖子页 −77.2%。实现见 `scripts/gen.js` 的 `thumbUrlOf / thumbifyImgTag / applyThumbs / collectThumbJobs`。**细节与踩过的 6 个坑见《【项目问题与改动台账·交接文档】20261014.md》**
- **顶部导航 8 项**：首页 / 小白指南(guide.html) / 赞助 / 解压教程 / 游戏/解压工具 / 网盘不限速教程(download.html) / 免责声明 / 备用站。
  真相在 `gen.js` 的 `NAV_MENU` + `links.json`；**`tutorial.html` / `tools.html` / `sponsor.html` 不在生成流程，
  改导航后必须手动同步这三页**（2026-10-11 已同步一次）
- **搜索页**：卡片图片可点开介绍弹窗（样式自带，搜索页不引用 site.css）；底部发布行居中
- **帖子页/搜索页介绍弹窗**：已隐藏滚动条（内容仍可滑动）
- **评论区排序**：首屏会补拉「被回复的父评论」，被回复的评论直接浮到最前；失败提示含 VPN 引导
- **图片错配：已清零**（2026-10-14 站长更正，此前记录有误）。真相：只有 **175 款**封面曾经配错，站长自己找到了正确封面目录 `assets/game/<编号-游戏名>/`（175 张），2026-10-11 已替换到位——**其余约 1600 款封面从头到尾都是正确的**。⚠️ 历史上本文件写的「剩余约 1600 款仍是旧错位图」是错的，不要去"修"它们；如再发现个别错配，逐个报出来单独换图即可。`assets/game/`（175 张正确封面，解药）**保留不可删**
- **gen 本地化存在性检查（2026-10-13）**：站长复用旧帖图片时 URL 指向旧帖目录，gen 曾无脑改写成本帖 tag
  导致 20261013pc 全帖裂图（48 张图 46 张 404）——已修：`assets/<dir>/<图>` 改写为 `assets/<本帖tag>/` 前
  **必须 `fs.existsSync` 目标文件，不存在则保留原路径**。同类「复用旧图」的帖子会自动保留旧目录路径
- **gen 本地化存在性检查（2026-10-13）**：站长复用旧帖图片时 URL 指向旧帖目录，gen 曾无脑改写成本帖 tag
  导致 20261013pc 全帖裂图（48 张图 46 张 404）——已修：`assets/<dir>/<图>` 改写为 `assets/<本帖tag>/` 前
  **必须 `fs.existsSync` 目标文件，不存在则保留原路径**。同类「复用旧图」的帖子会自动保留旧目录路径
- **邮件通知**：Supabase Edge Function + 自建 SMTP（10s 超时）；部分收件人被拦，未解决（排查入口：
  Supabase Dashboard → Edge Functions → notify-reply → Logs）
- **首页形态**：合集期刊架风格（求助区置顶卡 + 日期块 + 缩略图 + 分页）；**期B 的「游戏封面墙 / 热门榜」已下线**
  （代码备份在 `scripts/gen.js.bak-20261009-期B版`，如需恢复参考它）
- **帖子页版心 1280px**（与首页对齐）、卡片 `auto-fill` 自适应列数（每张最小 235px，手机 2 列）
- **浏览量已撤出前台**（只在后台统计，上报逻辑不变）
- **导航自适应**：放不下时自动收进「三点」菜单（`nav.js` + `NAV_CSS`）
- **首页日期框（2026-10-13 修复）**：badge 日期解析新增 `dateYMD`（文件名 `YYYYMMDD` 命名优先）——
  此前 `20261013pc` 这类命名三个正则全不匹配，走 `iconTitle` fallback 显示错乱；旧命名（8.10）不受影响
- **首页日期框（2026-10-13 修复）**：badge 日期解析新增 `dateYMD`（文件名 `YYYYMMDD` 命名优先）——
  此前 `20261013pc` 这类命名三个正则全不匹配，走 `iconTitle` fallback 显示错乱；旧命名（8.10）不受影响
- **下载按钮（2026-10-12 改版）**：**百度网盘第一**（浅绿 `mrhx-btn-b`）、**UC网盘第二**（浅蓝 `mrhx-btn-u`）。
  站长已不再分享移动云盘；`DOWNLOAD_BUTTONS` 里 `yun.139.com → 移动云盘（不限速）/mrhx-btn-m` 规则**保留仅供存量兼容**
  （存量帖子上千个按钮的样式文案必须保持不变，重跑 gen 不能动它们）。后台表单字段顺序、统计面板分类（`uc` → 「UC」）已同步
- **弹窗图片区（2026-10-13）**：卡片上**只显示封面（第一张图）**（CSS `.image-row:nth-child(n+2){display:none}`，注意
  要带 `body.mrhx-grid2` 前缀否则被卡片样式覆盖）；点封面打开的介绍弹窗里显示 **顶部封面 + 其余图排成图集** + 完整文字介绍。
  卡片本身一直支持多图（后台图片链接每行一张）→ 站长补图后自动生效。**建图必须用 DOM API**（`createElement('img')`），
  不能用 `innerHTML` 拼 `src="' + u + '"`——会被 gen 的链接检查器（扫 `href="`/`src="`）误判成「非法链接格式」并刷屏警告
- **解压码 + 作弊码（2026-10-13 定稿版）**：后台游戏卡表单有「解压码」「作弊码」输入框（选填）→ 保存时写进介绍文本
  （`解压码：xxx` / `作弊码：xxx`，拼接前清旧标记幂等）→ **前台渲染逻辑在独立文件 `assets/js/copycode.js`**
  （帖子页 + 搜索页都引用，`COPYCODE_VER` 哈希）：把介绍里的码移除，在下载按钮行末尾渲染
  「解压码」（金黄虚线）/「作弊码」（紫虚线）按钮——**只显示码名**，点击复制到剪贴板。
  `parseCollectionDoc` 提取两种码回填表单。存量无标记零影响。
  ⚠️ **gen.js 的 nodeExpandScript 是模板串**：往里注入含正则的 JS 会被吃掉反斜杠（`\s` → `s`，正则全坏）——
  **含正则的前台脚本一律放独立 js 文件引用，不要内联进模板串**
- **解压码功能（2026-10-13）**：后台游戏卡表单有「解压码（选填）」输入框 → 保存时写进介绍文本末尾（格式
  `解压码：xxx`，`gameHtml` 拼接前会清旧标记保证幂等）→ 前台脚本（`gen.js` 的 `nodeExpandScript`）把该标记
  渲染成**金黄虚线按钮「复制解压码：xxx」**（点击复制到剪贴板，失败回退 prompt）。存量帖子无此标记 → 零影响。
  `parseCollectionDoc` 会从介绍里提取解压码回填表单（编辑旧帖不丢）
- **一主一备两个解压码（2026-11-30，站长定稿）**：部分游戏主码之外还有备用码，主码可能失效。前台映射
  `CODE_ALIAS = { game→aPassword, 摸摸鱼ACG→CC }`；**只保留一个「解压码」按钮**，点击直接复制并展示三行：
  `主：xxx` / `备：yyy` / `该游戏有两个解压码 请自测`。单码维持原样（只复制码，不加字）。
  正文已写「A 或 B」也规范化成三行；**只精确匹配**（`game123` 不补），数据层不改，存量帖子刷新即生效。
  逻辑集中在 `assets/js/copycode.js` 的 `splitCodes()` + `codeText()`；`gen.js` 搜索卡/详情弹窗只输出单按钮
  与原始 `data-code`，点击统一由 copycode.js 处理。新增备用码只改 copycode.js 的 alias 表。
  ⚠️ **历史坏数据（2026-11-30 核对）**：本地 qzt 旧副本里「美少女万华镜异闻 雪女」合集曾被旧正则
  （`[A-Za-z0-9]+` 遇 `_` 即断）写成 `雪女_Slpeey` + `解压码：Bilibili`；**线上 main 一直是完整的
  `Bilibili_Slpeey`**，站长看到的截断是旧页面/本地文件缓存。本地副本已用 `git show FETCH_HEAD:qzt.html`
  对齐线上。全站再无「码后半跑到上一行」的条目；`1435` 那 18 处是正常简写（原文 `1435.kt 或 1435`），不要当截断去改。
- **赞助页**（`sponsor.html`）存在但不进导航顺序首位之外的特殊处理；工具页含「解压专家」

- **图片骨架屏（2026-10-14）**：全站图片加「浅灰底 + 流光 shimmer」占位（`img.mrhx-img-loading`），图片没到之前显示灰块而不是白屏；遵循 `prefers-reduced-motion`（关动画只留灰底）。⚠️ **首页自带内联 `<style>`、不引用 `site.css`**，所以首页的骨架屏由 gen.js **单独注入**（CSS + `IntersectionObserver` 脚本），改首页须同步改两处
- **死代码清理（2026-10-14）**：`assets/css/site.css` 移除已无引用的 `@keyframes mrhxSpin`
### 近期重大变更时间线（2026-09-28 → 10-14，供新 AI 快速定位"项目怎么走到今天的"）

| 日期 | 变更 |
|---|---|
| 10-06~07 | 新增赞助页 + 导航自适应改造（放不下收三点）；**发布前卡片体检**（后台发布校验卡片完整性，防「发布事故」）；草稿图片按 `cid` 存取（修图片串位）；后台发布 409 sha 冲突自动重试；求助贴公告卡改版；发布器加重复链接检测；分页只保留求助贴 |
| 10-08~09 | **期A·独立页生成器**（1653 页，编号台账 `game-id-map.json`）；**期B 首页游戏库（建了又回滚）**；主站改版对齐定稿；qzt 改「显示更多 + 生成期真·延迟加载」（图片写 `data-src`，防 200 张图并发抢网络） |
| 10-10 | 首页换合集期刊架风格（游戏墙/热门榜下线）；帖子页版心 900→1280 + 卡片自适应列数；公告卡 → 专用块；「下载说明」更名「不限速教程」；浏览量撤出前台；公告弹窗每次弹 |
| 10-11 | **图片错配修复**（`assets/game` 正确封面替换 158 款）；**独立页彻底停用 + 存量 1776 页删除**；评论首屏排序修复；后台读图兼容 `data-src`；搜索页卡片弹窗；两次 git 事故（`-s ours` 丢卡 / 通配符 add 243 删除） |
| 10-12 | AGENTS.md 全面更新（本文件）+ 新增「AI 维护义务」；搜索介绍彻底不截断（原 80 字上限）；**下载按钮改版：百度第一、UC网盘第二（原移动云盘），移动规则仅留存量兼容** |
| 10-13 | **新增解压码功能**（后台字段 → 前台一键复制按钮）；**介绍弹窗加图片区**（卡片只显封面、其余图在弹窗里看）；**新增作弊码**（与解压码同套，按钮在下载行内只显码名）；渲染逻辑抽到独立 `assets/js/copycode.js`；用户反馈的「游戏状态标签」「单游戏评论区」经评估后**不做**（站长决定） ；**首页日期框修复**（YYYYMMDD 命名此前走 fallback 显示错乱；**首页日期框修复**（YYYYMMDD 命名此前走 fallback 显示错乱）
| 10-14 | **求助帖公告改专属真源 `qzt-announce.json`**（此前 AI 误接首页弹窗公告 `site.json.announcement`，把 12 行注进了求助帖）+ 清死代码 `mrhxSpin`；**图片骨架屏**（灰色占位 + 流光，首页因不引用 site.css 须单独注入）；首页/帖子页图片体积优化（缩略图）定案待实施；**核实并记录了「13 份交接文档仅在本地、未进仓库」**；**列表页缩略图上线**（首页载荷 46.4MB → 0.85MB，降 98.2%；帖子页 −77.2%；仓库 +24.8MB）；**修手机端下载按钮过扁且文字不居中**（`justify-content:center;min-height:34px`）；新增 `【项目问题与改动台账·交接文档】20261014.md`；**修手机端按钮过大**（`min-height:34px` 把下载按钮顶到 48px，回退 + 限制宽度 48%）；**修 3 个缩略图连带 bug**（搜索索引误存缩略图导致弹窗糊图／copycode.js 标签每次 gen 追加一个／重复监听导致复制文案卡死）；**下载行统一尺寸+一行两个自适应**（此前手机端只有下载按钮被缩小、解压码/作弊码没被同一套规则管，三类按钮大小不一且各占一行）；**更正图片错配记录：只有 175 款曾配错且已修完** |
| 10-14 | **评论区父子组框 + 淡入动画**（.mrhx-cgroup，渲染后归组）；**后台自定义链接改按钮逐行版**；**手机顶栏图标下加小字**；**搜索页兜底 + gen.js 守卫扩到按钮级 links[].url**；**2B 发布守卫**（字段"从有变空"弹窗确认） |

### 2026-10-14 本会话变更（详见本地 `【项目问题与改动台账·交接文档】20261014.md`，该文件不进仓库）

- **评论区**：父子评论收进同一个组框 `.mrhx-cgroup`（`buildRow` 打 `data-cid`/`data-pid` → 渲染后归组；**未改渲染/排序/置顶逻辑**）；评论与组框淡入动画（纯 CSS）。站长验收通过，保持现状。
- **后台表单**：自定义链接改为「＋自定义链接」按钮**逐行添加**（每行：按钮名称 + 链接 + 删除）。数据仍写入隐藏字段 `.g-customUrl`（每行 `链接 ｜ 名称`）→ 生成按钮、发布体检、保存、草稿链路**零改动**；编辑旧帖回填处调用 `mrhxClBuild` 还原成行；生成端支持多条并按颜色自动识别（百度浅绿/UC浅蓝/其它灰）。
- **后台发布守卫（2B）**：打开卡片时按 `g-*` 类名给文本字段拍快照，发布前对比；字段「从有内容变空」时弹窗确认（确定=有意清空并设新基线；取消=中止发布并列明哪张卡哪个字段）。堵的是历史上「回填失败后一键发布把链接/介绍洗掉」的确切机制。
- **顶栏**：手机端图标按钮下方加 10px 小字备注（搜索 / 菜单，`.ico-label`），桌面端不变。
- **搜索页 + 生成器守卫**：搜索页下载按钮加兜底（缺链接不再拼出 `href="undefined"`）；`gen.js` 的搜索索引守卫**扩到按钮级 `links[].url`**（原来只查游戏页面地址）。
- **新增红线（血泪）**：① 改控件类型前先查相关选择器是否覆盖新元素（`.links input{flex:1}` 漏 textarea → 那一格独霸一行）；② 抄 CSS 参考规则要抄**基础样式**不要抄**状态样式**（`.field.act` 是编辑高亮）；③ **链接类结论必须用精确正则**（`/s/1` 会命中所有百度链接；本会话因此误报 4 次）；④ 后台表单样式有**两处家**（`gen.js` 的 `NAV_CSS` 内联 + `assets/css/site.css`），只改一处会「有的页面有效果有的没有」；⑤ 闸门类代码（`validateCards()`/`verify()`）**先读全再动**。

## AI 维护义务（★每次改完项目都要执行）

改完任何东西后，**除写 `.workbuddy/memory/YYYY-MM-DD.md` 日志外，若本次改动导致下列任一变化，
必须回头更新本文件的对应段落**（不要只写 memory 就完事 —— 这是本文件 2026-09-28 → 10-12 烂掉的原因）：

- 生成器行为 / 注入点 / 常量（`gen.js`）→ 更新「这是什么」与「当前状态」
- 目录新增 / 删除（如 `assets/game/`、`game/`）→ 更新「目录」表
- 新的禁令、事故、纪律 → 追加到「硬性规则」
- 项目状态（卡片数、导航项、页面状态、未解决问题）→ 更新「当前状态」
- 新增交接文档 → 追加到「要看更多」

## 要看更多（★按需读，别一次全读）

> ⚠️ **2026-10-14 核实：下面多数文档只存在于站长本机，不在 GitHub 仓库里。**`.workbuddy/` 被 `.gitignore` 忽略（24 份 memory 日志全在本机）；根目录 21 个 `.md` 中**有 13 个未提交**——包括全部 `【…】交接文档.md`（site.json 保护 / 全站导航与样式 / 图床域名替换与备份）与 10 份设计书。**从 GitHub 克隆仓库的新 AI 读不到它们**；换机器或目录被删 = 这批知识全丢，请站长自留备份。仓库里确实可读的只有 8 个：`AGENTS.md`、`README.md`、`scripts/README.md`、`SEO提交指南.md`、`修复计划-20260831.md`、`图片与游戏卡片绑定设计方案.md`、`评估报告.md`、`网站技术与用户体验评估报告.md`。另：`.gitignore` 注明「防密钥/内部脚本上公开仓库」——**是否公开这些文档需站长逐份确认**

- **《【项目问题与改动台账·交接文档】20261014.md》—— ★换 AI/新会话优先读：本项目的问题+改动台账、沙箱不能跑 git 时的推送方法、缩略图系统的设计与坑、待办清单**
- `README.md` —— 完整结构说明、更新方法、Supabase 评论配置
- `【site.json 配置保护】交接文档.md` —— 改评论配置前必读
- `【全站导航与样式维护】交接文档.md`
- `【图床域名替换与备份】交接文档.md`
- `SEO提交指南.md` / `优化清单.md` / `评估报告.md` / `网站技术与用户体验评估报告.md` / `修复计划-20260831.md`
- **《【站点安全审计与优化建议】20261028.md》—— 2026-10-28 只读审计（同日已复核订正，原文备份 `.原文备份.md`）：11 条安全隐患 + 20 个优化点 + 路线图。要点：R-01 评论备份被 `backup/` 推上公开仓库（261 个唯一邮箱）、R-02 README 明文管理密钥（36/190/227 三处）、R-03 本地**落后 28 个 bot 图片提交**（原文误写「落后 1497」，是 `--left-right` 读数方向反了）。★注意原文两处误判已在文档内标注作废：`webp"`/`png"` 是 git quotePath 显示、`.mrhx-new-upload` 是图床上传标记，**都不是脏数据**；jsdelivr 是 imgbed 图片 CDN（1742 处），**不可下线**。做安全工作前先读本文**
- **2026-10-08 ~ 10-11 新增（10 份，按需读）**：
  `【期A·独立页生成器·设计确认书】20261009.md`（独立页设计，现已停用但设计思路仍需了解）、
  `【主站改版·分期实施计划】20261009.md` / `【主站改版·设计规范】20261009.md` /
  `【主站对齐备用站·差异清单与改造方案】20261009.md` / `【主站移植方案】20261008.md` /
  `【站点优化总体方案】20261008.md`、
  `【Supabase→CF Workers+D1迁移设计】20261009.md` / `【D1迁移·实施手册】20261009.md` /
  `【CF主用·Supabase备用·双写容灾设计】20261010.md`（**迁移方案未实施**）、
  `图片与游戏卡片绑定设计方案.md`、`全项目检查交接清单-20261004.md`

## 2026-10-16 晚间变更（两件）

1. **平台徽章 nth-child 事故修复**（fb49bec45）：徽章 em 此前插为 ul.image-list 首子元素，
   顶位 `.image-row:nth-child(n+2){display:none}` 导致帖子页/求助帖全部图片隐藏。已改为插入第一个
   `li.image-row` 内部。新纪律：往 `<ul>` 插非 `<li>` 元素前必须排查全站 nth-child 规则。
2. **找回后台「＋自定义链接」按钮功能**（baf976b83）：10-14 的 432d8e48e（点按钮逐行添加，
   每行"链接｜名称｜颜色"）被 10-15 的 143f38d53 中旧版 Tsinhoht.html 覆盖丢失。已从 432d8e48e
   原样恢复（表单+多行渲染+体检拆行+回填重建），适配保留赞助码等新功能。
   **新教训：Tsinhoht.html 曾被旧版整文件覆盖丢功能——动后台文件前先 `git log -S <功能标记> -- Tsinhoht.html` 确认版本在链上。**

## 2026-10-16 晚间变更（两件）

1. **平台徽章 nth-child 事故修复**（fb49bec45）：徽章 em 此前插为 ul.image-list 首子元素，
   顶位 `.image-row:nth-child(n+2){display:none}` 导致帖子页/求助帖全部图片隐藏。已改为插入第一个
   `li.image-row` 内部。新纪律：往 `<ul>` 插非 `<li>` 元素前必须排查全站 nth-child 规则。
2. **找回后台「＋自定义链接」按钮功能**（baf976b83）：10-14 的 432d8e48e（点按钮逐行添加，
   每行"链接｜名称｜颜色"）被 10-15 的 143f38d53 中旧版 Tsinhoht.html 覆盖丢失。已从 432d8e48e
   原样恢复（表单+多行渲染+体检拆行+回填重建），适配保留赞助码等新功能。
   **新教训：Tsinhoht.html 曾被旧版整文件覆盖丢功能——动后台文件前先 `git log -S <功能标记> -- Tsinhoht.html` 确认版本在链上。**
3. **卡片下载区拉伸方案A+B**（2026-10-16 定稿）：grid2 卡片 `.mrhx-dl a:only-child` 拉伸整行、
   `a:first-child+a:last-child` 双网盘铺满。改按钮布局时注意码按钮（button 元素，搜索页专属）不参与拉伸选择器。
4. **赞助页 2026-10-16 站长定稿新版**：暖色公告框 + 微信绿/支付宝蓝码卡（真图 assets/sponsor/*.webp）+ 2x2 特性格子。
   sponsor.html 在 site.json build.excludePosts 里，gen 不重排；导航/页脚/SEO 保留手维护。回滚备份 sponsor.html.bak-20261016-换新版前。
4. **赞助页 2026-10-16 站长定稿新版**：暖色公告框 + 微信绿/支付宝蓝码卡（真图 assets/sponsor/*.webp）+ 2x2 特性格子。
   sponsor.html 在 site.json build.excludePosts 里，gen 不重排；导航/页脚/SEO 保留手维护。回滚备份 sponsor.html.bak-20261016-换新版前。
- **★冲突标记防线（2026-10-17 事故）**：merge 冲突后严禁继续跑 gen/commit/push；commit 前必查
  `git grep -c '<<<<<<<' HEAD -- '*.html' '*.json'` = 0。冲突文件恢复 = `git show <bot父提交>:<file>` 取干净版再重跑 gen。
  资源导航条：gen.js `RESOURCE_LINKS`（链接清单）/`RES_LOGO_URL`（横版Logo直链，待填）常量，site.css `.mrhx-resblock`。

## 2026-10-19 数据源迁移（评论→CF / 统计→SB）事故台账 + 新增铁律

> 当天连续迁移切主站、补 D1、切回 SB、修解压码，事故密度最高的一天。以下每条都是**真实发生过**的。

### 事故清单（按时间）
| # | 事故 | 根因 | 影响 |
|---|---|---|---|
| 1 | 评论/点赞发送必报 `D1_TYPE_ERROR: [object Promise]` | `visitorHash()` 内部调 async `sha256hex` 但调用处漏 `await`，Promise 被 bind 进 D1。**10-16 曾误判为"线上是旧版 Worker"，部署多少次都没用** | 评论写不进去，拖了 3 天 |
| 2 | 一天烧穿 2 次 D1 日读额度（52M / 5M 行） | ① 全表 OFFSET 对账（77 页×76k 行）② `id in.(...)` 过滤器 Worker 不支持被无视 → 每个访客打开帖子全表扫评论 | 评论读被阻断，前台"能回复但不显示" |
| 3 | 评论总数显示"21 条"（实际 752） | Worker GET 响应缺 `Access-Control-Expose-Headers`，浏览器读不到 Content-Range | 总数永远显示已加载数 |
| 4 | D1 读额度耗尽时后台删评论"删了还在" | SB 模式下评论管理写通道仍先写 D1（DELETE 也要扫描行 → 被阻断），镜像没执行 | 删除失效 |
| 5 | 后台切 SB 后删除报 `No API key found` | 透传 SB 时漏转发 `apikey/authorization` 头 | 删除全挂 |
| 6 | **我提交时洗掉站长 10-19 两个新帖的首页条目** | soft reset 后用 `xargs git add` 批量提交全部 M 文件，把本地过时的 timestamps/titles/counts/search_index 等 9 个数据文件一并推上去（**与 2026-10-13 事故完全同款，我的方向重犯**） | 新帖从首页消失，需从 19b0dbad0 恢复 |
| 7 | 解压码含符号被截断（1435.kt→1435） | 旧正则 `[A-Za-z0-9]+` 遇 `.` 即断，残留 `.kt` 留介绍 | 用户复制错码 |
| 8 | **修完 #7 又造新 bug：复制只得到 1 个字符**（悦悦→悦、778003→7） | 重构时把 match 数组改为字符串，按钮拼装仍写 `mz[1]` → 字符串取下标 = 第 2 个字符 | 全部码复制错误 |
| 9 | 弹窗滚动穿透回归 | 「锁 body + 滚到底抖动 + overscroll:contain」只存在于搜索页内联脚本，帖子页 nodeExpandScript 与 site.css 都没有；改一处忘了另一处 | 弹窗到底后背景跟着滚 |

### 新增铁律（违反即事故）
1. **数据文件永不批量提交**：`timestamps.json / titles.json / counts.json / games.json / game-added.json / game_index.json / icons.json / search_index.json / sitemap.xml / site.json / links.json` 由后台与机器人直推远端。提交前必须 `git diff origin/main -- <文件>` 逐个核对；本地旧版会洗掉后台新数据。**commit 时只 add 明确文件名，禁止 `xargs git add` 全量 M、禁止 `git add -A/-u`**。
2. **异步函数结果禁止直接 bind**：任何 `async` 函数返回 Promise，bind/JSON.stringify 前必须 `await`。改 Worker 数据写入路径后，用真实请求跑一遍写操作。
3. **先枚举前端查询语法，再谈兼容**：Worker 兼容层支持的 PostgREST 操作符（eq/like/gte/lte/gt/lt/in）必须覆盖前端所有 query 写法——改 comments.js/comments 相关前 `grep` 全部 filter 用法。未知操作符被静默忽略 = 全表扫描 = 烧额度。
4. **兼容层必须暴露前端读取的响应头**（Content-Range、X-Data-Source 等），否则前端"静默降级"成错误数字。
5. **重构数据结构后全文搜旧访问模式**：把数组改字符串、把对象改数组后，必须 `grep` 旧下标写法（`[1]`、`.length` 等）并逐个改正；改完用真实样例跑一遍输出比对。
6. **同一功能有两份实现时改两处并逐页验证**：已知双份：搜索页内联 CSS/JS ↔ `site.css`+`gen.js` 模板；`NAV_CSS` ↔ `site.css`；弹窗逻辑（搜索页 vs 帖子页 nodeExpandScript）。改一处必须同步另一处。
7. **按量计费服务（D1 行读取）先估成本再跑**：OFFSET 分页的累计读取 ≈ 页数²/2 × 页大小；全表查询 / 对账前先估算，超过日额度 20% 必须先问站长。
8. **报错误判要留样本**：出现 D1_TYPE_ERROR / 兼容层报错时，先在同一环境复现并保存原始报错文本，禁止凭"部署版本不对"结案（10-16 的误判导致同一 bug 拖三天）。
9. **模式切换必须覆盖所有写路径**："切 SB"要同时检查：访客写（rpc）、后台管理写（评论 POST/PATCH/DELETE）、导入、缓存失效；透传第三方时必须转发认证头（apikey/authorization）。
10. **每次 push 前的三步核验不变**：① 暂存区 0 个 `^D`（尤其 assets/）② 只 add 具体文件 ③ 数据文件已与远端 diff 核对。另：本项目 git 输出会"说谎"（commit 报 `no changes added` 实际已成功），**一切以 `git log`/`git show` 二次核实为准**。

## 2026-11-25 收尾清理（三件）

1. **根目录与 scripts 瘦身**：删除 12 个 `scripts/_*.js` 调试脚本（45KB）+ 24 个根目录原型/草稿页（约 1.8MB，`_demo_*` 各版本、`_l.html`、`app-demo.html`、`pc_live2.html`、`pcaz_live.html`、`导航栏原型.html`、`导航栏悬浮效果对比.html`），全部进**回收站**可还原。
   **只保留两个基准稿**：`_demo_app游戏库_v6.html`（APP 视觉基准）、`_demo_help_v5.html`（帮助页版式基准）。根目录 HTML 现在 113 个（111 帖子 + 2 基准稿）。
   `scripts/gen.js:483` 与 `scripts/gen-app-games.js:124` 里「跳过 `_demo_*` / 原型页」的逻辑保留未动。
2. **后台「30 天热门」口径修好**（`Tsinhoht.html` `loadTopDl()`）：原先先用 `created_at=gte.since` 数出 30 天总数，真正分页拉数据时**漏了这个过滤条件**（`order=id.asc&limit&offset` 直拉全表），等于按全时段排名。已补 `&created_at=gte.${since}`。
   ⚠️ `scripts/gen-app-games.js` 的 `buildHot()`（APP 的 `app-hot.json`）**仍是全时段 top60**，口径与后台不同，改不改等站长定。
3. **锚点偏移改为自适应**（`guide.html` / `tools.html`）：原写死 `.gt,.pill{scroll-margin-top:78px}`、`.sect[id]{88px / 74px}`，手机顶栏高度随断点/系统字号变化会算歪。现统一 `calc(var(--hdh, 68px) + 10px)`，由页面底部内联脚本把顶栏实测高度（`getBoundingClientRect().height`）写进 `--hdh`，并在 `load` / `resize` / `orientationchange` / `ResizeObserver` 时刷新。**这两个页面不在 gen.js 生成流程内，改锚点要直接改文件**。

## 2026-11-26 新手指南（guide.html）扩充

**背景**：站长发现 `tutorial.html` 合并后内容大幅缩水（旧页 39KB / 12 小节只剩 6 条概括），且拿外部教程补齐缺口。

**结构变化（之前 → 现在）**：
- 之前：01 找游戏 / 02 转存 / 03 下载 / 04 解压 / 05 运行 / 工具 / 排错
- 现在：01 找游戏 / 02 转存 / 03 下载 / **04 解压密码（新）** / 05 解压（大幅扩充）/ 06 运行 / 工具 / 排错 / **其他（新）**
- 顶部 `nav.steps` 从 7 格改为 9 格，新增 `#pw`、`#other` 锚点。

**新增内容**：
1. **04 解压密码**：解压码按钮 / 点在封面看「介绍」/ 复制了仍报错 / 「悦悦」这类要手机解；**看文件名认密码表**（二小姐→xiebao、多平台真实案例→game、hh→1435.kt、第DEEE节→摸摸鱼ACG、LXNDGP691 分卷→LXNDLXND、.enc→ykacg）。
2. **05 解压**：显示文件扩展名（Win10/Win11 分开写）/ **后缀对照表 9 类**（exe、tar、jpg|png|psd|txt|00、mp4|mkv|pack、tif→7z、7z、part1 分卷、lz4、enc）/ .enc 解密四步 / 手机（安卓）解压 / **WinRAR 修复三步** + 「先打开看看，不报错就直接拖出来」。
3. **其他**：浏览器推荐（Chrome / Via / X，别用自带与 UC）、梯子入口、注意事项（勿在线解压、24h 删除、禁转载与搬运、侵权邮箱 `Tsinhos@qq.com`）。
4. **工具区**：新增 `tool-7-Zip`（解压工具组）、新增 `g-simtut`「模拟器视频教程」组 5 个 B 站链接（KRKR 安卓/苹果、ONS 安卓/苹果、Ty 安卓）。
5. **排错区**：新增「解压出来文件名全是乱码」「路径太长」「进游戏文字全是方框 / 存档找不到」三条。

**新增样式**：`guide.html` 内联 `.sfx` 对照表（细线 + 表头浅底 + 窄屏横向滑动），仅本页使用。

**口径纪律**：
- 解压工具主推 WinRAR / RAR；7-Zip 只在 `.tif`（改成 `.7z`）和 `.7z` 打不开时用 —— 不要再写「一律不要用 7-Zip」。
- 「统一解压密码 sensen」是别站的，**不写进本站**。
- 密码表里的是站内真实密码，改动前先问站长。

**2026-11-26 补充**：`guide.html` 的 `a.l` 加 `margin:0 .22em` —— 内联红色跳转前后必须留空，否则贴着前后汉字；用 em 单位随字号缩放。`tools.html` 与帖子页的同款链接未加，站长只要求新手指南。

## 2026-11-27 搜索：繁体/异体字归一 + 一字容错

**问题**：站长搜「梅麻吕」只出 1 条，搜「梅麻呂」（吕的异体）能出 5 条 —— `normQ()` 从来没处理繁体/异体字，只做了全角、罗马数字、标点、空白。

**改法**（都在 `scripts/gen.js` 搜索模板段，`search.html` 是生成物）：
1. `VAR_PAIRS` + `VAROBJ`：成对写「原字形→简体」（`呂吕`、`師师`、`惡恶`、`療疗`、`滿满`…约 170 对），`normQ()` 逐字查表。查询词与正文同一套归一化，两边才能对上。
2. `hitAny()` 加「4 字以上放宽一个字」：去掉查询中任意一个字再做子序列匹配，兜住字表没收录的异体字、错别字、漏字。两字查询不放宽（避免「催眠」命中一片）。

**实测**：`search_index.json`（6012 条）里搜「梅麻吕」从 1 条 → **10 条**（含【梅麻呂3D】系列、梅麻吕23部视频合集等）。

**加字的规矩**：只改 `VAR_PAIRS`，成对追加（偶原形、奇简体）；改完 `node --check scripts/gen.js`，跑 gen 后抽 `search.html` 的 script 块做语法校验。

## ★2026-11-27 同步铁律（站长再次强调）

**本地必须与远端一致，否则不许跑 gen.js、不许 push。** 落后时按这个顺序做：

1. `git fetch https://github.com/TKPORL/mrhyfx.git main`
2. 找本地缺的页面：`git ls-tree --name-only FETCH_HEAD | grep -E "\.html$" | while read f; do [ -f "$f" ] || echo "$f"; done`
3. 缺的用 `git show FETCH_HEAD:<页面> > <页面>` 拉回（只补缺，不删本地）
4. `git reset --soft FETCH_HEAD` → `git reset`（只动 HEAD 与索引，工作区不动）
5. **把本地页面与数据整体对齐远端**：`git checkout FETCH_HEAD -- "*.html" "*.json" "*.md" "*.xml" "*.txt" assets/css assets/js`
   —— 只补缺失文件不够：远端改过的帖子页本地是旧版，卡片数会少，`search_index` 会少条（实测 6005 vs 6012）。
6. 跑 `node scripts/gen.js`，核 `search_index.json` 条数**等于远端**、qzt 卡片数 = 站长当前值（2026-11-27 为 415）
7. 只 `git add` 自己要改的源文件；生成物交给 CI 重生

**副作用提醒**：第 5 步会把本地 `AGENTS.md`、`*.md` 文档一起还原成远端版本 —— 本地没推的文档增量会丢，追加完记得再写一遍。

## 2026-11-29 APP 公告：正文内联链接按钮（定稿口径）

**写法**：公告正文里任意位置写 `【按钮文字】(https://完整网址)`，APP 就在**原位置**渲染成可点击的小按钮，网址本身不显示、也不在正文底部重复列一遍。

- 后台 `Tsinhoht.html` → APP 管理 → 公告：编辑器里只给格式说明，**没有独立按钮输入区**（2026-11-29 第一版做的「正文下方跳转按钮」表单已撤掉——站长要求按钮跟着正文位置走，不要底部再堆一遍）。
- APP 解析在 `mrhyfx-app/lib/ui/announcement_body.dart` 的 `buildAnnouncementBody()`，由 `announce.dart`（首页铃铛）与 `me_page.dart`（我的→公告）共用，保证两处一致。
- ★**带标记时必须用 `Text.rich`**：`SelectableText` 不支持 `WidgetSpan`，会直接抛错。无标记时仍用 `SelectableText` 保留长按复制。
- ★底部自动链接列表的正则已改成 `https?://[^\s\u4e00-\u9fa5)】]+`，排掉 `)` `】`，否则标记里的网址会被二次抓取、变成两个链接。
- **兼容**：旧公告的 `buttons` 字段仍会渲染（与内联标记同址时自动去重）；`site.json.announcement` 与生成器 `ANN_TOOLS` 三胶囊完全不受影响。
