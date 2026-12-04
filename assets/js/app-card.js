// 右下角 APP 下载卡片（全站注入）
// 关闭后全局记 10 分钟：期间任何页面都不再出现。
(function () {
  var HIDE_MS = 10 * 60 * 1000;
  var KEY = 'appCardHide';
  // 2026-12-04：APK 链接以 APP 仓库的 version.json 里的 apk 为准，这里只是兜底值。
  // 以前换一次包要改 4 个地方（首页 HTML、本文件、gen.js 模板、APP 官网），现在只改 version.json。
  var APK = 'https://pan.baidu.com/s/1aFVf8eGcMmjTmYmbZ6o3dQ?pwd=839m';
  var VER_URL = 'https://tkporl.github.io/mrhyfx-app/version.json';
  var ICON = 'https://tkporl.github.io/mrhyfx-app/assets/app_icon.png';

  // 拉到远端 apk 后，把卡片按钮和首页 APP 弹窗按钮一起改掉（两处都指向同一个包）
  function syncApk() {
    try {
      fetch(VER_URL + '?cb=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.apk || typeof d.apk !== 'string') return;
          APK = d.apk;
          var a = document.querySelector('#mrhxAppCard .go');
          if (a) a.href = APK;
          document.querySelectorAll('.mrhx-popup-app').forEach(function (x) { x.href = APK; });
        })
        .catch(function () {});
    } catch (e) {}
  }

  function hidden() {
    return Date.now() < Number(localStorage.getItem(KEY) || 0);
  }

  function mount() {
    if (hidden() || document.getElementById('mrhxAppCard')) return;

    var box = document.createElement('div');
    box.id = 'mrhxAppCard';
    box.innerHTML =
      '<style>' +
      '#mrhxAppCard{position:fixed;right:20px;bottom:86px;z-index:9990;width:262px;box-sizing:border-box;' +
      'background:#fff;border:1px solid #eeece7;border-radius:16px;padding:13px;display:flex;gap:11px;align-items:center;' +
      'box-shadow:0 18px 44px rgba(0,0,0,.14);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}' +
      '#mrhxAppCard img{width:72px;height:72px;object-fit:cover;border-radius:12px;border:1px solid #eeece7;flex:0 0 72px}' +
      '#mrhxAppCard .t{flex:1;min-width:0}' +
      '#mrhxAppCard .t b{display:block;font-size:13px;color:#2b2b2b;letter-spacing:-.2px}' +
      '#mrhxAppCard .t span{display:block;margin-top:3px;font-size:11px;color:#9a9aa2}' +
      '#mrhxAppCard .go{display:inline-block;margin-top:8px;font-size:11.5px;font-weight:700;color:#141416;' +
      'background:#FF9F0A;padding:6px 12px;border-radius:8px;text-decoration:none}' +
      '#mrhxAppCard .x{position:absolute;top:8px;right:9px;color:#b9b7b0;font-size:14px;line-height:1;cursor:pointer}' +
      '@media(max-width:640px){#mrhxAppCard{right:12px;bottom:78px;width:230px;padding:11px;gap:9px}' +
      '#mrhxAppCard img{width:60px;height:60px;flex:0 0 60px}}' +
      '</style>' +
      '<img src="' + ICON + '" alt="">' +
      '<div class="t"><b>Tsinho 游戏库</b><span>APP 新鲜出炉</span>' +
      '<a class="go" href="' + APK + '">下载 APK</a></div>' +
      '<span class="x" title="关闭">×</span>';

    document.body.appendChild(box);

    box.querySelector('.x').addEventListener('click', function (e) {
      e.stopPropagation();
      localStorage.setItem(KEY, String(Date.now() + HIDE_MS));
      box.remove();
    });
  }

  function tick() {
    syncApk();
    if (!hidden() && !document.getElementById('mrhxAppCard')) mount();
    if (hidden()) setTimeout(tick, 3000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tick);
  } else {
    tick();
  }
})();
