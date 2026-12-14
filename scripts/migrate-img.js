#!/usr/bin/env node
/**
 * 把 assets/<tag> 合并到卫星仓（临时 Git 索引，不碰主仓工作区/暂存区/分支）。
 * 默认只构建提交，不推送；加 --push 才推。
 * 用法:
 *   node scripts/migrate-img.js <tag> [--repo TKPORL/mrhyfx-img2] [--push] [--work <dir>]
 * 前置: 先跑 scan-img-manifest.js 生成清单。
 */
const { execFileSync } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MIG_DIR = path.join(ROOT, '.workbuddy', 'migrations');
const DEF_REPO = 'TKPORL/mrhyfx-img2';

function gitAt(cwd, args, opts = {}) {
  return execFileSync('git', args, { cwd, maxBuffer: 1 << 29, ...opts });
}
function gitMain(args, opts = {}) {
  return gitAt(ROOT, args, opts);
}

function parseArgs(argv) {
  const out = { tag: null, repo: DEF_REPO, push: false, work: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo') out.repo = argv[++i];
    else if (a === '--push') out.push = true;
    else if (a === '--work') out.work = argv[++i];
    else if (a.startsWith('--')) throw new Error('unknown option: ' + a);
    else if (!out.tag) out.tag = a;
    else throw new Error('unexpected arg: ' + a);
  }
  if (!out.tag) throw new Error('usage: node scripts/migrate-img.js <tag> [--repo owner/name] [--push] [--work dir]');
  return out;
}

function repoName(repo) {
  return String(repo).split('/').pop();
}

function main() {
  const { tag, repo, push, work } = parseArgs(process.argv.slice(2));
  const manifestPath = path.join(MIG_DIR, `${tag}.manifest.json`);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest not found: ${path.relative(ROOT, manifestPath)} (run scripts/scan-img-manifest.js ${tag} first)`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const name = repoName(repo);
  const workRoot = path.resolve(work || path.join(os.tmpdir(), 'mrhx-img-migrate', name));
  const indexFile = path.join(workRoot, '.git', 'migrate-index');

  if (!fs.existsSync(path.join(workRoot, '.git'))) {
    fs.mkdirSync(workRoot, { recursive: true });
    gitAt(workRoot, ['init', '-q']);
    gitAt(workRoot, ['remote', 'add', 'origin', `https://github.com/${repo}.git`]);
  } else {
    const remotes = String(gitAt(workRoot, ['remote'])).trim().split('\n');
    if (!remotes.includes('origin')) gitAt(workRoot, ['remote', 'add', 'origin', `https://github.com/${repo}.git`]);
  }

  console.log(`[migrate] fetch ${repo} main ...`);
  gitAt(workRoot, ['fetch', '--depth=1', 'origin', 'main']);
  const base = String(gitAt(workRoot, ['rev-parse', 'FETCH_HEAD'])).trim();
  console.log(`[migrate] base ${base}`);

  const env = { ...process.env, GIT_INDEX_FILE: indexFile };
  const gitTmp = (args, opts = {}) => gitAt(workRoot, args, { env, ...opts });
  try { fs.rmSync(indexFile, { force: true }); } catch (e) {}
  gitTmp(['read-tree', base]);

  let total = 0;
  const added = [];
  for (const f of manifest.files) {
    const buf = gitMain(['cat-file', 'blob', f.git_blob]);
    const sha256 = createHash('sha256').update(buf).digest('hex');
    if (sha256 !== f.sha256 || buf.length !== f.size) {
      throw new Error(`source mismatch ${f.path}: size ${buf.length}/${f.size} sha ${sha256}/${f.sha256}`);
    }
    const blob = String(gitTmp(['hash-object', '-w', '--stdin'], { input: buf })).trim();
    gitTmp(['update-index', '--add', '--cacheinfo', `100644,${blob},${f.path}`]);
    added.push({ path: f.path, size: buf.length, sha256, blob });
    total += buf.length;
  }

  const tree = String(gitTmp(['write-tree'])).trim();
  const msg = `migrate: assets/${tag} (${added.length} files, ${total} bytes) from mrhyfx@${manifest.source_commit_sha.slice(0, 9)}`;
  const commit = String(gitTmp([
    '-c', 'user.name=Tsinho', '-c', 'user.email=tsinho@users.noreply.github.com',
    'commit-tree', tree, '-p', base, '-m', msg
  ])).trim();

  const record = {
    tag,
    target_repository: repo,
    base_commit: base,
    satellite_commit: commit,
    tree,
    file_count: added.length,
    total_bytes: total,
    files: added,
    message: msg,
    built_at: new Date().toISOString(),
    pushed: false
  };
  const out = path.join(MIG_DIR, `${tag}.migrate.json`);
  fs.writeFileSync(out, JSON.stringify(record, null, 2) + '\n', 'utf8');
  console.log(`[migrate] commit ${commit} files=${added.length} bytes=${total}`);
  console.log(`[migrate] record -> ${path.relative(ROOT, out)}`);

  if (push) {
    const remote = String(gitAt(workRoot, ['ls-remote', 'origin', 'refs/heads/main'])).trim().split(/\s+/)[0];
    if (remote !== base) {
      throw new Error(`remote moved: fetch=${base} remote=${remote}; re-run to pick up latest`);
    }
    console.log(`[migrate] push ${commit} -> ${repo}:main`);
    gitAt(workRoot, ['push', 'origin', `${commit}:main`]);
    record.pushed = true;
    record.remote_after = String(gitAt(workRoot, ['ls-remote', 'origin', 'refs/heads/main'])).trim().split(/\s+/)[0];
    fs.writeFileSync(out, JSON.stringify(record, null, 2) + '\n', 'utf8');
    console.log(`[migrate] pushed, remote now ${record.remote_after}`);
  } else {
    console.log('[migrate] 未推送（加 --push 才推）');
  }
}

main();
