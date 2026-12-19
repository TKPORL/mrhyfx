# 卫星图片仓模板（init-satellite-repo.js 会用这里的文件初始化新仓）

`node scripts/init-satellite-repo.js img3` 会把本目录的 4 个文件推到新仓：

| 模板文件（本目录） | 新仓里的路径 | 作用 |
|---|---|---|
| `auto-thumbs.yml` | `.github/workflows/auto-thumbs.yml` | 新图入库后自动补 360×270 与 120×120 缩略图并提交（防循环：忽略 `assets/thumb/**`） |
| `gen-thumbs.js` | `scripts/gen-thumbs.js` | 上面 workflow 跑的脚本：扫 `assets/<tag>/*.webp`，缺哪个缩略图补哪个（sharp cover q62，与主站 gen.js 同参） |
| `package.json` | `package.json` | 依赖 sharp |
| `dot-gitignore` | `.gitignore` | 忽略 node_modules |

新仓的 `README.md` 由脚本现场生成（带仓库名）。

**为什么有这套**：主站 gen.js 的 generateThumbs 遇到「原图在卫星仓」会跳过（缩略图跟图走），
所以每个卫星仓必须有自己的缩略图生成器；2026-12-19 前只有 img2 有，导致 img2 的
20261216pc / 20261219pcaz 两帖整帖缺缩略图（页面回退加载原图，直连极慢）。

⚠️ 改模板 = 只影响**以后新建**的仓；已在用的仓（img2）要改请单独改它仓库里的对应文件。
