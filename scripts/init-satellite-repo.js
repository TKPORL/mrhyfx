#!/usr/bin/env node
/**
 * 一条命令初始化一个新的卫星图片仓（mrhyfx-img3 / img4 …）。
 *
 *   node scripts/init-satellite-repo.js img3            # 建仓 + 开 Pages + 推缩略图模板
 *   node scripts/init-satellite-repo.js img3 --activate # 另外把 img-hosts.json 的 active 改成新仓（新帖图进新仓）
 *   node scripts/init-satellite-repo.js img3 --dry-run  # 只打印要做的事，不调写接口
 *
 * 做的事：
 *   1. POST /user/repos 建公开仓（auto_init，默认分支 main）
 *   2. 把 scripts/satellite-template/ 的模板文件推到 main：
 *        .github/workflows/auto-thumbs.yml   (新图入库自动补 360x270 / 120x120 缩略图)
 *        scripts/gen-thumbs.js
 *        package.json                         (sharp)
 *        .gitignore                           (node_modules)
 *        README.md                            (现场生成，带仓库名)
 *   3. 开 Pages：POST /repos/{owner}/{repo}/pages  build_type=legacy, source=main:/（与 img2 相同）
 *   4. --activate 时：改主仓 img-hosts.json 的 active = 新仓（读线上最新版再改，PUT 带 sha）
 *
 * 认证：GITHUB_TOKEN 环境变量；没有就读 `git credential fill`（与 git push 同一份凭据）。
 * 前置：token 要有 repo + workflow 权限（classic PAT）。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TEMPLATE_DIR = path.join(__dirname, 'satellite-template');
const API = 'https://api.github.com';
const MAIN_REPO = 'TKPORL/mrhyfx';

function parseArgs(argv) {
  const out = { name: '', owner: 'TKPORL', activate: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--owner') out.owner = argv[++i];
    else if (a === '--activate') out.activate = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else if (a.startsWith('--')) throw new Error('unknown option: ' + a);
    else if (!out.name) out.name = a;
    else throw new Error('unexpected arg: ' + a);
  }
  return out;
}

function getToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  try {
    const out = execFileSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
      timeout: 30000,
    }).toString();
    const m = /^password=(.+)$/m.exec(out);
    if (m) return m[1].trim();
  } catch (e) { /* fallthrough */ }
  throw new Error('拿不到 GitHub token：请设环境变量 GITHUB_TOKEN（需 repo + workflow 权限）');
}

