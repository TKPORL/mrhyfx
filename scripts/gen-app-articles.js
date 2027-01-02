/**
 * 把 guide.html / tools.html / download.html 的正文抽成 app-articles.json，供 APP 原生页面渲染。
 * 不引第三方依赖：三页结构固定（guide=section/card、tools=tool-item、download=np），用配平切片解析。
 * 输出：根目录 app-articles.json
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

/** 把内联 base64 图标落成文件，返回站点相对路径；失败返回空串 */
function saveIcon(dataUri) {
  const m = /^data:image\/(webp|png|jpeg|jpg);base64,(.+)$/i.exec(String(dataUri || ''));
  if (!m) return '';
  const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
  const buf = Buffer.from(m[2], 'base64');
  const name = crypto.createHash('md5').update(buf).digest('hex').slice(0, 12) + '.' + ext;
  const dir = path.join(ROOT, 'assets', 'tool-icons');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const fp = path.join(dir, name);
  if (!fs.existsSync(fp)) fs.writeFileSync(fp, buf);
  return 'assets/tool-icons/' + name;
}

function decode(s) {
  return String(s)
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function clean(html) {
  return decode(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<svg[\s\S]*?<\/svg>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|li|div)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** 保留链接与粗体，转成 APP 可解析的行内标记 */
function inline(html) {
  let s = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '')
    .replace(/<a\b[^>]*>\s*<img[^>]*>\s*(?:<span[^>]*>[\s\S]*?<\/span>)?\s*<\/a>/gi, '')
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi,
      (m, href, text) => href.startsWith('#')
        ? clean(text)
        : `[${clean(text)}](${decode(href)})`)
    .replace(/<(b|strong)[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, text) => `**${clean(text)}**`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decode(s)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** 从 startIdx 的 <tag 开始，返回配平后的内部 HTML 与结束位置 */
function elementAt(html, startIdx, tag) {
  const openRe = new RegExp('<' + tag + '\\b', 'gi');
  const closeRe = new RegExp('</' + tag + '>', 'gi');
  openRe.lastIndex = startIdx;
  const first = openRe.exec(html);
  if (!first) return null;
  const openEnd = html.indexOf('>', first.index);
  if (openEnd < 0) return null;
  let depth = 1;
  let i = openEnd + 1;
  while (i < html.length) {
    openRe.lastIndex = i;
    closeRe.lastIndex = i;
    const o = openRe.exec(html);
    const c = closeRe.exec(html);
    if (!c) break;
    if (o && o.index < c.index) {
      const oe = html.indexOf('>', o.index);
      depth++;
      i = (oe < 0 ? o.index + o[0].length : oe + 1);
    } else {
      depth--;
      i = c.index + c[0].length;
      if (depth === 0) {
        return {
          inner: html.slice(openEnd + 1, c.index),
          end: i,
          start: first.index,
        };
      }
    }
  }
  return null;
}

function allByClass(html, cls) {
  const out = [];
  const re = new RegExp('<(div|section|a|li|span|p)\\b[^>]*class="[^"]*\\b' + cls + '\\b[^"]*"[^>]*>', 'gi');
  let m;
  while ((m = re.exec(html))) {
    const tag = m[1];
    const el = elementAt(html, m.index, tag);
    if (el) out.push(el.inner);
  }
  return out;
}

function firstByClass(html, cls) {
  const list = allByClass(html, cls);
  return list.length ? list[0] : '';
}

function attr(html, name) {
  const m = new RegExp(name + '="([^"]*)"', 'i').exec(html);
  return m ? decode(m[1]) : '';
}

function tableBlocks(html) {
  const out = [];
  const re = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let m;
  while ((m = re.exec(html))) {
    const t = m[1];
    const head = [...t.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((x) => clean(x[1]));
    const rows = [...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
      [...r[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => clean(c[1]))
    ).filter((r) => r.length);
    if (head.length || rows.length) out.push({ t: 'table', head, rows });
  }
  return out;
}

/** 通用 HTML 片段 → 块（guide 用） */
function blocksFromCard(cardHtml, toolIcons) {
  const blocks = [];
  const tokens = [];
  const push = (idx, kind, payload) => tokens.push({ idx, kind, payload });

  let re;
  re = /<p\s+class="gt"[^>]*>([\s\S]*?)<\/p>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    push(m.index, 'h3', { t: 'h3', x: inline(m[1]) });
  }
  // 工具区的小分组标签（解压工具 / 模拟器 / 运行库…）
  re = /<p\s+class="tg"[^>]*>([\s\S]*?)<\/p>/gi;
  while ((re.lastIndex = re.lastIndex) || true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    const x = inline(m[1]);
    if (x) push(m.index, 'h3', { t: 'h3', x });
  }
  re = /<p\s+class="(?:tip|note)"[^>]*>([\s\S]*?)<\/p>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    push(m.index, 'tip', { t: 'tip', x: inline(m[1]) });
  }
  // 2027-01-02：新版 guide 的三类内容旧解析器没认——
  //   div.key「一句话」摘要、div.tip 提示块、p.pwdlist 常用解压码清单（全是 <code>）
  re = /<div\s+class="key"[^>]*>([\s\S]*?)<\/div>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    const x = inline(m[1]);
    if (x) push(m.index, 'key', { t: 'key', x });
  }
  re = /<div\s+class="tip"[^>]*>([\s\S]*?)<\/div>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    const x = inline(m[1]);
    if (x) push(m.index, 'tip', { t: 'tip', x });
  }
  re = /<p\s+class="pwdlist"[^>]*>([\s\S]*?)<\/p>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    const codes = [...m[1].matchAll(/<code[^>]*>([\s\S]*?)<\/code>/gi)]
      .map((x) => clean(x[1]))
      .filter(Boolean);
    if (codes.length) push(m.index, 'chips', { t: 'chips', items: codes });
  }
  re = /<ul\b[^>]*>([\s\S]*?)<\/ul>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    const items = [...m[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
      .map((x) => inline(x[1]))
      .filter(Boolean);
    if (items.length) push(m.index, 'ul', { t: 'ul', items });
  }
  re = /<details\b[^>]*>([\s\S]*?)<\/details>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    const q = clean((/<summary[^>]*>([\s\S]*?)<\/summary>/i.exec(m[1]) || [])[1] || '');
    const a = inline(firstByClass(m[1], 'ans'));
    if (q) push(m.index, 'faq', { t: 'faq', q, a });
  }
  re = /<div\s+class="pills"[^>]*>([\s\S]*?)<\/div>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    const items = [...m[1].matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)]
      .map((x) => {
        const bm = /<b[^>]*>([\s\S]*?)<\/b>/i.exec(x[2]);
        const name = bm ? clean(bm[1]) : clean(x[2]);
        const icon = saveIcon(
          (/<img[^>]*src="(data:image\/[^"]+)"/i.exec(x[2]) || [])[1] || ''
        );
        // 2026-12-18：多链接工具（guide 的 pill 上带 data-pick='[{label,url},…]'）→ 带出可选项，
        //   APP 端点击时弹窗让用户选版本（与网页 toolpick.js 同源同数据）
        let pick;
        const pm = /data-pick='([^']*)'/.exec(x[0]);
        if (pm) {
          try {
            const arr = JSON.parse(pm[1]);
            if (Array.isArray(arr) && arr.length > 1) {
              pick = arr.map((o) => ({ label: String(o.label || ''), url: String(o.url || '') })).filter((o) => o.url);
              if (pick.length < 2) pick = undefined;
            }
          } catch (e) {}
        }
        const out = { name, url: decode(x[1]), icon };
        if (pick) out.pick = pick;
        return out;
      })
      .filter((x) => x.name);
    if (items.length) push(m.index, 'pills', { t: 'pills', items });
  }
  tableBlocks(cardHtml).forEach((tb) => push(cardHtml.indexOf('<table'), 'table', tb));
  // 示意图：.fig 里的内联 SVG（APP 用 flutter_svg 原样渲染）
  const figRe = /<div\s+class="fig"[^>]*>/gi;
  let fm;
  while ((fm = figRe.exec(cardHtml))) {
    const el = elementAt(cardHtml, fm.index, 'div');
    if (!el) continue;
    const svg = (/<svg[\s\S]*?<\/svg>/i.exec(el.inner) || [])[0] || '';
    if (!svg) continue;
    const cap = clean((/<p class="cap"[^>]*>([\s\S]*?)<\/p>/i.exec(el.inner) || [])[1] || '');
    push(fm.index, 'svg', { t: 'svg', x: svg, cap });
  }
  re = /<img\b[^>]*src="(assets\/[^"]+)"[^>]*>/gi;
  while (true) {
    const m = re.exec(cardHtml);
    if (!m) break;
    push(m.index, 'img', { t: 'img', src: m[1] });
  }

  tokens.sort((a, b) => a.idx - b.idx);
  const seen = new Set();
  for (const tk of tokens) {
    const key = tk.kind + '|' + JSON.stringify(tk.payload);
    if (seen.has(key)) continue;
    seen.add(key);
    blocks.push(tk.payload);
  }
  return blocks;
}

