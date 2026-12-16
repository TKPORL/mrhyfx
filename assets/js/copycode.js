/* 解压码/作弊码：把介绍文本里的「解压码：xxx」「作弊码：xxx」移除，
   在下载按钮行（.mrhx-dl）末尾渲染成「解压码」「作弊码」按钮——点击即复制。 */
(function () {
  // 2026-12-16：防设备端翻译/改写插件把解压码改掉（站长反馈页面显示「aPa word」，源码其实是 aPassword，
  //   无扩展环境实测正常 → 是翻译类扩展/浏览器改写 DOM 文本）。translate="no" 是 HTML 标准属性，
  //   Google/浏览器翻译与常见翻译扩展都会跳过带该属性的节点；顶层再加 meta 兜底。
  try {
    document.documentElement.setAttribute('translate', 'no');
    document.documentElement.classList.add('notranslate');
    if (!document.querySelector('meta[name="google"][content="notranslate"]')) {
      var _nt = document.createElement('meta');
      _nt.setAttribute('name', 'google');
      _nt.setAttribute('content', 'notranslate');
      (document.head || document.documentElement).appendChild(_nt);
    }
    var _ntEls = document.querySelectorAll('.note.mm-editor, .result .intro');
    for (var _ni = 0; _ni < _ntEls.length; _ni++) {
      _ntEls[_ni].setAttribute('translate', 'no');
      _ntEls[_ni].classList.add('notranslate');
    }
  } catch (e) {}
  // 2026-11-30：一个游戏可能有两组解压码（主码 + 备用码）。只做精确匹配，
  // game123 / game攻略 之类不会被误补；正文若已写「A 或 B」就地拆开，不重复追加。
  var CODE_ALIAS = { 'game': 'aPassword', '摸摸鱼acg': 'CC' };
  // 2026-12-14（站长反馈「点复制出来是 解压码：解压码：1234567」）：
  //   正文常被重复拼标签（后台拼装/抓取时二次追加），码本身不该带任何标签前缀。
  //   循环剥掉开头的「解压码/解压密码/作弊码/赞助码 + 冒号」，最多 4 层。
  var CODE_LABEL_RE = /^(?:解压码|解压密码|作弊码|赞助码|备用码|解压密码是)\s*[:：]?\s*/;
  function stripLabel(s) {
    var t = String(s || '').trim();
    for (var i = 0; i < 4; i++) {
      var n = t.replace(CODE_LABEL_RE, '');
      if (n === t) break;
      t = n.trim();
    }
    return t;
  }
  function splitCodes(code) {
    var s = stripLabel(String(code || ''));
    if (!s) return [];
    var seps = [' 或者 ', '或者', ' 或 ', '或', ' | ', '|', '｜'];
    for (var i = 0; i < seps.length; i++) {
      var at = s.indexOf(seps[i]);
      if (at > 0) {
        var a = stripLabel(s.slice(0, at));
        var b = stripLabel(s.slice(at + seps[i].length));
        if (a && b) return [a, b];
      }
    }
    var alt = Object.prototype.hasOwnProperty.call(CODE_ALIAS, s.toLowerCase()) ? CODE_ALIAS[s.toLowerCase()] : '';
    return alt ? [s, alt] : [s];
  }
  // 2026-11-30（站长定稿）：只保留一个「解压码」按钮，点击直接复制三行——
  // 主：xxx / 备：yyy / 该游戏有两个解压码 请自测；单码维持原样，不额外加字。
  function codeText(code) {
    var parts = splitCodes(code);
    if (parts.length === 2 && parts[0] === parts[1]) parts = [parts[0]];   // 拆出两段同值 → 当单码
    if (parts.length < 2) return stripLabel(String(code || ''));
    return '主：' + parts[0] + '\n备：' + parts[1] + '\n该游戏有两个解压码 请自测';
  }
  function enhance(scope) {
    (scope || document).querySelectorAll('.note.mm-editor, .result .intro').forEach(function (nt) {
      if (nt.getAttribute('data-codedone')) return;
      var sp = nt.querySelector(':scope > span') || nt;
      var html = sp.innerHTML || '';
      // 2026-10-19 修复：代码含「.」等符号（如 1435.kt）时旧正则 [A-Za-z0-9]+ 会截断，
      //   改为单趟替换同时收集三种码（解压/作弊/赞助）并从介绍里整段移除
      var found = { mz: null, zb: null, zz: null };
      // 2026-10-19 二次修复：码后面常跟【备注】（如「64762908【这版本…】」），旧模式遇空格即断导致复制不全。
      //   改为取到行尾，再用 cleanCode 去掉【】（）等备注块。
      // 2026-10-21 三修：码本身可能含空格（如「天生牛牛 或者 脸红红」），不再按空白截断，备注清洗后整段作为码；
      //   介绍里把「标签：码」整段移除（不再留残段）。
      function cleanCode(s) {
        return String(s || '').replace(/【[^】]*】|［[^］]*］|「[^」]*」|\([^)]*\)|（[^）]*）/g, ' ').split('别名')[0].trim();
      }
      // 2026-12-04（站长反馈「点复制出来的不是码，是游戏名或介绍里任意一行」）：
      //   根因——第二趟正则允许「无冒号也认码」，正文里只要出现「解压码/作弊码/赞助码」三个字，
      //   后面 2~40 个字就被当成码。比如标题写「内嵌AI汉化版+作弊码」，就把「+PC+安卓+750M」复制走了。
      //   修法：抓到的内容再过一道 sanitize，把明显是正文的判掉；同时第二趟要求「解压码」出现在
      //   行首 / 标签后 / 换行后，句中出现的三个字一律不认。
      function sanitize(raw) {
        var c = stripLabel(cleanCode(raw));   // 先剥标签前缀，避免被后面的冒号截断成「解压码」
        if (!c) return '';
        c = c.split(/[\[【（(]/)[0].trim();            // 遇标签或左括号就截断（16620662[国产RPG… → 16620662）
        c = c.split(/[。，、！？；：:]/)[0].trim();     // 遇句读就截断（，点击屏幕左上角… → 空）
        if (/^[+＋]/.test(c)) return '';               // 以 + 开头 = 容量/平台说明，不是码
        if (/[\u4e00-\u9fa5]{12,}/.test(c) && !/或者|或/.test(c)) return '';  // 连续 12 个以上汉字 = 正文；9 个的「上老王论坛当老王」是真码，不能杀
        if (c.length > 40) return '';
        return c;
      }
      // 2026-11-01（站长反馈「加了码却没有复制按钮」）：放宽识别范围——
      //   ① 认「解压密码」（原来只认「解压码」，求助帖与部分帖子写的全是「解压密码」）；
      //   ② 冒号可省略（线上约 500 处写成「解压码悦悦」「解压码007721」，原来一律匹配不到
      //      → 既没有按钮，码还留在介绍里，正是站长看到的那个现象）。
      html = html.replace(/(解压码|解压密码)\1/g, '$1');   // 修历史上的重复前缀「解压码解压码悦悦」
      var keyOf = function (label) { return /^解压/.test(label) ? 'mz' : (label === '作弊码' ? 'zb' : 'zz'); };
      var NOCODE = '是|请|见|在|如|为|参考|查看|获取|咨询|私信|留言|后台|群';
      // 第一趟：带冒号 → 取到行尾，整行移除
      var html2 = html.replace(/(?:\s*<br\s*\/?>)?\s*(解压码|解压密码|作弊码|赞助码)\s*[:：][ \t]*([^\n<]*)/g, function (m0, label, rest) {
        var key = keyOf(label);
        var code = sanitize(rest);
        if (!code) return m0;
        if (!found[key]) found[key] = code;
        return m0; // 2026-11-18 站长要求：码要留在介绍里当兜底（有人的浏览器不显示按钮）
      });
      // 第二趟：不带冒号 → 只吃到空白/标点为止（码里不会有这些），并用黑名单挡掉「解压码是什么」这类句子
      // 2026-12-04：加 (?:^|[>\n]) 前置约束——「解压码」必须在行首/标签后/换行后才认，
      //   句中出现的（如标题里的「+作弊码」）不再生成按钮，这是「复制出游戏名」的根因
      html2 = html2.replace(new RegExp('(?:^|[>\\n])[ \\t]*(解压码|解压密码|作弊码|赞助码)[ \\t]*(?!' + NOCODE + ')([^\\s<：:，。；、（）()【】「」]{2,40})', 'g'), function (m0, label, code0) {
        var key = keyOf(label);
        var code = sanitize(code0);
        if (!code) return m0;
        if (!found[key]) found[key] = code;
        return m0;
      });
      var mz = found.mz, zb = found.zb, zz = found.zz;
      if (!mz && !zb && !zz) return;
      nt.setAttribute('data-codedone', '1');
      sp.innerHTML = html2
        .replace(/\n\s*\n/g, '\n').replace(/^\s*\n/, '');
      var root = nt.closest('.node.heading3') || nt.closest('.result') || nt.parentElement;
      var dl = root ? root.querySelector('.mrhx-dl') : null;
      if (!dl) {
        dl = document.createElement('div'); dl.className = 'mrhx-dl';
        nt.insertAdjacentElement('afterend', dl);
      }
      var escA = function (v) {
        return String(v == null ? '' : v)
          .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      };
      if (mz) dl.insertAdjacentHTML('beforeend', '<button type="button" class="mrhx-unzip" data-code="' + escA(mz) + '" data-label="解压码">解压码</button>');
      if (zb) dl.insertAdjacentHTML('beforeend', '<button type="button" class="mrhx-cheat" data-code="' + escA(zb) + '" data-label="作弊码">作弊码</button>');
      if (zz) dl.insertAdjacentHTML('beforeend', '<button type="button" class="mrhx-sponsor" data-code="' + escA(zz) + '" data-label="赞助码">赞助码</button>');
    });
  }
  // 复制结果气泡：剪贴板写不进去时，至少让用户能看见码并长按选中（2026-11-18）
  if (!document.getElementById('mrhxCodeTipStyle')) {
    var st = document.createElement('style');
    st.id = 'mrhxCodeTipStyle';
    st.textContent = '.mrhx-code-tip{position:fixed;z-index:100000;display:none;max-width:78vw;background:#1f1d1b;color:#fff;'
      + 'border-radius:10px;padding:9px 12px;font-size:13px;line-height:1.5;box-shadow:0 8px 28px rgba(0,0,0,.28)}'
      + '.mrhx-code-tip b{display:block;font-size:11px;font-weight:600;color:#ffd9a8;margin-bottom:4px}'
      + '.mrhx-code-tip span{-webkit-user-select:all;user-select:all;word-break:break-all;white-space:pre-line;font-family:ui-monospace,Menlo,monospace}';
    document.head.appendChild(st);
  }
  var tipEl = null, tipTimer = null;
  function showCodeTip(btn, code, ok) {
    if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'mrhx-code-tip'; document.body.appendChild(tipEl); }
    tipEl.innerHTML = '<b></b><span></span>';
    tipEl.querySelector('b').textContent = ok ? '已复制到剪贴板' : '复制失败，长按下面的码手动复制';
    tipEl.querySelector('span').textContent = code;
    tipEl.style.display = 'block';
    var r = btn.getBoundingClientRect();
    var w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    var left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    var top = r.top - h - 8;
    if (top < 8) top = r.bottom + 8;
    tipEl.style.left = left + 'px';
    tipEl.style.top = top + 'px';
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { tipEl.style.display = 'none'; }, 4500);
  }
  enhance(document);
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('.mrhx-unzip,.mrhx-cheat,.mrhx-sponsor') : null;
    if (!b) return;
    e.preventDefault();
    var code = b.getAttribute('data-code') || '';
    // 一主一备时把三行说明一起复制/展示；单码原样返回
    code = codeText(code);
    // 用 data-label 而不是 textContent：多个脚本副本时，后一个监听会读到前一个刚写的「已复制 ✓」，
    //   1.6 秒后把它写回去 → 按钮永久卡在「已复制 ✓」（2026-10-14 实测 qzt 有 21 个脚本副本）
    var label = b.getAttribute('data-label') || b.textContent;
    var done = function () {
      b.classList.add('ok'); b.textContent = '已复制 ✓';
      setTimeout(function () { b.classList.remove('ok'); b.textContent = label; }, 1600);
    };
    // 移动端很多内置浏览器（QQ/夸克/微信 WebView）没有 clipboard 或会静默 reject，
    // clipboard 失败就退到 execCommand，再失败才弹 prompt 手动长按复制（2026-11-18 修「复制出来是空白」）
    var fallback = function () {
      try {
        var ta = document.createElement('textarea');
        ta.value = code;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, code.length);
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) { done(); return; }
      } catch (err) {}
      window.prompt('复制' + label + '：', code);
    };
    if (!code.trim()) { showCodeTip(b, '（这条记录没有' + label + '）', false); return; }
    var okTip = function () { done(); showCodeTip(b, code, true); };
    var failTip = function () { showCodeTip(b, code, false); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(okTip, function () {
        try {
          var ta = document.createElement('textarea');
          ta.value = code; ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
          document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, code.length);
          var ok2 = document.execCommand('copy'); document.body.removeChild(ta);
          if (ok2) { okTip(); return; }
        } catch (err) {}
        failTip();
      });
    } else {
      try {
        var ta2 = document.createElement('textarea');
        ta2.value = code; ta2.setAttribute('readonly', '');
        ta2.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
        document.body.appendChild(ta2); ta2.select(); ta2.setSelectionRange(0, code.length);
        var ok3 = document.execCommand('copy'); document.body.removeChild(ta2);
        if (ok3) okTip(); else failTip();
      } catch (err2) { failTip(); }
    }
  });
})();