async function api(token, method, url, body) {
  const headers = {
    Authorization: 'Bearer ' + token,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'mrhyfx-init-satellite',
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { status: res.status, data };
}

function b64(s) { return Buffer.from(s, 'utf8').toString('base64'); }

function readTemplateFiles(repoName) {
  const files = [
    ['scripts/gen-thumbs.js', 'gen-thumbs.js'],
    ['.github/workflows/auto-thumbs.yml', 'auto-thumbs.yml'],
    ['package.json', 'package.json'],
    ['.gitignore', 'dot-gitignore'],
  ].map(([to, from]) => ({ path: to, content: fs.readFileSync(path.join(TEMPLATE_DIR, from), 'utf8') }));
  files.push({
    path: 'README.md',
    content: [
      repoName + ' —— 图片资源仓',
      '',
      '此仓库由 mrhyfx 后台发布器自动写入，存放帖子的图片。',
      '',
      '- `assets/<帖名>/` 对应论坛每期帖子的图片',
      '- `assets/thumb/` 由本仓 `.github/workflows/auto-thumbs.yml` 自动生成（360x270 + 120x120 缩略图）',
      '- 请勿手动删除 `assets/` 下的文件，删了线上会裂图',
      '',
    ].join('\n'),
  });
  return files;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.name) {
    console.log('用法: node scripts/init-satellite-repo.js <img3> [--owner TKPORL] [--activate] [--dry-run]');
    process.exit(args.help ? 0 : 1);
  }
  // 只接受 mrhyfx-imgN 这种名字（避免建出个不相关的仓）；也允许简写 img3 → mrhyfx-img3
  let short = args.name;
  if (short.includes('/')) short = short.split('/').pop();
  if (/^img\d+$/.test(short)) short = 'mrhyfx-' + short;
  if (!/^mrhyfx-img\d+$/.test(short)) throw new Error('仓库名必须是 mrhyfx-img<数字>，例如 img3（收到 ' + args.name + '）');
  const owner = args.owner;
  const repo = owner + '/' + short;
  const files = readTemplateFiles(short);

  console.log('[init-satellite] 目标仓库:', repo);
  console.log('[init-satellite] 模板文件:');
  for (const f of files) console.log('   -', f.path, '(' + f.content.length + ' bytes)');

  if (args.dryRun) {
    console.log('[dry-run] 将 POST /user/repos {name:"' + short + '", private:false, auto_init:true}');
    console.log('[dry-run] 将建 blobs/tree/commit 并更新 refs/heads/main');
    console.log('[dry-run] 将 POST /repos/' + repo + '/pages {build_type:"legacy", source:{branch:"main", path:"/"}}');
    if (args.activate) console.log('[dry-run] 将改 ' + MAIN_REPO + ' 的 img-hosts.json active => ' + repo);
    console.log('[dry-run] 未调用任何写接口');
    return;
  }

  const token = getToken();

  // 1) 仓库是否已存在
  let exists = false;
  const chk = await api(token, 'GET', API + '/repos/' + repo);
  if (chk.status === 200) exists = true;
  else if (chk.status !== 404) throw new Error('查仓库失败 HTTP ' + chk.status + ': ' + JSON.stringify(chk.data).slice(0, 200));

  if (exists) {
    const sz = chk.data.size || 0;
    if (sz > 0) throw new Error(repo + ' 已存在且有内容（size ' + sz + 'KB），拒绝覆盖。换一个没用过的名字。');
    console.log('[init-satellite] 仓库已存在但为空，继续初始化');
  } else {
    const cr = await api(token, 'POST', API + '/user/repos', {
      name: short,
      description: 'Tsinho黄油站图库',
      private: false,
      auto_init: true,
      has_issues: true,
      has_wiki: true,
    });
    if (cr.status !== 201) throw new Error('建仓失败 HTTP ' + cr.status + ': ' + JSON.stringify(cr.data).slice(0, 300));
    console.log('[init-satellite] 已建仓', cr.data.full_name, '默认分支', cr.data.default_branch);
    exists = true;
    // 新仓默认分支依赖账号设置，可能是 master：统一改成 main（与 img2 一致，workflow 只在 main 上触发）
    if (cr.data.default_branch && cr.data.default_branch !== 'main') {
      const rn = await api(token, 'POST', API + '/repos/' + repo + '/branches/' + encodeURIComponent(cr.data.default_branch) + '/rename', { new_name: 'main' });
      if (rn.status !== 201 && rn.status !== 200) throw new Error('把默认分支改名成 main 失败 HTTP ' + rn.status + ': ' + JSON.stringify(rn.data).slice(0, 200));
      console.log('[init-satellite] 默认分支', cr.data.default_branch, '-> main');
    }
  }

  // 2) 取 main 最新 commit → 建 blobs → tree → commit → 更新 ref
  let branch = 'main';
  let head = null;
  let headInfo = null;
  for (let i = 0; i < 5; i++) {
    const ref = await api(token, 'GET', API + '/repos/' + repo + '/git/ref/heads/' + branch);
    if (ref.status === 200) {
      head = ref.data.object.sha;
      headInfo = await api(token, 'GET', API + '/repos/' + repo + '/git/commits/' + head);
      if (headInfo.status === 200) break;
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  if (!head || !headInfo || headInfo.status !== 200) throw new Error('读不到 ' + repo + ' 的 main 分支（建仓后可能还没就绪，重试一次）');

  const treeEntries = [];
  for (const f of files) {
    const bl = await api(token, 'POST', API + '/repos/' + repo + '/git/blobs', { content: b64(f.content), encoding: 'base64' });
    if (bl.status !== 201) throw new Error('建 blob 失败 ' + f.path + ' HTTP ' + bl.status + ': ' + JSON.stringify(bl.data).slice(0, 200));
    treeEntries.push({ path: f.path, mode: '100644', type: 'blob', sha: bl.data.sha });
  }
  const tr = await api(token, 'POST', API + '/repos/' + repo + '/git/trees', {
    base_tree: headInfo.data.tree.sha,
    tree: treeEntries,
  });
  if (tr.status !== 201) throw new Error('建 tree 失败 HTTP ' + tr.status + ': ' + JSON.stringify(tr.data).slice(0, 200));
  const cm = await api(token, 'POST', API + '/repos/' + repo + '/git/commits', {
    message: 'chore: 初始化卫星仓（auto-thumbs 缩略图模板 + Pages 用 README）',
    tree: tr.data.sha,
    parents: [head],
  });
  if (cm.status !== 201) throw new Error('建 commit 失败 HTTP ' + cm.status + ': ' + JSON.stringify(cm.data).slice(0, 200));
  const up = await api(token, 'PATCH', API + '/repos/' + repo + '/git/refs/heads/' + branch, { sha: cm.data.sha, force: false });
  if (up.status !== 200) throw new Error('更新 ref 失败 HTTP ' + up.status + ': ' + JSON.stringify(up.data).slice(0, 200));
  console.log('[init-satellite] 模板已推送 commit', cm.data.sha.slice(0, 10));

  // 3) 开 Pages（legacy: main / root）
  const pg = await api(token, 'POST', API + '/repos/' + repo + '/pages', { build_type: 'legacy', source: { branch: 'main', path: '/' } });
  if (pg.status === 201 || pg.status === 200) {
    console.log('[init-satellite] Pages 已开启（legacy main:/）');
  } else if (pg.status === 409) {
    const put = await api(token, 'PUT', API + '/repos/' + repo + '/pages', { build_type: 'legacy', source: { branch: 'main', path: '/' } });
    console.log('[init-satellite] Pages 已存在，PUT 更新:', put.status);
  } else {
    console.warn('[init-satellite] ⚠️ 开 Pages 失败 HTTP ' + pg.status + '：' + JSON.stringify(pg.data).slice(0, 200));
    console.warn('   请手动到 ' + 'https://github.com/' + repo + '/settings/pages 设 Deploy from branch: main / root');
  }

  // 4) --activate：改主仓 img-hosts.json 的 active
  if (args.activate) {
    const cur = await api(token, 'GET', API + '/repos/' + MAIN_REPO + '/contents/img-hosts.json');
    if (cur.status !== 200) throw new Error('读主仓 img-hosts.json 失败 HTTP ' + cur.status);
    const raw = JSON.parse(Buffer.from(cur.data.content, 'base64').toString('utf8'));
    const prev = raw.active;
    raw.active = repo;
    const nextText = JSON.stringify(raw, null, 2) + '\n';
    const put = await api(token, 'PUT', API + '/repos/' + MAIN_REPO + '/contents/img-hosts.json', {
      message: 'chore(多仓): active -> ' + repo + '（新帖图片默认进新卫星仓）',
      content: b64(nextText),
      sha: cur.data.sha,
    });
    if (put.status !== 200 && put.status !== 201) throw new Error('更新 img-hosts.json 失败 HTTP ' + put.status + ': ' + JSON.stringify(put.data).slice(0, 200));
    console.log('[init-satellite] img-hosts.json active:', prev, '->', repo);
  } else {
    console.log('[init-satellite] 未改 active（新帖图仍进旧仓）。要让新帖进这个仓：加 --activate 再跑，或手动改 img-hosts.json');
  }

  console.log('[init-satellite] 完成。Pages 首次构建约 1 分钟：https://tkporl.github.io/' + short + '/');
  console.log('[init-satellite] 之后迁帖：node scripts/migrate-img.js <tag> --repo ' + repo + ' --push');
}

main().catch(e => { console.error('[init-satellite] 失败:', e && e.message ? e.message : e); process.exit(1); });