function toolIconMap(tools) {
  const map = {};
  for (const b of (tools && tools.blocks) || []) {
    if (b.t !== 'tools') continue;
    for (const it of b.items || []) if (it.name && it.icon) map[it.name] = it.icon;
  }
  return map;
}

const normName = (x) =>
  String(x || '').replace(/[\s·・\-_/／，,。.()（）:：]/g, '').toLowerCase();

function matchIcon(name, icons) {
  const n = normName(name);
  if (!n || !icons) return '';
  let best = '';
  let len = 0;
  for (const k of Object.keys(icons)) {
    const kk = normName(k);
    if (!icons[k] || !kk) continue;
    if (n.includes(kk) || kk.includes(n)) {
      if (kk.length > len) {
        best = icons[k];
        len = kk.length;
      }
    }
  }
  return best;
}

function parseGuide(toolIcons) {
  const html = fs.readFileSync(path.join(ROOT, 'guide.html'), 'utf8');
  const wrap = elementAt(html, html.indexOf('<div class="wrap"'), 'div');
  const body = wrap ? wrap.inner : html;
  const blocks = [];
  const h1 = clean((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(body) || [])[1] || '新手指南');

  const hero = firstByClass(body, 'hero');
  if (hero) {
    const steps = [...hero.matchAll(/<a\b[^>]*class="st"[^>]*>([\s\S]*?)<\/a>/gi)]
      .map((m) => ({
        n: clean((/<i[^>]*>([\s\S]*?)<\/i>/i.exec(m[1]) || [])[1] || ''),
        t: clean((/<b[^>]*>([\s\S]*?)<\/b>/i.exec(m[1]) || [])[1] || ''),
        s: clean((/<span[^>]*>([\s\S]*?)<\/span>/i.exec(m[1]) || [])[1] || ''),
      }))
      .filter((x) => x.t);
    const quick = [...hero.matchAll(/<a\b[^>]*class="qk"[^>]*>([\s\S]*?)<\/a>/gi)]
      .map((m) => ({
        t: clean((/<b[^>]*>([\s\S]*?)<\/b>/i.exec(m[1]) || [])[1] || ''),
        s: clean((/<span[^>]*>([\s\S]*?)<\/span>/i.exec(m[1]) || [])[1] || ''),
      }))
      .filter((x) => x.t);
    if (steps.length || quick.length) blocks.push({ t: 'steps', steps, quick });
  }

  const sections = [];
  const re = /<section\b[^>]*>([\s\S]*?)<\/section>/gi;
  let m;
  while ((m = re.exec(body))) sections.push(m[1]);
  for (const sec of sections) {
    const head = (/\<div class="head"[^>]*>([\s\S]*?)<\/div>/i.exec(sec) || [])[1] || '';
    const badge = clean((/<span class="badge"[^>]*>([\s\S]*?)<\/span>/i.exec(head) || [])[1] || '');
    const title = clean((/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(head) || [])[1] || '');
    if (title) blocks.push({ t: 'h2', x: title, badge: badge || undefined });
    const card = firstByClass(sec, 'card');
    if (card) blocks.push(...blocksFromCard(card, toolIcons));
  }
  return { title: h1 || '新手指南', blocks };
}

