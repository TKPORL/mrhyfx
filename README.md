# Tsinho 黄油站

每日更新黄油游戏合集 · PC + 安卓 · 汉化整合

| 入口 | 地址 |
|---|---|
| 主站 | https://tkporl.github.io/mrhyfx/ |
| 备用站（主站自动镜像） | https://tkporl.github.io/hyfxdyx/ |
| 安卓 APP「Tsinho 游戏库」 | https://tkporl.github.io/mrhyfx-app/ |
| AI / 爬虫可读说明（llms.txt） | https://tkporl.github.io/mrhyfx/llms.txt |

## 站点内容

- 首页 `index.html`：全部合集列表（置顶求助帖 + 每期帖子，按日期倒序，支持翻页、平台筛选、游戏墙）
- 每期帖子：当期全部游戏（名称、介绍、封面图、下载按钮、解压码 / 作弊码 / 赞助码）
- 求助贴 `qzt.html`：网友求的游戏与补档进度（帖内评论区留言）
- `guide.html` 新手指南 · `tools.html` 游戏 / 解压工具 · `download.html` 网盘不限速教程
- `daily.html` 往期合集 · `search.html` 站内搜索 · `sponsor.html` 赞助 · `mianze.html` 免责声明
- `letter.html` 站长留言（写给每位来到 Tsinho 黄油站的朋友的一封信）

截至 2027 年 1 月：114 期，8528 款游戏（持续更新）。

## 下载方式

- 每款游戏卡片下方是下载按钮：百度网盘 / UC 网盘（部分老帖为移动云盘）
- 带解压码 / 作弊码 / 赞助码的资源，页面上有「复制」按钮，一键复制
- 本站不托管文件本体，链接指向第三方网盘；资源来自互联网公开渠道与网友投稿，仅限 18 岁以上访问
- 本站永久免费、无广告、无付费功能；请于下载后 24 小时内删除，支持正版

## 常见问题

- **图片加载慢 / 评论加载不出来**：服务器在海外，请开启加速工具（VPN）后刷新
- **求游戏 / 链接失效 / 缺解压码**：在任意帖子评论区留言，或到求助贴 `qzt.html` 留言；请填常用邮箱，站长回复与补档会发邮件通知
- **APP 怎么下载**：打开 https://tkporl.github.io/mrhyfx-app/ ，点「下载最新版 APK」（约 25 MB，安卓 7.0+）

## 联系

- QQ 群：主群 1063427149 · 二群 636931604
- Telegram 频道：https://t.me/Tsinhox
- 站长邮箱：Tsinhos@qq.com

## 数据与技术（给开发者 / AI）

- 纯静态站，托管在 GitHub Pages；每期帖子是一个 HTML 文件
- 推送后 GitHub Actions（`.github/workflows/gen.yml`）自动运行 `scripts/gen.js` 生成首页、搜索索引、sitemap、llms.txt 等并提交；`scripts/mirror_hyfxdyx.js` 将整站镜像到备用站 hyfxdyx
- 数据文件：`app-games.json`（APP 游戏库）、`app-details/`（APP 详情）、`search_index.json` / `search_detail_*.json`（搜索）、`titles.json` / `counts.json` / `timestamps.json`（帖子标题 / 数量 / 排序）、`site.json`（站点配置）、`img-hosts.json`（图片所在仓库）
- 图片多仓库分发：图片存在 GitHub 仓库（部分帖子在卫星仓 `TKPORL/mrhyfx-img2`，见 `img-hosts.json`），本地不存图
- 评论 / 浏览统计：Supabase（配置在 `site.json` 的 `comments` 段）
- 后台管理页入口不公开；维护文档只留本地，不入库

## 版权声明

本项目（包括代码、页面设计、模板、脚本及原创文案等原创内容）的版权归作者 Tsinho 所有。

未经作者明确授权，任何个人或组织不得擅自复制、修改、转载、重新发布、镜像部署、转售或用于其他商业用途。

本项目可能包含第三方资源（如图片、游戏资料等），其版权归原作者或相应权利人所有，不属于本声明所主张的原创内容。如相关权利人认为内容侵犯其合法权益，请联系作者处理。

对于侵犯本项目原创内容版权的行为，作者保留依法追究相关责任及要求停止侵权、删除相关内容的权利。