/* ===== 2026-10-14 「数据已丢失」标记（站长要求）=====
   背景：历史上有卡片在「草稿/表单与页面不同步」的保存路径里，把下载链接连同介绍一起丢了
   （发布器里现存同类事故注释：「草稿里是粘贴前的旧数据，恢复后链接会落到别的卡片上」），
   从 git 全历史 + 本地全部备份里都已无法还原（最早记录 09-20 就已是空的）。
   处理：不手工列名单，按规则自动显形 —— 卡片有封面但没有下载行 → 打上标记。
   好处：① 以后再丢会立刻在页面上可见，不再无声无息；
         ② 站长把链接补回去后，标记自动消失，不需要再改代码。 */
(function () {
  function markLost() {
    try {
      var cards = document.querySelectorAll('li.node.heading3, .node.heading3');
      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        if (card.getAttribute('data-lostdone')) continue;
        if (!card.querySelector('.image-list img, .image-row img')) continue;
        if (card.querySelector('.mrhx-dl')) { card.setAttribute('data-lostdone', '1'); continue; }
        var tag = document.createElement('span');
        tag.className = 'mrhx-lost';
        tag.textContent = '数据已丢失';
        tag.title = '这张卡的下载链接与介绍在历史数据里丢了，站长正在补档';
        var holder = card.querySelector('.content.mm-editor > span') || card.querySelector('.content > span') || card.querySelector('.content');
        if (holder) holder.appendChild(tag); else card.appendChild(tag);
        card.setAttribute('data-lostdone', '1');
      }
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', markLost); else markLost();
})();