/** 工具名只留产品名：NDMNeat→NDM、ADMAndroid→ADM、Motrix开源…→Motrix、纯中文原名保留 */
const PRODUCT_FIXES = { NDMNeat: 'NDM', ADMAndroid: 'ADM' };
const FULL_FIXES = [
  [/^rpg三件套/i, 'RPG三件套'],
  [/^一键汉化 \+ 改数据/, '一键汉化 + 改数据'],
  [/^一键改后缀工具/, '一键改后缀工具（JPG）'],
  // 2026-12-18（站长）：APP 工具页显示成「lz4」「enc」太短 → 保留全名
  [/^lz4\s*解压工具/i, 'lz4 解压工具'],
  [/^enc\s*解压工具/i, 'enc 解压工具'],
];

function productName(raw) {
  raw = String(raw || '').trim();
  for (const [re, v] of FULL_FIXES) if (re.test(raw || '')) return v;
  const m = /^[A-Za-z0-9][A-Za-z0-9 ._+\-]*/.exec(raw || '');
  if (!m) return raw;
  const s = m[0].replace(/[\s._\-]+$/, '').trim();
  for (const k of Object.keys(PRODUCT_FIXES)) {
    if (s.startsWith(k)) return PRODUCT_FIXES[k];
  }
  return s || raw;
}

