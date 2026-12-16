/* Tsinho黄油站 评论区公共脚本（#12：从每个帖子页内联 ~400 行抽成公共文件，走浏览器缓存）。
 * 唯一真相在本文件；由 scripts/gen.js 旧评论模板逐字迁移而来。
 * 页面在引用本文件之前内联配置：window.MRHXC = { sb, key, ns, path }；
 * 评论区 DOM 骨架（MRHX_SKELETON）由本脚本注入到自身标签之前。 */
var MRHX_SKELETON = "<!--mrhx-comments-->\n<div class=\"mrhx-comments\" id=\"mrhx-comments\">\n  <h2>评论区<span class=\"mrhx-cnum\" id=\"mrhx-cnum\"></span><span class=\"mrhx-cfbar\" id=\"mrhx-cfbar\" style=\"display:none\"><button type=\"button\" class=\"mrhx-cfbtn\" id=\"mrhx-cfbar-btn\">缩短评论</button></span></h2>\n  \n  <div class=\"mrhx-cfold-wrap\" id=\"mrhx-cfold-wrap\">\n    <div id=\"mrhx-clist\"></div>\n    <div class=\"mrhx-cfold-mask\" id=\"mrhx-cfold-mask\"><button type=\"button\" class=\"mrhx-cfbtn\" id=\"mrhx-cfold-btn\">展开评论</button></div>\n  </div>\n  <div class=\"mrhx-cmore-wrap\" id=\"mrhx-cmore-wrap\" style=\"display:none\"><button type=\"button\" class=\"mrhx-cfbtn\" id=\"mrhx-cmore-btn\">加载更多评论</button></div>\n  <form id=\"mrhx-cform\" class=\"mrhx-cform\">\n    <div style=\"position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden\" aria-hidden=\"true\">\n      <label>请不要填写此栏<input type=\"text\" id=\"mrhx-hp\" name=\"website\" tabindex=\"-1\" autocomplete=\"off\"></label>\n    </div>\n    <div class=\"mrhx-cform-title\">💬 发表评论</div>\n    <div class=\"mrhx-crow\">\n      <input type=\"text\" id=\"mrhx-nick\" placeholder=\"昵称\" maxlength=\"30\" required>\n      <input type=\"email\" id=\"mrhx-mail\" placeholder=\"常用邮箱（站长回复会发到这里）\" required>\n    </div>\n    <textarea id=\"mrhx-ctext\" placeholder=\"友善评论，请支持正版…\" maxlength=\"2000\" required></textarea>\n    <div class=\"mrhx-crow mrhx-csub\">\n      <span id=\"mrhx-creply\" class=\"mrhx-creply\"></span>\n      <button type=\"submit\">发表评论</button>\n    </div>\n  </form>\n</div>\n<div class=\"mrhx-cpop\" id=\"mrhx-cpop\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"mrhx-cpop-title\">\n  <div class=\"mrhx-cpop-box\">\n    <h3 id=\"mrhx-cpop-title\">邮箱填写提示</h3>\n    <p>请填写您日常使用的电子邮箱地址。当网站管理员对您做出回复后，系统将自动把管理员的回复内容发送至您所填写的邮箱地址，以便您及时查收和查看回复信息。</p>\n    <button type=\"button\" class=\"mrhx-cpop-ok\" id=\"mrhx-cpop-ok\">知道了</button>\n  </div>\n</div>";
(function () {
  /* 2026-11-25：localStorage 容错（Safari 无痕/内置浏览器禁存储会抛异常，一抛整块评论就没了） */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return ''; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  /* 2026-11-25：alert 会影响移动端（部分 WebView 直接拦掉，点了发送毫无反馈），改用页内提示 */
  var _tipEl = null, _tipTimer = null;
  function tip(msg) {
    try {
      if (!_tipEl) {
        _tipEl = document.createElement('div');
        _tipEl.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%) translateY(8px);' +
          'max-width:80vw;padding:10px 16px;border-radius:10px;background:rgba(30,30,32,.94);color:#fff;' +
          'font-size:13px;line-height:1.5;z-index:99999;opacity:0;transition:opacity .18s,transform .18s;' +
          'pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.25);text-align:center;';
        document.body.appendChild(_tipEl);
      }
      _tipEl.textContent = String(msg).replace(/\s+/g, ' ');
      _tipEl.style.opacity = '1';
      _tipEl.style.transform = 'translateX(-50%) translateY(0)';
      clearTimeout(_tipTimer);
      _tipTimer = setTimeout(function () {
        _tipEl.style.opacity = '0';
        _tipEl.style.transform = 'translateX(-50%) translateY(8px)';
      }, 2600);
    } catch (e) {}
  }
  var C = window.MRHXC || {};
  if (!C.sb || !C.key || !C.path) return;
  document.currentScript.insertAdjacentHTML('beforebegin', MRHX_SKELETON);
  var SB = C.sb, KEY = C.key, PATH = C.path;
  var ADMIN = lsGet('mrhx_comments_admin');
  var list = document.getElementById('mrhx-clist');
  var form = document.getElementById('mrhx-cform');
  var nickEl = document.getElementById('mrhx-nick'), mailEl = document.getElementById('mrhx-mail'), textEl = document.getElementById('mrhx-ctext');
  var hpEl = document.getElementById('mrhx-hp');
  var pop = document.getElementById('mrhx-cpop'), popOk = document.getElementById('mrhx-cpop-ok');
  var replyEl = document.getElementById('mrhx-creply');
  var foldWrap = document.getElementById('mrhx-cfold-wrap');
  var foldMask = document.getElementById('mrhx-cfold-mask');
  var foldBtn = document.getElementById('mrhx-cfold-btn');
  var cfbar = document.getElementById('mrhx-cfbar');
  var cfbarBtn = document.getElementById('mrhx-cfbar-btn');
  var moreWrap = document.getElementById('mrhx-cmore-wrap');
  var moreBtnEl = document.getElementById('mrhx-cmore-btn');
  var folded = true;
  var lastFolded = null;   // 2026-10-14：首次渲染不动画，只在用户真的切换折叠态时过渡
  // #39：折叠阈值由页面配置 MRHXC.fold 下发（site.json comments.foldThreshold，默认 6）
  var FOLD_MIN = (C.fold > 0 ? C.fold : 6);
  // 2026-10-14：展开/收起加过渡。CSS 的 max-height 在 280px↔none 之间跳无法过渡，
  //   所以 JS 先把 max-height 钉到当前真实高度(scrollHeight)，下一帧再改目标值 → 平滑；
  //   展开动画结束后必须放开 max-height:none，否则长评论区会被永久截断。
  function animateFold() {
    if (!foldWrap) return;
    var changed = (lastFolded !== null && lastFolded !== folded);
    lastFolded = folded;
    if (!changed) return;
    var h = foldWrap.scrollHeight;
    foldWrap.style.overflow = 'hidden';
    foldWrap.style.maxHeight = h + 'px';
    if (folded) {
      requestAnimationFrame(function () { requestAnimationFrame(function () { foldWrap.style.maxHeight = '280px'; }); });
    } else {
      var off = function (e) { if (e && e.target !== foldWrap) return; foldWrap.style.maxHeight = 'none'; foldWrap.style.overflow = ''; foldWrap.removeEventListener('transitionend', off); };
      foldWrap.addEventListener('transitionend', off);
      setTimeout(off, 520);
    }
  }
  function applyFold() {
    if (!foldWrap) return;
    var need = all.length > FOLD_MIN;
    if (!need) {
      foldWrap.classList.remove('mrhx-cfolded');
      foldMask.classList.remove('mrhx-cfold-show');
      if (cfbar) cfbar.style.display = 'none';
      if (moreWrap) moreWrap.style.display = 'none';
      return;
    }
    if (folded) {
      foldWrap.classList.add('mrhx-cfolded');
      foldMask.classList.add('mrhx-cfold-show');
      foldBtn.textContent = '展开评论（' + totalCount() + ' 条）';
      animateFold();
      if (cfbar) cfbar.style.display = 'none';
      if (moreWrap) moreWrap.style.display = 'none';
    } else {
      foldWrap.classList.remove('mrhx-cfolded');
      foldMask.classList.remove('mrhx-cfold-show');
      animateFold();
      // 顶部 cfbar 只显示「缩短评论」
      if (cfbar) {
        cfbar.style.display = 'inline-block'; // 2026-10-14：容器变成 h2 里的 span，必须是 inline-block
        if (cfbarBtn) { cfbarBtn.disabled = false; cfbarBtn.textContent = '缩短评论'; }
      }
      // 底部 more-wrap：还有未加载→「加载更多评论」；已全量→隐藏
      if (moreWrap) {
        if (hasMore) {
          moreWrap.style.display = 'block';
          if (moreBtnEl) { moreBtnEl.disabled = false; moreBtnEl.textContent = '加载更多评论'; }
        } else {
          moreWrap.style.display = 'none';
        }
      }
    }
  }
  if (foldBtn) foldBtn.onclick = function () {
    // 两段式：展开只先展示已加载的 20 条（不拉全部），全部数据由下方「加载更多」按钮拉
    folded = false; applyFold();
  };
  if (cfbarBtn) cfbarBtn.onclick = function () {
    // 顶部按钮只有「缩短评论」功能
    folded = true; applyFold();
  };
  if (moreBtnEl) moreBtnEl.onclick = function () {
    // 底部按钮：每次再拉 20 条（2026-10-15 站长定稿：不再一次拉全量，省数据库读取——推广后流量上来也扛得住）
    //   2026-10-14 修的「增量全量拉取不出现空白」继续有效：非 reset 路径本来就是增量 concat，界面不闪。
    moreBtnEl.disabled = true; moreBtnEl.textContent = '加载中…';
    fetchPage(false);
  };
  var all = [];
  // 两段式分页：首次拉 20 条（秒开）；展开后点「加载更多评论」一次拉全部
  var PAGE = 20, offset = 0, hasMore = false, totalKnown = null;
  function totalCount() { return totalKnown != null ? totalKnown : all.length; }
  var popShown = false;
  if (pop) {
    mailEl.addEventListener('focus', function () { if (!popShown) { popShown = true; pop.classList.add('show'); } });
    pop.addEventListener('click', function (e) { if (e.target === pop) pop.classList.remove('show'); });
    popOk.addEventListener('click', function () { pop.classList.remove('show'); });
  }
  function h(tag, cls, text) { var d = document.createElement(tag); if (cls) d.className = cls; if (text) d.textContent = text; return d; }
  function headers() {
    // Prefer: count=exact 让 PostgREST 在 content-range 里返回真实总数（不带则尾部是 *，前端只能显示已加载数）
    return { 'apikey': KEY, 'Authorization': 'Bearer ' + KEY, 'Content-Type': 'application/json', 'Prefer': 'count=exact' };
  }
  function render() {
    list.textContent = '';
    document.getElementById('mrhx-cnum').textContent = totalCount() ? '（' + totalCount() + ' 条）' : '';
    function buildRow(c) {
      var row = h('div', 'mrhx-citem' + (c.is_admin ? ' mrhx-citem-admin' : '') + (c.pid ? ' mrhx-creply-item' : ''));
    // 2026-10-14（站长）组框用：给每行打上「我是谁 / 我回复谁」，供渲染后的归组步骤使用
    if (c.id) row.setAttribute('data-cid', c.id);
    if (c.pid) row.setAttribute('data-pid', c.pid);
      var head = h('div', 'mrhx-chead');
      head.appendChild(h('span', 'mrhx-cav' + (c.is_admin ? ' mrhx-cav-admin' : ''), String(c.nick || '匿')[0].toUpperCase()));
      var meta = h('div', 'mrhx-cmeta');
      meta.appendChild(h('b', '', c.nick || '匿名'));
      if (c.pid) {
        var parent = all.filter(function(p) { return p.id === c.pid; })[0];
        if (parent) meta.appendChild(h('span', 'mrhx-replyto', '回复 @' + (parent.nick || '匿名')));
      }
      if (c.is_admin) meta.appendChild(h('span', 'mrhx-cbadge', '站长'));
      if (c.pinned) meta.appendChild(h('span', 'mrhx-cbadge mrhx-cpin', '置顶'));
      meta.appendChild(h('span', 'mrhx-ctime', new Date(c.created_at).toLocaleString()));
      head.appendChild(meta);
      row.appendChild(head);
      row.appendChild(h('div', 'mrhx-ccontent', c.content));      var bar = h('div', 'mrhx-cbar');
      if (!c.pinned) {
      var rp = h('button', 'mrhx-cbtn', '回复');
      rp.type = 'button';
      rp.onclick = function () {
        var existForm = row.querySelector('.mrhx-cinline-form');
        if (existForm) { existForm.remove(); return; }
        document.querySelectorAll('.mrhx-cinline-form').forEach(function(f) { f.remove(); });
        var iform = document.createElement('div');
        iform.className = 'mrhx-cinline-form';
        var ihead = document.createElement('div');
        ihead.className = 'mrhx-cinline-head';
        ihead.appendChild(h('span', 'mrhx-cinline-to', '回复 @' + (c.nick || '匿名')));
        var xBtn = document.createElement('button');
        xBtn.type = 'button'; xBtn.className = 'mrhx-cinline-x'; xBtn.textContent = '取消';
        ihead.appendChild(xBtn);
        iform.appendChild(ihead);
        var ta = document.createElement('textarea');
        ta.placeholder = '回复 @' + (c.nick || '匿名') + '…';
        ta.maxLength = 2000;
        iform.appendChild(ta);
        var frow = document.createElement('div');
        frow.className = 'mrhx-cinline-row';
        var inick = document.createElement('input');
        inick.type = 'text'; inick.placeholder = '昵称'; inick.maxLength = 30;
        inick.value = lsGet('mrhx_nick');
        var imail = document.createElement('input');
        imail.type = 'email'; imail.placeholder = '邮箱'; imail.value = lsGet('mrhx_mail');
        var sendBtn = document.createElement('button');
        sendBtn.type = 'button'; sendBtn.className = 'mrhx-cinline-send'; sendBtn.textContent = '发送';
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button'; cancelBtn.className = 'mrhx-cinline-cancel'; cancelBtn.textContent = '取消';
        frow.appendChild(inick); frow.appendChild(imail); frow.appendChild(sendBtn); frow.appendChild(cancelBtn);
        iform.appendChild(frow);
        bar.parentNode.insertBefore(iform, bar.nextSibling);
        ta.focus();
        imail.addEventListener('focus', function () { if (!popShown) { popShown = true; if (pop) pop.classList.add('show'); } });
        xBtn.onclick = function () { iform.remove(); };
        cancelBtn.onclick = function () { iform.remove(); };
        sendBtn.onclick = function () {
          var nick = inick.value.trim(), mail = imail.value.trim(), content = ta.value.trim();
          if (!nick || !mail || !content) { tip('请填写昵称、邮箱和内容'); return; }
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { tip('邮箱格式不正确'); return; }
          sendBtn.disabled = true; sendBtn.textContent = '发送中…';
          fetch(SB + '/rest/v1/rpc/guard_comment', {
            method: 'POST',
            headers: Object.assign(headers(), { 'Content-Type': 'application/json', 'Prefer': 'return=representation' }),
            body: JSON.stringify({ p_url: PATH, p_nick: nick, p_email: mail, p_content: content, p_pid: c.id })
          }).then(function (r) {
            if (r.status === 404) throw new Error('评论防护服务尚未部署，请联系站长');
            if (!r.ok) return r.json().then(function (d) { throw new Error((d && (d.message || d.details)) || 'HTTP ' + r.status); });
            return r.json();
          }).then(function (d) {
            if (d && d.ok === false) throw new Error(d.error || '评论未通过检查');
            lsSet('mrhx_nick', nick);
            lsSet('mrhx_mail', mail);
            load();
            // 回复通知：已由 Supabase 触发器自动发邮件（supabase/upgrade_reply_notify.sql），前端不再持有密钥直调
          }).catch(function (e) { tip('发送失败：' + e.message); }).finally(function () { sendBtn.disabled = false; sendBtn.textContent = '发送'; });
        };
      };
      bar.appendChild(rp);
      }
      if (ADMIN) {
        var eb = h('button', 'mrhx-cbtn', '编辑');
        eb.type = 'button';
        eb.onclick = function () {
          var box = row.querySelector('.mrhx-cedit');
          if (box) { box.style.display = box.style.display === 'none' ? 'block' : 'none'; return; }
          var wrap = document.createElement('div');
          wrap.className = 'mrhx-cedit';
          wrap.style.cssText = 'margin-top:8px;padding:8px;background:#faf9f7;border-radius:8px;border:1px solid #e8e8e8';
          var ta = document.createElement('textarea');
          ta.value = c.content;
          ta.style.cssText = 'width:100%;min-height:50px;border:1px solid #ddd;border-radius:6px;padding:6px 8px;font-size:13px;font-family:inherit;resize:vertical';
          var saveBtn = h('button', 'mrhx-cbtn', '保存');
          saveBtn.type = 'button';
          saveBtn.style.cssText = 'margin-top:6px;margin-right:6px;background:#e5484d;color:#fff;border:none;padding:5px 14px;border-radius:6px;cursor:pointer;font-size:12px';
          saveBtn.onclick = function () {
            var val = ta.value.trim();
            if (!val) { tip('内容不能为空'); return; }
            saveBtn.disabled = true; saveBtn.textContent = '保存中…';
            fetch(SB + '/rest/v1/comments?id=eq.' + c.id, { method: 'PATCH', headers: Object.assign(headers(), { 'x-admin-key': ADMIN, 'Prefer': 'return=minimal' }), body: JSON.stringify({ content: val }) })
              .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); load(); })
              .catch(function (e) { tip('编辑失败：' + e.message); saveBtn.disabled = false; saveBtn.textContent = '保存'; });
          };
          var cancelBtn = h('button', 'mrhx-cbtn', '取消');
          cancelBtn.type = 'button';
          cancelBtn.style.cssText = 'margin-top:6px;background:#f0f0f0;color:#666;border:none;padding:5px 14px;border-radius:6px;cursor:pointer;font-size:12px';
          cancelBtn.onclick = function () { wrap.style.display = 'none'; };
          wrap.appendChild(ta);
          wrap.appendChild(saveBtn);
          wrap.appendChild(cancelBtn);
          row.appendChild(wrap);
        };
        bar.appendChild(eb);
        var dl = h('button', 'mrhx-cbtn mrhx-cdel', '删除');
        dl.type = 'button';
        dl.onclick = function () {
          if (!confirm('删除这条评论及其回复？')) return;
          fetch(SB + '/rest/v1/comments?id=eq.' + c.id, { method: 'DELETE', headers: Object.assign(headers(), { 'x-admin-key': ADMIN }) })
            .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); load(); })
            .catch(function (e) { tip('删除失败：' + e.message); });
        };
        bar.appendChild(dl);
        if (!c.pid) {
          var pin = h('button', 'mrhx-cbtn', c.pinned ? '取消置顶' : '置顶');
          pin.type = 'button';
          pin.onclick = function () {
            fetch(SB + '/rest/v1/comments?id=eq.' + c.id, { method: 'PATCH', headers: Object.assign(headers(), { 'x-admin-key': ADMIN, 'Prefer': 'return=minimal' }), body: JSON.stringify({ pinned: !c.pinned }) })
              .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); load(); })
              .catch(function (e) { tip('置顶失败：' + e.message + '\n请先在 Supabase 运行 README 中的升级 SQL（comments 表添加 pinned 字段）。'); });
          };
          bar.appendChild(pin);
        }
      }
      row.appendChild(bar);
      return row;
    }
    function flatRender() {
      var depthMap = {};
      function getDepth(c) {
        if (depthMap[c.id] !== undefined) return depthMap[c.id];
        if (!c.pid) { depthMap[c.id] = 0; return 0; }
        var parent = all.filter(function(p) { return p.id === c.pid; })[0];
        depthMap[c.id] = parent ? getDepth(parent) + 1 : 0;
        return depthMap[c.id];
      }
      all.forEach(function(c) { getDepth(c); });
      function latestActivity(c) {
        var latest = c.created_at;
        all.forEach(function(r) { if (r.pid === c.id && r.created_at > latest) latest = r.created_at; });
        return latest;
      }
      var topLevel = all.filter(function(c) { return !c.pid; })
        .sort(function(a, b) { return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || latestActivity(b).localeCompare(latestActivity(a)); });
      // 回复拍平为线性时间线（多级回复不再树形嵌套乱序），从早到晚
      function collectDesc(pid, out) {
        all.filter(function(r) { return r.pid === pid; }).forEach(function(r) { out.push(r); collectDesc(r.id, out); });
      }
      function renderChildren(parentId) {
        var flat = [];
        collectDesc(parentId, flat);
        flat.sort(function(a, b) { return a.created_at.localeCompare(b.created_at); });
        flat.forEach(function(r) {
          var d = depthMap[r.id] || 1;
          var row = buildRow(r);
          // 2026-10-14（站长）：子评论原来靠行内 20px 左缩进表达层级，站长反馈"左边少了一截、看着不
      //   顺眼"，要求父子 UI 一致 → 去掉缩进；层级改由评论顶部的「回复 @昵称」标记表达（本来就有）。
      row.style.marginLeft = '';
          list.appendChild(row);
        });
      }
      topLevel.forEach(function(c) {
        list.appendChild(buildRow(c));
        renderChildren(c.id);
      });
    }
    flatRender();
    if (!all.length) list.appendChild(h('p', 'mrhx-cempty', '还没有评论，来说两句吧'));
    applyFold();
  }
  // 2026-10-11：按 id 去重（首屏补拉的父评论可能与后续分页重复）
  function dedupe(arr) {
    var seen = {}, out = [];
    arr.forEach(function (c) { if (c && c.id && !seen[c.id]) { seen[c.id] = 1; out.push(c); } });
    return out;
  }
  function fetchPage(reset, full) {
    if (reset) { list.innerHTML = '<p class="mrhx-loading">评论加载中...</p>'; offset = 0; totalKnown = null; }
    // 排序：置顶永远第一（折叠态也可见不被截断），其余按时间倒序
    var q = SB + '/rest/v1/comments_public?url=eq.' + encodeURIComponent(PATH) + '&select=id,pid,nick,is_admin,pinned,content,created_at&order=pinned.desc,created_at.desc' + (full ? '' : '&limit=' + PAGE + '&offset=' + offset);
    fetch(q, { headers: headers() })
      .then(function (r) {
        if (!r.ok) return r.text().then(function (t) { throw new Error('HTTP ' + r.status + (t ? '：' + t.slice(0, 200) : '')); });
        var cr = r.headers.get('content-range'); // 形如 0-19/269；CORS 未暴露时为 null
        if (cr) { var tot = parseInt(cr.split('/')[1], 10); if (!isNaN(tot)) totalKnown = tot; }
        return r.json();
      })
      .then(function (d) {
        d = d || [];
        if (full) { all = dedupe(d); hasMore = false; }
        else {
          if (reset) all = d; else all = all.concat(d);
          offset += d.length;
          hasMore = totalKnown != null ? offset < totalKnown : d.length === PAGE;
          // 2026-10-11 排序修复：首屏补拉「被回复的父评论」。
          //   回复是新的、但父评论很老，父评论排不进第一页 → 补进来后由前端按
          //   「最后活动时间」排序，被回复的评论就能浮到最前（站长要的效果）。
          //   2026-10-15 改：从「只在首屏补」改为「每页都补」——分页后第 2 页回复的
          //   父评论可能落在更早的页或还没加载的区间，不补的话回复行出不了
          //   「回复 @谁」标签、也归不进组盒。
          var have = {};
          all.forEach(function (c) { have[c.id] = 1; });
          var missing = [];
          all.forEach(function (c) { if (c.pid && !have[c.pid]) missing.push(c.pid); });
          if (missing.length) {
            var uniq = missing.filter(function (v, i, a) { return a.indexOf(v) === i; });
            return fetch(SB + '/rest/v1/comments_public?id=in.(' + uniq.map(encodeURIComponent).join(',') + ')&select=id,pid,nick,is_admin,pinned,content,created_at', { headers: headers() })
              .then(function (r2) { return r2.ok ? r2.json() : []; })
              .then(function (extra) { all = dedupe(all.concat(extra || [])); render(); });
          }
          all = dedupe(all);
        }
        render();
      })
      .catch(function (e) { if (reset || full) { var m = String((e && e.message) || e); list.textContent = /fetch|network|Failed|Load|timeout/i.test(m) ? '评论加载失败：本站服务器在国外，请开启 VPN（梯子）后刷新页面重试' : '评论加载失败（' + m + '），请稍后再试'; } else render(); });
  }
  function load() {
    fetchPage(true);
  }
  form.onsubmit = function (e) {
    e.preventDefault();
    if (hpEl && hpEl.value) { form.reset(); return; }
    var nick = nickEl.value.trim(), mail = mailEl.value.trim(), content = textEl.value.trim();
    if (!nick || !mail || !content) { tip('请填写昵称、邮箱和内容'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { tip('邮箱格式不正确'); return; }
    var btn = form.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = '发送中…';
    fetch(SB + '/rest/v1/rpc/guard_comment', {
      method: 'POST',
      headers: Object.assign(headers(), { 'Content-Type': 'application/json', 'Prefer': 'return=representation' }),
      body: JSON.stringify({ p_url: PATH, p_nick: nick, p_email: mail, p_content: content, p_pid: null })
    }).then(function (r) {
      if (r.status === 404) throw new Error('评论防护服务尚未部署，请联系站长');
      if (!r.ok) return r.json().then(function (d) { throw new Error((d && (d.message || d.details)) || 'HTTP ' + r.status); });
      return r.json();
    }).then(function (d) {
      if (d && d.ok === false) throw new Error(d.error || '评论未通过检查');
      form.reset();
      load();
      // 新评论通知站长：已由 Supabase 触发器自动发邮件（supabase/upgrade_notify_comment.sql），前端不再持有密钥直调
    }).catch(function (e) { var m = String((e && e.message) || e); tip(/fetch|network|Failed|Load|timeout/i.test(m) ? '发送失败：请检查网络，或开启 VPN（梯子）后重试' : '发送失败：' + m); }).finally(function () { btn.disabled = false; btn.textContent = '发表评论'; });
  };
  load();
})();


