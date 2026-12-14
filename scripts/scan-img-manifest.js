#!/usr/bin/env node
/**
 * 扫描 assets/<tag>（从 origin/main 读取，不依赖本地图片），生成迁移清单 + SHA-256。
 * 用法: node scripts/scan-img-manifest.js <tag> [tag...] [--out <dir>]
 * 输出默认: .workbuddy/migrations/<tag>.manifest.json
 */
const { execFileSync } = require('child_process');
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DEF_OUT = path.join(ROOT, '.workbuddy', 'migrations');

function git(args, opts = {}) {
  return execFileSync('git', args, { cwd: ROOT, maxBuffer: 1 << 29, ...opts });
}

function main() {
  const argv = process.argv.slice(2);
  let outDir = DEF_OUT;
  const tags = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') outDir = path.resolve(argv[++i]);
    else if (a.startsWith('--')) throw new Error('unknown option: ' + a);
    else tags.push(a);
  }
  if (!tags.length) {
    console.error('usage: node scripts/scan-img-manifest.js <tag> [tag...] [--out <dir>]');
    process.exit(2);
  }
  fs.mkdirSync(outDir, { recursive: true });
  const sourceSha = String(git(['rev-parse', 'origin/main'])).trim();

  for (const tag of tags) {
    if (!tag || /[\\/]/.test(tag) || tag === '.' || tag === '..') throw new Error('bad tag: ' + tag);
    const raw = String(git(['ls-tree', '-r', '-l', '-z', 'origin/main', '--', `assets/${tag}`]));
    const entries = raw.split('\0').filter(Boolean).map((rec) => {
      const tab = rec.indexOf('\t');
      const meta = rec.slice(0, tab).trim().split(/\s+/);
      return { type: meta[1], sha: meta[2], path: rec.slice(tab + 1) };
    }).filter((e) => e.type === 'blob');
    const images = entries.filter((e) => !/\.mrhx-new-upload$/i.test(e.path));
    const skipped = entries.filter((e) => /\.mrhx-new-upload$/i.test(e.path)).map((e) => e.path);

    const files = [];
    let total = 0;
    for (const e of images) {
      const buf = git(['cat-file', 'blob', e.sha]);
      const sha256 = createHash('sha256').update(buf).digest('hex');
      files.push({ path: e.path, size: buf.length, sha256, git_blob: e.sha });
      total += buf.length;
    }

    const record = {
      tag,
      source_commit: 'origin/main',
      source_commit_sha: sourceSha,
      generated_at: new Date().toISOString(),
      file_count: files.length,
      total_bytes: total,
      skipped_marker_files: skipped,
      files,
      migration_status: 'listed'
    };
    const out = path.join(outDir, `${tag}.manifest.json`);
    fs.writeFileSync(out, JSON.stringify(record, null, 2) + '\n', 'utf8');
    console.log(`${tag}: images=${files.length}, bytes=${total}, skipped=${skipped.length} -> ${path.relative(ROOT, out)}`);
  }
}

main();
