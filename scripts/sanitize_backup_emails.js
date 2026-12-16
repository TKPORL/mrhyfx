#!/usr/bin/env node
// 把 backup/*/comments.json 里的 email 字段删掉（幂等）。
// 2026-12-17：评论邮箱不再进公开仓库的备份文件；跑完要 git add 具体文件并提交。
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'backup');
if (!fs.existsSync(root)) { console.log('no backup dir'); process.exit(0); }
let files = 0, rows = 0;
for (const d of fs.readdirSync(root)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
  const fp = path.join(root, d, 'comments.json');
  if (!fs.existsSync(fp)) continue;
  let j;
  try { j = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch (e) { continue; }
  if (!j || !Array.isArray(j.rows)) continue;
  let n = 0;
  for (const r of j.rows) { if ('email' in r) { delete r.email; n++; } }
  if (n) { fs.writeFileSync(fp, JSON.stringify(j, null, 2)); files++; rows += n; }
}
console.log('sanitized files:', files, 'rows:', rows);
