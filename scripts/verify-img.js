#!/usr/bin/env node
/**
 * 对卫星仓线上图片做五项校验：HTTP 200 / image\/* / 字节数 / SHA-256 / sharp 解码。
 * 用法: node scripts/verify-img.js <tag> [--repo owner/name] [--base https://...] [--manifest <file>]
 * 前置: 先跑 scan-img-manifest.js 生成清单。
 */
const { createHash } = require('crypto');
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');
const { loadImgHosts } = require('./img-hosts');

const ROOT = path.resolve(__dirname, '..');
const MIG_DIR = path.join(ROOT, '.workbuddy', 'migrations');

function parseArgs(argv) {
  const out = { tag: null, repo: null, base: null, manifest: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo') out.repo = argv[++i];
    else if (a === '--base') out.base = argv[++i];
    else if (a === '--manifest') out.manifest = argv[++i];
    else if (a.startsWith('--')) throw new Error('unknown option: ' + a);
    else if (!out.tag) out.tag = a;
    else throw new Error('unexpected arg: ' + a);
  }
  if (!out.tag) throw new Error('usage: node scripts/verify-img.js <tag> [--repo owner/name] [--base https://...]');
  return out;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const tag = opts.tag;
  let repo = opts.repo;
  if (!repo) {
    try {
      const conf = loadImgHosts(ROOT);
      repo = conf.hosts && conf.hosts[tag];
    } catch (e) {}
    if (!repo) throw new Error(`tag ${tag} not registered in img-hosts.json; pass --repo owner/name`);
  }
  const name = String(repo).split('/').pop();
  const baseUrl = (opts.base || `https://tkporl.github.io/${name}`).replace(/\/+$/, '');
  const manifestPath = opts.manifest ? path.resolve(opts.manifest) : path.join(MIG_DIR, `${tag}.manifest.json`);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`manifest not found: ${manifestPath} (run scripts/scan-img-manifest.js ${tag} first)`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  let sharp = null;
  try {
    sharp = createRequire(path.join(ROOT, 'package.json'))('sharp');
  } catch (e) {
    console.warn('sharp unavailable: ' + e.message);
  }

  (async () => {
    const results = [];
    for (const f of manifest.files) {
      const url = `${baseUrl}/${f.path}?cb=${Date.now()}`;
      const r = { path: f.path, url, expected_size: f.size, expected_sha256: f.sha256 };
      try {
        const res = await fetch(url, { cache: 'no-store' });
        r.http_status = res.status;
        r.content_type = res.headers.get('content-type') || '';
        const buf = Buffer.from(await res.arrayBuffer());
        r.size = buf.length;
        r.sha256 = createHash('sha256').update(buf).digest('hex');
        r.size_ok = r.size === f.size;
        r.sha256_ok = r.sha256 === f.sha256;
        r.content_type_ok = /^image\//i.test(r.content_type);
        if (sharp) {
          try {
            const meta = await sharp(buf).metadata();
            r.sharp_decode = 'ok';
            r.sharp_format = meta.format;
            r.sharp_width = meta.width;
            r.sharp_height = meta.height;
          } catch (e) {
            r.sharp_decode = 'fail: ' + e.message;
          }
        } else {
          r.sharp_decode = 'skipped: sharp unavailable';
        }
        r.pass = r.http_status === 200 && r.content_type_ok && r.size_ok && r.sha256_ok && (!sharp || r.sharp_decode === 'ok');
      } catch (e) {
        r.error = e.message;
        r.pass = false;
      }
      results.push(r);
      console.log(`${r.pass ? 'PASS' : 'FAIL'} ${path.basename(f.path)} status=${r.http_status} type=${r.content_type} size=${r.size}/${f.size} sha=${r.sha256_ok} sharp=${r.sharp_decode}`);
    }

    const summary = {
      tag,
      repo,
      base_url: baseUrl,
      checked_at: new Date().toISOString(),
      total: results.length,
      passed: results.filter((r) => r.pass).length,
      failed: results.filter((r) => !r.pass).length,
      results
    };
    const out = path.join(MIG_DIR, `${tag}.verify.json`);
    fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n', 'utf8');
    console.log(`SUMMARY ${summary.passed}/${summary.total} passed -> ${path.relative(ROOT, out)}`);
    process.exit(summary.failed === 0 ? 0 : 1);
  })();
}

main();
