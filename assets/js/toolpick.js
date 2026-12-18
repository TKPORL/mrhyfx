/* 2026-12-18：工具「多链接」→ 点击先弹窗选择（网页端）
   适用：① tools.html 里 .tool-acts 有 ≥2 个可点链接的条目；
        ② guide.html 里带 data-pick='[{"label":"安卓版","url":"..."},...]' 的 pill。
   单链接条目照旧直接跳，不弹窗。无依赖、不改原 HTML 结构。 */
(function () {
  if (window.__mrhxToolPick) return;
  window.__mrhxToolPick = true;

  var CSS = ''
    + '.tp-mask{position:fixed;inset:0;z-index:100000;display:flex;align-items:flex-end;justify-content:center;background:rgba(24,20,18,0);opacity:0;visibility:hidden;transition:opacity .18s ease,visibility .18s}'
    + '.tp-mask.on{opacity:1;visibility:visible;background:rgba(24,20,18,.46)}'
    + '.tp-panel{width:100%;max-width:440px;background:#fff;border-radius:18px 18px 0 0;padding:0 0 calc(8px + env(safe-area-inset-bottom,0px));box-shadow:0 -8px 30px rgba(0,0,0,.16);transform:translateY(16px);transition:transform .18s ease}'
    + '.tp-mask.on .tp-panel{transform:none}'
    + '.tp-head{display:flex;align-items:flex-start;gap:10px;padding:16px 14px 8px 18px}'
    + '.tp-tt{flex:1;min-width:0}'
    + '.tp-tt b{display:block;font-size:15px;font-weight:700;color:#2b2b2b;line-height:1.4;word-break:break-word}'
    + '.tp-tt span{display:block;margin-top:3px;font-size:12px;color:#9b968d}'
    + '.tp-x{flex:0 0 auto;width:30px;height:30px;border:none;border-radius:50%;background:#f4f2ee;color:#8a8681;font-size:18px;line-height:1;cursor:pointer}'
    + '.tp-list{padding:4px 12px 8px;display:flex;flex-direction:column;gap:8px}'
    + '.tp-opt{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid #eeece7;border-radius:12px;text-decoration:none;background:#fff;color:#2b2b2b}'
    + '.tp-opt:hover{border-color:#f0b4b6;background:#fdf3f3}'
    + '.tp-opt:active{background:#faf9f7}'
    + '.tp-lab{font-size:14px;font-weight:600;color:#e5484d}'
    + '.tp-host{margin-left:auto;font-size:12px;color:#9b968d;white-space:nowrap}'
    + '@media (min-width:721px){.tp-mask{align-items:center}.tp-panel{border-radius:16px;padding-bottom:8px;transform:translateY(10px) scale(.98)}}';

  var mask = null;
  function ensure() {
    if (mask) return mask;
    var st = document.createElement('style');
    st.id = 'tp-style';
    st.textContent = CSS;
    document.head.appendChild(st);
    mask = document.createElement('div');
    mask.className = 'tp-mask';
    mask.innerHTML = '<div class="tp-panel" role="dialog" aria-modal="true" aria-label="选择要访问的版本">'
      + '<div class="tp-head"><div class="tp-tt"><b id="tp-name"></b><span>选择要访问的版本</span></div>'
      + '<button type="button" class="tp-x" aria-label="关闭">×</button></div>'
      + '<div class="tp-list" id="tp-list"></div></div>';
    document.body.appendChild(mask);
    mask.addEventListener('click', function (e) { if (e.target === mask) close(); });
    mask.querySelector('.tp-x').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && mask && mask.classList.contains('on')) close();
    });
    return mask;
  }

  function hostOf(u) {
    try { return new URL(u, location.href).hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  function open(name, links) {
    ensure();
    document.getElementById('tp-name').textContent = name || '选择版本';
    var box = document.getElementById('tp-list');
    box.innerHTML = '';
    links.forEach(function (l) {
      var a = document.createElement('a');
      a.className = 'tp-opt';
      a.href = l.url;
      a.target = '_blank';
      a.rel = 'noreferrer';
      var lab = document.createElement('span');
      lab.className = 'tp-lab';
      lab.textContent = l.label || '打开';
      var hs = document.createElement('span');
      hs.className = 'tp-host';
      hs.textContent = hostOf(l.url);
      a.appendChild(lab);
      a.appendChild(hs);
      a.addEventListener('click', function () { setTimeout(close, 80); });
      box.appendChild(a);
    });
    mask.classList.add('on');
    document.body.style.overflow = 'hidden';
  }

  function close() {
    if (!mask) return;
    mask.classList.remove('on');
    document.body.style.overflow = '';
  }

  document.addEventListener('click', function (e) {
    // 2026-12-18：带修饰键/中键（想新标签打开）→ 不拦，交给浏览器
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var t = e.target;
    if (!t || !t.closest) return;
    // ① guide.html：带 data-pick 的 pill
    var pill = t.closest('a.pill[data-pick]');
    if (pill) {
      var data = null;
      try { data = JSON.parse(pill.getAttribute('data-pick')); } catch (err) {}
      if (data && data.length > 1) {
        e.preventDefault();
        var b = pill.querySelector('b');
        open(b ? b.textContent.trim() : '', data);
      }
      return;
    }
    // ② tools.html：.tool-acts 里 ≥2 个可点链接的条目
    var a = t.closest('.tool-item .tool-acts a.tool-dl');
    if (!a) return;
    var acts = a.closest('.tool-acts');
    var all = [].slice.call(acts.querySelectorAll('a.tool-dl')).filter(function (x) {
      return !x.classList.contains('dead') && x.getAttribute('href');
    });
    if (all.length < 2) return;
    e.preventDefault();
    var item = a.closest('.tool-item');
    var nameEl = item ? item.querySelector('.tool-name') : null;
    var name = '';
    if (nameEl) {
      var c = nameEl.cloneNode(true);
      [].slice.call(c.querySelectorAll('small')).forEach(function (s) { s.remove(); });
      name = c.textContent.trim();
    }
    open(name, all.map(function (x) {
      return { label: x.textContent.trim(), url: x.getAttribute('href') };
    }));
  }, true);
})();