function parseTools() {
  const html = fs.readFileSync(path.join(ROOT, 'tools.html'), 'utf8');
  const main = elementAt(html, html.indexOf('<main'), 'main');
  const body = main ? main.inner : html;
  const blocks = [];
  const intro = inline((/<div class="upd"[^>]*>([\s\S]*?)<\/div>/i.exec(body) || [])[1] || '');
  if (intro) blocks.push({ t: 'p', x: intro });

  const re = /(<div class="sect"[^>]*>[\s\S]*?<\/div>)\s*(<div class="tool-list"[^>]*>[\s\S]*?<\/div>\s*(?:<\/div>\s*)*)/gi;
  let m;
  let guard = 0;
  while ((m = re.exec(body)) && guard++ < 20) {
    const title = clean((/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(m[1]) || [])[1] || '');
    if (!title) continue;
    blocks.push({ t: 'h2', x: title });
    const listEl = elementAt(body, m.index + m[1].length, 'div');
    const listHtml = listEl ? listEl.inner : m[2];
    const items = [];
    const itemRe = /<div class="tool-item"[^>]*>/gi;
    let im;
    while ((im = itemRe.exec(listHtml))) {
      const el = elementAt(listHtml, im.index, 'div');
      if (!el) continue;
      const name = productName(
        clean(firstByClass(el.inner, 'tool-name')).replace(/另一个名字叫[\s\S]*$/, '').trim()
      );
      const icon = saveIcon(
        (/<img\b[^>]*src="(data:image\/[^"]+)"/i.exec(el.inner) || [])[1] || ''
      );
      const btns = [];
      const btnRe = /<a\b[^>]*class="tool-dl([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
      let bm;
      while ((bm = btnRe.exec(el.inner))) {
        const href = attr(bm[0], 'href');
        const label = clean(bm[2]);
        if (!label) continue;
        btns.push({
          label,
          url: href,
          kind: /dead/.test(bm[1]) ? 'dead' : (/alt/.test(bm[1]) ? 'alt' : 'main'),
        });
      }
      if (name) {
        const first = btns.find((x) => x.kind !== 'dead' && x.url);
        items.push({ name, icon, url: first ? first.url : '', btns });
      }
    }
    if (items.length) blocks.push({ t: 'tools', items });
  }
  return { title: '游戏工具', blocks };
}