/* ===== 2026-10-14（站长）父评论和它的回复套进同一个框 =====
   背景：回复一直是「平铺的兄弟节点 + 行内缩进」，站长去掉缩进后分不清谁回复谁，
         要求「父评论和子评论需要有一个框把它们框起来」。
   做法：不动渲染函数（里面有序 / 置顶 / 补拉父评论 / 多级深度，改错会丢评论），
         只在渲染完成后归组：把每条回复搬进它所属讨论组的组盒里。
   安全：整段 try/catch；出错最坏只是「框没套上」，不会丢评论、不会错序。
         组盒 + 已搬的行都带标记，重复扫描不会来回搬（观察器有次数保险）。 */
(function () {
  var timer = null, passes = 0, obs = null;
  function rowMap(list) {
    var m = {}, rows = list.querySelectorAll('.mrhx-citem');
    for (var i = 0; i < rows.length; i++) { var id = rows[i].getAttribute('data-cid'); if (id) m[id] = rows[i]; }
    return m;
  }
  function rootOf(row, m) {
    var seen = {}, cur = row, pid = row.getAttribute('data-pid');
    while (pid && m[pid] && !seen[pid]) { seen[pid] = 1; cur = m[pid]; pid = cur.getAttribute('data-pid'); }
    return cur;
  }
  function regroup() {
    var list = document.getElementById('mrhx-clist');
    if (!list) return;
    var m = rowMap(list);
    var replies = list.querySelectorAll('.mrhx-creply-item[data-pid]:not([data-grouped])');
    var groups = {}, order = [];
    for (var i = 0; i < replies.length; i++) {
      var r = replies[i], root = rootOf(r, m);
      if (!root || root === r || !root.parentNode) continue;
      var rid = root.getAttribute('data-cid') || ('k' + i);
      if (!groups[rid]) { groups[rid] = { root: root, items: [] }; order.push(rid); }
      groups[rid].items.push(r);
    }
    for (var k = 0; k < order.length; k++) {
      var g = groups[order[k]], box, par = g.root.parentNode;
      if (par && par.classList && par.classList.contains('mrhx-cgroup')) box = par;
      else {
        box = document.createElement('div'); box.className = 'mrhx-cgroup';
        var hd0 = document.createElement('div'); hd0.className = 'mrhx-cgroup-hd'; hd0.textContent = '回复';
        box.appendChild(hd0);
        par.insertBefore(box, g.root.nextSibling);
        box.appendChild(g.root);
      }
      for (var j = 0; j < g.items.length; j++) { g.items[j].setAttribute('data-grouped', '1'); box.appendChild(g.items[j]); }
      var hd = box.querySelector('.mrhx-cgroup-hd');
      if (hd) hd.textContent = box.querySelectorAll('.mrhx-creply-item').length + ' 条回复';
    }
  }
  function kick() {
    if (timer) return;
    timer = setTimeout(function () {
      timer = null;
      if (passes++ > 40) { if (obs) obs.disconnect(); return; }
      try { regroup(); } catch (e) {}
    }, 60);
  }
  function arm() {
    var list = document.getElementById('mrhx-clist');
    if (list && window.MutationObserver) { obs = new MutationObserver(kick); obs.observe(list, { childList: true }); }
    kick();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm); else arm();
})();
