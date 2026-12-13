// 多仓库图片分发（2026-12-13）
//
// 背景：主仓 assets 已 22076 个文件 / 991MB，逼近 GitHub Pages 每仓 1GB 软上限。
// 方案：图片按「帖子 tag」分仓存放，一个帖子的全部图片在同一个仓库里（不拆散）。
//       img-hosts.json 里 hosts[tag] = 仓库名；未登记的 tag 一律留在主仓，行为与从前一致。
//
// 唯一真相：img-hosts.json（仓库根目录）。后台发布器与 gen.js 都读它，
//          后台往里追加 tag，gen.js 据此把图片地址解析到对应仓库。

const fs = require('fs');
const path = require('path');

const DEFAULT_REPO = 'TKPORL/mrhyfx';
const CDN_TMPL = 'https://cdn.jsdelivr.net/gh/{repo}@main';

function loadImgHosts(root) {
  const file = path.join(root, 'img-hosts.json');
  const conf = { hosts: {}, active: DEFAULT_REPO };
  if (!fs.existsSync(file)) return conf;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (raw && typeof raw.hosts === 'object' && raw.hosts) conf.hosts = raw.hosts;
  if (raw && raw.active) conf.active = raw.active;
  return conf;
}

// tag → 仓库名
function repoForTag(tag, conf) {
  const map = (conf && conf.hosts) || {};
  return map[tag] || DEFAULT_REPO;
}

// 相对资源路径 → 该资源所在仓库的 CDN 前缀。
// rel 形如 "20261209pc/x.webp"（带目录）或 "logo.webp"（根级，走主仓）。
// mainBase 为主仓当前前缀（CDN_URL 可能带版本 tag），其余仓库统一用 @main。
function baseForImgPath(rel, conf, mainBase) {
  const rest = String(rel || '');
  const dir = rest.indexOf('/') > 0 ? rest.slice(0, rest.indexOf('/')) : '';
  const repo = dir ? repoForTag(dir, conf) : DEFAULT_REPO;
  if (repo === DEFAULT_REPO) return mainBase || CDN_TMPL.replace('{repo}', DEFAULT_REPO);
  return CDN_TMPL.replace('{repo}', repo);
}

// 仓库名 → GitHub Pages 地址（卫星仓的绝对链接后备）
function pagesForRepo(repo) {
  const name = String(repo || '').split('/').pop();
  return 'https://tkporl.github.io/' + name + '/';
}

module.exports = { DEFAULT_REPO, CDN_TMPL, loadImgHosts, repoForTag, baseForImgPath, pagesForRepo };