function parseDownload() {
  const html = fs.readFileSync(path.join(ROOT, 'download.html'), 'utf8');
  const main = elementAt(html, html.indexOf('<main'), 'main');
  const body = main ? main.inner : html;
  const links = {};
  const tutBlock = (/TUT_LINKS\s*=\s*\{([\s\S]*?)\};/.exec(html) || [])[1] || '';
  const linkRe = /(\w+)\s*:\s*'([^']+)'/g;
  let lm;
  while ((lm = linkRe.exec(tutBlock))) links[lm[1]] = lm[2];

  const blocks = [];
  const intro = inline((/<div class="upd"[^>]*>([\s\S]*?)<\/div>/i.exec(body) || [])[1] || '');
  if (intro) blocks.push({ t: 'p', x: intro });

  const items = [];
  const npRe = /<a\b[^>]*class="np[^"]*"[^>]*>/gi;
  let m;
  while ((m = npRe.exec(body))) {
    const el = elementAt(body, m.index, 'a');
    if (!el) continue;
    const tut = attr(m[0], 'data-tut');
    const name = clean(firstByClass(el.inner, 'np-name'));
    const speed = clean(firstByClass(el.inner, 'np-speed'));
    const go = clean(firstByClass(el.inner, 'np-go'));
    const icon = saveIcon(
      (/<img\b[^>]*src="(data:image\/[^"]+)"/i.exec(el.inner) || [])[1] || ''
    );
    if (!name) continue;
    items.push({
      name,
      icon,
      url: links[tut] || '',
      desc: [speed, go].filter(Boolean).join(' · '),
    });
  }
  if (items.length) blocks.push({ t: 'tools', items });
  return { title: '网盘不限速', blocks };
}

/// 2027-01-02：站长留言（letter.html）→ APP 原生页。
///   letter.html 结构固定：.letter-lead > p（导语）+ section > h2 / h3 / p + p.sign（落款）
function parseLetter() {
  const html = fs.readFileSync(path.join(ROOT, 'letter.html'), 'utf8');
  const wrap = elementAt(html, html.indexOf('<div class="wrap"'), 'div');
  const body = wrap ? wrap.inner : html;
  const blocks = [];
  const h1m = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(body);
  const title = h1m ? clean(h1m[1]) : '站长留言';
  // 导语（.letter-lead 里的 p）
  const lead = firstByClass(body, 'letter-lead');
  if (lead) {
    for (const m of lead.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) {
      const x = clean(m[1]);
      if (x) blocks.push({ t: 'p', x });
    }
  }
  // 章节
  const secRe = /<section\b[^>]*>([\s\S]*?)<\/section>/gi;
  let sm;
  while ((sm = secRe.exec(body))) {
    const sec = sm[1];
    const h2 = clean((/<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(sec) || [])[1] || '');
    if (h2) blocks.push({ t: 'h2', x: h2 });
    // 内层按顺序扫 h3 / p
    const re = /<(h3|p)\b[^>]*>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = re.exec(sec))) {
      const x = clean(m[2]);
      if (!x) continue;
      if (m[1].toLowerCase() === 'h3') blocks.push({ t: 'h3', x });
      else blocks.push({ t: 'p', x });
    }
  }
  // 落款
  const sign = (/<p class="sign"[^>]*>([\s\S]*?)<\/p>/i.exec(body) || [])[1];
  if (sign) blocks.push({ t: 'sign', x: clean(sign) });
  return { title, blocks };
}

function main() {
  const tools = parseTools();
  const toolIcons = toolIconMap(tools);
  const guide = parseGuide(toolIcons);
  guide.blocks.forEach((b) => {
    if (b.t === 'pills') {
      b.items.forEach((it) => {
        if (!it.icon) it.icon = matchIcon(it.name, toolIcons);
      });
    }
  });
  const data = {
    v: 1,
    articles: {
      guide,
      tools,
      download: parseDownload(),
      letter: parseLetter(),   // 2027-01-02：站长留言（APP 原生页）
    },
  };
  const out = path.join(ROOT, 'app-articles.json');
  fs.writeFileSync(out, JSON.stringify(data), 'utf8');
  const size = fs.statSync(out).size;
  console.log('app-articles.json 已生成：' + size + ' bytes');
  for (const k of Object.keys(data.articles)) {
    const a = data.articles[k];
    console.log(`  ${k}: ${a.blocks.length} blocks, title=${a.title}`);
  }
}

main();
